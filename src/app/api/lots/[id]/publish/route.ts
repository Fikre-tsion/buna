import { eq } from 'drizzle-orm';
import { auditLogs, coffeeLots, exporterLicenses } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth, requireOrgScope, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCanPublishLot } from '@/lib/domain/license-gate';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, toJsonSafe } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    const [license] = await db
      .select()
      .from(exporterLicenses)
      .where(eq(exporterLicenses.id, lot.exporterLicenseId))
      .limit(1);
    if (!license) {
      throw new AppError('LICENSE_GATE_BLOCKED', 422, 'Associated exporter license missing');
    }

    // SEC-08: Directive 1106/2025 publish gate
    assertCanPublishLot({
      licenseType: license.licenseType,
      status: license.status,
      expiresAt: license.expiresAt,
      paidCapitalEtbMinor: license.paidCapitalEtbMinor,
      hasEctaCertifiedLab: license.hasEctaCertifiedLab,
      ectaLabCertId: license.ectaLabCertId,
      assignedQGraderId: license.assignedQGraderId,
      exemptionVerifiedByOps: license.exemptionVerifiedByOps,
      farmDeedRef: license.farmDeedRef,
      verifiedFarmAreaX100: license.verifiedFarmAreaX100,
    });

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(coffeeLots)
        .set({ status: 'PUBLISHED', publishedAt: new Date(), updatedAt: new Date() })
        .where(eq(coffeeLots.id, lot.id))
        .returning();
      await tx.insert(auditLogs).values({
        actorUserId: auth.user.id,
        actorOrgId: auth.user.orgId,
        action: 'LOT_PUBLISHED',
        entityType: 'coffee_lot',
        entityId: lot.id,
        requestId,
        beforeJson: { status: lot.status },
        afterJson: { status: 'PUBLISHED', licenseNumber: license.licenseNumber },
      });
      return row;
    });

    return jsonOk({ lot: toJsonSafe(updated) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]/publish');
  }
}
