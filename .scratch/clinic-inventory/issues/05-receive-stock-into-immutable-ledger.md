# 05: Receive stock into the immutable ledger

**What to build:** Let staff confirm an immutable multi-line Receipt that atomically creates or reuses batches, records actual costs, and makes the resulting stock immediately visible from the transaction ledger.

**Blocked by:** 04: Build the clinic item catalog.

**Status:** ready-for-agent

- [ ] A confirmed Receipt preserves its supplier, reference, received date, notes, actor, and linked RECEIVE transactions and can be reopened for its success/print view.
- [ ] All receipt lines commit together or none do; invalid or past expiry data reports the failing line.
- [ ] Batch numbers are trimmed and case-insensitive per item, while conflicting expiry identity is rejected.
- [ ] Repeat receipts update moving weighted-average batch cost atomically and preserve each receipt's actual cost on its RECEIVE transaction.
- [ ] Batch and item on-hand values come only from the transaction-backed stock views.
- [ ] Database permissions and triggers reject UPDATE or DELETE on transactions and audit records.
- [ ] AC-RCV-01 through AC-RCV-04 and AC-TXN-01 pass.

