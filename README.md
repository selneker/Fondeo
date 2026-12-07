# Fondeo API

Production-oriented backend for **Fondeo**, a B2B gaming top-up platform for resellers in Madagascar and Africa.
Resellers subscribe monthly or yearly to a plan; Fondeo does not take a commission on top-ups.

- Multi-tenant (Organization → members with Owner / Admin / Member roles)
- 14-day trial, Starter and Pro plans
- Panel endpoints (dashboard, catalog, manual orders, history)
- API keys on Pro with scopes, rotation and usage logs
- Player-ID verification with Redis cache and daily quotas
- Top-up execution through an upstream provider abstraction (Shop2Topup), with retries, polling, webhooks and a dead-letter path
- Polar.sh or Lemon Squeezy subscription billing behind one interface
- Admin / super-admin, audit logs, quotas, OpenAPI docs

## Stack

| Concern | Choice |
| --- | --- |
| Runtime | Node.js 22+, TypeScript 5.9 strict |
| Framework | NestJS 11 |
| Database | PostgreSQL 15+ with Prisma 6 |
| Cache / queues | Redis + BullMQ in production; memory drivers by default in dev/test |
| Validation | Zod + `nestjs-zod` |
| API docs | OpenAPI 3 via `@nestjs/swagger`, rendered with Scalar at `/docs` |
| Billing | Polar (default) or Lemon Squeezy |
| Logging | Pino (`nestjs-pino`) with secret redaction |
| Errors | Sentry (optional), RFC 7807-style error bodies with a stable `code` |

## Quick start

```bash
cp .env.example .env          # then set DATABASE_URL and a real API_KEY_PEPPER
npm install
npm run prisma:generate
npm run prisma:deploy                    # apply committed migrations (needs PostgreSQL)
npm run db:seed                          # plans, games, sample products, providers
npm run dev
```

- API base path: `http://localhost:3000/v1`
- Health: `GET /health`, `GET /health/ready`
- Docs: `http://localhost:3000/docs` (JSON at `/docs/openapi.json`)

`INTEGRATIONS_MODE=fake` (the default) runs the whole API without calling Shop2Topup or Neferbyte. Fake players
containing `invalid` (or shorter than 4 characters) are rejected; players containing `fail` make the top-up fail;
players containing `pending` stay pending. Billing also runs in fake mode with signed local webhooks.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Watch mode |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Jest, 1 worker) |
| `npm run test:e2e` | E2E tests |
| `npm run prisma:validate` | Validate the Prisma schema |
| `npm run prisma:deploy` | Apply committed migrations (`prisma migrate deploy`) |
| `npm run prisma:migrate` | Create/apply a dev migration |
| `npm run db:seed` | Idempotent seed |
| `npm run openapi:export` | Write `docs/openapi.json` (needs a reachable DB) |

## Repository layout

```
prisma/
  schema.prisma        data model (single source of truth)
  seed.ts              plans, games, products, providers, optional super admin
src/
  app.module.ts        module graph, global guards/pipe/filter
  main.ts              bootstrap, CORS, cookies, OpenAPI/Scalar, Sentry
  config/              typed env schema (Zod) and APP_CONFIG provider
  common/              errors, filters, decorators, guards, pagination
  prisma/              PrismaService
  auth/                sessions, passwords, tokens, AuthGuard
  users/ organizations/ subscriptions/ billing/
  catalog/             games, products, upstream sync
  player-verification/ cached name checks + quota
  orders/              order creation, execution worker, dashboard
  api-keys/            Pro API keys, scopes, rotation, usage
  quotas/              atomic daily counters
  admin/               super-admin operations
  webhooks/            signed top-up callbacks
  integrations/        Shop2Topup / Neferbyte adapters + fake providers
  cache/ queue/ mail/  ports with memory and Redis/BullMQ adapters
  audit/ health/
test/                  e2e tests
docs/                  architecture, endpoints, flows
```

