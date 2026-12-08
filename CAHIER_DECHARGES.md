---
title: Cahier des charges – Agent backend – Semaine 1
created: 2026-12-07
period: 2026-12-07 → 2026-12-13
tags: [fondeo, agent, cahier-des-charges]
---

# Cahier des charges – Agent backend – Semaine 1 (7 → 13 déc. 2026)

Liens : [[Fondeo-Plan-et-Calendrier]] · [[fondeo-assistant-technique]]

## 0. À coller au début de CHAQUE nouvelle session de l'agent

```
Lis le cahier des charges ci-dessous en entier, puis :
1. Exécute `git status`, `git branch --show-current`, `git log --oneline -5`. Ne refais pas l'analyse complète du dépôt.
2. Lis le BLOC DE REPRISE que je te donne ci-dessous. Il fait foi sur ce qui est fait.
3. Reprends à la première case non cochée. Écris d'abord le plan + la checklist de cette tâche, attends mon accord.
[coller ici le dernier bloc de reprise]
```

## 1. Règles permanentes

1. **Jamais de travail sur `main`.** Une branche par tâche (`feat/`, `fix/`, `chore/`, `test/`, `docs/`), créée depuis `main` à jour, arbre propre (`git status` vide).
2. **Plan écrit + checklist AVANT toute exécution.** Tu attends mon accord. Exception : une tâche dont le plan est déjà approuvé ci-dessous (T1, T2).
3. Une branche = une tâche terminée : `npm test` vert, pull request ouverte, **jamais de fusion de ta part**. Après ma fusion, tu supprimes la branche en local et à distance.
4. Commits au format Conventional Commits.
5. **Aucun secret** affiché, journalisé ou commité. `.env` jamais versionné. Noms de variables seulement.
6. **Aucun appel réel** impliquant de l'argent (Shop2Topup, Binance, MVola, tout paiement). Adaptateurs simulés. Si un appel réel est nécessaire : tu me demandes avec le montant exact.
7. **Aucune action sur une base de production.** Lecture seule sur tout ce qui n'est pas local ou jetable.
8. **Pas de devinette.** Tout fait = fichier + fonction. Sinon « NON VÉRIFIÉ ».
9. Une faille trouvée : tu **t'arrêtes**, tu décris (route, scénario, gravité : critique / haute / moyenne / basse) et tu ne la corriges pas en silence.
10. Blocage de plus de 15 minutes : tu t'arrêtes et tu me poses la question.
11. **Efficacité** : ne refais pas ce qui est déjà fait, ne relis pas tout le dépôt à chaque session, ne propose pas de refonte. Une commande lourde à la fois.

## 2. Format du rapport (fin de chaque tâche)

- Checklist cochée, avec ce qui n'a PAS été fait et pourquoi.
- Preuves : résultat de `npm test` (suites / tests), liens vers PR.
- Risques restants.
- **BLOC DE REPRISE** (10 lignes max) : branche courante, dernier commit, tâches terminées (T0…), tâche en cours + prochaine case, blocages, décisions prises, commandes que le fondateur doit lancer.

## 3. Tâches, dans l'ordre

### T0 – Triage Git (avant tout)
- Branche `docs/cloudflare-deployment` : dis-moi ce qu'elle contient (fichiers, commits) et si elle est poussée. **Ne la supprime pas.**
- Vérifie que `main` est propre et à jour avec `origin/main`.
- **Fini quand** : rapport de 10 lignes sur l'état des branches.

### T1 – `chore/prisma-baseline-migration` (plan APPROUVÉ)
- Décisions : niveau 2 = PostgreSQL local jetable (cluster en `/tmp`, détruit ensuite) ; aucune base existante à baseliner (**à confirmer par le fondateur**) ; `prisma format` hors périmètre.
- Suivre ton plan et ta checklist déjà rendus (migration `0_init`, `migration_lock.toml`, doc de procédure, README corrigé).
- **Fini quand** : `migrate deploy` réussi sur base vide, diff de non-dérive = 0, `npm test` vert, PR ouverte.

### T2 – `test/tenant-isolation-and-admin-authz` (plan APPROUVÉ)
- Décisions : fondateur lance `sudo dnf install -y postgresql postgresql-server` ; cluster jetable en `/tmp` + `prisma db push` ; `npm run test:e2e` **échoue explicitement** sans base.
- Ajouts demandés au plan : (a) la réponse ne doit pas révéler l'existence d'une ressource d'une autre organisation (404 et non 403 pour une ressource étrangère) ; (b) créer une commande pour un jeu non activé dans l'organisation est refusé ; (c) les compteurs de quota d'une organisation ne bougent pas quand une autre commande.
- **Fini quand** : les 8 points + ajouts verts, aucune modification de `src/`, cluster supprimé, rapport avec failles éventuelles.
- **Cette tâche bloque toute invitation de revendeur.**

