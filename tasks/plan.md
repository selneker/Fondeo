# Implementation Plan: feat/order-wallet-debit

Source spec: `cahier-de-charge-2.md` §5/§6 (branch `docs/agent-brief`).

## Overview
Debit the prepaid wallet atomically with the order and the TOPUP quota, split the
upstream cost from the reseller sale price, refund exactly once on a definitive
upstream failure, and never auto-refund an ambiguous order. Beta quantity is 1.

## Architecture Decisions
- Order, quota and wallet debit live in one `$transaction`; the queue job is enqueued
  only after commit.
- `costPrice` (upstream) and `salePrice` (reseller) are persisted; `unitPrice` and
  `totalPrice` stay as deprecated aliases of `salePrice` to keep the API stable.
- A refund is one `WalletEntry` (`refType='order'`, `refId=order.id`, type
  `REFUND_CREDIT`), guarded by both the entry unique key and the order-status CAS.
- Final upstream states per the official docs: `completed`, `partial`, `refunded`;
  `failed` is a compatibility counter always 0. `partial` never auto-refunds.
- Provider expiry is configurable (`ORDER_PROVIDER_EXPIRY_MINUTES` + margin); the
  15-minute value is **not documented** by Shop2Topup, so it stays a default.
- Retry is refused once the order has been refunded or flagged for reconciliation.

## Task List

### Phase 1: Data + money core
- [ ] Task 1: schema/migration 6 (`costPrice`, `salePrice`, `quotaDay`, `quotaReleasedAt`)
- [ ] Task 2: `WalletService.assertCanDebit` + `QuotasService.day/release`
- [ ] Task 3: order creation transaction (debit + quota + order, enqueue after commit)

### Phase 2: Execution + refunds
- [ ] Task 4: extend `TopupStatus` with `refunded` / `partial`, map the adapter
- [ ] Task 5: definitive failure -> one refund + quota release; SUCCESS -> REFUNDED
- [ ] Task 6: `partial` and provider timeout -> `RECONCILE_REQUIRED`, no refund
- [ ] Task 7: admin `resolve` + reconcile list; retry refusal

### Phase 3: Currency + proof
- [ ] Task 8: seed/fake/fixtures/docs to USD; quantity cap 1
- [ ] Task 9: e2e/unit tests (concurrency, refunds, currency, reconcile, invariant)
- [ ] Task 10: docs + PR + independent review dossier

### Checkpoint: Complete
- [ ] `npm test` and `npm run test:e2e` green
- [ ] No wallet negative, one debit and one refund per order

## Risks and Mitigations
| Risk | Impact | Mitigation |
|------|--------|------------|
| Provider expiry unverified | Med | configurable default + no auto-refund without terminal `refunded` |
| Concurrent refund double credit | High | status CAS locks the order row; ledger unique key as second guard |
| Existing fixtures in EUR | Med | move seed/fake/fixtures to USD and update the assertions |
| Legacy FAILED orders without refund | Low | retry only refuses refunded/flagged orders; beta has no legacy data |

## Open Questions
- None open. The 20-minute Shop2Topup expiry is confirmed by the founder (still
  absent from the public FR/EN docs) and stays configurable.