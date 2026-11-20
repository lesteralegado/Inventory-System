# 08: Load opening stock for clinic onboarding

**What to build:** Let authorized staff establish the clinic's real starting batches and balances through a reviewed, atomic import that uses the normal immutable ledger.

**Blocked by:** 05: Receive stock into the immutable ledger; 07: Preview and import the item catalog.

**Status:** ready-for-agent

- [ ] ADMIN and MANAGER can preview opening-stock rows with item, batch, expiry, quantity, and cost validation.
- [ ] Confirmed rows commit atomically as Receipts, batches, and RECEIVE transactions marked as opening balances.
- [ ] The documented opening-stock exception permits historical expiry dates only through this authorized flow.
- [ ] Repeat batches follow expiry-identity and moving weighted-average costing rules.
- [ ] Imported balances appear correctly in stock views, alerts, item detail, and audit history.

