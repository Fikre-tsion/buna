import { describe, expect, it } from 'vitest';
import {
  assertFreshFxQuote,
  computeOrderTotals,
  grossUpPspFee,
  mulDivBpsHalfUp,
} from '@/lib/domain/pricing';
import { AppError } from '@/lib/domain/errors';

describe('pricing domain invariants', () => {
  it('computes Chapa true gross-up (22,500.00 ETB -> 23,076.93 ETB, fee 576.92 ETB, var 1 santim)', () => {
    const subtotal = 2_250_000n;
    const gross = grossUpPspFee(subtotal, 250n, 0n);
    expect(gross.grossTotalMinor).toBe(2_307_693n);
    expect(gross.pspFeeOnGrossMinor).toBe(57_692n);
    expect(gross.surchargeMinor).toBe(57_693n);
    expect(gross.roundingVarianceMinor).toBe(1n);
    expect(gross.grossTotalMinor - gross.pspFeeOnGrossMinor).toBeGreaterThanOrEqual(subtotal);
  });

  it('contrasts merchant-borne vs buyer-borne Chapa fee across SaaS 0% and TX 3.5% tiers', () => {
    const saasBuyer = computeOrderTotals({
      lane: 'A_LOCAL_ETB',
      currency: 'ETB',
      provider: 'chapa',
      pricingTier: 'ADD_SAAS_0_PCT',
      feePayer: 'buyer',
      items: [{ quantity: 15, unitPriceMinor: 150_000n }],
    });
    expect(saasBuyer.platformFeeMinor).toBe(0n);
    expect(saasBuyer.totalMinor).toBe(2_307_693n);
    expect(saasBuyer.pspFeeMinor).toBe(57_692n);
    expect(saasBuyer.merchantNetMinor).toBe(2_250_000n);

    const txMerchant = computeOrderTotals({
      lane: 'A_LOCAL_ETB',
      currency: 'ETB',
      provider: 'chapa',
      pricingTier: 'ADD_TX_3_5_PCT',
      feePayer: 'merchant',
      items: [{ quantity: 15, unitPriceMinor: 150_000n }],
    });
    expect(txMerchant.platformFeeMinor).toBe(78_750n); // 3.5% of 2,250,000n
    expect(txMerchant.pspFeeMinor).toBe(56_250n); // 2.5% of 2,250,000n
    expect(txMerchant.totalMinor).toBe(2_250_000n);
    expect(txMerchant.merchantNetMinor).toBe(2_250_000n - 78_750n - 56_250n);
  });

  it('computes Lane B1 $150 sample box 4.5% fee = 675n cents', () => {
    const sample = computeOrderTotals({
      lane: 'B1_SAMPLE_USD',
      currency: 'USD',
      provider: 'stripe',
      pricingTier: 'GLOBAL_STD_4_5_PCT',
      feePayer: 'merchant',
      items: [{ quantity: 1, unitPriceMinor: 15_000n }],
    });
    expect(sample.platformFeeMinor).toBe(675n);
    expect(sample.pspFeeMinor).toBe(465n); // 2.9% + $0.30
    expect(sample.merchantNetMinor).toBe(15_000n - 675n - 465n);
  });

  it('preserves exact bigint precision above Number.MAX_SAFE_INTEGER (2^53)', () => {
    const huge = (1n << 54n) + 123_456n;
    const fee = mulDivBpsHalfUp(huge, 450n, 10_000n);
    const expected = (huge * 450n + 5_000n) / 10_000n;
    expect(fee).toBe(expected);
  });

  it('rejects stale FX quotes (>15m TTL or >1% bank drift) with 409 STALE_FX', () => {
    const now = Date.parse('2026-12-28T12:00:00.000Z');
    const freshQuote = {
      id: 'q1',
      buyRateMicros: 161_460_000n,
      sellRateMicros: 164_690_000n,
      anchorRateMicros: 165_000_000n,
      fetchedAt: new Date(now - 5 * 60_000),
      expiresAt: new Date(now + 10 * 60_000),
    };
    expect(() => assertFreshFxQuote(freshQuote, 165_000_000n, now)).not.toThrow();

    const expiredQuote = {
      ...freshQuote,
      fetchedAt: new Date(now - 16 * 60_000),
      expiresAt: new Date(now - 60_000),
    };
    expect(() => assertFreshFxQuote(expiredQuote, 165_000_000n, now)).toThrow(AppError);
    try {
      assertFreshFxQuote(expiredQuote, 165_000_000n, now);
    } catch (e) {
      expect((e as AppError).status).toBe(409);
      expect((e as AppError).code).toBe('STALE_FX');
    }

    // >1% drift check: 164.69 vs 168.00 (~2.0% drift)
    try {
      assertFreshFxQuote(freshQuote, 168_000_000n, now);
      throw new Error('should have thrown');
    } catch (e) {
      expect((e as AppError).code).toBe('STALE_FX');
    }
  });
});
