import type { Currency } from './contracts';

const MINOR_REGEX = /^(0|[1-9]\d*)$/;

export function parseMinorString(value: string): bigint {
  if (!MINOR_REGEX.test(value)) {
    throw new Error(`Invalid minor-unit decimal string: ${value}`);
  }
  return BigInt(value);
}

/**
 * Formats integer minor units (santim / cents) without floating-point arithmetic.
 */
export function formatMoneyMinor(minor: bigint | string, currency: Currency): string {
  const val = typeof minor === 'string' ? BigInt(minor) : minor;
  const negative = val < 0n;
  const abs = negative ? -val : val;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  const wholeGrouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = negative ? '-' : '';
  return currency === 'USD' ? `${sign}$${wholeGrouped}.${frac}` : `${sign}${wholeGrouped}.${frac} ETB`;
}

/**
 * Decimal string suitable for PSP payloads like Chapa ("23076.93") with zero floats.
 */
export function minorToDecimalString(minor: bigint): string {
  if (minor < 0n) {
    throw new Error('PSP amount cannot be negative');
  }
  const whole = minor / 100n;
  const frac = (minor % 100n).toString().padStart(2, '0');
  return `${whole.toString()}.${frac}`;
}

export function formatScoreX100(x100: number | null): string {
  if (x100 === null) return '—';
  const whole = Math.trunc(x100 / 100);
  const frac = Math.abs(x100 % 100).toString().padStart(2, '0');
  return `${whole}.${frac}`;
}

export function formatMoistureBps(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const frac = Math.abs(bps % 100).toString().padStart(2, '0');
  return `${whole}.${frac}%`;
}

export function formatHectaresX100(x100: number | null): string {
  if (x100 === null) return '—';
  const whole = Math.trunc(x100 / 100);
  const frac = Math.abs(x100 % 100).toString().padStart(2, '0');
  return `${whole}.${frac} ha`;
}

export function formatRateMicros(micros: string): string {
  const val = BigInt(micros);
  const whole = val / 1_000_000n;
  const hundredths = ((val % 1_000_000n) / 10_000n).toString().padStart(2, '0');
  return `${whole.toString()}.${hundredths}`;
}

export function formatCoordE6(e6: number, axis: 'lat' | 'lon'): string {
  const abs = Math.abs(e6);
  const whole = Math.trunc(abs / 1_000_000);
  const frac = (abs % 1_000_000).toString().padStart(6, '0').slice(0, 4);
  const dir = axis === 'lat' ? (e6 >= 0 ? 'N' : 'S') : e6 >= 0 ? 'E' : 'W';
  return `${whole}.${frac}° ${dir}`;
}

export function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('Denominator must be positive');
  if (numerator === 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

export function mulDivBpsHalfUp(amount: bigint, bps: bigint, denom = 10_000n): bigint {
  if (amount < 0n || bps < 0n) throw new Error('Negative bps input');
  return (amount * bps + denom / 2n) / denom;
}

/**
 * Pure client-safe preview of Chapa true gross-up fee pass-through (exact match with server pricing.ts).
 */
export function previewChapaSplit(subtotalMinor: bigint, feeBps = 250n, feePayer: 'buyer' | 'merchant') {
  if (feePayer === 'buyer') {
    const grossTotalMinor = ceilDivBigInt(subtotalMinor * 10_000n, 10_000n - feeBps);
    const pspFeeMinor = grossTotalMinor - subtotalMinor;
    const merchantNetMinor = subtotalMinor;
    return { grossTotalMinor, pspFeeMinor, merchantNetMinor };
  }
  const pspFeeMinor = mulDivBpsHalfUp(subtotalMinor, feeBps, 10_000n);
  const merchantNetMinor = subtotalMinor - pspFeeMinor;
  return { grossTotalMinor: subtotalMinor, pspFeeMinor, merchantNetMinor };
}
