# 01: Establish the runnable project baseline

**What to build:** Establish a clean, reproducible base from which the clinic inventory application can be developed: local Git `main`, the pnpm workspace, supported runtime and framework versions, local services, automated quality commands, a minimal application shell, and a public health check.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] The repository has a baseline commit on `main` containing the approved specifications, glossary, ADRs, agent configuration, and empty application scaffold.
- [ ] The strict TypeScript pnpm workspace contains web, API, and shared packages using Node 26 LTS, React 19.3, and Express 5.
- [ ] PostgreSQL 15+ and Mailpit run locally, with every required variable documented in `.env.example` and no committed secrets.
- [ ] Frozen-lockfile install, lint, type-check, test, and build commands pass locally and are represented in CI.
- [ ] The application shell loads and the public health endpoint reports application and database health without sensitive details.

