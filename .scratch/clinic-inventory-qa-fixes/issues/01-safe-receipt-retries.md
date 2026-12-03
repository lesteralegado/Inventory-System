# 01: Make receipt retries safe after a lost confirmation

**What to build:** Let staff recover a saved Receipt by retrying the same reviewed confirmation. Stock, costs, and transaction history reflect the delivery exactly once.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] Retry and concurrent duplicate requests return the original Receipt and transaction identities with one stock and cost effect.
- [x] A changed payload for an existing attempt conflicts. An uncommitted attempt can still save, and another delivery into the same Batch can create a distinct Receipt.
- [x] An ambiguous browser failure keeps the confirmation recoverable for the same signed-in tab. The normal review, session, role, CSRF, and validation rules continue to apply.
- [x] PostgreSQL-backed HTTP and Chromium cover the recovery flow and the API contract documents the optional attempt identifier.

## Answer

Implemented in `895fcb9` with review follow-up in `7c36cf3`. HTTP tests cover concurrent replay, changed data, rolled-back attempts, and distinct deliveries. Chromium verified both a committed delivery with a lost response and an initial request that never reached the API. A definite first rejection returns the form to an editable state. The migration preserved an existing Receipt, linked transaction, original quantity and cost, and on-hand stock in the disposable upgrade check.
