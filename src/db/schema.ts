import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { GeoJsonPolygon } from '@/lib/contracts';

// --- Enums ---
export const currencyEnum = pgEnum('currency', ['ETB', 'USD']);
export const orgTypeEnum = pgEnum('org_type', [
  'BUYER_CAFE',
  'BUYER_INTL',
  'ROASTER_EXPORTER',
  'PLATFORM_OPS',
]);
export const userRoleEnum = pgEnum('user_role', [
  'BUYER_CAFE',
  'BUYER_INTL',
  'ROASTER_EXPORTER',
  'OPS_ADMIN',
]);
export const licenseTypeEnum = pgEnum('license_type', [
  'CORPORATE_EXPORTER',
  'FARMER_EXPORTER_2HA_EXEMPT',
  'DOMESTIC_ROASTER',
]);
export const verificationStatusEnum = pgEnum('verification_status', [
  'PENDING',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'SUSPENDED',
]);
export const coffeeProcessEnum = pgEnum('coffee_process', [
  'WASHED',
  'NATURAL',
  'HONEY',
  'ANAEROBIC',
]);
export const lotStatusEnum = pgEnum('lot_status', [
  'DRAFT',
  'PUBLISHED',
  'RESERVED',
  'SOLD_OUT',
  'ARCHIVED',
]);
export const laneEnum = pgEnum('lane', [
  'A_LOCAL_ETB',
  'B1_SAMPLE_USD',
  'B1_EUDR_USD',
  'B1_SAAS_USD',
  'B2_GREEN_LOT',
]);
export const paymentProviderEnum = pgEnum('payment_provider', [
  'chapa',
  'telebirr',
  'stripe',
  'bank_wire',
]);
export const orderStatusEnum = pgEnum('order_status', [
  'draft',
  'pending_payment',
  'awaiting_bank_confirm',
  'verified_paid',
  'quarantined_mismatch',
  'fulfilling',
  'fulfilled',
  'cancelled',
  'refunded',
  'disputed',
]);
export const intentStatusEnum = pgEnum('intent_status', [
  'created',
  'redirect_ready',
  'pending',
  'succeeded',
  'failed',
  'expired',
  'quarantined',
  'refunded',
  'disputed',
]);
export const feePayerEnum = pgEnum('fee_payer', ['merchant', 'buyer']);
export const pricingTierEnum = pgEnum('pricing_tier', [
  'ADD_SAAS_0_PCT',
  'ADD_TX_3_5_PCT',
  'GLOBAL_STD_4_5_PCT',
  'PREEXISTING_0_PCT',
]);
export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'active',
  'past_due',
  'paused',
  'cancelled',
]);
export const ledgerAccountEnum = pgEnum('ledger_account', [
  'psp_clearing_etb',
  'psp_clearing_usd',
  'merchant_settlement_payable_etb',
  'merchant_settlement_payable_usd',
  'psp_fee_payable_etb',
  'psp_fee_payable_usd',
  'platform_fee_revenue_etb',
  'platform_fee_revenue_usd',
  'platform_ar_usd',
  'platform_ar_etb',
  'saas_revenue_etb',
  'saas_revenue_usd',
  'wire_memo_receivable_usd',
  'exporter_fx_retention_memo_usd',
  'exporter_etb_conversion_memo_usd',
  'rounding_variance_etb',
  'rounding_variance_usd',
]);
export const reorderChannelEnum = pgEnum('reorder_channel', ['telegram', 'sms', 'email']);

// --- 1. organizations ---
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: text('slug').notNull(),
    legalName: text('legal_name').notNull(),
    orgType: orgTypeEnum('org_type').notNull(),
    countryCode: char('country_code', { length: 2 }).notNull(),
    defaultCurrency: currencyEnum('default_currency').notNull(),
    pricingTier: pricingTierEnum('pricing_tier').notNull(),
    tinNumber: text('tin_number'),
    phoneE164: text('phone_e164'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('organizations_slug_uq').on(t.slug),
    index('organizations_type_country_idx').on(t.orgType, t.countryCode),
  ],
);

// --- 2. users ---
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    fullName: text('full_name').notNull(),
    phoneE164: text('phone_e164'),
    role: userRoleEnum('role').notNull(),
    tokenVersion: integer('token_version').default(1).notNull(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),
    index('users_org_role_idx').on(t.orgId, t.role),
    check('users_email_lowercase_chk', sql`${t.email} = lower(${t.email})`),
  ],
);

