# KaffaFlow — Stage 1 Strategy, Unit Economics & Moat Brief

> **Mandate:** Pre-dev validation only (zero app code). Every unverified assumption, fee quote, or market figure is explicitly tagged `[needs ...]`.
> **FX Reference:** Commercial Bank of Ethiopia (CBE) official rates ~`161.46 ETB` buy / `164.69 ETB` sell (`165.16 ETB` weighted avg buy) per `1 USD` — modeled at `165 ETB/USD` `[needs daily CBE/NBE rate at settlement]`.

---

## 1. Verdict: **PIVOT (Narrow Rail & Sequencing Before Build)**

- **Do NOT build a naive "dual-rail Stripe + Chapa green-coffee checkout" day 1.**
  1. **Stripe is NOT natively supported in Ethiopia** for merchant onboarding; operating via a foreign entity (e.g., US LLC/Atlas) does **not** bypass **NBE FX directives (`FXD/01/2024`, `FXD/03/2025`, `FXD/04/2026`)**, which require commercial coffee export proceeds to repatriate through Ethiopian commercial banks (`50%` retained indefinitely in FX Retention Account, `50%` converted to ETB at bank-negotiated rates; forward FX hedging permitted under `FXD/04/2026`).
  2. **International card fees on Stripe (`5.4% + $0.30`)** wipe out an entire `4.5%–5%` wholesale coffee take rate on container/pallet orders.
  3. **Domestic Chapa fees (`2.5%`)** consume `~71%` of a `3.5%` Addis wholesale take rate unless passed through or replaced by direct **Telebirr API (`0.5%–0.8%`)**.
- **Winning Wedge:** Build **KaffaFlow** as a **luxury-editorial B2B discovery + compliance/traceability + reorder workflow** with **sequenced dual-rail settlement**:
  - **Local lane (ETB):** Addis specialty roasters → cafes via **direct Telebirr / bank transfer** (Chapa only with buyer/merchant fee pass-through).
  - **Global lane (USD):** **Stripe ONLY for low-ticket sample boxes (`$150`), EUDR compliance dossiers, and SaaS deposits** (via compliant foreign entity `[needs legal opinion]`); **Wire / CAD / LC bank transfer** directly into Ethiopian bank FX accounts for commercial green-lot exports.

---

## 2. Bottom-Up Market Sizing (TAM / SAM / SOM)

### Macro Anchor (Verified)
- **ECTA FY 2024/25 Ethiopian Coffee Exports:** `468,967 tonnes` / **`$2.65B` FOB revenue** (`~$5.65/kg` avg FOB).
- **Specialty Tier (Grade 1 & 2, 80+ SCA):** estimated `15%–25%` of volume (`~70k–117k tonnes/yr`) `[needs ECTA official grade breakdown]`. At midpoint `~93.8k tonnes × $8–$12/kg` FOB = **`$750M–$1.1B` gross green specialty export GMV** `[needs ECTA FOB-by-grade verification]`.

### Platform Revenue Sizing (Strict Bottom-Up: Entities × ARPU)

| Market Tier | Lane A: Local Addis Specialty Cafes (ETB) | Lane B: Global Direct-Trade Micro/Mid-Roasters (USD) | Combined Platform Revenue |
| :--- | :--- | :--- | :--- |
| **TAM** | `~650` cafes `[needs Addis trade-license census]` × `600 kg/yr` `[needs interview]` × `1,500 ETB/kg` `[needs invoice check]` = `~$3.6M` GMV; at `4%` rev + `2,500 ETB/mo` SaaS (`$182/yr`) ≈ **`$260K/yr`** | `~5,000` reachable roasters `[needs SCA/roaster census]` × `$30,000/yr` ET green spend `[needs interview]` = `$150M` micro-lot GMV; at `4.5%` rev + `$1,788/yr` SaaS (`$149/mo`) ≈ **`$15.7M/yr`** *(broader G1/G2 pool `$750M–$1.1B` × `3–5%` = `$22.5M–$55M`)* | **`~$16.0M/yr`** *(strict wedge)* |
| **SAM** | `200` modern/specialty Addis cafes × `$250/yr` rev ≈ **`$50K/yr`** | `1,200` English-first roasters (US/EU/UK/GCC/JP/KR, 5–50 bags/yr) × `$1,350–$3,138/yr` rev ≈ **`$1.6M–$3.8M/yr`** | **`$1.65M–$3.85M/yr`** |
| **SOM (12–24 mo)** | `35–50` active cafes (3–5 Addis roasters) ≈ **`$9K–$15K/yr`** (`1.5M–2.5M ETB`) | `40–80` repeat roasters × `900 kg/yr` (15 bags) × `$10/kg` = `$360K–$720K` GMV → `4.5–6%` fee + EUDR/sample margin ≈ **`$30K–$75K/yr`** *(plus `12–15%` if adding curated LCL/roasted fulfillment)* | **`$39K–$90K/yr`** *(pure platform)* |

