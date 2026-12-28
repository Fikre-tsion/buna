# KaffaFlow — Release, Deployment & Rollback Runbook

- **Status:** `HOLD` for live money (`ENABLE_STRIPE_USD=false`, `[needs ...]` legal/partner gates below) | `READY` for sandbox/staging demo
- **Owner:** Release, Deploy & User-Flow Manager (`release-flow-manager`)
- **Last Verified:** 2026-12-28 (live `next start -p 3099` HTTP smoke suite + `vercel.json` + `.github/workflows/ci.yml`)
- **Sources of Truth:** [PRD-RFC.md](file:///c:/Users/hp/Desktop/Buna/specs/PRD-RFC.md), [board-decisions.md](file:///c:/Users/hp/Desktop/Buna/specs/board-decisions.md), [security-audit-wave2c.md](file:///c:/Users/hp/Desktop/Buna/specs/security-audit-wave2c.md)

---

## 1. Deployment Flow & Gate Architecture

```mermaid
flowchart LR
  PR["PR to main"] --> CI["GitHub Actions: ci.yml"]
  CI --> S["Secret scan + typecheck + lint + test + build + audit"]
  S --> MIG["DB Migrate: 0000_init -> 0001_triggers"]
  MIG --> STG["vercel deploy --prod --skip-domain"]
  STG --> SMK["Smoke: tests/e2e/smoke-http.mjs + Playwright"]
  SMK -->|"All green"| PRO["vercel promote <deployment-url>"]
  SMK -->|"Fail"| RB["Abort (old deployment stays live)"]
  PRO --> OBS["Watch 5xx / p95 / webhook mismatch"]
  OBS -->|"Trigger tripped"| KILL["vercel rollback <prev> + Flag Kill Switch"]
```

---

## 2. Production Environment Variables Checklist (`<REDACTED>`)

Configure in **Vercel Project Settings → Environment Variables** (separate scopes for Production vs Preview). Never commit `.env*` files (`.env.example` only). Never prefix secrets with `NEXT_PUBLIC_`.

| Variable | Scope | Prod Value / Rule | Secret? | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Build/Runtime | `production` | No | Automatically set by Vercel / `next start` |
| `DATABASE_URL` | Prod/Preview | `postgresql://<REDACTED>` (pooled Neon/PgBouncer TLS) | Yes | **Never** use `pglite://` or `DB_MODE=memory` in serverless prod |
| `DB_MODE` | Test only | *(unset in prod)* | No | `memory` is strictly for local smoke/tests |
| `AUTO_BOOTSTRAP_DB` | Prod/Preview | `false` | No | Run tracked Drizzle SQL migrations instead (§3) |
| `AUTO_SEED_DEMO` | Prod/Preview | `false` | No | `true` **only** for ephemeral sandbox/smoke checks |
| `SEED_DEMO_PASSWORD` | Local/Demo | `<REDACTED>` *(unset in prod)* | Yes | Leave unset when `AUTO_SEED_DEMO=false` |
| `APP_ORIGIN` | Prod/Preview | `https://<prod-domain>` | No | **Critical:** `assertCsrfOrigin` checks exact `Origin` match; mismatch breaks authenticated `POST`/`PATCH` with `403` |
| `NEXT_PUBLIC_APP_URL` | Prod/Preview | `https://<prod-domain>` | No | Public canonical origin used for return URLs / SEO |
| `SESSION_SECRET` | Prod/Preview | `<REDACTED>` (32+ random bytes hex) | Yes | Signs `HttpOnly; Secure; SameSite=Lax` `kf_session` cookie |
| `CRON_SECRET` | Prod/Preview | `<REDACTED>` (32+ random bytes hex, min 16) | Yes | Required by `POST /api/cron/reorders` & `/api/cron/reconcile` (fail-closed `401`) |
| `ENABLE_STRIPE_USD` | Prod/Preview | **`false`** | No | Server-side kill switch for Lane B1 USD Stripe; flip `true` **only** after Q1 legal sign-off |
| `STRIPE_SECRET_KEY` | Prod/Preview | `<REDACTED>` | Yes | Unused while `ENABLE_STRIPE_USD=false` |
| `STRIPE_WEBHOOK_SECRET` | Prod/Preview | `<REDACTED>` | Yes | Raw-body HMAC verification (`<=300s` replay window) |
| `CHAPA_MODE` | Prod/Preview | `sandbox` *(flip `live` post-pilot)* | No | Reported on `/api/health` |
| `CHAPA_SECRET_KEY` | Prod/Preview | `<REDACTED>` | Yes | Used for Lane A Chapa init + S2S verify |
| `CHAPA_WEBHOOK_SECRET` | Prod/Preview | `<REDACTED>` | Yes | Raw-body constant-time HMAC verification |
| `CHAPA_FEE_BPS` | Prod/Preview | `250` | No | `2.5%` true gross-up: `ceil(subtotal / 0.975)` |
| `TELEBIRR_MODE` | Prod/Preview | `mock` *(flip `live` post-SLA)* | No | Reported on `/api/health` |
| `TELEBIRR_APP_KEY` | Prod/Preview | `<REDACTED>` | Yes | Direct Telebirr API app key |
| `TELEBIRR_APP_SECRET` | Prod/Preview | `<REDACTED>` | Yes | Direct Telebirr API app secret |
| `TELEBIRR_PUBLIC_KEY` | Prod/Preview | `<REDACTED>` | Yes | Verifies `SHA256WithRSA` Telebirr webhooks |
| `TELEBIRR_PRIVATE_KEY` | Prod/Preview | `<REDACTED>` | Yes | Signs outbound Telebirr requests when `TELEBIRR_MODE=live` |
| `TELEBIRR_FEE_BPS` | Prod/Preview | `65` | No | `0.65%` default merchant/buyer split |
| `UPSTASH_REDIS_REST_URL` | Prod | `https://<REDACTED>.upstash.io` | No | Required in prod to avoid per-isolate in-memory rate-limit fallback |
| `UPSTASH_REDIS_REST_TOKEN` | Prod | `<REDACTED>` | Yes | Paired with `UPSTASH_REDIS_REST_URL` |
| `POSTHOG_API_KEY` | Prod | `<REDACTED>` *(optional)* | Yes | Server-side non-PII funnel telemetry only |
| `POSTHOG_HOST` | Prod | `https://us.i.posthog.com` | No | Confirm PDPA `1321/2024` cross-border region before enabling |

Generate ephemeral secrets locally (never paste into chat or commits):
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 3. Database Migration Order (Expand-and-Contract, Zero Downtime)

Apply migrations **before** promoting a new application build, with `AUTO_BOOTSTRAP_DB=false`:

1. **Take backup / branch snapshot** in managed Postgres (Neon branch or `pg_dump --schema-only`).
2. **Migration 0 — Base Schema:** Apply [0000_init_kaffaflow.sql](file:///c:/Users/hp/Desktop/Buna/drizzle/0000_init_kaffaflow.sql) (18 tables, enums, `BIGINT` money columns, `payment_intents_stripe_lane_chk`, base indexes).
3. **Migration 1 — Integrity Triggers & Wave 2C Indexes:** Apply [0001_ledger_audit_triggers.sql](file:///c:/Users/hp/Desktop/Buna/drizzle/0001_ledger_audit_triggers.sql):
   - Adds `coffee_lots_status_published_idx`, `bank_wire_proofs_order_created_idx`, `reorder_schedules_buyer_org_idx`.
   - Recreates `ledger_entries_intent_acct_type_uq` covering `('PAYMENT_SETTLED', 'WIRE_NBE_MEMO', 'PLATFORM_FEE')`.
   - Replaces unique `bank_wire_proofs.wire_reference` constraint with partial unique index `WHERE verification_status <> 'REJECTED'` (allows resubmission after rejection).
   - Installs append-only `kaffaflow_prevent_mutation()` triggers on `ledger_entries` & `audit_logs`.
   - Installs `DEFERRABLE INITIALLY DEFERRED` double-entry balance trigger `ledger_entries_balance_chk`.
4. **Verify triggers & indexes exist** before traffic cutover:
   ```sql
   SELECT tgname, tgrelid::regclass
     FROM pg_trigger
    WHERE tgname IN (
      'ledger_entries_no_update_delete',
      'audit_logs_no_update_delete',
      'ledger_entries_balance_chk'
    );
   ```
   Expected: **3 rows**.
5. **Expand-and-contract rule for future migrations:** Add nullable columns/new indexes first → deploy code writing both → backfill → tighten `NOT NULL` / drop old columns in a separate subsequent release. Never drop or rename columns still read by the previous rollback deployment.
6. **Note on `drizzle-kit` / PGlite:** `PGlite` is single-writer embedded WASM/file storage for local dev and CI tests only. Production must point `DATABASE_URL` at managed PostgreSQL with a transaction pooler (`max: 3–5` per serverless worker).

---

## 4. Scheduled Jobs (`vercel.json` — Vercel Schedules)

[vercel.json](file:///c:/Users/hp/Desktop/Buna/vercel.json) uses **Vercel Schedules** (`"schedules"`), **not** legacy `"crons"`:

| Schedule Name | Cron (UTC) | EAT Equivalent (UTC+3) | Path | Method | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `reorders-daily` | `0 6 * * *` | Daily `09:00 EAT` | `/api/cron/reorders` | `POST` | Enqueue due cafe reorder reminders + `reorder_sent` outbox event |
| `reconcile-15m` | `*/15 * * * *` | Every `15 min` | `/api/cron/reconcile` | `POST` | Scan stuck pending Chapa/Telebirr intents (`>10 min`) + drain outbox batch |

### Critical Plan & Migration Notes
- **Why `POST` (not legacy `crons`):** Both handlers (`src/app/api/cron/reorders/route.ts` and `reconcile/route.ts`) export `POST` only. Legacy Vercel `"crons"` sends `GET`, which would fail with `405 Method Not Allowed`. Do **not** add `"crons"` alongside `"schedules"` (would conflict or double-fire).
- **Hobby vs Pro plan limits:**
  - **Hobby (Vercel Schedules):** Max cadence is **every 15 minutes** (`*/15 * * * *`), fixed **15-minute jitter window** (leave `jitter` unset on Hobby so deployments are not rejected with `jitter_exceeds_cadence`). *(Note: legacy Cron Jobs capped Hobby at `1/day`; if deploying on a project/region not yet enrolled in Vercel Schedules beta, downgrade `reconcile-15m` to `0 7 * * *` or upgrade to Pro.)*
  - **Pro / Enterprise:** Supports cadence down to every `1 min` and `jitter` `1–15 min` (default `1 min`).
- **Environments:** New static schedules start **active in Production** and **inactive in Preview/custom environments**.
- **Future Hardening:** Migrating these handlers from public `path` targets to private `function` targets (`@vercel/schedules` `handleSchedule` + `experimentalTriggers: [{ type: 'schedule/v1beta' }]`) removes their public URL and static `CRON_SECRET`. Keep schedule names (`reorders-daily`, `reconcile-15m`) unchanged to preserve execution history.

---

## 5. Rollback Triggers, 1-Command Rollback & Kill Switches

### Automated Paging & Rollback Triggers (from `PRD-RFC.md` §6)
| Metric | Threshold | Action |
| :--- | :--- | :--- |
| HTTP `5xx` error rate | **`> 1%` for `5 min`** | Immediate rollback |
| Webhook amount / currency mismatch (`409 quarantined`) | **`>= 1` event** | Page on-call, freeze affected rail flag, audit ledger |
| API / SSR latency `p95` | **`> 1,000 ms` for `10 min`** (excl. external PSP) | Immediate rollback |
| `webhook_verify_fail` spike (`401`) | `>= 5` in `5 min` | Check secret rotation / spoof attack |
| `fx_drift` rejections (`409 STALE_FX`) | `>= 10` in `15 min` | Refresh NBE/CBE FX quote feed |

### 1-Command Production Rollback (No Rebuild)
```bash
# 1. Inspect recent deployments to pick the last verified healthy URL/ID
vercel ls

# 2. Instant atomic rollback (traffic flips back immediately; zero rebuild)
vercel rollback <previous-healthy-deployment-url-or-id>

# 3. Verify rollback state (note: rollback pauses auto-assignment until next `vercel promote`)
vercel rollback status
```

### Feature-Flag / Rail Kill Switches (Faster Than Redeploy)
1. **Pause Lane B1 USD Stripe:** Set `ENABLE_STRIPE_USD=false` in Vercel Production env + redeploy/promote (`POST /api/webhooks/stripe` immediately returns `503` and checkout displays the Abay Slate paused notice).
2. **Pause Lane A Telebirr live rail:** Set `TELEBIRR_MODE=mock` in Vercel Production env.
3. **Pause Lane A Chapa live rail:** Set `CHAPA_MODE=sandbox` in Vercel Production env (stops live charges while keeping Wire/CAD intact).
4. **Pause scheduled jobs immediately:**
   ```bash
   vercel schedules disable reorders-daily
   vercel schedules disable reconcile-15m
   ```

### Post-Deploy & Post-Rollback Observability
```bash
vercel logs --deployment <deployment-url> -q level:error --since 1h
vercel schedules executions list reconcile-15m --since 24h
curl -fsS https://<prod-domain>/api/health
```
Confirm `status: "ok"`, `db: "ok"`, `stripeUsdEnabled: false` (until Q1 cleared), `redis: "configured"` (in prod!).

---

## 6. Live HTTP Smoke Check Evidence (2026-12-28)

Executed against real `next start -p 3099` (`NODE_ENV=production`, `DB_MODE=memory`, `AUTO_SEED_DEMO=true`, `ENABLE_STRIPE_USD=false`, ephemeral random `SESSION_SECRET` / `CRON_SECRET`) using [smoke-http.mjs](file:///c:/Users/hp/Desktop/Buna/tests/e2e/smoke-http.mjs). Temp server was cleanly terminated (`SERVER_CLEANUP_EXIT=killed`, `RUNNER_EXIT=0`).

| Endpoint | Status | Bytes / Note | `Cache-Control` | Security Headers |
| :--- | ---: | :--- | :--- | :--- |
| `GET /` | `200` | `49,374 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | CSP (`upgrade-insecure-requests`), `XFO: DENY`, `nosniff`, HSTS, Referrer-Policy, Permissions-Policy, no `X-Powered-By` |
| `GET /lots` | `200` | `32,215 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /lots/gedeb-worka-sakaro-g1-washed` | `200` | `45,988 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /origins` | `200` | `28,080 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /checkout` | `200` | `30,764 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /compliance` | `200` | `41,182 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /roasters` | `200` | `25,116 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /login` | `200` | `15,336 B`, zero `__next_error__` | `private, no-cache, no-store, max-age=0, must-revalidate` | All pass |
| `GET /register` | `200` | `16,636 B`, zero `__next_error__` | `s-maxage=31536000` | All pass |
| `GET /api/health` | `200` | `db=ok driver=pglite redis=memory_fallback stripeUsdEnabled=false` | `-` | — |
| `GET /api/lots` | `200` | `count=4` | `public, s-maxage=300, stale-while-revalidate=600` | — |
| `GET /api/origins` | `200` | `origins=3` | `public, s-maxage=300, stale-while-revalidate=600` | — |
| `GET /api/fx-quotes/current` | `200` | `pair=USD_ETB source=CBE_OFFICIAL` | `public, s-maxage=60, stale-while-revalidate=120` | — |
| `POST /api/cron/reorders` (no auth) | `401` | Fail-closed `CRON_SECRET` | `-` | — |
| `POST /api/cron/reconcile` (no auth) | `401` | Fail-closed `CRON_SECRET` | `-` | — |
| `POST /api/webhooks/stripe` | `503` | `ENABLE_STRIPE_USD=false` gate | `-` | — |
| `GET /origins/%E0%A4%A` | `400` | Rejected safely at Next.js 15 router boundary (**not `500`**; `2,022 B` body) | `private, no-cache, no-store, max-age=0, must-revalidate` | — |
| `GET /api/origins/%E0%A4%A` | `400` | Rejected safely (**not `500`**) | `private, no-cache, no-store, max-age=0, must-revalidate` | — |

Exact `GET /` `Content-Security-Policy` observed:
```text
default-src 'self'; script-src 'self' 'unsafe-inline' https://us-assets.i.posthog.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://api.chapa.co https://us.i.posthog.com https://api.stripe.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://checkout.chapa.co https://checkout.stripe.com; object-src 'none'; upgrade-insecure-requests
```

Run locally any time against a running server:
```powershell
$env:BASE_URL="http://127.0.0.1:3099"; node tests/e2e/smoke-http.mjs
```

---

## 7. Playwright E2E Gap & Ready-to-Use Spec Templates

`@playwright/test` and Chromium binaries are **not** installed in `node_modules` or `%LOCALAPPDATA%\ms-playwright`. To avoid leaving broken TypeScript imports that break `npm run typecheck` and `npm run lint`, `playwright.config.ts` and `tests/e2e/kaffaflow.spec.ts` were intentionally withheld from disk until `@playwright/test` is installed.

### Install & Enable (`npm run test:e2e`)
```powershell
npm.cmd install -D @playwright/test
npx.cmd playwright install chromium
```
Then create `playwright.config.ts` and `tests/e2e/kaffaflow.spec.ts` from the verified templates below (all labels matched to live `SiteHeader.tsx` and `CheckoutWorkspace.tsx`):

```ts
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3099);
const baseURL = process.env.BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: `npx next start -p ${port} -H 127.0.0.1`,
        url: `${baseURL}/api/health`,
        timeout: 60_000,
        reuseExistingServer: !process.env.CI,
        env: {
          NODE_ENV: 'production',
          DB_MODE: 'memory',
          AUTO_SEED_DEMO: 'true',
          ENABLE_STRIPE_USD: 'false',
          CHAPA_MODE: 'sandbox',
          TELEBIRR_MODE: 'mock',
          APP_ORIGIN: baseURL,
          NEXT_PUBLIC_APP_URL: baseURL,
          SESSION_SECRET: process.env.SESSION_SECRET ?? 'e2e-ephemeral-session-secret-0123456789abcdef',
          CRON_SECRET: process.env.CRON_SECRET ?? 'e2e-ephemeral-cron-secret-0123456789abcdef',
        },
      },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-390x844', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
  ],
});
```

```ts
// tests/e2e/kaffaflow.spec.ts
import { expect, test } from '@playwright/test';

