# Topups + Réglages · assemblage des neuf écrans refondus

Ce dossier contient la refonte des écrans Topups du panel revendeur
(catalogue, vérifications de pseudo, commandes, nouvelle commande, détail
commande) puis des écrans Réglages (profil, organisation, clés API, usage
d'une clé) livrée par la branche `feat/topups-pages`.

`frontend/index.html` est un fichier unique de ~560 Ko : au lieu d'un diff
géant impossible à relire, la refonte est livrée en composants lisibles plus
un script d'assemblage deterministe qui reconstruit le fichier exact attendu.

## Appliquer la refonte

Depuis la racine du dépôt (Node 18 ou plus récent) :

```bash
node frontend/topups/apply.js
git add frontend/index.html
git commit -m "feat(panel): apply the Topups and Réglages screens rebuild"
```

Le script :

- vérifie chaque ancre (une seule occurrence attendue) et s'arrête avec un
  message clair si `frontend/index.html` a bougé depuis la base de la PR ;
- refuse de s'exécuter deux fois (garde d'idempotence) ;
- récupère les tracés des 39 icônes Keyline depuis l'ensemble Iconify
  `keyline-icons` (canal officiel listé par keylineicons.com, MIT) ; hors
  ligne, il lit un fichier `icons.json` posé à côté de lui (réponse brute de
  l'API, commité ici pour un run reproductible sans réseau) ;
- affiche le SHA-256 du fichier produit : `31cb7e1bf205b436b5001b55e91c88750fd3e911406fe12e98e61dc7dcf18d54`
  — identique à la référence de la PR, le résultat est octet pour octet
  celui qui a été testé ; sinon la base a évolué, relire le diff avant de commit.

## Contenu

- `apply.js` — assemblage ancré (CSS, icônes, chrome de la sidebar, neuf
  écrans) ;
- `css_topups.txt` — section CSS ajoutée à la feuille du panel : patterns
  Arc (tabs à pilule glissante, segmented control, metric card, empty
  state, skeleton, number field, copy button, usage meter) adaptés à la
  palette Graphite, récapitulatif de paiement CollectUI (checkout) ;
- `css_settings.txt` — section CSS des écrans Réglages : avatar de profil
  (Arc), révélation de secret copiable (Arc password-field + copy-button),
  jauge de sélection des jeux (Arc usage meter) ;
- `new_catalog.js`, `new_playerchecks.js`, `new_orders.js`,
  `new_ordernew.js`, `new_orderdetail.js` — les cinq écrans Topups
  reconstruits, mêmes appels API, filtres, pagination, idempotence, quota
  et polling ;
- `new_profile.js`, `new_organization.js`, `new_apikeys.js`,
  `new_apikeyusage.js` — les quatre écrans Réglages reconstruits, mêmes
  appels API, permissions (rôles, plan Pro, e-mail vérifié), modales de
  confirmation et révocation de sessions ;
- `panel-fixes.patch` — variante « correctifs seuls » (+24/−1) : trois
  défauts préexistants sur main, vérifiés au navigateur headless — voir ci-dessous ;
- `icons.json` — cache des tracés Keyline (réponse brute de l'API Iconify)
  pour assembler hors ligne.

## Correctifs seuls (défauts préexistants sur main)

`panel-fixes.patch` corrige trois défauts présents sur `main` aujourd'hui,
indépendamment de la refonte :

1. **Débordement mobile 390 px** : `.pshell` place `align-items:flex-start`,
   donc `.pshell__main` se dimensionne en fit-content ; à 390 px, la page
   Réglages → Organisation fait 1432 px de large et le profil 624 px (mesuré
   au navigateur headless). `@media (max-width:900px){.pshell__main{width:100%}}`
   retend la colonne, le défilement horizontal revient au conteneur de tableau.
2. **Lignes clé/valeur écrasées** : sur les cartes étroites en deux colonnes
   (détail commande), le libellé `minmax(9rem,240px)` écrase la valeur en
   colonne illisible ; chaque `kv__row` passe en pile.
3. **Modale « Changer le rôle » silencieusement cassée** : `modal()` vide
   son DOM avant de résoudre la promesse, donc `$('#role-select')` est
   `null` dans le `.then` — le PATCH ne part jamais, aucun message d'erreur.
   Le choix est capturé par un écouteur « once » posé avant l'ouverture.

Vérifié : `git apply` sur la baseline produit le fichier testé ;
`node --check` OK (3 blocs) ; 10/10 tests Playwright (baseline déborde /
correctifs tendus à 390 px, PATCH `role=MEMBER` envoyé, toast affiché,
zéro erreur console).

## Ressources design (exclusives)

- https://uiarc.dev — patterns de composants (MIT) adaptés en JS natif ;
- https://collectui.com — inspiration récapitulatif de paiement ;
- https://easyui.site — patterns de tableaux et d'états vides, greffés sur
  les composants existants du panel ;
- https://keylineicons.com — icônes (MIT), servi via l'ensemble Iconify ;
- https://designbookmark.com — composants existants du panel (sidebar,
  dynamic menu), inchangés ici.
