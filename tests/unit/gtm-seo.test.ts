import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicLotSummary } from '@/lib/contracts';
import {
  SMS_MAX_LENGTH,
  buildEmailReorderMessage,
  buildReorderCheckoutUrl,
  buildSmsReorderMessage,
  buildTelegramReorderMessage,
} from '@/lib/gtm/reorder-templates';
import {
  buildBreadcrumbJsonLd,
  buildOriginCollectionJsonLd,
  buildOriginFaqJsonLd,
  buildProductJsonLd,
  resolveAppUrl,
  safeJsonLdStringify,
} from '@/lib/seo/schema';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';

const { mockListPublishedLots } = vi.hoisted(() => ({
  mockListPublishedLots: vi.fn<() => Promise<PublicLotSummary[]>>(),
}));

vi.mock('@/lib/queries/catalog', () => ({
  listPublishedLots: mockListPublishedLots,
}));

function makeLot(overrides: Partial<PublicLotSummary> = {}): PublicLotSummary {
  return {
    id: '55555555-5555-4555-8555-555555555501',
    slug: 'gedeb-worka-sakaro-g1-washed',
    title: 'Gedeb Worka Sakaro G1 Washed',
    originRegion: 'Yirgacheffe',
    woreda: 'Gedeb',
    washingStation: 'Worka Sakaro Central Mill',
    producerName: 'Worka Sakaro Washing Station',
    exporterName: 'Gedeb Highland Coffee Exporters PLC',
    licenseNumber: 'ECTA-1106-2025-0041',
    licenseType: 'CORPORATE_EXPORTER',
    licenseStatus: 'VERIFIED',
    licenseExpiresAt: '2028-01-01T00:00:00.000Z',
    harvestYear: 2026,
    process: 'WASHED',
    grade: 'G1',
    screenSize: '15+',
    moistureBps: 1110,
    elevationMinM: 2050,
    elevationMaxM: 2250,
    cultivars: ['Wolisho', 'Dega'],
    tastingNotes: ['Jasmine', 'Bergamot', 'White Peach'],
    fobUsdPerKgMinor: '1120',
    roastedEtbPerKgMinor: '165000',
    sampleBoxUsdMinor: '15000',
    eudrDossierUsdMinor: '25000',
    bagWeightKg: 60,
    stockBags: 40,
    stockRoastedKg: 300,
    scaScoreX100: 8825,
    labCertId: 'LAB-ECTA-AA-019',
    qGraderName: 'Dawit Bekele',
    eudrStatus: 'VERIFIED',
    eudrAreaHectaresX100: 485,
    eudrPolygonVertexCount: 5,
    deforestationFreeAttested: true,
    imageStem: 'lot-gedeb-washed',
    imageAlt: 'Washed Ethiopian heirloom green coffee beans',
    ...overrides,
  };
}

const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

beforeEach(() => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://kaffaflow.com';
  mockListPublishedLots.mockReset();
});

afterEach(() => {
  if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
});

