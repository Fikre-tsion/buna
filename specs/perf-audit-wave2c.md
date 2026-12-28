# KaffaFlow — Stage 2 Wave 2C Performance, Bundle, Algorithmic & Query Audit

- **Date:** 2026-12-27
- **Auditor:** `perf-algorithm-engineer`
- **Mode:** Read-only audit (zero edits to app source files; all benchmarks executed via scratch scripts outside the repo)
- **Targets Audited:** `.next/` production build artifacts, `src/lib/domain/eudr-validator.ts`, `src/lib/queries/catalog.ts`, `src/db/schema.ts`, `src/db/client.ts`, `src/app/api/**`, `src/app/**/page.tsx`, `src/app/layout.tsx`, `src/components/ui/EudrPolygonSvg.tsx`, `src/components/ui/LotImage.tsx`, `src/components/layout/SiteHeader.tsx`, `public/images/*`

---

## 1. PRD SRE SLA Scorecard

| SLA / Budget | Target | Measured Baseline | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `/checkout` First Load JS | `<= 120 KB` gzip | **`114,749 B` (`114.75 KB` dec / `112.06 KiB`)** gzip-L6 modern browsers (`105,876 B` Br6) | **PASS** | `5.25 KB` headroom (`7.94 KiB` vs 120 KiB). Legacy `noModule` polyfill (`39,627 B` gz6) is **excluded** by modern browsers; CSS adds `9,258 B` gz6 (`124.0 KB` JS+CSS). Zero `framer-motion` leak. |
| Hero poster (`hero-yirgacheffe.webp`) | `<= 90 KB` | **`83,472 B` (`81.52 KiB`)** (`1280×720` WebP) | **PASS** | `6.5 KB` headroom. Note `lot-gedeb-washed.webp` is `102,456 B` (`768×960`), and `hero-yirgacheffe-sm.webp` is `61,606 B` (`800×450`, larger than needed for `640w` slot). |
| Catalog query latency (seeded) | `p95 <= 500 ms` | **`10.73 ms`** (`listPublishedLots`, 5 lots) / **`114.68 ms`** (200 lots × 500v polygons) | **PASS** (query layer) / **WARN** (SSR/ISR) | DB query itself is fast, **but** all 7 public read pages force `dynamic = 'force-dynamic'`, dropping CDN caching and sending full `geojson_polygon` JSONB (`2,040.4 KB` at 200×500v!). End-to-end HTTP SSR `p95` under `50–200 RPS` is **unverified**. |
| API CPU / EUDR validation | `p95 <= 400 ms`, `p99 <= 1.0 s` | **`299.12–314.34 ms`** single `5,000`-vertex call (`264.02 ms` in `O(n²)` loop) | **WARN** (DoS risk) | Single call consumes 75% of the `400 ms` p95 budget synchronously on the Node event loop; 2 concurrent requests stall the worker `~614 ms`, 3 stall `~921 ms`. Re-run on both `PUT` and `GET /api/lots/[id]/eudr`. |
| Inline `EudrPolygonSvg` | `< 15 KB` (component comment) | **`~2.5 KB`** (seeded 5-vertex) / **`753,723 B` (`736.06 KB`)** (5,000-vertex, `4,999` `<circle>` nodes) | **WARN** | Passes on 5–50 vertex plots (`50v = 9.02 KB`); breaches `15 KB` at **`~90+` vertices** (`200v = 31.10 KB`). |
| Font resilience & preload weight | Fast offline/CI build + lean first paint | `connect ETIMEDOUT` retries during build; **5 preloaded `.p.woff2` (`124,424 B` / `121.51 KiB`)** incl. Cormorant italic (`39.3 KB`) | **WARN** | All 29 `.woff2` files (`635,620 B`) eventually landed in `.next/static/media/`, and `Noto Sans Ethiopic` (`198 KB` subset) correctly sets `preload: false`. Zero local fallback risks CI/offline build timeouts. |
| Core Web Vitals (`LCP <= 2.5s`, `INP <= 200ms`, `CLS <= 0.1` on throttled 4G/3G) | Green CWV | Not executed in Wave 2C (read-only audit; no Playwright/Lighthouse trace run) | **UNVERIFIED** | Static `LotImage` attributes look sound (`width`/`height` + `fetchPriority="high"`), pending Wave 2D Playwright 3G E2E + Lighthouse trace. |

---

## 2. Task 1 — Bundle & Font Measurement (`.next/static/`)

