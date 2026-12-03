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
