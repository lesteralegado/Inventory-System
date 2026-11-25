# 15: Harden the operational system

**What to build:** Prove that the completed pilot workflows resist the documented security and privacy threats and do not leak credentials or sensitive identifiers.

**Blocked by:** 03: Manage user and privacy lifecycles; 08: Load opening stock for clinic onboarding; 09: Issue stock safely with FEFO; 10: Adjust, dispose, and approve stock; 11: Inspect and reverse transactions; 12: Run reports and CSV exports; 13: Scan items with camera and USB devices; 14: Make the application installable and offline-safe.

**Status:** resolved

- [x] Automated enumeration proves every endpoint except login and health requires authentication and the documented role.
- [x] Secure headers, CSP, parameterized database access, strict validation, upload constraints, and request IDs match the security specification.
- [x] Tests prove ledger/audit append-only protection and ensure passwords, tokens, sessions, and TOTP secrets never enter logs or responses.
- [x] Dependency audit and the documented automated security scan have no unresolved high or critical findings.
- [x] Access, authentication, approval, stock, export, and administrative events provide sufficient investigation history.
- [x] AC-SEC-01 through AC-SEC-03 and the complete security checklist pass.

## Implementation progress

- Express now applies Helmet, same-origin script and connection policies, and HSTS for HTTPS deployments. Requests receive a server-generated ID. Health and unexpected request failures log fixed event names with that ID.
- The PostgreSQL-backed HTTP suite enumerates current protected routes and exercises CSRF rejection, role permissions, session behavior, and database append-only rules. A Chromium smoke check loaded the built web app through Express and activated the service worker under CSP.
- Dependabot is configured alongside the existing CI dependency audit.
- Sign-in outcomes and sign-outs now log a request ID and, for successful actions, the user ID. Session store background errors omit raw error details. PostgreSQL-backed tests check that authentication responses and logs omit fixture credentials, CSRF tokens, session cookies, and TOTP secrets. CI checks test output before displaying it.
- Migration 0006 adds restricted PostgreSQL login history. Credential verification and account lock changes write outcomes in the same transaction.
- Supabase Cron run 1 for the staging login-history-retention job succeeded on 2026-11-25 at 03:00 Asia/Manila. The maintainer supplied the run detail showing DELETE 0 and a duration of 24 ms. The job completed and found no matching rows to delete.
- Stock, batch stock, and alert endpoints reject unknown filters. Both CSV workflows require one multipart file field and reject extra parts. HTTP coverage checks staff stock access, template, preview and commit restrictions for staff and viewers, manager upload access, and CSV format and size limits.
- Ticket 14 is resolved. Its maintainer-reported iOS and Android installation evidence was merged in PR #7.
- Transaction options, transaction detail, and report categories reject unknown query fields. Authenticated HTTP tests verify that each accepts an ordinary request and returns a validation error for an unsupported query field.
- Transaction reversal rejects unknown query fields before any ledger write. The HTTP regression verifies that a valid reversal can still be submitted afterward.
- PostgreSQL-backed approval tests verify staff and viewer access denials and the exact audit records for requests, approvals, and rejections, including requester and reviewer identities.
- Dashboard, settings, receipt detail, and batch detail reject unsupported query fields. PostgreSQL-backed HTTP tests verify that valid requests still succeed and invalid requests return the documented validation error.
- Current-user reads and sign-out reject unsupported query fields. Both routes reject unexpected JSON fields and non-JSON bodies before the route action. Protected endpoints check the session and CSRF before parsing JSON. HTTP regression coverage verifies 401 without a session, 403 with missing or incorrect CSRF, and 400 for malformed JSON after both checks pass. HTTP coverage confirms an invalid request preserves the session and normal sign-out revokes it.
- Settings updates reject unsupported query fields before writing and return field-specific validation errors. PostgreSQL-backed HTTP coverage confirms rejected updates leave settings intact and oversized JSON returns the documented 413 error envelope.
- Protected writes now reject unsupported query fields after session and CSRF checks. Sign-in rejects unsupported query fields before checking credentials. Item detail, the privacy notice, the user directory, and CSV templates also reject unsupported query fields.
- Successful staff directory, transaction detail, and report reads write append-only access records. The entries contain the actor and resource, source address, and timestamp. They omit response bodies and search filters. CSV downloads keep the existing export records. PostgreSQL-backed tests verify access and export records and enumerate restricted routes for manager, staff, and viewer roles.

## Release verification

- On 2026-11-25, the local production build, lint, type checking, 28 API tests with PostgreSQL, and 12 Chromium workflow tests passed. The production dependency audit reported no known vulnerabilities.
- The passive release check passed locally against the built app in secure transport mode with a disposable PostgreSQL database. It makes seven ordinary GET requests and checks security headers, cache controls, request IDs, and public or protected response contracts.
- Before the Ticket 15 merge, the existing Render deployment returned HTTP 200 with a healthy database and passed all seven passive checks.
- Repeat the check from the repository root with `node scripts/check-release-security.mjs https://your-render-service.onrender.com/`. The local run verifies application responses. The staged run also verifies HTTPS and the headers delivered through Render.

## Answer

On 2026-11-25, PR #8 merged into `main` at `bed508e`. Its push and pull request CI checks passed, including the credential-leak check and production dependency audit. Render passed all seven passive checks after the merge. The live sign-in endpoint returned the field-specific validation error introduced by this ticket for an unexpected query field, with an empty request body and no credentials supplied. The response confirms the new behavior is live. GitHub records the merge SHA and Render's exact deployed SHA was unavailable.

The PostgreSQL-backed suite covers unauthenticated access, role enforcement, access to the current user's own records, CSRF rejection, account lockout, secret redaction, append-only transactions and audit records, and CSV format and size limits. The live check adds deployment evidence for HTTPS, HSTS, CSP, request IDs, cache controls, and the public and protected response contracts. Ticket 16 can proceed.
