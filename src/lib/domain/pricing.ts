import type { Currency, FeePayer, OrderLane, PricingTier } from '@/lib/contracts';
import { AppError } from './errors';

export const BPS_DENOM = 10_000n;
export const FX_MAX_AGE_MS = 15 * 60_000;
export const FX_MAX_DRIFT_BPS = 100n; // 1.00%

export const DEFAULT_CHAPA_FEE_BPS = 250n; // 2.50%
export const DEFAULT_TELEBIRR_FEE_BPS = 65n; // 0.65%
export const STRIPE_US_FEE_BPS = 290n; // 2.90%
export const STRIPE_INTL_FEE_BPS = 540n; // 5.40% worst-case card + FX
export const STRIPE_FIXED_FEE_MINOR = 30n; // $0.30

export const TX_TIER_PLATFORM_BPS = 350n; // 3.50%
export const GLOBAL_STD_PLATFORM_BPS = 450n; // 4.50%
export const GREEN_LOT_5BAG_PLATFORM_BPS = 500n; // 5.00%
export const GREEN_LOT_15BAG_PLATFORM_BPS = 450n; // 4.50%

export function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Denominator must be positive');
  if (numerator < 0n) throw new Error('Numerator must be non-negative');
  if (numerator === 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

export function mulDivBpsHalfUp(
  amount: bigint,
  bps: bigint,
  denom: bigint = BPS_DENOM,
): bigint {
  if (amount < 0n || bps < 0n || denom <= 0n) {
    throw new Error('Invalid bps arithmetic input');
  }
  return (amount * bps + denom / 2n) / denom;
}

export interface GrossUpResult {
  grossTotalMinor: bigint;
  pspFeeOnGrossMinor: bigint;
  surchargeMinor: bigint;
  roundingVarianceMinor: bigint;
}

/**
 * True gross-up formula: guarantees merchant nets >= baseMinor after PSP deducts
 * `feeBps` + `fixedMinor` from the gross charge.
 * Example (Chapa 250 bps on 22,500.00 ETB = 2,250,000n):
 *   gross = ceil(2_250_000n * 10_000n / 9_750n) = 2_307_693n (23,076.93 ETB)
 *   pspFeeOnGross = roundHalfUp(2_307_693n * 250n / 10_000n) = 57_692n (576.92 ETB)
 *   roundingVariance = surcharge (57_693n) - pspFeeOnGross (57_692n) = 1n
 */
export function grossUpPspFee(
  baseMinor: bigint,
  feeBps: bigint,
  fixedMinor = 0n,
): GrossUpResult {
  if (baseMinor < 0n || feeBps < 0n || feeBps >= BPS_DENOM || fixedMinor < 0n) {
    throw new Error('Invalid gross-up inputs');
  }
  if (baseMinor === 0n) {
    return {
      grossTotalMinor: 0n,
      pspFeeOnGrossMinor: 0n,
      surchargeMinor: 0n,
      roundingVarianceMinor: 0n,
    };
  }
  const grossTotalMinor = ceilDiv((baseMinor + fixedMinor) * BPS_DENOM, BPS_DENOM - feeBps);
  const pspFeeOnGrossMinor = mulDivBpsHalfUp(grossTotalMinor, feeBps, BPS_DENOM) + fixedMinor;
  const surchargeMinor = grossTotalMinor - baseMinor;
  const roundingVarianceMinor = surchargeMinor - pspFeeOnGrossMinor;
  return {
    grossTotalMinor,
    pspFeeOnGrossMinor,
    surchargeMinor,
    roundingVarianceMinor,
  };
}

export interface FxQuoteSnapshot {
  id: string;
  buyRateMicros: bigint;
  sellRateMicros: bigint;
  anchorRateMicros: bigint;
  fetchedAt: Date;
  expiresAt: Date;
}

export function assertFreshFxQuote(
  quote: FxQuoteSnapshot,
  latestBankRateMicros: bigint,
  nowMs: number = Date.now(),
): void {
  const ageMs = nowMs - quote.fetchedAt.getTime();
  if (ageMs > FX_MAX_AGE_MS || quote.expiresAt.getTime() <= nowMs) {
    throw new AppError(
      'STALE_FX',
      409,
      'FX quote has expired (>15m TTL). Refresh quote before checkout.',
      { ageMs, maxAgeMs: FX_MAX_AGE_MS },
    );
  }
  if (latestBankRateMicros <= 0n) {
    throw new AppError('STALE_FX', 409, 'Authoritative bank FX rate unavailable');
  }
  const diff =
    quote.sellRateMicros >= latestBankRateMicros
      ? quote.sellRateMicros - latestBankRateMicros
      : latestBankRateMicros - quote.sellRateMicros;
  // >1% drift: abs(quote - bank) * 10_000 > bank * 100
  if (diff * BPS_DENOM > latestBankRateMicros * FX_MAX_DRIFT_BPS) {
    throw new AppError(
      'STALE_FX',
      409,
      'FX quote drifted more than 1% from current bank rate. Refresh checkout.',
      {
        quoteRateMicros: quote.sellRateMicros.toString(),
        bankRateMicros: latestBankRateMicros.toString(),
      },
    );
  }
}

export interface ComputeOrderTotalsInput {
  lane: OrderLane;
  currency: Currency;
  provider: 'chapa' | 'telebirr' | 'stripe' | 'bank_wire';
  pricingTier: PricingTier;
  feePayer: FeePayer;
  isPreexistingLink?: boolean;
  greenBagCount?: number;
  chapaFeeBps?: bigint;
  telebirrFeeBps?: bigint;
  stripeIntlCard?: boolean;
  items: Array<{
    quantity: number;
    unitPriceMinor: bigint;
  }>;
}

export interface ComputedOrderTotals {
  subtotalMinor: bigint;
  platformFeeMinor: bigint;
  platformFeeBps: bigint;
  pspFeeMinor: bigint;
  pspFeeSurchargeMinor: bigint;
  roundingVarianceMinor: bigint;
  totalMinor: bigint;
  merchantNetMinor: bigint;
  currency: Currency;
  lane: OrderLane;
}

export function computeOrderTotals(input: ComputeOrderTotalsInput): ComputedOrderTotals {
  if (input.lane === 'A_LOCAL_ETB' && input.currency !== 'ETB') {
    throw new AppError('STRIPE_CURRENCY_LANE_MISMATCH', 422, 'Lane A orders must use ETB');
  }
  if (input.lane !== 'A_LOCAL_ETB' && input.currency !== 'USD') {
    throw new AppError('STRIPE_CURRENCY_LANE_MISMATCH', 422, 'Export/sample orders must use USD');
  }
  if (input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 422, 'Order must contain at least one line item');
  }

  let subtotalMinor = 0n;
  for (const item of input.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new AppError('VALIDATION_ERROR', 422, 'Line item quantity must be a positive integer');
    }
    if (item.unitPriceMinor <= 0n) {
      throw new AppError('VALIDATION_ERROR', 422, 'Line item unit price must be positive');
    }
    subtotalMinor += item.unitPriceMinor * BigInt(item.quantity);
  }

  // Platform fee schedule (Q5 Board Decision)
  let platformFeeBps = 0n;
  if (input.isPreexistingLink || input.pricingTier === 'PREEXISTING_0_PCT') {
    platformFeeBps = 0n;
  } else if (input.lane === 'A_LOCAL_ETB') {
    platformFeeBps = input.pricingTier === 'ADD_TX_3_5_PCT' ? TX_TIER_PLATFORM_BPS : 0n;
  } else if (input.lane === 'B2_GREEN_LOT') {
    const bags = input.greenBagCount ?? 5;
    platformFeeBps = bags >= 15 ? GREEN_LOT_15BAG_PLATFORM_BPS : GREEN_LOT_5BAG_PLATFORM_BPS;
  } else {
    // Lane B1: $150 sample box / $250 EUDR dossier / SaaS USD
    platformFeeBps = GLOBAL_STD_PLATFORM_BPS;
  }

  const platformFeeMinor = mulDivBpsHalfUp(subtotalMinor, platformFeeBps, BPS_DENOM);

  // PSP fee calculation
  let feeBps = 0n;
  let fixedMinor = 0n;
  if (input.provider === 'chapa') {
    feeBps = input.chapaFeeBps ?? DEFAULT_CHAPA_FEE_BPS;
  } else if (input.provider === 'telebirr') {
    feeBps = input.telebirrFeeBps ?? DEFAULT_TELEBIRR_FEE_BPS;
  } else if (input.provider === 'stripe') {
    feeBps = input.stripeIntlCard ? STRIPE_INTL_FEE_BPS : STRIPE_US_FEE_BPS;
    fixedMinor = STRIPE_FIXED_FEE_MINOR;
  }

  if (input.provider === 'bank_wire' || (feeBps === 0n && fixedMinor === 0n)) {
    // Non-custodial wire: platform fee is invoiced separately as AR, buyer wires exact subtotal
    return {
      subtotalMinor,
      platformFeeMinor,
      platformFeeBps,
      pspFeeMinor: 0n,
      pspFeeSurchargeMinor: 0n,
      roundingVarianceMinor: 0n,
      totalMinor: subtotalMinor,
      merchantNetMinor: subtotalMinor - platformFeeMinor,
      currency: input.currency,
      lane: input.lane,
    };
  }

  if (input.feePayer === 'buyer') {
    const gross = grossUpPspFee(subtotalMinor, feeBps, fixedMinor);
    return {
      subtotalMinor,
      platformFeeMinor,
      platformFeeBps,
      pspFeeMinor: gross.pspFeeOnGrossMinor,
      pspFeeSurchargeMinor: gross.surchargeMinor,
      roundingVarianceMinor: gross.roundingVarianceMinor,
      totalMinor: gross.grossTotalMinor,
      merchantNetMinor: subtotalMinor - platformFeeMinor,
      currency: input.currency,
      lane: input.lane,
    };
  }

  const pspFeeMinor = mulDivBpsHalfUp(subtotalMinor, feeBps, BPS_DENOM) + fixedMinor;
  return {
    subtotalMinor,
    platformFeeMinor,
    platformFeeBps,
    pspFeeMinor,
    pspFeeSurchargeMinor: 0n,
    roundingVarianceMinor: 0n,
    totalMinor: subtotalMinor,
    merchantNetMinor: subtotalMinor - platformFeeMinor - pspFeeMinor,
    currency: input.currency,
    lane: input.lane,
  };
}
