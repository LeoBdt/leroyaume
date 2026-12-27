# Le Royaume — règles du dépôt

Ce fichier s'adresse aux humains comme aux agents IA qui contribuent. `CLAUDE.md` le charge tel quel.

## Ce qu'on construit

Le site du serveur Discord « Le Royaume » : un plan de contrôle qui centralise les projets des membres,
déclenche leurs déploiements et leur attribue un sous-domaine. Il ne remplace pas les hébergeurs
(Railway, Vercel, Cloudflare, un VPS…) : il les pilote par leur API.

## Principes d'architecture

1. **Un seul cœur, trois façades.** Toute capacité vit dans la couche de services. L'interface web,
   l'API HTTP et le serveur MCP n'en sont que des façades. Une action possible dans l'interface doit
   exister comme outil MCP, et inversement. Pas de logique métier dans une façade.
2. **Hébergeurs en modules.** Chaque hébergeur implémente le même contrat (créer, déployer, arrêter, lire l'état
   et les journaux, lister les noms des variables et en régler une, rattacher un domaine, supprimer). Le cœur ne connaît aucun
   hébergeur par son nom. Ajouter un hébergeur = ajouter un module, sans toucher aux projets existants.
3. **Les services externes sont appelés par leur API**, avec un jeton au périmètre minimal. Les serveurs
   MCP des fournisseurs sont pour les agents interactifs, pas pour notre backend.
4. **Droits vérifiés côté serveur**, à partir du rôle donné sur le site, sans lien avec les rôles Discord.
   Un agent hérite des droits de son propriétaire, jamais plus. Les jetons Discord ne sont ni gardés, ni
   relayés, ni exposés.
5. **Tout est journalisé.** Chaque action qui modifie quelque chose écrit une ligne d'audit : qui
   (membre ou agent de quel membre), quoi, sur quel projet, résultat.

## Sécurité

- Priorité du projet : fiable, rapide et surtout sûr. En cas de doute, on choisit l'option la plus sûre.
- Aucun secret dans le dépôt, les journaux ou les réponses MCP.
- **Le dépôt est public.** Rien de privé n'y entre : ni secret, ni jeton, ni identifiant de membre réel, ni
  capture d'un tableau de bord. `pnpm secrets` refuse tout fichier qui ressemble à un secret et tourne à
  chaque push ; ses motifs sont eux-mêmes testés. Un verrou local, installé par
  `pnpm install`, lit chaque commit avant un `git push` et bloque l'envoi : on ne le contourne jamais (`--no-verify`). Un secret poussé par erreur est considéré comme
  compromis : on le révoque tout de suite, on ne se contente pas de le retirer de l'historique.
- **Variables d'environnement : une valeur s'écrit, ne se relit jamais.** Un Gérant la tape sur le site, qui la remet
  aussitôt à l'hébergeur et l'oublie. Le site ne montre que les noms, à l'équipe. Aucune valeur n'est stockée chez nous
  ni n'apparaît dans une réponse, un journal, un message d'erreur ou une trace, et le site ne demande jamais à
  l'hébergeur une réponse qui en contient. Un agent lit les noms seulement : régler ou supprimer une variable demande une
  personne sur le site. C'est la seule exception au principe 1.
- Un compte d'hébergeur se relie en passant par l'hébergeur : son mot de passe n'est jamais demandé. L'accès reçu est la
  seule exception à la règle suivante : il y en a un par membre, donc il est dans la base, chiffré avec une clé qui n'est
  que dans le coffre. Il n'est jamais renvoyé, ni écrit dans un journal.
- Supprimer un projet chez Railway exige un accès administrateur à l'espace de travail. Une fenêtre le dit avant de
  partir relier le compte. Le site n'agit que sur les projets qu'il a créés, jamais sur le reste de l'espace.
