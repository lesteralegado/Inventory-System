# 04: Meet release-scale list and export targets

**What to build:** QA-04 and QA-05. Capture a reproducible baseline and improve history, report and CSV performance where measurements show a bottleneck.

**Blocked by:** 01

**Status:** claimed

- [x] Run isolated fixtures at required sizes, record HTTP p95, concurrency, bundle metrics, and representative query plans.
- [ ] List endpoints meet the specified p95 requirement. Selective filters and deep-page behavior have measured evidence.
- [ ] CSV output stays formula-safe with bounded memory and audited downloads. Verify report generation with large input.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Progress

The [performance acceptance report](../../../docs/qa/pilot-performance-acceptance.md) records both isolated fixtures, 12 list cases at four concurrent sessions, representative PostgreSQL plans, and production bundle sizes. Stock filtered by location met the 300 ms p95 target on the larger fixture. The remaining list cases exceeded the target. Three simultaneous transaction exports delivered 200,000 rows each with formula escaping and audit records. Valuation, usage, and expiry reports completed on the larger fixture. Report CSVs still hold their result arrays in memory, and large adjustment reports remain unmeasured.
