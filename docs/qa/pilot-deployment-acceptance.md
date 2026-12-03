# Pilot deployment acceptance

The local deploy, rollback and return rehearsal passed on 2026-12-03. The Render and Supabase rehearsal remains open. [Pilot readiness ticket 06](../../.scratch/clinic-inventory-pilot-readiness/issues/06-rehearse-a-staging-deploy-and-rollback.md)

## Local deploy and rollback

| Build | Evidence |
| --- | --- |
| Candidate under rehearsal | `8d23c7bf4d4cbef3d6416831fa78c9746c20f02e`, verified against the OCI revision label on `clinic-inventory:readiness-local`. Local image ID `sha256:ac156b39e39e5baf7efa60fba1b89daf75f558b12c9196d12cc1994e8921111d`. Node 26.14.0 and UID 1000 verified in the container. |
| Previous local build | `clinic-inventory:readiness01-baseline`, image ID `sha256:45e748c54e62c9a319d6d33e6729c270b10201c007f3242e2d9a7b5b07b42600`, UID 1000. Built from the readiness baseline at `a1a28b38c5d19b1f8a0144525928e82568887365`. Its Dockerfile, app and package sources, lockfile, and package manifests match the merged main baseline. |
| Database | Disposable PostgreSQL 15.20, seeded with two synthetic items, two batches and two ledger rows. The schema owner applied `0000` through `0007_receipt_confirmations` before the previous build started. A separate runtime login had `inventory_app` membership, read/append privileges for receipts, transactions and audit records, and no update, delete or truncate privileges on those tables. It had no superuser, create-role or create-database privileges. |
| Backup and migration order | After the baseline smoke, the local pre-migration custom archive was created at 08:02:15 UTC and its catalog was readable by `pg_restore --list`. The schema owner applied `0008_aggregate_batch_stock_before_join` before the first candidate start. At 08:03:27 UTC, the database showed nine migration entries, the new index and the unchanged view columns `batch_id uuid`, `item_id uuid` and `on_hand bigint`. The previous container still passed all passive checks while running on that schema. |

Every phase passed all seven checks in [the passive release script](../../scripts/check-release-security.mjs), including HTTP 200 with a healthy database. The [synthetic workflow script](../../scripts/check-pilot-workflows.mjs) signed in, received two, issued one from that batch, compared all alert counts with the dashboard, and found both movements in history. Database inspection confirmed every smoke batch had exactly two ledger entries, one Receipt of two and one Issue of one. The same database was used for all phases.

| Phase on 2026-12-03 UTC | Stock after smoke | Total ledger rows | Issue HTTP flow |
| --- | ---: | ---: | ---: |
| Baseline before migration, completed by 08:02:15 | 26 | 4 | 92 ms |
| Candidate, started at 08:06:10 | 27 | 6 | 30 ms |
| Rollback smoke retried at 08:07:22 after readiness | 28 | 8 | 38 ms |
| Return to candidate, started at 08:07:32 | 29 | 10 | 37 ms |

All nine migrations stayed applied through rollback and return. The first local rollback probe arrived before the old listener was ready. Health polling followed by the full smoke check passed before any rollback-phase ledger writes. The candidate exited with code 0 when stopped for rollback. The previous build reached Docker's 30-second deadline and exited 137 on both stops, so use a quiet write window if the selected staging rollback build also predates graceful shutdown. This local stop used an idle process. [In-flight shutdown evidence](../../.scratch/clinic-inventory-pilot-readiness/issues/02-finish-in-flight-requests-during-shutdown.md)

## Staging evidence and remaining gates

- The merged GitHub `main` baseline `a855f16bf009bfbaf8ba83f0754614436109d358` passed hosted CI, including image scanning and publication. The local rehearsal used the later integration candidate and needs its own hosted CI and image publication evidence. [Main CI run](https://github.com/lesteralegado/Inventory-System/actions/runs/47056636057)
- The maintainer previously confirmed that the Render service uses the test-only Supabase project. On 2026-12-03, the passive checks passed against the public staging origin on a rerun with IPv4 preference. Additional runs from this workstation timed out. The exact live deploy ID and SHA are unconfirmed. [Earlier test-only staging record](../../.scratch/clinic-inventory-pilot-qa/issues/05-prove-staging-recovery-and-pilot.md)
- The staging backup, actual schema and runtime login, effective shutdown delay and compatible retained rollback deployment still need provider evidence. The staging migration, authenticated candidate smoke, rollback, and candidate return remain open. Record the three live Deploys entries and verify the synthetic ledger at each phase. [Pilot release runbook](../pilot-release.md#deploy-the-same-candidate)
