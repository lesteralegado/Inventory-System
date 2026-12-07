# Clinic inventory release audit

**Decision: hold production.** A manager can dispose of a different lot from the one selected in an expiry alert. A lost acknowledgement can deduct inventory twice. Correcting a receipt can leave the financial valuation wrong, and tomorrow's delivery can be issued today. All four findings have executable evidence. Passing CI and fast list responses do not resolve them.

Audited December 6–7, 2026, Asia/Manila. Product revision **3cd57f6b9b0e10d0f495fd0f952c5e08b7537c0d**, verified on GitHub branch **integration/clinic-inventory-pilot-readiness**. Review covered the React workspace and PWA, Express routes and services, shared types, all nine PostgreSQL migrations, build and release workflows, and the clinic specifications and existing acceptance records. Execution used synthetic accounts, a disposable PostgreSQL 15 container, randomly named test schemas, loopback Chromium and an isolated container network. Hosted evidence is identified separately. No production records or external clinic endpoints were used.

## Release findings

Each entry gives the severity, evidence level, source location, repeatable check, expected and observed outcomes, cause and acceptance condition. Line numbers refer to the audited product revision. Tests added by this audit run separately from the baseline suite.

### 1. High — disposal can debit the wrong lot

**Confirmed in Chromium with an intercepted submission.** Open a manager's dashboard with two lots of the same active item. Open the expiry alert for LOT-B while LOT-A is first in the item's batch list. Open Adjust or dispose, choose Dispose, expired and one unit, then review and confirm without manually changing the lot. The selected alert focused LOT-B, but the outgoing request contained LOT-A. This test inspected the request before database persistence. An otherwise valid disposal could therefore change the wrong physical lot. UI §3.8 requires a prefilled batch.

