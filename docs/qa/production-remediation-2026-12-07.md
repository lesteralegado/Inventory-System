# Clinic inventory audit remediation

Prepared December 7, 2026, Asia/Manila. Changes were exercised with synthetic accounts and disposable PostgreSQL 15 data. The corresponding findings and original reproduction results are in the [production audit](production-audit-2026-12-07.md).

## Resolved issues

| Audit finding | Change and verification |
| --- | --- |
| 1. Disposal debits the wrong lot | The stock detail passes the selected batch into the movement form. The review shows the lot and expiry. It requires a fresh selection if the lot is no longer available. Chromium checks the submitted lot with another lot listed first. |
| 2. Repeated confirmations deduct stock twice | Issue, adjustment and disposal attach a confirmation UUID to a review. PostgreSQL serializes retries per actor and confirmation, commits the fingerprint and original response with the stock write, and replays the saved result. Regression coverage exercises concurrent submissions, mismatched details, lost responses, last-unit contention and a pending approval. Existing API clients can omit the UUID. The browser retains unresolved reviews within the current tab and sign-in session. Reloading the full page or signing out clears the in-memory review. |
| 3. Latest receipt reversal leaves the wrong valuation | Reversing the latest posted receipt restores the preceding weighted cost and records the cost change in the append-only ledger. PostgreSQL regression cases cover the original discrepancy, undoing the reversal, centavo rounding and the historical report cutoff. Corrections after intervening movements remain an accounting decision. |
| 4. Future receipts enter available stock | The form limits dates and the service rejects future receipt dates using Asia/Manila. The regression checks the validation response and zero posted stock. |
| 7. High and Critical build dependency advisories | The lockfile resolves the affected cross-spawn dependency to 7.1.2. A frozen install and build passed on Linux Node 26. The full dependency audit reported seven Moderate and three Low development advisories. The production audit reported zero. |
| 8. Expired workspace remains visible | An authenticated API response that indicates session expiry returns the workspace to sign-in and clears the cached stock and drafts. A stale response from a previous account is ignored for session transitions. Chromium verifies the workspace and snapshot are cleared. |
| 9. Filtered Stock export is missing | Stock exposes CSV to authorized users. List and export share filter validation and selection. Export includes all matching rows, including an empty result as a header-only file. Reports retains the separate full download. |
| 10. Catalog omits operational actions | Catalog links active items to the existing permission-aware Stock detail. The shared detail supplies the movement actions. |
| 11 and 12. Browser test races | The offline tests wait for the new account's snapshot before completing the old request. The phone alert test scopes its live-region assertion. Both scanner workflows exercise the expected FEFO split and confirm how the client handles a retry. |
| 13. Benchmark reuses one rate-limit allowance | Each benchmark worker uses a separate synthetic account, and the harness waits for the API to be healthy before sending requests. |
| 14. Large report renders every row immediately | Interactive detail renders 100 rows per page. Totals remain based on all matching rows. CSV retains its filters, and print expands the full table. Chromium regression verifies pagination and full print rendering. |

## Verified checks

| Check | Result |
| --- | --- |
| PostgreSQL suite, Linux Node 26.14.0 | 40 passed across eight test files, including seven ledger regressions and the POSIX shutdown case. The final isolated rerun used one worker and a 20-second timeout and found no fixture credential markers in logs. |
| Default parallel workspace rerun | 39 passed. The opening-balance import test exceeded its 5-second limit. Recheck the default suite in hosted CI. |
| Standard Chromium suite | 25 passed. Covers filtered stock export permission on the phone layout, expired-session cleanup, same-confirmation retry, and paginated valuation with full print rendering. |
| Production-preview offline Chromium | 14 passed, including accessibility and overflow checks at 360, 768 and 1440 pixels. |
| Chromium, real API and PostgreSQL | Both receipt-recovery cases passed after the test runner was given a 60-second budget for fixture setup and recovery. |
| Build and static checks | Frozen dependency install, Linux Node 26 build, TypeScript, ESLint, Prettier on modified source and test files, and git whitespace checks passed. The production container built and reported Node 26.14.0 and non-root UID 1000. Windows browser tooling used the available Node 24 host. |
| Repository-wide formatting | The Windows checkout has CRLF on untouched tracked files. Accepting checkout line endings reduces the Prettier failures to six unrelated `.taste-skill` artifacts. |
| Dependency audit | Zero production advisories and zero High or Critical advisories in the full dependency tree. Ten Moderate or Low development advisories remain. |
| Back-to-back API benchmark | All 480 measured requests completed with zero HTTP failures across two runs using 500 items, 3,000 batches and 100,000 movements. Only 1 of 12 cases in the first run and 4 of 12 in the second met the 300 ms p95 target. Worst p95 values were 589 ms and 516.1 ms. This run used local Docker while other verification jobs were active. |

