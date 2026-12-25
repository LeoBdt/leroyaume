# Le Royaume

Le site du serveur Discord « Le Royaume » : un plan de contrôle pour les projets des membres.
Les règles du dépôt sont dans [`AGENTS.md`](AGENTS.md), à lire avant de contribuer.

## État

Étape 1 sur 8, le socle : un Worker Cloudflare, une base D1, une page React et les contrôles automatiques.
Pas encore de connexion ni de projets. La maquette de l'interface est dans [`maquette/`](maquette/index.html).

## Démarrer

Il faut Node 24 et pnpm 12.

```sh
pnpm install            # versions verrouillées, aucun script d'installation n'est exécuté
pnpm db:migrate:local   # crée la base simulée sur ta machine
pnpm dev                # http://localhost:5173
```

Rien ne touche Cloudflare en développement ni en test : la base et le Worker sont simulés en local.

## Contrôles

`pnpm check` lance tout ce que l'intégration continue lance : `lint` (Biome), `typecheck`, `test` (Vitest
dans le vrai moteur des Workers) et `build`. Une PR n'est fusionnée que si les quatre passent.

## Organisation du code

| Dossier         | Rôle                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------- |
| `src/core/`     | Le cœur : toute la logique. Ne connaît ni HTTP, ni React, ni MCP.                        |
| `src/http/`     | Façade HTTP : routes de l'API et protections communes (en-têtes, contrôle de l'origine). |
| `src/web/`      | Interface React.                                                                         |
| `src/worker.ts` | Point d'entrée du Worker.                                                                |
| `migrations/`   | Schéma de la base, un fichier SQL numéroté par changement.                               |
| `test/`         | Tests, lancés sur une base vide où toutes les migrations sont appliquées.                |

## Première mise en ligne

À faire une seule fois, avec un compte Cloudflare :

1. Créer les deux bases : `pnpm exec cf d1 create royaume` et `pnpm exec cf d1 create royaume-preprod`,
   puis reporter leurs identifiants dans `databases.json`.
2. Dans GitHub, créer les environnements `preprod` et `production`, chacun avec le secret
   `CLOUDFLARE_API_TOKEN` (jeton limité à Workers et D1 de ce compte) et la variable `CLOUDFLARE_ACCOUNT_ID`.
   Exiger une approbation sur `production`.
3. Protéger la branche `main` : PR obligatoire, contrôles verts obligatoires, pas de `push --force`.
4. Rattacher le nom de domaine au Worker (à ajouter dans `cloudflare.config.ts` quand le domaine est choisi).
5. Créer la variable de dépôt `DEPLOY_ENABLED` avec la valeur `true` : sans elle, le flux de mise en ligne
   ne fait rien.

Ensuite, chaque fusion dans `main` met la préproduction en ligne. La production se lance à la main depuis
l'onglet Actions.
