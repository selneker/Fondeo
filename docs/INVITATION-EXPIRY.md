# Durée de vie des codes d'invitation — proposition pour l'ouverture du 21 décembre

Statut : **proposition**, 2026-12-10. Aucun code modifié dans cette PR : la durée de
vie d'un code d'inscription touche l'authentification, donc la décision et l'éventuel
changement restent au fondateur.

## 1. Valeurs réellement en place (lues dans le code)

| Endroit | Valeur | Fichier |
|---|---|---|
| Défaut serveur | **14 jours** (`DEFAULT_INVITATION_DAYS = 14`) | `src/invitations/invitations.service.ts:10` |
| Création admin, sans `expiresInDays` | 14 jours | `src/invitations/invitations.service.ts:62` |
| Approbation d'une entrée waitlist, sans `expiresInDays` | 14 jours | `src/invitations/invitations.service.ts:144` |
| Champ API `expiresInDays` | optionnel, entier **1 → 365** | `src/admin/admin.dto.ts:54` et `:65` |
| Formulaire du panel « Validité (jours) » | **7 jours par défaut**, toujours envoyé | `frontend/index.html:6045` et `:6092-6093` |
| Champ en base | `expiresAt` (Date) | `prisma/schema.prisma:285` |

Deux conséquences opérationnelles :

1. **Le panel ne laisse pas jouer le défaut serveur** : il envoie toujours sa propre
   valeur, initialisée à **7**. Un code créé le 21/12 depuis le panel expire donc le
   **28/12** — exactement la limite, sans marge.
2. L'API et l'approbation waitlist, elles, retombent sur **14** si le champ est omis.

Un code est à usage unique, stocké **haché** (`sha256`, jamais en clair), lié à
l'e-mail s'il est renseigné, et **révocable** avant usage
(`src/invitations/invitations.service.ts:40-58`, `:93-108`).

> **À ne pas confondre** : l'**essai gratuit** passe à 7 jours (PR #89) et commence à
> l'inscription ; la **validité du code** commence à sa création. Ce sont deux horloges
> indépendantes.

## 2. Calcul des dates

Contrainte : **aucune expiration avant le 28 décembre 2026**.

| Créé le | 7 jours (panel) | 14 jours (défaut API) | 21 jours | 30 jours |
|---|---|---|---|---|
| 14/12/2026 | 21/12 ❌ | 28/12 ⚠️ (limite exacte) | 04/01/2027 ✅ | 13/01/2027 ✅ |
| 21/12/2026 | 28/12 ⚠️ (limite exacte) | 04/01/2027 ✅ | **11/01/2027** ✅ | 20/01/2027 ✅ |
| 23/12/2026 | 30/12 ✅ | 06/01/2027 ✅ | **13/01/2027** ✅ | 22/01/2027 ✅ |

Lecture : 7 jours ne passe que si le code est créé **le 21 ou après**, et sans aucune
marge ; 14 jours passe dès le 21, et passe tout juste pour un code préparé le 14 ;
21 jours couvre tous les cas, y compris un code préparé une semaine avant l'ouverture.

## 3. Proposition

**Durée par défaut recommandée : 21 jours.**

- Couvre l'ouverture du 21/12 **et** la vague suivante du 23/12 avec de la marge
  jusqu'au 11–13/01/2027, donc bien après le 28/12.
- Reste courte pour un code à usage unique : 21 jours limitent la fenêtre d'exploitation
  d'un code qui aurait fuité, sans gêner un revendeur qui s'inscrit dans la semaine.
- 30 jours est acceptable mais n'apporte rien de plus pour cette ouverture.

**Pourquoi pas 14 :** c'est suffisant si tous les codes sont créés le 21, mais un code
préparé le 14 (ou une approbation waitlist anticipée) expire le 28/12, à la limite, et
le panel propose 7 par défaut — un clic distrait suffit à créer un code qui expire trop
tôt.

## 4. Comment l'appliquer dès le 21, sans changement de code

Rien à redéployer : les deux routes acceptent déjà `expiresInDays`.

- **Depuis le panel** (écran Admin → Invitations) : mettre **« Validité (jours) » = 21**
  avant de cliquer sur « Créer le code ». Le formulaire envoie la valeur
  (`frontend/index.html:6092-6093`).
- **Par l'API** :

  ```http
  POST /v1/admin/invitations
  { "email": "<revendeur>", "cohort": "RESELLER", "expiresInDays": 21, "note": "vague 1 – 21/12" }
  ```

- **Approbation d'une entrée waitlist** (si la liste se remplit avant le 21) :

  ```http
  POST /v1/admin/waitlist/<id>/approve
  { "expiresInDays": 21 }
  ```

Vérification avant envoi : l'écran « Codes existants » affiche « Expire le » ; la date
doit être **≥ 28/12/2026**. Sinon, révoquer et recréer avec 21 jours. Le code n'est
affiché qu'une fois : s'il est perdu, révoquer puis recréer (`POST
/v1/admin/invitations/:id/revoke`).

## 5. Si le fondateur veut figer le défaut (hors de cette PR)

Deux modifications, à faire ensemble dans une PR dédiée (authentification + front) :

1. `src/invitations/invitations.service.ts:10` : `DEFAULT_INVITATION_DAYS = 14` → `21`.
2. `frontend/index.html:6045` : valeur initiale du champ « Validité (jours) » `7` → `21`.

Tests à ajuster : la suite d'invitations (`test/beta-invites.e2e-spec.ts`) ne fige pas
14 jours aujourd'hui ; vérifier après le changement que l'expiration reste contrôlée
par `expiresInDays`.

## 6. Risques

- Un code plus long reste révocable, mais une fuite non détectée dure plus longtemps :
  d'où le plafond à 21–30 jours, pas 365.
- Le panel n'affiche pas la durée par défaut dans le libellé : l'opérateur doit la
  saisir consciemment. Un défaut figé à 21 supprimerait ce risque (voir §5).
- Aucune relance automatique n'existe : un code perdu se remplace par révocation +
  nouvelle création.