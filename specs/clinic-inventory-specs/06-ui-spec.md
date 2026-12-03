# 06. UI and UX Specification

## 1. Principles

- **Fast for repeat tasks.** Issuing and receiving must work in a few taps or keystrokes. Scanner input is a first-class path.
- **Show the risk first.** Low stock, out of stock, and expiring items are visible on the first screen.
- **Hard to make irreversible mistakes.** Confirm destructive actions. Show the batch and quantity before saving a transaction.
- **Plain language.** Use the words staff use: "Issue", "Receive", "Dispose". Avoid "egress" or "SKU" without a tooltip on first use.
- **Works on tablets.** Touch targets at least 44 x 44 px. Layouts must work at 360 px wide.

The pilot uses a restrained clinical visual style built from the specified accessible component system. Prioritize clarity, fast scanning, mobile use, and visible status over decorative branding. Display the configured clinic name; custom brand design is outside the pilot scope.

## 2. Navigation

Primary navigation (bottom bar on phones, left sidebar on desktop and tablet):

1. Dashboard
2. Stock
3. Receive
4. Issue
5. Items
6. More: Transactions, Approvals, Reports, Import/Export, Suppliers, Settings, Users

Items shown or hidden by role (see FR-AUTH-003). Hidden items are not rendered at all, not just disabled.

A global search box in the top bar searches items by name, SKU, or barcode. Pressing Enter with an exact SKU or barcode match opens the item directly.

## 3. Screens

### 3.1 Login
- Email, password, "Sign in" button.
- Error message for wrong credentials does not reveal which field was wrong.
- If `must_change_password` is set, redirect to Change Password before anything else.

The account menu includes **My profile**, where a user can view and correct their own full name and email address.

### 3.2 Dashboard
- Summary cards: Out of stock, Low stock, Expiring in 90 days, Expired with stock. Each card links to the filtered alerts list.
- Table: "Needs attention", top 10 alerts sorted by severity.
- Panel: last 10 transactions.
- Quick actions: Receive stock, Issue stock, Scan item.

### 3.3 Stock list
- Table columns: Item, Category, On hand, Reorder level, Status badge, Nearest expiry, Location.
- Filters: status, category, storage location, text search.
- Row tap opens item detail.
- Export button (CSV, PDF of the current filter).

### 3.4 Item detail
- Header: name, SKU, barcode, category, unit, storage location, controlled badge.
- Section "Batches": table of batch number, expiry date (color coded), on hand, moving weighted-average cost, and receipt-supplier history. Empty batches hidden with a toggle.
- Section "Recent transactions" for this item.
- Buttons: Edit (MANAGER+), Deactivate (MANAGER+), Receive, Issue.

### 3.5 Item create and edit
- Form fields as in FR-ITEM-001. SKU is auto-suggested but editable.
- "Has expiry" and "Controlled" toggles with helper text.
- Duplicate SKU or barcode is shown inline before submit (async check).

### 3.6 Receive stock
- Header fields: supplier, delivery reference, date received, notes.
- Line list: item (search or scan), batch number, expiry date, quantity, unit cost (PHP, two decimals, stored as centavos).
- "Add line" button. Lines can be removed before saving.
- Batch number autocompletes from existing batches of the selected item to prevent typos. A new batch number is accepted with a confirmation.
- Expired expiry date shows a blocking error.
- Save shows a summary (lines, total value) and a confirm step.
- If confirmation is interrupted, keep the reviewed delivery available to retry in the same signed-in tab. A retry recovers the saved Receipt or completes the delivery if it did not save.
- After success: show the created receipt with an option to print.

### 3.7 Issue stock
- Step 1: destination or purpose (text with recent entries suggested), reference (optional).
- Destination and reference fields show persistent helper text: do not enter patient names or identifiers.
- Step 2: add items. Item selection by search or scan.
- For each item: quantity input. The system shows the FEFO batch suggestion with available quantity.
  - "Change batch" opens a list of batches with expiry dates and quantities.
  - If the quantity spans batches, the split is displayed and must be confirmed.
