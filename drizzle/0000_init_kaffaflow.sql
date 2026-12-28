CREATE TYPE "public"."coffee_process" AS ENUM('WASHED', 'NATURAL', 'HONEY', 'ANAEROBIC');--> statement-breakpoint
CREATE TYPE "public"."currency" AS ENUM('ETB', 'USD');--> statement-breakpoint
CREATE TYPE "public"."fee_payer" AS ENUM('merchant', 'buyer');--> statement-breakpoint
CREATE TYPE "public"."intent_status" AS ENUM('created', 'redirect_ready', 'pending', 'succeeded', 'failed', 'expired', 'quarantined', 'refunded', 'disputed');--> statement-breakpoint
CREATE TYPE "public"."lane" AS ENUM('A_LOCAL_ETB', 'B1_SAMPLE_USD', 'B1_EUDR_USD', 'B1_SAAS_USD', 'B2_GREEN_LOT');--> statement-breakpoint
CREATE TYPE "public"."ledger_account" AS ENUM('psp_clearing_etb', 'psp_clearing_usd', 'merchant_settlement_payable_etb', 'merchant_settlement_payable_usd', 'psp_fee_payable_etb', 'psp_fee_payable_usd', 'platform_fee_revenue_etb', 'platform_fee_revenue_usd', 'platform_ar_usd', 'platform_ar_etb', 'saas_revenue_etb', 'saas_revenue_usd', 'wire_memo_receivable_usd', 'exporter_fx_retention_memo_usd', 'exporter_etb_conversion_memo_usd', 'rounding_variance_etb', 'rounding_variance_usd');--> statement-breakpoint
CREATE TYPE "public"."license_type" AS ENUM('CORPORATE_EXPORTER', 'FARMER_EXPORTER_2HA_EXEMPT', 'DOMESTIC_ROASTER');--> statement-breakpoint
CREATE TYPE "public"."lot_status" AS ENUM('DRAFT', 'PUBLISHED', 'RESERVED', 'SOLD_OUT', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('draft', 'pending_payment', 'awaiting_bank_confirm', 'verified_paid', 'quarantined_mismatch', 'fulfilling', 'fulfilled', 'cancelled', 'refunded', 'disputed');--> statement-breakpoint
CREATE TYPE "public"."org_type" AS ENUM('BUYER_CAFE', 'BUYER_INTL', 'ROASTER_EXPORTER', 'PLATFORM_OPS');--> statement-breakpoint
CREATE TYPE "public"."payment_provider" AS ENUM('chapa', 'telebirr', 'stripe', 'bank_wire');--> statement-breakpoint
CREATE TYPE "public"."pricing_tier" AS ENUM('ADD_SAAS_0_PCT', 'ADD_TX_3_5_PCT', 'GLOBAL_STD_4_5_PCT', 'PREEXISTING_0_PCT');--> statement-breakpoint
CREATE TYPE "public"."reorder_channel" AS ENUM('telegram', 'sms', 'email');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('active', 'past_due', 'paused', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('BUYER_CAFE', 'BUYER_INTL', 'ROASTER_EXPORTER', 'OPS_ADMIN');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_org_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"request_id" text NOT NULL,
	"ip_hash" char(64),
	"before_json" jsonb,
	"after_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_wire_proofs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"payment_intent_id" uuid NOT NULL,
	"wire_reference" text NOT NULL,
	"settlement_method" text NOT NULL,
	"buyer_bank_name" text NOT NULL,
	"swift_mt103_ref" text,
	"beneficiary_bank_et" text NOT NULL,
	"proof_object_key" text,
	"proof_sha256" char(64),
	"proof_mime" text,
	"proof_bytes" integer,
	"submitted_by_user_id" uuid NOT NULL,
	"verification_status" "verification_status" DEFAULT 'PENDING' NOT NULL,
	"verified_by_ops_user_id" uuid,
	"verified_at" timestamp with time zone,
	"rejection_reason" text,
	"nbe_fx_retained_usd_minor" bigint,
	"nbe_etb_converted_usd_minor" bigint,
	"nbe_conversion_rate_micros" bigint,
	"nbe_etb_credited_minor" bigint,
	"fxd_04_2026_hedge_ref" text,
	"bank_credit_value_date" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_wire_proofs_method_chk" CHECK ("bank_wire_proofs"."settlement_method" IN ('WIRE','CAD','LC')),
	CONSTRAINT "bank_wire_proofs_mime_chk" CHECK ("bank_wire_proofs"."proof_mime" IS NULL OR "bank_wire_proofs"."proof_mime" IN ('application/pdf','image/jpeg','image/png')),
	CONSTRAINT "bank_wire_proofs_bytes_chk" CHECK ("bank_wire_proofs"."proof_bytes" IS NULL OR ("bank_wire_proofs"."proof_bytes" BETWEEN 1 AND 5242880)),
	CONSTRAINT "bank_wire_proofs_nbe_chk" CHECK ("bank_wire_proofs"."nbe_fx_retained_usd_minor" IS NULL OR ("bank_wire_proofs"."nbe_fx_retained_usd_minor" >= 0 AND "bank_wire_proofs"."nbe_etb_converted_usd_minor" >= 0))
);
--> statement-breakpoint
CREATE TABLE "coffee_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"producer_id" uuid NOT NULL,
	"exporter_license_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"origin_region" text NOT NULL,
	"woreda" text NOT NULL,
	"harvest_year" integer NOT NULL,
	"process" "coffee_process" NOT NULL,
	"grade" text NOT NULL,
	"screen_size" text NOT NULL,
	"moisture_bps" integer NOT NULL,
	"cultivars" text[] NOT NULL,
	"fob_usd_per_kg_minor" bigint NOT NULL,
	"roasted_etb_per_kg_minor" bigint NOT NULL,
	"sample_box_usd_minor" bigint DEFAULT 15000 NOT NULL,
	"eudr_dossier_usd_minor" bigint DEFAULT 25000 NOT NULL,
	"bag_weight_kg" integer DEFAULT 60 NOT NULL,
	"stock_bags" integer NOT NULL,
	"stock_roasted_kg" integer NOT NULL,
	"status" "lot_status" DEFAULT 'DRAFT' NOT NULL,
	"tasting_notes" text[] NOT NULL,
	"published_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coffee_lots_prices_stock_chk" CHECK ("coffee_lots"."fob_usd_per_kg_minor" > 0 AND "coffee_lots"."roasted_etb_per_kg_minor" > 0 AND "coffee_lots"."sample_box_usd_minor" > 0 AND "coffee_lots"."eudr_dossier_usd_minor" > 0 AND "coffee_lots"."stock_bags" >= 0 AND "coffee_lots"."stock_roasted_kg" >= 0 AND "coffee_lots"."bag_weight_kg" > 0),
	CONSTRAINT "coffee_lots_moisture_chk" CHECK ("coffee_lots"."moisture_bps" BETWEEN 800 AND 1400)
);
--> statement-breakpoint
CREATE TABLE "cupping_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lot_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"lab_cert_id" text NOT NULL,
	"q_grader_id" text NOT NULL,
	"q_grader_name" text NOT NULL,
	"sca_score_x100" integer NOT NULL,
	"fragrance_x100" integer NOT NULL,
	"flavor_x100" integer NOT NULL,
	"aftertaste_x100" integer NOT NULL,
	"acidity_x100" integer NOT NULL,
	"body_x100" integer NOT NULL,
	"balance_x100" integer NOT NULL,
	"uniformity_x100" integer NOT NULL,
	"clean_cup_x100" integer NOT NULL,
	"sweetness_x100" integer NOT NULL,
	"overall_x100" integer NOT NULL,
	"moisture_bps" integer NOT NULL,
	"defect_count_primary" integer DEFAULT 0 NOT NULL,
	"defect_count_secondary" integer DEFAULT 0 NOT NULL,
	"cupped_at" timestamp with time zone NOT NULL,
	"report_pdf_sha256" char(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cupping_reports_sca_chk" CHECK ("cupping_reports"."sca_score_x100" BETWEEN 5000 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "eudr_passports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lot_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"producer_id" uuid NOT NULL,
	"geojson_polygon" jsonb NOT NULL,
	"area_hectares_x100" integer NOT NULL,
	"centroid_lat_e6" integer NOT NULL,
	"centroid_lon_e6" integer NOT NULL,
	"deforestation_free_attested" boolean DEFAULT false NOT NULL,
	"attestation_date" timestamp with time zone,
	"sha256_digest" char(64),
	"validation_status" "verification_status" DEFAULT 'PENDING' NOT NULL,
	"last_error_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eudr_passports_area_pos_chk" CHECK ("eudr_passports"."area_hectares_x100" > 0)
);
--> statement-breakpoint
CREATE TABLE "exporter_licenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"license_type" "license_type" NOT NULL,
	"license_number" text NOT NULL,
	"paid_capital_etb_minor" bigint NOT NULL,
	"has_ecta_certified_lab" boolean DEFAULT false NOT NULL,
	"ecta_lab_cert_id" text,
	"assigned_q_grader_id" text,
	"farm_deed_ref" text,
	"verified_farm_area_x100" integer,
	"exemption_verified_by_ops" boolean DEFAULT false NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" "verification_status" DEFAULT 'PENDING' NOT NULL,
	"verified_by_user_id" uuid,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exporter_licenses_capital_nonneg_chk" CHECK ("exporter_licenses"."paid_capital_etb_minor" >= 0),
	CONSTRAINT "exporter_licenses_dates_chk" CHECK ("exporter_licenses"."expires_at" > "exporter_licenses"."issued_at")
);
--> statement-breakpoint
CREATE TABLE "fx_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"base_currency" char(3) DEFAULT 'USD' NOT NULL,
	"quote_currency" char(3) DEFAULT 'ETB' NOT NULL,
	"buy_rate_micros" bigint NOT NULL,
	"sell_rate_micros" bigint NOT NULL,
	"anchor_rate_micros" bigint NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "fx_quotes_rates_chk" CHECK ("fx_quotes"."buy_rate_micros" > 0 AND "fx_quotes"."sell_rate_micros" >= "fx_quotes"."buy_rate_micros" AND "fx_quotes"."expires_at" > "fx_quotes"."fetched_at")
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"journal_id" uuid NOT NULL,
	"order_id" uuid,
	"payment_intent_id" uuid,
	"org_id" uuid NOT NULL,
	"account" "ledger_account" NOT NULL,
	"currency" "currency" NOT NULL,
	"debit_minor" bigint DEFAULT 0 NOT NULL,
	"credit_minor" bigint DEFAULT 0 NOT NULL,
	"entry_type" text NOT NULL,
	"memo" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_xor_chk" CHECK ("ledger_entries"."debit_minor" >= 0 AND "ledger_entries"."credit_minor" >= 0 AND (("ledger_entries"."debit_minor" > 0) <> ("ledger_entries"."credit_minor" > 0))),
	CONSTRAINT "ledger_entries_type_chk" CHECK ("ledger_entries"."entry_type" IN ('PAYMENT_SETTLED','PLATFORM_FEE','WIRE_NBE_MEMO','SAAS_INVOICE','REFUND','RECON_ADJ'))
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"lot_id" uuid,
	"item_type" text NOT NULL,
	"title_snapshot" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"line_total_minor" bigint NOT NULL,
	"currency" "currency" NOT NULL,
	CONSTRAINT "order_items_totals_chk" CHECK ("order_items"."quantity" > 0 AND "order_items"."unit_price_minor" >= 0 AND "order_items"."line_total_minor" = "order_items"."unit_price_minor" * "order_items"."quantity"),
	CONSTRAINT "order_items_type_chk" CHECK ("order_items"."item_type" IN ('ROASTED_KG','GREEN_BAG','SAMPLE_BOX','EUDR_DOSSIER','SAAS_MONTH'))
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_number" text NOT NULL,
	"buyer_org_id" uuid NOT NULL,
	"seller_org_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"lane" "lane" NOT NULL,
	"currency" "currency" NOT NULL,
	"status" "order_status" DEFAULT 'draft' NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"platform_fee_minor" bigint NOT NULL,
	"psp_fee_minor" bigint NOT NULL,
	"fee_payer" "fee_payer" DEFAULT 'buyer' NOT NULL,
	"total_minor" bigint NOT NULL,
	"pricing_tier_snapshot" "pricing_tier" NOT NULL,
	"fx_quote_id" uuid,
	"fx_rate_micros_snapshot" bigint,
	"is_preexisting_link" boolean DEFAULT false NOT NULL,
	"idempotency_key" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_buyer_idem_uq" UNIQUE("buyer_org_id","idempotency_key"),
	CONSTRAINT "orders_id_lane_uq" UNIQUE("id","lane"),
	CONSTRAINT "orders_lane_currency_chk" CHECK (("orders"."lane" = 'A_LOCAL_ETB' AND "orders"."currency" = 'ETB') OR ("orders"."lane" <> 'A_LOCAL_ETB' AND "orders"."currency" = 'USD')),
	CONSTRAINT "orders_amounts_chk" CHECK ("orders"."subtotal_minor" > 0 AND "orders"."platform_fee_minor" >= 0 AND "orders"."psp_fee_minor" >= 0 AND "orders"."total_minor" >= "orders"."subtotal_minor")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"legal_name" text NOT NULL,
	"org_type" "org_type" NOT NULL,
	"country_code" char(2) NOT NULL,
	"default_currency" "currency" NOT NULL,
	"pricing_tier" "pricing_tier" NOT NULL,
	"tin_number" text,
	"phone_e164" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone,
	CONSTRAINT "outbox_events_status_chk" CHECK ("outbox_events"."status" IN ('pending','dispatched','dead_letter'))
);
--> statement-breakpoint
CREATE TABLE "payment_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"lane" "lane" NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"provider_tx_ref" text NOT NULL,
	"provider_payment_id" text,
	"checkout_url" text,
	"amount_minor" bigint NOT NULL,
	"currency" "currency" NOT NULL,
	"status" "intent_status" DEFAULT 'created' NOT NULL,
	"idempotency_key" text NOT NULL,
	"fee_payer" "fee_payer" NOT NULL,
	"estimated_psp_fee_minor" bigint DEFAULT 0 NOT NULL,
	"actual_psp_fee_minor" bigint,
	"raw_provider_status" text,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_intents_provider_tx_uq" UNIQUE("provider","provider_tx_ref"),
	CONSTRAINT "payment_intents_order_idem_uq" UNIQUE("order_id","idempotency_key"),
	CONSTRAINT "payment_intents_stripe_lane_chk" CHECK ("payment_intents"."provider" <> 'stripe' OR "payment_intents"."lane" IN ('B1_SAMPLE_USD','B1_EUDR_USD','B1_SAAS_USD')),
	CONSTRAINT "payment_intents_wire_lane_chk" CHECK ("payment_intents"."provider" <> 'bank_wire' OR "payment_intents"."lane" IN ('A_LOCAL_ETB','B2_GREEN_LOT')),
	CONSTRAINT "payment_intents_amount_pos_chk" CHECK ("payment_intents"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "producers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"region" text NOT NULL,
	"woreda" text NOT NULL,
	"washing_station" text,
	"farm_area_hectares_x100" integer NOT NULL,
	"elevation_min_m" integer NOT NULL,
	"elevation_max_m" integer NOT NULL,
	"cultivars" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "producers_org_name_uq" UNIQUE("org_id","name"),
	CONSTRAINT "producers_farm_area_nonneg_chk" CHECK ("producers"."farm_area_hectares_x100" >= 0),
	CONSTRAINT "producers_elevation_chk" CHECK ("producers"."elevation_max_m" >= "producers"."elevation_min_m" AND "producers"."elevation_min_m" > 0)
);
--> statement-breakpoint
CREATE TABLE "reorder_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"buyer_org_id" uuid NOT NULL,
	"seller_org_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"cadence_days" integer NOT NULL,
	"default_quantity" integer NOT NULL,
	"channel" "reorder_channel" NOT NULL,
	"contact_target" text NOT NULL,
	"next_due_at" timestamp with time zone NOT NULL,
	"last_reminded_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reorder_schedules_cadence_qty_chk" CHECK ("reorder_schedules"."cadence_days" BETWEEN 7 AND 180 AND "reorder_schedules"."default_quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"plan_code" text NOT NULL,
	"currency" "currency" NOT NULL,
	"monthly_fee_minor" bigint NOT NULL,
	"tx_fee_bps" integer NOT NULL,
	"status" "subscription_status" NOT NULL,
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"external_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_fees_chk" CHECK ("subscriptions"."monthly_fee_minor" >= 0 AND "subscriptions"."tx_fee_bps" BETWEEN 0 AND 1000)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"phone_e164" text,
	"role" "user_role" NOT NULL,
	"token_version" integer DEFAULT 1 NOT NULL,
	"disabled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_lowercase_chk" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"provider_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"signature_valid" boolean NOT NULL,
	"payload_sha256" char(64) NOT NULL,
	"raw_payload" jsonb NOT NULL,
	"processing_status" text DEFAULT 'received' NOT NULL,
	"error_code" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "webhook_events_provider_event_uq" UNIQUE("provider","provider_event_id"),
	CONSTRAINT "webhook_events_status_chk" CHECK ("webhook_events"."processing_status" IN ('received','processed','ignored_duplicate','quarantined_mismatch','failed'))
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_org_id_organizations_id_fk" FOREIGN KEY ("actor_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_wire_proofs" ADD CONSTRAINT "bank_wire_proofs_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_wire_proofs" ADD CONSTRAINT "bank_wire_proofs_payment_intent_id_payment_intents_id_fk" FOREIGN KEY ("payment_intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_wire_proofs" ADD CONSTRAINT "bank_wire_proofs_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_wire_proofs" ADD CONSTRAINT "bank_wire_proofs_verified_by_ops_user_id_users_id_fk" FOREIGN KEY ("verified_by_ops_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coffee_lots" ADD CONSTRAINT "coffee_lots_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coffee_lots" ADD CONSTRAINT "coffee_lots_producer_id_producers_id_fk" FOREIGN KEY ("producer_id") REFERENCES "public"."producers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coffee_lots" ADD CONSTRAINT "coffee_lots_exporter_license_id_exporter_licenses_id_fk" FOREIGN KEY ("exporter_license_id") REFERENCES "public"."exporter_licenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cupping_reports" ADD CONSTRAINT "cupping_reports_lot_id_coffee_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."coffee_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cupping_reports" ADD CONSTRAINT "cupping_reports_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eudr_passports" ADD CONSTRAINT "eudr_passports_lot_id_coffee_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."coffee_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eudr_passports" ADD CONSTRAINT "eudr_passports_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eudr_passports" ADD CONSTRAINT "eudr_passports_producer_id_producers_id_fk" FOREIGN KEY ("producer_id") REFERENCES "public"."producers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exporter_licenses" ADD CONSTRAINT "exporter_licenses_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exporter_licenses" ADD CONSTRAINT "exporter_licenses_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payment_intent_id_payment_intents_id_fk" FOREIGN KEY ("payment_intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_lot_id_coffee_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."coffee_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_org_id_organizations_id_fk" FOREIGN KEY ("buyer_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_org_id_organizations_id_fk" FOREIGN KEY ("seller_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_fx_quote_id_fx_quotes_id_fk" FOREIGN KEY ("fx_quote_id") REFERENCES "public"."fx_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_order_lane_fk" FOREIGN KEY ("order_id","lane") REFERENCES "public"."orders"("id","lane") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "producers" ADD CONSTRAINT "producers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reorder_schedules" ADD CONSTRAINT "reorder_schedules_buyer_org_id_organizations_id_fk" FOREIGN KEY ("buyer_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reorder_schedules" ADD CONSTRAINT "reorder_schedules_seller_org_id_organizations_id_fk" FOREIGN KEY ("seller_org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reorder_schedules" ADD CONSTRAINT "reorder_schedules_lot_id_coffee_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."coffee_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_entity_created_idx" ON "audit_logs" USING btree ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_org_created_idx" ON "audit_logs" USING btree ("actor_org_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_wire_proofs_ref_uq" ON "bank_wire_proofs" USING btree ("wire_reference");--> statement-breakpoint
CREATE INDEX "bank_wire_proofs_status_created_idx" ON "bank_wire_proofs" USING btree ("verification_status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "coffee_lots_slug_uq" ON "coffee_lots" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "coffee_lots_status_region_year_idx" ON "coffee_lots" USING btree ("status","origin_region","harvest_year");--> statement-breakpoint
CREATE INDEX "coffee_lots_org_status_idx" ON "coffee_lots" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "cupping_reports_lot_cupped_idx" ON "cupping_reports" USING btree ("lot_id","cupped_at");--> statement-breakpoint
CREATE INDEX "cupping_reports_org_lab_idx" ON "cupping_reports" USING btree ("org_id","lab_cert_id");--> statement-breakpoint
CREATE UNIQUE INDEX "eudr_passports_lot_uq" ON "eudr_passports" USING btree ("lot_id");--> statement-breakpoint
CREATE INDEX "eudr_passports_org_status_idx" ON "eudr_passports" USING btree ("org_id","validation_status");--> statement-breakpoint
CREATE UNIQUE INDEX "exporter_licenses_number_uq" ON "exporter_licenses" USING btree ("license_number");--> statement-breakpoint
CREATE INDEX "exporter_licenses_org_status_exp_idx" ON "exporter_licenses" USING btree ("org_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "fx_quotes_pair_fetched_idx" ON "fx_quotes" USING btree ("base_currency","quote_currency","fetched_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_journal_idx" ON "ledger_entries" USING btree ("journal_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_org_curr_created_idx" ON "ledger_entries" USING btree ("org_id","currency","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_intent_acct_type_uq" ON "ledger_entries" USING btree ("payment_intent_id","account","entry_type") WHERE "ledger_entries"."payment_intent_id" IS NOT NULL AND "ledger_entries"."entry_type" IN ('PAYMENT_SETTLED','WIRE_NBE_MEMO');--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_number_uq" ON "orders" USING btree ("order_number");--> statement-breakpoint
CREATE INDEX "orders_buyer_created_idx" ON "orders" USING btree ("buyer_org_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_seller_status_created_idx" ON "orders" USING btree ("seller_org_id","status","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_updated_idx" ON "orders" USING btree ("status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "organizations_slug_uq" ON "organizations" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "organizations_type_country_idx" ON "organizations" USING btree ("org_type","country_code");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_events_dedupe_uq" ON "outbox_events" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "outbox_events_status_next_idx" ON "outbox_events" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "payment_intents_status_updated_idx" ON "payment_intents" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "producers_region_woreda_idx" ON "producers" USING btree ("region","woreda");--> statement-breakpoint
CREATE INDEX "reorder_schedules_active_due_idx" ON "reorder_schedules" USING btree ("active","next_due_at");--> statement-breakpoint
CREATE INDEX "subscriptions_org_status_idx" ON "subscriptions" USING btree ("org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_org_active_uq" ON "subscriptions" USING btree ("org_id") WHERE "subscriptions"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_org_role_idx" ON "users" USING btree ("org_id","role");--> statement-breakpoint
CREATE INDEX "webhook_events_status_received_idx" ON "webhook_events" USING btree ("processing_status","received_at");