#!/usr/bin/env node
/* eslint-disable */
/* ============================================================================
   Fondeo · assemblage des écrans Topups + Réglages dans frontend/index.html
   ----------------------------------------------------------------------------
   Applique la refonte Topups (catalogue, vérifications, commandes, nouvelle
   commande, détail commande) puis Réglages (profil, organisation, clés API,
   usage d'une clé) décrite dans la PR « feat/topups-pages ».

   Chaque modification est ancrée : le script s'arrête avec un message clair
   si une ancre attendue est introuvable ou présente en double exemplaire.
   Aucune regex fragile : uniquement des remplacements exacts.

   Usage (à la racine du dépôt, Node 18+ requis pour fetch) :
       node frontend/topups/apply.js

   Les tracés d'icônes Keyline proviennent de l'ensemble Iconify
   « keyline-icons » (canal officiel listé par keylineicons.com, licence MIT) ;
   en cas d'absence de réseau, placer un fichier icons.json contenant la
   réponse de l'API à côté de ce script.
   ========================================================================== */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var TOPUPS = __dirname;
var REPO = path.join(TOPUPS, '..', '..');
var TARGET = path.join(REPO, 'frontend', 'index.html');

/* SHA-256 du fichier attendu après assemblage sur la base de référence.
   Base actuelle : main 0d33eed4 (7de3ed2 sur frontend/index.html, retour
   Graphite du landing ; les écrans du panel sont inchangés). Référence :
   8b225c10…, vérifiée par un passage Playwright des 9 écrans (zéro erreur
   console, zéro débordement à 390 px). Ancienne base (main 830b5a6) :
   31cb7e1b…. Si la base a bougé depuis, l'assemblage réussit quand même
   mais le résumé affiché diffère : relire le diff avant de commit. */
var EXPECTED_SHA256 = '8b225c1062236ca55b49c8c26138233c35d47ab58ca3a5c949fd0ecbf033e6fb';

/* Icônes réellement utilisées : sidebar + les 5 écrans Topups + les 4 écrans
   Réglages (toutes dans l'ensemble keyline-icons d'Iconify). */
var ICONS = ['home', 'grid-2x2', 'search', 'box', 'wallet', 'bolt', 'calendar', 'settings', 'log-out',
  'tag', 'arrow-right', 'arrow-left', 'shopping-bag', 'shopping-cart',
  'user', 'server', 'circle-check', 'circle-x', 'plus', 'minus', 'package', 'file-text',
  'send', 'key', 'copy', 'check', 'refresh-cw', 'package-check', 'package-x', 'clock',
  'users', 'gamepad', 'pin', 'mail', 'shield-check', 'trending-up', 'arrow-up-right', 'x', 'circle-alert'];

function die(msg) { console.error('apply-topups: ' + msg); process.exit(1); }
function read(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch (e) { die('impossible de lire ' + p); }
}
function replaceOnce(hay, needle, repl, what) {
  var n = hay.split(needle).length - 1;
  if (n !== 1) die('ancre « ' + what + ' » attendue 1 fois, trouvée ' + n + ' fois.');
  return hay.replace(needle, repl);
}
function indent2(s) {
  return s.split('\n').map(function (ln) { return ln.trim() ? '  ' + ln : ln; }).join('\n');
}

/* ---------------------------------------------------------------- Keyline --- */
function keylineBlock(bodies) {
  var lines = [];
  lines.push('  /* ------------------------------------------------- icônes Keyline (MIT) ---');
  lines.push("     Tracés SVG officiels de keylineicons.com (grille 24x24, style");
  lines.push("     stroke), servis inline pour le panel sans dépendance. Récupérés via");
  lines.push("     l'ensemble Iconify « keyline-icons » listé par keylineicons.com. */");
  lines.push('  var KEYLINE = {');
  var names = ICONS.slice().sort();
  names.forEach(function (name) {
    var body = String(bodies[name]).replace(/\n/g, ' ');
    lines.push("    '" + name + "': '" + body + "',");
  });
  lines.push('  };');
  lines.push('  function ki(n, size) {');
  lines.push('    return \'<svg class="ki" viewBox="0 0 24 24" width="\' + (size || 18) + \'" height="\' + (size || 18) + \'" aria-hidden="true" focusable="false">\' + (KEYLINE[n] || \'\') + \'</svg>\';');
  lines.push('  }');
  return lines.join('\n');
}

