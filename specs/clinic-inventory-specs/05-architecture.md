# 05. Architecture and Technical Stack

## 1. Stack

| Layer | Choice | Reason |
|-------|--------|--------|
| Language | TypeScript (strict) | One language across frontend and backend |
| Frontend | React 19.3 + Vite | Maintained React release, fast builds, large ecosystem |
| Routing | React Router 6 | Standard SPA routing |
| Server state | TanStack Query | Caching, retries, and optimistic updates where safe |
| Forms | React Hook Form + Zod | Shared validation schemas with the backend |
| UI components | Tailwind CSS + shadcn/ui (Radix primitives) | Accessible components, easy theming |
| Tables | TanStack Table | Sorting, filtering, pagination |
| Charts | Recharts | Simple dashboard charts |
| PWA | vite-plugin-pwa (Workbox) | Manifest and service worker |
| Barcode | html5-qrcode | Camera scanning |
| Backend | Node.js 26 LTS + Express 5 | Maintained production runtime and a supported, well-understood HTTP framework |
| Validation | Zod | Shared schemas in `packages/shared` |
| ORM | Prisma | Typed queries and migrations |
| Database | PostgreSQL 15+ | Transactions, constraints, views |
| Sessions | express-session with PostgreSQL store (connect-pg-simple) | Server-side sessions, easy revocation |
| Password hashing | argon2 (node package) | Strong default |
| Email | Nodemailer with SMTP | Daily digest |
| PDF | Puppeteer or Playwright print-to-PDF of a print route | Simple print-quality PDFs |
| Logging | pino | Structured JSON logs |
| Tests | Vitest (unit), Supertest (API), Playwright (end-to-end) | Standard tooling |
| Monorepo | pnpm workspaces | Shares types between client and server |

Note: Prisma with transactions and `SELECT ... FOR UPDATE` requires raw queries through `prisma.$queryRaw` for the locking step. This is expected.

## 2. Repository structure

```
clinic-inventory/
├── apps/
│   ├── web/                      # React PWA
│   │   ├── public/
│   │   │   ├── icons/            # 192, 512, maskable icons
│   │   │   └── manifest.webmanifest
│   │   └── src/
│   │       ├── app/              # router, providers, layout
│   │       ├── features/         # one folder per module
│   │       │   ├── auth/
│   │       │   ├── items/
│   │       │   ├── receiving/
│   │       │   ├── issuing/
│   │       │   ├── adjustments/
│   │       │   ├── approvals/
│   │       │   ├── stock/
│   │       │   ├── transactions/
│   │       │   ├── reports/
│   │       │   ├── import-export/
│   │       │   ├── suppliers/
│   │       │   ├── users/
│   │       │   └── settings/
│   │       ├── components/       # shared UI
│   │       ├── lib/              # api client, formatters, date helpers
│   │       └── styles/
│   └── api/
│       ├── prisma/
│       │   ├── schema.prisma
│       │   ├── migrations/
│       │   └── seed.ts
│       └── src/
│           ├── server.ts         # app bootstrap
│           ├── config/           # env parsing
│           ├── middleware/       # auth, rbac, csrf, rate limit, error handler
│           ├── modules/         # one folder per domain module
│           │   ├── auth/
│           │   ├── items/
│           │   ├── batches/
│           │   ├── receipts/
│           │   ├── issues/
│           │   ├── returns/
│           │   ├── adjustments/
│           │   ├── approvals/
│           │   ├── stock/
│           │   ├── transactions/
│           │   ├── reports/
│           │   ├── imports/
│           │   ├── settings/
│           │   └── users/
│           │       # each module: routes.ts, service.ts, repository.ts, schemas.ts, *.test.ts
│           ├── jobs/             # daily digest scheduler
│           └── lib/              # db client, logger, errors, pagination
├── packages/
│   └── shared/                   # Zod schemas and TypeScript types used by web and api
├── docs/                         # this specification pack
├── docker-compose.yml            # local Postgres and Mailpit
├── .env.example
├── .github/workflows/ci.yml
└── package.json
```

## 3. Layering rules

- **Routes** parse input (Zod), check permission, call a service, and shape the response. No SQL.
- **Services** hold business rules (FEFO, approval thresholds, expiry checks). They call repositories inside a transaction when needed.
- **Repositories** hold all database access, including `FOR UPDATE` locks.
- The frontend never computes stock. It displays values from the API.

## 4. Authentication flow

1. `POST /auth/login` verifies the password with argon2, creates a session row, and sets the `sid` cookie (`httpOnly`, `secure`, `sameSite=lax`).
2. A second cookie `csrf` is set (readable by JavaScript). The client sends its value in the `X-CSRF-Token` header on non-GET requests.
3. The middleware loads the user from the session on each request and rejects inactive users.
4. Logout deletes the session row.

## 5. PWA requirements

- `manifest.webmanifest`: name "Clinic Inventory", short name "Inventory", `display: standalone`, `start_url: "/"`, theme color, background color, icons at 192, 512, and a maskable 512.
- Service worker: precache the app shell. Use network-first for API calls (GET only). Do not cache responses from `/api/` that contain stock data, to avoid showing stale stock as current.
- Show an "offline" banner when the network is unavailable. Writes are disabled while offline (see `06-ui-spec.md`).
- The app is served over HTTPS in every environment except local development.

## 6. Environment variables

Dependency policy: pin the pnpm version, commit `pnpm-lock.yaml`, use frozen-lockfile installs in CI, declare intentional major-version ranges, and route automated dependency updates through the normal test and review pipeline.

Defined in `.env.example`. Agents must not hard-code any of these.

| Variable | Example | Purpose |
|----------|---------|---------|
| NODE_ENV | production | Runtime mode |
| PORT | 3000 | API port |
| DATABASE_URL | postgresql://... | Postgres connection string |
| SESSION_SECRET | (random 64+ chars) | Session signing |
| APP_URL | https://inventory.example.ph | Used in links and CORS |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS | | Email |
| DIGEST_TO | manager@example.ph | Daily digest recipient list (comma-separated) |
| BOOTSTRAP_ADMIN_EMAIL | admin@example.ph | Seed admin account |
| BOOTSTRAP_ADMIN_PASSWORD | (temporary) | Seed admin password, forced change on first login |
| DPO_NAME | (required) | Data Protection Officer shown in the privacy notice |
| DPO_EMAIL | (required) | Data Protection Officer contact shown in the privacy notice |
| LOG_LEVEL | info | pino log level |
| TIMEZONE | Asia/Manila | Display and report timezone |

## 7. Non-functional requirements

- API p95 latency under 300 ms for list endpoints with 10,000 items and 200,000 transactions.
- Stock list page loads in under 2 seconds on a 4G mobile connection.
- Availability target 99.5% monthly (business hours priority).
- Backups: daily, retained 30 days, restore tested quarterly (see `09-deployment.md`).
- Browser support: last two versions of Chrome, Edge, Safari (iOS 16+), and Firefox.
- Accessibility: WCAG 2.1 AA for all screens.
