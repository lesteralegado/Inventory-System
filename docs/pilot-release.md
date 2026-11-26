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
