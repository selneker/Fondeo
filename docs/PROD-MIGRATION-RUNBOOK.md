# Runbook — migrations en production

Statut : **plan seulement**, 2026-12-10. Aucune commande ici n'a été exécutée
contre la production. Aucune fusion, aucune modification d'infra.

## Pourquoi ce document

Un `npx prisma migrate deploy` lancé sans surcharger `DATABASE_URL` lit `.env`
et écrit sur la base de `.env`. Le 2026-12-10, `.env` pointait sur l'unique
branche Neon (`production`) : une migration en attente y a été appliquée par
inadvertance. Elle était idempotente et non destructive, mais la cause doit être
supprimée. Ce runbook fixe la seule manière d'écrire **volontairement** en prod.

## 1. État attendu

Dépôt (`prisma/migrations/`) — **13 migrations** :

```
0_init
1_plan_currency_usd
2_wallet_ledger
3_wallet_org_scoped_idempotency
4_beta_invites
5_wallet_deposits
6_order_cost_sale_quota
7_deposit_requests
8_orders_no_empty_upstream_id
9_sms_deposit_events
90_email_only_waitlist
91_sms_match_unique
92_waitlist_prospection
```

> Les préfixes `90_`/`91_`/`92_` sont volontaires : Prisma compare le numéro de tête
> **comme une chaîne**, donc `10_` se rangeait avant `4_` (incident réparé par #66).

État de la production (constaté) :

- migrations **0 → 9** appliquées ;
- **`10_email_only_waitlist`** : ancien nom enregistré (incident) — **ignoré** par
  Prisma, aucune action ;
- **`90_email_only_waitlist`**, **`91_sms_match_unique`** et
  **`92_waitlist_prospection`** : **en attente**.
- Après application : **13 migrations**, `migrate status` = *up to date*.

## 2. Règle d'or

> Toute commande Prisma visant la production fournit `DATABASE_URL` **et**
> `DATABASE_URL_UNPOOLED` **sur la ligne de commande**. Jamais via `.env`.

Pourquoi les deux : `prisma/schema.prisma` déclare `url = DATABASE_URL` et
`directUrl = DATABASE_URL_UNPOOLED` ; `migrate` utilise la connexion **directe**
(non poolée).

## 3. Avant (pré-vol obligatoire)

1. **Sauvegarde d'abord** : snapshot/PITR Neon ou dump récent (voir
   `docs/BACKUP-RESTORE.md`). Une migration sans sauvegarde récente ne se lance pas.
2. **Lire l'état**, sans écrire :

   ```bash
   DATABASE_URL='<prod-direct>' DATABASE_URL_UNPOOLED='<prod-direct>' \
     npx prisma migrate status
   ```

   Attendu : *3 migrations en attente* (`90_`, `91_`, `92_`), aucune autre.
3. **Vérifier la cible** : la sortie de `status` doit nommer la base de production
   (`neondb` sur la branche `production`). Si le nom d'hôte n'est pas celui attendu,
   **arrêter**.
4. Prévenir : personne d'autre ne déploie au même moment.

## 4. Application

```bash
DATABASE_URL='<prod-direct>' DATABASE_URL_UNPOOLED='<prod-direct>' \
  npx prisma migrate deploy
```

- `90_email_only_waitlist` : `ALTER TABLE waitlist_entries ALTER COLUMN name/whatsapp
  DROP NOT NULL` — **idempotent** (déjà appliqué sous l'ancien nom sur la prod) ;
- `91_sms_match_unique` : `DROP INDEX …_requestId_idx` + `CREATE UNIQUE INDEX …_requestId_key`.

Aucun redémarrage de service n'est requis (Render ne joue pas les migrations :
`render.yaml` n'a ni `preDeployCommand` ni étape migrate).

## 5. Après (post-vol)

```bash
DATABASE_URL='<prod-direct>' DATABASE_URL_UNPOOLED='<prod-direct>' \
  npx prisma migrate status        # attendu : "Database schema is up to date!"
```

Contrôles ciblés (lecture seule) :

```sql
-- index unique présent ?
SELECT indexname FROM pg_indexes
 WHERE tablename = 'sms_deposit_events' AND indexname LIKE '%requestId%';
-- 90_ : colonnes nullables ?
SELECT is_nullable FROM information_schema.columns
 WHERE table_name = 'waitlist_entries' AND column_name IN ('name','whatsapp');
```

Puis : sonde applicative (`GET /health/ready`), et un parcours court sur le panel.

## 6. Empêcher une commande locale de toucher la prod

1. **`.env` pointe sur la branche `dev`** (fait en #73) — condition nécessaire.
2. Ne **jamais** mettre les URLs de prod dans `.env`, un `export` de shell, ou un
   fichier versionné.
3. **Garde-fou optionnel (à décider)** : un script `npm run db:migrate:prod` qui
   refuse de tourner si
   - l'hôte cible n'est pas dans une liste blanche (`<mdp>@<host-prod>`), ou
   - `CONFIRM_PROD=yes` n'est pas posé ;
   et qui **affiche l'hôte** avant d'agir. Petite surface, gros effet.

## 7. Rollback

Prisma ne défait pas une migration. En cas de problème :

- **< 6 h** : restauration PITR Neon (chemin rapide) ;
- au-delà : restaurer le dump (voir `docs/BACKUP-RESTORE.md`), puis rejouer.

Toujours sur une **copie**, jamais directement sur la prod.

## 8. Checklist (à cocher à chaque migration de prod)

- [ ] Sauvegarde récente confirmée (snapshot/PITR ou dump < 24 h)
- [ ] `migrate status` lu : cible **production**, migrations attendues en attente
- [ ] URLs prod fournies **sur la ligne de commande** (jamais `.env`)
- [ ] `migrate deploy` exécuté, sortie sans erreur
- [ ] `migrate status` = *up to date* ; index/colonnes vérifiés
- [ ] `/health/ready` OK ; parcours panel court effectué
