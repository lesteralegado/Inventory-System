# 03: Explain sign-in failures caused by a URL mismatch

**What to build:** Tell a user who opens the wrong application address how to recover when the server rejects the browser's origin.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] A mismatched origin still returns HTTP 403 with a machine-readable reason and without creating a session.
- [ ] The sign-in form explains the address problem, keeps the email editable, and preserves credential, lockout, rate-limit, and service feedback.
- [ ] PostgreSQL-backed HTTP and Chromium verify the response and the UI. The API contract documents the new reason.
