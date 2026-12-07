# Open Questions

## 2026-11-20: Login CSRF bootstrap

- Spec reference: API conventions and architecture authentication flow.
- Question: How does the first login send a token issued only after login?
- Option chosen (temporary): Login accepts JSON before a session exists and rejects a browser Origin that differs from APP_URL. Subsequent authenticated writes require the session-bound CSRF cookie and header.
- Owner to confirm: Project maintainer.

## 2026-11-20: Catalog deletion and scanner identity conflicts

- Spec reference: API sections 4 and 6, UI sections 3.13 and 4.
- Question: How should the UI handle category deletion, and what happens when a scanner code matches separate items by SKU and barcode?
- Option chosen (temporary): Managers and administrators can delete an unused category after confirming. Suppliers, locations, and items use deactivation. Lookup returns a conflict when two active items match the same code and asks staff to find the item by name.
- Owner to confirm: Project maintainer.

## 2026-11-21: Dashboard alert severity

- Spec reference: UI section 3.2 and API section 7.
- Question: How should the dashboard rank different alert types, and does a batch expiring today count as expired?
- Option chosen (temporary): Rank expired batches with stock first, then out-of-stock items, low-stock items, and near-expiry batches. Within an expiry group, show the earliest expiry first. A batch expiring today in Asia/Manila counts as near expiry.
- Owner to confirm: Project maintainer.

## 2026-11-21: Item CSV columns and temporary upload retention

- Spec reference: FR-IMP-001, FR-IMP-002, API section 15, and security section 2.
- Question: Which fields identify related catalog records in CSV, and does the temporary preview need to survive an API restart?
- Option chosen (temporary): Use category names and storage location codes, with the downloadable header as the contract. Hold parsed previews in API memory for up to 24 hours and discard raw bytes after parsing. Restarting the API requires users to upload the file again.
- Owner to confirm: Project maintainer.

## 2026-11-21: Opening stock receipt grouping

- Spec reference: FR-IMP-003 and API sections 8 and 15.
- Question: How should opening-stock CSV rows be grouped into receipts when one file exceeds the receipt line limit?
- Option chosen (temporary): Use supplierless receipts dated on the import day, in file order with up to 50 lines per receipt. All receipts and their ledger entries commit together. Accept the unit cost in whole centavos, as on the receiving API.
- Owner to confirm: Project maintainer.

## 2026-11-21: Confirmed issue allocations and expired batch selection

- Spec reference: FR-ISS-002, FR-ISS-004, FR-ISS-005, API issue endpoints, and UI section 3.7.
- Question: How should a client confirm a reviewed split if stock changes before save, and can FEFO select an expired batch automatically?
- Option chosen (temporary): Clients must include the reviewed batch IDs and quantities for a split. Reject a changed allocation and ask for a new review. Managers and administrators must explicitly select an expired batch and supply a reason.
- Owner to confirm: Project maintainer.

## 2026-11-21: Stock movement notes and attribution

- Spec reference: FR-ADJ, API adjustment and disposal endpoints, and data model approvals.
- Question: Does disposal for Other require a note, and who is recorded as performing an approved movement?
- Option chosen (temporary): Require a note for Other on both movement types. Store the decision maker as the ledger performer for approved movements and retain the requester on the linked approval. Apply the distinct decision maker rule to rejections as well as approvals.
- Owner to confirm: Project maintainer.

## 2026-11-21: Transaction date filters and CSV pagination

- Spec reference: FR-TXN-003, FR-IMP-004, and transaction and CSV endpoints.
- Question: Which time zone applies to date-only filters and does CSV export use the current page?
- Option chosen (temporary): Include each selected calendar day in Asia/Manila and export all matching rows.
- Owner to confirm: Project maintainer.

## 2026-11-21: Transaction navigation and audit visibility

- Spec reference: UI sections 2 and 3.10 and Ticket 11.
- Question: Where should Transactions and reversal audit records appear while the app has flat navigation and no general audit screen?
- Option chosen (temporary): Add Transactions to the existing inventory navigation. Show reversal details in the transaction view and append reversal events to the audit log.
- Owner to confirm: Project maintainer.

