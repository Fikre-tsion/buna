# KaffaFlow — Reference Synthesis & Anatomy

> **Cohesive DNA (one winner per dimension):** Editorial monograph calm × origin-level trade transparency × itemized fee receipts. Structural mechanisms only — zero copied logos, copy, or media. *Exact OKLCH hex tokens live in `DESIGN.md` (`brand-ux-psychologist`).*

## 1. Pick-What-From-Which Matrix

| Dimension (Winner) | Source URL / Pattern | Measurable Bar | Adapt for KaffaFlow | Explicitly DO NOT Copy |
| :--- | :--- | :--- | :--- | :--- |
| **Positioning** (`Typica`) | `typica.coffee/en/for-producers/` | ≤12-word H1; 1+1 CTAs; ≤50 hero words | Producer-set FOB direct from Ethiopian stations (1–15+ bag entry) | Typica narrative, Japanese agency framing, `Okagesama` name |
| **Nav & IA** (`Aesop`) | `aesop.com` top bar | ≤5 links; 56–64px height; 1px rule | *Lots*, *Origins*, *Compliance*, *Wholesale*, *Data-Saver* toggle | Mega-menus, store-finder chrome, beauty taxonomy |
| **Visual & Color** (`Aesop` × `Sey`) | `aesop.com` PDP + `seycoffee.com/products/` | 60/30/10 ratio; ≥40% whitespace; APCA ≥75; ≤10% accent | Ethiopian highland mineral palette: light parchment, basalt ink, clay/cherry accent | Cream/charcoal hex clone, bag art, NGO green, shadows |
| **Type Scale** (`Aesop` × `Sey`) | Humanist display + grotesk + mono | 3 roles; h1:body 3.8:1; ≥16px body; ≥1.5× Ethiopic LH | Display + grotesk UI + `tabular-nums` mono; reserve `Noto Sans Ethiopic` | `Zapf Humanist`/`Suisse Int'l` files, >4 sizes per row |
| **Motion** (calm scroll) | `held-column` stage pattern | 1 track/page; ≤55% width; 3 beats; 240–300ms fade | Native scroll swaps plot→lab→export; static stack <768px / reduced-motion / 3G | Scroll-jacking, WebGL-only hero, multi-beat overlaps |
| **Lot Spec Cards** (`Sey` × `DAK`) | `seycoffee.com/products/2025-gerbota-ethiopia`; `dakcoffeeroasters.com` | ≤6 fields/card; structured lab notes | Region, process, `masl`, SCA, harvest, intervention pill | Dessert naming, pop packaging, consumer brew-guide clutter |
| **FOB & Fee Ledger** (`Algrano` × `Tim Wendelboe`) | `algrano.com/pricing`; `timwendelboe.no` Transparency Reports | 5–6 `tabular-nums` rows; 0% existing-link line | Farmgate → 1106 Lab → FOB → KaffaFlow Fee → Rail + FX snapshot | Algrano financing UI, unverified `%`, PDF-only reports |
| **EUDR Passport** (`Beyco` model) | `farmer.beyco.nl` plot registry | 100% WGS84 check; <15KB inline SVG; `422` gate | Editorial folio: polygon outline, ha, deforestation check, Q-grader ID | Slippy-map tile SDKs on 3G, NGO chrome, blockchain claims |
| **Checkout & Perf** (`Stripe`) | `stripe.com/pricing` Dashboard *Pricing breakdown* | 1-col receipt; ≥44px targets; JS ≤120KB gzip; LCP ≤2.5s; CLS ≤0.05 | Explicit rail fees + bank FX `50/50` notice on green lots | Stripe card input on B2 green lots, hidden FX, urgency timers |

## 2. Structural Anatomy — 4 Flagship Views

**(a) Editorial Hero & Scroll Origin Story**
Top `1px`-ruled nav (≤5 links + Data-Saver pill). Asymmetric 12-col hero: left 5 cols (≤12-word H1, 2-line thesis, primary *Browse Harvest Lots* + quiet *Order Sample Box*); right 7 cols (`aspect-[4/5]` AVIF/WebP poster `<120KB`). One `held-column` scroll chapter (`3` beats: *Plot & Altitude* → *Washing & 1106/2025 Lab* → *Export Ready*, `~2.4vh`, `240ms` opacity handoff). Collapses to zero-JS static stack below `768px`, under `prefers-reduced-motion`, or with Data-Saver ON.

**(b) Lot Catalog & Filterable Cupping Matrix**
Sticky hairline filter bar: Region, Process, Harvest, Lane (`ETB Roasted` / `USD Sample` / `USD Green`), SCA (`84–90+`). Toggle between *Editorial Grid* (3-col desktop / 1-col mobile, `4:3` image, 6 fields) and *Cupping Matrix* (sortable ruled table, `tabular-nums`: Lot ID, Station, `masl`, Process, SCA, Moisture, FOB/kg, Bags, 1106 badge). Hover shifts surface tint only; zero box-shadows.

**(c) Lot Detail + EUDR GeoJSON Passport + FOB/Fee Breakdown**
Above fold `7/5` split: station frame + caption left; title, producer/co-op link, Q-grader/license badge, tasting triad, and sticky order CTA right. Below fold (`≥64px` hairline bands): (1) **Lab Spec Sheet** (2-col ruled ledger); (2) **EUDR Passport Folio** (`<15KB` inline SVG GeoJSON polygon, ha, WGS84 validity badge, download gated by `422`); (3) **Transparent FOB Stack** (horizontal stacked bar + itemized receipt: Farmgate → Export → FOB → Platform Fee → Rail Fee, locked FX `≤15min`).

**(d) Dual-Market Checkout (3 Non-Custodial Lanes)**
Narrow `max-w-3xl` flow (`≤120KB` gzip JS, persisted `idempotencyKey` for Addis 3G retries). Left: org, fulfillment, lane-locked rail selector. Right: Stripe-style itemized receipt.
- **Lane A (`ETB` Addis Roasted):** Telebirr (`0.5–0.8%`), Bank Transfer, or Chapa (`2.5%` explicit buyer pass-through); VAT/TIN invoice fields.
- **Lane B1 (`USD` Sample / EUDR):** Hosted Stripe element behind `ENABLE_STRIPE_USD`; `$150` + DHL line; zero PAN stored.
- **Lane B2 (`USD` Green Lot):** **No Stripe tab rendered.** Wire/CAD/LC bank details, NBE `50/50` FX retention note, `awaiting_bank_confirm` slip upload, ops verification SLA.

## 3. Anti-Slop Checklist (Binary `PASS`/`FAIL`)

1. **No Generic SaaS Hero:** `FAIL` on purple/blue gradients, glass blobs, 3-up icon grids, or abstract 3D art.
2. **No Box-Soup:** `FAIL` on nested rounded bordered cards with drop-shadows; enforce `1px` hairlines and `≥40%` whitespace.
3. **No Dark Patterns:** `FAIL` on fake countdowns, pre-checked add-ons, hidden Chapa/FX fees, or Stripe on green lots.
4. **No 3G Traps:** `FAIL` on autoplay video/WebGL without static poster, slippy-map SDKs on initial PDP, or checkout `>120KB` gzip JS.
5. **No Unbacked Claims:** `FAIL` on missing units (`$/kg`, `ETB/kg`, `masl`), unverified compliance badges, or invented reviews.
