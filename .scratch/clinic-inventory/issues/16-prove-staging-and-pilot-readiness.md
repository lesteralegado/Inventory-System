# 16: Prove staging and pilot readiness

**What to build:** Turn the verified application into an operational pilot candidate with repeatable deployment, performance evidence, recovery evidence, monitoring, and clinic acceptance.

**Blocked by:** 12: Run reports and CSV exports; 14: Make the application installable and offline-safe; 15: Harden the operational system.

**Status:** claimed

- [x] One non-root production container serves the API and built web app, runs migrations safely, and exposes the health check.
- [ ] The provider-neutral deployment contract and environment requirements are exercised in staging with the selected provider documented.
- [x] The specified large dataset meets API and core-workflow performance targets.
- [ ] Monitoring, error reporting with personal-data scrubbing, backup retention, and a successful staged restore drill are documented with evidence.
- [ ] Every must-have acceptance criterion passes and there are no open high/critical security findings.
- [ ] The clinic records sign-off for receiving, issuing, and reviewing alerts before pilot release completion.

## Progress

- [Pilot release runbook](../../../docs/pilot-release.md) documents the Render and Supabase staging contract, migration and rollback order, fixture checks, and the evidence to collect for the release gate.
- On 2026-11-25, a Docker build ran as UID 1000 and served the app and API on one port. Drizzle migrations succeeded on a fresh database and on repeat. The container used a different login granted `inventory_app`. Health, passive security checks, receiving, issuing, alert totals, and transaction history passed against synthetic data.
- The isolated local backup restored in 2.46 seconds on the baseline and 13.79 seconds on the repeat. Sorted per-item stock manifests from `v_item_stock` matched exactly. A staged restore and evidence of the configured backup retention are pending.
- Both local fixture sizes passed all 200 authenticated k6 checks per run. The 500-item fixture recorded p95s of 41 ms for items, 28 ms for stock, 119 ms for batches, 132 ms for alerts, and 29 ms for transactions. The 10,000-item fixture recorded 106 ms, 72 ms, 260 ms, 221 ms, and 64 ms respectively. These timings cover first-page reads with one virtual user. Filtered pages and concurrent traffic were outside the measured profile.
- Chromium at 360 px on emulated 4G opened Stock in 883 ms and completed issuing in 4.26 seconds against the larger dataset. All 28 PostgreSQL-backed API tests and 13 Chromium regression tests passed, including offline stock and reconnect.
- On 2026-11-25, the current Render service passed all seven passive HTTPS checks. The Render deployment entry, backup and alert delivery evidence, production promotion setup, and clinic sign-off remain pending.
- CI builds and publishes a SHA-tagged image after verification on `main`. Staging rollout and end-to-end verification still require a confirmed deployment target and authorized staging data. Record the live candidate SHA and complete those checks before approving production.
- On 2026-11-25, the maintainer supplied the Render Deploys entry for `90589c6`, the merge of PR #10, and confirmed the service uses a test-only Supabase database. Render recorded a successful Auto-Deploy in 28.5 seconds and listed `cc92424` as the previous deployment. The [main CI run](https://github.com/lesteralegado/Inventory-System/actions/runs/45605692492) passed verification and published the candidate image. The live health endpoint returned HTTP 200 with a healthy database, and all seven passive HTTPS checks passed. Authenticated staging acceptance remains pending.

