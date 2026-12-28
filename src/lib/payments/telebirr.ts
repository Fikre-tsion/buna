import crypto from 'node:crypto';
import { z } from 'zod';
import { minorToDecimalString } from '@/lib/format';
import { AppError } from '@/lib/domain/errors';
import { safeOutboundFetch, withRetryGet } from '@/lib/security/http';
import {
  decimalStringToMinor,
  sha256Hex,
  type InitiateCheckoutInput,
  type InitiateCheckoutResult,
  type PaymentRailAdapter,
  type ServerVerifyResult,
  type VerifiedWebhookEvent,
} from './adapter';

const TelebirrWebhookSchema = z.object({
  merch_order_id: z.string().min(1),
  trade_status: z.string().min(1),
  total_amount: z.union([z.string(), z.number()]),
  trans_currency: z.string().min(3),
  payment_order_id: z.string().optional(),
  sign: z.string().min(1),
  sign_type: z.string().optional(),
});

function flattenForCanonicalSort(
  obj: Record<string, unknown>,
  target: Array<[string, string]> = [],
): Array<[string, string]> {
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'sign' || k === 'sign_type' || v === undefined || v === null) continue;
    if (typeof v === 'object' && !Array.isArray(v)) {
      flattenForCanonicalSort(v as Record<string, unknown>, target);
    } else {
      target.push([k, String(v)]);
    }
  }
  return target;
}

