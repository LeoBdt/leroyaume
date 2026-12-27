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

Pour essayer les connexions Discord et GitHub en local, crée un fichier `.env` (ignoré par git) avec :

| Variable                | Valeur                                                            |
| ----------------------- | ----------------------------------------------------------------- |
| `DISCORD_CLIENT_SECRET` | Le secret de l'application Discord.                               |
| `DISCORD_GUILD_ID`      | L'identifiant du serveur dont il faut être membre.                |
| `GITHUB_CLIENT_SECRET`  | Le secret de l'application GitHub.                                |
| `GITHUB_PRIVATE_KEY`    | La clé privée de l'application, au format PKCS#8, en base64.      |
| `GITHUB_WEBHOOK_SECRET` | Signe les annonces de push envoyées par GitHub.                   |
| `RAILWAY_CLIENT_SECRET` | Le secret de l'application Railway.                               |
| `HOST_TOKENS_KEY`       | 32 octets en base64, qui chiffrent les accès aux hébergeurs.      |
| `FOUNDER_IDS`           | Les identifiants Discord des fondateurs, séparés par une virgule. |

En ligne, ces valeurs sont dans le coffre de secrets de Cloudflare.

Rien ne touche Cloudflare en développement ni en test : la base et le Worker sont simulés en local.

## Organisation du code

| Dossier         | Rôle                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------- |
| `src/core/`     | Le cœur : toute la logique. Ne connaît ni HTTP, ni React, ni MCP.                        |
| `src/http/`     | Façade HTTP : routes de l'API et protections communes (en-têtes, contrôle de l'origine). |
| `src/web/`      | Interface React.                                                                         |
| `src/worker.ts` | Point d'entrée du Worker.                                                                |
| `migrations/`   | Schéma de la base, un fichier SQL numéroté par changement.                               |
| `scripts/`      | Outils du dépôt, détecteur de secrets et mise en ligne.                                  |
| `test/`         | Tests automatiques.                                                                      |
| `maquette/`     | Référence visuelle de l'interface, à ouvrir dans un navigateur.                          |

## Tests et contrôles

`pnpm check` lance tous les contrôles, dans cet ordre :

| Commande         | Ce qu'elle vérifie                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pnpm secrets`   | Aucun fichier ne ressemble à un secret : clé privée, jeton, webhook, fichier `.env`.                                 |
| `pnpm lint`      | Style et erreurs courantes (Biome). `pnpm format` corrige ce qui peut l'être.                                        |
| `pnpm typecheck` | Les types TypeScript, y compris ceux de la configuration Cloudflare.                                                 |
| `pnpm test`      | Le Worker, dans le moteur de Cloudflare avec une base vide migrée, puis le détecteur de secrets et la mise en ligne. |
| `pnpm build`     | Le site se construit.                                                                                                |

Avant chaque `git push`, un verrou (`.githooks/pre-push`, activé par `pnpm install`) lit tous les commits qui
partent. Il bloque l'envoi si l'un d'eux contient un motif de secret ou une valeur de ton `.env`, même retirée ensuite.

Ce que couvrent les tests :

| Fichier                       | Sujet                                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `test/worker.spec.ts`         | État du site, en-têtes de sécurité, HTTPS, refus des autres origines, journal d'audit.                      |
| `test/auth.spec.ts`           | Connexion Discord (simulé), refus, pannes, durée et fermeture des sessions.                                 |
| `test/rights.spec.ts`         | Rôles, réglage des droits, suspension, demandes simultanées, protection des modifications.                  |
| `test/projects.spec.ts`       | Création, adresses, limites, rôles, projets privés, équipe, corbeille et protections.                       |
| `test/github.spec.ts`         | Liaison GitHub (simulé), actualisation sans GitHub, pannes, jeton révoqué, jamais gardé.                    |
| `test/hosts.spec.ts`          | Comptes d'hébergeur (simulés) : liaison, chiffrement, accès renouvelé, compte d'un projet.                  |
| `test/deployments.spec.ts`    | Déploiements (hébergeur simulé) : lancement, droits, arrêt, suivi, journaux, variables, suppression.        |
| `test/pushes.spec.ts`         | Déploiement à chaque push (GitHub et hébergeur simulés) : signature, attente de la CI, dossiers surveillés. |
| `test/attempts.spec.ts`       | Essais au retour de GitHub, et rythme du suivi d'un déploiement.                                            |
| `test/detect.spec.ts`         | Type deviné d'après les fichiers, accès limité à un dépôt et rendu.                                         |
| `test/environment.spec.ts`    | Le logo n'est bleu que sur le vrai site, et le commit ne suit la version qu'ailleurs.                       |
| `test/preview.spec.ts`        | Aperçu de lien et icône dans les deux environnements, sans rien dire d'un projet.                           |
| `test/phone.spec.ts`          | Plein écran depuis l'écran d'accueil, avec l'icône de l'environnement.                                      |
| `test/freshness.spec.ts`      | Un onglet resté ouvert repère qu'une autre version est en ligne.                                            |
| `test/moves.spec.ts`          | Sens du glissement entre deux écrans : aller, retour, onglets, étapes, redirections.                        |
| `test/node/check-secrets.mjs` | Le détecteur reconnaît chaque type de secret, et bloque un vrai `git push`.                                 |
| `test/node/deploy.mjs`        | La mise en ligne n'ouvre jamais une version cassée et remet la précédente en cas d'échec.                   |

## Connexion et droits

La connexion passe par Discord et ne demande que deux choses : l'identité de la personne et sa présence sur
le serveur. Le jeton Discord est révoqué aussitôt. Le site garde ensuite sa propre session, 24 heures, dans un
cookie illisible par les scripts ; la base n'en contient que l'empreinte.

Les droits se règlent sur le site, à partir de trois rôles. Les règles sont dans [`AGENTS.md`](AGENTS.md), leur
code dans `src/core/permissions.ts` et `src/core/members.ts`. Chaque changement, refusé ou non, est écrit
dans le journal.

## Projets

Un projet a une fiche (nom, description, type, dépôt, adresse) et une équipe. L'adresse est un sous-domaine de
`leroyaume.fun`, réservé dès la création et unique. Les droits de chaque rôle, la visibilité et la corbeille sont
décrits dans [`AGENTS.md`](AGENTS.md) ; le code est dans `src/core/project-rules.ts` et `src/core/projects.ts`.

## GitHub

Un membre installe l'application GitHub du Royaume sur les dépôts de son choix, puis relie son compte. Le site lit
la liste des dépôts où il peut écrire, puis révoque le jeton. Elle sert à choisir le dépôt d'un projet et se
périme en 24 heures. Elle s'actualise ensuite sans rouvrir GitHub, avec la clé de l'application
(`src/core/github-refresh.ts`) : le site redemande à GitHub les droits de la personne, sans accès au code. L'application ne demande que la lecture du code. Le code est dans `src/core/github.ts`.

À la création d'un projet, le site lit la liste des fichiers du dépôt choisi pour deviner son type (`src/core/detect.ts`). Il se
sert de la clé de l'application, qui donne un accès temporaire à ce seul dépôt (`src/core/github-app.ts`).

## Hébergeurs

Un membre relie son compte Railway en passant par Railway, et le Royaume peut en avoir un en commun. Le site garde un
accès chiffré (`src/core/seal.ts`), sans jamais voir de mot de passe. Chaque hébergeur est un module de `src/core/hosts/`,
qui suit le contrat de `contract.ts` ; les comptes sont gérés par `src/core/host-accounts.ts`.

### Déploiements

L'hébergeur lit le code avec sa propre application GitHub, que le membre installe sur son dépôt. Le site n'envoie jamais
de code : il crée le projet et ses services chez l'hébergeur, lance, puis montre l'état et les journaux
(`src/core/deployments.ts`). Le site ne peut pas savoir d'avance si le dépôt est ouvert à l'hébergeur : il essaie, dit
quoi autoriser, et réessaie quand la personne revient (`src/web/project/attempts.ts`).

