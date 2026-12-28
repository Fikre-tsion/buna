import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { coffeeLots, cuppingReports } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { getOptionalAuth, requireAuth, requireOrgScope, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CreateCuppingSchema = z
  .object({
    labCertId: z.string().min(3).max(64),
    qGraderId: z.string().min(3).max(64),
    qGraderName: z.string().min(2).max(120),
    scaScoreX100: z.number().int().min(5000).max(10000),
    fragranceX100: z.number().int().min(0).max(1000),
    flavorX100: z.number().int().min(0).max(1000),
    aftertasteX100: z.number().int().min(0).max(1000),
    acidityX100: z.number().int().min(0).max(1000),
    bodyX100: z.number().int().min(0).max(1000),
    balanceX100: z.number().int().min(0).max(1000),
    uniformityX100: z.number().int().min(0).max(1000),
    cleanCupX100: z.number().int().min(0).max(1000),
    sweetnessX100: z.number().int().min(0).max(1000),
    overallX100: z.number().int().min(0).max(1000),
    moistureBps: z.number().int().min(800).max(1400),
    defectCountPrimary: z.number().int().min(0).max(100).default(0),
    defectCountSecondary: z.number().int().min(0).max(100).default(0),
    cuppedAt: z.string().datetime(),
  })
  .strict();

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Lot not found');

    const [lot] = await db.select().from(coffeeLots).where(eq(coffeeLots.id, id)).limit(1);
    if (!lot) throw new AppError('NOT_FOUND', 404, 'Lot not found');

    if (lot.status !== 'PUBLISHED') {
      const auth = await getOptionalAuth(req);
      if (!auth) throw new AppError('NOT_FOUND', 404, 'Lot not found');
      requireOrgScope(auth, lot.orgId, { allowNotFoundMask: true });
    }

    const reports = await db
      .select()
      .from(cuppingReports)
      .where(eq(cuppingReports.lotId, lot.id))
      .orderBy(desc(cuppingReports.cuppedAt));

    return jsonOk({ reports }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]/cupping-reports');
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    requireRole(auth, ['ROASTER_EXPORTER', 'OPS_ADMIN']);
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Lot not found');

    const [lot] = await db.select().from(coffeeLots).where(eq(coffeeLots.id, id)).limit(1);
    if (!lot) throw new AppError('NOT_FOUND', 404, 'Lot not found');
    requireOrgScope(auth, lot.orgId, { allowNotFoundMask: true });

    const body = CreateCuppingSchema.parse(await parseStrictJsonBody(req));
    const [created] = await db
      .insert(cuppingReports)
      .values({
        lotId: lot.id,
        orgId: lot.orgId,
        ...body,
        cuppedAt: new Date(body.cuppedAt),
      })
      .returning();

    return jsonOk({ report: created }, { status: 201, requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]/cupping-reports');
  }
}
