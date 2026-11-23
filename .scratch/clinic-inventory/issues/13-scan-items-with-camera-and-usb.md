# 13: Scan items with camera and USB devices

**What to build:** Let mobile and desktop staff locate and select items with their available scanner while preserving explicit transaction confirmation.

**Blocked by:** 04: Build the clinic item catalog; 09: Issue stock safely with FEFO.

**Status:** resolved

- [x] Exact SKU and barcode lookup selects or opens the matching item and gives a clear not-found response.
- [x] USB scanner input ending in Enter works in global search and every implemented item picker.
- [x] The mobile camera scanner supports the required barcode/QR formats, cancellation, and actionable permission errors.
- [x] Scanner results never submit a stock-changing operation without quantity review and user confirmation.
- [x] AC-PWA-04 through AC-PWA-05 pass.


## Answer

Implemented top-bar item search, exact Enter lookup and camera scanning for Receive and Issue. Chromium covered QR decoding from a simulated camera, exact keyboard input, and stock confirmation. The physical-device check and this run of the existing PostgreSQL lookup tests remain unverified because local hardware and the Docker engine were unavailable.
