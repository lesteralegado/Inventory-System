# Pilot monitoring acceptance

Run these checks against the exact candidate commit in the test-only Render
and Supabase staging environment with approved synthetic data. Record the
candidate, environment, operator roles, and UTC test window. Keep raw records
in approved restricted storage and link redacted evidence in the release
record. [Pilot release runbook](../pilot-release.md).

## Health alert

1. Record the uptime monitor's effective **60-second** interval, HTTPS target
   ending in `/api/v1/health`, failure threshold, and notification route to the
   clinic administrator. Capture consecutive probe timestamps. Render's
   built-in readiness probes run every few seconds and can restart an instance.
   Capture the specification's one-minute check from the uptime monitor.
   [Render health checks](https://render.com/docs/health-checks).
2. Agree on the exercise window with the administrator. Record the initial
   successful probe. Use an approved, reversible failure on the test-only
   staging target. A dedicated copy with the same candidate and monitor
   settings may be used for fault injection. Record its identity and the live
   staging monitor's settings separately. Use the actual staging alert route
   for the drill and exercise the configured threshold. Record the failing
   probe timestamp and status, alert incident ID, recipient role, and UTC
   delivery time from the administrator's inbox. Capture only redacted
   delivery evidence.
3. Reverse the fault and record the recovery timestamp and a successful
   response from the health endpoint. Run the passive release check if this
   drill changed the staging service.

## Login-history cleanup and notifications

1. With the staging database owner, inspect the active Supabase Cron cleanup
   job. Record its schedule and effective time zone, execution role, and
   configured SQL. It must run daily as the database owner and delete
   rows whose timestamp is strictly before the two-year cutoff.

   ~~~sql
   DELETE FROM login_history
   WHERE occurred_at < CURRENT_TIMESTAMP - INTERVAL '2 years';
   ~~~

   Verify the deployed runtime role can insert credential-verification
   outcomes and lacks read, update, and delete access to the table.
   [Retention migration](../../apps/api/drizzle/0006_login_history.sql).

2. Keep the successful execution evidence from 2026-11-25 at 03:00
   Asia/Manila. Supabase Cron run 1 succeeded in 24 ms with `DELETE 0`
   because there were no eligible rows. On an isolated test-only database,
   a cleanup coverage check can seed synthetic rows on both sides of the
   cutoff. Run the exact configured command and record the eligible and recent
   row counts before and after.
   [Ticket 15](../../.scratch/clinic-inventory/issues/15-harden-operational-system.md).

3. Verify the configured notification detects a failed Cron run and routes
   it to the responsible operator. Use an approved temporary job in the
   test-only project with a fixed synthetic failure such as
   `SELECT 1 / 0`. Leave the scheduled cleanup active. Use the same
   notifier and recipient route as the cleanup and exercise the same rule
   with the test job in its scope. If the rule is keyed to the cleanup job,
   use an isolated equivalent of the cleanup job and rule for the drill.
   Record the failed status, job and run IDs, rule and UTC detection time,
   and UTC delivery time confirmed by the recipient. Remove the temporary
   job and any temporary rule scope, then record the original cleanup and
   notification settings as active.
   [Supabase Cron history](https://supabase.com/docs/guides/cron/quickstart#inspecting-job-runs).

4. Until delivery is verified, the database owner checks the cleanup history
   after each scheduled run and records failed or missing runs in the staging
   incident log. A Cron history entry establishes job execution. Delivery
   evidence comes from the recipient.

## Error reporting and log privacy

1. Use a clean browser profile and synthetic values for credentials, cookies,
   a JSON body, and a patient identifier. Keep test values out of URLs,
   monitor names, job commands, and saved evidence. Use a unique marker set
   for the drill. Use the patient marker only in a request known to fail
   validation before any database write, or on an isolated failure target.
   Submit a regular sign-in with the approved synthetic account and exercise
   an operational API failure as well as a rejected request.
2. To correlate API and browser diagnostics, exercise a sign-in or inventory
   request that triggers a genuine server failure on an approved isolated
   target. For example, use a brief database connectivity fault after the
   target is healthy. Record the HTTP status and server-generated
   `X-Request-ID`. Look up the corresponding API failure event and the
   browser's `browser_api_failure` event for a 5xx response. Verify each
   event has a fixed category and that both events carry the same request ID
   when the header reaches the browser. Record a reachable healthy response
   after removing the fault.
3. Inspect the application log, browser diagnostic events, and relevant
   provider records for the test window. Include Render application and
   request logs, relevant Supabase Postgres logs, and the destination
   collector's stored record if used. Correlate the exact request ID where
   available and the test time and status otherwise. Search for the synthetic
   values, including the generated session and CSRF tokens from the browser's
   test profile, without copying them into tickets or screenshots. Inspect
   structured fields for headers, payloads, query values, stack details, and
   personal data as well. Save the surfaces inspected, positive matching
   evidence, and search results as pass, fail, or unavailable. A test without
   a corresponding recorded event leaves that surface unverified.
   [Render logs](https://render.com/docs/logging),
   [Supabase logs](https://supabase.com/docs/guides/observability/logs).
4. The browser mirrors the 5xx event to the local console and submits the
   status and optional request ID to the same-origin diagnostics intake.
   The intake accepts the configured app origin, validates the fields and
   emits the fixed `browser_api_failure` category into the application log.
   Verify the event in the application log and retained destination. Record
   the receiving project, persisted event, and observed fields. Verify
   uptime alerting independently so the operator receives an alert if the
   API process and diagnostics intake are both unreachable.

## Retention evidence

Capture the effective 90-day application log policy from the retained
destination, including source coverage and the destination's deletion rule.
Render's documented dashboard retention is 7, 14, or 30 days depending on the
workspace plan. Verify the approved longer-lived destination and confirm a
candidate event arrived there when Render streams application logs to it.
Record the separate two-year PostgreSQL login-history policy using the job
evidence above.
[Render log retention](https://render.com/docs/logging#retention-period),
[Render log streaming](https://render.com/docs/log-streams).

## Evidence status

| Gate | Recorded evidence |
| --- | --- |
| Staging health baseline | The previously deployed `90589c6` passed the passive HTTPS checks on 2026-11-25. The one-minute monitor and delivered alert for this candidate are pending. [Pilot Ticket 16](../../.scratch/clinic-inventory/issues/16-prove-staging-and-pilot-readiness.md). |
| Staging cleanup | Successful run 1 on 2026-11-25 is recorded. Current schedule, failure notice delivery, and candidate evidence are pending. [Pilot security acceptance](pilot-security-acceptance.md#release-and-retention-evidence). |
| Retention | The 90-day log policy and two-year cleanup schedule require staging configuration evidence. |
| Log privacy | Staged browser, application, provider, and retained collector evidence is pending. |
