import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { LotImage } from '@/components/ui/LotImage';
import { formatMoneyMinor, formatScoreX100 } from '@/lib/format';
import { getOriginsSummary } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Coffee Origins',
  description:
    'Explore Ethiopian highland coffee regions represented in KaffaFlow with elevation bands, cupping averages, and published lots.',
};

export default async function OriginsPage() {
  const origins = await getOriginsSummary();

  return (
    <div className="kf-container kf-section">
      <div className="max-w-[60ch]">
        <h1 className="heading-statement text-ink">Ethiopian coffee origins</h1>
        <p className="mt-4 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          Regional profiles linking elevation ranges, top certified cupping scores, and
          average producer-set FOB pricing from verified stations.
        </p>
      </div>

      {origins.length === 0 ? (
        <p className="mt-10 border-t border-hairline pt-8 text-ink-secondary">
          No published origin summaries available yet.
        </p>
      ) : (
        <div className="mt-12 grid gap-10 md:grid-cols-3">
          {origins.map((origin) => (
            <article key={origin.region} className="group flex flex-col">
              <Link
                href={`/origins/${encodeURIComponent(origin.region)}`}
                className="block overflow-hidden bg-surface"
              >
                <div className="aspect-[3/2] w-full overflow-hidden">
                  <LotImage
                    stem={origin.sampleImageStem}
                    alt={origin.sampleImageAlt}
                    className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
                    sizes="(max-width: 768px) 100vw, 33vw"
                  />
                </div>
              </Link>
              <div className="mt-4 flex flex-1 flex-col">
                <h2 className="font-display text-[1.75rem] font-medium text-ink">
                  <Link
                    href={`/origins/${encodeURIComponent(origin.region)}`}
                    className="hover:text-gold-ink"
                  >
                    {origin.region}
                  </Link>
                </h2>
                <dl className="mt-3 space-y-1.5 border-t border-hairline pt-3 text-[0.875rem]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-secondary">Elevation</dt>
                    <dd className="data-mono text-ink">
                      {origin.minElevationM}–{origin.maxElevationM} m
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-secondary">Top SCA</dt>
                    <dd className="data-mono text-ink">{formatScoreX100(origin.topScaX100)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ink-secondary">Avg FOB / kg</dt>
                    <dd className="data-mono text-ink">
                      {formatMoneyMinor(origin.avgFobUsdMinor, 'USD')}
                    </dd>
                  </div>
                </dl>
                <Link
                  href={`/origins/${encodeURIComponent(origin.region)}`}
                  className="kf-link mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-[0.875rem] font-medium"
                >
                  <span>
                    Explore {origin.lotCount} {origin.lotCount === 1 ? 'lot' : 'lots'}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
