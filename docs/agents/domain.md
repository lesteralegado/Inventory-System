# Domain Docs

This repository uses a single domain context.

## Read before exploring or implementing

- `specs/clinic-inventory-specs/AGENTS.md`
- Relevant files under `specs/clinic-inventory-specs/`
- Root `GLOSSARY.md`, when present
- Relevant ADRs under `docs/adr/`, when present

Missing glossary or ADR files are not errors. Continue silently;
`domain-modeling` creates them when terminology or decisions need to be
recorded.

## Layout

- `GLOSSARY.md`: shared domain vocabulary
- `docs/adr/`: system-wide architectural decisions
- `specs/clinic-inventory-specs/`: authoritative product and implementation
  specifications

Use glossary terms consistently in tickets, code, tests, and documentation.
If work conflicts with an ADR, identify the conflict explicitly instead of
silently overriding it.
