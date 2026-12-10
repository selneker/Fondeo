# Plan de reprise — 2026-12-10

Statut : plan seul. Une branche + une PR par tâche, **aucune fusion**, pas de déploiement,
pas de front (contrat SDUI seulement).

## État au départ (vérifié le 2026-12-09)

- `main` = `c9ddb59`. **Aucune PR ouverte.** #44, #50, #51 fusionnées.
- `render.yaml` sur `main` = `NODE_ENV=production` (Key Value `fondeo-redis`, secrets `sync:false`).
- Docs sur `main` : `DEPLOY-FREE-BETA.md`, `INFRA-STATE.md`, `reviews/` (4 dossiers), `sdui/panel.v1.json`.
- Front : waitlist + thème graphite fusionnés (#53–#57), par l'agent front.
- Revue indépendante : lot (a) fait, lot (b) fait, lot (c) partiel, lot (d) non fait (front).

## Décisions attendues du fondateur (bloquantes)

1. **Render** : service suspendu / non piloté par Blueprint ? (sinon la resync vers `production` échoue au boot — voulu).
2. Valeurs Render réelles + région + `autoDeploy`.
3. **Resend / `MAIL_FROM`** : vérifier le domaine `fondeo.store` (défaut code = `no-reply@fondeo.app`).
4. **Backup R2** : accord pour créer la ressource Cloudflare.
5. **Mesure IP** (item 8) avant tout changement de `TRUST_PROXY_HOPS`.
6. **Workers Builds** (Cloudflare) : corriger/désactiver (rouge sur chaque PR).

## File de tâches (ordre)

### 1. `fix/csp-headers` (backend, S)
CSP stricte hors `/docs` (`helmet` aujourd'hui : `contentSecurityPolicy:false`) ; garder HSTS.
- Acceptation : en-tête CSP présent sur `/v1/*`, absent/adapté sur `/docs` en dev.
- Vérif : curl des en-têtes ; `npm test`.

### 2. `fix/sms-retention` (backend, b1, M)
TTL/purge du `payload` SMS (numéros/noms) dans `sms_deposit_events`.
- Acceptation : `SMS_RETENTION_DAYS` purgé (event conservé, payload expurgé) ; test.
- Vérif : unit + e2e base jetable.

### 3. `fix/sms-match-unique` (backend, b2, S)
Index unique partiel `requestId` sur `status='MATCHED'` ; P2002 → `REVIEW`.
- Acceptation : migration + drift 0 ; deux SMS concurrents → un `MATCHED`, l'autre `REVIEW`.
- Vérif : e2e `sms-deposit-ingest`.

### 4. `fix/order-retry` (backend + SDUI, a1, S)
Le bouton « Réessayer » est inatteignable (tout `FAILED` a un remboursement).
- Décision proposée : retirer l'action Retry de la SDUI/panel ; garder l'endpoint avec `ORDER_NOT_RETRYABLE` clair.
- Front = agent front ; je fournis la SDUI.

### 5. `fix/session-token-body` (auth, c1, M) — **ASK avant**
Ne plus renvoyer `sessionToken` dans le corps ; cookie httpOnly seul. Touche l'auth.
- Acceptation : login/register sans `session` dans le JSON ; panel lit le cookie.
- Front = agent front (contrat SDUI) ; backend testé.

### 6. `fix/rate-limit-client-ip` (après mesure IP, c2)
Dépend de l'item 8 et d'un réglage Render (fondateur).

### 7. Revue — finir les lots
- Lot (c) : lire `billing.service.ts` en entier (facturation).
- Lot (d) : partie infra seulement ; front → agent front.

### 8. Portes §11 (fondateur)
`main` protégée (PR + CI obligatoires) · env Render en production relu · 4 revues faites ·
sauvegarde restaurée · super-admin vérifié · parcours bout-en-bout petite somme.

## Checkpoints

- Après 1–3 : `main` reste verte, CSP/TTL/index prouvés par test.
- Après 5 : login/register testés, front aligné (PR front séparée).
- Avant toute invitation : §11 complet.

## Bloc de reprise (10 lignes)

```
main = c9ddb59, aucune PR ouverte. Tout le durcissement et les docs sont fusionnés.
Reste : correctifs sécurité (CSP, TTL SMS, index MATCHED, retry, sessionToken corps).
Décisions fondateur : Render (suspendu ? resync ?), MAIL_FROM/Resend fondeo.store, R2, mesure IP, Workers Builds.
Prochaine branche : fix/csp-headers (backend, testable, sans front).
Puis : fix/sms-retention, fix/sms-match-unique, fix/order-retry (SDUI), fix/session-token-body (ASK).
Revues : lot (c) billing interne, lot (d) infra (front = agent front).
Règle : une branche + une PR par tâche, aucune fusion, aucun déploiement, pas de secret.
Front : contrat SDUI uniquement ; aucun code front par l'agent backend.
```