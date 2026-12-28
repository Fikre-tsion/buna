import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createMemoryDatabase, type AppDatabase } from '@/db/client';
import { ledgerEntries, orders, outboxEvents, paymentIntents } from '@/db/schema';
import { SEED_IDS, seedDatabase } from '@/db/seed';
import { processWebhookEvent } from '@/lib/domain/webhook-processor';
import { ChapaAdapter } from '@/lib/payments/chapa';
import { assertStripeAllowedForLane, verifyStripeSignature } from '@/lib/payments/stripe';
import { buildTelebirrCanonicalString, TelebirrAdapter } from '@/lib/payments/telebirr';
import { AppError } from '@/lib/domain/errors';

describe('payment gates & webhook idempotency integration', () => {
  let db: AppDatabase;
  const origStripeFlag = process.env.ENABLE_STRIPE_USD;

  beforeEach(async () => {
    process.env.SEED_DEMO_PASSWORD = 'TestPassword!123';
    const mem = await createMemoryDatabase();
    db = mem.db;
    await seedDatabase(db);
  });

  afterEach(() => {
    if (origStripeFlag === undefined) delete process.env.ENABLE_STRIPE_USD;
    else process.env.ENABLE_STRIPE_USD = origStripeFlag;
  });

  it('enforces SEC-01: ENABLE_STRIPE_USD strict gate & B2_GREEN_LOT hard block', () => {
    for (const val of [undefined, 'false', '1', 'TRUE']) {
      if (val === undefined) delete process.env.ENABLE_STRIPE_USD;
      else process.env.ENABLE_STRIPE_USD = val;
      try {
        assertStripeAllowedForLane('B1_SAMPLE_USD', 'USD');
        throw new Error(`should reject flag=${val}`);
      } catch (e) {
        expect((e as AppError).code).toBe('STRIPE_USD_DISABLED');
        expect((e as AppError).status).toBe(422);
      }
    }

    process.env.ENABLE_STRIPE_USD = 'true';
    expect(() => assertStripeAllowedForLane('B1_SAMPLE_USD', 'USD')).not.toThrow();
    try {
      assertStripeAllowedForLane('B2_GREEN_LOT', 'USD');
      throw new Error('B2 green lot must always fail');
    } catch (e) {
      expect((e as AppError).code).toBe('STRIPE_BLOCKED_FOR_GREEN_LOT');
      expect((e as AppError).status).toBe(422);
    }
  });

  it('rejects forged Chapa HMAC and expired Stripe-Signature (>300s) with 401', async () => {
    const chapa = new ChapaAdapter({ webhookSecret: 'wh_test_secret_123456' });
    const raw = Buffer.from(
      JSON.stringify({
        tx_ref: 'kf-chapa-test',
        status: 'success',
        amount: '100.00',
        currency: 'ETB',
      }),
    );
    const badHeaders = new Headers({ 'x-chapa-signature': '0'.repeat(64) });
    await expect(processWebhookEvent(db, chapa, raw, badHeaders)).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_WEBHOOK_SIGNATURE',
    });

    const nowSec = 1_700_000_000;
    const oldTs = nowSec - 301;
    const stripeSecret = 'whsec_test_secret_abcdef';
    const sigHex = crypto
      .createHmac('sha256', stripeSecret)
      .update(`${oldTs}.${raw.toString('utf8')}`)
      .digest('hex');
    expect(() =>
      verifyStripeSignature(raw, `t=${oldTs},v1=${sigHex}`, stripeSecret, nowSec),
    ).toThrow(AppError);
    try {
      verifyStripeSignature(raw, `t=${oldTs},v1=${sigHex}`, stripeSecret, nowSec);
    } catch (e) {
      expect((e as AppError).status).toBe(401);
      expect((e as AppError).code).toBe('WEBHOOK_TIMESTAMP_EXPIRED');
    }
  });

  it('handles 10x duplicate Chapa webhook replay -> 1 settlement journal & blocks regression', async () => {
    // Create a fresh pending Chapa order + intent
    const ordId = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01';
    const piId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01';
    const txRef = 'kf-chapa-replay-001';
    await db.insert(orders).values({
      id: ordId,
      orderNumber: 'KF-REPLAY-1',
      buyerOrgId: SEED_IDS.orgCafeAtlas,
      sellerOrgId: SEED_IDS.orgBensa,
      createdByUserId: SEED_IDS.userCafeAtlas,
      lane: 'A_LOCAL_ETB',
      currency: 'ETB',
      status: 'pending_payment',
      subtotalMinor: 2_250_000n,
      platformFeeMinor: 0n,
      pspFeeMinor: 57_692n,
      feePayer: 'buyer',
      totalMinor: 2_307_693n,
      pricingTierSnapshot: 'ADD_SAAS_0_PCT',
      idempotencyKey: 'replay-idem-001',
    });
    await db.insert(paymentIntents).values({
      id: piId,
      orderId: ordId,
      lane: 'A_LOCAL_ETB',
      provider: 'chapa',
      providerTxRef: txRef,
      amountMinor: 2_307_693n,
      currency: 'ETB',
      status: 'pending',
      idempotencyKey: 'replay-pi-001',
      feePayer: 'buyer',
      estimatedPspFeeMinor: 57_692n,
    });

    const secret = 'chapa_wh_test_secret_987654';
    const chapa = new ChapaAdapter({
      webhookSecret: secret,
      s2sMockFn: async (ref) => ({
        verified: true,
        providerTxRef: ref,
        status: 'succeeded',
        amountMinor: 2_307_693n,
        currency: 'ETB',
        actualPspFeeMinor: 57_692n,
        rawProviderStatus: 'success',
      }),
    });

    const body = Buffer.from(
      JSON.stringify({
        tx_ref: txRef,
        reference: 'EVT-CHAPA-10X',
        event: 'charge.success',
        status: 'success',
        amount: '23076.93',
        currency: 'ETB',
      }),
    );
    const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
    const headers = new Headers({ 'x-chapa-signature': sig });

    // Deliver 10 identical webhooks sequentially
    const outcomes = [];
    for (let i = 0; i < 10; i += 1) {
      outcomes.push(await processWebhookEvent(db, chapa, body, headers));
    }
    expect(outcomes[0]?.kind).toBe('processed');
    for (let i = 1; i < 10; i += 1) {
      expect(outcomes[i]?.kind).toBe('duplicate');
    }

    const ledgerRows = await db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.paymentIntentId, piId));
    const journals = new Set(ledgerRows.map((l) => l.journalId));
    expect(journals.size).toBe(1);

    // Out-of-order failed webhook must NOT regress verified_paid
    const lateFail = Buffer.from(
      JSON.stringify({
        tx_ref: txRef,
        reference: 'EVT-CHAPA-LATE-FAIL',
        event: 'charge.failed',
        status: 'failed',
        amount: '23076.93',
        currency: 'ETB',
      }),
    );
    const failSig = crypto.createHmac('sha256', secret).update(lateFail).digest('hex');
    const failOutcome = await processWebhookEvent(
      db,
      chapa,
      lateFail,
      new Headers({ 'x-chapa-signature': failSig }),
    );
    expect(failOutcome.kind).toBe('illegal_regression');

    const [afterOrder] = await db.select().from(orders).where(eq(orders.id, ordId));
    expect(afterOrder?.status).toBe('verified_paid');
  });

  it('quarantines S2S amount mismatch and emits webhook.alert outbox event', async () => {
    const ordId = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02';
    const piId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02';
    const txRef = 'kf-chapa-mismatch-002';
    await db.insert(orders).values({
      id: ordId,
      orderNumber: 'KF-MISMATCH-2',
      buyerOrgId: SEED_IDS.orgCafeAtlas,
      sellerOrgId: SEED_IDS.orgBensa,
      createdByUserId: SEED_IDS.userCafeAtlas,
      lane: 'A_LOCAL_ETB',
      currency: 'ETB',
      status: 'pending_payment',
      subtotalMinor: 100_000n,
      platformFeeMinor: 0n,
      pspFeeMinor: 0n,
      feePayer: 'merchant',
      totalMinor: 100_000n,
      pricingTierSnapshot: 'ADD_SAAS_0_PCT',
      idempotencyKey: 'mismatch-idem-002',
    });
    await db.insert(paymentIntents).values({
      id: piId,
      orderId: ordId,
      lane: 'A_LOCAL_ETB',
      provider: 'chapa',
      providerTxRef: txRef,
      amountMinor: 100_000n,
      currency: 'ETB',
      status: 'pending',
      idempotencyKey: 'mismatch-pi-002',
      feePayer: 'merchant',
      estimatedPspFeeMinor: 0n,
    });

    const secret = 'chapa_wh_mismatch_secret';
    const chapa = new ChapaAdapter({
      webhookSecret: secret,
      s2sMockFn: async (ref) => ({
        verified: true,
        providerTxRef: ref,
        status: 'succeeded',
        amountMinor: 99_900n, // MISMATCH: 1 ETB short
        currency: 'ETB',
        actualPspFeeMinor: null,
        rawProviderStatus: 'success',
      }),
    });

    const body = Buffer.from(
      JSON.stringify({
        tx_ref: txRef,
        reference: 'EVT-MISMATCH-1',
        status: 'success',
        amount: '1000.00',
        currency: 'ETB',
      }),
    );
    const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
    const out = await processWebhookEvent(
      db,
      chapa,
      body,
      new Headers({ 'x-chapa-signature': sig }),
    );
    expect(out.kind).toBe('quarantined');

    const [ord] = await db.select().from(orders).where(eq(orders.id, ordId));
    expect(ord?.status).toBe('quarantined_mismatch');

    const alerts = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.topic, 'webhook.alert'));
    expect(alerts.length).toBeGreaterThanOrEqual(1);
  });

  it('verifies Telebirr mock RSA-SHA256 webhook signature and S2S queryOrder', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const adapter = new TelebirrAdapter({
      mode: 'mock',
      publicKeyPem: pubPem,
      s2sMockFn: async (ref) => ({
        verified: true,
        providerTxRef: ref,
        status: 'succeeded',
        amountMinor: 1_650_000n,
        currency: 'ETB',
        actualPspFeeMinor: 10_725n,
        rawProviderStatus: 'PAY_SUCCESS',
      }),
    });

    const payloadBase = {
      merch_order_id: 'kf-telebirr-seed-0002',
      trade_status: 'PAY_SUCCESS',
      total_amount: '16500.00',
      trans_currency: 'ETB',
      payment_order_id: 'TB-EVT-001',
    };
    const canonical = buildTelebirrCanonicalString(payloadBase);
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(canonical, 'utf8');
    signer.end();
    const sign = signer.sign(privPem, 'base64');

    const raw = Buffer.from(JSON.stringify({ ...payloadBase, sign, sign_type: 'SHA256WithRSA' }));
    const out = await processWebhookEvent(db, adapter, raw, new Headers());
    expect(out.kind).toBe('processed');

    const [ord] = await db.select().from(orders).where(eq(orders.id, SEED_IDS.ordTelebirr));
    expect(ord?.status).toBe('verified_paid');
  });
});
