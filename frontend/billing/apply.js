#!/usr/bin/env node
/* eslint-disable */
/* ============================================================================
   Fondeo · assemblage des écrans Facturation + Recharge dans frontend/index.html
   ----------------------------------------------------------------------------
   Applique la refonte Facturation (plans, abonnement, paiement confirmé, route
   /billing) et la recharge du portefeuille revendeur (#/wallet/recharge) décrite
   dans la PR « feat/billing-pages ». Si l'assemblage Topups + Réglages de la PR
   « feat/topups-pages » n'est pas encore posé, il est exécuté d'abord : la
   refonte Facturation réutilise ses composants CSS (ohero, es, skl-rows, seg)
   et sa bibliothèque d'icônes Keyline (ki()).

   Chaque modification est ancrée : le script s'arrête avec un message clair
   si une ancre attendue est introuvable ou présente en double exemplaire.
   Aucune regex fragile : uniquement des remplacements exacts.

   Usage (à la racine du dépôt) :
       node frontend/billing/apply.js

   Icônes Keyline additionnelles : tracés de l'ensemble Iconify « keyline-icons »
   (canal officiel listé par keylineicons.com, licence MIT), lus depuis le cache
   frontend/billing/icons.json — réponse brute de l'API, commitée pour un run
   reproductible sans réseau.
   ========================================================================== */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var spawnSync = require('child_process').spawnSync;

var BILLING = __dirname;
var REPO = path.join(BILLING, '..', '..');
var TARGET = path.join(REPO, 'frontend', 'index.html');
var TOPUPS_APPLY = path.join(REPO, 'frontend', 'topups', 'apply.js');

/* Tracés demandés en plus des 39 déjà servis par la PR Topups. */
var ICONS_B = ['credit-card', 'lock', 'sliders-horizontal', 'coins', 'circle-plus', 'zap', 'receipt'];

function die(msg) { console.error('apply-billing: ' + msg); process.exit(1); }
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

/* ------------------------------------------------------------------ étapes --- */
function keylineBlock(bodies) {
  var lines = [];
  lines.push('  /* icônes Keyline additionnelles (écrans Facturation / recharge) —');
  lines.push('     tracés officiels keylineicons.com via l’ensemble Iconify, cachés dans');
  lines.push('     frontend/billing/icons.json pour un assemblage hors ligne. */');
  lines.push('  var KEYLINE_B = {');
  ICONS_B.slice().sort().forEach(function (name) {
    var body = String(bodies[name]).replace(/\n/g, ' ');
    lines.push("    '" + name + "': '" + body + "',");
  });
  lines.push('  };');
  lines.push('  Object.assign(KEYLINE, KEYLINE_B);');
  return lines.join('\n');
}

function readIconBodies() {
  var cache = path.join(BILLING, 'icons.json');
  var txt = read(cache);
  var data;
  try { data = JSON.parse(txt); } catch (e) { die('icons.json illisible.'); }
  var bodies = (data && data.icons) || {};
  var missing = ICONS_B.filter(function (n) { return !bodies[n] || !bodies[n].body; });
  if (missing.length) die('icônes absentes du cache : ' + missing.join(', '));
  var out = {};
  ICONS_B.forEach(function (n) { out[n] = bodies[n].body; });
  return out;
}