export function buildTelebirrCanonicalString(payload: Record<string, unknown>): string {
  return flattenForCanonicalSort(payload)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

export interface TelebirrAdapterOptions {
  mode?: 'mock' | 'live';
  appKey?: string;
  appSecret?: string;
  publicKeyPem?: string;
  privateKeyPem?: string;
  s2sMockFn?: (txRef: string) => Promise<ServerVerifyResult>;
}

export class TelebirrAdapter implements PaymentRailAdapter {
  readonly provider = 'telebirr' as const;
  private readonly mode: 'mock' | 'live';
  private readonly appKey: string;
  private readonly appSecret: string;
  private readonly publicKeyPem: string;
  private readonly privateKeyPem: string;
  private readonly s2sMockFn?: (txRef: string) => Promise<ServerVerifyResult>;
  private tokenCache?: { token: string; expiresAtMs: number };

  constructor(options: TelebirrAdapterOptions = {}) {
    this.mode = options.mode ?? (process.env.TELEBIRR_MODE === 'live' ? 'live' : 'mock');
    this.appKey = options.appKey ?? process.env.TELEBIRR_APP_KEY ?? '';
    this.appSecret = options.appSecret ?? process.env.TELEBIRR_APP_SECRET ?? '';
    this.publicKeyPem = options.publicKeyPem ?? process.env.TELEBIRR_PUBLIC_KEY ?? '';
    this.privateKeyPem = options.privateKeyPem ?? process.env.TELEBIRR_PRIVATE_KEY ?? '';
    this.s2sMockFn = options.s2sMockFn;
  }

  private getBaseUrl(): string {
    return process.env.NODE_ENV === 'production'
      ? 'https://superapp.ethiomobilemoney.et:38443/apiaccess/payment/gateway'
      : 'https://developerportal.ethiotelecom.et:38443/apiaccess/payment/gateway';
  }

  private async getFabricToken(): Promise<string> {
    if (this.tokenCache && this.tokenCache.expiresAtMs > Date.now() + 60_000) {
      return this.tokenCache.token;
    }
    const res = await safeOutboundFetch(`${this.getBaseUrl()}/payment/v1/token/applyFabricToken`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-APP-Key': this.appKey,
      },
      body: JSON.stringify({ appSecret: this.appSecret }),
    });
    if (!res.ok) {
      throw new AppError('PROVIDER_ERROR', 502, `Telebirr token request failed (${res.status})`);
    }
    const data = (await res.json()) as { token?: string };
    if (!data.token) {
      throw new AppError('PROVIDER_ERROR', 502, 'Telebirr token response missing token');
    }
    const normalized = data.token.startsWith('Bearer ') ? data.token : `Bearer ${data.token}`;
    this.tokenCache = { token: normalized, expiresAtMs: Date.now() + 50 * 60_000 };
    return normalized;
  }

  private signRsa(canonical: string): string {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(canonical, 'utf8');
    signer.end();
    return signer.sign(this.privateKeyPem, 'base64');
  }

  async initiate(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult> {
    if (input.lane !== 'A_LOCAL_ETB' || input.currency !== 'ETB') {
      throw new AppError(
        'STRIPE_CURRENCY_LANE_MISMATCH',
        422,
        'Telebirr handles Lane A ETB orders only',
      );
    }

    const expiresAt = new Date(Date.now() + 120 * 60_000);

    if (this.mode === 'mock') {
      return {
        provider: 'telebirr',
        providerTxRef: input.providerTxRef,
        providerPaymentId: `tb_mock_${input.providerTxRef}`,
        checkoutUrl: `${input.returnUrl}?provider=telebirr&mock=1&tx_ref=${encodeURIComponent(input.providerTxRef)}`,
        expiresAt,
      };
    }

    if (!this.appKey || !this.appSecret || !this.privateKeyPem) {
      throw new AppError('PROVIDER_ERROR', 503, 'Telebirr live credentials not configured');
    }

    const token = await this.getFabricToken();
    const bodyBase: Record<string, unknown> = {
      timestamp: String(Math.floor(Date.now() / 1000)),
      nonce_str: crypto.randomBytes(16).toString('hex'),
      method: 'payment.preorder',
      version: '1.0',
      biz_content: {
        merch_order_id: input.providerTxRef,
        trade_type: 'Checkout',
        title: input.title.slice(0, 64),
        total_amount: minorToDecimalString(input.amountMinor),
        trans_currency: 'ETB',
        timeout_express: '120m',
        notify_url: input.webhookUrl,
        redirect_url: input.returnUrl,
        business_type: 'BuyGoods',
      },
    };
    const sign = this.signRsa(buildTelebirrCanonicalString(bodyBase));

    const res = await safeOutboundFetch(`${this.getBaseUrl()}/payment/v1/merchant/preOrder`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-APP-Key': this.appKey,
        Authorization: token,
      },
      body: JSON.stringify({ ...bodyBase, sign, sign_type: 'SHA256WithRSA' }),
    });

    if (!res.ok) {
      throw new AppError('PROVIDER_ERROR', 502, `Telebirr preOrder failed (${res.status})`);
    }
    const json = (await res.json()) as { biz_content?: { prepay_id?: string; raw_request?: string } };
    return {
      provider: 'telebirr',
      providerTxRef: input.providerTxRef,
      providerPaymentId: json.biz_content?.prepay_id ?? null,
      checkoutUrl: json.biz_content?.raw_request
        ? `${input.returnUrl}?provider=telebirr&prepay_id=${encodeURIComponent(json.biz_content.prepay_id ?? '')}`
        : null,
      expiresAt,
    };
  }

  async verifyWebhook(rawBody: Buffer, _headers: Headers): Promise<VerifiedWebhookEvent> {
    void _headers;
    if (!this.publicKeyPem || this.publicKeyPem.includes('<REDACTED>')) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Telebirr public key not configured');
    }

    let rawJson: Record<string, unknown>;
    try {
      rawJson = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid Telebirr webhook JSON');
    }

    const parsed = TelebirrWebhookSchema.parse(rawJson);
    if (parsed.sign_type && parsed.sign_type !== 'SHA256WithRSA') {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Unsupported Telebirr signature algorithm');
    }
    const canonical = buildTelebirrCanonicalString(rawJson);

    let signatureOk = false;
    try {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(canonical, 'utf8');
      verifier.end();
      signatureOk = verifier.verify(this.publicKeyPem, parsed.sign, 'base64');
    } catch {
      signatureOk = false;
    }

    if (!signatureOk) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 401, 'Invalid Telebirr RSA-SHA256 signature');
    }

    if (parsed.trans_currency.toUpperCase() !== 'ETB') {
      throw new AppError('AMOUNT_CURRENCY_MISMATCH', 409, 'Unexpected Telebirr webhook currency');
    }

    const trade = parsed.trade_status.toUpperCase();
    const status: VerifiedWebhookEvent['status'] =
      trade === 'PAY_SUCCESS' || trade === 'COMPLETED'
        ? 'succeeded'
        : trade === 'REFUNDED'
          ? 'refunded'
          : 'failed';

    return {
      provider: 'telebirr',
      providerEventId: parsed.payment_order_id ?? `${parsed.merch_order_id}:${trade}`,
      providerTxRef: parsed.merch_order_id,
      eventType: `telebirr.${trade.toLowerCase()}`,
      status,
      amountMinor: decimalStringToMinor(parsed.total_amount),
      currency: 'ETB',
      actualPspFeeMinor: null,
      rawPayload: rawJson,
      payloadSha256: sha256Hex(rawBody),
      rawVerified: true,
    };
  }

  async verifyTransactionS2S(providerTxRef: string): Promise<ServerVerifyResult> {
    if (this.s2sMockFn) {
      return this.s2sMockFn(providerTxRef);
    }

    if (this.mode === 'mock') {
      throw new AppError(
        'PROVIDER_ERROR',
        503,
        'Telebirr mock mode requires s2sMockFn for S2S verification',
      );
    }

    const token = await this.getFabricToken();
    const bodyBase: Record<string, unknown> = {
      timestamp: String(Math.floor(Date.now() / 1000)),
      nonce_str: crypto.randomBytes(16).toString('hex'),
      method: 'payment.queryorder',
      version: '1.0',
      biz_content: {
        merch_order_id: providerTxRef,
      },
    };
    const sign = this.signRsa(buildTelebirrCanonicalString(bodyBase));

    const res = await withRetryGet(() =>
      safeOutboundFetch(`${this.getBaseUrl()}/payment/v1/merchant/queryOrder`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-APP-Key': this.appKey,
          Authorization: token,
        },
        body: JSON.stringify({ ...bodyBase, sign, sign_type: 'SHA256WithRSA' }),
      }),
    );
    if (!res.ok) {
      throw new AppError('PROVIDER_ERROR', 502, `Telebirr queryOrder failed (${res.status})`);
    }
    const json = (await res.json()) as {
      biz_content?: {
        merch_order_id?: string;
        trade_status?: string;
        total_amount?: string;
        trans_currency?: string;
      };
    };
    const biz = json.biz_content;
    const trade = (biz?.trade_status ?? 'UNKNOWN').toUpperCase();
    const ok =
      (trade === 'PAY_SUCCESS' || trade === 'COMPLETED') && biz?.merch_order_id === providerTxRef;

    const rawCur = (biz?.trans_currency ?? '').trim().toUpperCase();
    if (rawCur !== 'ETB' && rawCur !== 'USD') {
      throw new AppError(
        'AMOUNT_CURRENCY_MISMATCH',
        409,
        `Unexpected Telebirr S2S currency: ${rawCur || 'MISSING'}`,
      );
    }
    const currency: 'ETB' | 'USD' = rawCur;

    return {
      verified: ok,
      providerTxRef: biz?.merch_order_id ?? providerTxRef,
      status: ok ? 'succeeded' : trade === 'WAIT_PAY' ? 'pending' : 'failed',
      amountMinor: decimalStringToMinor(biz?.total_amount ?? '0'),
      currency,
      actualPspFeeMinor: null,
      rawProviderStatus: trade,
    };
  }
}
