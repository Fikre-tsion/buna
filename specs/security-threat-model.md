# Security Threat Model & Invariants: KaffaFlow
<!-- threat-model-format: 1 -->

- **Status:** ACTIVE — Stage 2 Wave 2A Design Baseline (Pre-Code; enforced & verified in Wave 2C)
- **Owner:** `red-team-security` / Founder
- **Sources:** [PRD-RFC.md](file:///c:/Users/hp/Desktop/Buna/specs/PRD-RFC.md), [stage1-strategy.md](file:///c:/Users/hp/Desktop/Buna/specs/stage1-strategy.md), [board-decisions.md](file:///c:/Users/hp/Desktop/Buna/specs/board-decisions.md), [AGENTS.md](file:///c:/Users/hp/Desktop/Buna/AGENTS.md)
- **Scope Note:** All `Enforced (planned)` file symbols are target Wave 2B contracts; Wave 2C MUST replace them with verified code paths and test results.

## 1. System, Principals & Assets

**System:** KaffaFlow is a multi-tenant B2B Ethiopian specialty coffee platform (Next.js App Router, strict TypeScript, PostgreSQL + Drizzle ORM, Upstash Redis, Vercel serverless/cron). Non-custodial 3-lane settlement: Lane A (`ETB` Telebirr adapter / Chapa sandbox with fee-pass-through / bank transfer), Lane B1 (`USD` Stripe behind `ENABLE_STRIPE_USD=false` strictly for sample boxes & EUDR dossiers), Lane B2 (`USD` Wire/CAD/LC workflow tracking only). Tests, seed scripts, and `.council/` artifacts do not ship.

**Principals (least to most trusted):**
- **P1 Unauthenticated Internet / Addis 3G Client:** Controls HTTP headers, URL/query/body, JSON/GeoJSON payloads, cookie values, `idempotencyKey`, and return-URL params. Trusted for: public catalog reads only.
- **P2 Authenticated Buyer (`buyer_cafe` / `buyer_roaster`):** Controls session cookie, cart/lot IDs, checkout lane selector, reorder cadence, and Lane B2 wire-reference metadata. Trusted for: own `orgId` reads and creating own orders.
- **P3 Authenticated Supplier / Lab (`exporter_admin` / `q_grader`):** Controls own `CoffeeLot`, `ExporterLicense`, `CuppingReport`, `EudrPassport` GeoJSON, and org staff invites. Trusted for: own `orgId` catalog & compliance drafts (cannot self-verify expired licenses or confirm bank wires).
- **P4 External Payment Providers (Chapa, Telebirr, Stripe):** Deliver webhook POSTs and S2S verify responses. Trusted only **after** raw-body signature verification (+ S2S verify for Chapa/Telebirr) and amount/currency equality.
- **P5 Internal Cron / Ops (`ops_admin` / Scheduler):** Cron authenticates via `CRON_SECRET`; `ops_admin` performs manual bank-credit sign-off, license verification, and quarantine resolution. All actions emit immutable `AuditLog` entries.

**Assets:**
- **A1 Ledger & Settlement Integrity:** Immutable double-entry `LedgerEntry` (`bigint` minor units), order states, NBE `50/50` FX retention logs, non-custodial fee accounting.
- **A2 Regulatory Standing:** Directive `1106/2025` lab/license validity, NBE `FXD/01/2024`–`04/2026` repatriation compliance (blocking unauthorized offshore green-lot card charges), EUDR WGS84 plot attestation.
- **A3 Multi-Tenant B2B Confidentiality:** Competitor FOB prices, cafe reorder telemetry, cupping reports, supplier KYC/license records, phone numbers, bank-transfer references.
- **A4 Credentials & Signing Keys:** `SESSION_SECRET`, `CRON_SECRET`, Stripe/Chapa/Telebirr API & HMAC/RSA secrets, DB/Redis credentials (all `<REDACTED>`).
- **A5 Availability & Low-Bandwidth SLA:** Addis 3G checkout reliability (`<=120KB` gzip JS), webhook ingest durability (`99.95%`), bounded CPU/memory on GeoJSON & dossier exports.

**Deployment Facts (assumed until Wave 2D confirms):** Internet-exposed Vercel deployment behind TLS 1.3; multi-tenant shared Postgres with application-layer `orgId` isolation (RLS optional defense-in-depth); Upstash Redis shared across serverless instances; `ENABLE_STRIPE_USD=false` by default in all environments until legal opinion clears Q1.

---

## 2. Trust Boundaries Diagram

```mermaid
flowchart LR
  subgraph TB1["TB1: Untrusted Client"]
    C["Browser / Addis 3G Client (Public, Buyer, Exporter)"]
  end

  subgraph TB2["TB2: Next.js Edge and App Router API"]
    MW["CSP, Headers, CSRF Origin, Rate Limit"]
    API["AuthN/RBAC, Zod .strict(), Policy Gates"]
    WH["Webhook Ingest (Raw Body HMAC + S2S)"]
    CR["Cron Routes (CRON_SECRET Bearer)"]
  end

  subgraph TB3["TB3: Primary Data Plane"]
    PG[("PostgreSQL + Drizzle (bigint, orgId, UNIQUE, AuditLog)")]
    RD[("Upstash Redis (Rate Limits, <=15m FX Cache)")]
  end

  subgraph TB4["TB4: External PSPs and Private Storage"]
    CH["Chapa Sandbox / API (ETB)"]
    TL["Telebirr Adapter (ETB)"]
    ST["Stripe Hosted (USD, Flag-Gated)"]
    BP["Private Bank Proof Store (Metadata-First / Magic-Byte)"]
  end

  subgraph TB5["TB5: Telemetry and Messaging"]
    PH["PostHog / OTel Logs (REDACTED, No PII)"]
    NT["Reorder SMS / Telegram / Email Outbox"]
  end

  C -->|"HTTPS TLS 1.3 + Cookie / IdempotencyKey"| MW
  MW --> API
  API -->|"Parameterized SQL + TX"| PG
  API -->|"Rate-Limit + FX Snapshot"| RD
  API -->|"Server-Computed Checkout (Allowlisted Hosts)"| CH
  API -->|"Adapter Call (Allowlisted Hosts)"| TL
  API -->|"Only if ENABLE_STRIPE_USD=true and Lane=B1"| ST
  API -->|"Validated Metadata or Private Opaque Key"| BP
  CH -->|"Signed Webhook"| WH
  TL -->|"Signed Webhook"| WH
  ST -->|"Signed Webhook"| WH
  WH -->|"S2S Verify Before Fulfill"| CH
  WH -->|"S2S Verify Before Fulfill"| TL
  WH -->|"Idempotent TX + Monotonic Guard"| PG
  CR -->|"Timing-Safe Bearer"| PG
  CR -->|"Outbox Jobs"| NT
  API -->|"Redacted Events"| PH
  WH -->|"Mismatch Alerts"| PH
```

**Hard Crossing Rules:**
- **TB1 → TB2:** Zero client trust for prices, currencies, roles, `orgId`, `licenseStatus`, `fxRate`, or payment-success query params.
- **TB4 → TB2:** Webhooks are untrusted `P1` requests until raw-body HMAC/RSA passes (`SEC-02`) and Chapa/Telebirr S2S verify confirms (`SEC-04`).
- **TB2 → TB3:** DB queries must derive `orgId` from session (`SEC-07`); money writes happen inside DB transactions using `bigint` (`SEC-05`).
- **TB2 → TB5:** Outbound payloads scrub credentials, bank refs, KYC paths, and raw PII (`SEC-12`).

---

## 3. STRIDE Threat Matrix (KaffaFlow Domain-Tailored)

| Category | Specific KaffaFlow Threat & Abuse Case | Boundary / Surface | Severity | Mitigating Invariants |
| :--- | :--- | :--- | :--- | :--- |
| **S — Spoofing** | Forged Chapa/Telebirr/Stripe webhook marking unpaid order `paid` (or fake return-URL `?status=success`). | TB4 → TB2 `/api/webhooks/*` | `CRITICAL` | `SEC-02`, `SEC-04` |
| **S — Spoofing** | Session hijacking, credential stuffing, or cross-site forged mutation (CSRF) on cafe reorder/checkout. | TB1 → TB2 `/api/auth/*`, mutations | `HIGH` | `SEC-06`, `SEC-07`, `SEC-11` |
| **S — Spoofing** | Unauthorized caller invokes `/api/cron/reconcile` or `/api/cron/reorders` to spam SMS/Telegram or drain quotes. | TB1 → TB2 `/api/cron/*` | `HIGH` | `SEC-11` |
| **T — Tampering** | Client sends `amountMinor: 100`, `currency: 'ETB'`, `discount: true`, or negative bag qty to buy USD lots cheaply. | TB1 → TB2 `/api/checkout` | `CRITICAL` | `SEC-05`, `SEC-09` |
| **T — Tampering** | Bypassing `ENABLE_STRIPE_USD=false` or routing a `B2_GREEN_LOT` order onto Stripe (NBE `50/50` FX breach + fee collapse). | TB1 → TB2 `/api/checkout` | `CRITICAL` | `SEC-01`, `SEC-05` |
| **T — Tampering** | Stale/manipulated NBE FX snapshot (`>15min` or `>1%` drift) locked onto an order; replayed/out-of-order webhook regresses `paid`→`failed`. | TB2 ↔ TB3 `Order`, `WebhookEvent` | `HIGH` | `SEC-03`, `SEC-05` |
| **T — Tampering** | Exporter uploads forged PDF/SVG/polyglot bank-wire slip (XSS/HTML execution or fake transfer proof) to release green coffee. | TB1 → TB4 Bank Proof, TB2 Ops | `HIGH` | `SEC-10`, `SEC-11` |
| **T — Tampering** | CSV formula injection (`=CMD\|...`), prototype pollution (`__proto__`), or SQL/HTML injection via tasting notes, org names, or GeoJSON properties. | TB1 → TB2 Exports & API | `HIGH` | `SEC-09`, `SEC-11` |
| **R — Repudiation** | Exporter denies publishing a lot with expired Directive `1106/2025` license, or ops disputes who confirmed a Wire/CAD bank credit or altered FX hedge logs. | TB2 → TB3 `AuditLog`, `LedgerEntry` | `HIGH` | `SEC-03`, `SEC-08`, `SEC-10` |
| **R — Repudiation** | Duplicate webhook retry creates double `LedgerEntry` revenue/fee credit without auditable dedupe proof. | TB4 → TB2 → TB3 `WebhookEvent` | `HIGH` | `SEC-03` |
| **I — Information Disclosure** | Cross-tenant IDOR: Org A reads Org B's orders, FOB prices, reorder cadence, KYC/license docs, or EUDR dossiers via guessed IDs/cursors. | TB1 → TB2 → TB3 API & Exports | `CRITICAL` | `SEC-07`, `SEC-09` |
| **I — Information Disclosure** | `STRIPE_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`, `CRON_SECRET`, phone numbers, bank refs, or stack traces leak via `NEXT_PUBLIC_*`, logs, PostHog, or API errors. | TB2 → TB1 / TB5 | `HIGH` | `SEC-12` |
| **I — Information Disclosure** | Unconsented GPS polygon vertices or EXIF GPS from wire-slip photos exposed publicly or in unauthenticated object URLs. | TB1 → TB4 Storage & ISR SEO pages | `MEDIUM` | `SEC-10`, `SEC-12` |
| **I — Information Disclosure** | Login/signup timing or error variance enumerates registered Addis cafes or exporters. | TB1 → TB2 `/api/auth/*` | `MEDIUM` | `SEC-06` |
| **D — Denial of Service** | Oversized/deeply nested/self-intersecting EUDR GeoJSON polygon or ReDoS payload stalls Node event loop during validation/dossier export. | TB1 → TB2 EUDR API | `HIGH` | `SEC-09`, `SEC-11` |
| **D — Denial of Service** | Webhook retry storm, auth brute-force, or dossier-export flood exhausts DB pool or SMS/Telegram quota (serverless in-memory limiter bypass). | TB1 / TB4 → TB2 → TB3 | `HIGH` | `SEC-03`, `SEC-11` |
| **E — Elevation of Privilege** | Buyer/exporter self-assigns `role: 'ops_admin'`, mutates `orgId`, marks own `ExporterLicense` verified/`>=2ha` exempt, or triggers `bank_confirmed` transition. | TB1 → TB2 API & RBAC | `CRITICAL` | `SEC-07`, `SEC-08`, `SEC-10` |
| **E — Elevation of Privilege** | Compromised/unverified supplier bypasses Directive `1106/2025` lab gate via alternate API route or draft→publish race, or exports invalid EU dossier. | TB1 → TB2 Lot/Dossier API | `HIGH` | `SEC-08`, `SEC-09` |
| **E — Elevation of Privilege** | Malicious URL in webhook/avatar/callback or headless PDF template triggers SSRF to cloud metadata (`169.254.169.254`) or local `file://`. | TB2 → TB4 / Outbound Fetch | `HIGH` | `SEC-09`, `SEC-12` |

---

## 4. Release-Blocking Security Invariants (`SEC-01`–`SEC-12`)

Every invariant below is a **release gate**. Any unmitigated violation in Wave 2C triggers **`BLOCK RELEASE`**.

| ID | Invariant (Testable Requirement) | Enforcement Target (Planned) | Failure Response |
| :--- | :--- | :--- | :--- |
| **`SEC-01`** | **Stripe USD Fail-Closed Gate & `B2_GREEN_LOT` Hard Block:** Server reads `process.env.ENABLE_STRIPE_USD === 'true'` (exact string; unset/anything else = `false`, never client-controlled). Reject Stripe intent creation when flag is `false` (`403`/`503`). **Unconditionally** reject Stripe for `lane === 'B2_GREEN_LOT'` or any SKU not explicitly allowlisted as `sample_box` / `eudr_dossier` (`422`), even when flag is `true`. | `src/lib/payments/policy.ts` + `/api/checkout` | `403` / `422` + metric `stripe_gate_blocked` |
| **`SEC-02`** | **Raw-Body Constant-Time HMAC & Replay Window:** Read exact raw request body bytes (`arrayBuffer`/`text`) before JSON parsing. Verify signature (`Stripe-Signature`, Chapa HMAC header, Telebirr RSA/HMAC per live merchant docs) with `crypto.timingSafeEqual` over equal-length buffers. Enforce timestamp skew `<=300s` (5 min) whenever signed timestamp is present. | `src/lib/payments/webhooks.ts` + `/api/webhooks/[provider]` | `401` before DB write + `webhook_verify_fail` |
| **`SEC-03`** | **Idempotent Webhook Ingest & Monotonic Transitions:** Wrap `WebhookEvent` insert (`UNIQUE(provider, provider_event_id)`), state update, and immutable `LedgerEntry` writes inside one DB transaction. Replay/duplicate returns `200` with zero new ledger rows. Guard transitions against an explicit monotonic allowlist (`pending -> paid -> fulfilled`; never regress `paid`/`reconciled`). | `src/db/schema.ts` + `src/lib/payments/ledger.ts` | `200` no-op on dup; `409` on illegal regression |
| **`SEC-04`** | **S2S Verification Before Fulfillment:** For Chapa and Telebirr, never fulfill from webhook payload alone or client return-URL params. Call provider's authenticated HTTPS verify endpoint server-side; require terminal `success`, matching `tx_ref`/`orderId`, exact `amountMinor`, and exact `currency` before posting `LedgerEntry`. | `src/lib/payments/adapters/{chapa,telebirr}.ts` | Quarantine `pending_verify` / `409` |
| **`SEC-05`** | **Integer `bigint` Minor Units, Server-Side Pricing & Drift Quarantine:** Store all money in PostgreSQL `BIGINT` minor units (`cents`/`santim`) + explicit ISO `currency` (`USD`/`ETB`). Never use JS floats for monetary math. Recompute totals, pass-through fee toggle, and FX quote (`<=15min` TTL, bank delta `<=1%`) inside a DB transaction from authoritative DB rows; ignore client amounts/currencies/discounts. On webhook/S2S amount or currency drift: quarantine order, zero fulfillment, alert ops, return `409`. | `src/db/schema.ts` + `src/lib/pricing.ts` + `src/lib/fx.ts` | `409 STALE_FX` or `409 AMOUNT_DRIFT` |
| **`SEC-06`** | **Passwords & Signed `HttpOnly` Sessions:** Hash passwords with `crypto.scrypt` (`N>=16384, r=8, p=1`, unique 16B random salt, `timingSafeEqual` compare) or Argon2id (`m>=65536, t=3, p=1`). Sessions use opaque server-stored tokens or HMAC-SHA256-signed cookies with `HttpOnly; Secure; SameSite=Lax; Path=/` and bounded `maxAge`; never `localStorage`/`sessionStorage`; no hardcoded secret fallback. Revoke server-side on logout/password reset/role change. Generic `401` on invalid credentials. | `src/lib/auth/password.ts` + `src/lib/auth/session.ts` | `401` generic error |
| **`SEC-07`** | **Multi-Tenant `orgId` Scoping, RBAC & CSRF Origin Check:** Every tenant-scoped DB query (read, update, delete, aggregate, export, pagination cursor) binds `orgId` strictly from the verified server session (never body/query/header). Authorize secondary referenced IDs (`lotId`, `passportId`, `orderId`, `scheduleId`). Check explicit role allowlist before parsing privileged mutation bodies. Enforce exact `Origin` header match (against allowlisted `APP_ORIGIN`) on all cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` routes (webhooks & Bearer cron excluded). | `src/lib/auth/rbac.ts` + `src/lib/http/csrf.ts` | `403` / `404` (zero cross-tenant metadata) |
| **`SEC-08`** | **Domain Compliance Gates (1106/2025, NBE `50/50`, EUDR):** Block `CoffeeLot` publish unless `ExporterLicense` is ops-verified, unexpired (`expiresAt > now()`), and has certified lab/Q-grader record — OR verified `>=2ha` farmer-exporter exemption. Block EU EUDR dossier export unless `EudrPassport` GeoJSON is valid WGS84 (`lon [-180,180]`, `lat [-90,90]`), closed linear ring, non-self-intersecting, and Ethiopia-bounds flagged. Lane B2 records immutable NBE `50/50` FX retention/hedge metadata with actor + timestamp in `AuditLog`. | `src/lib/domain/{license,eudr,nbe}.ts` | `422` structured field/vertex error |
| **`SEC-09`** | **Strict Zod Validation & Sanitization (GeoJSON/CSV/PDF/SQL):** Parse every API/action body and query with Zod `.strict()` (reject unknown keys, mass assignment, `__proto__`/`constructor`/`prototype`). GeoJSON limits: `<=256KB` raw size, max nesting `<=4`, `<=50` features/polygons, `<=5,000` total vertices, no ReDoS regexes. CSV export prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` with `'`. PDF/HTML dossier templates escape all dynamic fields; zero XML external entities (XXE), zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, zero raw SQL concatenation. | `src/lib/validation/*` + `src/lib/exports/{csv,pdf}.ts` | `422` validation error |
| **`SEC-10`** | **Bank Wire Proof Upload Safety & Ops Sign-Off:** MVP defaults to structured **metadata-only** transfer references (`bankName`, `refCode`, `valueDate`, `amountMinor`, `currency`) — zero executable upload path. If binary proof uploads are enabled: cap `<=5MB`, allowlist `application/pdf`, `image/jpeg`, `image/png` verified by **magic bytes** (reject SVG/HTML/JS/polyglots), strip image EXIF/GPS, store under opaque UUID key in private non-public bucket, serve only to authenticated `ops_admin`/owning `orgId` with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. Proof submission only sets `awaiting_bank_confirm`; only `ops_admin` creates `bank_confirmed` + `LedgerEntry` after independent bank verification. | `src/lib/uploads/wire-proof.ts` + `/api/wire-proof` | `415` / `413` / `403` |
| **`SEC-11`** | **Headers, Strict CSP, Zero PAN, Rate Limits & `CRON_SECRET`:** `next.config` sets CSP (`default-src 'self'`, explicit PSP/PostHog/font allowlist, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `upgrade-insecure-requests`), `HSTS`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`. PCI SAQ-A: zero PAN/CVV/expiry fields anywhere. Upstash Redis rate limits (no in-memory serverless maps): auth `<=10/15m`, checkout `<=20/m`, webhooks `<=120/m`, uploads `<=10/10m`, exports `<=15/10m`. `/api/cron/*` requires `Authorization: Bearer <CRON_SECRET>` verified via `crypto.timingSafeEqual`; unset env fails closed (`401`). | `next.config.*` + `src/lib/security/{headers,ratelimit,cron}.ts` | `429` / `401` |
| **`SEC-12`** | **Secret Redaction, Privacy & SSRF Controls:** All secrets server-env only (zero `NEXT_PUBLIC_*` secret vars, zero committed secrets, `.env.example` placeholders only). Structured logger/error serializer redacts tokens, `Authorization`, `Cookie`, webhook secrets, bank refs, phone numbers, and KYC keys as `<REDACTED>`. Generic error JSON to clients (no stack traces/SQL). PostHog receives pseudonymous IDs and non-PII funnel props only (no emails/phones/bank refs/smallholder raw PII). Outbound HTTP calls use allowlisted HTTPS hosts, `<=8s` timeouts, and `redirect: 'manual'`/`'error'` (zero user-controlled URL fetching). | `src/lib/security/{redact,http-client}.ts` + `src/lib/telemetry.ts` | Redacted `<REDACTED>`; `400` on disallowed host |

---

## 5. Wanted, Not Wanted & Validation Standards (For Audits)

**Wanted (Priority Order):**
- **W1** Cross-tenant read/write/export IDOR across `orgId` (`Order`, `EudrPassport`, `CuppingReport`, `ExporterLicense`, `WireProof`, cursors).
- **W2** Bypassing `ENABLE_STRIPE_USD`, routing `B2_GREEN_LOT` to Stripe, or bypassing Chapa/Telebirr HMAC/S2S/idempotency/bigint pricing.
- **W3** Role escalation (`ops_admin` self-grant, license/wire self-approval, Directive `1106/2025` or EUDR export bypass).
- **W4** Secret/PII leakage (`<REDACTED>` failure, `NEXT_PUBLIC_*`, PostHog PII, stack traces) or unauthenticated cron/upload execution.
- **W5** Injection/DoS reachable by `P1`–`P3` (SQLi, XSS, CSV formula, XXE, GeoJSON polygon/ReDoS exhaustion, SSRF).

**Not Wanted (Accepted Scope / Defer):**
- **N1** DoS requiring an authenticated `ops_admin` principal. *(Source: trusted ops principal `P5`.)*
- **N2** Absence of live Telebirr production HTTP calls while Q3 ships the adapter interface + Chapa sandbox. *(Source: `board-decisions.md` Q3.)*
- **N3** Missing Amharic localization strings prior to v1.1 (`Noto Sans Ethiopic` layout headroom only). *(Source: `board-decisions.md` Q4.)*

**Validation Standard:** Every reported finding must cite exact `file:line`, attacker principal (`P1`–`P4`), reachable path to sink, invariant ID (`SEC-xx`), and proof (repro unit/integration test or bounded dual-tenant dummy-data test) passing `fp-check` discipline. `CRITICAL`/`HIGH` findings remain reportable even if conflicting with an assumption above.

---

## 6. Wave 2C Audit Checklist (`red-team-security`)

Execute against real Wave 2B code, git diff, lockfile, and tests (`fp-check` before reporting):

- [ ] **Diff & Supply Chain:** Audit `package.json` + lockfile (`npm audit --omit=dev`), review install scripts, check for typosquatted deps, verify zero `.env` or secret strings in git diff/history (`<REDACTED>`).
- [ ] **`SEC-01` Flag & Lane Gate:** Test checkout with `ENABLE_STRIPE_USD` unset/`false`/`"1"` → Stripe denied (`403`/`503`). Test `ENABLE_STRIPE_USD=true` + `lane='B2_GREEN_LOT'` → denied (`422`). Confirm zero client env leakage (`grep NEXT_PUBLIC_`).
- [ ] **`SEC-02`–`SEC-04` Webhooks:** Verify raw-body parsing occurs before `req.json()`; confirm `crypto.timingSafeEqual` with length guard; send tampered sig (`401`), expired timestamp >5m (`401`), 10× replay (`200`, 1 `LedgerEntry`), out-of-order `failed` after `paid` (no regression), forged return-URL `?status=success` (no fulfillment), and mocked Chapa/Telebirr S2S mismatch (`409`/quarantine).
- [ ] **`SEC-05` Money & FX:** Search for `parseFloat`, `Number(`, float multiplication on money fields; confirm `BIGINT` schema columns; submit manipulated client `amount`/`currency`/`discount` (ignored); mock FX age `>15m` and bank delta `>1%` (`409 STALE_FX`).
- [ ] **`SEC-06` Auth & Cookies:** Inspect password hash params (`scrypt`/`argon2id`), cookie flags (`HttpOnly`, `Secure`, `SameSite=Lax`), session revocation on logout/role downgrade, zero `localStorage` tokens, generic login `401`.
- [ ] **`SEC-07` Tenant Matrix & CSRF:** Run dual-tenant test (`Org A` vs `Org B`) across every `GET`/`POST`/`PATCH`/`DELETE`, export, pagination cursor, and secondary-ref route (`403`/`404`, zero leak). Test missing/evil `Origin` on cookie mutations (`403`). Verify `role` field rejected on self-signup/profile update.
- [ ] **`SEC-08` Compliance Gates:** Test publish with expired license, missing lab, and unverified `>=2ha` exemption (`422`). Test EUDR export with missing, out-of-bounds, unclosed, and bowtie/self-intersecting polygons (`422`). Confirm `AuditLog` entries cannot be updated/deleted via app role.
- [ ] **`SEC-09` Validation & Injection:** Confirm Zod `.strict()` on all handlers; test `__proto__` payload, `>256KB` / `>5,000`-vertex GeoJSON, CSV formula cell (`=1+1` escaped to `'=1+1`), HTML/SVG payloads in tasting notes, and grep for `sql.raw`, `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new RegExp(`.
- [ ] **`SEC-10` Wire Proofs:** Confirm metadata-only MVP OR magic-byte check rejecting fake `.pdf` (HTML/SVG/EXE bytes), EXIF stripping, private bucket + opaque key, auth-gated `attachment` download, and verify uploader cannot invoke `bank_confirmed`.
- [ ] **`SEC-11` Headers, Rate Limits & Cron:** Inspect response headers on prod build (`CSP`, `HSTS`, `nosniff`, `frame-ancestors 'none'`). Verify zero PAN/CVV columns. Confirm Redis-backed limiter (no `new Map()` in route handlers). Test `/api/cron/*` with missing/wrong/unset `CRON_SECRET` (`401`).
- [ ] **`SEC-12` Redaction, Privacy & SSRF:** Trigger 500/401/409 paths and inspect logs + response JSON (zero stack traces, zero secrets, `<REDACTED>` applied). Inspect PostHog payloads for PII. Grep outbound `fetch(` calls for user-controlled URLs and confirm `redirect: 'error'`/`'manual'` + timeout.
- [ ] **Automated Gate:** Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` (+ Playwright 3G offline retry & auth matrix in Wave 2D). Return **`BLOCK RELEASE`** on any unmitigated exploitable `CRITICAL`/`HIGH`.

---

## 7. Compliance Gaps & Legal Sign-Off Queue

- **`[needs legal/DPO review]`** Foreign-entity Stripe settlement opinion covering NBE `FXD/01/2024`, `FXD/03/2025`, `FXD/04/2026` repatriation and platform-fee remittance (blocks flipping `ENABLE_STRIPE_USD=true`).
- **`[needs legal/DPO review]`** Ethiopia Personal Data Protection Proclamation (No. `1321/2024`) applicability, cross-border telemetry transfer to PostHog/Vercel US/EU regions, and KYC/phone/tax retention window (7-yr NBE/tax confirmation).
- **`[needs legal/DPO review]`** EU EUDR enforcement timeline, operator vs non-operator attestation liability, and smallholder plot-location data disclosure policy (`public` region vs `auth-gated` exact GeoJSON polygon).
- **`[needs legal/DPO review]`** PCI SAQ-A self-attestation once live Stripe/Chapa/Telebirr hosted checkouts are wired; Telebirr live RSA/HMAC API signature specification & merchant SLA.