const CORE_ROUTES = [
  '/',
  '/lots',
  '/lots/gedeb-worka-sakaro-g1-washed',
  '/origins',
  '/checkout',
  '/compliance',
  '/roasters',
];

test('core pages render cleanly with zero console errors or horizontal overflow', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  for (const route of CORE_ROUTES) {
    const res = await page.goto(route, { waitUntil: 'networkidle' });
    expect(res?.status(), `GET ${route}`).toBe(200);
    await expect(page.locator('h1').first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal overflow on ${route}`).toBeLessThanOrEqual(1);
  }
  expect(consoleErrors).toEqual([]);
});

test('checkout verifies Lane A Chapa true gross-up, Lane B1 pause, and Lane B2 zero Stripe', async ({ page }) => {
  await page.goto('/checkout', { waitUntil: 'networkidle' });

  // Lane A · ETB Local Roasted: Chapa true gross-up 22,500.00 -> 23,076.93 ETB
  await expect(page.getByText(/22,500\.00 ETB/)).toBeVisible();
  await page.getByRole('button', { name: /Buyer absorbs 2\.5%/ }).click();
  await expect(page.getByText(/23,076\.93 ETB/)).toBeVisible();
  await page.getByRole('button', { name: /Merchant absorbs 2\.5%/ }).click();
  await expect(page.getByText(/Pays 22,500\.00 ETB/)).toBeVisible();

  // Lane B1 · $150 Sample Box: Abay Slate paused banner
  await page.getByRole('tab', { name: /Lane B1 · \$150 Sample Box/ }).click();
  await expect(page.getByText(/Abay Slate sandbox notice: USD card checkout paused/)).toBeVisible();
  await expect(page.getByText(/ENABLE_STRIPE_USD/)).toBeVisible();

  // Lane B2 · USD Green Lot Wire: zero Stripe tab/option
  await page.getByRole('tab', { name: /Lane B2 · USD Green Lot Wire/ }).click();
  await expect(page.getByText(/Non-custodial bank Wire \/ CAD \/ LC only \(never Stripe\)/)).toBeVisible();
  await expect(page.getByRole('tab', { name: /Stripe/i })).toHaveCount(0);
});

test('Data-Saver toggle sets html[data-saver="on"] persistently', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 1024) {
    await page.getByRole('button', { name: /Open navigation menu/ }).click();
    await page.getByRole('button', { name: /Addis 3G Data-Saver/ }).click();
  } else {
    await page.getByRole('button', { name: /^Data-Saver$/ }).click();
  }
  await expect(page.locator('html')).toHaveAttribute('data-saver', 'on');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-saver', 'on');
});
```

---

## 8. Pre-Launch `[needs ...]` Sign-Off Checklist

All items below block flipping KaffaFlow from staging/sandbox demo to **live production money**:

- [ ] **`[needs legal opinion — Q1]`** Written Ethiopian & foreign-entity counsel sign-off covering Stripe USD sample/EUDR/SaaS fees, NBE `FXD/01/2024`, `FXD/03/2025`, and `FXD/04/2026` repatriation/hedging rules before changing `ENABLE_STRIPE_USD` from `false` to `true`.
- [ ] **`[needs real exporter bank/SWIFT details — Q2]`** Replace placeholder strings in `src/lib/payments/bank-wire.ts` (`Commercial Bank of Ethiopia [needs partner real bank details]` / `CBETETAAXXX [needs partner real SWIFT/account]`) with verified partner accounts per org.
- [ ] **`[needs live Telebirr SLA — Q3]`** Complete Ethiopian merchant KYC, confirm live Telebirr RSA/HMAC signature spec, provision `TELEBIRR_PRIVATE_KEY`/`PUBLIC_KEY`, and verify S2S transaction query before flipping `TELEBIRR_MODE=live`.
- [ ] **`[needs live daily NBE/CBE FX feed]`** Wire scheduled ingestion replacing seeded `CBE_OFFICIAL` quote so `409 STALE_FX` (`>15 min` / `>1%` drift) tracks real daily FX rates.
- [ ] **`[needs licensed photography & responsive AVIF/WebP]`** Verify commercial licenses for all `/public/images/*` assets; re-export `hero-yirgacheffe-sm.webp` to `640×360` and align `LotImage.tsx` `srcSet` width descriptors (`512w`/`520w`/`800w`/`1280w`).
- [ ] **`[needs Ethiopia PDPA No. 1321/2024 DPO review]`** Confirm cross-border data transfer posture (Vercel/PostHog US/EU regions), KYC/tax retention schedule (`7-yr` confirmation), and whether exact EUDR plot GeoJSON stays public or auth-gated.
- [ ] **`[needs security gate sign-off]`** Re-run `red-team-security` verification confirming Wave 2C `F-01`..`F-08` fixes (note: `drizzle-orm` upgraded to `^0.45.2`, `eslint.config.mjs` ignores `next-env.d.ts`, `upgrade-insecure-requests` enabled, and `0001_ledger_audit_triggers.sql` committed; remaining `npm audit --omit=dev --audit-level=high` tracks `zod@3` & `next@15`/`postcss` major upgrades).
- [ ] **`[needs live Playwright + Lighthouse 3G capture]`** Install `@playwright/test` + Chromium, run desktop + `390×844` mobile E2E + throttled Addis 3G offline retry check, and confirm `LCP <= 2.5s`, `INP <= 200ms`, `CLS <= 0.1`.
- [ ] **`[needs real Upstash Redis + Postgres pooler + alerts]`** Provision managed Postgres + transaction pooler, Upstash Redis (`redis: "configured"` on `/api/health`), and paging rules matching §5 thresholds.
- [ ] **`[needs initial git commit & GitHub branch protection]`** Repository currently has zero commits (`main` unborn); create atomic initial commit(s) and mark `.github/workflows/ci.yml` as required status check.

---

## 9. Visual PR Summary Checklist (Ready to Share)

- [x] CI workflow created ([ci.yml](file:///c:/Users/hp/Desktop/Buna/.github/workflows/ci.yml)): `npm ci`, secret hygiene scan, `typecheck`, `lint`, `test`, `build`, `npm audit --omit=dev --audit-level=critical` gate (+ non-blocking `--audit-level=high` warning).
- [x] Vercel Schedules configured ([vercel.json](file:///c:/Users/hp/Desktop/Buna/vercel.json)): `reorders-daily` (`0 6 * * *`, `POST`) and `reconcile-15m` (`*/15 * * * *`, `POST`).
- [x] Live HTTP smoke script ([smoke-http.mjs](file:///c:/Users/hp/Desktop/Buna/tests/e2e/smoke-http.mjs)) executed against real `next start -p 3099` (`17/17` assertions green + `POST /api/cron/reconcile` `401`).
- [ ] Playwright E2E screenshots & 3G trace (blocked: `@playwright/test` not installed — template in §7).
- [ ] `red-team-security` Wave 2C **re-audit** after fixes (`HOLD` for live money until re-signed).
