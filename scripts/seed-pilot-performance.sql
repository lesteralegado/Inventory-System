\set ON_ERROR_STOP on
\if :{?adjustment_count}
\else
  \set adjustment_count 0
\endif

BEGIN;
DO $$
BEGIN
  IF current_database() <> 'inventory_perf'
     OR EXISTS (SELECT 1 FROM users)
     OR EXISTS (SELECT 1 FROM items)
     OR EXISTS (SELECT 1 FROM transactions) THEN
    RAISE EXCEPTION 'Use a fresh, disposable inventory_perf database';
  END IF;
END $$;

INSERT INTO settings (id, clinic_name, dpo_name, dpo_email)
VALUES (1, 'Performance fixture', 'Fixture DPO', 'dpo@example.test');

INSERT INTO users (full_name, email, password_hash, role, privacy_acknowledged_at)
VALUES ('=SUM(1,2)', 'performance@example.test', :'fixture_hash', 'MANAGER', now());

INSERT INTO users (full_name, email, password_hash, role, privacy_acknowledged_at)
SELECT 'Benchmark worker ' || worker, 'performance-' || worker || '@example.test',
       :'fixture_hash', 'MANAGER', now()
FROM generate_series(1, 4) AS worker;

INSERT INTO storage_locations (code, name)
SELECT 'PERF-' || location, 'Fixture location ' || location
FROM generate_series(1, 10) location;

INSERT INTO items (sku, name, category_id, unit, reorder_level, storage_location_id)
SELECT 'PERF-' || lpad(item::text, 5, '0'), 'Fixture item ' || lpad(item::text, 5, '0'),
       (SELECT id FROM categories WHERE name = 'Medicines'), 'piece',
       CASE WHEN item % 10 = 0 THEN 1000 ELSE 10 END, location.id
FROM generate_series(1, :'item_count'::integer) item
JOIN storage_locations location ON location.code = 'PERF-' || (item % 10 + 1);

CREATE TEMP TABLE perf_batches ON COMMIT DROP AS
SELECT batch AS number, gen_random_uuid() AS id, i.id AS item_id
FROM generate_series(1, :'batch_count'::integer) batch
JOIN items i ON i.sku = 'PERF-' || lpad((((batch - 1) % :'item_count'::integer) + 1)::text, 5, '0');

ALTER TABLE perf_batches ADD PRIMARY KEY (number);

INSERT INTO batches (id, item_id, batch_number, expiry_date, weighted_average_cost_centavos, created_by)
SELECT batch.id, batch.item_id, 'PERF-' || batch.number,
       (now() AT TIME ZONE 'Asia/Manila')::date + batch.number % 365 + 1,
       100, u.id
FROM perf_batches batch JOIN users u ON u.email = 'performance@example.test';

INSERT INTO transactions (txn_type, item_id, batch_id, qty_change, unit_cost_centavos, performed_by, occurred_at, reason)
SELECT CASE WHEN fixture.is_adjustment THEN 'ADJUST'::txn_type
            WHEN n <= :'batch_count'::integer OR (n / :'batch_count'::integer) % 2 = 0
            THEN 'RECEIVE'::txn_type ELSE 'ISSUE'::txn_type END,
       batch.item_id, batch.id,
       CASE WHEN fixture.is_adjustment THEN 1
            WHEN n <= :'batch_count'::integer OR (n / :'batch_count'::integer) % 2 = 0 THEN 25 ELSE -1 END,
       100, u.id, now() - (:'transaction_count'::integer - n + 1) * interval '1 second',
       CASE WHEN fixture.is_adjustment
            THEN CASE WHEN n % 2 = 0 THEN 'count correction' ELSE 'other' END END
FROM generate_series(1, :'transaction_count'::integer) n
JOIN perf_batches batch ON batch.number = (n - 1) % :'batch_count'::integer + 1
CROSS JOIN LATERAL (VALUES (
  n > :'transaction_count'::integer - :'adjustment_count'::integer AND n > :'batch_count'::integer
)) fixture(is_adjustment)
JOIN users u ON u.email = 'performance@example.test';
COMMIT;

ANALYZE;
SELECT (SELECT count(*) FROM items) AS items,
       (SELECT count(*) FROM batches) AS batches,
       (SELECT count(*) FROM transactions) AS transactions;
