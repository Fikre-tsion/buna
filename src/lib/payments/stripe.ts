import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError } from '@/lib/domain/errors';
import { isSafeCheckoutUrl, safeOutboundFetch } from '@/lib/security/http';
import {
  sha256Hex,
  type InitiateCheckoutInput,
  type InitiateCheckoutResult,
  type PaymentRailAdapter,
  type ServerVerifyResult,
  type VerifiedWebhookEvent,
} from './adapter';

export const STRIPE_ALLOWED_LANES = new Set(['B1_SAMPLE_USD', 'B1_EUDR_USD', 'B1_SAAS_USD']);
export const STRIPE_TOLERANCE_SECONDS = 300;

export function isStripeUsdEnabled(): boolean {
  return process.env.ENABLE_STRIPE_USD === 'true';
}

export function assertStripeAllowedForLane(lane: string, currency: string): void {
  // SEC-01: Unconditionally block green wholesale lots from Stripe, EVEN when flag is true.
  if (lane === 'B2_GREEN_LOT') {
    throw new AppError(
      'STRIPE_BLOCKED_FOR_GREEN_LOT',
      422,
      'Green coffee wholesale lots (Lane B2) cannot be settled via Stripe; use bank wire/CAD/LC.',
    );
  }
  if (!STRIPE_ALLOWED_LANES.has(lane) || currency !== 'USD') {
    throw new AppError(
      'STRIPE_CURRENCY_LANE_MISMATCH',
      422,
      'Stripe is restricted to Lane B1 USD sample boxes, EUDR dossiers, and SaaS fees.',
    );
  }
  if (!isStripeUsdEnabled()) {
    throw new AppError(
      'STRIPE_USD_DISABLED',
      422,
      'USD Stripe checkout is disabled pending foreign-entity legal opinion (ENABLE_STRIPE_USD=false).',
    );
  }
}

const StripeSessionResponseSchema = z.object({
  id: z.string(),
  url: z.string().url().nullable(),
});

const StripeWebhookEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({
    object: z.record(z.unknown()),
  }),
});

export function verifyStripeSignature(
  rawBody: Buffer,
  sigHeader: string | null | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): void {
  if (!sigHeader || !secret || secret.includes('<REDACTED>')) {
    throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Missing Stripe signature or secret');
  }

  let timestamp: number | null = null;
  const v1Sigs: string[] = [];

  for (const part of sigHeader.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't' && /^\d+$/.test(val)) {
      timestamp = Number(val);
    } else if (key === 'v1' && /^[0-9a-fA-F]{64}$/.test(val)) {
      v1Sigs.push(val.toLowerCase());
    }
  }

  if (timestamp === null || v1Sigs.length === 0) {
    throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Malformed Stripe-Signature header');
  }
  if (Math.abs(nowSec - timestamp) > STRIPE_TOLERANCE_SECONDS) {
    throw new AppError(
      'WEBHOOK_TIMESTAMP_EXPIRED',
      401,
      'Stripe webhook timestamp exceeds 300s replay window',
    );
  }

  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(signedPayload, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  const matched = v1Sigs.some((sigHex) => {
    const sigBuf = Buffer.from(sigHex, 'hex');
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
  });

  if (!matched) {
    throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Stripe webhook signature mismatch');
  }
}

export interface StripeAdapterOptions {
  secretKey?: string;
  webhookSecret?: string;
  nowSecFn?: () => number;
}

export class StripeAdapter implements PaymentRailAdapter {
  readonly provider = 'stripe' as const;
  private readonly secretKey: string;
  private readonly webhookSecret: string;
  private readonly nowSecFn: () => number;

  constructor(options: StripeAdapterOptions = {}) {
    this.secretKey = options.secretKey ?? process.env.STRIPE_SECRET_KEY ?? '';
    this.webhookSecret = options.webhookSecret ?? process.env.STRIPE_WEBHOOK_SECRET ?? '';
    this.nowSecFn = options.nowSecFn ?? (() => Math.floor(Date.now() / 1000));
  }

