# Fondeo — Endpoints

Base URL: `/v1` (health and docs are outside the prefix).

## Conventions

**Authentication**

| Mode | How | Used by |
| --- | --- | --- |
| Session | `fondeo_session` httpOnly cookie (never returned in a body) | panel |
| API key | `x-api-key: fk_...` | Pro integrations |
| Organization | optional `x-organization-id: <orgId>` | users with several memberships |
| Idempotency | `Idempotency-Key` header or `idempotencyKey` body field | order creation |

Session and API-key auth are mutually exclusive per request. Session-only routes reject API keys. Admin routes
require `isSuperAdmin`.

**Errors** — `application/problem+json`-style body:

```json
{
  "type": "https://docs.fondeo.app/errors/QUOTA_EXCEEDED",
  "title": "Quota exceeded",
  "status": 429,
  "code": "QUOTA_EXCEEDED",
  "detail": "Daily top-up quota exceeded",
  "instance": "/v1/orders",
  "errors": { "metric": "TOPUP", "limit": 10, "used": 10 }
}
```

**Pagination** — `page` (default 1) and `pageSize` (default 20, max 100):

```json
{ "data": [], "meta": { "page": 1, "pageSize": 20, "total": 0, "totalPages": 1 } }
```

**Rate limits** — response headers `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`; `429` carries
`Retry-After`.

## Priority 0 — the flows the product cannot ship without

| # | Method | Path | Auth | Scope / feature | Description |
| --- | --- | --- | --- | --- | --- |
| 1 | POST | `/auth/register` | public | — | Create user + organization + 14-day trial, open a session |
| 2 | POST | `/auth/login` | public | — | Email/password login, set session cookie |
| 3 | POST | `/auth/logout` | session | — | Revoke current session and clear cookie |
| 4 | GET | `/auth/me` | session | — | Current user, memberships, verification state |
| 5 | GET | `/subscriptions/current` | session | — | Plan, period, limits, effective entitlements |
| 6 | POST | `/subscriptions/checkout` | session | admin role | Hosted checkout for Starter/Pro monthly/yearly |
| 7 | GET | `/catalog/games` | any | — | Games enabled for the org and plan |
| 8 | GET | `/catalog/products` | any | READ | Cached product catalog with filters |
| 9 | POST | `/player-checks` | any | VERIFY_ONLY + name verification | Resolve a player nickname (cache + quota) |
| 10 | POST | `/orders` | any | WRITE + active plan | Create and enqueue a top-up order |
| 11 | GET | `/orders` | any | READ | Order history with filters and pagination |
| 12 | GET | `/orders/:id` | any | READ | One order |
| 13 | GET | `/dashboard/stats` | session | — | Volume, success rate and daily series |
| 14 | POST | `/billing/webhooks/:provider` | public (signed) | — | Subscription lifecycle from Polar/Lemon Squeezy |
| 15 | POST | `/webhooks/topup/:provider` | public (signed) | — | Top-up status callback from the upstream |

## Priority 1 — self-service and Pro API access

| # | Method | Path | Auth | Scope / feature | Description |
| --- | --- | --- | --- | --- | --- |
| 16 | POST | `/auth/email/verify` | public | — | Verify email with the token from the email |
| 17 | POST | `/auth/email/resend` | session | — | Resend verification (3 / 10 min) |
| 18 | POST | `/auth/password/forgot` | public | — | Request reset link (always 204) |
| 19 | POST | `/auth/password/reset` | public | — | Reset password, revoke all sessions |
| 20 | POST | `/auth/password/change` | session | — | Change password, revoke all sessions |
| 21 | GET | `/auth/sessions` | session | — | List active sessions |
| 22 | DELETE | `/auth/sessions/:id` | session | — | Revoke one session |
| 23 | PATCH | `/auth/me` | session | — | Update name/avatar |
| 24 | GET | `/subscriptions/history` | session | — | Subscription timeline |
| 25 | POST | `/subscriptions/cancel` | session | owner | Cancel at period end (immediate for manual) |
| 26 | POST | `/subscriptions/resume` | session | owner | Revert a scheduled cancellation |
| 27 | GET | `/billing/plans` | public | — | Public plan catalog and prices |
| 28 | GET | `/organizations` | session | — | Organizations of the current user |
| 29 | GET | `/organizations/current` | session | — | Current organization, limits and games |
| 30 | PATCH | `/organizations/current` | session | admin | Update name/timezone |
| 31 | GET | `/organizations/current/members` | session | — | Members and roles |
| 32 | PATCH | `/organizations/current/members/:userId` | session | owner | Change a member role |
| 33 | GET | `/organizations/current/games` | session | — | Games with `selected`/`available` flags |
| 34 | PUT | `/organizations/current/games` | session | admin + plan `maxGames` | Select the org catalog |
| 35 | GET | `/api-keys` | session | admin + Pro | List keys (never the secret) |
| 36 | POST | `/api-keys` | session | admin + Pro | Create a key, secret returned once |
| 37 | DELETE | `/api-keys/:id` | session | admin + Pro | Revoke a key |
| 38 | POST | `/api-keys/:id/rotate` | session | admin + Pro | Revoke + create replacement |
| 39 | GET | `/api-keys/:id/usage` | session | admin + Pro | Daily orders/checks for one key |
| 40 | POST | `/orders/:id/retry` | session | admin + active plan | Re-queue a FAILED order |
| 41 | GET | `/player-checks` | any | READ | Player-check history |
| 42 | PATCH | `/users/me` | session | — | Alias for profile update |
| 43 | POST | `/users/me/password` | session | — | Alias for password change |

