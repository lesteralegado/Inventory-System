# 10. Build Plan

Work through milestones in order. Each task lists the requirement IDs (FR), the acceptance criteria (AC) it must satisfy, and its dependencies. Do not start a task until its dependencies are merged.

The first implementation graph targets the must-have (`M`) requirements needed
for the operational pilot. Should-have (`S`) features belong to a separate
post-pilot backlog; could-have (`C`) features are outside this build.

## Milestone 0: Project setup

- **T0.0 Git baseline.** Initialize `main` and commit the specification pack, glossary, ADRs, agent configuration, and empty scaffold as the shared base for implementation branches. Deps: none.
- **T0.1 Monorepo scaffold.** pnpm workspace with `apps/web`, `apps/api`, `packages/shared`. TypeScript strict in all packages. ESLint, Prettier, Vitest configured. Deps: T0.0.
- **T0.2 Local environment.** `docker-compose.yml` with Postgres 15 and Mailpit. `.env.example` with all variables from `05-architecture.md`. Deps: T0.1.
- **T0.3 CI pipeline.** GitHub Actions workflow for lint, typecheck, test, build, audit. Deps: T0.1.

## Milestone 1: Database and auth

- **T1.1 Prisma schema and first migration.** All tables in `03-data-model.md`, enums, constraints, indexes. Deps: T0.2.
- **T1.2 Append-only protection.** Database grants and trigger on `transactions` and `audit_log`. Test that UPDATE and DELETE fail. Covers AC-TXN-01. Deps: T1.1.
- **T1.3 Stock views.** `v_batch_stock` and `v_item_stock`. Deps: T1.1.
- **T1.4 Seed script.** Admin user, default categories, settings row. Deps: T1.1.
- **T1.5 Login, session, logout, me.** FR-AUTH-001, 002, 006. AC-AUTH-01, 02, 05. Deps: T1.4.
- **T1.6 RBAC middleware.** Permission matrix from FR-AUTH-003 as a single source of truth in code. Deps: T1.5.
- **T1.7 CSRF and rate limiting.** AC-SEC-02. Deps: T1.5.
- **T1.8 Forced password change.** FR-AUTH-005, AC-AUTH-04. Deps: T1.5.
- **T1.9 User management.** FR-AUTH-004. Admin screens and endpoints. Deps: T1.6.

## Milestone 2: Catalog

- **T2.1 Categories and storage locations.** FR-ITEM-006, FR-SET-002. Deps: T1.6.
- **T2.2 Suppliers.** FR-SUP-001, FR-SUP-002. Deps: T1.6.
- **T2.3 Items CRUD and audit.** FR-ITEM-001 to 005, FR-TXN-004 for item changes. AC-ITEM-01, 02, 03. Deps: T2.1.
- **T2.4 Item search and scanner lookup.** FR-ITEM-005, `GET /items/lookup`. AC-ITEM-04. Deps: T2.3.
- **T2.5 Item detail page.** FR-ITEM-008 (batches section can be empty until Milestone 3). Deps: T2.3.

## Milestone 3: Receiving and issuing (core workflows)

- **T3.1 Batch service.** Create or reuse batch, enforce expiry rules and unique batch numbers. FR-BATCH-001 to 005. AC-RCV-03. Deps: T2.3.
- **T3.2 Locking and stock check helper.** Repository function that locks the batch and returns on-hand inside a transaction. Concurrency test. Deps: T1.3.
- **T3.3 Multi-line receiving.** FR-RCV-001 to 003, endpoint `POST /receipts`. AC-RCV-01, 02. Deps: T3.1.
- **T3.4 FEFO allocation.** Pure function plus endpoint `issue-suggestion`. Unit tests from `08-testing-acceptance.md` section 2. Deps: T3.2.
- **T3.5 Issuing.** FR-ISS-001 to 004, 007. `POST /issues`. AC-ISS-01, 02, 03, 04. Deps: T3.4.
- **T3.6 Expired-batch rule.** FR-ISS-005. AC-ISS-05. Deps: T3.5.
- **T3.7 Receive screen (UI).** Section 3.6 of `06-ui-spec.md`. Deps: T3.3, T2.4.
- **T3.8 Issue screen (UI).** Section 3.7 of `06-ui-spec.md`. Deps: T3.5, T2.4.

## Milestone 4: Stock, alerts, dashboard

