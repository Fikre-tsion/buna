import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { GeoJsonPolygon } from '@/lib/contracts';
import { hashPassword } from '@/lib/auth/password';
import { validateEudrPolygon } from '@/lib/domain/eudr-validator';
import {
  buildPlatformArJournal,
  buildSettlementJournal,
  buildWireNbeMemoJournal,
} from '@/lib/domain/ledger';
import { grossUpPspFee, DEFAULT_CHAPA_FEE_BPS, mulDivBpsHalfUp } from '@/lib/domain/pricing';
import { getDb, type AppDatabase } from './client';
import {
  bankWireProofs,
  coffeeLots,
  cuppingReports,
  eudrPassports,
  exporterLicenses,
  fxQuotes,
  ledgerEntries,
  orderItems,
  orders,
  organizations,
  paymentIntents,
  producers,
  reorderSchedules,
  subscriptions,
  users,
} from './schema';

// Deterministic UUIDs make double-seeding strictly idempotent across restarts
export const SEED_IDS = {
  orgOps: '11111111-1111-4111-8111-111111111101',
  orgGedeb: '11111111-1111-4111-8111-111111111102',
  orgBensa: '11111111-1111-4111-8111-111111111103',
  orgHambela: '11111111-1111-4111-8111-111111111104',
  orgCafeAtlas: '11111111-1111-4111-8111-111111111105',
  orgCafeKazanchis: '11111111-1111-4111-8111-111111111106',
  orgCafeSarbet: '11111111-1111-4111-8111-111111111107',
  orgBuyerNordic: '11111111-1111-4111-8111-111111111108',
  orgBuyerPacific: '11111111-1111-4111-8111-111111111109',

  userOps: '22222222-2222-4222-8222-222222222201',
  userGedeb: '22222222-2222-4222-8222-222222222202',
  userBensa: '22222222-2222-4222-8222-222222222203',
  userHambela: '22222222-2222-4222-8222-222222222204',
  userCafeAtlas: '22222222-2222-4222-8222-222222222205',
  userCafeKazanchis: '22222222-2222-4222-8222-222222222206',
  userCafeSarbet: '22222222-2222-4222-8222-222222222207',
  userBuyerNordic: '22222222-2222-4222-8222-222222222208',
  userBuyerPacific: '22222222-2222-4222-8222-222222222209',

  prodWorka: '33333333-3333-4333-8333-333333333301',
  prodBombe: '33333333-3333-4333-8333-333333333302',
  prodHambela: '33333333-3333-4333-8333-333333333303',

  licGedeb: '44444444-4444-4444-8444-444444444401',
  licBensa: '44444444-4444-4444-8444-444444444402',
  licHambela: '44444444-4444-4444-8444-444444444403',

  lotWorka: '55555555-5555-4555-8555-555555555501',
  lotBanko: '55555555-5555-4555-8555-555555555502',
  lotBombe: '55555555-5555-4555-8555-555555555503',
  lotShantawene: '55555555-5555-4555-8555-555555555504',
  lotBuku: '55555555-5555-4555-8555-555555555505',

  fxQuote: '66666666-6666-4666-8666-666666666601',

  ordChapa: '77777777-7777-4777-8777-777777777701',
  ordTelebirr: '77777777-7777-4777-8777-777777777702',
  ordSample: '77777777-7777-4777-8777-777777777703',
  ordWire5: '77777777-7777-4777-8777-777777777704',
  ordWire15: '77777777-7777-4777-8777-777777777705',

  piChapa: '88888888-8888-4888-8888-888888888801',
  piTelebirr: '88888888-8888-4888-8888-888888888802',
  piSample: '88888888-8888-4888-8888-888888888803',
  piWire5: '88888888-8888-4888-8888-888888888804',
  piWire15: '88888888-8888-4888-8888-888888888805',

  wireProof5: '99999999-9999-4999-8999-999999999901',
  wireProof15: '99999999-9999-4999-8999-999999999902',

  subAtlas: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  subKazanchis: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02',

  reorderDue: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
  reorderUpcoming: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',

  jChapa: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01',
  jSample: 'cccccccc-cccc-4ccc-8ccc-cccccccccc02',
  jWireMemo: 'cccccccc-cccc-4ccc-8ccc-cccccccccc03',
  jWireAr: 'cccccccc-cccc-4ccc-8ccc-cccccccccc04',
} as const;

export const SEED_POLYGONS: Record<'gedeb' | 'bensa' | 'hambela', GeoJsonPolygon> = {
  gedeb: {
    type: 'Polygon',
    coordinates: [
      [
        [38.248, 5.915],
        [38.2502, 5.915],
        [38.2502, 5.9168],
        [38.248, 5.9168],
        [38.248, 5.915],
      ],
    ],
  },
  bensa: {
    type: 'Polygon',
    coordinates: [
      [
        [38.832, 6.499],
        [38.8338, 6.499],
        [38.8338, 6.5006],
        [38.832, 6.5006],
        [38.832, 6.499],
      ],
    ],
  },
  hambela: {
    type: 'Polygon',
    coordinates: [
      [
        [38.9185, 5.9785],
        [38.92, 5.9785],
        [38.92, 5.98],
        [38.9185, 5.98],
        [38.9185, 5.9785],
      ],
    ],
  },
};

function resolveSeedPassword(): string {
  const fromEnv = process.env.SEED_DEMO_PASSWORD?.trim();
  if (fromEnv && fromEnv.length >= 10) return fromEnv;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SEED_DEMO_PASSWORD (>=10 chars) must be set when seeding in production');
  }
  return crypto.randomBytes(18).toString('base64url');
}

function addMonths(base: Date, months: number): Date {
  const d = new Date(base);
  d.setMonth(d.getMonth() + months);
  return d;
}

