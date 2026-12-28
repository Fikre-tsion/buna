import { cache } from 'react';
import { and, desc, eq, ilike, sql } from 'drizzle-orm';
import {
  LOT_IMAGE_BY_REGION,
  type CoffeeProcess,
  type FxQuotePublic,
  type PublicLotDetail,
  type PublicLotSummary,
  type VerificationStatus,
} from '@/lib/contracts';
import { getDb, type AppDatabase } from '@/db/client';
import { seedDatabase } from '@/db/seed';
import {
  coffeeLots,
  cuppingReports,
  eudrPassports,
  exporterLicenses,
  fxQuotes,
  organizations,
  producers,
} from '@/db/schema';
import { ETHIOPIA_BBOX } from '@/lib/domain/eudr-validator';

const g = globalThis as unknown as {
  __kaffaSeedPromises?: WeakMap<AppDatabase, Promise<void>>;
};
if (!g.__kaffaSeedPromises) {
  g.__kaffaSeedPromises = new WeakMap();
}

/**
 * Ensures PGlite/Postgres is bootstrapped and idempotently seeded on first read.
 * Keyed per db instance via WeakMap so test DB swaps/closes never serve a stale handle,
 * while concurrent SSR requests on the same DB share a single mutexed seed promise.
 */
export async function ensureSeededDb(): Promise<AppDatabase> {
  const db = await getDb();
  if (process.env.NODE_ENV !== 'production' || process.env.AUTO_SEED_DEMO === 'true') {
    let seedPromise = g.__kaffaSeedPromises!.get(db);
    if (!seedPromise) {
      seedPromise = seedDatabase(db)
        .then(() => undefined)
        .catch((err) => {
          g.__kaffaSeedPromises!.delete(db);
          throw err;
        });
      g.__kaffaSeedPromises!.set(db, seedPromise);
    }
    await seedPromise;
  }
  return db;
}

function isOutsideEthiopia(latE6: number | null, lonE6: number | null): boolean {
  if (latE6 === null || lonE6 === null) return false;
  const lat = latE6 / 1_000_000;
  const lon = lonE6 / 1_000_000;
  return (
    lon < ETHIOPIA_BBOX.minLon ||
    lon > ETHIOPIA_BBOX.maxLon ||
    lat < ETHIOPIA_BBOX.minLat ||
    lat > ETHIOPIA_BBOX.maxLat
  );
}