  async initiate(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult> {
    assertStripeAllowedForLane(input.lane, input.currency);

    if (input.amountMinor > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new AppError('VALIDATION_ERROR', 422, 'Amount exceeds safe Stripe integer bounds');
    }

    const expiresAt = new Date(Date.now() + 30 * 60_000);
    const hasLiveKey = Boolean(
      this.secretKey &&
        this.secretKey.length >= 16 &&
        !this.secretKey.includes('<REDACTED>'),
    );

    if (!hasLiveKey && process.env.NODE_ENV !== 'production') {
      return {
        provider: 'stripe',
        providerTxRef: input.providerTxRef,
        providerPaymentId: `cs_test_${input.providerTxRef}`,
        checkoutUrl: `${input.returnUrl}?provider=stripe&sandbox=1&tx_ref=${encodeURIComponent(input.providerTxRef)}`,
        expiresAt,
      };
    }

    if (!hasLiveKey) {
      throw new AppError('PROVIDER_ERROR', 503, 'Stripe API key not configured');
    }

    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', `${input.returnUrl}?provider=stripe&session_id={CHECKOUT_SESSION_ID}`);
    form.set('cancel_url', `${input.returnUrl}?provider=stripe&cancelled=1`);
    form.set('client_reference_id', input.orderId);
    form.set('metadata[provider_tx_ref]', input.providerTxRef);
    form.set('metadata[order_number]', input.orderNumber);
    form.set('metadata[lane]', input.lane);
    form.set('line_items[0][price_data][currency]', 'usd');
    form.set('line_items[0][price_data][unit_amount]', input.amountMinor.toString());
    form.set('line_items[0][price_data][product_data][name]', input.title.slice(0, 120));
    form.set('line_items[0][quantity]', '1');

    const res = await safeOutboundFetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': input.idempotencyKey,
      },
      body: form.toString(),
    });

    if (!res.ok) {
      throw new AppError('PROVIDER_ERROR', 502, `Stripe session creation failed (${res.status})`);
    }
    const parsed = StripeSessionResponseSchema.parse(await res.json());
    if (parsed.url && !isSafeCheckoutUrl(parsed.url)) {
      throw new AppError('PROVIDER_ERROR', 502, 'Stripe returned disallowed checkout URL');
    }
    return {
      provider: 'stripe',
      providerTxRef: input.providerTxRef,
      providerPaymentId: parsed.id,
      checkoutUrl: parsed.url,
      expiresAt,
    };
  }

  async verifyWebhook(rawBody: Buffer, headers: Headers): Promise<VerifiedWebhookEvent> {
    if (!isStripeUsdEnabled()) {
      throw new AppError('STRIPE_USD_DISABLED', 503, 'Stripe webhooks are disabled');
    }

    const sig = headers.get('stripe-signature');
    verifyStripeSignature(rawBody, sig, this.webhookSecret, this.nowSecFn());

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid Stripe webhook JSON');
    }
    const event = StripeWebhookEventSchema.parse(rawJson);
    const obj = event.data.object;
    const metadata =
      obj.metadata && typeof obj.metadata === 'object'
        ? (obj.metadata as Record<string, unknown>)
        : {};

    const providerTxRef =
      (typeof metadata.provider_tx_ref === 'string' && metadata.provider_tx_ref) ||
      (typeof obj.id === 'string' ? obj.id : '');
    if (!providerTxRef) {
      throw new AppError('VALIDATION_ERROR', 422, 'Stripe event missing provider_tx_ref');
    }

    const rawCur = typeof obj.currency === 'string' ? obj.currency.trim().toUpperCase() : '';
    if (rawCur !== 'USD' && rawCur !== 'ETB') {
      throw new AppError(
        'AMOUNT_CURRENCY_MISMATCH',
        409,
        `Unexpected Stripe webhook currency: ${rawCur || 'MISSING'}`,
      );
    }
    const currency: 'USD' | 'ETB' = rawCur;

    const rawAmountNum =
      typeof obj.amount_total === 'number'
        ? obj.amount_total
        : typeof obj.amount_refunded === 'number'
          ? obj.amount_refunded
          : typeof obj.amount === 'number'
            ? obj.amount
            : null;
    if (
      rawAmountNum === null ||
      !Number.isSafeInteger(rawAmountNum) ||
      rawAmountNum < 0
    ) {
      throw new AppError('AMOUNT_CURRENCY_MISMATCH', 409, 'Invalid Stripe integer amount');
    }
    const amountRaw = BigInt(rawAmountNum);

    let status: VerifiedWebhookEvent['status'] = 'failed';
    if (event.type === 'checkout.session.completed') {
      // F-02: Only treat checkout.session.completed as succeeded when actually paid.
      const paymentStatus =
        typeof obj.payment_status === 'string' ? obj.payment_status.toLowerCase() : '';
      if (paymentStatus !== 'paid') {
        throw new AppError(
          'VALIDATION_ERROR',
          202,
          'Stripe session completed with unpaid status; awaiting async payment confirmation',
        );
      }
      status = 'succeeded';
    } else if (event.type === 'checkout.session.async_payment_succeeded') {
      status = 'succeeded';
    } else if (event.type === 'charge.refunded') {
      status = 'refunded';
    } else if (event.type === 'charge.dispute.created') {
      status = 'disputed';
    }

    return {
      provider: 'stripe',
      providerEventId: event.id,
      providerTxRef,
      eventType: event.type,
      status,
      amountMinor: amountRaw,
      currency,
      actualPspFeeMinor: null,
      rawPayload: rawJson as Record<string, unknown>,
      payloadSha256: sha256Hex(rawBody),
      rawVerified: true,
    };
  }

  async verifyTransactionS2S(providerTxRef: string): Promise<ServerVerifyResult> {
    return {
      verified: true,
      providerTxRef,
      status: 'pending',
      amountMinor: 0n,
      currency: 'USD',
      actualPspFeeMinor: null,
      rawProviderStatus: 'webhook_verified_hmac',
    };
  }
}
