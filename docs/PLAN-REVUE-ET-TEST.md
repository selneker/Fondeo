---
title: Plan — revue de code puis tests (lots wallet / invites / trust-proxy)
created: 2026-12-08
tags: [fondeo, agent, plan, revue, test]
---

# Plan — revue de code puis tests

> **Plan seul.** Aucun code écrit, aucun test lancé. La **revue de code précède** les tests.

## 0. Contexte

Quatre lots sont implémentés et poussés, **aucun fusionné** (`main` = `a69b684`) :

| PR | Branche | Base | Commit | Sujet |
|---|---|---|---|---|
| #21 | `feat/wallet-ledger` | `main` | `594d8c9` | Wallet + grand livre, débit CAS, idempotence |
| #22 | `feat/wallet-deposits-admin` | `feat/wallet-ledger` | `263b775` | Dépôts admin + solde Shop2Topup |
| #23 | `feat/beta-invites` | `main` | `21abe02` | Inscription sur invitation + liste d'attente (API) |
| #24 | `fix/trust-proxy-hops` | `main` | `035ec18` | `TRUST_PROXY_HOPS` (entier) |

Fusion séquentielle déjà mesurée (worktrees jetables) : **#21+#22+#24** fusionnent sans conflit ; **#23** entre en conflit avec #21/#22 (7 fichiers) ; **#24** entre en conflit avec #23 (1 fichier). #21 et #23 créent chacun un dossier de migration préfixé **`2_`**.

## 1. Phase 1 — Revue de code (AVANT tout test)

But : trouver bugs, failles, erreurs d'argent et incohérences de schéma **avant** de tester, pour ne pas tester du code qu'on va changer.

**Périmètre** : le diff complet de chaque lot + les interactions (schéma, module racine, admin, docs).

**Méthode** : lire le diff fichier par fichier (`git diff main...<branche>`), pas seulement les lignes chaudes.

**Grille de revue**
- **Argent** : arrondi vers le bas à 6 déc. ; jamais de solde négatif ; idempotence `(refType, refId, type)` ; unicité de la référence de dépôt ; conversion devise→USD avec taux enregistré.
- **Schéma / migrations** : `Decimal(18,6)`, index, `@@unique`, FK `onDelete`, dérive nulle, **préfixes de migration non dupliqués**.
- **Sécurité** : code d'invitation haché, erreurs génériques (pas de fuite), rate limit, `@SuperAdmin`, aucun secret, `trust proxy` non usurpable.
- **Isolation** : toute requête filtrée par `orgId` (wallet, entrées, dépôts) ; admin par `:id`.
- **Cohérence** : `prisma generate` à jour ; `tsc` / `eslint` / tests verts.
- **Contrats** : routes, statuts HTTP, DTO zod, montants sérialisés en chaîne (6 déc.).

**Points déjà connus, à confirmer et classer**
1. Fusions : conflits #23↔#21/#22 et #24↔#23 → rebase avant fusion.
2. Migration : `2_beta_invites` et `2_wallet_ledger` partagent le préfixe `2_` → renuméroter.
3. `refType` : valeurs libres (`deposit`, `adjustment`) → figer la liste.
4. `GET /account` Shop2Topup : noms de champs **NON VÉRIFIÉS** (solde `null` si le format diffère).
5. `TRUST_PROXY_HOPS` : valeur réelle à mesurer au premier déploiement.
6. Liste d'attente : purge auto 30 j non implémentée (aucun planificateur dans le projet).
7. **Hors de ces lots** (rappel `order-wallet-debit`) : débit de commande + quota + commande en une transaction, job de reprise des `PENDING`, remboursements, `POLL_TIMEOUT` → « à réconcilier », `costPrice`/`salePrice` sur `Order`, refus si devise produit ≠ devise wallet.

**Sortie** : un rapport de revue. Chaque constat classé **critique / haute / moyenne / basse**, avec fichier + fonction, et une décision par constat (corriger dans le lot, assumer + documenter, ou bloquer). **Aucune correction hors cahier sans accord.**

**Règle bloquante** : un constat **critique** (argent, sécurité, perte de données) **bloque la phase test** jusqu'à décision.

