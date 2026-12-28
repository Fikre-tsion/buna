import type { Metadata } from 'next';
import { CheckoutWorkspace } from '@/components/checkout/CheckoutWorkspace';
import { getCurrentFxQuote, listPublishedLots } from '@/lib/queries/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Checkout & Settlement Lanes',
  description:
    'Itemized ETB local roasted checkout, USD sample/dossier preview, and non-custodial Ethiopian bank Wire/CAD/LC green-lot workflows.',
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ lot?: string; lane?: string }>;
}) {
  const params = await searchParams;
  const [lots, fxQuote] = await Promise.all([
    listPublishedLots(),
    getCurrentFxQuote().catch(() => null),
  ]);

  const stripeUsdEnabled = process.env.ENABLE_STRIPE_USD === 'true';

  return (
    <div className="kf-container py-10 md:py-14">
      <div className="max-w-[60ch]">
        <h1 className="heading-statement text-ink">Checkout</h1>
        <p className="mt-3 text-[1.0625rem] leading-[1.6] text-ink-secondary">
          Three separated non-custodial settlement lanes with transparent fee pass-through
          and server-verified minor-unit pricing.
        </p>
      </div>

      <div className="mt-10">
        <CheckoutWorkspace
          lots={lots}
          fxQuote={fxQuote}
          stripeUsdEnabled={stripeUsdEnabled}
          initialLotSlug={params.lot}
          initialLane={params.lane}
        />
      </div>
    </div>
  );
}
