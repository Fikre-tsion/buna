import { z } from 'zod';
import { minorToDecimalString } from '@/lib/format';
import { AppError } from '@/lib/domain/errors';
import { isSafeCheckoutUrl, safeOutboundFetch, withRetryGet } from '@/lib/security/http';
import {
  decimalStringToMinor,
  sha256Hex,
  verifyConstantTimeHmacHex,
  type InitiateCheckoutInput,
  type InitiateCheckoutResult,
  type PaymentRailAdapter,
  type ServerVerifyResult,
  type VerifiedWebhookEvent,
} from './adapter';

const ChapaInitResponseSchema = z.object({
  status: z.string(),
  message: z.string().optional(),
  data: z.object({
    checkout_url: z.string().url(),
  }),
});

const ChapaVerifyResponseSchema = z.object({
  status: z.string(),
  data: z.object({
    tx_ref: z.string(),
    status: z.string(),
    amount: z.union([z.string(), z.number()]),
    currency: z.string(),
    charge: z.union([z.string(), z.number()]).optional().nullable(),
  }),
});

const ChapaWebhookSchema = z.object({
  tx_ref: z.string().min(1),
  status: z.string().min(1),
  amount: z.union([z.string(), z.number()]),
  currency: z.string().min(3),
  event: z.string().optional(),
  reference: z.string().optional(),
  charge: z.union([z.string(), z.number()]).optional().nullable(),
});

export interface ChapaAdapterOptions {
  secretKey?: string;
  webhookSecret?: string;
  mode?: 'sandbox' | 'live';
  s2sMockFn?: (txRef: string) => Promise<ServerVerifyResult>;
}

export class ChapaAdapter implements PaymentRailAdapter {
  readonly provider = 'chapa' as const;
  private readonly secretKey: string;
  private readonly webhookSecret: string;
  private readonly mode: 'sandbox' | 'live';
  private readonly s2sMockFn?: (txRef: string) => Promise<ServerVerifyResult>;

  constructor(options: ChapaAdapterOptions = {}) {
    this.secretKey = options.secretKey ?? process.env.CHAPA_SECRET_KEY ?? '';
    this.webhookSecret = options.webhookSecret ?? process.env.CHAPA_WEBHOOK_SECRET ?? '';
    this.mode = options.mode ?? (process.env.CHAPA_MODE === 'live' ? 'live' : 'sandbox');
    this.s2sMockFn = options.s2sMockFn;
  }

  private hasLiveKey(): boolean {
    return Boolean(
      this.secretKey &&
        this.secretKey.length >= 16 &&
        !this.secretKey.includes('<REDACTED>'),
    );
  }

