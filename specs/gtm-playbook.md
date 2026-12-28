# KaffaFlow — Stage 3 GTM, SEO & Telemetry Playbook

- **Status:** Draft ready for pilot launch (zero invented baselines. Live metrics marked `[needs live data]`)
- **Inputs:** [PRD-RFC.md](file:///c:/Users/hp/Desktop/Buna/specs/PRD-RFC.md), [stage1-strategy.md](file:///c:/Users/hp/Desktop/Buna/specs/stage1-strategy.md), [posthog.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/events/posthog.ts), [reorder-templates.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/gtm/reorder-templates.ts)

---

## 1. Dual-Market PostHog Event Taxonomy

### Strict Client vs. Server Boundary (`F-09`)
- **`POST /api/events`** accepts **only** `lot_viewed` and `checkout_started` from browsers, rate-limited and origin-checked.
- Purchase, EUDR, and reorder events remain **server-emitted** via `outbox_events` (`topic: 'posthog.capture'`), deduplicated by `dedupeKey`.
- **Zero PII** leaves KaffaFlow for PostHog. `sanitizePosthogProperties` allowlists only `lotSlug`, `originRegion`, `process`, `grade`, `lane`, `currency`, `channel`, `dataSaver`, and `feePayer`. Never send email, phone, TIN, bank references, SWIFT MT103 refs, names, or raw IPs. `distinct_id` is `orgId` server-side or an alphanumeric anonymous token (`<=64` chars) client-side.

| Event Name | Emitter | Status | Code Path / Dedupe Key | Allowed Properties |
| :--- | :--- | :--- | :--- | :--- |
| `lot_viewed` | Client event (`POST /api/events`) | Live | `src/components/ui/EventBeacon.tsx` on `/lots/[slug]` (random UUID dedupe) | `lotSlug`, `originRegion`, `process`, `grade` |
| `checkout_started` | Client (`POST /api/events`) + Server outbox | Live | `src/app/api/orders/route.ts` (`posthog:checkout_started:${order.id}`) | `lane`, `currency`, `feePayer` |
| `eudr_generated` | Server outbox | Live | `src/app/api/lots/[id]/eudr/route.ts` (`posthog:eudr_generated:${lot.id}:${dayKey}`) | `lotSlug`, `originRegion` |
| `sample_paid` | Server outbox | Live | `src/lib/domain/webhook-processor.ts` (`posthog:sample_paid:${order.id}`, `B1_SAMPLE_USD` / `B1_EUDR_USD` only) | `lane`, `currency` |
| `wire_proof_uploaded` | Server outbox | Live | `src/app/api/orders/[id]/wire-proof/route.ts` (`posthog:wire_proof_uploaded:${proof.id}`) | `lane`, `currency` |
| `reorder_sent` | Server outbox | Live | `src/app/api/cron/reorders/route.ts` (`posthog:reorder_sent:${schedule.id}:${dayKey}`) | `channel` |
| `local_order_paid` | Server outbox | Planned (Stage 3.1) | `webhook-processor.ts` when `lane='A_LOCAL_ETB'` settles | `lane`, `currency`, `feePayer` |
| `wire_verified_paid` | Server outbox | Planned (Stage 3.1) | Ops bank-credit verify endpoint for `B2_GREEN_LOT` | `lane`, `currency` |
| `subscription_canceled` | Server outbox | Planned (Stage 3.1) | SaaS billing status change handler | `currency`, `channel` |

> **Code note:** `src/app/lots/[slug]/page.tsx` previously sent `region` instead of `originRegion` to `EventBeacon`, which `sanitizePosthogProperties` dropped silently. Stage 3 fixes that prop to `originRegion` and adds `process`.

### Funnels, North Star & Cohort Retention
- **North Star Metric:** Active buyer organizations completing `>=2` verified orders in a rolling 90-day window (tracked separately for Lane A ETB kg and Lane B USD green bags). Baseline: `[needs live data]`.
- **Stage 1 SOM Anchors (12–24 mo):** `35–50` active Addis cafes (3–5 licensed roasters) and `40–80` repeat global micro-roasters (`5–50` bags/yr).
- **Lane A Funnel (Addis ETB):** `lot_viewed` -> `checkout_started (lane=A_LOCAL_ETB)` -> `local_order_paid` *(planned)* -> `reorder_sent` -> repeat verified order (`[needs live data]` per-step rates).
- **Lane B Funnel (Global USD):** `lot_viewed` -> `eudr_generated` -> `checkout_started (lane=B1_SAMPLE_USD | B2_GREEN_LOT)` -> `sample_paid` -> `wire_proof_uploaded` -> `wire_verified_paid` *(planned)* (`[needs live data]` sample-to-container conversion).
- **Cohort Retention Queries (PostHog / SQL):**
  - *Addis D30/D60/D90 reorder retention:* Group `buyer_org_id` by first verified `A_LOCAL_ETB` order month. Measure share placing another order in days `30–60` and `60–90`.
  - *Global harvest return:* Group `buyer_org_id` by first `sample_paid` or `B2_GREEN_LOT` order. Measure share placing a repeat green-lot wire within 180 days.
  - *Data-Saver impact:* Segment checkout completion by `dataSaver=true|false` once added to `EventBeacon` checkout views.

---

## 2. Programmatic SEO Scaling Plan

### Shipped Architecture
- **Dynamic DB-backed sitemap (`src/app/sitemap.ts`):** Enumerates `/`, `/lots`, `/origins`, `/compliance`, `/roasters`, `/checkout`, every published `/origins/[region]`, and every published `/lots/[slug]`. Falls back to the 6 core static routes if the DB is unreachable during build.
- **Crawler controls (`src/app/robots.ts`):** Allows `/`, `/lots`, `/origins`, `/compliance`, `/roasters`, `/checkout`. Disallows `/api/`, `/orders`, `/login`, `/register`. Links `/sitemap.xml`.
- **Structured data (`src/lib/seo/schema.ts`):** Uses `safeJsonLdStringify` (escapes `<` as `\u003c` and JS line separators) so DB titles or notes cannot break out of `<script type="application/ld+json">`.
  - `/lots/[slug]`: `Product` (integer minor-to-decimal `USD` FOB and `ETB` roasted `offers`, `additionalProperty` for SCA score, process, grade, altitude, moisture, screen size, Directive 1106/2025 license, EUDR status) + `BreadcrumbList` + canonical URL + OpenGraph/Twitter tags.
  - `/origins/[region]`: `CollectionPage` (`ItemList`) + `BreadcrumbList` + conditional `FAQPage` (emitted only when `>=1` published lot exists, derived strictly from DB rows with zero floats).

### Scaling Roadmap & Anti-Thin-Content Gate
| Route Pattern | Unique Data Requirement | Index Rule |
| :--- | :--- | :--- |
| `/lots/[slug]` | Live cupping sheet, FOB USD + roasted ETB pricing, Directive 1106/2025 license ID, WGS84 EUDR polygon | Index when `status = 'PUBLISHED'` |
| `/origins/[region]` | Aggregated altitude range, top SCA score, process mix, FOB range | Index when `>=1` published lot matches |
| `/origins/[region]/[process]` *(next)* | Process-specific tasting notes, moisture band, and side-by-side lot matrix | Index **only** when `>=2` published lots match. Otherwise omit from sitemap and set `noindex, follow` |
| `/compliance` | Public ledger of active exporter licenses, 2 ha exemptions, and EUDR polygon vertex counts | Always indexed |

Never generate empty keyword permutations or pages for origins with zero lots.

### Internal Linking Structure
```mermaid
flowchart LR
  H["/ (Home)"] --> O["/origins"]
  H --> L["/lots (Cupping Matrix)"]
  O --> R["/origins/[region]"]
  R --> P["/lots/[slug]"]
  L --> P
  P --> C["/compliance"]
  P --> E["/roasters"]
  P --> K["/checkout?lot=..."]
```

### Google Search Console & AEO/GEO Launch Checklist
- [ ] Set `NEXT_PUBLIC_APP_URL` to the verified production domain (`[needs production domain]`) so canonicals, OpenGraph, `robots.txt`, and `sitemap.xml` never emit `localhost`.
- [ ] Verify domain property in Google Search Console (DNS TXT record).
- [ ] Submit `${APP_URL}/sitemap.xml` and confirm status `Success` with zero blocked-URL warnings for `/checkout`.
- [ ] Run Google Rich Results Test on one `/lots/[slug]` page and one `/origins/[region]` page (`Product`, `BreadcrumbList`, `FAQPage` valid, zero price-format errors).
- [ ] Inspect Core Web Vitals on mobile / throttled 3G (confirm Data-Saver toggle keeps LCP fast and `/checkout` JS stays `<=120KB` gzip).
- [ ] For AI-search / answer-engine extraction (AEO/GEO), keep `/lots/[slug]` specs in declarative `<dl>` pairs and plain `FAQPage` answers stating exact altitude, SCA score, process, license number, and FOB range.

---

## 3. Three Falsifiable A/B Experiments

> Sample sizes use two-sided two-proportion z-tests (`alpha = 0.05`, `power = 0.80`). Pilot baselines are unknown and marked `[needs live data]`. Recompute `n` before starting once Week 1–2 traffic is recorded.

| # | Hypothesis & Arms | Primary Metric | Baseline -> MDE | Sample Size / Feasibility | Guardrails & Stop Condition |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Addis pricing model:** If Addis cafes see predictable fixed cost (`0% + 2,500 ETB/mo` SaaS) instead of `3.5%` per order, active D60 repeat ordering increases because owners avoid fee anxiety on large roasts. | Share of onboarded cafes placing `>=2` verified Lane A orders within 60 days | `25%` `[needs live data]` -> `40%` (`+15 pp` abs) | **`~149` cafes/arm** (`298` total). **Pilot reality:** `35–50` cafes is underpowered for `p < 0.05`. Run as a matched-volume cohort test for 60 days paired with exit interviews, not a claim of statistical significance. | Gross margin per cafe must remain `>=50%` on Telebirr rail. Stop/revert if monthly churn exceeds `20%` or support tickets spike on billing clarity. |
| **2** | **Sample box CTA framing:** Changing secondary CTA on `/lots/[slug]` from `$150 Sample Box` to `Order $150 Sample + Lab Sheet` raises sample checkout intent by naming the compliance deliverable upfront. | `checkout_started (lane=B1_SAMPLE_USD)` divided by unique `lot_viewed` sessions | `4.0%` `[needs live data]` -> `6.0%` (`+2.0 pp` abs / `+50%` rel) | **`~1,858` sessions/arm** (`3,716` total). Pre-Q1 (`ENABLE_STRIPE_USD=false`) this tracks intent clicks only. Re-run post-Q1 on `sample_paid`. | Do not increase bounce rate or checkout drop-off. Abort immediately on SRM (`p < 0.001`), error rate `>1%`, or confusion tickets over DHL shipping cost. |
| **3** | **Chapa fee pass-through framing:** Showing a direct rail savings line (`Telebirr / Bank: 0–0.8% fee vs Chapa: 2.5% buyer gross-up`) shifts Lane A orders off Chapa without reducing total completed orders. | Share of Lane A checkouts choosing `telebirr` or `bank_wire` | `40%` `[needs live data]` -> `55%` (`+15 pp` abs) | **`~170` checkouts/arm** (`340` total). Reachable over ~8–12 weeks once `>=35` active Addis cafes reorder biweekly. | Overall Lane A completion rate must not fall `>3 pp`. Keep `/checkout` JS budget `<=120KB` gzip. Stop at 170/arm, 4-week checkpoint review, or any webhook mismatch `>=1`. |

---

## 4. Dual-Sided Referral & Anti-Leakage Loop

1. **Exporter-brings-existing-buyer (`PREEXISTING_0_PCT`):**
   - Already encoded in `src/lib/contracts.ts` (`PricingTier`).
   - Licensed exporters inviting existing international roasters pay `0%` matchmaking commission on linked orders while keeping EUDR polygon updates, cupping archives, and NBE `50/50` + `FXD/04/2026` hedge logs in one audit trail.
   - This directly counters off-platform leakage (Stage 1 model showed Year-1-only leakage drops LTV:CAC from `6.2x` to `2.1x`).
2. **Addis Cafe Reorder Streak Credit:**
   - Propose rewarding `[needs finance sign-off: 4]` consecutive verified on-time reorders via `reorder_schedules` with a fixed ETB credit (`[needs margin sign-off: 500 ETB]` toward the next SaaS invoice or waived local delivery batch fee).
   - Credit posts **only after** `verified_paid` settlement clears. Cancelled or refunded orders reset the streak.
3. **Attribution without PII:**
   - Capture optional `?ref=<orgSlug>` server-side into organization onboarding metadata/audit logs during `/register`. Do not send raw referral emails or contact strings to PostHog.

---

## 5. Reorder Outbox Integration Contract

`src/app/api/cron/reorders/route.ts` already enqueues `topic: 'reorder.remind'` into `outbox_events` with `dedupeKey = reorder:${s.id}:${dayKey}`.

`drainOutboxBatch` (`src/lib/events/outbox.ts`) now calls `buildAllReorderMessages` for `topic: 'reorder.remind'` (with an optional `reorderDispatcher` hook for live provider adapters):
1. Query `coffeeLots` (`slug`, `title`, `stockRoastedKg`, `roastedEtbPerKgMinor`) and buyer `organizations` (`legalName`) for `payload.lotId` and the schedule's `buyerOrgId`.
2. Call `buildAllReorderMessages` (or the matching channel builder) from `src/lib/gtm/reorder-templates.ts`.
3. Enforce channel invariants before provider dispatch:
   - **SMS:** Builder strictly guarantees `length <= 160`, deep link `/checkout?lot=<slug>&lane=A_LOCAL_ETB`, honest stock count, and `STOP to opt out.`
   - **Telegram / Email:** Plain text, zero emojis, CRLF-sanitized headers, honest `0 kg` out-of-stock state, and explicit server-verified pricing note.
4. On inbound `STOP` reply from SMS/Telegram/Email, set `reorder_schedules.active = false` and write an `auditLogs` row before sending any further reminders.

---

## 6. Launch War-Room Plan (Weeks 1–4)

| Week | Focus | Actions & Binary Exit Check |
| :--- | :--- | :--- |
| **Week 1** | Supply & Compliance Readiness | Onboard `3–5` Directive 1106/2025-licensed exporters (at least `1` verified `>=2ha` farmer-exporter). Replace seed fixtures with real lab certificates, Q-grader IDs, WGS84 plots, and origin photos. Keep `ENABLE_STRIPE_USD=false` until Q1 legal opinion clears. |
| **Week 2** | Addis Local Wedge | Field and Telegram onboarding for first `15–20` Addis specialty cafes (scaling toward `35`). Seed `reorder_schedules` with real burn-rate cadence (`7–30d`). Reconcile every Chapa/Telebirr/bank order daily (`0` unverified mismatches). |
| **Week 3** | SEO & Global Micro-Roaster Outbound | Verify production domain in Search Console, submit `/sitemap.xml`, pass Rich Results Test. Contact first `40` English-first US/EU/UK/GCC/JP/KR micro-roasters (`5–50` bags/yr) individually with direct `/lots/[slug]` + `/compliance` passport links. |
| **Week 4** | Telemetry Review & Stage 1 Feedback | Inspect PostHog funnels, reorder response/opt-out rate, rail fee mix, and top Mom-Test friction points. Feed concrete evidence back into Stage 1 roadmap (Amharic `Noto Sans Ethiopic` toggle priority, Telebirr direct API SLA vs. Chapa pass-through, sample-to-bag conversion). |

### Churn & Retention Triggers
| Signal | Automated / Ops Trigger | Channel |
| :--- | :--- | :--- |
| Cafe passes `nextDueAt + 5d` without order | Send honest stock-aware reminder via `reorder-templates.ts`. Flag account rep at `+10d` | Telegram / SMS -> human call |
| Inbound `STOP` reply | Immediately deactivate `reorder_schedules.active = false` + log `auditLogs` | Automated |
| `sample_paid` with no `B2_GREEN_LOT` checkout after 14d post-delivery | Send cupping sheet PDF + EUDR JSON link + Wire/CAD NBE `50/50` settlement FAQ | Email |
| `exporter_licenses.expiresAt < 30d` | Alert exporter + ops to renew Directive 1106/2025 cert before automatic `422` publish block | Email + ops alert |
| `wire_proof_uploaded` stuck in `awaiting_bank_confirm > 48h` | Page ops reconciliation queue so buyer does not fall back to WhatsApp | Internal ops alert |

---

## 7. Copy Hygiene & Unresolved Evidence Notes
- Public copy follows `slopmonster` checks: zero banned promotional buzzwords, zero invented testimonials, zero unverified conversion rates.
- Unresolved placeholders requiring human/live inputs before public claims: `[needs live data]` (all conversion/retention baselines), `[needs production domain]` (`NEXT_PUBLIC_APP_URL`), `[needs finance sign-off]` (streak credit threshold/amount), Q1 legal opinion before `ENABLE_STRIPE_USD=true`, and licensed partner documents/photography replacing seed fixtures.
