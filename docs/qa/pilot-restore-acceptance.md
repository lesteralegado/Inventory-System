# Pilot restore acceptance

## Staging evidence to record

The staging gate is open. Record the evidence below against the release candidate. [Restore runbook](../pilot-release.md#reconcile-a-staged-restore)

| Check | Required evidence |
| --- | --- |
| Candidate and operator | Full candidate SHA, date, operator role, and approval reference if supplemental backups are needed |
| Backup policy | Staging backup schedule and successful daily runs, encryption and off-primary storage evidence, oldest usable recovery point, and any approved supplemental coverage that brings total retention to 30 days |
| Selected backup and recovery point | Backup reference, creation time and actual recovered data timestamp in UTC, and reference to the source manifest from the same snapshot |
| Isolation | Redacted target identifier, confirmation it differs from the active staging database, and confirmation that the isolated deployment uses an `inventory_app` login without schema-owner privileges |
| Stock | Source and restored row counts, manifest comparison result, and evidence references |
| Restored application | Health status, synthetic sign-in and authenticated session results, and confirmation the active staging application still uses its original database |
| Effective data loss | Simulated incident UTC time minus recovered data UTC timestamp, against the 24-hour target |
| Recovery duration | UTC time all checks passed minus simulated incident UTC time, against the eight-hour target |

## Local rehearsal on 2026-12-03

Rehearsed against commit `a1a28b38c5d19b1f8a0144525928e82568887365` using the existing local container image `sha256:45e748c54e62c9a319d6d33e6729c270b10201c007f3242e2d9a7b5b07b42600` and two disposable PostgreSQL 15.20 clusters. Applied the repository migrations to the source and seeded three synthetic items, two batches, and six transactions. Used a shared PostgreSQL snapshot for the custom-format logical dump and source manifest. Committed a synthetic seven-unit `RECEIVE` transaction to the source ledger after exporting the snapshot and before running the dump. The restore target had a distinct cluster identifier and ran on an internal Docker network.

| Local check | Observed result |
| --- | --- |
| Recovery point (UTC) | `2026-12-03T07:56:38.720Z` |
| Backup and paired manifest completed (UTC) | `2026-12-03T07:56:39.470Z` |
| Simulated incident (UTC) | `2026-12-03T07:56:39.772Z` |
| Restore, stock and application checks completed (UTC) | `2026-12-03T07:57:14.681Z` |
| Effective data loss | 1.052 seconds, within 24 hours for the local fixture |
| Recovery duration | 34.909 seconds, within eight hours for the local fixture, including target provisioning, restore, comparison, and application startup and checks |
| Same-snapshot reconciliation | Three exact per-item rows on each side, including one zero-stock item, and 98 units total. `compare-pilot-stock.mjs` exited 0. Both CSVs had SHA-256 `7642ca570d4b2259d87cf2e7e80c9a6ec3aded6d17cb398ae65e81776147f724`. |
| Post-snapshot change | The live source totaled 105 units. Comparing its manifest to the restored manifest exited 1. |
| Isolated application | HTTP 200 from health, login and authenticated `/auth/me`. The restored synthetic account had the expected manager role. The non-root application used a restricted database login with `inventory_app` membership. |

The rehearsal removed its containers, network, and temporary artifacts. Provider backup frequency, encryption, off-primary storage, retention, and the actual staging restore remain unverified.
