# 09: Issue stock safely with FEFO

**What to build:** Let staff issue one item quickly and safely, using FEFO across batches while preserving controlled-item, expiry, privacy, and concurrency safeguards.

**Blocked by:** 05: Receive stock into the immutable ledger; 06: Show stock, alerts, and the operational dashboard.

**Status:** resolved

- [x] FEFO suggests the earliest eligible stock and can atomically split one requested item across multiple batches.
- [x] Insufficient stock reports available and requested quantities without writing any transaction.
- [x] Concurrent attempts to consume the last stock result in exactly one success.
- [x] Controlled items require an authorized clinic staff receiver; helper text warns against patient identifiers.
- [x] STAFF cannot issue expired stock, while MANAGER or ADMIN can use a mandatory auditable expired-batch override reason.
- [x] Destination and reference fields display patient-information guardrails.
- [x] AC-ISS-01 through AC-ISS-05 pass.


## Answer

Staff can issue one item from the dashboard, navigation, or item detail.
The form shows the FEFO suggestion and the exact transactions before
confirmation. The API verifies the reviewed split under lock, records
manual choices and expired-stock overrides, and rejects shortages without
changing stock.

Vitest covers FEFO ordering and allocation. PostgreSQL-backed HTTP tests
cover AC-ISS-01 through AC-ISS-05, stale splits, and expiry audit records.
Chromium covers exact lookup, preview, and confirmation.
