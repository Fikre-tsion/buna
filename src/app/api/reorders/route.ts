import { eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { coffeeLots, reorderSchedules } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';

const CreateReorderSchema = z
  .object({
    lotId: z.string().uuid(),
    cadenceDays: z.number().int().min(7).max(180),
    defaultQuantity: z.number().int().min(1).max(1000),
    channel: z.enum(['telegram', 'sms', 'email']),
    contactTarget: z.string().min(3).max(120),
    nextDueAt: z.string().datetime().optional(),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    const rows =
      auth.user.role === 'OPS_ADMIN'
        ? await db.select().from(reorderSchedules)
        : await db
            .select()
            .from(reorderSchedules)
            .where(
              or(
                eq(reorderSchedules.buyerOrgId, auth.user.orgId),
                eq(reorderSchedules.sellerOrgId, auth.user.orgId),
              ),
            );
    // F-12: Mask buyer contact PII from seller organizations
    const safeRows = rows.map((r) =>
      auth.user.role === 'OPS_ADMIN' || r.buyerOrgId === auth.user.orgId
        ? r
        : { ...r, contactTarget: '<REDACTED>' },
    );
    return jsonOk({ schedules: safeRows }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/reorders');
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    const body = CreateReorderSchema.parse(await parseStrictJsonBody(req));

    const [lot] = await db.select().from(coffeeLots).where(eq(coffeeLots.id, body.lotId)).limit(1);
    if (!lot || lot.status !== 'PUBLISHED') {
      throw new AppError('NOT_FOUND', 404, 'Published coffee lot not found');
    }

    const nextDueAt = body.nextDueAt
      ? new Date(body.nextDueAt)
      : new Date(Date.now() + body.cadenceDays * 86_400_000);

    const [created] = await db
      .insert(reorderSchedules)
      .values({
        buyerOrgId: auth.user.orgId,
        sellerOrgId: lot.orgId,
        lotId: lot.id,
        cadenceDays: body.cadenceDays,
        defaultQuantity: body.defaultQuantity,
        channel: body.channel,
        contactTarget: body.contactTarget.trim(),
        nextDueAt,
        active: true,
      })
      .returning();

    return jsonOk({ schedule: created }, { status: 201, requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/reorders');
  }
}
