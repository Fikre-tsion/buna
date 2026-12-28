-- KaffaFlow Migration 0001: PL/pgSQL Integrity Triggers & Wave 2C Indexes
-- Matches src/db/bootstrap.ts as single production DDL source of truth.

CREATE INDEX IF NOT EXISTS "coffee_lots_status_published_idx" ON "coffee_lots" ("status", "published_at");
CREATE INDEX IF NOT EXISTS "bank_wire_proofs_order_created_idx" ON "bank_wire_proofs" ("order_id", "created_at");
CREATE INDEX IF NOT EXISTS "reorder_schedules_buyer_org_idx" ON "reorder_schedules" ("buyer_org_id");

-- Replace ledger_entries partial unique index to also guard PLATFORM_FEE against races (F-06)
DROP INDEX IF EXISTS "ledger_entries_intent_acct_type_uq";
CREATE UNIQUE INDEX "ledger_entries_intent_acct_type_uq"
  ON "ledger_entries" ("payment_intent_id", "account", "entry_type")
  WHERE "payment_intent_id" IS NOT NULL
    AND "entry_type" IN ('PAYMENT_SETTLED', 'WIRE_NBE_MEMO', 'PLATFORM_FEE');

-- Allow wire proof resubmission after ops REJECTED decision (F-06)
DROP INDEX IF EXISTS "bank_wire_proofs_ref_uq";
ALTER TABLE "bank_wire_proofs" DROP CONSTRAINT IF EXISTS "bank_wire_proofs_wire_reference_unique";
CREATE UNIQUE INDEX "bank_wire_proofs_ref_uq"
  ON "bank_wire_proofs" ("wire_reference")
  WHERE "verification_status" <> 'REJECTED';

-- Append-only enforcement on ledger_entries and audit_logs (SEC-08)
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
