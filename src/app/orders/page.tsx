import type { Metadata } from 'next';
import { OrdersWorkspace } from '@/components/orders/OrdersWorkspace';
import { listPublishedLots } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Orders & Reorders',
  description:
    'Manage organization orders, submit metadata-only Lane B2 wire proofs, record ops bank-credit verifications, and schedule cafe reorders.',
};

export default async function OrdersPage() {
  const lots = await listPublishedLots();

  return (
    <div className="kf-container py-10 md:py-14">
      <div className="max-w-[60ch]">
        <h1 className="heading-statement text-ink">Orders &amp; reorders</h1>
        <p className="mt-3 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          Track settlement states, log SWIFT MT103 references for green-lot wires, and
          schedule automated restock reminders for Addis cafes.
        </p>
      </div>

      <div className="mt-10">
        <OrdersWorkspace lots={lots} />
      </div>
    </div>
  );
}
