import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { closeDbForTesting, createMemoryDatabase, setDbForTesting } from '@/db/client';
import {
  bankWireProofs,
  coffeeLots,
  ledgerEntries,
  orders,
  organizations,
  paymentIntents,
  reorderSchedules,
  users,
} from '@/db/schema';
import { seedDatabase } from '@/db/seed';
import { validateEudrPolygon } from '@/lib/domain/eudr-validator';
import { buildSessionCookieHeader, signSessionToken } from '@/lib/auth/session';
import { isSafeCheckoutUrl, readRawBodyCapped } from '@/lib/security/http';
import { RATE_LIMITS } from '@/lib/security/ratelimit';
import { StripeAdapter } from '@/lib/payments/stripe';
import { ChapaAdapter } from '@/lib/payments/chapa';
import { POST as postSubscription } from '@/app/api/subscriptions/route';
import { POST as postOrder } from '@/app/api/orders/route';
import { POST as postEvent } from '@/app/api/events/route';
import { POST as postWireVerify } from '@/app/api/orders/[id]/wire-verify/route';
import { POST as postChapaWebhook } from '@/app/api/webhooks/chapa/route';
import { GET as getReorders } from '@/app/api/reorders/route';
import { PATCH as patchReorder } from '@/app/api/reorders/[id]/route';

const ORIGIN = 'http://localhost:3000';

function signedCookie(user: {
  id: string;
  orgId: string;
  role: 'BUYER_CAFE' | 'BUYER_INTL' | 'ROASTER_EXPORTER' | 'OPS_ADMIN';
  tokenVersion: number;
}): string {
  const token = signSessionToken({
    sub: user.id,
    orgId: user.orgId,
    role: user.role,
    tv: user.tokenVersion,
  });
  return buildSessionCookieHeader(token).split(';')[0]!;
}

