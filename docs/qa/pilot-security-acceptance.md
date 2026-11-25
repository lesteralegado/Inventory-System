# Pilot security acceptance

## API acceptance

The matrix applies to `/api/v1` and uses FR-AUTH-003. The PostgreSQL suites enumerate the mounted protected routes for anonymous requests and check every disallowed role on the restricted route groups. Ordinary successful requests are exercised by the workflow tests.

| Route group | Admin | Manager | Staff | Viewer | HTTP evidence |
| --- | --- | --- | --- | --- | --- |
| Own profile, password, privacy notice, sign-out | Own account | Own account | Own account | Own account | Profile rejects an alternate account ID. An administrator cannot change their own role or use the admin password reset on themselves. Password changes and resets revoke the prior session. |
| Catalog, inventory, receiving detail, history, standard report reads | Allow | Allow | Allow | Allow | Batch and receipt reads succeed for valid IDs and reject unknown filters. Issue rejects a batch belonging to a different item and preserves its stock. |
| Receive and issue | Allow | Allow | Allow | 403 | A controlled issue requires the authorized clinic staff receiver. Only a manager or administrator may issue an expired batch with a recorded reason. |
| Catalog writes and identity checks, imports, adjustments, disposals, approval decisions, reversal | Allow | Allow | 403 | 403 | Requesters cannot decide their own approvals. Independent decisions change stock only as allowed and append actor and outcome records. |
| Adjustment report and report or inventory CSV export | Allow | Allow | 403 | Allow | Staff restrictions include `format=csv` as well as explicit CSV routes. Authorized exports append audit events. |
| User directory, user administration, settings writes | Allow | 403 | 403 | 403 | A denied directory read creates no access event. The permitted directory read records an access event. Settings reject unknown input before any update. |

- **AC-SEC-01.** Protected-route enumeration expects HTTP 401 for every mounted route without a valid session. Login and health are public. Role and account checks run on the server. Shared inventory records are clinic-wide under the role matrix.
- **AC-SEC-02.** Missing and incorrect CSRF tokens return HTTP 403. Session and CSRF checks precede parsing on protected writes. Authorized requests with invalid input return validation errors. Tests cover unknown filters and fields, including sign-in, current-user reads, sign-out, receiving details, dashboard, settings, transaction detail and reversal. Upload tests cover file type, extra parts and the 5 MB limit.
- **AC-SEC-03.** Authentication tests check logs, responses and retained login records for synthetic passwords, TOTP data, session IDs and CSRF tokens. Requests and login event records use server-generated request IDs. CI checks test output for fixture credentials and signed cookies. PostgreSQL tests verify that the runtime role cannot alter or remove ledger and audit records.

See [authentication and catalog HTTP tests](../../apps/api/test/auth.test.ts) and [movement, approval, import and export HTTP tests](../../apps/api/test/item-import.test.ts).

## Credential policy and privacy

The password policy requires at least 12 characters after trimming leading and trailing spaces so short common passwords cannot qualify through padding. It screens bootstrap, temporary, reset and replacement passwords locally. It uses the SecLists 2026.2 top-100,000 snapshot, with 483 distinct normalized entries that can meet the minimum, plus the original application entries. The compiled dataset contains SHA-256 digests of public blocklist entries only. Candidate passwords are normalized for screening and hashed for storage with the original input. The generated source carries the upstream revision, source checksum, transformation and MIT license. Review newer SecLists releases when reviewing the password policy and regenerate from a pinned revision. [Dataset and provenance](../../apps/api/src/common-password-digests.ts).

New hashes use Argon2id v19, 19 MiB memory, two passes, one lane and a 32-byte result. Those settings match the previous library defaults and OWASP guidance. Login and password change still verify existing encoded credentials. The HTTP lifecycle regression checks screening for create, reset and change, and reads only the algorithm and cost fields from the stored hash to verify the result. [Password policy](../../apps/api/src/password-policy.ts), [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

Movement requests use strict schemas and reject patient-specific fields. The specification permits bounded free text for destination and authorized receiver. The Issue form and [staff guidance](../../README.md#patient-information) direct staff to use clinic destinations, staff names and operational references. Receipt notes, adjustment notes and free-text movement fields can still contain patient information if entered by staff. Valid operational detail is kept with the inventory record under the applicable role permissions. [Security and compliance specification](../../specs/clinic-inventory-specs/07-security-compliance.md#4-privacy-philippines).

Durable access events cover the staff directory, individual transaction details and reports. They contain the actor, resource, source address and timestamp. Export and approval events record their operational metadata. Application error events use a fixed category and request ID. Request bodies, search filters and credential values stay out of those events. Local privacy checks used synthetic inputs. Staging log scrubbing across the application and provider logs remains unverified for this candidate.

## Release and retention evidence

| Gate | Evidence |
| --- | --- |
| Published CI baseline | Commit `90589c6` passed GitHub CI on Node 26, including PostgreSQL-backed tests, the credential-leak check and production dependency audit. [CI run](https://github.com/lesteralegado/Inventory-System/actions/runs/45605692492). |
| Local API verification | Node 26.13.1 passed 28 API tests against a fresh PostgreSQL 15 database with file parallelism enabled. The local run increased Vitest timeouts to accommodate Docker Desktop load. The password lifecycle regression also passed separately. API typechecking and repository lint passed. |
| Passive staging check | All seven ordinary GET checks passed against Render on 2026-11-25, covering public and protected response contracts, HTTPS security headers, cache controls and request IDs. This check establishes the behavior of the live deployment at the time. [Release check](../../scripts/check-release-security.mjs). |
| Dependency advisories | Local production audit found zero known vulnerabilities. The full dependency audit reported two low and five moderate advisories, all outside production dependencies, and no high or critical results. |
| Secret scan | Local Gitleaks 8.30.1 found no matches across 47 commits in all reachable refs or the tracked checkout at `0b2f57b`. GitHub's native secret scanning API reports that the private repository has the feature disabled. CI runs pinned Gitleaks on all fetched refs and the exact tracked checkout with networking disabled and full redaction. Coverage is limited to the tool's rules and repository contents available to CI. Findings fail the gate. [Secret scan workflow](../../.github/workflows/secret-scan.yml). |
| Candidate image | CI scans the built image archive with pinned Grype before publishing. The database updater receives only the scanner cache. The image scan runs without networking and fails on high or critical findings. The exact integrated candidate still needs its CI scan result and any finding dispositions before promotion. [Release workflow](../../.github/workflows/ci.yml). |
| Staging login-history retention | Pilot Ticket 15 records a maintainer-supplied successful Supabase Cron run on 2026-11-25 at 03:00 Asia/Manila. Run 1 completed in 24 ms, with `DELETE 0` because no rows matched. This establishes job execution. A run deleting an eligible row and active failure notification remain unverified. [Ticket 15](../../.scratch/clinic-inventory/issues/15-harden-operational-system.md). |

For retention failure detection, the database owner should check Supabase Cron run history after each scheduled run until alert delivery is verified. A failed status or missing scheduled run should enter the staging incident log. The application role can insert login history and cannot read, update or delete it. The staging review cadence and its owner still need confirmation. [Retention migration](../../apps/api/drizzle/0006_login_history.sql), [pilot release runbook](../pilot-release.md).
