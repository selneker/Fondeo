---
title: Cahier des charges – Agent backend – v2
created: 2026-12-08
replaces: Cahier-des-charges-agent-semaine-1
tags: [fondeo, agent, cahier-des-charges]
---

# Cahier des charges – Agent backend – v2

Liens : [[Fondeo-Plan-et-Calendrier]] · [[fondeo-assistant-technique]]

## 0. À coller au début de CHAQUE session

```
Lis ce cahier en entier. Puis : git status, git branch --show-current, git log --oneline -5 (ne refais pas l'analyse complète du dépôt). Lis le BLOC DE REPRISE ci-dessous : il fait foi. Reprends à la première case non cochée de la file de tâches (§6). Écris le plan + la checklist, puis exécute sans attendre d'autre accord SI la tâche est marquée « GO » et que ton plan respecte ce cahier. Ne t'arrête que dans les cas « STOP » du §2.
[coller ici le dernier bloc de reprise]
```

## 1. Règles permanentes

1. Jamais sur `main`. Une branche par tâche, créée depuis `main` à jour. Avant toute modification : `git branch --show-current` et `git log -1 --oneline`.
2. Plan + checklist avant chaque branche. Une PR par branche. **Tu ne fusionnes jamais.**
3. Commits au format Conventional Commits. `npm test` et `npm run test:e2e` verts avant la PR.
4. Pour un bug : d'abord un test qui ÉCHOUE et le prouve, puis le correctif.
5. Aucun secret affiché, journalisé, commité. `.env` jamais versionné. Noms de variables seulement.
6. **Données personnelles** : n'écris jamais de numéro de téléphone, de nom complet ni de SMS brut dans un fichier, un test, un commit ou un rapport. Utilise des valeurs fictives.
7. Pas de devinette. Tout fait = fichier + fonction, ou citation de la documentation officielle. Sinon « NON VÉRIFIÉ ».
8. Une faille ou un bug hors cahier : décris-le (route, scénario, gravité), ne le corrige pas sans accord, sauf s'il bloque ta tâche.
9. Fin de chaque branche : rapport (checklist cochée, ce qui n'est pas fait et pourquoi, preuves, risques) + BLOC DE REPRISE de 10 lignes.

## 2. Autonomie : qui décide quoi

**Tu décides seul, tu notes ta décision dans le rapport** : nommage, structure du code, tests supplémentaires, messages d'erreur, documentation, refactorings locaux de ta propre branche, choix d'un détail technique non décrit ici qui respecte les principes du §3.

**Tu décides et tu informes (le fondateur peut contredire à la relecture de la PR)** : valeurs par défaut de configuration, libellés de l'interface, découpage d'une tâche en plusieurs commits.

**STOP : tu t'arrêtes et tu demandes au fondateur** :
- tout appel réel qui peut dépenser ou déplacer de l'argent (Shop2Topup `/orders`, Binance, MVola, Orange) ;
- toute clé ou tout secret réel ;
- une migration destructive (DROP, suppression de données) ;
- l'exposition publique du service ;
- une dépendance payante ou un nouveau compte ;
- un conflit entre ce cahier et la documentation officielle d'un fournisseur ;
- un changement de périmètre (une tâche hors file).

**Tu n'attends jamais un tiers** (conseiller, revue externe) pour avancer : si une question n'est pas tranchée, applique le §3, écris la question et ta réponse par défaut dans le rapport, et continue. Seule exception : la revue indépendante des PR qui touchent l'argent, qui est lancée par le fondateur avant fusion.

## 3. Principes de décision (dans cet ordre)

1. **Ne jamais perdre ni dépenser de l'argent à tort.** En cas de doute, le système refuse ou envoie en revue manuelle ; il n'invente pas.
2. **Prouvable par un test**, y compris en concurrence.
3. **Le plus simple qui marche pour la bêta** (3 à 10 revendeurs).
4. **Réversible** : préfère un changement qu'on peut annuler.
5. **Aucune dépendance payante** ni nouveau service sans accord.

## 4. Faits externes (sources officielles, sauf mention)

**Shop2Topup** (doc lue par l'agent) : devise USD (montants en chaînes décimales à 6 décimales) ; `order_id` = clé d'idempotence (rejouer renvoie la commande d'origine) ; `expected_unit_price` : si le prix a augmenté, `PRICE_INCREASED` et rien n'est débité ; états terminaux : `completed`, `partial`, `refunded` ; `failed/processing/retrying` valent toujours 0 ; aucun champ « montant total remboursé » ; `GET /account` → `account.wallet` ; pas de sandbox.
**Annoncé par le fondateur, NON VÉRIFIÉ** : une commande non terminée expire côté Shop2Topup après environ 15 minutes et est annulée/remboursée automatiquement. Cherche-le dans la doc officielle et cite-la.
**Binance** : clé en lecture seule, sans restriction d'IP (les retraits exigent la restriction d'IP, donc cette clé ne peut pas retirer).
**Neon gratuit** : 1 Go, 100 heures de calcul par mois, la base s'endort après 5 minutes d'inactivité.
**Render gratuit** : le service web s'endort après 15 minutes sans trafic (réveil d'environ 1 minute), 750 heures par mois partagées entre tous les services gratuits de l'espace de travail, système de fichiers éphémère ; **Redis (Key Value) gratuit en mémoire seulement : les données sont perdues à chaque redémarrage**.
**Hébergement bêta** : Cloudflare Pages (panel + landing) + Render gratuit (API + worker) + Neon gratuit (base) + Redis gratuit de Render. Passage à un VPS quand deux revendeurs paient. Pas de Workers, R2 pour les files, Next.js ni réécriture.

## 5. Décisions produit (bêta)

- **Prix** : Starter 4,99 $, Pro 9,99 $ par mois, USD, activation manuelle par l'admin (`BILLING_PROVIDER=manual`), annuel masqué.
- **Wallet** : USD, `Decimal(18,6)` arrondi vers le bas, complément de l'abonnement, pas de marge (prix de vente = prix de revient, deux champs conservés), jamais négatif, grand livre en ajout seul.
- **Commandes** : débit + quota + commande en une transaction ; échec amont définitif = un seul recrédit ; `PRICE_INCREASED` = recrédit (le revendeur avait été débité, rien n'est parti chez le fournisseur) ; `RECONCILE_REQUIRED` et notre propre `POLL_TIMEOUT` = jamais de recrédit automatique ; remboursement partiel = revue manuelle ; **retry refusé après remboursement** (nouvelle commande) ; **quantité maximale par commande = 1 pendant la bêta** (`ORDER_MAX_QUANTITY`, configurable) : vérifie dans la doc si `partial` n'existe que pour quantité > 1 ; quota libéré une seule fois, sur le jour de création.
- **Quand le fournisseur expire une commande (annoncé 15 min)** : un état terminal `refunded` venant du fournisseur autorise le recrédit automatique (le fournisseur a déjà remboursé notre portefeuille). Notre délai d'attente local = délai fournisseur + marge configurable ; sans état terminal après ce délai : `RECONCILE_REQUIRED`, jamais de recrédit.
- **Inscription** : sur invitation (`REGISTRATION_MODE=invite`, la production refuse `open`), cohorte RESELLER ou FUN posée par le serveur.
- **Dépôt USDT BEP20** : vérification par l'API Binance en lecture seule, montant unique par demande (validité 24 h), crédit = montant reçu.
- **Dépôt MVola / Orange Money (vérification par SMS)** :
  1. Le revendeur déclare **son propre numéro payeur** et l'opérateur dans le panel : cela crée une **demande de dépôt valable 60 minutes**.
  2. Il paie au numéro de Fondeo. Le téléphone dédié transmet le SMS (expéditeur officiel « Mvola » ou « OrangeMoney » seulement, liste blanche).
  3. Correspondance : numéro payeur du SMS = numéro déclaré, et heure du SMS dans la fenêtre de 60 minutes. Un seul candidat → dépôt « à valider » ; zéro ou plusieurs → file de revue manuelle.
  4. **Phase 1 : jamais de crédit automatique**, l'admin approuve. Phase 2 plus tard : crédit automatique sous plafond. **Premier dépôt toujours manuel.**
  5. Crédit = montant REÇU (frais à la charge de l'expéditeur). Un paiement hors fenêtre ou depuis un autre numéro va en revue manuelle, jamais perdu.
  6. Un numéro payeur ne peut être actif que pour une seule organisation à la fois (conflit = revue manuelle).
  7. Idempotence : (opérateur, référence de transaction du SMS) d'abord, empreinte du corps en repli. Formats : Orange = réception avec Trans Id ; MVola = formes « reçu » et « dépôt » ; si le numéro payeur est masqué dans le SMS réel, utilise aussi le nom du payeur et marque la correspondance « faible » (revue manuelle). Ne devine aucun format non fourni : classe UNKNOWN.
  8. Taux Ar → USD : proposé à l'approbation, modifiable, enregistré sur le dépôt.
- **Invitations** : code à usage unique, liste d'attente avec consentement, suppression des entrées refusées après 30 jours (à implémenter plus tard), aucune notification automatique.

## 6. File de tâches (ordre)

| # | Branche | Statut | Critère « fini » |
|---|---|---|---|
| 1 | `feat/order-wallet-debit` | **GO** (plan approuvé, 7 réponses ci-dessous) | PR + tests §B du plan + dossier de revue indépendante |
| 2 | `feat/deposit-requests` (backend) | **GO plan, puis code** | demande de dépôt (mobile money par numéro payeur + 60 min ; USDT par montant unique), expiration, unicité du numéro actif, isolation, tests |
| 3 | `feat/sms-deposit-ingest` (backend, phase 1) | plan à mettre à jour (§5), GO après 2 | point d'entrée authentifié, parseur Orange + MVola, correspondance, dépôt « à valider », file de revue, tests (falsifié, rejoué, hors fenêtre, mauvais numéro, doublon, isolation) |
| 4 | `feat/wallet-ui` | GO après 1 et 2 | solde, journal, instructions de dépôt (BEP20 uniquement très visible, mobile money avec numéro payeur), admin : dépôts à valider, ajustements, totaux, file « à réconcilier » ; rendu vérifié dans le navigateur du fondateur |
| 5 | `feat/beta-invites-ui` | GO | code à l'inscription, liste d'attente + consentement, écrans admin (routes séparées) |
| 6 | `docs/deploy-free-beta` | GO plan | voir §7 |
| 7 | Neferbyte vs validation Shop2Topup | plan seul | couverture, prix, conditions ; recommandation sans changement de code |
| 8 | Backlog | NE PAS FAIRE | sélection de jeux vide, rotation de clé / limites de clés, rétention des tables, cookie httpOnly (après le wallet), plan « Fun » |

**Réponses déjà données** : retry refusé après remboursement ; partiel = `RECONCILE_REQUIRED` sans recrédit (+ quantité 1 en bêta) ; routes admin `resolve` et `reconcile` acceptées ; `unitPrice/totalPrice` conservés en alias dépréciés ; quota libéré sur `quotaDay` ; seed/fake/fixtures en USD ; `PRICE_INCREASED` recrédite ; demande de dépôt = branche backend (option B) ; texte de consentement accepté comme brouillon (le fondateur le fera valider) ; invitations/waitlist en routes séparées.

## 7. docs/deploy-free-beta : contenu exigé

Front sur Cloudflare Pages ; API + worker dans un seul service Render gratuit ; Redis = Key Value gratuit de Render ; base = Neon gratuit ; e-mails = Resend déjà intégré. Documente : comportement au redémarrage et à la veille, **ce qui est perdu quand Redis perd ses données et ce que reprend la réconciliation** ; fréquence de réconciliation et de health check (`/health` sans base pour l'anti-veille) et consommation estimée des heures Neon, avec mesure à faire la première semaine ; seuil de trafic sortant de Render ; **sauvegarde quotidienne copiée hors du fournisseur** (propose un stockage gratuit) et **test de restauration** ; variables d'environnement par service (noms) ; `NODE_ENV=production`, `TRUST_PROXY_HOPS`, `BILLING_PROVIDER=manual`, `REGISTRATION_MODE=invite`, `INTEGRATIONS_MODE=live` ; domaine ; migration future vers un VPS ; plafond recommandé de soldes et de revendeurs ; régions (même région pour Render et Neon). Pas de déploiement, pas de secret. **Condition : aucune exposition publique avant la fusion des invitations et du débit wallet, et la revue indépendante.**

## 8. Comptes et secrets (le fondateur crée, l'agent ne les voit jamais)

Mot de passe fort unique par compte (gestionnaire de mots de passe) et double authentification partout. Les secrets réels ne vivent que dans les variables d'environnement des services, jamais dans le dépôt, un chat ou un prompt.

## 9. Hors périmètre

Intégration Binance d'envoi, retraits automatiques, PAPI / FIVEONEPAY / API MVola, paiement par carte, plan « Fun », refonte de la stack, nouvelle fonctionnalité non listée.
