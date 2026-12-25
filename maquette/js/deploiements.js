/* Écrans Déploiements (liste, détail) et Domaines (sous-domaines, DNS, noms réservés). */
(function () {
  'use strict';
  var R = window.R, ui = R.ui, esc = R.esc;
  R.local = R.local || {};
  var F = R.local.dep = { st: 'tous', proj: 'tous', who: 'tous', q: '' };
  var G = R.local.dom = { tab: 'sous', q: '', sync: Date.now() - 2 * 60e3 };
  /* index.html?demo&onglet=dns|res ouvre Domaines sur un onglet donné (captures). */
  var tab0 = /[?&]onglet=(sous|dns|res)/.exec(location.search); if (tab0) G.tab = tab0[1];

  function opts(list, cur) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
  function launch(p, o) { p.prev = p.status === 'off' || p.status === 'run' ? (p.prev || 'ok') : p.status; return R.actions.deploy(p.id, o); }
  function lastOk(pid, before) { return R.deploys(pid).filter(function (d) { return d.status === 'ok' && (before == null || d.n < before); })[0]; }

  // =====================================================================
  // Déploiements : liste
  // =====================================================================
  R.input('dep-q', function (v) { F.q = v; return true; });
  R.input('dep-st', function (v) { F.st = v; return true; });
  R.input('dep-proj', function (v) { F.proj = v; return true; });
  R.on('dep-who', function (d) { F.who = d.v; });
  R.on('dep-clear', function () { F.st = 'tous'; F.proj = 'tous'; F.who = 'tous'; F.q = ''; });

  R.route('deploiements', function () {
    var s = R.state, all = R.deploys(), now = Date.now(), q = F.q.toLowerCase();
    var week = all.filter(function (d) { return now - d.at < 7 * 864e5 && (d.status === 'ok' || d.status === 'bad'); });
    var okWeek = week.filter(function (d) { return d.status === 'ok'; }).length;
    var durs = all.filter(function (d) { return d.status === 'ok' && d.dur != null; }).map(function (d) { return d.dur; }).sort(function (a, b) { return a - b; });
    var median = durs.length ? (durs.length % 2 ? durs[(durs.length - 1) / 2] : (durs[durs.length / 2 - 1] + durs[durs.length / 2]) / 2) : null;
    var running = all.filter(function (d) { return d.status === 'run'; });
    var list = all.filter(function (d) {
      var p = R.project(d.project);
      return (F.st === 'tous' || d.status === F.st) && (F.proj === 'tous' || d.project === F.proj) &&
        (F.who === 'tous' || (F.who === 'agents') === !!d.agent) &&
        (!q || (d.msg + ' ' + d.commit + ' #' + d.n + ' ' + (p ? p.name : d.project) + ' ' + R.who(d)).toLowerCase().indexOf(q) > -1);
    });
    var active = F.st !== 'tous' || F.proj !== 'tous' || F.who !== 'tous' || F.q;

    var stats = ui.stats([
      { title: 'Déploiements', value: all.length, hint: all.filter(function (d) { return d.agent; }).length + ' lancés par un agent' },
      { title: 'Réussis, 7 derniers jours', value: week.length ? Math.round(okWeek / week.length * 100) + ' %' : '—', hint: week.length ? okWeek + ' sur ' + week.length + ' terminés' : 'Aucun déploiement terminé' },
      { title: 'Durée médiane', value: median == null ? '—' : R.dur(median), hint: 'Du push à la mise en ligne' },
      { title: 'En cours', value: running.length, hint: running.length ? running.map(function (d) { var p = R.project(d.project); return '<a href="#/deploiements/' + d.n + '" style="text-decoration:underline">' + esc(p ? p.name : d.project) + ' #' + d.n + '</a>'; }).join(', ') : 'Rien ne tourne en ce moment' }
    ]);

    var toolbar = '<div class="toolbar">' +
      '<input class="inp search" id="dep-q" data-i="dep-q" value="' + esc(F.q) + '" placeholder="Chercher un message, un commit, un numéro…" aria-label="Chercher dans les déploiements" style="flex:1;min-width:240px;max-width:420px;background-color:var(--surface)">' +
      ui.seg([['tous', 'Tous'], ['membres', 'Membres'], ['agents', 'Agents']], F.who, 'dep-who') + '<span class="right"></span>' +
      '<select class="inp" id="dep-st" data-i="dep-st" aria-label="État" style="width:auto">' + opts([['tous', 'Tous les états'], ['ok', 'Réussis'], ['bad', 'Échoués'], ['run', 'En cours'], ['cancel', 'Annulés']], F.st) + '</select>' +
      '<select class="inp" id="dep-proj" data-i="dep-proj" aria-label="Projet" style="width:auto">' + opts([['tous', 'Tous les projets']].concat(s.projects.map(function (p) { return [p.id, p.name]; })), F.proj) + '</select></div>';
    var body = list.length ? ui.depTable(list, { project: true })
      : all.length ? ui.empty('search', 'Aucun déploiement ne correspond', 'Essaie d\'élargir la recherche.', '<button class="btn" data-a="dep-clear">Effacer les filtres</button>')
      : ui.empty('clock', 'Aucun déploiement', 'Les déploiements apparaîtront ici dès le premier push.');
    var foot = list.length ? '<div class="between small soft" style="padding:13px 21px;border-top:1px solid var(--line)"><span>' + list.length + ' déploiement' + (list.length > 1 ? 's' : '') + (active ? ' sur ' + all.length : '') + '</span>' + (active ? '<button class="btn sm ghost" data-a="dep-clear">Effacer les filtres</button>' : '<span>Clique une ligne pour voir les étapes et le journal</span>') + '</div>' : '';

    return { title: 'Déploiements', nav: 'deploiements', html:
      ui.head('Déploiements', 'Chaque mise en ligne du Royaume, qu\'elle vienne d\'un push, d\'un membre ou d\'un agent.') + stats + toolbar +
      '<div class="card flush">' + body + foot + '</div>' };
  });

  // =====================================================================
  // Déploiements : détail
  // =====================================================================
  function guard(d) {
    var p = R.project(d.project);
    if (!p) { R.toast('Ce projet n\'existe plus.', 'bad'); return null; }
    if (!R.can('edit', p)) { R.toast('Seul le responsable du projet peut faire ça.', 'bad'); return null; }
    return p;
  }
  R.on('dep-cancel', function (ds) {
    var d = R.deploy(ds.n); if (!d || !guard(d)) return false;
    if (d.status !== 'run') { R.toast('Ce déploiement est déjà terminé.', 'info'); return; }
    R.actions.cancel(d.n); R.audit('deploy.cancel', d.project); R.toast('Déploiement #' + d.n + ' annulé');
  });
  R.on('dep-redeploy', function (ds) {
    var d = R.deploy(ds.n), p = d && guard(d); if (!p) return false;
    if (p.status === 'run') { R.toast(p.name + ' est déjà en cours de déploiement.', 'info'); return false; }
    var nd = launch(p, { commit: d.commit, msg: 'Redéploiement de #' + d.n + ' · ' + d.msg });
    R.toast('Redéploiement de ' + p.name + ' lancé', 'info'); R.save(); R.go('deploiements/' + nd.n); return false;
  });
  R.on('dep-rollback', function (ds) {
    var d = R.deploy(ds.n), p = d && guard(d); if (!p) return false;
    if (p.status === 'run') { R.toast(p.name + ' est déjà en cours de déploiement.', 'info'); return false; }
    R.confirm({ title: 'Revenir à la version #' + d.n + ' ?', text: esc(p.name) + ' sera remis en ligne sur le commit <span class="mono">' + esc(d.commit) + '</span> (« ' + esc(d.msg) + ' »). Le dépôt n\'est pas modifié : le prochain push redéploiera la branche ' + esc(p.branch) + '.', ok: 'Revenir à cette version', then: function () {
      var nd = launch(p, { kind: 'rollback', commit: d.commit, msg: 'Retour à #' + d.n + ' · ' + d.msg });
      R.audit('deploy.rollback', p.id); R.toast('Retour à #' + d.n + ' lancé', 'info'); R.save(); R.go('deploiements/' + nd.n);
    } });
    return false;
  });

  R.route('deploiements/:n', function (prm) {
    var d = R.deploy(prm.n); if (!d) return null;
    var p = R.project(d.project), can = !!p && R.can('edit', p), busy = !!p && p.status === 'run';
    var sib = R.deploys(d.project), i = sib.indexOf(d), newer = sib[i - 1], older = sib[i + 1];
    var current = lastOk(d.project), isCurrent = current && current.n === d.n && p && p.status !== 'bad' && p.status !== 'off';
    var name = p ? p.name : d.project, err = d.log.filter(function (l) { return l.l === 'err'; })[0], valid = lastOk(d.project, d.n);
    var text = d.log.map(function (l) { return R.clock(l.t) + '  ' + l.m; }).join('\n');

    var acts = '';
    if (d.status === 'run') acts += '<button class="btn danger" data-a="dep-cancel" data-n="' + d.n + '"' + (can ? '' : ' disabled title="Réservé au responsable du projet"') + '>' + R.icon('x') + 'Annuler</button>';
    else {
      if (d.status === 'ok' && !isCurrent) acts += '<button class="btn" data-a="dep-rollback" data-n="' + d.n + '"' + (can && !busy ? '' : ' disabled') + '>' + R.icon('back') + 'Revenir à cette version</button>';
      acts += '<button class="btn gold" data-a="dep-redeploy" data-n="' + d.n + '"' + (can && !busy ? '' : ' disabled') + '>' + R.icon('refresh') + 'Redéployer</button>';
    }
    if (p) acts = '<a class="btn" href="#/projets/' + p.id + '">' + R.icon('box') + 'Voir le projet</a>' + acts;

    var banner = '';
    if (d.status === 'bad') banner = '<div class="card" style="border-color:var(--bad)"><div class="flex" style="align-items:flex-start;gap:13px"><span class="pill bad" style="margin-top:2px">Échec</span><div style="min-width:0;flex:1"><strong>Le build s\'est arrêté à l\'étape « ' + esc((d.steps.filter(function (x) { return x.s === 'bad'; })[0] || { l: 'Build' }).l) + ' »</strong>' +
      (err ? '<p class="mono" style="margin-top:5px;color:var(--bad);overflow-wrap:anywhere">' + esc(err.m) + '</p>' : '') +
      '<p class="soft" style="margin-top:8px">' + (p && p.status !== 'bad' ? 'Le projet a été remis en ligne depuis.' : valid ? 'La version en ligne avant cet échec était #' + valid.n + ' (« ' + esc(valid.msg) + ' »).' : 'Aucune version valide antérieure n\'est connue.') + '</p></div>' +
      (valid && p && p.status === 'bad' ? '<button class="btn pri" data-a="dep-rollback" data-n="' + valid.n + '"' + (can && !busy ? '' : ' disabled') + '>' + R.icon('back') + 'Revenir à la dernière version valide</button>' : '') + '</div></div>';
    else if (d.status === 'run') banner = '<div class="banner gold" style="margin-bottom:13px">' + R.icon('clock') + 'Déploiement en cours. Cette page se met à jour toute seule.</div>';
    else if (isCurrent) banner = '<div class="banner" style="margin-bottom:13px">' + R.icon('check') + '<span>C\'est la version actuellement en ligne' + (p.sub ? ' sur <span class="mono">' + R.fqdn(p) + '</span>' : '') + '.</span></div>';
    if (!can && p) banner += '<p class="hint" style="margin:-5px 0 13px">Seul ' + esc(R.member(p.owner).name) + ', responsable du projet, ou un Souverain peut agir sur ce déploiement.</p>';

    var done = d.steps.filter(function (x) { return x.s === 'ok'; }).length;
    var fiche = '<dl class="kv"><dt>Projet</dt><dd>' + (p ? '<a href="#/projets/' + p.id + '" style="font-weight:600">' + esc(p.name) + '</a>' : esc(d.project) + ' <span class="soft">(supprimé)</span>') + '</dd>' +
      '<dt>État</dt><dd>' + R.pill(d.status, R.DEP_STATUS) + '</dd>' +
      '<dt>Type</dt><dd>' + (d.kind === 'rollback' ? 'Retour à une version précédente' : 'Déploiement') + '</dd>' +
      '<dt>Lancé par</dt><dd><span class="flex" style="gap:8px">' + R.avatar(d.by, 'sm') + '<a href="#/membres/' + esc(d.by) + '">' + esc(R.who(d)) + '</a>' + (d.agent ? R.tag('agent') : '') + '</span></dd>' +
      '<dt>Date</dt><dd>' + R.date(d.at) + ' à ' + R.clock(d.at) + ' <span class="soft">· ' + R.ago(d.at) + '</span></dd>' +
      '<dt>Durée</dt><dd>' + R.dur(d.dur) + '</dd>' +
      '<dt>Commit</dt><dd><span class="flex wrap" style="gap:8px"><span class="mono">' + esc(d.commit) + '</span><button class="btn sm ghost" data-a="copy" data-text="' + esc(d.commit) + '">' + R.icon('copy') + 'Copier</button></span></dd>' +
      (p ? '<dt>Hébergeur</dt><dd>' + R.provider(p.provider) + '</dd><dt>Adresse</dt><dd class="mono">' + (R.fqdn(p) || '<span class="soft">sans sous-domaine</span>') + '</dd>' : '') + '</dl>';
    var nav = '<div class="between" style="margin-top:13px;padding-top:13px;border-top:1px solid var(--line)">' +
      (older ? '<a class="btn sm" href="#/deploiements/' + older.n + '">' + R.icon('back') + 'Précédent · #' + older.n + '</a>' : '<span class="small soft">Premier déploiement connu</span>') +
      (newer ? '<a class="btn sm" href="#/deploiements/' + newer.n + '">Suivant · #' + newer.n + R.icon('chev') + '</a>' : '<span class="small soft">Le plus récent</span>') + '</div>';

    return { title: name + ' #' + d.n, nav: 'deploiements', crumbs: [['Déploiements', '#/deploiements'], [name + ' #' + d.n]], html:
      ui.head('<span class="flex wrap" style="gap:13px">' + (p ? R.projIcon(p) : '') + '<span>' + esc(name) + ' <span class="soft mono" style="font-size:.8em">#' + d.n + '</span></span>' + R.pill(d.status, R.DEP_STATUS) + '</span>', (d.kind === 'rollback' ? R.tag('retour') + ' ' : '') + esc(d.msg), acts) + banner +
      '<div class="cols a"><div class="card" style="display:flex;flex-direction:column"><div class="card-head"><h2>Déroulé</h2><div class="flex">' + (d.status === 'run' ? '<span class="pill run">En direct</span>' : '<span class="small soft">' + done + ' étape' + (done > 1 ? 's' : '') + ' sur ' + d.steps.length + ' · ' + d.log.length + ' ligne' + (d.log.length > 1 ? 's' : '') + '</span>') + '<button class="btn sm" data-a="copy" data-text="' + esc(text) + '">' + R.icon('copy') + 'Copier le journal</button></div></div>' +
      '<div style="flex:1">' + ui.steps(d, { all: true }) + '</div>' + nav + '</div>' +
      '<div class="card"><div class="card-head"><h2>Fiche</h2></div>' + fiche + '</div></div>' };
  });

  // =====================================================================
  // Domaines
  // =====================================================================
  var TARGET = {
    cloudflare: function (p) { return p.id + '.royaume.workers.dev'; }, railway: function (p) { return p.id + '.up.railway.app'; },
    vercel: function () { return 'cname.vercel-dns.com'; }, fly: function (p) { return p.id + '.fly.dev'; }, vps: function () { return 'tunnel.' + R.state.settings.domain; }
  };
  function hold(sub) { return R.state.holds.filter(function (h) { return h.sub === sub; })[0]; }
  function canRelease(h) { return R.can('admin') || (h.by === R.state.me && R.can('create')); }
  function check(v, except) {
    v = (v || '').trim().toLowerCase();
    if (!v) return { ok: false, cls: '', msg: 'Lettres minuscules, chiffres et tirets. 32 caractères au plus.' };
    if (!R.subOk(v)) return { ok: false, cls: 'bad', msg: 'Lettres minuscules, chiffres et tirets uniquement, sans tiret au début ni à la fin.' };
    var t = R.subTaken(v, except); if (t) return { ok: false, cls: 'bad', msg: 'Indisponible : ' + t + '.' };
    return { ok: true, cls: 'ok', msg: v + '.' + R.state.settings.domain + ' est disponible.' };
  }

  R.on('dom-tab', function (d) { G.tab = d.v; });
  R.input('dom-q', function (v) { G.q = v; return true; });
  R.on('dom-q-clear', function () { G.q = ''; });
  R.on('dom-sync', function () { G.sync = Date.now(); R.toast('Zone synchronisée avec Cloudflare : aucun écart'); });

  R.on('dom-reserve', function () {
    if (!R.can('create')) { R.toast('Réservé aux Bâtisseurs.', 'bad'); return false; }
    R.modal({ title: 'Réserver un sous-domaine', html: '<form data-f="dom-reserve" class="stack"><p class="soft">Bloque une adresse pour un projet à venir. Elle reste à toi jusqu\'à ce que tu l\'attribues ou la libères.</p>' +
      ui.field({ label: 'Sous-domaine', name: 'sub', id: 'dom-sub', suffix: '.' + esc(R.state.settings.domain), input: 'dom-check', required: true, hint: check('').msg }) +
      ui.field({ label: 'Note (facultative)', name: 'note', id: 'dom-note', placeholder: 'Ex. : projet en préparation' }) +
      '<div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">Réserver</button></div></form>' });
    return false;
  });
  R.input('dom-check', function (v) { var h = document.getElementById('dom-sub-hint'), c = check(v); if (h) { h.className = 'hint ' + c.cls; h.textContent = c.msg; } });
  R.form('dom-reserve', function (d) {
    var sub = (d.sub || '').toLowerCase(), c = check(sub);
    if (!c.ok) { R.toast(c.msg, 'bad'); return false; }
    R.state.holds.unshift({ sub: sub, by: R.state.me, note: d.note || '', at: Date.now() });
    R.audit('domains.reserve', sub); G.tab = 'sous'; R.toast(sub + '.' + R.state.settings.domain + ' est réservé');
  });
  R.on('dom-release', function (d) {
    var h = hold(d.sub); if (!h) return false;
    if (!canRelease(h)) { R.toast('Seul ' + R.member(h.by).name + ' ou un Souverain peut libérer cette adresse.', 'bad'); return false; }
    R.confirm({ title: 'Libérer ' + h.sub + '.' + R.state.settings.domain + ' ?', text: 'L\'adresse redeviendra disponible pour tout le monde.', ok: 'Libérer', danger: true, then: function () {
      R.state.holds = R.state.holds.filter(function (x) { return x.sub !== h.sub; }); R.audit('domains.release', h.sub); R.toast(h.sub + ' est libéré');
    } });
    return false;
  });
  R.on('dom-assign', function (d) {
    var h = hold(d.sub); if (!h) return false;
    if (!canRelease(h)) { R.toast('Seul ' + R.member(h.by).name + ' ou un Souverain peut attribuer cette adresse.', 'bad'); return false; }
    var list = R.state.projects.filter(function (p) { return !p.sub && R.can('edit', p); });
    R.modal({ title: 'Attribuer ' + esc(h.sub) + '.' + esc(R.state.settings.domain), html: list.length
      ? '<form data-f="dom-assign" class="stack"><input type="hidden" name="sub" value="' + esc(h.sub) + '"><p class="soft">Le projet choisi répondra à cette adresse dès son prochain déploiement. La réservation disparaît.</p>' +
        ui.select({ label: 'Projet', name: 'project', value: list[0].id, options: list.map(function (p) { return [p.id, p.name + ' · ' + R.PROVIDERS[p.provider].name]; }), hint: 'Seuls tes projets sans sous-domaine sont proposés.' }) +
        '<div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">Attribuer</button></div></form>'
      : '<p class="soft">Aucun de tes projets n\'attend de sous-domaine. Crée d\'abord le projet, tu pourras lui donner cette adresse à l\'étape « Sous-domaine ».</p><div class="form-foot"><button type="button" class="btn" data-a="modal-close">Fermer</button><a class="btn pri" href="#/nouveau"' + (R.can('create') ? '' : ' aria-disabled="true"') + '>' + R.icon('plus') + 'Nouveau projet</a></div>' });
    return false;
  });
  R.form('dom-assign', function (d) {
    var h = hold(d.sub), p = R.project(d.project);
    if (!h || !p || p.sub || !R.can('edit', p)) { R.toast('Attribution impossible.', 'bad'); return false; }
    p.sub = h.sub; p.updated = Date.now(); R.state.holds = R.state.holds.filter(function (x) { return x.sub !== h.sub; });
    R.audit('domains.assign', p.id); R.toast(R.fqdn(p) + ' pointe maintenant vers ' + p.name);
  });
  R.form('dom-res-add', function (d) {
    if (!R.can('admin')) { R.toast('Réservé aux Souverains.', 'bad'); return false; }
    var v = (d.name || '').toLowerCase(), s = R.state;
    if (!R.subOk(v)) { R.toast('Lettres minuscules, chiffres et tirets uniquement.', 'bad'); return false; }
    if (s.settings.reserved.indexOf(v) > -1) { R.toast('« ' + v + ' » est déjà dans la liste.', 'info'); return false; }
    var t = R.subTaken(v); if (t) { R.toast('Impossible : « ' + v + ' » est ' + t + '.', 'bad'); return false; }
    s.settings.reserved.push(v); s.settings.reserved.sort(); R.audit('domains.reserved.add', v); R.toast('« ' + v + ' » ne pourra plus être pris');
  });
  R.on('dom-res-del', function (d) {
    if (!R.can('admin')) { R.toast('Réservé aux Souverains.', 'bad'); return false; }
    R.state.settings.reserved = R.state.settings.reserved.filter(function (x) { return x !== d.name; }); R.audit('domains.reserved.remove', d.name); R.toast('« ' + d.name + ' » est de nouveau disponible');
  });

  function subsTab() {
    var s = R.state, q = G.q.toLowerCase();
    var rows = s.projects.filter(function (p) { return p.sub; }).map(function (p) { return { sub: p.sub, p: p, at: p.created }; })
      .concat(s.holds.map(function (h) { return { sub: h.sub, h: h, at: h.at }; }))
      .filter(function (r) { return !q || (r.sub + ' ' + (r.p ? r.p.name + ' ' + R.PROVIDERS[r.p.provider].name + ' ' + R.member(r.p.owner).name : R.member(r.h.by).name + ' ' + r.h.note)).toLowerCase().indexOf(q) > -1; })
      .sort(function (a, b) { return a.sub.localeCompare(b.sub); });
    var count = rows.length + ' adresse' + (rows.length > 1 ? 's' : '');
    if (!rows.length) return { count: count, html: '<div class="card">' + (G.q ? ui.empty('search', 'Aucune adresse ne correspond', 'Essaie un autre mot.', '<button class="btn" data-a="dom-q-clear">Effacer la recherche</button>') : ui.empty('globe', 'Aucun sous-domaine', 'Les adresses apparaissent ici dès qu\'un projet en reçoit une.')) + '</div>' };
    return { count: count, html: '<div class="card flush"><div class="table-wrap"><table><thead><tr><th>Adresse</th><th>Utilisée par</th><th>Hébergeur</th><th>Certificat</th><th class="end">Actions</th></tr></thead><tbody>' + rows.map(function (r) {
      var addr = '<span class="mono"><strong>' + esc(r.sub) + '</strong><span class="soft">.' + esc(s.settings.domain) + '</span></span>';
      if (r.p) {
        var p = r.p;
        return '<tr class="click" data-href="#/projets/' + p.id + '"><td>' + addr + '</td><td><span class="flex" style="gap:8px">' + R.avatar(p.owner, 'sm') + '<a href="#/projets/' + p.id + '" style="font-weight:600">' + esc(p.name) + '</a>' + (p.status === 'off' ? R.pill('off') : p.status === 'bad' ? R.pill('bad') : '') + '</span></td><td>' + R.provider(p.provider) + '</td><td><span class="pill ok">Actif</span></td><td class="end">' +
          ui.menu([{ label: 'Ouvrir le projet', icon: 'box', href: '#/projets/' + p.id }, { label: 'Changer l\'adresse', icon: 'edit', href: '#/projets/' + p.id + '/domaines' }, { label: 'Voir le site', icon: 'ext', a: 'proj-site', data: { id: p.id } }, { label: 'Copier l\'adresse', icon: 'copy', a: 'copy', data: { text: 'https://' + R.fqdn(p) } }], { cls: 'ghost icon sm', label: 'Actions sur ' + p.sub }) + '</td></tr>';
      }
      var h = r.h, can = canRelease(h);
      return '<tr><td>' + addr + '</td><td><span class="flex" style="gap:8px">' + R.avatar(h.by, 'sm') + '<span>Réservé par <a href="#/membres/' + esc(h.by) + '">' + esc(R.member(h.by).name) + '</a>' + (h.note ? '<span class="soft"> · ' + esc(h.note) + '</span>' : '') + '<span class="small soft"> · ' + R.ago(h.at) + '</span></span></span></td><td class="soft">—</td><td><span class="pill off">En attente</span></td><td class="end"><span class="flex" style="justify-content:flex-end;gap:5px"><button class="btn sm" data-a="dom-assign" data-sub="' + esc(h.sub) + '"' + (can ? '' : ' disabled') + '>Attribuer</button><button class="btn sm danger" data-a="dom-release" data-sub="' + esc(h.sub) + '"' + (can ? '' : ' disabled') + '>Libérer</button></span></td></tr>';
    }).join('') + '</tbody></table></div></div>' };
  }
  function dnsTab() {
    var s = R.state, list = s.projects.filter(function (p) { return p.sub; }).sort(function (a, b) { return a.sub.localeCompare(b.sub); });
    var line = function (name, target, proxy, note) { return '<tr><td>' + R.tag('CNAME') + '</td><td class="mono"><strong>' + esc(name) + '</strong></td><td class="mono">' + esc(target) + '</td><td>' + (proxy ? '<span class="pill info">Proxy</span>' : '<span class="pill off">DNS seul</span>') + '</td><td class="soft">' + note + '</td><td class="end"><button class="btn sm ghost icon" data-a="copy" data-text="' + esc(name + '.' + s.settings.domain + ' CNAME ' + target) + '" aria-label="Copier l\'enregistrement ' + esc(name) + '">' + R.icon('copy') + '</button></td></tr>'; };
    return '<div class="banner" style="margin-bottom:13px">' + R.icon('shield') + 'Lecture seule : ces enregistrements sont créés et retirés par le site quand un projet reçoit ou perd son adresse.</div>' +
      '<div class="card flush"><div class="table-wrap"><table><thead><tr><th>Type</th><th>Nom</th><th>Cible</th><th>Mode</th><th>Pour</th><th class="end">Copier</th></tr></thead><tbody>' +
      list.map(function (p) { return line(p.sub, (TARGET[p.provider] || TARGET.vps)(p), p.provider !== 'vercel', '<a href="#/projets/' + p.id + '">' + esc(p.name) + '</a>'); }).join('') +
      line('*.apercu', 'apercus.royaume.workers.dev', true, 'Aperçus de branches') + '</tbody></table></div></div>';
  }
  function reservedTab() {
    var s = R.state, admin = R.can('admin');
    return '<div class="card"><div class="card-head"><h2>Noms réservés par le Royaume</h2></div><p style="max-width:70ch;margin-bottom:13px">Ces noms sont refusés à la création d\'un projet comme à la réservation, pour le site comme pour les agents. Ils protègent les adresses que le Royaume garde pour lui.</p>' +
      (s.settings.reserved.length ? '<div class="flex wrap" style="gap:8px;margin-bottom:21px">' + s.settings.reserved.map(function (n) { return '<span class="tag" style="font-size:13px;padding:5px 5px 5px 8px;gap:8px;color:var(--ink)">' + esc(n) + (admin ? '<button class="btn ghost icon sm" style="padding:2px" data-a="dom-res-del" data-name="' + esc(n) + '" aria-label="Retirer ' + esc(n) + '">' + R.icon('x') + '</button>' : '') + '</span>'; }).join('') + '</div>' : '<p class="soft" style="margin-bottom:21px">Aucun nom réservé pour le moment.</p>') +
      (admin ? '<form data-f="dom-res-add" class="flex" style="align-items:flex-end;max-width:460px"><div style="flex:1">' + ui.field({ label: 'Ajouter un nom', name: 'name', id: 'dom-res-name', mono: true, placeholder: 'ex. : boutique', required: true }) + '</div><button class="btn pri">' + R.icon('plus') + 'Ajouter</button></form>'
        : '<div class="banner">' + R.icon('shield') + 'Seul un Souverain peut modifier cette liste.</div>') + '</div>';
  }

  R.route('domaines', function () {
    var s = R.state, used = s.projects.filter(function (p) { return p.sub; });
    var stats = ui.stats([
      { title: 'Zone', value: esc(s.settings.domain), hint: '<span class="trunc" style="display:block" title="DNS chez Cloudflare">Cloudflare · synchro ' + R.ago(G.sync) + '</span>', mono: true },
      { title: 'Sous-domaines actifs', value: used.length, hint: 'sur ' + s.projects.length + ' projets' },
      { title: 'Réservations', value: s.holds.length, hint: s.holds.length ? 'en attente d\'un projet' : 'aucune en attente' },
      { title: 'Certificats', value: used.length, hint: 'tous valides' }
    ]);
    var tabs = [['sous', 'Sous-domaines'], ['dns', 'Enregistrements DNS'], ['res', 'Noms réservés']];
    var sub = G.tab === 'sous' ? subsTab() : null;
    var body = G.tab === 'dns' ? dnsTab() : G.tab === 'res' ? reservedTab() : sub.html;
    var count = G.tab === 'dns' ? (used.length + 1) + ' enregistrements' : G.tab === 'res' ? s.settings.reserved.length + ' noms' : sub.count;
    var toolbar = '<div class="toolbar">' + ui.seg(tabs, G.tab, 'dom-tab') +
      (G.tab === 'sous' ? '<input class="inp search" id="dom-q" data-i="dom-q" value="' + esc(G.q) + '" placeholder="Chercher une adresse, un projet, un membre…" aria-label="Chercher un sous-domaine" style="flex:1;min-width:240px;max-width:420px;background-color:var(--surface)">' : '') +
      '<span class="right soft">' + count + '</span></div>';
    return { title: 'Domaines', nav: 'domaines', html:
      ui.head('Domaines', 'Les adresses du Royaume. Chaque projet peut recevoir un sous-domaine de <span class="mono">' + esc(s.settings.domain) + '</span>.', '<button class="btn" data-a="dom-sync">' + R.icon('refresh') + 'Synchroniser</button><button class="btn pri" data-a="dom-reserve"' + (R.can('create') ? '' : ' disabled title="Réservé aux Bâtisseurs"') + '>' + R.icon('plus') + 'Réserver un sous-domaine</button>') + stats + toolbar + body };
  });
})();
