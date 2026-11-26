# 05: Prove staging recovery and clinic pilot sign-off

**What to build:** QA-02 and QA-09. Record repeatable release, recovery, monitoring and clinic acceptance.

**Blocked by:** 02, 03, 04; pilot 16

**Status:** ready-for-agent

- [ ] Record ordered migrations with separate privileged and application roles, versioned image and non-root runtime, health/smoke and rollback evidence.
- [ ] Verify termination drains in-flight work and database pool resources within the release timeout.
- [ ] Record alert delivery, scrubbing and retention settings, backup retention, and a staged restore reconciled to the manifest.
- [ ] Attach passing must-have acceptance, security disposition, and clinic sign-off for receiving, issuing, and alerts.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Progress

- The maintainer's Render Deploys entry confirms PR #10 merge commit `90589c6` auto-deployed in 28.5 seconds and uses the test-only Supabase database. Render lists `cc92424` as the previous deployment. The [matching CI run](https://github.com/lesteralegado/Inventory-System/actions/runs/45605692492) verified and published the image. HTTP health and seven passive HTTPS checks passed. Authenticated staging acceptance and a rollback rehearsal still need evidence.
- The API entry point currently starts the HTTP listener without a shutdown handler. The drain criterion remains open until the server stops accepting requests, drains in-flight work, and closes the PostgreSQL pool within the release timeout.
