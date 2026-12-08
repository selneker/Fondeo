# Plan + checklist: feat/deposit-requests

Source: `cahier-de-charge-2.md` §5 (dépôts) and §6 task 2.

## Goal
Let a reseller open a deposit request, and let an administrator credit it after
checking the payment. No automatic credit in phase 1.

## Decisions
- **Mobile money**: the reseller declares their own payer number + operator; the
  request is valid 60 min. A payer number is claimed by one organization at a time
  (`(operator, number)` unique). A second organization declaring it gets a `REVIEW`
  request, never a silent takeover.
- **USDT BEP20**: the reseller asks for an amount; the system adds a unique
  micro-amount suffix so one transfer can be identified. The request is valid 24 h.
  The Binance read-only check is out of this branch (no key, no real call here): the
  admin approves manually.
- **Credit** = amount received. `WalletService.deposit` keeps the original amount,
  currency and rate (Ar→USD proposed by the admin, editable). The request and the
  deposit are written in one transaction, so approval is atomic and idempotent.
- **Expiration** is lazy: a PENDING request past `expiresAt` becomes `EXPIRED` when
  read or approved. No new scheduler.
- **Isolation**: reseller routes scope by `orgId`; admin routes are super-admin only.

## Tasks
- [x] Migration 7: `DepositRequest`, `PayerNumber`, enums, indexes.
- [x] `WalletService.deposit(..., client?)` so approval is one transaction.
- [x] `DepositsModule`: service + reseller controller + admin controller + DTOs.
- [x] `POST/GET /wallet/deposit-requests` (reseller cancel deferred: an admin rejects).
- [x] `GET /admin/deposit-requests`, `POST .../:id/approve`, `POST .../:id/reject`,
      `GET /admin/payer-numbers`, `DELETE /admin/payer-numbers/:id`.
- [x] Unique USDT amount with collision retry; 60 min / 24 h expiry.
- [x] Payer-number conflict -> `REVIEW`.
- [x] e2e: mobile money, USDT, expiry, conflict, approve/reject, duplicate approve,
      isolation, authorization.
- [x] `npm test`, `npm run test:e2e`, typecheck, lint; PR.

## Risks
| Risk | Mitigation |
|---|---|
| USDT suffix collision | retry a few times, then 409 |
| Approve called twice | request status CAS + `WalletDeposit.reference` unique |
| Payer number moved silently | unique claim + `REVIEW` on conflict |
| Real Binance/MVola call | none: manual approval only in this branch |