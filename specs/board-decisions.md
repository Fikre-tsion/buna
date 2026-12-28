# KaffaFlow Board Decisions Log

| Date | Decision | Owner | Alternatives Rejected | Why |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-28 | **Stage 1 Approved — Pivot to 3-Lane Non-Custodial Architecture** | Founder / Commander | Single day-1 Stripe + Chapa green-lot checkout; custom custodial escrow | Stripe unsupported in Ethiopia; NBE `FXD/01/2024`–`04/2026` mandate `50/50` FX repatriation; card fees (`5.4%`) erase wholesale take rate; Chapa (`2.5%`) absorbs `71%` of `3.5%` local fee. |
| 2026-12-28 | **Q1: `ENABLE_STRIPE_USD=false` Feature Flag** | Founder | Live USD Stripe day 1 | Keeps Lane B1 (`$150` sample boxes & EUDR dossiers) fully implemented & testable in sandbox until foreign-entity legal opinion clears. |
| 2026-12-28 | **Q2: Seed 3 Realistic Directive `1106/2025` Exporters** | Founder | Synthetic stub rows | Realistic MVP demo includes 2 licensed exporter-roasters + 1 `>=2ha` exempt farmer-exporter with valid cupping reports and EUDR GeoJSON polygons. |
| 2026-12-28 | **Q3: Lane A Ships Chapa Sandbox + Telebirr Adapter Interface** | Founder | Chapa-only without abstraction | Buyer/merchant fee-pass-through toggle protects margin; clean `PaymentRailAdapter` allows seamless Telebirr direct API swap once SLA clears. |
| 2026-12-28 | **Q4: EUDR GeoJSON Passport + `Noto Sans Ethiopic` Headroom + `reference-curator`** | Founder | Defer EUDR & font planning; skip reference curation | EU compliance is our #1 unfair moat; Amharic v1.1 needs zero CSS rework; Wave 2A uses 4th slot (`<=4` cap). |
| 2026-12-28 | **Q5: Pricing Defaults** | Founder | Flat `3.5%` absorbed Chapa | Addis `0% + 2,500 ETB/mo` SaaS tier (with optional `3.5%` transactional toggle); Global `4.5%` sample/dossier fee + Wire/LC workflow tracking for green lots. |
| 2026-12-28 | **Stage 2 Waves 2A–2D (`<=4` Concurrent Cap)** | `token-quartermaster` | 7 parallel Stage 2 specialists | Prevents audit waste on nonexistent code and honors `board-protocol.md` concurrency limit. |
| 2026-12-28 | **Chapa Pass-Through Uses True Gross-Up Formula** | Commander / `backend-ai-architect` | Simple `2.5%` additive markup (`23,062.50 ETB`) | Because Chapa deducts `2.5%` from gross charge, `ceil(base / 0.975) = 23,076.93 ETB` ensures the roaster actually nets `>= 22,500.00 ETB`. |
| 2026-12-28 | **Wire Proof Uploads Are Metadata-Only in MVP** | Commander / `red-team-security` | Multipart arbitrary file uploads | Eliminates parser/malware/EXIF attack surface while preserving bank ref, SWIFT ref, amount, and manual ops verification (`awaiting_bank_confirm -> verified_paid`). |