  async initiate(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult> {
    if (input.lane !== 'A_LOCAL_ETB' || input.currency !== 'ETB') {
      throw new AppError(
        'STRIPE_CURRENCY_LANE_MISMATCH',
        422,
        'Chapa handles Lane A ETB orders only',
      );
    }

    const expiresAt = new Date(Date.now() + 60 * 60_000);

    // Sandbox simulation when real Chapa API key is not configured
    if (!this.hasLiveKey() && this.mode !== 'live') {
      return {
        provider: 'chapa',
        providerTxRef: input.providerTxRef,
        providerPaymentId: `chapa_sbx_${input.providerTxRef}`,
        checkoutUrl: `${input.returnUrl}?provider=chapa&sandbox=1&tx_ref=${encodeURIComponent(input.providerTxRef)}`,
        expiresAt,
      };
    }

    if (!this.hasLiveKey()) {
      throw new AppError('PROVIDER_ERROR', 503, 'Chapa credentials are not configured');
    }

    const res = await safeOutboundFetch('https://api.chapa.co/v1/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: minorToDecimalString(input.amountMinor),
        currency: 'ETB',
        email: input.customer.email,
        first_name: input.customer.firstName,
        last_name: input.customer.lastName,
        phone_number: input.customer.phoneE164,
        tx_ref: input.providerTxRef,
        callback_url: input.webhookUrl,
        return_url: input.returnUrl,
        customization: {
          title: input.title.slice(0, 16),
          description: input.description.slice(0, 100),
        },
      }),
    });

    if (!res.ok) {
      throw new AppError('PROVIDER_ERROR', 502, `Chapa initialize failed (${res.status})`);
    }
    const parsed = ChapaInitResponseSchema.parse(await res.json());
    if (parsed.status.toLowerCase() !== 'success') {
      throw new AppError('PROVIDER_ERROR', 502, 'Chapa rejected initialization request');
    }
    if (!isSafeCheckoutUrl(parsed.data.checkout_url)) {
      throw new AppError('PROVIDER_ERROR', 502, 'Chapa returned disallowed checkout URL');
    }

    return {
      provider: 'chapa',
      providerTxRef: input.providerTxRef,
      providerPaymentId: input.providerTxRef,
      checkoutUrl: parsed.data.checkout_url,
      expiresAt,
    };
  }

  async verifyWebhook(rawBody: Buffer, headers: Headers): Promise<VerifiedWebhookEvent> {
    const signature = headers.get('x-chapa-signature') ?? headers.get('chapa-signature');
    if (!verifyConstantTimeHmacHex(rawBody, signature, this.webhookSecret)) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Invalid Chapa webhook signature');
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid Chapa webhook JSON');
    }

    const parsed = ChapaWebhookSchema.parse(rawJson);
    if (parsed.currency.toUpperCase() !== 'ETB') {
      throw new AppError('AMOUNT_CURRENCY_MISMATCH', 409, 'Unexpected Chapa webhook currency');
    }

    const statusRaw = parsed.status.toLowerCase();
    const mappedStatus: VerifiedWebhookEvent['status'] =
      statusRaw === 'success'
        ? 'succeeded'
        : statusRaw === 'refunded'
          ? 'refunded'
          : 'failed';

    const providerEventId =
      parsed.reference?.trim() || `${parsed.tx_ref}:${parsed.event ?? statusRaw}`;

    return {
      provider: 'chapa',
      providerEventId,
      providerTxRef: parsed.tx_ref,
      eventType: parsed.event ?? `charge.${statusRaw}`,
      status: mappedStatus,
      amountMinor: decimalStringToMinor(parsed.amount),
      currency: 'ETB',
      actualPspFeeMinor:
        parsed.charge !== null && parsed.charge !== undefined
          ? decimalStringToMinor(parsed.charge)
          : null,
      rawPayload: rawJson as Record<string, unknown>,
      payloadSha256: sha256Hex(rawBody),
      rawVerified: true,
    };
  }

  async verifyTransactionS2S(providerTxRef: string): Promise<ServerVerifyResult> {
    if (this.s2sMockFn) {
      return this.s2sMockFn(providerTxRef);
    }

    if (!this.hasLiveKey() && this.mode !== 'live') {
      throw new AppError(
        'PROVIDER_ERROR',
        503,
        'Chapa live secret key required for S2S verification in non-mocked mode',
      );
    }

    const res = await withRetryGet(() =>
      safeOutboundFetch(
        `https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(providerTxRef)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${this.secretKey}` },
        },
      ),
    );

    if (!res.ok) {
      throw new AppError('PROVIDER_ERROR', 502, `Chapa verify failed (${res.status})`);
    }
    const parsed = ChapaVerifyResponseSchema.parse(await res.json());
    const ok = parsed.status.toLowerCase() === 'success' && parsed.data.status.toLowerCase() === 'success';
    const rawCur = parsed.data.currency.trim().toUpperCase();
    if (rawCur !== 'ETB' && rawCur !== 'USD') {
      throw new AppError(
        'AMOUNT_CURRENCY_MISMATCH',
        409,
        `Unexpected Chapa S2S currency: ${rawCur}`,
      );
    }
    const currency: 'ETB' | 'USD' = rawCur;

    return {
      verified: ok && parsed.data.tx_ref === providerTxRef,
      providerTxRef: parsed.data.tx_ref,
      status: ok
        ? 'succeeded'
        : parsed.data.status.toLowerCase() === 'pending'
          ? 'pending'
          : 'failed',
      amountMinor: decimalStringToMinor(parsed.data.amount),
      currency,
      actualPspFeeMinor:
        parsed.data.charge !== null && parsed.data.charge !== undefined
          ? decimalStringToMinor(parsed.data.charge)
          : null,
      rawProviderStatus: parsed.data.status,
    };
  }
}
