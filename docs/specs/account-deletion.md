# Spécification — suppression de compte et d'organisation

Statut : **spécification seule**, aucune ligne de code dans cette itération.
Rédigée le 10/12/2026 (constat n° 8 de `tasks/security-revue-raisons.md`).
Implémentation : tâche séparée, après validation de ce document.

## Problème

Il n'existe aujourd'hui aucun chemin de suppression pour un compte utilisateur ou une
organisation. Seule la liste d'attente a un effacement :
`AdminService.deleteWaitlist` (`src/admin/admin.service.ts`, méthode `deleteWaitlist`,
exposée par `DELETE /v1/admin/waitlist/:id`). Les données personnelles restantes sont :

| Table | Champ | Nature |
| --- | --- | --- |
| `users` | `email`, `name`, `avatarUrl`, `passwordHash` | identité + secret de connexion |
| `sessions` | `ip`, `userAgent`, `tokenHash` | traces de connexion |
| `audit_logs` | `ip`, `userAgent`, `metadata` (e-mails, ids) | journal, sans TTL |
| `orders` | `playerId`, `playerNickname`, `metadata` | identifiant de joueur d'un tiers |
| `player_checks` | `playerId`, `nickname` | idem |
| `deposit_requests` / `wallet_deposits` / `payer_numbers` | numéros de téléphone, références de paiement | preuves de paiement |
| `sms_deposit_events` | payload SMS brut | purgé après `SMS_RETENTION_DAYS` |
| `invitations` | `email`, `usedById` | traçabilité d'invitation |

Une suppression pure et simple est impossible sans casser la comptabilité et la
traçabilité des mouvements d'argent : `wallet_entries` est append-only et
`audit_logs` porte la preuve des actions d'administration.

## Décision à prendre (une seule)

**Recommandation : anonymisation, pas de suppression physique.** Un compte est fermé et
ses données identifiantes sont remplacées par des valeurs non réversibles ; les écritures
comptables et le journal restent en place, rattachés à un identifiant technique anonyme.

Second choix (rejeté par défaut) : suppression physique en cascade de l'organisation,
en conservant une copie des seules écritures comptables dans une table d'archive. Plus
simple à expliquer, plus coûteux à implémenter et à auditer (exports, sauvegardes,
réconciliation des webhooks tardifs).

## Périmètre fonctionnel de l'anonymisation

### Déclencheur

- **Client** : `DELETE /v1/organizations/:id` (OWNER) pour fermer une organisation ;
  `DELETE /v1/me` pour fermer son compte utilisateur.
- **Admin** : `DELETE /v1/admin/users/:id` (super admin) pour un cas de support.
- Double confirmation pour le client : champ `confirm` contenant le slug de
  l'organisation (ou l'e-mail du compte), jamais un simple `DELETE`.

### Préconditions (sinon `409` explicite)