export async function listPublishedLots(filters?: {
  region?: string;
  process?: string;
  minSca?: number;
  grade?: string;
}): Promise<PublicLotSummary[]> {
  const db = await ensureSeededDb();

  const conditions = [eq(coffeeLots.status, 'PUBLISHED')];
  if (filters?.region?.trim()) {
    conditions.push(ilike(coffeeLots.originRegion, filters.region.trim()));
  }
  if (filters?.process?.trim()) {
    const proc = filters.process.trim().toUpperCase();
    if (['WASHED', 'NATURAL', 'HONEY', 'ANAEROBIC'].includes(proc)) {
      conditions.push(eq(coffeeLots.process, proc as CoffeeProcess));
    }
  }
  if (filters?.grade?.trim()) {
    conditions.push(eq(coffeeLots.grade, filters.grade.trim().toUpperCase()));
  }

  const rows = await db
    .select({
      lot: coffeeLots,
      producer: producers,
      org: organizations,
      license: exporterLicenses,
      eudrStatus: eudrPassports.validationStatus,
      eudrAreaHectaresX100: eudrPassports.areaHectaresX100,
      deforestationFreeAttested: eudrPassports.deforestationFreeAttested,
      eudrVertexCount: sql<number | null>`CASE WHEN ${eudrPassports.geojsonPolygon} IS NOT NULL THEN jsonb_array_length(${eudrPassports.geojsonPolygon}->'coordinates'->0) ELSE NULL END`,
    })
    .from(coffeeLots)
    .innerJoin(producers, eq(coffeeLots.producerId, producers.id))
    .innerJoin(organizations, eq(coffeeLots.orgId, organizations.id))
    .innerJoin(exporterLicenses, eq(coffeeLots.exporterLicenseId, exporterLicenses.id))
    .leftJoin(eudrPassports, eq(eudrPassports.lotId, coffeeLots.id))
    .where(and(...conditions))
    .orderBy(desc(coffeeLots.publishedAt));

  const cuppings = await db
    .select()
    .from(cuppingReports)
    .orderBy(desc(cuppingReports.cuppedAt));
  const latestCuppingByLot = new Map<string, (typeof cuppings)[number]>();
  for (const c of cuppings) {
    if (!latestCuppingByLot.has(c.lotId)) {
      latestCuppingByLot.set(c.lotId, c);
    }
  }

  const minScaX100 =
    filters?.minSca !== undefined && Number.isFinite(filters.minSca)
      ? Math.round(filters.minSca * 100)
      : null;

  const summaries: PublicLotSummary[] = [];
  for (const row of rows) {
    const cup = latestCuppingByLot.get(row.lot.id) ?? null;
    if (minScaX100 !== null && (cup === null || cup.scaScoreX100 < minScaX100)) {
      continue;
    }
    const img = LOT_IMAGE_BY_REGION(row.lot.originRegion, row.lot.process);
    const vertexCount = row.eudrVertexCount ?? null;
    summaries.push({
      id: row.lot.id,
      slug: row.lot.slug,
      title: row.lot.title,
      originRegion: row.lot.originRegion,
      woreda: row.lot.woreda,
      washingStation: row.producer.washingStation,
      producerName: row.producer.name,
      exporterName: row.org.legalName,
      licenseNumber: row.license.licenseNumber,
      licenseType: row.license.licenseType,
      licenseStatus: row.license.status as VerificationStatus,
      licenseExpiresAt: row.license.expiresAt.toISOString(),
      harvestYear: row.lot.harvestYear,
      process: row.lot.process as CoffeeProcess,
      grade: row.lot.grade,
      screenSize: row.lot.screenSize,
      moistureBps: row.lot.moistureBps,
      elevationMinM: row.producer.elevationMinM,
      elevationMaxM: row.producer.elevationMaxM,
      cultivars: row.lot.cultivars,
      tastingNotes: row.lot.tastingNotes,
      fobUsdPerKgMinor: row.lot.fobUsdPerKgMinor.toString(),
      roastedEtbPerKgMinor: row.lot.roastedEtbPerKgMinor.toString(),
      sampleBoxUsdMinor: row.lot.sampleBoxUsdMinor.toString(),
      eudrDossierUsdMinor: row.lot.eudrDossierUsdMinor.toString(),
      bagWeightKg: row.lot.bagWeightKg,
      stockBags: row.lot.stockBags,
      stockRoastedKg: row.lot.stockRoastedKg,
      scaScoreX100: cup?.scaScoreX100 ?? null,
      labCertId: cup?.labCertId ?? null,
      qGraderName: cup?.qGraderName ?? null,
      eudrStatus: (row.eudrStatus as VerificationStatus) ?? null,
      eudrAreaHectaresX100: row.eudrAreaHectaresX100 ?? null,
      eudrPolygonVertexCount: vertexCount,
      deforestationFreeAttested: row.deforestationFreeAttested ?? false,
      imageStem: img.stem,
      imageAlt: img.alt,
    });
  }

  return summaries;
}

