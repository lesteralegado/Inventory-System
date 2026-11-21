# 08: Load opening stock for clinic onboarding

**What to build:** Let authorized staff establish the clinic's real starting batches and balances through a reviewed, atomic import that uses the normal immutable ledger.

**Blocked by:** 05: Receive stock into the immutable ledger; 07: Preview and import the item catalog.

**Status:** resolved

- [x] ADMIN and MANAGER can preview opening-stock rows with item, batch, expiry, quantity, and cost validation.
- [x] Confirmed rows commit atomically as Receipts, batches, and RECEIVE transactions marked as opening balances.
- [x] The documented opening-stock exception permits historical expiry dates only through this authorized flow.
- [x] Repeat batches follow expiry-identity and moving weighted-average costing rules.
- [x] Imported balances appear correctly in stock views, alerts, item detail, and audit history.


## Answer

Administrators and managers can download the opening-stock template, review
batch, expiry, quantity, and cost, and confirm selected rows. The receiving
service writes supplierless receipts, batch balances, RECEIVE transactions
with reason Opening balance, and an import audit record in one transaction.
The historical-expiry exception is confined to opening stock.

PostgreSQL tests verify expiry isolation, batch costing, stock and alerts,
invalid-row exclusion, and rollback across receipt boundaries. Chromium
covers preview, confirmation, and the receipt link.
