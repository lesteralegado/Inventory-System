# 04. API Specification

Base path: `/api/v1`. All requests and responses are JSON (`Content-Type: application/json`) unless stated otherwise. Dates use ISO 8601. Money fields are integers in centavos and end with `_centavos`.

## 1. Conventions

- **Authentication:** session cookie set by `POST /auth/login`. CSRF protection: require header `X-CSRF-Token` on all non-GET requests. Token is issued in a readable cookie.
- **Pagination:** `?page=1&page_size=25` (max `page_size` = 100). Response includes `meta: { page, page_size, total }`.
- **Sorting:** `?sort=name` or `?sort=-name` (descending).
- **Errors:**

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 4 units available in batch LT2024-118.",
    "details": { "available": 4, "requested": 6 }
  }
}
```

Standard error codes: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `INSUFFICIENT_STOCK` (409), `APPROVAL_REQUIRED` (202 or 409, see transactions), `EXPIRED_BATCH` (409), `ACCOUNT_LOCKED` (423), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

- **Validation:** Zod schemas. On failure, `details` lists each field path and message.
- **Application shutdown:** New work received during the termination drain returns HTTP 503 with `SERVICE_UNAVAILABLE` and a server request ID. Existing work can finish within the drain deadline.
- **Rate limits:** 300 requests per minute per user; 10 login attempts per minute per IP.

## 2. Auth

| Method | Path | Role | Description |
|--------|------|------|-------------|
| POST | /auth/login | public | Body: `{ email, password }`. Sets session cookie. Returns user. |
| POST | /auth/logout | any | Destroys session. |
| GET | /auth/me | any | Returns current user and permissions. |
| PATCH | /auth/me | any | Change the current user's `full_name` or `email`; enforces unique email and writes an audit entry. |
| POST | /auth/change-password | any | Body: `{ current_password, new_password }`. Min 12 characters. |
| GET | /auth/privacy-notice | any | Returns `{ dpo_name, dpo_email }` after any required password change. |
| POST | /auth/privacy-notice/acknowledge | any | Accepts an empty object and returns the user with `privacy_acknowledged_at`. Repeating it preserves the original acknowledgment time. |
| POST | /auth/totp/setup | ADMIN, MANAGER | Returns secret and QR URI (FR-AUTH-007). |
| POST | /auth/totp/verify | ADMIN, MANAGER | Body: `{ code }`. |

If the login request includes an `Origin` that differs from `APP_URL`, the API returns HTTP 403 with `error.code` set to `ORIGIN_MISMATCH`. The request is rejected before authentication or session creation.

## 3. Users (ADMIN)

| Method | Path | Description |
|--------|------|-------------|
| GET | /users | List users |
| POST | /users | Create user. Body: `{ full_name, email, role, temporary_password }`. Sets `must_change_password = true`. |
| PATCH | /users/:id | Update name, role, or is_active |
| POST | /users/:id/reset-password | Body: `{ temporary_password }` |

## 4. Categories and storage locations

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /categories | any | List |
| POST | /categories | ADMIN, MANAGER | Create |
| PATCH | /categories/:id | ADMIN, MANAGER | Rename |
| DELETE | /categories/:id | ADMIN, MANAGER | Fails with CONFLICT if items use it |
| GET | /storage-locations | any | List |
| POST | /storage-locations | ADMIN, MANAGER | Create |
| PATCH | /storage-locations/:id | ADMIN, MANAGER | Update or deactivate |

## 5. Suppliers

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /suppliers | any | List, search by name |
| POST | /suppliers | ADMIN, MANAGER | Create |
| PATCH | /suppliers/:id | ADMIN, MANAGER | Update or deactivate |

## 6. Items

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /items | any | Query: `q`, `category_id`, `status` (OK, LOW, OUT), `include_inactive`. Returns item with stock summary. |
| POST | /items | ADMIN, MANAGER | Create. Body: `{ sku, barcode?, name, generic_name?, category_id, unit, reorder_level, storage_location_id?, has_expiry, is_controlled, notes? }` |
| GET | /items/:id | any | Item detail with batches and on-hand |
| PATCH | /items/:id | ADMIN, MANAGER | Update fields. Writes audit log. |
| POST | /items/:id/deactivate | ADMIN, MANAGER | Sets `is_active = false` |
| GET | /items/lookup | any | Query: `code` (matches SKU or barcode exactly). Used by scanners. Returns the active item, 404 when unmatched, or 409 when two active items match. |
| GET | /items/identity | ADMIN, MANAGER | Query: `field` (sku or barcode), `value`, optional `item_id` to exclude the item being edited. Returns `{ unavailable }`, including identifiers assigned to inactive items. |

## 7. Batches

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /items/:id/batches | any | Query: `include_empty` (default false) |
| GET | /batches/:id | any | Batch detail with on-hand |

Batches are created through receiving, not directly.

## 8. Receiving

| Method | Path | Role | Description |
|--------|------|------|-------------|
| POST | /receipts | ADMIN, MANAGER, STAFF | Multi-line receiving. Body below. |
| GET | /receipts/:id | any | Receipt header and its RECEIVE transactions; used by the success and print views. |

```json
{
  "confirmation_id": "55190280-9a9a-42eb-9dec-a0528840d0d0",
  "delivery_reference": "DR-2026-0412",
  "supplier_id": "uuid",
  "received_on": "2026-11-20",
  "notes": "Delivered by courier",
  "lines": [
    {
      "item_id": "uuid",
      "batch_number": "LT2026-118",
      "expiry_date": "2027-08-31",
      "quantity": 50,
      "unit_cost_centavos": 1250
    }
  ]
}
```

Response `201`: receipt summary with created batch IDs and transaction IDs. All lines commit or none do. A confirmed Receipt and its RECEIVE transactions are immutable; corrections use transaction reversals.

The received date cannot be later than today in Asia/Manila.

Clients may generate an optional UUID `confirmation_id` for each reviewed delivery. If the confirmation outcome is unknown, the same signed-in user can repeat the request with the same UUID and fields. The first successful request commits the Receipt, its RECEIVE transactions, and the Batch cost changes together. A replay returns the original Receipt and transaction IDs with `201` and leaves the ledger unchanged. Concurrent copies produce one Receipt. If the first request never commits, a valid retry can create the Receipt.

Reusing a committed confirmation UUID with different validated fields returns `409 CONFLICT` on `confirmation_id` and saves nothing. Use a fresh UUID for a separate delivery, even if its delivery reference and Batch match a previous Receipt. Every submission still requires authentication, receiving permission, and CSRF validation. If the UUID is omitted, each successful request creates a new Receipt.

Receipts accept 1 to 50 lines. The date defaults to today in Asia/Manila. An expiry date is required for items that track expiry and must be today or later. Field-specific errors identify the zero-based line index (for example, `lines.2.expiry_date`).

## 9. Issuing

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /items/:id/issue-suggestion | any | Query: `quantity`. Returns FEFO allocation: `[{ batch_id, batch_number, expiry_date, available, take }]`. |
| POST | /issues | ADMIN, MANAGER, STAFF | Body: `{ reference?, destination, lines: [{ item_id, quantity, batch_id?, authorized_receiver?, expired_override_reason? }] }`. The pilot accepts exactly one item line; if `batch_id` is omitted, FEFO allocation may split that item across batches. `expired_override_reason` is accepted only from MANAGER or ADMIN and is required for an expired batch. Returns created transactions. |

The Issue, adjustment and disposal endpoints accept an optional UUID `confirmation_id`.
Retry an unknown outcome with the same signed-in account, UUID and validated fields.
A committed retry returns the original result, including any pending approval.
Reusing the UUID for a different movement returns `409 CONFLICT`.
Omitting it keeps the existing behavior of creating a separate movement per successful submission.

FEFO excludes expired stock from automatic suggestions. To issue expired stock, a manager or administrator must explicitly select the batch and give a reason. Manual batch selection is audited. Issue responses include one transaction per batch.

Clients must submit `expected_allocation: [{ batch_id, take }]` for multi-batch issues and may provide it for single-batch issues. Use the batch IDs and quantities from the reviewed suggestion. If that allocation changes before the write, the API returns `CONFLICT`. A shortage returns `INSUFFICIENT_STOCK` with `{ available, requested }` in `details` and saves no transactions.


## 10. Returns

| Method | Path | Role | Description |
|--------|------|------|-------------|
| POST | /returns | ADMIN, MANAGER, STAFF | Body: `{ related_txn_id, quantity, notes? }`. Validates against remaining issued quantity. |

## 11. Adjustments and disposal

| Method | Path | Role | Description |
|--------|------|------|-------------|
| POST | /adjustments | ADMIN, MANAGER | Body: `{ batch_id, qty_change, reason, note? }`. Returns `201` with the transaction or `202` with the approval, including its `id` and `status: PENDING`. The same threshold applies to both roles. |
| POST | /disposals | ADMIN, MANAGER | Body: `{ batch_id, quantity, reason, note? }`. Same approval logic. |
| GET | /approvals | ADMIN, MANAGER | Query: `status` defaults to PENDING. Each approval includes requester, item, batch, current batch `on_hand`, item `unit`, and the resulting `transaction_id` when approved. |
| POST | /approvals/:id/approve | ADMIN, MANAGER | Optional `expected_on_hand` guards the reviewed balance. Returns `200` with the decided approval and its transaction. Returns `403` for the requester and `409` if already decided, the reviewed balance changed, or stock cannot cover the movement. |
| POST | /approvals/:id/reject | ADMIN, MANAGER | Body: `{ decision_note }` required. Returns `200` with the decided approval. Returns `403` for the requester and `409` if already decided. |

Reversals (correcting a wrong transaction): `POST /transactions/:id/reverse` with body `{ reason }`, ADMIN or MANAGER only. Creates a REVERSAL transaction. Returns `201` with the reversal. A transaction may have only one direct reversal; a reversal may itself be reversed. Returns `409` for an existing direct reversal or a stock-reducing reversal that would make batch on-hand negative.

## 12. Stock, alerts, and dashboard

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /stock | any | Query: `status`, `category_id`, `storage_location_id`, `q`. Returns paginated active items with ledger-derived on-hand, in-stock batch count, and nearest expiry. |
| GET | /stock/batches | any | Query: `expiring_within_days`, `expired`, `with_stock` |
| GET | /alerts | any | Query: `type` (LOW, OUT, NEAR_EXPIRY, EXPIRED_WITH_STOCK). Returns paginated active alerts. Expiry alerts require positive batch stock. |
| GET | /dashboard | any | Counts for OUT, LOW, NEAR_EXPIRY, and EXPIRED_WITH_STOCK; the 10 highest-severity active alerts; and the last 10 transactions |

## 13. Transactions

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /transactions | any | Query: `from`, `to`, `type`, `item_id`, `batch_id`, `performed_by`, `page`, `page_size` |
| GET | /transactions/options | any | Item, batch, and performer choices drawn from transaction history. Batch choices include `item_id`. |
| GET | /transactions/:id | any | Single transaction, including `reversal_id` and `reversal_audited_at` when present. |

History returns `{ data, meta: { page, page_size, total } }` in descending occurrence order. History and detail include `unit_cost_centavos_exact` as decimal text for lossless display of bigint costs. Date-only bounds include the entire selected day in Asia/Manila. Timestamp bounds are inclusive.

No POST, PATCH, or DELETE on this resource except the reversal endpoint above.

## 14. Reports

All reports support `format=json` (default) or `format=csv`. CSV requires export permission. Date filters use inclusive calendar days in Asia/Manila. Valuation CSV includes category and grand totals. Adjustment CSV includes totals by reason. CSV summary rows are labeled in `row_type`.

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /reports/categories | any | Category choices for valuation filters |
| GET | /reports/valuation | any | Query: `as_of` (date), `category_id?` |
| GET | /reports/usage | any | Query: `from`, `to`, `group_by` (item, destination) |
| GET | /reports/expiry | any | Query: `within_days` |
| GET | /reports/adjustments | ADMIN, MANAGER, VIEWER | Query: `from`, `to` |
| GET | /reports/reorder | any | Returns suggested order quantities (post-pilot) |

## 15. Import and export

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /import/items/template | ADMIN, MANAGER | Returns CSV template |
| POST | /import/items/preview | ADMIN, MANAGER | Multipart upload. Returns valid rows and row errors. Does not write. Returns `import_id`. |
| POST | /import/items/:import_id/commit | ADMIN, MANAGER | Commits the previewed file. All-or-nothing. |
| GET | /import/opening-stock/template | ADMIN, MANAGER | Returns opening-stock CSV template |
| POST | /import/opening-stock/preview | ADMIN, MANAGER | Same pattern for opening stock |
| POST | /import/opening-stock/:import_id/commit | ADMIN, MANAGER | |
| GET | /export/items.csv | any with export permission | |
| GET | /export/stock.csv | any with export permission | All active items by default. Optional list filters are `status`, `category_id`, `storage_location_id`, `q` and `sort`. Includes all matching rows. |
| GET | /export/transactions.csv | any with export permission | Same filters as /transactions. Exports all matching rows with a UTF-8 BOM. |

Transaction, item, stock and report CSV downloads share a concurrent export limit. Requests over the limit return `429 RATE_LIMITED`. Downloads that stop making network progress for 30 seconds are closed. A permitted HEAD request validates the filters and returns attachment headers without opening a cursor or recording a download.

Item CSVs use the header returned by the template. The `category` column uses the existing category name and `storage_location` uses the existing location code. Leave barcode, generic name, storage location, and notes empty when they do not apply. Enter the reorder level as a nonnegative integer and the two flags as `true` or `false`.

Send one UTF-8 `.csv` file, up to 5 MB, in the multipart `file` field. A successful item preview returns `{ import_id, valid_rows: [{ row, sku, name }], errors: [{ row, field, message }] }`. Row numbers refer to the first physical line of each CSV record, including the header as line 1. Commit with `{ exclude_invalid: boolean }`. If the preview has errors, commit requires `exclude_invalid: true`. A successful commit returns `{ imported }`.

An item preview is available only to the user who uploaded it. The API retains parsed preview data in memory for up to 24 hours and discards the original upload after parsing. Upload again if the API has restarted or the preview has expired.

Opening stock uses the same upload, row validation, exclusion, and expiry rules as item import. Its template columns are `sku,batch_number,expiry_date,quantity,unit_cost_centavos`. Use an active item SKU, an ISO date (`YYYY-MM-DD`), a positive whole quantity, and a nonnegative whole cost in centavos. Leave expiry blank only if the item does not require it. Historical dates are accepted, and existing batch expiry must match. Opening-stock preview rows include the batch, expiry, quantity, and cost. The commit returns `{ imported, receipt_ids }` and saves all selected lines and receipts in one transaction.

## 16. Settings

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /settings | any | |
| PATCH | /settings | ADMIN | Update `clinic_name`, `near_expiry_days`, `adjustment_approval_units`, `adjustment_approval_percent`, `dpo_name`, or `dpo_email`. Currency is fixed to PHP. Updates append an audit entry. |

## 17. Health

| Method | Path | Role | Description |
|--------|------|------|-------------|
| GET | /health | public | Returns `{ status: "ok", db: "ok" }`. No sensitive details. |

### Browser diagnostics intake

`POST /api/_diagnostics` is an application-log intake outside the versioned inventory API. The browser sends JSON with an integer `status` from 500 through 599 and an optional UUIDv4 `requestId`. The origin must equal `APP_URL`. The browser omits credentials and referrer information.

The intake accepts up to 512 bytes and 20 reports per minute per IP. An accepted report returns 204 and emits only the fixed event category, status, and validated request ID when present. The intake has no database access.