Verified directly against `.next/build-manifest.json`, `.next/app-build-manifest.json`, `.next/static/chunks/*`, `.next/static/css/*`, and `.next/static/media/*` using Node `zlib` (`gzip` L6/L9 and `brotli` Q6).

### 2.1 Modern-Browser Route First Load JS vs Legacy `noModule` Polyfill

Next.js 15 emits `static/chunks/polyfills-42372ed130431b0a.js` (`112,594 B` raw / **`39,627 B` gz6** / `38,136 B` br6) with the HTML `noModule` attribute (confirmed in `.next/server/app/_not-found.html`: `polyfills: true, noModule: true`), so modern ES2020+ browsers never download it. **Next.js `npm.cmd run build` First Load JS numbers match modern-browser gzipped JS.**

| Route | Modern Raw JS | Modern Gzip-L6 | Modern Gzip-L9 | Modern Brotli-Q6 | Legacy (incl. `noModule` polyfill) Gzip-L6 |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `/` | `506,214 B` | `155,325 B` (`151.68 KiB`) | `154,948 B` | `144,521 B` (`141.13 KiB`) | `194,952 B` |
| **`/checkout`** | **`388,220 B`** | **`114,749 B` (`112.06 KiB`)** | **`114,482 B`** | **`105,876 B` (`103.39 KiB`)** | `154,376 B` |
| `/orders` | `381,420 B` | `112,556 B` (`109.92 KiB`) | `112,306 B` | `103,767 B` (`101.33 KiB`) | `152,183 B` |
| `/lots` | `374,012 B` | `110,926 B` (`108.33 KiB`) | `110,680 B` | `102,217 B` (`99.82 KiB`) | `150,553 B` |
| `/login` | `366,604 B` | `109,164 B` (`106.61 KiB`) | `108,924 B` | `100,498 B` (`98.14 KiB`) | `148,791 B` |
| `/register` | `366,604 B` | `109,164 B` (`106.61 KiB`) | `108,924 B` | `100,498 B` (`98.14 KiB`) | `148,791 B` |
| `/lots/[slug]` | `362,779 B` | `107,791 B` (`105.26 KiB`) | `107,551 B` | `99,208 B` (`96.88 KiB`) | `147,418 B` |
| `/origins` | `362,188 B` | `107,557 B` (`105.04 KiB`) | `107,317 B` | `98,988 B` (`96.67 KiB`) | `147,184 B` |
| `/origins/[region]` | `362,188 B` | `107,557 B` (`105.04 KiB`) | `107,317 B` | `98,988 B` (`96.67 KiB`) | `147,184 B` |
| `/compliance` | `359,953 B` | `106,633 B` (`104.13 KiB`) | `106,393 B` | `98,116 B` (`95.82 KiB`) | `146,260 B` |
| `/roasters` | `359,953 B` | `106,633 B` (`104.13 KiB`) | `106,393 B` | `98,116 B` (`95.82 KiB`) | `146,260 B` |
| `/_not-found` | `351,500 B` | `103,287 B` (`100.87 KiB`) | `103,050 B` | `94,896 B` (`92.67 KiB`) | `142,914 B` |

### 2.2 `/checkout` Chunk Breakdown & `framer-motion` Isolation

| Chunk | Role | Raw | Gzip-L6 | Brotli-Q6 |
| :--- | :--- | ---: | ---: | ---: |
| `4bd1b696-f785427dddbba9fb.js` | React DOM (`rootMain`) | `173,020 B` | `54,359 B` (`53.08 KiB`) | `51,001 B` |
| `1255-938ff32cf2158a6c.js` | Next.js runtime (`rootMain`) | `174,134 B` | `46,708 B` (`45.61 KiB`) | `41,823 B` |
| `app/checkout/page-d9013ca667caf76d.js` | Route bundle (`CheckoutWorkspace`) | `28,465 B` | `8,287 B` (`8.09 KiB`) | `7,912 B` |
| `2619-3c9e02e22d10480a.js` | Shared layout/nav chunks | `8,538 B` | `3,388 B` (`3.31 KiB`) | `3,258 B` |
| `webpack-de276f3ac97b5f74.js` | Webpack runtime | `3,503 B` | `1,779 B` (`1.74 KiB`) | `1,679 B` |
| `main-app-ac45e59e13f2922e.js` | App entry | `560 B` | `228 B` (`0.22 KiB`) | `203 B` |
| **Total JS (`/checkout`, modern)** | | **`388,220 B`** | **`114,749 B`** | **`105,876 B`** |
| `7555054e97fa87af.css` + `db42ba4b11bdf4ad.css` | Fonts (`@font-face`) + Tailwind v4 CSS | `59,027 B` | `9,258 B` (`1,572 + 7,686 B`) | — |
| **Total JS + CSS (`/checkout`, modern)** | | **`447,247 B`** | **`124,007 B`** | — |

