import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { coffeeLots, exporterLicenses, producers } from '@/db/schema';
import { ensureSeededDb, listPublishedLots } from '@/lib/queries/catalog';
import { requireAuth, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

const MinorStringSchema = z.string().regex(/^[1-9]\d{0,14}$/);

const CreateLotSchema = z
  .object({
    producerId: z.string().uuid(),
    exporterLicenseId: z.string().uuid(),
    title: z.string().min(4).max(160),
    originRegion: z.string().min(2).max(64),
    woreda: z.string().min(2).max(64),
    harvestYear: z.number().int().min(2020).max(2035),
    process: z.enum(['WASHED', 'NATURAL', 'HONEY', 'ANAEROBIC']),
    grade: z.enum(['G1', 'G2', 'G3', 'G4']),
    screenSize: z.string().min(2).max(16),
    moistureBps: z.number().int().min(800).max(1400),
    cultivars: z.array(z.string().min(1).max(64)).min(1).max(10),
    tastingNotes: z.array(z.string().min(1).max(40)).min(1).max(12),
    fobUsdPerKgMinor: MinorStringSchema,
    roastedEtbPerKgMinor: MinorStringSchema,
    sampleBoxUsdMinor: MinorStringSchema.default('15000'),
    eudrDossierUsdMinor: MinorStringSchema.default('25000'),
    bagWeightKg: z.number().int().min(10).max(100).default(60),
    stockBags: z.number().int().min(0).max(10000),
    stockRoastedKg: z.number().int().min(0).max(100000),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    await enforceRateLimit(
      'publicRead',
      extractClientIp(req),
      RATE_LIMITS.publicRead.limit,
      RATE_LIMITS.publicRead.windowSec,
    );
    const url = new URL(req.url);
    const region = url.searchParams.get('region') ?? undefined;
    const processFilter = url.searchParams.get('process') ?? undefined;
    const grade = url.searchParams.get('grade') ?? undefined;
    const minScaRaw = url.searchParams.get('minSca');
    const minSca = minScaRaw !== null ? Number(minScaRaw) : undefined;
    if (minSca !== undefined && (!Number.isFinite(minSca) || minSca < 50 || minSca > 100)) {
      throw new AppError('VALIDATION_ERROR', 422, 'minSca must be between 50 and 100');
    }

    const lots = await listPublishedLots({ region, process: processFilter, grade, minSca });
    return jsonOk(
      { lots, count: lots.length },
      {
        requestId,
        headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/lots');
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    requireRole(auth, ['ROASTER_EXPORTER', 'OPS_ADMIN']);
    await enforceRateLimit('mutation', auth.user.orgId, RATE_LIMITS.mutation.limit, RATE_LIMITS.mutation.windowSec);

    const body = CreateLotSchema.parse(await parseStrictJsonBody(req));

    // SEC-07: Authorize secondary IDs belong to caller's org
    const [producer] = await db
      .select({ id: producers.id })
      .from(producers)
      .where(
        auth.user.role === 'OPS_ADMIN'
          ? eq(producers.id, body.producerId)
          : and(eq(producers.id, body.producerId), eq(producers.orgId, auth.user.orgId)),
      )
      .limit(1);
    if (!producer) {
      throw new AppError('NOT_FOUND', 404, 'Producer not found');
    }

    const [license] = await db
      .select({ id: exporterLicenses.id, orgId: exporterLicenses.orgId })
      .from(exporterLicenses)
      .where(
        auth.user.role === 'OPS_ADMIN'
          ? eq(exporterLicenses.id, body.exporterLicenseId)
          : and(
              eq(exporterLicenses.id, body.exporterLicenseId),
              eq(exporterLicenses.orgId, auth.user.orgId),
            ),
      )
      .limit(1);
    if (!license) {
      throw new AppError('NOT_FOUND', 404, 'Exporter license not found');
    }

    const slug = `${body.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 56)}-${crypto.randomBytes(3).toString('hex')}`;

    const [created] = await db
      .insert(coffeeLots)
      .values({
        orgId: license.orgId,
        producerId: body.producerId,
        exporterLicenseId: body.exporterLicenseId,
        slug,
        title: body.title.trim(),
        originRegion: body.originRegion.trim(),
        woreda: body.woreda.trim(),
        harvestYear: body.harvestYear,
        process: body.process,
        grade: body.grade,
        screenSize: body.screenSize,
        moistureBps: body.moistureBps,
        cultivars: body.cultivars,
        tastingNotes: body.tastingNotes,
        fobUsdPerKgMinor: BigInt(body.fobUsdPerKgMinor),
        roastedEtbPerKgMinor: BigInt(body.roastedEtbPerKgMinor),
        sampleBoxUsdMinor: BigInt(body.sampleBoxUsdMinor),
        eudrDossierUsdMinor: BigInt(body.eudrDossierUsdMinor),
        bagWeightKg: body.bagWeightKg,
        stockBags: body.stockBags,
        stockRoastedKg: body.stockRoastedKg,
        status: 'DRAFT',
      })
      .returning();

    return jsonOk({ lot: toJsonSafe(created) }, { status: 201, requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/lots');
  }
}
