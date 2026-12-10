# Task: feat/billing-pages

Source : demande mainteneur, session 2026-12-10 (« Tu occupe maintenant sur les pages
/billing, /billing/plans, /subscriptions, /success ; champs du numéro de paiement à la
VISA, style des cases comme l’OTP de vérification e-mail ; recharge wallet revendeur
comme la capture d’écran fournie »).
Règles design : `design_ressources_rules.md` — composants exclusivement depuis
uiarc.dev / designbookmark.com / easyui.site / collectui.com, icônes Keyline
(keylineicons.com, MIT, servi par l’ensemble Iconify). Aucun style inventé hors ces
ressources. SDUI : `docs/sdui/panel.v2.json` (v2, additif uniquement).

Branch : `feat/billing-pages`, créée depuis `feat/topups-pages` (1874637) — pile
assumée : la refonte Facturation réutilise les composants CSS posés par la PR Topups
(`frontend/topups/css_topups.txt` : ohero, es, skl-rows, qm, ttabs) et sa bibliothèque
d’icônes Keyline (`ki()`), conformément au programme de refonte écran par écran.

## Goal

Refondre les écrans Facturation du panel revendeur (`frontend/index.html`), ajouter la
route `/billing`, et créer l’écran de recharge du wallet revendeur à la capture
d’écran (packs crédits + bonus, montant personnalisé, recharge automatique, carte
bancaire VISA, récapitulatif d’achat), livrés en composants lisibles + script
d’assemblage ancré, comme la PR Topups.

## Scope

1. `/billing` (nouvelle route) → rend l’écran abonnement (facturation = la page
   d’accueil de la facturation).
2. `/billing/plans` — refonte : cartes de plans (nom, prix mensuel/annuel, limites,
   accès API), bascule Mensuel/Annuel (segmented control Arc), badge plan actuel,
   checkout inchangé (`POST /subscriptions/checkout` → redirection `response.url`).
3. `/billing/subscription` — refonte : bandeau de statut (ohero), plan courant (kv),
   limites (metric cards + jauges qm), historique (timeline), annuler/garder inchangés.
4. `/billing/success` — refonte : bandeau live pulsant, sondage conservé tel quel
   (5 s pendant 2 min, `startPoller`), redirection vers l’abonnement quand actif.
5. `/wallet/recharge` (nouvel écran, lien depuis `#/wallet`) — capture d’écran :
   solde + mini-graphique 14 jours (dépenses réelles issues de `/wallet/entries`),
   packs de crédits avec bonus, montant personnalisé (slider), recharge automatique
   (interrupteur + seuil segmenté), carte enregistrée (VISA) + formulaire de carte,
   récapitulatif + achat.
6. Champ du numéro de carte : boîtes segmentées façon OTP (maquette vérification
   e-mail : cases creuses Graphite 900, remplies Graphite 700), groupées 4-4-4-4
   comme sur une carte VISA, plus expiration (MM/AA) et CVC segmentés. Comportement
   copié de `bindOtp` : avance, retour, flèches, collage, pavé numérique.

## Contraintes (dépôt)

- Aucun appel réel impliquant de l’argent : la recharge par carte est **simulée** côté
  panel (comme la capture : « Simulated checkout ») ; aucun endpoint carte n’existe.
  Aucune fausse donnée : le solde et le journal viennent de l’API ; les packs affichent
  les valeurs de référence de la capture en attendant la configuration serveur.
- L’état de la recharge automatique et de la carte saisie reste local (localStorage /
  mémoire de page), affiché comme préférence locale en attendant le backend.
- Mêmes appels API, mêmes portes (rôle, e-mail vérifié) que les écrans actuels.
- SDUI v2 : mises à jour purement additives (billing.success, wallet, wallet.recharge
  documenté simulé) + entrée changelog.

## Acceptance criteria

- `node frontend/billing/apply.js` sur un arbre propre produit `frontend/index.html`
  assemblé (Topups d’abord si absent, puis Facturation), imprimé sha256, idempotent.
- `node --check` sur le script du panel après assemblage.
- Navigateur headless (fetch moqué) : 390 px et 1366 px, zéro erreur console, aucun
  débordement horizontal ; captures des quatre écrans + recharge.
