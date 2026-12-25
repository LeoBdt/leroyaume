/* Coquille : connexion, barre latérale, barre du haut, notifications, palette de commandes. Chargé en dernier. */
(function () {
  'use strict';
  var R = window.R, ui = R.ui, esc = R.esc;
  R.local = R.local || {};

  // ---------- Connexion
  function login() {
    return '<div class="login"><div class="login-art"><div class="tiles"></div>' + R.logo(true) + '</div><div class="login-form"><div>' +
      '<h1>Le Royaume</h1><p class="soft" style="font-size:16px;margin-bottom:21px">Les projets du serveur, leurs déploiements et leurs adresses, au même endroit.</p>' +
      '<button class="btn discord lg block" data-a="login">Continuer avec Discord</button>' +
      '<p class="hint" style="margin-top:13px">Réservé aux membres du serveur. Nous lisons ton pseudo et tes rôles, rien d\'autre.</p>' +
      '<div class="card" style="margin-top:34px"><div class="card-title">Tu viens brancher un agent ?</div><p class="small soft" style="margin-bottom:8px">Pas besoin de passer par le site : ajoute le serveur MCP, la connexion Discord s\'ouvre toute seule.</p>' + ui.code('claude mcp add royaume https://' + R.state.settings.domain + '/mcp') + '</div>' +
      '<p class="hint" style="margin-top:21px">Maquette : la connexion est simulée, aucune donnée ne quitte ton navigateur.</p></div></div></div>';
  }
  R.on('login', function (d, el) {
    el.disabled = true; el.textContent = 'Connexion à Discord…';
    setTimeout(function () { R.state.session = true; R.save(); R.toast('Bienvenue, ' + R.me().name); R.go('accueil'); R.render({ top: true }); }, 700);
    return false;
  });
  R.on('logout', function () { R.state.session = false; R.state.viewAs = ''; });

  // ---------- Barre latérale
  var NAV = [
    { id: 'accueil', label: 'Vue d\'ensemble', icon: 'grid' },
    { id: 'projets', label: 'Projets', icon: 'box', count: function (s) { return s.projects.length; } },
    { id: 'deploiements', label: 'Déploiements', icon: 'clock', live: true },
    { id: 'domaines', label: 'Domaines', icon: 'globe', count: function (s) { return s.projects.filter(function (p) { return p.sub; }).length + s.holds.length; } },
    { sep: 'Communauté' },
    { id: 'membres', label: 'Membres', icon: 'users', count: function (s) { return s.members.length; } },
    { id: 'agents', label: 'Agents', icon: 'bot', count: function (s) { return s.sessions.length; } },
    { sep: 'Administration' },
    { id: 'integrations', label: 'Intégrations', icon: 'plug' },
    { id: 'parametres', label: 'Paramètres', icon: 'gear' }
  ];
  /* Carte du bas : l'état de tes agents s'il y en a, sinon l'invitation à en brancher un. */
  function agentCard(s) {
    var mine = s.sessions.filter(function (x) { return x.by === s.me; }), names = mine.map(function (x) { return x.client; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var tiles = function (list, off) { return '<span class="side-clients' + (off ? ' off' : '') + '">' + list.map(function (c) { return '<span title="' + esc((R.CLIENTS[c] || { name: c }).name) + '">' + R.clientIcon(c) + '</span>'; }).join('') + '</span>'; };
    if (!mine.length) return '<a class="side-card" href="#/agents">' + tiles(['claude', 'cursor', 'codex', 'autre'], true) + '<strong>Brancher ton agent</strong><span class="soft">Il fera ici tout ce que tu peux faire, avec tes droits.</span><span class="go">Voir comment' + R.icon('chev') + '</span></a>';
    return '<a class="side-card" href="#/agents">' + tiles(names) + '<strong>' + mine.length + (mine.length > 1 ? ' agents branchés' : ' agent branché') + '</strong><span class="soft">' + (mine.length > 1 ? 'Ils agissent' : 'Il agit') + ' avec tes droits de ' + R.ROLES[R.role()] + '.</span><span class="go">Gérer' + R.icon('chev') + '</span></a>';
  }
  function side(v) {
    var s = R.state, running = s.deployments.some(function (d) { return d.status === 'run'; });
    return '<nav class="side ' + (R.local.sideOpen ? 'open' : '') + '" aria-label="Navigation principale"><a class="brand" href="#/accueil">' + R.logo() + esc(s.settings.name) + '</a>' +
      NAV.map(function (n) {
        if (n.sep) return '<div class="side-sep">' + n.sep + '</div>';
        return '<a class="nav ' + (v.nav === n.id ? 'on' : '') + '" href="#/' + n.id + '"' + (v.nav === n.id ? ' aria-current="page"' : '') + '>' + R.icon(n.icon) + n.label + (n.live && running ? '<span class="dot" title="Déploiement en cours"></span>' : n.count ? '<span class="count">' + n.count(s) + '</span>' : '') + '</a>';
      }).join('') +
      '<div class="side-foot">' + agentCard(s) + '<p class="hint" style="padding:13px 5px 0">Maquette · données fictives</p></div></nav>';
  }

  // ---------- Barre du haut
  function top(v) {
    var s = R.state, me = R.me(), unread = s.notifications.filter(function (n) { return !n.read; }).length;
    var crumbs = (v.crumbs || [[v.title]]).map(function (c, i, a) { return (c[1] && i < a.length - 1 ? '<a href="' + c[1] + '">' + esc(c[0]) + '</a>' : '<span class="trunc">' + esc(c[0]) + '</span>') + (i < a.length - 1 ? R.icon('chev') : ''); }).join('');
    var notifs = '<details class="menu"><summary class="btn ghost icon" aria-label="Notifications' + (unread ? ' (' + unread + ' non lues)' : '') + '" style="position:relative">' + R.icon('bell') + (unread ? '<span style="position:absolute;top:5px;right:5px;width:7px;height:7px;background:var(--gold)"></span>' : '') + '</summary><div class="pop wide">' +
      '<div class="between" style="padding:13px 13px;border-bottom:1px solid var(--line)"><strong>Notifications</strong>' + (unread ? '<button class="btn sm ghost" data-a="notif-all">Tout marquer comme lu</button>' : '') + '</div>' +
      (s.notifications.length ? '<div class="rows" style="max-height:340px;overflow:auto">' + s.notifications.slice(0, 12).map(function (n) { return '<div class="row click" style="padding:8px 13px" data-a="notif-open" data-id="' + n.id + '"><span style="width:7px;height:7px;flex:none;background:' + (n.read ? 'transparent' : 'var(--gold)') + '"></span><span class="t"><span>' + esc(n.text) + '</span><span class="small soft">' + R.ago(n.at) + '</span></span></div>'; }).join('') + '</div>' : ui.empty('bell', 'Rien à signaler', '')) + '</div></details>';
    var user = ui.menu([
      { head: '@' + me.handle + ' · ' + R.ROLES[me.role] },
      { label: 'Mon profil', icon: 'user', href: '#/profil' },
      { label: s.settings.theme === 'dark' ? 'Thème clair' : 'Thème sombre', icon: s.settings.theme === 'dark' ? 'sun' : 'moon', a: 'theme' },
      '-', { head: 'Voir le site comme' },
      { label: 'Souverain', icon: R.role() === 'souverain' ? 'check' : 'shield', a: 'view-as', data: { v: 'souverain' } },
      { label: 'Bâtisseur', icon: R.role() === 'batisseur' ? 'check' : 'shield', a: 'view-as', data: { v: 'batisseur' } },
      { label: 'Visiteur', icon: R.role() === 'visiteur' ? 'check' : 'shield', a: 'view-as', data: { v: 'visiteur' } },
      '-', { label: 'Se déconnecter', icon: 'logout', a: 'logout' }
    ], { cls: 'ghost', label: 'Mon compte', html: R.avatar(me.id) + '<span>' + esc(me.name) + '</span>' + R.icon('down') });
    return '<header class="top"><button class="btn ghost icon menu-toggle" data-a="side-toggle" aria-label="Ouvrir le menu">' + R.icon('menu') + '</button><div class="crumbs">' + crumbs + '</div><span class="right"></span>' +
      '<button class="searchbtn" data-a="palette">' + R.icon('search') + '<span>Chercher ou lancer…</span><kbd>Ctrl K</kbd></button>' +
      '<button class="btn ghost icon" data-a="theme" aria-label="Changer de thème">' + R.icon(s.settings.theme === 'dark' ? 'sun' : 'moon') + '</button>' + notifs + user + '</header>';
  }
  R.on('theme', function () { R.state.settings.theme = R.state.settings.theme === 'dark' ? 'light' : 'dark'; });
  R.on('side-toggle', function () { R.local.sideOpen = !R.local.sideOpen; });
  R.on('view-as', function (d) { R.state.viewAs = d.v === R.me().role ? '' : d.v; R.toast('Tu vois le site comme ' + R.ROLES[d.v]); });
  R.on('view-reset', function () { R.state.viewAs = ''; });
  R.on('notif-all', function () { R.state.notifications.forEach(function (n) { n.read = true; }); });
  R.on('notif-open', function (d) { var n = R.state.notifications.filter(function (x) { return String(x.id) === d.id; })[0]; if (n) { n.read = true; R.save(); if (n.link) R.go(n.link); } });

  // ---------- Rendu de la page
  function notFound() { return { title: 'Page introuvable', nav: '', html: ui.empty('search', 'Cette page n\'existe pas', 'Le lien est peut-être ancien, ou le projet a été supprimé.', '<a class="btn pri" href="#/projets">Retour aux projets</a>') }; }
  R.shell = function (o) {
    var app = document.getElementById('app'), s = R.state;
    document.documentElement.dataset.theme = s.settings.theme;
    if (!s.session) { app.innerHTML = login(); document.title = 'Connexion · ' + s.settings.name; return; }
    var v = R.resolve(R.path()) || notFound();
    var main = app.querySelector('.main'), scroll = main && !o.top ? main.scrollTop : 0;
    var ae = document.activeElement, fid = ae && ae.id && app.contains(ae) ? ae.id : null, sel = null;
    try { if (fid && ae.selectionStart != null) sel = [ae.selectionStart, ae.selectionEnd]; } catch (e) { /* champ sans sélection */ }
    if (o.top) R.local.sideOpen = false;
    var banner = s.viewAs ? '<div class="banner gold" style="margin-bottom:21px">' + R.icon('eye') + 'Tu vois le site comme un ' + R.ROLES[s.viewAs] + '. Les actions hors de ce rôle sont désactivées.<button class="btn sm" data-a="view-reset">Revenir à mon rôle</button></div>' : '';
    app.innerHTML = '<div class="app">' + side(v) + '<div class="main">' + top(v) + '<main class="page">' + banner + v.html + '</main></div></div>';
    document.title = v.title + ' · ' + s.settings.name;
    app.querySelector('.main').scrollTop = scroll;
    if (fid) { var el = document.getElementById(fid); if (el) { el.focus(); try { if (sel) el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* ignoré */ } } }
  };

  // ---------- Palette de commandes
  var pal = { items: [], i: 0 };
  function commands() {
    var s = R.state, c = [];
    if (R.can('create')) c.push({ l: 'Nouveau projet', k: 'action', icon: 'plus', f: function () { R.go('nouveau'); } });
    NAV.forEach(function (n) { if (!n.sep) c.push({ l: 'Aller à ' + n.label, k: 'page', icon: n.icon, f: function () { R.go(n.id); } }); });
    c.push({ l: 'Mon profil', k: 'page', icon: 'user', f: function () { R.go('profil'); } });
    s.projects.forEach(function (p) {
      c.push({ l: 'Ouvrir ' + p.name, k: 'projet', icon: 'box', f: function () { R.go('projets/' + p.id); } });
      if (R.can('edit', p)) c.push({ l: 'Déployer ' + p.name, k: 'action', icon: 'up', f: function () { R.actions.deploy(p.id); R.toast('Déploiement de ' + p.name + ' lancé', 'info'); R.go('projets/' + p.id); } });
      c.push({ l: 'Journaux de ' + p.name, k: 'projet', icon: 'term', f: function () { R.go('projets/' + p.id + '/journaux'); } });
    });
    s.members.forEach(function (m) { c.push({ l: 'Membre : ' + m.name, k: 'membre', icon: 'user', f: function () { R.go('membres/' + m.id); } }); });
    c.push({ l: 'Changer de thème', k: 'action', icon: 'moon', f: function () { R.handlers.theme(); } });
    c.push({ l: 'Se déconnecter', k: 'action', icon: 'logout', f: function () { R.handlers.logout(); } });
    return c;
  }
  function norm(x) { return x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function palList(q) {
    q = norm(q || '');
    pal.items = commands().filter(function (c) { return norm(c.l).indexOf(q) > -1; }).slice(0, 12); pal.i = Math.min(pal.i, Math.max(0, pal.items.length - 1));
    var box = document.getElementById('pal-list'); if (!box) return;
    box.innerHTML = pal.items.length ? pal.items.map(function (c, i) { return '<button type="button" class="mi ' + (i === pal.i ? 'sel' : '') + '" data-a="pal-run" data-n="' + i + '">' + R.icon(c.icon) + '<span>' + esc(c.l) + '</span><span class="tag right">' + c.k + '</span></button>'; }).join('') : '<p class="soft" style="padding:13px">Aucun résultat pour cette recherche.</p>';
    var sel = box.querySelector('.sel'); if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
  }
  R.on('palette', function () {
    pal.i = 0;
    document.getElementById('modal-root').innerHTML = '<div class="veil"><div class="pal" role="dialog" aria-modal="true" aria-label="Palette de commandes"><input id="pal-q" data-i="pal-q" placeholder="Chercher un projet, un membre, une action…" aria-label="Commande" autocomplete="off"><div class="list" id="pal-list"></div><div class="foot"><span><kbd>↑</kbd> <kbd>↓</kbd> naviguer</span><span><kbd>↵</kbd> lancer</span><span><kbd>Échap</kbd> fermer</span></div></div></div>';
    palList(''); document.getElementById('pal-q').focus();
    return false;
  });
  R.input('pal-q', function (v) { pal.i = 0; palList(v); });
  function palRun(i) { var c = pal.items[i]; if (!c) return; R.closeModal(); c.f(); R.save(); R.render(); }
  R.on('pal-run', function (d) { palRun(+d.n); return false; });
  document.addEventListener('keydown', function (e) {
    var open = !!document.getElementById('pal-q'), typing = /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''));
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (open) R.closeModal(); else if (R.state.session) R.handlers.palette(); return; }
    if (e.key === 'Escape') { R.closeModal(); document.querySelectorAll('details.menu[open]').forEach(function (m) { m.removeAttribute('open'); }); return; }
    if (e.key === '/' && !typing && R.state.session) { e.preventDefault(); R.handlers.palette(); return; }
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pal.i = (pal.i + (e.key === 'ArrowDown' ? 1 : -1) + pal.items.length) % Math.max(1, pal.items.length); palList(document.getElementById('pal-q').value); }
    else if (e.key === 'Enter') { e.preventDefault(); palRun(pal.i); }
  });

  // ---------- Auto-vérification : index.html?selftest — parcourt chaque écran et contrôle que tout est branché
  function selftest() {
    R.state = R.seed(); R.state.session = true;
    var s = R.state, paths = ['accueil', 'projets', 'nouveau', 'deploiements', 'domaines', 'membres', 'agents', 'integrations', 'parametres', 'profil'], out = { pages: 0, actions: 0, liens: 0, problemes: [] };
    s.projects.forEach(function (p) { ['', '/deploiements', '/journaux', '/variables', '/domaines', '/reglages'].forEach(function (t) { paths.push('projets/' + p.id + t); }); });
    s.deployments.forEach(function (d) { paths.push('deploiements/' + d.n); });
    s.members.forEach(function (m) { paths.push('membres/' + m.id); });
    var box = document.createElement('div');
    ['souverain', 'batisseur', 'visiteur'].forEach(function (role) {
      s.viewAs = role === 'souverain' ? '' : role;
      paths.forEach(function (p) {
        var v; try { v = R.resolve(p); } catch (e) { out.problemes.push(role + ' ' + p + ' : ' + e.message); return; }
        if (!v) { out.problemes.push(p + ' : aucune page'); return; }
        out.pages++; box.innerHTML = side(v) + top(v) + v.html;
        if (/undefined|NaN|\[object Object\]/.test(box.textContent)) out.problemes.push(role + ' ' + p + ' : texte suspect « ' + (box.textContent.match(/.{0,30}(undefined|NaN|\[object Object\]).{0,20}/) || [''])[0] + ' »');
        box.querySelectorAll('[data-a]').forEach(function (el) { out.actions++; if (!R.handlers[el.dataset.a]) out.problemes.push(p + ' : action sans effet « ' + el.dataset.a + ' »'); });
        box.querySelectorAll('form[data-f]').forEach(function (el) { if (!R.forms[el.dataset.f]) out.problemes.push(p + ' : formulaire sans effet « ' + el.dataset.f + ' »'); });
        box.querySelectorAll('[data-i]').forEach(function (el) { if (!R.inputs[el.dataset.i]) out.problemes.push(p + ' : champ sans effet « ' + el.dataset.i + ' »'); });
        box.querySelectorAll('a[href^="#/"], [data-href]').forEach(function (el) { out.liens++; var h = (el.getAttribute('href') || el.dataset.href).replace(/^#\//, ''); if (!R.resolve(h)) out.problemes.push(p + ' : lien mort ' + h); });
        box.querySelectorAll('button:not([data-a]):not([type=submit])').forEach(function (el) { if (!el.closest('form[data-f]')) out.problemes.push(p + ' : bouton sans action « ' + el.textContent.trim().slice(0, 30) + ' »'); });
      });
    });
    out.problemes = out.problemes.filter(function (x, i, a) { return a.indexOf(x) === i; }).concat(R.errors);
    document.body.innerHTML = '<pre id="selftest">' + esc(JSON.stringify(out, null, 1)) + '</pre>';
  }

  /* index.html?crawl — clique réellement chaque bouton de chaque écran (état remis à neuf à chaque fois),
     puis remplit et valide la fenêtre qui s'ouvre. Relève toute erreur d'exécution. */
  function crawl() {
    var paths = ['accueil', 'projets', 'nouveau', 'deploiements', 'deploiements/204', 'deploiements/209', 'domaines', 'membres', 'membres/tom', 'membres/leo', 'agents', 'integrations', 'parametres', 'profil'];
    ['gazette', 'tournois', 'heraut', 'forge'].forEach(function (p) { ['', '/deploiements', '/journaux', '/variables', '/domaines', '/reglages'].forEach(function (t) { paths.push('projets/' + p + t); }); });
    var out = { clics: 0, fenetres: 0, formulaires: 0, vus: {}, problemes: [] }, realSave = R.save;
    R.save = function () {}; R.toast = function () {};
    var cur = 'projets'; R.path = function () { return cur; }; R.go = function (to) { cur = to; R.render({ top: true }); }; /* l'API d'historique est bridée par le navigateur en rafale */
    function open(p) { R.state = R.seed(); R.state.session = true; R.closeModal(); cur = p; R.render({ top: true }); }
    function guard(label, fn) { var n = R.errors.length; try { fn(); } catch (e) { out.problemes.push(label + ' : ' + e.message); } if (R.errors.length > n) out.problemes.push(label + ' : ' + R.errors.slice(n).join(' | ')); }
    paths.forEach(function (p) {
      open(p);
      var count = document.querySelectorAll('#app [data-a]').length;
      for (var i = 0; i < count; i++) {
        open(p);
        var el = document.querySelectorAll('#app [data-a]')[i]; if (!el || el.disabled) continue;
        var label = p + ' › ' + el.dataset.a + ' « ' + el.textContent.trim().slice(0, 24) + ' »';
        if (el.dataset.a === 'logout' || el.dataset.a === 'login') continue;
        out.clics++; guard(label, function () { el.click(); });
        var modal = document.querySelector('#modal-root .veil');
        if (!modal) continue;
        out.fenetres++; var mk = (modal.querySelector('h2') || {}).textContent || 'palette'; out.vus['[' + mk.slice(0, 22) + ']'] = 1;
        var form = document.querySelector('#modal-root form[data-f]');
        if (form) guard(label + ' › formulaire ' + form.dataset.f, function () {
          form.querySelectorAll('input:not([type=checkbox]):not([type=hidden]), textarea').forEach(function (inp) { if (!inp.value) inp.value = /url|adresse/i.test(inp.name) ? 'https://exemple.invalid' : 'essai-' + i; inp.dispatchEvent(new Event('input', { bubbles: true })); });
          out.formulaires++; out.vus[form.dataset.f] = (out.vus[form.dataset.f] || 0) + 1; form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        open(p); el = document.querySelectorAll('#app [data-a]')[i]; if (!el) continue; el.click(); modal = document.querySelector('#modal-root .veil'); if (!modal) continue;
        guard(label + ' › boutons de la fenêtre', function () {
          var inner = modal.querySelectorAll('[data-a]').length;
          for (var j = 0; j < inner; j++) { var b = document.querySelectorAll('#modal-root [data-a]')[j]; if (b && !b.disabled && b.dataset.a !== 'modal-close') { out.clics++; b.click(); } if (!document.querySelector('#modal-root .veil')) break; }
        });
      }
      // Formulaires de la page elle-même
      open(p);
      document.querySelectorAll('#app form[data-f]').forEach(function (f, k) { guard(p + ' › formulaire de page ' + f.dataset.f, function () { out.formulaires++; f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); });
      open(p);
      document.querySelectorAll('#app [data-i]').forEach(function (inp) { guard(p + ' › saisie ' + inp.dataset.i, function () { var x = document.getElementById(inp.id) || inp; x.value = inp.tagName === 'SELECT' ? x.value : 'ga'; x.dispatchEvent(new Event('input', { bubbles: true })); }); });
    });
    R.save = realSave;
    out.problemes = out.problemes.filter(function (x, i, a) { return a.indexOf(x) === i; });
    document.body.innerHTML = '<pre id="selftest">' + esc(JSON.stringify(out, null, 1)) + '</pre>';
  }
  /* index.html?lint — mesure la mise en page réelle de chaque écran : bords alignés dans chaque rangée,
     grilles hors gabarit, texte trop petit, espacements hors suite de Fibonacci, débordement horizontal. À lancer à plusieurs largeurs de fenêtre. */
  var FIB = { 1: 1, 2: 1, 3: 1, 5: 1, 8: 1, 13: 1, 21: 1, 34: 1, 55: 1, 89: 1 };
  function lint() {
    var s0 = R.seed(), paths = ['accueil', 'projets', 'nouveau', 'deploiements', 'deploiements/204', 'deploiements/209', 'domaines', 'membres', 'membres/tom', 'membres/leo', 'membres/noe', 'agents', 'integrations', 'parametres', 'profil'];
    s0.projects.map(function (x) { return x.id; }).forEach(function (p) { ['', '/deploiements', '/journaux', '/variables', '/domaines', '/reglages'].forEach(function (t) { paths.push('projets/' + p + t); }); });
    var out = { largeur: window.innerWidth, pages: 0, problemes: [] }, cur = 'accueil';
    R.path = function () { return cur; }; R.save = function () {};
    function name(el) { var h = el.querySelector('h1, h2, .card-title, strong'); return (el.className || el.tagName) + (h ? ' « ' + h.textContent.trim().slice(0, 24) + ' »' : ''); }
    paths.forEach(function (p) {
      R.state = R.seed(); R.state.session = true; cur = p; R.render({ top: true }); out.pages++;
      var page = document.querySelector('.page'), bad = function (m) { out.problemes.push(p + ' : ' + m); };
      page.querySelectorAll('.cols:not(.withnav), .stats, .pair').forEach(function (row) { /* .withnav : menu sans carte, volontairement plus court */
        var rows = {}; [].forEach.call(row.children, function (c) { var r = c.getBoundingClientRect(); if (!r.height) return; var k = Math.round(r.top); (rows[k] = rows[k] || []).push({ el: c, r: r }); });
        Object.keys(rows).forEach(function (k) { var g = rows[k], b = g[0].r.bottom; g.forEach(function (x) { if (Math.abs(x.r.bottom - b) > 1.5) bad('bas désalignés dans ' + row.className + ' — ' + name(g[0].el) + ' / ' + name(x.el) + ' (' + Math.round(x.r.bottom - b) + ' px)'); }); });
      });
      page.querySelectorAll('.col').forEach(function (c) { var l = c.lastElementChild; if (l && Math.abs(l.getBoundingClientRect().bottom - c.getBoundingClientRect().bottom) > 1.5) bad('colonne non remplie — ' + name(l)); });
      if (page.querySelector('.grid, .c2, .c3, .c4, .c5, .c6, .c7, .c8, .c9, .c12')) bad('grille hors gabarit (.grid / .cN)');
      page.querySelectorAll('[style*="grid-template-columns"]').forEach(function (e) { bad('grille en style en ligne — ' + name(e)); });
      var small = {}; page.querySelectorAll('*').forEach(function (e) { if (!e.children.length && e.textContent.trim() && !e.closest('kbd, .av, svg')) { var f = parseFloat(getComputedStyle(e).fontSize); if (f < 12) small[e.textContent.trim().slice(0, 20)] = f; } });
      Object.keys(small).slice(0, 3).forEach(function (k) { bad('texte de ' + small[k] + ' px « ' + k + ' »'); });
      var off = {}; page.querySelectorAll('*').forEach(function (e) {
        if (e.closest('svg, option')) return; var cs = getComputedStyle(e);
        ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap'].forEach(function (k) { var v = parseFloat(cs[k]); if (v && !FIB[v]) off[k + ' ' + v + ' px — ' + name(e)] = 1; });
        ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'].forEach(function (k) { var v = Math.abs(parseFloat(e.style[k])); if (v && /px$/.test(e.style[k]) && !FIB[v]) off[k + ' ' + v + ' px en ligne — ' + name(e)] = 1; });
      });
      Object.keys(off).slice(0, 5).forEach(function (k) { bad('espacement hors suite de Fibonacci : ' + k); });
      if (document.documentElement.scrollWidth > window.innerWidth + 1) bad('débordement horizontal de la page');
      page.querySelectorAll('.card').forEach(function (c) { if (!c.closest('.table-wrap') && c.scrollWidth > c.clientWidth + 2) bad('contenu qui dépasse de la carte — ' + name(c)); });
    });
    out.problemes = out.problemes.filter(function (x, i, a) { return a.indexOf(x) === i; }).concat(R.errors);
    document.body.innerHTML = '<pre id="selftest">' + esc(JSON.stringify(out, null, 1)) + '</pre>';
  }
  if (/lint/.test(location.search)) { R.load(); lint(); return; }
  if (/crawl/.test(location.search)) { R.load(); crawl(); return; }

  /* index.html?demo ouvre directement la session (pratique pour les captures d'écran). */
  if (/demo/.test(location.search)) { R.load(); R.state.session = true; if (/theme=dark/.test(location.search)) R.state.settings.theme = 'dark'; R.save(); }
  if (/selftest/.test(location.search)) selftest(); else R.start();
})();
