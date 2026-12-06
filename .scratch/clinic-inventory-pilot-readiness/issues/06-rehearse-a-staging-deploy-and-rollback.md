# 06: Rehearse a staging deploy and rollback

**What to build:** The release operator can deploy and roll back a versioned build without compromising the staging inventory.

**Type:** task

**Blocked by:** 02: Finish in-flight requests during shutdown

**Status:** ready-for-human

- [ ] Record the candidate commit, reviewed migrations, backup, runtime role, health check and compatible rollback target. Apply required migrations before starting the candidate.
- [ ] Use synthetic data on the test-only staging database to verify sign-in, receiving, issuing, alerts and transaction history.
- [ ] Verify a compatible rollback and recovery, then return staging to the candidate and record evidence of the deployed versions.

See the [pilot readiness specification](../spec.md).

## Comments

The local candidate, rollback and return passed passive and authenticated smoke on a single disposable PostgreSQL fixture after owner-applied migrations. Staging acceptance stays open pending the exact live SHA, provider preflight and the authenticated Render deployment and rollback rehearsal. [Deployment evidence](../../../docs/qa/pilot-deployment-acceptance.md)
