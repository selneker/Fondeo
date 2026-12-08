# TODO: feat/order-wallet-debit

- [x] Migration 6 + `prisma generate` + drift 0
- [x] `costPrice` / `salePrice` / `quotaDay` / `quotaReleasedAt`
- [x] `wallet.assertCanDebit`, `quotas.consume` returns day, `quotas.release`
- [x] `OrdersService.create`: currency check 422, balance pre-check 409, one transaction
- [x] enqueue `order.execute` only after commit
- [x] `ORDER_MAX_QUANTITY=1` (configurable)
- [x] `expectedUnitPrice = costPrice`
- [x] definitive failure -> one `REFUND_CREDIT` + quota release
- [x] `SUCCESS -> REFUNDED` on upstream refunded -> one `REFUND_CREDIT`
- [x] `partial` + provider timeout -> `RECONCILE_REQUIRED`, no refund
- [x] admin `POST /admin/orders/:id/resolve` + `GET /admin/orders/reconcile`
- [x] retry refused after refund / on flagged order
- [x] seed/fake/fixtures/docs USD
- [x] tests: concurrency k, two refunds, webhook+poll, invariant, isolation, idempotency,
      reconcile never refunded, currency, price increase, retry, partial
- [x] `npm test` + `npm run test:e2e`
- [x] docs + PR + review dossier