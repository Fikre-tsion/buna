import { listPublishedLots } from '@/lib/queries/catalog';
import { AppError } from '@/lib/domain/errors';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

export async function GET(
  req: Request,
  context: { params: Promise<{ region: string }> },
) {
  const requestId = getRequestId(req);
  try {
    await enforceRateLimit(
      'publicRead',
      extractClientIp(req),
      RATE_LIMITS.publicRead.limit,
      RATE_LIMITS.publicRead.windowSec,
    );
    const { region } = await context.params;
    let decodedRegion: string;
    try {
      decodedRegion = decodeURIComponent(region);
    } catch {
      throw new AppError('VALIDATION_ERROR', 400, 'Malformed URL encoding in origin region parameter');
    }
    const cleanRegion = decodedRegion.trim();
    if (!cleanRegion || cleanRegion.length > 64) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid origin region parameter');
    }
    const lots = await listPublishedLots({ region: cleanRegion });
    if (lots.length === 0) {
      throw new AppError('NOT_FOUND', 404, `No published lots found for region: ${cleanRegion}`);
    }
    return jsonOk(
      { region: lots[0]!.originRegion, lots },
      {
        requestId,
        headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/origins/[region]');
  }
}
