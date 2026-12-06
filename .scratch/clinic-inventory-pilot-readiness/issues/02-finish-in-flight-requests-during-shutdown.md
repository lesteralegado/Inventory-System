# 02: Finish in-flight requests during shutdown

**What to build:** Deploying a new API version gives a request already in progress time to finish safely and releases the retiring instance’s database connections.

**Type:** task

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] On termination, cease accepting new work, drain in-flight requests and close PostgreSQL connections within the deployment timeout.
- [x] Exercise the production entry point with a real PostgreSQL-backed request and verify the HTTP result, ledger consistency, connection closure and time-bounded exit.
- [x] Keep database access, session rules and startup through the existing entry point unchanged.

See the [pilot readiness specification](../spec.md).

## Answer

The production API stops admitting requests on termination, drains the HTTP listener, and closes its PostgreSQL pool with a 25-second application deadline. The Linux container regression reproduced a lost Receipt response before the fix. With the fix, the blocked Receipt returned HTTP 201, a new connection was refused, the process exited successfully, and the database showed zero runtime connections. On restart, retrying the confirmation returned the original Receipt and stock increased exactly once.

Confirm the effective Render termination timeout during [the staging deployment rehearsal](06-rehearse-a-staging-deploy-and-rollback.md).
