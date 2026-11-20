# Open Questions

## 2026-11-20: Login CSRF bootstrap

- Spec reference: API conventions and architecture authentication flow.
- Question: How does the first login send a token issued only after login?
- Option chosen (temporary): Login accepts JSON before a session exists and rejects a browser Origin that differs from APP_URL. Subsequent authenticated writes require the session-bound CSRF cookie and header.
- Owner to confirm: Project maintainer.

## 2026-11-20: Catalog deletion and scanner identity conflicts

- Spec reference: API sections 4 and 6, UI sections 3.13 and 4.
- Question: How should the UI handle category deletion, and what happens when a scanner code matches separate items by SKU and barcode?
- Option chosen (temporary): Managers and administrators can delete an unused category after confirming. Suppliers, locations, and items use deactivation. Lookup returns a conflict when two active items match the same code and asks staff to find the item by name.
- Owner to confirm: Project maintainer.

Agents log unresolved ambiguities here. Format:

## YYYY-MM-DD: short title
- Spec reference:
- Question:
- Option chosen (temporary):
- Owner to confirm:
