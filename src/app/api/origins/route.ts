import { getOriginsSummary } from '@/lib/queries/catalog';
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
    const origins = await getOriginsSummary();
    return jsonOk(
      { origins },
      {
        requestId,
        headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/origins');
  }
}
