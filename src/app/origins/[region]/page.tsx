import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LotImage } from '@/components/ui/LotImage';
import { formatMoneyMinor, formatScoreX100 } from '@/lib/format';
import { listPublishedLots } from '@/lib/queries/catalog';
import {
  buildBreadcrumbJsonLd,
  buildOriginCollectionJsonLd,
  buildOriginFaqJsonLd,
  resolveAppUrl,
  safeJsonLdStringify,
} from '@/lib/seo/schema';

export const dynamic = 'force-dynamic';

function decodeRegionParam(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ region: string }>;
}): Promise<Metadata> {
  const { region } = await params;
  const decoded = decodeRegionParam(region);
  if (!decoded) return { title: 'Origin not found' };

  const appUrl = resolveAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  const canonicalUrl = `${appUrl}/origins/${encodeURIComponent(decoded)}`;
  const title = `${decoded} Coffee Lots`;
  const description = `Published Ethiopian specialty coffee lots from ${decoded} with verified EUDR plot boundaries and lab cupping sheets.`;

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
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  };
}

export default async function OriginRegionPage({
  params,
}: {
  params: Promise<{ region: string }>;
}) {
  const { region } = await params;
  const decoded = decodeRegionParam(region);
  if (!decoded) notFound();
  const allLots = await listPublishedLots();
  const matched = allLots.filter(
    (l) => l.originRegion.toLowerCase() === decoded.toLowerCase()
  );

  const appUrl = resolveAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  const collectionJsonLd = buildOriginCollectionJsonLd(decoded, matched, appUrl);
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: 'Home', path: '/' },
      { name: 'Origins', path: '/origins' },
      { name: decoded, path: `/origins/${encodeURIComponent(decoded)}` },
    ],
    appUrl,
  );
  const faqJsonLd = matched.length > 0 ? buildOriginFaqJsonLd(decoded, matched) : null;

  return (
    <div className="kf-container kf-section">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(collectionJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(breadcrumbJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdStringify(faqJsonLd) }}
        />
      )}
      <Link
        href="/origins"
        className="inline-flex min-h-[44px] items-center gap-2 text-[0.875rem] font-medium text-ink-secondary hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>All origins</span>
      </Link>

      <div className="mt-6 max-w-[60ch]">
        <h1 className="heading-statement text-ink">{decoded}</h1>
        <p className="mt-3 text-[1.0625rem] text-ink-secondary">
          {matched.length} published {matched.length === 1 ? 'lot' : 'lots'} from {decoded}{' '}
          backed by certified lab scores and WGS84 plot boundaries.
        </p>
      </div>

      {matched.length === 0 ? (
        <p className="mt-10 border-t border-hairline pt-8 text-ink-secondary">
          No published lots found for {decoded}.{' '}
          <Link href="/lots" className="kf-link font-medium">
            Browse all harvests
          </Link>
          .
        </p>
      ) : (
        <div className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {matched.map((lot) => (
            <article key={lot.id} className="group flex flex-col">
              <Link href={`/lots/${lot.slug}`} className="block overflow-hidden bg-surface">
                <div className="aspect-[4/3] w-full overflow-hidden">
                  <LotImage
                    stem={lot.imageStem}
                    alt={lot.imageAlt}
                    className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
                    sizes="(max-width: 768px) 100vw, 33vw"
                  />
                </div>
              </Link>
              <div className="mt-4 flex flex-1 flex-col">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-[1.45rem] font-medium text-ink">
                    <Link href={`/lots/${lot.slug}`} className="hover:text-gold-ink">
                      {lot.title}
                    </Link>
                  </h2>
                  <span className="data-mono shrink-0 text-[0.875rem] font-medium text-ink">
                    {formatScoreX100(lot.scaScoreX100)}
                  </span>
                </div>
                <p className="mt-1.5 text-[0.875rem] text-ink-secondary">
                  {lot.woreda} · {lot.process.charAt(0) + lot.process.slice(1).toLowerCase()} · {lot.grade}
                </p>
                <div className="mt-auto flex items-center justify-between gap-3 border-t border-hairline pt-3 text-[0.875rem]">
                  <span className="data-mono font-medium text-ink">
                    {formatMoneyMinor(lot.fobUsdPerKgMinor, 'USD')}/kg FOB
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-verified">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    EUDR
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
