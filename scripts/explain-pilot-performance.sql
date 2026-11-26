-- Run with psql against a seeded disposable fixture database.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL ROLE inventory_app;

\echo History, near the end of the ledger
EXPLAIN (ANALYZE, BUFFERS)
WITH selected AS MATERIALIZED (
  SELECT t.id,t.occurred_at FROM transactions t ORDER BY t.occurred_at DESC,t.id DESC
  LIMIT 25 OFFSET :history_offset
), totals AS (
  SELECT count(*)::int AS total FROM transactions
)
SELECT page.*, totals.total FROM totals
LEFT JOIN LATERAL (
  SELECT t.*,i.name AS item_name,i.sku,b.batch_number,u.full_name AS performed_by_name,
    reversal.id AS reversal_id,t.unit_cost_centavos::text AS unit_cost_centavos_exact,
    t.unit_cost_centavos::float8 AS unit_cost_centavos
  FROM selected JOIN transactions t ON t.id=selected.id
  JOIN items i ON i.id=t.item_id
  JOIN batches b ON b.id=t.batch_id
  JOIN users u ON u.id=t.performed_by
  LEFT JOIN transactions reversal ON reversal.related_txn_id=t.id AND reversal.txn_type='REVERSAL'
) page ON true
ORDER BY page.occurred_at DESC,page.id DESC;

\echo Selective history filter
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, occurred_at FROM transactions
WHERE item_id=(SELECT id FROM items WHERE sku='PERF-00001') AND txn_type='ISSUE'
ORDER BY occurred_at DESC,id DESC LIMIT 25;

\echo Selective storage location, with on-hand aggregation for the selected page
EXPLAIN (ANALYZE, BUFFERS)
WITH filtered AS MATERIALIZED (
  SELECT i.id,i.name FROM items i
  WHERE i.is_active AND i.storage_location_id=(SELECT id FROM storage_locations WHERE code='PERF-2')
), selected AS MATERIALIZED (
  SELECT * FROM filtered ORDER BY name,id LIMIT 25
)
SELECT selected.*,
  (SELECT count(*) FROM filtered) AS total,
  COALESCE(sum(t.qty_change),0) AS on_hand
FROM selected LEFT JOIN transactions t ON t.item_id=selected.id
GROUP BY selected.id,selected.name ORDER BY selected.name,selected.id;

ROLLBACK;
