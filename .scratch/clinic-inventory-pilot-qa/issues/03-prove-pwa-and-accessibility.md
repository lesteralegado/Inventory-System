# 03: Prove physical PWA installation and accessibility

**What to build:** QA-10 and QA-12. Complete AC-PWA-01 through AC-PWA-03 with physical and automated evidence.

**Blocked by:** 01; pilot 14

**Status:** claimed

- [ ] Record Android Chrome installation with device, version and installed name/icon. Link the existing iOS result.
- [x] Verify snapshot expiry and invalidation, no offline writes, and current stock after reconnect.
- [ ] Record authenticated workspace checks at 360, 768 and 1440 px, keyboard and screen reader flows, labels, contrast and touch targets, and receipt/report print output.

Evidence: [Pilot QA audit](../../../docs/qa/QA-REPORT-2026-11-25.md).

## Progress

The [PWA acceptance report](../../../docs/qa/pilot-pwa-acceptance.md) records the 7 passing Chromium production-preview tests and 13 passing regular browser tests. Coverage includes snapshot expiry, cross-tab sign-out, disabled offline writes, reconnect, 33 viewport and screen combinations, measured navigation targets, keyboard focus, and generated receipt and report PDFs. Existing Android and iOS installation confirmations are linked. Android device and Chrome versions, launcher name and icon, and a real screen-reader trial still need to be recorded.
