# 02. Functional Requirements

Priority: **M** = must have for v1, **S** = should have, **C** = could have (later).

## FR-AUTH: Authentication and roles

- **FR-AUTH-001 (M)** Users log in with email and password. Passwords are hashed with bcrypt (cost 12) or argon2id.
- **FR-AUTH-002 (M)** Sessions use HTTP-only, secure, same-site cookies with a 30-minute idle timeout and an 8-hour absolute limit.
- **FR-AUTH-003 (M)** Roles and permissions:

| Action | ADMIN | MANAGER | STAFF | VIEWER |
|--------|:-----:|:-------:|:-----:|:------:|
| View items, stock, alerts, dashboard | Y | Y | Y | Y |
| View transaction history | Y | Y | Y | Y |
| Receive, issue, return stock | Y | Y | Y | N |
| Adjust and dispose stock | Y | Y | N | N |
| Create/edit items, categories, suppliers | Y | Y | N | N |
| Import CSV | Y | Y | N | N |
| Export reports and CSV | Y | Y | N | Y |
| Manage users and roles | Y | N | N | N |
| Deactivate items | Y | Y | N | N |

- **FR-AUTH-004 (M)** Admins create users and assign roles. Users cannot register themselves.
- **FR-AUTH-005 (M)** Users can change their own password. Admins can reset another user's password, which forces a change at next login.
- **FR-AUTH-006 (M)** After 5 failed logins, the account is locked for 15 minutes.
- **FR-AUTH-008 (M)** Users can view and correct their own full name and email address. Email uniqueness is enforced and each correction writes an audit log entry.
- **FR-AUTH-007 (S)** Optional TOTP 2FA for ADMIN and MANAGER accounts.

## FR-ITEM: Item catalog

- **FR-ITEM-001 (M)** Create an item with: SKU (unique), name, generic name (optional), category, unit of measure, reorder level, storage location, controlled-substance flag, and notes.
- **FR-ITEM-002 (M)** Units are from a fixed list: piece, tablet, capsule, vial, ampule, box, bottle, pack, sachet, tube, roll, pair, set, other.
- **FR-ITEM-003 (M)** Edit an item. Every edit writes an audit log entry with the before and after values.
- **FR-ITEM-004 (M)** Deactivate an item instead of deleting it. Deactivated items are hidden from pickers but still visible in reports and history.
- **FR-ITEM-005 (M)** Search items by name, generic name, SKU, or category. Search is case-insensitive and matches partial text.
- **FR-ITEM-006 (M)** Categories are managed by ADMIN and MANAGER (for example: Medicines, Medical supplies, Laboratory, Dental, Office). Categories cannot be deleted if items use them.
- **FR-ITEM-007 (S)** Each item can have a barcode value. The barcode must be unique if set.
- **FR-ITEM-008 (M)** Show the item detail page: all batches with on-hand quantity, last movement, and full history.

## FR-SUP: Suppliers

- **FR-SUP-001 (M)** Create, edit, and deactivate suppliers with name, contact person, phone, email, and address.
- **FR-SUP-002 (M)** Suppliers are optional on batches but shown in the receiving history when set.

## FR-BATCH: Batches

- **FR-BATCH-001 (M)** A batch is created automatically when receiving stock. Batch identity fields are item, batch number, and expiry date. Each receipt records supplier and actual unit cost; the batch maintains its moving weighted-average unit cost.
- **FR-BATCH-002 (M)** Batch number is required, trimmed, and unique per item using a case-insensitive comparison while preserving its display form.
- **FR-BATCH-003 (M)** Expiry date is required for items flagged as having expiry. Items can be configured as "has expiry: yes/no" (default yes).
- **FR-BATCH-004 (M)** Batches cannot be created with an expiry date in the past, unless the request is an opening-stock import flagged as such by MANAGER or ADMIN.
- **FR-BATCH-005 (M)** Batches with zero on-hand quantity are hidden by default and shown with a filter.
- **FR-BATCH-006 (M)** Receiving an existing item and batch number with a different expiry date is rejected as a conflict; batch expiry identity is immutable.

## FR-RCV: Receiving

- **FR-RCV-001 (M)** Record a receipt with: item, batch number, expiry date, quantity (positive integer), unit cost, supplier, delivery reference (delivery receipt or invoice number), received date (default today), and notes.
- **FR-RCV-002 (M)** Receiving one item creates or reuses a batch and writes one RECEIVE transaction.
- **FR-RCV-003 (M)** Support multi-line receiving: one receipt with several items, saved in a single database transaction. Either all lines save or none do.
- **FR-RCV-005 (M)** Receiving into an existing batch recalculates its moving weighted-average unit cost from current on-hand value and the new receipt value, rounded to the nearest centavo.
- **FR-RCV-004 (S)** Scan a barcode to select the item during receiving.

## FR-ISS: Issuing

- **FR-ISS-001 (M)** Record an issue with: item, quantity, destination department or purpose (free text, max 100 characters), and optional reference (for example: procedure slip number). Do not store patient names in this field.
- **FR-ISS-002 (M)** The system suggests the batch with the earliest expiry date that has stock (FEFO). The user may override the batch, and the override is recorded.
- **FR-ISS-003 (M)** Quantity cannot exceed on-hand quantity of the chosen batch. If it does, the system rejects the request and shows available quantity.
- **FR-ISS-004 (M)** Issuing a quantity spanning multiple batches is supported: the user confirms a split, and each batch gets its own ISSUE transaction in one database transaction.
- **FR-ISS-005 (M)** Issuing an expired batch (expiry date before today) is blocked unless the user is MANAGER or ADMIN and gives a reason. This is a privileged override, not a second-person approval, and the reason is stored on every resulting ISSUE transaction.
- **FR-ISS-006 (S)** Issue several items in one "issue slip" with one shared reference. Until this post-pilot feature is implemented, an issue operation accepts exactly one item, though FEFO may split it across several batches.
- **FR-ISS-007 (M)** Controlled-substance items require an additional field: name of the authorized staff member who received the item. This is free text stored on the transaction.