## Priority 2 — administration and operations

| # | Method | Path | Auth | Description |
| --- | --- | --- | --- | --- |
| 44 | GET | `/admin/organizations` | super admin | Search organizations with plan and counts |
| 45 | GET | `/admin/organizations/:id` | super admin | Full organization detail |
| 46 | PATCH | `/admin/organizations/:id/subscription` | super admin | Manual plan/status/period change |
| 47 | PATCH | `/admin/organizations/:id/quotas` | super admin | Per-org quota override |
| 48 | GET | `/admin/providers` | super admin | Upstream providers and priorities |
| 49 | POST | `/admin/providers` | super admin | Register an upstream provider |
| 50 | PATCH | `/admin/providers/:code` | super admin | Enable/disable/reprioritize |
| 51 | GET | `/admin/audit-logs` | super admin | Search audit trail |
| 52 | GET | `/admin/stats` | super admin | Platform KPIs (30 days) |
| 53 | POST | `/admin/catalog/sync` | super admin | Refresh games/products from upstream |
| 54 | GET | `/admin/orders/reconcile` | super admin | Orders flagged `RECONCILE_REQUIRED` (manual review queue) |
| 55 | POST | `/admin/orders/:id/resolve` | super admin | Resolve a flagged order: `SUCCESS`, or `FAILED` with a refund (mandatory reason) |

## Dépôts (wallet prépayé)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/wallet/deposit-requests` | session | Open a deposit request: mobile money (payer number + operator + declared Ar amount, 60 min) or USDT BEP20 (unique amount, 24 h) |
| GET | `/wallet/deposit-requests` | session | Own deposit requests, newest first |
| GET | `/wallet/deposit-requests/:id` | session | One own deposit request |
| GET | `/admin/deposit-requests` | super admin | Every request, filter by `status` / `orgId` |
| POST | `/admin/deposit-requests/:id/approve` | super admin | Record the received payment and credit the wallet (phase 1: manual) |
| POST | `/admin/deposit-requests/:id/reject` | super admin | Reject with a mandatory reason |
| GET | `/admin/payer-numbers` | super admin | Payer numbers currently claimed |
| DELETE | `/admin/payer-numbers/:id` | super admin | Release a payer number |
| POST | `/webhooks/sms/deposit` | gateway secret (`X-SMS-Gateway-Secret`) | Ingest an operator SMS: parsed, matched to a pending request, **never credited** |
| GET | `/admin/sms-events` | super admin | SMS ingest events, filter by `status` (`MATCHED` / `REVIEW` / `UNKNOWN` / `IGNORED`) |
| GET | `/wallet/deposit-instructions` | session | Deposit destinations: USDT BEP20 address and the mobile-money collection numbers (from `DEPOSIT_*` env) |

Mobile money: the request is valid 60 minutes and carries the declared Ar amount and the payer number the SMS must
match. A payer number is claimed by one organization at a time; a second organization declaring it gets a `REVIEW`
request, never a silent takeover. USDT BEP20: the server returns a unique `expectedAmount` valid 24 hours. **Phase 1
never credits automatically**: the admin approves, and the deposit is written atomically with the request status.
Credit = amount received (the Ar→USD rate follows the P2P.army USD/USDT price, entered and editable at approval).
Mobile money acceptance: the amount received must be **at least the declared amount** (a payer may overpay to cover
withdrawal fees) and the approval must be recorded in the declared currency (`MGA`); a lower amount is refused.

SMS ingest: the dedicated phone's forwarder posts `{ sender, message, receivedAt? }` to `/webhooks/sms/deposit` with
the shared secret. Only `Mvola` and `OrangeMoney` senders are parsed (anything else is `IGNORED`); the message must
carry the Ar/MGA amount and the payer number. A replayed SMS is stored once (operator `Trans Id` first, body hash as
fallback). Exactly one strong candidate (same operator, pending, received inside the 60-minute window, same payer
number, amount at least the declared Ar amount) links the request; zero or several candidates, an amount below the
declared minimum, an unknown format, or an out-of-window SMS land in the `REVIEW` queue. No wallet movement happens
on ingest.

## Outside `/v1`

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness (uptime, timestamp) |
| GET | `/health/ready` | Readiness (database ping) |
| GET | `/docs` | Scalar API reference |
| GET | `/docs/openapi.json` | OpenAPI 3 document |

---

## Request examples

### Register

```http
POST /v1/auth/register
Content-Type: application/json

{
  "email": "owner@shop.mg",
  "password": "a-strong-password",
  "name": "Rina",
  "organizationName": "Rina Games"
}
```

