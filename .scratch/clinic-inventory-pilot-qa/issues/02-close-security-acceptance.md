# 02: Close route, privacy and release security acceptance

**What to build:** QA-03, QA-06–08 and QA-11. Finish AC-SEC-01 through AC-SEC-03 and the investigation checklist.

**Blocked by:** 01; pilot 15

**Status:** claimed

- [x] Record a route-by-role test matrix covering scoped IDs, viewer restrictions, strict input and CSRF, plus independent approval and audit events.
- [x] Confirm maintained password screening and explicit Argon2id parameters. Document how movement fields and logging protect against patient identifiers.
- [ ] Record release scan results, full secret-scanning coverage and disposition of any high or critical issues.
- [ ] Record a successful staging retention run and how failures will be detected.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Progress

The [security acceptance report](../../../docs/qa/pilot-security-acceptance.md) records the PostgreSQL HTTP matrix, password policy, privacy controls, successful staging retention execution, and passive HTTPS checks. The local dependency audit and Gitleaks scan passed. CI now includes redacted source and release image scans. The exact integration candidate's CI scan, staging log scrubbing, and verified retention failure notification are pending.
