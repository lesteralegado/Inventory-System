# Clinic Inventory pilot release

## Deploy the same candidate

The deployment contract is one non-root Node container serving the built web app and API, with a separate managed PostgreSQL database. The selected staging service is [Render](https://clinic-inventory-system.onrender.com/) with Supabase PostgreSQL. The staging process uses the Node 26 and Drizzle migration decision recorded in the [specification questions](../specs/clinic-inventory-specs/QUESTIONS.md).

CI publishes the verified image to GitHub Container Registry with the full commit SHA on successful pushes to `main`. Record the exact image SHA before staging verification. The current Render service builds from the linked Git commit, so match its deployed commit to the candidate image's revision. Use the Dockerfile's default startup command. Run schema migrations from the candidate checkout with pnpm. Production promotion requires clinic release approval.

1. Record the candidate Git SHA, the previous live SHA, the migration review, and a verified backup. Identify the Render rollback target before deployment.
2. With the schema owner connection in the current shell's `DATABASE_URL`, run `pnpm --filter @clinic-inventory/api migrate` from the candidate checkout. Stop the rollout if migration fails. Remove the owner connection from the shell afterward.
3. Run the image from the same commit, with `NODE_ENV=production`, the provider's `PORT`, a runtime `DATABASE_URL` with `inventory_app` role membership, a `SESSION_SECRET` of at least 64 characters, and `APP_URL` set to the exact HTTPS origin. The web process performs no schema migrations. Keep staging and production secrets and databases separate.
4. In Render, set the HTTP health check to `/api/v1/health`. For changes that need a migration, coordinate the deploy after the migration and before allowing traffic. Record the candidate shown as live in **Deploys**, the health status, and the output of `node scripts/check-release-security.mjs <staging-origin>`. [Render deployments](https://render.com/docs/deploys) · [Render health checks](https://render.com/docs/health-checks)
5. Exercise sign-in, receiving, issuing, alerts, and transaction history using approved staging data. Record the result and release SHA. In case of an application failure, roll back to the previous compatible image or commit. For a schema failure, use the reviewed forward fix or the recovery plan for the affected release.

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