export async function seedDatabase(db: AppDatabase): Promise<{ seeded: boolean }> {
  const existingOrg = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, SEED_IDS.orgOps))
    .limit(1);

  if (existingOrg.length > 0) {
    // Refresh FX quote TTL so dev/demo checkout stays active without manual reset
    const now = new Date();
    const expires = new Date(now.getTime() + 14 * 60_000);
    await db
      .update(fxQuotes)
      .set({ fetchedAt: now, expiresAt: expires })
      .where(eq(fxQuotes.id, SEED_IDS.fxQuote));
    return { seeded: false };
  }

  const now = new Date();
  const demoPassword = resolveSeedPassword();
  const passwordHash = await hashPassword(demoPassword);
  const attestedDate = new Date('2025-11-15T08:00:00.000Z');

  // 1. Organizations
  await db
    .insert(organizations)
    .values([
      {
        id: SEED_IDS.orgOps,
        slug: 'kaffaflow-ops',
        legalName: 'KaffaFlow Operations PLC',
        orgType: 'PLATFORM_OPS',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_SAAS_0_PCT',
      },
      {
        id: SEED_IDS.orgGedeb,
        slug: 'gedeb-highland-exporters',
        legalName: 'Gedeb Highland Coffee Exporters PLC',
        orgType: 'ROASTER_EXPORTER',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_SAAS_0_PCT',
      },
      {
        id: SEED_IDS.orgBensa,
        slug: 'sidama-bensa-roasters',
        legalName: 'Sidama Bensa Specialty Roasters & Export',
        orgType: 'ROASTER_EXPORTER',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_TX_3_5_PCT',
      },
      {
        id: SEED_IDS.orgHambela,
        slug: 'hambela-tadesse-estate',
        legalName: 'Hambela Tadesse Family Estate',
        orgType: 'ROASTER_EXPORTER',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_SAAS_0_PCT',
      },
      {
        id: SEED_IDS.orgCafeAtlas,
        slug: 'bole-atlas-espresso',
        legalName: 'Bole Atlas Espresso Bar',
        orgType: 'BUYER_CAFE',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_SAAS_0_PCT',
      },
      {
        id: SEED_IDS.orgCafeKazanchis,
        slug: 'kazanchis-third-wave',
        legalName: 'Kazanchis Third Wave Cafe',
        orgType: 'BUYER_CAFE',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_TX_3_5_PCT',
      },
      {
        id: SEED_IDS.orgCafeSarbet,
        slug: 'sarbet-morning-roast',
        legalName: 'Sarbet Morning Roast',
        orgType: 'BUYER_CAFE',
        countryCode: 'ET',
        defaultCurrency: 'ETB',
        pricingTier: 'ADD_SAAS_0_PCT',
      },
      {
        id: SEED_IDS.orgBuyerNordic,
        slug: 'nordic-light-roasters',
        legalName: 'Nordic Light Roasters AB',
        orgType: 'BUYER_INTL',
        countryCode: 'SE',
        defaultCurrency: 'USD',
        pricingTier: 'GLOBAL_STD_4_5_PCT',
      },
      {
        id: SEED_IDS.orgBuyerPacific,
        slug: 'pacific-coast-micro-roast',
        legalName: 'Pacific Coast Micro-Roast LLC',
        orgType: 'BUYER_INTL',
        countryCode: 'US',
        defaultCurrency: 'USD',
        pricingTier: 'GLOBAL_STD_4_5_PCT',
      },
    ])
    .onConflictDoNothing();

  // 2. Users
  await db
    .insert(users)
    .values([
      {
        id: SEED_IDS.userOps,
        orgId: SEED_IDS.orgOps,
        email: 'ops@kaffaflow.local',
        passwordHash,
        fullName: 'KaffaFlow Operations',
        role: 'OPS_ADMIN',
      },
      {
        id: SEED_IDS.userGedeb,
        orgId: SEED_IDS.orgGedeb,
        email: 'dawit@gedebhighland.local',
        passwordHash,
        fullName: 'Dawit Bekele',
        role: 'ROASTER_EXPORTER',
      },
      {
        id: SEED_IDS.userBensa,
        orgId: SEED_IDS.orgBensa,
        email: 'selamawit@sidamabensa.local',
        passwordHash,
        fullName: 'Selamawit Tadesse',
        role: 'ROASTER_EXPORTER',
      },
      {
        id: SEED_IDS.userHambela,
        orgId: SEED_IDS.orgHambela,
        email: 'tadesse@hambelaestate.local',
        passwordHash,
        fullName: 'Tadesse Gemechu',
        role: 'ROASTER_EXPORTER',
      },
      {
        id: SEED_IDS.userCafeAtlas,
        orgId: SEED_IDS.orgCafeAtlas,
        email: 'hanna@boleatlas.local',
        passwordHash,
        fullName: 'Hanna Girma',
        role: 'BUYER_CAFE',
      },
      {
        id: SEED_IDS.userCafeKazanchis,
        orgId: SEED_IDS.orgCafeKazanchis,
        email: 'yonas@kazanchiswave.local',
        passwordHash,
        fullName: 'Yonas Alemayehu',
        role: 'BUYER_CAFE',
      },
      {
        id: SEED_IDS.userCafeSarbet,
        orgId: SEED_IDS.orgCafeSarbet,
        email: 'bethlehem@sarbetroast.local',
        passwordHash,
        fullName: 'Bethlehem Desta',
        role: 'BUYER_CAFE',
      },
      {
        id: SEED_IDS.userBuyerNordic,
        orgId: SEED_IDS.orgBuyerNordic,
        email: 'sourcing@nordiclight.local',
        passwordHash,
        fullName: 'Freja Lindholm',
        role: 'BUYER_INTL',
      },
      {
        id: SEED_IDS.userBuyerPacific,
        orgId: SEED_IDS.orgBuyerPacific,
        email: 'green@pacificmicro.local',
        passwordHash,
        fullName: 'Marcus Chen',
        role: 'BUYER_INTL',
      },
    ])
    .onConflictDoNothing();

  // 3. Producers (3 real Ethiopian specialty origins)
  await db
    .insert(producers)
    .values([
      {
        id: SEED_IDS.prodWorka,
        orgId: SEED_IDS.orgGedeb,
        name: 'Worka Sakaro Washing Station',
        region: 'Yirgacheffe',
        woreda: 'Gedeb',
        washingStation: 'Worka Sakaro Central Mill',
        farmAreaHectaresX100: 485,
        elevationMinM: 2050,
        elevationMaxM: 2250,
        cultivars: ['Wolisho', 'Dega', '74112'],
      },
      {
        id: SEED_IDS.prodBombe,
        orgId: SEED_IDS.orgBensa,
        name: 'Bombe Daye Cooperative',
        region: 'Sidama',
        woreda: 'Bensa',
        washingStation: 'Bombe Hill Station',
        farmAreaHectaresX100: 352,
        elevationMinM: 1920,
        elevationMaxM: 2180,
        cultivars: ['74158', '74110', 'Sidama Landrace'],
      },
      {
        id: SEED_IDS.prodHambela,
        orgId: SEED_IDS.orgHambela,
        name: 'Hambela Buku Farm',
        region: 'Guji',
        woreda: 'Hambela Wamena',
        washingStation: 'Buku Estate Drying Beds',
        farmAreaHectaresX100: 275,
        elevationMinM: 2150,
        elevationMaxM: 2320,
        cultivars: ['74112', 'Guji Heirloom'],
      },
    ])
    .onConflictDoNothing();

  // 4. Exporter Licenses (Directive 1106/2025)
  const issuedAt = addMonths(now, -6);
  await db
    .insert(exporterLicenses)
    .values([
      {
        id: SEED_IDS.licGedeb,
        orgId: SEED_IDS.orgGedeb,
        licenseType: 'CORPORATE_EXPORTER',
        licenseNumber: 'ECTA-1106-2025-0041',
        paidCapitalEtbMinor: 2_000_000_000n, // ETB 20,000,000.00
        hasEctaCertifiedLab: true,
        ectaLabCertId: 'LAB-ECTA-AA-019',
        assignedQGraderId: 'QGR-ET-0412',
        issuedAt,
        expiresAt: addMonths(now, 14),
        status: 'VERIFIED',
        verifiedByUserId: SEED_IDS.userOps,
        verifiedAt: issuedAt,
      },
      {
        id: SEED_IDS.licBensa,
        orgId: SEED_IDS.orgBensa,
        licenseType: 'CORPORATE_EXPORTER',
        licenseNumber: 'ECTA-1106-2025-0078',
        paidCapitalEtbMinor: 1_650_000_000n, // ETB 16,500,000.00
        hasEctaCertifiedLab: true,
        ectaLabCertId: 'LAB-ECTA-HW-008',
        assignedQGraderId: 'QGR-ET-0589',
        issuedAt,
        expiresAt: addMonths(now, 11),
        status: 'VERIFIED',
        verifiedByUserId: SEED_IDS.userOps,
        verifiedAt: issuedAt,
      },
      {
        id: SEED_IDS.licHambela,
        orgId: SEED_IDS.orgHambela,
        licenseType: 'FARMER_EXPORTER_2HA_EXEMPT',
        licenseNumber: 'ECTA-FE-2025-0114',
        paidCapitalEtbMinor: 0n,
        hasEctaCertifiedLab: false,
        farmDeedRef: 'ORM-GUJ-HMB-2024-882',
        verifiedFarmAreaX100: 275, // 2.75 ha >= 2.00 ha exempt
        exemptionVerifiedByOps: true,
        issuedAt,
        expiresAt: addMonths(now, 18),
        status: 'VERIFIED',
        verifiedByUserId: SEED_IDS.userOps,
        verifiedAt: issuedAt,
      },
    ])
    .onConflictDoNothing();

  // 5. Coffee Lots (4 PUBLISHED + 1 DRAFT demoing EUDR gate)
  await db
    .insert(coffeeLots)
    .values([
      {
        id: SEED_IDS.lotWorka,
        orgId: SEED_IDS.orgGedeb,
        producerId: SEED_IDS.prodWorka,
        exporterLicenseId: SEED_IDS.licGedeb,
        slug: 'gedeb-worka-sakaro-g1-washed',
        title: 'Gedeb Worka Sakaro G1 Washed',
        originRegion: 'Yirgacheffe',
        woreda: 'Gedeb',
        harvestYear: 2026,
        process: 'WASHED',
        grade: 'G1',
        screenSize: '15+',
        moistureBps: 1110,
        cultivars: ['Wolisho', 'Dega', '74112'],
        fobUsdPerKgMinor: 1120n,
        roastedEtbPerKgMinor: 165_000n,
        sampleBoxUsdMinor: 15_000n,
        eudrDossierUsdMinor: 25_000n,
        bagWeightKg: 60,
        stockBags: 40,
        stockRoastedKg: 300,
        status: 'PUBLISHED',
        tastingNotes: ['Jasmine', 'Bergamot', 'White Peach'],
        publishedAt: addMonths(now, -1),
      },
      {
        id: SEED_IDS.lotBanko,
        orgId: SEED_IDS.orgGedeb,
        producerId: SEED_IDS.prodWorka,
        exporterLicenseId: SEED_IDS.licGedeb,
        slug: 'gedeb-banko-gotiti-g2-natural',
        title: 'Gedeb Banko Gotiti G2 Natural',
        originRegion: 'Yirgacheffe',
        woreda: 'Gedeb',
        harvestYear: 2026,
        process: 'NATURAL',
        grade: 'G2',
        screenSize: '14+',
        moistureBps: 1125,
        cultivars: ['Wolisho', 'Dega'],
        fobUsdPerKgMinor: 940n,
        roastedEtbPerKgMinor: 145_000n,
        sampleBoxUsdMinor: 15_000n,
        eudrDossierUsdMinor: 25_000n,
        bagWeightKg: 60,
        stockBags: 60,
        stockRoastedKg: 280,
        status: 'PUBLISHED',
        tastingNotes: ['Apricot', 'Black Tea', 'Cane Sugar'],
        publishedAt: addMonths(now, -1),
      },
      {
        id: SEED_IDS.lotBombe,
        orgId: SEED_IDS.orgBensa,
        producerId: SEED_IDS.prodBombe,
        exporterLicenseId: SEED_IDS.licBensa,
        slug: 'bensa-bombe-g1-natural',
        title: 'Bensa Bombe G1 Natural',
        originRegion: 'Sidama',
        woreda: 'Bensa',
        harvestYear: 2026,
        process: 'NATURAL',
        grade: 'G1',
        screenSize: '15+',
        moistureBps: 1140,
        cultivars: ['74158', '74110', 'Sidama Landrace'],
        fobUsdPerKgMinor: 1050n,
        roastedEtbPerKgMinor: 150_000n,
        sampleBoxUsdMinor: 15_000n,
        eudrDossierUsdMinor: 25_000n,
        bagWeightKg: 60,
        stockBags: 50,
        stockRoastedKg: 450,
        status: 'PUBLISHED',
        tastingNotes: ['Blueberry', 'Hibiscus', 'Dark Cacao'],
        publishedAt: addMonths(now, -1),
      },
      {
        id: SEED_IDS.lotShantawene,
        orgId: SEED_IDS.orgBensa,
        producerId: SEED_IDS.prodBombe,
        exporterLicenseId: SEED_IDS.licBensa,
        slug: 'bensa-shantawene-g1-honey',
        title: 'Bensa Shantawene G1 Honey',
        originRegion: 'Sidama',
        woreda: 'Bensa',
        harvestYear: 2026,
        process: 'HONEY',
        grade: 'G1',
        screenSize: '15+',
        moistureBps: 1130,
        cultivars: ['74158', '74110'],
        fobUsdPerKgMinor: 1080n,
        roastedEtbPerKgMinor: 158_000n,
        sampleBoxUsdMinor: 15_000n,
        eudrDossierUsdMinor: 25_000n,
        bagWeightKg: 60,
        stockBags: 20,
        stockRoastedKg: 100,
        status: 'DRAFT',
        tastingNotes: ['Wild Honey', 'Red Plum', 'Orange Blossom'],
      },
      {
        id: SEED_IDS.lotBuku,
        orgId: SEED_IDS.orgHambela,
        producerId: SEED_IDS.prodHambela,
        exporterLicenseId: SEED_IDS.licHambela,
        slug: 'hambela-buku-g1-anaerobic-natural',
        title: 'Hambela Buku G1 Anaerobic Natural',
        originRegion: 'Guji',
        woreda: 'Hambela Wamena',
        harvestYear: 2026,
        process: 'ANAEROBIC',
        grade: 'G1',
        screenSize: '16+',
        moistureBps: 1100,
        cultivars: ['74112', 'Guji Heirloom'],
        fobUsdPerKgMinor: 1240n,
        roastedEtbPerKgMinor: 175_000n,
        sampleBoxUsdMinor: 15_000n,
        eudrDossierUsdMinor: 25_000n,
        bagWeightKg: 60,
        stockBags: 25,
        stockRoastedKg: 120,
        status: 'PUBLISHED',
        tastingNotes: ['Strawberry', 'Rose Water', 'Ripe Mango'],
        publishedAt: addMonths(now, -1),
      },
    ])
    .onConflictDoNothing();

  // 6. EUDR Passports (using pure validator to guarantee digest + area accuracy)
  const gedebVal = validateEudrPolygon(SEED_POLYGONS.gedeb, true, attestedDate);
  const bensaVal = validateEudrPolygon(SEED_POLYGONS.bensa, true, attestedDate);
  const hambelaVal = validateEudrPolygon(SEED_POLYGONS.hambela, true, attestedDate);
  const shantaweneVal = validateEudrPolygon(SEED_POLYGONS.bensa, false, null);

  await db
    .insert(eudrPassports)
    .values([
      {
        lotId: SEED_IDS.lotWorka,
        orgId: SEED_IDS.orgGedeb,
        producerId: SEED_IDS.prodWorka,
        geojsonPolygon: SEED_POLYGONS.gedeb,
        areaHectaresX100: gedebVal.areaHectaresX100,
        centroidLatE6: gedebVal.centroidLatE6,
        centroidLonE6: gedebVal.centroidLonE6,
        deforestationFreeAttested: true,
        attestationDate: attestedDate,
        sha256Digest: gedebVal.sha256Digest,
        validationStatus: 'VERIFIED',
      },
      {
        lotId: SEED_IDS.lotBanko,
        orgId: SEED_IDS.orgGedeb,
        producerId: SEED_IDS.prodWorka,
        geojsonPolygon: SEED_POLYGONS.gedeb,
        areaHectaresX100: gedebVal.areaHectaresX100,
        centroidLatE6: gedebVal.centroidLatE6,
        centroidLonE6: gedebVal.centroidLonE6,
        deforestationFreeAttested: true,
        attestationDate: attestedDate,
        sha256Digest: gedebVal.sha256Digest,
        validationStatus: 'VERIFIED',
      },
      {
        lotId: SEED_IDS.lotBombe,
        orgId: SEED_IDS.orgBensa,
        producerId: SEED_IDS.prodBombe,
        geojsonPolygon: SEED_POLYGONS.bensa,
        areaHectaresX100: bensaVal.areaHectaresX100,
        centroidLatE6: bensaVal.centroidLatE6,
        centroidLonE6: bensaVal.centroidLonE6,
        deforestationFreeAttested: true,
        attestationDate: attestedDate,
        sha256Digest: bensaVal.sha256Digest,
        validationStatus: 'VERIFIED',
      },
      {
        lotId: SEED_IDS.lotShantawene,
        orgId: SEED_IDS.orgBensa,
        producerId: SEED_IDS.prodBombe,
        geojsonPolygon: SEED_POLYGONS.bensa,
        areaHectaresX100: shantaweneVal.areaHectaresX100,
        centroidLatE6: shantaweneVal.centroidLatE6,
        centroidLonE6: shantaweneVal.centroidLonE6,
        deforestationFreeAttested: false,
        attestationDate: null,
        sha256Digest: null,
        validationStatus: 'PENDING',
      },
      {
        lotId: SEED_IDS.lotBuku,
        orgId: SEED_IDS.orgHambela,
        producerId: SEED_IDS.prodHambela,
        geojsonPolygon: SEED_POLYGONS.hambela,
        areaHectaresX100: hambelaVal.areaHectaresX100,
        centroidLatE6: hambelaVal.centroidLatE6,
        centroidLonE6: hambelaVal.centroidLonE6,
        deforestationFreeAttested: true,
        attestationDate: attestedDate,
        sha256Digest: hambelaVal.sha256Digest,
        validationStatus: 'VERIFIED',
      },
    ])
    .onConflictDoNothing();

  // 7. Cupping Reports
  await db
    .insert(cuppingReports)
    .values([
      {
        lotId: SEED_IDS.lotWorka,
        orgId: SEED_IDS.orgGedeb,
        labCertId: 'LAB-ECTA-AA-019',
        qGraderId: 'QGR-ET-0412',
        qGraderName: 'Dawit Bekele',
        scaScoreX100: 8825,
        fragranceX100: 875,
        flavorX100: 875,
        aftertasteX100: 850,
        acidityX100: 875,
        bodyX100: 825,
        balanceX100: 850,
        uniformityX100: 1000,
        cleanCupX100: 1000,
        sweetnessX100: 1000,
        overallX100: 875,
        moistureBps: 1110,
        defectCountPrimary: 0,
        defectCountSecondary: 1,
        cuppedAt: new Date('2026-02-12T09:00:00.000Z'),
      },
      {
        lotId: SEED_IDS.lotBanko,
        orgId: SEED_IDS.orgGedeb,
        labCertId: 'LAB-ECTA-AA-019',
        qGraderId: 'QGR-ET-0412',
        qGraderName: 'Dawit Bekele',
        scaScoreX100: 8650,
        fragranceX100: 850,
        flavorX100: 850,
        aftertasteX100: 825,
        acidityX100: 850,
        bodyX100: 825,
        balanceX100: 825,
        uniformityX100: 1000,
        cleanCupX100: 1000,
        sweetnessX100: 1000,
        overallX100: 825,
        moistureBps: 1125,
        defectCountPrimary: 0,
        defectCountSecondary: 2,
        cuppedAt: new Date('2026-02-15T09:00:00.000Z'),
      },
      {
        lotId: SEED_IDS.lotBombe,
        orgId: SEED_IDS.orgBensa,
        labCertId: 'LAB-ECTA-HW-008',
        qGraderId: 'QGR-ET-0589',
        qGraderName: 'Selamawit Tadesse',
        scaScoreX100: 8775,
        fragranceX100: 875,
        flavorX100: 875,
        aftertasteX100: 850,
        acidityX100: 850,
        bodyX100: 825,
        balanceX100: 850,
        uniformityX100: 1000,
        cleanCupX100: 1000,
        sweetnessX100: 1000,
        overallX100: 850,
        moistureBps: 1140,
        defectCountPrimary: 0,
        defectCountSecondary: 1,
        cuppedAt: new Date('2026-02-18T10:30:00.000Z'),
      },
      {
        lotId: SEED_IDS.lotBuku,
        orgId: SEED_IDS.orgHambela,
        labCertId: 'LAB-ECTA-AA-019', // External certified lab paired with 2ha exempt farmer-exporter
        qGraderId: 'QGR-ET-0412',
        qGraderName: 'Dawit Bekele',
        scaScoreX100: 8900,
        fragranceX100: 900,
        flavorX100: 875,
        aftertasteX100: 875,
        acidityX100: 875,
        bodyX100: 850,
        balanceX100: 850,
        uniformityX100: 1000,
        cleanCupX100: 1000,
        sweetnessX100: 1000,
        overallX100: 875,
        moistureBps: 1100,
        defectCountPrimary: 0,
        defectCountSecondary: 0,
        cuppedAt: new Date('2026-02-22T09:00:00.000Z'),
      },
    ])
    .onConflictDoNothing();

  // 8. FX Quote (CBE indicative, fresh <=15min window)
  await db
    .insert(fxQuotes)
    .values({
      id: SEED_IDS.fxQuote,
      source: 'CBE_OFFICIAL',
      baseCurrency: 'USD',
      quoteCurrency: 'ETB',
      buyRateMicros: 161_460_000n,
      sellRateMicros: 164_690_000n,
      anchorRateMicros: 165_000_000n,
      fetchedAt: now,
      expiresAt: new Date(now.getTime() + 14 * 60_000),
    })
    .onConflictDoNothing();

  // 9. Subscriptions
  await db
    .insert(subscriptions)
    .values([
      {
        id: SEED_IDS.subAtlas,
        orgId: SEED_IDS.orgCafeAtlas,
        planCode: 'ADDIS_ROASTER_SAAS_2500_ETB',
        currency: 'ETB',
        monthlyFeeMinor: 250_000n,
        txFeeBps: 0,
        status: 'active',
        currentPeriodStart: addMonths(now, 0),
        currentPeriodEnd: addMonths(now, 1),
      },
      {
        id: SEED_IDS.subKazanchis,
        orgId: SEED_IDS.orgCafeKazanchis,
        planCode: 'ADDIS_TX_3_5_PCT',
        currency: 'ETB',
        monthlyFeeMinor: 0n,
        txFeeBps: 350,
        status: 'active',
        currentPeriodStart: addMonths(now, 0),
        currentPeriodEnd: addMonths(now, 1),
      },
    ])
    .onConflictDoNothing();

  // 10. Five Sample Orders exercising all 3 lanes + balanced ledger journals
  const chapaSub = 2_250_000n; // 15 kg * 1,500.00 ETB
  const chapaGross = grossUpPspFee(chapaSub, DEFAULT_CHAPA_FEE_BPS, 0n); // total 2_307_693n, fee 57_692n, var 1n
  const teleSub = 1_650_000n; // 10 kg * 1,650.00 ETB
  const telePlatformFee = mulDivBpsHalfUp(teleSub, 350n, 10_000n); // 57_750n
  const sampleSub = 15_000n; // $150.00
  const samplePlatformFee = mulDivBpsHalfUp(sampleSub, 450n, 10_000n); // 675n
  const samplePspFee = mulDivBpsHalfUp(sampleSub, 290n, 10_000n) + 30n; // 465n
  const wire5Sub = 315_000n; // 5 bags * 60kg * $10.50 = $3,150.00
  const wire5PlatformFee = mulDivBpsHalfUp(wire5Sub, 500n, 10_000n); // 15_750n
  const wire15Sub = 1_008_000n; // 15 bags * 60kg * $11.20 = $10,080.00
  const wire15PlatformFee = mulDivBpsHalfUp(wire15Sub, 450n, 10_000n); // 45_360n

  await db
    .insert(orders)
    .values([
      {
        id: SEED_IDS.ordChapa,
        orderNumber: 'KF-2026-0001',
        buyerOrgId: SEED_IDS.orgCafeAtlas,
        sellerOrgId: SEED_IDS.orgBensa,
        createdByUserId: SEED_IDS.userCafeAtlas,
        lane: 'A_LOCAL_ETB',
        currency: 'ETB',
        status: 'verified_paid',
        subtotalMinor: chapaSub,
        platformFeeMinor: 0n,
        pspFeeMinor: chapaGross.pspFeeOnGrossMinor,
        feePayer: 'buyer',
        totalMinor: chapaGross.grossTotalMinor,
        pricingTierSnapshot: 'ADD_SAAS_0_PCT',
        fxQuoteId: SEED_IDS.fxQuote,
        fxRateMicrosSnapshot: 164_690_000n,
        idempotencyKey: 'seed-ord-chapa-0001',
      },
      {
        id: SEED_IDS.ordTelebirr,
        orderNumber: 'KF-2026-0002',
        buyerOrgId: SEED_IDS.orgCafeKazanchis,
        sellerOrgId: SEED_IDS.orgGedeb,
        createdByUserId: SEED_IDS.userCafeKazanchis,
        lane: 'A_LOCAL_ETB',
        currency: 'ETB',
        status: 'pending_payment',
        subtotalMinor: teleSub,
        platformFeeMinor: telePlatformFee,
        pspFeeMinor: 10_725n,
        feePayer: 'merchant',
        totalMinor: teleSub,
        pricingTierSnapshot: 'ADD_TX_3_5_PCT',
        fxQuoteId: SEED_IDS.fxQuote,
        fxRateMicrosSnapshot: 164_690_000n,
        idempotencyKey: 'seed-ord-telebirr-0002',
      },
      {
        id: SEED_IDS.ordSample,
        orderNumber: 'KF-2026-0003',
        buyerOrgId: SEED_IDS.orgBuyerNordic,
        sellerOrgId: SEED_IDS.orgGedeb,
        createdByUserId: SEED_IDS.userBuyerNordic,
        lane: 'B1_SAMPLE_USD',
        currency: 'USD',
        status: 'verified_paid',
        subtotalMinor: sampleSub,
        platformFeeMinor: samplePlatformFee,
        pspFeeMinor: samplePspFee,
        feePayer: 'merchant',
        totalMinor: sampleSub,
        pricingTierSnapshot: 'GLOBAL_STD_4_5_PCT',
        idempotencyKey: 'seed-ord-sample-0003',
      },
      {
        id: SEED_IDS.ordWire5,
        orderNumber: 'KF-2026-0004',
        buyerOrgId: SEED_IDS.orgBuyerPacific,
        sellerOrgId: SEED_IDS.orgBensa,
        createdByUserId: SEED_IDS.userBuyerPacific,
        lane: 'B2_GREEN_LOT',
        currency: 'USD',
        status: 'awaiting_bank_confirm',
        subtotalMinor: wire5Sub,
        platformFeeMinor: wire5PlatformFee,
        pspFeeMinor: 0n,
        feePayer: 'merchant',
        totalMinor: wire5Sub,
        pricingTierSnapshot: 'GLOBAL_STD_4_5_PCT',
        fxQuoteId: SEED_IDS.fxQuote,
        fxRateMicrosSnapshot: 164_690_000n,
        idempotencyKey: 'seed-ord-wire5-0004',
      },
      {
        id: SEED_IDS.ordWire15,
        orderNumber: 'KF-2026-0005',
        buyerOrgId: SEED_IDS.orgBuyerNordic,
        sellerOrgId: SEED_IDS.orgGedeb,
        createdByUserId: SEED_IDS.userBuyerNordic,
        lane: 'B2_GREEN_LOT',
        currency: 'USD',
        status: 'verified_paid',
        subtotalMinor: wire15Sub,
        platformFeeMinor: wire15PlatformFee,
        pspFeeMinor: 0n,
        feePayer: 'merchant',
        totalMinor: wire15Sub,
        pricingTierSnapshot: 'GLOBAL_STD_4_5_PCT',
        fxQuoteId: SEED_IDS.fxQuote,
        fxRateMicrosSnapshot: 164_690_000n,
        idempotencyKey: 'seed-ord-wire15-0005',
      },
    ])
    .onConflictDoNothing();

  await db.insert(orderItems).values([
    {
      orderId: SEED_IDS.ordChapa,
      lotId: SEED_IDS.lotBombe,
      itemType: 'ROASTED_KG',
      titleSnapshot: 'Bensa Bombe G1 Natural (Roasted)',
      quantity: 15,
      unitPriceMinor: 150_000n,
      lineTotalMinor: chapaSub,
      currency: 'ETB',
    },
    {
      orderId: SEED_IDS.ordTelebirr,
      lotId: SEED_IDS.lotWorka,
      itemType: 'ROASTED_KG',
      titleSnapshot: 'Gedeb Worka Sakaro G1 Washed (Roasted)',
      quantity: 10,
      unitPriceMinor: 165_000n,
      lineTotalMinor: teleSub,
      currency: 'ETB',
    },
    {
      orderId: SEED_IDS.ordSample,
      lotId: SEED_IDS.lotWorka,
      itemType: 'SAMPLE_BOX',
      titleSnapshot: 'Gedeb Worka Sakaro Sample Box (3x250g)',
      quantity: 1,
      unitPriceMinor: sampleSub,
      lineTotalMinor: sampleSub,
      currency: 'USD',
    },
    {
      orderId: SEED_IDS.ordWire5,
      lotId: SEED_IDS.lotBombe,
      itemType: 'GREEN_BAG',
      titleSnapshot: 'Bensa Bombe G1 Natural (60kg Green Bags)',
      quantity: 5,
      unitPriceMinor: 63_000n,
      lineTotalMinor: wire5Sub,
      currency: 'USD',
    },
    {
      orderId: SEED_IDS.ordWire15,
      lotId: SEED_IDS.lotWorka,
      itemType: 'GREEN_BAG',
      titleSnapshot: 'Gedeb Worka Sakaro G1 Washed (60kg Green Bags)',
      quantity: 15,
      unitPriceMinor: 67_200n,
      lineTotalMinor: wire15Sub,
      currency: 'USD',
    },
  ]);

  await db
    .insert(paymentIntents)
    .values([
      {
        id: SEED_IDS.piChapa,
        orderId: SEED_IDS.ordChapa,
        lane: 'A_LOCAL_ETB',
        provider: 'chapa',
        providerTxRef: 'kf-chapa-seed-0001',
        amountMinor: chapaGross.grossTotalMinor,
        currency: 'ETB',
        status: 'succeeded',
        idempotencyKey: 'seed-pi-chapa-0001',
        feePayer: 'buyer',
        estimatedPspFeeMinor: chapaGross.pspFeeOnGrossMinor,
        actualPspFeeMinor: chapaGross.pspFeeOnGrossMinor,
        rawProviderStatus: 'success',
      },
      {
        id: SEED_IDS.piTelebirr,
        orderId: SEED_IDS.ordTelebirr,
        lane: 'A_LOCAL_ETB',
        provider: 'telebirr',
        providerTxRef: 'kf-telebirr-seed-0002',
        amountMinor: teleSub,
        currency: 'ETB',
        status: 'pending',
        idempotencyKey: 'seed-pi-telebirr-0002',
        feePayer: 'merchant',
        estimatedPspFeeMinor: 10_725n,
        rawProviderStatus: 'WAIT_PAY',
      },
      {
        id: SEED_IDS.piSample,
        orderId: SEED_IDS.ordSample,
        lane: 'B1_SAMPLE_USD',
        provider: 'stripe',
        providerTxRef: 'cs_test_seed_sample_0003',
        amountMinor: sampleSub,
        currency: 'USD',
        status: 'succeeded',
        idempotencyKey: 'seed-pi-sample-0003',
        feePayer: 'merchant',
        estimatedPspFeeMinor: samplePspFee,
        actualPspFeeMinor: samplePspFee,
        rawProviderStatus: 'complete',
      },
      {
        id: SEED_IDS.piWire5,
        orderId: SEED_IDS.ordWire5,
        lane: 'B2_GREEN_LOT',
        provider: 'bank_wire',
        providerTxRef: 'KF-WR-202612-0004',
        amountMinor: wire5Sub,
        currency: 'USD',
        status: 'pending',
        idempotencyKey: 'seed-pi-wire5-0004',
        feePayer: 'merchant',
        estimatedPspFeeMinor: 0n,
        rawProviderStatus: 'AWAITING_BANK_CONFIRM',
      },
      {
        id: SEED_IDS.piWire15,
        orderId: SEED_IDS.ordWire15,
        lane: 'B2_GREEN_LOT',
        provider: 'bank_wire',
        providerTxRef: 'KF-WR-202612-0005',
        amountMinor: wire15Sub,
        currency: 'USD',
        status: 'succeeded',
        idempotencyKey: 'seed-pi-wire15-0005',
        feePayer: 'merchant',
        estimatedPspFeeMinor: 0n,
        rawProviderStatus: 'VERIFIED_PAID',
      },
    ])
    .onConflictDoNothing();

  // Metadata-only wire proofs (zero binary upload in MVP)
  await db
    .insert(bankWireProofs)
    .values([
      {
        id: SEED_IDS.wireProof5,
        orderId: SEED_IDS.ordWire5,
        paymentIntentId: SEED_IDS.piWire5,
        wireReference: 'KF-WR-202612-0004',
        settlementMethod: 'WIRE',
        buyerBankName: 'Pacific Commercial Bank',
        swiftMt103Ref: 'MT103-PC-202612-8841',
        beneficiaryBankEt: 'Commercial Bank of Ethiopia [needs real IBAN/SWIFT]',
        submittedByUserId: SEED_IDS.userBuyerPacific,
        verificationStatus: 'PENDING',
        bankCreditValueDate: now,
      },
      {
        id: SEED_IDS.wireProof15,
        orderId: SEED_IDS.ordWire15,
        paymentIntentId: SEED_IDS.piWire15,
        wireReference: 'KF-WR-202612-0005',
        settlementMethod: 'WIRE',
        buyerBankName: 'Skandinaviska Enskilda Banken',
        swiftMt103Ref: 'MT103-SEB-202612-1042',
        beneficiaryBankEt: 'Dashen Bank Addis Ababa [needs real IBAN/SWIFT]',
        submittedByUserId: SEED_IDS.userBuyerNordic,
        verificationStatus: 'VERIFIED',
        verifiedByOpsUserId: SEED_IDS.userOps,
        verifiedAt: now,
        nbeFxRetainedUsdMinor: 504_000n,
        nbeEtbConvertedUsdMinor: 504_000n,
        nbeConversionRateMicros: 164_690_000n,
        nbeEtbCreditedMinor: 83_003_760n,
        fxd042026HedgeRef: 'FXD-04-2026-DEMO-005',
        bankCreditValueDate: now,
      },
    ])
    .onConflictDoNothing();

  // Balanced double-entry journals (verified by deferrable Postgres/PGlite trigger)
  const chapaLines = buildSettlementJournal({
    currency: 'ETB',
    sellerOrgId: SEED_IDS.orgBensa,
    platformOrgId: SEED_IDS.orgOps,
    totalChargedMinor: chapaGross.grossTotalMinor,
    platformFeeMinor: 0n,
    pspFeeMinor: chapaGross.pspFeeOnGrossMinor,
    merchantNetMinor: chapaSub,
    orderNumber: 'KF-2026-0001',
  });
  const sampleLines = buildSettlementJournal({
    currency: 'USD',
    sellerOrgId: SEED_IDS.orgGedeb,
    platformOrgId: SEED_IDS.orgOps,
    totalChargedMinor: sampleSub,
    platformFeeMinor: samplePlatformFee,
    pspFeeMinor: samplePspFee,
    merchantNetMinor: sampleSub - samplePlatformFee - samplePspFee,
    orderNumber: 'KF-2026-0003',
  });
  const wireMemo = buildWireNbeMemoJournal({
    sellerOrgId: SEED_IDS.orgGedeb,
    wireAmountUsdMinor: wire15Sub,
    orderNumber: 'KF-2026-0005',
  });
  const wireAr = buildPlatformArJournal({
    currency: 'USD',
    platformOrgId: SEED_IDS.orgOps,
    platformFeeMinor: wire15PlatformFee,
    orderNumber: 'KF-2026-0005',
  });

  await db.transaction(async (tx) => {
    await tx.insert(ledgerEntries).values([
      ...chapaLines.map((l) => ({
        ...l,
        journalId: SEED_IDS.jChapa,
        orderId: SEED_IDS.ordChapa,
        paymentIntentId: SEED_IDS.piChapa,
      })),
      ...sampleLines.map((l) => ({
        ...l,
        journalId: SEED_IDS.jSample,
        orderId: SEED_IDS.ordSample,
        paymentIntentId: SEED_IDS.piSample,
      })),
      ...wireMemo.lines.map((l) => ({
        ...l,
        journalId: SEED_IDS.jWireMemo,
        orderId: SEED_IDS.ordWire15,
        paymentIntentId: SEED_IDS.piWire15,
      })),
      ...wireAr.map((l) => ({
        ...l,
        journalId: SEED_IDS.jWireAr,
        orderId: SEED_IDS.ordWire15,
        paymentIntentId: SEED_IDS.piWire15,
      })),
    ]);
  });

  // 11. Reorder schedules (1 due now, 1 upcoming)
  await db
    .insert(reorderSchedules)
    .values([
      {
        id: SEED_IDS.reorderDue,
        buyerOrgId: SEED_IDS.orgCafeAtlas,
        sellerOrgId: SEED_IDS.orgBensa,
        lotId: SEED_IDS.lotBombe,
        cadenceDays: 14,
        defaultQuantity: 15,
        channel: 'telegram',
        contactTarget: 'tg:bole-atlas-ops',
        nextDueAt: new Date(now.getTime() - 2 * 3600_000),
        active: true,
      },
      {
        id: SEED_IDS.reorderUpcoming,
        buyerOrgId: SEED_IDS.orgCafeSarbet,
        sellerOrgId: SEED_IDS.orgGedeb,
        lotId: SEED_IDS.lotWorka,
        cadenceDays: 21,
        defaultQuantity: 10,
        channel: 'sms',
        contactTarget: 'sms:sarbet-roast-masked',
        nextDueAt: new Date(now.getTime() + 9 * 86_400_000),
        active: true,
      },
    ])
    .onConflictDoNothing();

  return { seeded: true };
}

// Allow direct CLI invocation: `npm.cmd run db:seed`
const isMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, '/').endsWith('src/db/seed.ts');

if (isMain) {
  getDb()
    .then((db) => seedDatabase(db))
    .then((res) => {
      console.log(JSON.stringify({ ok: true, ...res }));
      process.exit(0);
    })
    .catch((err) => {
      console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      process.exit(1);
    });
}
