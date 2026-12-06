CREATE INDEX transactions_batch_quantity_idx ON transactions (batch_id, qty_change);
--> statement-breakpoint
CREATE OR REPLACE VIEW v_batch_stock AS
SELECT b.id AS batch_id, b.item_id, COALESCE(stock.on_hand, 0) AS on_hand
FROM batches b
LEFT JOIN (
  SELECT batch_id, sum(qty_change) AS on_hand
  FROM transactions
  GROUP BY batch_id
) stock ON stock.batch_id = b.id;