- **Isolation check:** Zero hits for `framer-motion`, `useScroll`, `AnimatePresence`, `MotionConfig`, or `motion.div` in any `/checkout` chunk. `framer-motion` is confined to `4799-7e012c1048dad5f0.js` (`138,284 B` raw / `45,491 B` gz6), loaded **only** on `/`.
- **Headroom risk:** `/checkout` JS sits at `114.75 KB` gzip (`95.6%` of the `120 KB` ceiling) because React + Next App Router baseline alone is `103.07 KB` gz6 (`_not-found`). Note `CheckoutWorkspace.tsx` (`930` lines, `8.29 KB` gz6) is already lean; avoid adding client form/schema libraries (`zod`, `react-hook-form`) to `/checkout`.

### 2.3 Google Fonts Fallback & Preload Weight (`src/app/layout.tsx`)

The build emitted `connect ETIMEDOUT 192.178.223.94:443` retries against Google Fonts, though retries eventually succeeded: `.next/static/media/` holds **29 `.woff2` files (`635,620 B`)** and `7555054e97fa87af.css` declares **74 `@font-face` rules**.

Preloaded Latin subset files (`.p.woff2` — **`124,424 B` / `121.51 KiB`** total):
- `e18f83c737786aa7-s.p.woff2` (`39,304 B`) — `Cormorant Garamond` `400/500/600` **`italic`** (`layout.tsx:16`)
- `7b89a4fd5e90ede0-s.p.woff2` (`37,776 B`) — `Cormorant Garamond` `400/500/600` `normal`
- `636a5ac981f94f8b-s.p.woff2` (`27,272 B`) — `Plus Jakarta Sans` `400/500/600/700` `normal` (`layout.tsx:23`)
- `af5dd2b5d3f396f3-s.p.woff2` (`10,056 B`) — `IBM Plex Mono` `500` `normal`
- `cdec7fa3927eb560-s.p.woff2` (`10,016 B`) — `IBM Plex Mono` `400` `normal`

Findings:
- **Good:** `Noto Sans Ethiopic` (`198,028 B` largest subset `9937cfa0190a876c-s.woff2`) uses `preload: false` (`layout.tsx:39`), preventing wasted English first-load bytes. All fonts use `display: 'swap'`.
- **Gap 1 (Build Reliability):** Zero local font fallback (`next/font/local` with committed variable `.woff2` assets). Any CI/offline environment blocking `fonts.googleapis.com` / `fonts.gstatic.com` triggers retry stalls or build failure.
- **Gap 2 (First-Paint Weight):** `Cormorant Garamond` italic (`39,304 B`) is preloaded globally on `/checkout`, `/orders`, `/lots`, `/compliance`, even though display italic is barely used above the fold — setting `preload: false` on a separate italic declaration (or removing unused italic weights) cuts preloaded font bytes by **`31.6%` (`-39.3 KB`)**.

---

## 3. Task 2 — `eudr-validator.ts` CPU Benchmark

Synthetic valid convex WGS84 polygons inside Ethiopia (`lon ≈ 38.20, lat ≈ 6.15` — worst case because `ringHasSelfIntersection` at `src/lib/domain/eudr-validator.ts:107-119` completes all `n*(n-3)/2` pairwise edge checks with zero early exit), plus a late self-intersecting `5,000`-vertex polygon:

| Vertices | Raw JSON Size | `ringHasSelfIntersection` | `validateEudrPolygon` | Result |
| ---: | ---: | ---: | ---: | :--- |
| `16` | `352 B` | `0.19 ms` | `4.11 ms` (cold) | `valid=true` |
| `100` | `2,086 B` | `0.49 ms` | `1.14 ms` | `valid=true` |
| `500` | `10,378 B` | `8.80 ms` | `7.61 ms` | `valid=true` |
| `1,000` | `20,724 B` | `18.64 ms` | `14.51 ms` | `valid=true` |
| `2,500` | `51,800 B` | `80.60 ms` | `80.23 ms` | `valid=true` |
| **`5,000`** | **`103,564 B`** *(under 256 KB cap)* | **`264.02 ms`** | **`299.12–314.34 ms` (avg `307.03 ms`)** | `valid=true` |
| `5,000` (late self-intersecting) | `~103.5 KB` | — | **`226.80 ms`** | `SELF_INTERSECTING_RING` |

