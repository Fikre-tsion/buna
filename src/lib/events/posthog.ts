import { safeOutboundFetch } from '@/lib/security/http';

export const ALLOWED_POSTHOG_EVENTS = new Set([
  'lot_viewed',
  'sample_paid',
  'eudr_generated',
  'reorder_sent',
  'checkout_started',
  'wire_proof_uploaded',
]);

const ALLOWED_PROP_KEYS = new Set([
  'lotSlug',
  'originRegion',
  'process',
  'grade',
  'lane',
  'currency',
  'channel',
  'dataSaver',
  'feePayer',
]);

export function sanitizePosthogProperties(raw: Record<string, unknown>): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!ALLOWED_PROP_KEYS.has(k)) continue;
    if (typeof v === 'string') clean[k] = v.slice(0, 80);
    else if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
    else if (typeof v === 'boolean') clean[k] = v;
  }
  return clean;
}

export async function sendPosthogEvent(input: {
  event: string;
  distinctId: string;
  properties: Record<string, unknown>;
}): Promise<{ sent: boolean }> {
  if (!ALLOWED_POSTHOG_EVENTS.has(input.event)) {
    return { sent: false };
  }
  const apiKey = process.env.POSTHOG_API_KEY?.trim();
  if (!apiKey || apiKey.includes('<REDACTED>')) {
    return { sent: false };
  }
  const host = (process.env.POSTHOG_HOST ?? 'https://us.i.posthog.com').replace(/\/$/, '');
  const props = sanitizePosthogProperties(input.properties);

  const res = await safeOutboundFetch(`${host}/capture/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      event: input.event,
      distinct_id: input.distinctId.slice(0, 64),
      properties: props,
      timestamp: new Date().toISOString(),
    }),
    timeoutMs: 4_000,
  });
  return { sent: res.ok };
}
