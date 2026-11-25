# Pilot PWA and accessibility acceptance

**Date:** 2026-11-25 (Asia/Manila). Browser checks used Playwright Chromium on Windows with Node 24.18.0 and synthetic API responses. The offline suite used a Vite production build and its real service worker.

## AC-PWA-01 installation

- Chromium reported zero installability errors. The manifest declared **Clinic Inventory** in standalone mode, the declared icons were reachable, and the service worker took control. [Production browser check](../../apps/web/e2e/offline.pw.ts)
- The maintainer recorded successful physical Android installation on 2026-11-25 and prior iOS home-screen installation on the Render staging deployment. The recorded Android result has no device model, Android version, Chrome version, or installed launcher name and icon observation. That device evidence remains open for QA-10. [Pilot Ticket 14](../../.scratch/clinic-inventory/issues/14-make-installable-offline-safe-pwa.md#implementation-and-verification)

## AC-PWA-02 offline behavior

| Scenario | Browser result |
| --- | --- |
| Reload offline after a warm session | The installed shell showed the cached stock, a last-updated timestamp and stale-data warning, and an offline status message. Receive, Issue, Adjust, Dispose, and Approve were disabled. |
| Snapshot age | Stock stayed visible at 29 minutes 59.999 seconds. It disappeared at 30 minutes, and an offline reload showed the instruction to reconnect for current stock. |
| Sign out in another tab | The tabs shared a browser session. One tab lost its API connection and showed cached stock. Signing out in the connected tab cleared stock in the offline tab, including after another offline reload. |
| Reconnect | The stock display updated from 8 to 12 boxes and removed the offline message without a manual refresh. |

[Production browser checks](../../apps/web/e2e/offline.pw.ts)

## AC-PWA-03 responsive layout and accessibility

The authenticated admin fixture covered Dashboard, Stock, Receive, Issue, Alerts, Transactions, Reports, Catalog, Approvals, Import items, and Clinic settings at 360, 768, and 1440 CSS px. Each view fit the viewport without page-wide horizontal scrolling. The eleven navigation buttons each met the 44 × 44 CSS px minimum at all three widths. Axe reported no violations for the WCAG 2.0, 2.1, and 2.2 A/AA tags used by the suite, including applicable automated name, contrast, and target-size checks. [Responsive and axe checks](../../apps/web/e2e/offline.pw.ts)

At 360 px, keyboard input focused and activated the skip link, moved through the inventory search controls, and opened the camera scanner. Chromium's accessibility tree exposed the dialog title, Cancel button and camera permission alert. Escape dismissed the modal and returned focus to the scanner button. [Keyboard and accessibility tree check](../../apps/web/e2e/offline.pw.ts)

Chromium generated A4 PDFs for a saved receipt and a valuation report. Print-media assertions verified that the receipt retained the item and batch and that the report retained both results tables. Workspace navigation and print controls were hidden. [Receipt check](../../apps/web/e2e/navigation.pw.ts), [Valuation report check](../../apps/web/e2e/reports.pw.ts)

Manual assistive-technology evidence remains open for QA-12. This run used Chromium's accessibility tree and keyboard events. Spoken order and announcements in an actual screen reader still need observation. The axe results cover the rendered fixture states at the tested widths.

## Reproduce

```powershell
pnpm --filter @clinic-inventory/web exec playwright test --config playwright.offline.config.ts
pnpm --filter @clinic-inventory/web exec playwright test navigation.pw.ts reports.pw.ts
```

Chromium writes the PDF artifacts under the relevant Playwright test result directories.
