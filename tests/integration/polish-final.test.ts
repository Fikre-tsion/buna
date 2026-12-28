import { afterEach, describe, expect, it } from 'vitest';
import { closeDbForTesting, createMemoryDatabase, setDbForTesting } from '@/db/client';
import { seedDatabase } from '@/db/seed';
import { drainOutboxBatch, type ReorderDispatchPayload } from '@/lib/events/outbox';
import { GET as getOriginRegion } from '@/app/api/origins/[region]/route';
import { POST as postCronReorders } from '@/app/api/cron/reorders/route';

describe('Final polish verification (origins 400 + outbox reorder templates)', () => {
  afterEach(async () => {
    await closeDbForTesting();
    delete process.env.CRON_SECRET;
  });

  it('returns 400 (not 500) on malformed URI encoding in /api/origins/[region]', async () => {
    const req = new Request('http://localhost:3000/api/origins/%E0%A4%A');
    const res = await getOriginRegion(req, {
      params: Promise.resolve({ region: '%E0%A4%A' }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('drains due reorder.remind outbox rows via buildAllReorderMessages end-to-end', async () => {
    process.env.CRON_SECRET = 'cron-test-secret-polish-2026';
    const { db, pglite } = await createMemoryDatabase();
    setDbForTesting(db, pglite);
    await seedDatabase(db);

    const cronRes = await postCronReorders(
      new Request('http://localhost:3000/api/cron/reorders', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
      }),
    );
    expect(cronRes.status).toBe(200);
    const cronJson = (await cronRes.json()) as { enqueued: number };
    expect(cronJson.enqueued).toBeGreaterThanOrEqual(1);

    const captured: ReorderDispatchPayload[] = [];
    const drained = await drainOutboxBatch(db, {
      batchSize: 25,
      appUrl: 'https://kaffaflow.example',
      reorderDispatcher: async (payload) => {
        captured.push(payload);
      },
    });
    expect(drained.dispatched).toBeGreaterThanOrEqual(1);
    expect(drained.deadLettered).toBe(0);
    expect(captured.length).toBeGreaterThanOrEqual(1);

    const msg = captured[0]!;
    expect(msg.messages.checkoutUrl).toContain('https://kaffaflow.example/checkout?lot=');
    expect(msg.messages.checkoutUrl).toContain('lane=A_LOCAL_ETB');
    expect(msg.messages.sms.length).toBeLessThanOrEqual(160);
    expect(msg.messages.sms).toContain('STOP');
    expect(msg.messages.telegram).toContain('KaffaFlow reorder reminder');
    expect(msg.messages.email.subject).toContain('Reorder due:');
  });
});
