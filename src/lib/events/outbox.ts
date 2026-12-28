import { and, eq, lte } from 'drizzle-orm';
import type { AppDatabase, DbTransaction } from '@/db/client';
import { outboxEvents } from '@/db/schema';
import { sendPosthogEvent } from './posthog';

export type OutboxTopic = 'posthog.capture' | 'reorder.remind' | 'webhook.alert' | 'recon.mismatch';

export async function enqueueOutboxEvent(
  db: AppDatabase | DbTransaction,
  input: {
    topic: OutboxTopic;
    dedupeKey: string;
    payload: Record<string, unknown>;
  },
): Promise<{ enqueued: boolean }> {
  const inserted = await db
    .insert(outboxEvents)
    .values({
      topic: input.topic,
      dedupeKey: input.dedupeKey,
      payload: input.payload,
      status: 'pending',
    })
    .onConflictDoNothing({ target: outboxEvents.dedupeKey })
    .returning({ id: outboxEvents.id });
  return { enqueued: inserted.length > 0 };
}

export async function drainOutboxBatch(
  db: AppDatabase,
  batchSize = 25,
): Promise<{ dispatched: number; retried: number; deadLettered: number }> {
  const now = new Date();
  const pending = await db
    .select()
    .from(outboxEvents)
    .where(and(eq(outboxEvents.status, 'pending'), lte(outboxEvents.nextAttemptAt, now)))
    .limit(batchSize);

  let dispatched = 0;
  let retried = 0;
  let deadLettered = 0;

  for (const row of pending) {
    try {
      if (row.topic === 'posthog.capture') {
        const payload = row.payload as {
          event?: string;
          distinctId?: string;
          properties?: Record<string, unknown>;
        };
        if (payload.event) {
          await sendPosthogEvent({
            event: payload.event,
            distinctId: payload.distinctId ?? 'anon',
            properties: payload.properties ?? {},
          });
        }
      }
      await db
        .update(outboxEvents)
        .set({
          status: 'dispatched',
          attempts: row.attempts + 1,
          dispatchedAt: new Date(),
        })
        .where(eq(outboxEvents.id, row.id));
      dispatched += 1;
    } catch (err) {
      const attempts = row.attempts + 1;
      const isDead = attempts >= row.maxAttempts;
      const backoffMs = Math.min(60_000 * Math.pow(2, attempts), 3_600_000);
      await db
        .update(outboxEvents)
        .set({
          attempts,
          status: isDead ? 'dead_letter' : 'pending',
          lastError: err instanceof Error ? err.message.slice(0, 200) : 'dispatch_failed',
          nextAttemptAt: new Date(Date.now() + backoffMs),
        })
        .where(eq(outboxEvents.id, row.id));
      if (isDead) deadLettered += 1;
      else retried += 1;
    }
  }

  return { dispatched, retried, deadLettered };
}
