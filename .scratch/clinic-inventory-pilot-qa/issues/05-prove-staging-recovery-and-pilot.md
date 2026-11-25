# 05: Prove staging recovery and clinic pilot sign-off

**What to build:** QA-02 and QA-09. Record repeatable release, recovery, monitoring and clinic acceptance.

**Blocked by:** 02, 03, 04; pilot 16

**Status:** ready-for-agent

- [ ] Record ordered migrations with separate privileged and application roles, versioned image and non-root runtime, health/smoke and rollback evidence.
- [ ] Verify termination drains in-flight work and database pool resources within the release timeout.
- [ ] Record alert delivery, scrubbing and retention settings, backup retention, and a staged restore reconciled to the manifest.
- [ ] Attach passing must-have acceptance, security disposition, and clinic sign-off for receiving, issuing, and alerts.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).
