# 12: Run reports and CSV exports

**What to build:** Let authorized clinic users answer operational and audit questions through accurate reports and Excel-compatible exports.

**Blocked by:** 06: Show stock, alerts, and the operational dashboard; 10: Adjust, dispose, and approve stock; 11: Inspect and reverse transactions.

**Status:** resolved

- [x] Valuation as of a selected date is derived from costed immutable transactions and moving weighted-average rules.
- [x] Usage, expiry, and adjustment/disposal reports implement their documented filters and groupings.
- [x] Items, current stock, transactions, and report results export as UTF-8 CSV with BOM and respect role permissions.
- [x] Report tables remain the source of truth and all exports create appropriate audit entries.
- [x] AC-REP-01 and AC-REP-02 pass. AC-IMP-03 UTF-8 BOM and Filipino text verified in exported bytes.


## Answer

Delivered valuation, usage, expiry, and adjustment reports, printable results, and audited, permission-checked CSV downloads. Reorder suggestions are tracked in post-pilot ticket 05.
