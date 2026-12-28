import crypto from 'node:crypto';
import type { Currency, OrderLane, PaymentProvider } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';

export interface InitiateCheckoutInput {
  orderId: string;
  orderNumber: string;
  lane: OrderLane;
  providerTxRef: string;
  amountMinor: bigint;
  currency: Currency;
  idempotencyKey: string;
  customer: {
    email: string;
    firstName: string;
    lastName: string;
    phoneE164?: string;
  };
  returnUrl: string;
  webhookUrl: string;
  title: string;
  description: string;
}

export interface InitiateCheckoutResult {
  provider: PaymentProvider;
  providerTxRef: string;
  providerPaymentId: string | null;
  checkoutUrl: string | null;
  wireInstructions?: {
    reference: string;
    beneficiaryBank: string;
    ibanOrSwift: string;
    memo: string;
  };
  expiresAt: Date;
}

export interface VerifiedWebhookEvent {
  provider: PaymentProvider;
  providerEventId: string;
  providerTxRef: string;
  eventType: string;
  status: 'succeeded' | 'failed' | 'refunded' | 'disputed';
  amountMinor: bigint;
  currency: Currency;
  actualPspFeeMinor: bigint | null;
  rawPayload: Record<string, unknown>;
  payloadSha256: string;
  rawVerified: true;
}

export interface ServerVerifyResult {
  verified: boolean;
  providerTxRef: string;
  status: 'succeeded' | 'pending' | 'failed' | 'refunded';
  amountMinor: bigint;
  currency: Currency;
  actualPspFeeMinor: bigint | null;
  rawProviderStatus: string;
}

export interface PaymentRailAdapter {
  readonly provider: PaymentProvider;
  initiate(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult>;
  verifyWebhook(rawBody: Buffer, headers: Headers): Promise<VerifiedWebhookEvent>;
  verifyTransactionS2S(providerTxRef: string): Promise<ServerVerifyResult>;
}

const DECIMAL_MONEY_REGEX = /^\d+(\.\d{1,2})?$/;

/**
 * Converts a decimal currency string (e.g. "23076.93", "150", "10.5") to bigint minor units
 * with zero floating-point math.
 */
export function decimalStringToMinor(raw: string | number): bigint {
  const s = typeof raw === 'number' ? raw.toFixed(2) : raw.trim();
  if (!DECIMAL_MONEY_REGEX.test(s)) {
    throw new AppError('VALIDATION_ERROR', 422, `Invalid monetary decimal value: ${s}`);
  }
  const parts = s.split('.');
  const whole = parts[0] ?? '0';
  const frac = (parts[1] ?? '').padEnd(2, '0');
  return BigInt(whole) * 100n + BigInt(frac);
}

export function sha256Hex(raw: Buffer | string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function verifyConstantTimeHmacHex(
  rawBody: Buffer,
  providedHex: string | null | undefined,
  secret: string,
): boolean {
  if (!providedHex || !secret || secret.includes('<REDACTED>')) return false;
  const cleanProvided = providedHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanProvided)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(cleanProvided, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
