import { ensureSeededDb } from '@/lib/queries/catalog';
import { processWebhookEvent } from '@/lib/domain/webhook-processor';
import { ChapaAdapter } from '@/lib/payments/chapa';
import { getRequestId, jsonError, jsonOk, readRawBodyCapped } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    await enforceRateLimit(
      'webhook',
      extractClientIp(req),
      RATE_LIMITS.webhook.limit,
      RATE_LIMITS.webhook.windowSec,
    );
    // SEC-02 / F-05: Read exact raw body bytes with 256KB cap BEFORE JSON parsing
    const rawBody = await readRawBodyCapped(req, 262_144);
    const db = await ensureSeededDb();
    const adapter = new ChapaAdapter();
    const outcome = await processWebhookEvent(db, adapter, rawBody, req.headers, { requestId });

    if (outcome.kind === 'quarantined') {
      return jsonOk(
        {
          error: {
            code: 'AMOUNT_CURRENCY_MISMATCH',
            message: outcome.reason,
            requestId,
          },
          orderId: outcome.orderId,
        },
        { status: 409, requestId },
      );
    }
    if (outcome.kind === 'illegal_regression') {
      return jsonOk(
        {
          error: {
            code: 'ILLEGAL_STATE_TRANSITION',
            message: `Blocked regression from ${outcome.from}`,
            requestId,
          },
        },
        { status: 409, requestId },
      );
    }
    return jsonOk({ received: true, ...outcome }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/webhooks/chapa');
  }
}
