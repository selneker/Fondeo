# Lot d — infrastructure et front

Aucune PR dédiée : le Worker proxy, `render.yaml` et le front ont été poussés
directement sur `main` (`6df6c84`, `f18248b`, `3a8d32a`).

## Fichiers

- `deploy/cloudflare/api-proxy/index.js` et `wrangler.jsonc` (Worker `fondeo-api`)
- `wrangler.jsonc` (racine, Worker `fondeo` panel)
- `render.yaml`
- `src/auth/auth.service.ts` (`createSession`, exposition du jeton),
  `src/auth/auth.controller.ts` (`setSessionCookie`), `src/main.ts` (CORS, body
  limit, `trust proxy`)
- `frontend/index.html`, `frontend/config.js`
- `docs/INFRA-STATE.md`

## Invariants à vérifier

### Worker proxy
1. En-têtes : tous les en-têtes entrants sont recopiés, seul `host` est
   réécrit. Vérifier qu'aucun `Authorization`/`Cookie` ne fuit vers un autre
   destinataire et que `X-Forwarded-For` ne permet pas l'usurpation d'IP.
2. IP client : chaîne Cloudflare Worker → Render → Express. `TRUST_PROXY_HOPS=1`
   alors qu'il y a **deux** proxys ; vérifier l'IP réellement vue par l'API
   (rate-limit par IP, allowlist SMS, audit).
3. CORS : liste d'origines blanche, `credentials` autorisés seulement pour ces
   origines ; pas de `*` avec credentials.
4. Cookies : session httpOnly `SameSite=Lax`, `Secure` ; panel `fondeo.store`
   et API `api.fondeo.store` sont same-site — vérifier que le cookie circule
   sans être exposé à un autre sous-domaine.
5. Cron `*/10 * * * *` : appelle `/health` (liveness), pas `/health/ready` ;
   ne doit pas réveiller Neon ni coûter des heures de calcul.
6. Journalisation : le Worker ne journalise rien ; vérifier qu'aucune donnée
   sensible ne finit dans les logs de l'API via le proxy.

### render.yaml
7. Ne peut pas produire un service public en `NODE_ENV=development` (corrigé
   par une PR séparée ; vérifier qu'aucun autre chemin ne réintroduit `fake`,
   `memory` ou `console`).
8. `NODE_ENV=production` exige Redis, Resend, intégrations live et un pepper
   fort : le boot doit échouer sans eux.
9. `REDIS_URL` raccordé au Key Value ; `maxmemoryPolicy: noeviction` requis par
   BullMQ.

### Stockage du jeton
10. `sessionToken` renvoyé **dans le corps** JSON en plus du cookie httpOnly
    (constat connu). Évaluer le risque XSS/lecture JS, sans corriger ici.
11. `verificationToken` : ne doit apparaître qu'en `NODE_ENV=development`
    explicite (corrigé par une PR séparée ; vérifier le test).

### Front
12. `frontend/index.html` contient de nombreux `innerHTML` (lignes ~1466,
    2268, 2277, 2360, 2380, 2391, 2673, 2696, 2762, 2771). Vérifier chaque
    puits : toute valeur serveur (nom d'organisation, nom de joueur, référence
    de dépôt, message d'erreur) interpolée sans échappement est une XSS stockée.
13. `frontend/config.js` : préview → `.invalid`, jamais l'API de production.

## Scénarios à tenter (lecture seule, sans attaquer la prod)

- En local, injecter un nom d'organisation `<img src=x onerror=...>` et voir
  s'il est rendu via `innerHTML` (XSS stockée) — sur base jetable uniquement.
- Forger `X-Forwarded-For` et comparer l'IP retenue par l'API à l'IP réelle
  (voir la méthode proposée dans le rapport de phase B, item 8).
- Vérifier le comportement du cookie sur un sous-domaine non prévu.
- Rejouer un `OPTIONS` préflight depuis une origine non autorisée → pas de
  `Access-Control-Allow-Origin`.

## Ce que la revue doit dire

Lister chaque `innerHTML` avec la source de la donnée (serveur / constante) et
conclure XSS ou non. Donner l'IP réellement vue par l'API et le nombre de hops
correct. Signaler toute fuite d'en-tête ou de jeton. **Ne rien corriger, ne pas
toucher à l'infrastructure.**