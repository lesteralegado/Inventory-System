# 15: Harden the operational system

**What to build:** Prove that the completed pilot workflows resist the documented security and privacy threats and do not leak credentials or sensitive identifiers.

**Blocked by:** 03: Manage user and privacy lifecycles; 08: Load opening stock for clinic onboarding; 09: Issue stock safely with FEFO; 10: Adjust, dispose, and approve stock; 11: Inspect and reverse transactions; 12: Run reports and CSV exports; 13: Scan items with camera and USB devices; 14: Make the application installable and offline-safe.

**Status:** claimed

- [ ] Automated enumeration proves every endpoint except login and health requires authentication and the documented role.
- [ ] Secure headers, CSP, parameterized database access, strict validation, upload constraints, and request IDs match the security specification.
- [ ] Tests prove ledger/audit append-only protection and ensure passwords, tokens, sessions, and TOTP secrets never enter logs or responses.
- [ ] Dependency audit and the documented automated security scan have no unresolved high or critical findings.
- [ ] Access, authentication, approval, stock, export, and administrative events provide sufficient investigation history.
- [ ] AC-SEC-01 through AC-SEC-03 and the complete security checklist pass.

## Implementation progress

- Express now applies Helmet, same-origin script and connection policies, and HSTS for HTTPS deployments. Requests receive a server-generated ID. Health and unexpected request failures log fixed event names with that ID.
- The PostgreSQL-backed HTTP suite enumerates current protected routes and exercises CSRF rejection, role permissions, session behavior, and database append-only rules. A Chromium smoke check loaded the built web app through Express and activated the service worker under CSP.
- Dependabot is configured alongside the existing CI dependency audit.
- Remaining checks include the release security scan, comprehensive credential and session leak checks in CI, and the full role, validation, and audit-event review.
- Ticket 14's iOS installation passed on staging. Its Android Chrome installation check remains open.