## 2026-11-21: Report valuation cutoff and deferred reorder suggestions

- Spec reference: FR-RCV-005, FR-REP-001, FR-REP-005, and AC-REP-01.
- Question: How should valuation reconcile receipts posted out of effective-date order, and which ticket owns reorder suggestions?
- Option chosen (temporary): Use the Manila calendar cutoff. When all batch movements fall within the cutoff, use the batch's posted moving average. Otherwise, replay eligible movements by effective date, then creation time, receipt line, and transaction ID. When an eligible receipt follows a historical stock deficit, use its unit cost for the remaining units. Use current catalog categories. Deliver reorder suggestions in post-pilot ticket 05.
- Owner to confirm: Project maintainer.

## 2026-11-23: Keyboard scanner input and typed name search

- Spec reference: FR-LBL-003 and UI sections 2 and 4.
- Question: How should search distinguish keyboard-wedge scanner input from a user typing the same text and pressing Enter?
- Option chosen (temporary): Check exact SKU or barcode first. When global search or Issue receives an unmatched keyboard entry, offer ordinary name matches when available. Exact-only fields and camera results show the unmatched code directly.
- Owner to confirm: Project maintainer.

## 2026-11-23: Offline stock and API cache boundary

- Spec reference: Architecture section 5, UI section 5, and AC-PWA-02.
- Question: How can offline users see stock while stock API responses remain outside the service-worker cache?
- Option chosen (temporary): Precache static assets only. Keep a minimal first-page stock snapshot in tab session storage for up to 30 minutes. Show it only in the offline view, with its timestamp and a stale-data warning. On reconnect, recheck authentication and fetch live stock. Keep all writes online-only. A connection interruption discards in-progress forms so a movement must be reviewed again with fresh data.
- Owner to confirm: Project maintainer.

## 2026-11-24: Staging container and database migrations

- Spec reference: Deployment section 3.
- Question: How should staging apply the container guidance given the current Node 26 and Drizzle implementation?
- Option chosen (temporary): Use the repo's Node 26 and Drizzle versions. Apply staging migrations separately with the schema owner before deploying. Run the container with a restricted database login.
- Owner to confirm: Project maintainer.

## 2026-11-24: Request error logging and sensitive data

- Spec reference: Security and Compliance section 2, error handling and logging.
- Question: Which diagnostic fields are safe when an underlying error message, stack, or database detail may contain credentials or sensitive identifiers?
- Option chosen (temporary): Log a fixed failure category and the server-generated request ID. Keep raw error text and request data out of application logs until a safe diagnostic allowlist is agreed.
- Owner to confirm: Project maintainer.

## 2026-11-24: Authentication record retention

- Spec reference: Security and Compliance section 4 and Deployment section 7.
- Question: Which storage should retain login records for two years when general application logs are retained for 90 days?
- Option chosen (temporary): Keep operational event logs on the general schedule and retain credential verification outcomes in the restricted PostgreSQL login history table. Before pilot use, the database owner must schedule deletion of login history older than two years. The application role only inserts records.
- Owner to confirm: Project maintainer.

## 2026-11-25: Access events for investigation

- Spec reference: Security and Compliance section 4, breach response.
- Question: Which ordinary reads should have a durable access record?
- Option chosen (temporary): Record successful reads of the staff directory,
  individual transaction details, and report data. Keep the actor, resource,
  time, and source address, with no response body or filters. Keep CSV downloads
  under the existing export event.
- Owner to confirm: Project maintainer.

## 2026-11-25: Performance fixture sizes

- Spec reference: Architecture section 7, Testing and Acceptance section 1,
  and T8.3.
- Question: Which fixture should be used when the test plan and architecture
  give different inventory and ledger sizes?
