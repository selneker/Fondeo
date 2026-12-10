# INFRA-STATE — constat de l'infrastructure

Statut : **constat en lecture seule**, mis à jour le **2026-12-10** (17:00Z). Aucun
secret. Les valeurs qui ne vivent que dans les tableaux de bord Render / Cloudflare /
Resend sont marquées `NON VÉRIFIÉ` : l'agent ne les lit pas. Les valeurs Neon ci-dessous
ont été lues par requêtes `SELECT` le 2026-12-10.

Ce document décrit ce qui existe réellement, pas ce qui est souhaité. Les changements de
réglage externe restent à la main du fondateur.

## 0. Ce qui a changé depuis le constat du 2026-12-09

- `render.yaml` sur `main` n'est plus le blueprint de développement : #44 (`ae11d5b`) a
  fusionné le **blueprint production** (`NODE_ENV=production`, intégrations live, Redis,
  Resend, facturation manuelle). Le §2 est réécrit en conséquence.
- Le déploiement du panel passe par **GitHub Actions** (`.github/workflows/deploy-panel.yml`,
  #81), plus par l'intégration « Workers Builds ».
- `main` a avancé jusqu'à `fbcc3f0` (panel Topups/Réglages, catalogue Expand Card,
  Facturation). Les PR #82 à #85 sont fusionnées, aucune PR n'est ouverte.
- Les migrations `90_` et `91_` ne sont **toujours pas appliquées** en production
  (preuve au §3) : le runbook `docs/PROD-MIGRATION-RUNBOOK.md` reste à exécuter.

## 1. Cloudflare

Compte : `Selnekerdino@gmail.com's Account` (id `25ffb9b6072c18aa293f7c1b53d37041`).

| Worker | Source | Routes | Cron |
|---|---|---|---|
| `fondeo` | `wrangler.jsonc` (racine), assets `./frontend`, SPA fallback | `fondeo.store/*`, `www.fondeo.store/*` | aucun |
| `fondeo-api` | `deploy/cloudflare/api-proxy/wrangler.jsonc` + `index.js` | `api.fondeo.store` (custom domain) | `*/10 * * * *` → `UPSTREAM/health` |

- Upstream du proxy : `https://fondeo-api.onrender.com` (var `UPSTREAM`).
- Le proxy recopie tous les en-têtes entrants, réécrit `host`, ne journalise rien,
  ajoute du CORS pour une liste d'origines blanche, et synthétise un `503 API_WAKING_UP`.
- Le cron appelle `/health` (liveness), pas `/health/ready` : il ne réveille pas Neon.
- **Déploiement du panel** : `.github/workflows/deploy-panel.yml` sur `push main` quand
  `frontend/**` ou `wrangler.jsonc` change (`wrangler deploy`). Sur `fbcc3f0` le check
  `wrangler deploy (Worker fondeo)` est `success`. Le sort de l'intégration « Workers
  Builds » (à désactiver dans le dashboard) reste `NON VÉRIFIÉ`.

### DNS (public)

| Nom | Type | Cible | Proxy |
|---|---|---|---|
| `fondeo.store` | A + AAAA | IP Cloudflare (104.21.x / 172.67.x) | proxifié |
| `www.fondeo.store` | A + AAAA | idem | proxifié |
| `api.fondeo.store` | A + AAAA | idem | proxifié |
| `fondeo.store` NS | NS | `aaron.ns.cloudflare.com`, `melina.ns.cloudflare.com` | — |
| `fondeo.store` MX | MX | `eforward1..5.registrar-servers.com` (Namecheap) | — |
| `fondeo.store` TXT | TXT | `v=spf1 include:spf.efwd.registrar-servers.com ~all` | — |
| `_dmarc` / CAA | — | absents | — |

La **liste exhaustive** des enregistrements (non-proxifiés, TXT de vérification,
wildcards) n'est pas lisible avec le token actuel (pas de scope zone/DNS) :
`NON VÉRIFIÉ`. Aucun enregistrement DKIM Resend n'est documenté : le domaine
`fondeo.store` n'est probablement **pas encore vérifié** chez Resend.

