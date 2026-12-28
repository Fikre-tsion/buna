import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { exporterLicenses } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';

const CreateLicenseSchema = z
  .object({
    licenseType: z.enum(['CORPORATE_EXPORTER', 'FARMER_EXPORTER_2HA_EXEMPT', 'DOMESTIC_ROASTER']),
    licenseNumber: z.string().min(4).max(64),
    paidCapitalEtbMinor: z.string().regex(/^(0|[1-9]\d*)$/),
    hasEctaCertifiedLab: z.boolean().default(false),
    ectaLabCertId: z.string().min(3).max(64).optional(),
    assignedQGraderId: z.string().min(3).max(64).optional(),
    farmDeedRef: z.string().min(3).max(64).optional(),
    verifiedFarmAreaX100: z.number().int().min(0).max(1_000_000).optional(),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    requireRole(auth, ['ROASTER_EXPORTER', 'OPS_ADMIN']);

    const rows =
      auth.user.role === 'OPS_ADMIN'
        ? await db.select().from(exporterLicenses)
        : await db
            .select()
            .from(exporterLicenses)
            .where(eq(exporterLicenses.orgId, auth.user.orgId));

    return jsonOk({ licenses: toJsonSafe(rows) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/licenses');
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    requireRole(auth, ['ROASTER_EXPORTER', 'OPS_ADMIN']);

    const body = CreateLicenseSchema.parse(await parseStrictJsonBody(req));
    const issuedAt = new Date(body.issuedAt);
    const expiresAt = new Date(body.expiresAt);
    if (expiresAt <= issuedAt) {
      throw new AppError('VALIDATION_ERROR', 422, 'License expiry must follow issued date');
    }

    // SEC-07: Self-submission always lands as PENDING and exemptionVerifiedByOps=false
    const [created] = await db
      .insert(exporterLicenses)
      .values({
        orgId: auth.user.orgId,
        licenseType: body.licenseType,
        licenseNumber: body.licenseNumber.trim(),
        paidCapitalEtbMinor: BigInt(body.paidCapitalEtbMinor),
        hasEctaCertifiedLab: body.hasEctaCertifiedLab,
        ectaLabCertId: body.ectaLabCertId ?? null,
        assignedQGraderId: body.assignedQGraderId ?? null,
        farmDeedRef: body.farmDeedRef ?? null,
        verifiedFarmAreaX100: body.verifiedFarmAreaX100 ?? null,
        exemptionVerifiedByOps: false,
        issuedAt,
        expiresAt,
        status: 'PENDING',
      })
      .returning();

    return jsonOk({ license: toJsonSafe(created) }, { status: 201, requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/licenses');
  }
}