- Option chosen (temporary): Run both the build-plan fixture with 500 items,
  3,000 batches, and 100,000 transactions and a separate architecture fixture
  with 10,000 items and 200,000 transactions. Use 12,000 batches for the larger
  fixture because the architecture specifies no batch count.
- Owner to confirm: Project maintainer.

## 2026-11-25: Performance workload mix

- Spec reference: Architecture section 7 and T8.3.
- Question: Which filter mix and concurrent workload should qualify the list p95?
- Option chosen (temporary): Measure first pages, selective filters, and deep
  stock and transaction pages with four requests in flight, 25 rows per page,
  and independent p95 results for each case.
- Owner to confirm: Project maintainer.

## 2026-11-25: SMTP digest at pilot release

- Spec reference: Deployment sections 5 and 7, FR-STOCK-006, and the build plan's pilot scope.
- Question: Does the release checklist require daily digest delivery when the
  build plan defers Should-have features?
- Option chosen (temporary): Track digest delivery as a deferred scope item.
  Keep the uptime alert delivery test in the pilot gate.
- Owner to confirm: Project maintainer.

## 2026-11-25: Free-text stock movement privacy and retention alerts

- Spec reference: Security and Compliance section 4 and Deployment section 7.
- Question: Who reviews retention job failures, and which clinic destinations and authorized receivers could use controlled choices?
- Option chosen (temporary): Keep the contracted free text with staff guidance and strict schemas. Document daily run-history review by the database owner until a failure notification is verified. Clinic operations and the data protection officer should confirm the free-text policy and review ownership before release acceptance.
- Owner to confirm: Project maintainer.

## 2026-11-25: Android Chrome installation coverage

- Spec reference: AC-PWA-01 and UI section 1.
- Question: Which Android and Chrome versions should the pilot's physical
  installation check cover?
- Option chosen (temporary): Record the device, Android version, Chrome
  version, and observed launcher name and icon for the tested device. Keep
  minimum supported versions open.
- Owner to confirm: Project maintainer.

Agents log unresolved ambiguities here. Format:

## YYYY-MM-DD: short title
- Spec reference:
- Question:
- Option chosen (temporary):
- Owner to confirm:

## 2026-12-03: Render deployment ordering

- Spec reference: Deployment sections 3 and 4, and pilot readiness ticket 06.
- Question: How should staging start only after CI verification and owner-applied migrations when Render can deploy automatically after a Git push?
- Option chosen (temporary): Keep Render staging deployments manual. Verify the candidate SHA's main CI run and image publication, apply migrations using the schema owner, then deploy that exact SHA. Rehearse application rollback against the post-migration schema.
- Owner to confirm: Project maintainer.

## 2026-12-03: Browser error collection

- Spec reference: Deployment section 5 and pilot readiness ticket 03.
- Question: Where should scrubbed browser diagnostics be collected while the retained staging log destination is being verified?
- Option chosen (temporary): Send only the HTTP status and optional request ID to the same-origin intake. Emit the validated event into the application log for the staging log stream. Verify the retained destination and its effective 90-day policy during staging acceptance.
- Owner to confirm: Project maintainer and data protection officer.

## 2026-12-07: Effective dates and receipt corrections

- Spec references: FR-RCV-001, FR-RCV-005, FR-STOCK-001, FR-TXN-002, and FR-REP-001.
- Question: May a future-dated receipt affect available stock, and how should a reversal affect moving-average valuation if other movements have already used that cost?
- Implemented on the candidate: Future Manila received dates are rejected. Reversing the latest receipt restores the batch cost from before that receipt. The inventory and accounting owners still need to define the treatment of intervening movements and historical corrections.
- Owners to confirm: Clinic inventory manager and accounting owner.

## 2026-12-07: Filtered stock export

- Spec references: UI section 3.3, API section 15 and FR-IMP-004.
- Question: How should the Stock screen export its current filters while the shared stock CSV endpoint supplies all active items?
- Implemented on the candidate: Stock CSV uses the applied worklist filters. A download without filters includes all active items.
- Owner to confirm: Project maintainer and clinic inventory manager.