export const getLotBySlug = cache(async function getLotBySlug(slug: string): Promise<PublicLotDetail | null> {
  const db = await ensureSeededDb();
  const rows = await db
    .select({
      lot: coffeeLots,
      producer: producers,
      org: organizations,
      license: exporterLicenses,
      passport: eudrPassports,
    })
    .from(coffeeLots)
    .innerJoin(producers, eq(coffeeLots.producerId, producers.id))
    .innerJoin(organizations, eq(coffeeLots.orgId, organizations.id))
    .innerJoin(exporterLicenses, eq(coffeeLots.exporterLicenseId, exporterLicenses.id))
    .leftJoin(eudrPassports, eq(eudrPassports.lotId, coffeeLots.id))
    .where(and(eq(coffeeLots.slug, slug), eq(coffeeLots.status, 'PUBLISHED')))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const cups = await db
    .select()
    .from(cuppingReports)
    .where(eq(cuppingReports.lotId, row.lot.id))
    .orderBy(desc(cuppingReports.cuppedAt))
    .limit(1);
  const cup = cups[0] ?? null;

  const img = LOT_IMAGE_BY_REGION(row.lot.originRegion, row.lot.process);
  const vertexCount = row.passport?.geojsonPolygon?.coordinates[0]?.length ?? null;

  return {
    id: row.lot.id,
    slug: row.lot.slug,
    title: row.lot.title,
    originRegion: row.lot.originRegion,
    woreda: row.lot.woreda,
    washingStation: row.producer.washingStation,
    producerName: row.producer.name,
    exporterName: row.org.legalName,
    licenseNumber: row.license.licenseNumber,
    licenseType: row.license.licenseType,
    licenseStatus: row.license.status as VerificationStatus,
    licenseExpiresAt: row.license.expiresAt.toISOString(),
    harvestYear: row.lot.harvestYear,
    process: row.lot.process as CoffeeProcess,
    grade: row.lot.grade,
    screenSize: row.lot.screenSize,
    moistureBps: row.lot.moistureBps,
    elevationMinM: row.producer.elevationMinM,
    elevationMaxM: row.producer.elevationMaxM,
    cultivars: row.lot.cultivars,
    tastingNotes: row.lot.tastingNotes,
    fobUsdPerKgMinor: row.lot.fobUsdPerKgMinor.toString(),
    roastedEtbPerKgMinor: row.lot.roastedEtbPerKgMinor.toString(),
    sampleBoxUsdMinor: row.lot.sampleBoxUsdMinor.toString(),
    eudrDossierUsdMinor: row.lot.eudrDossierUsdMinor.toString(),
    bagWeightKg: row.lot.bagWeightKg,
    stockBags: row.lot.stockBags,
    stockRoastedKg: row.lot.stockRoastedKg,
    scaScoreX100: cup?.scaScoreX100 ?? null,
    labCertId: cup?.labCertId ?? null,
    qGraderName: cup?.qGraderName ?? null,
    eudrStatus: (row.passport?.validationStatus as VerificationStatus) ?? null,
    eudrAreaHectaresX100: row.passport?.areaHectaresX100 ?? null,
    eudrPolygonVertexCount: vertexCount,
    deforestationFreeAttested: row.passport?.deforestationFreeAttested ?? false,
    imageStem: img.stem,
    imageAlt: img.alt,
    eudrPolygon: row.passport?.geojsonPolygon ?? null,
    eudrCentroidLatE6: row.passport?.centroidLatE6 ?? null,
    eudrCentroidLonE6: row.passport?.centroidLonE6 ?? null,
    eudrAttestationDate: row.passport?.attestationDate?.toISOString() ?? null,
    eudrDigestSha256: row.passport?.sha256Digest ?? null,
    eudrOutsideEthiopiaWarning: isOutsideEthiopia(
      row.passport?.centroidLatE6 ?? null,
      row.passport?.centroidLonE6 ?? null,
    ),
    cupping: cup
      ? {
          labCertId: cup.labCertId,
          qGraderId: cup.qGraderId,
          qGraderName: cup.qGraderName,
          scaScoreX100: cup.scaScoreX100,
          fragranceX100: cup.fragranceX100,
          flavorX100: cup.flavorX100,
          aftertasteX100: cup.aftertasteX100,
          acidityX100: cup.acidityX100,
          bodyX100: cup.bodyX100,
          balanceX100: cup.balanceX100,
          uniformityX100: cup.uniformityX100,
          cleanCupX100: cup.cleanCupX100,
          sweetnessX100: cup.sweetnessX100,
          overallX100: cup.overallX100,
          moistureBps: cup.moistureBps,
          defectCountPrimary: cup.defectCountPrimary,
          defectCountSecondary: cup.defectCountSecondary,
          cuppedAt: cup.cuppedAt.toISOString(),
        }
      : null,
  };
});

