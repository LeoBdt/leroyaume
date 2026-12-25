/* Moteur de la maquette : état, navigation, événements, composants, simulation des déploiements.
   Tout est exposé sur window.R. Les écrans (autres fichiers) appellent R.route / R.on / R.form. */
(function () {
  'use strict';
  var R = window.R = { routes: [], handlers: {}, forms: {}, inputs: {}, errors: [] };
  var KEY = 'royaume-maquette-v6';
  window.addEventListener('error', function (e) { R.errors.push(String(e.message)); });

  // ---------- Petits outils
  R.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  R.ago = function (ts) {
    var s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return "à l'instant";
    if (s < 3600) return 'il y a ' + Math.floor(s / 60) + ' min';
    if (s < 86400) return 'il y a ' + Math.floor(s / 3600) + ' h';
    if (s < 172800) return 'hier';
    return 'il y a ' + Math.floor(s / 86400) + ' j';
  };
  R.clock = function (ts) { return new Date(ts).toLocaleTimeString('fr-FR'); };
  R.date = function (ts) { return new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); };
  R.dur = function (s) { if (s == null) return '…'; s = Math.round(s); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + ('0' + (s % 60)).slice(-2); };
  R.hex = function () { return Math.floor(Math.random() * 0xfffffff).toString(16).padStart(7, '0').slice(0, 7); };
  R.subOk = function (s) { return /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(s); };

  // ---------- État (gardé dans le navigateur)
  R.load = function () {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* stockage indisponible */ }
    R.state = saved || R.seed();
  };
  R.save = function () { try { localStorage.setItem(KEY, JSON.stringify(R.state)); } catch (e) { /* ignoré */ } };
  R.reset = function () { R.state = R.seed(); R.state.session = true; R.save(); };

  // ---------- Accès aux données
  R.ROLES = { souverain: 'Souverain', batisseur: 'Bâtisseur', visiteur: 'Visiteur' };
  R.PROVIDERS = {
    cloudflare: { name: 'Cloudflare', color: '#f48120', kind: 'Sites et fonctions', always: false },
    railway: { name: 'Railway', color: '#9b6cf0', kind: 'Conteneurs, bots, bases', always: true },
    vercel: { name: 'Vercel', color: '#8a8f99', kind: 'Sites React et Next', always: false },
    fly: { name: 'Fly.io', color: '#5b4bd6', kind: 'Conteneurs par image', always: true },
    vps: { name: 'Serveur du Royaume', color: '#4a90e2', kind: 'Un VPS à nous', always: true }
  };
  R.STATUS = { ok: 'En ligne', run: 'Déploiement…', bad: 'En échec', off: 'Arrêté', queued: 'En attente', cancel: 'Annulé' };
  R.DEP_STATUS = { ok: 'Réussi', run: 'En cours', bad: 'Échoué', queued: 'En attente', cancel: 'Annulé' };
  R.project = function (id) { return R.state.projects.filter(function (p) { return p.id === id; })[0]; };
  R.member = function (id) { return R.state.members.filter(function (m) { return m.id === id; })[0] || { id: id, name: id, role: 'visiteur' }; };
  R.me = function () { return R.member(R.state.me); };
  R.role = function () { return R.state.viewAs || R.me().role; };
  R.deploys = function (pid) { return R.state.deployments.filter(function (d) { return !pid || d.project === pid; }).sort(function (a, b) { return b.n - a.n; }); };
  R.deploy = function (n) { return R.state.deployments.filter(function (d) { return d.n === +n; })[0]; };
  R.fqdn = function (p) { return p && p.sub ? p.sub + '.' + R.state.settings.domain : ''; };
  R.who = function (x) { var n = R.member(x.by).name; return x.agent ? 'agent de ' + n : n; };
  R.integration = function (id) { return R.state.integrations.filter(function (i) { return i.id === id; })[0]; };
  /* Droits : 'read' (tous), 'create' (bâtisseur et plus), 'edit' (propriétaire ou souverain), 'admin' (souverain). */
  R.can = function (perm, p) {
    var r = R.role();
    if (perm === 'read') return true;
    if (r === 'souverain') return true;
    if (perm === 'create') return r === 'batisseur';
    if (perm === 'edit') return r === 'batisseur' && !!p && p.owner === R.state.me;
    return false;
  };
  R.subTaken = function (sub, exceptProject) {
    var s = R.state;
    if (s.settings.reserved.indexOf(sub) > -1) return 'réservé par le Royaume';
    var p = s.projects.filter(function (x) { return x.sub === sub && x.id !== exceptProject; })[0];
    if (p) return 'utilisé par ' + p.name;
    var h = s.holds.filter(function (x) { return x.sub === sub; })[0];
    if (h) return 'réservé par ' + R.member(h.by).name;
    return '';
  };
  R.notify = function (text, link) { R.state.notifications.unshift({ id: Date.now() + Math.random(), text: text, link: link || '', at: Date.now(), read: false }); };
  R.audit = function (tool, target, ok, by, agent) { R.state.audit.unshift({ at: Date.now(), by: by || R.state.me, agent: !!agent, tool: tool, target: target || '', ok: ok !== false }); };

  // ---------- Icônes (traits carrés, pour rappeler le pixel)
  var IC = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5 21 21"/>', bell: '<path d="M6 17v-6a6 6 0 0 1 12 0v6l2 1H4zM10 21h4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', chev: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    ext: '<path d="M14 5h5v5M19 5l-8 8M11 7H5v12h12v-6"/>', copy: '<path d="M9 9h11v11H9zM5 15V4h11"/>',
    more: '<path d="M5 11h2v2H5zM11 11h2v2h-2zM17 11h2v2h-2z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    moon: '<path d="M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z"/>', check: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    box: '<path d="m4 8 8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 .6 3 2.500 3 5"/>',
    bot: '<path d="M5 8h14v11H5zM12 4v4M9 12v2M15 12v2"/>', plug: '<path d="M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4"/>',
    gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.500"/><circle cx="8" cy="17" r="2.500"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="m7 5 12 7-12 7z"/>',
    refresh: '<path d="M20 5v5h-5M4 19v-5h5M19 10a8 8 0 0 0-14-3M5 14a8 8 0 0 0 14 3"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    shield: '<path d="m12 3 8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>', term: '<path d="M4 5h16v14H4zM8 10l3 2-3 2M13 15h4"/>',
    back: '<path d="M11 6 5 12l6 6M5 12h14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>', git: '<circle cx="6" cy="6" r="2.500"/><circle cx="6" cy="18" r="2.500"/><circle cx="18" cy="9" r="2.500"/><path d="M6 8.500v7M18 11.500c0 3-6 2-12 4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>', grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>', list: '<path d="M4 6h16M4 12h16M4 18h16"/>'
  };
  R.icon = function (n, cls) { return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (IC[n] || '') + '</svg>'; };

  // ---------- Logo (pixel art du serveur)
  var PAL = { D: '#4a2c06', L: '#ffde87', G: '#f2b632', g: '#b87d19', P: '#ffc0d0', R: '#ff2e57', r: '#b30f33', W: '#d6ecff', B: '#2e9bff', b: '#0d5cc4' };
  var CROWN = ['.DD...DD...DD.', 'DLGD.DLGD.DLGD', 'DLGD.DLGD.DLGD', 'DLGGDDLGDDLGGD', 'DLGGGGGGGGGGGD', 'DGGGGGGGGGGGGD', 'DgDDggDDggDDgD', 'DgPRggWBggPRgD', 'DgRrggBbggRrgD', 'DggggggggggggD', '.DDDDDDDDDDDD.'];
  R.logo = function (bare) {
    var s = '<svg viewBox="' + (bare ? '3 4 14 11' : '0 0 20 20') + '" shape-rendering="crispEdges" role="img" aria-label="Logo du Royaume">' + (bare ? '' : '<rect width="20" height="20" fill="#4a90e2"/>');
    CROWN.forEach(function (r, y) { for (var x = 0; x < r.length; x++) if (r[x] !== '.') s += '<rect x="' + (x + 3) + '" y="' + (y + 4) + '" width="1.03" height="1.03" fill="' + PAL[r[x]] + '"/>'; });
    return s + '</svg>';
  };

  // ---------- Composants (renvoient du HTML)
  var ui = R.ui = {};
  R.pill = function (st, labels) { return '<span class="pill ' + st + '">' + ((labels || R.STATUS)[st] || st) + '</span>'; };
  R.tag = function (t) { return '<span class="tag">' + R.esc(t) + '</span>'; };
  R.provider = function (id) { var p = R.PROVIDERS[id] || { name: id, color: '#999' }; return '<span class="tag"><i style="background:' + p.color + '"></i>' + p.name + '</span>'; };
  R.avatar = function (id, size) { var m = R.member(id); return '<span class="av ' + (size || '') + '" title="' + R.esc(m.name) + '">' + R.esc(m.name.slice(0, 1)) + '</span>'; };
  R.projIcon = function (p, size) { return '<span class="ico ' + (size || '') + '">' + R.esc(p.name.slice(0, 2)) + '</span>'; };
  ui.head = function (title, sub, acts) { return '<div class="head"><div><h1>' + title + '</h1>' + (sub ? '<p class="sub">' + sub + '</p>' : '') + '</div>' + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</div>'; };
  /* Chiffres : ui.stats([{ title, value, hint, href?, action?, mono? }]) — toujours juste après l'en-tête. */
  ui.stat = function (o) {
    var tag = o.href ? 'a' : o.action ? 'button' : 'div';
    return '<' + tag + ' class="card stat"' + (o.href ? ' href="' + o.href + '"' : '') + (o.action ? ' type="button" data-a="' + o.action + '"' : '') + '><div class="card-title">' + o.title + '</div><div class="v ' + (o.mono ? 'mono' : '') + '">' + o.value + '</div><p class="h">' + (o.hint || '&nbsp;') + '</p></' + tag + '>';
  };
  ui.stats = function (list) { return '<div class="stats">' + list.map(ui.stat).join('') + '</div>'; };
  ui.tabs = function (items, cur) { return '<div class="tabs" role="tablist">' + items.map(function (t) { return '<a class="tab ' + (t.id === cur ? 'on' : '') + '" role="tab" aria-selected="' + (t.id === cur) + '" href="' + t.href + '">' + t.label + (t.count != null ? '<span class="count">' + t.count + '</span>' : '') + '</a>'; }).join('') + '</div>'; };
  /* seg : sélecteur segmenté. items = [[valeur, libellé]], action = nom R.on, reçoit dataset.v */
  ui.seg = function (items, cur, action, extra) { return '<div class="seg">' + items.map(function (i) { return '<button type="button" class="' + (i[0] === cur ? 'on' : '') + '" data-a="' + action + '" data-v="' + i[0] + '"' + (extra || '') + '>' + i[1] + '</button>'; }).join('') + '</div>'; };
  ui.empty = function (icon, title, text, action) { return '<div class="empty">' + R.icon(icon) + '<strong>' + title + '</strong>' + (text || '') + (action ? '<div>' + action + '</div>' : '') + '</div>'; };
  ui.field = function (o) {
    var id = o.id || 'f-' + o.name, attrs = ' id="' + id + '" name="' + o.name + '" value="' + R.esc(o.value || '') + '"' + (o.placeholder ? ' placeholder="' + R.esc(o.placeholder) + '"' : '') + (o.required ? ' required' : '') + (o.input ? ' data-i="' + o.input + '"' : '') + (o.disabled ? ' disabled' : '') + ' autocomplete="off"';
    var inp = o.suffix ? '<div class="addon"><input' + attrs + '><span>' + o.suffix + '</span></div>' : '<input class="inp ' + (o.mono ? 'mono' : '') + '" type="' + (o.type || 'text') + '"' + attrs + '>';
    return '<div class="field"><label for="' + id + '">' + o.label + '</label>' + inp + (o.hint ? '<p class="hint" id="' + id + '-hint">' + o.hint + '</p>' : '') + '</div>';
  };
  ui.select = function (o) { var id = 'f-' + o.name; return '<div class="field"><label for="' + id + '">' + o.label + '</label><select class="inp" id="' + id + '" name="' + o.name + '"' + (o.input ? ' data-i="' + o.input + '"' : '') + (o.disabled ? ' disabled' : '') + '>' + o.options.map(function (x) { return '<option value="' + R.esc(x[0]) + '"' + (x[0] === o.value ? ' selected' : '') + '>' + R.esc(x[1]) + '</option>'; }).join('') + '</select>' + (o.hint ? '<p class="hint">' + o.hint + '</p>' : '') + '</div>'; };
  ui.sw = function (o) { return '<label class="switch"><input type="checkbox" name="' + o.name + '"' + (o.checked ? ' checked' : '') + (o.action ? ' data-a="' + o.action + '"' : '') + (o.disabled ? ' disabled' : '') + '><i></i><span><strong>' + o.label + '</strong>' + (o.hint ? '<small>' + o.hint + '</small>' : '') + '</span></label>'; };
  ui.code = function (text) { return '<div class="code"><span>' + R.esc(text) + '</span><button type="button" class="btn sm" data-a="copy" data-text="' + R.esc(text) + '">' + R.icon('copy') + 'Copier</button></div>'; };
  ui.menu = function (items, o) {
    o = o || {};
    return '<details class="menu"><summary class="btn ' + (o.cls || 'icon') + '" aria-label="' + (o.label || 'Plus d\'actions') + '">' + (o.html || R.icon('more')) + '</summary><div class="pop ' + (o.pop || '') + '">' + items.map(function (i) {
      if (i === '-') return '<div class="msep"></div>';
      if (i.head) return '<div class="mlabel">' + i.head + '</div>';
      var inner = (i.icon ? R.icon(i.icon) : '') + '<span>' + i.label + '</span>';
      if (i.href) return '<a class="mi" href="' + i.href + '"' + (i.ext ? ' target="_blank" rel="noopener"' : '') + '>' + inner + '</a>';
      var d = ''; Object.keys(i.data || {}).forEach(function (k) { d += ' data-' + k + '="' + R.esc(i.data[k]) + '"'; });
      return '<button type="button" class="mi ' + (i.danger ? 'danger' : '') + '" data-a="' + i.a + '"' + d + (i.disabled ? ' disabled style="opacity:.45"' : '') + '>' + inner + '</button>';
    }).join('') + '</div></details>';
  };
  ui.log = function (lines) { return '<pre class="log">' + (lines.length ? lines.map(function (l) { return '<span class="d">' + R.clock(l.t) + '</span>  <span class="' + (l.l || '') + '">' + R.esc(l.m) + '</span>'; }).join('\n') : '<span class="d">Aucune ligne pour le moment.</span>') + '</pre>'; };
  /* Étapes dépliables : chaque étape porte ses propres lignes de journal. Ouvertes d'office : l'étape en échec et l'étape en cours. */
  var STEP_IC = { ok: '<path d="m7 12.5 3.5 3.5L17 8.5"/>', bad: '<path d="M8 8l8 8M16 8l-8 8"/>', skip: '<path d="M8 12h8"/>' };
  R.stepIcon = function (st) { return '<i title="' + ({ ok: 'Réussie', bad: 'En échec', run: 'En cours', todo: 'À venir', skip: 'Non exécutée' })[st] + '">' + (STEP_IC[st] ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + STEP_IC[st] + '</svg>' : '') + '</i>'; };
  R.stepOpen = {};
  document.addEventListener('toggle', function (e) { var k = e.target.getAttribute && e.target.getAttribute('data-step'); if (k) R.stepOpen[k] = e.target.open; }, true);
  ui.steps = function (d, o) {
    o = o || {};
    return '<div class="steps">' + d.steps.map(function (s, i) {
      var lines = d.log.filter(function (l) { return (l.s || 0) === i; }), k = d.n + '-' + i;
      var time = '<time>' + (s.s === 'ok' || s.s === 'bad' ? R.dur(s.d) : s.s === 'run' ? '…' : '') + '</time>';
      if (!lines.length) return '<div class="step ' + s.s + '"><span class="chev"></span>' + R.stepIcon(s.s) + s.l + time + '</div>';
      var open = k in R.stepOpen ? R.stepOpen[k] : (o.all || s.s === 'bad' || s.s === 'run');
      return '<details class="step-d ' + s.s + '" data-step="' + k + '"' + (open ? ' open' : '') + '><summary class="step ' + s.s + '"><span class="chev">›</span>' + R.stepIcon(s.s) + s.l + time + '</summary><div class="step-lines">' +
        lines.map(function (l) { return '<div class="' + (l.l || '') + '"><span class="d">' + R.clock(l.t) + '</span>' + R.esc(l.m) + '</div>'; }).join('') + '</div></details>';
    }).join('') + '</div>';
  };
  ui.depTable = function (list, o) {
    o = o || {};
    if (!list.length) return ui.empty('clock', 'Aucun déploiement', 'Les déploiements apparaîtront ici dès le premier push.');
    return '<div class="table-wrap"><table><thead><tr><th>N°</th>' + (o.project ? '<th>Projet</th>' : '') + '<th>Changement</th><th>Par</th><th>Quand</th><th>Durée</th><th class="end">État</th></tr></thead><tbody>' + list.map(function (d) {
      var p = R.project(d.project);
      return '<tr class="click" data-href="#/deploiements/' + d.n + '"><td class="mono">#' + d.n + '</td>' + (o.project ? '<td><strong>' + R.esc(p ? p.name : d.project) + '</strong></td>' : '') + '<td><div class="trunc" style="max-width:340px">' + (d.kind === 'rollback' ? R.tag('retour') + ' ' : '') + R.esc(d.msg) + '</div><span class="mono soft">' + d.commit + '</span></td><td class="nowrap">' + R.esc(R.who(d)) + '</td><td class="soft nowrap">' + R.ago(d.at) + '</td><td class="soft nowrap">' + R.dur(d.dur) + '</td><td class="end">' + R.pill(d.status, R.DEP_STATUS) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  };

  // ---------- Navigation (par ancre : #/projets/gazette/journaux)
  R.route = function (pattern, fn) { R.routes.push({ parts: pattern.split('/'), fn: fn, pattern: pattern }); };
  R.path = function () { return (location.hash.replace(/^#\/?/, '') || 'accueil').split('?')[0]; };
  R.resolve = function (path) {
    var segs = path.split('/').filter(Boolean).map(decodeURIComponent);
    for (var i = 0; i < R.routes.length; i++) {
      var r = R.routes[i], params = {}, ok = segs.length <= r.parts.length;
      for (var j = 0; ok && j < r.parts.length; j++) {
        var part = r.parts[j], opt = part.slice(-1) === '?', name = part.replace(/^:|\?$/g, '');
        if (part[0] === ':') { if (segs[j] == null) { if (!opt) ok = false; } else params[name] = segs[j]; }
        else if (part !== segs[j]) ok = false;
      }
      if (ok) { var v = r.fn(params); if (v) return v; }
    }
    return null;
  };
  R.go = function (path) { if ('#/' + path === location.hash) R.render({ top: true }); else location.hash = '#/' + path; };
  R.render = function (o) {
    o = o || {};
    if (o.soft) {
      var ae = document.activeElement;
      if (document.querySelector('#modal-root .veil') || document.querySelector('details.menu[open]') || (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) return;
    }
    if (R.shell) R.shell(o);
  };

  // ---------- Événements : data-a (clic), data-f (formulaire), data-i (saisie), data-href (ligne cliquable)
  R.on = function (name, fn) { R.handlers[name] = fn; };
  R.form = function (name, fn) { R.forms[name] = fn; };
  R.input = function (name, fn) { R.inputs[name] = fn; };
  document.addEventListener('click', function (e) {
    var t = e.target;
    document.querySelectorAll('details.menu[open]').forEach(function (m) { if (!m.contains(t) || t.closest('.mi')) m.removeAttribute('open'); });
    if (t.classList && t.classList.contains('veil')) { R.closeModal(); return; }
    var el = t.closest('[data-a]');
    if (el) {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      var fn = R.handlers[el.dataset.a];
      if (!fn) { R.toast('Action inconnue : ' + el.dataset.a, 'bad'); return; }
      if (el.tagName !== 'INPUT') e.preventDefault();
      var res = fn(el.dataset, el, e);
      if (el.hasAttribute('data-close')) R.closeModal();
      if (res !== false) { R.save(); R.render(); }
      return;
    }
    var row = t.closest('[data-href]');
    if (row && !t.closest('a, button, summary, input, label')) location.hash = row.dataset.href;
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest('form[data-f]'); if (!f) return;
    e.preventDefault();
    var fn = R.forms[f.dataset.f]; if (!fn) { R.toast('Formulaire inconnu : ' + f.dataset.f, 'bad'); return; }
    var data = {}; new FormData(f).forEach(function (v, k) { data[k] = typeof v === 'string' ? v.trim() : v; });
    f.querySelectorAll('input[type=checkbox]').forEach(function (c) { if (c.name) data[c.name] = c.checked; });
    var res = fn(data, f);
    if (res === false) return;
    if (f.closest('#modal-root')) R.closeModal();
    R.save(); R.render();
  });
  document.addEventListener('input', function (e) {
    var el = e.target.closest('[data-i]'); if (!el) return;
    var fn = R.inputs[el.dataset.i]; if (fn && fn(el.value, el, e) === true) { R.save(); R.render(); }
  });
  window.addEventListener('hashchange', function () { R.closeModal(); R.render({ top: true }); });

  // ---------- Fenêtres, confirmations, messages
  R.modal = function (o) {
    document.getElementById('modal-root').innerHTML = '<div class="veil"><div class="modal ' + (o.wide ? 'wide' : '') + '" role="dialog" aria-modal="true" aria-label="' + R.esc(String(o.title).replace(/<[^>]*>/g, '')) + '"><div class="modal-head"><h2>' + o.title + '</h2><button type="button" class="btn ghost icon" data-a="modal-close" aria-label="Fermer">' + R.icon('x') + '</button></div><div class="modal-body">' + o.html + '</div></div></div>';
    var first = document.querySelector('#modal-root input:not([type=hidden]), #modal-root select, #modal-root textarea, #modal-root .modal-body button');
    if (first) first.focus();
  };
  R.closeModal = function () { document.getElementById('modal-root').innerHTML = ''; };
  R.on('modal-close', function () { R.closeModal(); return false; });
  /* confirm : { title, text, ok, danger, require (texte à retaper), then } */
  R.confirm = function (o) {
    R._confirm = o;
    R.modal({ title: o.title, html: '<form data-f="confirm-ok"><p class="soft">' + o.text + '</p>' + (o.require ? '<div style="margin-top:13px">' + ui.field({ label: 'Tape « ' + R.esc(o.require) + ' » pour confirmer', name: 'check', mono: true, required: true }) + '</div>' : '') + '<div class="form-foot"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri ' + (o.danger ? 'danger' : '') + '">' + (o.ok || 'Confirmer') + '</button></div></form>' });
  };
  R.form('confirm-ok', function (d) {
    var o = R._confirm; if (!o) return false;
    if (o.require && d.check !== o.require) { R.toast('Le texte ne correspond pas.', 'bad'); return false; }
    o.then();
  });
  R.toast = function (msg, kind) {
    var box = document.getElementById('toasts'), t = document.createElement('div');
    t.className = 'toast ' + (kind || ''); t.innerHTML = '<i></i><span>' + R.esc(msg) + '</span>';
    box.appendChild(t); setTimeout(function () { t.remove(); }, 3600);
  };
  R.on('copy', function (d) {
    var done = function () { R.toast('Copié dans le presse-papiers'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(d.text).then(done, done); else done();
    return false;
  });
  R.on('nav', function (d) { R.go(d.to); return false; });

  // ---------- Déploiements simulés
  var act = R.actions = {};
  var STEPS = ['Récupération du commit', 'Build', 'Variables d\'environnement', 'Sous-domaine', 'Mise en ligne', 'Annonce sur Discord'];
  act.deploy = function (pid, o) {
    o = o || {};
    var p = R.project(pid), s = R.state, n = ++s.seq;
    var d = { n: n, project: pid, commit: o.commit || R.hex(), msg: o.msg || 'Déploiement manuel de ' + p.branch, by: o.by || s.me, agent: !!o.agent, kind: o.kind || 'deploy', status: 'run', at: Date.now(), dur: null, cur: 0,
      steps: STEPS.map(function (l, i) { return { l: l, s: i === 0 ? 'run' : 'todo', d: null }; }),
      log: [{ t: Date.now(), l: '', s: 0, m: (o.kind === 'rollback' ? 'retour à la version ' : 'déploiement de ') + p.repo + '@' + (o.commit || p.branch) + ' vers ' + R.PROVIDERS[p.provider].name }] };
    s.deployments.push(d); p.status = 'run';
    if (o.agent) R.audit('deploy.create', pid, true, d.by, true);
    return d;
  };
  act.rollback = function (pid, n) { var t = R.deploy(n); return act.deploy(pid, { kind: 'rollback', commit: t.commit, msg: 'Retour à #' + t.n + ' · ' + t.msg }); };
  act.cancel = function (n) {
    var d = R.deploy(n), p = R.project(d.project); if (d.status !== 'run') return;
    d.status = 'cancel'; d.dur = (Date.now() - d.at) / 1000; d.steps.forEach(function (s) { if (s.s === 'run' || s.s === 'todo') s.s = 'skip'; });
    d.log.push({ t: Date.now(), l: 'warn', s: Math.min(d.cur, d.steps.length - 1), m: 'déploiement annulé' });
    if (p) p.status = p.prev || 'ok';
  };
  function tick() {
    var s = R.state, changed = false;
    if (!s || !s.session) return;
    s.deployments.forEach(function (d) {
      if (d.status !== 'run') return;
      changed = true;
      var p = R.project(d.project), st = d.steps[d.cur], secs = +(0.4 + Math.random() * (d.cur === 1 ? 9 : 2)).toFixed(1);
      var fail = p && p.broken && d.kind !== 'rollback' && d.cur === 1;
      st.d = secs; st.s = fail ? 'bad' : 'ok';
      var msgs = ['clone github.com/' + (p ? p.repo : '') + ' · ' + d.commit, 'build terminé en ' + R.dur(secs), (p ? p.env.length : 0) + ' variables transmises', p && p.sub ? 'dns ' + R.fqdn(p) + ' vérifié' : 'aucun sous-domaine à configurer', 'nouvelle version en ligne', 'annonce envoyée dans #' + s.settings.channel];
      if (fail) {
        d.log.push({ t: Date.now(), l: '', s: 1, m: 'dépendances installées, versions verrouillées' }, { t: Date.now(), l: 'err', s: 1, m: "erreur : impossible de résoudre './bracket' depuis src/arbre.ts" }, { t: Date.now(), l: 'err', s: 1, m: 'build échoué (code 1)' });
        d.status = 'bad'; d.dur = (Date.now() - d.at) / 1000; d.steps.forEach(function (x) { if (x.s === 'todo') x.s = 'skip'; });
        p.status = 'bad'; R.notify('Le déploiement #' + d.n + ' de ' + p.name + ' a échoué', 'deploiements/' + d.n); R.toast(p.name + ' : build en échec', 'bad');
        return;
      }
      if (d.cur === 1) d.log.push({ t: Date.now() - secs * 500, l: '', s: 1, m: 'dépendances installées, versions verrouillées' });
      d.log.push({ t: Date.now(), l: d.cur === 4 ? 'ok' : '', s: d.cur, m: msgs[d.cur] });
      d.cur++;
      if (d.cur < d.steps.length) { d.steps[d.cur].s = 'run'; return; }
      d.status = 'ok'; d.dur = (Date.now() - d.at) / 1000;
      if (p) { p.status = 'ok'; p.prev = 'ok'; p.commit = d.commit; p.updated = Date.now(); if (d.kind === 'rollback') p.broken = false; R.notify(p.name + ' est en ligne (#' + d.n + ')', 'projets/' + p.id); R.toast(p.name + ' est en ligne'); }
    });
    if (changed) { R.save(); R.render({ soft: true }); }
  }
  R.start = function () {
    R.load();
    document.documentElement.dataset.theme = R.state.settings.theme;
    setInterval(tick, 1100);
    R.render({ top: true });
  };
})();
