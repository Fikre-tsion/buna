# PRD & RFC: KaffaFlow

- **Status:** DRAFT — Awaiting Stage 1 Human Approval
- **Owner:** Commander / Founder
- **Target Market:** Both (Addis Ababa ETB + Global USD)
- **Inputs:** [stage1-strategy.md](file:///c:/Users/hp/Desktop/Buna/specs/stage1-strategy.md)

## 1. Context & Problem
Verdict from Stage 1 strategy: **PIVOT** (narrow settlement rails before build). Naive dual-rail green-coffee checkout fails today:
1. **Stripe is unsupported in Ethiopia.** Using a foreign entity never bypasses NBE FX directives (`FXD/01/2024`, `FXD/03/2025`, `FXD/04/2026`): commercial export proceeds must repatriate via Ethiopian banks (`50%` retained indefinitely in FX, `50%` converted to ETB; forward hedging added 2026).
2. **Card fee collapse:** Stripe non-US FX (`5.4%+$0.30`) wipes out a `4.5–5%` wholesale take rate; Chapa (`2.5%`) absorbs `~71%` of a `3.5%` Addis wholesale fee.
3. **Directive 1106/2025 (ECTA):** Minimum exporter capital jumped to `ETB 15M` (`ETB 20M` LLC/JV) plus mandatory ECTA-certified cupping lab and single-dispatcher Q-grader (`≥2ha` farmer-exporters exempt).
4. **Operational pain:** Addis cafes reorder via fragile Telegram/bank-slip chats; global micro-roasters lack trusted EUDR/cupping dossiers.

## 2. Goals & Non-Goals
**Goals (binary, verifiable):**
- **G1 (3-Lane Ledger):** Route Addis ETB orders, `$150` USD sample/SaaS orders, and Wire/CAD green-lot workflows through distinct, non-custodial double-entry lanes (`0` Stripe green-lot intents allowed; unit + integration tests exit `0`).
- **G2 (Compliance Gate):** Block lot publication when `ExporterLicense` is expired/unverified and block EU dossier export when `EudrPassport` GeoJSON polygon is missing/invalid (API returns `422`).
- **G3 (Low-Bandwidth Luxury UI):** Ship scroll-driven editorial storefront with static poster/data-saver fallback (`prefers-reduced-motion` + throttled 3G Playwright pass, checkout JS `<=120KB` gzip).
- **G4 (GTM Telemetry):** Emit PostHog funnel events (`lot_viewed`, `sample_paid`, `eudr_generated`, `reorder_sent`), generate SEO origin/tasting pages (valid JSON-LD), and schedule automated cafe reorder reminders (integration tests exit `0`).
- **G5 (Pilot Readiness):** Onboard 3–5 licensed exporters/roasters (`>=1` `≥2ha` farmer-exporter) with `>=35` target Addis cafes and `>=40` global roasters tracked for 12–24 mo SOM validation.

**Non-Goals (explicitly excluded):**
- No day-1 green-lot Stripe card checkout.
- No custodial escrow holding client funds without financial licensing.
- No multi-origin expansion beyond Ethiopia.
- No native iOS/Android app (mobile-first responsive web only).
- No AI/LLM inference pipeline in MVP (cupping notes are structured human/lab inputs).

## 3. Strategic Snapshot
- **ICP:** (A) Modern Addis specialty cafes + 3–5 licensed Addis roasters; (B) English-first US/EU/UK/GCC/JP/KR micro/mid-roasters (5–50 bags/yr) + Directive 1106/2025-licensed exporters & `≥2ha` farmer-exporters.
- **3-Lever Moat:** (1) **ECTMS/EUDR Compliance Graph:** washing-station GPS polygons, Directive 1106/2025 lab cupping sheets, Q-grader ID, moisture/screen passport; (2) **Dual-Rail Audit Ledger:** tax/bank-ready split of ETB invoices vs USD Wire/CAD FX-retention & `FXD/04/2026` hedge logs; (3) **Reorder Telemetry:** cafe burn-rate + sample-to-bag history powering harvest pre-allocation.
- **Unit Economics** (details in `specs/stage1-strategy.md`; anchor **`165 ETB/USD`** CBE conservative vs CBE `~161.46/164.69` buy/sell, NBE `~161.60` `[needs live daily rate]`): TAM `~$16.0M/yr`, SAM `$1.65M–$3.85M/yr`, SOM `$39K–$90K/yr`. Lane A: `17%` GM (Chapa absorbed) vs `68%` (Telebirr, `3.0×` LTV:CAC). Lane B1 (`$150` sample): `48–51%` GM. Lane B2 (Wire): `62–85%` GM, `6.2×` LTV:CAC (collapses to `2.1×` on leakage).

## 4. Proposed Architecture
- **Stack:** Next.js App Router (TypeScript strict), PostgreSQL + Drizzle ORM (`bigint` minor units: cents/santim, parameterized queries), Upstash Redis (rate limits + `<=15min` FX cache), durable queue/outbox (webhook retries, reconciliation, reorder reminders).
- **Core Entities:** `Organization` (tenant/RBAC), `Producer`, `ExporterLicense` (1106/2025 status, `≥2ha` exemption, lab cert, expiry), `CoffeeLot` (grade, FOB USD/ETB, stock bags), `EudrPassport` (GeoJSON polygon, WGS84 validation, attestation), `CuppingReport` (SCA score, lab ID, Q-grader), `Order` (lane enum, locked FX snapshot, `idempotencyKey`), `PaymentIntent` (`stripe|chapa|telebirr|bank_wire`), `LedgerEntry` (immutable double-entry, non-custodial fee/receivable lines), `WebhookEvent` (`UNIQUE(provider, provider_event_id)`), `ReorderSchedule` (cadence, SMS/Telegram/email channel), `AuditLog`.
- **Unified Payment Invariants:** Integer `bigint` minor units + `currency`; server-side DB pricing inside transaction; raw-body constant-time HMAC/RSA verification; S2S verify call before fulfillment for Chapa/Telebirr; zero PAN storage.
- **UI & Low-Bandwidth:** Editorial scroll storytelling (`cinematic-scroll`/motion layers) paired with `prefers-reduced-motion`, `<picture>` AVIF/WebP + static hero poster, and manual Addis Data-Saver toggle. Reserve `Noto Sans Ethiopic` layout headroom for Amharic v1.1.
- **GTM Hooks:** Dynamic `/origins/[region]/[lot]` ISR pages with JSON-LD `Product` schema, server-side PostHog events, cron-triggered reorder reminders.

```mermaid
flowchart LR
  B["Buyer: Cafe/Roaster"]-->A["Next.js API+Policy Gate"]
  A-->C{"Settlement Lane"}
  C-->|"Lane A: ETB Roasted"|T["Telebirr 0.5-0.8%/Bank/Chapa Pass-Thru"]
  C-->|"Lane B1: USD Sample/EUDR/SaaS"|S["Stripe Foreign Entity*"]
  C-->|"Lane B2: USD Green Lots"|W["Wire/CAD/LC->ET Bank FX 50/50"]
  T-->V["HMAC+S2S Verify+Queue"]
  S-->V
  W-->M["Manual Bank Proof Verify"]
  V-->L[("LedgerEntry+WebhookEvent DB")]
  M-->L
  L-->G["PostHog+Reorder+EUDR Dossier"]
```
*\*Requires legal opinion before enabling live USD charges.*

## 5. Edge-Case & Failure Matrix
|Case|Trigger|Expected Behavior|Verification|
|---|---|---|---|
|Duplicate/reordered webhook|Chapa/Telebirr/Stripe retry storm|`UNIQUE(provider,provider_event_id)` returns `200`, no duplicate `LedgerEntry`, monotonic state guard|Integration replay (10×)|
|Tampered webhook/mismatch|Forged HMAC, wrong amount/currency|Constant-time HMAC fail->`401`; amount/currency drift->`409` + alert + quarantine|Security unit test|
|Stale/drifting NBE FX|Quote `>15min` old or bank delta `>1%`|Reject checkout lock (`409 STALE_FX`), refresh quote, store immutable snapshot on `Order`|Clock-mocked API test|
|Expired 1106/2025 license|`licenseExpiresAt<now` or missing lab|Block `CoffeeLot` publish (`422`), allow `≥2ha` exemption only with verified doc|Domain rule test|
|Addis 3G mid-checkout drop|Offline/timeout on submit|Client persists `idempotencyKey`, static poster fallback, retry returns original intent|Playwright 3G offline E2E|
|Cross-tenant IDOR|Org A requests Org B order/dossier|Enforce session `orgId` scope in Drizzle query; return `403/404`, zero metadata leak|Auth matrix test|
|Off-platform leakage|Post-intro buyer bypasses rail|`0%` fee on pre-existing links; gate EUDR updates, FX logs, reorder CRM on active workflow|Unit fee-rule+telemetry|
|Invalid EUDR polygon|Missing/self-intersecting/non-WGS84 coords|Block EU export dossier (`422`), surface exact plot vertex error, log attempt|GeoJSON validator test|
|Unverified bank wire slip|Fake PDF/transfer ref uploaded|State stays `awaiting_bank_confirm`; fulfillment locked until ops verifies bank credit|Workflow state test|

## 6. SRE Non-Functional SLAs
- **Availability:** `99.9%` web/API; `99.95%` webhook ingest durability (ack after DB/queue write).
- **Latency:** Catalog SSR/ISR `p50<=200ms`, `p95<=500ms`, `p99<=1.2s`; Checkout/Webhook API `p50<=150ms`, `p95<=400ms`, `p99<=1.0s` (external PSP latency excluded).
- **Throughput:** MVP `50 RPS` sustained / `200 RPS` burst, `500` concurrent Addis+global sessions (`5×` headroom via pooled Postgres).
- **Security & Compliance:** TLS 1.3; PCI SAQ-A (hosted checkout/no PAN); strict CSP; secrets `<REDACTED>` in server env; PII (phone/KYC docs) encrypted at rest, role-gated, retention `[needs 7-yr NBE/tax counsel confirm]`; immutable `AuditLog`.
- **Observability & Rollback:** OpenTelemetry traces, structured JSON logs, Vercel/custom metrics (`webhook_verify_fail`, `fx_drift`, `checkout_err`), PostHog funnels; auto-page & rollback via previous deployment if `5xx >1%` (5m), webhook mismatch `>=1`, or `p95 >1s` (10m).

## 7. Alternatives Considered & Trade-Offs
- **Single Stripe+Chapa green-lot checkout (Rejected):** Breaks NBE `50/50` FX repatriation and destroys unit economics via `5.4%` card fees.
- **Custom custodial escrow/aggregator (Rejected):** Heavy NBE/licensing burden, fraud exposure, and capital lockup unwarranted pre-PMF.
- **Heavy WebGL-only showcase (Rejected):** Unusable on mid-range Android + variable Addis 3G; progressive enhancement preserves luxury brand without killing local adoption.

## 8. Vertical-Slice Rollout Plan (Stage 2)
*Hard cap: `<=4` concurrent subagents per wave.*
- **Wave 2A (Foundation, 3–4 agents):** `brand-ux-psychologist` (design tokens, OKLCH/APCA, low-BW rules) + `backend-ai-architect` (Drizzle schema, 3-lane ledger, EUDR/1106 rules) + `red-team-security` (STRIDE threat model). *`reference-curator`: optional 4th slot only if Q4 requests fresh teardowns; else skip.* **Check:** schema migrates cleanly; threat model signed.
- **Wave 2B (Tracer Bullet, 2 agents):** `frontend-motion-engineer` (editorial catalog + Data-Saver + checkout UI) + `backend-ai-architect` (API, HMAC webhooks, Telebirr/Chapa/Stripe adapters, Wire state machine, reorder cron). **Check:** `red->green` tests on all 9 matrix rows + local build exit `0`.
- **Wave 2C (Hardening, 3 agents):** `red-team-security` (IDOR/HMAC/input audit) + `perf-algorithm-engineer` (CWV, 3G bundle `<=120KB`, query plans) + `code-health-cleaner` (dead code, test pyramid). **Check:** zero high/critical vulns; perf budget green.
- **Wave 2D (Release, 1 agent):** `release-flow-manager` (CI/CD, Playwright E2E + 3G throttling, rollback drill). **Check:** E2E green + visual walkthrough.
- **Stage 3 (GTM, 1 agent):** `gtm-growth-engineer` (programmatic SEO, PostHog dashboards, reorder SMS/Telegram/email loops).

## 9. Open Questions Requiring Human Decision
1. **Q1 (Legal — Blocking Stage 2B USD Live):** Confirm foreign-entity Stripe setup + Ethiopian counsel opinion on NBE repatriation & platform-fee remittance before enabling real USD charges.
2. **Q2 (Supply Partners):** Name the initial 3–5 Directive 1106/2025-licensed exporters/roasters (and `≥2ha` farmer-exporter partner) plus certified cupping-lab SLAs.
3. **Q3 (Local Rail Sequence):** Launch Lane A with Telebirr direct API first, or Chapa fee-pass-through while Telebirr merchant SLA clears?
4. **Q4 (EUDR & Research Scope):** Confirm current EU EUDR enforcement deadline, Amharic (`Noto Sans Ethiopic`) MVP vs v1.1, and whether to include `reference-curator` in Wave 2A.
5. **Q5 (Pricing Experiment):** Approve initial pricing test: Addis `0% + 2.5k ETB/mo` vs `3.5%`; global `4.5–5%` vs capped Algrano-style `$/kg` fee.
