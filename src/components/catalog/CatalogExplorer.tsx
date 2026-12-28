'use client';

import Link from 'next/link';
import { LayoutGrid, ShieldCheck, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LotImage } from '@/components/ui/LotImage';
import type { PublicLotSummary } from '@/lib/contracts';
import { formatMoistureBps, formatMoneyMinor, formatScoreX100 } from '@/lib/format';

interface CatalogExplorerProps {
  lots: PublicLotSummary[];
}

export function CatalogExplorer({ lots }: CatalogExplorerProps) {
  const [region, setRegion] = useState<string>('ALL');
  const [process, setProcess] = useState<string>('ALL');
  const [grade, setGrade] = useState<string>('ALL');
  const [view, setView] = useState<'grid' | 'matrix'>('grid');

  const regions = useMemo(
    () => Array.from(new Set(lots.map((l) => l.originRegion))).sort(),
    [lots]
  );
  const processes = useMemo(
    () => Array.from(new Set(lots.map((l) => l.process))).sort(),
    [lots]
  );
  const grades = useMemo(
    () => Array.from(new Set(lots.map((l) => l.grade))).sort(),
    [lots]
  );

  const filtered = useMemo(() => {
    return lots.filter((lot) => {
      if (region !== 'ALL' && lot.originRegion !== region) return false;
      if (process !== 'ALL' && lot.process !== process) return false;
      if (grade !== 'ALL' && lot.grade !== grade) return false;
      return true;
    });
  }, [lots, region, process, grade]);

  return (
    <div>
      {/* Sticky hairline filter bar */}
      <div className="sticky top-[60px] z-20 -mx-[var(--gutter)] border-y border-hairline bg-canvas px-[var(--gutter)] py-3.5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-[140px] flex-col gap-1 text-[0.8125rem] font-medium text-ink-secondary">
              Region
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="kf-input min-w-[140px] py-2"
              >
                <option value="ALL">All regions</option>
                {regions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-w-[136px] flex-col gap-1 text-[0.8125rem] font-medium text-ink-secondary">
              Process
              <select
                value={process}
                onChange={(e) => setProcess(e.target.value)}
                className="kf-input min-w-[136px] py-2"
              >
                <option value="ALL">All processes</option>
                {processes.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0) + p.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-w-[110px] flex-col gap-1 text-[0.8125rem] font-medium text-ink-secondary">
              Grade
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                className="kf-input min-w-[110px] py-2"
              >
                <option value="ALL">All grades</option>
                {grades.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[0.8125rem] text-ink-secondary tabular-nums">
              {filtered.length} {filtered.length === 1 ? 'lot' : 'lots'}
            </span>
            <div
              className="inline-flex overflow-hidden rounded-[var(--r-sm)] border border-control"
              role="group"
              aria-label="Catalog view mode"
            >
              <button
                type="button"
                aria-pressed={view === 'grid'}
                onClick={() => setView('grid')}
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 px-3 text-[0.875rem] font-medium transition-colors ${
                  view === 'grid'
                    ? 'bg-action text-action-fg'
                    : 'bg-transparent text-ink-secondary hover:text-ink'
                }`}
              >
                <LayoutGrid className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>Grid</span>
              </button>
              <button
                type="button"
                aria-pressed={view === 'matrix'}
                onClick={() => setView('matrix')}
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 border-l border-control px-3 text-[0.875rem] font-medium transition-colors ${
                  view === 'matrix'
                    ? 'bg-action text-action-fg'
                    : 'bg-transparent text-ink-secondary hover:text-ink'
                }`}
              >
                <Table2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                <span>Matrix</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-10 border-t border-hairline py-16 text-center">
          <p className="text-[1.0625rem] text-ink-secondary">
            No published lots match those filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setRegion('ALL');
              setProcess('ALL');
              setGrade('ALL');
            }}
            className="kf-btn-outline mt-5"
          >
            Reset filters
          </button>
        </div>
      ) : view === 'grid' ? (
        /* Editorial 3-col Grid (<=6 crisp fields per plate, zero nested bordered boxes) */
        <div className="mt-10 grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((lot) => (
            <article key={lot.id} className="group flex flex-col">
              <Link href={`/lots/${lot.slug}`} className="block overflow-hidden bg-surface">
                <div className="aspect-[4/3] w-full overflow-hidden">
                  <LotImage
                    stem={lot.imageStem}
                    alt={lot.imageAlt}
                    className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  />
                </div>
              </Link>

              <div className="mt-4 flex flex-1 flex-col">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-[1.5rem] font-medium leading-[1.2] text-ink">
                    <Link href={`/lots/${lot.slug}`} className="hover:text-gold-ink">
                      {lot.title}
                    </Link>
                  </h2>
                  <span className="data-mono shrink-0 text-[0.875rem] font-medium text-ink">
                    {formatScoreX100(lot.scaScoreX100)}
                  </span>
                </div>

                <p className="mt-1.5 text-[0.875rem] text-ink-secondary">
                  {lot.originRegion} · {lot.process.charAt(0) + lot.process.slice(1).toLowerCase()} · {lot.grade}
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
                    <span>{lot.eudrStatus === 'VERIFIED' ? 'EUDR verified' : 'Pending plot'}</span>
                  </span>
                </div>

                <p className="mt-2 text-[0.8125rem] text-ink-muted tabular-nums">
                  {lot.stockBags} × {lot.bagWeightKg} kg green · {lot.stockRoastedKg} kg roasted ({lot.harvestYear})
                </p>
              </div>
            </article>
          ))}
        </div>
      ) : (
        /* Ruled tabular-nums Cupping Matrix */
        <div className="mt-8 overflow-x-auto border-b border-hairline">
          <table className="w-full min-w-[780px] border-collapse text-left text-[0.875rem]">
            <thead>
              <tr className="border-b border-control bg-well text-ink">
                <th scope="col" className="px-3 py-3.5 font-semibold">Lot</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Origin</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Process</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Elevation</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">SCA</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Moisture</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">FOB / kg</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">ETB / kg</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Bags</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Compliance</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((lot) => (
                <tr
                  key={lot.id}
                  className="border-b border-hairline transition-colors hover:bg-surface"
                >
                  <td className="px-3 py-3.5">
                    <Link
                      href={`/lots/${lot.slug}`}
                      className="inline-flex min-h-[36px] items-center font-medium text-ink kf-link"
                    >
                      {lot.title}
                    </Link>
                  </td>
                  <td className="px-3 py-3.5 text-ink-secondary">{lot.originRegion}</td>
                  <td className="px-3 py-3.5 text-ink-secondary">
                    {lot.process.charAt(0) + lot.process.slice(1).toLowerCase()}
                  </td>
                  <td className="data-mono px-3 py-3.5 text-ink-secondary">
                    {lot.elevationMinM}–{lot.elevationMaxM} m
                  </td>
                  <td className="data-mono px-3 py-3.5 font-medium text-ink">
                    {formatScoreX100(lot.scaScoreX100)}
                  </td>
                  <td className="data-mono px-3 py-3.5 text-ink-secondary">
                    {formatMoistureBps(lot.moistureBps)}
                  </td>
                  <td className="data-mono px-3 py-3.5 font-medium text-ink">
                    {formatMoneyMinor(lot.fobUsdPerKgMinor, 'USD')}
                  </td>
                  <td className="data-mono px-3 py-3.5 text-ink-secondary">
                    {formatMoneyMinor(lot.roastedEtbPerKgMinor, 'ETB')}
                  </td>
                  <td className="data-mono px-3 py-3.5 text-ink-secondary">
                    {lot.stockBags}
                  </td>
                  <td className="px-3 py-3.5">
                    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-verified">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <span>{lot.eudrStatus === 'VERIFIED' ? 'EUDR' : 'Review'}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
