# 03. Data Model

Database: PostgreSQL 15 or newer. All primary keys are `uuid` generated with `gen_random_uuid()`. All tables have `created_at timestamptz default now()` and `updated_at timestamptz default now()` unless stated otherwise.

## 1. Entities

### users
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| full_name | text NOT NULL | |
| email | citext UNIQUE NOT NULL | Use the `citext` extension for case-insensitive uniqueness |
| password_hash | text NOT NULL | bcrypt or argon2id |
| role | user_role NOT NULL | enum: ADMIN, MANAGER, STAFF, VIEWER |
| is_active | boolean NOT NULL default true | |
| must_change_password | boolean NOT NULL default false | |
| credential_version | integer NOT NULL default 0 | Incremented on password changes, resets, and deactivation to invalidate existing sessions. |
| privacy_acknowledged_at | timestamptz NULL | Time of the user's first privacy notice acknowledgment. |
| failed_login_count | int NOT NULL default 0 | |
| locked_until | timestamptz NULL | |
| totp_secret | text NULL | Encrypted at rest (FR-AUTH-007) |
| last_login_at | timestamptz NULL | |

### categories
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| name | text UNIQUE NOT NULL | |

### storage_locations
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| code | text UNIQUE NOT NULL | Short code used on QR labels, for example `PH-A1` |
| name | text NOT NULL | |
| is_active | boolean NOT NULL default true | |

### suppliers
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| name | text NOT NULL | |
| contact_person | text NULL | |
| phone | text NULL | |
| email | text NULL | |
| address | text NULL | |
| is_active | boolean NOT NULL default true | |

### items
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| sku | citext UNIQUE NOT NULL | Trim on input; preserve display form |
| barcode | text UNIQUE NULL | Partial unique index where not null |
| name | text NOT NULL | |
| generic_name | text NULL | |
| category_id | uuid FK categories NOT NULL | |
| unit | item_unit NOT NULL | enum: piece, tablet, capsule, vial, ampule, box, bottle, pack, sachet, tube, roll, pair, set, other |
| reorder_level | int NOT NULL default 0 CHECK (>= 0) | |
| storage_location_id | uuid FK storage_locations NULL | |
| has_expiry | boolean NOT NULL default true | |
| is_controlled | boolean NOT NULL default false | Requires authorized receiver name on issue (FR-ISS-007) |
| notes | text NULL | |
| is_active | boolean NOT NULL default true | |

### batches
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| item_id | uuid FK items NOT NULL | |
| batch_number | citext NOT NULL | Trim on input; preserve display form |
| expiry_date | date NULL | Required if the item has `has_expiry = true` (enforced in service layer and by CHECK constraint below) |
| weighted_average_cost_centavos | bigint NOT NULL CHECK (>= 0) | Current moving weighted-average cost, rounded to nearest centavo |
| received_at | timestamptz NOT NULL default now() | |
| created_by | uuid FK users NOT NULL | |

Constraints:
- `UNIQUE (item_id, batch_number)`
- `CHECK (expiry_date IS NOT NULL OR <item has_expiry = false>)` is enforced in the service layer, because it spans two tables.

### receipts
One recorded delivery event. Its lines are the RECEIVE transactions that point
to it.

| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| delivery_reference | text NULL | Delivery receipt or invoice number |
| supplier_id | uuid FK suppliers NULL | Shared supplier for the delivery |
| received_on | date NOT NULL | Defaults to the clinic's current date |
| notes | text NULL | |
| received_by | uuid FK users NOT NULL | |
| line_count | int NOT NULL | Number of positions reserved for the confirmed receipt's lines |
| confirmation_id | uuid NULL | Client-generated UUID, unique per receiving user when present |
| confirmation_fingerprint | text NULL | SHA-256 digest of the validated receipt fields. Present when the confirmation UUID is supplied |

### transactions
Immutable ledger of all stock changes.

| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| txn_type | txn_type NOT NULL | enum: RECEIVE, ISSUE, RETURN, ADJUST, DISPOSE, REVERSAL |
| item_id | uuid FK items NOT NULL | Denormalized for fast queries |
| batch_id | uuid FK batches NOT NULL | |
| qty_change | int NOT NULL CHECK (qty_change <> 0) | Signed: positive adds stock, negative removes |
| unit_cost_centavos | bigint NOT NULL CHECK (>= 0) | Actual cost for RECEIVE; applicable weighted-average cost snapshot for other movements |
| reason | text NULL | Required for ADJUST and DISPOSE (enum values from FR-ADJ) |
| destination | text NULL | Department or purpose for ISSUE (max 100 chars) |
| reference | text NULL | Delivery receipt, slip number, or procedure reference |
| authorized_receiver | text NULL | Required for controlled items on ISSUE |
| related_txn_id | uuid FK transactions NULL | Set for RETURN (points to ISSUE) and REVERSAL (points to original) |
| receipt_id | uuid FK receipts NULL | Set on RECEIVE transactions created for a receipt |
| receipt_line | int NULL | Zero-based position within the confirmed receipt, unique per receipt |
| approval_id | uuid FK approvals NULL UNIQUE | Set when approval was required |
| note | text NULL | Note supplied for an adjustment or disposal |
| performed_by | uuid FK users NOT NULL | |
| occurred_at | timestamptz NOT NULL default now() | Business date/time; may differ from created_at for backdated receipts |
| created_at | timestamptz NOT NULL default now() | |

