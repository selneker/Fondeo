# Lot c — authentification, invitations, facturation

PR concernées : #30 (`fix/admin-subscription-change-guard`), #31
(`fix/auth-token-atomic-consumption`), #33 (`fix/auth-spec-invitations-stub`),
#23 (`feat/beta-invites`), #17 (`fix/auth-timing-and-trust-proxy`),
#18 (`chore/prod-config-guard`). Toutes fusionnées sans revue.

## Fichiers

- `src/auth/auth.service.ts` (`register`, `login`, token consume, sessions),
  `src/auth/auth.controller.ts`, `src/auth/auth.dto.ts`, `src/auth/password.ts`,
  `src/auth/token.ts`, `src/common/request.ts`, `src/common/decorators.ts`
- `src/invitations/invitations.service.ts` (`consume`, `create`, `revoke`,
  `submitWaitlist`, `approveWaitlist`, `rejectWaitlist`, `deleteWaitlist`)
- `src/billing/billing.service.ts` (`checkout`, `handleWebhook`,
  `cancelProviderSubscription`, `resumeProviderSubscription`),
  `src/billing/providers/*`, `src/billing/webhook-signature*`
- `src/config/app-config.ts` (gardes de production, `TRUST_PROXY_HOPS`)
- Tests : `src/auth/auth.service.spec.ts`, `src/auth/token.spec.ts`,
  `src/billing/*.spec.ts`, `src/config/app-config.spec.ts`,
  `test/beta-invites.e2e-spec.ts`, `test/authz-admin.e2e-spec.ts`,
  `test/api-keys-sessions.e2e-spec.ts`

## Invariants à vérifier (cahier §5)

1. Inscription **sur invitation** : la production refuse `open` ; le code
   d'invitation est **à usage unique**, consommé atomiquement avec la création
   du compte (échec = rollback, course = un seul gagnant).
2. Cohorte (`RESELLER` / `FUN`) posée **par le serveur**, jamais par le client.
3. Jetons email/réinitialisation consommés **atomiquement** (#31) : deux
   requêtes concurrentes → un seul succès.
4. Login à temps constant (#17) ; un e-mail inconnu ne doit pas révéler son
   absence.
5. Session : cookie httpOnly ; le `sessionToken` est aussi renvoyé dans le corps
   (constat connu, hors périmètre de ce lot — le noter comme risque).
6. Facturation : seul un événement d'abonnement peut modifier un abonnement
   (#16) ; un second checkout pendant un abonnement actif est refusé (#15) ;
   l'admin ne peut changer de plan que sur un abonnement `manual` (#30).
7. Webhooks : signature vérifiée ; événement d'une autre organisation rejeté.
8. `TRUST_PROXY_HOPS` : un client ne peut pas usurper son IP via
   `X-Forwarded-For` (#24) ; nombre de hops cohérent avec l'infra.

## Scénarios d'entrelacement à tenter

- Deux `register` concurrents avec le **même code** d'invitation → un seul
  compte, le second échoue proprement.
- Deux `verifyEmail` / `resetPassword` concurrents sur le même jeton → un seul
  succès, l'autre `INVALID_TOKEN` (test existant : le rejouer).
- Deux `login` simultanés avec un mot de passe faux → compteur de tentatives
  cohérent, pas de contournement par concurrence.
- Deux `checkout` concurrents pendant un abonnement actif → un seul accepté.
- Webhook de facturation rejoué / événement d'une autre org → ignoré, aucune
  écriture.
- Changement de plan admin sur un abonnement non-`manual` → refusé.
- `X-Forwarded-For` forgé par le client → l'IP retenue est celle du proxy de
  confiance, pas l'en-tête client.
- Inscription avec cohorte fournie par le client → ignorée.

## Ce que la revue doit dire

Par invariant : prouvé / partiel / non prouvé. Signaler toute façon de créer un
compte sans code valide, de réutiliser un code, de contourner le compteur de
login, ou de faire bouger un abonnement sans événement légitime. Noter le
`sessionToken` dans le corps comme **risque connu**, sans le corriger ici.
**Ne rien corriger.**