`201` returns the public user, the organization, the trial subscription and `emailVerificationSent`. The session
token is **not** in the body: it is delivered only as the httpOnly `fondeo_session` cookie set on this response. In
non-production the verification token is also returned to make local testing possible.

### Login

```http
POST /v1/auth/login
Content-Type: application/json

{ "email": "owner@shop.mg", "password": "a-strong-password" }
```

`200` returns `user` and `memberships`; the session token is set as the httpOnly `fondeo_session` cookie and never
returned in the body. Throttled after 10 failed attempts per email+IP in 15 minutes.

### Checkout

```http
POST /v1/subscriptions/checkout
Content-Type: application/json
x-organization-id: org_...

{ "planCode": "PRO", "interval": "YEAR" }
```

Requires a verified email and the ADMIN role. `200 { "url": "https://...", "provider": "POLAR" }`. The provider
webhook changes the subscription; the panel polls `GET /subscriptions/current`.

### Player check

```http
POST /v1/player-checks
x-api-key: fk_..._...

{ "gameCode": "FREE_FIRE", "playerId": "12345678", "server": "15748" }
```

`server` (the in-game zone) is optional and only required by games such as Mobile Legends; omitting it there returns
`422 VALIDATION_ERROR`.

`200`:

```json
{
  "gameCode": "FREE_FIRE",
  "playerId": "12345678",
  "found": true,
  "nickname": "Player 5678",
  "provider": "NEFERBYTE",
  "cached": false,
  "quota": { "metric": "PLAYER_CHECK", "used": 1, "limit": 25, "remaining": 24, "softLimitReached": false }
}
```

Cache hits do not consume quota. An unknown player returns `200 { "found": false, "nickname": null }` and records
the attempt; only order creation turns "not found" into `422 PLAYER_NOT_FOUND`.

### Create an order

```http
POST /v1/orders
Authorization: Bearer <sessionToken>
Idempotency-Key: 7f8c2f0e-...

{
  "gameCode": "FREE_FIRE",
  "productExternalId": "ff-100",
  "playerId": "12345678",
  "server": "15748",
  "quantity": 1,
  "metadata": { "customerRef": "shop-42" }
}
```

`201`:

```json
{
  "order": {
    "id": "cm...",
    "status": "PENDING",
    "gameCode": "FREE_FIRE",
    "playerId": "12345678",
    "playerNickname": "Player 5678",
    "costPrice": "0.85",
    "salePrice": "0.85",
    "unitPrice": "0.85",
    "totalPrice": "0.85",
    "currency": "USD",
    "source": "PANEL",
    "idempotencyKey": "7f8c2f0e-..."
  },
  "replayed": false,
  "quota": { "metric": "TOPUP", "used": 1, "limit": 10, "remaining": 9, "softLimitReached": false }
}
```

Repeating the same idempotency key returns the same order with `replayed: true` and no second quota unit.
Creation debits the prepaid wallet in the same transaction as the order and the `TOPUP` quota: no balance → `409
INSUFFICIENT_FUNDS` with no order and no quota consumed; a product priced in another currency than the wallet → `422
VALIDATION_ERROR`. `costPrice` is the upstream price and `salePrice` the reseller price (equal in beta, no margin).

### Order lifecycle

`PENDING → PROCESSING → SUCCESS | FAILED`, and `SUCCESS → REFUNDED` when the upstream refunds a delivered order.
A retryable upstream error returns the order to `PENDING` until `ORDER_MAX_ATTEMPTS`. A definitive failure (or a
terminal `refunded` from the upstream) fails the order and credits the wallet once (`REFUND_CREDIT`); the `TOPUP`
quota unit is released once. `partial` and a provider timeout without a terminal state set
`failureCode=RECONCILE_REQUIRED` and never refund automatically: a super admin resolves them with
`POST /admin/orders/:id/resolve`.

### List orders

```http
GET /v1/orders?status=FAILED&gameCode=FREE_FIRE&from=2026-12-01T00:00:00Z&page=1&pageSize=20
```

Filters: `status`, `gameCode`, `playerId`, `search` (id, player id, nickname, upstream id), `from`, `to`.

### API key creation

```http
POST /v1/api-keys
Authorization: Bearer <sessionToken>

{ "name": "Shop integration", "scopes": ["READ", "WRITE"], "expiresAt": "2027-01-01T00:00:00Z" }
```

`201` returns `{ "apiKey": { "id", "name", "prefix", "scopes", "expiresAt" }, "key": "fk_..._..." }`. `key` is the
only time the secret is available. Creation requires ADMIN, a verified email and `apiAccess` (Pro).

### Manual retry

```http
POST /v1/orders/cm.../retry
Authorization: Bearer <sessionToken>
```

`202` resets a `FAILED` order to `PENDING`, resets its attempt counter and enqueues execution. Non-failed orders
return `409 ORDER_NOT_RETRYABLE`. The same applies to an order that was refunded (the upstream idempotency key is
derived from the order id, so re-sending it cannot create a new charge) and to a `RECONCILE_REQUIRED` order: create a
new order instead.

In practice every `FAILED` order has already been refunded, so this endpoint always answers `409
ORDER_NOT_RETRYABLE`; the panel no longer offers a Retry button. It is kept only for API clients.
