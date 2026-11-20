# 07: Preview and import the item catalog

**What to build:** Let authorized users download an item template, understand every CSV problem before writing, and atomically import an explicitly selected valid set.

**Blocked by:** 04: Build the clinic item catalog.

**Status:** ready-for-agent

- [ ] ADMIN and MANAGER can download the documented item CSV template and upload only CSV content within the size limit.
- [ ] Preview reports valid rows and field-specific row errors without changing the database.
- [ ] Commit remains disabled until errors are resolved or the user explicitly excludes invalid rows.
- [ ] The selected valid set commits atomically, and any write failure leaves zero imported rows.
- [ ] Temporary uploads expire within 24 hours and import actions are audited.
- [ ] AC-IMP-01 through AC-IMP-02 pass.