- Les secrets du site (clé de chiffrement des accès, clé de l'application GitHub, secret Discord) vivent dans
  le coffre de secrets de la plateforme, jamais dans la base ni dans le code, avec le périmètre minimal.
- Chaque nouvelle dépendance se justifie dans la PR (ce qu'elle remplace, qui la maintient). Préférer
  la bibliothèque standard. Versions verrouillées, scripts d'installation bloqués, délai avant
  d'adopter une version fraîchement publiée.
- **Un seul domaine, protégé par notre code.** Les projets des membres vivent sur des sous-domaines du
  même domaine que le site, donc ils sont « même site » pour le navigateur. Trois protections
  obligatoires, à vérifier à chaque nouvelle route : cookie de session `__Host-` (`Secure`, `HttpOnly`,
  `SameSite=Lax`, sans attribut `Domain`) ; contrôle de l'en-tête `Origin` et jeton anti-falsification
  sur toute requête qui modifie quelque chose (seule exception : les annonces de GitHub, voir plus bas) ; confirmation humaine des actions destructrices, y
  compris quand un agent les demande. Aucune route de modification n'est fusionnée sans test de ces trois points.
- Les sous-domaines réservés (`www`, `admin`, `mail`, `mcp`, `api-interne`…) sont refusés à la création.
- Le site n'est pas indexé par les moteurs de recherche (`X-Robots-Tag: noindex` sur toute réponse).
- La page `/confidentialite` est publique et dit ce que le site garde. Toute nouvelle donnée personnelle s'y ajoute.
- Toute entrée venue d'un dépôt de membre (nom, commande de build, journaux) est une donnée non fiable.

## Membres et droits

- Trois rôles : **Utilisateur** (par défaut, ses propres projets), **Admonce** (gère aussi les projets des
  autres, suspend un Utilisateur, voit le journal), **Fullonce** (tout). Chaque droit s'ajoute ou se retire
  ensuite par personne. La liste des droits et de ce que donne chaque rôle est dans `src/core/permissions.ts`.
- Un projet tourne sur le compte d'hébergeur de son propriétaire, ou sur le compte commun du Royaume. Se servir du compte
  commun est un droit, que l'Utilisateur n'a pas ; le relier demande la gestion des paramètres du site.
- 5 projets par personne par défaut, limite réglable pour chacun.
- Les fondateurs (`FOUNDER_IDS`) ont tous les droits et personne ne peut y toucher.
- On ne donne pas un droit qu'on n'a pas, on n'agit pas sur quelqu'un qui en a plus que soi, et on ne change
  pas ses propres droits.
- Une session dure 24 heures, sans prolongation : la reconnexion vérifie que la personne est toujours sur le
  serveur Discord. Une suspension coupe l'accès tout de suite.

## Projets

- Quatre rôles dans un projet : **Lecteur** (voit les détails), **Contributeur** (modifie la fiche), **Gérant**
  (gère l'équipe, l'adresse et les réglages de déploiement), **Propriétaire** (cède, rend privé, supprime). La règle complète est `accessOf`
  dans `src/core/project-rules.ts` : le serveur et l'interface s'en servent tous les deux.
- Un projet est visible par défaut : les autres membres en voient la fiche de base, jamais le dépôt, l'équipe ni
  l'activité. Un projet privé répond comme un projet qui n'existe pas, et son nom est caché dans le journal.
- Un projet a de un à dix services : les programmes de son dépôt mis en ligne séparément (un site, une API, un bot),
  chacun avec son type, son adresse, son dossier et sa construction. Garder un processus allumé se déduit du type et du
  dépôt : on ne le demande pas. L'équipe, la visibilité, la branche et la
  suppression restent communes au projet. Avec un seul service, l'interface n'en parle pas.
- La détection (`src/core/detect.ts`) propose les services d'après les fichiers du dépôt, et la personne décide. Une
  nouvelle organisation de dépôt s'ajoute avec son cas dans `test/detect.spec.ts`.
- L'icône d'un projet vient de son dépôt, d'un envoi, ou de ses initiales. Le navigateur la redessine en PNG carré
  avant l'envoi, et le serveur refuse tout autre format : un SVG peut contenir du code.
- Un projet supprimé reste 7 jours dans la corbeille, avec son adresse bloquée, et compte dans la limite.
  L'effacer avant demande d'écrire son nom.
- Un dépôt n'est rattaché à un projet que par quelqu'un qui peut y écrire, prouvé par sa liste GitHub de moins de
  24 heures. Le jeton GitHub qui sert à lire cette liste est révoqué aussitôt, jamais gardé.
- La clé de l'application GitHub ouvre tous les dépôts où elle est installée. Elle ne sert qu'à trois choses, avec un
  accès rendu dès la lecture finie : lire le code d'un seul dépôt, que la personne a prouvé pouvoir modifier ; savoir où
  en sont la branche et la CI du dépôt d'un projet, après un push ; et actualiser la liste d'une personne, sans accès au
  code. Pour actualiser, GitHub confirme chaque droit, et le compte est reconnu à son identifiant, jamais à son nom, qui
  peut changer de main. En cas de doute, on repasse par GitHub.
- Un projet se déploie avec l'application GitHub de son hébergeur, installée par le membre. Le site n'envoie jamais de code
  et ne demande pas d'accès au code pour ça. C'est lui qui décide quand déployer : le déploiement automatique de
  l'hébergeur est coupé avant chaque lancement.
- À chaque push sur la branche du projet, le site déploie le commit que la CI a contrôlé, jamais un autre. Il attend GitHub
  Actions, ne déploie pas après un échec, et ne déploie pas non plus s'il n'a pas le droit de lire la CI. Un service arrêté
  ou jamais déployé n'est pas touché. Le déploiement compte au nom du propriétaire, avec ses droits du moment.
- GitHub annonce les pushs sur `/api/github/webhook`, sans session ni origine : sa signature est contrôlée avant toute
  lecture. Une annonce ne fait que désigner un dépôt. Le site relit tout chez GitHub avant d'agir.
- Un projet tourne sur le compte de son propriétaire, même quand quelqu'un d'autre le déploie. Pour changer d'hébergeur ou
  céder un projet qui tourne sur un compte personnel, il faut d'abord l'en retirer.
- Effacer un projet le supprime d'abord chez son hébergeur. Si l'hébergeur est en panne, la fiche reste ; si le compte n'est
  plus relié, la fiche part et le site dit ce qui reste à supprimer là-bas.
- Les journaux d'un programme sont réservés à l'équipe, lus chez l'hébergeur et jamais gardés.
- Céder un projet demande que la personne soit dans l'équipe et qu'elle ait encore de la place.

## Interface

- Direction retenue : « Atelier » (cartes en grille, fond neutre chaud, typographie Geist), aux couleurs
  du logo : or `#f2b632`, bleu `#4a90e2`, brun `#4a2c06`. Le pixel art est réservé au logo du Royaume : aucun
  pictogramme, logo de projet ou indicateur d'état en pixel. Pastilles d'état carrées et graphiques en blocs restent. Pas de dégradés ni d'ombres décoratives.
- Composants sans style imposé, habillés par nos jetons de design. Ne jamais livrer le style par
  défaut d'une bibliothèque.
- Textes de l'interface en français, à la deuxième personne du singulier, verbes d'action sur les
  boutons. Thèmes clair et sombre, navigation au clavier, focus visible, `prefers-reduced-motion`.

- Le téléphone a ses propres écrans quand la disposition doit changer, et pas seulement ceux de l'ordinateur en plus
  étroit. Un nouvel écran est conçu et vérifié pour les deux en même temps ; les données et les règles restent communes.
- Sur téléphone, l'information passe avant les réglages, et les actions dangereuses en dernier. La personne ou le projet
  affiché reste visible en haut quand on défile, et l'action principale reste accessible, clavier ouvert compris.
- Une page se dessine sans attendre le serveur. Aucun bloc gris pendant un chargement : rien d'abord, puis
  « Chargement… » après une seconde. Une image qui vient d'ailleurs montre un petit rond qui tourne en l'attendant.

### Mise en page (règles strictes)

- Une page suit toujours le même ordre : en-tête, bannière, onglets, chiffres, contenu. Les cartes de
  chiffres sont identiques entre elles et toujours placées juste sous l'en-tête (ou les onglets).
- Dans une rangée, toutes les cartes ont le même haut et le même bas, sauf le résumé à côté d'un long formulaire : il
  garde sa hauteur et suit le défilement (`.follow`). On dispose avec le gabarit
  (`.stats`, `.cols`, `.col`, `.pair`), jamais avec une grille improvisée dans un écran.
- Une action n'a qu'une place par écran. L'en-tête d'un projet porte l'action du moment (déployer, arrêter ou relancer) ; le
  menu « ··· » ne répète ni un bouton ni un onglet déjà visible.
- Une page porte son nom : Projets montre les projets en pleine largeur, pas un tableau de bord.
- Aucun texte sous 13 px (12 px pour les étiquettes en chasse fixe). Le gris sert au secondaire seulement.
- Les espacements (marges, espacements internes, écarts) suivent la suite de Fibonacci, en pixels :
  1, 2, 3, 5, 8, 13, 21, 34, 55, 89. Aucune autre valeur. Le contrôle `?lint` le vérifie.
- Tout écran est contrôlé en grande fenêtre (environ 2030 px de large), en 1440 px et sur téléphone (390 px) avant
  d'être rendu.

## Maquette de référence

`maquette/index.html` est le prototype cliquable de l'interface (HTML, CSS et JS sans dépendance ni build,
données fictives gardées dans le navigateur). Il sert de référence visuelle et fonctionnelle, pas de base
de code pour le vrai site. `index.html?selftest` vérifie que chaque bouton et lien est branché,
`index.html?crawl` clique réellement partout et relève les erreurs, `index.html?lint` mesure les
alignements, les tailles de texte et les débordements. Les trois doivent rester sans problème.

## Conventions

- Interface et documentation en français. Identifiants de code en anglais.
- Commits au format Conventional Commits (`feat:`, `fix:`, `docs:`…), **en anglais**, une intention par
  commit. Aucune ligne `Co-Authored-By` ni mention d'un outil d'IA dans les commits et les PR.
- `main` reste déployable : on travaille sur une branche, on fusionne par PR relue. Pas de
  `push --force` sur `main`.
- Le dépôt décrit le projet, pas son avancement : ni étape en cours, ni liste de choses à faire, ni consigne
  de mise en route à usage unique dans la documentation, le code ou l'interface.
- Une tâche n'est finie que vérifiée : tests verts et, pour l'interface, écran ouvert et essayé.
- Un agent qui bute sur un choix structurant (dépendance, schéma, contrat d'un module) le signale
  au lieu de trancher seul.

## Travailler à plusieurs

- Un sujet = un worktree = une branche = une PR. Le worktree est supprimé une fois la PR fusionnée.
- Une conversation d'agent devenue trop longue sur le même sujet reprend dans le même worktree. Ce qui doit
  durer est écrit dans ce fichier ou dans la PR, pas seulement dans la conversation.

## Mise en ligne

- Un push sur `main` déclenche la mise en ligne sur Cloudflare Workers, après tous les contrôles.
- Une mise à jour ratée ne doit pas faire tomber le site : une version est contrôlée en ligne sans visiteurs
  avant d'être publiée, d'abord en préproduction, puis en production. Un échec garde ou remet la précédente.
  On ne publie jamais en contournant `scripts/deploy.mjs`.
- Aucune interruption pendant une mise à jour : une migration de base reste compatible avec la version du
  code qui tourne encore, et un changement cassant se fait en deux mises en ligne.
- La version du site est dans `package.json` et s'affiche en bas du menu, suivie du commit en préproduction. Chaque PR qui
  change le site l'augmente : le deuxième chiffre pour une nouveauté, le troisième pour une correction.
- Un changement important s'essaie en préproduction avant d'être fusionné, avec le flux « Essai en
  préproduction ». Il ne touche jamais à la production.
- Chaque flux d'intégration continue et chaque test est expliqué dans la documentation du dépôt.

## Choix techniques

- Langage : TypeScript, côté serveur comme côté interface. Interface : React.
- Hébergement du site : Cloudflare Workers, base D1. Configuration dans `cloudflare.config.ts`, pilotée par
  la commande `cf` (l'outil actuel de Cloudflare, qui remplace Wrangler pour les nouveaux projets).
- Nom de domaine : `leroyaume.fun`.
- Outils : pnpm (réglages de sécurité dans `pnpm-workspace.yaml`), Vite, Vitest, Biome.

## Code du site

- `src/core/` contient toute la logique et ne dépend d'aucune façade. `src/http/` et le
  serveur MCP ne font que traduire une demande en appel au cœur.
- Toute réponse passe par `withSecurityHeaders` et toute requête d'API par `isAllowedOrigin`
  (`src/http/security.ts`). Une nouvelle route ne contourne ni l'un ni l'autre.
- Un changement de schéma est un nouveau fichier dans `migrations/`, jamais la modification d'un ancien.
  Une migration reste compatible avec le code déjà en ligne : elle est appliquée avant lui.
- `pnpm check` (lint, types, tests, build) doit passer avant toute PR.
