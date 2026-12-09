# Déploiement bêta gratuite

Document de préparation. **Aucun déploiement n'a été fait pour l'écrire, aucun secret n'y figure.**
Faits externes cités (Render, Neon) : voir §Sources. Tout ce qui n'est pas vérifiable est marqué `NON VÉRIFIÉ`.

Architecture cible : panel statique sur Cloudflare, API NestJS sur Render (gratuit), base Neon
(gratuit), cache/queue Render Key Value (gratuit), e-mails Resend.

## 1. Topologie réelle (pas la cible théorique)

Le dépôt a évolué par rapport au cahier : le front n'est **pas** sur Cloudflare Pages mais sur un
Worker Cloudflare avec assets statiques (`wrangler.jsonc`, `assets.directory = ./frontend`).
L'API vit sur Render ; un second Worker fait proxy `api.fondeo.store → fondeo-api.onrender.com`
(`deploy/cloudflare/api-proxy`).

| Brique | Service | Fichier de référence |
|---|---|---|
| Panel + landing | Worker CF `fondeo`, assets `./frontend`, routes `fondeo.store/*` et `www` | `wrangler.jsonc` |
| Proxy API | Worker CF `fondeo-api`, `api.fondeo.store`, cron `*/10 * * * *` sur `/health` | `deploy/cloudflare/api-proxy/wrangler.jsonc` |
| API + worker | Render web `fondeo-api`, Node, `npm start` | `render.yaml` |
| Cache + queue | Render Key Value `fondeo-redis` (free, en mémoire) | `render.yaml` |
| Base | Neon `Fondeo`, branche `production`, `neondb` | `docs/INFRA-STATE.md` |
| E-mails | Resend (`MAIL_PROVIDER=resend`) | `src/config/app-config.ts` |

## 2. Comportement au redémarrage et à la veille

- **Render gratuit** : le service s'endort après **15 min sans trafic entrant** et met **~1 min** à
  se réveiller ([render.com/docs/free]). Le cron Worker toutes les 10 min appelle `/health`
  (liveness, sans base), donc garde Render éveillé : un seul service éveillé consomme environ
  **744 h/mois**, sous les **750 h gratuites** par workspace. Deux services éveillés dépasseraient.
