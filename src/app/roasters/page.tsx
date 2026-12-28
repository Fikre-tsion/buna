import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { formatHectaresX100 } from '@/lib/format';
import { listPublicRoasters } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Licensed Exporters & Roasters',
  description:
    'Directory of Ethiopian Directive 1106/2025 corporate exporters and verified two-hectare exempt farmer-exporters publishing lots on KaffaFlow.',
};

export default async function RoastersPage() {
  const roasters = await listPublicRoasters();

  return (
    <div className="kf-container kf-section">
      <div className="max-w-[62ch]">
        <h1 className="heading-statement text-ink">Licensed exporters</h1>
        <p className="mt-4 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          Supply partners cleared under Ethiopia&apos;s Directive 1106/2025 framework—either
          capitalized corporate exporters with certified labs or ops-verified estates
          farming at least two hectares.
        </p>
      </div>

      {roasters.length === 0 ? (
        <p className="mt-10 border-t border-hairline pt-8 text-ink-secondary">
          No exporter profiles are seeded yet.
        </p>
      ) : (
        <div className="mt-12 divide-y divide-hairline border-y border-hairline">
          {roasters.map((r) => (
            <article
              key={r.id}
              className="grid gap-6 py-8 md:grid-cols-12 md:items-center"
            >
              <div className="md:col-span-5">
                <h2 className="font-display text-[1.75rem] font-medium leading-[1.2] text-ink">
                  {r.legalName}
                </h2>
                <p className="mt-1.5 text-[0.875rem] text-ink-secondary">
                  {r.region} · {r.lotCount} published {r.lotCount === 1 ? 'lot' : 'lots'}
                </p>
              </div>

              <div className="space-y-1.5 text-[0.875rem] md:col-span-4">
                <p className="data-mono text-ink">{r.licenseNumber}</p>
                <p className="text-ink-secondary">
                  {r.licenseType === 'FARMER_EXPORTER_2HA_EXEMPT'
                    ? `2 ha exempt estate (${formatHectaresX100(r.verifiedFarmAreaX100)})`
                    : r.hasEctaCertifiedLab
                      ? 'Corporate exporter · ECTA certified lab'
                      : 'Corporate exporter'}
                </p>
                <p className="data-mono text-[0.8125rem] text-ink-muted">
                  Expires{' '}
                  {new Date(r.expiresAt).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 md:col-span-3 md:justify-end">
                {r.licenseStatus === 'VERIFIED' ? (
                  <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-verified">
                    <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>Verified</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-warning">
                    <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>{r.licenseStatus}</span>
                  </span>
                )}
                <Link href="/lots" className="kf-link text-[0.875rem] font-medium">
                  View lots
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
