# 06: Show stock, alerts, and the operational dashboard

**What to build:** Give clinic users an accurate first-load view of stock risk, detailed batch availability, recent movements, and configurable clinic thresholds.

**Blocked by:** 05: Receive stock into the immutable ledger.

**Status:** ready-for-agent

- [ ] Stock lists and item details show ledger-derived on-hand quantities, batch counts, nearest expiry, location, and OK/LOW/OUT status.
- [ ] Alert filters cover LOW, OUT, NEAR_EXPIRY, and EXPIRED_WITH_STOCK using the configured alert window.
- [ ] Dashboard counts match alert results and include the 10 highest-severity active alerts and last 10 transactions.
- [ ] ADMIN can update clinic, DPO, expiry-window, and adjustment-threshold settings with auditing.
- [ ] AC-STK-01 through AC-STK-03 pass.