## 2. Phase 2 — Préparation de l'environnement de test

- Choisir la base de test : **lot par lot** (comme aujourd'hui) et/ou **intégré** (après rebase/fusion). L'intégré est requis avant toute mise en production.
- PostgreSQL **jetable** (`initdb` + `pg_ctl` dans `/tmp`, port haut), base dont le nom finit par `_test`.
- `prisma migrate deploy`, puis `prisma migrate diff --exit-code` (dérive attendue = 0), puis `npm run db:seed`.
- **`npx prisma generate` après chaque changement de branche** — leçon du jour : un client Prisma périmé a fait échouer 4 suites e2e sur un arbre sain.
- Variables : `NODE_ENV=test`, `INTEGRATIONS_MODE=fake`, `CACHE_DRIVER=memory`, `QUEUE_DRIVER=memory`, `TEST_DATABASE_URL`.
- Une commande lourde à la fois ; suites longues en arrière-plan.

## 3. Phase 3 — Tests

### 3.a Par lot (verts aujourd'hui, à re-exécuter après tout changement)
- #21 : `npm test` 21/97, e2e 7/17 — débit concurrent, isolation, double référence.
- #22 : 21/101, e2e 8/22 — dépôt MGA→USD, référence dupliquée 409, ajustement.
- #23 : 20/96, e2e 7/18 — code à usage unique en concurrence, expiré/révoqué/e-mail.
- #24 : 21/98, e2e 6/13 — X-Forwarded-For 0 / 1 / 2 sauts.

### 3.b Intégré (après rebase / fusion)
1. Migrations : séquence complète sur base vide ; `migrate diff --exit-code` = 0 ; **aucun préfixe dupliqué**.
2. `npm run build` = 0, `tsc --noEmit` = 0, `eslint` = 0.
3. `npm test` + `npm run test:e2e` complets : **zéro nouvel échec** (comparer les ensembles `FAILED`/`ERROR` avec `main`).
4. Flux de bout en bout (HTTP, base jetable) :
   - **inscription invitée** (code à usage unique) → cohorte copiée ; rejouer le code → refus **générique** ;
   - **dépôt admin** (référence unique + devise + taux) → solde crédité = montant USD **arrondi vers le bas** ; même référence → 409 ;
   - **débit concurrent** → solde jamais négatif, N réussites exactement ;
   - **isolation** : l'org B ne voit ni le solde ni le journal de l'org A ;
   - **trust proxy** : avec `TRUST_PROXY_HOPS=0/1/2`, l'`ip` enregistrée (session / audit) ignore une entrée `X-Forwarded-For` **usurpée en tête**.

### 3.c Non testable ici → à marquer **NON VÉRIFIÉ**
- Rendu du panel (pas de navigateur) → `beta-invites-ui` / `wallet-ui`.
- `GET /account` Shop2Topup réel ; tout appel monétaire réel (interdit).
- Déploiement Railway → `docs/deploy-railway`.

### Critères d'acceptation
- Dérive de migration = 0 ; build / tsc / eslint = 0.
- `npm test` et `test:e2e` verts, ou **zéro nouvel échec** vs `main` avec les deux ensembles cités.
- Les 5 scénarios ci-dessus passent avec les chiffres attendus.
- Aucun secret dans les diffs ; aucun numéro / nom issu des échantillons SMS recopié.

## 4. Phase 4 — Rapport de test
Preuves mesurées (suites / tests), deltas vs base, échecs avec leur lien au diff, points **NON VÉRIFIÉS**, blocages, et ce que le fondateur doit fournir (ex. réponse réelle de `GET /account`).

## 5. Ordre et décisions
1. Revue de code → décision sur chaque constat.
2. Corrections des constats acceptés (branches dédiées, jamais hors cahier).
3. Tests par lot, puis intégrés.
4. Rapport + bloc de reprise.
L'agent **ne fusionne jamais** ; il prépare les rebases (#23, #24) **sur demande**.

## 6. Hors de ce plan
`order-wallet-debit`, `wallet-ui`, `beta-invites-ui`, `sms-deposit-ingest` (demain) ; `docs/deploy-railway`.
