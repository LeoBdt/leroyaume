# Le Royaume

Le site du serveur Discord « Le Royaume » : un plan de contrôle pour les projets de ses membres,
sur [leroyaume.fun](https://leroyaume.fun).

Il n'héberge pas les projets : il pilote les hébergeurs par leur API. Toute la logique vit dans un cœur
unique, utilisé de la même façon par l'interface web, l'API HTTP et les agents IA (MCP).

**Pile** : TypeScript, React, Cloudflare Workers, base D1.

## Démarrer

Il faut Node 24 et pnpm 12.

```sh
pnpm install            # versions verrouillées, aucun script d'installation n'est exécuté
pnpm db:migrate:local   # crée la base simulée sur ta machine
pnpm dev                # affiche l'adresse locale du site
```

Rien ne touche Cloudflare en développement ni en test : la base et le Worker sont simulés en local.

## Organisation du code

| Dossier         | Rôle                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------- |
| `src/core/`     | Le cœur : toute la logique. Ne connaît ni HTTP, ni React, ni MCP.                        |
| `src/http/`     | Façade HTTP : routes de l'API et protections communes (en-têtes, contrôle de l'origine). |
| `src/web/`      | Interface React.                                                                         |
| `src/worker.ts` | Point d'entrée du Worker.                                                                |
| `migrations/`   | Schéma de la base, un fichier SQL numéroté par changement.                               |
| `scripts/`      | Outils du dépôt, dont le détecteur de secrets.                                           |
| `test/`         | Tests automatiques.                                                                      |
| `maquette/`     | Référence visuelle de l'interface, à ouvrir dans un navigateur.                          |

## Tests et contrôles

`pnpm check` lance tous les contrôles, dans cet ordre :

| Commande         | Ce qu'elle vérifie                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm secrets`   | Aucun fichier ne ressemble à un secret : clé privée, jeton, webhook, fichier `.env`.             |
| `pnpm lint`      | Style et erreurs courantes (Biome). `pnpm format` corrige ce qui peut l'être.                    |
| `pnpm typecheck` | Les types TypeScript, y compris ceux de la configuration Cloudflare.                             |
| `pnpm test`      | Le Worker, dans le moteur de Cloudflare avec une base vide migrée, puis le détecteur de secrets. |
| `pnpm build`     | Le site se construit.                                                                            |

Les tests du Worker couvrent l'état du site, les en-têtes de sécurité, le passage en HTTPS, le refus des requêtes venues d'une
autre origine et le journal d'audit.

## Intégration continue

| Flux              | Déclenchement                                | Rôle                                                                         |
| ----------------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| **Contrôles**     | Chaque PR et chaque push sur `main`          | Lance les contrôles ci-dessus. N'a accès à aucun secret.                     |
| **Mise en ligne** | Push sur `main`, ou à la main depuis Actions | Relance les contrôles, applique les migrations, puis met en ligne le Worker. |

Un push met à jour la préproduction ; la production se choisit au lancement manuel. Le détail de chaque
exécution est dans l'onglet Actions.

## Contribuer

Les règles d'architecture, de sécurité et d'interface sont dans [`AGENTS.md`](AGENTS.md), pour les humains
comme pour les agents IA. Le dépôt est public : aucun secret ni donnée privée n'y entre.
