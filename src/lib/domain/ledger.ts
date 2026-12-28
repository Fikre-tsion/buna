import type { Currency } from '@/lib/contracts';
import { AppError } from './errors';

export type LedgerAccount =
  | 'psp_clearing_etb'
  | 'psp_clearing_usd'
  | 'merchant_settlement_payable_etb'
  | 'merchant_settlement_payable_usd'
  | 'psp_fee_payable_etb'
  | 'psp_fee_payable_usd'
  | 'platform_fee_revenue_etb'
  | 'platform_fee_revenue_usd'
  | 'platform_ar_usd'
  | 'platform_ar_etb'
  | 'saas_revenue_etb'
  | 'saas_revenue_usd'
  | 'wire_memo_receivable_usd'
  | 'exporter_fx_retention_memo_usd'
  | 'exporter_etb_conversion_memo_usd'
  | 'rounding_variance_etb'
  | 'rounding_variance_usd';

export type LedgerEntryType =
  | 'PAYMENT_SETTLED'
  | 'PLATFORM_FEE'
  | 'WIRE_NBE_MEMO'
  | 'SAAS_INVOICE'
  | 'REFUND'
  | 'RECON_ADJ';

export interface LedgerLine {
  account: LedgerAccount;
  currency: Currency;
  debitMinor: bigint;
  creditMinor: bigint;
  entryType: LedgerEntryType;
  orgId: string;
  memo: string;
}

/**
 * Enforces XOR debit/credit positivity and exact per-currency balance before DB write.
 */
export function assertBalancedJournal(lines: LedgerLine[]): void {
  if (lines.length < 2) {
    throw new AppError('UNBALANCED_JOURNAL', 500, 'Journal requires at least two entries');
  }
  const totals = new Map<Currency, { debit: bigint; credit: bigint }>();

  for (const line of lines) {
    if (line.debitMinor < 0n || line.creditMinor < 0n) {
      throw new AppError('UNBALANCED_JOURNAL', 500, 'Negative ledger amount forbidden');
    }
    const isDebit = line.debitMinor > 0n;
    const isCredit = line.creditMinor > 0n;
    if (isDebit === isCredit) {
      throw new AppError(
        'UNBALANCED_JOURNAL',
        500,
        `Ledger line for ${line.account} must have exactly one positive side (XOR)`,
      );
    }
    const acc = totals.get(line.currency) ?? { debit: 0n, credit: 0n };
    acc.debit += line.debitMinor;
    acc.credit += line.creditMinor;
    totals.set(line.currency, acc);
  }

  for (const [currency, sum] of totals) {
    if (sum.debit !== sum.credit) {
      throw new AppError(
        'UNBALANCED_JOURNAL',
        500,
        `Unbalanced ${currency} journal: debit=${sum.debit.toString()} credit=${sum.credit.toString()}`,
      );
    }
  }
}

export function buildSettlementJournal(input: {
  currency: Currency;
  sellerOrgId: string;
  platformOrgId: string;
  totalChargedMinor: bigint;
  platformFeeMinor: bigint;
  pspFeeMinor: bigint;
  merchantNetMinor: bigint;
  orderNumber: string;
}): LedgerLine[] {
  const isEtb = input.currency === 'ETB';
  const clearingAcct: LedgerAccount = isEtb ? 'psp_clearing_etb' : 'psp_clearing_usd';
  const merchantAcct: LedgerAccount = isEtb
    ? 'merchant_settlement_payable_etb'
    : 'merchant_settlement_payable_usd';
  const pspFeeAcct: LedgerAccount = isEtb ? 'psp_fee_payable_etb' : 'psp_fee_payable_usd';
  const revAcct: LedgerAccount = isEtb ? 'platform_fee_revenue_etb' : 'platform_fee_revenue_usd';
  const varAcct: LedgerAccount = isEtb ? 'rounding_variance_etb' : 'rounding_variance_usd';

  const lines: LedgerLine[] = [
    {
      account: clearingAcct,
      currency: input.currency,
      debitMinor: input.totalChargedMinor,
      creditMinor: 0n,
      entryType: 'PAYMENT_SETTLED',
      orgId: input.platformOrgId,
      memo: `PSP settlement ${input.orderNumber}`,
    },
  ];

  if (input.merchantNetMinor > 0n) {
    lines.push({
      account: merchantAcct,
      currency: input.currency,
      debitMinor: 0n,
      creditMinor: input.merchantNetMinor,
      entryType: 'PAYMENT_SETTLED',
      orgId: input.sellerOrgId,
      memo: `Net payable ${input.orderNumber}`,
    });
  }
  if (input.pspFeeMinor > 0n) {
    lines.push({
      account: pspFeeAcct,
      currency: input.currency,
      debitMinor: 0n,
      creditMinor: input.pspFeeMinor,
      entryType: 'PAYMENT_SETTLED',
      orgId: input.platformOrgId,
      memo: `PSP fee ${input.orderNumber}`,
    });
  }
  if (input.platformFeeMinor > 0n) {
    lines.push({
      account: revAcct,
      currency: input.currency,
      debitMinor: 0n,
      creditMinor: input.platformFeeMinor,
      entryType: 'PAYMENT_SETTLED',
      orgId: input.platformOrgId,
      memo: `Platform fee ${input.orderNumber}`,
    });
  }

  const creditSum = input.merchantNetMinor + input.pspFeeMinor + input.platformFeeMinor;
  const variance = input.totalChargedMinor - creditSum;
  if (variance > 0n) {
    lines.push({
      account: varAcct,
      currency: input.currency,
      debitMinor: 0n,
      creditMinor: variance,
      entryType: 'PAYMENT_SETTLED',
      orgId: input.platformOrgId,
      memo: `Rounding variance ${input.orderNumber}`,
    });
  } else if (variance < 0n) {
    lines.push({
      account: varAcct,
      currency: input.currency,
      debitMinor: -variance,
      creditMinor: 0n,
      entryType: 'PAYMENT_SETTLED',
      orgId: input.platformOrgId,
      memo: `Rounding variance ${input.orderNumber}`,
    });
  }

  assertBalancedJournal(lines);
  return lines;
}

