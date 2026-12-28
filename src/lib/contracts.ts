/**
 * Shared client-safe domain contracts for KaffaFlow.
 * All monetary amounts travel on the wire as decimal minor-unit strings
 * (cents for USD, santim for ETB) — never JS floats.
 */

export type Currency = 'ETB' | 'USD';
export type PaymentProvider = 'chapa' | 'telebirr' | 'stripe' | 'bank_wire';
export type OrderLane =
  | 'A_LOCAL_ETB'
  | 'B1_SAMPLE_USD'
  | 'B1_EUDR_USD'
  | 'B1_SAAS_USD'
  | 'B2_GREEN_LOT';
export type FeePayer = 'merchant' | 'buyer';
export type PricingTier =
  | 'ADD_SAAS_0_PCT'
  | 'ADD_TX_3_5_PCT'
  | 'GLOBAL_STD_4_5_PCT'
  | 'PREEXISTING_0_PCT';
export type CoffeeProcess = 'WASHED' | 'NATURAL' | 'HONEY' | 'ANAEROBIC';
export type LotStatus = 'DRAFT' | 'PUBLISHED' | 'RESERVED' | 'SOLD_OUT' | 'ARCHIVED';
export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'SUSPENDED';
export type UserRole = 'BUYER_CAFE' | 'BUYER_INTL' | 'ROASTER_EXPORTER' | 'OPS_ADMIN';
export type ReorderChannel = 'telegram' | 'sms' | 'email';

export type OrderStatus =
  | 'draft'
  | 'pending_payment'
  | 'awaiting_bank_confirm'
  | 'verified_paid'
  | 'quarantined_mismatch'
  | 'fulfilling'
  | 'fulfilled'
  | 'cancelled'
  | 'refunded'
  | 'disputed';

export type MinorUnitString = string;

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: [number, number][][];
}

export interface PublicLotSummary {
  id: string;
  slug: string;
  title: string;
  originRegion: string;
  woreda: string;
  washingStation: string | null;
  producerName: string;
  exporterName: string;
  licenseNumber: string;
  licenseType: 'CORPORATE_EXPORTER' | 'FARMER_EXPORTER_2HA_EXEMPT' | 'DOMESTIC_ROASTER';
  licenseStatus: VerificationStatus;
  licenseExpiresAt: string;
  harvestYear: number;
  process: CoffeeProcess;
  grade: string;
  screenSize: string;
  moistureBps: number;
  elevationMinM: number;
  elevationMaxM: number;
  cultivars: string[];
  tastingNotes: string[];
  fobUsdPerKgMinor: MinorUnitString;
  roastedEtbPerKgMinor: MinorUnitString;
  sampleBoxUsdMinor: MinorUnitString;
  eudrDossierUsdMinor: MinorUnitString;
  bagWeightKg: number;
  stockBags: number;
  stockRoastedKg: number;
  scaScoreX100: number | null;
  labCertId: string | null;
  qGraderName: string | null;
  eudrStatus: VerificationStatus | null;
  eudrAreaHectaresX100: number | null;
  eudrPolygonVertexCount: number | null;
  deforestationFreeAttested: boolean;
  imageStem: string;
  imageAlt: string;
}

export interface PublicLotDetail extends PublicLotSummary {
  eudrPolygon: GeoJsonPolygon | null;
  eudrCentroidLatE6: number | null;
  eudrCentroidLonE6: number | null;
  eudrAttestationDate: string | null;
  eudrDigestSha256: string | null;
  eudrOutsideEthiopiaWarning: boolean;
  cupping: {
    labCertId: string;
    qGraderId: string;
    qGraderName: string;
    scaScoreX100: number;
    fragranceX100: number;
    flavorX100: number;
    aftertasteX100: number;
    acidityX100: number;
    bodyX100: number;
    balanceX100: number;
    uniformityX100: number;
    cleanCupX100: number;
    sweetnessX100: number;
    overallX100: number;
    moistureBps: number;
    defectCountPrimary: number;
    defectCountSecondary: number;
    cuppedAt: string;
  } | null;
}

export interface FxQuotePublic {
  id: string;
  source: string;
  baseCurrency: 'USD';
  quoteCurrency: 'ETB';
  buyRateMicros: string;
  sellRateMicros: string;
  anchorRateMicros: string;
  fetchedAt: string;
  expiresAt: string;
}

export interface SessionUser {
  id: string;
  orgId: string;
  orgName: string;
  orgSlug: string;
  email: string;
  fullName: string;
  role: UserRole;
  pricingTier: PricingTier;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

export const LOT_IMAGE_BY_REGION = (region: string, process: CoffeeProcess): { stem: string; alt: string } => {
  const r = region.toLowerCase();
  if (r.includes('sidama')) {
    return {
      stem: 'lot-sidama-canopy',
      alt: 'Ripe crimson Ethiopian coffee cherries on shade-grown Sidama highland canopy branch in morning mist',
    };
  }
  if (r.includes('guji') || process === 'ANAEROBIC') {
    return {
      stem: 'lot-guji-cupping',
      alt: 'Ethiopian specialty Q-grader cupping bowls and aged brass spoons arranged on warm stone table',
    };
  }
  return {
    stem: 'lot-gedeb-washed',
    alt: 'Grade-1 washed Ethiopian heirloom green coffee beans beside blank cotton parchment tag and brass spoon on wet basalt',
  };
};
