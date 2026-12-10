# Topups · assemblage des cinq écrans refondus

Ce dossier contient la refonte des écrans Topups du panel revendeur
(catalogue, vérifications de pseudo, commandes, nouvelle commande, détail
commande) livrée par la branche `feat/topups-pages`.

`frontend/index.html` est un fichier unique de ~560 Ko : au lieu d'un diff
géant impossible à relire, la refonte est livrée en composants lisibles plus
un script d'assemblage deterministe qui reconstruit le fichier exact attendu.

## Appliquer la refonte

Depuis la racine du dépôt (Node 18 ou plus récent) :

```bash
node frontend/topups/apply.js
git add frontend/index.html
git commit -m "feat(panel): apply the Topups screens rebuild"
```

Le script :

- vérifie chaque ancre (une seule occurrence attendue) et s'arrête avec un
  message clair si `frontend/index.html` a bougé depuis la base de la PR ;
- refuse de s'exécuter deux fois (garde d'idempotence) ;
- récupère les tracés des 30 icônes Keyline depuis l'ensemble Iconify
  `keyline-icons` (canal officiel listé par keylineicons.com, MIT) ; hors
  ligne, il lit un fichier `icons.json` posé à côté de lui (réponse brute
  de l'API) ;
- affiche le SHA-256 du fichier produit : s'il est identique à la référence
  de la PR, le résultat est octet pour octet celui qui a été testé ; sinon la
  base a évolué, relire le diff avant de commit.

## Contenu

- `apply.js` — assemblage ancré (CSS, icônes, chrome de la sidebar, cinq
  écrans) ;
- `css_topups.txt` — section CSS ajoutée à la feuille du panel : patterns
  Arc (tabs à pilule glissante, segmented control, metric card, empty
  state, skeleton, number field, copy button, usage meter) adaptés à la
  palette Graphite, récapitulatif de paiement CollectUI (checkout) ;
- `new_catalog.js`, `new_playerchecks.js`, `new_orders.js`,
  `new_ordernew.js`, `new_orderdetail.js` — les cinq écrans reconstruits,
  mêmes appels API, filtres, pagination, idempotence, quota et polling.

## Ressources design (exclusives)

- https://uiarc.dev — patterns de composants (MIT) adaptés en JS natif ;
- https://collectui.com — inspiration récapitulatif de paiement ;
- https://keylineicons.com — icônes (MIT), servi via l'ensemble Iconify ;
- https://designbookmark.com — composants existants du panel (sidebar,
  dynamic menu), inchangés ici.
