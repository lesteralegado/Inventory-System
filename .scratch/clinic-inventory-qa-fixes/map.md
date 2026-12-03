# Clinic Inventory QA fixes

[Specification](spec.md)

## Decisions so far

- [Ticket 01](issues/01-safe-receipt-retries.md#answer) records the one-commit Receipt confirmation and backward-compatible schema migration.
- [Ticket 02](issues/02-refresh-offline-stock-after-issue.md#answer) records stock refresh after a confirmed Issue and protection against late responses across session changes.
- [Ticket 03](issues/03-explain-sign-in-address-errors.md#answer) records address-specific sign-in recovery while preserving the origin check.

## Verification

The integrated implementation at `83571d3` passed lint, formatting, types, production build, 31 API tests with PostgreSQL, 21 regular Chromium tests, 14 offline Chromium tests, and two production Chromium Receipt tests backed by PostgreSQL. The upgrade check preserved a Receipt created before the migration.
