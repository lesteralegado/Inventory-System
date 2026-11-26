# 02: Close route, privacy and release security acceptance

**What to build:** QA-03, QA-06–08 and QA-11. Finish AC-SEC-01 through AC-SEC-03 and the investigation checklist.

**Blocked by:** 01; pilot 15

**Status:** claimed

- [x] Record a route-by-role test matrix covering scoped IDs, viewer restrictions, strict input and CSRF, plus independent approval and audit events.
- [x] Confirm maintained password screening and explicit Argon2id parameters. Document how movement fields and logging protect against patient identifiers.
- [x] Record release scan results, full secret-scanning coverage and disposition of any high or critical issues.
- [ ] Record a successful staging retention run and how failures will be detected.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Progress

The [security acceptance report](../../../docs/qa/pilot-security-acceptance.md) records the PostgreSQL HTTP matrix, password policy, privacy controls, successful staging retention execution, and passive HTTPS checks. The local dependency audit, Gitleaks history and tracked-file scans, and Grype image scan passed. The smaller non-root Node 26 runtime cleared the high and critical findings from the previous image. The hosted CI run for this candidate, staging log scrubbing, and verified retention failure notification are pending.
