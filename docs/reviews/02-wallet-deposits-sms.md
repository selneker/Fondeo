# Lot b — wallet, dépôts, ingestion SMS

PR concernées : #21 (`feat/wallet-ledger`), #32 (`fix/wallet-org-scoped-idempotency`),
#35 (`feat/deposit-requests`), #38 (`feat/sms-deposit-ingest`),
#39 (`feat/wallet-ui`). Toutes fusionnées sans revue.

## Fichiers

- `src/wallet/wallet.service.ts` (`summary`, `depositInstructions`, `assertCanDebit`,
  `entries`, `deposits`, `totals`, `deposit`, `adjust`, `credit`, `debit`)
- `src/wallet/wallet.controller.ts`
- `src/deposits/deposit-requests.service.ts` (`request`, `approve`, `reject`,
  `listPayerNumbers`, `releasePayerNumber`, `listAll`)
- `src/deposits/sms-deposit.service.ts` (`ingest`, `list`), `src/deposits/sms-parser.ts`,
  `src/deposits/sms-gateway.guard.ts`, `src/deposits/admin-deposits.controller.ts`
- `prisma/schema.prisma` : `Wallet`, `WalletEntry`, `WalletDeposit`, `PayerNumber`,
  `DepositRequest`, `SmsDepositEvent` ; migrations 2, 3, 5, 7, 9
- Front (PR #39) : écrans wallet/admin dans `frontend/index.html`
- Tests : `test/wallet-ledger.e2e-spec.ts`, `test/deposit-requests.e2e-spec.ts`,
  `test/sms-deposit-ingest.e2e-spec.ts`, `test/wallet-deposits-admin.e2e-spec.ts`,
  `src/deposits/sms-parser.spec.ts`, `src/wallet/wallet.service.spec.ts`

## Invariants à vérifier (cahier §5)

1. Grand livre **en ajout seul** ; jamais de solde négatif.
2. Idempotence du ledger **portée par l'organisation** (#32) : une même
   référence ne crédite qu'une fois par organisation.
3. `Decimal(18,6)`, arrondi **vers le bas**.
4. Dépôt mobile money : `request` ouvre une **fenêtre de 60 min** ; un numéro
   payeur ne peut être actif que pour **une seule organisation** à la fois.
5. Dépôt USDT : **montant unique**, validité 24 h.
6. **Premier dépôt toujours manuel** ; phase 1 = aucun crédit automatique ;
   l'admin approuve. Crédit = montant **reçu** (un surpaiement est accepté, un
   sous-paiement refusé).
7. SMS : expéditeur **whitelisté** (Mvola / OrangeMoney) ; secret de passerelle
   requis ; idempotence `(opérateur, référence)` puis empreinte du corps ;
   format Orange (Trans Id) et MVola (reçu / dépôt) ; numéro payeur masqué →
   correspondance « faible » = revue manuelle ; format inconnu = `UNKNOWN`.
8. Un SMS hors fenêtre ou d'un mauvais numéro → **revue manuelle**, jamais
   perdu, jamais crédité.
9. Isolation stricte entre organisations ; la file SMS n'est visible que du
   super-admin.

## Scénarios d'entrelacement à tenter

- Deux `approve` concurrents sur le même dépôt → un seul crédit.
- `approve` pendant que la fenêtre de 60 min expire → refus, pas de crédit.
- Deux organisations déclarent le même numéro payeur → la seconde en revue.
- Rejeu d'un SMS Orange avec référence identique mais corps différent → une
  seule ligne, un seul crédit potentiel.
- Deux SMS candidats dans la fenêtre → revue, zéro crédit automatique.
- `releasePayerNumber` puis un nouveau `request` d'une autre org sur le même
  numéro → autorisé, isolation conservée.
- Crédit puis nouvelle référence identique dans une **autre** organisation →
  crédité (idempotence par org), et dans la **même** org → refusé.
- Webhook SMS avec mauvais secret / expéditeur non whitelisté → 401/ignoré,
  aucune écriture.

## Ce que la revue doit dire

Par invariant : prouvé / partiel / non prouvé. Signaler tout crédit possible
sans approbation humaine en phase 1, toute parade d'idempotence contournable,
toute fuite inter-organisations (lecture d'un dépôt/SMS d'une autre org), et
tout chemin où un SMS mal formé pourrait créditer. **Ne rien corriger.**