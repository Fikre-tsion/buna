import { formatMoneyMinor } from '@/lib/format';
import { resolveAppUrl } from '@/lib/seo/schema';

export const SMS_MAX_LENGTH = 160;

export interface ReorderReminderInput {
  cafeName: string;
  lotSlug: string;
  lotTitle: string;
  defaultQuantityKg: number;
  stockRoastedKg: number;
  roastedEtbPerKgMinor: string | bigint;
  appUrl: string;
  cadenceDays?: number;
}

export interface EmailReorderMessage {
  subject: string;
  text: string;
}

function sanitizeInline(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function assertValidInput(input: ReorderReminderInput): {
  cafeName: string;
  lotTitle: string;
  qtyKg: number;
  stockKg: number;
  unitPriceMinor: bigint;
  checkoutUrl: string;
} {
  if (!Number.isInteger(input.defaultQuantityKg) || input.defaultQuantityKg <= 0) {
    throw new RangeError('defaultQuantityKg must be a positive integer');
  }
  if (!Number.isInteger(input.stockRoastedKg) || input.stockRoastedKg < 0) {
    throw new RangeError('stockRoastedKg must be a non-negative integer');
  }
  const unitPriceMinor =
    typeof input.roastedEtbPerKgMinor === 'bigint'
      ? input.roastedEtbPerKgMinor
      : BigInt(input.roastedEtbPerKgMinor);
  if (unitPriceMinor <= 0n) {
    throw new RangeError('roastedEtbPerKgMinor must be positive');
  }

  return {
    cafeName: sanitizeInline(input.cafeName),
    lotTitle: sanitizeInline(input.lotTitle),
    qtyKg: input.defaultQuantityKg,
    stockKg: input.stockRoastedKg,
    unitPriceMinor,
    checkoutUrl: buildReorderCheckoutUrl(input.lotSlug, input.appUrl),
  };
}

/**
 * Builds the canonical Addis ETB reorder checkout deep link.
 */
export function buildReorderCheckoutUrl(lotSlug: string, appUrl: string): string {
  const baseUrl = resolveAppUrl(appUrl);
  const slug = sanitizeInline(lotSlug);
  if (!slug) {
    throw new RangeError('lotSlug is required');
  }
  return `${baseUrl}/checkout?lot=${encodeURIComponent(slug)}&lane=A_LOCAL_ETB`;
}

/**
 * Plain-text Telegram reminder for Addis cafes. Zero emoji clutter.
 * Intended for outbox topic `reorder.remind` (channel='telegram').
 */
export function buildTelegramReorderMessage(input: ReorderReminderInput): string {
  const v = assertValidInput(input);
  const estSubtotalMinor = v.unitPriceMinor * BigInt(v.qtyKg);
  const unitLabel = formatMoneyMinor(v.unitPriceMinor, 'ETB');
  const estLabel = formatMoneyMinor(estSubtotalMinor, 'ETB');
  const stockLine =
    v.stockKg === 0
      ? 'Current roasted stock: 0 kg (out of stock; review alternate lots before ordering).'
      : v.stockKg < v.qtyKg
        ? `Current roasted stock: ${v.stockKg} kg (below your usual ${v.qtyKg} kg order).`
        : `Current roasted stock: ${v.stockKg} kg.`;

  const cadenceNote =
    input.cadenceDays && Number.isInteger(input.cadenceDays) && input.cadenceDays > 0
      ? `Schedule: every ${input.cadenceDays} days.`
      : null;

  const lines = [
    `KaffaFlow reorder reminder for ${v.cafeName}`,
    '',
    `Lot: ${v.lotTitle}`,
    `Usual order: ${v.qtyKg} kg (${unitLabel}/kg, est. ${estLabel})`,
    stockLine,
    ...(cadenceNote ? [cadenceNote] : []),
    '',
    'Confirm or adjust quantity:',
    v.checkoutUrl,
    '',
    'Final totals and any payment fees are recomputed server-side before commit. Reply STOP or pause this schedule in Orders to opt out.',
  ];
  return lines.join('\n');
}

/**
 * Compact SMS reminder strictly capped at 160 characters.
 * Preserves the full checkout deep link, honest stock count, and STOP opt-out cue.
 */
export function buildSmsReorderMessage(input: ReorderReminderInput): string {
  const v = assertValidInput(input);
  const stockLabel = v.stockKg === 0 ? '0kg left (restock)' : `${v.stockKg}kg left`;
  const suffix = ` ${v.checkoutUrl} STOP to opt out.`;

  // Try including lot title when budget permits.
  const titlePrefix = `KaffaFlow: `;
  const mid = ` (${v.qtyKg}kg, ${stockLabel}).`;
  const fullWithTitle = `${titlePrefix}${v.lotTitle}${mid}${suffix}`;
  if (fullWithTitle.length <= SMS_MAX_LENGTH) {
    return fullWithTitle;
  }

  const maxTitleLen = SMS_MAX_LENGTH - (titlePrefix.length + mid.length + suffix.length);
  if (maxTitleLen >= 10) {
    const trimmed = `${v.lotTitle.slice(0, maxTitleLen - 3).trimEnd()}...`;
    const withTrimmedTitle = `${titlePrefix}${trimmed}${mid}${suffix}`;
    if (withTrimmedTitle.length <= SMS_MAX_LENGTH) {
      return withTrimmedTitle;
    }
  }

  // Fallback without title while retaining quantity, stock, URL, and opt-out cue.
  const compactStock = v.stockKg === 0 ? '0kg left' : `${v.stockKg}kg left`;
  const noTitle = `KaffaFlow: ${v.qtyKg}kg due (${compactStock}).${suffix}`;
  if (noTitle.length <= SMS_MAX_LENGTH) {
    return noTitle;
  }

  const tight = `KaffaFlow ${v.qtyKg}kg/${v.stockKg}kg left ${v.checkoutUrl} STOP`;
  if (tight.length <= SMS_MAX_LENGTH) {
    return tight;
  }

  throw new RangeError(
    `SMS reorder reminder exceeds ${SMS_MAX_LENGTH} characters (${tight.length}) for checkout URL`,
  );
}

/**
 * Plain-text Email reminder for Addis cafes. Zero emoji clutter.
 * Intended for outbox topic `reorder.remind` (channel='email').
 */
export function buildEmailReorderMessage(input: ReorderReminderInput): EmailReorderMessage {
  const v = assertValidInput(input);
  const estSubtotalMinor = v.unitPriceMinor * BigInt(v.qtyKg);
  const unitLabel = formatMoneyMinor(v.unitPriceMinor, 'ETB');
  const estLabel = formatMoneyMinor(estSubtotalMinor, 'ETB');
  const stockSummary =
    v.stockKg === 0
      ? '0 kg currently in stock (out of stock; please check alternate published lots before submitting).'
      : v.stockKg < v.qtyKg
        ? `${v.stockKg} kg currently in stock (less than your usual ${v.qtyKg} kg order).`
        : `${v.stockKg} kg currently in stock.`;

  const subjectStock = v.stockKg === 0 ? '0 kg left' : `${v.stockKg} kg left`;
  const subject = `Reorder due: ${v.lotTitle} (${v.qtyKg} kg) — ${subjectStock}`;

  const text = [
    `Hello ${v.cafeName},`,
    '',
    `Your scheduled roasted coffee reorder on KaffaFlow is due for ${v.lotTitle}.`,
    '',
    `Usual order: ${v.qtyKg} kg at ${unitLabel}/kg (est. ${estLabel} before any PSP fee pass-through)`,
    `Stock status: ${stockSummary}`,
    '',
    'Review pricing, choose Telebirr, Bank Transfer, or Chapa, and place your order:',
    v.checkoutUrl,
    '',
    'All final totals and fee lines are verified server-side inside database transactions before payment.',
    '',
    'To stop these reminders, reply STOP or pause this schedule under Orders in KaffaFlow.',
  ].join('\n');

  return { subject, text };
}

export function buildAllReorderMessages(input: ReorderReminderInput): {
  checkoutUrl: string;
  telegram: string;
  sms: string;
  email: EmailReorderMessage;
} {
  return {
    checkoutUrl: buildReorderCheckoutUrl(input.lotSlug, input.appUrl),
    telegram: buildTelegramReorderMessage(input),
    sms: buildSmsReorderMessage(input),
    email: buildEmailReorderMessage(input),
  };
}
