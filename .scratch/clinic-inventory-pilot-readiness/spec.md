# Clinic Inventory pilot readiness

**Status:** ready-for-agent

## Problem Statement

Clinic staff can already receive and issue stock and review alerts. The remaining pilot work is to make those workflows reliable at the specified inventory volume and to prove that staff can keep using them through a deploy or recover them after an outage.

The integrated build met the list latency target in 4 of 12 concurrent cases on the standard large fixture and 2 of 12 on the adjustment-heavy fixture. The API has no verified shutdown drain. Android and iOS installation have been reported, but Android device details and manual screen-reader results are incomplete. Staging health and a successful login-history cleanup have been recorded. Notification delivery, log scrubbing, authenticated release checks, rollback, backup restore and clinic sign-off still need evidence for the pilot release.

## Solution

Keep the existing inventory workflows and release contract. Improve list performance and make API shutdown safe for in-flight work. Complete mobile and accessibility acceptance, verify that staging detects and reports operational problems, and demonstrate that a backup can restore the same on-hand quantities. Rehearse the deploy and rollback using test-only data, then record clinic approval and all release evidence against the same candidate commit.

## User Stories

1. As a staff member, I want Stock to open quickly during a busy shift, so that I can check availability before issuing an item.
2. As a staff member, I want an SKU search to respond quickly, so that I can identify the right item while processing a delivery.
3. As a staff member, I want to filter stock by location, so that I can find the stock stored where I am working.
4. As a manager, I want the batches and near-expiry alerts views to load promptly, so that I can review what needs attention.
5. As a manager, I want filtered and deep transaction pages to remain responsive, so that I can trace an older stock movement.
6. As a manager, I want large CSV exports to remain complete and safe to open while other staff work, so that I can reconcile stock without disrupting their work.
7. As a staff member confirming a Receipt or Issue during a deploy, I want a request already being processed to have time to finish, so that I can tell whether it was saved.
8. As a clinic administrator, I want a stopping API process to release its database connections within the release timeout, so that the deployed version can take over predictably.
9. As a clinic administrator, I want a delivered health alert when the service fails its check, so that I can investigate promptly.
10. As the database owner, I want a notification when login-history cleanup fails, so that I can correct the job and maintain the retention policy.
11. As the data protection officer, I want usable API and browser error reports without credentials or personal data, so that operational troubleshooting respects privacy.
12. As a clinic administrator, I want evidence of the configured retention for operational logs and login history, so that I can verify how long each is retained.
13. As a staff member using Android, I want to recognize the installed app by its name and icon, so that I can open it quickly.
14. As a staff member using a screen reader, I want the sign-in form, errors, and next steps read in order, so that I can sign in independently.
15. As a staff member using a screen reader, I want to review and confirm receiving or issuing and hear the result, so that I can verify what changed.
16. As a manager using a screen reader, I want to navigate and interpret alerts, so that I can identify the Items and Batches that need action.
17. As a staff member working on a phone, I want the workspace usable at 360 px and offline stock clearly marked as read-only, so that I can tell which information and actions are available.
18. As the database owner, I want proof that staging backups are encrypted and available within the required retention period, so that I can select a recovery point during an incident.
19. As a clinic administrator, I want to restore to an isolated staging target, so that a recovery drill leaves the active service's database intact.
20. As a manager, I want restored on-hand quantities to match the backup manifest, so that I can trust the recovered inventory.
21. As the release operator, I want the measured recovery time and backup age recorded, so that I know whether recovery met the clinic's targets.
22. As the release operator, I want the reviewed migration applied before the matching version is deployed, so that the API starts against a compatible schema.
23. As the release operator, I want sign-in, receiving, issuing, alerts, and history verified after deployment, so that I can catch failures beyond database reachability.
24. As the release operator, I want a verified rollback to a compatible release, so that a bad application deployment can be reversed without damaging inventory data.
25. As the clinic reviewer, I want to receive and issue stock and review alerts on the candidate I am approving, so that the decision reflects everyday work.
26. As the project maintainer, I want one record linking the candidate, test results, security disposition, operational evidence and clinic decision, so that pilot approval can be audited.

## Implementation Decisions

