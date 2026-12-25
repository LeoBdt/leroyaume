/* Données d'exemple, entièrement fictives. R.seed() renvoie un état neuf. */
(function () {
  'use strict';
  var R = window.R, M = 60e3, H = 3600e3, D = 86400e3;

  /* Nature d'un projet. Chaque type fixe deux propriétés par défaut, modifiables ensuite dans Réglages :
     public = a une adresse publique ; always = tourne en continu (un processus toujours allumé). */
  R.TYPES = {
    Site: { 'public': true, always: false, le: 'le site', Le: 'Le site', hint: 'Des pages qu\'on ouvre dans un navigateur. Démarre à la demande.' },
    API: { 'public': true, always: true, le: 'l\'API', Le: 'L\'API', hint: 'Un service appelé par d\'autres programmes. Tourne en continu.' },
    Bot: { 'public': false, always: true, le: 'le bot', Le: 'Le bot', hint: 'Un programme connecté à Discord. Tourne en continu, sans adresse.' }
  };
  R.type = function (p) { return R.TYPES[p.type] || R.TYPES.Site; };
  /* Ce que l'interface montre : 'site' (adresse à visiter), 'api' (adresse à appeler), 'proc' (pas d'adresse, un processus). */
  R.nature = function (p) { return !p.sub ? 'proc' : p.type === 'Site' ? 'site' : 'api'; };
  /* Un hébergeur convient-il ? Un projet qui tourne en continu exige un hébergeur qui garde un processus allumé. */
  R.hostFits = function (provider, always) { return !always || !!(R.PROVIDERS[provider] && R.PROVIDERS[provider].always); };
  R.hostWhy = function (provider) { return R.PROVIDERS[provider].name + ' ne garde pas de processus allumé en continu'; };

  R.seed = function () {
    var now = Date.now(), n = 200;
    var env = function (keys, age) { return keys.map(function (k) { return { k: k, at: now - age }; }); };
    var projects = [
      { id: 'gazette', name: 'Gazette', desc: 'Le journal du serveur, généré chaque semaine.', provider: 'cloudflare', type: 'Site', sub: 'gazette', status: 'ok', owner: 'leo', repo: 'le-royaume/gazette', branch: 'main', build: 'pnpm build', auto: true, previews: true, env: env(['DISCORD_WEBHOOK_URL', 'PUBLIC_SITE_URL'], 3 * D), site: { framework: 'Astro' }, branches: [{ name: 'numero-42', at: now - 3 * H }, { name: 'refonte-une', at: now - 2 * D }, { name: 'flux-rss', at: now - 6 * D }], created: now - 90 * D, updated: now - 40 * M, commit: 'a41f9c2' },
      { id: 'heraut', name: 'Héraut', desc: 'Bot Discord : annonces, rôles, rappels d\'événements.', provider: 'railway', type: 'Bot', sub: '', status: 'ok', owner: 'maelle', repo: 'maelle/heraut', branch: 'main', build: '', auto: true, previews: false, env: env(['DISCORD_TOKEN', 'DATABASE_URL', 'GUILD_ID'], 12 * D), uses: ['tresor'], bot: { name: 'Héraut#4821', guilds: 1, commands: [{ name: '/annonce', desc: 'Publie une annonce dans le salon choisi' }, { name: '/role', desc: 'Donne ou retire un rôle à un membre' }, { name: '/rappel', desc: 'Programme un rappel avant un événement' }, { name: '/evenement', desc: 'Crée un événement et ouvre les inscriptions' }, { name: '/points', desc: 'Affiche les points d\'un membre (lus dans Trésor)' }] }, created: now - 140 * D, updated: now - 2 * H, commit: '7be2d10' },
      { id: 'tresor', name: 'Trésor', desc: 'API commune : comptes, points, classements.', provider: 'railway', type: 'API', sub: 'api', status: 'ok', owner: 'tom', repo: 'le-royaume/tresor', branch: 'main', build: '', auto: true, previews: false, env: env(['DATABASE_URL', 'JWT_SECRET'], 30 * D), api: { health: '/sante', endpoints: [{ m: 'GET', p: '/classement', desc: 'Classement de la semaine' }, { m: 'GET', p: '/membres/:id', desc: 'Compte et points d\'un membre' }, { m: 'POST', p: '/points', desc: 'Ajoute ou retire des points' }, { m: 'GET', p: '/tournois/:id/resultats', desc: 'Résultats d\'un tournoi' }, { m: 'POST', p: '/comptes', desc: 'Crée le compte d\'un nouvel arrivant' }, { m: 'GET', p: '/sante', desc: 'Répond 200 quand tout va bien' }] }, created: now - 200 * D, updated: now - 1 * D, commit: 'c0d3a77' },
      { id: 'tournois', name: 'Tournois', desc: 'Inscriptions et arbres de tournoi.', provider: 'vercel', type: 'Site', sub: 'tournois', status: 'bad', broken: true, owner: 'ines', repo: 'ines/tournois', branch: 'main', build: 'pnpm build', auto: true, previews: true, env: env(['TRESOR_API_URL'], 20 * D), uses: ['tresor'], site: { framework: 'Next.js' }, branches: [{ name: 'double-elimination', at: now - 5 * D }], created: now - 60 * D, updated: now - 5 * D, commit: '4d2a0c1' },
      { id: 'carte', name: 'Carte', desc: 'Carte interactive des membres et de leurs projets.', provider: 'cloudflare', type: 'Site', sub: 'carte', status: 'ok', owner: 'leo', repo: 'le-royaume/carte', branch: 'main', build: 'pnpm build', auto: true, previews: true, env: [], site: { framework: 'SvelteKit' }, branches: [], created: now - 45 * D, updated: now - 3 * D, commit: '19ac4e0' },
      { id: 'wiki', name: 'Wiki', desc: 'Documentation et guides du serveur.', provider: 'vercel', type: 'Site', sub: 'wiki', status: 'ok', owner: 'sacha', repo: 'le-royaume/wiki', branch: 'main', build: 'pnpm build', auto: true, previews: false, env: [], site: { framework: 'Next.js' }, created: now - 300 * D, updated: now - 9 * D, commit: '52d9f08' },
      { id: 'forge', name: 'Forge', desc: 'Générateur de gabarits de projet.', provider: 'railway', type: 'API', sub: 'forge', status: 'off', owner: 'tom', repo: 'tom/forge', branch: 'main', build: '', auto: false, previews: false, env: env(['GITHUB_APP_KEY'], 40 * D), created: now - 120 * D, updated: now - 12 * D, commit: 'b7710aa' }
    ];
    projects.forEach(function (p) { var t = R.TYPES[p.type]; p['public'] = t['public']; p.always = t.always; p.logo = p.id; });
    var dep = function (project, commit, msg, by, agent, status, dur, age, kind) {
      var failed = status === 'bad', labels = ['Récupération du commit', 'Build', 'Variables d\'environnement', 'Sous-domaine', 'Mise en ligne', 'Annonce sur Discord'];
      var at = now - age, noAddr = !projects.filter(function (p) { return p.id === project; })[0].sub;
      if (noAddr) labels[3] = 'Adresse publique : aucune';
      return { n: ++n, project: project, commit: commit, msg: msg, by: by, agent: agent, kind: kind || 'deploy', status: status, at: at, dur: dur, cur: 6,
        steps: labels.map(function (l, i) { return { l: l, s: failed ? (i === 0 ? 'ok' : i === 1 ? 'bad' : 'skip') : 'ok', d: i === 1 ? Math.max(1, dur - 4) : 0.8 }; }),
        log: failed
          ? [{ t: at, l: '', s: 0, m: 'clone github.com/' + project + ' · ' + commit }, { t: at + 4e3, l: '', s: 1, m: 'dépendances installées, versions verrouillées' }, { t: at + 9e3, l: 'err', s: 1, m: "erreur : impossible de résoudre './bracket' depuis src/arbre.ts" }, { t: at + 9e3, l: 'err', s: 1, m: 'build échoué (code 1)' }]
          : [{ t: at, l: '', s: 0, m: 'clone · ' + commit }, { t: at + 3e3, l: '', s: 1, m: 'dépendances installées, versions verrouillées' }, { t: at + 6e3, l: '', s: 1, m: 'build terminé' }, { t: at + 7e3, l: '', s: 2, m: 'variables transmises' }, { t: at + 8e3, l: '', s: 3, m: noAddr ? 'aucune adresse publique à configurer' : 'dns vérifié' }, { t: at + 9e3, l: 'ok', s: 4, m: 'nouvelle version en ligne' }, { t: at + 1e4, l: '', s: 5, m: 'annonce envoyée dans #projets' }] };
    };
    var deployments = [
      dep('wiki', '52d9f08', 'Guide de contribution', 'sacha', false, 'ok', 14, 9 * D),
      dep('forge', 'b7710aa', 'Gabarit bot Discord', 'tom', false, 'ok', 63, 12 * D),
      dep('tournois', '4d2a0c1', 'Page d\'inscription', 'ines', true, 'ok', 19, 6 * D),
      dep('tournois', 'e8f1b93', 'Arbre à double élimination', 'ines', false, 'bad', 22, 5 * D),
      dep('carte', '19ac4e0', 'Filtre par rôle', 'leo', false, 'ok', 9, 3 * D),
      dep('gazette', '0c9e1ab', 'Numéro 41', 'leo', false, 'ok', 11, 2 * D),
      dep('tresor', 'c0d3a77', 'Classement hebdomadaire', 'tom', false, 'ok', 72, 1 * D),
      dep('heraut', '7be2d10', 'Rappels d\'événements', 'maelle', true, 'ok', 41, 2 * H),
      dep('gazette', 'a41f9c2', 'Nouvelle maquette de une', 'leo', true, 'ok', 12, 40 * M)
    ];
    return {
      session: false, me: 'leo', viewAs: '', seq: n, view: 'liste',
      settings: { name: 'Le Royaume', domain: 'leroyaume.fun', channel: 'projets', theme: 'light', announceOk: true, announceFail: true, weekly: false, previewsDefault: true, reserved: ['www', 'admin', 'mail', 'mcp', 'api-interne', 'status'] },
      projects: projects, deployments: deployments,
      holds: [{ sub: 'ludotheque', by: 'sacha', note: 'Projet en préparation', at: now - 4 * D }],
      members: [
        { id: 'leo', name: 'Léo', handle: 'leo', role: 'souverain', joined: now - 700 * D, seen: now - 2 * M },
        { id: 'maelle', name: 'Maëlle', handle: 'maelle.dev', role: 'batisseur', joined: now - 520 * D, seen: now - 2 * H },
        { id: 'tom', name: 'Tom', handle: 'tomtom', role: 'batisseur', joined: now - 480 * D, seen: now - 1 * D },
        { id: 'ines', name: 'Inès', handle: 'ines', role: 'batisseur', joined: now - 300 * D, seen: now - 5 * D },
        { id: 'sacha', name: 'Sacha', handle: 'sacha_', role: 'batisseur', joined: now - 250 * D, seen: now - 3 * D },
        { id: 'noe', name: 'Noé', handle: 'noe', role: 'visiteur', joined: now - 20 * D, seen: now - 8 * D },
        { id: 'jade', name: 'Jade', handle: 'jade.png', role: 'visiteur', joined: now - 6 * D, seen: now - 6 * D }
      ],
      sessions: [
        { id: 's1', by: 'leo', client: 'Claude Code', created: now - 12 * D, last: now - 40 * M },
        { id: 's2', by: 'maelle', client: 'Cursor', created: now - 30 * D, last: now - 2 * H },
        { id: 's3', by: 'tom', client: 'Claude Code', created: now - 3 * D, last: now - 50 * M },
        { id: 's4', by: 'leo', client: 'Codex', created: now - 40 * D, last: now - 9 * D }
      ],
      audit: [
        { at: now - 40 * M, by: 'leo', agent: true, tool: 'deploy.create', target: 'gazette', ok: true },
        { at: now - 50 * M, by: 'tom', agent: true, tool: 'domains.assign', target: 'admin', ok: false },
        { at: now - 2 * H, by: 'maelle', agent: true, tool: 'deploy.create', target: 'heraut', ok: true },
        { at: now - 2 * H - 5 * M, by: 'maelle', agent: true, tool: 'projects.list', target: '', ok: true },
        { at: now - 1 * D, by: 'tom', agent: false, tool: 'env.set', target: 'tresor', ok: true },
        { at: now - 6 * D, by: 'ines', agent: true, tool: 'deploy.create', target: 'tournois', ok: true }
      ],
      integrations: [
        { id: 'discord', name: 'Discord', desc: 'Connexion des membres, lecture des rôles, annonces.', status: 'ok', detail: 'Serveur Le Royaume', scopes: ['Lire le pseudo', 'Lire les rôles du serveur', 'Publier dans #projets'], since: now - 300 * D, core: true },
        { id: 'github', name: 'GitHub', desc: 'Application installée par chaque membre sur ses dépôts.', status: 'ok', detail: '9 dépôts autorisés', scopes: ['Lire le code', 'Recevoir les push', 'Lancer les builds'], since: now - 300 * D, core: true },
        { id: 'cloudflare', name: 'Cloudflare', desc: 'DNS de la zone, sites et fonctions.', status: 'ok', detail: 'Jeton limité à la zone', scopes: ['Modifier le DNS de la zone', 'Déployer des Workers'], since: now - 280 * D, mode: 'commun', host: true },
        { id: 'railway', name: 'Railway', desc: 'Conteneurs, bots et bases de données.', status: 'ok', detail: 'Compte commun · 3 services', scopes: ['Créer et déployer des services', 'Lire les journaux'], since: now - 200 * D, mode: 'commun', host: true },
        { id: 'vercel', name: 'Vercel', desc: 'Sites React et Next. Chaque membre branche son compte.', status: 'ok', detail: 'Comptes personnels · 2 membres', scopes: ['Créer des projets', 'Déployer', 'Rattacher un domaine'], since: now - 150 * D, mode: 'personnel', host: true },
        { id: 'fly', name: 'Fly.io', desc: 'Conteneurs déployés par image.', status: 'off', detail: 'Non connecté', scopes: ['Créer des machines', 'Déployer une image'], mode: 'commun', host: true },
        { id: 'vps', name: 'Serveur du Royaume', desc: 'Un VPS à nous, piloté par Dokploy ou Coolify.', status: 'off', detail: 'Non connecté', scopes: ['Créer des applications', 'Déployer', 'Lire les journaux'], mode: 'commun', host: true }
      ],
      notifications: [
        { id: 1, text: 'Gazette est en ligne (#209)', link: 'projets/gazette', at: now - 40 * M, read: false },
        { id: 2, text: 'L\'agent de Tom a tenté de prendre « admin »', link: 'agents', at: now - 50 * M, read: false },
        { id: 3, text: 'Le déploiement #204 de Tournois a échoué', link: 'deploiements/204', at: now - 5 * D, read: true }
      ],
      costs: { cloudflare: 0, railway: 11.4, vercel: 0 }
    };
  };

  R.REPOS = [
    { repo: 'leo/atelier-pixel', hint: 'Astro · site statique', suggest: 'cloudflare', type: 'Site', build: 'pnpm build' },
    { repo: 'leo/veilleur', hint: 'Go · Dockerfile détecté', suggest: 'railway', type: 'Bot', build: '' },
    { repo: 'le-royaume/ludotheque', hint: 'SvelteKit', suggest: 'cloudflare', type: 'Site', build: 'pnpm build' },
    { repo: 'le-royaume/annuaire', hint: 'Next.js', suggest: 'vercel', type: 'Site', build: 'pnpm build' },
    { repo: 'leo/sentinelle', hint: 'Bun · Dockerfile détecté', suggest: 'railway', type: 'API', build: '' }
  ];
  R.TOOLS = [
    { name: 'projects.list', desc: 'Lister les projets et leur état', role: 'visiteur', args: '{}' },
    { name: 'projects.get', desc: 'Détail d\'un projet', role: 'visiteur', args: '{ projet: string }' },
    { name: 'projects.create', desc: 'Inscrire un dépôt comme projet', role: 'batisseur', args: '{ depot: string, type?: "site" | "api" | "bot", hebergeur: string, sousDomaine?: string }' },
    { name: 'deploy.create', desc: 'Déployer une branche', role: 'batisseur', args: '{ projet: string, branche?: string }' },
    { name: 'deploy.rollback', desc: 'Revenir à un déploiement précédent', role: 'batisseur', args: '{ projet: string, numero: number }' },
    { name: 'deploy.logs', desc: 'Lire les journaux de build et d\'exécution', role: 'visiteur', args: '{ projet: string, numero?: number }' },
    { name: 'domains.assign', desc: 'Attribuer un sous-domaine à un projet', role: 'batisseur', args: '{ projet: string, sousDomaine: string }' },
    { name: 'env.set', desc: 'Définir ou remplacer une variable (écriture seule)', role: 'batisseur', args: '{ projet: string, nom: string, valeur: string }' }
  ];
})();
