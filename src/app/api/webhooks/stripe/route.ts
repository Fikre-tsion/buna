import { ensureSeededDb } from '@/lib/queries/catalog';
import { processWebhookEvent } from '@/lib/domain/webhook-processor';
import { isStripeUsdEnabled, StripeAdapter } from '@/lib/payments/stripe';
import { AppError } from '@/lib/domain/errors';
import { getRequestId, jsonError, jsonOk, readRawBodyCapped } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    if (!isStripeUsdEnabled()) {
      throw new AppError('STRIPE_USD_DISABLED', 503, 'Stripe webhooks are disabled');
    }
    await enforceRateLimit(
      'webhook',
      extractClientIp(req),
      RATE_LIMITS.webhook.limit,
      RATE_LIMITS.webhook.windowSec,
    );
    const rawBody = await readRawBodyCapped(req, 262_144);
    const db = await ensureSeededDb();
    const adapter = new StripeAdapter();
    const outcome = await processWebhookEvent(db, adapter, rawBody, req.headers, { requestId });

    if (outcome.kind === 'quarantined') {
      return jsonOk(
        { error: { code: 'AMOUNT_CURRENCY_MISMATCH', message: outcome.reason, requestId } },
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
    return jsonError(err, requestId, '/api/webhooks/stripe');
  }
}
