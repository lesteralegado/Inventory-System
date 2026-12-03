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

## Pilot readiness recheck

On 2026-12-03 (Asia/Manila), 16 workflow tests and 14 production-preview tests passed on Windows with Node 26.13.1, Playwright 1.65.1, Chromium 159.0.8154.6, and synthetic API responses. The receipt and valuation report print tests generated A4 PDFs again. [Sign-in, alerts, and receipt checks](../../apps/web/e2e/navigation.pw.ts), [Issue checks](../../apps/web/e2e/issue.pw.ts), [Receipt recovery checks](../../apps/web/e2e/receipt-draft.pw.ts), [Valuation report check](../../apps/web/e2e/reports.pw.ts)

| Workflow | Browser evidence |
| --- | --- |
| Sign-in | Tab reached Email, Password, Show password, and Sign in in order. The pending status was exposed while focus stayed on the submit button. Service errors exposed an alert, Retry sign-in retained focus, and successful sign-in moved focus into the inventory workspace. |
| Receive | Review received focus, Back to editing returned it to Review receipt, and confirmation moved it to the saved receipt heading. |
| Issue | Review received focus, Back to issue returned it to Review issue, and confirmation moved it to the named result exposing the issued quantity and unit. |
| Alerts | Filtering exposed a result count in a status region. Opening a near-expiry alert moved focus to the selected batch with its stock and expiry. Closing item details returned focus to the alert button. |

Production preview exposed the offline notice as a status and removed it on reconnect. It verified no offline writes, the 30-minute snapshot boundary, cross-tab sign-out, and the confirmed-Issue snapshot regressions. Twelve authenticated views at 360, 768, and 1440 CSS px fit without page-wide horizontal scrolling or axe violations in the tested WCAG rules. The navigation targets met the 44 by 44 CSS px minimum, and the skip-link and scanner focus checks passed again. [Production browser checks](../../apps/web/e2e/offline.pw.ts)

The remaining manual checks apply to the pilot release candidate on staging with synthetic accounts and data. Record the candidate commit, run date, device or screen reader and browser versions, and the observed result for each check.

- **QA-10, Android Chrome.** Install from the staging URL on a physical phone and launch the installed app from the launcher. Record the manufacturer and model, Android version, full Chrome version, launcher label exactly as displayed, and the observed launcher icon. Include a launcher screenshot when available. Android installation was reported on 2026-11-25. The launcher details are still open. The same ticket records prior iOS Safari home-screen installation on Render staging. [Physical installation history](../../.scratch/clinic-inventory/issues/14-make-installable-offline-safe-pwa.md#implementation-and-verification)
- **QA-12, sign-in.** With a real screen reader, follow the labels in spoken order, submit an incorrect password, and record the error and retained focus. Sign in correctly and record what is spoken and where focus lands. Check the password-change and privacy notice steps if the test account requires them.
- **QA-12, receiving.** Select an item and enter a batch, quantity, and unit cost. Listen for a validation error, then read the corrected review including batch, quantity, and total. Go back to edit, confirm, and record the spoken receipt reference and resulting focus.
- **QA-12, issuing.** Enter a synthetic destination and select an item whose quantity spans two batches. Listen for the batch split and quantities in review, then confirm and record the spoken issued quantity, unit, and access to saved transactions.
- **QA-12, alerts.** Filter Low stock and Near expiry. Record the spoken result count, item name, severity, on-hand quantity, and batch and expiry for an expiring alert. Open and close the item to verify focus reaches the batch and returns to the alert.

Chromium verified focus, accessible names and status semantics. The spoken output and physical Android launcher details remain pending.

## Reproduce

```powershell
pnpm --filter @clinic-inventory/shared build
pnpm --filter @clinic-inventory/web exec playwright test --config playwright.offline.config.ts --workers=1 --output test-results/pilot-offline
pnpm --filter @clinic-inventory/web exec playwright test navigation.pw.ts issue.pw.ts reports.pw.ts receipt-draft.pw.ts --workers=1 --output test-results/pilot-workflows
```

Chromium writes the PDF artifacts under the relevant Playwright test result directories.