/**
 * Non-custodial Lane B2 wire memo journal recording NBE 50/50 split.
 * Never touches `platform_fee_revenue_usd` directly.
 */
export function buildWireNbeMemoJournal(input: {
  sellerOrgId: string;
  wireAmountUsdMinor: bigint;
  orderNumber: string;
}): {
  lines: LedgerLine[];
  retainedUsdMinor: bigint;
  convertedUsdMinor: bigint;
} {
  if (input.wireAmountUsdMinor <= 0n) {
    throw new AppError('VALIDATION_ERROR', 422, 'Wire amount must be positive');
  }
  const retainedUsdMinor = input.wireAmountUsdMinor / 2n;
  const convertedUsdMinor = input.wireAmountUsdMinor - retainedUsdMinor;

  const lines: LedgerLine[] = [
    {
      account: 'wire_memo_receivable_usd',
      currency: 'USD',
      debitMinor: input.wireAmountUsdMinor,
      creditMinor: 0n,
      entryType: 'WIRE_NBE_MEMO',
      orgId: input.sellerOrgId,
      memo: `Lane B2 bank wire memo ${input.orderNumber}`,
    },
    {
      account: 'exporter_fx_retention_memo_usd',
      currency: 'USD',
      debitMinor: 0n,
      creditMinor: retainedUsdMinor,
      entryType: 'WIRE_NBE_MEMO',
      orgId: input.sellerOrgId,
      memo: `NBE 50% FX retention ${input.orderNumber}`,
    },
    {
      account: 'exporter_etb_conversion_memo_usd',
      currency: 'USD',
      debitMinor: 0n,
      creditMinor: convertedUsdMinor,
      entryType: 'WIRE_NBE_MEMO',
      orgId: input.sellerOrgId,
      memo: `NBE 50% ETB conversion ${input.orderNumber}`,
    },
  ];

  assertBalancedJournal(lines);
  return { lines, retainedUsdMinor, convertedUsdMinor };
}

export function buildPlatformArJournal(input: {
  currency: Currency;
  platformOrgId: string;
  platformFeeMinor: bigint;
  orderNumber: string;
}): LedgerLine[] {
  if (input.platformFeeMinor <= 0n) return [];
  const arAcct: LedgerAccount = input.currency === 'ETB' ? 'platform_ar_etb' : 'platform_ar_usd';
  const revAcct: LedgerAccount =
    input.currency === 'ETB' ? 'platform_fee_revenue_etb' : 'platform_fee_revenue_usd';

  const lines: LedgerLine[] = [
    {
      account: arAcct,
      currency: input.currency,
      debitMinor: input.platformFeeMinor,
      creditMinor: 0n,
      entryType: 'PLATFORM_FEE',
      orgId: input.platformOrgId,
      memo: `Non-custodial platform AR ${input.orderNumber}`,
    },
    {
      account: revAcct,
      currency: input.currency,
      debitMinor: 0n,
      creditMinor: input.platformFeeMinor,
      entryType: 'PLATFORM_FEE',
      orgId: input.platformOrgId,
      memo: `Platform fee accrued ${input.orderNumber}`,
    },
  ];
  assertBalancedJournal(lines);
  return lines;
}
