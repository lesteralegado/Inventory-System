# 13: Scan items with camera and USB devices

**What to build:** Let mobile and desktop staff locate and select items with their available scanner while preserving explicit transaction confirmation.

**Blocked by:** 04: Build the clinic item catalog; 09: Issue stock safely with FEFO.

**Status:** ready-for-agent

- [ ] Exact SKU and barcode lookup selects or opens the matching item and gives a clear not-found response.
- [ ] USB scanner input ending in Enter works in global search and every implemented item picker.
- [ ] The mobile camera scanner supports the required barcode/QR formats, cancellation, and actionable permission errors.
- [ ] Scanner results never submit a stock-changing operation without quantity review and user confirmation.
- [ ] AC-PWA-04 through AC-PWA-05 pass.