- `#/billing` rend l’abonnement ; `#/wallet/recharge` accessible depuis `#/wallet`.
- Checkout, annulation, reprise, sondage succès : comportements identiques à main.
- Composants seulement des ressources design autorisées (citées en tête de
  css_billing.txt) ; icônes Keyline uniquement.

## Checklist

- [x] Branche `feat/billing-pages` depuis `feat/topups-pages`, arbre propre
- [x] tasks/billing-ui.md (ce plan) écrit avant l’exécution
- [x] Icônes Keyline additionnelles récupérées + cache `frontend/billing/icons.json`
- [x] `css_billing.txt` : plan cards, recharge, carte segmentée (4-4-4-4), slider,
      interrupteur, récap achat — patterns cités (uiarc.dev / collectui.com)
- [x] `new_plans.js` / `new_subscription.js` / `new_success.js` / `new_recharge.js`
- [x] `apply.js` ancré + idempotent (délègue l’assemblage Topups si nécessaire)
- [x] Routes `#/billing` et `#/wallet/recharge` + lien « Recharger » sur `#/wallet`
- [x] Vérification navigateur (zéro erreur console, 390 px sans débordement)
- [x] SDUI v2 additive + changelog
- [x] `frontend/billing/README.md` (guide d’assemblage)
- [ ] Commits Conventional + push + PR (base `feat/topups-pages`) — en cours

## Verification

`node --check` sur le script du panel assemblé : OK. Navigateur headless
(Chromium via agent-browser) avec `fetch` moquée sur une copie de prévisualisation :
- `/billing/plans` : 4 cartes de plans, bascule Mensuel/Annuel (prix 19/49/199 →
  190/490/1990, libellés des CTA actualisés « Choisir · annuel »), badge Actuel ;
- `/billing/subscription` : bandeau de statut, kv, limites, historique, actions ;
- `/billing/success` : état PENDING affiché puis redirection quand ACTIVE ;
  sondage 5 s / 2 min conservé ;
- `/billing` : rend l’écran abonnement ;
- `/wallet` : bouton « Recharger » ; `/wallet/recharge` : packs (sélection,
  bonus), slider (remplissage 21 % à 5 000, mise à jour du récap), interrupteur
  persistant (localStorage), formulaire de carte (saisie « 4242…4242 » répartie
  sur les 16 cases groupées 4-4-4-4, expiration MM/AA, CVC, validation,
  carte mémorisée « VISA •••• 4242 », seuls marque/4 derniers/expiration
  stockés), achat simulé confirmé, avertissement « En baisse » testé au solde
  bas ; zéro erreur console sur tous les écrans ;
- 390 px : aucun débordement horizontal (5 écrans), cases du numéro en 2 rangées
  de 8.

Pipeline reproductible : `git checkout -- frontend/index.html` puis
`node frontend/billing/apply.js` sur arbre propre → SHA-256 identique au fichier
testé : 19c94adc… (l’assemblage Topups absent est exécuté d’abord
automatiquement).

## Decisions taken alone

- Pile sur `feat/topups-pages` : la refonte Facturation réutilise les composants
  CSS et les icônes Keyline de cette PR non fusionnée ; l’assemblage de mon
  script l’exécute d’abord quand il est absent.
- La route `/billing` rend l’écran abonnement (alias), comme le lien « Facturation »
  de la sidebar.
- Packs et tarifs : valeurs de référence de la capture du mainteneur, affichées
  avec une note « tarifs de référence » ; aucun inventage de données de compte
  (solde et consommation viennent de l’API).
- Carte : mémorisation locale de marque/4 derniers/expiration seulement ; le
  numéro complet et le CVC ne quittent jamais le formulaire. Recharge
  automatique : préférence locale, automatisation serveur documentée comme
  à venir.
- `frontend/index.html` n’est PAS commité assemblé (même convention que la PR
  Topups) : le mainteneur exécute `node frontend/billing/apply.js` puis commit.

## Not included

- Toute écriture API de recharge par carte (aucun endpoint n’existe) ;
- l’automatisation serveur de la recharge automatique ;
- la tarification des packs côté serveur.
