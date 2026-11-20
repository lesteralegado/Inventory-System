# 04: Build the clinic item catalog

**What to build:** Let authorized clinic staff manage the complete reference catalog needed for inventory work and let all permitted users find and inspect items safely.

**Blocked by:** 02: Secure login and role-aware navigation.

**Status:** resolved

- [ ] ADMIN and MANAGER can manage categories, storage locations, suppliers, and items within the specified role rules.
- [ ] SKU identity is trimmed and case-insensitive, barcode identity is trimmed and exact, and duplicate errors identify the relevant field.
- [ ] Item search covers partial name, generic name, SKU, and category matches; exact SKU/barcode lookup is available for scanners.
- [ ] Item edits and relevant reference-data changes create complete before/after audit entries.
- [ ] Deactivated items disappear from operational pickers but remain visible in reports and transaction history.
- [ ] AC-ITEM-01 through AC-ITEM-04 pass.

The catalog tests verify active-only lookup and listing, historical access to inactive item records, and complete edit audit snapshots. The receiving and issuing tickets connect these catalog rules to their operational pickers and the stock ledger.

