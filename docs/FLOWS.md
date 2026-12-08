# Fondeo — End-to-end flows

The flows below describe the implemented behaviour. Upstream names are the ports; in `INTEGRATIONS_MODE=fake` the
same flows run with deterministic fake providers.

---

## 1. Register → trial

1. `POST /v1/auth/register` validates the payload (Zod) and normalizes the email.
2. Duplicate email → `409 CONFLICT`. Missing/disabled `TRIAL` plan → `500` with an explicit "run the seed" message.
3. In one Prisma transaction:
   - create `User` (scrypt password hash),
   - create `Organization` (unique slug derived from the name),
   - create `Membership(role=OWNER)`,
   - create `Subscription(plan=TRIAL, status=TRIALING, provider=MANUAL, trialEndsAt=now+14d)` and the first
     `SubscriptionEvent(type=trial.started)`.
4. Issue an `EMAIL_VERIFY` token (only the SHA-256 hash is stored), send the email through `MailPort`, create a
   session and set the httpOnly cookie.
5. Response: public user, organization, subscription, `session`, `emailVerificationSent`. In non-production the
   verification token is returned for local testing.
6. From here the panel can read the catalog, check players, and create up to the trial daily quotas. Trial plans have
   `apiAccess=false`, so API-key routes return `403 FEATURE_NOT_AVAILABLE`.
7. `POST /v1/auth/email/verify` marks the email verified. Login remains possible before verification so the user can
   resend the link; billing checkout and API-key creation require verification.
8. Trial expiry is evaluated lazily by `EntitlementsService`: reads still work, writes/name checks/API are blocked
   until a paid plan is active. There is no cron that mutates the status; the computed entitlement is authoritative.

Edge cases:

- Session cookie is `httpOnly`, `SameSite=Lax`, `Secure` in production.
- Login is throttled (10 attempts / 15 min per email+IP).
- Password reset revokes every session.

---

## 2. Upgrade → Pro (checkout + webhook)

1. The owner verifies the email, then `POST /v1/subscriptions/checkout { planCode: "PRO", interval: "MONTH" }`.
2. `SubscriptionsService` loads the user, requires `emailVerifiedAt`, resolves the plan (rejects `TRIAL`), and asks
   the billing provider for a hosted checkout URL with `orgId`, `planCode` and `interval` in metadata.
3. The panel redirects the browser to `url`. Fulfilment never trusts the redirect: it waits for the provider webhook.
4. Provider → `POST /v1/billing/webhooks/polar` (or `/lemonsqueezy`), raw JSON body.
5. `BillingService.handleWebhook`:
   - rejects a provider that is not the configured one;
   - verifies the signature in constant time **before parsing** (Standard Webhooks for Polar, `x-signature` hex for
     Lemon Squeezy);
   - inserts a `WebhookEvent`; a duplicate `(provider, externalId)` returns `{ received: true, duplicate: true }`;
   - normalizes the event (`planCode`, `interval`, `status`, period dates, subscription/customer ids);
   - finds the subscription by `orgId` or `providerSubscriptionId` and updates plan/status/period/provider;
   - appends `SubscriptionEvent` and an audit log;
   - marks the webhook `PROCESSED` (or `IGNORED`, `FAILED` with the error).
6. The panel calls `GET /v1/subscriptions/current`. `apiAccess` and higher quotas now apply immediately; existing API
   keys become usable.
7. **Upgrade/downgrade** is another checkout with the target plan. The webhook replaces `planId` on the same
   subscription. **Yearly** is selected by `interval=YEAR` and the matching product/variant env var.
8. **Cancellation**: `POST /v1/subscriptions/cancel`. With a real provider subscription it sets
   `cancelAtPeriodEnd=true` and keeps access until `currentPeriodEnd`; a manual/trial subscription is canceled
   immediately. `POST /resume` reverts the scheduled cancellation.
9. **Payment failure**: the provider maps to `PAST_DUE`. Reads stay available, writes are rejected by
   `EntitlementsGuard` with `402 SUBSCRIPTION_REQUIRED`; a later successful payment returns to `ACTIVE`.

Edge cases:

- A cancellation event with a future period end is persisted as `ACTIVE` + `cancelAtPeriodEnd=true`, so the UI can
  show "access until …" without losing the period.
- Events without an `orgId` attach through `providerSubscriptionId`; if neither is known the event is `IGNORED`.
- Invalid signatures return `502 BILLING_ERROR` and never write business state.

