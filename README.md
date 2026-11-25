# Clinic Inventory

Install Node.js 26, pnpm 11.25.0, and Docker Compose. Copy `.env.example` to `.env`, then run:

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm --filter @clinic-inventory/api migrate
pnpm --filter @clinic-inventory/api seed
pnpm dev
```

Open http://localhost:5173 for the app shell, http://127.0.0.1:3000/api/v1/health for the database health check, and http://127.0.0.1:8025 for Mailpit.

Before seeding, set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (at least 12 characters), `SESSION_SECRET` (at least 64 characters), `DPO_NAME`, and `DPO_EMAIL` in `.env`. Run the migration and seed commands when upgrading an existing development database. For the authentication integration suite, set `TEST_DATABASE_URL` to a local test database with permission to create temporary schemas and install the `citext` extension.

Run `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, and `pnpm build` to verify changes. The [specification pack](specs/clinic-inventory-specs/) defines the pilot requirements.

The receiving migration creates the PostgreSQL `inventory_app` role. Run migrations with a login that can create roles and grant memberships. The API switches to `inventory_app` at connection time. If migrations use a separate login, grant `inventory_app` to the API database login.

## Patient information

Use clinic destinations and operational references in stock movements. For controlled stock, enter the authorized clinic staff member's name as the receiver. Keep patient names, identifiers, diagnoses and medical record details out of destinations, references, notes and uploaded files.