- **Complexity diagnosis:** `ringHasSelfIntersection` (`eudr-validator.ts:107-119`) is strictly **`O(n²)`** (`~12.5M` segment-intersection calls at `n = 5,000`), dominating total runtime (~`86%` of `307 ms`). Additional linear-overhead allocations occur in `measureNestingDepth` (`:38`) and `canonicalize` (`:155`, deep recursive array/object clone before SHA-256).
- **Blast radius:** `assertValidEudrPolygon` runs synchronously on **both** `PUT /api/lots/[id]/eudr:196` and **every uncached** `GET /api/lots/[id]/eudr:72`. Note the rate limit (`export: 15 / 600s` per IP) reduces abuse from one IP, yet distributed/rotating clients or legitimate multi-lot exports still block the Node event loop for `~307 ms` per request.
- **Structural fix:** Replace the double loop with **x-interval sweep-line pruning** (sort edges by `minX`, maintain active edges overlapping current edge's `[minX, maxX]`, stop inner loop once `active.minX > edge.maxX`) — `~35 lines`, zero new dependencies, exact same semantics (handles collinear overlap via `onSegment`), reducing worst-case `5,000`-vertex CPU from **`~307 ms` to `~3–10 ms` (projected `~30–100×` speedup)**. Note a contrived vertical-stack polygon degenerates under naive sweep-line unless paired with a balanced Y-BST (Bentley-Ottmann) or uniform spatial grid; a uniform grid/sweep-line hybrid keeps implementation small and fast.

---

## 4. Task 3 — Queries, Indexes, Caching & Connection Reuse

### 4.1 Seeded vs Scaled Benchmark (`bench_db.ts` on PGlite)

Baseline seeded DB has `5` coffee lots, `5` EUDR passports (`5` vertices each), `4` cupping reports, `2` bank wire proofs, `2` reorder schedules. Scaled synthetic DB adds `200` published lots, `200` × `500`-vertex EUDR passports, `600` cupping reports, and `500` `bank_wire_proofs`:

| Query | Seeded `p50` / `p95` (20 runs) | Scaled (200 lots × 500v) | Output / Wire Payload |
| :--- | ---: | ---: | ---: |
| `listPublishedLots()` | `8.05 ms` / `10.73 ms` | **`114.68 ms`** | `224.1 KB` API JSON, **`2,040.4 KB` DB→Node JSONB!** |
| `getLotBySlug()` | `11.80 ms` / `15.07 ms` | — | single lot + full polygon |
| `getOriginsSummary()` | `6.08 ms` / `9.07 ms` | **`102.47 ms`** | **`0.8 KB` output** (loads `2,040.4 KB` JSONB to compute!) |
| `listComplianceAuditSummary()` | `4.78 ms` / `8.01 ms` | **`74.29 ms`** | `89.6 KB` output (loads `2,040.4 KB` JSONB just for `.length`!) |
| `listPublicRoasters()` | `3.75 ms` / `4.61 ms` | — | ungrouped `coffee_lots` scan |
| `getCurrentFxQuote()` | `1.24 ms` / `2.37 ms` | — | indexed (`fx_quotes_pair_fetched_idx`) |

**DB Wire Payload Proof (`200` lots × `500` vertices):**
- Current full `ep.geojson_polygon`: **`2,040.4 KB` (`43.40 ms`)**
- Projected `jsonb_array_length(ep.geojson_polygon->'coordinates'->0)`: **`12.9 KB` (`11.73 ms`)** — **`99.37%` smaller DB wire transfer and `3.7×` faster!** *(Note: at 5,000-vertex lots, 200 rows would pull ~`20 MB` per `/lots` or `/origins` SSR render!)*

### 4.2 `EXPLAIN ANALYZE` Findings & Missing Indexes (`src/db/schema.ts`)

1. **`bank_wire_proofs` missing `order_id` index (`schema.ts:576-612`)**
   - Observed plan: `Seq Scan on bank_wire_proofs (Filter: order_id = ..., Rows Removed: 501)` + quicksort on `created_at DESC`.
   - Hit on 3 endpoints: `GET /api/orders/[id]`, `GET /api/orders/[id]/invoice`, `POST /api/orders/[id]/wire-verify`.
   - Fix: add `index('bank_wire_proofs_order_created_idx').on(t.orderId, t.createdAt)`.
2. **`cupping_reports` unbounded `SELECT *` (`catalog.ts:105-106`)**
   - Observed plan: `Seq Scan on cupping_reports` (all `604` rows) + quicksort on `cupped_at DESC` — fetches **every historical cupping report for every lot in the database** just to pick the latest per lot in JS.
   - Fix: replace with `SELECT DISTINCT ON (lot_id) ... WHERE lot_id IN (...) ORDER BY lot_id, cupped_at DESC` (index `cupping_reports_lot_cupped_idx` already exists!).
3. **`reorder_schedules` missing org indexes (`schema.ts:665-689`)**
   - Observed plan: `Seq Scan on reorder_schedules` for `GET /api/reorders` (`WHERE buyer_org_id = $1 OR seller_org_id = $1`, also **unbounded — zero `.limit()`**!).
   - Fix: add `buyer_org_id` + `seller_org_id` indexes and `.limit(100)`.
4. **`coffee_lots` sort index (`schema.ts:280`)**
   - Observed plan on `listPublishedLots`: uses `coffee_lots_status_region_year_idx` Bitmap Heap Scan + `quicksort` on `published_at DESC`. At scale, adding `index('coffee_lots_status_published_idx').on(t.status, t.publishedAt)` avoids sorting.
5. **`orders` seller sort index (`schema.ts:423`)**
   - Observed plan: `BitmapOr` uses `orders_buyer_created_idx` and `orders_seller_status_created_idx` (prefix `seller_org_id` only), then `top-N heapsort` on `created_at DESC`. Optional index: `(seller_org_id, created_at)` if seller order volume grows.

### 4.3 N+1 Loops, Redundant Calls & Unbounded Queries

- **`src/app/api/orders/route.ts:181`** — **N+1 loop inside DB transaction**: `for (const reqItem of body.items)` runs up to 10 sequential `SELECT * FROM coffee_lots WHERE id = $1` queries while holding a transaction. Fix: single `inArray(coffeeLots.id, lotIds)` with narrow column projection before the loop.
- **`src/app/api/cron/reorders/route.ts:25`** — **Unbounded query + 3N serial writes**: `SELECT * FROM reorder_schedules WHERE active = true AND next_due_at <= now` (no `.limit()`), then 3 sequential DB round-trips per due schedule (`enqueueOutboxEvent` × 2 + `UPDATE reorder_schedules`). Fix: `.limit(200)` + batched `INSERT ... ON CONFLICT DO NOTHING` + single `WHERE id IN (...)` `UPDATE` (with `next_due_at = now + make_interval(days => cadence_days)`).
- **`src/lib/queries/catalog.ts:287` (`getOriginsSummary`)** — Calls full `listPublishedLots()` (all lots + all cuppings + all GeoJSON polygons) just to aggregate 3 regions. Fix: SQL `GROUP BY origin_region` (`COUNT(*)`, `MIN/MAX(elevation)`, `AVG(fob)`, `MAX(sca)`).
- **`src/app/origins/[region]/page.tsx:30`** — Calls `listPublishedLots()` with **no `region` filter**, then filters in JS (contrast with `GET /api/origins/[region]` which passes `{ region }`).
- **`src/app/lots/[slug]/page.tsx:26,40`** — `generateMetadata` and `LotDetailPage` both invoke `getLotBySlug(slug)` without `React.cache(...)`, executing **2× identical DB queries** per SSR view.
- **`src/lib/queries/catalog.ts:404` (`listPublicRoasters`)** — Loads all published `(orgId, originRegion)` rows into Node to count in JS instead of SQL `GROUP BY org_id`.
- **`src/components/layout/SiteHeader.tsx:31`** — Client `useEffect` fires `fetch('/api/auth/me')` on **every `pathname` change**, hitting Postgres (`users JOIN organizations` in `requireAuth`) on every public route navigation even for anonymous visitors. Fix: pass initial session or cache auth state in context and skip refetching on public nav changes when no `kf_session` cookie hint exists (or `useEffect(..., [])` once per mount + refresh on login/logout).
- **`src/app/api/lots/route.ts`** — Missing `Cache-Control` header (unlike `/api/origins` which sets `public, s-maxage=300, stale-while-revalidate=600`) and no pagination (`limit`/cursor).

### 4.4 `force-dynamic` vs ISR & Connection Reuse

- **All 7 public read routes use `export const dynamic = 'force-dynamic';`:** `src/app/page.tsx:9`, `src/app/lots/page.tsx:5`, `src/app/lots/[slug]/page.tsx:18`, `src/app/origins/page.tsx:8`, `src/app/origins/[region]/page.tsx:8`, `src/app/compliance/page.tsx:7`, `src/app/roasters/page.tsx:7` (plus `/checkout` which genuinely wants fresh FX/stock or client FX fetch).
  - **Trade-off:** `force-dynamic` prevents build-time DB failures when Postgres isn't live, **but** forces a full DB query + SSR render on every request (hurting Addis 3G TTFB and `50 RPS` / `200 RPS` burst capacity).
  - **Recommendation:** Switch `/origins`, `/origins/[region]`, `/roasters`, `/compliance` to `export const revalidate = 300;` and `/`, `/lots`, `/lots/[slug]` to `revalidate = 60;` (paired with `revalidatePath`/`revalidateTag` inside `POST /api/lots/[id]/publish` and `PATCH /api/lots/[id]`). Note: with `dynamicParams = true` and no `generateStaticParams` DB query, builds still succeed without a live DB in `next build` if using on-demand ISR — verify with `npm.cmd run build` when implementing.
- **`src/db/client.ts` connection reuse:** `globalThis.__kaffaDbState` properly memoizes both `pglite` and `pg.Pool({ max: 10 })` + `bootstrapPromise` inside one warm Node process (good — zero per-request socket churn!). `ensureSeededDb()` in `catalog.ts` uses a `WeakMap<AppDatabase, Promise<void>>` mutex so concurrent cold requests share one seed promise.
  - **Production ceiling:** `PGlite` is single-writer embedded WASM/file-locked and **must never** run in multi-instance serverless prod. With `pg.Pool({ max: 10 })`, multiple serverless instances multiply connections (`10 × N`), so configure a transaction pooler (Neon/PgBouncer) and consider `max: 3–5` per serverless worker.

---

## 5. Task 4 — `EudrPolygonSvg.tsx` & `LotImage.tsx` Audit

### 5.1 `src/components/ui/EudrPolygonSvg.tsx`

Measured via `renderToStaticMarkup` across polygon sizes:

| Vertices | Rendered HTML Bytes | `<circle>` DOM Nodes | SSR Time | vs `<15 KB` Comment |
| ---: | ---: | ---: | ---: | :--- |
| `5` (seeded demo plots) | `~2.4 KB` (est.) | `4` | `< 1 ms` | PASS |
| `8` | `2,903 B` (`2.83 KB`) | `7` | `8.10 ms` (cold) | PASS |
| `16` | `4,129 B` (`4.03 KB`) | `15` | `0.97 ms` | PASS |
| `50` | `9,241 B` (`9.02 KB`) | `49` | `1.70 ms` | PASS |
| `200` | **`31,845 B` (`31.10 KB`)** | `199` | `4.13 ms` | **FAIL (>2×)** |
| `1,000` | **`152,145 B` (`148.58 KB`)** | `999` | `15.16 ms` | **FAIL (~10×)** |
| `5,000` | **`753,723 B` (`736.06 KB`)** | **`4,999`** | `59.74 ms` | **FAIL (~50×)** |

Root cause: `EudrPolygonSvg.tsx:139-140` emits one `<circle>` element per vertex (`~135 B` each!), inflating DOM node count and SSR HTML linearly with vertex count while the plot itself is only `400×280 px`. Fix: (a) simplify display geometry with Ramer-Douglas-Peucker (`ε ≈ 1.0–1.5 px` in viewport space) **for rendering only** (never mutate canonical GeoJSON/digest!), and (b) omit `<circle>` markers when `ring.length > 48` (or draw a single `<path>` with `M/L` markers for corners). Keeps every rendered SVG strictly **`< 8 KB`** and **`< 10` DOM elements**!

### 5.2 `src/components/ui/LotImage.tsx` & `public/images/*`

Actual image metadata (`sharp`) vs `LotImage.tsx` markup:

| Asset | Actual Dimensions | Size | Declared in `LotImage.tsx` | Notes |
| :--- | :--- | ---: | :--- | :--- |
| `hero-yirgacheffe.webp` | `1280×720` | `83,472 B` | `1344w` (`dims.width: 1344, height: 756`) | **Descriptor mismatch** (`1280` vs `1344w`), matches 16:9 ratio; **PASS** `<= 90 KB`. |
| `hero-yirgacheffe-sm.webp` | `800×450` | **`61,606 B`** | **`640w`** | **Descriptor mismatch** (`800` vs `640w`); heavy for Data-Saver (`~28–35 KB` achievable at `640×360` q72). |
| `lot-gedeb-washed.webp` | `768×960` | `102,456 B` | `768w` | Matches 4:5; `> 90 KB` (non-hero card, re-encode q72 could drop `~30–40 KB`). |
| `lot-gedeb-washed-sm.webp` | `512×640` | `43,744 B` | **`640w`** | Descriptor mismatch (`512` vs `640w`). |
| `lot-sidama-canopy.webp` | `960×640` | `88,854 B` | `960w` | Matches 3:2. |
| `lot-sidama-canopy-sm.webp` | `520×347` | `32,428 B` | **`640w`** | Descriptor mismatch (`520` vs `640w`). |
| `lot-guji-cupping.webp` | `960×640` | `47,596 B` | `960w` | Matches 3:2. |
| `lot-guji-cupping-sm.webp` | `520×347` | `16,460 B` | **`640w`** | Descriptor mismatch (`520` vs `640w`). |

- **LCP / CLS attributes:** Explicit `width`/`height` are set on both Data-Saver `<img>` and `<picture><img>`, aspect ratios match their wrappers (`aspect-[4/5]`, `aspect-[4/3]`, `aspect-[3/2]`), and `priority={true}` sets `loading="eager"`, `decoding="sync"`, and `fetchPriority="high"` (`LotImage.tsx:47,67`). **Good!**
- **Minor gaps:** (1) `srcSet` width descriptors should match actual pixel widths (`512w`/`520w`/`800w` and `1280w` for hero WebP) so browsers pick the right variant; (2) no AVIF `<source>` despite `next.config.ts` listing `formats: ['image/avif', 'image/webp']` (ineffective with `unoptimized: true`); (3) `LotImage` reads `useDataSaver()` in client state initialized to `false` before `useEffect`, so returning Data-Saver users flash/initiate a request for the full image before swapping to `-sm.webp`.

---

## 6. Top 5 Performance Optimizations Ranked by ROI

| Rank | Optimization | Exact `file:line` | Measured Baseline | Projected Win | Effort |
| ---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Project `jsonb_array_length(...)` instead of full `geojson_polygon`, bound `cupping_reports` with `DISTINCT ON`, SQL `GROUP BY` for `/origins` & `/roasters`, push region filter to SQL** | `src/lib/queries/catalog.ts:93,105-106,287,404,456`, `src/app/origins/[region]/page.tsx:30` | `2,040.4 KB` DB→Node JSONB (`43.40 ms`), `114.68 ms` `listPublishedLots` at 200×500v; unbounded `cupping_reports` `Seq Scan` | **`-99.37%` DB wire payload (`12.9 KB`)**, `~3.7×` faster catalog query (`11.73 ms` JSONB projection), eliminates `O(total_lots)` bloat on `/origins/[region]` | Small (~40 LOC) |
| **2** | **Replace `O(n²)` self-intersection loop with X-sweep-line pruning + `EudrPolygonSvg` RDP display simplification & vertex circle cap** | `src/lib/domain/eudr-validator.ts:107-119`, `src/components/ui/EudrPolygonSvg.tsx:139-140` | **`307.03 ms`** CPU block per `5,000`-vertex validation; **`736.06 KB` + `4,999` `<circle>` nodes** SVG | **`~30–100×` faster** (`<10 ms` worst-case CPU, removes event-loop DoS); **`-99%` SVG bytes (`<8 KB`, `<10` DOM nodes)** | Small–Med (~65 LOC) |
| **3** | **Add missing DB indexes + eliminate N+1 loops & unbounded cron query** (`bank_wire_proofs(order_id, created_at)`, `coffee_lots(status, published_at)`, `reorder_schedules(buyer_org_id/seller_org_id)`, batch `orders` lot lookup & cron reorder writes, `React.cache(getLotBySlug)`) | `src/db/schema.ts:280,612,689`, `src/app/api/orders/route.ts:181`, `src/app/api/cron/reorders/route.ts:25`, `src/app/lots/[slug]/page.tsx:26,40` | `Seq Scan` on `bank_wire_proofs` (501 rows dropped) & `reorder_schedules`; up to `10` serial TX queries on order create; `3N` serial cron queries; `2×` `getLotBySlug` per SSR | `O(log n)` indexed lookups, `10× → 1×` lot fetch in TX, `3N → 2` batch SQL in cron, **`-50%` DB queries on `/lots/[slug]`** | Small (~50 LOC + migration) |
| **4** | **Switch read-heavy catalog routes from `force-dynamic` to ISR + `revalidateTag`/`Cache-Control` + throttle `/api/auth/me`** | `src/app/page.tsx:9`, `src/app/lots/page.tsx:5`, `src/app/lots/[slug]/page.tsx:18`, `src/app/origins/page.tsx:8`, `src/app/origins/[region]/page.tsx:8`, `src/app/compliance/page.tsx:7`, `src/app/roasters/page.tsx:7`, `src/app/api/lots/route.ts`, `src/components/layout/SiteHeader.tsx:31` | `100%` origin SSR cache miss + `1` `/api/auth/me` DB query per client nav | CDN hit ratio `>95%` on catalog/origins, drops repeat TTFB to edge latency, removes anonymous DB auth traffic | Small (~25 LOC) |
| **5** | **Fix font preloading/fallback + `LotImage` `srcSet` widths & compress `-sm.webp` / add AVIF** | `src/app/layout.tsx:16,23,37`, `src/components/ui/LotImage.tsx:10,57`, `public/images/hero-yirgacheffe-sm.webp` | `124.4 KB` preloaded `.p.woff2` (incl. `39.3 KB` italic); `61.6 KB` `800w` hero-sm mislabeled `640w`; Google Fonts retry timeout risk | **`-39.3 KB` preloaded font bytes (`-31.6%`)**, deterministic offline/CI builds, `~28–35 KB` smaller Data-Saver hero download | Small (~20 LOC + image export) |

---

## 7. Remaining Theoretical Ceilings

- **`/checkout` JS floor:** React DOM (`53.08 KiB`) + Next.js App Router runtime (`45.61 KiB`) + webpack/entry (`1.96 KiB`) = **`100.65 KiB` (`103.07 KB`)** immutable framework baseline. Adding `CheckoutWorkspace` (`8.09 KiB`) + shared layout (`3.31 KiB`) puts realistic best-case `/checkout` near **`110–112 KiB` gzip** without switching frameworks.
- **Database pooling on serverless:** Single-node `PGlite` is local/dev-only; production at `200 RPS` burst / `500` concurrent sessions requires managed Postgres + transaction pooler (Neon/PgBouncer) rather than direct `max: 10` per instance.
- **Single-threaded Node event loop:** Even after `O(n log n)` sweep-line EUDR validation, `JSON.parse` + SHA-256 digest of a `256 KB` payload still costs `~1–3 ms` synchronous CPU; capping raw upload bytes (`256 KB`) remains the right hard boundary.

---

## 8. Exact Benchmark Commands Run

All scratch scripts were stored strictly under `C:\Users\hp\.gemini\antigravity\brain\aa9b9a74-f66e-472d-9380-6985ec125e55\scratch\` (zero repo pollution):

```powershell
# 1. Bundle, CSS, font preload & framer-motion isolation audit
node "C:\Users\hp\.gemini\antigravity\brain\aa9b9a74-f66e-472d-9380-6985ec125e55\scratch\measure_bundle.mjs"

# 2. Modern-browser (excluding noModule polyfill) gzip-L6/L9 & Brotli-Q6 sums + font preload map
node -e "<per-route manifest zlib script>"

# 3. EUDR validator CPU benchmark (16..5,000 vertices + 3-run variance + late self-intersection)
$env:NODE_PATH="c:\Users\hp\Desktop\Buna\node_modules"; npx.cmd tsx "C:\Users\hp\.gemini\antigravity\brain\aa9b9a74-f66e-472d-9380-6985ec125e55\scratch\bench_eudr.tsx"

# 4. EudrPolygonSvg rendered byte size & <circle> DOM node benchmark (8..5,000 vertices)
$env:NODE_PATH="c:\Users\hp\Desktop\Buna\node_modules"; npx.cmd tsx "C:\Users\hp\.gemini\antigravity\brain\aa9b9a74-f66e-472d-9380-6985ec125e55\scratch\bench_svg.tsx"

# 5. PGlite seeded + scaled (200 lots x 500v, 600 cuppings, 500 wire proofs) latency & EXPLAIN ANALYZE
$env:NODE_PATH="c:\Users\hp\Desktop\Buna\node_modules"; npx.cmd tsx "C:\Users\hp\.gemini\antigravity\brain\aa9b9a74-f66e-472d-9380-6985ec125e55\scratch\bench_db.ts"

# 6. Public image dimensions & byte sizes via sharp
node -e "<sharp metadata loop over c:/Users/hp/Desktop/Buna/public/images>"
```
