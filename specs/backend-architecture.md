# KaffaFlow — Backend, Data Model & Payment Architecture (Wave 2A)

- **Status:** Ready for Wave 2B Implementation
- **Source of Truth:** [PRD-RFC.md](file:///c:/Users/hp/Desktop/Buna/specs/PRD-RFC.md), [stage1-strategy.md](file:///c:/Users/hp/Desktop/Buna/specs/stage1-strategy.md), [board-decisions.md](file:///c:/Users/hp/Desktop/Buna/specs/board-decisions.md), [AGENTS.md](file:///c:/Users/hp/Desktop/Buna/AGENTS.md)
- **Runtime:** Next.js App Router (TypeScript strict), Drizzle ORM, PostgreSQL 16+ (prod) / `@electric-sql/pglite` (local/CI tests), Zod boundary validation, Upstash Redis (prod rate-limit + `<=15m` FX cache) with in-memory fallback for tests.

> **Hard Wire Convention:** All monetary columns use PostgreSQL `BIGINT` (`mode: 'bigint'`) in minor units (`santim` for `ETB`, `cents` for `USD`) + explicit ISO currency (`'ETB' | 'USD'`). JSON payloads serialize `bigint` as decimal strings matching `/^(0|[1-9]\d*)$/` (never floats, never JS `number` for money).

---

## 1. Runtime Storage Strategy (Prod Postgres + Deterministic Windows Tests)

Both drivers share identical `pgTable` DDL and SQL migrations via Drizzle's `PgDatabase` base class (`drizzle-orm/pg-core`):

```ts
// src/db/client.ts
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema';

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;
export type DbTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];
```

| Environment | Trigger | Driver | Migration Runner | Storage |
| :--- | :--- | :--- | :--- | :--- |
| Production / Staging | `DATABASE_URL` starts with `postgres://` or `postgresql://` | `drizzle-orm/node-postgres` (`pg.Pool`, `max: 10`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 5_000`) | `drizzle-orm/node-postgres/migrator` | Managed Postgres (Neon / Supabase / RDS, TLS required) |
| Local Dev (zero-setup Windows) | `DATABASE_URL` unset or `pglite://./.data/pglite` | `drizzle-orm/pglite` (`new PGlite(dataDir)`) | `drizzle-orm/pglite/migrator` | Local directory `.data/pglite` (gitignored) |
| Vitest Unit/Integration | `DB_MODE=memory` (or `new PGlite()`) | `drizzle-orm/pglite` (`new PGlite()`) | `migrate(db, { migrationsFolder: './drizzle' })` | Fresh isolated in-memory Postgres per test suite |

**Driver compatibility guards (verified for `drizzle-orm/pglite` vs `drizzle-orm/node-postgres`):**
1. **`drizzle.config.ts`:** `dialect: 'postgresql'`; emit standard SQL migrations under `./drizzle/`. Run with `drizzle-kit generate`; apply programmatically in Node (`node-postgres/migrator` or `pglite/migrator`) — no native Postgres binary required on Windows. Set `driver: 'pglite'` only in a local-push script if needed; keep default `postgresql` dialect for single-source migrations.
2. **`bigint` parsing:** Always declare `bigint('col_name', { mode: 'bigint' })`. Pin modern `drizzle-orm` + `@electric-sql/pglite` versions; add a migration smoke test verifying `bigint > 2^53` round-trips identically on PGlite and `pg`.
3. **Avoid driver-only extensions:** Do **not** depend on PostGIS in MVP (breaks zero-setup PGlite builds). Store EUDR GeoJSON in `jsonb` and validate/compute area in pure TS (`eudr-validator.ts`).
4. **Transactions & triggers:** Use `db.transaction(async (tx) => ...)` with standard SQL `CHECK`, `UNIQUE`, `FOREIGN KEY`, and PL/pgSQL triggers (verify `DEFERRABLE INITIALLY DEFERRED` constraint trigger execution on PGlite in the Wave 2B migration test).

---

## 2. Relational Schema Contract (16 Required Entities + 2 Operational Tables)

### Enums (`pgEnum`)
- `currency`: `'ETB' | 'USD'`
- `org_type`: `'BUYER_CAFE' | 'BUYER_INTL' | 'ROASTER_EXPORTER' | 'PLATFORM_OPS'`
- `user_role`: `'BUYER_CAFE' | 'BUYER_INTL' | 'ROASTER_EXPORTER' | 'OPS_ADMIN'`
- `license_type`: `'CORPORATE_EXPORTER' | 'FARMER_EXPORTER_2HA_EXEMPT' | 'DOMESTIC_ROASTER'`
- `verification_status`: `'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED' | 'SUSPENDED'`
- `coffee_process`: `'WASHED' | 'NATURAL' | 'HONEY' | 'ANAEROBIC'`
- `lot_status`: `'DRAFT' | 'PUBLISHED' | 'RESERVED' | 'SOLD_OUT' | 'ARCHIVED'`
- `lane`: `'A_LOCAL_ETB' | 'B1_SAMPLE_USD' | 'B1_EUDR_USD' | 'B1_SAAS_USD' | 'B2_GREEN_LOT'`
- `payment_provider`: `'chapa' | 'telebirr' | 'stripe' | 'bank_wire'`
- `order_status`: `'draft' | 'pending_payment' | 'awaiting_bank_confirm' | 'verified_paid' | 'quarantined_mismatch' | 'fulfilling' | 'fulfilled' | 'cancelled' | 'refunded' | 'disputed'`
- `intent_status`: `'created' | 'redirect_ready' | 'pending' | 'succeeded' | 'failed' | 'expired' | 'quarantined' | 'refunded' | 'disputed'`
- `fee_payer`: `'merchant' | 'buyer'`
- `pricing_tier`: `'ADD_SAAS_0_PCT' | 'ADD_TX_3_5_PCT' | 'GLOBAL_STD_4_5_PCT' | 'PREEXISTING_0_PCT'`
- `subscription_status`: `'active' | 'past_due' | 'paused' | 'cancelled'`
- `ledger_account`: `'psp_clearing_etb' | 'psp_clearing_usd' | 'merchant_settlement_payable_etb' | 'merchant_settlement_payable_usd' | 'psp_fee_payable_etb' | 'psp_fee_payable_usd' | 'platform_fee_revenue_etb' | 'platform_fee_revenue_usd' | 'platform_ar_usd' | 'platform_ar_etb' | 'saas_revenue_etb' | 'saas_revenue_usd' | 'wire_memo_receivable_usd' | 'exporter_fx_retention_memo_usd' | 'exporter_etb_conversion_memo_usd' | 'rounding_variance_etb' | 'rounding_variance_usd'`
- `reorder_channel`: `'telegram' | 'sms' | 'email'`

### Table Contracts (PK: `uuid` defaultRandom unless noted; timestamps: `timestamptz NOT NULL DEFAULT now()`)

| # | Table | Key Columns, Types & `NOT NULL` | Constraints & Composite Indexes |
| :--- | :--- | :--- | :--- |
| 1 | `organizations` | `id`, `slug` text, `legal_name` text, `org_type` enum, `country_code` char(2), `default_currency` currency, `pricing_tier` enum, `tin_number` text NULL, `phone_e164` text NULL, `created_at`, `updated_at` | `UNIQUE(slug)`, `INDEX(org_type, country_code)` |
| 2 | `users` | `id`, `org_id` uuid FK→`organizations`, `email` text, `password_hash` text (`scrypt$N$r$p$salt$hash`), `full_name` text, `phone_e164` text NULL, `role` user_role, `token_version` int default `1`, `disabled_at` timestamptz NULL, `created_at` | `UNIQUE(email)` (lowercase check), `INDEX(org_id, role)` |
| 3 | `producers` | `id`, `org_id` uuid FK→`organizations`, `name` text, `region` text, `woreda` text, `washing_station` text NULL, `farm_area_hectares_x100` int (`>=0`, e.g. `275` = `2.75 ha`), `elevation_min_m` int, `elevation_max_m` int, `cultivars` text[] | `UNIQUE(org_id, name)`, `CHECK(elevation_max_m >= elevation_min_m AND elevation_min_m > 0)`, `INDEX(region, woreda)` |
| 4 | `exporter_licenses` | `id`, `org_id` uuid FK→`organizations`, `license_type` enum, `license_number` text, `paid_capital_etb_minor` bigint, `has_ecta_certified_lab` bool, `ecta_lab_cert_id` text NULL, `assigned_q_grader_id` text NULL, `farm_deed_ref` text NULL, `verified_farm_area_x100` int NULL, `exemption_verified_by_ops` bool default `false`, `issued_at` timestamptz, `expires_at` timestamptz, `status` verification_status, `verified_by_user_id` uuid NULL FK→`users`, `verified_at` timestamptz NULL | `UNIQUE(license_number)`, `CHECK(paid_capital_etb_minor >= 0)`, `CHECK(expires_at > issued_at)`, `INDEX(org_id, status, expires_at)` |
| 5 | `coffee_lots` | `id`, `org_id` uuid FK→`organizations`, `producer_id` uuid FK→`producers`, `exporter_license_id` uuid FK→`exporter_licenses`, `slug` text, `title` text, `origin_region` text, `woreda` text, `harvest_year` int, `process` coffee_process, `grade` text (`G1`..`G4`), `screen_size` text, `moisture_bps` int (`1050`=`10.50%`), `cultivars` text[], `fob_usd_per_kg_minor` bigint, `roasted_etb_per_kg_minor` bigint, `sample_box_usd_minor` bigint default `15000`, `eudr_dossier_usd_minor` bigint default `25000`, `bag_weight_kg` int default `60`, `stock_bags` int, `stock_roasted_kg` int, `status` lot_status default `'DRAFT'`, `tasting_notes` text[], `published_at` timestamptz NULL, `updated_at` | `UNIQUE(slug)`, `CHECK(fob_usd_per_kg_minor > 0 AND roasted_etb_per_kg_minor > 0 AND stock_bags >= 0 AND stock_roasted_kg >= 0)`, `CHECK(moisture_bps BETWEEN 800 AND 1400)`, `INDEX(status, origin_region, harvest_year)`, `INDEX(org_id, status)` |
| 6 | `eudr_passports` | `id`, `lot_id` uuid FK→`coffee_lots`, `org_id` uuid FK→`organizations`, `producer_id` uuid FK→`producers`, `geojson_polygon` jsonb (RFC 7946 `Polygon`), `area_hectares_x100` int, `centroid_lat_e6` int, `centroid_lon_e6` int, `deforestation_free_attested` bool, `attestation_date` timestamptz NULL, `sha256_digest` char(64) NULL, `validation_status` verification_status, `last_error_json` jsonb NULL, `created_at`, `updated_at` | `UNIQUE(lot_id)`, `INDEX(org_id, validation_status)`, `CHECK(area_hectares_x100 > 0)` |
| 7 | `cupping_reports` | `id`, `lot_id` uuid FK→`coffee_lots`, `org_id` uuid FK→`organizations`, `lab_cert_id` text, `q_grader_id` text, `q_grader_name` text, `sca_score_x100` int (`8750` = `87.50`), `fragrance_x100`..`overall_x100` int, `moisture_bps` int, `defect_count_primary` int, `defect_count_secondary` int, `cupped_at` timestamptz, `report_pdf_sha256` char(64) NULL | `CHECK(sca_score_x100 BETWEEN 5000 AND 10000)`, `INDEX(lot_id, cupped_at DESC)`, `INDEX(org_id, lab_cert_id)` |
| 8 | `fx_quotes` | `id`, `source` text (`'CBE_OFFICIAL' \| 'NBE_INDICATIVE' \| 'TEST_FIXED'`), `base_currency` char(3) default `'USD'`, `quote_currency` char(3) default `'ETB'`, `buy_rate_micros` bigint, `sell_rate_micros` bigint, `anchor_rate_micros` bigint (`165_000_000`=`165.00`), `fetched_at` timestamptz, `expires_at` timestamptz | `CHECK(buy_rate_micros > 0 AND sell_rate_micros >= buy_rate_micros AND expires_at > fetched_at)`, `INDEX(base_currency, quote_currency, fetched_at DESC)` |
| 9 | `orders` | `id`, `order_number` text, `buyer_org_id` uuid FK→`organizations`, `seller_org_id` uuid FK→`organizations`, `created_by_user_id` uuid FK→`users`, `lane` lane, `currency` currency, `status` order_status default `'draft'`, `subtotal_minor` bigint, `platform_fee_minor` bigint, `psp_fee_minor` bigint, `fee_payer` fee_payer default `'buyer'`, `total_minor` bigint, `pricing_tier_snapshot` pricing_tier, `fx_quote_id` uuid NULL FK→`fx_quotes`, `fx_rate_micros_snapshot` bigint NULL, `is_preexisting_link` bool default `false`, `idempotency_key` text, `version` int default `1`, `notes` text NULL, `created_at`, `updated_at` | `UNIQUE(order_number)`, `UNIQUE(buyer_org_id, idempotency_key)`, **`UNIQUE(id, lane)`** (for FK lock), `CHECK((lane='A_LOCAL_ETB' AND currency='ETB') OR (lane<>'A_LOCAL_ETB' AND currency='USD'))`, `CHECK(subtotal_minor > 0 AND platform_fee_minor >= 0 AND psp_fee_minor >= 0 AND total_minor >= subtotal_minor)`, `INDEX(buyer_org_id, created_at DESC)`, `INDEX(seller_org_id, status, created_at DESC)`, `INDEX(status, updated_at)` |
| 10 | `order_items` *(op)* | `id`, `order_id` uuid FK→`orders`, `lot_id` uuid NULL FK→`coffee_lots`, `item_type` text (`'ROASTED_KG' \| 'GREEN_BAG' \| 'SAMPLE_BOX' \| 'EUDR_DOSSIER' \| 'SAAS_MONTH'`), `title_snapshot` text, `quantity` int, `unit_price_minor` bigint, `line_total_minor` bigint, `currency` currency | `CHECK(quantity > 0 AND unit_price_minor >= 0 AND line_total_minor = unit_price_minor * quantity)`, `INDEX(order_id)` |
| 11 | `payment_intents` | `id`, `order_id` uuid, `lane` lane, `provider` payment_provider, `provider_tx_ref` text, `provider_payment_id` text NULL, `checkout_url` text NULL, `amount_minor` bigint, `currency` currency, `status` intent_status default `'created'`, `idempotency_key` text, `fee_payer` fee_payer, `estimated_psp_fee_minor` bigint default `0`, `actual_psp_fee_minor` bigint NULL, `raw_provider_status` text NULL, `expires_at` timestamptz NULL, `created_at`, `updated_at` | **Composite FK `(order_id, lane) → orders(id, lane)`**, `UNIQUE(provider, provider_tx_ref)`, `UNIQUE(order_id, idempotency_key)`, **`CHECK(provider <> 'stripe' OR lane IN ('B1_SAMPLE_USD','B1_EUDR_USD','B1_SAAS_USD'))`**, **`CHECK(provider <> 'bank_wire' OR lane IN ('A_LOCAL_ETB','B2_GREEN_LOT'))`**, `CHECK(amount_minor > 0)`, `INDEX(status, updated_at)` |
| 12 | `ledger_entries` | `id`, `journal_id` uuid, `order_id` uuid NULL FK→`orders`, `payment_intent_id` uuid NULL FK→`payment_intents`, `org_id` uuid FK→`organizations`, `account` ledger_account, `currency` currency, `debit_minor` bigint default `0`, `credit_minor` bigint default `0`, `entry_type` text (`'PAYMENT_SETTLED' \| 'PLATFORM_FEE' \| 'WIRE_NBE_MEMO' \| 'SAAS_INVOICE' \| 'REFUND' \| 'RECON_ADJ'`), `memo` text, `created_at` | `CHECK(debit_minor >= 0 AND credit_minor >= 0 AND ((debit_minor > 0) <> (credit_minor > 0)))`, **Partial unique index** `UNIQUE(payment_intent_id, account, entry_type) WHERE payment_intent_id IS NOT NULL AND entry_type IN ('PAYMENT_SETTLED','WIRE_NBE_MEMO')` (prevents webhook replay dupes while allowing subsequent `RECON_ADJ`/`REFUND`), **Trigger 1:** block `UPDATE`/`DELETE` (append-only), **Trigger 2:** `DEFERRABLE INITIALLY DEFERRED` constraint trigger asserting `SUM(debit_minor) = SUM(credit_minor)` per `(journal_id, currency)`, `INDEX(journal_id)`, `INDEX(org_id, currency, created_at DESC)` |
| 13 | `webhook_events` | `id`, `provider` payment_provider, `provider_event_id` text, `event_type` text, `signature_valid` bool, `payload_sha256` char(64), `raw_payload` jsonb, `processing_status` text (`'received' \| 'processed' \| 'ignored_duplicate' \| 'quarantined_mismatch' \| 'failed'`), `error_code` text NULL, `received_at` timestamptz, `processed_at` timestamptz NULL | **`UNIQUE(provider, provider_event_id)`**, `INDEX(processing_status, received_at)` |
| 14 | `bank_wire_proofs` | `id`, `order_id` uuid FK→`orders`, `payment_intent_id` uuid FK→`payment_intents`, `wire_reference` text (`KF-WR-YYYYMM-XXXX`), `settlement_method` text (`'WIRE' \| 'CAD' \| 'LC'`), `buyer_bank_name` text, `swift_mt103_ref` text NULL, `beneficiary_bank_et` text, `proof_object_key` text, `proof_sha256` char(64), `proof_mime` text, `proof_bytes` int, `submitted_by_user_id` uuid FK→`users`, `verification_status` verification_status default `'PENDING'`, `verified_by_ops_user_id` uuid NULL FK→`users`, `verified_at` timestamptz NULL, `rejection_reason` text NULL, `nbe_fx_retained_usd_minor` bigint NULL, `nbe_etb_converted_usd_minor` bigint NULL, `nbe_conversion_rate_micros` bigint NULL, `nbe_etb_credited_minor` bigint NULL, `fxd_04_2026_hedge_ref` text NULL, `bank_credit_value_date` timestamptz NULL, `created_at` | `UNIQUE(wire_reference)`, `CHECK(proof_mime IN ('application/pdf','image/jpeg','image/png'))`, `CHECK(proof_bytes BETWEEN 1 AND 10485760)`, `CHECK(nbe_fx_retained_usd_minor IS NULL OR (nbe_fx_retained_usd_minor >= 0 AND nbe_etb_converted_usd_minor >= 0))`, `INDEX(verification_status, created_at)` |
| 15 | `subscriptions` | `id`, `org_id` uuid FK→`organizations`, `plan_code` text (`'ADDIS_ROASTER_SAAS_2500_ETB' \| 'ADDIS_TX_3_5_PCT' \| 'GLOBAL_ROASTER_149_USD'`), `currency` currency, `monthly_fee_minor` bigint, `tx_fee_bps` int, `status` subscription_status, `current_period_start` timestamptz, `current_period_end` timestamptz, `cancel_at_period_end` bool default `false`, `external_ref` text NULL, `created_at`, `updated_at` | `CHECK(monthly_fee_minor >= 0 AND tx_fee_bps BETWEEN 0 AND 1000)`, `INDEX(org_id, status)`, unique partial index `UNIQUE(org_id) WHERE status = 'active'` |
| 16 | `reorder_schedules` | `id`, `buyer_org_id` uuid FK→`organizations`, `seller_org_id` uuid FK→`organizations`, `lot_id` uuid FK→`coffee_lots`, `cadence_days` int, `default_quantity` int, `channel` reorder_channel, `contact_target` text (encrypted or masked PII `[needs KMS key]`), `next_due_at` timestamptz, `last_reminded_at` timestamptz NULL, `active` bool default `true`, `created_at`, `updated_at` | `CHECK(cadence_days BETWEEN 7 AND 180 AND default_quantity > 0)`, `INDEX(active, next_due_at)` |
| 17 | `audit_logs` | `id`, `actor_user_id` uuid NULL FK→`users`, `actor_org_id` uuid NULL FK→`organizations`, `action` text, `entity_type` text, `entity_id` text, `request_id` text, `ip_hash` char(64) NULL, `before_json` jsonb NULL, `after_json` jsonb NULL, `created_at` | **Append-only trigger** blocking `UPDATE`/`DELETE`, `INDEX(entity_type, entity_id, created_at DESC)`, `INDEX(actor_org_id, created_at DESC)` |
| 18 | `outbox_events` *(op)* | `id`, `topic` text (`'posthog.capture' \| 'reorder.remind' \| 'webhook.alert' \| 'recon.mismatch'`), `dedupe_key` text, `payload` jsonb, `attempts` int default `0`, `max_attempts` int default `5`, `next_attempt_at` timestamptz default `now()`, `status` text (`'pending' \| 'dispatched' \| 'dead_letter'`), `last_error` text NULL, `created_at`, `dispatched_at` timestamptz NULL | `UNIQUE(dedupe_key)`, `INDEX(status, next_attempt_at)` |

> **Defense-in-Depth Note:** `payment_intents` composite FK `(order_id, lane)` + `CHECK` physically prevents Stripe intents on `B2_GREEN_LOT` or `A_LOCAL_ETB` even if application code regresses. `audit_logs` and `ledger_entries` are immutable (`UPDATE`/`DELETE` raise exception). PII fields (`users.phone_e164`, `reorder_schedules.contact_target`, `bank_wire_proofs.proof_object_key`) carry envelope-encryption/masking hooks `[needs production KMS + 7-yr NBE/tax retention counsel check]`.

---

## 3. `PaymentRailAdapter` Interface & Provider Contracts

```ts
// src/lib/payments/adapter.ts
export type Currency = 'ETB' | 'USD';
export type PaymentProvider = 'chapa' | 'telebirr' | 'stripe' | 'bank_wire';
export type OrderLane = 'A_LOCAL_ETB' | 'B1_SAMPLE_USD' | 'B1_EUDR_USD' | 'B1_SAAS_USD' | 'B2_GREEN_LOT';

export interface InitiateCheckoutInput {
  orderId: string;
  orderNumber: string;
  lane: OrderLane;
  providerTxRef: string;          // generated server-side, UNIQUE per provider
  amountMinor: bigint;            // total buyer charge (minor units)
  currency: Currency;
  idempotencyKey: string;
  customer: { email: string; firstName: string; lastName: string; phoneE164?: string };
  returnUrl: string;
  webhookUrl: string;
  title: string;
  description: string;
}

export interface InitiateCheckoutResult {
  provider: PaymentProvider;
  providerTxRef: string;
  providerPaymentId: string | null;
  checkoutUrl: string | null;     // null for manual bank_wire
  wireInstructions?: { reference: string; beneficiaryBank: string; ibanOrSwift: string; memo: string };
  expiresAt: Date;
}

export interface VerifiedWebhookEvent {
  provider: PaymentProvider;
  providerEventId: string;        // UNIQUE dedupe key
  providerTxRef: string;
  eventType: string;
  status: 'succeeded' | 'failed' | 'refunded' | 'disputed';
  amountMinor: bigint;
  currency: Currency;
  actualPspFeeMinor: bigint | null;
  rawPayload: Record<string, unknown>;
  payloadSha256: string;
  rawVerified: true;
}

export interface ServerVerifyResult {
  verified: boolean;
  providerTxRef: string;
  status: 'succeeded' | 'pending' | 'failed' | 'refunded';
  amountMinor: bigint;
  currency: Currency;
  actualPspFeeMinor: bigint | null;
  rawProviderStatus: string;
}

export interface PaymentRailAdapter {
  readonly provider: PaymentProvider;
  initiate(input: InitiateCheckoutInput): Promise<InitiateCheckoutResult>;
  verifyWebhook(rawBody: Buffer, headers: Headers): Promise<VerifiedWebhookEvent>;
  verifyTransactionS2S(providerTxRef: string): Promise<ServerVerifyResult>;
}
```

**Timeout & retry baseline for all outbound PSP HTTP calls:** `AbortSignal.timeout(8_000)` on `initiate` (no blind retry on non-idempotent POST without `idempotencyKey`); `max 3` attempts with exponential backoff + jitter (`200ms, 600ms, 1800ms`) on idempotent `GET`/S2S verify calls.

### Lane A1: `ChapaAdapter` (Live Sandbox Contract — Verified)
- **Endpoints:**
  - `POST https://api.chapa.co/v1/transaction/initialize` (`Authorization: Bearer <CHAPA_SECRET_KEY>`, body sends decimal string `amount` formatted from `bigint` minor units via integer division `(amount / 100n) + '.' + pad2(amount % 100n)`, `currency: 'ETB'`, `tx_ref`, `callback_url`, `return_url`, `customization`). Parse `data.checkout_url` strictly with Zod.
  - `GET https://api.chapa.co/v1/transaction/verify/{encodeURIComponent(tx_ref)}` (`Bearer <CHAPA_SECRET_KEY>`). Require `res.status === 'success' && res.data.status === 'success'`, convert decimal string `res.data.amount` to `bigint` santim strictly via regex `/^\d+(\.\d{1,2})?$/` (never `parseFloat`), check exact `tx_ref`, `amountMinor`, and `currency === 'ETB'`.
- **Webhook verification:** Check header `x-chapa-signature` or `chapa-signature` against `HMAC-SHA256(CHAPA_WEBHOOK_SECRET, rawBody)` (hex) using `crypto.timingSafeEqual` (guard equal buffer lengths). Even after valid HMAC, **always call `verifyTransactionS2S(tx_ref)`** before transitioning to `verified_paid`.
- **Fee Pass-Through Split (`250 bps` = `2.5%` Chapa default, configurable via `CHAPA_FEE_BPS`):**
  - On **SaaS tier** (`ADD_SAAS_0_PCT`: `0%` platform tx fee + `2,500.00 ETB/mo` = `250_000n` santim):
    - `feePayer='merchant'`: Buyer pays `subtotal`; merchant nets `subtotal - roundHalfUp(subtotal * 250 / 10_000)`.
    - `feePayer='buyer'` (default): `buyerTotal = ceilDiv(subtotal * 10_000n, 10_000n - 250n)` (e.g., `22,500.00 ETB` → `23,076.93 ETB`, fee `576.92 ETB`, merchant never loses a santim).
  - On **Transactional tier toggle** (`ADD_TX_3_5_PCT`: `350 bps` = `3.5%` platform fee): Platform fee line `78,750n` (`787.50 ETB`) explicitly itemized alongside Chapa fee (`56,250n` merchant-borne vs grossed-up buyer-borne). `[needs Chapa split-settlement/VAT counsel confirmation]`

### Lane A2: `TelebirrAdapter` (Clean Sandbox/Mock Interface — Verified OpenAPI Shape)
- **Sandbox/Mock mode:** `TELEBIRR_MODE=mock` (default until merchant SLA clears) simulates `prepay_id`, checkout URL, RSA-signed webhook fixture, and `queryOrder` verification. Switching to `TELEBIRR_MODE=live` activates Ethio Telecom Fabric endpoints `[needs merchant onboarding credentials + sandbox test vector check]`:
  - Base URLs: sandbox `https://developerportal.ethiotelecom.et:38443/apiaccess/payment/gateway` | prod `https://superapp.ethiomobilemoney.et:38443/apiaccess/payment/gateway`
  - `POST /payment/v1/token/applyFabricToken` (`X-APP-Key`, body `{ appSecret }`, cached `<=50m` in Redis/memory).
  - `POST /payment/v1/merchant/preOrder` (`X-APP-Key`, `Authorization: Bearer <token>`, `SHA256WithRSA` signature over alphabetically sorted flattened `key=value` params excluding `sign`/`sign_type`).
  - `POST /payment/v1/merchant/queryOrder` (S2S verify before fulfillment).
- **Webhook verification (`notify_url`):** Verify incoming `sign` parameter (`Base64`) against canonical sorted payload using `TELEBIRR_PUBLIC_KEY` (`crypto.createVerify('RSA-SHA256')`) + follow up with `queryOrder` S2S verify. Estimated fee default `65 bps` (`0.65%`, configurable `[needs live Telebirr SLA]`).

### Lane B1: `StripeAdapter` (STRICTLY GATED — Verified Contract)
- **Server-side gates (evaluated in order before any Stripe SDK/HTTP call):**
  1. `if (input.lane === 'B2_GREEN_LOT')` → throw `AppError('STRIPE_BLOCKED_FOR_GREEN_LOT', 422)`.
  2. `if (input.lane === 'A_LOCAL_ETB' || input.currency !== 'USD')` → throw `AppError('STRIPE_CURRENCY_LANE_MISMATCH', 422)`.
  3. `if (process.env.ENABLE_STRIPE_USD !== 'true')` → throw `AppError('STRIPE_USD_DISABLED', 422)` (default is `false` per Q1 Board Decision until legal opinion clears).
- **Checkout & Webhook:** Creates hosted Checkout Session (`mode: 'payment'`, `currency: 'usd'`, `unit_amount` from `Number` only if `<= Number.MAX_SAFE_INTEGER` after `bigint` check, `client_reference_id: orderId`, `idempotencyKey`). Webhook verifies `Stripe-Signature` header (`t=...,v1=...`, `<=300s` clock tolerance) over raw `Buffer` via `stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET)`. Accepts `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`.
- **`$150.00` Sample Box (`15_000n` cents) & `$250.00` EUDR Dossier (`25_000n` cents) `4.5%` Breakdown:**
  - `platformFeeMinor = mulDivBpsHalfUp(subtotal, 450n, 10_000n)` (`675n` = `$6.75` on `$150`; `1_125n` = `$11.25` on `$250`).
  - `estimatedPspFeeMinor`: US `290 bps + 30n` (`465n` on `$150`) | non-US FX worst-case `540 bps + 30n` (`840n` on `$150`). Post-webhook S2S retrieval of `balance_transaction.fee` reconciles `actualPspFeeMinor` via `RECON_ADJ` journal if delta `!= 0`.
  - Remaining principal nets to fulfillment/merchant payable (if KaffaFlow issues curated sample boxes directly under foreign entity `[needs Q1 legal opinion]`, tracked as `merchant_settlement_payable_usd` + `platform_fee_revenue_usd`).

### Lane B2: `BankWireWorkflow` (Non-Custodial Wire / CAD / LC)
- **Does NOT implement card checkout.** Rejects any `stripe` intent creation at both adapter and DB `CHECK` layers.
- **State flow:**
  1. `initiate()` creates `payment_intent` (`provider: 'bank_wire'`, `status: 'pending'`), moves order `draft -> awaiting_bank_confirm`, generates unique `wire_reference` (`KF-WR-YYYYMM-XXXX`), returns exporter's Ethiopian commercial bank beneficiary placeholder `[needs partner real bank/SWIFT/IBAN details]`.
  2. Buyer submits `POST /api/orders/[id]/wire-proof` with `settlement_method` (`WIRE | CAD | LC`), `swift_mt103_ref`, PDF/JPEG/PNG metadata (`<=10MB`, presigned storage key + `proof_sha256`). Order **stays** `awaiting_bank_confirm`; fulfillment remains hard-locked.
  3. **`OPS_ADMIN` manual gate** (`POST /api/orders/[id]/wire-verify`): verifies actual bank credit before approving → atomically logs NBE `50/50` split (`nbe_fx_retained_usd_minor = amount / 2n`, `nbe_etb_converted_usd_minor = amount - retained`, `nbe_conversion_rate_micros`, `nbe_etb_credited_minor`, optional `fxd_04_2026_hedge_ref`), transitions `awaiting_bank_confirm -> verified_paid`, writes balanced `WIRE_NBE_MEMO` ledger journal + separate `PLATFORM_FEE` AR journal (`5.0%` 5-bag / `4.5%` 15-bag / `0%` pre-existing link), and emits `audit_logs` + `outbox_events`.

---

## 4. Pure Domain Modules (`src/lib/domain/` — Zero Framework Coupling)

| Module | Exports & Pure Signatures | Key Rules & Error Codes |
| :--- | :--- | :--- |
| **`pricing.ts`** | `mulDivBpsHalfUp(amt, bps, 10_000n)`, `ceilDiv(a, b)`, `grossUpPspFee(subtotal, feeBps, fixedMinor)`, `assertFreshFxQuote(quote, latestBankRateMicros, nowMs)`, `computeOrderTotals(input)` | Recomputes strictly from DB lot prices + quantities + `pricingTier` (`ADD_SAAS_0_PCT`, `ADD_TX_3_5_PCT`, `GLOBAL_STD_4_5_PCT`, `PREEXISTING_0_PCT`). Rejects FX quote if `age > 15 * 60_000ms` **or** `abs(quote - bank) * 10_000n > bank * 100n` (`>1%` drift) → `409 STALE_FX`. Rejects client-supplied totals. |
| **`eudr-validator.ts`** | `validateEudrPolygon(geojson, attestedDate)`, `estimatePolygonAreaHectaresX100(ring)` (planar equirectangular projection accurate for `<50km` plots), `computePassportDigest(passport)` (`SHA-256` canonical JSON) | Enforces RFC 7946 `Polygon`: `coordinates.length >= 1`, outer ring `>= 4` positions, **closed** (`first == last`), `[lon, lat]` WGS84 bounds (`-180..180`, `-90..90`), non-zero area, **no self-intersecting edges** (segment orientation test on non-adjacent edges), valid `deforestation_free_attested`. Flags non-blocking `warning: OUTSIDE_ETHIOPIA_BBOX` if outside `lon 32.95..47.99`, `lat 3.40..14.89`. Failure returns typed vertex error list → `422 INVALID_EUDR_POLYGON`. |
| **`license-gate.ts`** | `canPublishLot(license, producer, now)` → `{ allowed: true } \| { allowed: false, reasons: LicenseFailureCode[] }` | Directive `1106/2025`: rejects if `status !== 'VERIFIED'` (`LICENSE_NOT_VERIFIED`) or `expiresAt <= now` (`LICENSE_EXPIRED`). For `CORPORATE_EXPORTER`: requires `paidCapitalEtbMinor >= 15_000_000_00n` (note: LLC/JV `20M ETB` rule checked via org flag `[needs org entity subtype confirmation]`), `hasEctaCertifiedLab === true`, non-empty `ectaLabCertId` & `assignedQGraderId`. For `FARMER_EXPORTER_2HA_EXEMPT`: requires `exemptionVerifiedByOps === true`, non-empty `farmDeedRef`, and `verifiedFarmAreaX100 >= 200` (`>=2.00 ha`). Returns `422 LICENSE_GATE_BLOCKED`. |
| **`ledger.ts`** | `buildSettlementJournal(input)`, `buildWireNbeMemoJournal(input)`, `buildPlatformArJournal(input)`, `assertBalancedJournal(lines)` | Returns immutable append-only `LedgerLine[]`. Asserts per-currency `SUM(debitMinor) === SUM(creditMinor)`, every line `> 0n` on exactly one side (XOR), non-custodial separation (`wire_memo_*` never hits `platform_fee_revenue_*`). Throws `UNBALANCED_JOURNAL` before DB write. |
| **`webhook-processor.ts`** | `verifyConstantTimeHmacHex(rawBody, sigHex, secret)`, `ALLOWED_ORDER_TRANSITIONS`, `assertMonotonicTransition(from, to)`, `processWebhookTransaction(tx, adapter, rawBody, headers)` | Atomic flow: (1) verify signature (`401 INVALID_WEBHOOK_SIGNATURE`); (2) insert `webhook_events` with `ON CONFLICT (provider, provider_event_id) DO NOTHING` — if conflict, return `200 { duplicate: true }` immediately; (3) for `chapa`/`telebirr`, execute `verifyTransactionS2S`; (4) compare `amountMinor` & `currency` vs `payment_intents` — mismatch sets `quarantined_mismatch`, writes `webhook.alert` outbox event, returns `409 AMOUNT_CURRENCY_MISMATCH`; (5) apply monotonic state transition (never downgrade `verified_paid -> pending` or `fulfilled -> pending`); (6) append balanced `ledger_entries` + `audit_logs` + `outbox_events`. |
| **`auth.ts`** | `hashPassword(plain)` (`scrypt`, `N=16384, r=8, p=1`, random 16-byte salt, `timingSafeEqual`), `verifyPassword`, `signSessionToken(claims)` (HMAC-SHA256 compact payload `v1.<b64url>.<sig>`), `verifySessionToken`, `requireAuth(req)`, `requireRole(session, roles)`, `requireOrgScope(session, targetOrgId)` | Cookie flags: `HttpOnly; SameSite=Lax; Path=/; Secure` (prod HTTPS), 7-day expiry, checked against `users.token_version` & `users.disabled_at`. `OPS_ADMIN` bypasses org scope explicitly with audit log; all other roles strictly restricted to `session.orgId === resource.orgId` (`403 FORBIDDEN` or `404` on foreign ID lookup to prevent enumeration). |

**Monotonic Order State Machine:**
- `draft` → `pending_payment` | `awaiting_bank_confirm` | `cancelled`
- `pending_payment` → `verified_paid` | `quarantined_mismatch` | `cancelled`
- `awaiting_bank_confirm` → `verified_paid` | `quarantined_mismatch` | `cancelled`
- `quarantined_mismatch` → `verified_paid` | `cancelled` *(only `OPS_ADMIN` after reconciliation)*
- `verified_paid` → `fulfilling` | `refunded` | `disputed`
- `fulfilling` → `fulfilled` | `disputed` | `refunded`
- `disputed` → `verified_paid` | `refunded`
- Terminal: `fulfilled`, `cancelled`, `refunded` (no outgoing transitions).

---

## 5. Realistic Ethiopian Seed Data Spec (`src/db/seed.ts`, Idempotent)

> Synthetic pilot fixtures matching Directive `1106/2025` rules & real coffee woredas (`[needs Q2 real partner names/licenses/bank accounts & field GPS verification prior to live EUDR filing]`).

### A. 3 Directive `1106/2025` Exporters / Roasters
1. **Gedeb Highland Coffee Exporters PLC** (`CORPORATE_EXPORTER`, Addis / Yirgacheffe–Gedeb)
   - License: `ECTA-1106-2025-0041`, capital `ETB 20,000,000.00` (`2_000_000_000n`), lab `LAB-ECTA-AA-019`, Q-Grader `QGR-ET-0412` (`Dawit Bekele`), expires `+14 mo`, `VERIFIED`.
   - Producer: **Worka Sakaro Washing Station** (Gedeb, Gedeo Zone), elevation `2,050–2,250 m`, cultivars `['Wolisho', 'Dega', '74112']`, farm catchment `4.85 ha`.
   - EUDR Polygon (WGS84, closed 5-point ring inside Gedeb `~5.916°N, 38.250°E`):
     `[[[38.2480,5.9150],[38.2502,5.9150],[38.2502,5.9168],[38.2480,5.9168],[38.2480,5.9150]]]` (`~4.85 ha`, Ethiopia bbox OK).
   - Lots: (a) **Gedeb Worka Sakaro G1 Washed** (`88.25` SCA, `11.10%` moisture, `G1`, FOB `$11.20/kg` = `1120n`, roasted `1,650 ETB/kg` = `165_000n`, `40` bags, `300 kg` roasted, `PUBLISHED`, jasmine/bergamot/white peach); (b) **Gedeb Banko Gotiti G2 Natural** (`86.50` SCA, `G2`, FOB `$9.40/kg`, `60` bags, `PUBLISHED`).
2. **Sidama Bensa Specialty Roasters & Export** (`CORPORATE_EXPORTER`, private sole exporter, Sidama–Bensa)
   - License: `ECTA-1106-2025-0078`, capital `ETB 16,500,000.00` (`1_650_000_000n`), lab `LAB-ECTA-HW-008`, Q-Grader `QGR-ET-0589` (`Selamawit Tadesse`), expires `+11 mo`, `VERIFIED`.
   - Producer: **Bombe Daye Cooperative** (Bensa, Sidama Region), elevation `1,920–2,180 m`, cultivars `['74158', '74110', 'Sidama Landrace']`, `3.52 ha`.
   - EUDR Polygon (closed ring inside Bensa `~6.500°N, 38.833°E`):
     `[[[38.8320,6.4990],[38.8338,6.4990],[38.8338,6.5006],[38.8320,6.5006],[38.8320,6.4990]]]` (`~3.52 ha`).
   - Lots: (a) **Bensa Bombe G1 Natural** (`87.75` SCA, `11.40%` moisture, `G1`, FOB `$10.50/kg`, roasted `1,500 ETB/kg`, `50` bags, `450 kg` roasted, `PUBLISHED`, blueberry/hibiscus/cacao); (b) **Bensa Shantawene G1 Honey** (`87.00` SCA, `G1`, FOB `$10.80/kg`, `DRAFT` — missing attested EUDR date, demoing `422` gate).
3. **Hambela Tadesse Family Estate** (`FARMER_EXPORTER_2HA_EXEMPT`, Oromia–Guji–Hambela Wamena)
   - License: `ECTA-FE-2025-0114`, capital `ETB 0` (exempt), `has_ecta_certified_lab: false` (pairs with external lab report `LAB-ECTA-AA-019`!), `farm_deed_ref: 'ORM-GUJ-HMB-2024-882'`, `verified_farm_area_x100: 275` (`2.75 ha >= 2.00 ha`), `exemption_verified_by_ops: true`, expires `+18 mo`, `VERIFIED`.
   - Producer: **Hambela Buku Farm** (Hambela Wamena, Guji Zone), elevation `2,150–2,320 m`, cultivars `['74112', 'Guji Heirloom']`, `2.75 ha`.
   - EUDR Polygon (closed ring inside Hambela `~5.979°N, 38.919°E`):
     `[[[38.9185,5.9785],[38.9200,5.9785],[38.9200,5.9800],[38.9185,5.9800],[38.9185,5.9785]]]` (`~2.75 ha`).
   - Lots: (a) **Hambela Buku G1 Anaerobic Natural** (`89.00` SCA, `11.00%` moisture, `G1`, FOB `$12.40/kg`, roasted `1,750 ETB/kg`, `25` bags, `120 kg` roasted, `PUBLISHED`, strawberry/rose/mango).

### B. Buyers, Ops, Subscriptions, FX Quote & Sample Orders
- **Addis Cafes (`BUYER_CAFE`):** `Bole Atlas Espresso Bar` (Addis Ababa, active `ADDIS_ROASTER_SAAS_2500_ETB` reorder history), `Kazanchis Third Wave Cafe`, `Sarbet Morning Roast` (3 realistic Addis cafe buyer orgs).
- **International Buyers (`BUYER_INTL`):** `Nordic Light Roasters` (Stockholm, SE) and `Pacific Coast Micro-Roast` (Portland, US).
- **Ops (`OPS_ADMIN`):** `KaffaFlow Operations` (`ops@kaffaflow.local`, dev-only password read from `SEED_DEMO_PASSWORD` env, never hardcoded prod credential).
- **FX Quote:** `CBE_OFFICIAL` indicative seed (`buy: 161_460_000n`, `sell: 164_690_000n`, `anchor: 165_000_000n`, fresh window in seed).
- **Sample Orders (exercising all 3 lanes + balanced `ledger_entries`):**
  1. `A_LOCAL_ETB` (Chapa sandbox, `ADD_SAAS_0_PCT`, `feePayer: 'buyer'`, `15 kg × 1,500 ETB = 22,500 ETB` → `2,307,693n` total, `verified_paid`).
  2. `A_LOCAL_ETB` (Telebirr mock, `ADD_TX_3_5_PCT`, `10 kg × 1,650 ETB = 16,500 ETB`, `pending_payment`).
  3. `B1_SAMPLE_USD` (Stripe sandbox fixture, `$150.00` = `15,000n`, `platform_fee: 675n`, `verified_paid` seed fixture even with `ENABLE_STRIPE_USD=false`).
  4. `B2_GREEN_LOT` (Wire, 5 bags = `300 kg × $10.50 = $3,150.00` = `315,000n`, `awaiting_bank_confirm` with sample `bank_wire_proofs` row ready for `OPS_ADMIN` verify demo).
  5. `B2_GREEN_LOT` (Wire, 15 bags = `900 kg × $11.20 = $10,080.00` = `1,008,000n`, `verified_paid` with NBE `50/50` split `504,000n` retained / `504,000n` converted + `4.5%` platform AR `45,360n`).
- **Reorder Schedules:** 2 active schedules (`14d` Telegram reminder + `21d` SMS reminder) with 1 already due (`next_due_at < now`) for cron testing.

---

## 6. API Route Map & Stage 3 Hooks

**Uniform Error Envelope:** `{ "error": { "code": "UPPER_SNAKE", "message": "...", "requestId": "uuid", "details": ... } }`  
**Auth legend:** `PUB` = public, `AUTH` = any signed-in org, `EXP` = `ROASTER_EXPORTER`/`OPS_ADMIN`, `OPS` = `OPS_ADMIN`, `CRON` = `Authorization: Bearer <CRON_SECRET>`, `SIG` = raw-body provider signature.  
**Rate limits (Upstash sliding window / mem fallback):** auth `10/min/IP`, checkout/mutations `30/min/org`, public reads `120/min/IP`, webhooks `300/min/IP`, events `60/min/IP`.

| Route | Methods | Auth | Contract / Gate / Stage 3 Hook |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | `PUB` | DB `SELECT 1`, Redis/cache status, `stripeUsdEnabled` boolean (no secrets). |
| `/api/auth/register` · `/login` · `/logout` · `/me` | `POST` / `GET` | `PUB` / `AUTH` | Zod validation, `scrypt`, HttpOnly signed cookie, `token_version` bump on logout. |
| `/api/origins` · `/api/origins/[region]` | `GET` | `PUB` | ISR-friendly (`s-maxage=300`) origin summaries + published lots for SEO JSON-LD pages. |
| `/api/lots` | `GET`, `POST` | `PUB` / `EXP` | `GET` lists `PUBLISHED` lots (cursor pagination, filters: `region`, `process`, `minSca`, `grade`); `POST` creates `DRAFT`. |
| `/api/lots/[id]` | `GET`, `PATCH` | `PUB*` / `EXP` | Non-published lots strictly `requireOrgScope`; `PATCH` blocks edits to published financial fields. |
| `/api/lots/[id]/publish` | `POST` | `EXP` | Runs **`license-gate.ts`** (`422 LICENSE_GATE_BLOCKED` on expired/unverified/missing lab without `>=2ha` exemption). |
| `/api/lots/[id]/cupping-reports` | `GET`, `POST` | `PUB*` / `EXP` | Attaches lab certificate + Q-Grader ID + SCA breakdown (`80..100` specialty display badge). |
| `/api/lots/[id]/eudr` | `GET`, `PUT` | `PUB*` / `EXP` | `PUT` stores GeoJSON & validates (`422`); **`GET` exports signed dossier JSON** (blocked with `422 INVALID_EUDR_POLYGON` if invalid/unattested). Emits **`eudr_generated`** PostHog event. |
| `/api/licenses` · `/api/licenses/[id]/verify` | `GET`, `POST`, `PATCH` | `EXP` / `OPS` | Org-scoped submission; only `OPS_ADMIN` sets `VERIFIED` or `exemption_verified_by_ops`. |
| `/api/fx-quotes/current` | `GET` | `PUB` | Returns active `<=15min` quote (Redis-cached `60s`), `expiresAt`, `source`. |
| `/api/orders` | `GET`, `POST` | `AUTH` | `GET` org-scoped; `POST` requires `Idempotency-Key`, recomputes totals via `pricing.ts`, checks FX (`409 STALE_FX`), inserts `orders` + `order_items` atomically. |
| `/api/orders/[id]` | `GET` | `AUTH` | Strict `requireOrgScope` (`buyer_org_id` or `seller_org_id` or `OPS_ADMIN`; foreign ID returns `404`). |
| `/api/orders/[id]/payments` | `POST` | `AUTH` | Requires `Idempotency-Key`, dispatches `PaymentRailAdapter`; enforces `ENABLE_STRIPE_USD` + blocks `B2_GREEN_LOT` on Stripe (`422`). |
| `/api/orders/[id]/wire-proof` | `POST` | `AUTH` | Records MT103/proof metadata (`<=10MB`, PDF/JPG/PNG); order stays `awaiting_bank_confirm`. |
| `/api/orders/[id]/wire-verify` | `POST` | `OPS` | Manual approve/reject, NBE `50/50` log + optional `FXD/04/2026` hedge ref, balanced journals + `audit_logs`. |
| `/api/orders/[id]/invoice` | `GET` | `AUTH` | Accountant-ready ETB/USD breakdown + NBE retention & FX snapshot JSON (zero raw PII leak). |
| `/api/subscriptions` | `GET`, `POST` | `EXP` | Toggles `ADDIS_ROASTER_SAAS_2500_ETB` vs `ADDIS_TX_3_5_PCT` tier (effective next billing period). |
| `/api/webhooks/chapa` | `POST` | `SIG` | Raw body `x-chapa-signature`/`chapa-signature` HMAC + S2S `/v1/transaction/verify` + `webhook-processor.ts`. |
| `/api/webhooks/telebirr` | `POST` | `SIG` | Raw body `RSA-SHA256` + `queryOrder` S2S verify + `webhook-processor.ts`. |
| `/api/webhooks/stripe` | `POST` | `SIG` | Raw body `Stripe-Signature` (`503` if `ENABLE_STRIPE_USD!=='true'`), emits **`sample_paid`** on `checkout.session.completed`. |
| `/api/reorders` · `/api/reorders/[id]` | `GET`, `POST`, `PATCH`, `DELETE` | `AUTH` | Org-scoped cafe reorder cadence CRM (`telegram \| sms \| email`). |
| `/api/cron/reorders` | `POST` | `CRON` | Finds due `reorder_schedules`, enqueues `reorder.remind` into `outbox_events` (deduped per `scheduleId:YYYY-MM-DD`), advances `next_due_at`, emits **`reorder_sent`**. |
| `/api/cron/reconcile` | `POST` | `CRON` | Polls stuck `pending` PSP intents (`>10m`), re-runs S2S verify, drains `outbox_events` (backoff + DLQ after `5` attempts), logs mismatches. |
| `/api/events` | `POST` | `PUB` | Allowlisted Stage 3 PostHog server relay (`lot_viewed`, `sample_paid`, `eudr_generated`, `reorder_sent`, `checkout_started`, `wire_proof_uploaded`); strips PII, writes `outbox_events` (`posthog.capture`). |

**Observability Hooks:** Every route attaches `x-request-id`, emits structured JSON log (`level`, `requestId`, `orgId`, `route`, `status`, `durationMs`, redacted secrets), and increments custom metrics (`webhook_verify_fail`, `webhook_mismatch_quarantine`, `fx_drift_reject`, `license_gate_block`, `eudr_block`, `checkout_err`, `cron_outbox_dlq`).