## 2. Render

- Service : `fondeo-api`, runtime node, joignable sur `fondeo-api.onrender.com`
  (en-tête `x-render-origin-server: Render`).
- Créé depuis `render.yaml` ou à la main : `NON VÉRIFIÉ`.
- `autoDeploy` réel : `NON VÉRIFIÉ` (le blueprint demande `true`).
- Région réelle : `NON VÉRIFIÉ` (le blueprint demande `virginia`).
- Type d'instance : le blueprint demande **`plan: starter`** (offre payante), alors que
  `docs/DEPLOY-FREE-BETA.md` décrit la bêta sur le plan gratuit. **Écart à trancher par
  le fondateur** avant le 21/12 ; le tarif exact est `NON VÉRIFIÉ` ici.

### Variables (blueprint versionné vs réel)

Blueprint sur `main` depuis #44 (`ae11d5b`) :

| Variable | `render.yaml` (versionné) | Valeur réelle |
|---|---|---|
| `NODE_ENV` | `production` | NON VÉRIFIÉ |
| `PORT` | `10000` | NON VÉRIFIÉ |
| `DATABASE_URL` | `sync: false` (saisie dashboard) | NON VÉRIFIÉ |
| `DATABASE_URL_UNPOOLED` | `sync: false` | NON VÉRIFIÉ |
| `API_KEY_PEPPER` | `sync: false` | NON VÉRIFIÉ |
| `REGISTRATION_MODE` | `invite` | NON VÉRIFIÉ |
| `CORS_ORIGINS` | `https://fondeo.store,https://www.fondeo.store` | NON VÉRIFIÉ |
| `PANEL_URL` | `https://fondeo.store` | NON VÉRIFIÉ |
| `COOKIE_SECURE` | `"true"` | NON VÉRIFIÉ |
| `TRUST_PROXY_HOPS` | `1` | NON VÉRIFIÉ |
| `INTEGRATIONS_MODE` | `live` | NON VÉRIFIÉ |
| `SHOP2TOPUP_BASE_URL` | `https://shop2topup.com/api/endpoints/v1` | NON VÉRIFIÉ |
| `SHOP2TOPUP_API_KEY` | `sync: false` | NON VÉRIFIÉ |
| `SHOP2TOPUP_WEBHOOK_SECRET` | `sync: false` | NON VÉRIFIÉ |
| `NEFERBYTE_BASE_URL` | `https://api.neferbyte.com` | NON VÉRIFIÉ |
| `NEFERBYTE_API_KEY` | `sync: false` | NON VÉRIFIÉ |
| `BILLING_PROVIDER` | `manual` | NON VÉRIFIÉ |
| `MAIL_PROVIDER` | `resend` | NON VÉRIFIÉ |
| `RESEND_API_KEY` | `sync: false` | NON VÉRIFIÉ |
| `MAIL_FROM` | **absent** → défaut code `Fondeo <no-reply@fondeo.app>` | NON VÉRIFIÉ |
| `CACHE_DRIVER` | `redis` | NON VÉRIFIÉ |
| `QUEUE_DRIVER` | `bullmq` | NON VÉRIFIÉ |
| `REDIS_URL` | `fromService: fondeo-redis` (`connectionString`) | NON VÉRIFIÉ |
| `ENABLE_API_DOCS` | `"false"` | NON VÉRIFIÉ |
| `LOG_LEVEL` | `info` | NON VÉRIFIÉ |

Key Value : `fondeo-redis`, `plan: free`, `region: virginia`, `maxmemoryPolicy: noeviction`
(requis par BullMQ), `ipAllowList: []`.

**Écarts constatés, non corrigés** :

