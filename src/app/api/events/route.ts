import crypto from 'node:crypto';
import { z } from 'zod';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { enqueueOutboxEvent } from '@/lib/events/outbox';
import { sanitizePosthogProperties } from '@/lib/events/posthog';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

// F-09: Only non-transactional UI events accepted from browsers; conversion events are server-emitted.
const CLIENT_ALLOWED_EVENTS = new Set(['lot_viewed', 'checkout_started']);

const EventSchema = z
  .object({
    event: z.string().min(2).max(40),
    distinctId: z.string().min(1).max(64).optional(),
    properties: z.record(z.unknown()).optional(),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    await enforceRateLimit(
      'events',
      extractClientIp(req),
      RATE_LIMITS.events.limit,
      RATE_LIMITS.events.windowSec,
    );
    const body = EventSchema.parse(await parseStrictJsonBody(req, 8_192));
    if (!CLIENT_ALLOWED_EVENTS.has(body.event)) {
      throw new AppError('VALIDATION_ERROR', 422, `Disallowed client telemetry event: ${body.event}`);
    }

    const db = await ensureSeededDb();
    const safeProps = sanitizePosthogProperties(body.properties ?? {});
    const distinctId = body.distinctId?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'anon';

    await enqueueOutboxEvent(db, {
      topic: 'posthog.capture',
      dedupeKey: `posthog:api:${crypto.randomUUID()}`,
      payload: {
        event: body.event,
        distinctId,
        properties: safeProps,
      },
    });

    return jsonOk({ accepted: true }, { status: 202, requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/events');
  }
}
