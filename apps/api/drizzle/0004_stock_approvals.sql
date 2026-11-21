CREATE TYPE approval_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
--> statement-breakpoint
CREATE TABLE approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status approval_status NOT NULL DEFAULT 'PENDING',
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  requested_txn_type txn_type NOT NULL CHECK (requested_txn_type IN ('ADJUST', 'DISPOSE')),
  qty_change integer NOT NULL CHECK (qty_change <> 0),
  reason text NOT NULL,
  request_note text,
  decision_note text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (requested_txn_type <> 'DISPOSE' OR qty_change < 0),
  CHECK (decided_by <> requested_by),
  CHECK ((status = 'PENDING' AND decided_by IS NULL AND decided_at IS NULL)
      OR (status <> 'PENDING' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status <> 'REJECTED' OR NULLIF(btrim(decision_note), '') IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX approvals_status_requested_at_idx ON approvals(status, requested_at);
--> statement-breakpoint
ALTER TABLE transactions
  ADD COLUMN approval_id uuid UNIQUE REFERENCES approvals(id) ON DELETE RESTRICT,
  ADD COLUMN note text,
  ADD CHECK (approval_id IS NULL OR txn_type IN ('ADJUST', 'DISPOSE'));
--> statement-breakpoint
GRANT SELECT, INSERT ON approvals TO inventory_app;
--> statement-breakpoint
GRANT UPDATE (status, decided_by, decided_at, decision_note) ON approvals TO inventory_app;
