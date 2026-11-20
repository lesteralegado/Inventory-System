# 10: Adjust, dispose, and approve stock

**What to build:** Let managers correct or dispose of stock without allowing negative balances or unreviewed large movements.

**Blocked by:** 09: Issue stock safely with FEFO.

**Status:** ready-for-agent

- [ ] Authorized users can preview and submit valid adjustments and disposals with the required reasons and notes.
- [ ] A change applies immediately only when its absolute quantity does not exceed the larger configured unit/percentage threshold.
- [ ] Larger changes remain PENDING with no stock effect until a different MANAGER or ADMIN approves them.
- [ ] Requesters cannot approve their own request; rejection requires a decision note.
- [ ] Applied movements use the batch cost snapshot and cannot make on-hand quantity negative.
- [ ] AC-ADJ-01 through AC-ADJ-05 pass.

