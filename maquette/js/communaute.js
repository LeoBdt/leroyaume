/* Communauté : membres (liste, fiche) et agents (branchement, sessions, outils, journal). */
(function () {
  'use strict';
  var R = window.R, ui = R.ui, esc = R.esc;
  R.local = R.local || {};
  var FM = R.local.membres = { q: '', role: 'tous' };
  var FA = R.local.agents = { client: 'claude', who: 'agents', res: 'tous', by: 'tous' };
  var RANK = { visiteur: 0, batisseur: 1, souverain: 2 };
  var ROLE_DESC = {
    souverain: 'Gère les intégrations, les rôles et tous les projets.',
    batisseur: 'Crée, déploie et administre ses propres projets.',
    visiteur: 'Consulte les projets, les déploiements et les journaux.'
  };
  var MATRIX = [
    ['Voir les projets, les déploiements et les journaux', 1, 1, 1],
    ['Brancher un agent (outils de lecture)', 1, 1, 1],
    ['Créer un projet et le déployer', 0, 1, 1],
    ['Attribuer ou réserver un sous-domaine', 0, 1, 1],
    ['Définir les variables de ses projets', 0, 1, 1],
    ['Modifier ou supprimer le projet d\'un autre', 0, 0, 1],
    ['Gérer les intégrations et les paramètres', 0, 0, 1],
    ['Révoquer les sessions d\'agent des autres', 0, 0, 1]
  ];

  function sessionsOf(id) { return R.state.sessions.filter(function (x) { return x.by === id; }); }
  function projectsOf(id) { return R.state.projects.filter(function (p) { return p.owner === id; }); }
  function exists(id) { return R.state.members.some(function (m) { return m.id === id; }); }
  function plural(n, one, many) { return n + ' ' + (n > 1 ? many : one); }
  function syncAt() { return R.state.discordSync || (Date.now() - 3 * 60e3); }
  function yes(v) { return v ? '<span style="color:var(--ok);font-weight:600">oui</span>' : '<span class="soft">—</span>'; }
  function sessionRow(x, withMember) {
    var mine = x.by === R.state.me, can = mine || R.can('admin');
    return '<tr>' + (withMember ? '<td><a class="flex" href="#/membres/' + esc(x.by) + '">' + R.avatar(x.by, 'sm') + '<strong>' + esc(R.member(x.by).name) + '</strong></a></td>' : '') +
      '<td>' + R.client(x.client) + '</td><td class="soft nowrap">' + R.ago(x.created) + '</td><td class="soft nowrap">' + R.ago(x.last) + '</td>' +
      '<td class="end"><button class="btn sm danger" data-a="agt-revoke" data-id="' + esc(x.id) + '"' + (can ? '' : ' disabled title="Seul son propriétaire ou un Souverain peut la révoquer"') + '>Révoquer</button></td></tr>';
  }

  // =====================================================================
  // Membres
  // =====================================================================
  R.input('mem-q', function (v) { FM.q = v; return true; });
  R.on('mem-role', function (d) { FM.role = FM.role === d.v && d.toggle ? 'tous' : d.v; });
  R.on('mem-clear', function () { FM.q = ''; FM.role = 'tous'; });
  R.on('mem-sync', function () {
    if (!R.can('admin')) { R.toast('Réservé aux Souverains.', 'bad'); return false; }
    R.state.discordSync = Date.now(); R.audit('members.sync', 'discord');
    R.toast(R.state.members.length + ' membres synchronisés avec Discord');
  });

  R.route('membres', function () {
    var s = R.state, q = FM.q.toLowerCase();
    var list = s.members.filter(function (m) { return (FM.role === 'tous' || m.role === FM.role) && (!q || (m.name + ' ' + m.handle).toLowerCase().indexOf(q) > -1); })
      .sort(function (a, b) { return RANK[b.role] - RANK[a.role] || a.name.localeCompare(b.name); });
    var stats = '<div class="stats">' + ['souverain', 'batisseur', 'visiteur'].map(function (r) {
      var n = s.members.filter(function (m) { return m.role === r; }).length, on = FM.role === r;
      return '<button type="button" class="card stat" data-a="mem-role" data-v="' + r + '" data-toggle="1" aria-pressed="' + on + '"' + (on ? ' style="border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)"' : '') + '><div class="card-title">' + R.ROLES[r] + (n > 1 ? 's' : '') + '</div><div class="v">' + n + '</div><p class="h trunc" title="' + ROLE_DESC[r] + '">' + ROLE_DESC[r] + '</p></button>';
    }).join('') + '</div>';
    var toolbar = '<div class="toolbar" style="padding:13px 21px 0;margin-bottom:13px"><input class="inp search" id="mem-q" data-i="mem-q" value="' + esc(FM.q) + '" placeholder="Chercher un nom ou un pseudo…" aria-label="Chercher un membre" style="flex:1;min-width:220px;max-width:420px">' +
      ui.seg([['tous', 'Tous'], ['souverain', 'Souverains'], ['batisseur', 'Bâtisseurs'], ['visiteur', 'Visiteurs']], FM.role, 'mem-role') + '</div>';
    var table = !list.length ? ui.empty('users', 'Aucun membre ne correspond', 'Essaie un autre nom ou un autre rôle.', '<button class="btn" data-a="mem-clear">Effacer les filtres</button>')
      : '<div class="table-wrap"><table><thead><tr><th>Membre</th><th>Rôle</th><th>Projets</th><th>Agents</th><th>Vu</th><th class="end">Arrivé le</th></tr></thead><tbody>' + list.map(function (m) {
        var np = projectsOf(m.id).length, ns = sessionsOf(m.id).length;
        return '<tr class="click" data-href="#/membres/' + esc(m.id) + '"><td><a class="flex" href="#/membres/' + esc(m.id) + '">' + R.avatar(m.id) + '<span><strong style="display:block">' + esc(m.name) + (m.id === s.me ? ' <span class="soft" style="font-weight:400">(toi)</span>' : '') + '</strong><span class="mono soft">@' + esc(m.handle) + '</span></span></a></td><td>' + R.tag(R.ROLES[m.role]) + '</td><td' + (np ? '' : ' class="soft"') + '>' + (np || '—') + '</td><td' + (ns ? '' : ' class="soft"') + '>' + (ns || '—') + '</td><td class="soft nowrap">' + R.ago(m.seen) + '</td><td class="end soft nowrap">' + R.date(m.joined) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var matrix = '<div class="card flush" style="display:flex;flex-direction:column"><div class="card-head pad"><h2>Ce que chaque rôle peut faire</h2><span class="small soft">Les agents héritent du rôle de leur propriétaire.</span></div><div class="table-wrap" style="flex:1"><table style="height:100%"><thead><tr><th></th><th>Visiteur</th><th>Bâtisseur</th><th>Souverain</th></tr></thead><tbody>' +
      MATRIX.map(function (r) { return '<tr><td>' + r[0] + '</td><td>' + yes(r[1]) + '</td><td>' + yes(r[2]) + '</td><td>' + yes(r[3]) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
    var aside = '<div class="card" style="display:flex;flex-direction:column;gap:13px"><div class="card-head" style="margin:0"><h2>Les rôles viennent de Discord</h2></div><p>Le site ne stocke pas de droits à part : il lit les rôles du serveur à chaque connexion. Quitter le serveur retire l\'accès, et les sessions d\'agent tombent avec.</p>' +
      '<dl class="kv"><dt>Serveur</dt><dd>' + esc(s.settings.name) + '</dd><dt>Synchronisé</dt><dd>' + R.ago(syncAt()) + '</dd><dt>Membres</dt><dd>' + s.members.length + '</dd></dl>' +
      '<div><div class="label" style="margin-bottom:8px">Correspondance des rôles</div><dl class="kv">' + ['souverain', 'batisseur', 'visiteur'].map(function (r) { return '<dt class="mono">@' + R.ROLES[r] + '</dt><dd>' + ROLE_DESC[r] + '</dd>'; }).join('') + '</dl></div>' +
      '<div class="banner" style="margin-top:auto">' + R.icon('shield') + '<span>Dans cette maquette, un Souverain peut changer un rôle depuis la fiche d\'un membre pour simuler un changement fait dans Discord.</span></div></div>';
    return { title: 'Membres', nav: 'membres', html:
      ui.head('Membres', plural(s.members.length, 'membre', 'membres') + ' du serveur Discord. Dernière synchronisation ' + R.ago(syncAt()) + '.', '<button class="btn" data-a="mem-sync"' + (R.can('admin') ? '' : ' disabled title="Réservé aux Souverains"') + '>' + R.icon('refresh') + 'Resynchroniser avec Discord</button>') +
      stats + '<div class="card flush">' + toolbar + table + '</div><div class="cols a">' + matrix + aside + '</div>' };
  });

  // ---------- Fiche d'un membre
  R.on('mem-role-open', function (d) {
    var m = R.member(d.id);
    R.modal({ title: 'Rôle de ' + esc(m.name), html: '<form data-f="mem-role-save"><input type="hidden" name="id" value="' + esc(m.id) + '"><div class="stack-sm">' + ['souverain', 'batisseur', 'visiteur'].map(function (r) {
      return '<label class="opt" style="display:flex;gap:13px;align-items:flex-start"><input type="radio" name="role" value="' + r + '"' + (m.role === r ? ' checked' : '') + ' style="margin-top:5px"><span style="color:inherit;font-size:14px"><strong>' + R.ROLES[r] + '</strong><span>' + ROLE_DESC[r] + '</span></span></label>';
    }).join('') + '</div><p class="hint" style="margin-top:13px">Simule un changement de rôle fait dans Discord. Les agents de ' + esc(m.name) + ' changent de droits aussitôt.</p><div class="form-foot"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">Enregistrer</button></div></form>' });
    return false;
  });
  R.form('mem-role-save', function (d) {
    var s = R.state, m = R.member(d.id);
    if (!R.can('admin')) { R.toast('Réservé aux Souverains.', 'bad'); return false; }
    if (!d.role || d.role === m.role) return;
    if (m.role === 'souverain' && s.members.filter(function (x) { return x.role === 'souverain'; }).length < 2) { R.toast('Impossible : il faut garder au moins un Souverain.', 'bad'); return false; }
    m.role = d.role; R.audit('members.role', m.id + ' → ' + d.role);
    R.notify(m.name + ' est maintenant ' + R.ROLES[d.role], 'membres/' + m.id);
    R.toast(m.name + ' est maintenant ' + R.ROLES[d.role]);
  });
  R.on('mem-revoke-all', function (d) {
    var m = R.member(d.id), n = sessionsOf(m.id).length;
    R.confirm({ title: 'Révoquer les agents de ' + esc(m.name) + ' ?', text: plural(n, 'session sera coupée', 'sessions seront coupées') + ' immédiatement. ' + esc(m.name) + ' devra reconnecter ses agents avec Discord.', ok: 'Révoquer', danger: true, then: function () {
      R.state.sessions = R.state.sessions.filter(function (x) { return x.by !== m.id; }); R.audit('sessions.revoke', m.id + ' (' + n + ')');
      R.toast(plural(n, 'session révoquée', 'sessions révoquées'));
    } });
    return false;
  });
  R.on('mem-remove', function (d) {
    var s = R.state, m = R.member(d.id), mine = projectsOf(m.id);
    if (m.id === s.me) { R.toast('Tu ne peux pas retirer ton propre accès.', 'bad'); return false; }
    R.confirm({ title: 'Retirer l\'accès de ' + esc(m.name) + ' ?', text: esc(m.name) + ' ne pourra plus se connecter et ses agents seront coupés.' + (mine.length ? ' ' + plural(mine.length, 'projet te sera transféré', 'projets te seront transférés') + ' : ' + mine.map(function (p) { return esc(p.name); }).join(', ') + '.' : ''), ok: 'Retirer l\'accès', danger: true, require: m.handle, then: function () {
      mine.forEach(function (p) { p.owner = s.me; });
      s.holds.forEach(function (h) { if (h.by === m.id) h.by = s.me; });
      s.sessions = s.sessions.filter(function (x) { return x.by !== m.id; });
      s.members = s.members.filter(function (x) { return x.id !== m.id; });
      R.audit('members.remove', m.id); R.toast('Accès de ' + m.name + ' retiré'); R.go('membres');
    } });
    return false;
  });

  R.route('membres/:id', function (pr) {
    if (!exists(pr.id)) return null;
    var s = R.state, m = R.member(pr.id), admin = R.can('admin'), me = m.id === s.me;
    var projs = projectsOf(m.id), sess = sessionsOf(m.id);
    var acts = (me ? '<a class="btn" href="#/profil">' + R.icon('user') + 'Mon profil</a>' : '') +
      '<button class="btn" data-a="mem-role-open" data-id="' + esc(m.id) + '"' + (admin ? '' : ' disabled title="Réservé aux Souverains"') + '>' + R.icon('shield') + 'Changer le rôle</button>' +
      ui.menu([
        { label: 'Révoquer ses agents', icon: 'bot', a: 'mem-revoke-all', data: { id: m.id }, disabled: !admin || !sess.length },
        '-',
        { label: 'Retirer l\'accès', icon: 'trash', a: 'mem-remove', data: { id: m.id }, danger: true, disabled: !admin || me }
      ], { label: 'Autres actions sur ' + m.name });
    var head = '<div class="head"><div class="flex" style="gap:13px">' + R.avatar(m.id, 'lg') + '<div><h1>' + esc(m.name) + '</h1><p class="sub flex" style="gap:8px"><span class="mono">@' + esc(m.handle) + '</span>' + R.tag(R.ROLES[m.role]) + (me ? R.tag('toi') : '') + '</p></div></div><div class="acts">' + acts + '</div></div>';
    var fiche = '<div class="card"><div class="card-head"><h2>Fiche</h2></div><dl class="kv"><dt>Pseudo Discord</dt><dd class="mono">@' + esc(m.handle) + '</dd><dt>Rôle</dt><dd>' + R.ROLES[m.role] + '</dd><dt>Arrivé le</dt><dd>' + R.date(m.joined) + '</dd><dt>Vu</dt><dd>' + R.ago(m.seen) + '</dd></dl><p style="margin-top:13px">' + ROLE_DESC[m.role] + '</p></div>';
    var projCard = '<div class="card flush"><div class="card-head pad"><h2>Projets</h2><span class="small soft">' + plural(projs.length, 'projet', 'projets') + '</span></div>' + (projs.length
      ? '<div class="rows" style="border-top:1px solid var(--line)">' + projs.map(function (p) { return '<a class="row" href="#/projets/' + esc(p.id) + '">' + R.projIcon(p) + '<span class="t"><strong>' + esc(p.name) + '</strong><span class="soft trunc">' + (p.sub ? '<span class="mono">' + esc(R.fqdn(p)) + '</span> · ' : '') + esc(p.desc) + '</span></span>' + R.provider(p.provider) + R.pill(p.status) + '</a>'; }).join('') + '</div>'
      : ui.empty('box', 'Aucun projet', esc(m.name) + ' n\'est responsable d\'aucun projet pour le moment.')) + '</div>';
    var sessCard = '<div class="card flush"><div class="card-head pad"><h2>Agents branchés</h2>' + (sess.length ? '<button class="btn sm danger" data-a="mem-revoke-all" data-id="' + esc(m.id) + '"' + (admin || me ? '' : ' disabled') + '>Tout révoquer</button>' : '') + '</div>' + (sess.length
      ? '<div class="rows" style="border-top:1px solid var(--line)">' + sess.map(function (x) { return '<div class="row"><div style="flex:1;min-width:0">' + R.client(x.client) + '<div class="small soft" style="margin-top:5px">Créée ' + R.ago(x.created) + ' · active ' + R.ago(x.last) + '</div></div><button class="btn sm danger" data-a="agt-revoke" data-id="' + esc(x.id) + '"' + (admin || me ? '' : ' disabled title="Seul son propriétaire ou un Souverain peut la révoquer"') + '>Révoquer</button></div>'; }).join('') + '</div>'
      : ui.empty('bot', 'Aucun agent', 'Aucune session d\'agent ouverte au nom de ' + esc(m.name) + '.')) + '</div>';
    var events = s.deployments.filter(function (d) { return d.by === m.id; }).map(function (d) { var p = R.project(d.project); return { at: d.at, href: '#/deploiements/' + d.n, text: (d.agent ? 'Son agent a déployé ' : 'A déployé ') + '<strong style="display:inline">' + esc(p ? p.name : d.project) + '</strong> · ' + esc(d.msg), pill: R.pill(d.status, R.DEP_STATUS) }; })
      .concat(s.audit.filter(function (a) { return a.by === m.id && a.tool !== 'deploy.create'; }).map(function (a) { return { at: a.at, href: '#/agents', text: (a.agent ? 'Son agent a appelé ' : 'A appelé ') + '<span class="mono">' + esc(a.tool) + '</span>' + (a.target ? ' sur ' + esc((R.project(a.target) || { name: a.target }).name) : ''), pill: R.pill(a.ok ? 'ok' : 'bad', { ok: 'Fait', bad: 'Refusé' }) }; }))
      .sort(function (a, b) { return b.at - a.at; }).slice(0, 8);
    var nd = s.deployments.filter(function (d) { return d.by === m.id; }).length;
    var mstats = ui.stats([
      { title: 'Projets', value: projs.length, hint: projs.length ? projs.filter(function (p) { return p.status === 'ok'; }).length + ' en ligne' : 'Aucun pour le moment' },
      { title: 'Déploiements', value: nd, hint: nd ? 'lancés par ' + esc(m.name) + ' ou son agent' : 'Aucun pour le moment' },
      { title: 'Agents branchés', value: sess.length, hint: sess.length ? plural(sess.length, 'session ouverte', 'sessions ouvertes') : 'Aucune session ouverte' },
      { title: 'Vu', value: R.ago(m.seen).replace(/^il y a /, ''), hint: 'Arrivé le ' + R.date(m.joined) }
    ]);
    var actCard = '<div class="card flush"><div class="card-head pad"><h2>Activité récente</h2></div>' + (events.length
      ? '<div class="rows" style="border-top:1px solid var(--line)">' + events.map(function (e) { return '<a class="row" href="' + e.href + '"><span class="t"><span class="trunc">' + e.text + '</span><span class="small soft">' + R.ago(e.at) + '</span></span>' + e.pill + '</a>'; }).join('') + '</div>'
      : ui.empty('clock', 'Aucune activité', 'Rien à afficher pour ce membre.')) + '</div>';
    return { title: m.name, nav: 'membres', crumbs: [['Membres', '#/membres'], [m.name]], html: head + mstats + '<div class="cols a">' + projCard + fiche + '</div><div class="cols a">' + actCard + sessCard + '</div>' };
  });

  // =====================================================================
  // Agents
  // =====================================================================
  var CLIENTS = {}; Object.keys(R.CLIENTS).forEach(function (k) { CLIENTS[k] = R.CLIENTS[k].name; });
  function snippet(c) {
    var url = 'https://' + R.state.settings.domain + '/mcp';
    if (c === 'cursor') return { where: 'Dans .cursor/mcp.json, à la racine de ton projet :', text: '{\n  "mcpServers": {\n    "royaume": { "url": "' + url + '" }\n  }\n}' };
    if (c === 'codex') return { where: 'Dans ~/.codex/config.toml :', text: '[mcp_servers.royaume]\nurl = "' + url + '"' };
    if (c === 'autre') return { where: 'Tout client MCP compatible HTTP. Transport : Streamable HTTP. Connexion : OAuth 2.1, ouverte par le client.', text: url };
    return { where: 'Dans ton terminal :', text: 'claude mcp add --transport http royaume ' + url };
  }
  R.on('agt-client', function (d) { FA.client = d.v; });
  R.on('agt-who', function (d) { FA.who = d.v; });
  R.on('agt-res', function (d) { FA.res = d.v; });
  R.input('agt-by', function (v) { FA.by = v; return true; });
  R.on('agt-clear', function () { FA.who = 'tout'; FA.res = 'tous'; FA.by = 'tous'; });
  R.on('agt-connect', function () {
    var now = Date.now();
    R.state.sessions.unshift({ id: 's' + now, by: R.state.me, client: CLIENTS[FA.client] === 'Autre' ? 'Client MCP' : CLIENTS[FA.client], created: now, last: now });
    R.audit('sessions.create', CLIENTS[FA.client]); R.toast('Nouvelle session ouverte pour ' + R.me().name);
  });
  R.on('agt-revoke', function (d) {
    var x = R.state.sessions.filter(function (y) { return y.id === d.id; })[0]; if (!x) return false;
    if (x.by !== R.state.me && !R.can('admin')) { R.toast('Seul son propriétaire ou un Souverain peut révoquer cette session.', 'bad'); return false; }
    var owner = R.member(x.by).name;
    R.confirm({ title: 'Révoquer cette session ?', text: 'L\'agent ' + esc(x.client) + ' de ' + esc(owner) + ' perd l\'accès tout de suite. Il faudra repasser par la connexion Discord pour le rebrancher.', ok: 'Révoquer', danger: true, then: function () {
      R.state.sessions = R.state.sessions.filter(function (y) { return y.id !== x.id; }); R.audit('sessions.revoke', owner + ' · ' + x.client);
      R.toast('Session révoquée');
    } });
    return false;
  });

  // ---------- Outils : détail et essai
  var TRY = { 'projects.list': 0, 'projects.get': 1, 'deploy.logs': 1, 'deploy.create': 1 }; // valeur 1 : demande un projet
  function tool(name) { return R.TOOLS.filter(function (t) { return t.name === name; })[0]; }
  function example(t) {
    var p = R.state.projects[0], id = p ? p.id : 'mon-projet';
    var args = { 'projects.list': {}, 'projects.get': { projet: id }, 'projects.create': { depot: 'leo/atelier-pixel', hebergeur: 'cloudflare', sousDomaine: 'atelier' }, 'deploy.create': { projet: id, branche: 'main' }, 'deploy.rollback': { projet: id, numero: R.state.seq }, 'deploy.logs': { projet: id }, 'domains.assign': { projet: id, sousDomaine: 'atelier' }, 'env.set': { projet: id, nom: 'API_URL', valeur: '…' } }[t.name] || {};
    return JSON.stringify({ outil: t.name, arguments: args }, null, 2);
  }
  R.on('agt-tool', function (d) {
    var t = tool(d.n); if (!t) return false;
    var ok = RANK[R.role()] >= RANK[t.role], canTry = t.name in TRY;
    var form = canTry
      ? '<form data-f="agt-try" style="margin-top:13px"><input type="hidden" name="tool" value="' + esc(t.name) + '">' + (TRY[t.name] ? ui.select({ label: 'Projet', name: 'projet', value: R.state.projects[0] && R.state.projects[0].id, options: R.state.projects.map(function (p) { return [p.id, p.name]; }) }) : '') +
        '<div class="form-foot" style="justify-content:space-between;align-items:center"><span class="hint">' + (t.name === 'deploy.create' ? 'Lance un vrai déploiement dans la maquette, au nom de ton agent.' : 'Lecture seule. L\'appel est inscrit au journal.') + '</span><button class="btn gold">' + R.icon('play') + 'Essayer</button></div></form><div id="agt-result"></div>'
      : '<div class="banner" style="margin-top:13px">' + R.icon('edit') + '<span>Cet outil modifie des données. Dans la maquette, la même action se fait depuis l\'écran du projet concerné.</span></div>';
    R.modal({ title: '<span class="mono">' + esc(t.name) + '</span>', wide: true, html: '<p>' + esc(t.desc) + '.</p><dl class="kv" style="margin:13px 0"><dt>Rôle requis</dt><dd>' + R.tag(R.ROLES[t.role]) + ' ' + (ok ? '<span class="hint ok">ton rôle suffit</span>' : '<span class="hint bad">ton rôle (' + R.ROLES[R.role()] + ') ne suffit pas</span>') + '</dd><dt>Effet</dt><dd>' + (/list|get|logs/.test(t.name) ? 'Lecture seule' : 'Modifie des données, inscrit au journal') + '</dd><dt>Arguments</dt><dd class="mono">' + esc(t.args) + '</dd></dl><div class="label" style="margin-bottom:5px">Exemple d\'appel</div>' + ui.code(example(t)) + form });
    return false;
  });
  R.form('agt-try', function (d) {
    var s = R.state, t = tool(d.tool), p = d.projet ? R.project(d.projet) : null, target = p ? p.id : '', res;
    var mine = s.sessions.filter(function (x) { return x.by === s.me; })[0]; if (mine) mine.last = Date.now();
    if (RANK[R.role()] < RANK[t.role]) { R.audit(t.name, target, false, s.me, true); res = { erreur: 'refusé', raison: 'rôle ' + R.ROLES[t.role] + ' requis, tu es ' + R.ROLES[R.role()] }; }
    else if (t.name === 'projects.list') { R.audit(t.name, '', true, s.me, true); res = s.projects.map(function (x) { return { projet: x.id, etat: R.STATUS[x.status], adresse: R.fqdn(x) || null }; }); }
    else if (!p) res = { erreur: 'projet introuvable' };
    else if (t.name === 'projects.get') { R.audit(t.name, target, true, s.me, true); res = { projet: p.id, nom: p.name, etat: R.STATUS[p.status], hebergeur: R.PROVIDERS[p.provider].name, depot: p.repo, branche: p.branch, adresse: R.fqdn(p) || null, responsable: R.member(p.owner).name, commit: p.commit }; }
    else if (t.name === 'deploy.logs') { var last = R.deploys(p.id)[0]; R.audit(t.name, target, true, s.me, true); res = last ? { numero: last.n, etat: R.DEP_STATUS[last.status], lignes: last.log.slice(-6).map(function (l) { return R.clock(l.t) + ' ' + l.m; }) } : { lignes: [] }; }
    else if (t.name === 'deploy.create') {
      if (!R.can('edit', p)) { R.audit(t.name, target, false, s.me, true); res = { erreur: 'refusé', raison: 'tu n\'es pas responsable de ' + p.name }; }
      else if (p.status === 'run') res = { erreur: 'déjà en cours', projet: p.id };
      else { p.prev = p.status === 'off' ? 'ok' : p.status; var dep = R.actions.deploy(p.id, { agent: true, msg: 'Déploiement demandé par un agent' }); res = { numero: dep.n, projet: p.id, etat: 'en cours', suivre: 'https://' + s.settings.domain + '/deploiements/' + dep.n }; R.toast('Déploiement #' + dep.n + ' lancé par ton agent', 'info'); }
    }
    var box = document.getElementById('agt-result'), refused = res && res.erreur;
    if (box) box.innerHTML = '<div class="between" style="margin:13px 0 5px"><span class="label">Réponse</span>' + R.pill(refused ? 'bad' : 'ok', { ok: 'Fait', bad: res.erreur === 'refusé' ? 'Refusé' : 'Erreur' }) + '</div><pre class="log">' + esc(JSON.stringify(res, null, 2)) + '</pre>';
    R.save(); R.render();
    return false; // garde la fenêtre ouverte pour lire la réponse
  });

  R.route('agents', function () {
    var s = R.state, sn = snippet(FA.client), today = s.audit.filter(function (a) { return a.agent && Date.now() - a.at < 864e5; });
    var num = function (n) { return '<span class="num">' + n + '</span>'; };
    var can = R.role() === 'visiteur' ? 'lire, rien de plus' : R.role() === 'batisseur' ? 'créer et déployer tes projets' : 'tout faire, comme toi';
    var connect = '<div class="card"><div class="card-head"><h2>Brancher ton agent</h2><span class="small soft">Une seule adresse, la même pour tous les clients</span></div>' +
      '<div class="clients">' + Object.keys(R.CLIENTS).map(function (k) { var c = R.CLIENTS[k]; return '<button type="button" class="opt client ' + (FA.client === k ? 'on' : '') + '" data-a="agt-client" data-v="' + k + '" aria-pressed="' + (FA.client === k) + '">' + R.clientIcon(k) + '<span class="t"><strong>' + c.name + '</strong><span>' + c.sub + '</span></span></button>'; }).join('') + '</div>' +
      '<div class="pair" style="margin-top:21px"><div><p class="small soft" style="margin-bottom:8px">' + sn.where + '</p>' + ui.code(sn.text) + '</div>' +
      '<div class="stack-sm" style="align-content:start"><div class="flex" style="align-items:flex-start">' + num(1) + '<span><strong>Ajoute le serveur</strong><br><span class="small soft">Colle la ligne ci-contre dans ' + (FA.client === 'autre' ? 'ton client' : CLIENTS[FA.client]) + '.</span></span></div><div class="flex" style="align-items:flex-start">' + num(2) + '<span><strong>Connecte-toi avec Discord</strong><br><span class="small soft">Le client ouvre la page de connexion tout seul.</span></span></div><div class="flex" style="align-items:flex-start">' + num(3) + '<span><strong>Ton agent hérite de ton rôle</strong><br><span class="small soft">Tu es ' + R.ROLES[R.role()] + ' : il peut ' + can + '.</span></span></div></div></div></div>';
    var stats = ui.stats([
      { title: 'Sessions actives', value: s.sessions.length, hint: plural(sessionsOf(s.me).length, 'à ton nom', 'à ton nom') },
      { title: 'Actions d\'agents, 24 h', value: today.length, hint: plural(today.filter(function (a) { return !a.ok; }).length, 'refusée', 'refusées') },
      { title: 'Outils exposés', value: R.TOOLS.length, hint: R.TOOLS.filter(function (t) { return RANK[R.role()] >= RANK[t.role]; }).length + ' accessibles avec ton rôle' }
    ]);
    var sessions = '<div class="card flush"><div class="card-head pad"><h2>Sessions actives</h2><button class="btn sm" data-a="agt-connect">' + R.icon('plus') + 'Simuler une nouvelle connexion</button></div>' + (s.sessions.length
      ? '<div class="table-wrap"><table><thead><tr><th>Membre</th><th>Client</th><th>Créée</th><th>Dernière activité</th><th></th></tr></thead><tbody>' + s.sessions.map(function (x) { return sessionRow(x, true); }).join('') + '</tbody></table></div>'
      : ui.empty('bot', 'Aucun agent branché', 'Ajoute le serveur MCP dans ton client pour ouvrir une première session.')) + '</div>';
    var tools = '<div class="card flush" style="display:flex;flex-direction:column"><div class="card-head pad"><h2>Outils exposés</h2><span class="small soft">Clique pour le détail</span></div><div style="flex:1;display:flex;flex-direction:column">' + R.TOOLS.map(function (t) {
      var ok = RANK[R.role()] >= RANK[t.role];
      return '<button class="row click" data-a="agt-tool" data-n="' + esc(t.name) + '" style="flex:1;width:100%;border:0;border-top:1px solid var(--line);background:none;text-align:left;padding:8px 21px"><span class="t"><strong class="mono"' + (ok ? '' : ' style="color:var(--soft)"') + '>' + esc(t.name) + '</strong><span class="small soft trunc">' + esc(t.desc) + '</span></span>' + R.tag(R.ROLES[t.role]) + R.icon('chev') + '</button>';
    }).join('') + '</div></div>';
    var log = s.audit.filter(function (a) { return (FA.who === 'tout' || a.agent) && (FA.res === 'tous' || (FA.res === 'ok') === a.ok) && (FA.by === 'tous' || a.by === FA.by); });
    var active = FA.who !== 'agents' || FA.res !== 'tous' || FA.by !== 'tous';
    var journal = '<div class="card flush"><div class="card-head pad"><h2>Journal</h2><button class="btn sm" data-a="copy" data-text="' + esc(JSON.stringify(log.map(function (a) { return { quand: new Date(a.at).toISOString(), qui: R.who(a), outil: a.tool, cible: a.target, resultat: a.ok ? 'fait' : 'refusé' }; }), null, 2)) + '"' + (log.length ? '' : ' disabled') + '>' + R.icon('copy') + 'Copier en JSON</button></div>' +
      '<div class="toolbar" style="padding:0 21px;margin-bottom:13px">' + ui.seg([['agents', 'Agents seulement'], ['tout', 'Tout']], FA.who, 'agt-who') + ui.seg([['tous', 'Tous'], ['ok', 'Réussis'], ['refus', 'Refusés']], FA.res, 'agt-res') +
      '<select class="inp" id="agt-by" data-i="agt-by" aria-label="Membre" style="width:auto">' + [['tous', 'Tous les membres']].concat(s.members.map(function (m) { return [m.id, m.name]; })).map(function (o) { return '<option value="' + esc(o[0]) + '"' + (FA.by === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select><span class="right small soft">' + plural(log.length, 'ligne', 'lignes') + '</span></div>' +
      (log.length ? '<div class="table-wrap"><table><thead><tr><th>Quand</th><th>Qui</th><th>Outil</th><th>Cible</th><th class="end">Résultat</th></tr></thead><tbody>' + log.slice(0, 40).map(function (a) {
        var p = R.project(a.target);
        return '<tr><td class="soft nowrap" title="' + R.clock(a.at) + '">' + R.ago(a.at) + '</td><td><a class="flex" href="#/membres/' + esc(a.by) + '">' + R.avatar(a.by, 'sm') + esc(R.who(a)) + '</a></td><td class="mono">' + esc(a.tool) + '</td><td>' + (p ? '<a href="#/projets/' + esc(p.id) + '"><strong>' + esc(p.name) + '</strong></a>' : a.target ? '<span class="mono">' + esc(a.target) + '</span>' : '<span class="soft">—</span>') + '</td><td class="end">' + R.pill(a.ok ? 'ok' : 'bad', { ok: 'Fait', bad: 'Refusé' }) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : ui.empty('term', 'Aucune ligne', 'Rien ne correspond à ces filtres.', active ? '<button class="btn" data-a="agt-clear">Tout afficher</button>' : '')) + '</div>';
    return { title: 'Agents', nav: 'agents', html: ui.head('Agents', 'Tout ce que le site sait faire, tes agents le peuvent aussi, avec tes droits et rien de plus. Chaque appel est inscrit au journal.') + stats + '<div class="cols a"><div class="col">' + connect + sessions + '</div>' + tools + '</div>' + journal };
  });
})();