L'état se relit chez l'hébergeur quand quelqu'un regarde, et une réponse sert à tout le monde. Une tâche lancée chaque
minute (`triggers` dans `cloudflare.config.ts`) suit les déploiements que personne ne regarde, et retire de l'hébergeur
les projets dont le délai dans la corbeille est passé, avant de les effacer.

### À chaque push

GitHub prévient le site sur `/api/github/webhook`. L'application GitHub doit pour cela être abonnée à `push` et
`check_suite`, et avoir le droit de lire le code et les contrôles (Checks). Le site relit la branche et sa CI, puis lance
le dernier commit (`src/core/pushes.ts`, `src/core/github-push.ts`). Chaque minute, il reprend ce qui attend encore :
une annonce perdue, un hébergeur occupé.

Trois réglages, qui valent pour tous les hébergeurs :

| Réglage                | Effet                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Déployer à chaque push | Seulement sur la branche du projet.                                                        |
| Attendre la CI         | Un échec bloque, un workflow sauté non, et l'attente s'arrête après deux heures.           |
| Dossiers surveillés    | Par service : un push qui n'y touche pas ne le redéploie pas. Vide : tout le dépôt compte. |

Une application GitHub n'a qu'une adresse d'annonce : elle mène à la production. En préproduction, les pushs ne
déclenchent rien.

### Variables

Un Gérant règle les variables d'un service depuis le site, même avant le premier déploiement. La valeur est remise à
l'hébergeur et oubliée ; seuls les noms sont relus (`src/core/variables.ts`). Un changement prend effet au déploiement
suivant, que le site propose.

## Intégration continue

| Flux                       | Déclenchement   | Rôle                                                          |
| -------------------------- | --------------- | ------------------------------------------------------------- |
| **Contrôles**              | Chaque PR       | Lance les contrôles ci-dessus. N'a accès à aucun secret.      |
| **Mise en ligne**          | Push sur `main` | Relance les contrôles, puis publie le site.                   |
| **Essai en préproduction** | À la main       | Relance les contrôles, puis met une branche en préproduction. |

La mise en ligne passe par la préproduction, puis la production. Pour chacune, `scripts/deploy.mjs` :

1. applique les migrations de la base ;
2. installe la nouvelle version à côté de l'ancienne, sans aucun visiteur, et la contrôle en ligne ;
3. l'ouvre au public seulement si elle répond bien : base, page d'accueil, interface et protections, dont
   le refus de montrer les membres sans connexion ;
4. contrôle le site public, et remet la version précédente en cas d'échec.

Si la préproduction échoue, la production n'est pas touchée. Le détail de chaque exécution est dans
l'onglet [Actions](https://github.com/LeoBdt/leroyaume/actions).

### Essayer une branche avant de la fusionner

1. Dans l'onglet Actions, ouvre [Essai en préproduction](https://github.com/LeoBdt/leroyaume/actions/workflows/preprod.yml).
2. Clique sur « Run workflow », choisis la branche, puis confirme.
3. Une fois l'exécution verte, essaie-la sur [preprod.leroyaume.fun](https://preprod.leroyaume.fun).

Son logo et son icône d'onglet sont rouges, et le commit essayé suit le numéro de version. La préproduction a sa propre base et ne montre qu'une version à la fois : la prochaine fusion sur `main` ou le
prochain essai remplace celle-ci. Une migration déjà essayée y reste appliquée : pour la corriger, ajoute un
nouveau fichier au lieu de modifier celui qui a été essayé.

## Contribuer

Les règles d'architecture, de sécurité et d'interface sont dans [`AGENTS.md`](AGENTS.md), pour les humains
comme pour les agents IA. Le dépôt est public : aucun secret ni donnée privée n'y entre.