The stock detail receives the batch ID but passes only the batch array to the movement form. The form falls back to its first element. Pass the selected ID through the form, display its lot and expiry during review, and require reselection if the selected lot disappears. Acceptance requires the outgoing lot to match the clicked alert regardless of array order. [Detail](../../apps/web/src/operations.tsx#L772) · [Fallback](../../apps/web/src/stock-movements.tsx#L53) · [Browser regression](../../apps/web/e2e/expiry-alert-disposal.pw.ts#L3)

### 2. High — retrying one Issue or disposal can create two ledger deductions

**Confirmed against PostgreSQL through the restricted application role.** Receive ten units, confirm an Issue of two, discard its acknowledgement, then resubmit the same reviewed allocation. Expected one ISSUE and eight remaining. Observed two ISSUE rows and six remaining. A separate test repeated one damaged-unit disposal against ten units. Nine should remain, eight remained. An independent concurrent last-stock test allowed exactly one of two ten-unit requests and left zero. Locks enforce the balance invariant but cannot distinguish retries from separate intentional movements.

The Issue error path permits review again, the request has no durable identity, and the backend posts again if the allocation still fits. Small adjustments and disposals share the submission service. Carry a confirmation ID from review through uncertain outcomes, persist the actor, payload fingerprint and result atomically, and return the original result on retry. Preserve the ability to perform two intentionally identical operations. Test concurrent retries, changed payload, lost acknowledgement and a pending approval. Receipts already implement a working pattern. [Issue client](../../apps/web/src/issue.tsx#L318) · [Issue contract](../../apps/api/src/issue-routes.ts#L21) · [Allocation check](../../apps/api/src/issuing.ts#L179) · [Movement submission](../../apps/api/src/stock-movements.ts#L133) · [Receipt implementation](../../apps/api/src/receiving.ts#L93)

### 3. High — reversing a receipt restores quantity but leaves an inflated valuation

**Confirmed against PostgreSQL.** Receive ten units of a single lot at 100 centavos, then ten at 300. Reverse only the second receipt before any other movement, then request today's valuation. Both sides agree that ten units remain. The report returns 2,000 centavos. Undoing the erroneous receipt should leave the original 1,000 centavos. An ordinary Issue reducing units at the current moving average is a different accounting event from undoing an erroneous purchase.

The reversal appends the opposite quantity without correcting the stored batch average. Valuation uses that average for a current batch and updates replayed cost on RECEIVE only. Implement a reversal-aware value calculation, keep the original ledger immutable, and reconcile both the current cache and historical reports. Have the accounting owner define the treatment of intervening issues and rounding before correcting historical values. Verify the simple case, intervening movements, report cutoff, price rounding and exported totals. [Reversal](../../apps/api/src/transactions.ts#L198) · [Valuation query and replay](../../apps/api/src/reports.ts#L55) · [Regression](../../apps/api/test/inventory-ledger.test.ts#L66)

### 4. High — a future delivery becomes available before it arrives

**Confirmed through authenticated HTTP and independently at the database service layer.** On December 6 Manila time, a STAFF receipt of four units at 200 centavos dated December 7 returned 201. Stock showed four, valuation as of December 6 was zero, and issuing one unit immediately returned 201. An item with no earlier stock should have zero available today. The disagreement can allow staff to allocate supplies that have not arrived.

The API validates the date's format. Receiving writes a future ledger timestamp, availability sums all dates, and valuation enforces a Manila-day cutoff. For the pilot, reject future received dates consistently in the UI and service, including around Manila midnight. If planned deliveries are needed later, specify a separate pending workflow. Acceptance requires no available units or issue until a delivery is effective. [Receipt input](../../apps/api/src/receiving-routes.ts#L19) · [Date selection](../../apps/api/src/receiving.ts#L168) · [Stock view](../../apps/api/drizzle/0008_aggregate_batch_stock_before_join.sql#L7) · [Valuation cutoff](../../apps/api/src/reports.ts#L55)

### 5. High conditional — hosted database exposure is unverified

**Configuration risk, no observed unauthorized access.** The deployment contract names Supabase. The login-history migration explicitly removes provider browser-role grants and enables RLS. Core migrations configure the application role and PUBLIC. A pre-existing direct provider grant to another role survives a revoke from PUBLIC. The outcome depends on the schemas exposed by the provider and effective privileges in the actual database.

Have the staging database owner review the exposed-schema setting, effective role grants, view access, RLS and default privileges for future objects using administrative metadata. Expected evidence is that browser-facing roles cannot directly access application accounts, sessions or ledger data outside the intended API. The repository demonstrates restricted Express runtime privileges, but does not establish the provider setting. Disable the unused data API or isolate application objects and set explicit grants as appropriate. Save a redacted privilege matrix. [Hosting contract](../pilot-release.md#L5) · [Core grants](../../apps/api/drizzle/0002_receiving.sql#L122) · [Explicit login-history controls](../../apps/api/drizzle/0006_login_history.sql#L13)

### 6. High release gate — candidate recovery, alert delivery and rollback lack staging evidence

**Evidence gap, local recovery succeeded.** Compare the acceptance record against this exact SHA. The local dump and restore reconciled 10,000 items, 12,001 batches and 200,002 movements after a receipt and Issue. Ordered item-ID/balance manifest checksums matched. Both logical databases were in the same disposable cluster. That establishes recoverability of this fixture. It does not measure recovery after losing the managed primary.

Staging records still leave the backup policy, daily execution and 30-day retention, off-primary isolation, 24-hour RPO and eight-hour RTO open. One-minute monitor delivery and recovery, effective 90-day retained/scrubbed logs and candidate rollback also lack a completed record. Provider configuration and operator exercises are external to CI. Before release, restore a chosen staging backup to a separate target, reconcile it, sign in, rehearse rollback and verify alert delivery with the receiving operator. Record times, deployed SHA and evidence references. [Restore gates](pilot-restore-acceptance.md#L5) · [Monitoring gates](pilot-monitoring-acceptance.md#L128) · [Rollback gates](pilot-deployment-acceptance.md#L29)

### 7. High release-tooling risk — full dependency audit flags a critical build-tool dependency

**Confirmed registry results; product exploitability unverified.** With the candidate lockfile, run **pnpm audit --json** and **pnpm audit --prod --json**. The full audit returned one critical, two high, seven moderate and three low advisories. All three high/critical records identified cross-spawn 7.0.6. The production-only audit returned zero advisories across 115 dependencies including optional packages. The toolchain runs on developer machines and CI, which makes its exposure relevant to release integrity.

The CI gate audits production dependencies. Review the dependency chains and affected development-platform conditions for GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh and GHSA-w3gc-668g-rf8f. Upgrade the introducing tools or compatible transitive dependency, regenerate the lock, run the frozen build and both audits, and document disposition of any remaining records. ESLint was one of the tools that introduced cross-spawn. The registry reported at least 7.1.1 as patched for all three records. Separately, the exact branch CI skipped image scan/publication by design. The independent local Grype 0.122.1 scan completed with zero matches on the Alpine 3.24.4 candidate image. After two container download timeouts, the official database was downloaded separately, checksum-verified and imported into the native scanner. Its validated database was built December 6 at 06:20 UTC. Require a hosted scan and publication of the artifact selected for deployment. [Lock entry](../../pnpm-lock.yaml#L2030) · [CI gates](../../.github/workflows/ci.yml#L50) · [Deployment artifact procedure](../pilot-release.md#L10)

### 8. Medium — expired sessions can leave previously loaded information visible on a shared workstation

**Source-supported privacy risk.** The API integration suite verifies expiry and revocation. For acceptance, use a synthetic session and a simulated expired-session response after loading a staff directory or report. Check that the UI locks, clears protected views and drafts, and offers sign-in. Check a long-idle page separately.

The workspace checks the current user on mount/retry. Its common client converts a later 401 into a component error. The stock snapshot helper clears its cache on a rejected refresh, but there is no corresponding central transition covering all mounted account content. Previously rendered data may remain visible. No bypass of server authentication or actual disclosure was observed. Centralize authenticated 401 handling, implement the agreed idle lock and cover session replacement across tabs. [Session check](../../apps/web/src/main.tsx#L178) · [Shared request handling](../../apps/web/src/forms.tsx#L72) · [Snapshot-specific cleanup](../../apps/web/src/offline.tsx#L102)

### 9. Medium — Stock cannot export the current filtered worklist to CSV

**Confirmed in Chromium and source.** As a permitted manager, filter Stock and inspect its actions. The view offers no CSV action. The Reports link downloads the full current stock file and does not receive the active Stock filters. UI §3.3 promises export of the current filter; the documented general API offers all active items. A manager preparing a location-specific count must filter the downloaded data again.

Expose the filter-aware export on Stock, reuse the list filter validation in the export query, and preserve the general download's existing unfiltered behavior. Test permission, empty results, two locations, and ordered exported rows against the selected list. Verify the corresponding print layout independently. [UI requirement](../../specs/clinic-inventory-specs/06-ui-spec.md#L47) · [Stock list](../../apps/web/src/operations.tsx#L391) · [Full download](../../apps/web/src/reports.tsx#L429) · [Stock CSV query](../../apps/api/src/reports.ts#L282)

### 10. Low — item actions depend on the navigation path

**Confirmed in Chromium and source.** Open the same active item as a manager from Stock and from Catalog. Receive and Issue are available from Stock; the Catalog detail omits them. UI §3.4 specifies these actions on item detail. A user who finds an item through Catalog must find it again in a different worklist.

Catalog constructs its own item panel without the movement actions supplied by the Stock detail. Reuse the permission-aware detail route or pass the same actions with the selected item context. Check manager and staff navigation, inactive items, and viewer controls. [Item detail requirement](../../specs/clinic-inventory-specs/06-ui-spec.md#L49) · [Catalog panel](../../apps/web/src/catalog.tsx#L377) · [Stock actions](../../apps/web/src/operations.tsx#L754)

### 11. Medium — offline session-change tests race the new stock snapshot

**Confirmed intermittent acceptance failure.** Run the production-preview offline suite, then run its two “an in-flight Issue cannot” tests individually or as a pair. Both failed on the initial run; one of two failed on the targeted repeat. The page showed “Connect to load the latest stock” where the tests expected the new session's 20 boxes. No run showed the previous session's quantity or a cross-account disclosure.

The test dispatches the offline event after the dashboard heading appears. Initial stock retrieval and storage run independently. Heading visibility is not a synchronization point for a completed snapshot. Wait for the new snapshot to be persisted before testing late completion of the previous Issue. Add a distinct case for going offline before a new snapshot exists, where an unavailable view is appropriate. Keep both same-tab and cross-tab assertions. [Race window](../../apps/web/e2e/offline.pw.ts#L320) · [Asynchronous snapshot](../../apps/web/src/offline.tsx#L87)

### 12. Low — dashboard and scanner browser acceptance is intermittent

**Observed test failures.** Two complete 22-case browser runs each passed 21. The first failed waiting five seconds for the simulated camera dialog to close; two targeted repeats passed. The second failed on the phone alert workflow because a broad status locator matched both the loading region and an announcement. Both targeted phone repeats passed. These failures do not establish physical camera failure.

Scope the alert assertion to the matching-count announcement and synchronize scanner readiness with the simulated detection. The failure trace confirms the phone locator ambiguity. The cause of the camera timeout remains undetermined. Preserve the application loading and accessibility feedback. Acceptance requires repeated clean complete runs and a separate physical scan. [Phone assertion](../../apps/web/e2e/navigation.pw.ts#L297) · [Scanner assertion](../../apps/web/e2e/issue.pw.ts#L164)

### 13. Low — back-to-back benchmark runs can measure the account rate limit

**Confirmed test-harness limitation.** Run the 240-request benchmark twice back to back against one API process, then run the export and workflow checks. The four authenticated sessions all represent the same account. The immediate repeat encountered 429s, and the following checks initially did too. Two independently seeded runs completed all 240 measured requests each. Starting the client before an API restart reached readiness also yielded connection refused.

The authenticated API allows 300 requests per user per minute. Use separate synthetic accounts for independent staff, or separate timed runs and await an actual successful health response before starting. Preserve the production rate limit. Record throttled observations and failed requests separately from successful latency samples. [Fixture sessions](../../scripts/check-pilot-performance.mjs#L23) · [Limiter](../../apps/api/src/auth.ts#L221)

### 14. Medium — a large valuation report creates 60,140 DOM elements and takes 18.8 seconds on a throttled phone viewport

**Confirmed in Chromium against the production API and fixture.** Sign in as manager, open Reports, and run an unfiltered valuation for 10,000 items. Measure from the click until all rows exist and two animation frames pass. At 1440 px without CPU throttling the report took 1.99 s. At 360 px with 4× CPU throttling it took 18.79 s. Both views contained 10,001 table-body rows including the category summary. The local API benchmark returned the same-sized valuation in 695 ms. The phone measurement used desktop emulation, a local network and one sample; it is not a physical-device percentile.

The results table maps the complete dataset into cells; the mobile card presentation retains every row. A clerk should be able to read the summary and inspect an initial page without waiting for the entire report to render. Paginate interactive details or render a bounded window, keep exact totals, and preserve full CSV and print outputs. Retest initial results and interaction time at both fixture sizes on a clinic phone. [Table rendering](../../apps/web/src/reports.tsx#L121) · [Complete dataset supplied to table](../../apps/web/src/reports.tsx#L377)

## Verification and coverage

| Area | What ran and what it established |
|---|---|
| Source, CI and build | GitHub verification and secret scanning succeeded for the exact SHA. Local lint, TypeScript and production build passed. Local Windows host used Node 24.18.0 outside the project's engine range. The built Linux production image reported Node 26.14.0, UID 1000 and healthy PostgreSQL. Linux CI uses Node 26. The Windows working-tree format command flagged 45 files including generated local design files and CRLF differences. A tracked-source archive exported with native LF passed Prettier. |
| API and schema | The existing API suite passed **33/33 on Linux with Node 26 and PostgreSQL**, including graceful shutdown with an in-flight receipt. On Windows 32 passed and that POSIX test was explicitly skipped. The Linux output passed the CI fixture credential-marker check. Web/shared Vitest commands discovered zero unit tests. Covered catalog/reference records and duplicate keys, login lifecycle, role controls, privacy acknowledgement, stock/alert windows, receipt atomicity, concurrent and repeated receipt confirmations, and append-only checks. |
| End-to-end boundary | Both real Chromium → Express → PostgreSQL receipt tests passed, including loss of response after commit and non-delivery before commit. The production-image HTTP smoke also passed receiving, issuing, alerts and history. Ordinary Issue HTTP flow took 52 ms in that fixture. Most other browser journeys use intercepted APIs. A screen passing an intercepted test does not establish a successful write through the real API. |
| Frontend and accessibility | Ran role-based navigation, sign-in error/retry, first-login flow, admin Users loading failure/retry, phone search and alert focus, receive review, receipt drafts, FEFO scanning, imports, approvals, transactions, report export and print. The offline suite passed 12/14, including its Chromium accessibility/overflow checks at 360, 768 and 1440 pixels and keyboard skip/dialog dismissal. Physical Android/iOS install, real camera and scanner, screen-reader speech, print on clinic equipment, all role/page/width combinations and staff task sign-off remain unverified on this candidate. |
| Ledger and concurrency | The new DB suite produced four expected-state failures and one pass. It covers cost reversal, Issue retry, effective date, disposal retry and simultaneous requests for the final units. The separate browser regression failed on the outgoing lot ID. These intentional failures are retained outside default test discovery until fixed. |
| Recovery and deployment | Built and started the actual runtime image, applied all nine migrations to synthetic data, exercised a restricted login and performed a local logical backup/restore. Passive release checks passed at seven routes, including health, headers and protected endpoints. The local candidate image scan found zero matches. Branch GitHub image scan/publication was skipped. Managed TLS, provider roles/ACLs, actual backup schedules and alert delivery require staging verification. |

[Exact GitHub run](https://github.com/lesteralegado/Inventory-System/actions/runs/47590225340) · [Baseline API cases](../../apps/api/test/auth.test.ts#L311) · [Real receipt cases](../../apps/web/e2e/receipt-retry.e2e.ts#L10) · [Viewport and accessibility cases](../../apps/web/e2e/offline.pw.ts#L502) · [Local smoke contract](../../scripts/check-release-security.mjs#L14)

Three additional checks used the running production image and real PostgreSQL. A manager imported an opening-stock CSV through Chromium, previewed the historical lot and committed it. Reading the linked receipt confirmed one line of five units in the selected lot. A two-account HTTP approval flow left 100 units while disposal was pending, reduced stock to 75 only when a separate administrator approved, and preserved 75 when the second request was rejected. Transaction history showed the receipt and approved disposal.

The production image tested locally had manifest digest **sha256:b24f62c1cf0dc6802235a1e2d14acd8148a6259247bc1f6f3a35d71dc4cd57d9**. Grype scanned the saved runtime image with config ID **sha256:8f874dce2a75c98b8c60fdbe8c3a4688219800079fa4e15a7bb28ab6a07332c8**. The runtime was exercised with a separate synthetic database login belonging to inventory_app. The restored fixture reproduced item/batch/movement counts and ordered balance checksum **9969d4b5d202018493ec6a910a115188**.

An administrator visited **all 12 main navigation destinations at each of 360, 768 and 1440 px** against the large fixture. The 36 browser checks found zero axe violations within the selected WCAG A/AA tags, page-width overflow, unexpected HTTP errors or uncaught page errors in those initial states. Service workers were blocked for this pass to isolate the online application; the separate offline suite exercised the installed shell. This matrix did not cover every modal, every role, or screen-reader speech. The large-report timing above was a separate populated-results check.

### Security and architecture assessment

| Control family | Evidence and outstanding checks |
|---|---|
| Authentication, session management, CSRF | Server-side sessions, regeneration at login, idle/absolute expiry, origin check, session-bound write token, login limiting and lockout. Existing controls tests exercised denied paths and revocation. Check the deployed proxy, secure-cookie handling and UI lock on the candidate. |
| Authorization, IDOR and mass assignment | Existing HTTP suite enumerates protected routes and denied role groups. Strict request schemas and import preview owner binding are present. This single-clinic app intentionally shares inventory among permitted readers. Role tests alone do not prove every actor/resource combination. Test ownership boundaries for previews, approvals and personal account changes in acceptance. |
| SQL injection, XSS and uploads | Reviewed query binding, fixed query fragments, React rendering and CSP. No direct HTML/eval sinks identified in reviewed application source. CSV uploads enforce type/size/UTF-8/header and business validation. Concurrent transaction downloads verified BOM and spreadsheet formula escaping. These are defensive checks, not a certification of every query, template or parser path. |
| Secrets, privacy and infrastructure | GitHub secret-scan job succeeded. The only tracked environment file matched was .env.example. Local .env is ignored and was not used by audit fixtures. Error responses use request IDs and scrub unexpected details. Provider logs, backup access, encryption, exposed schemas, retained logs and the deployed artifact's identity need operator evidence. No actual credential or patient disclosure was established. |
| Data and maintainability | Append-only ledger/receipt constraints, restricted grants, balance views, service transactions and batch locks provide a sound basis. Data consistency failures cluster where separate services interpret effective dates, retries and cost. Reuse receipt confirmation logic and one cost policy at these boundaries. The catalog/stock duplicate detail wiring has already caused visible workflow drift. No broad rewrite is warranted. |
| Observability and scaling | Current generic request-failure logs avoid sensitive data but give little attribution for pool wait, query execution and transport time. API connections and interactive queries have 2 s limits. Capture allowlisted timing and error categories keyed by request ID before changing indexes or timeouts. CSV previews are process-local and single-use; the specs accept reupload after a restart. Verify routing or move preview storage before running multiple replicas. |
| Scope and gaps | Returns, multi-item Issue slips and scheduled digests are documented Should/post-pilot work. Decide explicitly whether a paying customer's rollout requires them. Unit/API coverage is concentrated in broad integration cases. Automated browser tests for multiple approval actors, import commit through the UI and server, and revoked-session UI cleanup would add more assurance than increasing snapshot coverage. |

[Auth middleware](../../apps/api/src/auth.ts#L177) · [Upload and ownership checks](../../apps/api/src/csv-import.ts#L99) · [CSV streaming](../../apps/api/src/csv-export.ts#L89) · [Ledger grants](../../apps/api/drizzle/0002_receiving.sql#L99) · [Pool configuration](../../apps/api/src/server.ts#L13) · [Error logging](../../apps/api/src/app.ts#L130) · [Pilot scope](../../specs/clinic-inventory-specs/10-build-plan.md#L6)

### Measured performance

The fixture contained 10,000 items, 12,000 batches and 200,000 transactions. Each case had one warm-up, four concurrent authenticated sessions, 20 timed HTTP requests and 25 rows per page. Both independent runs completed 240/240, all 12 p95s below 300 ms. Run A used a separate client container on the local network; run B used a client in the API container with a fresh database and service. These are local distributions, not a provider SLA.

| Case | Run A p95, ms | Run B p95, ms |
|---|---:|---:|
| Items / exact SKU | 107.9 / 111.0 | 62.1 / 72.4 |
| Stock / one location / deep page | 108.0 / 102.0 / 77.2 | 82.3 / 49.4 / 83.5 |
| Batches / seven-day expiry filter | 190.3 / 194.4 | 110.2 / 82.3 |
| Alerts / near-expiry | 212.4 / 200.5 | 130.7 / 158.1 |
| Transactions / one item and type / deep page | 144.2 / 45.1 / 153.5 | 88.0 / 46.8 / 116.7 |

Three simultaneous transaction CSVs each delivered 200,000 rows and 53,221,411 bytes in 8.81–14.75 s. Valuation returned 10,000 rows in 695 ms, usage 10,000 in 227 ms, and expiry 12,000 in 229 ms. These figures measure API transfer and decoding. Finding 14 measures the additional browser cost. Large-report print time remains unmeasured. Historical standard-fixture repeats varied widely, including 2/12 cases below target and a worst p95 of 1,059.9 ms. No current local latency blocker was demonstrated. Repeat on staging with realistic pool/proxy limits, multiple staff and separate export load. [Harness](../../scripts/check-pilot-performance.mjs#L1) · [Prior runs](pilot-performance-acceptance.md#L95)

## Retest and release plan

1. **Before any clinic data is entered**, fix findings 1–4. Pair inventory and accounting owners on reversal semantics and effective date. Run the six added checks and the existing receipt retry suite. Add cases for role changes, lot reordering, intermittent delivery, pending approvals and corrections after intervening issues. Move fixed regressions into required CI.
2. **Before staging promotion**, resolve or disposition build advisories, scan and publish the corrected image, tie the deployed build to its verified revision/digest, verify provider privileges, and test the shared-workstation timeout. Stabilize the three intermittent browser scenarios. Require green full suites on the candidate with PostgreSQL and the supported Node version.
3. **Before customer sign-off**, conduct the independent managed restore, rollback, monitoring and log-retention exercises. Repeat performance on deployment hardware. Have a clerk and manager receive, issue, dispose and reconcile reports on their actual devices. Verify assistive technology, scanner, filtered export and approved pilot scope. Bound the interactive report view and retest the large valuation on a clinic phone.
4. **After sign-off**, monitor posting conflicts/retry recovery, failed exports, pool waits, latency and health alerts using privacy-safe counts. Prioritize the filtered worklist and consistent item-detail workflows, then the agreed post-pilot features.

**Final assessment.** Functionality and financial integrity fail release acceptance. Security has demonstrated application controls and open infrastructure/toolchain gates. Local performance met the target. Reliability has evidence for transactions and receipt recovery but fails interruption tests on other stock writes. Maintainability is adequate for targeted repairs. Routine desktop/mobile navigation is usable, but lot identity is a consequential UX failure. Production remains blocked until the corrected candidate passes the release plan.

### Rerunning the regression tests

The audit describes the original failures. See the [remediation report](production-remediation-2026-12-07.md) for candidate status. The regression tests now run in the existing Vitest and Playwright suites.

Set `TEST_DATABASE_URL` to a disposable PostgreSQL 15 database. The ledger fixture applies migrations to a randomly named schema and drops it when finished.

~~~powershell
pnpm --filter @clinic-inventory/api exec vitest run test/inventory-ledger.test.ts
pnpm --filter @clinic-inventory/web exec playwright test expiry-alert-disposal.pw.ts --workers=1
~~~
