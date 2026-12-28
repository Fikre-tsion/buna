import { and, eq, lte } from 'drizzle-orm';
import type { AppDatabase, DbTransaction } from '@/db/client';
import { coffeeLots, organizations, outboxEvents, reorderSchedules } from '@/db/schema';
import { buildAllReorderMessages } from '@/lib/gtm/reorder-templates';
import { logStructured } from '@/lib/security/http';
import { sendPosthogEvent } from './posthog';

export type OutboxTopic = 'posthog.capture' | 'reorder.remind' | 'webhook.alert' | 'recon.mismatch';

export interface ReorderDispatchPayload {
  scheduleId: string;
  channel: 'telegram' | 'sms' | 'email';
  messages: ReturnType<typeof buildAllReorderMessages>;
}

export interface DrainOutboxOptions {
  batchSize?: number;
  appUrl?: string;
  reorderDispatcher?: (payload: ReorderDispatchPayload) => Promise<void>;
}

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
  batchSizeOrOptions: number | DrainOutboxOptions = 25,
): Promise<{ dispatched: number; retried: number; deadLettered: number }> {
  const opts: DrainOutboxOptions =
    typeof batchSizeOrOptions === 'number'
      ? { batchSize: batchSizeOrOptions }
      : batchSizeOrOptions;
  const batchSize = opts.batchSize ?? 25;
  const appUrl = opts.appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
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
      } else if (row.topic === 'reorder.remind') {
        const payload = row.payload as {
          scheduleId?: string;
          lotId?: string;
          channel?: 'telegram' | 'sms' | 'email';
          defaultQuantity?: number;
        };
        if (payload.scheduleId && payload.lotId) {
          const [schedule] = await db
            .select({
              id: reorderSchedules.id,
              buyerOrgId: reorderSchedules.buyerOrgId,
              lotId: reorderSchedules.lotId,
              cadenceDays: reorderSchedules.cadenceDays,
              defaultQuantity: reorderSchedules.defaultQuantity,
              channel: reorderSchedules.channel,
              active: reorderSchedules.active,
            })
            .from(reorderSchedules)
            .where(eq(reorderSchedules.id, payload.scheduleId))
            .limit(1);

          if (schedule && schedule.active) {
            const [lot] = await db
              .select({
                slug: coffeeLots.slug,
                title: coffeeLots.title,
                stockRoastedKg: coffeeLots.stockRoastedKg,
                roastedEtbPerKgMinor: coffeeLots.roastedEtbPerKgMinor,
              })
              .from(coffeeLots)
              .where(eq(coffeeLots.id, schedule.lotId))
              .limit(1);
            const [buyerOrg] = await db
              .select({ legalName: organizations.legalName })
              .from(organizations)
              .where(eq(organizations.id, schedule.buyerOrgId))
              .limit(1);

            if (lot && buyerOrg) {
              const messages = buildAllReorderMessages({
                cafeName: buyerOrg.legalName,
                lotSlug: lot.slug,
                lotTitle: lot.title,
                defaultQuantityKg: payload.defaultQuantity ?? schedule.defaultQuantity,
                stockRoastedKg: lot.stockRoastedKg,
                roastedEtbPerKgMinor: lot.roastedEtbPerKgMinor,
                appUrl,
                cadenceDays: schedule.cadenceDays,
              });
              const channel = payload.channel ?? schedule.channel;
              if (opts.reorderDispatcher) {
                await opts.reorderDispatcher({
                  scheduleId: schedule.id,
                  channel,
                  messages,
                });
              } else {
                // Sandbox/default adapter: redacted structured delivery log (zero PII)
                logStructured('info', 'reorder_reminder_prepared', {
                  scheduleId: schedule.id,
                  channel,
                  lotSlug: lot.slug,
                  smsLength: messages.sms.length,
                });
              }
            }
          }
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
