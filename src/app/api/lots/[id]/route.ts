import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { coffeeLots } from '@/db/schema';
import { ensureSeededDb, getLotBySlug } from '@/lib/queries/catalog';
import { getOptionalAuth, requireAuth, requireOrgScope, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PatchLotSchema = z
  .object({
    title: z.string().min(4).max(160).optional(),
    tastingNotes: z.array(z.string().min(1).max(40)).min(1).max(12).optional(),
    stockBags: z.number().int().min(0).max(10000).optional(),
    stockRoastedKg: z.number().int().min(0).max(100000).optional(),
    fobUsdPerKgMinor: z.string().regex(/^(0|[1-9]\d*)$/).optional(),
    roastedEtbPerKgMinor: z.string().regex(/^(0|[1-9]\d*)$/).optional(),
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

    if (!UUID_REGEX.test(id)) {
      const bySlug = await getLotBySlug(id);
      if (!bySlug) throw new AppError('NOT_FOUND', 404, 'Lot not found');
      return jsonOk({ lot: bySlug }, { requestId });
    }

    const [lot] = await db.select().from(coffeeLots).where(eq(coffeeLots.id, id)).limit(1);
    if (!lot) throw new AppError('NOT_FOUND', 404, 'Lot not found');

    if (lot.status !== 'PUBLISHED') {
      const auth = await getOptionalAuth(req);
      if (!auth) throw new AppError('NOT_FOUND', 404, 'Lot not found');
      requireOrgScope(auth, lot.orgId, { allowNotFoundMask: true });
    }

    const detail = lot.status === 'PUBLISHED' ? await getLotBySlug(lot.slug) : null;
    return jsonOk({ lot: detail ?? toJsonSafe(lot) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]');
  }
}

export async function PATCH(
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

    const [existing] = await db.select().from(coffeeLots).where(eq(coffeeLots.id, id)).limit(1);
    if (!existing) throw new AppError('NOT_FOUND', 404, 'Lot not found');
    requireOrgScope(auth, existing.orgId, { allowNotFoundMask: true });

    const body = PatchLotSchema.parse(await parseStrictJsonBody(req));

    // Block financial edits on already-published lots
    if (
      existing.status === 'PUBLISHED' &&
      (body.fobUsdPerKgMinor !== undefined || body.roastedEtbPerKgMinor !== undefined)
    ) {
      throw new AppError(
        'CONFLICT',
        409,
        'Cannot alter financial prices on a PUBLISHED lot; archive and create a new revision.',
      );
    }

    const [updated] = await db
      .update(coffeeLots)
      .set({
        ...(body.title !== undefined ? { title: body.title.trim() } : {}),
        ...(body.tastingNotes !== undefined ? { tastingNotes: body.tastingNotes } : {}),
        ...(body.stockBags !== undefined ? { stockBags: body.stockBags } : {}),
        ...(body.stockRoastedKg !== undefined ? { stockRoastedKg: body.stockRoastedKg } : {}),
        ...(body.fobUsdPerKgMinor !== undefined
          ? { fobUsdPerKgMinor: BigInt(body.fobUsdPerKgMinor) }
          : {}),
        ...(body.roastedEtbPerKgMinor !== undefined
          ? { roastedEtbPerKgMinor: BigInt(body.roastedEtbPerKgMinor) }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(coffeeLots.id, id))
      .returning();

    return jsonOk({ lot: toJsonSafe(updated) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]');
  }
}
