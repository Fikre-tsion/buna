import { describe, expect, it } from 'vitest';
import {
  assertBalancedJournal,
  buildPlatformArJournal,
  buildSettlementJournal,
  buildWireNbeMemoJournal,
} from '@/lib/domain/ledger';

describe('double-entry ledger invariants', () => {
  it('builds balanced settlement journal including Chapa rounding variance (1n)', () => {
    const lines = buildSettlementJournal({
      currency: 'ETB',
      sellerOrgId: 'seller',
      platformOrgId: 'ops',
      totalChargedMinor: 2_307_693n,
      platformFeeMinor: 0n,
      pspFeeMinor: 57_692n,
      merchantNetMinor: 2_250_000n,
      orderNumber: 'KF-TEST-1',
    });
    const debitSum = lines.reduce((a, l) => a + l.debitMinor, 0n);
    const creditSum = lines.reduce((a, l) => a + l.creditMinor, 0n);
    expect(debitSum).toBe(2_307_693n);
    expect(creditSum).toBe(2_307_693n);
    expect(lines.some((l) => l.account === 'rounding_variance_etb' && l.creditMinor === 1n)).toBe(true);
  });

  it('throws on unbalanced journal or XOR violation', () => {
    expect(() =>
      assertBalancedJournal([
        {
          account: 'psp_clearing_usd',
          currency: 'USD',
          debitMinor: 100n,
          creditMinor: 0n,
          entryType: 'PAYMENT_SETTLED',
          orgId: 'ops',
          memo: 'd',
        },
        {
          account: 'merchant_settlement_payable_usd',
          currency: 'USD',
          debitMinor: 0n,
          creditMinor: 99n,
          entryType: 'PAYMENT_SETTLED',
          orgId: 's',
          memo: 'c',
        },
      ]),
    ).toThrow(/Unbalanced USD journal/);

    expect(() =>
      assertBalancedJournal([
        {
          account: 'psp_clearing_usd',
          currency: 'USD',
          debitMinor: 100n,
          creditMinor: 100n,
          entryType: 'PAYMENT_SETTLED',
          orgId: 'ops',
          memo: 'both',
        },
        {
          account: 'merchant_settlement_payable_usd',
          currency: 'USD',
          debitMinor: 0n,
          creditMinor: 100n,
          entryType: 'PAYMENT_SETTLED',
          orgId: 's',
          memo: 'c',
        },
      ]),
    ).toThrow(/XOR/);
  });

  it('splits Lane B2 wire NBE 50/50 memo and accrues separate 4.5% platform AR', () => {
    const memo = buildWireNbeMemoJournal({
      sellerOrgId: 'gedeb',
      wireAmountUsdMinor: 1_008_000n,
      orderNumber: 'KF-2026-0005',
    });
    expect(memo.retainedUsdMinor).toBe(504_000n);
    expect(memo.convertedUsdMinor).toBe(504_000n);
    expect(memo.lines.some((l) => l.account === 'platform_fee_revenue_usd')).toBe(false);

    const ar = buildPlatformArJournal({
      currency: 'USD',
      platformOrgId: 'ops',
      platformFeeMinor: 45_360n,
      orderNumber: 'KF-2026-0005',
    });
    expect(ar.length).toBe(2);
    expect(ar[0]?.account).toBe('platform_ar_usd');
    expect(ar[0]?.debitMinor).toBe(45_360n);
    expect(ar[1]?.account).toBe('platform_fee_revenue_usd');
    expect(ar[1]?.creditMinor).toBe(45_360n);
  });
});