// --- 3. producers ---
export const producers = pgTable(
  'producers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    region: text('region').notNull(),
    woreda: text('woreda').notNull(),
    washingStation: text('washing_station'),
    farmAreaHectaresX100: integer('farm_area_hectares_x100').notNull(),
    elevationMinM: integer('elevation_min_m').notNull(),
    elevationMaxM: integer('elevation_max_m').notNull(),
    cultivars: text('cultivars').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique('producers_org_name_uq').on(t.orgId, t.name),
    index('producers_region_woreda_idx').on(t.region, t.woreda),
    check('producers_farm_area_nonneg_chk', sql`${t.farmAreaHectaresX100} >= 0`),
    check(
      'producers_elevation_chk',
      sql`${t.elevationMaxM} >= ${t.elevationMinM} AND ${t.elevationMinM} > 0`,
    ),
  ],
);

// --- 4. exporter_licenses ---
export const exporterLicenses = pgTable(
  'exporter_licenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    licenseType: licenseTypeEnum('license_type').notNull(),
    licenseNumber: text('license_number').notNull(),
    paidCapitalEtbMinor: bigint('paid_capital_etb_minor', { mode: 'bigint' }).notNull(),
    hasEctaCertifiedLab: boolean('has_ecta_certified_lab').default(false).notNull(),
    ectaLabCertId: text('ecta_lab_cert_id'),
    assignedQGraderId: text('assigned_q_grader_id'),
    farmDeedRef: text('farm_deed_ref'),
    verifiedFarmAreaX100: integer('verified_farm_area_x100'),
    exemptionVerifiedByOps: boolean('exemption_verified_by_ops').default(false).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    status: verificationStatusEnum('status').default('PENDING').notNull(),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('exporter_licenses_number_uq').on(t.licenseNumber),
    index('exporter_licenses_org_status_exp_idx').on(t.orgId, t.status, t.expiresAt),
    check('exporter_licenses_capital_nonneg_chk', sql`${t.paidCapitalEtbMinor} >= 0`),
    check('exporter_licenses_dates_chk', sql`${t.expiresAt} > ${t.issuedAt}`),
  ],
);

// --- 5. coffee_lots ---
export const coffeeLots = pgTable(
  'coffee_lots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    producerId: uuid('producer_id')
      .notNull()
      .references(() => producers.id),
    exporterLicenseId: uuid('exporter_license_id')
      .notNull()
      .references(() => exporterLicenses.id),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    originRegion: text('origin_region').notNull(),
    woreda: text('woreda').notNull(),
    harvestYear: integer('harvest_year').notNull(),
    process: coffeeProcessEnum('process').notNull(),
    grade: text('grade').notNull(),
    screenSize: text('screen_size').notNull(),
    moistureBps: integer('moisture_bps').notNull(),
    cultivars: text('cultivars').array().notNull(),
    fobUsdPerKgMinor: bigint('fob_usd_per_kg_minor', { mode: 'bigint' }).notNull(),
    roastedEtbPerKgMinor: bigint('roasted_etb_per_kg_minor', { mode: 'bigint' }).notNull(),
    sampleBoxUsdMinor: bigint('sample_box_usd_minor', { mode: 'bigint' })
      .default(sql`15000`)
      .notNull(),
    eudrDossierUsdMinor: bigint('eudr_dossier_usd_minor', { mode: 'bigint' })
      .default(sql`25000`)
      .notNull(),
    bagWeightKg: integer('bag_weight_kg').default(60).notNull(),
    stockBags: integer('stock_bags').notNull(),
    stockRoastedKg: integer('stock_roasted_kg').notNull(),
    status: lotStatusEnum('status').default('DRAFT').notNull(),
    tastingNotes: text('tasting_notes').array().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('coffee_lots_slug_uq').on(t.slug),
    index('coffee_lots_status_region_year_idx').on(t.status, t.originRegion, t.harvestYear),
    index('coffee_lots_status_published_idx').on(t.status, t.publishedAt),
    index('coffee_lots_org_status_idx').on(t.orgId, t.status),
    check(
      'coffee_lots_prices_stock_chk',
      sql`${t.fobUsdPerKgMinor} > 0 AND ${t.roastedEtbPerKgMinor} > 0 AND ${t.sampleBoxUsdMinor} > 0 AND ${t.eudrDossierUsdMinor} > 0 AND ${t.stockBags} >= 0 AND ${t.stockRoastedKg} >= 0 AND ${t.bagWeightKg} > 0`,
    ),
    check('coffee_lots_moisture_chk', sql`${t.moistureBps} BETWEEN 800 AND 1400`),
  ],
);