function fetchIconBodies() {
  var cache = path.join(TOPUPS, 'icons.json');
  var raw = fs.existsSync(cache) ? Promise.resolve(read(cache)) : null;
  if (!raw) {
    if (typeof fetch !== 'function') die('fetch indisponible (Node < 18) et aucun icons.json en cache.');
    raw = fetch('https://api.iconify.design/keyline-icons.json?icons=' + ICONS.join(','))
      .then(function (r) { if (!r.ok) die('Iconify a répondu ' + r.status + '.'); return r.text(); });
  }
  return raw.then(function (txt) {
    var data;
    try { data = JSON.parse(txt); } catch (e) { die('icons.json illisible.'); }
    var bodies = (data && data.icons) || {};
    var missing = ICONS.filter(function (n) { return !bodies[n] || !bodies[n].body; });
    if (missing.length) die('icônes absentes de la réponse : ' + missing.join(', '));
    var out = {};
    ICONS.forEach(function (n) { out[n] = bodies[n].body; });
    return out;
  });
}

/* ------------------------------------------------------------------ étapes --- */
function applyChrome(html, keyline) {
  /* 1. sections CSS Topups puis Réglages, insérées en fin de feuille du panel
     (le fichier se termine par un passage à la ligne : il colle tel quel au </style>) */
  var css = read(path.join(TOPUPS, 'css_topups.txt')) + read(path.join(TOPUPS, 'css_settings.txt'));
  var cssAnchor = '.cta .cta-beta-btn { width: 100%; justify-content: space-between; }\n</style>';
  html = replaceOnce(html, cssAnchor,
    '.cta .cta-beta-btn { width: 100%; justify-content: space-between; }\n' + css + '</style>', 'section CSS');

  /* 2. bibliothèque Keyline + ki(), après les badges */
  var badgeAnchor = '  function depositBadge(s) { return badge(s, DEPOSIT_STATUS); }\n';
  html = replaceOnce(html, badgeAnchor, badgeAnchor + '\n' + keyline + '\n', 'bibliothèque Keyline');

  /* 3. icônes de la sidebar : mêmes clés, tracés Keyline */
  html = replaceOnce(html,
    "  var SIDE_ICONS = {\n" +
    "    home: '<path d=\"M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z\"/>',\n" +
    "    box: '<path d=\"M4 13.5 6.2 6a1.5 1.5 0 0 1 1.4-1h8.8a1.5 1.5 0 0 1 1.4 1l2.2 7.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z\"/><path d=\"M4 13.5h4.5l1 2h5l1-2H20\"/>',\n" +
    "    grid: '<rect x=\"4\" y=\"4\" width=\"7\" height=\"7\" rx=\"2\"/><rect x=\"13\" y=\"4\" width=\"7\" height=\"7\" rx=\"2\"/><rect x=\"4\" y=\"13\" width=\"7\" height=\"7\" rx=\"2\"/><rect x=\"13\" y=\"13\" width=\"7\" height=\"7\" rx=\"2\"/>',\n" +
    "    cal: '<rect x=\"4\" y=\"5.5\" width=\"16\" height=\"14.5\" rx=\"2.5\"/><path d=\"M4 10h16M8.5 3.5v4M15.5 3.5v4\"/>',\n" +
    "    gear: '<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6\"/>',\n" +
    "    search: '<circle cx=\"11\" cy=\"11\" r=\"5.5\"/><path d=\"M15.5 15.5 20 20\"/>',\n" +
    "    bolt: '<path d=\"M13 3.5 5.5 13.5h5L11 20.5l7.5-10h-5z\"/>',\n" +
    "    wallet: '<rect x=\"3.5\" y=\"6\" width=\"17\" height=\"12.5\" rx=\"2.5\"/><path d=\"M3.5 10.5h17M15.5 13.5h2\"/>',\n" +
    "    out: '<path d=\"M15 4.5h3.5A1.5 1.5 0 0 1 20 6v12a1.5 1.5 0 0 1-1.5 1.5H15\"/><path d=\"M10 8l-4 4 4 4M6 12h9\"/>'\n" +
    "  };",
    "  /* Icônes de la sidebar : mêmes clés, tracés Keyline (keylineicons.com, MIT) */\n" +
    "  var SIDE_ICONS = {\n" +
    "    home: KEYLINE.home, box: KEYLINE.box, grid: KEYLINE['grid-2x2'],\n" +
    "    cal: KEYLINE.calendar, gear: KEYLINE.settings, search: KEYLINE.search,\n" +
    "    bolt: KEYLINE.bolt, wallet: KEYLINE.wallet, out: KEYLINE['log-out']\n" +
    "  };", 'SIDE_ICONS');

  /* 4. sideItems : marqueur de groupe Topups */
  html = replaceOnce(html,
    "  function sideItems() {\n" +
    "    var items = [\n" +
    "      { href: '#/dashboard', label: 'Tableau de bord', icon: 'home' },\n" +
    "      { href: '#/catalog', label: 'Catalogue', icon: 'grid' },",
    "  function sideItems() {\n" +
    "    /* Le bloc « Topups » regroupe les écrans de recharge du revendeur :\n" +
    "       catalogue, vérifications de pseudo et commandes (panel.v2.json). */\n" +
    "    var items = [\n" +
    "      { href: '#/dashboard', label: 'Tableau de bord', icon: 'home' },\n" +
    "      { grp: 'Topups' },\n" +
    "      { href: '#/catalog', label: 'Catalogue', icon: 'grid' },",
    'sideItems (groupe Topups)');

  /* 5. la pilule du header ignore les étiquettes de groupe */
  html = replaceOnce(html,
    "        window.FondeoMenu.setLinks(sideItems().map(function (it) {\n" +
    "          return { href: it.href, label: it.label };\n" +
    "        }));",
    "        window.FondeoMenu.setLinks(sideItems().filter(function (it) { return !!it.href; }).map(function (it) {\n" +
    "          return { href: it.href, label: it.label };\n" +
    "        }));", 'FondeoMenu.setLinks');

  /* 6. clé de rendu de la sidebar */
  html = replaceOnce(html,
    "    var itemsKey = JSON.stringify(items.map(function (i) { return i.href + i.label; }));",
    "    var itemsKey = JSON.stringify(items.map(function (i) { return i.href || ('grp:' + i.grp); }));",
    'itemsKey');

  /* 7. rendu des groupes dans la sidebar */
  html = replaceOnce(html,
    "      var logoutItem = $('#side-logout');\n" +
    "      items.forEach(function (it, i) {\n" +
    "        var a = document.createElement('a');\n" +
    "        a.className = 'it';\n" +
    "        a.href = it.href;\n" +
    "        a.dataset.i = i;\n" +
    "        a.innerHTML = '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\">' + SIDE_ICONS[it.icon] + '</svg><span class=\"lb\">' + esc(it.label) + '</span>';\n" +
    "        list.insertBefore(a, logoutItem);\n" +
    "      });",
    "      var logoutItem = $('#side-logout');\n" +
    "      items.forEach(function (it, i) {\n" +
    "        if (it.grp) {\n" +
    "          /* étiquette de groupe (ex. Topups) : libellé discret qui se replie\n" +
    "             avec le rail, porteur de la classe .lb partagée */\n" +
    "          var g = document.createElement('span');\n" +
    "          g.className = 'lb grp';\n" +
    "          g.textContent = it.grp;\n" +
    "          list.insertBefore(g, logoutItem);\n" +
    "          return;\n" +
    "        }\n" +
    "        var a = document.createElement('a');\n" +
    "        a.className = 'it';\n" +
    "        a.href = it.href;\n" +
    "        a.dataset.i = i;\n" +
    "        a.innerHTML = '<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\">' + SIDE_ICONS[it.icon] + '</svg><span class=\"lb\">' + esc(it.label) + '</span>';\n" +
    "        list.insertBefore(a, logoutItem);\n" +
    "      });", 'rendu des groupes');

  /* 8. état actif calculé sur les liens uniquement */
  html = replaceOnce(html,
    "    /* état actif selon la route courante */\n" +
    "    var activeIdx = 0;\n" +
    "    items.forEach(function (it, i) {",
    "    /* état actif selon la route courante — les liens seuls, hors étiquettes\n" +
    "       de groupe, pour garder la correspondance avec les index des .it */\n" +
    "    var activeIdx = 0;\n" +
    "    items.filter(function (it) { return !!it.href; }).forEach(function (it, i) {",
    'activeIdx');

  return html;
}

