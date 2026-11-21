# 06: Show stock, alerts, and the operational dashboard

**What to build:** Give clinic users an accurate first-load view of stock risk, detailed batch availability, recent movements, and configurable clinic thresholds.

**Blocked by:** 05: Receive stock into the immutable ledger.

**Status:** resolved

- [x] Stock lists and item details show ledger-derived on-hand quantities, batch counts, nearest expiry, location, and OK/LOW/OUT status.
- [x] Alert filters cover LOW, OUT, NEAR_EXPIRY, and EXPIRED_WITH_STOCK using the configured alert window.
- [x] Dashboard counts match alert results and include the 10 highest-severity active alerts and last 10 transactions.
- [x] ADMIN can update clinic, DPO, expiry-window, and adjustment-threshold settings with auditing.
- [x] AC-STK-01 through AC-STK-03 pass.

## Answer

Stock and alerts use the transaction-backed views. The dashboard counts and
top alerts come from the same query, and clinic settings changes record the
actor and previous and updated values in the audit log. PostgreSQL-backed
HTTP tests cover the stock and expiry acceptance criteria. Chromium covers
the dashboard, filtered alerts, batch details, and handoff to receiving.