// --- 6. eudr_passports ---
export const eudrPassports = pgTable(
  'eudr_passports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => coffeeLots.id),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    producerId: uuid('producer_id')
      .notNull()
      .references(() => producers.id),
    geojsonPolygon: jsonb('geojson_polygon').$type<GeoJsonPolygon>().notNull(),
    areaHectaresX100: integer('area_hectares_x100').notNull(),
    centroidLatE6: integer('centroid_lat_e6').notNull(),
    centroidLonE6: integer('centroid_lon_e6').notNull(),
    deforestationFreeAttested: boolean('deforestation_free_attested').default(false).notNull(),
    attestationDate: timestamp('attestation_date', { withTimezone: true }),
    sha256Digest: char('sha256_digest', { length: 64 }),
    validationStatus: verificationStatusEnum('validation_status').default('PENDING').notNull(),
    lastErrorJson: jsonb('last_error_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('eudr_passports_lot_uq').on(t.lotId),
    index('eudr_passports_org_status_idx').on(t.orgId, t.validationStatus),
    check('eudr_passports_area_pos_chk', sql`${t.areaHectaresX100} > 0`),
  ],
);

// --- 7. cupping_reports ---
export const cuppingReports = pgTable(
  'cupping_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => coffeeLots.id),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    labCertId: text('lab_cert_id').notNull(),
    qGraderId: text('q_grader_id').notNull(),
    qGraderName: text('q_grader_name').notNull(),
    scaScoreX100: integer('sca_score_x100').notNull(),
    fragranceX100: integer('fragrance_x100').notNull(),
    flavorX100: integer('flavor_x100').notNull(),
    aftertasteX100: integer('aftertaste_x100').notNull(),
    acidityX100: integer('acidity_x100').notNull(),
    bodyX100: integer('body_x100').notNull(),
    balanceX100: integer('balance_x100').notNull(),
    uniformityX100: integer('uniformity_x100').notNull(),
    cleanCupX100: integer('clean_cup_x100').notNull(),
    sweetnessX100: integer('sweetness_x100').notNull(),
    overallX100: integer('overall_x100').notNull(),
    moistureBps: integer('moisture_bps').notNull(),
    defectCountPrimary: integer('defect_count_primary').default(0).notNull(),
    defectCountSecondary: integer('defect_count_secondary').default(0).notNull(),
    cuppedAt: timestamp('cupped_at', { withTimezone: true }).notNull(),
    reportPdfSha256: char('report_pdf_sha256', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('cupping_reports_lot_cupped_idx').on(t.lotId, t.cuppedAt),
    index('cupping_reports_org_lab_idx').on(t.orgId, t.labCertId),
    check('cupping_reports_sca_chk', sql`${t.scaScoreX100} BETWEEN 5000 AND 10000`),
  ],
);

// --- 8. fx_quotes ---
export const fxQuotes = pgTable(
  'fx_quotes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    source: text('source').notNull(),
    baseCurrency: char('base_currency', { length: 3 }).default('USD').notNull(),
    quoteCurrency: char('quote_currency', { length: 3 }).default('ETB').notNull(),
    buyRateMicros: bigint('buy_rate_micros', { mode: 'bigint' }).notNull(),
    sellRateMicros: bigint('sell_rate_micros', { mode: 'bigint' }).notNull(),
    anchorRateMicros: bigint('anchor_rate_micros', { mode: 'bigint' }).notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('fx_quotes_pair_fetched_idx').on(t.baseCurrency, t.quoteCurrency, t.fetchedAt),
    check(
      'fx_quotes_rates_chk',
      sql`${t.buyRateMicros} > 0 AND ${t.sellRateMicros} >= ${t.buyRateMicros} AND ${t.expiresAt} > ${t.fetchedAt}`,
    ),
  ],
);