## FR-RET: Returns

- **FR-RET-001 (S)** Return unused stock to its original batch with a RETURN transaction. The return must reference an existing ISSUE transaction and cannot exceed the quantity issued on that transaction minus prior returns.

## FR-ADJ: Adjustments and disposal

- **FR-ADJ-001 (M)** Adjust a batch up or down with a reason from a fixed list: count correction, breakage, loss, theft, other (notes required for "other").
- **FR-ADJ-002 (M)** Dispose of stock with a reason from: expired, damaged, recalled, contaminated, other. Disposal reduces on-hand quantity and records a DISPOSE transaction.
- **FR-ADJ-003 (M)** An adjustment cannot make on-hand quantity negative.
- **FR-ADJ-004 (M)** An adjustment or disposal requires a second user with MANAGER or ADMIN role to approve when `abs(qty_change) > max(configured unit threshold, configured percentage of current batch on-hand)`. Equality does not require approval. Defaults are 10 units and 10%. Status: PENDING, APPROVED, REJECTED. Stock changes only when approved.
- **FR-ADJ-005 (M)** Users cannot approve their own requests.

## FR-STOCK: Stock levels and alerts

- **FR-STOCK-001 (M)** Stock list shows each active item with: total on-hand, number of batches, nearest expiry date, reorder level, status (OK, LOW, OUT).
- **FR-STOCK-002 (M)** Status rules: OUT when on-hand = 0; LOW when 0 < on-hand <= reorder level; OK otherwise.
- **FR-STOCK-003 (M)** Dashboard shows: count of OUT items, count of LOW items, count of batches expiring within 90 days, expired batches still holding stock, and the last 10 transactions.
- **FR-STOCK-004 (M)** Near-expiry window is configurable by ADMIN (default 90 days) in settings.
- **FR-STOCK-005 (M)** Alerts list can be filtered by type (low stock, out of stock, near expiry, expired with stock).
- **FR-STOCK-006 (S)** Email notification once per day to MANAGER and ADMIN users listing new LOW, OUT, and expiring items. Configurable on/off.

## FR-TXN: Transactions and audit

- **FR-TXN-001 (M)** Every stock change creates a transaction record with: id, type, item, batch, signed quantity change, reason or reference, performed-by user, timestamp, and approval reference if applicable.
- **FR-TXN-002 (M)** Transactions are immutable. Corrections are made by a new reversing transaction, never by editing.
- **FR-TXN-003 (M)** Transaction history page can filter by date range, type, item, batch, and user, and can be exported to CSV.
- **FR-TXN-004 (M)** Audit log records changes to users, items, suppliers, categories, and settings (who, what, before, after, when).

## FR-IMP: Import and export

- **FR-IMP-001 (M)** Download a CSV template for items.
- **FR-IMP-002 (M)** Import items from CSV. Show a preview with valid rows and row-level errors. The user may explicitly exclude invalid rows; the resulting selected valid set commits only after confirmation and commits atomically. A failed commit writes nothing.
- **FR-IMP-003 (M)** Import opening stock from CSV (item SKU, batch number, expiry date, quantity, unit cost). Creates RECEIVE transactions with reason "Opening balance". Requires MANAGER or ADMIN.
- **FR-IMP-004 (M)** Export items, current stock, and transactions to CSV (UTF-8 with BOM for Excel compatibility).
- **FR-IMP-005 (S)** Export stock list and alerts to PDF using a print-friendly page.

## FR-REP: Reports

- **FR-REP-001 (M)** Stock valuation report: on-hand quantity and value per item and per category, as of a chosen date.
- **FR-REP-002 (M)** Usage report: quantity issued per item over a date range, grouped by department or purpose.
- **FR-REP-003 (M)** Expiry report: all batches expiring within a chosen number of days, with quantity and value at risk.
- **FR-REP-004 (M)** Disposal and adjustment report: all DISPOSE and ADJUST transactions in a date range, grouped by reason.
- **FR-REP-005 (S)** Reorder suggestion: items at or below reorder level, with suggested order quantity (reorder level x 2 minus on-hand, minimum 0).

## FR-LBL: Labels and scanning

- **FR-LBL-001 (S)** Generate printable QR code labels for items and storage locations. Each QR encodes the item SKU or location code.
- **FR-LBL-002 (M)** Camera-based barcode scanning on mobile and tablet using the browser camera. Scanning looks up the item by SKU or barcode.
- **FR-LBL-003 (M)** USB barcode scanners work in any text input field. The item search field must accept scanner input and select the matching item on Enter.

## FR-SET: Settings

- **FR-SET-001 (M)** ADMIN can set: clinic name, near-expiry window (days), default currency (PHP, fixed in v1), approval threshold for adjustments, and the Data Protection Officer name and email shown in the privacy notice.
- **FR-SET-002 (M)** Storage locations (for example: Pharmacy Shelf A, Cold Room, Store Room) are managed by ADMIN and MANAGER.
