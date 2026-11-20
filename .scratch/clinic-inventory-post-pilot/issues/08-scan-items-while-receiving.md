# 08: Scan items while receiving

**What to build:** Let receiving staff select receipt-line items with camera or USB scanning while retaining the normal batch, cost, and confirmation flow.

**Blocked by:** Pilot ticket 05: Receive stock into the immutable ledger; Pilot ticket 13: Scan items with camera and USB devices.

**Status:** ready-for-agent

- [ ] A successful scan selects the matching active item on a receipt line.
- [ ] Unknown and inactive items produce clear non-destructive errors.
- [ ] Scanning never bypasses batch, expiry, quantity, cost, or final confirmation requirements.
