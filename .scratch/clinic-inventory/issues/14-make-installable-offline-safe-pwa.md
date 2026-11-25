# 14: Make the application installable and offline-safe

**What to build:** Make the clinic interface installable and usable on phones, tablets, and desktops during connectivity loss without permitting unsafe offline writes.

**Blocked by:** 06: Show stock, alerts, and the operational dashboard; 09: Issue stock safely with FEFO; 10: Adjust, dispose, and approve stock.

**Status:** resolved

- [x] The application has valid install metadata and icons and installs through supported Android and iOS browser flows.
- [x] After first load, the shell and cached read views open offline with a visible last-updated warning.
- [x] Receive, issue, adjust, dispose, and approval actions are disabled offline and refresh automatically after reconnect.
- [x] Main screens work at 360 px without page-level horizontal scrolling and tables adopt an accessible small-screen form.
- [x] Keyboard, focus, labels, status semantics, target sizes, contrast, and axe checks satisfy the UI specification.
- [x] AC-PWA-01 through AC-PWA-03 pass.


## Implementation and verification

Chromium passed production installability checks, offline shell reload, stock snapshot and disabled writes, fresh stock on reconnect, and 360 px and axe checks on the offline view and 11 main screens with seeded browser fixtures. The maintainer confirmed iOS home-screen installation on the Render staging deployment. On 2026-11-25, the maintainer confirmed the Android check worked in response to the physical installation acceptance item. This completes the device evidence for AC-PWA-01 alongside the reported iOS result and the Chromium manifest and icon checks. The offline snapshot is limited to the first stock page and a 30-minute tab session window.
