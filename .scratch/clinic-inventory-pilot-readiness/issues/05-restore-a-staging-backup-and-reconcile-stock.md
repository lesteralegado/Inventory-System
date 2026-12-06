# 05: Restore a staging backup and reconcile stock

**What to build:** The clinic can recover inventory from staging backups and establish that the restored on-hand quantities match the recovery point.

**Type:** task

**Blocked by:** None (can start immediately)

**Status:** ready-for-human

- [ ] Verify encrypted daily off-primary backups and 30-day retention, including approved additional coverage if applicable.
- [ ] Restore a backup into an isolated staging target, check health and authenticated sign-in, and compare per-item stock to the matching backup manifest.
- [ ] Record backup timestamp, recovery point, duration and exact reconciliation against the 24-hour recovery point and eight-hour restore targets.

See the [pilot readiness specification](../spec.md).

## Comments

A disposable local PostgreSQL restore matched every on-hand quantity to the manifest from the same snapshot. Health and authenticated sign-in passed. Staging backup policy and the isolated staging restore still need release evidence. [Restore evidence](../../../docs/qa/pilot-restore-acceptance.md)
