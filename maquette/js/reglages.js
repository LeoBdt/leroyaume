/* Écrans Intégrations, Paramètres et Profil. Actions préfixées int-, set- et me-. */
(function () {
  'use strict';
  var R = window.R, ui = R.ui, esc = R.esc, D = 86400e3;
  R.local = R.local || {};
  var L = R.local.reglages = { tab: 'general', test: null };
  /* index.html?demo&section=annonces ouvre directement une section des Paramètres (captures d'écran). */
  var SEC = /[?&]section=([a-z]+)/.exec(location.search); if (SEC) L.tab = SEC[1];
  var FORM = 'max-width:560px';

  // ---------- Outils locaux
  var CORE_COLOR = { discord: '#5865f2', github: '#8a8f99' };
  var INT_STATUS = { ok: 'Connecté', off: 'Non connecté' };
  var MODES = { commun: 'Compte commun', personnel: 'Comptes personnels' };
  var MODE_TEXT = {
    commun: 'Les projets tournent sur le compte du Royaume. La facture est commune et le site détient le seul jeton.',
    personnel: 'Chaque membre branche son propre compte depuis son profil. Il paie ses projets et garde la main dessus.'
  };
  function color(i) { return (R.PROVIDERS[i.id] || {}).color || CORE_COLOR[i.id] || '#999'; }
  function dot(i, size) { return '<span style="width:' + (size || 10) + 'px;height:' + (size || 10) + 'px;flex:none;background:' + color(i) + '"></span>'; }
  function usedBy(i) { return R.state.projects.filter(function (p) { return i.host ? p.provider === i.id : true; }); }
  function plural(n, one, many) { return n + ' ' + (n > 1 ? many : one); }
  function personal() {
    var s = R.state;
    if (!s.personal) s.personal = { vercel: { ines: { handle: 'ines-dev', since: Date.now() - 150 * D }, sacha: { handle: 'sacha', since: Date.now() - 90 * D } } };
    return s.personal;
  }
  function accounts(id) { var p = personal(); if (!p[id]) p[id] = {}; return p[id]; }
  function prefs() {
    var s = R.state;
    if (!s.prefs) s.prefs = { mine: true, fails: true, agents: true, mentions: false };
    return s.prefs;
  }
  function detail(i) {
    if (i.status !== 'ok') return 'Non connecté';
    if (!i.host) return i.detail;
    var n = usedBy(i).length;
    if (i.mode === 'personnel') return 'Comptes personnels · ' + plural(Object.keys(accounts(i.id)).length, 'membre', 'membres');
    return 'Compte commun · ' + plural(n, 'projet', 'projets');
  }
  function lock(text) { return R.can('admin') ? '' : '<div class="banner" style="margin-bottom:13px">' + R.icon('shield') + '<span>' + text + '</span></div>'; }
  function section(title, sub, body, side) { return '<div class="card"><div class="card-head" style="align-items:flex-start;margin-bottom:21px"><div><h2>' + title + '</h2>' + (sub ? '<p class="soft small" style="margin-top:3px">' + sub + '</p>' : '') + '</div>' + (side || '') + '</div>' + body + '</div>'; }
  function dis() { return R.can('admin') ? '' : ' disabled'; }

  // =====================================================================
  // Intégrations
  // =====================================================================
  function intCard(i) {
    var n = usedBy(i).length, on = i.status === 'ok', admin = R.can('admin');
    var btn = on ? '<button class="btn sm" data-a="int-manage" data-id="' + i.id + '">' + (admin ? 'Gérer' : 'Voir') + '</button>'
      : '<button class="btn sm pri" data-a="int-connect-open" data-id="' + i.id + '"' + dis() + '>' + R.icon('plug') + 'Connecter</button>';
    return '<div class="card" style="display:flex;flex-direction:column;gap:13px"><div class="between"><div class="flex">' + dot(i) + '<strong style="font-size:16px">' + esc(i.name) + '</strong></div>' + R.pill(i.status, INT_STATUS) + '</div>' +
      '<p style="flex:1;color:var(--ink-2)">' + esc(i.desc) + '</p>' +
      '<div class="flex wrap" style="min-height:24px">' + (i.host && on ? R.tag(MODES[i.mode]) : '') + (i.host ? '<span class="small soft">' + (n ? plural(n, 'projet', 'projets') : 'Aucun projet') + '</span>' : '<span class="small soft">Utilisé par tout le site</span>') + '</div>' +
      '<div class="between" style="border-top:1px solid var(--line);padding-top:13px"><span class="small soft trunc">' + esc(!i.host ? detail(i) : on ? 'connecté ' + R.ago(i.since) : 'jamais connecté') + '</span>' + btn + '</div></div>';
  }

  R.route('integrations', function () {
    var s = R.state, core = s.integrations.filter(function (i) { return i.core; }), hosts = s.integrations.filter(function (i) { return i.host; });
    var on = s.integrations.filter(function (i) { return i.status === 'ok'; }).length;
    return { title: 'Intégrations', nav: 'integrations', crumbs: [['Intégrations']], html:
      ui.head('Intégrations', plural(on, 'service connecté', 'services connectés') + ' sur ' + s.integrations.length + '. Le site les pilote par leur API, avec un jeton au périmètre minimal.') +
      lock('Seuls les Souverains peuvent connecter ou modifier une intégration. Tu peux consulter leur état.') +
      '<h2 class="section-title" style="margin-top:0">Socle</h2><div class="cols b">' + core.map(intCard).join('') + '</div>' +
      '<h2 class="section-title">Hébergeurs</h2><div class="cols c">' + hosts.map(intCard).join('') +
      '<div class="card" style="border-style:dashed;background:transparent;display:flex;flex-direction:column;gap:13px"><div class="flex">' + R.icon('plus') + '<strong style="font-size:16px">Ajouter un hébergeur</strong></div><p style="flex:1;color:var(--ink-2)">Un hébergeur est un module. En ajouter un ne touche ni aux projets existants ni aux outils des agents.</p>' +
      '<div class="between" style="border-top:1px solid var(--line);padding-top:13px"><span class="small soft">Sept opérations à implémenter</span><button class="btn sm" data-a="int-contract">Voir le contrat</button></div></div>' +
      '</div>' };
  });

  function manageHtml(i) {
    var admin = R.can('admin'), used = usedBy(i), t = L.test && L.test.id === i.id ? L.test : null, acc = i.mode === 'personnel' ? accounts(i.id) : null;
    var blocked = i.core ? esc(i.name) + ' fait partie du socle : sans lui, plus de connexion ni de déploiement. Il ne peut pas être déconnecté.'
      : used.length ? plural(used.length, 'projet tourne', 'projets tournent') + ' encore sur ' + esc(i.name) + '. Déplace-les ou supprime-les avant de déconnecter.' : '';
    var testLine = !t ? '<span class="soft small">Vérifie que le jeton est toujours valide et que ses permissions suffisent.</span>'
      : t.state === 'run' ? '<span class="pill run">Test en cours…</span>'
      : '<span class="pill ok">Connexion valide</span><span class="small soft">Réponse en ' + t.ms + ' ms · ' + plural(i.scopes.length, 'permission vérifiée', 'permissions vérifiées') + ' · ' + R.clock(t.at) + '</span>';
    return '<span id="int-manage-' + i.id + '" hidden></span><div class="stack">' +
      '<div class="between"><div class="flex">' + dot(i, 12) + '<span class="soft">' + esc(i.desc) + '</span></div>' + R.pill(i.status, INT_STATUS) + '</div>' +
      '<dl class="kv"><dt>Connecté depuis</dt><dd>' + (i.since ? R.date(i.since) + ' <span class="soft">· ' + R.ago(i.since) + '</span>' : '<span class="soft">jamais</span>') + '</dd>' +
      '<dt>Compte</dt><dd class="mono">' + esc(detail(i)) + '</dd>' +
      '<dt>Jeton</dt><dd>' + (i.rotated ? 'Renouvelé ' + R.ago(i.rotated) : 'Jamais renouvelé') + ' <span class="soft">· chiffré, jamais affiché</span></dd></dl>' +
      '<div><div class="label" style="margin-bottom:8px">Permissions accordées</div><div class="stack-sm">' + i.scopes.map(function (x) { return '<div class="flex" style="color:var(--ok)">' + R.icon('check') + '<span style="color:var(--ink)">' + esc(x) + '</span></div>'; }).join('') + '</div></div>' +
      (i.host ? '<div><div class="label" style="margin-bottom:8px">Projets concernés</div>' + (used.length ? '<div class="flex wrap">' + used.map(function (p) { return '<a class="tag" href="#/projets/' + p.id + '">' + esc(p.name) + '</a>'; }).join('') + '</div>' : '<span class="soft small">Aucun projet n\'utilise cet hébergeur pour le moment.</span>') + '</div>' : '') +
      (i.host ? '<div><div class="label" style="margin-bottom:8px">Mode de compte</div>' + (admin ? ui.seg([['commun', MODES.commun], ['personnel', MODES.personnel]], i.mode, 'int-mode', ' data-id="' + i.id + '"') : R.tag(MODES[i.mode])) + '<p class="hint" style="margin-top:8px">' + MODE_TEXT[i.mode] + '</p>' +
        (acc ? '<div class="flex wrap" style="margin-top:8px">' + (Object.keys(acc).length ? Object.keys(acc).map(function (m) { return '<span class="tag">' + esc(R.member(m).name) + ' · @' + esc(acc[m].handle) + '</span>'; }).join('') : '<span class="small soft">Aucun membre n\'a encore branché son compte.</span>') + '</div>' : '') + '</div>' : '') +
      '<div class="card" style="background:var(--surface-2);padding:13px"><div class="between"><div class="flex wrap" style="min-height:28px">' + testLine + '</div><button class="btn sm" data-a="int-test" data-id="' + i.id + '"' + (t && t.state === 'run' ? ' disabled' : '') + '>' + R.icon('refresh') + 'Tester la connexion</button></div></div>' +
      (blocked && admin ? '<p class="hint">' + blocked + '</p>' : '') +
      '<div class="form-foot" style="margin-top:0;justify-content:space-between"><div class="flex">' +
      '<button class="btn sm" data-a="int-rotate" data-id="' + i.id + '"' + dis() + '>' + R.icon('key') + 'Renouveler le jeton</button>' +
      '<button class="btn sm danger" data-a="int-disconnect" data-id="' + i.id + '"' + (admin && !blocked ? '' : ' disabled') + '>Déconnecter</button></div>' +
      '<button class="btn sm pri" data-a="modal-close">Fermer</button></div></div>';
  }
  function manage(id) { var i = R.integration(id); if (i) R.modal({ title: i.name, wide: true, html: manageHtml(i) }); }
  function manageOpen(id) { return !!document.getElementById('int-manage-' + id); }

  R.on('int-manage', function (d) { L.test = null; manage(d.id); return false; });
  R.on('int-test', function (d) {
    L.test = { id: d.id, state: 'run' }; manage(d.id);
    setTimeout(function () {
      if (!L.test || L.test.id !== d.id) return;
      L.test = { id: d.id, state: 'ok', ms: 80 + Math.floor(Math.random() * 240), at: Date.now() };
      R.audit('integrations.test', d.id); R.save();
      if (manageOpen(d.id)) manage(d.id);
      R.toast(R.integration(d.id).name + ' : connexion valide');
    }, 1100);
    return false;
  });
  R.on('int-mode', function (d) {
    var i = R.integration(d.id); if (!R.can('admin') || i.mode === d.v) return false;
    i.mode = d.v; i.detail = detail(i);
    R.audit('integrations.mode', i.id + ' → ' + d.v); R.toast(i.name + ' : ' + MODES[d.v].toLowerCase());
    manage(i.id);
  });
  R.on('int-rotate', function (d) {
    var i = R.integration(d.id);
    R.confirm({ title: 'Renouveler le jeton de ' + i.name + ' ?', text: 'L\'ancien jeton est révoqué tout de suite et un nouveau est créé avec les mêmes permissions. Les déploiements en cours ne sont pas interrompus.', ok: 'Renouveler', then: function () { i.rotated = Date.now(); R.audit('integrations.rotate', i.id); R.toast('Jeton de ' + i.name + ' renouvelé'); } });
    return false;
  });
  R.on('int-disconnect', function (d) {
    var i = R.integration(d.id);
    if (i.core || usedBy(i).length) { R.toast('Impossible de déconnecter ' + i.name + ' pour le moment.', 'bad'); return false; }
    R.confirm({ title: 'Déconnecter ' + i.name + ' ?', text: 'Le jeton est révoqué et supprimé. Plus aucun projet ne pourra être déployé sur ' + esc(i.name) + ' tant qu\'il n\'est pas reconnecté.', ok: 'Déconnecter', danger: true, require: i.id, then: function () {
      i.status = 'off'; i.since = null; i.rotated = null; i.detail = 'Non connecté'; if (R.state.personal) delete R.state.personal[i.id];
      R.audit('integrations.disconnect', i.id); R.toast(i.name + ' est déconnecté');
    } });
    return false;
  });

  var CONNECT = {
    fly: { intro: 'Crée un jeton d\'organisation dans le tableau de bord Fly.io, limité à l\'organisation du Royaume.', token: 'Jeton d\'organisation', ph: 'FlyV1 fm2_…' },
    vps: { intro: 'Le site pilote le serveur par l\'API de son gestionnaire. Le tableau de bord du gestionnaire ne doit pas être public.', token: 'Jeton d\'API', ph: 'dk_…', vps: true }
  };
  R.on('int-connect-open', function (d) {
    var i = R.integration(d.id), c = CONNECT[i.id] || { intro: 'Colle un jeton d\'API limité à ce dont le site a besoin.', token: 'Jeton d\'API', ph: '' };
    R.modal({ title: 'Connecter ' + i.name, html: '<form data-f="int-connect" class="stack"><input type="hidden" name="id" value="' + i.id + '"><p class="soft">' + c.intro + '</p>' +
      (c.vps ? ui.select({ label: 'Gestionnaire', name: 'engine', value: 'Dokploy', options: [['Dokploy', 'Dokploy'], ['Coolify', 'Coolify']] }) + ui.field({ label: 'Adresse de l\'API', name: 'url', placeholder: 'https://serveur.exemple.fr', mono: true, required: true, hint: 'En https. Idéalement joignable seulement par un tunnel.' }) : '') +
      ui.field({ label: c.token, name: 'token', type: 'password', placeholder: c.ph, mono: true, required: true, hint: 'Au moins 20 caractères. Il est chiffré et n\'est plus jamais affiché.' }) +
      (i.host ? ui.select({ label: 'Mode de compte', name: 'mode', value: i.mode || 'commun', options: [['commun', MODES.commun], ['personnel', MODES.personnel]], hint: 'Modifiable ensuite depuis « Gérer ».' }) : '') +
      '<div><div class="label" style="margin-bottom:8px">Le site demandera</div><div class="flex wrap">' + i.scopes.map(function (x) { return R.tag(x); }).join('') + '</div></div>' +
      '<div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">Vérifier et connecter</button></div></form>' });
    return false;
  });
  R.form('int-connect', function (d) {
    var i = R.integration(d.id); if (!i || !R.can('admin')) return false;
    if (d.url != null && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(d.url)) { R.toast('L\'adresse doit commencer par https:// et pointer vers un nom de domaine.', 'bad'); return false; }
    if (!d.token || d.token.length < 20) { R.toast('Ce jeton est trop court pour être valide (20 caractères au moins).', 'bad'); return false; }
    i.status = 'ok'; i.since = Date.now(); i.rotated = null; if (i.host) i.mode = d.mode || 'commun';
    if (d.engine) { i.engine = d.engine; i.desc = 'Un VPS à nous, piloté par ' + d.engine + '.'; }
    i.detail = detail(i);
    R.audit('integrations.connect', i.id); R.notify(i.name + ' est connecté', 'integrations'); R.toast(i.name + ' est connecté');
  });
  R.on('int-contract', function () {
    var c = [['create', 'Créer le service à partir d\'un dépôt ou d\'une image'], ['deploy', 'Déployer une version, ou revenir à une précédente'], ['status', 'Lire l\'état d\'un déploiement'], ['logs', 'Lire les journaux de build et d\'exécution'], ['setEnv', 'Transmettre les variables d\'environnement'], ['attachDomain', 'Rattacher un sous-domaine et renvoyer la cible DNS'], ['remove', 'Supprimer le service']];
    R.modal({ title: 'Contrat d\'un module d\'hébergeur', wide: true, html: '<p class="soft" style="margin-bottom:13px">Le cœur du site ne connaît aucun hébergeur par son nom. Un module implémente ces sept opérations, et tout le reste (interface, API, outils des agents) fonctionne sans changement.</p><div class="card flush"><table><thead><tr><th>Opération</th><th>Rôle</th></tr></thead><tbody>' + c.map(function (x) { return '<tr><td class="mono">' + x[0] + '</td><td>' + x[1] + '</td></tr>'; }).join('') + '</tbody></table></div><p class="hint" style="margin:13px 0 8px">Point de départ dans le dépôt :</p>' + ui.code('providers/_gabarit/') + '<div class="form-foot"><button class="btn pri" data-a="modal-close">Compris</button></div>' });
    return false;
  });

  // =====================================================================
  // Paramètres
  // =====================================================================
  var TABS = [['general', 'Général', 'gear'], ['annonces', 'Annonces Discord', 'bell'], ['deploiements', 'Déploiements', 'up'], ['apparence', 'Apparence', 'sun'], ['maquette', 'Maquette', 'box']];
  var DOMAIN_RE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
  R.on('set-tab', function (d) { L.tab = d.v; });

  function tabGeneral(s) {
    var st = s.settings, subs = s.projects.filter(function (p) { return p.sub; }).length + s.holds.length, admin = R.can('admin');
    return section('Général', 'Le nom affiché partout et la zone DNS où naissent les sous-domaines.',
      '<form data-f="set-general" class="stack" style="' + FORM + '">' + ui.field({ label: 'Nom du site', name: 'name', value: st.name, required: true, disabled: !admin, hint: '30 caractères au plus. Affiché dans la barre latérale et les annonces.' }) +
      ui.field({ label: 'Domaine de la zone', name: 'domain', value: st.domain, mono: true, required: true, disabled: !admin, input: 'set-domain', hint: 'Chaque projet reçoit une adresse en projet.' + esc(st.domain) + '.' }) +
      '<div class="banner gold">' + R.icon('globe') + '<span>Changer de domaine déplace ' + plural(subs, 'sous-domaine', 'sous-domaines') + ' d\'un coup. Les anciennes adresses cessent de répondre.</span></div>' +
      '<div><button class="btn pri"' + dis() + '>Enregistrer</button></div></form>') +
      section('Noms réservés', 'Les sous-domaines refusés à la création d\'un projet (' + plural(st.reserved.length, 'nom', 'noms') + ' aujourd\'hui) se gèrent avec les autres adresses.',
        '<div><a class="btn" href="#/domaines">' + R.icon('globe') + 'Ouvrir Domaines</a></div>');
  }
  R.input('set-domain', function (v, el) {
    var h = document.getElementById(el.id + '-hint'); if (!h) return;
    var ok = DOMAIN_RE.test(v.trim().toLowerCase());
    h.className = 'hint ' + (ok ? '' : 'bad');
    h.textContent = ok ? 'Chaque projet reçoit une adresse en projet.' + v.trim().toLowerCase() + '.' : 'Format attendu : un nom de domaine en minuscules, comme leroyaume.fun.';
  });
  R.form('set-general', function (d) {
    var st = R.state.settings, name = d.name, domain = (d.domain || '').toLowerCase();
    if (!R.can('admin')) return false;
    if (!name || name.length > 30) { R.toast('Le nom doit faire entre 1 et 30 caractères.', 'bad'); return false; }
    if (!DOMAIN_RE.test(domain)) { R.toast('Ce domaine n\'a pas un format valide.', 'bad'); return false; }
    if (domain !== st.domain) {
      R.confirm({ title: 'Passer à ' + esc(domain) + ' ?', text: 'Tous les sous-domaines seront recréés sous ' + esc(domain) + ', et les adresses en ' + esc(st.domain) + ' cesseront de répondre.', ok: 'Changer de domaine', danger: true, require: domain, then: function () {
        st.name = name; st.domain = domain; R.audit('settings.domain', domain); R.notify('Le domaine du site est maintenant ' + domain, 'domaines'); R.toast('Domaine changé pour ' + domain);
      } });
      return false;
    }
    st.name = name; R.audit('settings.update', 'général'); R.toast('Paramètres enregistrés');
  });
  function tabAnnonces(s) {
    var st = s.settings, admin = R.can('admin'), last = R.deploys().filter(function (x) { return x.status === 'ok'; })[0], p = last && R.project(last.project);
    var preview = '<div style="max-width:560px;border-left:4px solid var(--gold);background:var(--surface-2);border-radius:4px 10px 10px 4px;padding:13px 13px"><div class="flex" style="margin-bottom:5px"><span style="width:22px;height:22px;display:inline-block;border-radius:6px;overflow:hidden;flex:none">' + R.logo() + '</span><strong>' + esc(st.name) + '</strong><span class="tag">APP</span><span class="small soft">dans #' + esc(st.channel) + '</span></div>' +
      (p ? '<strong>' + esc(p.name) + ' est en ligne</strong><p class="soft small">' + esc(last.msg) + ' · par ' + esc(R.who(last)) + (p.sub ? ' · <span class="mono">' + R.fqdn(p) + '</span>' : '') + '</p>' : '<span class="soft small">Aucun déploiement à montrer.</span>') + '</div>';
    return section('Annonces Discord', 'Ce que le site publie dans le serveur quand un projet bouge.',
      '<form data-f="set-channel" class="stack" style="' + FORM + ';margin-bottom:21px;padding-bottom:21px;border-bottom:1px solid var(--line)">' + ui.field({ label: 'Salon des annonces', name: 'channel', value: st.channel, mono: true, required: true, disabled: !admin, hint: 'Sans le #. Le bot doit pouvoir y écrire.' }) + '<div><button class="btn pri"' + dis() + '>Enregistrer le salon</button></div></form>' +
      '<div class="stack">' + ui.sw({ name: 'announceOk', checked: st.announceOk, action: 'set-toggle', disabled: !admin, label: 'Annoncer les mises en ligne', hint: 'Un message à chaque déploiement réussi en production.' }) +
      ui.sw({ name: 'announceFail', checked: st.announceFail, action: 'set-toggle', disabled: !admin, label: 'Signaler les échecs', hint: 'Mentionne le responsable du projet quand un build casse.' }) +
      ui.sw({ name: 'weekly', checked: st.weekly, action: 'set-toggle', disabled: !admin, label: 'Résumé hebdomadaire', hint: 'Chaque lundi : nouveaux projets, déploiements, projets en panne.' }) + '</div>',
      '<button class="btn sm" data-a="set-test"' + dis() + '>' + R.icon('up') + 'Envoyer un message de test</button>') +
      section('Aperçu d\'une annonce', 'À quoi ressemble le message dans Discord.', preview);
  }
  R.on('set-toggle', function (d, el) {
    if (!R.can('admin')) return false;
    R.state.settings[el.name] = el.checked; R.audit('settings.update', el.name + ' = ' + (el.checked ? 'oui' : 'non'));
  });
  R.form('set-channel', function (d) {
    var c = (d.channel || '').replace(/^#/, '').toLowerCase();
    if (!R.can('admin')) return false;
    if (!/^[a-z0-9_-]{1,40}$/.test(c)) { R.toast('Un nom de salon ne contient que des minuscules, chiffres, tirets et tirets bas.', 'bad'); return false; }
    R.state.settings.channel = c; R.audit('settings.update', 'salon #' + c); R.toast('Les annonces iront dans #' + c);
  });
  R.on('set-test', function () {
    if (!R.can('admin')) return false;
    var c = R.state.settings.channel;
    R.audit('discord.test', '#' + c); R.notify('Message de test envoyé dans #' + c, 'parametres'); R.toast('Message de test envoyé dans #' + c);
  });

  function tabDeploiements(s) {
    var st = s.settings, admin = R.can('admin'), n = s.projects.filter(function (p) { return p.previews; }).length;
    return section('Déploiements', 'Les réglages par défaut d\'un nouveau projet. Chaque projet peut ensuite les changer.',
      '<div class="stack">' + ui.sw({ name: 'previewsDefault', checked: st.previewsDefault, action: 'set-toggle', disabled: !admin, label: 'Aperçus de branches activés par défaut', hint: 'Chaque branche poussée reçoit une adresse temporaire en branche.projet.apercu.' + esc(st.domain) + '.' }) +
      '<p class="hint">' + plural(n, 'projet a', 'projets ont') + ' les aperçus activés aujourd\'hui. Ce réglage ne modifie pas les projets existants.</p>' +
      '<form data-f="set-retention" class="stack" style="' + FORM + ';padding-top:21px;border-top:1px solid var(--line)">' + ui.select({ label: 'Conserver l\'historique des déploiements', name: 'retention', value: st.retention || '90', disabled: !admin, options: [['30', '30 jours'], ['90', '90 jours'], ['365', 'Un an']], hint: 'Au-delà, les journaux sont supprimés ; la liste des déploiements reste.' }) + '<div><button class="btn pri"' + dis() + '>Enregistrer</button></div></form></div>');
  }
  R.form('set-retention', function (d) {
    if (!R.can('admin')) return false;
    R.state.settings.retention = d.retention; R.audit('settings.update', 'historique ' + d.retention + ' j'); R.toast('Historique conservé ' + (d.retention === '365' ? 'un an' : d.retention + ' jours'));
  });

  function themeOpt(id, label, hint, cur) {
    var dark = id === 'dark', bg = dark ? '#0e1014' : '#f0efea', sf = dark ? '#171a20' : '#fbfaf7', ln = dark ? '#292d36' : '#dedcd3', ink = dark ? '#edebe5' : '#15171c';
    return '<button class="opt ' + (cur === id ? 'on' : '') + '" data-a="set-theme" data-v="' + id + '" aria-pressed="' + (cur === id) + '"><span aria-hidden="true" style="display:flex;gap:5px;height:84px;padding:8px;border-radius:8px;background:' + bg + ';border:1px solid ' + ln + ';margin-bottom:13px">' +
      '<span style="width:26%;display:grid;gap:5px;align-content:start"><span style="height:7px;background:#f2b632"></span><span style="height:5px;background:' + ln + '"></span><span style="height:5px;background:' + ln + '"></span></span>' +
      '<span style="flex:1;display:grid;gap:5px;grid-template-rows:auto 1fr"><span style="height:7px;width:40%;background:' + ink + '"></span><span style="background:' + sf + ';border:1px solid ' + ln + ';border-radius:5px"></span></span></span>' +
      '<strong>' + label + '</strong><span>' + hint + '</span></button>';
  }
  function tabApparence(s) {
    return section('Apparence', 'Le thème est gardé sur cet appareil.', '<div class="cols b" style="max-width:640px;margin-bottom:0">' + themeOpt('light', 'Clair', 'Fond papier chaud, pour la journée.', s.settings.theme) + themeOpt('dark', 'Sombre', 'Fond nuit, plus reposant le soir.', s.settings.theme) + '</div>');
  }
  R.on('set-theme', function (d) { R.state.settings.theme = d.v; });

  function tabMaquette(s) {
    var size = Math.round(JSON.stringify(s).length / 1024);
    return section('Maquette', 'Tout ce que tu fais ici est simulé et gardé dans ce navigateur.',
      '<dl class="kv" style="margin-bottom:21px"><dt>Projets</dt><dd>' + s.projects.length + '</dd><dt>Déploiements</dt><dd>' + s.deployments.length + '</dd><dt>Lignes d\'audit</dt><dd>' + s.audit.length + '</dd><dt>Poids de l\'état</dt><dd>' + size + ' ko</dd></dl>' +
      '<div class="flex wrap"><button class="btn" data-a="set-export">' + R.icon('copy') + 'Exporter l\'état en JSON</button><button class="btn danger" data-a="set-reset">' + R.icon('refresh') + 'Réinitialiser les données</button></div>' +
      '<p class="hint" style="margin-top:13px">Réinitialiser efface tes essais et remet les sept projets d\'exemple.</p>');
  }
  R.on('set-export', function () {
    var json = JSON.stringify(R.state, null, 2);
    R.modal({ title: 'État de la maquette', wide: true, html: '<p class="soft" style="margin-bottom:8px">' + Math.round(json.length / 1024) + ' ko. Utile pour signaler un comportement étrange.</p><textarea class="inp mono" id="set-json" readonly rows="14" aria-label="État en JSON">' + esc(json) + '</textarea><div class="form-foot"><button class="btn" data-a="modal-close">Fermer</button><button class="btn pri" data-a="set-export-copy">' + R.icon('copy') + 'Copier</button></div>' });
    return false;
  });
  R.on('set-export-copy', function () {
    var t = document.getElementById('set-json'), done = function () { R.toast('État copié dans le presse-papiers'); };
    if (t) { t.select(); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t.value).then(done, done); else done(); }
    return false;
  });
  R.on('set-reset', function () {
    R.confirm({ title: 'Réinitialiser la maquette ?', text: 'Tous tes essais sont effacés : projets créés, déploiements lancés, réglages modifiés. Les données d\'exemple reviennent.', ok: 'Réinitialiser', danger: true, then: function () { R.reset(); L.tab = 'maquette'; R.toast('Données d\'exemple restaurées'); } });
    return false;
  });

  R.route('parametres', function () {
    var s = R.state, render = { general: tabGeneral, annonces: tabAnnonces, deploiements: tabDeploiements, apparence: tabApparence, maquette: tabMaquette };
    var nav = '<nav class="vnav" aria-label="Sections des paramètres">' + TABS.map(function (t) { return '<button type="button" class="' + (L.tab === t[0] ? 'on' : '') + '" data-a="set-tab" data-v="' + t[0] + '"' + (L.tab === t[0] ? ' aria-current="true"' : '') + '>' + R.icon(t[2]) + '<span>' + t[1] + '</span></button>'; }).join('') + '</nav>';
    return { title: 'Paramètres', nav: 'parametres', crumbs: [['Paramètres']], html:
      ui.head('Paramètres', 'Les réglages du site, communs à tous les membres.') + lock('Seuls les Souverains peuvent modifier les paramètres. Les champs sont en lecture seule.') +
      '<div class="cols withnav">' + nav + '<div class="col" style="max-width:880px">' + (render[L.tab] || tabGeneral)(s) + '</div></div>' };
  });

  // =====================================================================
  // Profil
  // =====================================================================
  R.on('me-revoke', function (d) {
    var s = R.state, x = s.sessions.filter(function (q) { return q.id === d.id && q.by === s.me; })[0]; if (!x) return false;
    s.sessions = s.sessions.filter(function (q) { return q !== x; }); R.audit('sessions.revoke', x.client); R.toast('Session ' + x.client + ' révoquée');
  });
  R.on('me-revoke-all', function () {
    var s = R.state, n = s.sessions.filter(function (q) { return q.by === s.me; }).length;
    R.confirm({ title: 'Révoquer toutes tes sessions ?', text: plural(n, 'agent devra', 'agents devront') + ' repasser par la connexion Discord avant d\'agir en ton nom.', ok: 'Tout révoquer', danger: true, then: function () { s.sessions = s.sessions.filter(function (q) { return q.by !== s.me; }); R.audit('sessions.revoke', 'toutes'); R.toast('Toutes tes sessions sont révoquées'); } });
    return false;
  });
  R.on('me-acc-open', function (d) {
    var i = R.integration(d.id);
    R.modal({ title: 'Brancher ton compte ' + i.name, html: '<form data-f="me-acc" class="stack"><input type="hidden" name="id" value="' + i.id + '"><p class="soft">Tes projets ' + esc(i.name) + ' seront créés sur ton compte. Tu restes propriétaire et tu peux retirer l\'accès quand tu veux.</p>' +
      ui.field({ label: 'Ton identifiant ' + esc(i.name), name: 'handle', mono: true, required: true, placeholder: R.me().handle }) +
      ui.field({ label: 'Jeton d\'accès', name: 'token', type: 'password', mono: true, required: true, hint: 'Au moins 20 caractères. Il est chiffré et n\'est plus jamais affiché.' }) +
      '<div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">Brancher</button></div></form>' });
    return false;
  });
  R.form('me-acc', function (d) {
    var i = R.integration(d.id), h = (d.handle || '').replace(/^@/, '');
    if (!i) return false;
    if (!/^[a-zA-Z0-9._-]{2,39}$/.test(h)) { R.toast('Cet identifiant n\'a pas un format valide.', 'bad'); return false; }
    if (!d.token || d.token.length < 20) { R.toast('Ce jeton est trop court pour être valide (20 caractères au moins).', 'bad'); return false; }
    accounts(i.id)[R.state.me] = { handle: h, since: Date.now() }; i.detail = detail(i);
    R.audit('accounts.connect', i.id); R.toast('Ton compte ' + i.name + ' est branché');
  });
  R.on('me-acc-remove', function (d) {
    var s = R.state, i = R.integration(d.id), mine = s.projects.filter(function (p) { return p.provider === i.id && p.owner === s.me; });
    if (mine.length) { R.toast(plural(mine.length, 'de tes projets tourne', 'de tes projets tournent') + ' encore sur ' + i.name + '.', 'bad'); return false; }
    R.confirm({ title: 'Retirer ton compte ' + i.name + ' ?', text: 'Le site oublie ton jeton. Tu ne pourras plus créer de projet sur ' + esc(i.name) + ' sans le rebrancher.', ok: 'Retirer', danger: true, then: function () { delete accounts(i.id)[s.me]; i.detail = detail(i); R.audit('accounts.disconnect', i.id); R.toast('Compte ' + i.name + ' retiré'); } });
    return false;
  });
  R.on('me-pref', function (d, el) { prefs()[el.name] = el.checked; });

  R.route('profil', function () {
    var s = R.state, me = R.me(), mine = s.projects.filter(function (p) { return p.owner === me.id; }), sess = s.sessions.filter(function (q) { return q.by === me.id; }), pf = prefs();
    var perso = s.integrations.filter(function (i) { return i.host && i.status === 'ok' && i.mode === 'personnel'; });

    var id = '<div class="card"><div class="flex" style="margin-bottom:21px">' + R.avatar(me.id, 'lg') + '<div class="t" style="min-width:0"><strong style="font-size:19px;display:block">' + esc(me.name) + '</strong><span class="mono soft">@' + esc(me.handle) + '</span></div></div>' +
      '<dl class="kv"><dt>Rôle</dt><dd>' + R.tag(R.ROLES[me.role]) + '</dd><dt>Membre depuis</dt><dd>' + R.date(me.joined) + '</dd><dt>Dernière visite</dt><dd>' + R.ago(me.seen) + '</dd><dt>Projets</dt><dd>' + mine.length + '</dd><dt>Session</dt><dd>Cet appareil, via Discord</dd></dl>' +
      '<p class="hint" style="margin-top:13px">Ton nom et ton rôle viennent de Discord. Ils sont relus à chaque connexion.</p></div>';
    var viewAs = '<div class="card"><div class="card-head"><h2>Voir le site comme</h2></div>' + ui.seg([['souverain', 'Souverain'], ['batisseur', 'Bâtisseur'], ['visiteur', 'Visiteur']], R.role(), 'view-as') + '<p class="hint" style="margin-top:13px">Pour vérifier ce qu\'un autre rôle peut voir et faire. Tes vrais droits ne changent pas.</p></div>';

    var projs = '<div class="card flush"><div class="card-head pad"><h2>Mes projets</h2><a class="btn sm" href="#/nouveau"' + (R.can('create') ? '' : ' aria-disabled="true"') + '>' + R.icon('plus') + 'Nouveau</a></div>' +
      (mine.length ? '<div class="rows" style="border-top:1px solid var(--line)">' + mine.map(function (p) { return '<a class="row" href="#/projets/' + p.id + '">' + R.projIcon(p) + '<span class="t"><strong>' + esc(p.name) + '</strong><span class="soft small mono trunc">' + (R.fqdn(p) || 'sans sous-domaine') + '</span></span>' + R.pill(p.status) + '</a>'; }).join('') + '</div>'
        : ui.empty('box', 'Aucun projet pour le moment', 'Inscris un dépôt pour le voir ici.')) + '</div>';

    var sessions = '<div class="card flush"><div class="card-head pad"><h2>Mes sessions d\'agent</h2>' + (sess.length > 1 ? '<button class="btn sm danger" data-a="me-revoke-all">Tout révoquer</button>' : '') + '</div>' +
      (sess.length ? '<div class="table-wrap"><table><thead><tr><th>Client</th><th>Ouverte</th><th>Dernière action</th><th class="end"></th></tr></thead><tbody>' + sess.map(function (q) { return '<tr><td><span class="flex">' + R.icon('bot') + '<strong>' + esc(q.client) + '</strong>' + (Date.now() - q.last > 7 * D ? R.tag('inactive') : '') + '</span></td><td class="soft nowrap">' + R.ago(q.created) + '</td><td class="soft nowrap">' + R.ago(q.last) + '</td><td class="end"><button class="btn sm" data-a="me-revoke" data-id="' + q.id + '">Révoquer</button></td></tr>'; }).join('') + '</tbody></table></div>'
        : ui.empty('bot', 'Aucun agent branché', 'Un agent peut tout faire ici, avec tes droits.', '<a class="btn" href="#/agents">Brancher un agent</a>')) + '</div>';

    var accs = '<div class="card flush"><div class="card-head pad"><div><h2>Mes comptes d\'hébergeur</h2><p class="soft small" style="margin-top:3px">Pour les hébergeurs réglés en « comptes personnels ».</p></div></div>' +
      (perso.length ? '<div class="rows" style="border-top:1px solid var(--line)">' + perso.map(function (i) {
        var a = accounts(i.id)[me.id];
        return '<div class="row">' + dot(i, 12) + '<span class="t"><strong>' + esc(i.name) + '</strong><span class="soft small">' + (a ? '<span class="mono">@' + esc(a.handle) + '</span> · branché ' + R.ago(a.since) : 'Aucun compte branché') + '</span></span>' + R.pill(a ? 'ok' : 'off', INT_STATUS) +
          (a ? '<button class="btn sm danger" data-a="me-acc-remove" data-id="' + i.id + '">Retirer</button>' : '<button class="btn sm pri" data-a="me-acc-open" data-id="' + i.id + '">Brancher mon compte</button>') + '</div>';
      }).join('') + '</div>' : '<p class="soft" style="padding:0 21px 21px">Tous les hébergeurs connectés utilisent le compte commun du Royaume. Tu n\'as rien à brancher.</p>') + '</div>';

    var notif = '<div class="card"><div class="card-head"><h2>Mes notifications</h2></div><div class="stack">' +
      ui.sw({ name: 'mine', checked: pf.mine, action: 'me-pref', label: 'Mes projets sont mis en ligne', hint: 'Dans la cloche du site, à chaque déploiement réussi.' }) +
      ui.sw({ name: 'fails', checked: pf.fails, action: 'me-pref', label: 'Un de mes projets échoue', hint: 'Dans la cloche et par message privé Discord.' }) +
      ui.sw({ name: 'agents', checked: pf.agents, action: 'me-pref', label: 'Un de mes agents se voit refuser une action', hint: 'Pour repérer un agent qui sort de son rôle.' }) +
      ui.sw({ name: 'mentions', checked: pf.mentions, action: 'me-pref', label: 'Me mentionner dans les annonces', hint: 'Ajoute ton @ aux messages publiés dans #' + esc(s.settings.channel) + '.' }) + '</div></div>';

    return { title: 'Mon profil', nav: '', crumbs: [['Mon profil']], html:
      ui.head('Mon profil', 'Ton identité Discord, tes projets et les agents qui agissent en ton nom.', '<button class="btn danger" data-a="logout">' + R.icon('logout') + 'Se déconnecter</button>') +
      '<div class="cols a"><div class="col">' + sessions + notif + accs + '</div><div class="col">' + id + projs + viewAs + '</div></div>' };
  });
})();
