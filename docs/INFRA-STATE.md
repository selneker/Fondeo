# INFRA-STATE — constat de l'infrastructure

Statut : **constat en lecture seule**, 2026-12-09. Aucun secret. Les valeurs
manquantes sont marquées `NON VÉRIFIÉ` : elles ne sont lisibles que dans les
tableaux de bord Render / Cloudflare, que l'agent n'a pas.

Ce document décrit ce qui existe réellement, pas ce qui est souhaité. Les
changements de réglage externe restent à la main du fondateur.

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
- Déploiements observés le 2026-12-09 entre 11:31Z et 12:02Z. `Workers Builds` est
  branché au dépôt GitHub et exécute un check sur les PR (voir §5).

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
`NON VÉRIFIÉ`.

## 2. Render

- Service : `fondeo-api`, runtime node, joignable sur `fondeo-api.onrender.com`
  (en-tête `x-render-origin-server: Render`).
- Créé depuis `render.yaml` ou à la main : `NON VÉRIFIÉ`.
- `autoDeploy` réel : `NON VÉRIFIÉ`.
- Région réelle : `NON VÉRIFIÉ` (le blueprint versionné demande `virginia`).

### Variables (blueprint versionné vs réel)

| Variable | `render.yaml` (versionné) | Valeur réelle |
|---|---|---|
| `NODE_ENV` | `development` (branche `main` actuelle) | NON VÉRIFIÉ |
| `REGISTRATION_MODE` | `invite` | NON VÉRIFIÉ |
| `INTEGRATIONS_MODE` | `fake` | NON VÉRIFIÉ |
| `BILLING_PROVIDER` | non déclarée (défaut code `polar`) | NON VÉRIFIÉ |
| `CACHE_DRIVER` | `memory` | NON VÉRIFIÉ |
| `QUEUE_DRIVER` | `memory` | NON VÉRIFIÉ |
| `MAIL_PROVIDER` | `console` | NON VÉRIFIÉ |
| `TRUST_PROXY_HOPS` | `1` | NON VÉRIFIÉ |

La PR `chore/render-blueprint-production-safe` corrige le blueprint
(`NODE_ENV=production`, intégrations live, Redis Key Value, Resend, facturation
manuelle), mais **ne change rien au service en ligne** tant qu'elle n'est pas
fusionnée ni resynchronisée.

## 3. Neon

- Projet `Fondeo` (`cool-cherry-73683581`), org `org-divine-flower-49030956`.
- Région : `aws-us-east-1`, PostgreSQL 18.
- Deux branches : `production` (`br-curly-block-avozvi07`, défaut, primaire) et `dev`
  (`br-dawn-salad-avz7l8cb`, créée le 2026-12-10 depuis `production`), base `neondb`.
- `dev` : endpoint `ep-spring-flower-av88uwge.c-11.us-east-1.aws.neon.tech`. Créée en
  `init_source: parent-data` : elle **contient une copie des données de production**.
- Migrations : 11 enregistrées sur `production` (la 11ᵉ, `10_email_only_waitlist`, a été
  appliquée par erreur le 2026-12-10 et renommée `90_email_only_waitlist` dans la PR #66).
- Comptages (`production`) : 2 `users`, 1 `organizations`, 1 `subscriptions`, **0 `wallets`,
  0 `wallet_entries`, 0 `orders`**, 1 super-admin (e-mail masqué `a***`).
- Aucun mot de passe par défaut dans `prisma/seed.ts` : le mot de passe du
  super-admin vient de `SEED_SUPER_ADMIN_PASSWORD` (≥ 10 caractères), sinon le
  seed échoue.

Tout test distant et toute commande `prisma` locale doivent cibler la branche `dev` en
surchargeant `DATABASE_URL` **et** `DATABASE_URL_UNPOOLED` (le CLI lit `.env` sinon).
La branche `production` ne doit jamais servir de bac à sable.

## 4. GitHub

- `main` : 12 commits directs, aucune PR pour ceux-ci.
- PR #27 à #41 : fusionnées, **aucune revue** ; CI de `main` rouge
  (`DATABASE_URL_UNPOOLED` absent du job e2e), corrigée par la PR `fix/ci-unpooled-url`.
- Aucun secret trouvé dans l'arbre suivi ; `.env` jamais versionné.
- Protection de branche / collaborateurs : `NON VÉRIFIÉ` (à confirmer par le fondateur).

## 5. Exposition et checks

- `https://fondeo.store` → 200 (panel).
- `https://api.fondeo.store/health` → 200 ; `/health/ready` → 200 (`database:true`).
- `/v1/auth/me` → 401 ; `/docs`, `/reference`, `/openapi.json` → 404.
- `Workers Builds: fondeo` (Cloudflare) est **rouge sur les PR** depuis l'ajout de
  l'intégration ; il n'existait pas sur #41 et n'a créé aucun déploiement. Cause
  non lisible sans dashboard : `NON VÉRIFIÉ`. À régler/désactiver par le fondateur.

## 6. À compléter par le fondateur

- Valeurs Render réelles de `NODE_ENV`, `REGISTRATION_MODE`, `INTEGRATIONS_MODE`,
  `BILLING_PROVIDER`, `CACHE_DRIVER`, `QUEUE_DRIVER`, `MAIL_PROVIDER`, `TRUST_PROXY_HOPS`.
- Région Render réelle et mode de création du service (blueprint ou manuel).
- `autoDeploy` réel.
- Liste DNS complète.
- État de la protection de branche `main`.