# 03: Explain sign-in failures caused by a URL mismatch

**What to build:** Tell a user who opens the wrong application address how to recover when the server rejects the browser's origin.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] A mismatched origin still returns HTTP 403 with a machine-readable reason and without creating a session.
- [x] The sign-in form explains the address problem, keeps the email editable, and preserves credential, lockout, rate-limit, and service feedback.
- [x] PostgreSQL-backed HTTP and Chromium verify the response and the UI. The API contract documents the new reason.

## Answer

Implemented in `7d4315e`. HTTP tests verified that the mismatched origin returns 403 with `ORIGIN_MISMATCH` and creates no session. Chromium verified the address guidance, editable email, and existing credential, lockout, rate-limit, and service feedback.
