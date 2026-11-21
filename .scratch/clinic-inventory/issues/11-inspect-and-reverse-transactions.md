# 11: Inspect and reverse transactions

**What to build:** Give users complete, filterable stock history and let authorized users correct mistakes through safe compensating transactions.

**Blocked by:** 09: Issue stock safely with FEFO.

**Status:** resolved

- [x] Transaction history and detail support every specified filter and preserve links to related Receipt, approval, original, and reversal records.
- [x] ADMIN or MANAGER can reverse an eligible transaction with a mandatory reason while leaving the original unchanged.
- [x] A transaction can have only one direct reversal, though a reversal can itself be reversed.
- [x] A stock-reducing reversal is rejected if it would make batch on-hand negative.
- [x] Reversals copy the original cost basis and appear immediately in stock, history, and audit views.
- [x] AC-TXN-02 through AC-TXN-03 pass.


## Answer

Transactions lists the immutable stock ledger with date, type, item,
batch, and performer filters. The CSV uses the same filters across all
pages. Details link to receipts, authorized approval records, originals,
and direct reversals.

Managers and administrators can record a reasoned reversal. The database
locks the batch, copies the original cost, and appends the reversal and
audit event together. The detail shows the reversal audit timestamp.

PostgreSQL-backed HTTP tests cover AC-TXN-02 and AC-TXN-03, concurrent
reversal requests, CSV, stock changes, and audit recording. Chromium
covers the filter and reversal workflow at phone width.
