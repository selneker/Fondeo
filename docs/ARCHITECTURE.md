# Fondeo — Architecture

## 1. Context

Fondeo is a multi-tenant B2B SaaS for game top-up resellers. Revenue comes exclusively from subscriptions
(monthly/yearly). The API serves two clients with the same business core:

- the **reseller panel** (session cookie or bearer session token), and
- **server-to-server integrations** (Pro API keys).

Third parties:

- **Shop2Topup** — catalog and top-up execution.
- **Neferbyte** — player-ID / nickname lookup.
- **Polar.sh** or **Lemon Squeezy** — subscription checkout and billing webhooks.

```
Panel / API client
        │  https
        ▼
  NestJS API (this repo)
   │        │            │
   ▼        ▼            ▼
PostgreSQL Redis      Shop2Topup / Neferbyte
(Prisma)   (cache,    (behind ports)
           BullMQ)
        ▲
        │ signed webhooks
Polar / Lemon Squeezy, Shop2Topup
```

## 2. Module graph

```
AppModule
├── AppConfigModule (global)      typed env, APP_CONFIG
├── PrismaModule (global)         PrismaService
├── CacheModule (global)          CachePort → memory | Redis
├── QueueModule (global)          QueuePort → memory | BullMQ
├── MailModule (global)           MailPort → console (swap for SMTP)
├── AuditModule (global)          AuditService, never throws
├── CommonModule (global)         RateLimitGuard
├── IntegrationsModule (global)   ProviderRegistry + top-up/lookup ports
├── UsersModule
├── ApiKeysModule                 → SubscriptionsModule
├── AuthModule                    → ApiKeysModule, UsersModule
├── BillingModule                 BillingService + provider adapter
├── SubscriptionsModule           → BillingModule (EntitlementsService)
├── CatalogModule                 GamesService, CatalogService
├── QuotasModule                  atomic daily counters
├── PlayerVerificationModule      → Subscriptions, Catalog, Quotas
├── OrganizationsModule           → Subscriptions, Catalog
├── OrdersModule                  → Subscriptions, Catalog, PlayerVerification, Quotas
├── AdminModule                   → Subscriptions, Catalog
├── WalletModule                  prepaid balance + append-only ledger
├── DepositsModule                deposit requests (mobile money / USDT), manual approval
├── InvitationsModule             beta invites + public waitlist
├── WebhooksModule                → OrdersModule (execution service)
└── HealthModule
```

### Request pipeline

1. **Pino HTTP logger** (redacts credentials).
2. **AuthGuard** — resolves an API key (`x-api-key`) or a session (cookie / bearer), attaches `request.auth`
   (`{ kind, orgId, userId | apiKeyId, role, scopes, isSuperAdmin }`). Honors `@Public`, `@SessionOnly`, `@Scopes`,
   `@MinRole`.
3. **SuperAdminGuard** — enforces `@SuperAdmin` for platform administration.
4. **EntitlementsGuard** — enforces `@RequireFeature('write' | 'apiAccess' | 'nameVerification')` from the current
   subscription. Also rejects API-key calls when the plan lost `apiAccess`. Entitlements are cached per organization
   for 15 s in-process; every write that can change access (cancel, resume, admin plan change, quota override,
   billing webhook) invalidates that entry.
5. **RateLimitGuard** — fixed window in the cache port (default 120 req/60 s per principal or IP; per-route
   overrides through `@RateLimit`).
6. **ZodValidationPipe** — validates every DTO built with `createZodDto`.
7. **GlobalExceptionFilter** — RFC 7807-style JSON with `code`, `title`, `status`, `detail`, `instance`, `requestId`.

Guard order is fixed in `AppModule` (authenticate → super admin → entitlements → rate limit).

## 3. Data model

Source of truth: `prisma/schema.prisma`.

