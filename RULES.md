# Règles du projet Fondeo

Ces règles s'appliquent à toute intervention sur le dépôt.

## Git et branches

- Jamais de travail sur `main`.
- Une branche par tâche, nommée avec un préfixe `feat/`, `fix/`, `chore/`, `test/` ou `docs/`.
- La branche est créée depuis `main` à jour, avec un arbre propre (`git status` vide).

## Plan et validation

- Plan écrit + checklist **avant** toute exécution.
- Attendre l'accord du mainteneur.
- Exception : une tâche dont le plan est déjà approuvé (par exemple T1, T2).

## Cycle de vie d'une branche

- Une branche = une tâche terminée : `npm test` vert, pull request ouverte, jamais de fusion de la part de l'agent.
- Après la fusion par le mainteneur, la branche est supprimée en local et à distance.

## Commits

- Format Conventional Commits.

## Secrets

- Aucun secret affiché, journalisé ou commité.
- `.env` jamais versionné.
- Noms de variables uniquement, jamais de valeurs.

## Argent

- Aucun appel réel impliquant de l'argent (Shop2Topup, Binance, MVola, tout paiement).
- Adaptateurs simulés.
- Si un appel réel est nécessaire : demander l'accord avec le montant exact.

## Données

- Aucune action sur une base de production.
- Lecture seule sur tout ce qui n'est pas local ou jetable.

## Preuve

- Pas de devinette.
- Tout fait doit citer le fichier + la fonction.
- Sinon : « NON VÉRIFIÉ ».

## Failles

- Une faille trouvée : s'arrêter, la décrire (route, scénario, gravité : critique / haute / moyenne / basse).
- Ne pas la corriger en silence.

## Blocage

- Blocage de plus de 15 minutes : s'arrêter et poser la question.

## Efficacité

- Ne pas refaire ce qui est déjà fait.
- Ne pas relire tout le dépôt à chaque session.
- Ne pas proposer de refonte.
- Une commande lourde à la fois.
