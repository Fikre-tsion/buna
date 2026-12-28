import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Download, ShieldCheck, AlertTriangle } from 'lucide-react';
import { EudrPolygonSvg } from '@/components/ui/EudrPolygonSvg';
import { EventBeacon } from '@/components/ui/EventBeacon';
import { LotImage } from '@/components/ui/LotImage';
import { TibebDivider } from '@/components/ui/TibebDivider';
import {
  formatHectaresX100,
  formatMoistureBps,
  formatMoneyMinor,
  formatScoreX100,
  mulDivBpsHalfUp,
} from '@/lib/format';
import { getLotBySlug } from '@/lib/queries/catalog';
import {
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
  resolveAppUrl,
  safeJsonLdStringify,
} from '@/lib/seo/schema';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const lot = await getLotBySlug(slug);
  if (!lot) return { title: 'Lot not found' };

  const appUrl = resolveAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  const canonicalUrl = `${appUrl}/lots/${encodeURIComponent(lot.slug)}`;
  const title = `${lot.title} (${lot.originRegion})`;
  const description = `${lot.grade} ${lot.process.toLowerCase()} Ethiopian lot from ${lot.woreda}, ${lot.originRegion}. SCA ${formatScoreX100(lot.scaScoreX100)}, FOB ${formatMoneyMinor(lot.fobUsdPerKgMinor, 'USD')}/kg.`;
  const ogImageUrl = `${appUrl}/images/${lot.imageStem}.webp`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: 'website',
      title,
      description,
      url: canonicalUrl,
      siteName: 'KaffaFlow',
      images: [{ url: ogImageUrl, alt: lot.imageAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function LotDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const lot = await getLotBySlug(slug);
  if (!lot) notFound();

  const sampleMinor = BigInt(lot.sampleBoxUsdMinor);
  const samplePlatformFee = mulDivBpsHalfUp(sampleMinor, 450n, 10_000n);
  const greenFiveBagsMinor = BigInt(lot.fobUsdPerKgMinor) * BigInt(lot.bagWeightKg) * 5n;
  const greenArFee = mulDivBpsHalfUp(greenFiveBagsMinor, 500n, 10_000n);
  const appUrl = resolveAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  const productJsonLd = buildProductJsonLd(lot, appUrl);
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: 'Home', path: '/' },
      { name: 'Harvest Lots', path: '/lots' },
      { name: lot.originRegion, path: `/origins/${encodeURIComponent(lot.originRegion)}` },
      { name: lot.title, path: `/lots/${encodeURIComponent(lot.slug)}` },
    ],
    appUrl,
  );

  return (
    <div className="kf-container py-10 md:py-14">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(productJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbJsonLd) }}
      />
      <EventBeacon
        event="lot_viewed"
        properties={{
          lotSlug: lot.slug,
          originRegion: lot.originRegion,
          process: lot.process,
          grade: lot.grade,
        }}
      />

      <Link
        href="/lots"
        className="inline-flex min-h-[44px] items-center gap-2 text-[0.875rem] font-medium text-ink-secondary hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>Back to harvest lots</span>
      </Link>

      {/* 7/5 Above-the-Fold Monograph Split */}
      <div className="mt-6 grid gap-10 lg:grid-cols-12 lg:items-start">
        <figure className="lg:col-span-7">
          <div className="aspect-[4/3] w-full overflow-hidden bg-surface md:aspect-[5/4]">
            <LotImage
              stem={lot.imageStem}
              alt={lot.imageAlt}
              priority
              className="h-full w-full"
              sizes="(max-width: 1024px) 100vw, 58vw"
            />
          </div>
          <figcaption className="mt-3 text-[0.8125rem] text-ink-muted">
            {lot.washingStation ?? lot.producerName} · {lot.woreda}, {lot.originRegion} ({lot.elevationMinM}–{lot.elevationMaxM} m)
          </figcaption>
        </figure>

        <div className="space-y-6 lg:sticky lg:top-24 lg:col-span-5">
          <div>
            <h1 className="heading-chapter text-ink">{lot.title}</h1>
            <p className="mt-2 text-[1rem] text-ink-secondary">
              {lot.exporterName} · {lot.process.charAt(0) + lot.process.slice(1).toLowerCase()} ·{' '}
              {lot.grade} · {lot.harvestYear}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-hairline py-3 text-[0.875rem]">
            {lot.eudrStatus === 'VERIFIED' ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-verified">
                <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                EUDR verified ({lot.eudrPolygonVertexCount ?? 0} vertices)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                EUDR review required
              </span>
            )}
            <span className="data-mono text-ink-secondary">{lot.licenseNumber}</span>
          </div>

          <div>
            <p className="text-[0.8125rem] font-medium text-ink-muted">Tasting profile</p>
            <p className="mt-1 font-display text-[1.45rem] leading-[1.3] text-ink">
              {lot.tastingNotes.join(' · ')}
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-4 border-t border-hairline pt-4 text-[0.875rem]">
            <div>
              <dt className="text-ink-muted">SCA score</dt>
              <dd className="data-mono mt-1 text-[1.125rem] font-medium text-ink">
                {formatScoreX100(lot.scaScoreX100)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">FOB price</dt>
              <dd className="data-mono mt-1 text-[1.125rem] font-medium text-ink">
                {formatMoneyMinor(lot.fobUsdPerKgMinor, 'USD')}/kg
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Local roasted</dt>
              <dd className="data-mono mt-1 font-medium text-ink">
                {formatMoneyMinor(lot.roastedEtbPerKgMinor, 'ETB')}/kg
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Available stock</dt>
              <dd className="data-mono mt-1 font-medium text-ink">
                {lot.stockBags} bags · {lot.stockRoastedKg} kg
              </dd>
            </div>
          </dl>

          {/* 1 filled primary CTA + quiet secondary links */}
          <div className="space-y-3 pt-2">
            <Link
              href={`/checkout?lot=${lot.slug}&lane=A_LOCAL_ETB`}
              className="kf-btn-primary w-full"
            >
              Order Roasted (ETB)
            </Link>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <Link
                href={`/checkout?lot=${lot.slug}&lane=B1_SAMPLE_USD`}
                className="kf-btn-outline w-full text-[0.875rem]"
              >
                $150 Sample Box
              </Link>
              <Link
                href={`/checkout?lot=${lot.slug}&lane=B2_GREEN_LOT`}
                className="kf-btn-outline w-full text-[0.875rem]"
              >
                Green Lot Wire
              </Link>
            </div>
          </div>
        </div>
      </div>

      <TibebDivider className="my-16" />

      {/* Lab Cupping Sheet + EUDR Passport Folio */}
      <div className="grid gap-12 lg:grid-cols-12">
        <section className="lg:col-span-6" aria-labelledby="lab-sheet-heading">
          <h2 id="lab-sheet-heading" className="heading-chapter text-ink">
            Lab specification sheet
          </h2>
          <dl className="mt-6 divide-y divide-hairline border-y border-hairline text-[0.875rem]">
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-ink-secondary">Producer / station</dt>
              <dd className="text-right font-medium text-ink">{lot.producerName}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-ink-secondary">Cultivars</dt>
              <dd className="text-right text-ink">{lot.cultivars.join(', ')}</dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-ink-secondary">Screen size &amp; moisture</dt>
              <dd className="data-mono text-right text-ink">
                {lot.screenSize} · {formatMoistureBps(lot.moistureBps)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-ink-secondary">Directive 1106/2025 license</dt>
              <dd className="data-mono text-right text-ink">{lot.licenseNumber}</dd>
            </div>
            {lot.cupping && (
              <>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Lab certificate / Q-Grader</dt>
                  <dd className="data-mono text-right text-ink">
                    {lot.cupping.labCertId} · {lot.cupping.qGraderName}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Fragrance / Flavor / Aftertaste</dt>
                  <dd className="data-mono text-right text-ink">
                    {formatScoreX100(lot.cupping.fragranceX100)} / {formatScoreX100(lot.cupping.flavorX100)} / {formatScoreX100(lot.cupping.aftertasteX100)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Acidity / Body / Balance</dt>
                  <dd className="data-mono text-right text-ink">
                    {formatScoreX100(lot.cupping.acidityX100)} / {formatScoreX100(lot.cupping.bodyX100)} / {formatScoreX100(lot.cupping.balanceX100)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-ink-secondary">Defects (primary / secondary)</dt>
                  <dd className="data-mono text-right text-ink">
                    {lot.cupping.defectCountPrimary} / {lot.cupping.defectCountSecondary}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </section>

        <section className="lg:col-span-6" aria-labelledby="eudr-passport-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="eudr-passport-heading" className="heading-chapter text-ink">
              EUDR plot passport
            </h2>
            <a
              href={`/api/lots/${lot.id}/eudr`}
              target="_blank"
              rel="noopener noreferrer"
              className="kf-link inline-flex min-h-[44px] items-center gap-1.5 text-[0.875rem] font-medium"
            >
              <span>Export JSON dossier</span>
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            </a>
          </div>

          <div className="mt-6">
            <EudrPolygonSvg
              polygon={lot.eudrPolygon}
              areaHectaresX100={lot.eudrAreaHectaresX100}
              vertexCount={lot.eudrPolygonVertexCount}
              centroidLatE6={lot.eudrCentroidLatE6}
              centroidLonE6={lot.eudrCentroidLonE6}
              title={`${lot.title} parcel boundary`}
            />
          </div>

          <dl className="mt-4 divide-y divide-hairline border-b border-hairline text-[0.8125rem]">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-ink-secondary">Area &amp; deforestation attestation</dt>
              <dd className="text-right font-medium text-ink">
                <span className="data-mono">{formatHectaresX100(lot.eudrAreaHectaresX100)}</span> ·{' '}
                {lot.deforestationFreeAttested ? 'Attested' : 'Unattested'}
              </dd>
            </div>
            {lot.eudrDigestSha256 && (
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-ink-secondary">SHA-256 digest</dt>
                <dd className="data-mono truncate max-w-[210px] text-right text-ink-muted">
                  {lot.eudrDigestSha256}
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      <TibebDivider className="my-16" />

      {/* Transparent FOB & Fee Stack */}
      <section aria-labelledby="fob-stack-heading">
        <h2 id="fob-stack-heading" className="heading-chapter text-ink">
          Transparent fee stack
        </h2>
        <p className="mt-3 max-w-[60ch] text-[0.9375rem] text-ink-secondary">
          Illustrative unit economics pulled from live database minor units. Final invoices
          recompute strictly server-side inside database transactions.
        </p>

        <div className="mt-8 overflow-x-auto border-b border-hairline">
          <table className="w-full min-w-[580px] border-collapse text-left text-[0.875rem]">
            <thead>
              <tr className="border-b border-control bg-well text-ink">
                <th scope="col" className="px-3 py-3 font-semibold">Workflow</th>
                <th scope="col" className="px-3 py-3 font-semibold">Subtotal</th>
                <th scope="col" className="px-3 py-3 font-semibold">Platform fee</th>
                <th scope="col" className="px-3 py-3 font-semibold">Settlement rail</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-hairline">
                <td className="px-3 py-3.5 text-ink">15 kg local roasted (ETB)</td>
                <td className="data-mono px-3 py-3.5 text-ink">
                  {formatMoneyMinor(BigInt(lot.roastedEtbPerKgMinor) * 15n, 'ETB')}
                </td>
                <td className="data-mono px-3 py-3.5 text-ink-secondary">
                  0.00 ETB (SaaS) or 3.5%
                </td>
                <td className="px-3 py-3.5 text-ink-secondary">
                  Chapa gross-up / Telebirr / Bank
                </td>
              </tr>
              <tr className="border-b border-hairline">
                <td className="px-3 py-3.5 text-ink">Sample box (USD)</td>
                <td className="data-mono px-3 py-3.5 text-ink">
                  {formatMoneyMinor(sampleMinor, 'USD')}
                </td>
                <td className="data-mono px-3 py-3.5 text-ink-secondary">
                  {formatMoneyMinor(samplePlatformFee, 'USD')} (4.5%)
                </td>
                <td className="px-3 py-3.5 text-ink-secondary">
                  Lane B1 Stripe (gated by flag)
                </td>
              </tr>
              <tr className="border-b border-hairline">
                <td className="px-3 py-3.5 text-ink">5 × {lot.bagWeightKg} kg green lot</td>
                <td className="data-mono px-3 py-3.5 text-ink">
                  {formatMoneyMinor(greenFiveBagsMinor, 'USD')}
                </td>
                <td className="data-mono px-3 py-3.5 text-ink-secondary">
                  {formatMoneyMinor(greenArFee, 'USD')} (5.0% AR / 0% existing)
                </td>
                <td className="px-3 py-3.5 text-ink-secondary">
                  Bank Wire / CAD / LC (NBE 50/50)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
