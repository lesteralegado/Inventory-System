# 15: Harden the operational system

**What to build:** Prove that the completed pilot workflows resist the documented security and privacy threats and do not leak credentials or sensitive identifiers.

**Blocked by:** 03: Manage user and privacy lifecycles; 08: Load opening stock for clinic onboarding; 09: Issue stock safely with FEFO; 10: Adjust, dispose, and approve stock; 11: Inspect and reverse transactions; 12: Run reports and CSV exports; 13: Scan items with camera and USB devices; 14: Make the application installable and offline-safe.

**Status:** ready-for-agent

- [ ] Automated enumeration proves every endpoint except login and health requires authentication and the documented role.
- [ ] Secure headers, CSP, parameterized database access, strict validation, upload constraints, and request IDs match the security specification.
- [ ] Tests prove ledger/audit append-only protection and ensure passwords, tokens, sessions, and TOTP secrets never enter logs or responses.
- [ ] Dependency audit and the documented automated security scan have no unresolved high or critical findings.
- [ ] Access, authentication, approval, stock, export, and administrative events provide sufficient investigation history.
- [ ] AC-SEC-01 through AC-SEC-03 and the complete security checklist pass.