1. `TRUST_PROXY_HOPS=1` alors que la chaîne réelle a **deux** proxys (Worker Cloudflare
   → Render → Express). L'IP vue par l'API (rate-limit, audit, allowlist SMS) risque
   d'être celle d'un proxy, pas celle du client. À mesurer puis trancher (annexe D du
   plan d'ouverture). Constat déjà listé dans `docs/reviews/04-infra-front.md` §2.
2. `MAIL_FROM` absent du blueprint : le défaut code vise `fondeo.app`, alors que le
   domaine réel est `fondeo.store`. Resend refusera un expéditeur non vérifié. À poser
   dans Render avant l'échéance Resend du 17/12.
3. `plan: starter` (payant) alors que la documentation d'ouverture décrit le plan
   gratuit.

Le boot en `NODE_ENV=production` refuse de démarrer sans Redis + BullMQ, Resend + clé,
intégrations live + clés, `REGISTRATION_MODE=invite` et un `API_KEY_PEPPER` ≥ 32
caractères (`src/config/app-config.ts:104-174`). C'est voulu.

## 3. Neon

- Projet `Fondeo` (`cool-cherry-73683581`), org `org-divine-flower-49030956`,
  région `aws-us-east-1`, PostgreSQL 18.
- Deux branches : `production` (`br-curly-block-avozvi07`, défaut, primaire) et `dev`
  (`br-dawn-salad-avz7l8cb`, créée le 2026-12-10 depuis `production`), base `neondb`.
- `dev` : endpoint `ep-spring-flower-av88uwge.c-11.us-east-1.aws.neon.tech`, créée en
  `init_source: parent-data` : elle **contient une copie des données de production**.

### Migrations (lues le 2026-12-10)

11 lignes dans `_prisma_migrations` : `0_init` → `9_sms_deposit_events` (dix
migrations) plus l'ancien nom `10_email_only_waitlist` appliqué le 2026-12-10 04:43Z.
Le dépôt en contient **12** : `90_email_only_waitlist` et `91_sms_match_unique` ne sont
**pas appliquées**.

Preuve : l'index de `sms_deposit_events` s'appelle encore
`sms_deposit_events_requestId_idx` (non unique), alors que `91_` le remplace par une
contrainte unique. `migrate status` doit donc annoncer **2 migrations en attente**
(`docs/PROD-MIGRATION-RUNBOOK.md`).

### Comptages (`production`, 2026-12-10)

| Table | Lignes |
|---|---|
| `users` | 2 (dont **1 super-admin, e-mail vérifié**) |
| `organizations` | 1 |
| `wallets` | 0 |
| `wallet_entries` | 0 |
| `orders` | 0 |
| `invitations` | 0 |
| `waitlist_entries` | 0 |
| `plans` | 3 |
| `games` | 6 |
| `products` | 7 |
| `upstream_providers` | 2 |
| `sessions` | 11 |

Conséquences : aucun portefeuille ni commande n'existe encore (le parcours petite somme
créera le premier), **aucune invitation n'est en circulation** et **la liste d'attente
est vide**.

Tout test distant et toute commande `prisma` locale doivent cibler la branche `dev` en
surchargeant `DATABASE_URL` **et** `DATABASE_URL_UNPOOLED` (le CLI lit `.env` sinon).
La branche `production` ne doit jamais servir de bac à sable.

## 4. GitHub

