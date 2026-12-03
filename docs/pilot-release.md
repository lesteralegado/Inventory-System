# Clinic Inventory pilot release

## Deploy the same candidate

The deployment contract is one non-root Node container serving the built web app and API, with a separate managed PostgreSQL database. The selected staging service is [Render](https://clinic-inventory-system.onrender.com/) with a test-only Supabase database. The staging process uses Node 26 and Drizzle. [Specification decision](../specs/clinic-inventory-specs/QUESTIONS.md)

### Prepare the release

1. In Render Settings, set **Auto-Deploy** to **Off** before the release commit can trigger a build. Check **Deploys** for queued or running deploys and resolve them before proceeding. Keep manual deployment in place to preserve migration-before-deploy ordering. [Render deployments](https://render.com/docs/deploys)
2. Record the full candidate SHA and its successful main CI run, including the dependency audit, secret scan, image scan, and GHCR publication. Save the SHA-tagged image and registry digest from the publication log. Render currently builds from Git, so the **Deploys** commit must match the verified image revision. Record the current live deploy ID and full SHA separately. [CI workflow](../.github/workflows/ci.yml)
3. Identify the previous successful Render build to use for rollback. Confirm its artifact is still available, and verify its saved start command, health path and environment point to the intended staging service and database. Check the code and rehearse the previous version against the resulting schema before deploying. During a rolling deploy both versions can use that schema. If the previous build cannot serve it, stop and prepare a compatible version or migration plan. [Render rollback behavior](https://render.com/docs/rollbacks)
4. Confirm the Supabase project is test-only. Review pending migrations from the candidate checkout, including `0007_receipt_confirmations` if pending and `0008_aggregate_batch_stock_before_join` when present. Migration 0007 adds nullable receipt confirmation fields and a partial index. Migration 0008 adds the `transactions_batch_quantity_idx` index and changes the aggregation inside `v_batch_stock` while retaining the view's output columns. Schedule the index build in the staging release window since it can block ledger writes. Record the compatibility check for the selected rollback version. Take or verify an immediately preceding backup and record its timestamp, identifier, and recovery procedure. [Restore drill](#reconcile-a-staged-restore)
5. Verify the service uses the Dockerfile's default startup, the restricted `DATABASE_URL` with `inventory_app` role membership, `NODE_ENV=production`, the provider's `PORT`, a `SESSION_SECRET` of at least 64 characters, and `APP_URL` set to the exact HTTPS origin. Connect with the runtime login to confirm it can read and append ledger and audit rows and lacks `UPDATE`, `DELETE` and `TRUNCATE` privileges on those tables. Verify `/api/v1/health` is configured as the Render HTTP health path and record the effective shutdown delay. Allow the API's 25-second drain to finish within that delay. [Render health checks](https://render.com/docs/health-checks), [Render graceful shutdown](https://render.com/docs/deploys#graceful-shutdown)

### Apply migrations and deploy

1. From the exact candidate checkout, use Node 26 and `pnpm install --frozen-lockfile`. With the schema owner connection in that shell's `DATABASE_URL`, run `pnpm --filter @clinic-inventory/api migrate`. Record the applied migration IDs and completion time. Clear the owner connection from the shell when finished. If migration fails, stop the rollout and use the reviewed forward fix or recovery procedure.
2. In Render **Deploys**, select **Manual Deploy → Deploy a specific commit** and enter the full candidate SHA. Start this step only after migrations and role verification succeed. Record the new deploy ID, full SHA, live time and HTTP 200 from `/api/v1/health`. Run `node scripts/check-release-security.mjs <staging-origin>` and keep its result with the deploy record. [Render manual deployment](https://render.com/docs/deploys#deploying-a-specific-commit)
3. Complete the authenticated checks below on the live candidate. If the build is healthy but the smoke check fails, roll back to the reviewed version. Record the failed step and request ID when available.

### Verify authenticated workflows

Use a fresh browser session and an approved synthetic manager account, item, batch label and destination. Use a unique batch label for each phase. Run these checks on the initial candidate, on the rolled-back release, and after returning to the candidate.

1. Sign in and confirm the authenticated workspace loads.
2. Record starting stock for the synthetic SKU. Receive two units into the labeled batch and confirm that stock rises by two.
3. Issue one unit from that batch to the synthetic destination and confirm that stock is one unit above the starting count. If a confirmation response is interrupted, check Transaction history before retrying.
4. Open Alerts. Verify the expected result for the seeded synthetic alert item and its matching dashboard count.
5. Filter Transaction history for the smoke batch and confirm exactly one Receipt of two units and one Issue of one unit. After switching versions, confirm that the previous phase's smoke transactions and quantities are still visible before creating the next batch.

For each phase, record time, operator role, deploy ID, full SHA, health and passive-check result, synthetic batch label, stock counts and the outcome of each authenticated check. Preserve the ledger. When cleanup is needed, use the normal reversal workflow for synthetic movements. Keep credentials, cookies, connection strings and personal data out of the record. [Deployment smoke criteria](../specs/clinic-inventory-specs/09-deployment.md#5-release-checklist)

### Roll back and return to the candidate

1. After the initial candidate passes, select **Rollback** on the reviewed Render deploy to rehearse the application rollback. Confirm the resulting live deploy ID and SHA. Keep forward-applied migrations in place and verify the rollback's database and runtime role. Repeat health, passive, and authenticated checks. [Render rollback](https://render.com/docs/rollbacks)
2. Deploy the same verified candidate SHA again and repeat the checks on the resulting live deploy. Record all three phases and leave the candidate live for clinic review when all pass. Production promotion requires clinic release approval.
3. If the schema is unhealthy at any point, pause writes and use the reviewed forward fix or bring up an isolated recovery target from the verified backup. Reconcile preserved ledger rows and any writes since the recovery point before approving a database cutover. [Restore drill](#reconcile-a-staged-restore)

## Rehearse container and performance checks

Use a Docker network and a fresh disposable PostgreSQL database named `inventory_perf`. Apply migrations using the database owner. Run the production image built from `Dockerfile` against that database with a restricted login. Set `APP_URL` to the exact mapped localhost origin so browser sign-in passes the origin check. The rehearsal app may use `RENDER=true` to simulate the HTTPS proxy when localhost clients set `X-Forwarded-Proto`.

1. Generate an Argon2id hash from an isolated fixture password using the API's `@node-rs/argon2` dependency. Pass it as `fixture_hash` to `psql` when running [the performance seed](../scripts/seed-pilot-performance.sql). Pass `item_count=500`, `batch_count=3000`, and `transaction_count=100000` for the build-plan dataset. For the architecture target, use a new database with 10,000 items, 12,000 batches, and 200,000 transactions. The seed prints the final counts.
2. Set `PERF_ORIGIN` to the local app, `PERF_PASSWORD` to the fixture password, and `PERF_ITEM_COUNT` and `PERF_TRANSACTION_COUNT` to the seeded counts. Run `node scripts/check-pilot-performance.mjs` with Node 26. The workload checks authenticated first pages, selective filters, and deep stock and transaction pages separately against 300 ms p95. It records 20 measured samples per case with up to four requests in flight. If you run it in Docker on the dedicated rehearsal network, use the app alias `http://pilot-app:10000` as the origin.
3. Before the workflow step changes the transaction count, run `node scripts/check-pilot-exports.mjs`. It checks three concurrent downloads against the exact fixture row count, BOM, and escaped formula value. It also records authenticated valuation, usage, and expiry report response times. For a large adjustment export rehearsal, seed a fresh fixture with `-v adjustment_count=50000` and set `PERF_ADJUSTMENT_COUNT=50000` for the client. The fixture substitutes 50,000 adjustment rows near the end of the ledger without changing the transaction count. The client verifies the adjustment CSV rows and both reason summaries. Use the disposable database owner to verify the export audit entries and count actual GETs separately from HEAD requests. [Pilot performance evidence](qa/pilot-performance-acceptance.md)
4. With the localhost origin, run `node scripts/check-pilot-workflows.mjs` to exercise receiving, issuing, dashboard and alert totals, and transaction history. It posts synthetic ledger records and is intended for the disposable database. Its issue timing measures the HTTP flow.
5. Run `pnpm --filter @clinic-inventory/web exec node e2e/check-pilot-browser.mjs` to time the first stock view and issuing an item from that view at 360 px with an emulated 4G profile. Clinic sign-off still requires the clinic team to perform the three core workflows.

## Reconcile a staged restore

Run the restore drill quarterly. Confirm daily encrypted backups, off-primary storage, and 30 days of retention. Check the actual Supabase project's backup history and retention before counting this gate as passed. If the configured plan retains fewer than 30 days, record the approved mechanism that covers the rest. [Supabase backups](https://supabase.com/docs/guides/platform/backups)

1. Select a backup and matching source manifest for the same recovery point. For a planned logical backup, capture both with a shared database snapshot or while staging writes are paused. Export [the stock manifest query](../scripts/pilot-stock-manifest.sql) with `psql -X --csv -v ON_ERROR_STOP=1` and retain it alongside the backup in approved storage.
2. Restore into a fresh isolated staging database or a separate Supabase project. Verify that the restored database is separate from the active service before connecting any clients. Recreate the restricted runtime login as needed and verify its role membership. [Supabase restore to a new project](https://supabase.com/docs/guides/platform/clone-project)
3. Export the restored manifest with the same query, CSV options, and client. Run `node scripts/compare-pilot-stock.mjs source.csv restored.csv` against the two exports. The command fails if the manifests differ. Verify health and sign-in against the restore target and record the backup date, restore duration, comparison result, and operator. The recovery targets are 24 hours of data loss and eight hours to restore service.

## Record operational acceptance

| Gate | Evidence to record |
| --- | --- |
| Monitoring | A one-minute HTTPS check against `/api/v1/health`, its delivered admin email from an approved alert test, and the configured log retention. |
| Error reporting | API and browser error events for a staged test, plus an inspection showing that the collector omits credentials, cookies, request payloads, and personal data. |
| Notifications | SMTP test digest evidence if digest delivery is included in the pilot. See the open scope question in the [specification questions](../specs/clinic-inventory-specs/QUESTIONS.md). |
| Release acceptance | Exact commit, must-have acceptance results, production dependency and passive security checks, and any open finding. |
| Clinic sign-off | Date, release commit, reviewer role, and an explicit pass for receiving, issuing, and reviewing alerts. |
