CREATE UNIQUE INDEX transactions_direct_reversal_idx
  ON transactions (related_txn_id) WHERE txn_type = 'REVERSAL';
--> statement-breakpoint
ALTER TABLE transactions ADD CHECK (txn_type <> 'REVERSAL' OR related_txn_id IS NOT NULL);