## Changed files

- Database and ledger services. [Movement confirmation migration](../../apps/api/drizzle/0009_movement_confirmations.sql), [reversal valuation migration](../../apps/api/drizzle/0010_reversal_valuation.sql), [migration journal](../../apps/api/drizzle/meta/_journal.json), [confirmation service](../../apps/api/src/movement-confirmations.ts), [Issue routes](../../apps/api/src/issue-routes.ts), [issuing](../../apps/api/src/issuing.ts), [receiving](../../apps/api/src/receiving.ts), [stock movement routes](../../apps/api/src/stock-movement-routes.ts), [stock movements](../../apps/api/src/stock-movements.ts), [transactions](../../apps/api/src/transactions.ts).
- Reporting and stock selection. [Report routes](../../apps/api/src/report-routes.ts), [reports API](../../apps/api/src/reports.ts), [stock routes](../../apps/api/src/stock-routes.ts), [stock selection](../../apps/api/src/stock.ts).
- Workspace. [Catalog](../../apps/web/src/catalog.tsx), [API request handling](../../apps/web/src/forms.tsx), [Issue](../../apps/web/src/issue.tsx), [session and navigation](../../apps/web/src/main.tsx), [offline stock](../../apps/web/src/offline.tsx), [Stock views](../../apps/web/src/operations.tsx), [receiving](../../apps/web/src/receiving.tsx), [reports](../../apps/web/src/reports.tsx), [stock movement form](../../apps/web/src/stock-movements.tsx).
- Regression testing. [API integration](../../apps/api/test/auth.test.ts), [ledger regression suite](../../apps/api/test/inventory-ledger.test.ts), [expiry disposal](../../apps/web/e2e/expiry-alert-disposal.pw.ts), [Issue](../../apps/web/e2e/issue.pw.ts), [navigation](../../apps/web/e2e/navigation.pw.ts), [offline](../../apps/web/e2e/offline.pw.ts), [reports](../../apps/web/e2e/reports.pw.ts), [Stock worklist](../../apps/web/e2e/stock-worklist.pw.ts).
- Tooling and specifications. [Workspace dependency override](../../pnpm-workspace.yaml), [lockfile](../../pnpm-lock.yaml), [performance client](../../scripts/check-pilot-performance.mjs), [performance seed](../../scripts/seed-pilot-performance.sql), [API specification](../../specs/clinic-inventory-specs/04-api-spec.md), [open product questions](../../specs/clinic-inventory-specs/QUESTIONS.md).
- Audit evidence. [Production audit](production-audit-2026-12-07.md) and this remediation report.

## Remaining concerns and release decision

**Hold production.** The candidate can proceed to staging verification once its image is published and its migration plan is reviewed.

1. Agree how to value receipt corrections after intervening movements. Check for pre-existing future receipts and reconcile known historical corrections with the clinic and accounting owners before changing any historical data.
2. Obtain staging evidence for Supabase exposed schemas and effective role grants. Apply both migrations as the schema owner, verify the restricted runtime role, and review the exact deployable image and rollback compatibility. Creating the reversal index on an existing ledger needs an appropriate migration window.
3. Record the managed backup and independent restore rehearsal, rollback, alert delivery and recovery, and log retention. Verify physical scanners, print, and shared-workstation idle behavior on clinic equipment. A page that sends no authenticated API request after expiry may remain visible until the next request.
4. Recheck API latency in staging. The local benchmark missed the 300 ms p95 target in most cases. Rerun the large valuation benchmark on deployment hardware and measure first-page interaction and full-print time on a clinic device. Disposition the remaining Moderate and Low development advisories in the release record.
