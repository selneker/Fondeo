# Task: feat/sms-deposit-ingest (phase 1)

Source: `cahier-de-charge-2.md` §5/§6 row 3, `docs/PLAN-SMS-DEPOSIT-INGEST.md`.
Branch: `feat/sms-deposit-ingest` (from `main` = `fdfd228`).

## Goal
An authenticated gateway endpoint receives the dedicated phone's SMS, parses
MVola/Orange Money deposits, matches them to a pending mobile-money deposit
request, and files the result for manual review. **Phase 1 never credits
automatically**: an admin approves via the existing deposit-request route.

## Acceptance criteria
- `POST /v1/webhooks/sms/deposit` refuses a missing/wrong `X-SMS-Gateway-Secret` (401).
- Sender whitelist: only `Mvola` / `OrangeMoney` (normalized) are parsed; anything
  else is `IGNORED`, never credited.
- Idempotent: `(provider, transactionRef)` first, body SHA-256 fallback; a replay
  returns `{ duplicate: true }` and writes one event row.
- Matching: `PENDING` `MOBILE_MONEY` request, same operator, SMS `receivedAt` inside
  `[createdAt, expiresAt]`, normalized payer number equal.
  - exactly one strong candidate -> event `MATCHED` + linked `requestId`, **no wallet move**;
  - zero or several candidates -> event `REVIEW`;
  - unknown format -> event `UNKNOWN`;
  - non-whitelisted sender -> event `IGNORED`.
- Admin review queue: `GET /v1/admin/sms-events` (super admin), filter by `status`.
- Migration 9 matches the schema (`prisma migrate diff` = 0), full offline test suite green.

## Files
- `prisma/schema.prisma` + `prisma/migrations/9_sms_deposit_events/migration.sql`
- `src/config/app-config.ts`, `.env.example`
- `src/deposits/sms-parser.ts` (+ `sms-parser.spec.ts`)
- `src/deposits/sms-deposit.dto.ts`, `sms-gateway.guard.ts`, `sms-deposit.service.ts`,
  `sms-deposit.controller.ts`, `deposits.module.ts`
- `test/sms-deposit-ingest.e2e-spec.ts`
- `docs/ENDPOINTS.md`, `docs/PLAN-SMS-DEPOSIT-INGEST.md`

## Checklist
- [x] Branch from up-to-date `main`, clean tree
- [x] Schema + migration 9 + `prisma generate` + drift 0
- [x] Config `SMS_GATEWAY_SECRET` / `SMS_GATEWAY_IP_ALLOWLIST` + `.env.example`
- [x] Parser (MVola reçu/dépôt, Orange Trans Id, UNKNOWN otherwise) + unit tests
- [x] Gateway guard (constant-time secret, optional IP allowlist)
- [x] Ingest service (idempotency + matching, no credit) + controller
- [x] Admin `GET /admin/sms-events`
- [x] e2e tests (forged, replay, out-of-window, wrong number, strong/unknown, two candidates,
      isolation, no auto-credit)
- [x] `npm test` + `npm run test:e2e` + typecheck + lint + drift
- [x] Docs + PR + report

## Decisions taken alone
- Stores the "to validate" state as a linked `SmsDepositEvent(requestId)`, not a new
  `DepositRequestStatus` value: no enum migration to reverse, and the request stays
  approvable by the existing route.
- Weak (masked payer number) matching is **not** implemented: the founder confirmed the
  payer number is always displayed, so the strong number match is the rule. A message
  without a readable number parses as `UNKNOWN` and lands in the review queue.
- The webhook body is our own contract `{ sender, message, receivedAt? }`; the SMS
  forwarder app is not chosen yet, so its payload shape is not a given.

## Amount rule (added 2026-12-08)

- Mobile money requests now carry a **declared amount in Ar** (reuses
  `DepositRequest.expectedAmount`, with `currency = 'MGA'`): the create DTO requires
  `amount` for `MOBILE_MONEY` and rejects a non-integer.
- Received **≥ declared** is accepted (overpayment covers withdrawal fees); received
  **< declared** is refused. Enforced twice: the SMS match files it as
  `REVIEW/AMOUNT_BELOW_EXPECTED`, and `approve` returns 422 for an underpayment (and
  requires the declared currency).
- Exchange rate: `1 USD = 1 USDT = P2P.army rate`; the admin records the rate at
  approval (no live P2P.army integration in this branch — follow-up).

## Open question — resolved
- Real Orange + MVola layouts were provided on 2026-12-08 (numbers/references masked).
  Parsers now match those layouts exactly: first amount in Ar/MGA/Ariary, first phone
  number, `Trans Id` (Orange) / `Ref` (MVola) as reference. Anything else is `UNKNOWN`.