// --- 9. orders ---
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderNumber: text('order_number').notNull(),
    buyerOrgId: uuid('buyer_org_id')
      .notNull()
      .references(() => organizations.id),
    sellerOrgId: uuid('seller_org_id')
      .notNull()
      .references(() => organizations.id),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    lane: laneEnum('lane').notNull(),
    currency: currencyEnum('currency').notNull(),
    status: orderStatusEnum('status').default('draft').notNull(),
    subtotalMinor: bigint('subtotal_minor', { mode: 'bigint' }).notNull(),
    platformFeeMinor: bigint('platform_fee_minor', { mode: 'bigint' }).notNull(),
    pspFeeMinor: bigint('psp_fee_minor', { mode: 'bigint' }).notNull(),
    feePayer: feePayerEnum('fee_payer').default('buyer').notNull(),
    totalMinor: bigint('total_minor', { mode: 'bigint' }).notNull(),
    pricingTierSnapshot: pricingTierEnum('pricing_tier_snapshot').notNull(),
    fxQuoteId: uuid('fx_quote_id').references(() => fxQuotes.id),
    fxRateMicrosSnapshot: bigint('fx_rate_micros_snapshot', { mode: 'bigint' }),
    isPreexistingLink: boolean('is_preexisting_link').default(false).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    version: integer('version').default(1).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('orders_number_uq').on(t.orderNumber),
    unique('orders_buyer_idem_uq').on(t.buyerOrgId, t.idempotencyKey),
    unique('orders_id_lane_uq').on(t.id, t.lane),
    index('orders_buyer_created_idx').on(t.buyerOrgId, t.createdAt),
    index('orders_seller_status_created_idx').on(t.sellerOrgId, t.status, t.createdAt),
    index('orders_status_updated_idx').on(t.status, t.updatedAt),
    check(
      'orders_lane_currency_chk',
      sql`(${t.lane} = 'A_LOCAL_ETB' AND ${t.currency} = 'ETB') OR (${t.lane} <> 'A_LOCAL_ETB' AND ${t.currency} = 'USD')`,
    ),
    check(
      'orders_amounts_chk',
      sql`${t.subtotalMinor} > 0 AND ${t.platformFeeMinor} >= 0 AND ${t.pspFeeMinor} >= 0 AND ${t.totalMinor} >= ${t.subtotalMinor}`,
    ),
  ],
);

// --- 10. order_items ---
export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    lotId: uuid('lot_id').references(() => coffeeLots.id),
    itemType: text('item_type').notNull(),
    titleSnapshot: text('title_snapshot').notNull(),
    quantity: integer('quantity').notNull(),
    unitPriceMinor: bigint('unit_price_minor', { mode: 'bigint' }).notNull(),
    lineTotalMinor: bigint('line_total_minor', { mode: 'bigint' }).notNull(),
    currency: currencyEnum('currency').notNull(),
  },
  (t) => [
    index('order_items_order_idx').on(t.orderId),
    check(
      'order_items_totals_chk',
      sql`${t.quantity} > 0 AND ${t.unitPriceMinor} >= 0 AND ${t.lineTotalMinor} = ${t.unitPriceMinor} * ${t.quantity}`,
    ),
    check(
      'order_items_type_chk',
      sql`${t.itemType} IN ('ROASTED_KG','GREEN_BAG','SAMPLE_BOX','EUDR_DOSSIER','SAAS_MONTH')`,
    ),
  ],
);

// --- 11. payment_intents ---
export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id').notNull(),
    lane: laneEnum('lane').notNull(),
    provider: paymentProviderEnum('provider').notNull(),
    providerTxRef: text('provider_tx_ref').notNull(),
    providerPaymentId: text('provider_payment_id'),
    checkoutUrl: text('checkout_url'),
    amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
    currency: currencyEnum('currency').notNull(),
    status: intentStatusEnum('status').default('created').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    feePayer: feePayerEnum('fee_payer').notNull(),
    estimatedPspFeeMinor: bigint('estimated_psp_fee_minor', { mode: 'bigint' })
      .default(sql`0`)
      .notNull(),
    actualPspFeeMinor: bigint('actual_psp_fee_minor', { mode: 'bigint' }),
    rawProviderStatus: text('raw_provider_status'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.orderId, t.lane],
      foreignColumns: [orders.id, orders.lane],
      name: 'payment_intents_order_lane_fk',
    }),
    unique('payment_intents_provider_tx_uq').on(t.provider, t.providerTxRef),
    unique('payment_intents_order_idem_uq').on(t.orderId, t.idempotencyKey),
    index('payment_intents_status_updated_idx').on(t.status, t.updatedAt),
    check(
      'payment_intents_stripe_lane_chk',
      sql`${t.provider} <> 'stripe' OR ${t.lane} IN ('B1_SAMPLE_USD','B1_EUDR_USD','B1_SAAS_USD')`,
    ),
    check(
      'payment_intents_wire_lane_chk',
      sql`${t.provider} <> 'bank_wire' OR ${t.lane} IN ('A_LOCAL_ETB','B2_GREEN_LOT')`,
    ),
    check('payment_intents_amount_pos_chk', sql`${t.amountMinor} > 0`),
  ],
);

