# Open Questions

## 2026-11-20: Login CSRF bootstrap

- Spec reference: API conventions and architecture authentication flow.
- Question: How does the first login send a token issued only after login?
- Option chosen (temporary): Login accepts JSON before a session exists and rejects a browser Origin that differs from APP_URL. Subsequent authenticated writes require the session-bound CSRF cookie and header.
- Owner to confirm: Project maintainer.

Agents log unresolved ambiguities here. Format:

## YYYY-MM-DD: short title
- Spec reference:
- Question:
- Option chosen (temporary):
- Owner to confirm:
