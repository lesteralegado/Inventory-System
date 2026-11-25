# 16: Prove staging and pilot readiness

**What to build:** Turn the verified application into an operational pilot candidate with repeatable deployment, performance evidence, recovery evidence, monitoring, and clinic acceptance.

**Blocked by:** 12: Run reports and CSV exports; 14: Make the application installable and offline-safe; 15: Harden the operational system.

**Status:** claimed

- [x] One non-root production container serves the API and built web app, runs migrations safely, and exposes the health check.
- [ ] The provider-neutral deployment contract and environment requirements are exercised in staging with the selected provider documented.
- [ ] The specified large dataset meets API and core-workflow performance targets.
- [ ] Monitoring, error reporting with personal-data scrubbing, backup retention, and a successful staged restore drill are documented with evidence.
- [ ] Every must-have acceptance criterion passes and there are no open high/critical security findings.
- [ ] The clinic records sign-off for receiving, issuing, and reviewing alerts before pilot release completion.

## Progress

- [Pilot release runbook](../../../docs/pilot-release.md) documents the Render and Supabase staging contract, migration and rollback order, fixture checks, and the evidence to collect for the release gate.
- On 2026-11-25, a Docker build ran as UID 1000 and served the app and API on one port. Drizzle migrations succeeded on a fresh database and on repeat. The container used a different login granted `inventory_app`. Health, passive security checks, receiving, issuing, alert totals, and transaction history passed against synthetic data.
- The isolated local backup restored in 2.46 seconds. Sorted per-item stock manifests from `v_item_stock` matched exactly. A staged restore and evidence of the configured backup retention are pending.
- On 2026-11-25, the current Render service passed all seven passive HTTPS checks. The Render deployment entry, backup and alert delivery evidence, production promotion setup, and clinic sign-off remain pending.

