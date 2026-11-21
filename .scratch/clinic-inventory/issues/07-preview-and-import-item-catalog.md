# 07: Preview and import the item catalog

**What to build:** Let authorized users download an item template, understand every CSV problem before writing, and atomically import an explicitly selected valid set.

**Blocked by:** 04: Build the clinic item catalog.

**Status:** resolved

- [x] ADMIN and MANAGER can download the documented item CSV template and upload only CSV content within the size limit.
- [x] Preview reports valid rows and field-specific row errors without changing the database.
- [x] Commit remains disabled until errors are resolved or the user explicitly excludes invalid rows.
- [x] The selected valid set commits atomically, and any write failure leaves zero imported rows.
- [x] Temporary uploads expire within 24 hours and import actions are audited.
- [x] AC-IMP-01 through AC-IMP-02 pass.


## Answer

Administrators and managers can download an item CSV template, preview valid
rows and field-level errors, and explicitly exclude invalid rows before
committing. Commit rechecks active storage locations and atomically writes
the selected items and one audit entry. The original upload is discarded
after parsing, and owner-scoped previews expire within 24 hours.

PostgreSQL-backed HTTP tests cover permissions, upload limits, 50 valid and
two invalid rows, rollback after a mid-import conflict, and auditing.
Chromium covers the upload, preview, exclusion, and confirmation workflow.
