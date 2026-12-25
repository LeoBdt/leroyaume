/* Écran d'accueil : tableau de bord et liste des projets. Définit aussi les actions partagées sur un projet. */
(function () {
  'use strict';
  var R = window.R, ui = R.ui, esc = R.esc;
  R.local = R.local || {};
  var F = R.local.projets = { q: '', prov: 'tous', st: 'tous', type: 'tous', sort: 'recent' };

  // ---------- Actions partagées (réutilisées par la page d'un projet et la palette)
  R.on('proj-deploy', function (d) {
    var p = R.project(d.id);
    if (!R.can('edit', p)) { R.toast('Seul le responsable du projet peut le déployer.', 'bad'); return false; }
    if (p.status === 'run') { R.toast(p.name + ' est déjà en cours de déploiement.', 'info'); return false; }
    p.prev = p.status === 'off' ? 'ok' : p.status;
    R.actions.deploy(p.id); R.toast('Déploiement de ' + p.name + ' lancé', 'info');
  });
  R.on('proj-stop', function (d) {
    var p = R.project(d.id);
    R.confirm({ title: 'Arrêter ' + p.name + ' ?', text: 'Le service ne répondra plus. ' + (p.sub ? 'L\'adresse ' + R.fqdn(p) + ' reste réservée au projet.' : '') + ' Tu pourras le relancer à tout moment.', ok: 'Arrêter', then: function () { p.status = 'off'; R.audit('projects.stop', p.id); R.toast(p.name + ' est arrêté'); } });
    return false;
  });
  R.on('proj-site', function (d) {
    var p = R.project(d.id);
    R.modal({ title: 'Aperçu du site', wide: true, html: '<div style="border:1px solid var(--line);border-radius:12px;overflow:hidden"><div class="flex" style="padding:8px 13px;background:var(--surface-2);border-bottom:1px solid var(--line)"><span class="mono soft">https://' + R.fqdn(p) + '</span></div><div style="display:grid;place-items:center;height:240px;text-align:center;background:var(--bg)"><div>' + R.projIcon(p, 'lg') + '<p style="margin-top:13px;font-weight:600;font-size:18px">' + esc(p.name) + '</p><p class="soft">' + esc(p.desc) + '</p></div></div></div><p class="hint" style="margin-top:13px">Dans le vrai site, ce bouton ouvre https://' + R.fqdn(p) + ' dans un nouvel onglet. Le domaine de la maquette n\'existe pas.</p>' });
    return false;
  });
  R.on('costs', function () {
    var s = R.state, total = 0;
    var rows = Object.keys(R.PROVIDERS).filter(function (k) { return s.projects.some(function (p) { return p.provider === k; }); }).map(function (k) {
      var c = s.costs[k] || 0, list = s.projects.filter(function (p) { return p.provider === k; }); total += c;
      return '<tr><td>' + R.provider(k) + '</td><td class="soft">' + list.map(function (p) { return esc(p.name); }).join(', ') + '</td><td class="end mono">' + c.toFixed(2).replace('.', ',') + ' €</td></tr>';
    }).join('');
    R.modal({ title: 'Coût du mois en cours', wide: true, html: '<div class="card flush"><table><thead><tr><th>Hébergeur</th><th>Projets</th><th class="end">Montant</th></tr></thead><tbody>' + rows + '<tr><td colspan="2"><strong>Total</strong></td><td class="end mono"><strong>' + total.toFixed(2).replace('.', ',') + ' €</strong></td></tr></tbody></table></div><p class="hint" style="margin-top:13px">Montants d\'exemple. Dans le vrai site, ils sont relevés chaque jour auprès de chaque hébergeur.</p>' });
    return false;
  });
  R.projMenu = function (p) {
    var can = R.can('edit', p);
    return ui.menu([
      { label: 'Ouvrir le projet', icon: 'box', href: '#/projets/' + p.id },
      { label: 'Journaux', icon: 'term', href: '#/projets/' + p.id + '/journaux' },
      R.nature(p) === 'site' ? { label: 'Voir le site', icon: 'ext', a: 'proj-site', data: { id: p.id } } : p.sub ? { label: 'Copier l\'adresse', icon: 'copy', a: 'copy', data: { text: 'https://' + R.fqdn(p) } } : { label: 'Adresse publique', icon: 'globe', href: '#/projets/' + p.id + '/domaines' },
      '-',
      { label: p.status === 'off' ? 'Relancer' : 'Déployer', icon: p.status === 'off' ? 'play' : 'up', a: 'proj-deploy', data: { id: p.id }, disabled: !can || p.status === 'run' },
      { label: 'Arrêter', icon: 'pause', a: 'proj-stop', data: { id: p.id }, disabled: !can || p.status === 'off' || p.status === 'run' },
      { label: 'Réglages', icon: 'gear', href: '#/projets/' + p.id + '/reglages' }
    ], { cls: 'ghost icon sm', label: 'Actions sur ' + p.name });
  };

  // ---------- Filtres
  R.input('proj-q', function (v) { F.q = v; return true; });
  R.input('proj-st', function (v) { F.st = v; return true; });
  R.input('proj-type', function (v) { F.type = v; return true; });
  R.input('proj-sort', function (v) { F.sort = v; return true; });
  R.on('proj-prov', function (d) { F.prov = d.v; });
  R.on('proj-view', function (d) { R.state.view = d.v; });
  R.on('proj-clear', function () { F.q = ''; F.prov = 'tous'; F.st = 'tous'; F.type = 'tous'; });

  function filtered() {
    var q = F.q.toLowerCase();
    var list = R.state.projects.filter(function (p) {
      return (F.prov === 'tous' || p.provider === F.prov) && (F.type === 'tous' || p.type === F.type) && (F.st === 'tous' || p.status === F.st || (F.st === 'miens' && p.owner === R.state.me)) &&
        (!q || (p.name + ' ' + p.desc + ' ' + p.type + ' ' + p.sub + ' ' + p.repo + ' ' + R.member(p.owner).name).toLowerCase().indexOf(q) > -1);
    });
    return list.sort(function (a, b) { return F.sort === 'nom' ? a.name.localeCompare(b.name) : F.sort === 'etat' ? 'bad run off ok'.indexOf(a.status) - 'bad run off ok'.indexOf(b.status) : b.updated - a.updated; });
  }
  function lastDep(p) { return R.deploys(p.id)[0]; }
  function week() {
    var days = [], now = Date.now();
    for (var i = 6; i >= 0; i--) days.push(R.state.deployments.filter(function (d) { var a = (now - d.at) / 864e5; return a >= i && a < i + 1; }).length);
    return days.reduce(function (a, b) { return a + b; }, 0);
  }
  function tile(p) {
    var d = lastDep(p);
    return '<div class="card click" data-href="#/projets/' + p.id + '" style="cursor:pointer;display:flex;flex-direction:column;gap:13px"><div class="between"><div class="cell">' + R.projIcon(p) + '<div class="t"><strong><a href="#/projets/' + p.id + '">' + esc(p.name) + '</a></strong><span class="mono trunc">' + (R.fqdn(p) || 'sans adresse publique') + '</span></div></div>' + R.projMenu(p) + '</div>' +
      '<p class="soft" style="flex:1">' + esc(p.desc) + '</p><div class="between">' + R.pill(p.status) + '<span class="flex">' + R.tag(p.type) + R.provider(p.provider) + '</span></div>' +
      '<div class="between small soft" style="border-top:1px solid var(--line);padding-top:13px"><span class="cell">' + R.avatar(p.owner, 'sm') + esc(R.member(p.owner).name) + '</span><span>' + (d ? '#' + d.n + ' · ' : '') + R.ago(p.updated) + '</span></div></div>';
  }
  function table(list) {
    return '<div class="table-wrap"><table><thead><tr><th>Projet</th><th>Type</th><th>Adresse</th><th>Hébergeur</th><th>Responsable</th><th>Dernier déploiement</th><th>État</th><th class="end">Actions</th></tr></thead><tbody>' + list.map(function (p) {
      var d = lastDep(p);
      return '<tr class="click" data-href="#/projets/' + p.id + '"><td><div class="cell">' + R.projIcon(p) + '<div class="t"><strong><a href="#/projets/' + p.id + '">' + esc(p.name) + '</a></strong><span class="trunc" style="max-width:340px">' + esc(p.desc) + '</span></div></div></td>' +
        '<td>' + R.tag(p.type) + '</td><td class="mono nowrap">' + (R.fqdn(p) || '<span class="soft">—</span>') + '</td><td>' + R.provider(p.provider) + '</td><td><div class="cell">' + R.avatar(p.owner, 'sm') + esc(R.member(p.owner).name) + '</div></td>' +
        '<td>' + (d ? '<div class="trunc" style="max-width:260px">' + esc(d.msg) + '</div><span class="small soft">#' + d.n + ' · ' + R.ago(d.at) + '</span>' : '<span class="soft">Jamais déployé</span>') + '</td><td>' + R.pill(p.status) + '</td><td class="end">' + R.projMenu(p) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function newBtn() { return '<a class="btn pri" href="#/nouveau"' + (R.can('create') ? '' : ' aria-disabled="true" title="Réservé aux Bâtisseurs"') + '>' + R.icon('plus') + 'Nouveau projet</a>'; }

  // ---------- Projets : la liste, rien d'autre
  R.route('projets', function () {
    var s = R.state, all = s.projects, list = filtered(), active = F.q || F.prov !== 'tous' || F.st !== 'tous' || F.type !== 'tous';
    var provs = [['tous', 'Tous']].concat(Object.keys(R.PROVIDERS).filter(function (k) { return all.some(function (p) { return p.provider === k; }); }).map(function (k) { return [k, R.PROVIDERS[k].name]; }));
    var sel = function (id, cur, items, label) { return '<select class="inp" id="' + id + '" data-i="' + id + '" aria-label="' + label + '" style="width:auto">' + items.map(function (o) { return '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>'; };
    var toolbar = '<div class="toolbar"><input class="inp search" id="proj-q" data-i="proj-q" value="' + esc(F.q) + '" placeholder="Filtrer par nom, adresse, dépôt, membre…" aria-label="Filtrer les projets" style="flex:1;min-width:240px;max-width:420px;background-color:var(--surface)">' +
      ui.seg(provs, F.prov, 'proj-prov') + '<span class="right"></span>' +
      sel('proj-type', F.type, [['tous', 'Tous les types'], ['Site', 'Sites'], ['API', 'API'], ['Bot', 'Bots']], 'Type') +
      sel('proj-st', F.st, [['tous', 'Tous les états'], ['ok', 'En ligne'], ['bad', 'En échec'], ['off', 'Arrêtés'], ['miens', 'Mes projets']], 'État') +
      sel('proj-sort', F.sort, [['recent', 'Plus récents'], ['nom', 'Par nom'], ['etat', 'Par état']], 'Tri') +
      ui.seg([['liste', 'Liste'], ['grille', 'Grille']], s.view, 'proj-view') + '</div>';
    var body = !list.length ? '<div class="card">' + ui.empty('search', 'Aucun projet ne correspond', 'Essaie un autre filtre.', active ? '<button class="btn" data-a="proj-clear">Effacer les filtres</button>' : newBtn()) + '</div>'
      : s.view === 'grille' ? '<div class="cols c">' + list.map(tile).join('') + '</div>'
      : '<div class="card flush">' + table(list) + '</div>';
    var up = all.filter(function (p) { return p.status === 'ok'; }).length, bad = all.filter(function (p) { return p.status === 'bad'; }).length;
    return { title: 'Projets', nav: 'projets', html:
      ui.head('Projets', list.length + (active ? ' sur ' + all.length : '') + ' projet' + (list.length > 1 ? 's' : '') + ' · ' + up + ' en ligne' + (bad ? ' · ' + bad + ' en échec' : ''), newBtn()) + toolbar + body };
  });

  // ---------- Vue d'ensemble : chiffres, ce qui se passe, ce qui demande ton attention
  R.route('accueil', function () {
    var s = R.state, all = s.projects, up = all.filter(function (p) { return p.status === 'ok'; }).length, bad = all.filter(function (p) { return p.status === 'bad'; });
    var cost = Object.keys(s.costs).reduce(function (a, k) { return a + s.costs[k]; }, 0);
    var running = s.deployments.filter(function (d) { return d.status === 'run'; }).sort(function (a, b) { return b.n - a.n; })[0], last = running || R.deploys()[0], lp = last && R.project(last.project);
    var mine = all.filter(function (p) { return p.owner === s.me; });
    var alert = bad.length ? '<div class="banner bad" style="margin-bottom:13px">' + R.icon('x') + '<span><strong>' + esc(bad[0].name) + '</strong> est en échec depuis ' + R.ago(bad[0].updated).replace('il y a ', '') + '.</span><a class="btn sm" href="#/projets/' + bad[0].id + '">Voir le projet</a></div>' : '';
    var stats = ui.stats([
      { title: 'Projets en ligne', value: up + '<span class="soft"> / ' + all.length + '</span>', hint: bad.length ? bad.length + ' en échec' : 'Tout va bien', href: '#/projets' },
      { title: 'Déploiements, 7 jours', value: week(), hint: 'Voir l\'historique', href: '#/deploiements' },
      { title: 'Coût du mois', value: cost.toFixed(2).replace('.', ',') + ' €', hint: 'Détail par hébergeur', action: 'costs' },
      { title: 'Agents branchés', value: s.sessions.length, hint: s.audit.filter(function (a) { return a.agent && Date.now() - a.at < 864e5; }).length + ' actions aujourd\'hui', href: '#/agents' }
    ]);
    var live = last ? '<div class="card"><div class="card-head"><h2>' + (running ? 'Déploiement en cours' : 'Dernier déploiement') + '</h2><div class="flex">' + R.pill(last.status, R.DEP_STATUS) + '<a class="btn sm" href="#/deploiements/' + last.n + '">Détail</a></div></div>' +
      '<a href="#/projets/' + last.project + '" class="cell" style="margin-bottom:13px">' + (lp ? R.projIcon(lp) : '') + '<span class="t"><strong>' + esc(lp ? lp.name : last.project) + ' <span class="mono soft">#' + last.n + '</span></strong><span>' + esc(last.msg) + ' · ' + esc(R.who(last)) + ' · ' + R.ago(last.at) + '</span></span></a>' +
      ui.steps(last) + '</div>' : '';
    var my = '<div class="card flush"><div class="card-head pad"><h2>Mes projets</h2><a class="btn sm ghost" href="#/projets">Tous les projets</a></div>' + (mine.length ? '<div class="rows" style="border-top:1px solid var(--line)">' + mine.map(function (p) { return '<a class="row" href="#/projets/' + p.id + '">' + R.projIcon(p) + '<span class="t"><strong>' + esc(p.name) + '</strong><span class="mono soft trunc">' + (R.fqdn(p) || 'sans adresse publique') + '</span></span>' + R.provider(p.provider) + R.pill(p.status) + '</a>'; }).join('') + '</div>' : ui.empty('box', 'Tu n\'as pas encore de projet', 'Inscris un dépôt pour le déployer.', newBtn())) + '</div>';
    var feed = '<div class="card flush"><div class="card-head pad"><h2>Activité récente</h2><a class="btn sm ghost" href="#/deploiements">Tout voir</a></div><div class="rows" style="border-top:1px solid var(--line)">' + s.deployments.slice().sort(function (a, b) { return b.at - a.at; }).slice(0, 8).map(function (d) { var p = R.project(d.project); return '<a class="row" href="#/deploiements/' + d.n + '">' + R.avatar(d.by, 'sm') + '<span class="t"><span class="trunc"><strong style="display:inline">' + esc(p ? p.name : d.project) + '</strong> · ' + esc(d.msg) + '</span><span class="small soft">' + esc(R.who(d)) + ' · ' + R.ago(d.at) + '</span></span>' + R.pill(d.status, R.DEP_STATUS) + '</a>'; }).join('') + '</div></div>';
    return { title: 'Vue d\'ensemble', nav: 'accueil', html: ui.head('Bonjour ' + esc(R.me().name), 'Ce qui se passe au Royaume en ce moment.', newBtn()) + alert + stats + '<div class="cols a"><div class="col">' + live + my + '</div><div class="col">' + feed + '</div></div>' };
  });
})();
