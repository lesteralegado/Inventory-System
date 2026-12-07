ALTER TABLE transactions
  ALTER COLUMN created_at SET DEFAULT clock_timestamp(),
  ADD COLUMN batch_cost_before_centavos bigint
  CHECK (batch_cost_before_centavos IS NULL OR
         (txn_type IN ('RECEIVE', 'REVERSAL') AND batch_cost_before_centavos >= 0)),
  ADD COLUMN batch_cost_after_reversal_centavos bigint
  CHECK (batch_cost_after_reversal_centavos IS NULL OR
         (txn_type = 'REVERSAL' AND batch_cost_after_reversal_centavos >= 0));
--> statement-breakpoint
CREATE INDEX transactions_batch_posting_idx
  ON transactions (batch_id, created_at DESC, receipt_line DESC NULLS FIRST, id DESC);
