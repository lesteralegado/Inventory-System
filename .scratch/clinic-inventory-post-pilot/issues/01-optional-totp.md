# 01: Add optional TOTP for administrators and managers

**What to build:** Let ADMIN and MANAGER users enroll, verify, and use optional TOTP authentication with protected secret handling and recovery guidance.

**Blocked by:** Pilot ticket 03: Manage user and privacy lifecycles.

**Status:** ready-for-agent

- [ ] Eligible users can enroll and verify a TOTP device before it becomes active.
- [ ] TOTP secrets are encrypted at rest and never logged or returned after enrollment.
- [ ] Login and administrative recovery behavior is documented and tested.

