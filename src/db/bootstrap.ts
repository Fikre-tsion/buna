/**
 * Idempotent PostgreSQL / PGlite DDL + PL/pgSQL integrity triggers.
 * Executed automatically in dev/test PGlite mode and reusable in deployment checks.
 */
export const BOOTSTRAP_SQL = `
DO $$ BEGIN
  CREATE TYPE currency AS ENUM ('ETB','USD');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE org_type AS ENUM ('BUYER_CAFE','BUYER_INTL','ROASTER_EXPORTER','PLATFORM_OPS');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('BUYER_CAFE','BUYER_INTL','ROASTER_EXPORTER','OPS_ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE license_type AS ENUM ('CORPORATE_EXPORTER','FARMER_EXPORTER_2HA_EXEMPT','DOMESTIC_ROASTER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE verification_status AS ENUM ('PENDING','VERIFIED','REJECTED','EXPIRED','SUSPENDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE coffee_process AS ENUM ('WASHED','NATURAL','HONEY','ANAEROBIC');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE lot_status AS ENUM ('DRAFT','PUBLISHED','RESERVED','SOLD_OUT','ARCHIVED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE lane AS ENUM ('A_LOCAL_ETB','B1_SAMPLE_USD','B1_EUDR_USD','B1_SAAS_USD','B2_GREEN_LOT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_provider AS ENUM ('chapa','telebirr','stripe','bank_wire');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE order_status AS ENUM ('draft','pending_payment','awaiting_bank_confirm','verified_paid','quarantined_mismatch','fulfilling','fulfilled','cancelled','refunded','disputed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE intent_status AS ENUM ('created','redirect_ready','pending','succeeded','failed','expired','quarantined','refunded','disputed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE fee_payer AS ENUM ('merchant','buyer');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE pricing_tier AS ENUM ('ADD_SAAS_0_PCT','ADD_TX_3_5_PCT','GLOBAL_STD_4_5_PCT','PREEXISTING_0_PCT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE subscription_status AS ENUM ('active','past_due','paused','cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE ledger_account AS ENUM (
    'psp_clearing_etb','psp_clearing_usd',
    'merchant_settlement_payable_etb','merchant_settlement_payable_usd',
    'psp_fee_payable_etb','psp_fee_payable_usd',
    'platform_fee_revenue_etb','platform_fee_revenue_usd',
    'platform_ar_usd','platform_ar_etb',
    'saas_revenue_etb','saas_revenue_usd',
    'wire_memo_receivable_usd','exporter_fx_retention_memo_usd','exporter_etb_conversion_memo_usd',
    'rounding_variance_etb','rounding_variance_usd'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE reorder_channel AS ENUM ('telegram','sms','email');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  legal_name text NOT NULL,
  org_type org_type NOT NULL,
  country_code char(2) NOT NULL,
  default_currency currency NOT NULL,
  pricing_tier pricing_tier NOT NULL,
  tin_number text,
  phone_e164 text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS organizations_slug_uq ON organizations (slug);
CREATE INDEX IF NOT EXISTS organizations_type_country_idx ON organizations (org_type, country_code);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  email text NOT NULL,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  phone_e164 text,
  role user_role NOT NULL,
  token_version integer NOT NULL DEFAULT 1,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase_chk CHECK (email = lower(email))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (email);
CREATE INDEX IF NOT EXISTS users_org_role_idx ON users (org_id, role);

CREATE TABLE IF NOT EXISTS producers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  region text NOT NULL,
  woreda text NOT NULL,
  washing_station text,
  farm_area_hectares_x100 integer NOT NULL,
  elevation_min_m integer NOT NULL,
  elevation_max_m integer NOT NULL,
  cultivars text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT producers_org_name_uq UNIQUE (org_id, name),
  CONSTRAINT producers_farm_area_nonneg_chk CHECK (farm_area_hectares_x100 >= 0),
  CONSTRAINT producers_elevation_chk CHECK (elevation_max_m >= elevation_min_m AND elevation_min_m > 0)
);
CREATE INDEX IF NOT EXISTS producers_region_woreda_idx ON producers (region, woreda);

CREATE TABLE IF NOT EXISTS exporter_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  license_type license_type NOT NULL,
  license_number text NOT NULL,
  paid_capital_etb_minor bigint NOT NULL,
  has_ecta_certified_lab boolean NOT NULL DEFAULT false,
  ecta_lab_cert_id text,
  assigned_q_grader_id text,
  farm_deed_ref text,
  verified_farm_area_x100 integer,
  exemption_verified_by_ops boolean NOT NULL DEFAULT false,
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status verification_status NOT NULL DEFAULT 'PENDING',
  verified_by_user_id uuid REFERENCES users(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exporter_licenses_capital_nonneg_chk CHECK (paid_capital_etb_minor >= 0),
  CONSTRAINT exporter_licenses_dates_chk CHECK (expires_at > issued_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS exporter_licenses_number_uq ON exporter_licenses (license_number);
CREATE INDEX IF NOT EXISTS exporter_licenses_org_status_exp_idx ON exporter_licenses (org_id, status, expires_at);

CREATE TABLE IF NOT EXISTS coffee_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  producer_id uuid NOT NULL REFERENCES producers(id),
  exporter_license_id uuid NOT NULL REFERENCES exporter_licenses(id),
  slug text NOT NULL,
  title text NOT NULL,
  origin_region text NOT NULL,
  woreda text NOT NULL,
  harvest_year integer NOT NULL,
  process coffee_process NOT NULL,
  grade text NOT NULL,
  screen_size text NOT NULL,
  moisture_bps integer NOT NULL,
  cultivars text[] NOT NULL,
  fob_usd_per_kg_minor bigint NOT NULL,
  roasted_etb_per_kg_minor bigint NOT NULL,
  sample_box_usd_minor bigint NOT NULL DEFAULT 15000,
  eudr_dossier_usd_minor bigint NOT NULL DEFAULT 25000,
  bag_weight_kg integer NOT NULL DEFAULT 60,
  stock_bags integer NOT NULL,
  stock_roasted_kg integer NOT NULL,
  status lot_status NOT NULL DEFAULT 'DRAFT',
  tasting_notes text[] NOT NULL,
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coffee_lots_prices_stock_chk CHECK (
    fob_usd_per_kg_minor > 0 AND roasted_etb_per_kg_minor > 0
    AND sample_box_usd_minor > 0 AND eudr_dossier_usd_minor > 0
    AND stock_bags >= 0 AND stock_roasted_kg >= 0 AND bag_weight_kg > 0
  ),
  CONSTRAINT coffee_lots_moisture_chk CHECK (moisture_bps BETWEEN 800 AND 1400)
);
CREATE UNIQUE INDEX IF NOT EXISTS coffee_lots_slug_uq ON coffee_lots (slug);
CREATE INDEX IF NOT EXISTS coffee_lots_status_region_year_idx ON coffee_lots (status, origin_region, harvest_year);
CREATE INDEX IF NOT EXISTS coffee_lots_status_published_idx ON coffee_lots (status, published_at);
CREATE INDEX IF NOT EXISTS coffee_lots_org_status_idx ON coffee_lots (org_id, status);

CREATE TABLE IF NOT EXISTS eudr_passports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id uuid NOT NULL REFERENCES coffee_lots(id),
  org_id uuid NOT NULL REFERENCES organizations(id),
  producer_id uuid NOT NULL REFERENCES producers(id),
  geojson_polygon jsonb NOT NULL,
  area_hectares_x100 integer NOT NULL,
  centroid_lat_e6 integer NOT NULL,
  centroid_lon_e6 integer NOT NULL,
  deforestation_free_attested boolean NOT NULL DEFAULT false,
  attestation_date timestamptz,
  sha256_digest char(64),
  validation_status verification_status NOT NULL DEFAULT 'PENDING',
  last_error_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT eudr_passports_area_pos_chk CHECK (area_hectares_x100 > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS eudr_passports_lot_uq ON eudr_passports (lot_id);
CREATE INDEX IF NOT EXISTS eudr_passports_org_status_idx ON eudr_passports (org_id, validation_status);

CREATE TABLE IF NOT EXISTS cupping_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id uuid NOT NULL REFERENCES coffee_lots(id),
  org_id uuid NOT NULL REFERENCES organizations(id),
  lab_cert_id text NOT NULL,
  q_grader_id text NOT NULL,
  q_grader_name text NOT NULL,
  sca_score_x100 integer NOT NULL,
  fragrance_x100 integer NOT NULL,
  flavor_x100 integer NOT NULL,
  aftertaste_x100 integer NOT NULL,
  acidity_x100 integer NOT NULL,
  body_x100 integer NOT NULL,
  balance_x100 integer NOT NULL,
  uniformity_x100 integer NOT NULL,
  clean_cup_x100 integer NOT NULL,
  sweetness_x100 integer NOT NULL,
  overall_x100 integer NOT NULL,
  moisture_bps integer NOT NULL,
  defect_count_primary integer NOT NULL DEFAULT 0,
  defect_count_secondary integer NOT NULL DEFAULT 0,
  cupped_at timestamptz NOT NULL,
  report_pdf_sha256 char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cupping_reports_sca_chk CHECK (sca_score_x100 BETWEEN 5000 AND 10000)
);
CREATE INDEX IF NOT EXISTS cupping_reports_lot_cupped_idx ON cupping_reports (lot_id, cupped_at);
CREATE INDEX IF NOT EXISTS cupping_reports_org_lab_idx ON cupping_reports (org_id, lab_cert_id);

CREATE TABLE IF NOT EXISTS fx_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL,
  base_currency char(3) NOT NULL DEFAULT 'USD',
  quote_currency char(3) NOT NULL DEFAULT 'ETB',
  buy_rate_micros bigint NOT NULL,
  sell_rate_micros bigint NOT NULL,
  anchor_rate_micros bigint NOT NULL,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CONSTRAINT fx_quotes_rates_chk CHECK (buy_rate_micros > 0 AND sell_rate_micros >= buy_rate_micros AND expires_at > fetched_at)
);
CREATE INDEX IF NOT EXISTS fx_quotes_pair_fetched_idx ON fx_quotes (base_currency, quote_currency, fetched_at);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL,
  buyer_org_id uuid NOT NULL REFERENCES organizations(id),
  seller_org_id uuid NOT NULL REFERENCES organizations(id),
  created_by_user_id uuid NOT NULL REFERENCES users(id),
  lane lane NOT NULL,
  currency currency NOT NULL,
  status order_status NOT NULL DEFAULT 'draft',
  subtotal_minor bigint NOT NULL,
  platform_fee_minor bigint NOT NULL,
  psp_fee_minor bigint NOT NULL,
  fee_payer fee_payer NOT NULL DEFAULT 'buyer',
  total_minor bigint NOT NULL,
  pricing_tier_snapshot pricing_tier NOT NULL,
  fx_quote_id uuid REFERENCES fx_quotes(id),
  fx_rate_micros_snapshot bigint,
  is_preexisting_link boolean NOT NULL DEFAULT false,
  idempotency_key text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_buyer_idem_uq UNIQUE (buyer_org_id, idempotency_key),
  CONSTRAINT orders_id_lane_uq UNIQUE (id, lane),
  CONSTRAINT orders_lane_currency_chk CHECK ((lane = 'A_LOCAL_ETB' AND currency = 'ETB') OR (lane <> 'A_LOCAL_ETB' AND currency = 'USD')),
  CONSTRAINT orders_amounts_chk CHECK (subtotal_minor > 0 AND platform_fee_minor >= 0 AND psp_fee_minor >= 0 AND total_minor >= subtotal_minor)
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_number_uq ON orders (order_number);
CREATE INDEX IF NOT EXISTS orders_buyer_created_idx ON orders (buyer_org_id, created_at);
CREATE INDEX IF NOT EXISTS orders_seller_status_created_idx ON orders (seller_org_id, status, created_at);
CREATE INDEX IF NOT EXISTS orders_status_updated_idx ON orders (status, updated_at);

CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  lot_id uuid REFERENCES coffee_lots(id),
  item_type text NOT NULL,
  title_snapshot text NOT NULL,
  quantity integer NOT NULL,
  unit_price_minor bigint NOT NULL,
  line_total_minor bigint NOT NULL,
  currency currency NOT NULL,
  CONSTRAINT order_items_totals_chk CHECK (quantity > 0 AND unit_price_minor >= 0 AND line_total_minor = unit_price_minor * quantity),
  CONSTRAINT order_items_type_chk CHECK (item_type IN ('ROASTED_KG','GREEN_BAG','SAMPLE_BOX','EUDR_DOSSIER','SAAS_MONTH'))
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE TABLE IF NOT EXISTS payment_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  lane lane NOT NULL,
  provider payment_provider NOT NULL,
  provider_tx_ref text NOT NULL,
  provider_payment_id text,
  checkout_url text,
  amount_minor bigint NOT NULL,
  currency currency NOT NULL,
  status intent_status NOT NULL DEFAULT 'created',
  idempotency_key text NOT NULL,
  fee_payer fee_payer NOT NULL,
  estimated_psp_fee_minor bigint NOT NULL DEFAULT 0,
  actual_psp_fee_minor bigint,
  raw_provider_status text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_intents_order_lane_fk FOREIGN KEY (order_id, lane) REFERENCES orders(id, lane),
  CONSTRAINT payment_intents_provider_tx_uq UNIQUE (provider, provider_tx_ref),
  CONSTRAINT payment_intents_order_idem_uq UNIQUE (order_id, idempotency_key),
  CONSTRAINT payment_intents_stripe_lane_chk CHECK (provider <> 'stripe' OR lane IN ('B1_SAMPLE_USD','B1_EUDR_USD','B1_SAAS_USD')),
  CONSTRAINT payment_intents_wire_lane_chk CHECK (provider <> 'bank_wire' OR lane IN ('A_LOCAL_ETB','B2_GREEN_LOT')),
  CONSTRAINT payment_intents_amount_pos_chk CHECK (amount_minor > 0)
);
CREATE INDEX IF NOT EXISTS payment_intents_status_updated_idx ON payment_intents (status, updated_at);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id uuid NOT NULL,
  order_id uuid REFERENCES orders(id),
  payment_intent_id uuid REFERENCES payment_intents(id),
  org_id uuid NOT NULL REFERENCES organizations(id),
  account ledger_account NOT NULL,
  currency currency NOT NULL,
  debit_minor bigint NOT NULL DEFAULT 0,
  credit_minor bigint NOT NULL DEFAULT 0,
  entry_type text NOT NULL,
  memo text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_entries_xor_chk CHECK (debit_minor >= 0 AND credit_minor >= 0 AND ((debit_minor > 0) <> (credit_minor > 0))),
  CONSTRAINT ledger_entries_type_chk CHECK (entry_type IN ('PAYMENT_SETTLED','PLATFORM_FEE','WIRE_NBE_MEMO','SAAS_INVOICE','REFUND','RECON_ADJ'))
);
CREATE INDEX IF NOT EXISTS ledger_entries_journal_idx ON ledger_entries (journal_id);
CREATE INDEX IF NOT EXISTS ledger_entries_org_curr_created_idx ON ledger_entries (org_id, currency, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_intent_acct_type_uq
  ON ledger_entries (payment_intent_id, account, entry_type)
  WHERE payment_intent_id IS NOT NULL AND entry_type IN ('PAYMENT_SETTLED','WIRE_NBE_MEMO','PLATFORM_FEE');

CREATE TABLE IF NOT EXISTS webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider payment_provider NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  signature_valid boolean NOT NULL,
  payload_sha256 char(64) NOT NULL,
  raw_payload jsonb NOT NULL,
  processing_status text NOT NULL DEFAULT 'received',
  error_code text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT webhook_events_provider_event_uq UNIQUE (provider, provider_event_id),
  CONSTRAINT webhook_events_status_chk CHECK (processing_status IN ('received','processed','ignored_duplicate','quarantined_mismatch','failed'))
);
CREATE INDEX IF NOT EXISTS webhook_events_status_received_idx ON webhook_events (processing_status, received_at);

CREATE TABLE IF NOT EXISTS bank_wire_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  payment_intent_id uuid NOT NULL REFERENCES payment_intents(id),
  wire_reference text NOT NULL,
  settlement_method text NOT NULL,
  buyer_bank_name text NOT NULL,
  swift_mt103_ref text,
  beneficiary_bank_et text NOT NULL,
  proof_object_key text,
  proof_sha256 char(64),
  proof_mime text,
  proof_bytes integer,
  submitted_by_user_id uuid NOT NULL REFERENCES users(id),
  verification_status verification_status NOT NULL DEFAULT 'PENDING',
  verified_by_ops_user_id uuid REFERENCES users(id),
  verified_at timestamptz,
  rejection_reason text,
  nbe_fx_retained_usd_minor bigint,
  nbe_etb_converted_usd_minor bigint,
  nbe_conversion_rate_micros bigint,
  nbe_etb_credited_minor bigint,
  fxd_04_2026_hedge_ref text,
  bank_credit_value_date timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_wire_proofs_method_chk CHECK (settlement_method IN ('WIRE','CAD','LC')),
  CONSTRAINT bank_wire_proofs_mime_chk CHECK (proof_mime IS NULL OR proof_mime IN ('application/pdf','image/jpeg','image/png')),
  CONSTRAINT bank_wire_proofs_bytes_chk CHECK (proof_bytes IS NULL OR (proof_bytes BETWEEN 1 AND 5242880)),
  CONSTRAINT bank_wire_proofs_nbe_chk CHECK (nbe_fx_retained_usd_minor IS NULL OR (nbe_fx_retained_usd_minor >= 0 AND nbe_etb_converted_usd_minor >= 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_wire_proofs_ref_uq
  ON bank_wire_proofs (wire_reference)
  WHERE verification_status <> 'REJECTED';
CREATE INDEX IF NOT EXISTS bank_wire_proofs_order_created_idx ON bank_wire_proofs (order_id, created_at);
CREATE INDEX IF NOT EXISTS bank_wire_proofs_status_created_idx ON bank_wire_proofs (verification_status, created_at);

CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  plan_code text NOT NULL,
  currency currency NOT NULL,
  monthly_fee_minor bigint NOT NULL,
  tx_fee_bps integer NOT NULL,
  status subscription_status NOT NULL,
  current_period_start timestamptz NOT NULL,
  current_period_end timestamptz NOT NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  external_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscriptions_fees_chk CHECK (monthly_fee_minor >= 0 AND tx_fee_bps BETWEEN 0 AND 1000)
);
CREATE INDEX IF NOT EXISTS subscriptions_org_status_idx ON subscriptions (org_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_org_active_uq ON subscriptions (org_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS reorder_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_org_id uuid NOT NULL REFERENCES organizations(id),
  seller_org_id uuid NOT NULL REFERENCES organizations(id),
  lot_id uuid NOT NULL REFERENCES coffee_lots(id),
  cadence_days integer NOT NULL,
  default_quantity integer NOT NULL,
  channel reorder_channel NOT NULL,
  contact_target text NOT NULL,
  next_due_at timestamptz NOT NULL,
  last_reminded_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reorder_schedules_cadence_qty_chk CHECK (cadence_days BETWEEN 7 AND 180 AND default_quantity > 0)
);
CREATE INDEX IF NOT EXISTS reorder_schedules_active_due_idx ON reorder_schedules (active, next_due_at);
CREATE INDEX IF NOT EXISTS reorder_schedules_buyer_org_idx ON reorder_schedules (buyer_org_id);
CREATE INDEX IF NOT EXISTS reorder_schedules_seller_org_idx ON reorder_schedules (seller_org_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES users(id),
  actor_org_id uuid REFERENCES organizations(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  request_id text NOT NULL,
  ip_hash char(64),
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_entity_created_idx ON audit_logs (entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_org_created_idx ON audit_logs (actor_org_id, created_at);

CREATE TABLE IF NOT EXISTS outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic text NOT NULL,
  dedupe_key text NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending',
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz,
  CONSTRAINT outbox_events_status_chk CHECK (status IN ('pending','dispatched','dead_letter'))
);
CREATE UNIQUE INDEX IF NOT EXISTS outbox_events_dedupe_uq ON outbox_events (dedupe_key);
CREATE INDEX IF NOT EXISTS outbox_events_status_next_idx ON outbox_events (status, next_attempt_at);

-- Immutable append-only trigger for ledger_entries and audit_logs
CREATE OR REPLACE FUNCTION kaffaflow_prevent_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ledger_entries_no_update_delete ON ledger_entries;
CREATE TRIGGER ledger_entries_no_update_delete
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION kaffaflow_prevent_mutation();

DROP TRIGGER IF EXISTS audit_logs_no_update_delete ON audit_logs;
CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION kaffaflow_prevent_mutation();

-- Deferrable double-entry journal balance check per (journal_id, currency)
CREATE OR REPLACE FUNCTION kaffaflow_assert_journal_balanced()
RETURNS trigger AS $$
DECLARE
  v_debit bigint;
  v_credit bigint;
BEGIN
  SELECT COALESCE(SUM(debit_minor), 0), COALESCE(SUM(credit_minor), 0)
    INTO v_debit, v_credit
    FROM ledger_entries
   WHERE journal_id = NEW.journal_id
     AND currency = NEW.currency;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'Unbalanced journal % (%): debit=% credit=%',
      NEW.journal_id, NEW.currency, v_debit, v_credit
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ledger_entries_balance_chk ON ledger_entries;
CREATE CONSTRAINT TRIGGER ledger_entries_balance_chk
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION kaffaflow_assert_journal_balanced();
`;
