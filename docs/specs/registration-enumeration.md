# Inscription : décision sur l'énumération de comptes

Statut : **décision prise, comportement inchangé** — 10/12/2026.
Constat source : revue de sécurité du 10/12/2026, constat n° 10 (`tasks/security-revue-raisons.md`).

## Le constat, vérifié dans le code

`src/auth/auth.service.ts`, `AuthService.register` : la première instruction est

```ts
const existing = await this.prisma.user.findUnique({ where: { email } });
if (existing) throw new AppError(ERROR_CODES.CONFLICT, 'This email address is already registered');
```

Le code d'invitation n'est consommé qu'ensuite, dans la transaction
(`this.invitations.consume(tx, …)`). **Le 409 arrive donc avant toute consommation :
aucun code d'invitation valide n'est nécessaire pour distinguer un e-mail connu d'un
e-mail inconnu.** La revue initiale supposait le contraire (« il faut une invitation
valide ») ; la lecture du code la réfute, et c'est cette version qui fait foi.

Ce qui limite l'exposition aujourd'hui :

| Barrière | Effet |
| --- | --- |
| `POST /v1/auth/register` : `@RateLimit({ points: 5, windowSeconds: 3600, by: 'ip' })` | 5 essais par heure et par IP (une fois le correctif d'IP de T2/T3 déployé : l'IP edge, non falsifiable) |
| `REGISTRATION_MODE=invite` en production | aucun compte n'est créé sans code, mais le 409 fuit avant le code |
| Comparaison avec le reste de l'API | `/v1/auth/login` et `/v1/auth/password/forgot` répondent de façon générique : l'inscription est le seul point qui distingue |

Impact réel : un tiers peut, avec 5 requêtes/heure/IP, confirmer qu'une adresse
précise possède un compte Fondeo. Ce n'est ni une fuite de données ni un accès ; c'est
un oracle d'appartenance.

## Décision

**Le comportement reste inchangé pour cette itération.** Le corps `409 This email
address is already registered` est conservé, et le compromis est accepté par écrit :

- le produit est en bêta sur invitation ; le panel affiche aujourd'hui ce message pour
  guider un revendeur qui aurait déjà un compte (le remplacer par une réponse générique
  changerait le parcours d'inscription, hors du lot de durcissement) ;
- l'énumération coûte 1 requête par adresse testée et 5/h/IP ; elle ne donne accès à
  rien ;
- aucune donnée personnelle supplémentaire n'est exposée.

## Correctif recommandé, quand le parcours d'inscription sera rouvert

Réponse identique (202) que l'e-mail existe ou non, avec un envoi d'e-mail différent :

1. e-mail inconnu : création du compte + e-mail de vérification ;
2. e-mail connu : e-mail « vous avez déjà un compte » contenant un lien de connexion ou
   de réinitialisation, aucune création.

Contraintes à traiter dans le même lot :

- le message d'erreur `INVALID_TOKEN` (code d'invitation) doit rester **postérieur** à la
  réponse générique, sinon il rétablit l'oracle ;
- un test e2e doit asserter un statut et un corps identiques pour les deux cas ;
- l'API publique et le panel changent de contrat : `docs/ENDPOINTS.md` et l'écran
  d'inscription doivent être mis à jour ensemble.

## Révision

À rouvrir si : ouverture des inscriptions sans invitation (`REGISTRATION_MODE=open`),
suppression de la limite de débit sur `register`, ou plainte de harcèlement ciblé sur des
adresses Fondeo. Date de revue proposée : avant toute ouverture publique.
