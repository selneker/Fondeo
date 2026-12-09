# Dossiers de revue indépendante

Quatre lots pour des sessions **neuves, en lecture seule**. Règle unique :
**décris, ne corrige pas.** Une session de revue produit des constats (fichier,
ligne, scénario, gravité), jamais de correctif sur `main`.

Motif : les PR #17 à #41 (dont #27, #28, #29, #34, #35, #37, #38, #30, #31,
#33, #23) ont été fusionnées **sans aucune revue**. Ces lots couvrent les
chemins qui touchent l'argent et l'authentification.

| Lot | Fichier | Périmètre | PR |
|---|---|---|---|
| a | `01-orders.md` | commandes, exécution, réconciliation | #27, #28, #29, #34, #37 |
| b | `02-wallet-deposits-sms.md` | wallet, dépôts, ingestion SMS | #21, #32, #35, #38, #39 |
| c | `03-auth-invitations-billing.md` | auth, invitations, facturation | #30, #31, #33, #23, #17, #18 |
| d | `04-infra-front.md` | Worker proxy, render.yaml, stockage du jeton, front | — |

Méthode commune :

1. Lire le code et les tests du lot, pas seulement le diff.
2. Pour chaque invariant, dire s'il est **prouvé par un test**, **seulement en
   code**, ou **non vérifié**.
3. Tenter les scénarios d'entrelacement listés (test local, base jetable) ;
   noter ce qui a été réellement exécuté et ce qui ne l'a pas été.
4. Ne rien modifier. Sortie = liste de constats priorisés (critique / haute /
   moyenne / basse), chacun avec la preuve.