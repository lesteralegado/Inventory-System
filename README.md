# Clinic Inventory

Install Node.js 26, pnpm 11.25.0, and Docker Compose. Copy `.env.example` to `.env`, then run:

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm dev
```

Open http://localhost:5173 for the app shell, http://127.0.0.1:3000/api/v1/health for the database health check, and http://127.0.0.1:8025 for Mailpit.

Run `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, and `pnpm build` to verify changes. The [specification pack](specs/clinic-inventory-specs/) defines the pilot requirements.
