# Sauvegarde & restauration — plan (aucun code)

Statut : **plan seulement**, 2026-12-10. Aucun jeton R2 n'existe : le fondateur le
créera (portée exacte au §4). Aucune commande décrite ici n'a été exécutée.

## 1. Objectif et couverture

Sauvegarder la base **Neon** de façon **quotidienne** vers un stockage objet
**R2**, avec une **fenêtre de restauration longue** que la PITR Neon ne couvre pas,
et une **procédure de restauration que le fondateur exécute lui-même sur une copie**.

Ce que Neon fournit déjà (constaté) :

| Mécanisme Neon | Fenêtre | Suffit pour |
|---|---|---|
| PITR (point-in-time) | **6 h** (`history_retention_seconds = 21600`) | annuler une erreur humaine récente |
| Branche dédiée `dev` | — | bac à sable, pas une sauvegarde |
| Snapshots API (`create_snapshot`) | selon le plan | **à confirmer** : peut être payant |

Constat : la PITR de 6 h **ne protège pas** contre une corruption découverte après
plusieurs jours. D'où le dump quotidien.

## 2. Ce que la sauvegarde contient

- **Dump logique complet** (`pg_dump --format=custom`) : schéma + données.
- Un **manifeste** par exécution : horodatage, nom du fichier, `sha256`, nombre de
  lignes par table (résumé), version de `pg_dump`, état des migrations appliquées.
- Les **rôles** Neon sont propres au projet et non restaurables par `pg_dump` :
  à recréer à la main (documenté au §6).

Ne sont **pas** sauvegardés ici : les fichiers objets (R2/S3 éventuels), les
variables d'environnement, les secrets. À traiter séparément.

## 3. Où tourne la tâche

**GitHub Actions, cron quotidien** (déjà disponible, gratuit pour ce volume) —
pas de nouvelle infrastructure, pas de dépendance à Render.

```
on:
  schedule: [{ cron: '17 2 * * *' }]   # 02:17 UTC, hors fenêtre de maintenance (mer. 05–06 UTC)
  workflow_dispatch: {}
```

Étapes du job (descriptives) :

1. `pg_dump` depuis `DATABASE_URL_UNPOOLED` (connexion **directe**, pas le pooler).
2. `age` : chiffrement avec la **clé publique** de sauvegarde.
3. `sha256` du fichier chiffré + écriture du manifeste.
4. Upload vers R2 (bucket `fondeo-backups`, clé `daily/YYYY-MM-DD.dump.age`).
5. Purge des fichiers plus vieux que la rétention (§5) via une règle de cycle de vie R2.
6. Échec du job = notification (le job doit **échouer fort** si le dump ou l'upload échoue).

Alternative si R2 est écarté : n'importe quel S3-compatible (Backblaze B2,
Scaleway) ; la seule contrainte est la compatibilité S3 et le coût du stockage.

## 4. Secrets et portée des jetons

| Secret (GitHub Actions) | Contenu | Portée |
|---|---|---|
| `BACKUP_DATABASE_URL` | URL **non poolée** Neon | rôle Postgres **read-only** dédié (voir ci-dessous) |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | clé API R2 | **Object Read & Write sur le seul bucket `fondeo-backups`** — jamais un jeton de compte |
| `R2_ENDPOINT` / `R2_BUCKET` | endpoint S3 R2, nom du bucket | — |
| `BACKUP_AGE_PUBLIC_KEY` | clé publique `age` | publique (chiffrement uniquement) |

**Rôle Postgres dédié (recommandé)** : créer un rôle `backup` avec accès
`read_only` (Neon le propose) plutôt que réutiliser le propriétaire. La clé de
sauvegarde compromise ne peut alors ni écrire ni supprimer en base.

**Clé de déchiffrement** : la clé **privée** `age` n'est **jamais** dans GitHub ;
le fondateur la garde hors ligne. CI et base compromises ne suffisent donc pas à
lire les sauvegardes.

## 5. Chiffrement et rétention

- Chiffrement : **`age`** (une clé publique, une privée). Simple, audité, sans
  dépendance à un service. Repli équivalent : `gpg --symmetric` avec phrase secrète
  stockée hors CI.
- Rétention proposée :
  - **quotidien : 30 jours** ;
  - **mensuel : 12 mois** (le 1er du mois, conservé) ;
  - suppression automatique par **règle de cycle de vie R2** (pas par la CI, qui
    pourrait échouer avant la purge).
- Coût : quelques Mo/jour compressés → négligeable.

## 6. Procédure de restauration (faite par le fondateur, sur une copie)

Jamais directement sur la production. Étapes :

1. **Créer une cible jetable** : une branche Neon (`restore-<date>`) ou une base
   locale, à partir de la production actuelle.
2. Télécharger le dump chiffré + son manifeste depuis R2.
3. Vérifier `sha256` contre le manifeste (§7).
4. Déchiffrer avec la clé privée `age` (hors ligne).
5. `pg_restore --no-owner --clean --if-exists -d <cible> daily/YYYY-MM-DD.dump.age`.
6. **Recréer les rôles** Neon nécessaires (non inclus dans le dump).
7. Contrôles : tables attendues, comptages (`users`, `organizations`, `wallets`,
   `orders`), `prisma migrate status` sur la copie.
8. Ne rien basculer vers la production sans décision explicite du fondateur.

**Chemin rapide** pour une erreur récente (< 6 h) : PITR Neon, pas le dump.

## 7. Vérification d'intégrité

- **À chaque exécution** : `sha256` du fichier chiffré + manifeste (horodatage,
  taille, comptages). Un job en échec = sauvegarde absente → bruit immédiat.
- **Mensuel (recommandé)** : *restore drill* automatique sur une branche jettable —
  `pg_restore --list` (le dump est lisible) puis restauration réelle et comptage
  minimal, puis suppression de la branche. Un backup jamais restauré n'est pas un
  backup.
- **Alerte** si deux jours consécutifs sans sauvegarde réussie.

## 8. À définir par le fondateur avant mise en œuvre

1. Bucket R2 (nom, région) et jeton **scopé** — tu le crées.
2. Rôle Postgres `backup` read-only (nom) — à créer dans Neon.
3. Clé `age` : tu génères la paire, tu me donnes la **publique**, tu gardes la privée.
4. Rétention retenue (proposition : 30 j / 12 mois).
5. Destinataire des alertes (e-mail, webhook).

Aucun de ces éléments n'est créé ni modifié par l'agent.