// --- 12. ledger_entries ---
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    journalId: uuid('journal_id').notNull(),
    orderId: uuid('order_id').references(() => orders.id),
    paymentIntentId: uuid('payment_intent_id').references(() => paymentIntents.id),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    account: ledgerAccountEnum('account').notNull(),
    currency: currencyEnum('currency').notNull(),
    debitMinor: bigint('debit_minor', { mode: 'bigint' }).default(sql`0`).notNull(),
    creditMinor: bigint('credit_minor', { mode: 'bigint' }).default(sql`0`).notNull(),
    entryType: text('entry_type').notNull(),
    memo: text('memo').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('ledger_entries_journal_idx').on(t.journalId),
    index('ledger_entries_org_curr_created_idx').on(t.orgId, t.currency, t.createdAt),
    uniqueIndex('ledger_entries_intent_acct_type_uq')
      .on(t.paymentIntentId, t.account, t.entryType)
      .where(
        sql`${t.paymentIntentId} IS NOT NULL AND ${t.entryType} IN ('PAYMENT_SETTLED','WIRE_NBE_MEMO','PLATFORM_FEE')`,
      ),
    check(
      'ledger_entries_xor_chk',
      sql`${t.debitMinor} >= 0 AND ${t.creditMinor} >= 0 AND ((${t.debitMinor} > 0) <> (${t.creditMinor} > 0))`,
    ),
    check(
      'ledger_entries_type_chk',
      sql`${t.entryType} IN ('PAYMENT_SETTLED','PLATFORM_FEE','WIRE_NBE_MEMO','SAAS_INVOICE','REFUND','RECON_ADJ')`,
    ),
  ],
);

// --- 13. webhook_events ---
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: paymentProviderEnum('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    eventType: text('event_type').notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    payloadSha256: char('payload_sha256', { length: 64 }).notNull(),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>().notNull(),
    processingStatus: text('processing_status').default('received').notNull(),
    errorCode: text('error_code'),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    unique('webhook_events_provider_event_uq').on(t.provider, t.providerEventId),
    index('webhook_events_status_received_idx').on(t.processingStatus, t.receivedAt),
    check(
      'webhook_events_status_chk',
      sql`${t.processingStatus} IN ('received','processed','ignored_duplicate','quarantined_mismatch','failed')`,
    ),
  ],
);

