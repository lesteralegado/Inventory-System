# 05: Add reorder suggestions

**What to build:** Show authorized users suggested replenishment quantities for items at or below their reorder levels.

**Blocked by:** Pilot ticket 06: Show stock, alerts, and the operational dashboard.

**Status:** ready-for-agent

- [ ] Suggested quantity is `max(reorder level × 2 - on hand, 0)`.
- [ ] Results use ledger-derived stock and respect existing stock filters and permissions.
- [ ] Suggestions are available in JSON/CSV reporting without creating purchase orders.