> **Buffett Reality Check:** Addis cafe ordering alone (`~$260K/yr` TAM in USD) cannot carry venture economics. It serves as our **local supply-relationship, brand-editorial, and reorder-telemetry wedge** powering the USD direct-trade lane.

---

## 3. Dual-Market Unit Economics Model

| Metric | Lane A: Local Addis Roasted Wholesale (ETB) | Lane B1: Global Sample Box (USD / Stripe) | Lane B2: Global Green Lot 5-Bag (`300 kg`) / 15-Bag (`900 kg`) |
| :--- | :--- | :--- | :--- |
| **Order AOV** | `15 kg × 1,500 ETB` = `22,500 ETB` (`~$136`) `[needs invoice check]` | `$150` (`6×250g` + cupping dossier) `[needs DHL quote]` | `$3,150` (5 bags × `$10.50/kg`) / `$9,450` (15 bags) |
| **Take Rate / Rev** | `3.5%` = `788 ETB` (`$4.77`) `[test 0% + 2.5k ETB SaaS]` | `$150` gross revenue (CAC-offset product) | `5%` (`$157.50`) / `4.5%` (`$425.25`) `[needs pricing test]` |
| **Payment Rail Fee** | **Chapa `2.5%`:** `563 ETB` (`$3.41`)<br>**Telebirr `0.5–0.8%`:** `~146 ETB` (`$0.89`) `[needs SLA]` | **Stripe US:** `2.9%+$0.30` = `$4.65`<br>**Stripe Non-US FX:** `5.4%+$0.30` = `$8.40` | **Stripe Card (BAD):** `$170–$511`<br>**Wire/CAD/LC:** `~$25` flat (`0.26%–0.79%`) `[needs bank quote]` |
| **Other COGS** | SMS/hosting/support: `~100 ETB` (`$0.60`) `[needs estimate]` | Roasted coffee `$15` + DHL air `$55` `[needs quote]` | Docs/QA/ECTA check: `$35–$40` `[needs estimate]` |
| **Gross Margin %** | **`~17%` (Chapa absorbed)** vs **`~68%` (Telebirr)** | **`~48%–51%`** (`$72–$76` net profit) | **`~62%` (5-bag)** / **`~85%` (15-bag)** via Wire |
| **CAC** | `~10,000 ETB` (`~$60`, field/Telegram) `[needs test]` | Paid inbound / IG / SCA list: `$250–$600` `[needs test]` | Net CAC after sample profit: **`$150–$350`** |
| **LTV & LTV:CAC** | `~$178` (18 mo @ `$9.90/mo` GM) → **`3.0×`**, Payback `~6 mo` *(Telebirr only)* | Converts to B2 `[needs conversion %]` | 3 yr × (`$660/yr` fee + `$250` EUDR) × `80%` GM = **`$2,184`** → **`6.2×`**, Payback `<6 mo` |
| **Churn Sensitivity** | High if Telegram/bank-slip reorder feels faster | Low (one-off) | **Severe leakage risk:** Year-1-only LTV drops to `$728` (**`2.1×`**) if buyer/seller bypass KaffaFlow after intro |

### Regulatory & Compliance Friction Checklist
- **Directive No. 1106/2025 (ECTA):** Private exporter minimum capital surged `15×` (`ETB 1M → ETB 15M`; LLC/JV `ETB 1.5M → ETB 20M`) + **mandatory ECTA-certified cupping lab** & single-dispatcher professional taster.
  - *Implication:* Small unlicensed coffee brokers cannot legally onboard as independent exporters; **farmer-exporters with ≥2 hectares** remain exempt from corporate capital/lab minimums — creating a prime supply niche if paired with certified compliance partners.
- **NBE FX Retention (`FXD/01/2024`, `FXD/03/2025`, `FXD/04/2026`):** `50%` retained in exporter FX account (indefinite hold, 30-day liquidation scrapped) + `50%` converted to ETB at bank rate; forward FX hedging authorized in 2026. `[needs Ethiopian counsel review on escrow/platform-fee remittance]`
- **EUDR Readiness:** EU Deforestation Regulation mandates plot-level GPS polygons & deforestation-free attestation `[needs current EU enforcement deadline check]`.

---

## 4. Competitor & Pricing Teardown

