# Clinic Inventory System: Specification Pack

This folder contains the full specification for a clinic inventory web app that is installable as a Progressive Web App (PWA). It is written so that AI coding agents can implement it directly.

## Reading order

| File | Purpose |
|------|---------|
| `AGENTS.md` | Rules and conventions every coding agent must follow. Read first. |
| `01-product-spec.md` | What the product is, who uses it, scope, and glossary |
| `02-functional-requirements.md` | Numbered requirements (FR-xxx) for every feature |
| `03-data-model.md` | Database tables, constraints, and stock rules |
| `04-api-spec.md` | REST endpoints, payloads, and error format |
| `05-architecture.md` | Tech stack, folder structure, auth, and environment variables |
| `06-ui-spec.md` | Screens, components, flows, and PWA behavior |
| `07-security-compliance.md` | Security controls and Philippine data privacy requirements |
| `08-testing-acceptance.md` | Test strategy and acceptance criteria (AC-xxx) |
| `09-deployment.md` | Hosting, CI/CD, backups, and release checklist |
| `10-build-plan.md` | Ordered milestones and tasks for agents to execute |

## How to use with agents

1. Give the agent `AGENTS.md` and the spec file for the task at hand.
2. Work through `10-build-plan.md` one task at a time. Each task references the requirement IDs it covers.
3. Each task is done only when its linked acceptance criteria in `08-testing-acceptance.md` pass.
4. If a spec is ambiguous, the agent should record the question in `QUESTIONS.md` and choose the simplest option, rather than guess silently.

## Assumptions

- Target users are clinic staff on desktops, tablets, and phones, with a browser.
- One clinic, one database. Multi-branch support is out of scope for v1.
- The stack is TypeScript end to end. Change `05-architecture.md` if the team prefers another stack, and the other files still apply.
