# Facturation + Recharge · assemblage des écrans refondus

Ce dossier contient la refonte des écrans Facturation du panel revendeur
(plans, abonnement, paiement confirmé, route `/billing`) et l'écran de recharge
du portefeuille revendeur (`#/wallet/recharge`, capture « Add credits » fournie
par le mainteneur : packs de crédits + bonus, montant personnalisé, recharge
automatique, carte bancaire VISA avec numéro de carte segmenté 4-4-4-4 à la
façon des cases OTP de la vérification e-mail, récapitulatif d'achat).

Livré par la branche `feat/billing-pages`, empilée sur `feat/topups-pages` : la
refonte réutilise les composants CSS de cette PR (ohero, es, skl-rows, seg, qm)
et sa bibliothèque d'icônes Keyline (`ki()`).

## Appliquer la refonte

Depuis la racine du dépôt (Node 18 ou plus récent) :

```bash
node frontend/billing/apply.js
git add frontend/index.html
git commit -m "feat(panel): apply the Billing screens rebuild and wallet recharge"
```

Le script :

- vérifie chaque ancre (une seule occurrence attendue) et s'arrête avec un
  message clair si `frontend/index.html` a bougé depuis la base de la PR ;
- refuse de s'exécuter deux fois (garde d'idempotence) ;
- si l'assemblage Topups + Réglages n'est pas encore posé, il **exécute
  d'abord `frontend/topups/apply.js`** (son cache d'icônes local rend le run
  reproductible hors ligne) : une seule commande suffit sur un arbre propre ;
- lit les tracés des 7 icônes Keyline additionnelles depuis
  `frontend/billing/icons.json` (réponse brute de l'API Iconify, commitée
  ici pour un run reproductible sans réseau) et les fusionne dans `KEYLINE` ;
- affiche le SHA-256 du fichier produit. Référence vérifiée au navigateur
  (base = `feat/topups-pages` 1874637 + les deux assemblages) :
  `19c94adc616b0fb451fca392f7f023a64f5979f3bf696fbd2a42b21fe0fdb816`.

## Contenu

- `apply.js` — assemblage ancré (CSS, icônes, routes `/billing` et
  `/wallet/recharge`, lien « Recharger » sur le portefeuille, quatre écrans) ;
- `css_billing.txt` — section CSS ajoutée en fin de feuille du panel :
  segmented control et switch (uiarc.dev), slider et pouce (uiarc.dev),
  cartes de plans et packs de crédits (inspiration CollectUI pricing /
  add-credits), récapitulatif d'achat (CollectUI checkout), cases du numéro
  de carte reprenant le composant OTP du panel (groupées 4-4-4-4), palette
  Graphite ;
- `new_plans.js` — Plans en cartes + bascule Mensuel/Annuel ; mêmes appels
  (`GET /billing/plans`, `GET /subscriptions/current`) et même checkout
  (`POST /subscriptions/checkout` → redirection `response.url`) ;
- `new_subscription.js` — Abonnement : bandeau de statut, plan courant,
  limites, historique ; annulation/reprise inchangées ;
- `new_success.js` — Paiement confirmé : même sondage (5 s pendant 2 min) ;
- `new_recharge.js` — Recharge : solde + mini-graphique 14 jours
  (`GET /wallet`, `GET /wallet/entries`), packs, slider, recharge
  automatique, carte bancaire (formulaire à cases segmentées), récapitulatif
  et achat **simulé** ;
- `icons.json` — cache des tracés Keyline (credit-card, lock,
  sliders-horizontal, coins, circle-plus, zap, receipt).

## Carte bancaire : simulation assumée

`RULES.md` interdit tout appel réel impliquant de l'argent : la recharge par
carte est simulée dans le panel, comme sur la capture (« Simulated checkout »).
Aucune écriture API n'existe ni n'est appelée. Seuls la marque, les quatre
derniers chiffres et l'expiration de la carte sont conservés (localStorage) ;
le numéro complet et le CVC ne sont jamais stockés ni envoyés. Les tarifs des
packs sont les valeurs de référence de la maquette ; la tarification définitive
sera portée par le serveur. Le solde et la consommation affichés viennent
toujours de l'API.

## Vérification

- `node --check` sur le script du panel assemblé : OK ;
- navigateur headless avec API simulée (`fetch` moquée) : les écrans
  `/billing`, `/billing/plans` (bascule Mensuel/Annuel, prix et libellés des
  CTA actualisés), `/billing/subscription`, `/billing/success` (état en
  attente, redirection quand actif), `/wallet` (bouton Recharger) et
  `/wallet/recharge` (packs, slider, interrupteur persistant, formulaire de
  carte — saisie, collage et répartition des 16 chiffres, expiration, CVC,
  validation — achat simulé confirmé) : zéro erreur console ;
- 390 px : aucun débordement horizontal sur les cinq écrans ; les cases du
  numéro de carte passent en deux rangées de huit (groupes de quatre
  conservés).

## Ressources design (exclusives)

- https://uiarc.dev — segmented control, switch, slider (composants animés) ;
- https://collectui.com — inspiration cartes de plans, packs « add credits »
  et récapitulatif de paiement (checkout) ;
- https://designbookmark.com — composants existants du panel, dont les cases
  OTP réutilisées pour le numéro de carte ;
- https://keylineicons.com — icônes (MIT), servi via l'ensemble Iconify ;
- https://easyui.site — patterns des écrans Topups/Réglages de la PR
  sous-jacente, inchangés ici.