export async function getOriginsSummary(): Promise<
  Array<{
    region: string;
    lotCount: number;
    minElevationM: number;
    maxElevationM: number;
    topScaX100: number | null;
    avgFobUsdMinor: string;
    sampleImageStem: string;
    sampleImageAlt: string;
  }>
> {
  const lots = await listPublishedLots();
  const buckets = new Map<
    string,
    {
      lotCount: number;
      minElev: number;
      maxElev: number;
      topSca: number | null;
      fobSum: bigint;
      stem: string;
      alt: string;
    }
  >();

  for (const lot of lots) {
    const fob = BigInt(lot.fobUsdPerKgMinor);
    const cur = buckets.get(lot.originRegion);
    if (!cur) {
      buckets.set(lot.originRegion, {
        lotCount: 1,
        minElev: lot.elevationMinM,
        maxElev: lot.elevationMaxM,
        topSca: lot.scaScoreX100,
        fobSum: fob,
        stem: lot.imageStem,
        alt: lot.imageAlt,
      });
    } else {
      cur.lotCount += 1;
      cur.minElev = Math.min(cur.minElev, lot.elevationMinM);
      cur.maxElev = Math.max(cur.maxElev, lot.elevationMaxM);
      if (lot.scaScoreX100 !== null) {
        cur.topSca = cur.topSca === null ? lot.scaScoreX100 : Math.max(cur.topSca, lot.scaScoreX100);
      }
      cur.fobSum += fob;
    }
  }

  return Array.from(buckets.entries())
    .map(([region, b]) => ({
      region,
      lotCount: b.lotCount,
      minElevationM: b.minElev,
      maxElevationM: b.maxElev,
      topScaX100: b.topSca,
      avgFobUsdMinor: (b.fobSum / BigInt(b.lotCount)).toString(),
      sampleImageStem: b.stem,
      sampleImageAlt: b.alt,
    }))
    .sort((a, b) => b.lotCount - a.lotCount || a.region.localeCompare(b.region));
}