function applyBilling(html, keyline) {
  /* 1. section CSS Facturation + Recharge, en fin de feuille du panel */
  var css = read(path.join(BILLING, 'css_billing.txt'));
  html = replaceOnce(html,
    '.tstats--page { margin-bottom: 1.3rem; }\n</style>',
    '.tstats--page { margin-bottom: 1.3rem; }\n' + css + '</style>', 'section CSS');

  /* 2. icônes Keyline additionnelles, après la fonction ki() de la PR Topups */
  var kiFn =
    '  function ki(n, size) {\n' +
    "    return '<svg class=\"ki\" viewBox=\"0 0 24 24\" width=\"' + (size || 18) + '\" height=\"' + (size || 18) + '\" aria-hidden=\"true\" focusable=\"false\">' + (KEYLINE[n] || '') + '</svg>';\n" +
    '  }';
  html = replaceOnce(html, kiFn, kiFn + '\n' + keyline + '\n', 'icônes Keyline B');

  /* 3. écran recharge dans SCREENS */
  html = replaceOnce(html,
    "    'wallet': { auth: 'session', render: screenWallet },",
    "    'wallet': { auth: 'session', render: screenWallet },\n" +
    "    'wallet.recharge': { auth: 'session', render: screenWalletRecharge },", 'SCREENS recharge');

  /* 4. routes : /billing (alias abonnement) et /wallet/recharge */
  html = replaceOnce(html,
    "    [/^\\/billing\\/success$/, 'billing.success', []],",
    "    [/^\\/billing\\/success$/, 'billing.success', []],\n" +
    "    [/^\\/billing$/, 'billing.subscription', []],", 'route /billing');
  html = replaceOnce(html,
    "    [/^\\/wallet$/, 'wallet', []],",
    "    [/^\\/wallet$/, 'wallet', []],\n" +
    "    [/^\\/wallet\\/recharge$/, 'wallet.recharge', []],", 'route /wallet/recharge');

  /* 5. lien « Recharger » dans l'en-tête du portefeuille */
  html = replaceOnce(html,
    "      phead('Portefeuille', 'Solde prépayé, dépôts et journal des mouvements.', '<a class=\"btn btn--ghost btn--sm\" href=\"#/orders/new\">Nouvelle commande</a>') +",
    "      phead('Portefeuille', 'Solde prépayé, dépôts et journal des mouvements.', '<a class=\"btn btn--primary btn--sm\" href=\"#/wallet/recharge\">Recharger</a><a class=\"btn btn--ghost btn--sm\" href=\"#/orders/new\">Nouvelle commande</a>') +",
    'phead Portefeuille');

  /* 6. les trois écrans Facturation remplacés, la recharge insérée
     (fin d'ancre sans indentation : le texte d'origine est conservé tel quel
     dans html.slice(j), il n'est jamais réinséré manuellement) */
  var SCREENS = [
    ['new_plans.js', 'function screenPlans(', 'function screenSubscription(', true],
    ['new_subscription.js', 'function screenSubscription(', 'function screenBillingSuccess(', true],
    ['new_success.js', 'function screenBillingSuccess(', '/* ================================================================ écrans : admin === */', true],
    ['new_recharge.js', 'function screenAdminInvitations(', null, false]
  ];
  SCREENS.forEach(function (step) {
    var file = step[0], startM = step[1], endM = step[2], indent = step[3];
    var i = html.indexOf(startM);
    if (i < 0) die('début d\'écran introuvable : ' + startM);
    var j = endM ? html.indexOf(endM, i + 1) : i;
    if (endM && j < 0) die('fin d\'écran introuvable : ' + endM);
    var code = read(path.join(BILLING, file)).replace(/\s+$/, '');
    if (indent) code = indent2(code);
    html = html.slice(0, i) + code + '\n\n  ' + html.slice(j);
    console.log('écran appliqué : ' + file);
  });
  return html;
}

/* -------------------------------------------------------------------- main --- */
var original = read(TARGET);
if (original.indexOf('function screenWalletRecharge(') >= 0) {
  die('les écrans Facturation + Recharge semblent déjà appliqués à frontend/index.html.');
}

/* la refonte réutilise les composants de la PR Topups : son assemblage doit
   être posé d'abord (délégation en sous-processus, cache icônes local). */
if (original.indexOf('function ki(n, size)') < 0) {
  console.log('assemblage Topups absent : exécution de frontend/topups/apply.js d’abord.');
  var r = spawnSync(process.execPath, [TOPUPS_APPLY], { stdio: 'inherit' });
  if (r.status !== 0) die('l’assemblage Topups a échoué — voir le message ci-dessus.');
}

var html = read(TARGET);
html = applyBilling(html, keylineBlock(readIconBodies()));
fs.writeFileSync(TARGET, html, 'utf8');

var sha = crypto.createHash('sha256').update(html, 'utf8').digest('hex');
console.log('frontend/index.html réécrit : ' + html.length + ' caractères');
console.log('sha256 : ' + sha);