describe('SEO JSON-LD schema builders', () => {
  it('escapes </script> XSS payloads and JS line separators while preserving JSON round-trip', () => {
    const hostile = '</script><script>alert(1)</script>\u2028\u2029';
    const encoded = safeJsonLdStringify({ title: hostile });

    expect(encoded).not.toContain('</script>');
    expect(encoded).not.toContain('<');
    expect(encoded).toContain('\\u003c/script>');
    expect(encoded).toContain('\\u2028');
    expect(encoded).toContain('\\u2029');
    expect(JSON.parse(encoded)).toEqual({ title: hostile });
  });

  it('rejects non-HTTP(S) app URLs and trims trailing slashes', () => {
    expect(resolveAppUrl('https://kaffaflow.com///')).toBe('https://kaffaflow.com');
    expect(resolveAppUrl('javascript:alert(1)')).toBe('https://kaffaflow.com');
    expect(resolveAppUrl('')).toBe('https://kaffaflow.com');
  });

  it('builds valid Product JSON-LD with minor-to-decimal USD/ETB offers and additionalProperty', () => {
    const lot = makeLot({
      title: 'Gedeb </script><img src=x onerror=alert(1)>',
      fobUsdPerKgMinor: '1001',
      roastedEtbPerKgMinor: '150099',
      stockBags: 0,
      stockRoastedKg: 45,
    });
    const schema = buildProductJsonLd(lot, 'https://kaffaflow.com/');

    expect(schema['@context']).toBe('https://schema.org');
    expect(schema['@type']).toBe('Product');

    const serialized = safeJsonLdStringify(schema);
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('<img');

    const offers = schema.offers as Array<Record<string, unknown>>;
    expect(offers).toHaveLength(2);

    const usdOffer = offers.find((o) => o.priceCurrency === 'USD');
    const etbOffer = offers.find((o) => o.priceCurrency === 'ETB');
    expect(usdOffer?.price).toBe('10.01');
    expect(usdOffer?.availability).toBe('https://schema.org/OutOfStock');
    expect(etbOffer?.price).toBe('1500.99');
    expect(etbOffer?.availability).toBe('https://schema.org/InStock');

    const props = schema.additionalProperty as Array<{ name: string; value: string }>;
    const propMap = new Map(props.map((p) => [p.name, p.value]));
    expect(propMap.get('SCA Score')).toBe('88.25');
    expect(propMap.get('Process')).toBe('Washed');
    expect(propMap.get('Grade')).toBe('G1');
    expect(propMap.get('Elevation')).toBe('2050-2250 m');
    expect(propMap.get('EUDR Verification Status')).toBe('VERIFIED');
    expect(propMap.get('Directive 1106/2025 License')).toBe('ECTA-1106-2025-0041');
  });

  it('builds CollectionPage, BreadcrumbList, and grounded FAQPage JSON-LD', () => {
    const lots = [
      makeLot(),
      makeLot({
        id: '55555555-5555-4555-8555-555555555502',
        slug: 'gedeb-banko-gotiti-g2-natural',
        title: 'Gedeb Banko Gotiti G2 Natural',
        process: 'NATURAL',
        fobUsdPerKgMinor: '940',
        scaScoreX100: 8650,
        elevationMinM: 1980,
        elevationMaxM: 2150,
        eudrStatus: 'PENDING',
      }),
    ];

    const collection = buildOriginCollectionJsonLd('Yirgacheffe', lots, 'https://kaffaflow.com');
    expect(collection['@context']).toBe('https://schema.org');
    expect(collection['@type']).toBe('CollectionPage');
    const mainList = collection.mainEntity as { numberOfItems: number; itemListElement: Array<{ position: number }> };
    expect(mainList.numberOfItems).toBe(2);
    expect(mainList.itemListElement[0]?.position).toBe(1);
    expect(mainList.itemListElement[1]?.position).toBe(2);

    const breadcrumbs = buildBreadcrumbJsonLd(
      [
        { name: 'Home', path: '/' },
        { name: 'Origins', path: '/origins' },
        { name: 'Yirgacheffe', path: '/origins/Yirgacheffe' },
      ],
      'https://kaffaflow.com',
    );
    expect(breadcrumbs['@type']).toBe('BreadcrumbList');
    const crumbItems = breadcrumbs.itemListElement as Array<{ position: number; item: string }>;
    expect(crumbItems[2]?.item).toBe('https://kaffaflow.com/origins/Yirgacheffe');

    const faq = buildOriginFaqJsonLd('Yirgacheffe', lots);
    expect(faq['@context']).toBe('https://schema.org');
    expect(faq['@type']).toBe('FAQPage');
    const faqText = JSON.stringify(faq);
    expect(faqText).toContain('Natural, Washed');
    expect(faqText).toContain('1980-2250 m');
    expect(faqText).toContain('88.25');
    expect(faqText).toContain('$9.40-$11.20/kg USD FOB');
    expect(faqText).toContain('1 of 2 published Yirgacheffe lots');

    const emptyFaq = buildOriginFaqJsonLd('Kaffa', []);
    expect(emptyFaq['@type']).toBe('FAQPage');
    expect(JSON.stringify(emptyFaq)).toContain('No published lots from Kaffa');
  });
});