- **Système de fichiers Render** : éphémère — rien d'utile ne doit être écrit sur disque
  (pas de SQLite local, pas d'upload persistant).
- **Neon gratuit** : la base se met en veille après ~5 min d'inactivité (cahier §4). Le `/health`
  du cron ne réveille **pas** Neon ; seuls le trafic réel et la réconciliation le réveillent.
- **Render Key Value gratuit** : **en mémoire uniquement**, 25 Mo, 50 connexions ; **toutes les
  données sont perdues au redémarrage ou à une maintenance** ([render.com/docs/free]). Un seul
  Key Value gratuit par workspace.

## 3. Ce qui est perdu quand Redis perd ses données, et ce que reprend la réconciliation

Redis porte le cache et les files BullMQ (`CACHE_DRIVER=redis`, `QUEUE_DRIVER=bullmq` en production).
À la perte :

| Perdu | Conséquence | Reprise |
|---|---|---|
| Jobs en attente (poll de commande, réconciliation) | Une commande peut rester `PENDING`/`PROCESSING` sans poll actif | `reconcileStuckOrders` reprend les commandes bloquées (voir §4) ; aucun recrédit automatique sans état terminal |
| Jobs répétables (sweep de réconciliation) | Plus de sweep planifié | Le worker ré-enregistre le job répétable à son démarrage (`src/queue`) ; `NON VÉRIFIÉ` : à confirmer par un test de redémarrage |
| Cache (entitlements, quota, player checks) | Recalcul depuis Postgres | Reconstruction à la demande ; pas de perte de données |
| Compteurs de rate-limit en cache | Limites réinitialisées | Acceptable en bêta ; à surveiller |

**Règle absolue conservée** : une perte Redis ne doit jamais provoquer un recrédit. Les commandes
sans état terminal partent en `RECONCILE_REQUIRED` (revue manuelle), jamais en remboursement auto.

## 4. Réconciliation, health check et heures Neon

- `ORDER_STUCK_MINUTES=10` : une commande `PENDING`/`PROCESSING` plus de 10 min est réconciliée.
- `ORDER_RECONCILE_INTERVAL_MINUTES=60` : sweep toutes les 60 min (minimum 5, cf. `.env.example`).
- Anti-veille : le Worker appelle `GET /health` (liveness) toutes les 10 min, **pas** `/health/ready`,
  pour ne pas réveiller Neon inutilement.
- **Estimation Neon** : d'après le commentaire de `.env.example`, un sweep toutes les 60 min coûte
  environ **61 CU-heures/mois**, contre ~122 à 30 min et ~730 à 5 min. Le quota gratuit est de
  **100 CU-heures/mois** (cahier §4). À 60 min, il reste une marge pour le trafic réel ; **à mesurer
  la première semaine** (dashboard Neon, `NON VÉRIFIÉ` côté chiffres réels).

## 5. Seuil de trafic sortant Render

- Workspace **Hobby** : **5 Go/mois** de bande passante sortante incluse, puis **0,15 $/Go**
  ([render.com/docs/outbound-bandwidth]). Sans moyen de paiement, Render **suspend** les services
  gratuits le reste du mois si le quota est dépassé ([render.com/docs/free]).
- Builds : **500 min/mois** incluses, puis 5 $/1000 min.
- À surveiller : réponses API JSON (petites) + appels sortants Shop2Topup/Neferbyte/Resend.

## 6. Sauvegarde quotidienne hors fournisseur + test de restauration

Objectif : une copie de la base qui ne dépend ni de Render ni de Neon.

- **Proposition de stockage gratuit** : **Cloudflare R2** (compte Cloudflare existant, 10 Go gratuits,
  pas de frais d'egress). Alternative : Backblaze B2 (10 Go gratuits) — nouveau compte, donc
  **décision du fondateur** (§2 du cahier : nouveau compte = STOP).
- **Mécanisme** : tâche planifiée quotidienne qui fait `pg_dump` depuis `DATABASE_URL_UNPOOLED`
  (connexion directe Neon, pas la pooler), chiffre l'archive (age/gpg) et la pousse sur R2.
  Le secret de chiffrement et les clés R2 ne vivent que dans les variables du job.
- **Rétention** : 7 quotidiennes + 4 hebdomadaires.
- **Test de restauration (mensuel, obligatoire)** : restaurer la dernière archive dans une **branche
  Neon jetable**, lancer `npx prisma migrate status`, comparer les comptages (`users`, `organizations`,
  `orders`, `wallet_entries`) et supprimer la branche. Consigner date + résultat.
- Aucun backup Render Postgres : la base est Neon, pas Render Postgres.

## 7. Variables d'environnement par service (noms seulement)

**Render web `fondeo-api`** (valeurs dans le dashboard, jamais dans le dépôt) :
`NODE_ENV`, `PORT`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `API_KEY_PEPPER`, `REGISTRATION_MODE`,
`CORS_ORIGINS`, `PANEL_URL`, `COOKIE_SECURE`, `TRUST_PROXY_HOPS`, `INTEGRATIONS_MODE`,
`SHOP2TOPUP_BASE_URL`, `SHOP2TOPUP_API_KEY`, `SHOP2TOPUP_WEBHOOK_SECRET`, `NEFERBYTE_BASE_URL`,
`NEFERBYTE_API_KEY`, `BILLING_PROVIDER`, `MAIL_PROVIDER`, `RESEND_API_KEY`, `MAIL_FROM`,
`CACHE_DRIVER`, `QUEUE_DRIVER`, `REDIS_URL`, `ENABLE_API_DOCS`, `LOG_LEVEL`.
Optionnel selon activation : `SMS_GATEWAY_SECRET`, `SMS_GATEWAY_IP_ALLOWLIST`,
`DEPOSIT_USDT_BEP20_ADDRESS`, `DEPOSIT_MVOLA_NUMBER`, `DEPOSIT_ORANGE_NUMBER`, `SENTRY_DSN`.

**Render Key Value `fondeo-redis`** : aucune variable ; injecté via `fromService` → `REDIS_URL`.

**Cloudflare Worker `fondeo`** : aucune variable.
**Cloudflare Worker `fondeo-api`** : `UPSTREAM` (= `https://fondeo-api.onrender.com`).

## 8. Valeurs imposées par la production

`NODE_ENV=production`, `REGISTRATION_MODE=invite`, `INTEGRATIONS_MODE=live`,
`BILLING_PROVIDER=manual`, `CACHE_DRIVER=redis`, `QUEUE_DRIVER=bullmq`, `MAIL_PROVIDER=resend`,
`API_KEY_PEPPER` ≥ 32 caractères aléatoires. Le boot **refuse** de démarrer si l'un manque
(`src/config/app-config.ts`, gardes de production). C'est voulu.

**Attention e-mail** : `MAIL_FROM` par défaut vise `no-reply@fondeo.app`, alors que le domaine
réel est `fondeo.store`. Avant la bêta, vérifier le domaine d'envoi chez Resend et aligner
`MAIL_FROM` (SPF/DKIM à poser sur `fondeo.store`). `NON VÉRIFIÉ` tant que Resend n'est pas configuré.

## 9. Domaine, régions, plafonds

- **Domaine** : `fondeo.store` (apex + `www`) via Worker ; `api.fondeo.store` via proxy Worker ;
  NS Cloudflare, MX/SPF Namecheap (e-mail de transfert). Pas de DMARC aujourd'hui — à ajouter.
- **Régions** : Render `virginia` (us-east) et Neon `aws-us-east-1` — **même région**, à conserver.
- **Plafonds recommandés pour la bêta** : **3 revendeurs maximum** (cahier §11.10), un plafond de
  solde interne par organisation (proposition : 50 USD) et un plafond total (proposition : 150 USD),
  ajustables par le fondateur. Aucun découvert possible (grand livre en ajout seul, solde ≥ 0).

## 10. Migration future vers un VPS

Déclencheur : deux revendeurs qui paient, ou dépassement des quotas gratuits (5 Go/mois, 750 h,
100 CU-heures). Le VPS remplace Render : même `DATABASE_URL` Neon, même Redis si le VPS héberge
Redis, `PM2`/`systemd` pour le processus. Le proxy Worker reste (ou passe en DNS direct). Aucune
modification de code requise : seules les variables `APP_URL`/`PANEL_URL`/`CORS_ORIGINS` et
`TRUST_PROXY_HOPS` changent.

## 11. Condition d'exposition publique

Aucune invitation de revendeur avant : CI verte sur `main`, `main` protégée, invitations + débit
wallet fusionnés, **revues indépendantes faites** (sans faille critique/haute ouverte), panel
minimal vérifié par le fondateur. Voir cahier §11.

## Sources

- Render — Deploy for Free : https://render.com/docs/free (veille 15 min, 750 h, Key Value en
  mémoire 25 Mo, filesystem éphémère).
- Render — Outbound Bandwidth : https://render.com/docs/outbound-bandwidth (Hobby 5 Go/mois, puis
  0,15 $/Go).
- Cahier des charges v2 §4 (Neon gratuit : 1 Go, 100 CU-heures/mois, veille 5 min) et §7.
- `.env.example` (paramètres `ORDER_*`, commentaire d'estimation CU-heures).