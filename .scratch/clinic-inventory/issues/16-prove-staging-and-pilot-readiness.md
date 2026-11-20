# 16: Prove staging and pilot readiness

**What to build:** Turn the verified application into an operational pilot candidate with repeatable deployment, performance evidence, recovery evidence, monitoring, and clinic acceptance.

**Blocked by:** 12: Run reports and CSV exports; 14: Make the application installable and offline-safe; 15: Harden the operational system.

**Status:** ready-for-agent

- [ ] One non-root production container serves the API and built web app, runs migrations safely, and exposes the health check.
- [ ] The provider-neutral deployment contract and environment requirements are exercised in staging with the selected provider documented.
- [ ] The specified large dataset meets API and core-workflow performance targets.
- [ ] Monitoring, error reporting with personal-data scrubbing, backup retention, and a successful staged restore drill are documented with evidence.
- [ ] Every must-have acceptance criterion passes and there are no open high/critical security findings.
- [ ] The clinic records sign-off for receiving, issuing, and reviewing alerts before pilot release completion.

