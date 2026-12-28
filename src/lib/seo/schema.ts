import type { CoffeeProcess, PublicLotDetail, PublicLotSummary } from '@/lib/contracts';
import {
  formatHectaresX100,
  formatMoistureBps,
  formatScoreX100,
  minorToDecimalString,
} from '@/lib/format';

const DEFAULT_APP_URL = 'https://kaffaflow.com';

const PROCESS_LABELS: Record<CoffeeProcess, string> = {
  WASHED: 'Washed',
  NATURAL: 'Natural',
  HONEY: 'Honey',
  ANAEROBIC: 'Anaerobic',
};

export interface JsonLdBreadcrumbItem {
  name: string;
  path: string;
}

/**
 * Resolves a validated HTTP(S) base URL with no trailing slash.
 * Rejects non-HTTP(S) schemes (e.g., javascript:, data:) to protect canonicals and schema URLs.
 */
export function resolveAppUrl(raw?: string): string {
  const candidate = (raw ?? '').trim();
  if (!candidate) return DEFAULT_APP_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_APP_URL;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return DEFAULT_APP_URL;
  }
}

/**
 * Safely serializes JSON-LD payloads for inline <script type="application/ld+json">.
 * Escapes `<` and JS line separators so user/DB strings cannot break out of the script element.
 */