| Aggregate | Models | Notes |
| --- | --- | --- |
| Identity | `User`, `Session`, `VerificationToken` | email verification and password reset tokens are hashed |
| Tenancy | `Organization`, `Membership` | roles OWNER / ADMIN / MEMBER, unique `(orgId, userId)`; `cohort` RESELLER/FUN for stats |
| Beta access | `Invitation`, `WaitlistEntry` | invite-only signup: single-use hashed code (optional email binding); waitlist keeps minimal data + consent timestamp |
| Plans | `Plan`, `Subscription`, `SubscriptionEvent` | one subscription per organization; full transition history |
| API access | `ApiKey` | unique prefix and hash, scopes array, revocation and rotation lineage |
| Catalog | `Game`, `Product`, `OrganizationGame` | products cached from upstream; org selects games |
| Orders | `Order`, `PlayerCheck` | order keeps the `costPrice`/`salePrice` snapshot, the idempotency key, the consumed `quotaDay` and the debit it caused |
| Wallet | `Wallet`, `WalletEntry`, `WalletDeposit` | prepaid USD balance, one per organization; append-only ledger, unique `(refType, refId, type)`; offline deposits keep the original amount, currency and rate under a unique reference |
| Deposits | `DepositRequest`, `PayerNumber` | mobile-money request (payer number + operator, 60 min) or USDT request (unique amount, 24 h); a payer number is claimed by one organization at a time; approval records the deposit and flips the request to `CREDITED` in one transaction |
| Quotas | `QuotaUsage`, `QuotaOverride` | daily counters per metric; admin override |
| Webhooks | `WebhookEvent` | unique `(provider, externalId)` for replay protection |
| Admin | `AuditLog`, `UpstreamProvider` | audit trail and provider enablement/priority |

Money is `Decimal(12,2)` with an ISO currency; API responses serialize it as a string. The prepaid wallet uses `Decimal(18,6)` and floors every amount toward zero, so a credit can never invent funds. Plan limits and override
values are nullable where unlimited is meaningful (`maxGames`, `dailyPlayerChecks`, `dailyTopups`), while
`maxApiKeys` is a non-null integer.

## 4. Authentication and sessions

First-party implementation, isolated in `src/auth`:

- **Passwords**: scrypt with per-password salt, stored as `scrypt$N$r$p$salt$hash`, so parameters can be upgraded.
- **Sessions**: 32 random bytes, base64url in the cookie/bearer, SHA-256 hash in `Session.tokenHash`. Cookie
  `sessionCookieName` is httpOnly, `SameSite=Lax`, optional `Secure` (`COOKIE_SECURE` or production).
- **Email verification** does not block login (so the user can resend), but it is required to create API keys and
  start a checkout.
- **Reset password / change password** revoke every active session.
- **Organization selection**: `x-organization-id` must match one of the user's memberships; otherwise the first
  membership is used. A super admin without memberships gets `orgId=''` and can call admin routes.
- **Registration is invite-only** (`REGISTRATION_MODE=invite`, required in production): the code is validated and
  consumed in the same transaction as the user, organization and trial. An unknown, expired, revoked, already-used
  or email-mismatched code returns the same generic error, so the endpoint never reveals a code or account exists.
  The invite's cohort (RESELLER/FUN) is copied onto the organization.

Replacing this with Better Auth/Clerk only requires reimplementing `AuthService`, `SessionAuthService` and
`ApiKeysService.authenticate` against the same `AuthContext`.

## 5. Subscriptions and progressive blocking

`EntitlementsService` computes, for an organization:

| Subscription state | Reads | Writes | API | Name verification |
| --- | --- | --- | --- | --- |
| TRIALING, before trial end | ✅ | ✅ | per plan (trial: no) | per plan |
| ACTIVE, before period end | ✅ | ✅ | per plan | per plan |
| PAST_DUE, before period end | ✅ | ❌ | per plan | per plan |
| period ended / CANCELED / EXPIRED | ❌ (writes blocked) | ❌ | ❌ | ❌ |

A cancellation with a future `currentPeriodEnd` keeps the subscription ACTIVE with `cancelAtPeriodEnd=true`.
Downgrade is just a new checkout; the billing webhook replaces the plan on the same subscription row.

## 6. Quotas

Two daily metrics: `PLAYER_CHECK` and `TOPUP`. The counter is **PostgreSQL**, not Redis, because correctness must
survive cache loss:

```sql
INSERT INTO "quota_usages" (...)
VALUES (...)
ON CONFLICT ("orgId", "metric", "day")
DO UPDATE SET "used" = "quota_usages"."used" + $amount
WHERE "quota_usages"."used" + $amount <= $limit
RETURNING "used";
```

- No read-then-write race; the conditional upsert either increments or returns no row (quota exceeded).
- The day key is the local calendar day in the organization timezone (`Indian/Antananarivo` by default), so quotas
  reset at local midnight.
- `limit = null` means unlimited; `limit = 0` blocks immediately.
- Soft limit at `QUOTA_SOFT_LIMIT_RATIO` (default 0.8) is returned as `softLimitReached` so the panel can warn.
- Admin overrides live in `QuotaOverride` and take precedence over the plan.
- Redis is used only for name-check caching and rate limiting.

## 7. Catalog and player verification

- `CatalogService.sync()` pulls the enabled top-up provider's catalog, upserts `Game` and `Product`, and marks
  missing products unavailable. Exposed to super admins as `POST /v1/admin/catalog/sync`.
