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
2. If the rollback build predates graceful shutdown, pause staging writes and wait for in-flight operations to finish before switching versions. Deploy the same verified candidate SHA again and repeat the checks on the resulting live deploy. Record all three phases and leave the candidate live for clinic review when all pass. Production promotion requires clinic release approval.
3. If the schema is unhealthy at any point, pause writes and use the reviewed forward fix or bring up an isolated recovery target from the verified backup. Reconcile preserved ledger rows and any writes since the recovery point before approving a database cutover. [Restore drill](#reconcile-a-staged-restore)

## Rehearse container and performance checks

Use a Docker network and a fresh disposable PostgreSQL database named `inventory_perf`. Apply migrations using the database owner. Run the production image built from `Dockerfile` against that database with a restricted login. Set `APP_URL` to the exact mapped localhost origin so browser sign-in passes the origin check. The rehearsal app may use `RENDER=true` to simulate the HTTPS proxy when localhost clients set `X-Forwarded-Proto`.

1. Generate an Argon2id hash from an isolated fixture password using the API's `@node-rs/argon2` dependency. Pass it as `fixture_hash` to `psql` when running [the performance seed](../scripts/seed-pilot-performance.sql). Pass `item_count=500`, `batch_count=3000`, and `transaction_count=100000` for the build-plan dataset. For the architecture target, use a new database with 10,000 items, 12,000 batches, and 200,000 transactions. The seed prints the final counts.
2. Set `PERF_ORIGIN` to the local app, `PERF_PASSWORD` to the fixture password, and `PERF_ITEM_COUNT` and `PERF_TRANSACTION_COUNT` to the seeded counts. Run `node scripts/check-pilot-performance.mjs` with Node 26. The workload checks authenticated first pages, selective filters, and deep stock and transaction pages separately against 300 ms p95. It records 20 measured samples per case with up to four requests in flight. If you run it in Docker on the dedicated rehearsal network, use the app alias `http://pilot-app:10000` as the origin.
3. Before the workflow step changes the transaction count, run `node scripts/check-pilot-exports.mjs`. It checks three concurrent downloads against the exact fixture row count, BOM, and escaped formula value. It also records authenticated valuation, usage, and expiry report response times. For a large adjustment export rehearsal, seed a fresh fixture with `-v adjustment_count=50000` and set `PERF_ADJUSTMENT_COUNT=50000` for the client. The fixture substitutes 50,000 adjustment rows near the end of the ledger without changing the transaction count. The client verifies the adjustment CSV rows and both reason summaries. Use the disposable database owner to verify the export audit entries and count actual GETs separately from HEAD requests. [Pilot performance evidence](qa/pilot-performance-acceptance.md)
4. With the localhost origin, run `node scripts/check-pilot-workflows.mjs` to exercise receiving, issuing, dashboard and alert totals, and transaction history. It posts synthetic ledger records and is intended for the disposable database. Its issue timing measures the HTTP flow.
5. Run `pnpm --filter @clinic-inventory/web exec node e2e/check-pilot-browser.mjs` to time the first stock view and issuing an item from that view at 360 px with an emulated 4G profile. Clinic sign-off still requires the clinic team to perform the three core workflows.

## Reconcile a staged restore

Run the drill quarterly. In Supabase, record the configured backup schedule, recent successful daily backups, the oldest usable recovery point, and evidence of encryption and off-primary storage. If the provider covers fewer than 30 days, record the database owner's approved supplemental backup coverage and verify that its retention, encryption, and storage meet the same requirements. [Supabase backups](https://supabase.com/docs/guides/platform/backups)

1. Record the candidate SHA, operator role, and simulated incident time in UTC. Select an available backup and record its provider reference, creation time, and the actual data recovery point in UTC. Match it to a source manifest captured from the same snapshot. If a provider recovery point has no matching source manifest, select a different eligible backup or use an approved logical backup with a shared snapshot.
2. Before restoring, verify that the destination is a separate staging project or a fresh isolated database. Check the actual server and database identity against the active staging connection and confirm that the live application still points to its original database. Use a temporary application deployment with its own origin, session secret, and restricted runtime login. For a logical restore, ensure the target has the roles required to replay grants. Verify that the temporary login is a member of `inventory_app` and has no schema-owner privilege. [Supabase restore to a new project](https://supabase.com/docs/guides/platform/clone-project)
3. Restore the selected backup into that destination. Export `restored.csv` with the same manifest query, PostgreSQL client version, and CSV options used for `source.csv`. Check both exports succeeded and record their row counts. Run the comparison below. It checks the complete ordered set of item IDs and on-hand quantities, including zeros, and exits with an error on any difference. [Stock manifest query](../scripts/pilot-stock-manifest.sql)
4. Use the isolated application to verify `GET /api/v1/health` returns HTTP 200 with `db: "ok"`. Sign in with an approved synthetic account present at the recovery point and use its session to verify `GET /api/v1/auth/me` returns the expected identity and role. Record the UTC time when health, sign-in, and reconciliation all pass. Confirm the active staging service still uses its original database, then remove the temporary deployment and database according to the staging owner's cleanup procedure.
5. Calculate effective data loss as simulated incident time minus the recovered data timestamp. Calculate restore time from the simulated incident to the completion of all checks, including provisioning the target and starting the application. Record whether they meet the 24-hour recovery point objective (RPO) and eight-hour recovery time objective (RTO). Keep redacted results and evidence references with the candidate and leave the gate open if a required check or backup policy is unverified. [Restore evidence](qa/pilot-restore-acceptance.md)

### Capture a logical backup and its stock manifest

Use approved encrypted scratch storage. In the examples, `RESTORE_ARTIFACT_DIR` points to that storage and the PostgreSQL connection services `clinic_backup_source` and `clinic_restore_target` hold the separately verified connection parameters. Keep credentials and raw artifacts out of the release evidence.

Start an interactive `psql` session on `service=clinic_backup_source` and keep it open while both commands below run. The exported snapshot identifies the recovery point shared by the dump and the source manifest. Record the recovery timestamp in UTC alongside the backup reference.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT statement_timestamp() AT TIME ZONE 'UTC' AS recovery_point_utc,
       pg_export_snapshot() AS snapshot_id;
```

From the repository root in a second terminal, set `SNAPSHOT_ID` to the returned identifier and run the dump and manifest export. Commit the interactive transaction only after both complete successfully. Retain the dump and manifest together in approved backup storage.

```bash
pg_dump --dbname=service=clinic_backup_source --format=custom \
  --snapshot="$SNAPSHOT_ID" --file="$RESTORE_ARTIFACT_DIR/clinic.dump"
psql -qX --dbname=service=clinic_backup_source --csv -v ON_ERROR_STOP=1 \
  -o "$RESTORE_ARTIFACT_DIR/source.csv" \
  -c "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET TRANSACTION SNAPSHOT '$SNAPSHOT_ID';" \
  -f scripts/pilot-stock-manifest.sql -c 'COMMIT;'
```

After you verify the isolated target and set up the roles required by the backup, restore and compare. Stop the drill if any command fails.

```bash
pg_restore --dbname=service=clinic_restore_target --single-transaction \
  --exit-on-error "$RESTORE_ARTIFACT_DIR/clinic.dump"
psql -qX --dbname=service=clinic_restore_target --csv -v ON_ERROR_STOP=1 \
  -o "$RESTORE_ARTIFACT_DIR/restored.csv" -f scripts/pilot-stock-manifest.sql
node scripts/compare-pilot-stock.mjs \
  "$RESTORE_ARTIFACT_DIR/source.csv" "$RESTORE_ARTIFACT_DIR/restored.csv"
```

[PostgreSQL snapshot export](https://www.postgresql.org/docs/15/functions-admin.html#FUNCTIONS-SNAPSHOT-SYNCHRONIZATION) · [PostgreSQL dump options](https://www.postgresql.org/docs/15/app-pgdump.html)

## Record operational acceptance

| Gate | Evidence to record |
| --- | --- |
| Monitoring | A one-minute HTTPS check against `/api/v1/health`, its delivered admin email from an approved alert test, and the configured log retention. |
| Error reporting | API and browser error events for a staged test, plus an inspection showing that the collector omits credentials, cookies, request payloads, and personal data. |
| Notifications | SMTP test digest evidence if digest delivery is included in the pilot. See the open scope question in the [specification questions](../specs/clinic-inventory-specs/QUESTIONS.md). |
| Release acceptance | Exact commit, must-have acceptance results, production dependency and passive security checks, and any open finding. |
| Clinic sign-off | Date, release commit, reviewer role, and an explicit pass for receiving, issuing, and reviewing alerts. |
