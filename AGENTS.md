# KaffaFlow — Agent Instructions

Keep this file under 100 lines. Source of truth: `specs/PRD-RFC.md`, `specs/board-decisions.md`, `DESIGN.md`.

## Product Invariants
- **3-Lane Non-Custodial Settlement:** Lane A (`ETB` Telebirr adapter / Chapa sandbox with fee-pass-through / bank transfer), Lane B1 (`USD` Stripe gated server-side by `ENABLE_STRIPE_USD=false` strictly for sample boxes & EUDR dossiers), Lane B2 (`USD` Wire/CAD/LC workflow only — **never** Stripe).
- **Money & Pricing:** Store integer `bigint` minor units (`cents`/`santim`) + ISO currency. Recompute totals server-side inside DB transactions; never trust client prices.
- **Compliance Gates:** Block `CoffeeLot` publish when `ExporterLicense` is expired/missing lab (unless verified `>=2ha` exemption). Block EU dossier export on invalid/missing WGS84 GeoJSON polygon (`422`).
- **Webhooks & Security:** Raw-body constant-time HMAC verification, `UNIQUE(provider, provider_event_id)` idempotency, monotonic state transitions, strict org-scoped RBAC queries (`403/404`), zero PAN storage, `<REDACTED>` secrets.
- **Low-Bandwidth Craft:** Editorial scroll showcase must honor `prefers-reduced-motion`, static poster fallback, and manual Addis Data-Saver toggle (`<=120KB` gzip checkout JS).

## Commands
- `npm run dev` — local dev server
- `npm test` — Vitest unit + integration tests
- `npm run typecheck` — `tsc --noEmit`
- `npm run lint` — ESLint
- `npm run build` — production build
- `npm run test:e2e` — Playwright critical user-flow + throttled 3G E2E
