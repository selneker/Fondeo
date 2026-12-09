# Lot a — commandes, exécution, réconciliation

PR concernées : #27 (`fix/order-settlement-cas`), #28 (`fix/order-polling-recovery`),
#29 (`fix/idempotency-delivery-fields`), #34 (`feat/order-wallet-debit`),
#37 (`fix/order-refund-without-upstream-id`). Toutes fusionnées sans revue.

## Fichiers

- `src/orders/orders.service.ts` (`create`, `list`, `get`, `retry`)
- `src/orders/order-execution.service.ts` (`execute`, `poll`, `reconcileStuckOrders`, `resolve`, `settleFromWebhook`, `requireSettled`)
- `src/orders/orders.controller.ts`, `src/orders/orders.dto.ts`
- `src/wallet/wallet.service.ts` (`debit`, `credit`) — appelé depuis les commandes
- `src/quotas/quotas.service.ts` (`consume`, `release`, `peek`)
- `prisma/schema.prisma` : `Order`, `Wallet`, `WalletEntry`, `QuotaUsage`, enum `OrderStatus`
- Tests : `src/orders/order-execution.spec.ts`, `src/orders/orders.service.spec.ts`,
  `src/wallet/wallet.service.spec.ts`, `test/order-wallet-debit.e2e-spec.ts`

## Invariants à vérifier (cahier §5)

1. Débit + quota + création de commande dans **une seule** transaction ; une
   commande refusée ne doit rien débiter.
2. `order_id` fournisseur = clé d'idempotence ; rejouer la même clé ne débite
   qu'une fois.
3. `PRICE_INCREASED` → un seul recrédit (rien n'est parti chez le fournisseur).
4. Échec définitif amont → un seul recrédit, jamais deux.
5. `partial` → `RECONCILE_REQUIRED`, **jamais** de recrédit automatique.
6. `RECONCILE_REQUIRED` et `POLL_TIMEOUT` internes → jamais de recrédit auto.
7. Un état terminal `refunded` venant du fournisseur autorise le recrédit.
8. `retry` **refusé après remboursement**.
9. Quota libéré une seule fois, sur le jour de création (`quotaDay`).
10. Chaque écriture de statut est conditionnée à l'état courant (CAS).
11. Un recrédit ne part jamais pour une commande sans `upstreamOrderId` **sauf**
    échec/`PRICE_INCREASED` confirmés localement (#37).
12. Isolation stricte entre organisations (recrédits et soldes).

## Scénarios d'entrelacement à tenter

- Deux `poll` concurrents + un webhook `refunded` sur la même commande →
  combien de recrédits ? (le test e2e « credits once when a webhook, two polls
  and the reconciler race » existe : le rejouer et vérifier qu'il échoue si on
  retire le CAS).
- Webhook `refunded` **tardif** sur une commande déjà `FAILED`/remboursée →
  aucun second crédit.
- `reconcileStuckOrders` pendant un `poll` actif → pas de double transition.
- Deux `retry` concurrents après un `refunded` → refus attendu, aucun débit.
- `create` avec solde exactement suffisant pour k commandes concurrentes →
  exactement k passent.
- Annulation/refund sans `upstreamOrderId` pour une commande jamais exécutée →
  un seul recrédit, pas d'erreur « id manquant ».
- Changement de jour (`quotaDay`) pendant une commande → quota libéré sur le bon
  jour, une seule fois.

## Ce que la revue doit dire

Par invariant : prouvé / partiel / non prouvé, avec le test ou la ligne.
Signaler toute écriture de statut sans garde d'état, tout recrédit sans
idempotence, tout chemin où un `poll` tardif peut repasser une commande déjà
terminale. **Ne rien corriger.**