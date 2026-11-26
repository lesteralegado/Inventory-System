# 04: Meet release-scale list and export targets

**What to build:** QA-04 and QA-05. Capture a reproducible baseline and improve history, report and CSV performance where measurements show a bottleneck.

**Blocked by:** 01

**Status:** claimed

- [x] Run isolated fixtures at required sizes, record HTTP p95, concurrency, bundle metrics, and representative query plans.
- [ ] List endpoints meet the specified p95 requirement. Selective filters and deep-page behavior have measured evidence.
- [x] CSV output stays formula-safe with bounded memory and audited downloads. Verify report generation with large input.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Progress

The [performance acceptance report](../../../docs/qa/pilot-performance-acceptance.md) records both isolated fixtures, 12 list cases at four concurrent sessions, representative PostgreSQL plans, and production bundle sizes. A standard large fixture repeat on `970c576` passed all 12 local list targets at 84.6–260 ms p95. The integrated image completed all 240 requests in each large run, with 4 of 12 cases meeting the target on the standard fixture and 2 of 12 on the adjustment-heavy variant. After correcting the cursor timeout, the integrated image completed all three concurrent 200,000-row transaction downloads and the 50,000-row adjustment export. Those downloads passed the row-count, formula-escaping, and audit checks. Valuation, usage and expiry reports also completed.