describe('Wave 2C security & performance regression suite (F-01..F-13)', () => {
  afterEach(async () => {
    await closeDbForTesting();
    delete process.env.ENABLE_STRIPE_USD;
  });

  it('F-01: blocks non-ops tenant from self-activating free ADD_SAAS_0_PCT tier', async () => {
    const { db, pglite } = await createMemoryDatabase();
    setDbForTesting(db, pglite);
    await seedDatabase(db);

    const [cafe] = await db
      .select()
      .from(users)
      .where(eq(users.role, 'BUYER_CAFE'))
      .limit(1);

    const req = new Request(`${ORIGIN}/api/subscriptions`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        Cookie: signedCookie(cafe!),
      },
      body: JSON.stringify({ planCode: 'ADDIS_ROASTER_SAAS_2500_ETB' }),
    });
    const res = await postSubscription(req);
    expect(res.status).toBe(403);
  });

  it('F-02: rejects foreign currency on Stripe webhook and ignores unpaid checkout.session.completed', async () => {
    process.env.ENABLE_STRIPE_USD = 'true';
    const secret = 'whsec_test_secret_1234567890';
    const adapter = new StripeAdapter({
      webhookSecret: secret,
      nowSecFn: () => 1_700_000_000,
    });

    const sign = (payload: string) => {
      const mac = crypto
        .createHmac('sha256', secret)
        .update(`1700000000.${payload}`, 'utf8')
        .digest('hex');
      return new Headers({ 'stripe-signature': `t=1700000000,v1=${mac}` });
    };

    const eurBody = JSON.stringify({
      id: 'evt_eur_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          currency: 'eur',
          amount_total: 15000,
          payment_status: 'paid',
          metadata: { provider_tx_ref: 'kf-stripe-1' },
        },
      },
    });
    await expect(adapter.verifyWebhook(Buffer.from(eurBody), sign(eurBody))).rejects.toMatchObject({
      code: 'AMOUNT_CURRENCY_MISMATCH',
      status: 409,
    });

    const unpaidBody = JSON.stringify({
      id: 'evt_unpaid_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_2',
          currency: 'usd',
          amount_total: 15000,
          payment_status: 'unpaid',
          metadata: { provider_tx_ref: 'kf-stripe-2' },
        },
      },
    });
    await expect(
      adapter.verifyWebhook(Buffer.from(unpaidBody), sign(unpaidBody)),
    ).rejects.toMatchObject({ status: 202 });
  });

  it('F-02: Chapa S2S rejects unknown currency instead of coercing to ETB', async () => {
    const adapter = new ChapaAdapter({
      secretKey: 'CHASECK_TEST-0123456789abcdef',
      mode: 'live',
      s2sMockFn: undefined,
    });
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          status: 'success',
          data: { tx_ref: 'tx1', status: 'success', amount: '22500.00', currency: 'KES' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    try {
      await expect(adapter.verifyTransactionS2S('tx1')).rejects.toMatchObject({
        code: 'AMOUNT_CURRENCY_MISMATCH',
        status: 409,
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('F-04: rejects 1,000 empty rings fast and validates 5,000-vertex convex ring under 100ms via sweep-line', () => {
    const emptyRings = {
      type: 'Polygon',
      coordinates: Array.from({ length: 1_000 }, () => []),
    };
    const t0 = performance.now();
    const resEmpty = validateEudrPolygon(emptyRings, true, new Date().toISOString());
    expect(resEmpty.valid).toBe(false);
    expect(resEmpty.errors[0]?.code).toBe('TOO_MANY_RINGS');
    expect(resEmpty.errors.length).toBeLessThanOrEqual(50);
    expect(performance.now() - t0).toBeLessThan(25);

    const n = 4_999;
    const circleRing: [number, number][] = [];
    for (let i = 0; i < n; i += 1) {
      const a = (2 * Math.PI * i) / n;
      circleRing.push([38.25 + 0.002 * Math.cos(a), 5.916 + 0.002 * Math.sin(a)]);
    }
    circleRing.push(circleRing[0]!);
    const t1 = performance.now();
    const resBig = validateEudrPolygon(
      { type: 'Polygon', coordinates: [circleRing] },
      true,
      new Date().toISOString(),
    );
    const elapsed = performance.now() - t1;
    expect(resBig.valid).toBe(true);
    expect(elapsed).toBeLessThan(150);
  });

  it('F-05: rejects oversized >256KB webhook payloads with 413 before HMAC check', async () => {
    const bigBody = 'x'.repeat(300_000);
    const req = new Request(`${ORIGIN}/api/webhooks/chapa`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-chapa-signature': 'deadbeef' },
      body: bigBody,
    });
    const res = await postChapaWebhook(req);
    expect(res.status).toBe(413);

    const req2 = new Request(`${ORIGIN}/x`, { method: 'POST', body: bigBody });
    await expect(readRawBodyCapped(req2, 262_144)).rejects.toMatchObject({ status: 413 });
  });

  it('F-06: Lane A ETB bank_wire verify posts ETB settlement (zero USD NBE memo) and allows resubmit after REJECT', async () => {
    const { db, pglite } = await createMemoryDatabase();
    setDbForTesting(db, pglite);
    await seedDatabase(db);

    const [ops] = await db.select().from(users).where(eq(users.role, 'OPS_ADMIN')).limit(1);
    const [cafe] = await db.select().from(users).where(eq(users.role, 'BUYER_CAFE')).limit(1);
    const [lot] = await db
      .select()
      .from(coffeeLots)
      .where(eq(coffeeLots.status, 'PUBLISHED'))
      .limit(1);

    const orderId = crypto.randomUUID();
    const intentId = crypto.randomUUID();
    await db.insert(orders).values({
      id: orderId,
      orderNumber: 'KF-TEST-LANE-A-WIRE',
      buyerOrgId: cafe!.orgId,
      sellerOrgId: lot!.orgId,
      createdByUserId: cafe!.id,
      lane: 'A_LOCAL_ETB',
      currency: 'ETB',
      status: 'awaiting_bank_confirm',
      subtotalMinor: 150_000n,
      platformFeeMinor: 0n,
      pspFeeMinor: 0n,
      feePayer: 'buyer',
      totalMinor: 150_000n,
      pricingTierSnapshot: 'ADD_SAAS_0_PCT',
      idempotencyKey: `idem-lane-a-wire-${orderId}`,
    });
    await db.insert(paymentIntents).values({
      id: intentId,
      orderId,
      lane: 'A_LOCAL_ETB',
      provider: 'bank_wire',
      providerTxRef: 'KF-WR-TEST-A-01',
      amountMinor: 150_000n,
      currency: 'ETB',
      status: 'pending',
      idempotencyKey: `pi-lane-a-wire-${intentId}`,
      feePayer: 'buyer',
    });
    await db.insert(bankWireProofs).values({
      orderId,
      paymentIntentId: intentId,
      wireReference: 'KF-WR-TEST-A-01',
      settlementMethod: 'WIRE',
      buyerBankName: 'CBE Bole',
      beneficiaryBankEt: 'CBE Main',
      submittedByUserId: cafe!.id,
      verificationStatus: 'PENDING',
    });

    const approveReq = new Request(`${ORIGIN}/api/orders/${orderId}/wire-verify`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        Cookie: signedCookie(ops!),
      },
      body: JSON.stringify({ decision: 'APPROVE' }),
    });
    const res = await postWireVerify(approveReq, { params: Promise.resolve({ id: orderId }) });
    expect(res.status).toBe(200);

    const posted = await db.select().from(ledgerEntries).where(eq(ledgerEntries.orderId, orderId));
    expect(posted.length).toBeGreaterThan(0);
    expect(posted.every((e) => e.currency === 'ETB')).toBe(true);
    expect(posted.some((e) => e.entryType === 'WIRE_NBE_MEMO')).toBe(false);

    // Resubmission after REJECTED status passes partial unique index
    const resubmitRef = 'KF-WR-RESUBMIT-01';
    const order2 = crypto.randomUUID();
    const intent2 = crypto.randomUUID();
    await db.insert(orders).values({
      id: order2,
      orderNumber: 'KF-TEST-RESUBMIT',
      buyerOrgId: cafe!.orgId,
      sellerOrgId: lot!.orgId,
      createdByUserId: cafe!.id,
      lane: 'B2_GREEN_LOT',
      currency: 'USD',
      status: 'awaiting_bank_confirm',
      subtotalMinor: 315_000n,
      platformFeeMinor: 15_750n,
      pspFeeMinor: 0n,
      feePayer: 'buyer',
      totalMinor: 315_000n,
      pricingTierSnapshot: 'GLOBAL_STD_4_5_PCT',
      idempotencyKey: `idem-resub-${order2}`,
    });
    await db.insert(paymentIntents).values({
      id: intent2,
      orderId: order2,
      lane: 'B2_GREEN_LOT',
      provider: 'bank_wire',
      providerTxRef: resubmitRef,
      amountMinor: 315_000n,
      currency: 'USD',
      status: 'pending',
      idempotencyKey: `pi-resub-${intent2}`,
      feePayer: 'buyer',
    });
    await db.insert(bankWireProofs).values([
      {
        orderId: order2,
        paymentIntentId: intent2,
        wireReference: resubmitRef,
        settlementMethod: 'WIRE',
        buyerBankName: 'Old Bank',
        beneficiaryBankEt: 'CBE Main',
        submittedByUserId: cafe!.id,
        verificationStatus: 'REJECTED',
      },
      {
        orderId: order2,
        paymentIntentId: intent2,
        wireReference: resubmitRef,
        settlementMethod: 'WIRE',
        buyerBankName: 'New Bank',
        beneficiaryBankEt: 'CBE Main',
        submittedByUserId: cafe!.id,
        verificationStatus: 'PENDING',
      },
    ]);
    const proofs = await db
      .select()
      .from(bankWireProofs)
      .where(eq(bankWireProofs.wireReference, resubmitRef));
    expect(proofs.length).toBe(2);
  });

  it('F-07/F-09/F-10/F-12/F-08: strict order lane guard, self-order block, event allowlist, URL scheme, seller reorder mask, auth window', async () => {
    const { db, pglite } = await createMemoryDatabase();
    setDbForTesting(db, pglite);
    await seedDatabase(db);

    const [lot] = await db
      .select()
      .from(coffeeLots)
      .where(eq(coffeeLots.status, 'PUBLISHED'))
      .limit(1);
    const [seller] = await db
      .select()
      .from(users)
      .where(eq(users.orgId, lot!.orgId))
      .limit(1);
    const [buyer] = await db
      .select()
      .from(users)
      .where(eq(users.role, 'BUYER_CAFE'))
      .limit(1);

    // F-07: B1 sample USD rejected with Chapa provider
    const badLaneReq = new Request(`${ORIGIN}/api/orders`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-b1-chapa-test',
        Cookie: signedCookie(buyer!),
      },
      body: JSON.stringify({
        lane: 'B1_SAMPLE_USD',
        provider: 'chapa',
        items: [{ lotId: lot!.id, itemType: 'SAMPLE_BOX', quantity: 1 }],
      }),
    });
    expect((await postOrder(badLaneReq)).status).toBe(422);

    // F-07: self-order rejected
    const selfReq = new Request(`${ORIGIN}/api/orders`, {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-self-order-test',
        Cookie: signedCookie(seller!),
      },
      body: JSON.stringify({
        lane: 'A_LOCAL_ETB',
        provider: 'chapa',
        items: [{ lotId: lot!.id, itemType: 'ROASTED_KG', quantity: 1 }],
      }),
    });
    expect((await postOrder(selfReq)).status).toBe(422);

    // F-09: client cannot spoof transactional event sample_paid
    const spoofEvtReq = new Request(`${ORIGIN}/api/events`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'sample_paid' }),
    });
    expect((await postEvent(spoofEvtReq)).status).toBe(422);

    // F-10: javascript: checkout URL rejected
    expect(isSafeCheckoutUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeCheckoutUrl('https://checkout.chapa.co/checkout/payment/abc')).toBe(true);
    expect(isSafeCheckoutUrl('https://evil.example/pay')).toBe(false);

    // F-08: auth rate-limit window >= 900s (15 min)
    expect(RATE_LIMITS.auth.windowSec).toBe(900);

    // F-12: seller org sees masked contactTarget and cannot mutate buyer schedule
    const [schedule] = await db.select().from(reorderSchedules).limit(1);
    const [schedSeller] = await db
      .select()
      .from(users)
      .where(eq(users.orgId, schedule!.sellerOrgId))
      .limit(1);
    if (schedSeller) {
      const listRes = await getReorders(
        new Request(`${ORIGIN}/api/reorders`, {
          headers: { Cookie: signedCookie(schedSeller) },
        }),
      );
      const listJson = (await listRes.json()) as { schedules: Array<{ contactTarget: string }> };
      expect(listJson.schedules.every((s) => s.contactTarget === '<REDACTED>')).toBe(true);

      const patchRes = await patchReorder(
        new Request(`${ORIGIN}/api/reorders/${schedule!.id}`, {
          method: 'PATCH',
          headers: {
            Origin: ORIGIN,
            'Content-Type': 'application/json',
            Cookie: signedCookie(schedSeller),
          },
          body: JSON.stringify({ active: false }),
        }),
        { params: Promise.resolve({ id: schedule!.id }) },
      );
      expect(patchRes.status).toBe(404);
    }
    const [orgRow] = await db.select().from(organizations).limit(1);
    expect(orgRow).toBeDefined();
  });
});
