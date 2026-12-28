'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  FeePayer,
  FxQuotePublic,
  OrderLane,
  PaymentProvider,
  PublicLotSummary,
} from '@/lib/contracts';
import {
  formatMoneyMinor,
  formatRateMicros,
  mulDivBpsHalfUp,
  previewChapaSplit,
} from '@/lib/format';

interface CheckoutWorkspaceProps {
  lots: PublicLotSummary[];
  fxQuote: FxQuotePublic | null;
  stripeUsdEnabled: boolean;
  initialLotSlug?: string;
  initialLane?: string;
}

type LaneChoice = 'A_LOCAL_ETB' | 'B1_SAMPLE_USD' | 'B1_EUDR_USD' | 'B2_GREEN_LOT';
type LaneARail = 'chapa' | 'telebirr' | 'bank_wire';

function getOrCreateIdempotencyKey(scope: string): string {
  const storageKey = `kaffaflow.idem.${scope}`;
  try {
    const existing = window.sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `kf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `kf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function clearIdempotencyKey(scope: string) {
  try {
    window.sessionStorage.removeItem(`kaffaflow.idem.${scope}`);
  } catch {
    // Ignore storage errors.
  }
}

function normalizeInitialLane(lane?: string): LaneChoice {
  if (lane === 'B1_SAMPLE_USD' || lane === 'B1_EUDR_USD' || lane === 'B2_GREEN_LOT') {
    return lane;
  }
  return 'A_LOCAL_ETB';
}

export function CheckoutWorkspace({
  lots,
  fxQuote,
  stripeUsdEnabled,
  initialLotSlug,
  initialLane,
}: CheckoutWorkspaceProps) {
  const defaultLot = useMemo(() => {
    if (initialLotSlug) {
      const match = lots.find((l) => l.slug === initialLotSlug);
      if (match) return match;
    }
    // Default to 1,500 ETB/kg lot if available so 15 kg = 22,500.00 ETB demo split.
    return lots.find((l) => l.roastedEtbPerKgMinor === '150000') ?? lots[0];
  }, [lots, initialLotSlug]);

  const [lane, setLane] = useState<LaneChoice>(() => normalizeInitialLane(initialLane));
  const [lotId, setLotId] = useState<string>(defaultLot?.id ?? '');
  const [quantity, setQuantity] = useState<number>(() =>
    normalizeInitialLane(initialLane) === 'B2_GREEN_LOT'
      ? 5
      : normalizeInitialLane(initialLane).startsWith('B1_')
        ? 1
        : 15
  );
  const [laneARail, setLaneARail] = useState<LaneARail>('chapa');
  const [feePayer, setFeePayer] = useState<FeePayer>('buyer');
  const [pricingTier, setPricingTier] = useState<'ADD_SAAS_0_PCT' | 'ADD_TX_3_5_PCT'>('ADD_SAAS_0_PCT');
  const [preexistingLink, setPreexistingLink] = useState(false);
  const [tinNumber, setTinNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requiresAuth, setRequiresAuth] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    orderId: string;
    orderNumber: string;
    lane: OrderLane;
    status: string;
    totalFormatted: string;
    provider: PaymentProvider;
    checkoutUrl?: string | null;
    wireReference?: string;
    beneficiaryBank?: string;
  } | null>(null);

  const selectedLot = useMemo(
    () => lots.find((l) => l.id === lotId) ?? lots[0] ?? null,
    [lots, lotId]
  );

  useEffect(() => {
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'checkout_started', properties: { lane } }),
    }).catch(() => {});
  }, [lane]);

  function handleLaneChange(next: LaneChoice) {
    setLane(next);
    setErrorMsg(null);
    setRequiresAuth(false);
    setConfirmation(null);
    if (next === 'A_LOCAL_ETB') setQuantity(15);
    else if (next === 'B2_GREEN_LOT') setQuantity(5);
    else setQuantity(1);
  }

  const idemScope = `${lane}-${selectedLot?.id ?? 'none'}-${quantity}-${laneARail}-${feePayer}-${pricingTier}`;

  const pricing = useMemo<{
    currency: 'ETB' | 'USD';
    unitMinor: bigint;
    subtotalMinor: bigint;
    platformFeeMinor: bigint;
    pspFeeMinor: bigint;
    buyerTotalMinor: bigint;
    merchantNetMinor: bigint;
    chapaMerchantAbsorb: ReturnType<typeof previewChapaSplit> | null;
    chapaBuyerAbsorb: ReturnType<typeof previewChapaSplit> | null;
    nbeRetainedMinor?: bigint;
    nbeConvertedMinor?: bigint;
    feeBpsLabel?: string;
    railLabel: string;
    provider: PaymentProvider;
    itemType: 'ROASTED_KG' | 'SAMPLE_BOX' | 'EUDR_DOSSIER' | 'GREEN_BAG';
    unitLabel: string;
  } | null>(() => {
    if (!selectedLot) return null;
    const safeQty = Math.max(1, Math.floor(quantity || 1));

    if (lane === 'A_LOCAL_ETB') {
      const unitMinor = BigInt(selectedLot.roastedEtbPerKgMinor);
      const subtotalMinor = unitMinor * BigInt(safeQty);
      const platformFeeMinor =
        pricingTier === 'ADD_TX_3_5_PCT'
          ? mulDivBpsHalfUp(subtotalMinor, 350n, 10_000n)
          : 0n;

      if (laneARail === 'chapa') {
        const split = previewChapaSplit(subtotalMinor, 250n, feePayer);
        const merchantSplit = previewChapaSplit(subtotalMinor, 250n, 'merchant');
        const buyerSplit = previewChapaSplit(subtotalMinor, 250n, 'buyer');
        return {
          currency: 'ETB' as const,
          unitMinor,
          subtotalMinor,
          platformFeeMinor,
          pspFeeMinor: split.pspFeeMinor,
          buyerTotalMinor: split.grossTotalMinor,
          merchantNetMinor: split.merchantNetMinor - platformFeeMinor,
          chapaMerchantAbsorb: {
            ...merchantSplit,
            merchantNetMinor: merchantSplit.merchantNetMinor - platformFeeMinor,
          },
          chapaBuyerAbsorb: {
            ...buyerSplit,
            merchantNetMinor: buyerSplit.merchantNetMinor - platformFeeMinor,
          },
          railLabel: 'Chapa Sandbox (2.5%)',
          provider: 'chapa' as PaymentProvider,
          itemType: 'ROASTED_KG' as const,
          unitLabel: 'kg',
        };
      }

      if (laneARail === 'telebirr') {
        // Matches server gross-up math in src/lib/domain/pricing.ts (65 bps, 0 fixed fee).
        const split = previewChapaSplit(subtotalMinor, 65n, feePayer);
        return {
          currency: 'ETB' as const,
          unitMinor,
          subtotalMinor,
          platformFeeMinor,
          pspFeeMinor: split.pspFeeMinor,
          buyerTotalMinor: split.grossTotalMinor,
          merchantNetMinor: split.merchantNetMinor - platformFeeMinor,
          chapaMerchantAbsorb: null,
          chapaBuyerAbsorb: null,
          railLabel: 'Telebirr Direct Adapter (0.65% est.)',
          provider: 'telebirr' as PaymentProvider,
          itemType: 'ROASTED_KG' as const,
          unitLabel: 'kg',
        };
      }

      return {
        currency: 'ETB' as const,
        unitMinor,
        subtotalMinor,
        platformFeeMinor,
        pspFeeMinor: 0n,
        buyerTotalMinor: subtotalMinor,
        merchantNetMinor: subtotalMinor - platformFeeMinor,
        chapaMerchantAbsorb: null,
        chapaBuyerAbsorb: null,
        railLabel: 'CBE / Local Bank Transfer (0%)',
        provider: 'bank_wire' as PaymentProvider,
        itemType: 'ROASTED_KG' as const,
        unitLabel: 'kg',
      };
    }

    if (lane === 'B1_SAMPLE_USD' || lane === 'B1_EUDR_USD') {
      const unitMinor =
        lane === 'B1_SAMPLE_USD'
          ? BigInt(selectedLot.sampleBoxUsdMinor)
          : BigInt(selectedLot.eudrDossierUsdMinor);
      const subtotalMinor = unitMinor * BigInt(safeQty);
      const platformFeeMinor = mulDivBpsHalfUp(subtotalMinor, 450n, 10_000n);
      return {
        currency: 'USD' as const,
        unitMinor,
        subtotalMinor,
        platformFeeMinor,
        pspFeeMinor: 0n,
        buyerTotalMinor: subtotalMinor,
        merchantNetMinor: subtotalMinor - platformFeeMinor,
        chapaMerchantAbsorb: null,
        chapaBuyerAbsorb: null,
        railLabel: stripeUsdEnabled ? 'Stripe Hosted USD Checkout' : 'USD Card Checkout Paused (Preview)',
        provider: 'stripe' as PaymentProvider,
        itemType: (lane === 'B1_SAMPLE_USD' ? 'SAMPLE_BOX' : 'EUDR_DOSSIER') as
          | 'SAMPLE_BOX'
          | 'EUDR_DOSSIER',
        unitLabel: lane === 'B1_SAMPLE_USD' ? 'box' : 'dossier',
      };
    }

    // Lane B2 Green Lot (Wire / CAD / LC ONLY — ZERO Stripe)
    const bagKg = BigInt(selectedLot.bagWeightKg);
    const unitMinor = BigInt(selectedLot.fobUsdPerKgMinor) * bagKg;
    const subtotalMinor = unitMinor * BigInt(safeQty);
    const bps = preexistingLink ? 0n : safeQty >= 15 ? 450n : 500n;
    const platformFeeMinor = mulDivBpsHalfUp(subtotalMinor, bps, 10_000n);
    return {
      currency: 'USD' as const,
      unitMinor,
      subtotalMinor,
      platformFeeMinor,
      pspFeeMinor: 0n,
      buyerTotalMinor: subtotalMinor,
      merchantNetMinor: subtotalMinor,
      nbeRetainedMinor: subtotalMinor / 2n,
      nbeConvertedMinor: subtotalMinor - subtotalMinor / 2n,
      chapaMerchantAbsorb: null,
      chapaBuyerAbsorb: null,
      railLabel: 'Ethiopian Bank Wire / CAD / LC (Non-Custodial)',
      provider: 'bank_wire' as PaymentProvider,
      itemType: 'GREEN_BAG' as const,
      unitLabel: `bag (${selectedLot.bagWeightKg} kg)`,
      feeBpsLabel: preexistingLink ? '0%' : safeQty >= 15 ? '4.5%' : '5.0%',
    };
  }, [selectedLot, lane, quantity, laneARail, feePayer, pricingTier, stripeUsdEnabled, preexistingLink]);

  const fxAgeMinutes = useMemo(() => {
    if (!fxQuote) return null;
    const deltaMs = Date.now() - new Date(fxQuote.fetchedAt).getTime();
    return Math.max(0, Math.round(deltaMs / 60_000));
  }, [fxQuote]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLot || !pricing) return;

    setErrorMsg(null);
    setRequiresAuth(false);

    if (quantity < 1 || !Number.isFinite(quantity)) {
      setErrorMsg('Enter a valid quantity of at least 1.');
      return;
    }

    if (lane.startsWith('B1_') && !stripeUsdEnabled) {
      setErrorMsg(
        'Lane B1 USD card checkout is paused pending foreign-entity legal review. Switch to Lane B2 Wire workflow or sign in to request an invoice.'
      );
      return;
    }

    setSubmitting(true);
    const idempotencyKey = getOrCreateIdempotencyKey(idemScope);

    try {
      const orderRes = await fetch('/api/orders', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          lane,
          provider: pricing.provider,
          feePayer: lane === 'A_LOCAL_ETB' ? feePayer : 'buyer',
          fxQuoteId: fxQuote?.id,
          items: [
            {
              lotId: selectedLot.id,
              itemType: pricing.itemType,
              quantity: Math.floor(quantity),
            },
          ],
          notes:
            [
              tinNumber ? `TIN:${tinNumber.trim()}` : '',
              preexistingLink && lane === 'B2_GREEN_LOT' ? 'PREEXISTING_LINK' : '',
              notes.trim(),
            ]
              .filter(Boolean)
              .join(' | ') || undefined,
        }),
      });

      if (orderRes.status === 401) {
        setRequiresAuth(true);
        setErrorMsg('Sign in with your buyer or roaster account to create an order and reserve an idempotency key.');
        return;
      }

      const orderBody = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) {
        setErrorMsg(
          orderBody?.error?.message ??
            'Could not create the order. Retry safely — your idempotency key prevents duplicate charges.'
        );
        return;
      }

      const createdOrder = (orderBody.order ?? orderBody) as {
        id: string;
        orderNumber: string;
        status: string;
        totalMinor: string;
        currency: 'ETB' | 'USD';
      };

      const payRes = await fetch(`/api/orders/${createdOrder.id}/payments`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `${idempotencyKey}-pay`,
        },
        body: JSON.stringify({
          provider: pricing.provider,
        }),
      });

      const payBody = await payRes.json().catch(() => ({}));
      if (!payRes.ok) {
        setErrorMsg(
          payBody?.error?.message ??
            `Order ${createdOrder.orderNumber} was saved, but payment initialization failed. Retry safely — you will not be charged twice.`
        );
        return;
      }

      clearIdempotencyKey(idemScope);
      setConfirmation({
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        lane,
        status: payBody?.orderStatus ?? createdOrder.status,
        totalFormatted: formatMoneyMinor(createdOrder.totalMinor, createdOrder.currency),
        provider: pricing.provider,
        checkoutUrl: payBody?.checkoutUrl ?? null,
        wireReference: payBody?.wireInstructions?.reference,
        beneficiaryBank: payBody?.wireInstructions?.beneficiaryBank,
      });
    } catch {
      setErrorMsg(
        'Network interrupted. Retry safely — your idempotency key stays locked so you will not be charged twice.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!selectedLot || !pricing) {
    return (
      <div className="border-t border-hairline py-12 text-ink-secondary">
        No published lots are currently available for checkout.
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {/* 3-Lane Selector Row (zero nested boxes, hairline bottom tabs) */}
      <div
        className="flex flex-wrap gap-2 border-b border-hairline pb-4"
        role="tablist"
        aria-label="Settlement lane"
      >
        {(
          [
            { id: 'A_LOCAL_ETB', label: 'Lane A · ETB Local Roasted' },
            { id: 'B1_SAMPLE_USD', label: 'Lane B1 · $150 Sample Box' },
            { id: 'B1_EUDR_USD', label: 'Lane B1 · $250 EUDR Dossier' },
            { id: 'B2_GREEN_LOT', label: 'Lane B2 · USD Green Lot Wire' },
          ] as const
        ).map((tab) => {
          const active = lane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleLaneChange(tab.id)}
              className={`min-h-[44px] cursor-pointer rounded-[var(--r-sm)] border px-3.5 text-[0.875rem] font-medium transition-colors ${
                active
                  ? 'border-ink bg-surface text-ink'
                  : 'border-hairline bg-transparent text-ink-secondary hover:border-control hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Confirmation Banner */}
      {confirmation && (
        <div
          role="status"
          className="mt-6 flex flex-col gap-3 rounded-[var(--r-md)] bg-verified-bg p-5 text-verified"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                Order <span className="data-mono">{confirmation.orderNumber}</span> recorded ({confirmation.totalFormatted})
              </p>
              <p className="text-[0.875rem]">
                Status: <span className="data-mono">{confirmation.status}</span> · Rail:{' '}
                <span className="data-mono">{confirmation.provider}</span>
              </p>
              {confirmation.wireReference && (
                <p className="text-[0.875rem]">
                  Wire reference: <span className="data-mono font-medium">{confirmation.wireReference}</span>
                  {confirmation.beneficiaryBank ? ` · ${confirmation.beneficiaryBank}` : ''}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/orders" className="kf-btn-outline">
              Open Orders &amp; Wire Proof
            </Link>
            {confirmation.checkoutUrl && (
              <a
                href={confirmation.checkoutUrl}
                className="kf-link inline-flex min-h-[44px] items-center gap-1.5 text-[0.9375rem] font-medium"
                rel="noopener noreferrer"
              >
                Continue to provider sandbox
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Honest Error Recovery */}
      {errorMsg && (
        <div
          role="alert"
          className="mt-6 flex flex-col gap-2 rounded-[var(--r-md)] bg-danger-bg p-4 text-[0.875rem] text-danger"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <p>{errorMsg}</p>
          </div>
          {requiresAuth && (
            <div>
              <Link href="/login?next=/checkout" className="kf-link font-medium text-danger">
                Sign in to continue
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Two-column Split: Config Left / Sticky Receipt Right */}
      <div className="mt-8 grid gap-10 lg:grid-cols-12 lg:items-start">
        <div className="space-y-8 lg:col-span-7">
          {/* Lane-specific legal/non-custodial notices */}
          {lane.startsWith('B1_') && !stripeUsdEnabled && (
            <div
              role="note"
              className="flex items-start gap-3 rounded-[var(--r-md)] bg-info-bg p-4 text-[0.875rem] leading-[1.55] text-info"
            >
              <Info className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <div>
                <p className="font-semibold">Abay Slate sandbox notice: USD card checkout paused</p>
                <p className="mt-1">
                  <span className="data-mono">ENABLE_STRIPE_USD</span> is set to{' '}
                  <span className="data-mono">false</span> pending foreign-entity legal review. You
                  can inspect the full 4.5% fee breakdown below, or contact ops / switch to Lane B2
                  Wire invoicing for harvest allocations.
                </p>
              </div>
            </div>
          )}

          {lane === 'B2_GREEN_LOT' && (
            <div
              role="note"
              className="flex items-start gap-3 rounded-[var(--r-md)] bg-info-bg p-4 text-[0.875rem] leading-[1.55] text-info"
            >
              <Building2 className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <div>
                <p className="font-semibold">Non-custodial bank Wire / CAD / LC only (never Stripe)</p>
                <p className="mt-1">
                  Commercial green lots settle directly into the licensed exporter&apos;s Ethiopian
                  commercial bank account. Under NBE directives (FXD/01/2024–04/2026), proceeds split
                  50% FX retention / 50% ETB conversion after ops verifies the credit.
                </p>
              </div>
            </div>
          )}

          {/* Lot & Quantity Selection */}
          <section className="space-y-4">
            <h2 className="text-[1.125rem] font-semibold text-ink">Lot and quantity</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary sm:col-span-2">
                Harvest lot
                <select
                  value={selectedLot.id}
                  onChange={(e) => setLotId(e.target.value)}
                  className="kf-input"
                >
                  {lots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title} ({l.originRegion}, {l.grade})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Quantity ({pricing.unitLabel})
                <input
                  type="number"
                  min={1}
                  max={lane === 'A_LOCAL_ETB' ? Math.max(1, selectedLot.stockRoastedKg) : lane === 'B2_GREEN_LOT' ? Math.max(1, selectedLot.stockBags) : 20}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  className="kf-input data-mono"
                />
              </label>
            </div>
            <p className="text-[0.8125rem] text-ink-muted tabular-nums">
              Available inventory: {selectedLot.stockBags} × {selectedLot.bagWeightKg} kg green ·{' '}
              {selectedLot.stockRoastedKg} kg roasted ({selectedLot.harvestYear} harvest)
            </p>
          </section>

          {/* Lane A Rail Options + Chapa True Gross-Up Pass-Through Toggle */}
          {lane === 'A_LOCAL_ETB' && (
            <section className="space-y-4 border-t border-hairline pt-7">
              <h2 className="text-[1.125rem] font-semibold text-ink">Local ETB payment rail</h2>
              <fieldset className="divide-y divide-hairline border-y border-hairline">
                <legend className="sr-only">Choose ETB payment rail</legend>

                <label className="flex min-h-[56px] cursor-pointer items-start gap-3 py-4">
                  <input
                    type="radio"
                    name="lane-a-rail"
                    value="chapa"
                    checked={laneARail === 'chapa'}
                    onChange={() => setLaneARail('chapa')}
                    className="mt-1 h-5 w-5 accent-[var(--kf-espresso-900)]"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink">Chapa Sandbox</span>
                      <span className="data-mono text-[0.875rem] text-ink-secondary">2.5% processing fee</span>
                    </div>
                    <p className="mt-1 text-[0.8125rem] text-ink-muted">
                      True gross-up fee pass-through ensures the roaster nets 100% of the subtotal
                      when buyer absorbs fees.
                    </p>
                  </div>
                </label>

                <label className="flex min-h-[56px] cursor-pointer items-start gap-3 py-4">
                  <input
                    type="radio"
                    name="lane-a-rail"
                    value="telebirr"
                    checked={laneARail === 'telebirr'}
                    onChange={() => setLaneARail('telebirr')}
                    className="mt-1 h-5 w-5 accent-[var(--kf-espresso-900)]"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink">Telebirr Direct Adapter (mock)</span>
                      <span className="data-mono text-[0.875rem] text-ink-secondary">0.65% est. SLA</span>
                    </div>
                    <p className="mt-1 text-[0.8125rem] text-ink-muted">
                      Lowest-cost Ethiopian rail ready to switch live once merchant SLA clears.
                    </p>
                  </div>
                </label>

                <label className="flex min-h-[56px] cursor-pointer items-start gap-3 py-4">
                  <input
                    type="radio"
                    name="lane-a-rail"
                    value="bank_wire"
                    checked={laneARail === 'bank_wire'}
                    onChange={() => setLaneARail('bank_wire')}
                    className="mt-1 h-5 w-5 accent-[var(--kf-espresso-900)]"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink">CBE / Local Bank Transfer</span>
                      <span className="data-mono text-[0.875rem] text-ink-secondary">0% rail fee</span>
                    </div>
                    <p className="mt-1 text-[0.8125rem] text-ink-muted">
                      Order remains <span className="data-mono">awaiting_bank_confirm</span> until
                      ops confirms transfer credit.
                    </p>
                  </div>
                </label>
              </fieldset>

              {/* Interactive Chapa True Gross-Up Toggle */}
              {laneARail === 'chapa' && pricing.chapaBuyerAbsorb && pricing.chapaMerchantAbsorb && (
                <div className="rounded-[var(--r-md)] bg-warning-bg p-4 text-warning">
                  <p className="text-[0.875rem] font-semibold">
                    Who pays the 2.5% Chapa processing fee?
                  </p>
                  <p className="mt-1 text-[0.8125rem] leading-[1.5]">
                    True gross-up formula: <span className="data-mono">ceil(subtotal / 0.975)</span>.
                    Compare both sides before submitting:
                  </p>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      aria-pressed={feePayer === 'buyer'}
                      onClick={() => setFeePayer('buyer')}
                      className={`min-h-[44px] cursor-pointer rounded-[var(--r-sm)] border p-3 text-left text-[0.8125rem] transition-colors ${
                        feePayer === 'buyer'
                          ? 'border-ink bg-elevated text-ink'
                          : 'border-control bg-transparent text-ink hover:bg-elevated/60'
                      }`}
                    >
                      <span className="block font-semibold">Buyer absorbs 2.5%</span>
                      <span className="data-mono mt-1 block">
                        Pays {formatMoneyMinor(pricing.chapaBuyerAbsorb.grossTotalMinor, 'ETB')}
                      </span>
                      <span className="data-mono block text-ink-secondary">
                        Fee +{formatMoneyMinor(pricing.chapaBuyerAbsorb.pspFeeMinor, 'ETB')} · Net{' '}
                        {formatMoneyMinor(pricing.chapaBuyerAbsorb.merchantNetMinor, 'ETB')}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={feePayer === 'merchant'}
                      onClick={() => setFeePayer('merchant')}
                      className={`min-h-[44px] cursor-pointer rounded-[var(--r-sm)] border p-3 text-left text-[0.8125rem] transition-colors ${
                        feePayer === 'merchant'
                          ? 'border-ink bg-elevated text-ink'
                          : 'border-control bg-transparent text-ink hover:bg-elevated/60'
                      }`}
                    >
                      <span className="block font-semibold">Merchant absorbs 2.5%</span>
                      <span className="data-mono mt-1 block">
                        Pays {formatMoneyMinor(pricing.chapaMerchantAbsorb.grossTotalMinor, 'ETB')}
                      </span>
                      <span className="data-mono block text-ink-secondary">
                        Fee {formatMoneyMinor(pricing.chapaMerchantAbsorb.pspFeeMinor, 'ETB')} · Net{' '}
                        {formatMoneyMinor(pricing.chapaMerchantAbsorb.merchantNetMinor, 'ETB')}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Addis Pricing Tier Disclosure */}
              <div className="space-y-1.5 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-[0.875rem]">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name="addis-tier"
                      checked={pricingTier === 'ADD_SAAS_0_PCT'}
                      onChange={() => setPricingTier('ADD_SAAS_0_PCT')}
                      className="h-4 w-4 accent-[var(--kf-espresso-900)]"
                    />
                    <span>Addis SaaS (0% + 2,500 ETB/mo)</span>
                  </label>
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name="addis-tier"
                      checked={pricingTier === 'ADD_TX_3_5_PCT'}
                      onChange={() => setPricingTier('ADD_TX_3_5_PCT')}
                      className="h-4 w-4 accent-[var(--kf-espresso-900)]"
                    />
                    <span>Transactional option (3.5%)</span>
                  </label>
                </div>
                <p className="text-[0.8125rem] text-ink-muted">
                  Preview toggle only — on commit, the server enforces your organization&apos;s
                  persisted pricing tier.
                </p>
              </div>
            </section>
          )}

          {/* Lane B2 Pre-existing relationship disclosure */}
          {lane === 'B2_GREEN_LOT' && (
            <section className="border-t border-hairline pt-7">
              <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={preexistingLink}
                  onChange={(e) => setPreexistingLink(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[var(--kf-espresso-900)]"
                />
                <span className="text-[0.875rem] leading-[1.5] text-ink-secondary">
                  Pre-existing direct buyer-exporter relationship (0% platform introduction fee;
                  workflow &amp; EUDR ledger tracking only).
                </span>
              </label>
            </section>
          )}

          {/* Optional invoice metadata */}
          <section className="grid gap-4 border-t border-hairline pt-7 sm:grid-cols-2">
            {lane === 'A_LOCAL_ETB' && (
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                TIN / VAT number (optional)
                <input
                  type="text"
                  value={tinNumber}
                  onChange={(e) => setTinNumber(e.target.value)}
                  placeholder="0045123890"
                  className="kf-input data-mono"
                />
              </label>
            )}
            <label
              className={`flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary ${
                lane === 'A_LOCAL_ETB' ? '' : 'sm:col-span-2'
              }`}
            >
              Delivery or packing note (optional)
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Bole drop-off, GrainPro liner, or roast profile note"
                className="kf-input"
              />
            </label>
          </section>
        </div>

        {/* Sticky Itemized Receipt Panel (Right 5 cols, flat surface shift + single border) */}
        <aside
          aria-label="Order price receipt"
          className="kf-plate p-6 lg:sticky lg:top-24 lg:col-span-5"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-[1.6rem] font-medium leading-[1.15] text-ink">
              Price receipt
            </h2>
            <span className="inline-flex items-center gap-1 text-[0.8125rem] text-verified">
              <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              Server verified
            </span>
          </div>

          <p className="mt-2 text-[0.8125rem] text-ink-muted">
            {selectedLot.title} · {pricing.railLabel}
          </p>

          {/* FX Quote Reference */}
          <div className="mt-4 border-y border-hairline py-3 text-[0.8125rem] text-ink-secondary">
            {fxQuote ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>FX ref ({fxQuote.source})</span>
                <span className="data-mono font-medium text-ink">
                  {formatRateMicros(fxQuote.anchorRateMicros)} ETB/USD
                </span>
                <span className="w-full text-ink-muted tabular-nums">
                  Quoted {fxAgeMinutes === 0 ? 'just now' : `${fxAgeMinutes}m ago`} · locks 15 min
                </span>
              </div>
            ) : (
              <span>No active FX quote cached. Server will validate quote freshness on submit.</span>
            )}
          </div>

          {/* Itemized tabular-nums breakdown */}
          <dl className="mt-4 space-y-3 text-[0.875rem]">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-secondary">
                {quantity} × {pricing.unitLabel} at{' '}
                <span className="data-mono">{formatMoneyMinor(pricing.unitMinor, pricing.currency)}</span>
              </dt>
              <dd className="data-mono shrink-0 font-medium text-ink">
                {formatMoneyMinor(pricing.subtotalMinor, pricing.currency)}
              </dd>
            </div>

            <div className="flex justify-between gap-4">
              <dt className="text-ink-secondary">
                Platform fee{' '}
                {lane === 'A_LOCAL_ETB'
                  ? pricingTier === 'ADD_TX_3_5_PCT'
                    ? '(3.5% seller invoice)'
                    : '(0% SaaS tier)'
                  : lane === 'B2_GREEN_LOT'
                    ? `(${pricing.feeBpsLabel} AR memo)`
                    : '(4.5% sample/dossier)'}
              </dt>
              <dd className="data-mono shrink-0 text-ink-secondary">
                {formatMoneyMinor(pricing.platformFeeMinor, pricing.currency)}
              </dd>
            </div>

            <div className="flex justify-between gap-4">
              <dt className="text-ink-secondary">
                Payment rail fee ({lane === 'A_LOCAL_ETB' ? feePayer : 'included / bank'})
              </dt>
              <dd className="data-mono shrink-0 text-ink-secondary">
                {lane === 'A_LOCAL_ETB' && laneARail === 'chapa' && feePayer === 'buyer'
                  ? `+${formatMoneyMinor(pricing.pspFeeMinor, pricing.currency)}`
                  : formatMoneyMinor(pricing.pspFeeMinor, pricing.currency)}
              </dd>
            </div>

            {lane === 'B2_GREEN_LOT' && pricing.nbeRetainedMinor !== undefined && pricing.nbeConvertedMinor !== undefined && (
              <div className="space-y-1.5 border-t border-hairline pt-3 text-[0.8125rem] text-info">
                <div className="flex justify-between gap-4">
                  <dt>NBE 50% FX retention memo</dt>
                  <dd className="data-mono">{formatMoneyMinor(pricing.nbeRetainedMinor, 'USD')}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>NBE 50% ETB conversion memo</dt>
                  <dd className="data-mono">{formatMoneyMinor(pricing.nbeConvertedMinor, 'USD')}</dd>
                </div>
              </div>
            )}

            <div className="flex justify-between gap-4 border-t border-control pt-3 text-[1rem] font-semibold text-ink">
              <dt>Buyer total</dt>
              <dd className="data-mono">{formatMoneyMinor(pricing.buyerTotalMinor, pricing.currency)}</dd>
            </div>

            {lane === 'A_LOCAL_ETB' && (
              <div className="flex justify-between gap-4 text-[0.8125rem] text-ink-muted">
                <dt>Roaster net receivable</dt>
                <dd className="data-mono">{formatMoneyMinor(pricing.merchantNetMinor, pricing.currency)}</dd>
              </div>
            )}
          </dl>

          {/* Single filled primary CTA */}
          <button
            type="submit"
            disabled={submitting}
            className="kf-btn-primary mt-6 w-full"
          >
            {submitting ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
                Submitting securely…
              </>
            ) : lane === 'B2_GREEN_LOT' ? (
              'Generate Wire Instructions'
            ) : lane.startsWith('B1_') && !stripeUsdEnabled ? (
              'USD Card Checkout Paused'
            ) : (
              `Commit ${formatMoneyMinor(pricing.buyerTotalMinor, pricing.currency)}`
            )}
          </button>

          <p className="mt-3 text-center text-[0.8125rem] text-ink-muted">
            Retry safely — your Addis 3G idempotency key prevents duplicate charges.
          </p>
        </aside>
      </div>

      {/* Mobile thumb-zone sticky action bar (<640px) */}
      <div className="kf-mobile-actionbar-spacer h-20" aria-hidden="true" />
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-canvas px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:hidden">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[0.8125rem] text-ink-muted">Total</p>
            <p className="data-mono text-[1rem] font-semibold text-ink">
              {formatMoneyMinor(pricing.buyerTotalMinor, pricing.currency)}
            </p>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="kf-btn-primary shrink-0 px-5"
          >
            {submitting ? 'Sending…' : lane === 'B2_GREEN_LOT' ? 'Get Wire Ref' : 'Place Order'}
          </button>
        </div>
      </div>
    </form>
  );
}
