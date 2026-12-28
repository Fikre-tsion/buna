import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { ScrollOriginStory } from '@/components/editorial/ScrollOriginStory';
import { LotImage } from '@/components/ui/LotImage';
import { TibebDivider } from '@/components/ui/TibebDivider';
import { formatMoneyMinor, formatScoreX100 } from '@/lib/format';
import { listPublishedLots } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const lots = await listPublishedLots();
  const featured = lots.slice(0, 3);

  return (
    <>
      {/* Full-bleed Editorial Hero (<=12-word H1, 1 primary CTA + 1 quiet underline link) */}
      <section className="relative min-h-[76vh] w-full overflow-hidden bg-[#160f0b] md:min-h-[82vh]">
        <div className="absolute inset-0">
          <LotImage
            stem="hero-yirgacheffe"
            alt="Washed Ethiopian parchment coffee beans drying on raised bamboo beds in misty Yirgacheffe highlands at dawn"
            priority
            className="h-full w-full object-cover object-center"
            sizes="100vw"
          />
          <div className="hero-scrim absolute inset-0" aria-hidden="true" />
        </div>

        <div className="kf-container relative z-10 flex min-h-[76vh] flex-col justify-end pb-14 pt-28 md:min-h-[82vh] md:pb-20">
          <div className="max-w-[680px]">
            <h1 className="heading-hero text-[#f7f3eb]">
              Direct Ethiopian highland coffee with verified EUDR proof.
            </h1>
            <p className="mt-5 max-w-[50ch] text-[1.125rem] leading-[1.58] text-[#e2d9c9] md:text-[1.25rem]">
              Producer-set FOB harvests backed by Directive 1106/2025 cupping labs,
              WGS84 plot polygons, and transparent ETB and USD settlement.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Link
                href="/lots"
                className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--r-btn)] bg-[#dfb75e] px-6 py-3 text-[0.9375rem] font-medium text-[#211712] transition-colors hover:bg-[#e7c579]"
              >
                Explore Harvest Lots
              </Link>
              <Link
                href="/checkout?lane=B1_SAMPLE_USD"
                className="inline-flex min-h-[44px] items-center gap-2 text-[0.9375rem] font-medium text-[#f7f3eb] underline decoration-[#dfb75e]/70 underline-offset-[6px] transition-colors hover:text-[#dfb75e]"
              >
                <span>Order $150 Sample Box</span>
                <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="kf-container">
        <TibebDivider className="mt-12 md:mt-16" />
      </div>

      {/* Featured Harvest Lots (3 real DB rows, sharp 0px corners, <=6 crisp fields) */}
      <section className="kf-section" aria-labelledby="featured-lots-heading">
        <div className="kf-container">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-[54ch]">
              <h2 id="featured-lots-heading" className="heading-chapter text-ink">
                Current harvest releases
              </h2>
              <p className="mt-3 text-[1.0625rem] text-ink-secondary">
                Published lots carry active exporter licensing, certified Q-grader scores,
                and closed plot geometry ready for audit.
              </p>
            </div>
            <Link
              href="/lots"
              className="kf-link inline-flex min-h-[44px] items-center gap-1.5 text-[0.9375rem] font-medium"
            >
              <span>View full cupping matrix</span>
              <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </div>

          {featured.length === 0 ? (
            <p className="mt-10 border-t border-hairline pt-8 text-ink-secondary">
              No published lots are seeded yet. Run the database seed to populate harvests.
            </p>
          ) : (
            <div className="mt-12 grid gap-x-6 gap-y-12 md:grid-cols-3">
              {featured.map((lot) => (
                <article key={lot.id} className="group flex flex-col">
                  <Link href={`/lots/${lot.slug}`} className="block overflow-hidden bg-surface">
                    <div className="aspect-[4/5] w-full overflow-hidden">
                      <LotImage
                        stem={lot.imageStem}
                        alt={lot.imageAlt}
                        className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
                        sizes="(max-width: 768px) 100vw, 33vw"
                      />
                    </div>
                  </Link>
                  <div className="mt-4 flex flex-1 flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-display text-[1.5rem] font-medium leading-[1.2] text-ink">
                        <Link href={`/lots/${lot.slug}`} className="hover:text-gold-ink">
                          {lot.title}
                        </Link>
                      </h3>
                      <span className="data-mono shrink-0 text-[0.875rem] font-medium text-ink">
                        {formatScoreX100(lot.scaScoreX100)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[0.875rem] text-ink-secondary">
                      {lot.originRegion} · {lot.elevationMinM}–{lot.elevationMaxM} m · {lot.grade}
                    </p>
                    <p className="mt-2 text-[0.875rem] text-ink-muted">
                      {lot.tastingNotes.slice(0, 3).join(', ')}
                    </p>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3 text-[0.875rem]">
                      <span className="data-mono font-medium text-ink">
                        {formatMoneyMinor(lot.fobUsdPerKgMinor, 'USD')}/kg FOB
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-verified">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span>EUDR verified</span>
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Single 1-track 3-beat Inverse Espresso Story */}
      <ScrollOriginStory />

      {/* Dual-Market Transparency Pricing (<=3 options, zero nested bordered boxes) */}
      <section className="kf-section" aria-labelledby="pricing-heading">
        <div className="kf-container">
          <div className="max-w-[58ch]">
            <h2 id="pricing-heading" className="heading-chapter text-ink">
              Transparent pricing across both markets
            </h2>
            <p className="mt-3 text-[1.0625rem] text-ink-secondary">
              Every rail fee and FX quote appears before commit. KaffaFlow never acts as
              a custodial escrow or routes green export lots over consumer cards.
            </p>
          </div>

          <div className="mt-12 grid gap-8 border-t border-hairline pt-10 md:grid-cols-3 md:gap-10">
            <div className="flex flex-col border-b border-hairline pb-8 md:border-b-0 md:pb-0">
              <h3 className="text-[1.125rem] font-semibold text-ink">Addis Cafe SaaS</h3>
              <p className="data-mono mt-3 text-[1.5rem] font-medium text-ink">
                0% + 2,500 ETB/mo
              </p>
              <p className="mt-3 text-[0.9375rem] leading-[1.6] text-ink-secondary">
                Fixed monthly workflow for Addis Ababa roasters and cafes. Pair with
                Telebirr, bank transfer, or Chapa with explicit buyer/merchant fee pass-through.
              </p>
            </div>

            <div className="flex flex-col border-b border-hairline pb-8 md:border-b-0 md:border-l md:border-hairline md:pb-0 md:pl-8">
              <h3 className="text-[1.125rem] font-semibold text-ink">Addis Transactional</h3>
              <p className="data-mono mt-3 text-[1.5rem] font-medium text-ink">
                3.5% optional
              </p>
              <p className="mt-3 text-[0.9375rem] leading-[1.6] text-ink-secondary">
                Zero monthly commitment for seasonal Addis buyers. Itemized beside exact
                processing fees so roasters see net ETB receivable before acceptance.
              </p>
            </div>

            <div className="flex flex-col md:border-l md:border-hairline md:pl-8">
              <h3 className="text-[1.125rem] font-semibold text-ink">Global Direct-Trade</h3>
              <p className="data-mono mt-3 text-[1.5rem] font-medium text-ink">
                4.5% sample &amp; dossier
              </p>
              <p className="mt-3 text-[0.9375rem] leading-[1.6] text-ink-secondary">
                Applies to $150 sample boxes and $250 EUDR dossiers. Commercial green lots
                settle via Ethiopian bank Wire, CAD, or LC with NBE 50/50 FX logs (0% on
                pre-existing relationships).
              </p>
            </div>
          </div>

          <div className="mt-10">
            <Link href="/checkout" className="kf-btn-outline">
              Preview live fee breakdown
            </Link>
          </div>
        </div>
      </section>

      <div className="kf-container">
        <TibebDivider />
      </div>

      {/* Ethical EUDR Passport Callout */}
      <section className="kf-section" aria-labelledby="eudr-callout-heading">
        <div className="kf-container grid gap-8 md:grid-cols-12 md:items-center">
          <div className="md:col-span-7">
            <h2 id="eudr-callout-heading" className="heading-chapter text-ink">
              Compliance ledgers buyers can inspect before wiring
            </h2>
            <p className="mt-4 max-w-[58ch] text-[1.0625rem] leading-[1.6] text-ink-secondary">
              Review active Directive 1106/2025 corporate licenses, verified two-hectare
              farmer-exporter exemptions, lab certificate IDs, and WGS84 polygon vertex
              counts across every harvest in the public ledger.
            </p>
          </div>
          <div className="flex flex-wrap gap-4 md:col-span-5 md:justify-end">
            <Link href="/compliance" className="kf-btn-outline">
              Inspect Compliance Ledger
            </Link>
            <Link href="/roasters" className="kf-link inline-flex min-h-[44px] items-center gap-1.5 text-[0.9375rem] font-medium">
              <span>Meet licensed exporters</span>
              <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