- Product price is snapshotted into the order at creation.
- `PlayerVerificationService`:
  1. checks the Redis/memory cache `pc:v1:{gameCode}:{playerId}` (TTL `PLAYER_CHECK_CACHE_TTL_SECONDS`);
     the cache is shared across organizations (the key has no `orgId`): assumed choice — a nickname is public
     game data, not tenant data. Revisit if nicknames are ever deemed sensitive.
  2. on a miss, consumes one `PLAYER_CHECK` unit, then tries lookup providers by priority;
  3. caches hits, persists every attempt in `PlayerCheck` (cached, provider, status, error code);
  4. order creation calls the same resolver with `consumeQuota=false`, so a top-up never burns two units, and
     requires the player to exist.

## 8. Orders and execution

Creation (`OrdersService.create`):

1. fast-path idempotency lookup on `(orgId, idempotencyKey)`;
2. entitlements check (writes), game availability, product and quantity validation (beta caps quantity at
   `ORDER_MAX_QUANTITY=1`, so a `partial` upstream outcome cannot occur);
3. currency guard: the product must be priced in the wallet currency, otherwise `422` before anything is written;
4. player verification (cache-first, no quota);
5. **one transaction**: consume one `TOPUP` unit, insert the order with the `costPrice`/`salePrice` snapshot, the
   unique idempotency key and `quotaDay`, then debit the wallet with a conditional CAS (`balance >= amount`), so an
   insufficient balance leaves no order and no quota unit;
6. enqueue `order.execute` after commit, write an audit entry.

A concurrent duplicate insert surfaces as Prisma `P2002`, and the existing order is returned with
`replayed: true`.

Execution (`OrderExecutionService`):

- claims `PENDING → PROCESSING` with a conditional `updateMany`, so duplicate jobs cannot double-charge;
- calls the provider outside any DB transaction, `expected_unit_price` = the order's `costPrice`;
- success finalizes `SUCCESS`; a definitive failure or a terminal upstream `refunded` fails the order and credits the
  wallet once (one `REFUND_CREDIT` per order, guarded by the status CAS and the ledger unique key) and releases the
  `TOPUP` unit once;
- `SUCCESS → REFUNDED` when the upstream refunds an order already delivered;
- `partial` and a provider timeout with no terminal state set `failureCode=RECONCILE_REQUIRED` and never refund
  automatically; a super admin resolves them (`POST /admin/orders/:id/resolve`, mandatory reason, audited);
- retryable errors go back to `PENDING` up to `ORDER_MAX_ATTEMPTS`; pending upstream orders are polled every 30 s
  until the provider window (configured expiry + margin), and a webhook can settle them earlier.

The provider is called with the order's idempotency key, so an upstream retry is safe.

## 9. API keys

- Format `fk_<12 hex>_<base64url secret>`, prefix unique and indexed; only `HMAC-SHA256(pepper, full key)` is stored.
- Scopes: `READ`, `WRITE`, `VERIFY_ONLY`. `WRITE` implies `READ` and `VERIFY_ONLY`. `VERIFY_ONLY` cannot be combined.
- Creation requires an active Pro-like entitlement (`apiAccess`), a verified email, and respects `maxApiKeys`.
- Revocation is immediate; rotation creates a new key and revokes the old one in one transaction.
- Usage is reported from orders and player checks grouped by day.
- API-key auth never grants session-only routes (`@SessionOnly`), admin routes, or membership management.

## 10. Billing

`BillingProviderPort` has two implementations per provider (`PolarBillingProvider`, `LemonSqueezyBillingProvider`) and
a `FakeBillingProvider` used when `INTEGRATIONS_MODE=fake`.