| Competitor | Positioning & Pricing | Logistics / Escrow / Lock-In | Weaknesses KaffaFlow Exploits |
| :--- | :--- | :--- | :--- |
| **Algrano** *(CH)* | Direct-trade B2B green coffee. **`$0` fee** for existing links; **Matchmaking Fee `$0.22–$0.44/kg`** (capped at `6%` FOB if `<$7.34/kg`), drops to **`$0` after 3 yrs**. Grower Capital: `70%` advance at `1%/mo`. | Modular freight/docs, 5-bag LCL consolidation, CRM lock-in + financing underwriting based on trade history. | Multi-origin horizontal brand; zero Addis domestic roasted wholesale rail; no Ethiopia Telebirr/ETB billing or Directive 1106/2025 lab workflow. |
| **Typica** *(JP/Global)* | Producer-set FOB pricing with transparent cost breakdowns. Agency support fee + optional sustainability contribution (`Okagesama`) `[exact % not public; needs buyer account quote]`. | 1-bag (`60kg`) consolidation into shared containers; regional curators & sample dispatch. | Slow bespoke curation; no self-serve Ethiopia EUDR/ECTA dossier automation; no local cafe reorder loop or Addis roaster SaaS. |
| **Beyco** *(NL / Progreso)* | Neutral blockchain traceability & Farmer App. `1-mo` free trial, `~€100 / 6-mo` entry tier + annual SaaS + add-on EUDR risk analysis fees. | GPS polygon mapping, smallholder registry, lender visibility; **does NOT buy/sell or move funds**. | NGO-utility UX with low luxury-editorial pull; no settlement rail/escrow; zero wholesale cafe ordering or storytelling firepower. |
| **Local Baseline: ECX / WhatsApp** | Bulk standardized grading & auction discovery (ECX) or manual Addis Telegram/bank-slip screenshots. | Warehouse receipt (ECX) vs trust-based local delivery. | ECX strips farm-level specialty identity; WhatsApp creates zero reorder telemetry, cupping archive, or audit-ready tax/EUDR proof. |

---

## 5. Unfair Moat & Switching-Cost Design (Month 12+)

1. **Ethiopia-Native Compliance & Cupping Graph (Directive 1106/2025 + EUDR):** Single-source digital passport per lot linking washing station GPS polygons, ECTA-certified lab cupping sheets, single-dispatcher Q-grader ID, and harvest moisture/screen data. Unfakable by WhatsApp brokers and costly to recreate on horizontal platforms.
2. **Dual-Rail Settlement & Audit Ledger:** Clean accountant-ready split separating domestic ETB Telebirr/Chapa invoices from USD bank-wire/CAD/FX-retention export permits and forward-hedging logs (`FXD/04/2026`). Ripping out KaffaFlow breaks tax, ECTA, and bank audit trails.
3. **Cafe Reorder Telemetry + Harvest Pre-Allocation:** Live roasted burn-rate data from Addis cafes + repeating sample-to-container conversion history lets partner roasters and farmer-exporters lock pre-harvest cherry financing accurately. *(Editorial luxury wins attention; compliance + ledger memory prevents leakage.)*

---

## 6. Top 5 Mom-Test Discovery Questions

*(Ask only about past concrete behavior, budget, and workaround cost — zero "Would you use…?" hypotheticals.)*

1. **[Addis Cafe Owner]:** *"Walk me through the last time you ran low on single-origin espresso or switched Addis roasters — how did you order, pay (Telebirr/bank transfer/cash), and fix the invoice or delivery error?"*
2. **[Addis Cafe Owner]:** *"What did you actually spend on roasted coffee and delivery errors/stockouts in the last 30 days, and which WhatsApp/Telegram messages or receipts do you keep for accounting?"*
3. **[Licensed Addis Roaster / Exporter]:** *"Since Directive 1106/2025 (ETB 15M capital + lab rules), what exact paperwork, cupping lab cost, and NBE bank delays hit your last export shipment?"*
4. **[International Specialty Roaster]:** *"Tell me about the last Ethiopian micro-lot you bought directly (or tried to) — how many bags, FOB/landed price, how you wired funds, and what stopped you from reordering directly from the producer?"*
5. **[International Specialty Roaster]:** *"How much did you pay last year for sample boxes, EUDR geolocation verification, or importer markups, and what single proof document would make you switch away from your current importer or Algrano?"*

---

## 7. Top 3 Strategic Risks

1. **Regulatory & FX Trap:** Routing green-coffee export proceeds offshore via Stripe breaches NBE repatriation rules (`50/50`), while **Directive 1106/2025** (`ETB 15M` capital) disqualifies small unlicensed exporters from selling independently. *Mitigation:* Legal opinion before taking any USD green-lot deposit; partner initially only with 3–5 already-licensed exporters + ≥2ha farmer-exporters.
2. **Marketplace Disintermediation (Leakage):** After intro #1, producer and roaster move straight to WhatsApp/direct wire, collapsing LTV:CAC from `6.2×` to `2.1×`. *Mitigation:* Follow Algrano's playbook (make existing links `0%` commission), monetize **repeat workflow** (EUDR dossier updates, consolidated shipping, escrow/QC release, forward-FX tracking), and charge modest flat/capped fees.
3. **Payment Fee Drag & Small Local ARPU:** Absorbing Chapa's `2.5%` on Addis wholesale orders guts margin to `17%`; pure ETB local SaaS cannot justify heavy engineering alone. *Mitigation:* Direct Telebirr API SLA or pass-through billing; validate via manual concierge ops before building automated payout splits.
