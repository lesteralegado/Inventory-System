# Clinic Inventory pilot readiness

[Specification](spec.md)

## Tickets

1. [Meet list performance targets](issues/01-meet-list-performance-targets.md)
2. [Finish in-flight requests during shutdown](issues/02-finish-in-flight-requests-during-shutdown.md)
3. [Verify staging alerts and log privacy](issues/03-verify-staging-alerts-and-log-privacy.md)
4. [Finish mobile and screen-reader acceptance](issues/04-finish-mobile-and-screen-reader-acceptance.md)
5. [Restore a staging backup and reconcile stock](issues/05-restore-a-staging-backup-and-reconcile-stock.md)
6. [Rehearse a staging deploy and rollback](issues/06-rehearse-a-staging-deploy-and-rollback.md)
7. [Record clinic sign-off for the pilot](issues/07-record-clinic-sign-off-for-the-pilot.md)

## Decisions so far

- The integration branch starts at GitHub `main` commit `a855f16`. It includes the separately verified fixes for receipt retries, offline stock after issuing, and sign-in address errors. [QA fix verification](../clinic-inventory-qa-fixes/map.md)
- Tickets 01 through 05 can start independently. Ticket 06 requires verified shutdown. Ticket 07 requires 01, 03, 04, 05, and 06.
- The staging release, restoration and clinic acceptance gates apply to the exact candidate. Prior reports remain evidence for their recorded build and environment. [Pilot release runbook](../../docs/pilot-release.md)
- Ticket 02 resolved. Linux PostgreSQL testing verified that an in-flight Receipt finished during termination and retained exactly one ledger effect after retry. [Shutdown evidence](issues/02-finish-in-flight-requests-during-shutdown.md#answer)
- Ticket 01 remains open on repeatable standard-fixture latency. The adjustment-heavy list repeats, export acceptance and emulated 4G Stock check passed. [Performance evidence](../../docs/qa/pilot-performance-acceptance.md#readiness-recheck-on-2026-12-03)
- Tickets 03 through 06 have local verification. They still need hosted monitoring and retention evidence, physical-device and spoken accessibility checks, a hosted restore, and the staged deploy and rollback rehearsal. Ticket 07 depends on those results and the performance gate.

## Integrated local verification

- The production Docker build, TypeScript checks, ESLint and Prettier passed.
- Chromium passed 22 workflow checks, 14 production-preview checks, and two receipt retry checks with PostgreSQL. Coverage included role-based controls, Issue conflict focus, offline stock, and axe at 360, 768, and 1440 px.
- All 33 API tests passed in the serial run and in the parallel rerun. The first parallel run recorded three timeouts. The tests used disposable PostgreSQL and covered access rules, stock and reporting, shutdown, and browser diagnostics.
