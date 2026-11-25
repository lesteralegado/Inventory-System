# 01: Restore CI gates for application verification

**What to build:** QA-01. Restore the required checks for the pilot candidate.

**Blocked by:** None

**Status:** resolved

- [x] Root lint and format pass with explicit exclusions for bundled tooling and application formatting checked.
- [x] Node 26 CI runs install, typecheck, build, unit and PostgreSQL, both browser suites and dependency audit through completion.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Answer

The [main CI run at `90589c6`](https://github.com/lesteralegado/Inventory-System/actions/runs/45605692492) passed on Node 26 with PostgreSQL 15. The run passed frozen dependency installation, root lint and formatting, type checking, build, workspace tests with PostgreSQL and the fixture credential check, both Chromium suites, and the production dependency audit. ESLint and Prettier explicitly exclude bundled agent tooling while checking application source.
