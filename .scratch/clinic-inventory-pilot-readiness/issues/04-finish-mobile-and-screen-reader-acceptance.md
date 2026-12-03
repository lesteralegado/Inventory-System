# 04: Finish mobile and screen-reader acceptance

**What to build:** Clinic staff can identify the installed app on Android and use the core workflows with assistive technology.

**Type:** task

**Blocked by:** None (can start immediately)

**Status:** ready-for-human

- [ ] Record the tested Android model, OS, Chrome version, installed launcher name and icon, and link existing iOS evidence.
- [ ] Observe sign-in, receiving, issuing and alerts with a real screen reader and fix any blockers found.
- [x] Recheck keyboard, widths, status announcements and offline behavior through existing browser coverage.

See the [pilot readiness specification](../spec.md).

## Comments

On 2026-12-03, 16 Chromium workflow tests and 14 production-preview tests passed. Sign-in preserves focus while submitting and moves it to the workspace on success. Receive and Issue return focus to their review controls when editing resumes and move focus to the saved result after confirmation. Alerts expose a filtered result count through a status region. The report links existing iOS evidence and lists the remaining Android launcher details and spoken screen-reader checks for the release candidate. [Pilot PWA and accessibility acceptance](../../../docs/qa/pilot-pwa-acceptance.md#pilot-readiness-recheck)