- Checkout: hosted checkout URL with `orgId`, `planCode` and `interval` in metadata/custom data.
- Webhooks: raw body is required and verified before parsing.
  - Polar: Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`) and
    `v1,<base64 HMAC>` over `${id}.${timestamp}.${body}`.
  - Lemon Squeezy: `x-signature` = hex HMAC-SHA256 of the raw body.
- Idempotency: `WebhookEvent` unique `(provider, externalId)`; duplicates return `{ duplicate: true }`.
- Status mapping normalizes provider states to `TRIALING | ACTIVE | PAST_DUE | CANCELED | EXPIRED`, and every
  transition is appended to `SubscriptionEvent`.

## 11. Integrations abstraction

`TopupProvider` and `PlayerLookupProvider` are ports. `ProviderRegistry` reads `UpstreamProvider` rows to enable
and order adapters; live vs fake is decided once by `INTEGRATIONS_MODE`.

Adding a second top-up provider = implement the port and register it in `IntegrationsModule`; no business code
changes. Adapters follow the providers' published contracts:

- Shop2Topup: `GET /catalog/categories` → `/catalog/subcategories?categoryId=` for the catalog, `POST /orders/create`
  with a UUID `order_id` (idempotency), `sub_category_id`, `requirements` and `expected_unit_price`, and
  `GET /orders/:id` for status. Responses are `{ success, ... }`; failures carry `error.code` and `error.retryable`.
- Neferbyte: `GET /game-id-checker/{slug}/{playerId}[/{server}]` with `x-api-key`, `success`/`error` envelope.
  Games map to documented slugs; uncovered games fail over instead of being reported as missing players.

## 12. Security controls

- Tenant scoping in every query keyed by `orgId` from auth, never from the request body.
- No secrets in logs; Pino redaction and hashed tokens at rest.
- Constant-time HMAC comparisons for every webhook and API key.
- Login throttling (10 attempts / 15 min per email+IP) and per-route rate limiting.
- Zod validation on all bodies and queries; unknown fields stripped.
- Audit trail for auth, orders, API keys, billing, plan/quota changes and admin actions.
- CORS allow-list from `CORS_ORIGINS` with credentials.

## 13. Architecture decisions (ADRs)

**ADR-001 — NestJS 11 + Prisma 6.** Chosen to match `nestjs-zod` peers and keep a mature, well-documented stack.
Nest 12 was avoided because `nestjs-zod@5.6` declares Nest 11 as its highest peer.

**ADR-002 — First-party auth instead of Better Auth/Clerk.** The platform needs opaque sessions shared by a panel
cookie and a mobile/API bearer, plus organization switching and API keys in the same principal. First-party
sessions keep the security surface small and dependency-free; services are isolated for a later swap.

**ADR-003 — PostgreSQL for quota counting, Redis only for limits/cache.** Redis can be evicted or reset; daily
quotas are billing-relevant. A single conditional UPSERT is both atomic and cheap.

**ADR-004 — Ports for cache, queue, mail and upstreams.** Production uses Redis/BullMQ; development and tests use
memory drivers with no external services. Upstreams have fake implementations so the whole flow is testable.

**ADR-005 — Provider registry in DB, credentials in env.** Enablement/priority are operations concerns; secrets are
not stored in the database.

**ADR-006 — Orders are idempotent by `(orgId, idempotencyKey)`.** Clients can retry safely (panel and API); a replay
returns the original order instead of charging again. The same key is forwarded upstream.

**ADR-007 — Progressive blocking instead of hard suspension.** Reads stay available on payment failure/expiry so
resellers can see their history and renew; writes, name checks and API keys are blocked.

## 14. Production checklist

1. Provision PostgreSQL and Redis; run `prisma migrate deploy` and the seed.
2. Set a random `API_KEY_PEPPER` (≥32 chars), `COOKIE_SECURE=true`, `TRUST_PROXY_HOPS=<hops>` behind the proxy.
3. Set `CACHE_DRIVER=redis`, `QUEUE_DRIVER=bullmq`, `REDIS_URL` — boot refuses memory drivers in production.
4. Set `INTEGRATIONS_MODE=live` (boot refuses `fake`), plus the Shop2Topup/Neferbyte URLs, keys and webhook secret.
5. Configure billing products/variants and webhook secrets; register webhook URLs:
   `POST /v1/billing/webhooks/polar` or `/lemonsqueezy`, `POST /v1/webhooks/topup/shop2topup`.
6. Set `MAIL_PROVIDER=resend` with `RESEND_API_KEY` and a verified `MAIL_FROM` (boot refuses the console adapter).
7. Configure Sentry, alerts on FAILED orders, webhook failures and queue lag.
8. Run the load test at the expected order volume; watch quota UPSERT contention and BullMQ concurrency.

## 15. Verification limits

This repository was built without a reachable PostgreSQL instance and without provider sandbox credentials.
What was verified:

- `prisma validate` and `prisma generate` succeed.
- `tsc --noEmit`, ESLint and the unit/e2e suites pass.
- The whole module graph boots in e2e with a fake Prisma client (DI, guards, controllers resolve).
- Business rules are unit-tested with fake Prisma/ports (entitlements, quotas, retries, HMAC, API keys).

What still requires a real environment:

- SQL migrations and the quota UPSERT against PostgreSQL (types/casts are Postgres-specific).
- Live Shop2Topup/Neferbyte calls and real billing webhook payloads.
- Full HTTP e2e flows (register → trial → checkout → Pro → API key → top-up) against a database.
