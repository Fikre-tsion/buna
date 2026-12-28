import { sql } from 'drizzle-orm';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { getDbDriver } from '@/db/client';
import { isStripeUsdEnabled } from '@/lib/payments/stripe';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    await db.execute(sql`SELECT 1 AS ok`);
    const redisConfigured = Boolean(
      process.env.UPSTASH_REDIS_REST_URL &&
        process.env.UPSTASH_REDIS_REST_TOKEN &&
        !process.env.UPSTASH_REDIS_REST_TOKEN.includes('<REDACTED>'),
    );

    return jsonOk(
      {
        status: 'ok',
        db: 'ok',
        dbDriver: getDbDriver(),
        redis: redisConfigured ? 'configured' : 'memory_fallback',
        stripeUsdEnabled: isStripeUsdEnabled(),
        chapaMode: process.env.CHAPA_MODE === 'live' ? 'live' : 'sandbox',
        telebirrMode: process.env.TELEBIRR_MODE === 'live' ? 'live' : 'mock',
        timestamp: new Date().toISOString(),
      },
      { requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/health');
  }
}