## Documentation

- [Architecture and decisions](docs/ARCHITECTURE.md)
- [Prioritized endpoints](docs/ENDPOINTS.md)
- [End-to-end flows](docs/FLOWS.md)

## Configuration highlights

All variables are documented in `.env.example`. Requirements enforced at boot:

- `DATABASE_URL` is always required.
- Production requires a random `API_KEY_PEPPER` of at least 32 characters and `REDIS_URL`.
- Production refuses `INTEGRATIONS_MODE=fake`, `CACHE_DRIVER=memory`, `QUEUE_DRIVER=memory` and
  `MAIL_PROVIDER=console`: fake upstreams, per-instance state and undelivered emails are not deployable.
- `CACHE_DRIVER=redis` / `QUEUE_DRIVER=bullmq` require `REDIS_URL`.
- `INTEGRATIONS_MODE=live` requires `SHOP2TOPUP_BASE_URL`, `SHOP2TOPUP_API_KEY`, `SHOP2TOPUP_WEBHOOK_SECRET`,
  `NEFERBYTE_BASE_URL` and `NEFERBYTE_API_KEY`.
- `MAIL_PROVIDER=resend` requires `RESEND_API_KEY`.
- `TRUST_PROXY=true` only when running behind a trusted proxy (Railway/Fly/Render).
- API docs (`/docs`) are served outside production and disabled in production unless `ENABLE_API_DOCS=true`.

Secrets are never read into source control and never logged: Pino redacts `authorization`, `cookie`, `x-api-key`
and `set-cookie`.

## Security summary

- Passwords: scrypt (N=16384, r=8, p=1) with per-password salt and a versioned stored format.
- Sessions: opaque 32-byte tokens, only SHA-256 hashes stored; httpOnly cookie plus bearer support.
- API keys: `fk_<prefix>_<secret>`, HMAC-SHA256 with `API_KEY_PEPPER`, plaintext shown once, revocable and rotatable.
- Webhooks: constant-time HMAC verification (Standard Webhooks for Polar, `x-signature` hex for Lemon Squeezy and
  top-up callbacks), replay protection through the `WebhookEvent` unique key.
- Multi-tenancy: every panel query is scoped by `orgId` from the authenticated principal; the `x-organization-id`
  header only selects among the user's memberships.
- Rate limits and login attempt throttling live in the cache port.
- Audit log on auth, order, API-key, billing and admin events.

## Testing status

Unit tests cover password hashing, tokens/API keys, webhook signatures, entitlements, quotas, order execution
transitions and the fake upstreams. E2E boots the whole module graph with a fake Prisma client (catching DI/guard
wiring errors) and exercises the health endpoints. The tenant-isolation and admin-authorization suites run the real
app against a disposable PostgreSQL database: set `TEST_DATABASE_URL` (localhost, database name ending in `_test`)
and they fail loudly without it, never skipping silently.

## Known deviations and next steps

- Authentication is first-party (sessions + scrypt) instead of Better Auth/Clerk, behind isolated services so it can
  be replaced without touching feature modules.
- Shop2Topup/Neferbyte adapters were implemented against their published documentation
  (shop2topup.com/fr/reseller-api/docs, neferbyte.com/docs) but have not been exercised against a sandbox account;
  provider-specific game requirements (extra fields from `/catalog/category/:id/requirements`) are not collected yet.
- Billing cancellation is propagated to Polar/Lemon Squeezy before the local row changes (schedule/resume at period
  end); a provider rejection leaves the local state untouched.
- `prisma/migrations/0_init` is the only committed migration. Apply it with `npm run prisma:deploy`; if a database was
  already created with `prisma db push`, mark it once with `prisma migrate resolve --applied 0_init`. See
  `docs/MIGRATIONS.md`.
- Email goes through Resend (`MAIL_PROVIDER=resend`, required in production); the console adapter only logs outside
  production.
# Fondeo
