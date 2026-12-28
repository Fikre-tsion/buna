import { getCurrentFxQuote } from '@/lib/queries/catalog';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    await enforceRateLimit(
      'publicRead',
      extractClientIp(req),
      RATE_LIMITS.publicRead.limit,
      RATE_LIMITS.publicRead.windowSec,
    );
    const quote = await getCurrentFxQuote();
    return jsonOk(
      { quote },
      {
        requestId,
        headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/fx-quotes/current');
  }
}
