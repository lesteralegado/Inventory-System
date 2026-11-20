# Issue tracker: Local Markdown

Implementation tickets live as Markdown files in `.scratch/`. The authoritative
project specifications remain in `specs/clinic-inventory-specs/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- A local feature spec, when needed, is `.scratch/<feature-slug>/spec.md`
- A local spec may point to the authoritative files under
  `specs/clinic-inventory-specs/` instead of duplicating them
- Implementation tickets are separate files at
  `.scratch/<feature-slug>/issues/<NN>-<slug>.md`
- Tickets are numbered from `01` in dependency order
- Triage state is stored in a `Status:` line near the top of each ticket
- Comments are appended under a `## Comments` heading

## Publish to the issue tracker

Create a file under `.scratch/<feature-slug>/`, creating the directory when
needed.

## Fetch a ticket

Read the referenced file. The user normally provides its path or ticket number.

## Wayfinding operations

- Map: `.scratch/<effort>/map.md`
- Child ticket: `.scratch/<effort>/issues/<NN>-<slug>.md`
- Type: a `Type:` line containing `research`, `prototype`, `grilling`, or `task`
- Blocking: a `Blocked by:` line listing ticket numbers
- Frontier: open, unblocked, and unclaimed tickets, ordered by number
- Claim: set `Status: claimed` before starting work
- Resolve: append the result under `## Answer`, set `Status: resolved`, and add
  a context pointer to the map's `Decisions so far` section
