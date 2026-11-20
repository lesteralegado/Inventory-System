# 02: Secure login and role-aware navigation

**What to build:** Let seeded clinic users sign in safely and see only the navigation and actions their role permits, while enforcing the same permissions at the API boundary.

**Blocked by:** 01: Establish the runnable project baseline.

**Status:** ready-for-agent

- [ ] Valid users can log in and out through secure server-side sessions with a 30-minute idle and 8-hour absolute lifetime.
- [ ] Five failed passwords lock the account for 15 minutes, inactive users cannot log in, and login responses do not disclose whether an email exists.
- [ ] Session regeneration, secure cookie behavior, CSRF protection, and login/API rate limits match the specifications.
- [ ] The ADMIN, MANAGER, STAFF, and VIEWER permission matrix is a shared source of truth enforced by both server and interface.
- [ ] AC-AUTH-01 through AC-AUTH-03 and AC-SEC-01 through AC-SEC-02 pass.