---

## 3. API key create / use / revoke

1. The org must be on a plan with `apiAccess` (Pro). The guard rejects API-key routes otherwise.
2. `POST /v1/api-keys` (ADMIN, session):
   - re-checks entitlements (`apiAccess`), the actor's verified email and `maxApiKeys`;
   - normalizes scopes (`WRITE` implies `READ` and `VERIFY_ONLY`; `VERIFY_ONLY` is exclusive);
   - generates `fk_<12 hex>_<24 random bytes base64url>`, stores only the prefix and
     `HMAC-SHA256(API_KEY_PEPPER, key)`;
   - returns the plaintext key exactly once and writes an audit entry.
3. A client calls the API with `x-api-key`. `AuthGuard` parses the prefix, loads the key, compares the HMAC in
   constant time, rejects revoked/expired keys and suspended organizations, and builds
   `{ kind: 'api_key', orgId, apiKeyId, scopes }`.
4. Scope enforcement: `@Scopes('WRITE')` accepts `WRITE` (and implies read/verify), `@Scopes('READ')` accepts `READ`
   or `WRITE`, `VERIFY_ONLY` only allows player checks. Session users are governed by their membership role instead.
5. `GET /v1/api-keys` never returns the secret. `GET /v1/api-keys/:id/usage` aggregates orders and player checks by
   day for the last N days.
6. `DELETE /v1/api-keys/:id` sets `revokedAt` immediately; in-flight requests with that key fail on the next call.
7. `POST /v1/api-keys/:id/rotate` revokes the old key and creates a replacement with the same scopes/expiry in one
   transaction, returning the new secret once and linking `rotatedFromId`.
8. On downgrade, `apiAccess` becomes false; the entitlements guard rejects API-key authentication for feature routes
   even if the key row still exists.

---

## 4. Name check (Neferbyte)

1. `POST /v1/player-checks { gameCode, playerId, server? }` with READ/WRITE/VERIFY_ONLY scope or a session.
   `server` is the zone id some games require (Mobile Legends).
2. Entitlements: the plan must include name verification and the game must be allowed for the org/plan.
3. Cache lookup `pc:v1:{gameCode}:{server|-}:{playerId}` in the cache port (Redis in production).
   - **Hit**: return the cached nickname with `cached: true`; **no quota consumed**; persist an audit row.
4. **Miss**: consume one `PLAYER_CHECK` unit with the atomic quota UPSERT. A missing quota returns
   `429 QUOTA_EXCEEDED` before any provider call.
5. Try lookup providers in priority order (Neferbyte; the fake provider in fake mode). Neferbyte is called as
   `GET /game-id-checker/{slug}/{playerId}[/{server}]` with `x-api-key`; only `success: true` counts as a hit,
   "can't find a username" is a confirmed miss, and quota/auth/maintenance errors are retried or surfaced instead of
   being cached as a missing player. A provider error falls through to the next; if every provider errored, return
   `502 UPSTREAM_ERROR` and record the attempt as `ERROR`. A missing `server` on a game that requires one returns
   `422 VALIDATION_ERROR`.
6. A hit is cached for `PLAYER_CHECK_CACHE_TTL_SECONDS` (default 24 h) and recorded as `SUCCESS`. A miss is recorded
   as `NOT_FOUND` and returned as `{ found: false, nickname: null }` (HTTP 200) so the panel can show "no player".
7. `GET /v1/player-checks` exposes history with the provider, cached flag and error code.

Order creation reuses this resolver with `consumeQuota=false` and `requireFound=true`: it never burns a second unit,
still benefits from the cache, and rejects an unknown player with `422 PLAYER_NOT_FOUND` **before** the `TOPUP` quota
is consumed.

---

## 5. Top-up from the panel

1. `GET /v1/catalog/games` → games selected by the org (or all, if nothing selected yet) and allowed by the plan.
2. `GET /v1/catalog/products?gameCode=FREE_FIRE` → cached products from `Product`, scoped to those games.
3. The user enters a player ID and presses "check": flow 4 resolves the nickname.
4. `POST /v1/orders` (session, ADMIN/MEMBER allowed):
   1. idempotency fast path on `(orgId, idempotencyKey)`; a replay returns the existing order;
   2. entitlements must allow writes; game/product/quantity must be valid (beta: quantity 1);
   3. the product currency must equal the wallet currency, otherwise `422 VALIDATION_ERROR`;
   4. player verification (cache-first, no extra quota, must exist);
   5. in **one transaction**: consume one `TOPUP` unit (atomic; limit 0 or exhausted → `429`), insert `Order` with
      the `costPrice`/`salePrice` snapshot and `quotaDay`, then debit the wallet with the conditional CAS. An
      insufficient balance rolls the order and the quota unit back (`409 INSUFFICIENT_FUNDS`, nothing written);
   6. enqueue `order.execute` **after commit**; audit `order.created`.
