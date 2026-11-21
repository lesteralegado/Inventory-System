# 10: Adjust, dispose, and approve stock

**What to build:** Let managers correct or dispose of stock without allowing negative balances or unreviewed large movements.

**Blocked by:** 09: Issue stock safely with FEFO.

**Status:** resolved

- [x] Authorized users can preview and submit valid adjustments and disposals with the required reasons and notes.
- [x] A change applies immediately only when its absolute quantity does not exceed the larger configured unit/percentage threshold.
- [x] Larger changes remain PENDING with no stock effect until a different MANAGER or ADMIN approves them.
- [x] Requesters cannot approve their own request; rejection requires a decision note.
- [x] Applied movements use the batch cost snapshot and cannot make on-hand quantity negative.
- [x] AC-ADJ-01 through AC-ADJ-05 pass.


## Answer

Managers and administrators can preview adjustments and disposals from
stock details. Small changes apply immediately. Larger changes go to
Approvals for a second manager or administrator. Approval rechecks the
batch balance under lock and records one linked ledger entry at the
current batch cost. Rejecting a request requires a decision note.

Vitest covers the threshold. PostgreSQL-backed HTTP tests cover
AC-ADJ-01 through AC-ADJ-05, required rejection notes, and concurrent
approval attempts. Chromium covers disposal preview, request submission,
and approval from a second account.
