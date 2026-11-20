# 08. Testing and Acceptance Criteria

## 1. Test levels

| Level | Tool | Scope |
|-------|------|-------|
| Unit | Vitest | Pure logic: FEFO allocation, status rules, approval threshold, expiry checks, CSV parsing |
| Integration | Vitest + Supertest + test Postgres (Docker) | API endpoints against a real database, including transaction rollback |
| Concurrency | Vitest with parallel requests | Two issues against the same batch cannot both succeed beyond available stock |
| End-to-end | Playwright | Key user journeys in a browser, including mobile viewport |
| Accessibility | axe-core in Playwright | No serious or critical violations on main screens |
| Performance | k6 | Load test list endpoints with seeded data (see below) |
| Security | Automated scan (for example, OWASP ZAP baseline) plus the checklist in `07-security-compliance.md` | Before each release |

Test data: a seed script generates 500 items, 3,000 batches, and 100,000 transactions for performance tests.

## 2. Unit test cases (required)

- FEFO allocation picks the earliest expiry first, skips empty batches, and skips expired batches unless the caller is MANAGER/ADMIN with a reason.
- FEFO allocation splits a quantity across batches correctly and fails when total available is less than requested.
- Stock status: quantity 0 gives OUT; quantity equal to reorder level gives LOW; quantity above reorder level gives OK.
- Approval threshold: compare the absolute change with the larger of the configured unit threshold and configured percentage of current batch stock; exactly the threshold does not need approval, while one more unit does.
- Expiry date validation rejects past dates on receipt.
- Money: centavo values are stored and displayed without floating point error (for example, 1250 displays as ₱12.50).
- Moving weighted-average cost combines repeat receipts of the same batch at different prices, rounds to the nearest centavo, remains unchanged on stock reduction, and is snapshotted on each resulting transaction.

## 3. Acceptance criteria

Each criterion has an ID. Tasks in `10-build-plan.md` list the criteria they must satisfy.

### Authentication
- **AC-AUTH-01** A user with a valid account logs in and lands on the dashboard.
- **AC-AUTH-02** Five wrong passwords lock the account; the sixth attempt, even with the correct password, is rejected for 15 minutes.
- **AC-AUTH-03** A VIEWER cannot see the Receive, Issue, or Adjust buttons and receives 403 when calling their endpoints directly.
- **AC-AUTH-04** A new user with a temporary password is forced to change it on first login.
- **AC-AUTH-05** An inactive user cannot log in and existing sessions stop working within one request.
- **AC-AUTH-06** A user can change their own full name and email, duplicate email is rejected, and a successful correction creates an audit entry.

### Items and batches
- **AC-ITEM-01** Creating an item with a duplicate SKU returns a validation error naming the SKU field.
- **AC-ITEM-02** Deactivated items do not appear in the issue or receive item pickers but do appear in the transaction history.
- **AC-ITEM-03** Editing an item creates an audit log entry containing the before and after values.
- **AC-ITEM-04** Searching "para" returns items whose name contains "para" regardless of case.

### Receiving
- **AC-RCV-01** A receipt with three lines, where one line has a past expiry date, saves nothing and shows the error on that line.
- **AC-RCV-02** A valid three-line receipt creates one Receipt, three batches (or reuses existing batch numbers for the same item), three linked RECEIVE transactions, and updates stock views.
- **AC-RCV-03** Receiving the same batch number for the same item twice adds to the existing batch and does not create a duplicate batch.
- **AC-RCV-04** Receiving an existing batch with a different expiry date is rejected; receiving it at a different price updates moving weighted-average cost and preserves both receipt prices in their RECEIVE transactions.

### Issuing
- **AC-ISS-01** Issuing more than the available quantity returns INSUFFICIENT_STOCK with the available quantity in `details`.
- **AC-ISS-02** With two batches (expiry in March and in July), issuing 30 units when the March batch has 20 takes 20 from March and 10 from July, creating two ISSUE transactions.
- **AC-ISS-03** A controlled item without an authorized receiver name is rejected.
- **AC-ISS-04** Two users issuing the last 5 units at the same time: exactly one succeeds, the other receives INSUFFICIENT_STOCK.
- **AC-ISS-05** STAFF cannot issue from an expired batch; the API returns EXPIRED_BATCH.

### Adjustments and approvals
- **AC-ADJ-01** A MANAGER adjusting 3 units of a batch with 100 units applies immediately.
- **AC-ADJ-02** A MANAGER disposing 25 units of a batch with 100 units returns `202` with a PENDING approval and stock is unchanged.
- **AC-ADJ-03** Approving that request as a different MANAGER changes stock and links the transaction to the approval.
- **AC-ADJ-04** The requester cannot approve their own request (FORBIDDEN).
- **AC-ADJ-05** An adjustment that would make on-hand negative is rejected.

### Transactions
- **AC-TXN-01** No API endpoint allows editing or deleting a transaction.
- **AC-TXN-02** A reversal creates a new REVERSAL transaction and leaves the original unchanged; a second direct reversal is rejected, and a stock-reducing reversal that would make on-hand negative is rejected.
- **AC-TXN-03** Transaction history filters by date range, type, and item return only matching rows.

### Stock and alerts
- **AC-STK-01** An item with total on-hand 8 and reorder level 10 shows status LOW.
- **AC-STK-02** Dashboard counts match the alert list for each category.
- **AC-STK-03** A batch expiring in 60 days appears under near-expiry alerts with the default 90-day window; after changing the setting to 30 days, it no longer appears.

### Import and export
- **AC-IMP-01** Uploading a CSV with 50 valid rows and 2 invalid rows shows 50 valid and 2 errors in the preview; commit is blocked until the user chooses to import valid rows only.
- **AC-IMP-02** A commit that fails midway imports zero rows.
- **AC-IMP-03** Exported CSV opens in Excel with Filipino characters (for example, "Niño") displayed correctly (UTF-8 BOM).

### Reports
- **AC-REP-01** Valuation report total equals the sum of on-hand quantity times unit cost for all batches as of the chosen date.
- **AC-REP-02** Usage report for a date range equals the sum of ISSUE quantities (as positive numbers) in that range.

### PWA and mobile
- **AC-PWA-01** The app is installable on Android Chrome and iOS Safari (Add to Home Screen) with the correct icon and name.
- **AC-PWA-02** With the network disabled after first load, the app shell opens and shows stock labeled as last updated, and write actions are disabled.
- **AC-PWA-03** On a 360 px wide screen, every main screen is usable without horizontal scrolling of the page.
- **AC-PWA-04** The camera scanner reads a standard Code 128 or QR label and opens the matching item.
- **AC-PWA-05** A USB scanner typing an SKU and pressing Enter selects the item in the Issue screen.

### Security
- **AC-SEC-01** Requests without a valid session receive 401 on every protected endpoint (verified by an automated test that enumerates routes).
- **AC-SEC-02** A state-changing request without the CSRF header receives 403.
- **AC-SEC-03** Logs do not contain passwords or session IDs (verified by grep in CI on test logs).

## 4. Release gate

A release may go to the pilot clinic only when:
- All unit and integration tests pass.
- All acceptance criteria are verified (automated where possible, manually recorded otherwise).
- No open critical or high security findings.
- A restore from backup has been tested on the staging environment.
- The pilot clinic has signed off on the three core workflows: receive, issue, and review alerts.