export async function getCurrentFxQuote(): Promise<FxQuotePublic> {
  const db = await ensureSeededDb();
  const rows = await db
    .select()
    .from(fxQuotes)
    .orderBy(desc(fxQuotes.fetchedAt))
    .limit(1);

  const row = rows[0];
  if (!row) {
    const now = new Date();
    const exp = new Date(now.getTime() + 14 * 60_000);
    return {
      id: 'indicative-default',
      source: 'CBE_OFFICIAL',
      baseCurrency: 'USD',
      quoteCurrency: 'ETB',
      buyRateMicros: '161460000',
      sellRateMicros: '164690000',
      anchorRateMicros: '165000000',
      fetchedAt: now.toISOString(),
      expiresAt: exp.toISOString(),
    };
  }

  return {
    id: row.id,
    source: row.source,
    baseCurrency: 'USD',
    quoteCurrency: 'ETB',
    buyRateMicros: row.buyRateMicros.toString(),
    sellRateMicros: row.sellRateMicros.toString(),
    anchorRateMicros: row.anchorRateMicros.toString(),
    fetchedAt: row.fetchedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function listPublicRoasters(): Promise<
  Array<{
    id: string;
    legalName: string;
    slug: string;
    licenseNumber: string;
    licenseType: 'CORPORATE_EXPORTER' | 'FARMER_EXPORTER_2HA_EXEMPT' | 'DOMESTIC_ROASTER';
    licenseStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'SUSPENDED';
    expiresAt: string;
    hasEctaCertifiedLab: boolean;
    verifiedFarmAreaX100: number | null;
    lotCount: number;
    region: string;
  }>
> {
  const db = await ensureSeededDb();
  const rows = await db
    .select({
      org: organizations,
      license: exporterLicenses,
    })
    .from(organizations)
    .innerJoin(exporterLicenses, eq(exporterLicenses.orgId, organizations.id))
    .where(eq(organizations.orgType, 'ROASTER_EXPORTER'));

  const lots = await db
    .select({ orgId: coffeeLots.orgId, originRegion: coffeeLots.originRegion })
    .from(coffeeLots)
    .where(eq(coffeeLots.status, 'PUBLISHED'));

  const lotCounts = new Map<string, { count: number; region: string }>();
  for (const l of lots) {
    const cur = lotCounts.get(l.orgId);
    if (!cur) lotCounts.set(l.orgId, { count: 1, region: l.originRegion });
    else cur.count += 1;
  }

  return rows.map((r) => {
    const info = lotCounts.get(r.org.id) ?? { count: 0, region: 'Ethiopia' };
    return {
      id: r.org.id,
      legalName: r.org.legalName,
      slug: r.org.slug,
      licenseNumber: r.license.licenseNumber,
      licenseType: r.license.licenseType,
      licenseStatus: r.license.status,
      expiresAt: r.license.expiresAt.toISOString(),
      hasEctaCertifiedLab: r.license.hasEctaCertifiedLab,
      verifiedFarmAreaX100: r.license.verifiedFarmAreaX100,
      lotCount: info.count,
      region: info.region,
    };
  });
}

export async function listComplianceAuditSummary(): Promise<
  Array<{
    lotId: string;
    slug: string;
    title: string;
    exporterName: string;
    licenseNumber: string;
    licenseType: string;
    licenseStatus: string;
    licenseExpiresAt: string;
    hasEctaCertifiedLab: boolean;
    verifiedFarmAreaX100: number | null;
    eudrStatus: string | null;
    eudrAreaHectaresX100: number | null;
    vertexCount: number | null;
    status: string;
  }>
> {
  const db = await ensureSeededDb();
  const rows = await db
    .select({
      lot: coffeeLots,
      org: organizations,
      license: exporterLicenses,
      eudrStatus: eudrPassports.validationStatus,
      eudrAreaHectaresX100: eudrPassports.areaHectaresX100,
      eudrVertexCount: sql<number | null>`CASE WHEN ${eudrPassports.geojsonPolygon} IS NOT NULL THEN jsonb_array_length(${eudrPassports.geojsonPolygon}->'coordinates'->0) ELSE NULL END`,
    })
    .from(coffeeLots)
    .innerJoin(organizations, eq(coffeeLots.orgId, organizations.id))
    .innerJoin(exporterLicenses, eq(coffeeLots.exporterLicenseId, exporterLicenses.id))
    .leftJoin(eudrPassports, eq(eudrPassports.lotId, coffeeLots.id))
    .where(eq(coffeeLots.status, 'PUBLISHED'))
    .orderBy(desc(coffeeLots.createdAt));

  return rows.map((r) => ({
    lotId: r.lot.id,
    slug: r.lot.slug,
    title: r.lot.title,
    exporterName: r.org.legalName,
    licenseNumber: r.license.licenseNumber,
    licenseType: r.license.licenseType,
    licenseStatus: r.license.status,
    licenseExpiresAt: r.license.expiresAt.toISOString(),
    hasEctaCertifiedLab: r.license.hasEctaCertifiedLab,
    verifiedFarmAreaX100: r.license.verifiedFarmAreaX100,
    eudrStatus: r.eudrStatus ?? null,
    eudrAreaHectaresX100: r.eudrAreaHectaresX100 ?? null,
    vertexCount: r.eudrVertexCount ?? null,
    status: r.lot.status,
  }));
}
