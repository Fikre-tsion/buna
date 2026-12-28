import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { auditLogs, exporterLicenses } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VerifyLicenseSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED', 'SUSPENDED', 'EXPIRED']),
    exemptionVerifiedByOps: z.boolean().optional(),
    verifiedFarmAreaX100: z.number().int().min(0).max(1_000_000).optional(),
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
    // SEC-07: Only OPS_ADMIN can verify licenses or >=2ha exemptions
    requireRole(auth, ['OPS_ADMIN']);
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'License not found');

    const [existing] = await db
      .select()
      .from(exporterLicenses)
      .where(eq(exporterLicenses.id, id))
      .limit(1);
    if (!existing) throw new AppError('NOT_FOUND', 404, 'License not found');

    const body = VerifyLicenseSchema.parse(await parseStrictJsonBody(req));

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(exporterLicenses)
        .set({
          status: body.status,
          ...(body.exemptionVerifiedByOps !== undefined
            ? { exemptionVerifiedByOps: body.exemptionVerifiedByOps }
            : {}),
          ...(body.verifiedFarmAreaX100 !== undefined
            ? { verifiedFarmAreaX100: body.verifiedFarmAreaX100 }
            : {}),
          verifiedByUserId: auth.user.id,
          verifiedAt: new Date(),
        })
        .where(eq(exporterLicenses.id, id))
        .returning();
      await tx.insert(auditLogs).values({
        actorUserId: auth.user.id,
        actorOrgId: auth.user.orgId,
        action: 'LICENSE_OPS_REVIEW',
        entityType: 'exporter_license',
        entityId: id,
        requestId,
        beforeJson: { status: existing.status },
        afterJson: { status: body.status, exemptionVerifiedByOps: body.exemptionVerifiedByOps },
      });
      return row;
    });

    return jsonOk({ license: toJsonSafe(updated) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/licenses/[id]/verify');
  }
}
