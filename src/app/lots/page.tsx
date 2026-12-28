import type { Metadata } from 'next';
import { CatalogExplorer } from '@/components/catalog/CatalogExplorer';
import { listPublishedLots } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Harvest Lots',
  description:
    'Browse published Ethiopian specialty coffee lots with SCA cupping scores, Directive 1106/2025 license verification, and EUDR plot boundaries.',
};

export default async function LotsPage() {
  const lots = await listPublishedLots();

  return (
    <div className="kf-container kf-section">
      <div className="max-w-[60ch]">
        <h1 className="heading-statement text-ink">Harvest lots</h1>
        <p className="mt-4 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          Compare Grade-1 and Grade-2 Ethiopian coffees in editorial plates or switch to
          the tabular cupping matrix to sort specs, FOB pricing, and real inventory.
        </p>
      </div>

      <div className="mt-10">
        <CatalogExplorer lots={lots} />
      </div>
    </div>
  );
}
