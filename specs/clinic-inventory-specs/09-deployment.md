# 09. Deployment and Operations

## 1. Environments

| Environment | Purpose | Hosting |
|-------------|---------|---------|
| local | Development | Docker Compose: Postgres, Mailpit (SMTP testing) |
| staging | Testing and training | Same setup as production, separate database |
| production | Clinic use | Managed Postgres and app container |

## 2. Recommended hosting (one option)

The application remains provider-neutral during implementation. Its deployment
contract is one production container plus managed PostgreSQL. Select the actual
provider before beginning the production deployment ticket.

- **Database:** Supabase, Neon, or Render Postgres. Choose a region close to the Philippines (for example, Singapore).
- **API and web:** Render, Railway, or Fly.io running one container that serves the API and the built frontend static files. A single service keeps deployment simple for a small clinic.
- **Domain:** a subdomain of the clinic's domain (for example, `inventory.clinic.example.ph`). HTTPS via the host's managed certificate.

Alternative: any VPS (for example, a DigitalOcean or Hostinger VPS) running Docker and Caddy as a reverse proxy with automatic HTTPS.

## 3. Container

- Multi-stage `Dockerfile`:
  1. Install dependencies with pnpm.
  2. Build `packages/shared`, `apps/web` (static), and `apps/api` (TypeScript to JavaScript).
  3. Runtime image: Node 20 alpine, copy built files, run as a non-root user, expose `PORT`.
- Express serves `apps/web/dist` for all non-API routes, with a fallback to `index.html` for SPA routing.
- Health check: `GET /api/v1/health`.
- The container runs `prisma migrate deploy` on startup, before the server starts listening. If the migration fails, the container exits.
- Schema migrations require a database login with role-management authority. The API login must have membership in the `inventory_app` role, which is limited to reading and appending ledger and audit rows.

## 4. CI/CD (GitHub Actions)

On every pull request:
1. Install dependencies (pnpm, with cache).
2. Lint and type-check (`pnpm -r lint`, `pnpm -r typecheck`).
3. Unit and integration tests against a Postgres service container.
4. Build.
5. Dependency audit (`pnpm audit --prod --audit-level=high`).

On merge to `main`:
1. All of the above.
2. Build and push the container image tagged with the commit SHA.
3. Deploy to staging automatically.
4. Run end-to-end tests against staging.
5. Production deploy is a manual approval step.

## 5. Release checklist

- [ ] All tests green on the release commit.
- [ ] Database migration reviewed; backup taken immediately before deploy.
- [ ] Environment variables set in production (see `05-architecture.md`).
- [ ] `BOOTSTRAP_ADMIN_PASSWORD` changed after first login.
- [ ] SMTP tested with a test digest.
- [ ] Smoke test: log in, receive 1 item, issue 1 item, check dashboard, check transaction history.
- [ ] Rollback plan noted: previous image tag and whether the migration is reversible (new migrations should be forward-only and additive where possible).

## 6. Backups and restore

- Automated daily backup by the database provider, or `pg_dump` via cron to encrypted object storage if self-hosted.
- Retention: 30 days.
- Restore drill: quarterly, into staging, followed by an automated check that stock totals in `v_item_stock` match the totals recorded in the backup manifest.

## 7. Monitoring

- Uptime check on `/api/v1/health` every minute, with alert to the admin email.
- Error tracking (Sentry or equivalent) for API and frontend, with personal data scrubbed.
- Daily digest email is also a health signal: if it does not arrive, the scheduler is down.
- Log retention: 90 days.
- Keep PostgreSQL `login_history` for two years. Before pilot use, schedule a daily job under the database owner to run `DELETE FROM login_history WHERE occurred_at < CURRENT_TIMESTAMP - INTERVAL '2 years';`. Verify the job on staging and confirm the API role has insert-only access. The `accepted` outcome means credentials were verified. The operational `login_succeeded` event confirms the session was saved.

## 8. Operations runbook (summary)

| Situation | Action |
|-----------|--------|
| Users cannot log in | Check `/health`, then check failed login lockouts in `users` table |
| Stock figures look wrong | Compare `transactions` sum with `v_batch_stock`; never edit stock directly |
| Wrong transaction posted | Use the reversal endpoint with a reason; do not edit the database |
| Forgotten admin password | Run the admin reset script on the server, which requires shell access |
| Database full or slow | Check index usage and transaction table growth; archive transactions older than 7 years only with approval |

## 9. Go-live plan

1. Week 1: install staging, train one admin and one staff user, import item catalog.
2. Week 2: opening stock count, import opening balances, run parallel with paper records.
3. Week 3: go live for receiving and issuing; paper records kept as backup.
4. Week 4: review discrepancies, tune near-expiry window and approval threshold, retire paper records for stock movements.
