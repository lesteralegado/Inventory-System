# 02: Finish in-flight requests during shutdown

**What to build:** Deploying a new API version gives a request already in progress time to finish safely and releases the retiring instance’s database connections.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] On termination, cease accepting new work, drain in-flight requests and close PostgreSQL connections within the deployment timeout.
- [ ] Exercise the production entry point with a real PostgreSQL-backed request and verify the HTTP result, ledger consistency, connection closure and time-bounded exit.
- [ ] Keep database access, session rules and startup through the existing entry point unchanged.

See the [pilot readiness specification](../spec.md).