export function safeJsonLdStringify(value: unknown): string {
  return (JSON.stringify(value) ?? 'null')
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function formatProcessLabel(process: CoffeeProcess): string {
  return PROCESS_LABELS[process];
}

function toAbsoluteUrl(baseUrl: string, pathOrUrl: string): string {
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    return resolveAppUrl(pathOrUrl);
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${baseUrl}${normalizedPath}`;
}

export function buildProductJsonLd(
  lot: PublicLotDetail | PublicLotSummary,
  appUrl: string,
): Record<string, unknown> {
  const baseUrl = resolveAppUrl(appUrl);
  const encodedSlug = encodeURIComponent(lot.slug);
  const lotUrl = `${baseUrl}/lots/${encodedSlug}`;
  const fobUsdDecimal = minorToDecimalString(BigInt(lot.fobUsdPerKgMinor));
  const roastedEtbDecimal = minorToDecimalString(BigInt(lot.roastedEtbPerKgMinor));
  const sampleUsdDecimal = minorToDecimalString(BigInt(lot.sampleBoxUsdMinor));
  const processLabel = formatProcessLabel(lot.process);
  const scaText = lot.scaScoreX100 !== null ? formatScoreX100(lot.scaScoreX100) : 'Pending';
  const tastingSummary =
    lot.tastingNotes.length > 0 ? ` Tasting notes: ${lot.tastingNotes.join(', ')}.` : '';
  const scaSummary = lot.scaScoreX100 !== null ? ` SCA ${scaText}.` : '';

  const additionalProperty: Array<{
    '@type': 'PropertyValue';
    name: string;
    value: string;
  }> = [
    { '@type': 'PropertyValue', name: 'SCA Score', value: scaText },
    { '@type': 'PropertyValue', name: 'Process', value: processLabel },
    { '@type': 'PropertyValue', name: 'Grade', value: lot.grade },
    {
      '@type': 'PropertyValue',
      name: 'Elevation',
      value: `${lot.elevationMinM}-${lot.elevationMaxM} m`,
    },
    { '@type': 'PropertyValue', name: 'Origin Region', value: lot.originRegion },
    { '@type': 'PropertyValue', name: 'Woreda', value: lot.woreda },
    { '@type': 'PropertyValue', name: 'Harvest Year', value: String(lot.harvestYear) },
    {
      '@type': 'PropertyValue',
      name: 'Moisture',
      value: formatMoistureBps(lot.moistureBps),
    },
    { '@type': 'PropertyValue', name: 'Screen Size', value: lot.screenSize },
    {
      '@type': 'PropertyValue',
      name: 'Directive 1106/2025 License',
      value: lot.licenseNumber,
    },
    {
      '@type': 'PropertyValue',
      name: 'EUDR Verification Status',
      value: lot.eudrStatus ?? 'PENDING',
    },
    {
      '@type': 'PropertyValue',
      name: 'Deforestation-Free Attestation',
      value: lot.deforestationFreeAttested ? 'Attested' : 'Pending',
    },
    {
      '@type': 'PropertyValue',
      name: 'Sample Box Price (USD)',
      value: sampleUsdDecimal,
    },
  ];

  if (lot.eudrAreaHectaresX100 !== null) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'EUDR Plot Area',
      value: formatHectaresX100(lot.eudrAreaHectaresX100),
    });
  }
  if (lot.qGraderName) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'Q-Grader',
      value: lot.qGraderName,
    });
  }
  if (lot.tastingNotes.length > 0) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'Tasting Notes',
      value: lot.tastingNotes.join(', '),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: lot.title,
    sku: lot.slug,
    description: `${lot.grade} ${processLabel.toLowerCase()} Ethiopian coffee from ${lot.woreda}, ${lot.originRegion} (${lot.elevationMinM}-${lot.elevationMaxM} m).${scaSummary}${tastingSummary}`,
    url: lotUrl,
    image: [`${baseUrl}/images/${lot.imageStem}.webp`, `${baseUrl}/images/${lot.imageStem}.jpg`],
    category: 'Specialty Coffee',
    brand: {
      '@type': 'Brand',
      name: lot.exporterName,
    },
    countryOfOrigin: {
      '@type': 'Country',
      name: 'Ethiopia',
    },
    offers: [
      {
        '@type': 'Offer',
        name: `${lot.title} — Green FOB (per kg)`,
        price: fobUsdDecimal,
        priceCurrency: 'USD',
        availability:
          lot.stockBags > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        url: `${baseUrl}/checkout?lot=${encodedSlug}&lane=B2_GREEN_LOT`,
        seller: {
          '@type': 'Organization',
          name: lot.exporterName,
        },
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: fobUsdDecimal,
          priceCurrency: 'USD',
          unitCode: 'KGM',
          unitText: 'kg',
        },
      },
      {
        '@type': 'Offer',
        name: `${lot.title} — Roasted Wholesale (per kg)`,
        price: roastedEtbDecimal,
        priceCurrency: 'ETB',
        availability:
          lot.stockRoastedKg > 0
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
        url: `${baseUrl}/checkout?lot=${encodedSlug}&lane=A_LOCAL_ETB`,
        seller: {
          '@type': 'Organization',
          name: lot.exporterName,
        },
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: roastedEtbDecimal,
          priceCurrency: 'ETB',
          unitCode: 'KGM',
          unitText: 'kg',
        },
      },
    ],
    additionalProperty,
  };
}

export function buildOriginCollectionJsonLd(
  region: string,
  lots: ReadonlyArray<PublicLotSummary>,
  appUrl: string,
): Record<string, unknown> {
  const baseUrl = resolveAppUrl(appUrl);
  const collectionUrl = `${baseUrl}/origins/${encodeURIComponent(region)}`;
  const noun = lots.length === 1 ? 'lot' : 'lots';

  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${region} Ethiopian Specialty Coffee Lots`,
    url: collectionUrl,
    description: `${lots.length} published Ethiopian specialty coffee ${noun} from ${region} with lab cupping scores and WGS84 EUDR plot verification.`,
    isPartOf: {
      '@type': 'WebSite',
      name: 'KaffaFlow',
      url: baseUrl,
    },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: lots.length,
      itemListElement: lots.map((lot, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${baseUrl}/lots/${encodeURIComponent(lot.slug)}`,
        name: lot.title,
      })),
    },
  };
}

export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<JsonLdBreadcrumbItem>,
  appUrl: string,
): Record<string, unknown> {
  const baseUrl = resolveAppUrl(appUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((entry, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: entry.name,
      item: toAbsoluteUrl(baseUrl, entry.path),
    })),
  };
}

export function buildOriginFaqJsonLd(
  region: string,
  lots: ReadonlyArray<PublicLotSummary>,
): Record<string, unknown> {
  if (lots.length === 0) {
    return {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: `Are ${region} coffee lots currently published on KaffaFlow?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text: `No published lots from ${region} are currently live on KaffaFlow. Check the Harvest Lots catalog for active Ethiopian releases.`,
          },
        },
        {
          '@type': 'Question',
          name: `What verification standards apply to ${region} lots once published?`,
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Every published lot requires an active Ethiopian Directive 1106/2025 exporter license (or verified 2 ha farmer-exporter exemption), lab cupping data, and validated WGS84 EUDR polygon geometry before export dossier download.',
          },
        },
      ],
    };
  }

  const processSet = new Set<string>();
  let minElevation: number | null = null;
  let maxElevation: number | null = null;
  let topScaX100: number | null = null;
  let minFobMinor: bigint | null = null;
  let maxFobMinor: bigint | null = null;
  let eudrVerifiedCount = 0;

  for (const lot of lots) {
    processSet.add(formatProcessLabel(lot.process));
    minElevation =
      minElevation === null ? lot.elevationMinM : Math.min(minElevation, lot.elevationMinM);
    maxElevation =
      maxElevation === null ? lot.elevationMaxM : Math.max(maxElevation, lot.elevationMaxM);
    if (lot.scaScoreX100 !== null) {
      topScaX100 = topScaX100 === null ? lot.scaScoreX100 : Math.max(topScaX100, lot.scaScoreX100);
    }
    const fob = BigInt(lot.fobUsdPerKgMinor);
    minFobMinor = minFobMinor === null || fob < minFobMinor ? fob : minFobMinor;
    maxFobMinor = maxFobMinor === null || fob > maxFobMinor ? fob : maxFobMinor;
    if (lot.eudrStatus === 'VERIFIED') {
      eudrVerifiedCount += 1;
    }
  }

  const processes = Array.from(processSet).sort().join(', ');
  const elevText = `${minElevation ?? 0}-${maxElevation ?? 0} m`;
  const scaText = topScaX100 !== null ? `Top certified SCA score is ${formatScoreX100(topScaX100)}.` : 'Certified SCA scores are pending for these lots.';
  const fobMinStr = minorToDecimalString(minFobMinor ?? 0n);
  const fobMaxStr = minorToDecimalString(maxFobMinor ?? 0n);
  const fobText =
    fobMinStr === fobMaxStr
      ? `$${fobMinStr}/kg USD FOB`
      : `$${fobMinStr}-$${fobMaxStr}/kg USD FOB`;
  const lotNoun = lots.length === 1 ? 'lot' : 'lots';

  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `What coffee processes are currently published from ${region}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `${lots.length} published ${lotNoun} from ${region} currently cover: ${processes}.`,
        },
      },
      {
        '@type': 'Question',
        name: `What are the elevation range and top SCA score for ${region} lots?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Published ${region} lots span ${elevText}. ${scaText}`,
        },
      },
      {
        '@type': 'Question',
        name: `How are ${region} coffee lots priced and settled on KaffaFlow?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Current green-lot FOB pricing ranges from ${fobText}. Commercial green export lots settle through Ethiopian bank Wire, CAD, or LC under NBE 50/50 FX rules. Local Addis roasted wholesale settles in ETB via Telebirr, bank transfer, or Chapa with itemized fee pass-through.`,
        },
      },
      {
        '@type': 'Question',
        name: `Do ${region} lots include EUDR plot verification and Directive 1106/2025 licensing?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `${eudrVerifiedCount} of ${lots.length} published ${region} ${lotNoun} carry verified WGS84 EUDR plot passports. Publishing is blocked unless the exporter holds an active Directive 1106/2025 license or verified 2 ha farmer-exporter exemption.`,
        },
      },
    ],
  };
}
