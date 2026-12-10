# Ouverture bêta — calendrier et checklists (14 → 21 décembre 2026)

Statut : **plan opérationnel**, 2026-12-10. Aucun secret, aucune valeur réelle de
variable. Les commandes qui touchent la production sont des **gestes fondateur** :
l'agent les documente, ne les exécute pas (cahier v2 §2).

Décisions de départ (à confirmer ou ajuster par le fondateur) :

- **14 décembre** : messages d'invitation **sans code** + premier e-mail à la liste
  d'attente. Aucun code n'est distribué.
- **21 décembre** : remise en service de Render, **3 codes** aux trois premiers
  revendeurs, puis la vague suivante **48 h après** (le 23).
- **Cap bêta** : 3 revendeurs au départ (cahier §11.10), plafond de solde proposé
  50 USD par organisation et 150 USD au total, `ORDER_MAX_QUANTITY=1`.
- Render reste **suspendu** hors des fenêtres de test et d'ouverture.
- **Essai gratuit : 7 jours** (PR #89). Le seed de production applique
  `TRIAL.trialDays = 7` ; sans lui, l'API accorde encore 14 jours alors que le panel
  annonce 7.
- **Développement continu** : on ne gèle plus la semaine après le 14. Les règles de
  release ci-dessous protègent l'ouverture sans arrêter le développement.
- **Prospection automatisée** : livrée dans la PR #91 (annexe I) ; à activer seulement
  après Resend vérifié + `APP_URL` posé. La séquence manuelle reste le repli tant que le
  flag est à `false`.
- Une seule personne applique les gestes d'infrastructure ; chaque action laisse une
  preuve dans le journal (annexe J).

## Calendrier

### 11 → 13 décembre — suspension et préparation

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Suspendre le service Render `fondeo-api` (dashboard → Suspend) | capture « Suspended » + heure | Render non suspendable → régler avant le 14 |
| Développement continu : une branche + une PR par tâche, CI verte avant fusion | SHA de `main` et liste des PR ouvertes | une PR rouge ou sans preuve → ne pas fusionner |
| Pousser la liste d'attente (canaux du fondateur) vers `/waitlist` | nombre d'inscriptions avant/après | formulaire cassé → corriger avant le 14 |
| Préparer les 3 messages d'invitation (sans code) | brouillons + liste des 3 destinataires | moins de 3 revendeurs prêts → décaler une place |
| Sauvegarde Neon (dump + sha256) | fichier, sha256, horodatage | sauvegarde impossible → pas d'ouverture |

### 14 décembre (lundi) — messages d'invitation, sans code

**But** : annoncer l'ouverture du 21, obtenir un engagement, ne distribuer aucun code.

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Envoyer les 3 messages personnels : « la bêta ouvre le 21/12, votre code arrivera ce jour-là » | copie des 3 messages + heure d'envoi | un message contient un code ou un lien d'inscription → le retirer |
| Envoyer l'e-mail n° 1 à la liste d'attente (date d'ouverture + opt-in pour les offres, annexe I) | export de la liste, copie de l'e-mail, nombre d'envois/rebonds | consentement non couvert → envoyer seulement l'annonce, pas d'offre |
| Noter les réponses et les intentions | tableau des réponses | aucune réponse le 17 → relance téléphonique/WhatsApp |

Aucune création de code ce jour. Le panel admin affiche « Validité (jours) = 7 » par
défaut : ne pas créer de code avant le 21 (voir PR « invitation-expiry »).

### 15 décembre (mardi) — sauvegarde, restauration, valeurs Render

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Restaurer la sauvegarde du 13 dans une **branche Neon jetable** | id de branche, `prisma migrate status`, comptages comparés | restauration échouée → pas d'ouverture |
| Relire et saisir les variables Render (annexe A, noms seulement) | capture de la liste, valeurs masquées | une variable obligatoire manque → le boot échouera, corriger |
| Trancher `plan: starter` (payant) vs plan gratuit | capture du plan choisi | budget refusé → adapter le blueprint (hors agent) |

### 16 décembre (mercredi) — migrations à blanc

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Lire l'état de production (lecture seule, annexe B) | sortie de `migrate status` : 3 migrations en attente (`90_`, `91_`, `92_`) | autre écart → STOP |
| Rejouer `migrate deploy` sur une **copie** de production | sortie « up to date » sur la copie | échec sur la copie → ne pas toucher la production |
| Vérifier que `npm run db:seed` est idempotent sur la copie | sortie du seed, comptages inchangés | doublon créé → STOP |

### 17 décembre (jeudi) — Resend, échéance

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Vérifier `fondeo.store` chez Resend et poser DKIM (+ SPF, DMARC `p=none` au départ) | capture « Verified » + enregistrements DNS | domaine non vérifié le 17 → ouverture reportée |
| Renseigner `RESEND_API_KEY` et `MAIL_FROM=Fondeo <no-reply@fondeo.store>` | capture (valeur masquée) | `MAIL_FROM` encore sur `fondeo.app` → corriger |
| Envoyer un e-mail réel de vérification vers une boîte réelle | capture de réception + en-têtes (SPF/DKIM/DMARC) | spam ou échec DKIM → corriger avant le 21 |

Le défaut du code est `Fondeo <no-reply@fondeo.app>` : sans `MAIL_FROM` explicite,
Resend refuse l'expéditeur. C'est l'échéance la plus dure du calendrier.

### 18 décembre (vendredi) — répétition générale

Render est réactivé le temps de la répétition, **puis suspendu de nouveau**.

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Réactiver Render, attendre `/health/ready` | log de boot + réponse 200 | boot refusé → lire la variable manquante, corriger |
| Appliquer `90_`, `91_` et `92_` en production (annexe B) | `migrate status` = « up to date », index unique présent | migration échouée → restauration PITR, ouverture reportée |
| Lancer le seed de production (annexe C) | sortie du seed, comptages | écart inattendu → STOP |
| Vérifier le super-admin (annexe C) | connexion réussie + accès à `/admin/invitations` | connexion impossible → réinitialiser avant le 21 |
| Mesurer l'IP client derrière les 2 proxys (annexe D) | `sessions.ip` vs IP publique du client | IP de proxy → corriger `TRUST_PROXY_HOPS` et re-mesurer |
| Parcours bout-en-bout petite somme (annexe F) | id de commande, débit, écritures du grand livre | commande non livrée ou mal débitée → STOP |
| Suspendre Render de nouveau | capture « Suspended » | Render laissé ouvert → suspendre |

### 15 → 20 décembre — développement continu, sans gel

Le développement ne s'arrête pas après le 14. Quatre règles de release remplacent le
gel :

| Règle | Raison |
|---|---|
| CI verte obligatoire (typecheck + unit + e2e) avant toute fusion | une PR rouge n'entre pas dans la prod |
| Aucune migration fusionnée sans avoir été jouée sur une copie, puis en production le 18 (ou après le 21) | Render ne joue pas les migrations ; `main` doit rester déployable |
| Après le **20/12 18:00**, docs et copie seulement : plus de changement argent / auth / schéma | éviter une régression la veille de l'ouverture |
| Toute fusion `frontend/**` déploie le panel en production (`deploy-panel`) : vérifier la page après | le panel est public même Render suspendu |
| L'API reste suspendue : une fusion ne peut pas exposer l'API avant le 21 | Render est le seul chemin public de l'API |

| Action | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Relire et merger la prospection automatisée (PR #91) et les écrans non bloquants | PR, CI, captures | une PR casse l'inscription ou le panel → revert |
| Relire le journal de preuves (annexe J) | cases cochées | une preuve manquante → la produire ou reporter |
| Confirmer les 3 revendeurs (canal, identité, accord) | liste nominative interne | un revendeur muet → prévoir un remplaçant |

### 21 décembre (lundi) — ouverture

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Réactiver Render et vérifier `/health/ready` | 200 `database:true` | échec → ne pas distribuer de code |
| Créer 3 invitations depuis le panel admin, **Validité = 21 jours** (ou `expiresInDays: 21`) | 3 identifiants d'invitation + dates d'expiration | expiration avant le 28/12 → recréer avec 21 jours |
| Distribuer les codes un par un, par un canal privé, en demandant confirmation | heure d'envoi, accusé de réception | code exposé publiquement → révoquer et recréer |
| Vérifier les 3 inscriptions + e-mails vérifiés | 3 comptes, 3 `emailVerifiedAt` | inscription en échec → support, ne pas ouvrir plus |
| Surveiller la journée (annexe G) | métriques du jour | incident monétaire → coupure (annexe H) |

### 23 décembre (mercredi) — +48 h, vague suivante

| Action fondateur | Preuve à classer | Critère d'arrêt |
|---|---|---|
| Relire les 48 h : erreurs, commandes, soldes, e-mails | tableau de métriques | un incident non résolu → pas de nouveau code |
| Décider la taille de la vague (défaut : +2, ou maintien du cap de 3) | note de décision | cap §11.10 non levé → rester à 3 |
| Créer et distribuer les codes suivants (même règle de validité) | ids + dates | pas de feu vert → attendre |

### 24 → 28 décembre — première semaine

- Contrôles quotidiens de l'annexe G (15 min), sauvegarde vérifiée, journal d'incidents.
- Poursuite de la prospection (annexe I) selon le calendrier D+2/D+5/D+9/D+13.
- Développement autorisé hors chemins argent / auth / schéma ; les correctifs de sécurité
  ou d'argent passent en premier, avec sauvegarde et test.

## Annexe A — Variables Render à saisir (noms seulement)

Saisir dans le dashboard Render du service `fondeo-api`. Ne jamais coller une valeur
dans le dépôt, un ticket ou un message.

**Obligatoires (le boot refuse de démarrer sans elles en production) :**

| Nom | Valeur attendue |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `10000` |
| `DATABASE_URL` | URL Neon poolée de la branche `production` |
| `DATABASE_URL_UNPOOLED` | URL Neon directe de la branche `production` |
| `API_KEY_PEPPER` | ≥ 32 caractères aléatoires (gestionnaire de mots de passe) |
| `REGISTRATION_MODE` | `invite` |
| `INTEGRATIONS_MODE` | `live` |
| `SHOP2TOPUP_BASE_URL` | `https://shop2topup.com/api/endpoints/v1` |
| `SHOP2TOPUP_API_KEY` | clé réelle (format `<keyId>.<secret>`) |
| `SHOP2TOPUP_WEBHOOK_SECRET` | secret du webhook |
| `NEFERBYTE_BASE_URL` | `https://api.neferbyte.com` |
| `NEFERBYTE_API_KEY` | clé réelle |
| `BILLING_PROVIDER` | `manual` |
| `MAIL_PROVIDER` | `resend` |
| `RESEND_API_KEY` | clé réelle |
| `MAIL_FROM` | `Fondeo <no-reply@fondeo.store>` (domaine vérifié) |
| `PROSPECTION_ENABLED` | `false` au départ ; `true` après Resend vérifié (PR #91) |
| `CACHE_DRIVER` | `redis` |
| `QUEUE_DRIVER` | `bullmq` |
| `REDIS_URL` | injecté par le Key Value `fondeo-redis` |
| `CORS_ORIGINS` | `https://fondeo.store,https://www.fondeo.store` |
| `APP_URL` | `https://api.fondeo.store` (liens e-mail ; **obligatoire** si la prospection est activée) |
| `PANEL_URL` | `https://fondeo.store` |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY_HOPS` | `1` au départ, à corriger après la mesure (annexe D) |
| `ENABLE_API_DOCS` | `false` |
| `LOG_LEVEL` | `info` |

**Optionnelles selon l'activation :** `SMS_GATEWAY_SECRET`,
`SMS_GATEWAY_IP_ALLOWLIST`, `DEPOSIT_USDT_BEP20_ADDRESS`, `DEPOSIT_MVOLA_NUMBER`,
`DEPOSIT_ORANGE_NUMBER`, `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `ORDER_MAX_QUANTITY`
(laisser `1` en bêta).

**Key Value `fondeo-redis`** : aucune variable à saisir ; `REDIS_URL` est injecté.
Vérifier `maxmemoryPolicy: noeviction`.

## Annexe B — Migrations manuelles (runbook)

Source : `docs/PROD-MIGRATION-RUNBOOK.md`. Render **ne joue pas** les migrations.

1. **Sauvegarde d'abord** (snapshot/PITR Neon ou dump récent). Sans sauvegarde, on
   n'applique rien.
2. **Lire l'état, sans écrire** — la règle d'or : les deux URLs sur la ligne de commande,
   jamais via `.env`.

   ```bash
   DATABASE_URL='<prod-direct>' DATABASE_URL_UNPOOLED='<prod-direct>' \
     npx prisma migrate status
   ```

   Attendu : **3 migrations en attente** (`90_email_only_waitlist`,
   `91_sms_match_unique`, `92_waitlist_prospection`), aucune autre. Vérifier que l'hôte nommé est bien la
   production ; sinon, STOP.
3. **Appliquer** :

   ```bash
   DATABASE_URL='<prod-direct>' DATABASE_URL_UNPOOLED='<prod-direct>' \
     npx prisma migrate deploy
   ```

4. **Vérifier** : `migrate status` = « Database schema is up to date! », index unique
   `sms_deposit_events_requestId_key` présent, colonnes `name`/`whatsapp` nullables,
   puis `GET /health/ready`.
5. **Rollback** : Prisma ne défait pas une migration. Moins de 6 h → PITR Neon ;
   au-delà → restaurer le dump (`docs/BACKUP-RESTORE.md`).

## Annexe C — Seed et super-admin

- Seed idempotent : `npm run db:seed`. Il crée les plans, les jeux et les produits
  d'exemple **sans écraser** un catalogue déjà synchronisé, et ne crée le super-admin
  que si `SEED_SUPER_ADMIN_EMAIL` + `SEED_SUPER_ADMIN_PASSWORD` sont posés.
- Contre la production, fournir les deux URLs Neon sur la ligne de commande (annexe B) ;
  ne jamais laisser le CLI lire `.env`.
- Mot de passe : ≥ 10 caractères (contrôlé par le seed), fort et unique, stocké dans le
  gestionnaire de mots de passe. Aucune valeur par défaut.
- Le seed porte aussi l'**essai gratuit à 7 jours** (`TRIAL.trialDays = 7`, PR #89) :
  c'est l'étape qui aligne la base sur la copie du panel.
- Vérification : connexion sur `https://fondeo.store`, accès à `#/admin/invitations`,
  `isSuperAdmin = true` et `emailVerifiedAt` non nul en base (déjà vrai au 2026-12-10 :
  1 super-admin vérifié).

## Annexe D — Mesure de l'IP client derrière 2 proxys

Chaîne réelle : navigateur → Worker Cloudflare `fondeo-api` → Render → Express. Le
blueprint pose `TRUST_PROXY_HOPS=1` ; `docs/reviews/04-infra-front.md` §2 signale le
risque d'une IP de proxy.

1. Depuis un poste, relever son IP publique (`https://ifconfig.me` ou équivalent).
2. Se connecter normalement sur `https://fondeo.store` (chemin réel, pas localhost).
3. Lire la dernière session en base (Prisma Studio ou `SELECT`), champ `sessions.ip` :

   ```sql
   SELECT id, ip, "userAgent", "createdAt"
     FROM sessions
    ORDER BY "createdAt" DESC
    LIMIT 1;
   ```

4. Comparer. **IP identique** → `TRUST_PROXY_HOPS=1` suffit. **IP Cloudflare/Render**
   → passer à `2`, redémarrer, refaire la mesure. **IP inconnue** → vérifier que le
   Worker recopie bien l'en-tête, sinon STOP.
5. Classer la preuve sans écrire l'IP en clair dans un document (donnée personnelle) :
   « identique / proxy / inconnue », date, valeur de `TRUST_PROXY_HOPS` retenue.

## Annexe E — Resend (échéance 17 décembre)

1. Chez Resend, ajouter le domaine `fondeo.store` et suivre les enregistrements fournis
   (DKIM, SPF ; DMARC `v=DMARC1; p=none;` au départ).
2. Vérifier dans Cloudflare DNS ; attendre l'état « Verified ».
3. Dans Render : `MAIL_PROVIDER=resend`, `RESEND_API_KEY`, `MAIL_FROM` aligné sur le
   domaine vérifié.
4. Test réel : déclencher un e-mail de vérification (`POST /v1/auth/email/resend` après
   inscription) vers une boîte réelle ; vérifier réception, dossier spam et en-têtes
   `spf=pass`, `dkim=pass`, `dmarc=pass`.
5. Si le domaine n'est pas vérifié le 17 : l'ouverture est reportée ; les liens de
   vérification et de réinitialisation ne partiraient pas.

Rappel : le défaut du code est `Fondeo <no-reply@fondeo.app>` ; sans `MAIL_FROM`, les
e-mails partent d'un domaine non aligné.

## Annexe F — Parcours bout-en-bout petite somme (fondateur seulement)

Appels réels à Shop2Topup = **argent réel** : l'agent ne les exécute pas (cahier §2).

1. Créer un compte de test par invitation, vérifier l'e-mail, activer un jeu.
2. Créditer le portefeuille par un **ajustement manuel** admin d'un petit montant.
3. Passer la commande la moins chère (quantité 1), avec un Player ID de test valide.
4. Vérifier : commande `COMPLETED`, `upstreamOrderId` présent, débit =
   `prix × quantité`, une écriture `ORDER_DEBIT` avec `balanceAfter` correct,
   quota `TOPUP` consommé, aucun double débit.
5. Si `partial` ou `RECONCILE_REQUIRED` : aucune erreur — la revue manuelle est le
   comportement attendu, pas un recrédit automatique.
6. Classer : id de commande, montant, horodatage, capture du grand livre.

## Annexe G — Surveillance de la première semaine

| Métrique | Source | Seuil d'alerte | Action |
|---|---|---|---|
| Heures de calcul Neon | dashboard Neon | > 100 CU-heures/mois (prorata) | espacer la réconciliation (`ORDER_RECONCILE_INTERVAL_MINUTES`) |
| Bande passante Render | dashboard Render | > 5 Go/mois | réduire les réponses, surveiller |
| Commandes bloquées `PENDING`/`PROCESSING` | file « À réconcilier » | > 10 min | traiter à la main |
| Commandes `RECONCILE_REQUIRED` | admin | toute nouvelle | revue manuelle, jamais de recrédit auto |
| Solde total des portefeuilles | admin « Totaux » | > 150 USD | bloquer les dépôts |
| Erreurs 5xx / échecs de job | logs Render | hausse anormale | investiguer, coupure si argent |
| E-mails (rebonds, spam) | Resend | rebond > 2 % ou plainte | arrêter la prospection |
| Sauvegarde du jour | job R2 | absente ou sha256 différent | relancer, sinon coupure |

Contrôle quotidien de 15 min, consigné dans le journal (annexe J).

## Annexe H — Coupure d'urgence (suspendre Render)

Déclencheur : débit erroné, double crédit, fuite de code, compromission, ou incident
monétaire non compris.

1. **Suspendre `fondeo-api`** dans le dashboard Render (service → Suspend). Effet
   immédiat : l'API tombe, le panel reste servi mais toute action échoue ; le Worker
   renvoie `503 API_WAKING_UP`.
2. **Révoquer les codes non utilisés** (panel admin → Invitations → Révoquer, ou
   `POST /v1/admin/invitations/:id/revoke`).
3. **Geler les fusions** et n'appliquer aucun correctif sans sauvegarde.
4. **Prévenir les revendeurs** (message court : incident, commandes suspendues).
5. **Diagnostiquer** : logs Render, grand livre, commandes ; ne reprendre que lorsque la
   cause est comprise et corrigée.
6. **Reprendre** : réactiver Render, `/health/ready`, une commande de test, puis
   redémarrer la distribution des codes.

Note : `ORDER_MAX_QUANTITY` a un minimum de 1 (config) : il ne peut pas servir de
« bouton zéro ». La suspension Render est le seul coupe-circuit immédiat.

## Annexe I — Prospection de la liste d'attente (automatisée)

Constat : la liste de production est **vide** (0 entrée au 2026-12-10). La prospection
ne peut donc porter, au départ, que sur les inscriptions à venir.

**Consentement — corrigé (PR #90).** Le formulaire public disait
« Un e-mail au lancement. Les mises à jour importantes. Rien de plus. » Une prospection
commerciale dépassait ce consentement. La mention est devenue :

> « Un e-mail au lancement, les mises à jour importantes et nos offres. Rien d'autre. »

La liste étant vide, aucune relecture de consentement rétroactif n'était nécessaire.

**Séquence : 5 envois maximum en 14 jours** (D0, D+2, D+5, D+9, D+13). Tant que
`PROSPECTION_ENABLED=false`, la séquence reste manuelle :

| Jour | Message | Objectif |
|---|---|---|
| 14/12 (D0) | annonce d'ouverture + consentement offres | informer, obtenir l'accord |
| 16/12 (D+2) | rappel : « 3 places le 21 » | créer l'urgence |
| 19/12 (D+5) | dernière ligne droite + usage/témoignage | convertir avant l'ouverture |
| 23/12 (D+9) | ouverture + offre de lancement | convertir après l'ouverture |
| 27/12 (D+13) | dernier rappel, places restantes | clôturer la campagne |

### Automatisation — livrée (PR #91)

Le cahier §5 disait « aucune notification automatique » ; le fondateur a explicitement
changé cette règle le 2026-12-10. C'est un job interne, pas un outil externe.

**Données (migration 92, additive)** : `WaitlistEntry` gagne `unsubscribedAt DateTime?`,
`prospectionStep Int @default(0)` (0 → 5) et `lastProspectionAt DateTime?`. Le
consentement reste `consentAt` (déjà en base).

**Job** : `waitlist.prospection`, répétable toutes les 24 h via la file existante
(`QueuePort.schedule`), même mécanisme que `order.reconcile` et `sms.retention`.

**Éligibilité** : statut `PENDING` (une entrée approuvée ou rejetée sort de la séquence),
`consentAt` présent, `unsubscribedAt` nul, `prospectionStep < 5`, et
`joursDepuis(createdAt) >= [0, 2, 5, 9, 13][prospectionStep]`.

**Anti-doublon** : le step est **revendiqué avant l'envoi** (`updateMany where id + step`)
pour qu'aucune seconde instance n'envoie deux fois ; un échec d'envoi **libère** la
revendication et sera réessayé au prochain passage.

**Désinscription** : lien signé HMAC-SHA256 (`entryId` + expiration 90 j, secret
`API_KEY_PEPPER`), route publique `GET /v1/waitlist/unsubscribe?token=...`, idempotente,
page HTML statique. Aucun compte requis.

**Garde-fous** : `PROSPECTION_ENABLED=false` par défaut (activation après Resend vérifié,
le 17) ; maximum 100 e-mails par exécution ; un seul envoi par entrée et par passage ;
texte seul (adaptateur Resend existant) ; refus d'envoyer en production si `APP_URL`
n'est pas une URL `https` (lien `localhost` inutilisable).

**Tests livrés** (e2e, CI PostgreSQL) : 2 entrées → 1 e-mail chacune ; pas de renvoi
avant D+2 ; désinscription idempotente ; jeton invalide → 400 ; entrées désinscrite et
approuvée ignorées. Le job n'est pas planifié quand le flag est `false` (les tests
appellent `runProspection()` directement).

**Activation** : `APP_URL=https://api.fondeo.store`, Resend vérifié, puis
`PROSPECTION_ENABLED=true` et redémarrage.

**Preuves et arrêt** : nombre d'envois/rebonds/désinscriptions par jour ; arrêt immédiat
au premier désabonnement ou plainte, ou si le rebond dépasse 2 % — nettoyage avant toute
reprise. Ne jamais acheter de liste.

## Annexe J — Journal de preuves (à remplir)

| Date | Action | Preuve (fichier/lien/ sortie) | Résultat | Décision |
|---|---|---|---|---|
| | | | | |

Règle : une case du calendrier n'est « faite » que si sa preuve est classée. Une preuve
manquante vaut « non fait » et reporte l'étape suivante.