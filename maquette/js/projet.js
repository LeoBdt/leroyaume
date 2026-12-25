/* Page d'un projet (six onglets) et assistant « Nouveau projet ». */
(function () {
  'use strict';
  var R = window.R, ui = R.ui, esc = R.esc;
  R.local = R.local || {};
  var L = R.local.projet = { kind: 'run', q: '', lvl: 'tout', pausedAt: 0, clearedAt: 0 };
  var N = R.local.nouveau = fresh();
  function fresh() { return { step: 0, q: '', repo: '', provider: '', name: '', desc: '', sub: '', type: 'Site', pub: true, always: false }; }

  /* Aide aux captures : index.html?demo ouvre la maquette déjà connectée (et ?demo&etape=2 l'assistant à une étape donnée). */
  if (/[?&]demo/.test(location.search)) {
    var seed0 = R.seed;
    R.seed = function () { var s = seed0(); s.session = true; var as = /[?&]role=(batisseur|visiteur)/.exec(location.search); if (as) s.viewAs = as[1]; return s; };
    try { localStorage.removeItem('royaume-maquette-v6'); } catch (e) { /* ignoré */ }
    var st = /[?&]etape=(\d)/.exec(location.search);
    var dp = /[?&]depot=([\w-]+)/.exec(location.search);
    if (st) { pickRepo(R.REPOS.filter(function (x) { return dp && x.repo.split('/')[1] === dp[1]; })[0] || R.REPOS[0], true); N.step = +st[1]; }
  }

  // ---------- Outils locaux
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function slug(s) { return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32); }
  function dis(ok) { return ok ? '' : ' disabled'; }
  function lastDep(p) { return R.deploys(p.id)[0]; }
  function envDirty(p) {
    var d = R.deploys(p.id).filter(function (x) { return x.status === 'ok' || x.status === 'run'; })[0], ref = d ? d.at : 0;
    return (p.envAt || 0) > ref || p.env.some(function (v) { return v.at > ref; });
  }
  function dnsTarget(p) {
    return { cloudflare: p.id + '.royaume.workers.dev', railway: p.id + '-production.up.railway.app', vercel: 'cname.vercel-dns.com', fly: p.id + '.fly.dev', vps: 'tunnel.' + R.state.settings.domain }[p.provider] || '—';
  }
  /* État d'un sous-domaine saisi : { ok, cls, msg } */
  function subCheck(sub, exceptId, optional) {
    if (!sub) return optional ? { ok: true, cls: '', msg: 'Laisse vide si le projet n\'a pas besoin d\'adresse publique (un bot, par exemple).' } : { ok: false, cls: 'bad', msg: 'Indique un sous-domaine.' };
    if (!R.subOk(sub)) return { ok: false, cls: 'bad', msg: 'Lettres minuscules, chiffres et tirets uniquement, sans tiret au début ni à la fin.' };
    var t = R.subTaken(sub, exceptId);
    if (t) return { ok: false, cls: 'bad', msg: 'Indisponible : ' + t + '.' };
    return { ok: true, cls: 'ok', msg: sub + '.' + R.state.settings.domain + ' est disponible.' };
  }
  function setHint(id, c) { var h = document.getElementById(id); if (h) { h.className = 'hint ' + c.cls; h.textContent = c.msg; } }
  function pub(p) { return !!(p['public'] || p.sub); }
  function mono(t) { return '<span class="mono" style="font-size:inherit">' + t + '</span>'; }
  /* Un déploiement sans adresse n'a pas d'étape « Sous-domaine » à franchir : on le dit. */
  var deploy0 = R.actions.deploy;
  R.actions.deploy = function (pid, o) { var d = deploy0(pid, o), p = R.project(pid); if (d && p && !p.sub) d.steps[3].l = 'Adresse publique : aucune'; return d; };
  function guard(p) { if (R.can('edit', p)) return true; R.toast('Seul le responsable du projet ou un Souverain peut faire ça.', 'bad'); return false; }

  // ---------- En-tête commun
  var TABS = [['', 'Aperçu'], ['deploiements', 'Déploiements'], ['journaux', 'Journaux'], ['variables', 'Variables'], ['domaines', 'Domaines'], ['reglages', 'Réglages']];
  /* Le bouton d'adresse dépend de ce qu'il y a au bout : un site se visite, une API se copie, sans adresse il n'y a rien à montrer. */
  function addrBtn(p, sm) {
    var n = R.nature(p), c = 'btn' + (sm ? ' sm' : '');
    return n === 'site' ? '<button class="' + c + '" data-a="proj-site" data-id="' + p.id + '">' + R.icon('ext') + 'Voir le site</button>'
      : n === 'api' ? '<button class="' + c + '" data-a="copy" data-text="https://' + R.fqdn(p) + '">' + R.icon('copy') + 'Copier l\'adresse</button>' : '';
  }
  function header(p, can) {
    var label = p.status === 'run' ? 'Déploiement…' : p.status === 'off' ? 'Relancer' : 'Déployer';
    return '<div class="head"><div class="flex" style="align-items:flex-start;gap:13px;min-width:0">' + R.projIcon(p, 'lg') + '<div style="min-width:0"><div class="flex wrap"><h1>' + esc(p.name) + '</h1>' + R.pill(p.status) + R.tag(p.type) + R.provider(p.provider) + '</div><p class="sub">' + esc(p.desc || 'Pas encore de description.') + '</p><p class="mono soft" style="margin-top:5px">' + (p.sub ? 'https://' + R.fqdn(p) : pub(p) ? 'adresse à attribuer' : 'sans adresse publique') + ' · ' + esc(p.repo) + '</p></div></div>' +
      '<div class="acts">' + addrBtn(p) +
      '<button class="btn gold" data-a="proj-deploy" data-id="' + p.id + '"' + dis(can && p.status !== 'run') + '>' + R.icon(p.status === 'off' ? 'play' : 'up') + label + '</button>' + R.projMenu(p) + '</div></div>' +
      (can ? '' : '<div class="banner" style="margin-bottom:21px">' + R.icon('eye') + '<span>Tu peux consulter ce projet. Seul ' + esc(R.member(p.owner).name) + ', qui en est responsable, ou un Souverain peut le modifier.</span></div>') +
      ui.tabs(TABS.map(function (t) { return { id: t[0], label: t[1], href: '#/projets/' + p.id + (t[0] ? '/' + t[0] : ''), count: t[0] === 'deploiements' ? R.deploys(p.id).length : t[0] === 'variables' ? p.env.length : null }; }), cur);
  }
  var cur = '';

  // ---------- Aperçu
  var FLUSH_HEAD = '<div class="card-head pad" style="padding-bottom:13px;margin:0">', TOP = ' style="border-top:1px solid var(--line)"';
  /* Santé : ce qu'on mesure dépend de ce qu'il y a à mesurer (une adresse à appeler, ou seulement un processus). */
  function health(p) {
    var h = hash(p.id), off = p.status === 'off', nat = R.nature(p), bad1 = h % 30, bad2 = (h >>> 5) % 30, v = function (x) { return off ? '—' : x; };
    var ok = R.deploys(p.id).filter(function (x) { return x.status === 'ok'; })[0], p50 = 18 + h % 60, stats, src, legend;
    if (nat === 'site') {
      stats = [[v((99.9 + (h % 10) / 100).toFixed(2).replace('.', ',') + ' %'), 'Disponibilité'], [v(40 + h % 180 + ' ms'), 'Temps de réponse médian'], [R.deploys(p.id).length, 'Déploiements au total']];
      src = 'Mesuré par le Royaume : la page d\'accueil de ' + mono(R.fqdn(p)) + ' est ouverte chaque minute.';
      legend = 'Vert : sans incident. Or : ralentissements. Rouge : panne ou build en échec.';
    } else if (nat === 'api') {
      stats = [[v(p50 + ' ms'), 'Latence médiane'], [v(p50 * 3 + (h >>> 4) % 40 + ' ms'), 'Latence au 95e centile'], [v(((h >>> 6) % 40 / 100).toFixed(2).replace('.', ',') + ' %'), 'Taux d\'erreurs']];
      src = 'Mesuré par le Royaume : ' + mono('GET https://' + R.fqdn(p) + esc(p.api && p.api.health || '/')) + ' est appelé chaque minute.';
      legend = 'Vert : sans incident. Or : latence élevée. Rouge : erreurs en série ou build en échec.';
    } else {
      stats = [[v(ok ? R.ago(ok.at).replace('il y a ', '') : '—'), 'En marche depuis'], [h % 4, 'Redémarrages sur 30 jours'], [v(60 + h % 120 + ' Mo'), 'Mémoire utilisée']];
      src = 'Relevé chez ' + R.PROVIDERS[p.provider].name + ' : état du processus. Sans adresse publique, il n\'y a rien à appeler de l\'extérieur.';
      legend = 'Vert : en marche toute la journée. Or : redémarrage. Rouge : arrêt inattendu ou build en échec.';
    }
    var days = ''; for (var i = 0; i < 30; i++) days += '<i title="Jour ' + (i + 1) + '" style="flex:1;height:22px;background:' + (off && i > 17 ? 'var(--line)' : i === bad1 || (p.status === 'bad' && i > 24) ? 'var(--bad)' : i === bad2 ? 'var(--gold)' : 'var(--ok)') + ';opacity:.85"></i>';
    return '<div class="card"><div class="card-head"><h2>Santé</h2><div class="flex">' + R.tag(nat === 'proc' ? 'état du processus' : 'test de l\'adresse') + '<span class="small soft">30 derniers jours</span></div></div><div class="cols c" style="margin-bottom:13px">' +
      stats.map(function (x) { return '<div class="stat"><div class="v">' + x[0] + '</div><p class="h">' + x[1] + '</p></div>'; }).join('') +
      '</div><div style="display:flex;gap:3px">' + days + '</div><p class="hint" style="margin-top:8px">Un carré par jour. ' + legend + '<br>' + src + '</p></div>';
  }
  /* Exemples de description à ajouter au dépôt, montrés quand royaume.toml ne dit rien. */
  var TOML = {
    API: '[api]\nsante = "/sante"\n\n[[api.acces]]\nmethode = "GET"\nchemin = "/classement"\ndescription = "Classement de la semaine"',
    Bot: '[bot]\nnom = "MonBot"\n\n[[bot.commandes]]\nnom = "/ping"\ndescription = "Vérifie que le bot répond"'
  };
  function undescribed(p, title, what) {
    return '<div class="card"><div class="card-head"><h2>' + title + '</h2><span class="small soft">non décrit</span></div><p class="soft" style="margin-bottom:13px">' + what + ' Ajoute ce bloc au fichier ' + mono('royaume.toml') + ' à la racine de ' + mono(esc(p.repo)) + ' : il sera lu au prochain déploiement.</p>' + ui.code(TOML[p.type]) + '</div>';
  }
  function siteCard(p, can) {
    var dom = R.state.settings.domain, list = p.branches || [], fw = p.site && p.site.framework;
    var body = !p.sub ? ui.empty('globe', 'Pas d\'adresse publique', 'Les aperçus de branches dérivent de l\'adresse du site. Attribues-en une d\'abord.', '<a class="btn" href="#/projets/' + p.id + '/domaines">Ouvrir Domaines</a>')
      : !p.previews ? ui.empty('git', 'Aperçus désactivés', 'Une fois activés, chaque branche poussée reçoit sa propre adresse temporaire : pratique pour montrer un changement avant de le mettre en ligne.', '<button class="btn" data-a="proj-previews-on" data-id="' + p.id + '"' + dis(can) + '>Activer les aperçus</button>')
      : !list.length ? ui.empty('git', 'Aucune branche en cours', 'Pousse une branche autre que ' + esc(p.branch) + ' : elle sera en ligne sur <span class="mono">' + esc(p.sub) + '-&lt;branche&gt;.' + esc(dom) + '</span>.')
      : '<div class="table-wrap"><table><thead><tr><th>Branche</th><th>Adresse temporaire</th><th>Dernier push</th><th class="end"></th></tr></thead><tbody>' + list.map(function (b) {
        var url = 'https://' + p.sub + '-' + b.name + '.' + dom;
        return '<tr><td class="mono nowrap">' + R.icon('git') + ' ' + esc(b.name) + '</td><td class="mono">' + esc(url) + '</td><td class="soft nowrap">' + R.ago(b.at) + '</td><td class="end"><button class="btn sm" data-a="copy" data-text="' + esc(url) + '">' + R.icon('copy') + 'Copier</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    return '<div class="card flush">' + FLUSH_HEAD + '<h2>Aperçus de branches</h2><div class="flex"><span class="small soft">Framework</span>' + R.tag(fw || 'non déclaré') + '</div></div><div' + TOP + '>' + body + '</div></div>';
  }
  function apiCard(p) {
    if (!p.api) return undescribed(p, 'Points d\'accès', 'Ce dépôt ne décrit pas encore son API.');
    var base = p.sub ? ui.code('https://' + R.fqdn(p)) : '<div class="banner">' + R.icon('globe') + '<span>Cette API n\'a pas d\'adresse publique : personne ne peut l\'appeler depuis Internet.</span><a class="btn sm" href="#/projets/' + p.id + '/domaines">Ouvrir Domaines</a></div>';
    return '<div class="card flush">' + FLUSH_HEAD + '<h2>Points d\'accès</h2><span class="small soft">' + p.api.endpoints.length + ' déclarés dans royaume.toml</span></div><div style="padding:0 21px 13px">' + base +
      '<p class="hint" style="margin-top:8px">Adresse de base. Chemin de santé : ' + mono(esc(p.api.health)) + ', appelé chaque minute pour la carte Santé.</p></div>' +
      '<div class="table-wrap"' + TOP + '><table><thead><tr><th>Méthode</th><th>Chemin</th><th>Description</th></tr></thead><tbody>' + p.api.endpoints.map(function (e) {
        return '<tr><td>' + R.tag(e.m) + '</td><td class="mono nowrap">' + esc(e.p) + '</td><td>' + esc(e.desc) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  function botCard(p) {
    if (!p.bot) return undescribed(p, 'Bot Discord', 'Ce dépôt ne décrit pas encore son bot.');
    var b = p.bot, link = p.status === 'off' ? '<span class="pill off">Déconnecté de Discord</span>' : p.status === 'run' ? '<span class="pill run">Redémarrage…</span>' : '<span class="pill ok">Connecté à Discord</span>';
    return '<div class="card flush">' + FLUSH_HEAD + '<h2>Bot Discord</h2>' + link + '</div><div style="padding:0 21px 13px"><dl class="kv"><dt>Nom</dt><dd><strong>' + esc(b.name) + '</strong></dd><dt>Serveurs</dt><dd>' + b.guilds + (b.guilds > 1 ? ' serveurs' : ' serveur (Le Royaume)') + '</dd><dt>Liaison</dt><dd>' +
      (p.sub ? 'Interactions reçues sur <span class="mono">https://' + R.fqdn(p) + '</span>' : 'Connexion permanente à Discord, ouverte par le bot') + '</dd>' + (p.status === 'bad' ? '<dt>Version</dt><dd>La précédente tourne toujours : le dernier build a échoué.</dd>' : '') + '</dl></div>' +
      (b.commands.length ? '<div class="table-wrap"' + TOP + '><table><thead><tr><th>Commande</th><th>Ce qu\'elle fait</th></tr></thead><tbody>' + b.commands.map(function (c) { return '<tr><td class="mono nowrap">' + esc(c.name) + '</td><td>' + esc(c.desc) + '</td></tr>'; }).join('') + '</tbody></table></div>'
        : '<p class="soft" style="padding:13px 21px;border-top:1px solid var(--line)">Aucune commande déclarée dans royaume.toml.</p>') + '</div>';
  }
  function usedBy(p) {
    var list = R.state.projects.filter(function (x) { return (x.uses || []).indexOf(p.id) > -1; });
    return '<div class="card flush" style="flex:none"><div class="card-head pad"><h2>Utilisée par</h2><span class="small soft">' + list.length + ' projet' + (list.length > 1 ? 's' : '') + '</span></div>' + (list.length
      ? '<div class="rows"' + TOP + '>' + list.map(function (x) { return '<a class="row" href="#/projets/' + x.id + '">' + R.projIcon(x) + '<span class="t"><strong>' + esc(x.name) + '</strong><span class="small soft">' + esc(x.type) + ' · ' + esc(R.member(x.owner).name) + '</span></span>' + R.pill(x.status) + '</a>'; }).join('') + '</div>'
      : '<p class="soft" style="padding:0 21px 13px">Aucun projet du Royaume ne déclare utiliser cette API pour le moment.</p>') + '</div>';
  }
  R.on('proj-previews-on', function (d) { var p = R.project(d.id); if (!guard(p)) return false; p.previews = true; R.toast('Aperçus de branches activés'); });
  function tabApercu(p, can) {
    var d = R.deploys(p.id).filter(function (x) { return x.status === 'run'; })[0] || lastDep(p), T = R.type(p);
    var dep = d ? '<div class="card"><div class="card-head"><h2>' + (d.status === 'run' ? 'Déploiement en cours' : 'Dernier déploiement') + ' <span class="mono soft">#' + d.n + '</span></h2><div class="flex">' + R.pill(d.status, R.DEP_STATUS) + '<a class="btn sm" href="#/deploiements/' + d.n + '">Détail</a></div></div><p style="margin-bottom:13px">' + (d.kind === 'rollback' ? R.tag('retour') + ' ' : '') + esc(d.msg) + ' <span class="mono soft">' + esc(d.commit) + '</span><br><span class="small soft">' + esc(R.who(d)) + ' · ' + R.ago(d.at) + ' · ' + R.dur(d.dur) + '</span></p>' +
      ui.steps(d) +
      (d.status === 'bad' ? '<div class="banner bad" style="margin-top:13px">' + R.icon('x') + '<span>Le build a échoué. La version précédente ' + (R.deploys(p.id).some(function (x) { return x.status === 'ok'; }) ? 'peut être remise en ligne.' : 'n\'existe pas encore.') + '</span><a class="btn sm" href="#/projets/' + p.id + '/deploiements">Choisir une version</a></div>' : '') + '</div>'
      : '<div class="card">' + ui.empty('up', 'Jamais déployé', 'Lance le premier déploiement pour mettre ' + T.le + ' en ligne.', '<button class="btn gold" data-a="proj-deploy" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('up') + 'Déployer</button>') + '</div>';
    var uses = (p.uses || []).map(function (id) { return R.project(id); }).filter(Boolean);
    var fiche = '<div class="card" style="flex:1"><div class="card-head"><h2>Fiche</h2><a class="btn sm ghost" href="#/projets/' + p.id + '/reglages">' + R.icon('edit') + 'Modifier</a></div><dl class="kv"><dt>Type</dt><dd>' + esc(p.type) + '</dd><dt>Fonctionnement</dt><dd>' + (p.always ? 'Tourne en continu' : 'Démarre à la demande') + '</dd><dt>Adresse</dt><dd>' + (p.sub ? '<a class="mono" href="#/projets/' + p.id + '/domaines" style="text-decoration:underline">' + R.fqdn(p) + '</a>' : pub(p) ? '<a href="#/projets/' + p.id + '/domaines" style="text-decoration:underline">À attribuer</a>' : 'Aucune, pas nécessaire') + '</dd><dt>Hébergeur</dt><dd>' + R.provider(p.provider) + '</dd><dt>Dépôt</dt><dd class="mono">' + esc(p.repo) + '</dd><dt>Branche</dt><dd class="mono">' + esc(p.branch) + '</dd><dt>Responsable</dt><dd><a class="flex" style="gap:8px" href="#/membres/' + p.owner + '">' + R.avatar(p.owner, 'sm') + esc(R.member(p.owner).name) + '</a></dd><dt>Créé le</dt><dd>' + R.date(p.created) + '</dd><dt>Dernier commit</dt><dd class="mono">' + esc(p.commit || '—') + '</dd><dt>Push sur ' + esc(p.branch) + '</dt><dd>' + (p.auto ? 'Déploie automatiquement' : 'Déploiement manuel') + '</dd><dt>Build</dt><dd class="mono">' + esc(p.build || 'détecté automatiquement') + '</dd><dt>Variables</dt><dd><a href="#/projets/' + p.id + '/variables" style="text-decoration:underline">' + p.env.length + ' définie' + (p.env.length > 1 ? 's' : '') + '</a></dd>' +
      (uses.length ? '<dt>Utilise</dt><dd>' + uses.map(function (x) { return '<a href="#/projets/' + x.id + '" style="text-decoration:underline">' + esc(x.name) + '</a>'; }).join(', ') + '</dd>' : '') + '</dl></div>';
    var agents = '<div class="card gold" style="flex:none"><div class="card-head"><h2>Pour les agents</h2><a class="btn sm" href="#/agents">Tous les outils</a></div><p class="small" style="margin-bottom:8px;color:var(--gold-ink)">Le bouton Déployer et cet outil MCP font exactement la même chose.</p>' + ui.code('deploy.create { "projet": "' + p.id + '", "branche": "' + p.branch + '" }') + '</div>';
    var own = p.type === 'API' ? apiCard(p) : p.type === 'Bot' ? botCard(p) : siteCard(p, can);
    return '<div class="cols a"><div class="col">' + dep + own + health(p) + '</div><div class="col">' + fiche + (p.type === 'API' ? usedBy(p) : '') + agents + '</div></div>';
  }

  // ---------- Déploiements
  function tabDeploys(p, can) {
    var list = R.deploys(p.id);
    if (!list.length) return '<div class="card">' + ui.empty('clock', 'Aucun déploiement', 'Les déploiements apparaîtront ici dès le premier push.', '<button class="btn gold" data-a="proj-deploy" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('up') + 'Déployer</button>') + '</div>';
    var live = list.filter(function (d) { return d.status === 'ok'; })[0];
    return '<div class="card flush"><div class="table-wrap"><table><thead><tr><th>N°</th><th>Changement</th><th>Par</th><th>Quand</th><th>Durée</th><th>État</th><th class="end"></th></tr></thead><tbody>' + list.map(function (d) {
      var isLive = live && d.n === live.n && p.status !== 'off';
      return '<tr class="click" data-href="#/deploiements/' + d.n + '"><td class="mono">#' + d.n + '</td><td><div class="trunc" style="max-width:360px">' + (d.kind === 'rollback' ? R.tag('retour') + ' ' : '') + esc(d.msg) + '</div><span class="mono soft">' + esc(d.commit) + '</span></td><td class="nowrap">' + esc(R.who(d)) + '</td><td class="soft nowrap">' + R.ago(d.at) + '</td><td class="mono soft nowrap">' + R.dur(d.dur) + '</td><td>' + R.pill(d.status, R.DEP_STATUS) + '</td><td class="end nowrap">' +
        (isLive ? '<span class="pill info">En production</span>' + (p.status === 'bad' ? ' <button class="btn sm" data-a="dep-rollback" data-id="' + p.id + '" data-n="' + d.n + '"' + dis(can) + '>' + R.icon('refresh') + 'Redéployer cette version</button>' : '') : d.status === 'ok' ? '<button class="btn sm" data-a="dep-rollback" data-id="' + p.id + '" data-n="' + d.n + '"' + dis(can && p.status !== 'run') + '>' + R.icon('back') + 'Revenir à cette version</button>' : d.status === 'run' ? '<button class="btn sm" data-a="dep-cancel" data-n="' + d.n + '"' + dis(can) + '>Annuler</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div></div><p class="hint">Revenir à une version relance un déploiement avec le même commit. Rien n\'est effacé de l\'historique.</p>';
  }
  R.on('dep-rollback', function (d) {
    var p = R.project(d.id), t = R.deploy(d.n); if (!guard(p)) return false;
    R.confirm({ title: 'Revenir à #' + t.n + ' ?', text: esc(p.name) + ' sera redéployé avec le commit <span class="mono">' + esc(t.commit) + '</span> (« ' + esc(t.msg) + ' »). La version actuelle reste dans l\'historique.', ok: 'Revenir à cette version', then: function () { p.prev = p.status === 'off' ? 'ok' : p.status; R.actions.rollback(p.id, t.n); R.audit('deploy.rollback', p.id); R.toast('Retour à #' + t.n + ' lancé', 'info'); } });
    return false;
  });
  R.on('dep-cancel', function (d) { var x = R.deploy(d.n); if (!x || !guard(R.project(x.project))) return false; R.actions.cancel(x.n); R.toast('Déploiement #' + x.n + ' annulé', 'info'); });

  // ---------- Journaux
  var PATHS = ['/', '/flux.xml', '/numero/42', '/api/classement', '/api/membres', '/inscription', '/static/app.css', '/sante', '/api/points', '/recherche?q=tournoi'];
  var BOT = ['rappel envoyé dans #événements', 'connexion à Discord vérifiée', 'synchronisation des rôles : 0 changement', 'nouvel arrivant accueilli dans #bienvenue'];
  /* Ce que le projet écrit quand il tourne : des requêtes pour un site ou une API, des événements pour un bot. */
  function logKind(p) { return p.type === 'Bot' ? 'bot' : p.type === 'API' ? 'api' : 'site'; }
  var LOG_WHAT = { bot: 'commandes et événements du bot', api: 'une ligne par appel reçu', site: 'une ligne par page servie' };
  function runLines(p, until) {
    if (p.status === 'off') return [];
    var out = [], k0 = Math.floor(until / 4000), kind = logKind(p), cmds = p.bot ? p.bot.commands : [], eps = p.api ? p.api.endpoints : [{ m: 'GET', p: '/' }, { m: 'GET', p: '/sante' }];
    for (var k = k0 - 70; k <= k0; k++) {
      var r = hash(p.id + ':' + k); if (r % 3 === 0) continue;
      var t = k * 4000 + r % 3000; if (t > until) continue;
      if (kind === 'bot') out.push(r % 19 === 0 ? { t: t, l: 'warn', m: 'limite de débit Discord atteinte, nouvel essai dans 2 s' } : r % 37 === 0 ? { t: t, l: 'err', m: 'échec de l\'envoi dans #événements : permission manquante' } : { t: t, l: '', m: cmds.length && r % 2 ? 'commande ' + cmds[(r >>> 4) % cmds.length].name + ' traitée en ' + (20 + (r >>> 7) % 60) + ' ms' : BOT[r % BOT.length] });
      else if (kind === 'api') {
        var e = eps[(r >>> 3) % eps.length], code = r % 23 === 0 ? 500 : r % 13 === 0 ? 401 : e.m === 'POST' ? 201 : 200;
        out.push({ t: t, l: code === 500 ? 'err' : code === 401 ? 'warn' : '', m: (e.m + '  ').slice(0, 5) + e.p.replace(':id', 100 + (r >>> 9) % 60) + '  ' + code + '  ' + (4 + (r >>> 7) % 90) + ' ms' + (code === 500 ? '  erreur interne : délai dépassé vers la base' : code === 401 ? '  jeton absent ou expiré' : '') });
      }
      else {
        var path = PATHS[(r >>> 3) % PATHS.length], ms = 6 + (r >>> 7) % 140, st = r % 19 === 0 ? 500 : r % 11 === 0 ? 404 : (r >>> 2) % 9 === 0 ? 201 : 200;
        out.push({ t: t, l: st === 500 ? 'err' : st === 404 ? 'warn' : '', m: (st === 201 ? 'POST /inscription' : 'GET  ' + path) + '  ' + st + '  ' + ms + ' ms' + (st === 500 ? '  erreur interne : délai dépassé vers la base' : '') });
      }
    }
    return out;
  }
  function logLines(p) {
    var lines = L.kind === 'build' ? ((lastDep(p) || { log: [] }).log) : runLines(p, L.pausedAt || Date.now());
    var q = L.q.toLowerCase();
    return lines.filter(function (l) { return (L.kind === 'build' || l.t > L.clearedAt) && (L.lvl === 'tout' || l.l === 'err') && (!q || l.m.toLowerCase().indexOf(q) > -1); });
  }
  function tabLogs(p) {
    var lines = logLines(p), d = lastDep(p), paused = !!L.pausedAt;
    var state = L.kind === 'build' ? (d ? '<span class="soft">Déploiement <a class="mono" href="#/deploiements/' + d.n + '" style="text-decoration:underline">#' + d.n + '</a></span>' : '') : p.status === 'off' ? R.pill('off') : paused ? '<span class="pill off">En pause</span>' : '<span class="pill run">En direct</span>';
    return '<div class="toolbar">' + ui.seg([['run', 'Exécution'], ['build', 'Build']], L.kind, 'log-kind') +
      '<input class="inp search" id="log-q" data-i="log-q" value="' + esc(L.q) + '" placeholder="Filtrer les lignes…" aria-label="Filtrer les lignes" style="flex:1;min-width:180px;max-width:340px">' +
      ui.seg([['tout', 'Tout'], ['err', 'Erreurs']], L.lvl, 'log-lvl') + '<span class="right"></span>' + state +
      (L.kind === 'run' ? '<button class="btn sm" data-a="log-pause"' + dis(p.status !== 'off') + '>' + R.icon(paused ? 'play' : 'pause') + (paused ? 'Reprendre' : 'Pause') + '</button><button class="btn sm" data-a="log-clear">Effacer l\'affichage</button>' : '') +
      '<button class="btn sm" data-a="log-dl" data-id="' + p.id + '"' + dis(lines.length) + '>Télécharger</button></div>' +
      (L.kind === 'run' && p.status === 'off' ? '<div class="card">' + ui.empty('pause', R.type(p).Le + ' est arrêté', 'Aucune ligne n\'est produite tant que le projet n\'est pas relancé.') + '</div>'
        : !lines.length && (L.q || L.lvl !== 'tout' || L.clearedAt) ? '<div class="card">' + ui.empty('search', 'Aucune ligne à afficher', L.q || L.lvl !== 'tout' ? 'Aucune ligne ne correspond à ce filtre.' : 'L\'affichage a été effacé. Les nouvelles lignes arrivent ici.', '<button class="btn" data-a="log-reset">Tout réafficher</button>') + '</div>'
        : ui.log(lines)) +
      '<p class="hint" style="margin-top:8px">' + lines.length + ' ligne' + (lines.length > 1 ? 's' : '') + ' · ' + (L.kind === 'build' ? 'journal de build du dernier déploiement' : 'journal d\'exécution relevé chez ' + R.PROVIDERS[p.provider].name + ', ' + LOG_WHAT[logKind(p)]) + '. Les agents lisent les mêmes lignes avec <span class="mono" style="font-size:inherit">deploy.logs</span>.</p>';
  }
  R.on('log-kind', function (d) { L.kind = d.v; });
  R.on('log-lvl', function (d) { L.lvl = d.v; });
  R.on('log-pause', function () { L.pausedAt = L.pausedAt ? 0 : Date.now(); });
  R.on('log-clear', function () { L.clearedAt = Date.now(); });
  R.on('log-reset', function () { L.clearedAt = 0; L.q = ''; L.lvl = 'tout'; });
  R.input('log-q', function (v) { L.q = v; return true; });
  R.on('log-dl', function (d) {
    var p = R.project(d.id), txt = logLines(p).map(function (l) { return R.clock(l.t) + '  ' + l.m; }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = p.id + '-' + (L.kind === 'build' ? 'build' : 'execution') + '.log';
    document.body.appendChild(a); a.click(); a.remove(); R.toast('Journal téléchargé');
    return false;
  });
  setInterval(function () { if (R.state && R.state.session && L.kind === 'run' && !L.pausedAt && /^projets\/[^/]+\/journaux$/.test(R.path())) R.render({ soft: true }); }, 4000);

  // ---------- Variables
  function tabVars(p, can) {
    var dirty = envDirty(p) && R.deploys(p.id).length;
    var rows = p.env.map(function (v) {
      return '<tr><td class="mono">' + esc(v.k) + '</td><td><span class="tag">écriture seule</span></td><td class="soft nowrap">' + R.ago(v.at) + '</td><td class="end nowrap">' +
        '<button class="btn sm" data-a="env-edit" data-id="' + p.id + '" data-k="' + esc(v.k) + '"' + dis(can) + '>' + R.icon('edit') + 'Remplacer</button> <button class="btn sm ghost icon danger" data-a="env-del" data-id="' + p.id + '" data-k="' + esc(v.k) + '" aria-label="Supprimer ' + esc(v.k) + '"' + dis(can) + '>' + R.icon('trash') + '</button></td></tr>';
    }).join('');
    var add = '<button class="btn pri" data-a="env-add" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('plus') + 'Ajouter une variable</button>';
    return (dirty ? '<div class="banner gold" style="margin-bottom:13px">' + R.icon('refresh') + '<span>Des variables ont changé depuis le dernier déploiement. Un redéploiement est nécessaire pour qu\'elles prennent effet.</span><button class="btn sm gold" data-a="proj-deploy" data-id="' + p.id + '"' + dis(can && p.status !== 'run') + '>Déployer</button></div>' : '') +
      '<div class="card flush"><div class="card-head pad" style="padding-bottom:13px;margin:0"><h2>Variables d\'environnement</h2>' + add + '</div>' +
      (p.env.length ? '<div class="table-wrap" style="border-top:1px solid var(--line)"><table><thead><tr><th>Nom</th><th>Valeur</th><th>Remplacée</th><th class="end"></th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div style="border-top:1px solid var(--line)">' + ui.empty('key', 'Aucune variable', 'Clés d\'API, adresses de base de données, réglages : tout ce que le projet lit au démarrage.') + '</div>') + '</div>' +
      '<p class="hint">Une valeur saisie est transmise à ' + R.PROVIDERS[p.provider].name + ' et n\'est jamais conservée ici : le site ne garde que son nom et sa date. Personne ne peut la relire, ni membre ni agent. Pour la changer, remplace-la.</p>';
  }
  function envModal(p, v) {
    R.modal({ title: v ? 'Remplacer ' + esc(v.k) : 'Ajouter une variable', html: '<form data-f="env-save" class="stack"><input type="hidden" name="id" value="' + p.id + '"><input type="hidden" name="orig" value="' + esc(v ? v.k : '') + '">' +
      (v ? '<input type="hidden" name="k" value="' + esc(v.k) + '">' : ui.field({ label: 'Nom', name: 'k', value: '', mono: true, required: true, placeholder: 'CLE_API', hint: 'Majuscules, chiffres et tirets bas. Doit commencer par une lettre.' })) +
      '<div class="field"><label for="f-v">' + (v ? 'Nouvelle valeur' : 'Valeur') + '</label><textarea class="inp mono" id="f-v" name="v" rows="3" required autocomplete="off" spellcheck="false"></textarea><p class="hint">' + (v ? 'L\'ancienne valeur est écrasée chez ' : 'Transmise à ') + R.PROVIDERS[p.provider].name + (v ? '.' : ', jamais conservée ici.') + ' Tu ne pourras plus la relire : garde-la dans ton gestionnaire de mots de passe.</p></div>' +
      '<div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">' + (v ? 'Remplacer' : 'Ajouter') + '</button></div></form>' });
  }
  function envGet(p, k) { return p.env.filter(function (v) { return v.k === k; })[0]; }
  R.on('env-add', function (d) { var p = R.project(d.id); if (guard(p)) envModal(p); return false; });
  R.on('env-edit', function (d) { var p = R.project(d.id); if (guard(p)) envModal(p, envGet(p, d.k)); return false; });
  R.on('env-del', function (d) {
    var p = R.project(d.id); if (!guard(p)) return false;
    R.confirm({ title: 'Supprimer ' + esc(d.k) + ' ?', text: 'La variable disparaîtra de ' + esc(p.name) + ' au prochain déploiement. Sa valeur ne pourra pas être récupérée.', ok: 'Supprimer', danger: true, then: function () { p.env = p.env.filter(function (v) { return v.k !== d.k; }); p.envAt = Date.now(); R.audit('env.delete', p.id); R.toast(d.k + ' supprimée'); } });
    return false;
  });
  R.form('env-save', function (d) {
    var p = R.project(d.id); if (!p || !guard(p)) return false;
    var k = d.k.toUpperCase();
    if (!/^[A-Z][A-Z0-9_]*$/.test(k)) { R.toast('Nom invalide : majuscules, chiffres et tirets bas uniquement.', 'bad'); return false; }
    if (!d.v) { R.toast('La valeur ne peut pas être vide.', 'bad'); return false; }
    if (k !== d.orig && envGet(p, k)) { R.toast(k + ' existe déjà dans ce projet.', 'bad'); return false; }
    var v = d.orig && envGet(p, d.orig);
    /* La valeur (d.v) part chez l'hébergeur et n'est pas gardée : on ne note que le nom et la date. */
    if (v) { v.k = k; v.at = Date.now(); } else p.env.push({ k: k, at: Date.now() });
    R.audit('env.set', p.id); R.toast(k + (v ? ' modifiée' : ' ajoutée'));
  });

  // ---------- Domaines
  function tabDomains(p, can) {
    var dom = R.state.settings.domain, c = subCheck(p.sub || p.id, p.id), T = R.type(p), nat = R.nature(p);
    if (!pub(p)) {
      var why = p.always ? T.Le + ' tourne en continu et ouvre lui-même ses connexions (vers Discord, par exemple). Personne n\'a besoin de l\'appeler depuis Internet : pas de sous-domaine, pas de DNS, pas de certificat à gérer.' : 'Ce projet n\'est joignable par personne depuis Internet. Active une adresse si quelqu\'un doit pouvoir l\'ouvrir ou l\'appeler.';
      var cases = [['Interactions HTTP', 'Discord appelle ton bot à chaque commande, au lieu d\'attendre qu\'il reste connecté.'], ['Webhooks', 'Un autre service (GitHub, une boutique, un formulaire) doit prévenir le projet quand il se passe quelque chose.'], ['Tableau de bord', 'Une page de réglages ou de statistiques à ouvrir dans un navigateur.']];
      return '<div class="cols b"><div class="card"><div class="card-head"><h2>Adresse publique</h2><span class="pill off">Pas nécessaire</span></div><p style="margin-bottom:13px">' + why + '</p>' +
        '<button class="btn pri" data-a="dom-enable" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('globe') + 'Activer une adresse publique</button><p class="hint" style="margin-top:13px">Tu choisiras le sous-domaine juste après. Rien ne change tant qu\'il n\'est pas enregistré.</p></div>' +
        '<div class="card"><div class="card-head"><h2>Quand en activer une</h2></div><div class="stack">' + cases.map(function (x) { return '<div><strong>' + x[0] + '</strong><p class="small soft">' + x[1] + '</p></div>'; }).join('') + '</div></div></div>';
    }
    var current = p.sub ? '<div class="card"><div class="card-head" style="min-height:30px"><h2>Adresse publique</h2><span class="pill ' + (p.status === 'off' ? 'off' : 'ok') + '">' + (p.status === 'off' ? 'Service arrêté' : 'Certificat actif') + '</span></div><div class="between flex wrap"><span class="mono trunc" style="font-size:18px">https://' + R.fqdn(p) + '</span><div class="flex"><button class="btn sm" data-a="copy" data-text="https://' + R.fqdn(p) + '">' + R.icon('copy') + 'Copier</button>' + (nat === 'site' ? addrBtn(p, true) : '') + '</div></div><dl class="kv" style="margin-top:13px;padding-top:13px;border-top:1px solid var(--line)"><dt>Pointe vers</dt><dd class="mono">' + esc(dnsTarget(p)) + '</dd><dt>Certificat</dt><dd>Renouvelé automatiquement par Cloudflare</dd>' +
      (p.type === 'Site' ? '<dt>Aperçus de branches</dt><dd>' + (p.previews ? '<span class="mono">' + esc(p.sub) + '-&lt;branche&gt;.' + dom + '</span>' : 'Désactivés') + '</dd>' : '<dt>Sert à</dt><dd>' + (p.type === 'API' ? 'Recevoir les appels des autres programmes' : 'Recevoir les interactions, les webhooks ou afficher un tableau de bord') + '</dd>') + '</dl></div>'
      : '<div class="card">' + ui.empty('globe', 'Pas encore d\'adresse', 'Choisis un sous-domaine : l\'enregistrement DNS et le certificat sont créés pour toi.', '<button class="btn" data-a="dom-disable" data-id="' + p.id + '"' + dis(can) + '>Finalement, pas d\'adresse</button>') + '</div>';
    var form = '<div class="card"><div class="card-head" style="min-height:30px"><h2>' + (p.sub ? 'Changer de sous-domaine' : 'Attribuer un sous-domaine') + '</h2></div><form data-f="dom-save" class="stack"><input type="hidden" name="id" value="' + p.id + '">' +
      ui.field({ label: 'Sous-domaine', name: 'sub', id: 'dom-sub', value: p.sub || p.id, suffix: '.' + dom, input: 'dom-check', disabled: !can, hint: p.sub ? 'L\'ancienne adresse cessera de répondre dès l\'enregistrement.' : c.msg }) +
      '<div class="flex"><button class="btn pri"' + dis(can) + '>' + (p.sub ? 'Changer l\'adresse' : 'Attribuer') + '</button>' + (p.sub ? '<button type="button" class="btn danger" data-a="dom-remove" data-id="' + p.id + '"' + dis(can) + '>Retirer l\'adresse</button>' : '') + '</div></form></div>';
    var dns = p.sub ? '<div class="card flush"><div class="card-head pad" style="padding-bottom:13px;margin:0"><h2>Enregistrement DNS créé pour toi</h2><a class="btn sm ghost" href="#/domaines">Toute la zone</a></div><div class="table-wrap" style="border-top:1px solid var(--line)"><table><thead><tr><th>Type</th><th>Nom</th><th>Cible</th><th>Proxy</th><th class="end">État</th></tr></thead><tbody><tr><td>' + R.tag('CNAME') + '</td><td class="mono">' + esc(p.sub) + '</td><td class="mono">' + esc(dnsTarget(p)) + '</td><td class="soft">Cloudflare</td><td class="end"><span class="pill ok">Propagé</span></td></tr>' +
      (p.provider === 'railway' || p.provider === 'vercel' ? '<tr><td>' + R.tag('TXT') + '</td><td class="mono">_verif.' + esc(p.sub) + '</td><td class="mono">' + R.PROVIDERS[p.provider].name.toLowerCase() + '-verify=' + hash(p.id + p.sub).toString(16) + '</td><td class="soft">—</td><td class="end"><span class="pill ok">Vérifié</span></td></tr>' : '') +
      '</tbody></table></div></div>' : '';
    return '<div class="cols b">' + current + form + '</div>' + dns;
  }
  R.on('dom-enable', function (d) { var p = R.project(d.id); if (!guard(p)) return false; p['public'] = true; R.toast('Adresse publique activée : choisis le sous-domaine', 'info'); });
  R.on('dom-disable', function (d) { var p = R.project(d.id); if (!guard(p)) return false; p['public'] = false; R.toast(p.name + ' reste sans adresse publique'); });
  R.input('dom-check', function (v, el) {
    var id = el.form.querySelector('[name=id]').value, p = R.project(id), s = v.trim().toLowerCase();
    setHint('dom-sub-hint', s === p.sub ? { cls: '', msg: 'C\'est l\'adresse actuelle du projet.' } : subCheck(s, id));
  });
  R.form('dom-save', function (d) {
    var p = R.project(d.id); if (!p || !guard(p)) return false;
    var s = d.sub.toLowerCase(), c = subCheck(s, p.id);
    if (s === p.sub) { R.toast('C\'est déjà l\'adresse du projet.', 'info'); return false; }
    if (!c.ok) { setHint('dom-sub-hint', c); R.toast(c.msg, 'bad'); return false; }
    R.state.holds = R.state.holds.filter(function (h) { return h.sub !== s; });
    p.sub = s; p['public'] = true; p.updated = Date.now(); R.audit('domains.assign', s); R.toast(R.fqdn(p) + ' pointe maintenant vers ' + p.name);
  });
  function release(p) { var old = R.fqdn(p); p.sub = ''; p['public'] = false; R.audit('domains.release', old); R.toast(old + ' est libéré'); }
  R.on('dom-remove', function (d) {
    var p = R.project(d.id); if (!guard(p)) return false;
    R.confirm({ title: 'Retirer ' + R.fqdn(p) + ' ?', text: 'L\'adresse cessera de répondre et redeviendra disponible pour un autre projet. ' + esc(p.name) + ' continuera de tourner sans adresse publique.', ok: 'Retirer', danger: true, then: function () { release(p); } });
    return false;
  });

  // ---------- Réglages
  function tabSettings(p, can) {
    var hostName = R.PROVIDERS[p.provider].name, fits = R.PROVIDERS[p.provider].always;
    return '<div class="cols a"><div class="col">' +
      '<div class="card"><div class="card-head"><h2>Général</h2></div><form data-f="proj-save" class="stack"><input type="hidden" name="id" value="' + p.id + '">' +
      ui.field({ label: 'Nom', name: 'name', value: p.name, required: true, disabled: !can }) + ui.field({ label: 'Description', name: 'desc', value: p.desc, disabled: !can, placeholder: 'Une phrase pour les autres membres' }) +
      '<div class="pair">' + ui.field({ label: 'Branche de production', name: 'branch', value: p.branch, mono: true, required: true, disabled: !can }) + ui.field({ label: 'Commande de build', name: 'build', value: p.build, mono: true, disabled: !can, placeholder: 'détectée automatiquement' }) + '</div>' +
      '<div><button class="btn pri"' + dis(can) + '>Enregistrer</button></div></form></div>' +
      '<div class="card" data-pid="' + p.id + '"><div class="card-head"><h2>Nature du projet</h2>' + ui.seg(['Site', 'API', 'Bot'].map(function (t) { return [t, t]; }), p.type, 'proj-type', ' data-id="' + p.id + '"') + '</div><p class="soft" style="margin-bottom:13px">' + R.type(p).hint + ' Le type règle les deux propriétés ci-dessous, que tu peux ajuster : c\'est d\'elles que dépend ce que la page du projet affiche.</p><div class="stack">' +
      ui.sw({ name: 'public', checked: pub(p), action: 'proj-public', disabled: !can, label: 'Adresse publique', hint: p.sub ? 'Joignable sur ' + R.fqdn(p) + '. Désactiver libère cette adresse.' : 'Un sous-domaine en .' + esc(R.state.settings.domain) + ', pour être ouvert ou appelé depuis Internet.' }) +
      ui.sw({ name: 'always', checked: !!p.always, action: 'proj-always', disabled: !can, label: 'Tourne en continu', hint: fits ? 'Un processus toujours allumé, et pas seulement quand quelqu\'un l\'appelle. Exige un hébergeur qui le permet.' : 'Impossible chez ' + hostName + ', qui ne garde pas de processus allumé. Change d\'abord d\'hébergeur.' }) + '</div></div>' +
      '<div class="card" data-pid="' + p.id + '"><div class="card-head"><h2>Automatismes</h2></div><div class="stack">' +
      ui.sw({ name: 'auto', checked: p.auto, action: 'proj-flag', disabled: !can, label: 'Déployer à chaque push', hint: 'Tout push sur ' + esc(p.branch) + ' lance un déploiement.' }) +
      (p.type === 'Site' ? ui.sw({ name: 'previews', checked: p.previews, action: 'proj-flag', disabled: !can, label: 'Aperçus de branches', hint: 'Chaque autre branche reçoit sa propre adresse temporaire.' }) : '') +
      ui.sw({ name: 'announce', checked: p.announce !== false, action: 'proj-flag', disabled: !can, label: 'Annonces Discord', hint: 'Publie les mises en ligne et les échecs dans #' + esc(R.state.settings.channel) + '.' }) + '</div></div></div>' +
      '<div class="col">' +
      '<div class="card"><div class="card-head"><h2>Hébergeur</h2>' + R.provider(p.provider) + '</div><p class="soft" style="margin-bottom:13px">Le projet tourne chez ' + hostName + '. Changer d\'hébergeur le redéploie ailleurs' + (p.sub ? ' et met l\'adresse à jour' : '') + '.' + (p.always ? ' Comme il tourne en continu, seuls les hébergeurs qui gardent un processus allumé conviennent.' : '') + '</p><button class="btn" data-a="proj-host" data-id="' + p.id + '"' + dis(can && p.status !== 'run') + '>' + R.icon('refresh') + 'Changer d\'hébergeur</button></div>' +
      '<div class="card"><div class="card-head"><h2>Responsable</h2><a class="flex" style="gap:8px" href="#/membres/' + p.owner + '">' + R.avatar(p.owner, 'sm') + esc(R.member(p.owner).name) + '</a></div><p class="soft" style="margin-bottom:13px">Le responsable peut déployer, remplacer les variables et modifier ces réglages.</p><button class="btn" data-a="proj-transfer" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('users') + 'Transférer le projet</button></div>' +
      '<div class="card" style="border-color:var(--bad-soft)"><div class="card-head"><h2>Zone sensible</h2></div><div class="stack-sm">' +
      '<div class="between"><div><strong>' + (p.status === 'off' ? 'Relancer le service' : 'Arrêter le service') + '</strong><p class="small soft">' + (p.status === 'off' ? 'Redéploie la dernière version.' : 'Coupe ' + R.type(p).le + ', garde ' + (p.sub ? 'l\'adresse et ' : '') + 'les réglages.') + '</p></div>' +
      (p.status === 'off' ? '<button class="btn" data-a="proj-deploy" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('play') + 'Relancer</button>' : '<button class="btn" data-a="proj-stop" data-id="' + p.id + '"' + dis(can && p.status !== 'run') + '>' + R.icon('pause') + 'Arrêter</button>') + '</div>' +
      '<div class="msep"></div><div class="between"><div><strong>Supprimer le projet</strong><p class="small soft">Retire le service de ' + hostName + (p.sub ? ' et libère ' + R.fqdn(p) : '') + '. Définitif.</p></div><button class="btn danger" data-a="proj-delete" data-id="' + p.id + '"' + dis(can) + '>' + R.icon('trash') + 'Supprimer</button></div></div></div></div></div>';
  }
  R.form('proj-save', function (d) {
    var p = R.project(d.id); if (!p || !guard(p)) return false;
    if (!d.name) { R.toast('Le nom ne peut pas être vide.', 'bad'); return false; }
    if (!/^[\w./-]+$/.test(d.branch)) { R.toast('Nom de branche invalide.', 'bad'); return false; }
    p.name = d.name; p.desc = d.desc; p.branch = d.branch; p.build = d.build; R.toast('Réglages enregistrés');
  });
  R.on('proj-flag', function (d, el) {
    var p = R.project(el.closest('[data-pid]').dataset.pid); if (!guard(p)) return;
    p[el.name] = el.checked;
    R.toast({ auto: 'Déploiement automatique ', previews: 'Aperçus de branches ', announce: 'Annonces Discord ' }[el.name] + (el.checked ? 'activé' + (el.name === 'auto' ? '' : 's') : 'désactivé' + (el.name === 'auto' ? '' : 's')));
  });
  /* Type et propriétés : un projet qui tourne en continu ne peut pas rester chez un hébergeur qui éteint les processus. */
  function refuseHost(p) { R.toast(R.hostWhy(p.provider) + '. Change d\'abord d\'hébergeur dans la carte « Hébergeur ».', 'bad'); }
  R.on('proj-type', function (d) {
    var p = R.project(d.id), T = R.TYPES[d.v]; if (!T || !guard(p) || p.type === d.v) return false;
    if (T.always && !R.hostFits(p.provider, true)) { R.toast('Un projet de type ' + d.v + ' tourne en continu, et ' + R.hostWhy(p.provider) + '. Change d\'abord d\'hébergeur.', 'bad'); return false; }
    p.type = d.v; p.always = T.always; p['public'] = T['public'] || !!p.sub; if (d.v !== 'Site') p.previews = false;
    R.audit('projects.update', p.id); R.toast('Type du projet : ' + d.v + (p.sub && !T['public'] ? '. L\'adresse actuelle est conservée.' : ''));
  });
  R.on('proj-always', function (d, el) {
    var p = R.project(el.closest('[data-pid]').dataset.pid); if (!guard(p)) return;
    if (el.checked && !R.hostFits(p.provider, true)) { refuseHost(p); return; }
    p.always = el.checked; R.audit('projects.update', p.id); R.toast(el.checked ? p.name + ' tourne maintenant en continu' : p.name + ' démarre maintenant à la demande');
  });
  R.on('proj-public', function (d, el) {
    var p = R.project(el.closest('[data-pid]').dataset.pid); if (!guard(p)) return;
    if (el.checked) { p['public'] = true; R.toast('Adresse publique activée : choisis le sous-domaine', 'info'); R.go('projets/' + p.id + '/domaines'); return false; }
    if (!p.sub) { p['public'] = false; R.toast(p.name + ' n\'a plus d\'adresse publique'); return; }
    el.checked = true;
    R.confirm({ title: 'Retirer ' + R.fqdn(p) + ' ?', text: 'L\'adresse cessera de répondre et redeviendra disponible pour un autre projet. ' + esc(p.name) + ' continuera de tourner sans adresse publique.', ok: 'Retirer', danger: true, then: function () { release(p); } });
    return false;
  });
  R.on('proj-host', function (d) {
    var p = R.project(d.id); if (!guard(p)) return false;
    var hosts = R.state.integrations.filter(function (i) { return i.host && i.status === 'ok' && i.id !== p.provider; }), fit = hosts.filter(function (i) { return R.hostFits(i.id, p.always); });
    R.modal({ title: 'Changer d\'hébergeur', html: fit.length ? '<form data-f="proj-host-save" class="stack"><input type="hidden" name="id" value="' + p.id + '"><p class="soft">' + esc(p.name) + ' tourne chez ' + R.PROVIDERS[p.provider].name + '. Il sera redéployé chez le nouvel hébergeur' + (p.sub ? ', puis ' + R.fqdn(p) + ' basculera dessus sans coupure' : '') + '.</p>' +
      '<div class="field"><label for="f-provider">Nouvel hébergeur</label><select class="inp" id="f-provider" name="provider">' + hosts.map(function (i) { var ok = R.hostFits(i.id, p.always); return '<option value="' + i.id + '"' + (ok ? '' : ' disabled') + (i.id === fit[0].id ? ' selected' : '') + '>' + esc(i.name) + ' · ' + (ok ? R.PROVIDERS[i.id].kind : 'incompatible, ne tourne pas en continu') + '</option>'; }).join('') + '</select>' +
      (fit.length < hosts.length ? '<p class="hint">' + esc(p.name) + ' tourne en continu : les hébergeurs qui éteignent les processus entre deux appels sont grisés.</p>' : '') + '</div>' +
      '<p class="hint">Les variables d\'environnement suivent le projet. L\'ancien service est supprimé une fois le nouveau en ligne.</p><div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri">Déplacer et redéployer</button></div></form>'
      : '<p class="soft">' + (hosts.length ? esc(p.name) + ' tourne en continu, et aucun des autres hébergeurs connectés (' + hosts.map(function (i) { return esc(i.name); }).join(', ') + ') ne garde de processus allumé. Connecte Fly.io ou le Serveur du Royaume, ou désactive « Tourne en continu ».' : 'Aucun autre hébergeur n\'est connecté pour le moment.') + '</p><div class="form-foot"><button type="button" class="btn" data-a="modal-close">Fermer</button><a class="btn pri" href="#/integrations">Voir les intégrations</a></div>' });
    return false;
  });
  R.form('proj-host-save', function (d) {
    var p = R.project(d.id); if (!p || !guard(p) || !R.PROVIDERS[d.provider]) return false;
    if (!R.hostFits(d.provider, p.always)) { R.toast(R.hostWhy(d.provider) + ' : impossible pour un projet qui tourne en continu.', 'bad'); return false; }
    p.provider = d.provider; p.prev = 'ok'; R.actions.deploy(p.id, { msg: 'Déménagement vers ' + R.PROVIDERS[d.provider].name, commit: p.commit || undefined }); R.audit('projects.move', p.id);
    R.toast(p.name + ' déménage chez ' + R.PROVIDERS[d.provider].name, 'info'); R.go('projets/' + p.id);
  });
  R.on('proj-transfer', function (d) {
    var p = R.project(d.id); if (!guard(p)) return false;
    var list = R.state.members.filter(function (m) { return m.role !== 'visiteur' && m.id !== p.owner; });
    R.modal({ title: 'Transférer ' + esc(p.name), html: '<form data-f="proj-transfer-save" class="stack"><input type="hidden" name="id" value="' + p.id + '"><p class="soft">Le nouveau responsable pourra déployer, remplacer les variables et supprimer le projet.' + (R.role() === 'souverain' ? '' : ' Tu perdras ces droits.') + '</p>' +
      ui.select({ label: 'Nouveau responsable', name: 'owner', value: list[0] ? list[0].id : '', options: list.map(function (m) { return [m.id, m.name + ' · ' + R.ROLES[m.role]]; }), hint: 'Seuls les Bâtisseurs et les Souverains peuvent être responsables d\'un projet.' }) +
      '<div class="form-foot" style="margin-top:5px"><button type="button" class="btn" data-a="modal-close">Annuler</button><button class="btn pri"' + dis(list.length) + '>Transférer</button></div></form>' });
    return false;
  });
  R.form('proj-transfer-save', function (d) {
    var p = R.project(d.id), m = R.state.members.filter(function (x) { return x.id === d.owner; })[0];
    if (!p || !m || !guard(p)) return false;
    p.owner = m.id; R.audit('projects.transfer', p.id); R.notify(p.name + ' a été transféré à ' + m.name, 'projets/' + p.id); R.toast(p.name + ' appartient maintenant à ' + m.name);
  });
  R.on('proj-delete', function (d) {
    var p = R.project(d.id); if (!guard(p)) return false;
    R.confirm({ title: 'Supprimer ' + esc(p.name) + ' ?', text: 'Le service sera retiré de ' + R.PROVIDERS[p.provider].name + ', ses ' + R.deploys(p.id).length + ' déploiements et ses ' + p.env.length + ' variables seront effacés' + (p.sub ? ', et ' + R.fqdn(p) + ' sera libéré' : '') + '. Cette action est définitive.', ok: 'Supprimer définitivement', danger: true, require: p.id, then: function () {
      var s = R.state; s.projects = s.projects.filter(function (x) { return x.id !== p.id; }); s.deployments = s.deployments.filter(function (x) { return x.project !== p.id; });
      s.notifications = s.notifications.filter(function (n) { return n.link !== 'projets/' + p.id && !/^deploiements\//.test(n.link || ''); });
      R.audit('projects.delete', p.id); R.toast(p.name + ' a été supprimé'); R.go('projets');
    } });
    return false;
  });

  R.route('projets/:id/:tab?', function (a) {
    var p = R.project(a.id), tab = a.tab || '', t = TABS.filter(function (x) { return x[0] === tab; })[0];
    if (!p || !t) return null;
    var can = R.can('edit', p); cur = tab;
    var body = tab === '' ? tabApercu(p, can) : tab === 'deploiements' ? tabDeploys(p, can) : tab === 'journaux' ? tabLogs(p) : tab === 'variables' ? tabVars(p, can) : tab === 'domaines' ? tabDomains(p, can) : tabSettings(p, can);
    return { title: p.name + (tab ? ' · ' + t[1] : ''), nav: 'projets', crumbs: tab ? [['Projets', '#/projets'], [p.name, '#/projets/' + p.id], [t[1]]] : [['Projets', '#/projets'], [p.name]], html: header(p, can) + body };
  });

  // ---------- Assistant « Nouveau projet »
  var STEPS = ['Dépôt', 'Type et hébergeur', 'Nom et adresse', 'Récapitulatif'];
  function repoOf(r) { return R.REPOS.filter(function (x) { return x.repo === r; })[0]; }
  function hostOk(id) { var i = R.integration(id); return !!i && i.host && i.status === 'ok'; }
  function uniqueId(name) { var base = slug(name) || 'projet', id = base, n = 2; while (R.project(id)) id = base + '-' + n++; return id; }
  /* Choisir un dépôt règle tout le reste par défaut : type détecté, ses deux propriétés, hébergeur conseillé s'il convient. */
  function pickRepo(r, trust) {
    var T = R.TYPES[r.type], short = r.repo.split('/')[1];
    N.repo = r.repo; N.type = r.type; N.pub = T['public']; N.always = T.always;
    N.provider = (trust || hostOk(r.suggest)) && R.hostFits(r.suggest, N.always) ? r.suggest : '';
    N.name = short.split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '); N.sub = slug(short);
  }
  function stepper() {
    return '<ol style="display:flex;gap:8px;list-style:none;padding:0;margin:0 0 13px;flex-wrap:wrap">' + STEPS.map(function (s, i) {
      var st = i < N.step ? 'done' : i === N.step ? 'on' : 'todo';
      var inner = '<span style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:7px;font-weight:600;font-size:13px;background:' + (st === 'on' ? 'var(--gold)' : st === 'done' ? 'var(--ink)' : 'var(--hover)') + ';color:' + (st === 'on' ? '#2b1d00' : st === 'done' ? 'var(--bg)' : 'var(--soft)') + '">' + (st === 'done' ? R.icon('check') : i + 1) + '</span><span style="font-weight:500;color:' + (st === 'todo' ? 'var(--soft)' : 'var(--ink)') + '">' + s + '</span>';
      return '<li style="display:flex;align-items:center;gap:8px"' + (st === 'on' ? ' aria-current="step"' : '') + '>' + (st === 'done' ? '<button type="button" data-a="new-goto" data-v="' + i + '" style="all:unset;display:flex;align-items:center;gap:8px;cursor:pointer">' + inner + '</button>' : inner) + (i < STEPS.length - 1 ? '<span style="width:28px;height:2px;background:' + (i < N.step ? 'var(--ink)' : 'var(--line)') + ';margin:0 5px"></span>' : '') + '</li>';
    }).join('') + '</ol>';
  }
  function stepRepo() {
    var q = N.q.toLowerCase(), list = R.REPOS.filter(function (r) { return !q || (r.repo + ' ' + r.hint).toLowerCase().indexOf(q) > -1; });
    return '<div class="card-head"><h2>Quel dépôt veux-tu mettre en ligne ?</h2><button type="button" class="btn sm ghost" data-a="new-help">Mon dépôt n\'apparaît pas</button></div>' +
      '<input class="inp search" id="new-q" data-i="new-q" value="' + esc(N.q) + '" placeholder="Chercher un dépôt…" aria-label="Chercher un dépôt" style="margin-bottom:13px">' +
      (list.length ? '<div class="stack-sm">' + list.map(function (r) {
        var used = R.state.projects.filter(function (p) { return p.repo === r.repo; })[0];
        return '<button type="button" class="opt ' + (N.repo === r.repo ? 'on' : '') + '" data-a="new-repo" data-v="' + esc(r.repo) + '"' + (used ? ' disabled' : '') + '><div class="between"><strong class="mono" style="font-size:13.5px;display:flex;align-items:center;gap:8px">' + R.icon('git') + esc(r.repo) + '</strong>' + (used ? '<em class="tag" style="font-style:normal">déjà inscrit</em>' : N.repo === r.repo ? R.icon('check') : '') + '</div><span>' + esc(r.hint) + ' · ressemble à ' + (r.type === 'API' ? 'une API' : r.type === 'Bot' ? 'un bot' : 'un site') + '</span></button>';
      }).join('') + '</div>' : ui.empty('search', 'Aucun dépôt trouvé', 'Vérifie l\'orthographe, ou installe l\'application GitHub sur ce dépôt.', '<button type="button" class="btn" data-a="new-help">Comment faire</button>')) +
      '<p class="hint" style="margin-top:13px">Seuls les dépôts où l\'application GitHub du Royaume est installée apparaissent ici.</p>';
  }
  function stepHost() {
    var r = repoOf(N.repo) || {}, hosts = R.state.integrations.filter(function (i) { return i.host; }), dom = R.state.settings.domain;
    var types = '<div class="cols c" style="margin-bottom:13px">' + ['Site', 'API', 'Bot'].map(function (t) {
      return '<button type="button" class="opt ' + (N.type === t ? 'on' : '') + '" data-a="new-type" data-v="' + t + '"><div class="between" style="min-height:26px"><strong>' + t + '</strong>' + (r.type === t ? '<em class="pill info" style="font-style:normal">Détecté</em>' : '') + '</div><span>' + R.TYPES[t].hint + '</span></button>';
    }).join('') + '</div>';
    var flags = '<div class="pair">' + ui.sw({ name: 'pub', checked: N.pub, action: 'new-flag', label: 'Adresse publique', hint: 'Un sous-domaine en .' + esc(dom) + ', pour être ouvert ou appelé depuis Internet.' }) +
      ui.sw({ name: 'always', checked: N.always, action: 'new-flag', label: 'Tourne en continu', hint: 'Un processus toujours allumé, et pas seulement quand quelqu\'un l\'appelle.' }) + '</div>';
    return '<div class="card-head"><h2>Quel genre de projet ?</h2><span class="soft">Détecté dans <span class="mono">' + esc(N.repo) + '</span> : ' + esc(r.hint || '') + '</span></div>' + types + flags +
      '<div class="card-head" style="margin-top:21px"><h2>Où le faire tourner ?</h2>' + (N.always ? '<span class="soft">Seuls les hébergeurs qui gardent un processus allumé conviennent.</span>' : '') + '</div><div class="stack-sm">' + hosts.map(function (i) {
      var ok = i.status === 'ok', fit = R.hostFits(i.id, N.always), sug = r.suggest === i.id;
      var top = '<div class="between" style="min-height:26px"><strong style="display:flex;align-items:center;gap:8px"><i style="width:9px;height:9px;flex:none;background:' + R.PROVIDERS[i.id].color + '"></i>' + esc(i.name) + '</strong>' + (!fit ? '<em class="pill off" style="font-style:normal">Incompatible</em>' : !ok ? '<em class="pill off" style="font-style:normal">Non connecté</em>' : sug ? '<em class="pill info" style="font-style:normal">Conseillé pour ce dépôt</em>' : '') + '</div>';
      if (!fit) return '<div class="opt" style="cursor:default;opacity:.75">' + top + '<span>' + R.PROVIDERS[i.id].kind + '. ' + R.hostWhy(i.id) + ' : impossible pour un projet qui tourne en continu.</span></div>';
      if (!ok) return '<div class="opt" style="cursor:default;opacity:.75">' + top + '<span>' + R.PROVIDERS[i.id].kind + '. ' + (R.can('admin') ? '<a href="#/integrations" style="text-decoration:underline;color:var(--blue)">Connecter dans Intégrations</a>' : 'Demande à un Souverain de le connecter.') + '</span></div>';
      return '<button type="button" class="opt ' + (N.provider === i.id ? 'on' : '') + '" data-a="new-host" data-v="' + i.id + '">' + top + '<span>' + R.PROVIDERS[i.id].kind + '. ' + (i.mode === 'personnel' ? 'Utilise ton compte personnel.' : 'Compte commun du Royaume.') + '</span></button>';
    }).join('') + '</div>';
  }
  function stepAddr() {
    var c = subCheck(N.sub, null), T = R.TYPES[N.type];
    return '<div class="card-head"><h2>' + (N.pub ? 'Nom et adresse' : 'Nom du projet') + '</h2></div><div class="stack">' +
      ui.field({ label: 'Nom du projet', name: 'name', id: 'new-name', value: N.name, input: 'new-name', required: true, hint: 'Tel qu\'il apparaîtra dans la liste des projets.' }) +
      ui.field({ label: 'Description (facultatif)', name: 'desc', id: 'new-desc', value: N.desc, input: 'new-desc', placeholder: 'Une phrase pour les autres membres' }) +
      (N.pub ? '<div class="field"><label for="new-sub">Sous-domaine</label><div class="addon"><input id="new-sub" name="sub" value="' + esc(N.sub) + '" data-i="new-sub" autocomplete="off" placeholder="mon-projet"><span>.' + R.state.settings.domain + '</span></div><p class="hint ' + c.cls + '" id="new-sub-hint">' + esc(c.msg) + '</p></div>' +
        '<div><button type="button" class="btn sm ghost" data-a="new-addr" data-v="">Continuer sans adresse publique</button></div>'
        : '<div class="banner">' + R.icon('globe') + '<span><strong>Pas d\'adresse publique.</strong> ' + (N.always ? T.Le + ' ouvre lui-même ses connexions : personne n\'a besoin de l\'appeler depuis Internet.' : 'Personne ne pourra ouvrir ce projet depuis Internet.') + ' Tu pourras en ajouter une plus tard dans l\'onglet Domaines.</span><button type="button" class="btn sm" data-a="new-addr" data-v="1">Ajouter une adresse</button></div>') + '</div>';
  }
  function typeLine() { return esc(N.type) + ' · ' + (N.always ? 'tourne en continu' : 'démarre à la demande'); }
  function stepRecap() {
    var name = N.name.trim(), host = R.PROVIDERS[N.provider].name;
    return '<div class="card-head"><h2>Tout est prêt</h2></div><dl class="kv" style="margin-bottom:13px"><dt>Nom</dt><dd><strong>' + esc(name) + '</strong></dd><dt>Dépôt</dt><dd class="mono">' + esc(N.repo) + '</dd><dt>Type</dt><dd>' + typeLine() + '</dd><dt>Hébergeur</dt><dd>' + R.provider(N.provider) + '</dd><dt>Adresse</dt><dd>' + (N.pub ? '<span class="mono">https://' + esc(N.sub) + '.' + R.state.settings.domain + '</span>' : 'Aucune, pas nécessaire') + '</dd><dt>Responsable</dt><dd>' + esc(R.me().name) + '</dd></dl>' +
      '<div class="card-title" style="margin-bottom:8px">Ce qui va se passer</div><div class="steps">' + ['Création du service chez ' + host, 'Premier build depuis la branche main', N.pub ? 'Création de l\'enregistrement DNS et du certificat' : 'Aucun DNS ni certificat : le projet n\'a pas d\'adresse publique', N.always ? 'Démarrage du processus, qui reste allumé chez ' + host : 'Mise en ligne : le projet démarre à chaque visite', 'Annonce dans #' + esc(R.state.settings.channel) + ' sur Discord', 'Ensuite, chaque push sur main redéploie tout seul'].map(function (t) { return '<div class="step todo" style="color:var(--ink)"><i></i>' + t + '</div>'; }).join('') + '</div>';
  }
  function stepValid() {
    if (N.step === 0) return N.repo ? '' : 'Choisis un dépôt pour continuer.';
    if (N.step === 1) return !hostOk(N.provider) ? 'Choisis un hébergeur connecté pour continuer.' : R.hostFits(N.provider, N.always) ? '' : R.hostWhy(N.provider) + '. Choisis-en un autre.';
    if (N.step === 2) { if (!N.name.trim()) return 'Donne un nom au projet.'; if (!N.pub) return ''; var c = subCheck(N.sub, null); return c.ok ? '' : c.msg; }
    return '';
  }
  function dropHost() { if (N.provider && !R.hostFits(N.provider, N.always)) { R.toast(R.hostWhy(N.provider) + ' : choisis un autre hébergeur.', 'info'); N.provider = ''; } }
  R.input('new-q', function (v) { N.q = v; return true; });
  R.input('new-name', function (v) { N.name = v; });
  R.input('new-desc', function (v) { N.desc = v; });
  R.input('new-sub', function (v, el) { N.sub = v.trim().toLowerCase(); if (el.value !== N.sub) el.value = N.sub; setHint('new-sub-hint', subCheck(N.sub, null)); });
  R.on('new-repo', function (d) { var r = repoOf(d.v); if (!r) return false; pickRepo(r); });
  R.on('new-type', function (d) { var T = R.TYPES[d.v]; if (!T) return false; N.type = d.v; N.pub = T['public']; N.always = T.always; dropHost(); });
  R.on('new-flag', function (d, el) { N[el.name] = el.checked; dropHost(); });
  R.on('new-addr', function (d) { N.pub = !!d.v; });
  R.on('new-host', function (d) { if (hostOk(d.v) && R.hostFits(d.v, N.always)) N.provider = d.v; });
  R.on('new-goto', function (d) { N.step = Math.min(N.step, +d.v); });
  R.on('new-prev', function () { N.step = Math.max(0, N.step - 1); });
  R.on('new-next', function () { var err = stepValid(); if (err) { R.toast(err, 'bad'); return false; } N.step = Math.min(3, N.step + 1); });
  R.on('new-cancel', function () { N = R.local.nouveau = fresh(); R.go('projets'); return false; });
  R.on('new-help', function () {
    R.modal({ title: 'Mon dépôt n\'apparaît pas', wide: true, html: '<p class="soft" style="margin-bottom:13px">Le Royaume ne voit que les dépôts où tu as installé son application GitHub. Elle lit le code et reçoit les push, rien d\'autre.</p><div class="steps" style="margin-bottom:13px">' + ['Ouvre la page de l\'application GitHub « Le Royaume ».', 'Clique sur Installer, puis choisis ton compte ou ton organisation.', 'Sélectionne « Uniquement certains dépôts » et coche celui à déployer.', 'Reviens ici : le dépôt apparaît dans la liste.'].map(function (t, i) { return '<div class="step" style="align-items:flex-start"><span class="mono soft" style="width:16px">' + (i + 1) + '.</span><span>' + t + '</span></div>'; }).join('') + '</div>' + ui.code('https://github.com/apps/le-royaume/installations/new') + '<p class="hint" style="margin-top:8px">Lien d\'exemple : l\'application n\'existe pas encore. Tu peux retirer l\'accès à tout moment depuis les réglages de ton compte GitHub.</p><div class="form-foot"><button type="button" class="btn pri" data-a="modal-close">J\'ai compris</button></div>' });
    return false;
  });
  R.on('new-create', function () {
    if (!R.can('create')) { R.toast('Seuls les Bâtisseurs peuvent créer un projet.', 'bad'); return false; }
    for (var i = 0; i < 3; i++) { var keep = N.step; N.step = i; var err = stepValid(); N.step = keep; if (err) { N.step = i; R.toast(err, 'bad'); return; } }
    var s = R.state, r = repoOf(N.repo) || {}, name = N.name.trim(), id = uniqueId(name), now = Date.now(), sub = N.pub ? N.sub : '';
    s.projects.push({ id: id, name: name, desc: N.desc.trim(), provider: N.provider, type: N.type, 'public': N.pub, always: N.always, sub: sub, status: 'off', prev: 'ok', owner: s.me, repo: N.repo, branch: 'main', build: r.build || '', auto: true, previews: !!s.settings.previewsDefault && N.type === 'Site' && N.pub, env: [], created: now, updated: now, commit: '' });
    if (sub) s.holds = s.holds.filter(function (h) { return h.sub !== sub; });
    R.actions.deploy(id, { msg: 'Premier déploiement' }); R.audit('projects.create', id);
    R.toast(name + ' est créé, premier déploiement lancé', 'info');
    N = R.local.nouveau = fresh(); R.go('projets/' + id);
  });

  R.route('nouveau', function () {
    var crumbs = [['Projets', '#/projets'], ['Nouveau projet']];
    if (!R.can('create')) return { title: 'Nouveau projet', nav: 'projets', crumbs: crumbs, html: ui.head('Nouveau projet') + '<div class="card">' + ui.empty('shield', 'Réservé aux Bâtisseurs', 'Ton rôle actuel, ' + R.ROLES[R.role()] + ', permet de consulter les projets mais pas d\'en créer. Demande le rôle Bâtisseur sur le serveur Discord.', '<a class="btn pri" href="#/projets">Retour aux projets</a>') + '</div>' };
    if (N.step > 0 && !N.repo) N.step = 0;
    var body = [stepRepo, stepHost, stepAddr, stepRecap][N.step](), last = N.step === 3, named = N.step > 1;
    var call = 'projects.create { "depot": "' + (N.repo || 'toi/ton-depot') + '"' + (N.repo ? ', "type": "' + N.type.toLowerCase() + '"' : '') + (N.provider ? ', "hebergeur": "' + N.provider + '"' : '') + (named && N.pub && N.sub ? ', "sousDomaine": "' + N.sub + '"' : '') + ' }';
    var side = '<div class="card" style="flex:1"><div class="card-head"><h2>Ton projet</h2></div><dl class="kv"><dt>Dépôt</dt><dd class="mono">' + esc(N.repo || '—') + '</dd><dt>Type</dt><dd>' + (N.repo ? typeLine() : '—') + '</dd><dt>Hébergeur</dt><dd>' + (N.provider ? R.provider(N.provider) : '—') + '</dd><dt>Nom</dt><dd>' + esc(named && N.name ? N.name : '—') + '</dd><dt>Adresse</dt><dd>' + (N.repo && !N.pub ? 'Aucune, pas nécessaire' : named && N.sub ? '<span class="mono">' + esc(N.sub) + '.' + R.state.settings.domain + '</span>' : '—') + '</dd><dt>Branche</dt><dd class="mono">main</dd><dt>Responsable</dt><dd>' + esc(R.me().name) + '</dd><dt>Déploiement</dt><dd>À chaque push</dd></dl></div>' +
      '<div class="card gold" style="flex:none"><div class="card-head" style="margin-bottom:8px"><h2>Plus vite avec ton agent</h2></div><p class="small" style="color:var(--gold-ink);margin-bottom:8px">Cet assistant correspond à un seul appel d\'outil.' + (N.repo && !N.pub ? ' Sans « sousDomaine », le projet est créé sans adresse.' : '') + '</p>' + ui.code(call) + '</div>';
    return { title: 'Nouveau projet', nav: 'projets', crumbs: crumbs, html:
      ui.head('Nouveau projet', 'Quatre étapes, moins d\'une minute. Rien n\'est créé avant la dernière.') + stepper() +
      '<div class="cols a"><div class="card" style="display:flex;flex-direction:column"><div style="flex:1">' + body + '</div><div class="between" style="margin-top:21px;padding-top:13px;border-top:1px solid var(--line)"><div class="flex"><button type="button" class="btn ghost" data-a="new-cancel">Annuler</button></div><div class="flex">' +
      (N.step > 0 ? '<button type="button" class="btn" data-a="new-prev">' + R.icon('back') + 'Retour</button>' : '') +
      (last ? '<button type="button" class="btn gold" data-a="new-create">' + R.icon('up') + 'Créer et déployer</button>' : '<button type="button" class="btn pri" data-a="new-next">Continuer' + R.icon('chev') + '</button>') + '</div></div></div><div class="col">' + side + '</div></div>' };
  });

})();