### T3 – `chore/plan-prices-usd`
- Prix du seed : Starter **4,99 USD**, Pro **9,99 USD** par mois (aujourd'hui en EUR : 19,90 / 49,90). Devise du plan : USD. Essai inchangé (14 jours).
- Panel (`fondeo.html` ou source du front) : devise par défaut `EUR` → `USD`.
- **Fini quand** : seed passe, tests verts, le panel affiche des montants en USD. Aucun changement de quotas.

### T4 – `fix/landing-madagascar` (textes validés par le fondateur)
- Propose les textes AVANT de modifier : (1) retirer les faux témoignages (Abidjan, Dakar, Douala) ; (2) mentionner Madagascar et l'Ariary ; (3) afficher « Tarif de bêta : Starter 4,99 $ / Pro 9,99 $, peut évoluer » ; (4) corriger « API Keys illimitées » en « jusqu'à 10 clés » ; (5) retirer les jeux non prouvés (liste réelle = catalogue synchronisé) ; (6) supprimer les prix en « F ».
- Le fondateur approuve le texte, puis tu modifies.
- **Fini quand** : plus aucune mention d'Abidjan/Dakar/Douala ni de « F » comme monnaie.
- A0 (lecture seule, en attente) : la clé Shop2Topup est absente de l'environnement de l'agent. La page revendeur annonce **500+ jeux** ; à confronter au catalogue réel avant d'élargir la liste. Tant que A0 n'est pas faite : seuls Free Fire, Mobile Legends, PUBG Mobile + « liste complète dans le panel » (PR #11).

### T4b – `test/seed-plan-pricing` (après T4)
- Un test qui valide les prix, la devise et l'essai de 14 jours du seed. Plan et checklist d'abord.
- Signaler l'incohérence : TRIAL a `maxGames: 4` mais seuls **3** jeux sont `trialAllowed` (`prisma/seed.ts`).

### T5 – `chore/versioning-and-ci`
- Plan d'abord : release-please vs semantic-release, avec avantages/inconvénients ; recommandation.
- `/health` expose version + SHA du commit.
- CI GitHub Actions : `npm ci`, typecheck, `npm test` à chaque pull request. Le plan dit comment gérer `test:e2e` (base nécessaire).
- **Fini quand** : une PR de test montre la CI verte.

### T6 – `feat/manual-billing-provider`
- Problème : la production exige aujourd'hui les identifiants Polar/Lemon Squeezy pour démarrer. La bêta encaisse manuellement.
- Ajoute un fournisseur `manual` : l'abonnement est activé par un super-admin après paiement vérifié, avec journal d'audit. Ne touche pas au code Polar/Lemon Squeezy.
- **Fini quand** : `BILLING_PROVIDER=manual` démarre en production sans identifiants tiers (test de config), activation admin testée.

### T7 – `docs/deploy-runbook` (préparation, sans déployer)
- Livre un runbook : variables d'environnement par environnement (noms), services nécessaires (API Node, PostgreSQL, Redis), vérifications de démarrage, `migrate deploy`, `/health` et `/health/ready`, rotation des secrets, sauvegarde/restauration, retour arrière.
- Rappelle les contraintes de production déjà dans le code : Redis/BullMQ obligatoires, mode simulé refusé, secrets requis.
- Liste les questions à poser à l'hébergeur : IP sortante fixe, sauvegardes, Redis inclus, cookies/domaine.
- La clé Shop2Topup est restreinte par **liste d'IP** : l'hôte doit avoir une **IP sortante fixe**, à déclarer chez Shop2Topup (déjà noté dans `docs/DEPLOYMENT.md`, PR #3).
- Préciser la **version PostgreSQL cible de l'hébergeur** (le dépôt est vérifié sur 18.3 uniquement, cible annoncée 15+) et que **le seed se lance séparément** après `migrate deploy` : les prix des plans vivent dans `prisma/seed.ts`, pas dans les migrations.
- **Fini quand** : le fondateur peut déployer en suivant le runbook sans aide. **Le déploiement réel attend le choix de l'hébergeur.**

### T8 – Plan seul : `feat/wallet-ledger` (aucun code cette semaine)
- Rends un plan : tables, types d'écritures, invariants, tests prévus, effort S/M/L.
- Règles produit déjà décidées : solde interne en USD ; grand livre en ajout seul (jamais de mise à jour de solde) ; 1 USDT = 1 USD au départ ; arrondi vers le bas à 6 décimales ; aucun solde négatif ; clés d'idempotence uniques ; séparation `costPrice` / `salePrice` ; règle de solvabilité (somme des soldes ≤ fonds détenus) ; alerte de solde bas.
- Points à intégrer au plan : (a) **devise des produits** — le seed crée les produits en `EUR` (`prisma/seed.ts`) alors que Shop2Topup peut renvoyer `USD` (`src/integrations/shop2topup/shop2topup.client.ts`, `currencyFor` retourne `USD` par défaut) ; (b) **mélange de devises** dans `src/orders/dashboard.service.ts`, `stats()` : `successVolume` et `averageOrderValue` additionnent toutes les devises et le panel les formate avec sa devise par défaut ; (c) **remboursements amont** recrédités sur le solde interne ; (d) **validation de joueur** — comparer Shop2Topup et Neferbyte (couverture, prix, conditions), sans rien changer ; (e) **taux de change P2P.army** — API publique ou non, conditions, repli sur le dernier taux connu et taux manuel admin.
- Le plan doit inclure des tests d'isolation (solde, dépôts, crédit admin) et un **test de concurrence sur le débit** (jamais de solde négatif).
- **Fini quand** : plan approuvé. Le code est prévu en semaine 2.

## 4. Hors périmètre cette semaine

Intégration Binance, écran admin « dépôts à créditer », plan « Fun », PAPI / FIVEONEPAY / API MVola, `prisma format`, refonte de la stack, nouvelles fonctionnalités non listées.

## 5. Objectifs de calendrier (cibles, pas des promesses)

| Jours | Tâches |
|---|---|
| 7–8 déc. | T0, T1, T2 |
| 9 déc. | T2 (fin), T3 |
| 10 déc. | T5, T6 |
| 11 déc. | T4, T7, T8 (plan) |
| 12–13 déc. | Marge, corrections, fusions, rapport de semaine |

Si une tâche dépasse sa date de plus d'une demi-journée, l'agent le signale et propose ce qu'on retire.