var SCREENS = [
  ['new_catalog.js', 'function screenCatalog(', 'function bindPagination(', ''],
  ['new_playerchecks.js', 'function screenPlayerChecks(', 'function screenOrders(', 'commandes'],
  ['new_orders.js', 'function screenOrders(', 'function screenOrderNew(', ''],
  ['new_ordernew.js', 'function screenOrderNew(', 'function screenOrderDetail(', ''],
  ['new_orderdetail.js', 'function screenOrderDetail(', 'function screenProfile(', 'réglages'],
  ['new_profile.js', 'function screenProfile(', 'function screenOrganization(', ''],
  ['new_organization.js', 'function screenOrganization(', 'function screenApiKeys(', ''],
  ['new_apikeys.js', 'function screenApiKeys(', 'function screenApiKeyUsage(', ''],
  ['new_apikeyusage.js', 'function screenApiKeyUsage(',
    '/* ========================================================= écrans : facturation === */', '']
];
var SECTION_TAILS = {
  'commandes': '/* =============================================================== écrans : commandes === */\n  ',
  'réglages': '/* ========================================================= écrans : réglages === */\n  '
};

function applyScreens(html) {
  SCREENS.forEach(function (step) {
    var file = step[0], startM = step[1], endM = step[2], tailKey = step[3];
    var i = html.indexOf(startM);
    if (i < 0) die('début d\'écran introuvable : ' + startM);
    var j = html.indexOf(endM, i + 1);
    if (j < 0) die('fin d\'écran introuvable : ' + endM);
    var code = indent2(read(path.join(TOPUPS, file)).replace(/\s+$/, ''));
    var tail = SECTION_TAILS[tailKey] || '';
    html = html.slice(0, i) + code + '\n\n  ' + tail + html.slice(j);
    console.log('écran appliqué : ' + file);
  });
  return html;
}

/* -------------------------------------------------------------------- main --- */
var original = read(TARGET);
if (original.indexOf('function ki(n, size)') >= 0) {
  die('les écrans Topups + Réglages semblent déjà appliqués à frontend/index.html.');
}

fetchIconBodies().then(function (bodies) {
  var html = applyChrome(original, keylineBlock(bodies));
  html = applyScreens(html);
  fs.writeFileSync(TARGET, html, 'utf8');

  var sha = crypto.createHash('sha256').update(html, 'utf8').digest('hex');
  console.log('frontend/index.html réécrit : ' + html.length + ' caractères');
  console.log('sha256 : ' + sha);
  if (sha === EXPECTED_SHA256) console.log('résumé identique à la référence de la PR : rien d\'autre à vérifier.');
  else console.log('attention : résumé différent de la référence (' + EXPECTED_SHA256 + ').\n' +
    'La base a probablement évolué depuis : relisez le diff avant de commit.');
}).catch(function (e) { die(e && e.message ? e.message : String(e)); });
