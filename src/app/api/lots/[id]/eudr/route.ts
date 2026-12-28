import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { coffeeLots, eudrPassports, exporterLicenses, producers } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { getOptionalAuth, requireAuth, requireOrgScope, requireRole } from '@/lib/auth/guards';
import { buildSafeCsv } from '@/lib/domain/csv';
import { AppError } from '@/lib/domain/errors';
import { assertValidEudrPolygon, EUDR_MAX_RAW_BYTES } from '@/lib/domain/eudr-validator';
import { enqueueOutboxEvent } from '@/lib/events/outbox';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UpsertEudrSchema = z
  .object({
    geojsonPolygon: z.unknown(),
    deforestationFreeAttested: z.boolean(),
    attestationDate: z.string().datetime().nullable(),
  })
  .strict();

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = getRequestId(req);
  try {
    await enforceRateLimit(
      'export',
      extractClientIp(req),
      RATE_LIMITS.export.limit,
      RATE_LIMITS.export.windowSec,
    );
    const db = await ensureSeededDb();
    const { id } = await context.params;
    const isUuid = UUID_REGEX.test(id);

    const rows = await db
      .select({
        lot: coffeeLots,
        producer: producers,
        license: exporterLicenses,
        passport: eudrPassports,
      })
      .from(coffeeLots)
      .innerJoin(producers, eq(coffeeLots.producerId, producers.id))
      .innerJoin(exporterLicenses, eq(coffeeLots.exporterLicenseId, exporterLicenses.id))
      .leftJoin(eudrPassports, eq(eudrPassports.lotId, coffeeLots.id))
      .where(isUuid ? eq(coffeeLots.id, id) : eq(coffeeLots.slug, id))
      .limit(1);

    const record = rows[0];
    if (!record) throw new AppError('NOT_FOUND', 404, 'Lot not found');

    if (record.lot.status !== 'PUBLISHED') {
      const auth = await getOptionalAuth(req);
      if (!auth) throw new AppError('NOT_FOUND', 404, 'Lot not found');
      requireOrgScope(auth, record.lot.orgId, { allowNotFoundMask: true });
    }

    if (!record.passport) {
      throw new AppError(
        'INVALID_EUDR_POLYGON',
        422,
        'EUDR geolocation passport is missing for this lot',
      );
    }

    // SEC-08: Re-validate polygon & attestation before exporting EU dossier
    const validation = assertValidEudrPolygon(
      record.passport.geojsonPolygon,
      record.passport.deforestationFreeAttested,
      record.passport.attestationDate,
    );

    const dayKey = new Date().toISOString().slice(0, 10);
    await enqueueOutboxEvent(db, {
      topic: 'posthog.capture',
      dedupeKey: `posthog:eudr_generated:${record.lot.id}:${dayKey}`,
      payload: {
        event: 'eudr_generated',
        distinctId: record.lot.orgId,
        properties: {
          lotSlug: record.lot.slug,
          originRegion: record.lot.originRegion,
        },
      },
    });

    const url = new URL(req.url);
    if (url.searchParams.get('format') === 'csv') {
      const csv = buildSafeCsv(
        [
          'lotSlug',
          'lotTitle',
          'producerName',
          'originRegion',
          'woreda',
          'licenseNumber',
          'areaHectares',
          'centroidLat',
          'centroidLon',
          'deforestationFreeAttested',
          'attestationDate',
          'sha256Digest',
        ],
        [
          [
            record.lot.slug,
            record.lot.title,
            record.producer.name,
            record.lot.originRegion,
            record.lot.woreda,
            record.license.licenseNumber,
            (validation.areaHectaresX100 / 100).toFixed(2),
            (validation.centroidLatE6 / 1_000_000).toFixed(6),
            (validation.centroidLonE6 / 1_000_000).toFixed(6),
            record.passport.deforestationFreeAttested,
            record.passport.attestationDate?.toISOString() ?? '',
            validation.sha256Digest,
          ],
        ],
      );
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="eudr-${record.lot.slug}.csv"`,
          'X-Content-Type-Options': 'nosniff',
          'x-request-id': requestId,
        },
      });
    }

    return jsonOk(
      {
        schemaVersion: 'eudr-dossier-v1',
        generatedAt: new Date().toISOString(),
        lot: {
          id: record.lot.id,
          slug: record.lot.slug,
          title: record.lot.title,
          originRegion: record.lot.originRegion,
          woreda: record.lot.woreda,
          harvestYear: record.lot.harvestYear,
          licenseNumber: record.license.licenseNumber,
          licenseType: record.license.licenseType,
        },
        producer: {
          name: record.producer.name,
          washingStation: record.producer.washingStation,
        },
        geolocation: {
          type: 'Feature',
          geometry: record.passport.geojsonPolygon,
          properties: {
            areaHectaresX100: validation.areaHectaresX100,
            vertexCount: validation.vertexCount,
            centroidLatE6: validation.centroidLatE6,
            centroidLonE6: validation.centroidLonE6,
            outsideEthiopiaWarning: validation.outsideEthiopiaBbox,
            warnings: validation.warnings,
          },
        },
        deforestationFreeAttested: record.passport.deforestationFreeAttested,
        attestationDate: record.passport.attestationDate?.toISOString() ?? null,
        sha256Digest: validation.sha256Digest,
      },
      { requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]/eudr');
  }
}

export async function PUT(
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

    const body = UpsertEudrSchema.parse(await parseStrictJsonBody(req, EUDR_MAX_RAW_BYTES + 16_384));
    const validation = assertValidEudrPolygon(
      body.geojsonPolygon,
      body.deforestationFreeAttested,
      body.attestationDate,
    );

    const existing = await db
      .select({ id: eudrPassports.id })
      .from(eudrPassports)
      .where(eq(eudrPassports.lotId, lot.id))
      .limit(1);

    const polygonTyped = body.geojsonPolygon as {
      type: 'Polygon';
      coordinates: [number, number][][];
    };

    const passport =
      existing.length > 0
        ? (
            await db
              .update(eudrPassports)
              .set({
                geojsonPolygon: polygonTyped,
                areaHectaresX100: validation.areaHectaresX100,
                centroidLatE6: validation.centroidLatE6,
                centroidLonE6: validation.centroidLonE6,
                deforestationFreeAttested: body.deforestationFreeAttested,
                attestationDate: body.attestationDate ? new Date(body.attestationDate) : null,
                sha256Digest: validation.sha256Digest,
                validationStatus: 'VERIFIED',
                lastErrorJson: null,
                updatedAt: new Date(),
              })
              .where(eq(eudrPassports.lotId, lot.id))
              .returning()
          )[0]
        : (
            await db
              .insert(eudrPassports)
              .values({
                lotId: lot.id,
                orgId: lot.orgId,
                producerId: lot.producerId,
                geojsonPolygon: polygonTyped,
                areaHectaresX100: validation.areaHectaresX100,
                centroidLatE6: validation.centroidLatE6,
                centroidLonE6: validation.centroidLonE6,
                deforestationFreeAttested: body.deforestationFreeAttested,
                attestationDate: body.attestationDate ? new Date(body.attestationDate) : null,
                sha256Digest: validation.sha256Digest,
                validationStatus: 'VERIFIED',
              })
              .returning()
          )[0];

    return jsonOk(
      { passport, warnings: validation.warnings, vertexCount: validation.vertexCount },
      { requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/lots/[id]/eudr');
  }
}
