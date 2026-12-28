import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { organizations, subscriptions } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';
import { enforceRateLimit, RATE_LIMITS } from '@/lib/security/ratelimit';

const UpdateSubscriptionSchema = z
  .object({
    planCode: z.enum(['ADDIS_ROASTER_SAAS_2500_ETB', 'ADDIS_TX_3_5_PCT', 'GLOBAL_ROASTER_149_USD']),
    targetOrgId: z.string().uuid().optional(),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    requireRole(auth, ['ROASTER_EXPORTER', 'BUYER_CAFE', 'OPS_ADMIN']);

    const rows =
      auth.user.role === 'OPS_ADMIN'
        ? await db.select().from(subscriptions)
        : await db.select().from(subscriptions).where(eq(subscriptions.orgId, auth.user.orgId));

    return jsonOk({ subscriptions: toJsonSafe(rows) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/subscriptions');
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    requireRole(auth, ['ROASTER_EXPORTER', 'BUYER_CAFE', 'OPS_ADMIN']);
    await enforceRateLimit('mutation', auth.user.orgId, RATE_LIMITS.mutation.limit, RATE_LIMITS.mutation.windowSec);

    const body = UpdateSubscriptionSchema.parse(await parseStrictJsonBody(req));
    const planMeta =
      body.planCode === 'ADDIS_ROASTER_SAAS_2500_ETB'
        ? { currency: 'ETB' as const, monthlyFeeMinor: 250_000n, txFeeBps: 0, tier: 'ADD_SAAS_0_PCT' as const }
        : body.planCode === 'ADDIS_TX_3_5_PCT'
          ? { currency: 'ETB' as const, monthlyFeeMinor: 0n, txFeeBps: 350, tier: 'ADD_TX_3_5_PCT' as const }
          : { currency: 'USD' as const, monthlyFeeMinor: 14_900n, txFeeBps: 450, tier: 'GLOBAL_STD_4_5_PCT' as const };

    // F-01: Non-ops tenants may NOT self-activate paid 0%-fee SaaS plans without payment/ops verification.
    if (auth.user.role !== 'OPS_ADMIN' && body.planCode !== 'ADDIS_TX_3_5_PCT') {
      throw new AppError(
        'FORBIDDEN',
        403,
        'Paid subscription activation requires ops verification or settled invoice billing',
      );
    }

    const targetOrgId =
      auth.user.role === 'OPS_ADMIN' && body.targetOrgId ? body.targetOrgId : auth.user.orgId;
    const now = new Date();
    const nextMonth = new Date(now);
    nextMonth.setMonth(nextMonth.getMonth() + 1);

    const sub = await db.transaction(async (tx) => {
      await tx
        .update(subscriptions)
        .set({ status: 'cancelled', updatedAt: now })
        .where(and(eq(subscriptions.orgId, targetOrgId), eq(subscriptions.status, 'active')));

      const [created] = await tx
        .insert(subscriptions)
        .values({
          orgId: targetOrgId,
          planCode: body.planCode,
          currency: planMeta.currency,
          monthlyFeeMinor: planMeta.monthlyFeeMinor,
          txFeeBps: planMeta.txFeeBps,
          status: 'active',
          currentPeriodStart: now,
          currentPeriodEnd: nextMonth,
        })
        .returning();

      await tx
        .update(organizations)
        .set({ pricingTier: planMeta.tier, updatedAt: now })
        .where(eq(organizations.id, targetOrgId));

      return created!;
    });

    return jsonOk({ subscription: toJsonSafe(sub) }, { status: 201, requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/subscriptions');
  }
}
