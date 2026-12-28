import { and, eq, lte } from 'drizzle-orm';
import { reorderSchedules } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { enqueueOutboxEvent } from '@/lib/events/outbox';
import { assertCronAuthorized } from '@/lib/security/cron';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    // SEC-11: Timing-safe Bearer CRON_SECRET, fails closed 401
    assertCronAuthorized(req);
    const db = await ensureSeededDb();
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);

    const due = await db
      .select()
      .from(reorderSchedules)
      .where(and(eq(reorderSchedules.active, true), lte(reorderSchedules.nextDueAt, now)));

    let enqueuedCount = 0;
    let dedupedCount = 0;

    for (const s of due) {
      const res = await enqueueOutboxEvent(db, {
        topic: 'reorder.remind',
        dedupeKey: `reorder:${s.id}:${dayKey}`,
        payload: {
          scheduleId: s.id,
          lotId: s.lotId,
          channel: s.channel,
          defaultQuantity: s.defaultQuantity,
        },
      });
      if (res.enqueued) {
        enqueuedCount += 1;
        await enqueueOutboxEvent(db, {
          topic: 'posthog.capture',
          dedupeKey: `posthog:reorder_sent:${s.id}:${dayKey}`,
          payload: {
            event: 'reorder_sent',
            distinctId: s.buyerOrgId,
            properties: { channel: s.channel },
          },
        });
        await db
          .update(reorderSchedules)
          .set({
            lastRemindedAt: now,
            nextDueAt: new Date(now.getTime() + s.cadenceDays * 86_400_000),
            updatedAt: now,
          })
          .where(eq(reorderSchedules.id, s.id));
      } else {
        dedupedCount += 1;
      }
    }

    return jsonOk({ checked: due.length, enqueued: enqueuedCount, deduped: dedupedCount }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/cron/reorders');
  }
}
