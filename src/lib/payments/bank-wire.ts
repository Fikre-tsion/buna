import crypto from 'node:crypto';
import { AppError } from '@/lib/domain/errors';
import type {
  InitiateCheckoutInput,
  InitiateCheckoutResult,
  PaymentRailAdapter,
  ServerVerifyResult,
  VerifiedWebhookEvent,
} from './adapter';

export function generateWireReference(now: Date = new Date()): string {
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `KF-WR-${ym}-${suffix}`;
}

export class BankWireAdapter implements PaymentRailAdapter {
  readonly provider = 'bank_wire' as const;

  async initiate(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult> {
    if (input.lane !== 'B2_GREEN_LOT' && input.lane !== 'A_LOCAL_ETB') {
      throw new AppError(
        'STRIPE_CURRENCY_LANE_MISMATCH',
        422,
        'Bank wire settlement supports Lane B2 green lots and Lane A local bank transfers only',
      );
    }

    const reference = input.providerTxRef.startsWith('KF-WR-')
      ? input.providerTxRef
      : generateWireReference();

    return {
      provider: 'bank_wire',
      providerTxRef: reference,
      providerPaymentId: reference,
      checkoutUrl: null,
      wireInstructions: {
        reference,
        beneficiaryBank: 'Commercial Bank of Ethiopia [needs partner real bank details]',
        ibanOrSwift: 'CBETETAAXXX [needs partner real SWIFT/account]',
        memo: `${input.orderNumber} / ${reference}`,
      },
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    };
  }

  async verifyWebhook(_rawBody: Buffer, _headers: Headers): Promise<VerifiedWebhookEvent> {
    void _rawBody;
    void _headers;
    throw new AppError(
      'FORBIDDEN',
      403,
      'Bank wires are manually verified by OPS_ADMIN; automated webhooks are disabled.',
    );
  }

  async verifyTransactionS2S(providerTxRef: string): Promise<ServerVerifyResult> {
    return {
      verified: false,
      providerTxRef,
      status: 'pending',
      amountMinor: 0n,
      currency: 'USD',
      actualPspFeeMinor: null,
      rawProviderStatus: 'AWAITING_MANUAL_OPS_VERIFY',
    };
  }
}
