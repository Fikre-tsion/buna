import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { reorderSchedules } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAnyOrgScope, requireAuth } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PatchReorderSchema = z
  .object({
    cadenceDays: z.number().int().min(7).max(180).optional(),
    defaultQuantity: z.number().int().min(1).max(1000).optional(),
    channel: z.enum(['telegram', 'sms', 'email']).optional(),
    active: z.boolean().optional(),
  })
  .strict();

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Schedule not found');

    const [existing] = await db
      .select()
      .from(reorderSchedules)
      .where(eq(reorderSchedules.id, id))
      .limit(1);
    if (!existing) throw new AppError('NOT_FOUND', 404, 'Schedule not found');
    requireAnyOrgScope(auth, [existing.buyerOrgId], {
      allowNotFoundMask: true,
    });

    const body = PatchReorderSchema.parse(await parseStrictJsonBody(req));
    const [updated] = await db
      .update(reorderSchedules)
      .set({
        ...(body.cadenceDays !== undefined ? { cadenceDays: body.cadenceDays } : {}),
        ...(body.defaultQuantity !== undefined ? { defaultQuantity: body.defaultQuantity } : {}),
        ...(body.channel !== undefined ? { channel: body.channel } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
        updatedAt: new Date(),
      })
      .where(eq(reorderSchedules.id, id))
      .returning();

    return jsonOk({ schedule: updated }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/reorders/[id]');
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Schedule not found');

    const [existing] = await db
      .select()
      .from(reorderSchedules)
      .where(eq(reorderSchedules.id, id))
      .limit(1);
    if (!existing) throw new AppError('NOT_FOUND', 404, 'Schedule not found');
    requireAnyOrgScope(auth, [existing.buyerOrgId], {
      allowNotFoundMask: true,
    });

    await db
      .update(reorderSchedules)
      .set({ active: false, updatedAt: new Date() })
      .where(eq(reorderSchedules.id, id));

    return jsonOk({ deleted: true }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/reorders/[id]');
  }
}
