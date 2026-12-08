---
title: Plan — validation de joueur : Shop2Topup vs Neferbyte
created: 2026-12-08
status: plan only (aucun changement de code)
tags: [fondeo, plan, players, integrations]
---

# Validation de joueur : Shop2Topup vs Neferbyte

## État actuel (code)

- `PlayerVerificationService` (`src/player-verification/player-verification.service.ts`)
  interroge les `PlayerLookupProvider` du registre : **Neferbyte** en live, le fake en
  test. Cache `pc:v1:{gameCode}:{server|-}:{playerId}` + quota journalier
  `PLAYER_CHECK`.
- La création de commande réutilise ce résolveur (`consumeQuota:false`,
  `requireFound:true`).
- **Shop2Topup `/player/validate` n'est pas implémenté** : `Shop2TopupClient`
  (`src/integrations/shop2topup/shop2topup.client.ts`) n'expose pas `validatePlayer`,
  et `PlayerVerificationService` ne consulte jamais le `TopupProvider`.

## Faits (documents officiels)

| Critère | Neferbyte | Shop2Topup `/player/validate` |
| --- | --- | --- |
| Endpoint | `GET /game-id-checker/{slug}/{id}[/{server}]` | `POST /player/validate` `{ sub_category_id, player_id, ...requirements }` |
| Couverture | **39 endpoints** (32 jeux + 7 live/social) ; `mobile-legends`, `ff-global`, `pubgm-global`, `cod-mobile`, `genshin`… | Le produit vendu (`sub_category_id`) ; liste réelle **NON VÉRIFIÉE** sans clé live |
| Retour | `data.username` (plus `is_ban`/`region` sur certains jeux) | `player_name` + `region` |
| Contrôle région | Non (sauf champs renvoyés par certains jeux) | Oui : `REGION_MISMATCH` avant débit |
| Erreurs | `Can't find a username…`, `daily limit`, `maintenance`, `active subscription` | `PLAYER_NOT_FOUND` (confirmé) vs `PLAYER_CHECK_UNAVAILABLE` (503, réessayable) |
| Quota | Budget **quotidien** par plan, reset 00:00 UTC, pas de limite par seconde | **Quota quotidien de vérifications joueur** du compte revendeur, sans en-têtes `X-RateLimit` |
| Prérequis | Clé 32 caractères MD5 (Telegram `@idgamecheckerbot` ou RapidAPI) | Champs `requirements` de `GET /catalog/category/:id/requirements` |
| Prix | **NON VÉRIFIÉ** : les paliers/quotas sont dans le bot Telegram (`/plans`) ou la fiche RapidAPI, pas sur le site | Inclus dans le quota du compte ; prix séparé **NON VÉRIFIÉ** |

Sources : `neferbyte.com/docs/` (39 endpoints, auth, erreurs, rate limits) ;
`shop2topup.com/fr/reseller-api/docs/player` (validate, région, erreurs, quota).

## Écarts constatés

1. **Roblox n'est pas couvert par Neferbyte** (absent des 39 endpoints). Une commande
   Roblox en live échouerait la vérification de nom (`UNSUPPORTED_GAME`) — à retirer
   du catalogue bêta ou à vérifier manuellement.
2. Neferbyte couvre **29 des 32 jeux** documentés (il manque `free-fire` SEA,
   `valorant`, `dfm-garena` ; `FREE_FIRE` est mappé sur `ff-global`, ce qui est le bon
   choix pour Madagascar).
3. Shop2Topup validate est le seul à connaître **la région du produit** ; l'attraper
   avant commande évite un cycle de remboursement (doc officielle).
4. Shop2Topup validate exige les `requirements` par catégorie, que le code **ne
   collecte pas encore** (seul `server` est saisi pour MLBB). C'est le prérequis
   bloquant d'une bascule.

## Recommandation (sans changement de code maintenant)

- **Rester sur Neferbyte pour la bêta** : déjà intégré, pas de `requirements` produit,
  couvre 5 des 6 jeux du seed. Retirer **Roblox** du catalogue bêta (ou le vendre sans
  vérification de nom, avec un avertissement).
- **Ne pas basculer sur Shop2Topup validate maintenant** : il faudrait collecter
  `/catalog/category/:id/requirements` et mapper `sub_category_id` → produit.
- **Prochaine étape naturelle** (branche future) : utiliser Shop2Topup validate comme
  garde **au moment de la commande** pour les jeux dont les `requirements` sont
  connus, Neferbyte restant le pré-contrôle du panel. Cela supprime le risque
  inter-région sans changer l'UX.
- **Compte Neferbyte** : aucune clé `NEFERBYTE_API_KEY` dans l'environnement local de
  l'agent, aucun `.env`. Le fondateur doit confirmer s'il a un compte ; la clé est
  délivrée par le bot Telegram ou RapidAPI. **Créer un abonnement payant est un STOP**
  (dépendance payante) : ne rien acheter sans accord.
- Si aucun compte Neferbyte n'existe : options (a) activer `nameVerification=false`
  pour la bêta, (b) implémenter Shop2Topup validate (prérequis ci-dessus), (c) acheter
  un plan Neferbyte. Recommandation : (a) pour la bêta, puis (b) avant d'élargir le
  catalogue.

## Questions ouvertes

- Quels jeux seront réellement vendus en bêta (Roblox inclus ?) ?
- Volume quotidien de vérifications attendu par revendeur (dimensionne le plan
  Neferbyte) ?
- Le compte Shop2Topup existant a-t-il déjà un quota de vérifications joueur ?

## Effort

- Décision seule : **S**.
- Intégration Shop2Topup validate (requirements + mapping) : **M**.
- Aucun code dans cette tâche.