# Tri des avis de dépendances

Revue : 10/12/2026 — prochaine revue : 10/03/2027.
Commande de référence : `npm audit --omit=dev` (lockfile commité, Node 22).

## État mesuré

```
critical: 0 · high: 5 · moderate: 0 · low: 0 · info: 0
```

Cinq entrées « high » se ramènent à **trois avis**, dont un seul atteint le processus
serveur. Aucun n'est corrigible sans changement majeur (`npm audit fix --force` propose
`prisma@7` et `zod@4`, deux montées majeures).

| Avis | Paquet (version) | Chaîne | Atteignable en production ? | Décision |
| --- | --- | --- | --- | --- |
| GHSA-mrhx-c7xc-m3w5 — CWE-770, consommation mémoire en validant des collections non bornées | `zod@3.25.76` (direct) | runtime : DTO de l'API | **Oui, partiellement** — borné (voir ci-dessous) | Nouvelles bornes + montée `zod@4` dans un lot séparé |
| GHSA-ggr8-5vv4-36mx — épuisement de pile en fusionnant des graphes récursifs | `deepmerge-ts` via `@prisma/config` | CLI `prisma` (build/migrate) | Non | Reporté |
| GHSA-7589-6fvf-x4pw — ReDoS dans les gabarits `Schema.TemplateLiteral` | `effect` via `@prisma/config` | CLI `prisma` | Non | Reporté |

Les deux derniers n'existent que dans l'arbre de la **CLI** `prisma`
(`node_modules/prisma` → `@prisma/config` → `deepmerge-ts`, `effect`).
`@prisma/client`, le paquet chargé par le processus serveur, ne déclare aucune de ces
dépendances : rien de cet arbre n'est exécuté au runtime de l'API.

## Pourquoi `zod` reste acceptable jusqu'à la montée

L'avis porte sur la validation d'une collection de taille arbitraire (tableau, `record`)
sans borne : la mémoire consommée suit la taille de l'entrée. Trois limites s'appliquent
aujourd'hui :

1. **Corps plafonné à 1 Mo** — `src/main.ts` : `useBodyParser('json', { limit: '1mb' })`
   et idem pour `urlencoded`. Aucune entrée de validation ne dépasse 1 Mo.
2. **Tableaux déjà bornés** — `src/api-keys/api-keys.dto.ts` (`.max(3)`) et
   `src/organizations/organizations.dto.ts` (`.max(50)`).
3. **`record` borné par ce lot** — `src/orders/orders.dto.ts` : `metadata` était
   `z.record(z.unknown())` sans limite (20 clés et 4 Ko sérialisés désormais, avec test).
   C'était le seul `z.record` de `src/`.

Reste : la montée `zod@4` est bloquée par `nestjs-zod` (compatibilité des DTO et du
`cleanupOpenApiDoc`) et par la génération OpenAPI. Elle se fait sur une branche dédiée,
jamais dans le lot de durcissement, et pas avec `npm audit fix --force`.

## Ce qui est en place

- `docs` : ce fichier, relu à chaque audit trimestriel.
- CI : `npm audit --omit=dev` s'exécute **sans faire échouer** le job (job
  `dependency-audit` de `.github/workflows/ci.yml`) et publie le rapport dans le résumé
  du run. Non bloquant au départ : l'objectif est de voir apparaître un `critical`, pas
  de bloquer la CI sur des avis déjà triés.
- Aucun `npm audit fix --force` n'a été lancé : il traverserait deux majeures.

## Critère de passage en bloquant

Rendre l'étape bloquante (`--audit-level=critical`) quand : `critical` = 0 **et**
`npm audit --omit=dev` est stable deux revues de suite. Un `critical` nouveau, lui,
justifie une exception immédiate, quelle que soit l'accessibilité supposée.

## Révision

| Date | Auteur | État |
| --- | --- | --- |
| 10/12/2026 | durcissement sécurité | 0 critique, 5 high (dont 3 avis), zod borné, CLI hors runtime |
