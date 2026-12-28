import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, Download, OctagonX, ShieldCheck } from 'lucide-react';
import { formatHectaresX100 } from '@/lib/format';
import { listComplianceAuditSummary } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Compliance Ledger',
  description:
    'Public Directive 1106/2025 exporter license verification and EUDR WGS84 polygon audit ledger for KaffaFlow harvests.',
};

function LicenseStatusCue({ status, expiresAt }: { status: string; expiresAt: string }) {
  const expMs = new Date(expiresAt).getTime();
  const expired = expMs <= Date.now();

  if (status === 'VERIFIED' && !expired) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-verified">
        <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>Verified</span>
      </span>
    );
  }
  if (expired || status === 'REJECTED' || status === 'SUSPENDED' || status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-danger">
        <OctagonX className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>Blocked ({expired ? 'Expired' : status})</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-warning">
      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
      <span>Pending review</span>
    </span>
  );
}

function EudrCue({ status, vertices }: { status: string | null; vertices: number | null }) {
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-verified">
        <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>
          Valid <span className="data-mono">({vertices ?? 0} pts)</span>
        </span>
      </span>
    );
  }
  if (status === 'REJECTED' || !status) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-danger">
        <OctagonX className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span>Blocked (422)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-warning">
      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
      <span>Pending attestation</span>
    </span>
  );
}

export default async function CompliancePage() {
  const rows = await listComplianceAuditSummary();

  return (
    <div className="kf-container kf-section">
      <div className="max-w-[64ch]">
        <h1 className="heading-statement text-ink">Compliance ledger</h1>
        <p className="mt-4 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          Public audit status pairing Ethiopian Directive 1106/2025 exporter licensing
          (or verified 2 ha farmer-exporter exemptions) with closed WGS84 EUDR polygon
          validation. Status pairs icon and text cues across every record.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="mt-10 border-t border-hairline pt-8 text-ink-secondary">
          No audit records available yet.
        </p>
      ) : (
        <div className="mt-10 overflow-x-auto border-b border-hairline">
          <table className="w-full min-w-[900px] border-collapse text-left text-[0.875rem]">
            <thead>
              <tr className="border-b border-control bg-well text-ink">
                <th scope="col" className="px-3 py-3.5 font-semibold">Lot</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Exporter</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">License ID</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">1106/2025 Status</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Lab / 2ha</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">EUDR Polygon</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Area</th>
                <th scope="col" className="px-3 py-3.5 font-semibold">Dossier</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.lotId} className="border-b border-hairline hover:bg-surface">
                  <td className="px-3 py-3.5">
                    {row.status === 'PUBLISHED' ? (
                      <Link
                        href={`/lots/${row.slug}`}
                        className="inline-flex min-h-[36px] items-center font-medium text-ink kf-link"
                      >
                        {row.title}
                      </Link>
                    ) : (
                      <span className="font-medium text-ink-secondary">
                        {row.title} ({row.status})
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3.5 text-ink-secondary">{row.exporterName}</td>
                  <td className="data-mono px-3 py-3.5 text-ink-secondary">
                    {row.licenseNumber}
                  </td>
                  <td className="px-3 py-3.5">
                    <LicenseStatusCue
                      status={row.licenseStatus}
                      expiresAt={row.licenseExpiresAt}
                    />
                  </td>
                  <td className="px-3 py-3.5 text-[0.8125rem] text-ink-secondary">
                    {row.licenseType === 'FARMER_EXPORTER_2HA_EXEMPT'
                      ? `2ha exempt (${formatHectaresX100(row.verifiedFarmAreaX100)})`
                      : row.hasEctaCertifiedLab
                        ? 'ECTA lab certified'
                        : 'Missing lab'}
                  </td>
                  <td className="px-3 py-3.5">
                    <EudrCue status={row.eudrStatus} vertices={row.vertexCount} />
                  </td>
                  <td className="data-mono px-3 py-3.5 text-ink-secondary">
                    {formatHectaresX100(row.eudrAreaHectaresX100)}
                  </td>
                  <td className="px-3 py-3.5">
                    {row.status === 'PUBLISHED' ? (
                      <a
                        href={`/api/lots/${row.lotId}/eudr`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 text-ink kf-link"
                      >
                        <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span>JSON</span>
                      </a>
                    ) : (
                      <span className="text-[0.8125rem] text-ink-muted">Draft gated</span>
                    )}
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
