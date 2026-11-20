# Agent Instructions

You are implementing the Clinic Inventory System described in this specification pack.

## Ground rules

1. Follow the specs. Do not add features that are not in `02-functional-requirements.md`.
2. Requirement IDs (FR-xxx), API paths, and table names are fixed. Use them exactly.
3. If something is ambiguous or contradictory, add an entry to `QUESTIONS.md` with the date, the spec reference, and the option you chose. Then continue.
4. Never store stock quantities as editable fields. Stock on hand is always computed from the `transactions` table.
5. Never hard-delete rows in `items`, `batches`, `suppliers`, `transactions`, or `audit_log`. Use `active = false` or the defined reversal process.
6. Never commit secrets. Read configuration from environment variables listed in `05-architecture.md`.
7. Never log passwords, tokens, or full patient identifiers.

## Code conventions

- Language: TypeScript, `strict: true`. No `any` unless justified in a comment.
- Validate all request bodies with Zod schemas at the API boundary.
- Database access only through the repository/service layer, never from route handlers.
- All stock-changing operations run inside a database transaction and lock the affected batch row (`SELECT ... FOR UPDATE`).
- Errors use the format in `04-api-spec.md`. Do not return stack traces to clients.
- Dates are stored as UTC timestamps. Expiry dates are stored as `DATE`, and displayed in `Asia/Manila` time.
- Currency is PHP. Store money as integer centavos (`bigint`), never floats.

## Definition of done (per task)

- Code compiles with no TypeScript errors and no lint errors.
- Unit tests for the touched service logic pass.
- Acceptance criteria referenced by the task pass (see `08-testing-acceptance.md`).
- New endpoints are documented in `04-api-spec.md` if they differ from the spec.
- No secrets in the diff.

## Commit and branch rules

- One task = one branch = one pull request.
- Commit message format: `FR-xxx: short description` or `chore: ...`.