5. Worker: `PENDING → PROCESSING` with a conditional claim, call Shop2Topup outside the transaction, then:
   - `POST /orders/create` with `order_id` = a UUID derived from the order id (stable across retries, so a timeout
   never charges twice), `sub_category_id` = the product `item_id`, `requirements {player_id, server?}` and
   `expected_unit_price` = `costPrice` as the price guard;
   - `success` → `SUCCESS`, store `upstreamOrderId`, audit;
   - `failed` → definitive `FAILED` + one `REFUND_CREDIT` + quota release;
   - `refunded` → same as failed (the upstream already refunded our wallet);
   - `partial` → `RECONCILE_REQUIRED`, no automatic credit;
   - `pending` → stay `PROCESSING`, poll every 30 s until the provider window (expiry + margin), or settle via webhook.
6. Retryable transport/5xx errors return to `PENDING` and retry up to `ORDER_MAX_ATTEMPTS`; non-retryable errors
   (including `PRICE_INCREASED`, where nothing was spent upstream) are terminal `FAILED` and refund the reseller.
7. The panel polls `GET /v1/orders/:id` or lists history. An admin can `POST /v1/orders/:id/retry` only for a
   `FAILED` order that was not refunded; a refunded or `RECONCILE_REQUIRED` order is closed.
8. `GET /v1/dashboard/stats?range=today|7d|30d` returns totals, status breakdown, success rate, volume by currency,
   average order value and a daily series.

---

## 6. Top-up through the API (Pro)

Same business core as flow 5, with these differences:

1. Authentication is `x-api-key`; the key must have `WRITE` (which implies `READ`/`VERIFY_ONLY`).
2. `source=API` and `apiKeyId` are stored on the order and player check; usage shows up in
   `GET /v1/api-keys/:id/usage`.
3. Clients should send `Idempotency-Key` (or `idempotencyKey`). Retrying the same key returns `replayed: true` and
   never charges twice; concurrent duplicates are resolved by the unique constraint (`P2002` → replay).
4. The client can poll `GET /v1/orders/:id` or rely on its own webhook endpoint. Fondeo can additionally forward
   upstream callbacks through the signed route, but polling is the default fallback.
5. Errors use the same codes as the panel: `401` invalid/revoked key, `403` scope or plan, `429` quota/rate limit,
   `422` validation/player, `502` upstream.

---

## 7. Billing webhooks — idempotency and failure handling

- Signature verification happens on the raw body, before JSON parsing.
- `WebhookEvent(provider, externalId)` is unique; duplicates short-circuit.
- Processing errors mark the row `FAILED` with the message and return `502`, so the provider retries.
- A background reconciliation job is not included; the `FAILED` rows and the `SubscriptionEvent` timeline are the
  operational source for manual repair.
- All subscription transitions are append-only in `SubscriptionEvent`.

## 8. Top-up webhooks

- `POST /v1/webhooks/topup/shop2topup` with `X-Shop2Topup-Signature: sha256=<hex>` (HMAC-SHA256 of the raw body;
  a bare hex signature is still accepted) and `X-Shop2Topup-Event`.
- Payload is `{ event, timestamp, data }`, where `data` is the order object (`order_id`, `status: pending |
  completed | refunded | partial`). `webhook.test` deliveries are acknowledged and ignored.
- Events are de-duplicated on `order_id:status` in `WebhookEvent` and applied with `settleFromWebhook`. `refunded`
  refunds the reseller once (`PROCESSING → FAILED` or `SUCCESS → REFUNDED`), `partial` flags the order
  `RECONCILE_REQUIRED` without any credit, and `completed` settles `SUCCESS`.
- A settled order is never regressed by a late `pending` event, and an order already flagged `RECONCILE_REQUIRED` is
  only moved by an administrator (`POST /admin/orders/:id/resolve`) — never automatically refunded.
