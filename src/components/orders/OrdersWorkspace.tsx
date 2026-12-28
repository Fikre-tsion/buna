'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { PublicLotSummary, ReorderChannel, SessionUser } from '@/lib/contracts';
import { formatMoneyMinor } from '@/lib/format';

interface OrderRow {
  id: string;
  orderNumber: string;
  lane: string;
  currency: 'ETB' | 'USD';
  status: string;
  subtotalMinor: string;
  platformFeeMinor: string;
  pspFeeMinor: string;
  totalMinor: string;
  createdAt: string;
}

interface ReorderRow {
  id: string;
  lotId: string;
  cadenceDays: number;
  defaultQuantity: number;
  channel: ReorderChannel;
  contactTarget: string;
  nextDueAt: string;
  active: boolean;
}

interface OrdersWorkspaceProps {
  lots: PublicLotSummary[];
}

function StatusCue({ status }: { status: string }) {
  if (status === 'verified_paid' || status === 'fulfilled') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-verified">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span className="data-mono">{status}</span>
      </span>
    );
  }
  if (status === 'quarantined_mismatch' || status === 'cancelled' || status === 'disputed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-danger">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <span className="data-mono">{status}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-warning">
      <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
      <span className="data-mono">{status}</span>
    </span>
  );
}

export function OrdersWorkspace({ lots }: OrdersWorkspaceProps) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [reorders, setReorders] = useState<ReorderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Wire proof metadata-only state
  const [wireOrderId, setWireOrderId] = useState('');
  const [settlementMethod, setSettlementMethod] = useState<'WIRE' | 'CAD' | 'LC'>('WIRE');
  const [buyerBankName, setBuyerBankName] = useState('');
  const [swiftMt103Ref, setSwiftMt103Ref] = useState('');
  const [beneficiaryBankEt, setBeneficiaryBankEt] = useState(
    'Commercial Bank of Ethiopia (Addis Main FX Branch)'
  );
  const [bankValueDate, setBankValueDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Ops verify state
  const [verifyOrderId, setVerifyOrderId] = useState('');
  const [verifyDecision, setVerifyDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [conversionRate, setConversionRate] = useState('165.00');
  const [hedgeRef, setHedgeRef] = useState('');

  // Reorder form state
  const [reorderLotId, setReorderLotId] = useState(lots[0]?.id ?? '');
  const [cadenceDays, setCadenceDays] = useState(14);
  const [defaultQty, setDefaultQty] = useState(15);
  const [channel, setChannel] = useState<ReorderChannel>('telegram');
  const [contactTarget, setContactTarget] = useState('');

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = await fetch('/api/auth/me', { credentials: 'include' });
      if (!meRes.ok) {
        setUser(null);
        setLoading(false);
        return;
      }
      const meJson = (await meRes.json()) as { user?: SessionUser } | SessionUser;
      const session: SessionUser | null =
        meJson && typeof meJson === 'object' && 'id' in meJson
          ? meJson
          : meJson && typeof meJson === 'object' && 'user' in meJson
            ? (meJson.user ?? null)
            : null;
      setUser(session);

      const [ordRes, reRes] = await Promise.all([
        fetch('/api/orders', { credentials: 'include' }),
        fetch('/api/reorders', { credentials: 'include' }),
      ]);

      if (ordRes.ok) {
        const ordJson = await ordRes.json();
        const rows = (ordJson.orders ?? ordJson ?? []) as OrderRow[];
        setOrders(Array.isArray(rows) ? rows : []);
        const awaiting = rows.find((r) => r.status === 'awaiting_bank_confirm');
        if (awaiting) {
          setWireOrderId((prev) => prev || awaiting.id);
          setVerifyOrderId((prev) => prev || awaiting.id);
        }
      }
      if (reRes.ok) {
        const reJson = await reRes.json();
        const rows = (reJson.schedules ?? reJson.reorders ?? reJson ?? []) as ReorderRow[];
        setReorders(Array.isArray(rows) ? rows : []);
      }
    } catch {
      setErrorMsg('Unable to reach the server. Check your connection and refresh.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  async function handleWireProof(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!wireOrderId || !buyerBankName.trim() || swiftMt103Ref.trim().length < 4) {
      setErrorMsg('Select an order, enter your sending bank name, and provide a SWIFT/MT103 reference (min 4 chars).');
      return;
    }
    const isoDate = `${bankValueDate}T09:00:00.000Z`;
    const res = await fetch(`/api/orders/${wireOrderId}/wire-proof`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        settlementMethod,
        buyerBankName: buyerBankName.trim(),
        swiftMt103Ref: swiftMt103Ref.trim(),
        beneficiaryBankEt: beneficiaryBankEt.trim(),
        bankCreditValueDate: isoDate,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(body?.error?.message ?? 'Wire proof metadata submission failed.');
      return;
    }
    setFeedback('Wire proof metadata logged. Fulfillment remains locked until ops confirms bank credit.');
    setBuyerBankName('');
    setSwiftMt103Ref('');
    void loadWorkspace();
  }

  async function handleOpsVerify(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!verifyOrderId) {
      setErrorMsg('Select an awaiting wire order to verify.');
      return;
    }
    const cleanedRate = conversionRate.trim() || '165.00';
    const rateMatch = /^(\d+)(?:\.(\d{1,6}))?$/.exec(cleanedRate);
    if (!rateMatch) {
      setErrorMsg('Enter a valid ETB/USD conversion rate (e.g. 165.00).');
      return;
    }
    const whole = BigInt(rateMatch[1] ?? '165');
    const frac = BigInt((rateMatch[2] ?? '').padEnd(6, '0'));
    const rateMicros = (whole * 1_000_000n + frac).toString();
    const res = await fetch(`/api/orders/${verifyOrderId}/wire-verify`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: verifyDecision,
        nbeConversionRateMicros: rateMicros,
        fxd042026HedgeRef: hedgeRef.trim() || undefined,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(body?.error?.message ?? 'Ops verification failed.');
      return;
    }
    setFeedback(`Order verification recorded (${verifyDecision}). Ledger memo journal updated.`);
    void loadWorkspace();
  }

  async function handleCreateReorder(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!reorderLotId || !contactTarget.trim()) {
      setErrorMsg('Select a lot and enter a Telegram handle, phone, or email target.');
      return;
    }
    const res = await fetch('/api/reorders', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lotId: reorderLotId,
        cadenceDays: Number(cadenceDays),
        defaultQuantity: Number(defaultQty),
        channel,
        contactTarget: contactTarget.trim(),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(body?.error?.message ?? 'Could not save reorder schedule.');
      return;
    }
    setFeedback('Reorder cadence reminder saved.');
    setContactTarget('');
    void loadWorkspace();
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-12 text-[0.9375rem] text-ink-secondary">
        <RefreshCw className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
        Loading organization ledger…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="border-t border-hairline py-12">
        <h2 className="font-display text-[1.75rem] font-medium text-ink">
          Sign in to manage orders and reorders
        </h2>
        <p className="mt-3 max-w-[54ch] text-[0.9375rem] text-ink-secondary">
          Orders, Lane B2 wire proofs, NBE 50/50 split verification, and cafe reorder cadences
          are strictly scoped to your authenticated organization.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/login?next=/orders" className="kf-btn-primary">
            Sign in
          </Link>
          <Link href="/register" className="kf-btn-outline">
            Create buyer or roaster account
          </Link>
        </div>
      </div>
    );
  }

  const awaitingWireOrders = orders.filter(
    (o) => o.lane === 'B2_GREEN_LOT' || o.status === 'awaiting_bank_confirm'
  );

  return (
    <div className="space-y-12">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4 text-[0.875rem]">
        <div>
          <span className="font-semibold text-ink">{user.orgName}</span>{' '}
          <span className="text-ink-muted">· {user.fullName}</span>
        </div>
        <span className="data-mono text-ink-secondary">
          {user.role} · {user.pricingTier}
        </span>
      </div>

      {feedback && (
        <div role="status" className="rounded-[var(--r-md)] bg-verified-bg p-4 text-[0.875rem] text-verified">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-[var(--r-md)] bg-danger-bg p-4 text-[0.875rem] text-danger">
          {errorMsg}
        </div>
      )}

      {/* Orders Ledger Table */}
      <section aria-labelledby="orders-ledger-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="orders-ledger-heading" className="heading-chapter text-ink">
            Orders
          </h2>
          <Link href="/checkout" className="kf-btn-outline">
            New order
          </Link>
        </div>

        {orders.length === 0 ? (
          <p className="mt-6 border-t border-hairline pt-6 text-ink-secondary">
            No orders recorded for this organization yet.
          </p>
        ) : (
          <div className="mt-6 overflow-x-auto border-b border-hairline">
            <table className="w-full min-w-[720px] border-collapse text-left text-[0.875rem]">
              <thead>
                <tr className="border-b border-control bg-well text-ink">
                  <th scope="col" className="px-3 py-3 font-semibold">Order</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Lane</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Total</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Created</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Invoice</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id} className="border-b border-hairline">
                    <td className="data-mono px-3 py-3.5 font-medium text-ink">
                      {ord.orderNumber}
                    </td>
                    <td className="data-mono px-3 py-3.5 text-ink-secondary">{ord.lane}</td>
                    <td className="px-3 py-3.5">
                      <StatusCue status={ord.status} />
                    </td>
                    <td className="data-mono px-3 py-3.5 font-medium text-ink">
                      {formatMoneyMinor(ord.totalMinor, ord.currency)}
                    </td>
                    <td className="data-mono px-3 py-3.5 text-ink-muted">
                      {new Date(ord.createdAt).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </td>
                    <td className="px-3 py-3.5">
                      <a
                        href={`/api/orders/${ord.id}/invoice`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 text-ink kf-link"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        JSON
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Metadata-Only Wire Proof Submission */}
      <section className="grid gap-10 border-t border-hairline pt-10 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-[1.75rem] font-medium text-ink">
            Submit Lane B2 wire proof (metadata only)
          </h2>
          <p className="mt-2 text-[0.875rem] leading-[1.55] text-ink-secondary">
            MVP captures bank reference and SWIFT MT103 metadata only (no arbitrary file upload).
            Orders remain locked until ops verifies bank credit.
          </p>

          <form onSubmit={handleWireProof} className="mt-5 space-y-4">
            <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
              Awaiting order
              <select
                value={wireOrderId}
                onChange={(e) => setWireOrderId(e.target.value)}
                className="kf-input"
              >
                <option value="">Select order…</option>
                {awaitingWireOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} · {formatMoneyMinor(o.totalMinor, o.currency)} ({o.status})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Settlement method
                <select
                  value={settlementMethod}
                  onChange={(e) => setSettlementMethod(e.target.value as 'WIRE' | 'CAD' | 'LC')}
                  className="kf-input"
                >
                  <option value="WIRE">Wire transfer</option>
                  <option value="CAD">CAD</option>
                  <option value="LC">Letter of credit (LC)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                SWIFT / MT103 reference
                <input
                  type="text"
                  value={swiftMt103Ref}
                  onChange={(e) => setSwiftMt103Ref(e.target.value)}
                  placeholder="MT103-2026-88412"
                  className="kf-input data-mono"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
              Buyer bank name
              <input
                type="text"
                value={buyerBankName}
                onChange={(e) => setBuyerBankName(e.target.value)}
                placeholder="Skandinaviska Enskilda Banken"
                className="kf-input"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Beneficiary Ethiopian bank
                <input
                  type="text"
                  value={beneficiaryBankEt}
                  onChange={(e) => setBeneficiaryBankEt(e.target.value)}
                  className="kf-input"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Bank value date
                <input
                  type="date"
                  value={bankValueDate}
                  onChange={(e) => setBankValueDate(e.target.value)}
                  className="kf-input data-mono"
                />
              </label>
            </div>

            <button type="submit" className="kf-btn-outline">
              Log wire metadata
            </button>
          </form>
        </div>

        {/* OPS_ADMIN Manual Bank-Credit Verify Control */}
        {user.role === 'OPS_ADMIN' ? (
          <div className="border-t border-hairline pt-8 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
            <div className="flex items-center gap-2 text-verified">
              <ShieldCheck className="h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="font-display text-[1.75rem] font-medium text-ink">
                Ops bank-credit verification
              </h2>
            </div>
            <p className="mt-2 text-[0.875rem] leading-[1.55] text-ink-secondary">
              Approving writes the balanced NBE 50% FX retention / 50% ETB conversion memo journal.
            </p>
            <form onSubmit={handleOpsVerify} className="mt-5 space-y-4">
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Order to verify
                <select
                  value={verifyOrderId}
                  onChange={(e) => setVerifyOrderId(e.target.value)}
                  className="kf-input"
                >
                  <option value="">Select order…</option>
                  {awaitingWireOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} · {formatMoneyMinor(o.totalMinor, o.currency)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                  Decision
                  <select
                    value={verifyDecision}
                    onChange={(e) => setVerifyDecision(e.target.value as 'APPROVE' | 'REJECT')}
                    className="kf-input"
                  >
                    <option value="APPROVE">Approve credit (verified_paid)</option>
                    <option value="REJECT">Reject proof</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                  NBE ETB/USD rate
                  <input
                    type="text"
                    value={conversionRate}
                    onChange={(e) => setConversionRate(e.target.value)}
                    className="kf-input data-mono"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                FXD/04/2026 hedge ref (optional)
                <input
                  type="text"
                  value={hedgeRef}
                  onChange={(e) => setHedgeRef(e.target.value)}
                  placeholder="FXD-HEDGE-2026-009"
                  className="kf-input data-mono"
                />
              </label>
              <button type="submit" className="kf-btn-primary">
                Record bank verification
              </button>
            </form>
          </div>
        ) : (
          <div className="border-t border-hairline pt-8 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
            <h2 className="font-display text-[1.75rem] font-medium text-ink">
              Reorder cadence manager
            </h2>
            <p className="mt-2 text-[0.875rem] text-ink-secondary">
              Schedule Telegram, SMS, or email restock prompts before your cafe runs dry.
            </p>
            <form onSubmit={handleCreateReorder} className="mt-5 space-y-4">
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Coffee lot
                <select
                  value={reorderLotId}
                  onChange={(e) => setReorderLotId(e.target.value)}
                  className="kf-input"
                >
                  {lots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                  Cadence (days)
                  <input
                    type="number"
                    min={7}
                    max={180}
                    value={cadenceDays}
                    onChange={(e) => setCadenceDays(Number(e.target.value) || 14)}
                    className="kf-input data-mono"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                  Qty (kg/bags)
                  <input
                    type="number"
                    min={1}
                    value={defaultQty}
                    onChange={(e) => setDefaultQty(Number(e.target.value) || 10)}
                    className="kf-input data-mono"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                  Channel
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as ReorderChannel)}
                    className="kf-input"
                  >
                    <option value="telegram">Telegram</option>
                    <option value="sms">SMS</option>
                    <option value="email">Email</option>
                  </select>
                </label>
              </div>
              <label className="flex flex-col gap-1.5 text-[0.875rem] font-medium text-ink-secondary">
                Contact handle / phone / email
                <input
                  type="text"
                  value={contactTarget}
                  onChange={(e) => setContactTarget(e.target.value)}
                  placeholder="@bole_atlas_orders or +251911000000"
                  className="kf-input"
                />
              </label>
              <button type="submit" className="kf-btn-primary">
                Save reorder reminder
              </button>
            </form>
          </div>
        )}
      </section>

      {/* Active Reorder Schedules List */}
      {reorders.length > 0 && (
        <section className="border-t border-hairline pt-10" aria-labelledby="active-reorders-heading">
          <h2 id="active-reorders-heading" className="font-display text-[1.6rem] font-medium text-ink">
            Active reorder schedules
          </h2>
          <div className="mt-4 overflow-x-auto border-b border-hairline">
            <table className="w-full min-w-[580px] border-collapse text-left text-[0.875rem]">
              <thead>
                <tr className="border-b border-control bg-well text-ink">
                  <th scope="col" className="px-3 py-3 font-semibold">Channel</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Cadence</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Quantity</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Next due</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Active</th>
                </tr>
              </thead>
              <tbody>
                {reorders.map((r) => (
                  <tr key={r.id} className="border-b border-hairline">
                    <td className="px-3 py-3 font-medium text-ink">{r.channel}</td>
                    <td className="data-mono px-3 py-3 text-ink-secondary">Every {r.cadenceDays}d</td>
                    <td className="data-mono px-3 py-3 text-ink-secondary">{r.defaultQuantity}</td>
                    <td className="data-mono px-3 py-3 text-ink-secondary">
                      {new Date(r.nextDueAt).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </td>
                    <td className="px-3 py-3 text-verified">{r.active ? 'Active' : 'Paused'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
