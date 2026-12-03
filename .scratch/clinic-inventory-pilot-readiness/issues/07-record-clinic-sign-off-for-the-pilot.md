# 07: Record clinic sign-off for the pilot

**What to build:** The clinic can approve a specific release candidate using the tested workflows and recorded release evidence.

**Type:** task

**Blocked by:** 01, 03, 04, 05, 06

**Status:** ready-for-human

- [ ] Link the candidate commit and deployed version to verified CI, must-have acceptance, operational evidence and security disposition.
- [ ] Record the clinic reviewer’s role, date, candidate and result for receiving, issuing and reviewing alerts.
- [ ] Keep the pilot approval pending while any must-have check, high or critical finding, restore evidence or clinic sign-off remains open.

See the [pilot readiness specification](../spec.md).

## Comments

Clinic sign-off is pending. Record the candidate, security disposition, links to verified prerequisites, and the clinic reviewer’s workflow results in the release record once the acceptance checks are complete. [Release record](../../../docs/pilot-release.md#record-operational-acceptance)
