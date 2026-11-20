# 03: Manage user and privacy lifecycles

**What to build:** Give administrators safe control over clinic accounts and let each user correct their own profile and acknowledge the clinic privacy notice.

**Blocked by:** 02: Secure login and role-aware navigation.

**Status:** ready-for-agent

- [ ] ADMIN can create, edit, deactivate, and reset users without allowing self-registration or self-role changes.
- [ ] Temporary or reset passwords force a successful password change before other application use.
- [ ] Deactivation prevents login and invalidates an existing session within one protected request.
- [ ] Users can correct their own name and unique email, and the change creates an audit entry.
- [ ] First login shows a privacy notice containing the DPO identity seeded from required environment values.
- [ ] AC-AUTH-04 through AC-AUTH-06 pass.