Rules:
- Application role has INSERT and SELECT only on this table. No UPDATE or DELETE (enforce with database grants and a trigger that raises an exception on UPDATE/DELETE).
- Sign convention: RECEIVE > 0, ISSUE < 0, RETURN > 0, ADJUST either sign, DISPOSE < 0, REVERSAL is the opposite sign of the original.
- A reversal copies the original transaction's `unit_cost_centavos`.
- Receiving an existing batch updates `weighted_average_cost_centavos` atomically using current on-hand value plus the new receipt value. Stock reductions do not change the average.
- A transaction may have at most one direct REVERSAL. A reversal may itself be reversed.
- A REVERSAL that reduces stock is rejected when it would make batch on-hand negative.

### approvals
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| status | approval_status NOT NULL | enum: PENDING, APPROVED, REJECTED |
| requested_by | uuid FK users NOT NULL | |
| decided_by | uuid FK users NULL | Must differ from requested_by (CHECK) |
| batch_id | uuid FK batches NOT NULL | |
| requested_txn_type | txn_type NOT NULL | ADJUST or DISPOSE |
| qty_change | int NOT NULL | |
| reason | text NOT NULL | |
| request_note | text NULL | |
| decision_note | text NULL | |
| requested_at | timestamptz NOT NULL default now() | |
| decided_at | timestamptz NULL | |

When a pending approval is approved, the service creates the transaction and links it via `approvals.id` on the transaction. The approval row is the only mutable part of this workflow.

### audit_log
| Column | Type | Notes |
|--------|------|-------|
| id | bigserial PK | |
| entity | text NOT NULL | For example: items, suppliers, users, settings |
| entity_id | text NOT NULL | |
| action | text NOT NULL | CREATE, UPDATE, DEACTIVATE, LOGIN, LOGIN_FAILED, PASSWORD_CHANGE, IMPORT, EXPORT |
| before_data | jsonb NULL | |
| after_data | jsonb NULL | |
| performed_by | uuid FK users NULL | Null for system actions |
| ip_address | inet NULL | |
| occurred_at | timestamptz NOT NULL default now() | |

Append-only, same trigger protection as `transactions`.

### settings
Single-row table with clinic settings.

| Column | Type | Notes |
|--------|------|-------|
| id | int PK CHECK (id = 1) | |
| clinic_name | text NOT NULL | |
| near_expiry_days | int NOT NULL default 90 | |
| adjustment_approval_units | int NOT NULL default 10 | |
| adjustment_approval_percent | int NOT NULL default 10 | |
| daily_digest_enabled | boolean NOT NULL default true | |
| dpo_name | text NOT NULL | Displayed in the privacy notice |
| dpo_email | citext NOT NULL | Displayed in the privacy notice |

## 2. Stock calculation

On-hand per batch:

```sql
SELECT batch_id, SUM(qty_change) AS on_hand
FROM transactions
GROUP BY batch_id;
```

Expose this through a view `v_batch_stock` (batch id, item id, on_hand) and a view `v_item_stock` (item id, total on_hand, nearest expiry among batches with stock > 0, batch count with stock). Views are the single source of truth for stock figures. Application code must not compute stock another way.

Inventory value as of a timestamp is the sum of
`qty_change * unit_cost_centavos` for transactions through that timestamp.

## 3. Concurrency and integrity

- Every operation that reduces stock locks the batch row: `SELECT id FROM batches WHERE id = $1 FOR UPDATE`, then checks on-hand from `v_batch_stock`, then inserts the transaction, all in one database transaction.
- Multi-line operations (multi-line receiving, multi-batch issue, CSV commit) run in one database transaction. Failure rolls everything back.
- Foreign keys use `ON DELETE RESTRICT`. Nothing cascades deletion.
- Indexes:
  - `transactions (batch_id, occurred_at)`
  - `transactions (item_id, occurred_at)`
  - `transactions (txn_type, occurred_at)`
  - `batches (item_id, expiry_date)`
  - `items (name)` and `items (sku)` for search, plus a trigram index on `name` and `generic_name` (`pg_trgm`)

## 4. Seed data

Seed script creates:
- One ADMIN user (credentials from environment variables; forced password change on first login)
- Default categories: Medicines, Medical Supplies, Laboratory, Dental, Office Supplies
- One settings row with defaults

## 5. Migration rules

- Use a migration tool (Prisma Migrate or Drizzle Kit). Never edit a migration that has been applied; create a new one.
- Each migration must run on an empty database and on a database with data.
