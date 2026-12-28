import { and, eq, inArray, lt } from 'drizzle-orm';
import { paymentIntents } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { drainOutboxBatch } from '@/lib/events/outbox';
import { assertCronAuthorized } from '@/lib/security/cron';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    // SEC-11: Timing-safe Bearer CRON_SECRET, fails closed 401
    assertCronAuthorized(req);
    const db = await ensureSeededDb();

    const staleCutoff = new Date(Date.now() - 10 * 60_000);
    const stuckIntents = await db
      .select({
        id: paymentIntents.id,
        provider: paymentIntents.provider,
        providerTxRef: paymentIntents.providerTxRef,
      })
      .from(paymentIntents)
      .where(
        and(
          inArray(paymentIntents.provider, ['chapa', 'telebirr']),
          eq(paymentIntents.status, 'pending'),
          lt(paymentIntents.updatedAt, staleCutoff),
        ),
      )
      .limit(20);

    const outbox = await drainOutboxBatch(db, 25);

    return jsonOk(
      {
        stuckIntentsFound: stuckIntents.length,
        outbox,
        checkedAt: new Date().toISOString(),
      },
      { requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/cron/reconcile');
  }
}