- Controlled items require "Authorized receiver name" before the line can be added. Helper text states that this must identify authorized clinic staff, never a patient.
  - Expired batch selection shows a warning and requires a MANAGER/ADMIN to enter an override reason (blocked for STAFF with a clear message). This is not a second-person approval.
- Review step lists every transaction to be created. Confirm to save.

### 3.8 Adjustments and disposal
- Reached from item detail or from the batch row (overflow menu).
- Form: batch (pre-filled), change quantity, reason from list, note.
- Shows current on-hand and resulting on-hand before submit.
- If approval is required, the message reads: "This needs approval from a manager or admin. Request sent." and the request appears under Approvals.

### 3.9 Approvals
- List of PENDING requests with requester, item, batch, quantity, reason.
- Approve and Reject buttons. Rejection requires a note.
- The approve button is hidden for the requester's own requests.

### 3.10 Transactions
- Table with date/time, type, item, batch, quantity change (signed, colored), destination or reason, performed by.
- Filters as in FR-TXN-003. Export CSV.
- Each row opens a detail panel with reference and related transaction links.

### 3.11 Reports
- Tabs: Valuation, Usage, Expiry, Adjustments, Reorder.
- Each tab: filters on top, table below, Export CSV and Print buttons.
- Charts optional; the table is the source of truth.

### 3.12 Import and export
- Download template button.
- Upload area with drag-and-drop and file picker. Accepts .csv only.
- Preview table: valid rows in green, error rows in red with the error message. Commit is disabled if there are any errors, unless the user explicitly excludes invalid rows and chooses to import the remaining valid set. That selected set commits atomically.
- Export buttons for items, stock, and transactions.

### 3.13 Suppliers, Categories, Storage locations, Users, Settings
- Standard list and edit forms. Deactivate instead of delete.

## 4. Scanner behavior

- **Camera:** "Scan" button opens a full-screen camera view with a cancel button. A successful scan closes the view and opens the item. Scan errors (no camera permission) show a message with instructions to enable camera access.
- **USB scanner:** the global search field and every item picker accept scanner input. A scan ends with Enter. If the code matches an item, the item is selected; if not, show "No item with code X".
- Scanned code is never auto-submitted as a transaction. The user always confirms quantity.

## 5. Offline and connectivity

- The app shell loads offline after first visit.
- Stock data shown offline is labeled "Last updated [time]" and marked as possibly out of date.
- Write actions (receive, issue, adjust, dispose, approve) are disabled when offline, with the message "You are offline. Connect to save changes."
- Reconnecting refreshes all cached data automatically.

## 6. Feedback and errors

- Success: toast message at the bottom, 4 seconds, with an "Undo" link only for actions that support reversal (not required in v1; show the transaction ID instead).
- Errors from the API show the message field from the error response. Field-level validation errors appear under the field.
- Loading states use skeleton rows, not spinners, for tables.
- Empty states include a short sentence and the primary action (for example: "No items yet. Add your first item.").

## 7. Formatting

- Dates: `20 Nov 2026` in tables; `20 Nov 2026, 2:15 PM` for timestamps. Time zone Asia/Manila.
- Money: `₱1,250.00`. Store centavos, format for display only.
- Quantities: thousands separators; units displayed after the number (for example: `120 tablets`).
- Expiry color rules:
  - Expired: red
  - Within 30 days: orange
  - Within near-expiry window: yellow
  - Otherwise: neutral

## 8. Accessibility

- Status is never indicated by color alone; always include text or an icon.
- Focus order follows visual order. Modals trap focus and return focus on close.
- All form fields have visible labels.
- Tables use proper `<th>` scope attributes and provide a card layout on screens under 640 px.
- Text contrast at least 4.5:1.

## 9. Language

- v1 is in English. Strings are kept in a message file (`src/lib/i18n/en.json`) so Filipino or other translations can be added without code changes.
