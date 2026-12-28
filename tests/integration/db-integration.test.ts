import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { closeDbForTesting, createMemoryDatabase, setDbForTesting, type AppDatabase } from '@/db/client';
import {
  auditLogs,
  coffeeLots,
  ledgerEntries,
  organizations,
  outboxEvents,
  paymentIntents,
  users,
} from '@/db/schema';
import { SEED_IDS, seedDatabase } from '@/db/seed';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { signSessionToken, verifySessionToken, buildSessionCookieHeader } from '@/lib/auth/session';
import { buildSafeCsv, escapeCsvCell } from '@/lib/domain/csv';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { redactForLog } from '@/lib/security/redact';
import { GET as getOrderRoute } from '@/app/api/orders/[id]/route';
import { POST as cronReordersRoute } from '@/app/api/cron/reorders/route';
import { POST as logoutRoute } from '@/app/api/auth/logout/route';
import { GET as meRoute } from '@/app/api/auth/me/route';
import { PATCH as verifyLicenseRoute } from '@/app/api/licenses/[id]/verify/route';

describe('DB constraints, triggers, seed idempotency & auth-boundary integration', () => {
  let db: AppDatabase;

  beforeEach(async () => {
    process.env.SEED_DEMO_PASSWORD = 'DemoTestPassword!99';
    process.env.CRON_SECRET = 'cron_test_secret_at_least_24_chars_long';
    const mem = await createMemoryDatabase();
    db = mem.db;
    setDbForTesting(db, mem.pglite);
    await seedDatabase(db);
  });

  afterEach(async () => {
    await closeDbForTesting();
  });

  it('is strictly idempotent on double-seed', async () => {
    const beforeOrgs = await db.select().from(organizations);
    const beforeLots = await db.select().from(coffeeLots);
    const beforeLedger = await db.select().from(ledgerEntries);

    const second = await seedDatabase(db);
    expect(second.seeded).toBe(false);

    expect((await db.select().from(organizations)).length).toBe(beforeOrgs.length);
    expect((await db.select().from(coffeeLots)).length).toBe(beforeLots.length);
    expect((await db.select().from(ledgerEntries)).length).toBe(beforeLedger.length);
  });

  it('enforces DB CHECK blocking Stripe on B2_GREEN_LOT and round-trips bigint > 2^53', async () => {
    await expect(
      db.insert(paymentIntents).values({
        orderId: SEED_IDS.ordWire5,
        lane: 'B2_GREEN_LOT',
        provider: 'stripe',
        providerTxRef: 'cs_illegal_green_lot',
        amountMinor: 315_000n,
        currency: 'USD',
        idempotencyKey: 'illegal-stripe-b2',
        feePayer: 'merchant',
      }),
    ).rejects.toThrow();

    // Bigint > 2^53 round-trip check
    const hugeVal = 9_007_199_254_740_993n; // 2^53 + 1
    await db
      .update(coffeeLots)
      .set({ roastedEtbPerKgMinor: hugeVal })
      .where(eq(coffeeLots.id, SEED_IDS.lotBanko));
    const [fetched] = await db
      .select({ v: coffeeLots.roastedEtbPerKgMinor })
      .from(coffeeLots)
      .where(eq(coffeeLots.id, SEED_IDS.lotBanko));
    expect(fetched?.v).toBe(hugeVal);
  });

  it('enforces append-only triggers on ledger_entries & audit_logs and deferrable balance check', async () => {
    await expect(
      db.execute(sql`UPDATE ledger_entries SET memo = 'tampered'`),
    ).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM ledger_entries`)).rejects.toThrow();

    await db.insert(auditLogs).values({
      action: 'TEST_APPEND',
      entityType: 'order',
      entityId: SEED_IDS.ordChapa,
      requestId: 'req-test-1',
    });
    await expect(
      db.execute(sql`UPDATE audit_logs SET action = 'tampered'`),
    ).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM audit_logs`)).rejects.toThrow();

    // Unbalanced journal must fail at COMMIT via DEFERRABLE INITIALLY DEFERRED constraint trigger
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(ledgerEntries).values({
          journalId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          orgId: SEED_IDS.orgOps,
          account: 'psp_clearing_usd',
          currency: 'USD',
          debitMinor: 500n,
          creditMinor: 0n,
          entryType: 'RECON_ADJ',
          memo: 'unbalanced single leg',
        });
      }),
    ).rejects.toThrow();
  });

  it('enforces scrypt password hash, token_version revocation, cross-tenant IDOR 404, and RBAC 403', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', hash)).toBe(false);

    // Sign session for Org A (Kazanchis) and try to read Org B (Atlas) order -> 404
    const [kazUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, SEED_IDS.userCafeKazanchis));
    const kazToken = signSessionToken({
      sub: kazUser!.id,
      orgId: kazUser!.orgId,
      role: kazUser!.role,
      tv: kazUser!.tokenVersion,
    });
    expect(verifySessionToken(kazToken)?.sub).toBe(kazUser!.id);

    const cookieHeader = buildSessionCookieHeader(kazToken).split(';')[0]!;
    const idorRes = await getOrderRoute(
      new Request(`http://localhost:3000/api/orders/${SEED_IDS.ordChapa}`, {
        headers: { cookie: cookieHeader },
      }),
      { params: Promise.resolve({ id: SEED_IDS.ordChapa }) },
    );
    expect(idorRes.status).toBe(404);

    // Non-ops user trying to verify license -> 403
    const rbacRes = await verifyLicenseRoute(
      new Request(`http://localhost:3000/api/licenses/${SEED_IDS.licGedeb}/verify`, {
        method: 'PATCH',
        headers: {
          cookie: cookieHeader,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ status: 'VERIFIED' }),
      }),
      { params: Promise.resolve({ id: SEED_IDS.licGedeb }) },
    );
    expect(rbacRes.status).toBe(403);

    // Logout bumps token_version -> old cookie immediately fails /api/auth/me with 401
    const logoutRes = await logoutRoute(
      new Request('http://localhost:3000/api/auth/logout', {
        method: 'POST',
        headers: { cookie: cookieHeader, origin: 'http://localhost:3000' },
      }),
    );
    expect(logoutRes.status).toBe(200);

    const afterLogoutMe = await meRoute(
      new Request('http://localhost:3000/api/auth/me', {
        headers: { cookie: cookieHeader },
      }),
    );
    expect(afterLogoutMe.status).toBe(401);
  });

  it('escapes CSV formulas, enforces CSRF origin, redacts secrets, and dedupes reorder cron', async () => {
    expect(escapeCsvCell('=CMD|\' /C calc\'!A0')).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell('+123')).toBe("'+123");
    expect(escapeCsvCell('-123')).toBe("'-123");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('\tfoo')).toBe("'\tfoo");
    const csv = buildSafeCsv(['col'], [['=1+1']]);
    expect(csv).toContain("'=1+1");

    // CSRF rejects evil Origin on cookie mutation
    expect(() =>
      assertCsrfOrigin(
        new Request('http://localhost:3000/api/orders', {
          method: 'POST',
          headers: {
            cookie: 'kf_session=abc',
            origin: 'https://evil.example.com',
          },
        }),
      ),
    ).toThrow(/not allowlisted/);

    // Secret/PII redaction
    const redacted = redactForLog({
      authorization: 'Bearer sk_live_secret123',
      nested: {
        phoneE164: '+251911223344',
        msg: 'Contact test@example.com with sk_test_abc123',
      },
    }) as { authorization: string; nested: { phoneE164: string; msg: string } };
    expect(redacted.authorization).toBe('<REDACTED>');
    expect(redacted.nested.phoneE164).toBe('<REDACTED>');
    expect(redacted.nested.msg).not.toContain('test@example.com');
    expect(redacted.nested.msg).not.toContain('sk_test_abc123');

    // Cron route fails closed without/wrong Bearer token
    const noAuth = await cronReordersRoute(
      new Request('http://localhost:3000/api/cron/reorders', { method: 'POST' }),
    );
    expect(noAuth.status).toBe(401);

    const badAuth = await cronReordersRoute(
      new Request('http://localhost:3000/api/cron/reorders', {
        method: 'POST',
        headers: { authorization: 'Bearer wrong_secret' },
      }),
    );
    expect(badAuth.status).toBe(401);

    // First valid cron call enqueues 1 due reorder reminder
    const ok1 = await cronReordersRoute(
      new Request('http://localhost:3000/api/cron/reorders', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      }),
    );
    expect(ok1.status).toBe(200);
    const body1 = (await ok1.json()) as { checked: number; enqueued: number; deduped: number };
    expect(body1.checked).toBe(1);
    expect(body1.enqueued).toBe(1);

    // Second run same day checks 0 (nextDueAt advanced) — and even if due again, dedupeKey blocks dupes
    const ok2 = await cronReordersRoute(
      new Request('http://localhost:3000/api/cron/reorders', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      }),
    );
    const body2 = (await ok2.json()) as { checked: number; enqueued: number };
    expect(body2.checked).toBe(0);
    expect(body2.enqueued).toBe(0);

    const remindRows = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.topic, 'reorder.remind'));
    expect(remindRows.length).toBe(1);
  });
});
