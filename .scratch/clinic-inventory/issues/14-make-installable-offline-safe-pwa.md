# 14: Make the application installable and offline-safe

**What to build:** Make the clinic interface installable and usable on phones, tablets, and desktops during connectivity loss without permitting unsafe offline writes.

**Blocked by:** 06: Show stock, alerts, and the operational dashboard; 09: Issue stock safely with FEFO; 10: Adjust, dispose, and approve stock.

**Status:** ready-for-agent

- [ ] The application has valid install metadata and icons and installs through supported Android and iOS browser flows.
- [ ] After first load, the shell and cached read views open offline with a visible last-updated warning.
- [ ] Receive, issue, adjust, dispose, and approval actions are disabled offline and refresh automatically after reconnect.
- [ ] Main screens work at 360 px without page-level horizontal scrolling and tables adopt an accessible small-screen form.
- [ ] Keyboard, focus, labels, status semantics, target sizes, contrast, and axe checks satisfy the UI specification.
- [ ] AC-PWA-01 through AC-PWA-03 pass.

