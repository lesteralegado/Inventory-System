# 01: Meet list performance targets

**What to build:** Staff and managers can use Items, Stock, Batches, Alerts and Transactions on a large inventory during concurrent use.

**Type:** task

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Run the existing authenticated HTTP harness on the build-plan fixture and on repeat runs of both large fixtures. Each large list case stays below 300 ms p95 with four concurrent requests and no failed requests.
- [x] Verify first pages, selective filters and deep pages without changing result rows, order, pagination, authorization or inventory semantics.
- [x] Preserve the existing export and report acceptance, including concurrent transaction downloads, adjustment exports, CSV escaping and audit records.
- [x] Verify the existing Stock browser workflow meets the two-second 4G goal and record the evidence alongside the candidate.

See the [pilot readiness specification](../spec.md).

## Comments

PostgreSQL batch aggregation is faster and produced identical batch and item balances. Both adjustment-heavy HTTP repeats met the target in all 12 cases. The standard large fixture continued to miss the target. The Stock and export checks passed on local fixtures. [Readiness performance recheck](../../../docs/qa/pilot-performance-acceptance.md#readiness-recheck-on-2026-12-03)