- **T4.1 Stock status logic.** FR-STOCK-001, 002. AC-STK-01. Deps: T1.3.
- **T4.2 Stock and batch endpoints.** `/stock`, `/stock/batches`, `/alerts`. FR-STOCK-005. Deps: T4.1.
- **T4.3 Dashboard endpoint and screen.** FR-STOCK-003. AC-STK-02. Deps: T4.2.
- **T4.4 Settings for near-expiry window.** FR-STOCK-004, FR-SET-001. AC-STK-03. Deps: T1.4.
- **T4.5 Stock list screen and alerts screen.** Section 3.3 of `06-ui-spec.md`. Deps: T4.2.
- **T4.6 Daily digest email.** FR-STOCK-006. Scheduler plus Nodemailer. Deps: T4.3.

## Milestone 5: Transactions, adjustments, approvals

- **T5.1 Transactions list and detail.** FR-TXN-001 to 003. AC-TXN-03. Deps: T3.5.
- **T5.2 Reversal endpoint.** `POST /transactions/:id/reverse`. AC-TXN-02. Deps: T5.1.
- **T5.3 Adjustments and disposal.** FR-ADJ-001 to 003. AC-ADJ-01, 05. Deps: T3.2.
- **T5.4 Approval workflow.** FR-ADJ-004, 005. Endpoints and approvals table. AC-ADJ-02, 03, 04. Deps: T5.3.
- **T5.5 Adjustment and approval screens.** Sections 3.8, 3.9, 3.10 of `06-ui-spec.md`. Deps: T5.4.
- **T5.6 Returns.** FR-RET-001. `POST /returns`. Deps: T3.5.

## Milestone 6: Reports, import, export

- **T6.1 Report queries.** Valuation, usage, expiry, adjustments, reorder. FR-REP-001 to 005. AC-REP-01, 02. Deps: T4.1, T5.1.
- **T6.2 Report screens and print view.** Section 3.11. Deps: T6.1.
- **T6.3 CSV export.** FR-IMP-004, UTF-8 BOM. AC-IMP-03. Deps: T5.1.
- **T6.4 Item CSV import (preview and commit).** FR-IMP-001, 002. AC-IMP-01, 02. Deps: T2.3.
- **T6.5 Opening-stock import.** FR-IMP-003. Deps: T6.4, T3.3.
- **T6.6 PDF print of stock list.** FR-IMP-005. Deps: T4.5.

## Milestone 7: PWA, scanning, polish

- **T7.1 PWA manifest and icons.** AC-PWA-01. Deps: T0.1.
- **T7.2 Service worker and offline behavior.** Section 5 of `06-ui-spec.md`. AC-PWA-02. Deps: T7.1.
- **T7.3 Camera scanner.** FR-LBL-002. AC-PWA-04. Deps: T2.4.
- **T7.4 USB scanner support.** FR-LBL-003. AC-PWA-05. Deps: T2.4.
- **T7.5 QR label generation.** FR-LBL-001. Deps: T2.1.
- **T7.6 Responsive layout pass.** AC-PWA-03. Deps: all UI tasks.
- **T7.7 Accessibility pass.** Section 8 of `06-ui-spec.md`. axe checks in Playwright. Deps: all UI tasks.

## Milestone 8: Security, performance, release

- **T8.1 Security review.** Complete the checklist in `07-security-compliance.md` section 7. AC-SEC-01, 03. Deps: all.
- **T8.2 Privacy notice and first-login acknowledgement.** Section 4 of `07-security-compliance.md`. Deps: T1.5.
- **T8.3 Performance test.** Seed 500 items, 3,000 batches, 100,000 transactions. Verify NFR targets in `05-architecture.md` section 7. Deps: T4.2.
- **T8.4 Backup and restore drill on staging.** `09-deployment.md` section 6. Deps: T9.1.
- **T9.1 Production deployment.** `09-deployment.md` sections 2 to 5. Deps: T8.1, T8.3.
- **T9.2 Pilot.** Follow go-live plan in `09-deployment.md` section 9. Release gate in `08-testing-acceptance.md` section 4.

## Suggested team split (if using multiple agents)

| Agent | Owns |
|-------|------|
| Database agent | T1.x, T3.2, T4.1 |
| Backend agent | T1.5 to T1.9, T2.x, T3.1, T3.3 to T3.6, T5.x, T6.1, T6.3 to T6.6 |
| Frontend agent | T0.1 (web), T2.5, T3.7, T3.8, T4.5, T5.5, T6.2, T7.x |
| QA agent | Test suites for each task, Playwright flows, AC verification |

Agents must not work on the same task. Coordinate through `QUESTIONS.md` and pull requests.

For the pilot ticket graph, opening-stock import is part of operational onboarding and must complete before pilot workflow testing, regardless of its position in the legacy milestone numbering above.