1. **List performance.** Cover the existing Items, Stock, Batch, Alerts and Transactions list contracts. Preserve matching rows, ordering, filters, pagination, permissions and ledger-derived on-hand quantities. Measure the 500-item, 3,000-batch, 100,000-transaction build-plan fixture and the architecture fixture with 10,000 items, 12,000 batches and 200,000 transactions. Use both the standard and adjustment-heavy versions of the larger fixture. Require HTTP p95 below 300 ms per measured list case on repeat runs of the large fixture at four concurrent requests, with no failed requests. Include first pages, selective filters and deep pages. Keep the Stock view under two seconds on a 4G mobile connection. Keep complete and formula-safe CSV output, export auditing, bounded export memory and report totals.
2. **API shutdown.** On deployment termination, stop accepting new work, allow in-flight requests to finish within a bounded drain, then close the PostgreSQL pool and exit within the deployment timeout. Keep current transaction and retry guarantees. Use the actual staging timeout for release verification.
3. **Staging monitoring and privacy.** Verify one-minute health monitoring and delivery to the administrator. Verify how a failed login-history cleanup reaches the responsible operator through a controlled staging test. Keep the recorded successful cleanup as evidence, and keep the existing database-owner review cadence until notification is verified. Record 90-day operational log retention and the separate two-year login-history policy. Keep error reporting useful through request IDs and safe categories. Verify that API, browser and provider records used for diagnosis omit credentials, cookies, request bodies and patient identifiers.
4. **Mobile and accessibility.** Apply the specification's WCAG 2.1 AA requirement and complete AC-PWA-01 through AC-PWA-03 using the existing iOS and Android reports and production-browser checks. Record the Android model, OS and Chrome versions, installed launcher name and observed icon. Use a real screen reader to verify labels, spoken order, errors, confirmation, focus changes and status announcements in sign-in, receiving, issuing and alerts. Fix blockers in those workflows and preserve read-only offline access, snapshot expiry and reconnect behavior.
5. **Backup and restore.** Verify daily encrypted backups, off-primary storage and 30-day retention under the staging setup. Select a backup and its matching stock manifest from the same recovery point. Restore to an isolated target and verify health, sign-in and exact per-item on-hand quantities. Record the backup timestamp, restore duration and manifest comparison. Check the recovery targets of at most 24 hours of data loss and eight hours to restore service.
6. **Staging deploy and rollback.** Use the established Render and test-only Supabase staging setup. Tie the deployed version and CI evidence to the same commit. Review migrations and verify the backup and rollback target before deploy. Apply migrations with the schema owner before deploying, then run the non-root container with the restricted runtime database role. Include the existing Receipt confirmation migration if the version contains that change. Rehearse application rollback to a schema-compatible version, repeat the health and authenticated checks after rollback, and return staging to the candidate for acceptance. Use the reviewed recovery plan for any schema failure.
7. **Pilot acceptance.** Record the exact candidate commit, hosted CI and release scan results, must-have acceptance results, and the clinic reviewer's role, review date and result for receiving, issuing and reviewing alerts. Apply the existing gate of zero open high or critical security findings. Resolve remaining prerequisites before marking the pilot ready. Production promotion requires the existing manual release approval.

## Testing Decisions

- **Authenticated HTTP against disposable PostgreSQL.** Use the production image and the existing pilot HTTP workload to record each list case's results, failures and p95. Keep fixture sizes, query workload and concurrency comparable between repeats. Use the existing export and reports harness to check three concurrent 200,000-row transaction downloads, the 50,000-row adjustment export, CSV escaping and row counts, export auditing and large report results. Use query plans and process memory to investigate measured failures. The contract is the returned data, access rules and observed behavior under load.
- **Container termination against PostgreSQL.** Rehearse deployment termination while an authenticated request is in flight. Observe the request outcome, rejected new work after draining begins, runtime connections closing and the process exiting within the deadline. Check that a stock write commits once or rolls back atomically. Use an isolated database and the existing release smoke and ledger integrity tests as prior art.
- **Browser and physical-device acceptance.** Reuse the existing Chromium and axe tests at 360, 768 and 1440 px for keyboard, overflow, controls, offline behavior and printing. Recheck Stock load time with the existing 360 px emulated 4G browser rehearsal. Record the physical Android launcher details and manual screen-reader results separately. Check what staff can hear and do, including the outcome of a submitted form.
- **Staging operational rehearsals.** Use approved synthetic data in the test-only staging setup. Verify notification delivery with timestamps, confirm that known synthetic values do not appear in collected errors, and record retention configuration. Run authenticated browser or HTTP smoke checks for sign-in, receiving, issuing, alerts and history during deployment and rollback. Use the existing manifest comparison and verify sign-in on the isolated restore. Collect the clinic's workflow results on the final candidate. Redact evidence before storing it.

## Out of Scope

- Post-pilot features including TOTP, multi-item issue slips, unused-stock returns, the email digest, reorder suggestions, QR label printing, PDF exports and scanning while receiving.
- Changes to the inventory ledger, costing rules, approval roles, API contracts or offline write rules.
- Production deployments and production data.

## Further Notes

Start list performance, shutdown, monitoring and privacy, mobile accessibility, and backup restore independently. The deployment rehearsal depends on the shutdown work. Final clinic sign-off depends on verified list performance, monitoring and privacy, mobile accessibility, backup restore, and the deploy and rollback rehearsal. Repeat affected checks on the candidate if its commit changes.

The pilot build plan, testing criteria and deployment requirements remain authoritative. The earlier QA tickets and reports hold the evidence already collected. The three completed QA fixes for Receipt retries, offline stock after an Issue, and address-specific sign-in feedback are release regressions to verify on the candidate.

- [Architecture, section 7](../../specs/clinic-inventory-specs/05-architecture.md#7-non-functional-requirements)
- [Testing and release gate](../../specs/clinic-inventory-specs/08-testing-acceptance.md)
- [Deployment and operations](../../specs/clinic-inventory-specs/09-deployment.md)
- [Pilot release runbook](../../docs/pilot-release.md)
- [Pilot QA evidence and open issues](../clinic-inventory-pilot-qa/issues)
- [Pilot Ticket 16](../clinic-inventory/issues/16-prove-staging-and-pilot-readiness.md)
- [Completed QA fix verification](../clinic-inventory-qa-fixes/map.md)
