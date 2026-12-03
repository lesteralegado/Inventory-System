# 01: Make receipt retries safe after a lost confirmation

**What to build:** Let staff recover a saved Receipt by retrying the same reviewed confirmation. Stock, costs, and transaction history reflect the delivery exactly once.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Retry and concurrent duplicate requests return the original Receipt and transaction identities with one stock and cost effect.
- [ ] A changed payload for an existing attempt conflicts. An uncommitted attempt can still save, and another delivery into the same Batch can create a distinct Receipt.
- [ ] An ambiguous browser failure keeps the confirmation recoverable for the same signed-in tab. The normal review, session, role, CSRF, and validation rules continue to apply.
- [ ] PostgreSQL-backed HTTP and Chromium cover the recovery flow and the API contract documents the optional attempt identifier.
