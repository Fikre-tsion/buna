# KaffaFlow — Code Health, Dead-Code & Test-Pyramid Audit (Wave 2C)

- **Mode:** Read-only audit (zero app source files modified).
- **Scope:** `src/` (85 files), `tests/` (6 files), config files (5 files), `package.json`, `drizzle/0000_init_kaffaflow.sql`, `AGENTS.md`, `specs/PRD-RFC.md`.
- **Method:** TypeScript Compiler API AST graph (`@/` alias + relative + barrel + dynamic import resolution), `tsc --noEmit --noUnusedLocals --noUnusedParameters`, `eslint .`, `vitest run`, and manual architectural review.

> **Tool Caveat Verified:** `.council/repo-graph.json` (`nodeCount: 97, edgeCount: 24`) reported 82 files with `importedBy: []` (**34** non-app/non-root-config files: 28 `src/` modules + 6 `tests/` files; ~29 excluding `tests/`/`seed.ts`) **solely because `repo_graph.py` does not resolve Next.js `@/` path aliases**. Our AST pass resolved every `@/` import with `0` unresolved imports and confirmed **0 truly dead source files**.

---

## 1. Dead-Code, Unused-Export, Dependency & Hygiene Audit

### A. Dead-Code Candidates Table

| Category | Item / Symbol | Location | Status | Notes / Evidence |
| :--- | :--- | :--- | :--- | :--- |
| Dead files | *(none)* | `src/**` (85 files) | **0 Certain** | All non-entrypoint `src/` files have ≥1 real importer (`tests`-only count = `0`). `src/db/seed.ts` is referenced by `package.json` `db:seed` and `catalog.ts`. |
| Unused imports / locals / params | *(none)* | `src/**`, `tests/**` | **0 Certain** | `tsc --noEmit --noUnusedLocals --noUnusedParameters` exited `0` (`_`-prefixed intentional ignores in `bank-wire.ts:49`, `telebirr.ts:183`, `http.ts:154`). |
| Unused export (0 external & 0 local refs) | `LotStatus` | [contracts.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/contracts.ts#L22) | **Certain** | Type alias never imported or referenced locally (`schema.ts` uses `lotStatusEnum`). |
| Unused export (0 external & 0 local refs) | `ApiErrorEnvelope` | [contracts.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/contracts.ts#L138) | **Certain** | Interface never imported or referenced locally (`jsonError` constructs inline object). |
| Unused export (0 external & 0 local refs) | `assertMonotonicTransition` | [webhook-processor.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/webhook-processor.ts#L35) | **Certain** | Exported helper never imported or called anywhere; callers use `canTransitionOrder`. |
| Unused export (0 external & 0 local refs) | `parseMinorString` | [format.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/format.ts#L5) | **Certain** | Exported helper never imported or called anywhere in `src/` or `tests/`. |
| Unused option property | `options.skipS2SForStripe` | [webhook-processor.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/webhook-processor.ts#L68) | **Certain** | Declared on `processWebhookEvent` options type; never read in function body. |
| Over-exported (used locally only, 0 external importers) | 48 symbols across `guards.ts`, `session.ts`, `contracts.ts`, `errors.ts`, `eudr-validator.ts`, `ledger.ts`, `license-gate.ts`, `pricing.ts`, `webhook-processor.ts`, `outbox.ts`, `format.ts`, `chapa.ts`, `stripe.ts`, `telebirr.ts`, `http.ts`, `ratelimit.ts`, `redact.ts` | See §1B | **Verify Dynamic Ref / API Surface** | All 48 are referenced inside their own defining module. Removing `export` tightens encapsulation; keep constants/types intentionally exported if meant for Wave 2D tests (e.g. `CORPORATE_MIN_CAPITAL_ETB_MINOR`, `ringHasSelfIntersection`, `estimatePolygonAreaHectaresX100`, `FX_MAX_AGE_MS`). |
| `package.json` dependency | `react-dom` | [package.json](file:///c:/Users/hp/Desktop/Buna/package.json#L22) | **Verify Dynamic Ref (Keep)** | Flagged by static import scan, but required peer/runtime dependency for Next.js 15 / React 19 DOM rendering. |
| `package.json` devDependencies | `@tailwindcss/postcss`, `@types/*`, `eslint`, `eslint-config-next`, `tailwindcss`, `tsx`, `typescript` | [package.json](file:///c:/Users/hp/Desktop/Buna/package.json#L25-L39) | **Verify Dynamic Ref (Keep)** | CLI / type-def / PostCSS / ESLint-config packages invoked via npm scripts & toolchains, not ES imports. |
| Missing `package.json` dependency | `@playwright/test` | [package.json](file:///c:/Users/hp/Desktop/Buna/package.json#L12) | **Broken Script** | `"test:e2e": "playwright test"` exists, but `@playwright/test` is absent from `node_modules` and `package.json`, and `playwright.config.ts` does not exist. |
| Stale `TODO`/`FIXME`/`HACK`/`XXX` | *(none)* | `src/**`, `tests/**` | **0 Found** | Clean (note: `[needs ...]` placeholders remain appropriately for real partner bank details/SWIFT in `bank-wire.ts:41-42`, matching repo convention). |
| ESLint config gap | `next-env.d.ts:3` | [eslint.config.mjs](file:///c:/Users/hp/Desktop/Buna/eslint.config.mjs#L12) | **Broken Check** | `npm.cmd run lint` exits `1` on auto-generated `next-env.d.ts` (`@typescript-eslint/triple-slash-reference`). Add `next-env.d.ts` to `ignores`. |
| Dead/broken redirect target | `returnUrl: ${appOrigin}/orders/${order.id}` | [payments/route.ts](file:///c:/Users/hp/Desktop/Buna/src/app/api/orders/[id]/payments/route.ts#L114) | **Certain Bug** | No `src/app/orders/[id]/page.tsx` exists (only `src/app/orders/page.tsx`). PSP return redirects will 404. |

### B. Notable Over-Exported Symbols (Local-Only, Safe to Narrow)
- [format.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/format.ts): `ceilDivBigInt` (duplicate — delete, §4), `mulDivBpsHalfUp` (duplicate — delete, §4), `parseMinorString` (unused).
- [contracts.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/contracts.ts): `LotStatus`, `ApiErrorEnvelope` (unused), `MinorUnitString` (local-only).
- [session.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/auth/session.ts): `SESSION_COOKIE_NAME`, `SESSION_TTL_SEC`, `SessionClaims` (local-only).
- [guards.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/auth/guards.ts): `AuthenticatedContext` (local-only).
- [webhook-processor.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/webhook-processor.ts): `ALLOWED_ORDER_TRANSITIONS`, `WebhookProcessOutcome` (local-only), `assertMonotonicTransition` (zero refs).
- [pricing.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/pricing.ts): `BPS_DENOM`, `FX_MAX_AGE_MS`, `FX_MAX_DRIFT_BPS`, `DEFAULT_TELEBIRR_FEE_BPS`, `STRIPE_US_FEE_BPS`, `STRIPE_INTL_FEE_BPS`, `STRIPE_FIXED_FEE_MINOR`, `TX_TIER_PLATFORM_BPS`, `GLOBAL_STD_PLATFORM_BPS`, `GREEN_LOT_5BAG_PLATFORM_BPS`, `GREEN_LOT_15BAG_PLATFORM_BPS`, `ceilDiv`, `GrossUpResult`, `FxQuoteSnapshot`, `ComputeOrderTotalsInput`, `ComputedOrderTotals` — **keep** the fee-BPS constants exported so `CheckoutWorkspace.tsx`, `lots/[slug]/page.tsx`, and `seed.ts` stop hardcoding magic numbers (§4)!

---

## 2. Deletion Test: Shallow Wrapper vs. Healthy Deep Modules

| Module | Lines | Importers | Verdict | Rationale (Deletion Test) |
| :--- | ---: | ---: | :--- | :--- |
| [pricing.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/pricing.ts) | 250 | 3 | **Deep / Healthy** | Pure BigInt math, true gross-up, FX TTL + 1% drift guard, 3-lane fee schedule, zero Node imports (client-safe). Consolidate `format.ts` & `CheckoutWorkspace.tsx` onto this module. |
| [eudr-validator.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/eudr-validator.ts) | 447 | 4 | **Deep / Healthy** | RFC 7946 validation, DoS caps (`256KB`, nesting, `5k` vertices), segment self-intersection, equirectangular area, Ethiopia bbox check, canonical SHA-256 digest. |
| [license-gate.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/license-gate.ts) | 98 | 2+ | **Deep / Healthy** | Focused Directive `1106/2025` rules (`15M ETB`, lab, Q-grader, `>=2ha` exemption). Clean typed failure codes. |
| [ledger.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/ledger.ts) | 260 | 4 | **Deep / Healthy** | Enforces XOR positivity, per-currency balance, rounding-variance leg, and non-custodial separation of `WIRE_NBE_MEMO` from `platform_fee_revenue_usd`. |
| [webhook-processor.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/webhook-processor.ts) | 400 | 5 | **Deep / Healthy** | Signature → external S2S (outside TX!) → idempotency claim → amount/currency quarantine → monotonic guard → balanced ledger + audit + outbox. Minor trim: remove unused `skipS2SForStripe` and `assertMonotonicTransition`. |
| `src/lib/auth/*` (`guards.ts`, `password.ts`, `session.ts`) | 102 / 71 / 123 | high | **Deep / Healthy** | Scrypt (`N=16384`), timing-safe HMAC cookies with `token_version` & `disabled_at` DB check, explicit `allowNotFoundMask` org-scope guards. |
| `src/lib/payments/*` (`adapter.ts`, `chapa.ts`, `telebirr.ts`, `stripe.ts`, `bank-wire.ts`) | 104 / 235 / 303 / 272 / 69 | 3–6 | **Deep / Healthy** | Clean `PaymentRailAdapter` boundary hiding HMAC/RSA-SHA256/Stripe-tolerance/S2S retry/lane-gates. Deleting any adapter concentrates provider logic into routes. |
| [registry.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/payments/registry.ts) | 20 | 1 | **Shallow (Borderline Keep)** | Pure 4-case `switch` factory used **only** by `orders/[id]/payments/route.ts` (webhook routes import concrete adapters directly). Deleting it saves 1 file without moving complexity unless additional callers appear. |
| [cron.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/security/cron.ts) | 26 | 2 | **Keep (Security Seam)** | Small but load-bearing timing-safe `CRON_SECRET` fail-closed boundary shared by both cron routes. |
| [csv.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/csv.ts) | 27 | 3 | **Keep (Security Seam)** | Formula-injection escaping (`SEC-09`) shared by `invoice`, `eudr`, and integration tests. |
| [errors.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/errors.ts) | 45 | 38 | **Keep (Core Contract)** | Canonical `ErrorCode` union + `AppError` consumed by 38 files. |
| [TibebDivider.tsx](file:///c:/Users/hp/Desktop/Buna/src/components/ui/TibebDivider.tsx) | 43 | 3 | **Keep (UI Primitive)** | Reused across 3 pages; keeps SVG motif single-sourced. |
| [CheckoutWorkspace.tsx](file:///c:/Users/hp/Desktop/Buna/src/components/checkout/CheckoutWorkspace.tsx) | 931 | 1 | **Too Large / Mixed Concerns** | Largest client component; combines lane selection, duplicated pricing math, idempotency storage, form validation, API orchestration, and confirmation view. Extract pricing to `pricing.ts` and split lane summary / confirmation subcomponents to protect the `<=120KB` gzip checkout budget & testability. |
| [OrdersWorkspace.tsx](file:///c:/Users/hp/Desktop/Buna/src/components/orders/OrdersWorkspace.tsx) | 646 | 1 | **Large / Candidate Split** | Bundles orders table, wire-proof metadata form, ops wire-verify controls, and reorder CRUD into one client component. |

---

## 3. Test-Pyramid Coverage Gap Audit

Current suite: **6 files, 27 tests (`vitest run`, 8.50s, exit `0`)** — 4 unit files (17 tests) + 2 integration files (10 tests) + **0** UI/component tests + **0** E2E tests (`@playwright/test` not installed).

### A. `specs/PRD-RFC.md` §5 Edge-Case Matrix (9 Rows)

| # | Edge-Case Row | Current Coverage | Layer | Gap / Missing Assertions |
| :- | :--- | :--- | :--- | :--- |
| 1 | **Duplicate / reordered webhook** (10× replay) | **Partial** (`payments-webhooks.test.ts`: Chapa 10× replay + late `charge.failed` regression) | Integration (service) | Missing **Stripe** & **Telebirr** 10× replays, concurrent `Promise.all` replay race test, and HTTP route-level tests for `/api/webhooks/{chapa,telebirr,stripe}`. |
| 2 | **Tampered webhook / mismatch** (HMAC, amount/currency) | **Partial** (forged Chapa HMAC `401`, expired Stripe ts `>300s`, S2S Chapa amount mismatch quarantine) | Integration (service) | Missing forged **Telebirr** RSA sig, forged **Stripe** HMAC (fresh ts), **currency mismatch** (`USD` vs `ETB`), webhook payload mismatch without S2S, and `/api/webhooks/stripe` `503` when `ENABLE_STRIPE_USD=false`. |
| 3 | **Stale / drifting NBE FX** (`>15min` or `>1%`) | **Unit Only** (`pricing.test.ts`: `16m` expired, `~2%` drift → `409 STALE_FX`) | Unit | Missing API/integration test on `POST /api/orders` (clock-mocked stale quote rejected `409`, fresh quote snapshot persisted). Missing exact boundary (`15m`, `1.00%`). |
| 4 | **Expired 1106/2025 license** | **Unit Only** (`license-gate.test.ts`: expired, missing lab/cert, valid & bad `>=2ha` exempt) | Unit | Missing API/integration test on `POST /api/lots/[id]/publish`. Missing unit cases: `INSUFFICIENT_PAID_CAPITAL`, `DOMESTIC_ROASTER_CANNOT_EXPORT`, `MISSING_Q_GRADER_ID`, `LICENSE_NOT_VERIFIED`. |
| 5 | **Addis 3G mid-checkout drop** (`idempotencyKey` retry) | **Untested** | None | No Playwright 3G offline E2E, no `CheckoutWorkspace` `sessionStorage` key test, and no `POST /api/orders` or `POST /api/orders/[id]/payments` `Idempotency-Key` replay test. |
| 6 | **Cross-tenant IDOR** (`403/404`) | **Partial** (`db-integration.test.ts`: `GET /api/orders/[id]` → `404`; `PATCH /api/licenses/[id]/verify` → `403`) | Integration (route) | Untested across `orders/[id]/invoice`, `orders/[id]/payments`, `orders/[id]/wire-proof`, `orders` list, draft `lots/[id]`, draft `lots/[id]/eudr`, `cupping-reports`, `publish`, `reorders/[id]`, `licenses`, `subscriptions`. |
| 7 | **Off-platform leakage** (`0%` pre-existing link) | **Untested** | None | `isPreexistingLink` / `PREEXISTING_0_PCT` has **0** unit or API tests. Note: `POST /api/orders/route.ts` does not pass `isPreexistingLink` into `computeOrderTotals`. |
| 8 | **Invalid EUDR polygon** (`422`) | **Unit Only** (`eudr-validator.test.ts`: 3 seeds, unclosed, WGS84, bowtie, `256KB`, `5k` vertices, bbox warn, SHA-256) | Unit | Missing API/integration test on `GET/PUT /api/lots/[id]/eudr` (missing passport `422`, unattested `422`, CSV export). Missing unit cases: `MISSING_ATTESTATION`, `ZERO_AREA_POLYGON`, non-Polygon geometry, excessive nesting, `assertValidEudrPolygon`. |
| 9 | **Unverified bank wire slip** (`awaiting_bank_confirm`) | **Untested** | None | Zero tests for `POST /api/orders/[id]/wire-proof` or `POST /api/orders/[id]/wire-verify` (approve NBE 50/50 ledger write, reject flow, non-OPS `403`, premature fulfillment lock). |

### B. API Route Coverage (30 Actual `route.ts` Files)
> Note: `specs/PRD-RFC.md` / `backend-architecture.md` §6 groups related routes into **24 table rows**; the actual codebase contains **30** `route.ts` files. **5** are imported by tests (partial branches only); **25** have **0** direct route tests.

| Route (`src/app/api/.../route.ts`) | Tested Directly? | Gap Summary |
| :--- | :--- | :--- |
| `orders/[id]` (`GET`) | **Partial** | IDOR `404` only; happy path (`200`), seller access, invalid UUID untested. |
| `cron/reorders` (`POST`) | **Yes (Good)** | `401` missing/bad secret + due enqueue + same-day dedupe tested. Missing `reorder_sent` posthog assertion. |
| `auth/logout` (`POST`) | **Yes (Good)** | Revokes `token_version` & invalidates cookie. |
| `auth/me` (`GET`) | **Partial** | `401` post-logout only; `200` valid session & `disabledAt` check untested. |
| `licenses/[id]/verify` (`PATCH`) | **Partial** | Non-OPS `403` only; OPS verify/exemption approval & audit log untested. |
| `auth/login`, `auth/register` | **No** | Untested (`scrypt` helper tested in isolation, not HTTP cookie/CSRF/rate-limit/409 duplicate email). |
| `orders` (`GET`, `POST`) | **No** | **Critical gap**: untested server recompute, `Idempotency-Key` replay, `STALE_FX` `409`, `B2_GREEN_LOT` non-wire `422`, org-scoped list. |
| `orders/[id]/payments` (`POST`) | **No** | **Critical gap**: untested adapter dispatch, `ENABLE_STRIPE_USD`, `B2_GREEN_LOT` block, idempotency, state transition. |
| `orders/[id]/wire-proof` (`POST`) | **No** | **Critical gap**: metadata-only validation, `awaiting_bank_confirm` lock, IDOR. |
| `orders/[id]/wire-verify` (`POST`) | **No** | **Critical gap**: OPS approve/reject, NBE 50/50 split, `WIRE_NBE_MEMO` + `PLATFORM_FEE` AR journals. |
| `orders/[id]/invoice` (`GET`) | **No** | Untested JSON/CSV export, NBE summary, IDOR `404`. |
| `reorders` (`GET`, `POST`), `reorders/[id]` (`PATCH`, `DELETE`) | **No** | Untested CRUD, org scoping, validation bounds (`cadenceDays 7..180`). |
| `cron/reconcile` (`POST`) | **No** | Untested `CRON_SECRET` gate, stuck intent scan, `drainOutboxBatch` retry/DLQ backoff. |
| `events` (`POST`) | **No** | Untested allowlist rejection (`422`), PII sanitization, rate limit, `202` outbox enqueue. |
| `webhooks/chapa`, `webhooks/stripe`, `webhooks/telebirr` | **No (service only)** | Untested raw-body route wrappers, `409` quarantine response shape, rate limits, Stripe `503` flag gate. |
| `lots`, `lots/[id]`, `lots/[id]/publish`, `lots/[id]/eudr`, `lots/[id]/cupping-reports` | **No** | Untested route-level compliance gates (`422`), draft visibility IDOR, CSV/JSON EUDR export, `eudr_generated` outbox event. |
| `licenses`, `subscriptions`, `origins`, `origins/[region]`, `fx-quotes/current`, `health` | **No** | Untested RBAC, tier switching (`ADD_SAAS_0_PCT` ↔ `ADD_TX_3_5_PCT`), read envelopes, DB/flag health response. |

### C. UI Client Components (`0` Tests)
All 12 components under `src/components/**` have **0** unit/component/E2E tests — highest risk: `CheckoutWorkspace.tsx` (pricing preview divergence, idempotency persistence, Stripe pause UX), `OrdersWorkspace.tsx` (wire-proof submission & ops verify), `AuthForm.tsx`, `CatalogExplorer.tsx`, `DataSaverProvider.tsx` (Addis Data-Saver toggle & `prefers-reduced-motion`).

---

## 4. Duplicate Logic & Drift Risks (Deepening Proposals)

### 1. **High Severity — Schema / Migration Drift (`bootstrap.ts` vs `0000_init_kaffaflow.sql`)**
- **Before:** 3 separate DDL artifacts — [schema.ts](file:///c:/Users/hp/Desktop/Buna/src/db/schema.ts) (`744 lines`), hand-written [bootstrap.ts](file:///c:/Users/hp/Desktop/Buna/src/db/bootstrap.ts) (`520 lines`, `18` tables, `34` indexes, **`CREATE TRIGGER` = True**), and generated [0000_init_kaffaflow.sql](file:///c:/Users/hp/Desktop/Buna/drizzle/0000_init_kaffaflow.sql) (`435 lines`, `18` tables, `34` indexes, **`CREATE TRIGGER` = False**).
- **Risk:** Production Postgres running `drizzle/0000_init_kaffaflow.sql` without `AUTO_BOOTSTRAP_DB=true` will **silently lack** the append-only triggers on `ledger_entries`/`audit_logs` and the `DEFERRABLE INITIALLY DEFERRED` balance constraint trigger!
- **After:** Move the PL/pgSQL triggers into a tracked Drizzle custom SQL migration (`drizzle/0001_ledger_audit_triggers.sql`) and have `client.ts` run Drizzle's migrator for both PGlite and `pg`, deleting hand-maintained table DDL duplication in `bootstrap.ts`.

### 2. **High Severity — 3-Way Pricing Duplication & Client/Server Divergence**
- **Before:**
  1. [pricing.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/domain/pricing.ts) — authoritative BigInt math (`ceilDiv`, `mulDivBpsHalfUp`, `grossUpPspFee`, `computeOrderTotals`, exported BPS constants). Zero Node imports (100% browser-safe).
  2. [format.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/format.ts#L73-L97) — duplicates `ceilDivBigInt` (drops `numerator < 0n` guard), `mulDivBpsHalfUp` (drops `denom <= 0n` guard), and `previewChapaSplit` (conflates `surchargeMinor` `576.93` with `pspFeeMinor` `576.92`).
  3. [CheckoutWorkspace.tsx](file:///c:/Users/hp/Desktop/Buna/src/components/checkout/CheckoutWorkspace.tsx#L163-L269) — re-implements `computeOrderTotals` inline and **diverges** from server: Telebirr buyer-pays uses additive `subtotal + estFeeMinor` instead of `grossUpPspFee`, and Chapa `ADD_TX_3_5_PCT` reports `merchantNetMinor: split.merchantNetMinor` without subtracting `platformFeeMinor`. Also [lots/[slug]/page.tsx](file:///c:/Users/hp/Desktop/Buna/src/app/lots/[slug]/page.tsx#L44-L46) and [seed.ts](file:///c:/Users/hp/Desktop/Buna/src/db/seed.ts#L794-L801) hardcode BPS literals (`350n`, `450n`, `500n`, `290n`).
- **After:** Delete `ceilDivBigInt`, `mulDivBpsHalfUp`, and `previewChapaSplit` from `format.ts`. Import `computeOrderTotals` / `grossUpPspFee` / BPS constants directly from `@/lib/domain/pricing` in `CheckoutWorkspace.tsx`, `lots/[slug]/page.tsx`, and `seed.ts`.

### 3. **Medium — `UUID_REGEX` Duplicated in 11 Route Files & Org-Scope Boilerplate**
- **Before:** Identical `const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;` copy-pasted across 11 files (`licenses/[id]/verify`, `lots/[id]`, `lots/[id]/cupping-reports`, `lots/[id]/eudr`, `lots/[id]/publish`, `orders/[id]`, `orders/[id]/invoice`, `orders/[id]/payments`, `orders/[id]/wire-proof`, `orders/[id]/wire-verify`, `reorders/[id]`).
- **After:** Export `assertUuidParam(id, resourceName)` (and `getPlatformOrgId(tx)` replacing the duplicate lookup in `wire-verify/route.ts:93` & `webhook-processor.ts:55`) from a shared helper (`src/lib/security/http.ts` or `src/lib/db/helpers.ts`).

### 4. **Medium — 3-Way Webhook Route Boilerplate**
- **Before:** `webhooks/chapa/route.ts` (51 lines), `webhooks/stripe/route.ts` (47 lines), and `webhooks/telebirr/route.ts` (43 lines) duplicate rate-limiting, raw-body reading, `processWebhookEvent`, and `quarantined`/`illegal_regression` `409` JSON mapping.
- **After:** Extract `handleWebhookPost(req, adapter, route)` into `src/lib/domain/webhook-processor.ts` (or `src/lib/payments/http.ts`), shrinking each route file to ~10 lines and unifying `409` error envelopes.

### 5. **Low — Duplicate `PublicLotSummary` Mapping & Upstash Fetch Bypass**
- [catalog.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/queries/catalog.ts#L106-L245) duplicates ~45 lines mapping joined DB rows to `PublicLotSummary` between `listPublishedLots` and `getLotBySlug` → extract `mapRowToPublicLotSummary(row, cup)`.
- [ratelimit.ts](file:///c:/Users/hp/Desktop/Buna/src/lib/security/ratelimit.ts#L46-L58) bypasses `safeOutboundFetch` (uses raw `fetch` with 2s timeout + `redirect: 'error'`, which is safe, though inconsistent with `ALLOWLISTED_OUTBOUND_HOSTS`).

---

## 5. Document Budgets & Verification Outputs

### Document Limits
- **`AGENTS.md`:** **18 non-trailing lines** (19 split w/ trailing newline) — **PASS** (`<= 100 lines`).
- **`specs/PRD-RFC.md`:** **1,338 whitespace tokens** (`1,399` regex words) — **PASS** (`<= 1,500 words`).

### Verification Signals Executed
| Check | Command | Exit | Result |
| :--- | :--- | ---: | :--- |
| Typecheck | `npm.cmd run typecheck` | `0` | Pass (0 errors) |
| Unused locals/params/imports | `npx.cmd tsc --noEmit --noUnusedLocals --noUnusedParameters` | `0` | Pass (0 unused locals/imports/params) |
| Lint | `npm.cmd run lint` | `1` | **Fail**: 1 error in generated `next-env.d.ts:3` (`@typescript-eslint/triple-slash-reference`); **0 errors / 0 warnings** inside `src/` and `tests/`. |
| Tests | `npm.cmd test` | `0` | Pass: **6 test files, 27 tests passed** (8.50s). |
| E2E | `npm.cmd run test:e2e` | *not run* | Unverified — `@playwright/test` and `playwright.config.ts` not present. |
| Production build | `npm.cmd run build` | *not run* | Skipped (read-only audit; avoids mutating `.next/` while parallel Wave 2C agents run). |