describe('Addis cafe reorder reminder templates', () => {
  const baseInput = {
    cafeName: 'Bole Atlas Espresso Bar',
    lotSlug: 'gedeb-worka-sakaro-g1-washed',
    lotTitle: 'Gedeb Worka Sakaro G1 Washed',
    defaultQuantityKg: 15,
    stockRoastedKg: 120,
    roastedEtbPerKgMinor: '165000',
    appUrl: 'https://kaffaflow.com',
    cadenceDays: 14,
  };

  it('builds exact Addis ETB checkout deep link', () => {
    expect(buildReorderCheckoutUrl('gedeb-worka-sakaro-g1-washed', 'https://kaffaflow.com/')).toBe(
      'https://kaffaflow.com/checkout?lot=gedeb-worka-sakaro-g1-washed&lane=A_LOCAL_ETB',
    );
  });

  it('keeps SMS <=160 characters with deep link, honest stock count, and STOP opt-out', () => {
    const normal = buildSmsReorderMessage(baseInput);
    expect(normal.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
    expect(normal).toContain('/checkout?lot=gedeb-worka-sakaro-g1-washed&lane=A_LOCAL_ETB');
    expect(normal).toContain('120kg left');
    expect(normal).toContain('STOP');
    expect(normal).not.toMatch(/[\p{Extended_Pictographic}]/u);

    const longTitle = buildSmsReorderMessage({
      ...baseInput,
      lotTitle: 'Yirgacheffe Gedeb Worka Sakaro Highland Reserve Micro-Lot G1 Washed 2026',
    });
    expect(longTitle.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
    expect(longTitle).toContain('/checkout?lot=gedeb-worka-sakaro-g1-washed&lane=A_LOCAL_ETB');
    expect(longTitle).toContain('120kg left');
    expect(longTitle).toContain('STOP');

    const zeroStock = buildSmsReorderMessage({ ...baseInput, stockRoastedKg: 0 });
    expect(zeroStock.length).toBeLessThanOrEqual(SMS_MAX_LENGTH);
    expect(zeroStock).toContain('0kg left');
  });

  it('formats Telegram and Email reminders with deep links, zero floats, CRLF safety, and no emojis', () => {
    const telegram = buildTelegramReorderMessage({
      ...baseInput,
      stockRoastedKg: 0,
    });
    expect(telegram).toContain('/checkout?lot=gedeb-worka-sakaro-g1-washed&lane=A_LOCAL_ETB');
    expect(telegram).toContain('1,650.00 ETB/kg');
    expect(telegram).toContain('24,750.00 ETB');
    expect(telegram).toContain('0 kg (out of stock');
    expect(telegram).toContain('STOP');
    expect(telegram).not.toMatch(/[\p{Extended_Pictographic}]/u);

    const email = buildEmailReorderMessage({
      ...baseInput,
      lotTitle: 'Bensa Bombe\r\nBcc:evil@example.com',
      stockRoastedKg: 10,
    });
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject).toContain('10 kg left');
    expect(email.text).toContain('/checkout?lot=gedeb-worka-sakaro-g1-washed&lane=A_LOCAL_ETB');
    expect(email.text).toContain('10 kg currently in stock (less than your usual 15 kg order)');
    expect(email.text).toContain('STOP');
    expect(email.text).not.toMatch(/[\p{Extended_Pictographic}]/u);
  });

  it('rejects invalid reorder quantities or negative stock', () => {
    expect(() => buildSmsReorderMessage({ ...baseInput, defaultQuantityKg: 0 })).toThrow(RangeError);
    expect(() => buildSmsReorderMessage({ ...baseInput, stockRoastedKg: -1 })).toThrow(RangeError);
  });
});

describe('robots() and sitemap()', () => {
  it('returns robots rules disallowing private routes and linking sitemap.xml', () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    expect(rules?.disallow).toEqual(['/api/', '/orders', '/login', '/register']);
    expect(rules?.allow).toEqual(['/', '/lots', '/origins', '/compliance', '/roasters', '/checkout']);
    expect(config.sitemap).toBe('https://kaffaflow.com/sitemap.xml');
  });

  it('enumerates core routes, deduplicated origins, and all lot slugs in sitemap()', async () => {
    mockListPublishedLots.mockResolvedValueOnce([
      makeLot({ slug: 'lot-one', originRegion: 'Yirgacheffe' }),
      makeLot({ id: '2', slug: 'lot-two', originRegion: 'Yirgacheffe' }),
      makeLot({ id: '3', slug: 'lot-three', originRegion: 'Sidama' }),
    ]);

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain('https://kaffaflow.com/');
    expect(urls).toContain('https://kaffaflow.com/lots');
    expect(urls).toContain('https://kaffaflow.com/origins');
    expect(urls).toContain('https://kaffaflow.com/compliance');
    expect(urls).toContain('https://kaffaflow.com/roasters');
    expect(urls).toContain('https://kaffaflow.com/checkout');
    expect(urls.filter((u) => u === 'https://kaffaflow.com/origins/Yirgacheffe')).toHaveLength(1);
    expect(urls).toContain('https://kaffaflow.com/origins/Sidama');
    expect(urls).toContain('https://kaffaflow.com/lots/lot-one');
    expect(urls).toContain('https://kaffaflow.com/lots/lot-two');
    expect(urls).toContain('https://kaffaflow.com/lots/lot-three');
  });

  it('falls back to static core routes when DB is unreachable during sitemap()', async () => {
    mockListPublishedLots.mockRejectedValueOnce(new Error('DB offline'));
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toEqual([
      'https://kaffaflow.com/',
      'https://kaffaflow.com/lots',
      'https://kaffaflow.com/origins',
      'https://kaffaflow.com/compliance',
      'https://kaffaflow.com/roasters',
      'https://kaffaflow.com/checkout',
    ]);
  });
});