- `main` : tête `fbcc3f0` (2026-12-10T15:43Z). Aucune PR ouverte à l'heure du
  constat (17:00Z). Trois PR de documentation ont ensuite été ouvertes le même jour
  (#86 état de l'infra, #87 calendrier d'ouverture, #88 durée des invitations) ;
  aucune n'est fusionnée.
- PR fusionnées le 2026-12-10 : #82 Topups/Réglages (15:38Z), #83 panel Graphite unifié
  (13:06Z), #84 catalogue Expand Card (15:37Z), #85 Facturation (15:43Z).
- CI `main` sur `fbcc3f0` : `Typecheck and unit tests` = success, `End-to-end tests
  (PostgreSQL)` = success, `wrangler deploy (Worker fondeo)` = success.
- **`main` n'est PAS protégée** : `gh api repos/selneker/Fondeo/branches/main/protection`
  → HTTP 404 « Branch not protected » (reconstaté le 2026-12-10).
- Réglages de fusion : merge commit et squash autorisés ; `delete_branch_on_merge: false`
  (constat du 2026-12-09).
- Aucun secret trouvé dans l'arbre suivi ; `.env` jamais versionné.

## 5. Exposition et checks

Sondes du 2026-12-10T16:52Z :

| URL | Résultat |
|---|---|
| `https://fondeo.store/` | 200 (panel) |
| `https://fondeo.store/waitlist` | 200 (`/waitlist.html` → 307 → `/waitlist`) |
| `https://api.fondeo.store/health/ready` | 200 `{"status":"ok","checks":{"database":true}}` |
| `https://api.fondeo.store/health` | 200 (cron) |
| `/v1/auth/me` sans session | 401 (constaté 2026-12-09) |
| `/docs`, `/reference`, `/openapi.json` | 404 (constaté 2026-12-09) |

## 6. Portes §11 — état et preuve (2026-12-10)

| Porte §11 | État | Preuve |
|---|---|---|
| 1. CI verte sur `main` | **oui** | `fbcc3f0` : typecheck+unit, e2e PostgreSQL et déploiement du panel en `success` |
| 1 bis. `main` protégée (PR + CI obligatoires) | **non** | `branches/main/protection` → HTTP 404 « Branch not protected » |
| 2. Env Render de production relu | **NON VÉRIFIÉ** | blueprint correct sur `main` (#44) ; valeurs du dashboard illisibles ; `MAIL_FROM` absent et `TRUST_PROXY_HOPS=1` douteux (§2) |
| 2 bis. Redis + Resend configurés | **NON VÉRIFIÉ** | `render.yaml` les déclare ; aucune preuve d'un envoi Resend réel ni d'un Redis vivant |
| 3. Revues indépendantes (a–d) | **partiel** | 4 briefs `docs/reviews/` (#47) ; **aucun rapport de revue produit** n'est versionné ; lot d (front) non fait |
| 4. Panel minimal complet | **écrans oui, rendu non vérifié** | 24 routes dans `frontend/index.html` (`SCREENS`, ligne 2935) : auth + code, dashboard, catalogue, commandes, wallet, facturation, admin ; rendu vérifié par le fondateur = non |
| 5. A0 + clés + validation joueur | **non** | plan seul (`docs/PLAN-PLAYER-VALIDATION.md`) |
| 6. Dépôt réel Shop2Topup mesuré | **non** | aucun dépôt réel |
| 7. Sauvegarde restaurée (test réel) | **non** | plan `docs/BACKUP-RESTORE.md` (#77) ; aucun jeton R2, aucun test exécuté |
| 8. Super-admin vérifié | **partiel** | 1 super-admin, e-mail vérifié en base (§3) ; mot de passe fort et connexion réelle non vérifiés |
| 9. Parcours bout-en-bout petite somme | **non** | 0 commande, 0 portefeuille en base (§3) |
| 10. Plafonds fixés, 3 revendeurs max | **proposé** | `docs/DEPLOY-FREE-BETA.md` §9 : 50/150 USD, 3 revendeurs — à valider |
| Ordre des migrations réparé | **oui** | #66 ; base neuve = 12 migrations dans l'ordre. Les 90/91 restent à appliquer en production |

**En clair** : le produit est fonctionnellement prêt (wallet, dépôts, SMS, invitations,
panel, facturation) et la CI est verte. Les blocages d'ouverture sont côté
fondateur / infrastructure : protection de `main`, valeurs Render relues, Resend réel,
sauvegarde restaurée, super-admin testé, un dépôt Shop2Topup réel, un parcours à petite
somme, et l'application des migrations `90_` / `91_`.

## 7. À compléter par le fondateur

- Valeurs Render réelles du §2 (et relance du service après toute correction).
- `MAIL_FROM` aligné sur le domaine vérifié chez Resend.
- Mesure de l'IP client réelle derrière les deux proxys, puis valeur de
  `TRUST_PROXY_HOPS`.
- Décision sur `plan: starter` (payant) vs plan gratuit.
- Région Render réelle et mode de création du service ; `autoDeploy` réel.
- Liste DNS complète et enregistrements DKIM / DMARC.
- Protection de la branche `main`.
- Exécution de `docs/PROD-MIGRATION-RUNBOOK.md` (90_ et 91_).
- Test de restauration R2, vérification du super-admin, parcours petite somme.