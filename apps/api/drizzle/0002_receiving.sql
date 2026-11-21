CREATE TABLE batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  batch_number public.citext NOT NULL,
  expiry_date date,
  weighted_average_cost_centavos bigint NOT NULL CHECK (weighted_average_cost_centavos >= 0),
  received_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, batch_number),
  UNIQUE (id, item_id)
);
--> statement-breakpoint
CREATE TABLE receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_reference text,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE RESTRICT,
  received_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Manila')::date,
  notes text,
  line_count integer NOT NULL CHECK (line_count BETWEEN 1 AND 50),
  received_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TYPE txn_type AS ENUM ('RECEIVE', 'ISSUE', 'RETURN', 'ADJUST', 'DISPOSE', 'REVERSAL');
--> statement-breakpoint
CREATE TABLE transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_type txn_type NOT NULL,
  item_id uuid NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL,
  qty_change integer NOT NULL,
  unit_cost_centavos bigint NOT NULL CHECK (unit_cost_centavos >= 0),
  reason text,
  destination text CHECK (length(destination) <= 100),
  reference text,
  authorized_receiver text,
  related_txn_id uuid REFERENCES transactions(id) ON DELETE RESTRICT,
  receipt_id uuid REFERENCES receipts(id) ON DELETE RESTRICT,
  receipt_line integer,
  performed_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, item_id) REFERENCES batches(id, item_id) ON DELETE RESTRICT,
  UNIQUE (receipt_id, receipt_line),
  CHECK (qty_change <> 0),
  CHECK (CASE WHEN txn_type IN ('RECEIVE', 'RETURN') THEN qty_change > 0
              WHEN txn_type IN ('ISSUE', 'DISPOSE') THEN qty_change < 0
              ELSE true END),
  CHECK ((receipt_id IS NULL AND receipt_line IS NULL)
      OR (receipt_id IS NOT NULL AND receipt_line IS NOT NULL AND receipt_line >= 0 AND txn_type = 'RECEIVE'))
);
--> statement-breakpoint
CREATE INDEX transactions_batch_occurred_idx ON transactions (batch_id, occurred_at);
--> statement-breakpoint
CREATE FUNCTION validate_receipt_line() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.receipt_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM receipts WHERE id = NEW.receipt_id AND NEW.receipt_line < line_count
  ) THEN
    RAISE EXCEPTION 'Receipt line is outside the confirmed receipt' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER transactions_receipt_line BEFORE INSERT ON transactions
FOR EACH ROW EXECUTE FUNCTION validate_receipt_line();
--> statement-breakpoint
CREATE INDEX transactions_item_occurred_idx ON transactions (item_id, occurred_at);
--> statement-breakpoint
CREATE INDEX transactions_type_occurred_idx ON transactions (txn_type, occurred_at);
--> statement-breakpoint
CREATE INDEX batches_item_expiry_idx ON batches (item_id, expiry_date);
--> statement-breakpoint
CREATE VIEW v_batch_stock AS
SELECT b.id AS batch_id, b.item_id, COALESCE(sum(t.qty_change), 0) AS on_hand
FROM batches b LEFT JOIN transactions t ON t.batch_id = b.id
GROUP BY b.id, b.item_id;
--> statement-breakpoint
CREATE VIEW v_item_stock AS
SELECT i.id AS item_id, COALESCE(sum(bs.on_hand), 0)::bigint AS on_hand,
  min(b.expiry_date) FILTER (WHERE bs.on_hand > 0) AS nearest_expiry,
  count(bs.batch_id) FILTER (WHERE bs.on_hand > 0) AS batch_count
FROM items i
LEFT JOIN v_batch_stock bs ON bs.item_id = i.id
LEFT JOIN batches b ON b.id = bs.batch_id
GROUP BY i.id;
--> statement-breakpoint
CREATE FUNCTION prevent_stock_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER transactions_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON transactions
FOR EACH STATEMENT EXECUTE FUNCTION prevent_stock_ledger_mutation();
--> statement-breakpoint
CREATE TRIGGER receipts_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON receipts
FOR EACH STATEMENT EXECUTE FUNCTION prevent_stock_ledger_mutation();
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "session" (
  sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamp(6) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" (expire);
--> statement-breakpoint
DO $$ BEGIN
  CREATE ROLE inventory_app NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
GRANT inventory_app TO CURRENT_USER;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO inventory_app', current_schema());
END $$;
--> statement-breakpoint
GRANT SELECT, INSERT ON transactions, receipts, audit_log TO inventory_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON users, storage_locations, suppliers, items TO inventory_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON batches TO inventory_app;
--> statement-breakpoint
GRANT UPDATE (weighted_average_cost_centavos, updated_at) ON batches TO inventory_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON categories, "session" TO inventory_app;
--> statement-breakpoint
GRANT SELECT ON settings, v_batch_stock, v_item_stock TO inventory_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE audit_log_id_seq TO inventory_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON transactions, receipts, audit_log FROM PUBLIC, inventory_app;