1. wallet à zéro (aucun solde restant) ;
2. aucune commande `PENDING` / `PROCESSING` (sinon `409` : « commandes en cours ») ;
3. aucune demande de dépôt non résolue ;
4. abonnement terminé ou résilié (pas de facturation active qui recréerait l'org) ;
5. l'utilisateur n'est pas le dernier OWNER d'une autre organisation active.

### Effets, dans une seule transaction

| Table | Action |
| --- | --- |
| `users` | `email` → `deleted+<id>@invalid`, `name` → `Compte supprimé`, `avatarUrl` → `NULL`, `passwordHash` → `NULL`, `status` → `DISABLED` (ou une valeur `DELETED` ajoutée par migration : `UserStatus` ne connaît aujourd'hui que `ACTIVE` et `DISABLED`) |
| `sessions` | toutes révoquées puis supprimées (`onDelete: Cascade` si l'utilisateur part) |
| `verification_tokens` | supprimés |
| `memberships` | supprimées pour cette organisation ; conservées ailleurs si le compte reste membre d'une autre org |
| `api_keys` | révoquées (`revokedAt`) ; les clés restent listées pour l'audit, jamais supprimées |
| `organizations` | `name` → `Organisation supprimée`, `slug` → `deleted-<id>`, `status` → `SUSPENDED`, `settings` → `NULL` |
| `orders`, `player_checks` | `playerId` / `playerNickname` → valeur hachée tronquée (`sha256(id)[0:16]`), `metadata` nettoyée de `customerRef` |
| `deposit_requests`, `wallet_deposits`, `payer_numbers` | numéros de téléphone remplacés par `sha256`, références de paiement conservées (preuve comptable) |
| `wallet_entries` | **inchangées** (append-only, aucune donnée personnelle au-delà de `refId`) |
| `audit_logs` | conservées ; `ip`/`userAgent` effacés pour les entrées de cet utilisateur |
| `invitations` | `email` → `NULL` si la colonne le permet, sinon hachage |
| `waitlist_entries` | déjà effaçables, réutiliser le chemin existant |

L'anonymisation est **idempotente** : la relancer ne change rien et ne lève pas.

### Interdits

- Aucune suppression de `wallet_entries`, `wallet_deposits` ni `subscription_events` :
  ce sont les pièces comptables (obligation de conservation, voir ci-dessous).
- Aucun `DELETE` sur `audit_logs` par ce chemin (le seul effacement légitime du journal
  est la purge de rétention, tâche T12).
- Aucune écriture dans une organisation dont l'appelant n'est pas OWNER.

## Rétention et obligations légales

Deux durées distinctes, à confirmer par le mainteneur et à publier dans la politique de
confidentialité :

| Donnée | Durée proposée | Motif |
| --- | --- | --- |
| Identité d'un compte fermé (`users`) | anonymisée immédiatement, ligne conservée | intégrité référentielle des écritures |
| Écritures comptables (`wallet_entries`, `wallet_deposits`, `orders` financier) | 10 ans | obligation comptable (à confirmer selon la juridiction) |
| `audit_logs` (IP, agent) | 12 mois, purge planifiée (T12) | sécurité + minimisation |
| Payload SMS brut | `SMS_RETENTION_DAYS` (30 j, déjà implémenté) | minimisation |

Tant que ces durées ne sont pas arbitrées, l'anonymisation reste la seule option : elle
n'efface pas les pièces comptables et n'entre donc pas en conflit avec une durée de
conservation plus longue.

## Contrat d'API proposé

```
DELETE /v1/organizations/:id
  body   { "confirm": "<slug>" }
  204    anonymisé
  403    pas OWNER
  409    précondition non remplie, details: { reason: "WALLET_NOT_EMPTY" | "ORDERS_IN_FLIGHT" | … }

DELETE /v1/me
  body   { "confirm": "<email>" }
  204    compte anonymisé, sessions révoquées, cookie effacé
  409    l'utilisateur est dernier OWNER d'une organisation active

DELETE /v1/admin/users/:id
  204    même effet, journalisé dans audit_logs (action "user.deleted", actor = admin)
```

Chaque suppression écrit une entrée d'audit **avant** la transaction, avec
`actorUserId`, `targetType`, `targetId` et la raison fournie.

## Tests exigés avant mise en production

1. `DELETE /v1/organizations/:id` par un MEMBER → `403`, aucune écriture.
2. Précondition wallet non vide → `409` avec `reason`, aucune anonymisation.
3. Succès → `users.email` anonymisé, `sessions` vides, toutes les sessions suivantes
   renvoient `401`, `wallet_entries` inchangées (compte avant/après).
4. Rejouer la requête → `204` (idempotent) et aucun changement supplémentaire.
5. Deux organisations, un utilisateur membre des deux : fermer l'une ne touche pas
   l'autre membership.
6. `audit_logs` de l'utilisateur : `ip` et `userAgent` effacés, l'entrée de suppression
   présente avec l'acteur admin.
7. Un webhook fournisseur arrivant après coup sur une organisation fermée ne recrée ni
   commande ni crédit (le `404` du scope organisation est attendu).

## Hors périmètre

- Export de données (droit à la portabilité) : spécification séparée.
- Purge de rétention des `audit_logs` : T12.
- Suppression d'une organisation avec plusieurs membres : décision produit à prendre
  (notifier les membres avant ? transfert de propriété obligatoire ?). Proposition par
  défaut : refuser (`409 OWNERSHIP_TRANSFER_REQUIRED`) tant que l'organisation a plus
  d'un membre actif.