// --- 14. bank_wire_proofs (Metadata-Only MVP per Board Decision & SEC-10) ---
export const bankWireProofs = pgTable(
  'bank_wire_proofs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    paymentIntentId: uuid('payment_intent_id')
      .notNull()
      .references(() => paymentIntents.id),
    wireReference: text('wire_reference').notNull(),
    settlementMethod: text('settlement_method').notNull(),
    buyerBankName: text('buyer_bank_name').notNull(),
    swiftMt103Ref: text('swift_mt103_ref'),
    beneficiaryBankEt: text('beneficiary_bank_et').notNull(),
    proofObjectKey: text('proof_object_key'),
    proofSha256: char('proof_sha256', { length: 64 }),
    proofMime: text('proof_mime'),
    proofBytes: integer('proof_bytes'),
    submittedByUserId: uuid('submitted_by_user_id')
      .notNull()
      .references(() => users.id),
    verificationStatus: verificationStatusEnum('verification_status').default('PENDING').notNull(),
    verifiedByOpsUserId: uuid('verified_by_ops_user_id').references(() => users.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    nbeFxRetainedUsdMinor: bigint('nbe_fx_retained_usd_minor', { mode: 'bigint' }),
    nbeEtbConvertedUsdMinor: bigint('nbe_etb_converted_usd_minor', { mode: 'bigint' }),
    nbeConversionRateMicros: bigint('nbe_conversion_rate_micros', { mode: 'bigint' }),
    nbeEtbCreditedMinor: bigint('nbe_etb_credited_minor', { mode: 'bigint' }),
    fxd042026HedgeRef: text('fxd_04_2026_hedge_ref'),
    bankCreditValueDate: timestamp('bank_credit_value_date', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('bank_wire_proofs_ref_uq')
      .on(t.wireReference)
      .where(sql`${t.verificationStatus} <> 'REJECTED'`),
    index('bank_wire_proofs_order_created_idx').on(t.orderId, t.createdAt),
    index('bank_wire_proofs_status_created_idx').on(t.verificationStatus, t.createdAt),
    check(
      'bank_wire_proofs_method_chk',
      sql`${t.settlementMethod} IN ('WIRE','CAD','LC')`,
    ),
    check(
      'bank_wire_proofs_mime_chk',
      sql`${t.proofMime} IS NULL OR ${t.proofMime} IN ('application/pdf','image/jpeg','image/png')`,
    ),
    check(
      'bank_wire_proofs_bytes_chk',
      sql`${t.proofBytes} IS NULL OR (${t.proofBytes} BETWEEN 1 AND 5242880)`,
    ),
    check(
      'bank_wire_proofs_nbe_chk',
      sql`${t.nbeFxRetainedUsdMinor} IS NULL OR (${t.nbeFxRetainedUsdMinor} >= 0 AND ${t.nbeEtbConvertedUsdMinor} >= 0)`,
    ),
  ],
);

// --- 15. subscriptions ---
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id),
    planCode: text('plan_code').notNull(),
    currency: currencyEnum('currency').notNull(),
    monthlyFeeMinor: bigint('monthly_fee_minor', { mode: 'bigint' }).notNull(),
    txFeeBps: integer('tx_fee_bps').notNull(),
    status: subscriptionStatusEnum('status').notNull(),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false).notNull(),
    externalRef: text('external_ref'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('subscriptions_org_status_idx').on(t.orgId, t.status),
    uniqueIndex('subscriptions_org_active_uq')
      .on(t.orgId)
      .where(sql`${t.status} = 'active'`),
    check(
      'subscriptions_fees_chk',
      sql`${t.monthlyFeeMinor} >= 0 AND ${t.txFeeBps} BETWEEN 0 AND 1000`,
    ),
  ],
);

// --- 16. reorder_schedules ---
export const reorderSchedules = pgTable(
  'reorder_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    buyerOrgId: uuid('buyer_org_id')
      .notNull()
      .references(() => organizations.id),
    sellerOrgId: uuid('seller_org_id')
      .notNull()
      .references(() => organizations.id),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => coffeeLots.id),
    cadenceDays: integer('cadence_days').notNull(),
    defaultQuantity: integer('default_quantity').notNull(),
    channel: reorderChannelEnum('channel').notNull(),
    contactTarget: text('contact_target').notNull(),
    nextDueAt: timestamp('next_due_at', { withTimezone: true }).notNull(),
    lastRemindedAt: timestamp('last_reminded_at', { withTimezone: true }),
    active: boolean('active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('reorder_schedules_active_due_idx').on(t.active, t.nextDueAt),
    index('reorder_schedules_buyer_org_idx').on(t.buyerOrgId),
    index('reorder_schedules_seller_org_idx').on(t.sellerOrgId),
    check(
      'reorder_schedules_cadence_qty_chk',
      sql`${t.cadenceDays} BETWEEN 7 AND 180 AND ${t.defaultQuantity} > 0`,
    ),
  ],
);

// --- 17. audit_logs (append-only via trigger) ---
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorOrgId: uuid('actor_org_id').references(() => organizations.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    requestId: text('request_id').notNull(),
    ipHash: char('ip_hash', { length: 64 }),
    beforeJson: jsonb('before_json').$type<Record<string, unknown> | null>(),
    afterJson: jsonb('after_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('audit_logs_entity_created_idx').on(t.entityType, t.entityId, t.createdAt),
    index('audit_logs_org_created_idx').on(t.actorOrgId, t.createdAt),
  ],
);

// --- 18. outbox_events ---
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    topic: text('topic').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(5).notNull(),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
    status: text('status').default('pending').notNull(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('outbox_events_dedupe_uq').on(t.dedupeKey),
    index('outbox_events_status_next_idx').on(t.status, t.nextAttemptAt),
    check(
      'outbox_events_status_chk',
      sql`${t.status} IN ('pending','dispatched','dead_letter')`,
    ),
  ],
);
