---
title: Plan — ingestion des SMS de dépôt (phase 1)
created: 2026-12-08
status: implemented (phase 1) — PR `feat/sms-deposit-ingest`
tags: [fondeo, plan, wallet, sms]
---

# Ingestion des SMS de dépôt — phase 1

> **Implémenté** dans `feat/sms-deposit-ingest` : `POST /v1/webhooks/sms/deposit`
> (secret `X-SMS-Gateway-Secret` en comparaison constante + liste d'IP optionnelle),
> table `sms_deposit_events`, parseurs MVola/Orange conservateurs, rapprochement,
> file `GET /v1/admin/sms-events`. Aucun crédit automatique. Les formats SMS réels
> restent à confirmer : voir « Bloquant » en bas.

## Objectif

Recevoir les SMS du téléphone dédié (MVola / Orange Money), les authentifier, les
parser, et les **rapprocher** d'une demande de dépôt mobile money. Phase 1 :
**aucun crédit automatique** ; un administrateur approuve via
`POST /admin/deposit-requests/:id/approve` (branche `feat/deposit-requests`).

## Faits confirmés par le fondateur

- Une commande Shop2Topup non terminée expire après **20 min** (et non 15).
- Le SMS de dépôt affiche **toujours le numéro de l'expéditeur**.
- Formats réels confirmés par le fondateur (numéros/références masqués ici) :
  - Orange : `Vous avez recu un transfert de 42000Ar venant du 034… Nouveau Solde: 44402Ar.
    Trans Id: PP261207.0744.<chiffres>.` — montant collé à `Ar`, `Trans Id` = référence.
  - MVola : `65 900 Ar recu de <nom> 034… le 06/12/26 a 18:46. Raison: H. Solde: 68 299 Ar.
    Ref <chiffres>` — montant avec espaces, `Ref` = référence, `Solde` ignore.

## Prérequis

- `feat/deposit-requests` fusionnée (`DepositRequest`, `PayerNumber`).
- Un téléphone Android dédié + une application de transfert SMS (hors périmètre du
  dépôt ; à choisir par le fondateur).
- Un secret de passerelle SMS (`SMS_GATEWAY_SECRET`) et, si possible, une IP
  source fixe.

## Décisions

1. **Point d'entrée authentifié** : `POST /v1/webhooks/sms/deposit`, en-tête
   `X-SMS-Gateway-Secret` (comparaison constante) + liste d'IP optionnelle. Pas de
   route publique non authentifiée. Corps brut conservé.
2. **Liste blanche d'expéditeurs** : `Mvola` et `OrangeMoney` uniquement
   (normalisés). Tout autre expéditeur → `IGNORED` + revue manuelle, jamais parsé.
3. **Idempotence** : `(operator, transactionRef)` d'abord ; empreinte SHA-256 du
   corps en repli. Un rejeu renvoie `{ duplicate: true }` sans second traitement.
   Table `SmsDepositEvent` (provider, externalId, bodyHash, sender, receivedAt,
   status, payload, requestId).
4. **Parseurs** :
   - Orange Money : réception avec `Trans Id`.
   - MVola : formes « reçu » et « dépôt ».
   - Format inconnu → `UNKNOWN`, file de revue, **ne devine jamais**.
   - **Numéro expéditeur toujours présent** dans les SMS réels : la correspondance par
     numéro est la règle. Le nom du payeur (`weakMatch`) n'est qu'un filet défensif si
     un format futur masque le numéro ; ce n'est pas le cas normal.
   - Montant = **montant reçu** (frais à la charge de l'expéditeur).
5. **Rapprochement** : demande `PENDING`, `MOBILE_MONEY`, même opérateur,
   `receivedAt` du SMS dans `[createdAt, expiresAt]` (60 min), numéro payeur = numéro
   déclaré.
   - Montant : le montant reçu doit être **≥ au montant déclaré** (Ar). Un client peut
     surpayer pour couvrir les frais de retrait (1000 Ar déclarés, 1200 Ar reçus →
     accepté) ; un montant inférieur est refusé (→ revue `AMOUNT_BELOW_EXPECTED`, et
     l'approbation admin le refuse aussi).
   - Un seul candidat → demande passée « à valider » (événement lié), **aucun mouvement
     wallet**.
   - Zéro ou plusieurs candidats → file de revue manuelle.
   - Un SMS ne peut correspondre qu'à une organisation (le numéro est claimé par une
     seule org).
6. **Phase 1** : l'admin approuve (taux Ar→USD proposé, modifiable, enregistré sur le
   dépôt). Le premier dépôt est toujours manuel.
7. **Isolation** : toute correspondance est filtrée par l'organisation de la demande.

## Tests

- Expéditeur falsifié → refusé, aucun événement métier.
- Corps rejoué / même `Trans Id` → un seul événement, `duplicate: true`.
- SMS hors fenêtre de 60 min → revue, jamais crédité.
- Mauvais numéro payeur → revue.
- Numéro expéditeur présent → match fort ; cas masqué (défensif) → revue.
- Deux demandes candidates → revue, aucun crédit.
- Format inconnu → `UNKNOWN`, revue.
- Deux organisations, même numéro → une seule demande claimée ; l'autre en revue.
- Auth absente/incorrecte → 401.
- Aucun crédit automatique dans tous les cas.

## Hors périmètre

Application de transfert SMS, API MVola/Orange, crédit automatique (phase 2),
Binance, notifications. **Correspondance faible par nom de payeur** (numéro masqué) :
non implémentée faute d'échantillon ; un numéro illisible donne `UNKNOWN` → revue.

## Effort / risques

- **Effort : L** (parseurs, sécurité, file de revue, tests).
- Risques : formats SMS réels non fournis (à collecter, anonymisés) ; téléphone
  dédié indisponible ; secret de passerelle ; faux positifs de rapprochement.
- **Formats confirmés** : les deux mises en page réelles sont connues (voir §
  « Faits confirmés »). Les parseurs en extraient le premier montant en Ar/MGA/Ariary, le
  premier numéro, et la référence (`Trans Id` Orange, `Ref` MVola ; un point de fin de
  phrase est retiré). Tout message sans les marqueurs attendus reste `UNKNOWN`.

## Implémenté (phase 1)

- `POST /v1/webhooks/sms/deposit` : `@Public` + `SmsGatewayGuard` (secret comparé en
  temps constant, liste d'IP optionnelle), rate-limit 600/min par IP.
- `prisma/migrations/9_sms_deposit_events` : enum `SmsDepositEventStatus`
  (`MATCHED` / `REVIEW` / `UNKNOWN` / `IGNORED`), table `sms_deposit_events`.
- `src/deposits/sms-parser.ts` : `normalizeSender`, `normalizeMsisdn`, `parseSms`.
- `src/deposits/sms-deposit.service.ts` : idempotence (`(provider, externalId)`,
  `externalId` = `tx:<operator>:<ref>` sinon `hash:<sha256>`), rapprochement sur
  demande `PENDING`, même opérateur, `receivedAt` dans `[createdAt, expiresAt]`, numéro
  normalisé. Un seul candidat → `MATCHED` + `requestId`, sans mouvement de wallet.
- `GET /v1/admin/sms-events` : file de revue super-admin filtrable par statut.