# Plan + checklist — ouverture bêta du 21 décembre 2026

Demande du fondateur (2026-12-10). Règles inchangées du cahier v2 : une branche par
tâche, une PR par branche, **aucune fusion**, **aucun changement d'infrastructure par
l'agent**, aucun secret lu, écrit ou commité.

## Décisions

- Cinq PR indépendantes, toutes coupées depuis `main` (`fbcc3f0`) :
  1. `docs/infra-state-refresh` — état réel de l'infrastructure et des portes §11.
  2. `docs/beta-opening-checklist` — calendrier 14 → 21 décembre + exploitations.
  3. `docs/invitation-expiry` — durée de vie des codes d'invitation.
  4. `feat/trial-7-days` — essai gratuit ramené à 7 jours (seed + copie).
  5. `feat/waitlist-consent-copy` — consentement explicite pour les offres.
- Développement continu après le 14 : les règles de release remplacent le gel.
  L'automatisation de la prospection est planifiée (annexe I de la PR 2) pour la
  semaine du 15 au 21, avec tests et feature flag.
- L'agent constate en lecture seule ; Render, Cloudflare, Neon, Resend et GitHub restent
  des gestes fondateur documentés.
- La prospection de la liste d'attente est **opérationnelle** (pas de nouveau code) : le
  cahier interdit les notifications automatiques et le consentement public actuel ne
  couvre que « un e-mail au lancement + mises à jour ». Voir l'annexe I de la PR 2.
- La liste d'attente de production est **vide** (0 entrée lue le 2026-12-10) : la
  prospection ne peut porter, au départ, que sur les inscriptions à venir.

## Tâche 1 — `docs/infra-state-refresh`

- [ ] `render.yaml` sur `main` = production depuis #44 : valeurs citées.
- [ ] État GitHub : PR ouvertes/fusionnées, CI de `main`, protection de branche.
- [ ] Neon : migrations réellement appliquées + comptages, lus en `SELECT`.
- [ ] Sondes HTTP datées (`fondeo.store`, `api.fondeo.store`, `/waitlist`).
- [ ] Portes §11 avec preuve datée ; `NON VÉRIFIÉ` conservé là où l'agent n'a pas accès.
- [ ] Écarts constatés, sans correction : `plan: starter`, `TRUST_PROXY_HOPS=1`,
      `MAIL_FROM` absent du blueprint.

## Tâche 2 — `docs/beta-opening-checklist`

- [ ] Calendrier 14 → 21 décembre, puis +48 h et première semaine.
- [ ] Pour chaque jour : actions fondateur, preuves à classer, critère d'arrêt.
- [ ] Annexes : variables Render (noms seulement), migrations manuelles, seed et
      super-admin, mesure de l'IP derrière 2 proxys, Resend (échéance 17/12), E2E petite
      somme, surveillance, coupure d'urgence (suspendre Render), prospection waitlist.
- [ ] Aucun secret, aucune valeur réelle de variable.

## Tâche 3 — `docs/invitation-expiry`

- [ ] Valeurs actuelles lues dans le code : 14 jours par défaut, `expiresInDays` 1–365.
- [ ] Calcul pour une ouverture le 21/12 : aucune expiration avant le 28/12.
- [ ] Recommandation de durée + mode d'application sans redéploiement.

## Vérification

- Aucun code touché : `npx --no-install tsc --noEmit` doit rester OK, la CI de chaque PR
  le rejoue.
- Relecture : chaque affirmation a une preuve (fichier:ligne, URL datée, SQL daté).
- Aucun `.env` lu, aucun secret affiché.

## Risques

- Les valeurs Render / Resend restent `NON VÉRIFIÉ` sans tableau de bord.
- `plan: starter` est une offre payante : à trancher avant le 21/12 si le budget bêta
  suppose le plan gratuit.
- Le consentement de la liste d'attente ne couvre pas encore la prospection commerciale :
  la copie du formulaire doit être corrigée avant la première campagne.