# 04: Meet release-scale list and export targets

**What to build:** QA-04 and QA-05. Capture a reproducible baseline and improve history, report and CSV performance where measurements show a bottleneck.

**Blocked by:** 01

**Status:** claimed

- [ ] Run isolated fixtures at required sizes, record HTTP p95, concurrency, bundle metrics, and representative query plans.
- [ ] List endpoints meet the specified p95 requirement. Selective filters and deep-page behavior have measured evidence.
- [ ] CSV output stays formula-safe with bounded memory and audited downloads. Verify report generation with large input.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).
