function screenPlayerChecks(view, route, seq) {
    var ui = { page: 1 };
    view.innerHTML =
      phead('Vérifications de pseudo', 'Confirmez le joueur avant l’envoi (cache + quota).') +
      '<div id="pc-gate"></div>' +
      '<div class="card"><h3 class="card__title">Vérifier un joueur</h3>' +
      '<form id="pc-form" novalidate><div class="fgrid">' +
      '<div id="pc-game-slot"></div>' +
      '<label class="field has-ico"><span class="field__label">Player ID <span class="field__req">*</span></span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('user') + '</span>' +
      '<input id="f-playerId" name="playerId" type="text" required minlength="3" maxlength="64" placeholder="ex. 12345678"></span>' +
      '<span class="field__err"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Serveur / zone</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('server') + '</span>' +
      '<input id="f-server" name="server" type="text" placeholder="ex. 15748"></span>' +
      '<span class="field__help">Requis pour certains jeux (ex. Mobile Legends)</span><span class="field__err"></span></label>' +
      '</div><div class="form-foot">' +
      '<button class="btn btn--secondary" type="submit">' + ki('search', 16) + ' Vérifier le joueur</button></div>' +
      '<p class="msg" id="pc-msg" role="status" aria-live="polite"></p></form>' +
      '<div id="pc-result"></div></div>' +
      '<div class="card"><h3 class="card__title">Historique</h3><div id="pc-history"></div><div id="pc-pgn"></div></div>';
    var gameSlot = $('#pc-game-slot');
    var form = $('#pc-form');
    var gameMap = {};
    function serverRequired() {
      var code = $('#f-gameCode') ? $('#f-gameCode').value : '';
      return gameMap[code] && gameMap[code].requiresServer;
    }
    /* Jauge de quota restant — Arc usage meter (uiarc.dev/components/usage-meter) */
    function quotaMeter(q) {
      if (!q || q.limit == null) return '';
      var remaining = Math.max(0, Number(q.remaining) || 0);
      var limit = Math.max(0, Number(q.limit) || 0);
      var used = Math.max(0, limit - remaining);
      var pct = limit > 0 ? Math.round(used / limit * 100) : 0;
      var tone = pct >= 100 ? 'qm--ko' : pct >= 80 ? 'qm--warn' : '';
      return '<div class="qm ' + tone + '" role="img" aria-label="Quota utilisé : ' + pct + ' %">' +
        '<i style="width:' + Math.min(100, pct) + '%"></i></div>' +
        '<div class="qm-row"><span>Quota utilisé</span><span>' + used + ' / ' + limit + ' · reste ' + remaining + '</span></div>';
    }
    /* Résultat inline animé — la pastille pop-in reprend l'empty state Arc */
    function renderResult(res) {
      var host = $('#pc-result');
      if (!res) { host.innerHTML = ''; return; }
      var ok = !!res.found;
      host.innerHTML =
        '<div class="pcheck pcheck--' + (ok ? 'ok' : 'ko') + '">' +
        '<span class="pcheck__badge">' + ki(ok ? 'circle-check' : 'circle-x', 22) + '</span>' +
        '<div style="flex:1;min-width:0">' +
        '<div class="pcheck__name">' + (ok ? esc(res.nickname || 'Joueur confirmé') : 'Joueur introuvable') + '</div>' +
        '<div class="pcheck__meta">' +
        (ok ? '' : '') +
        '<span>' + esc(res.provider || '—') + '</span>' +
        '<span>' + (res.cached ? 'lu depuis le cache' : 'interrogation directe') + '</span>' +
        '</div>' +
        (res.quota ? quotaMeter(res.quota) : '') +
        '</div></div>';
    }
    function loadHistory() {
      $('#pc-history').innerHTML = '<div class="skl-rows"><i></i><i></i><i></i><i></i></div>';
      return api('GET', '/player-checks', { query: { gameCode: $('#f-gameCode') ? $('#f-gameCode').value : undefined, page: ui.page } })
        .then(function (res) {
          if (seq !== state.renderSeq) return;
          var rows = (res && res.data) || [];
          var total = (res && res.meta && res.meta.total) || rows.length;
          $('#pc-history').innerHTML =
            '<div class="tmeta"><span><b>' + esc(total) + '</b> vérification' + (total > 1 ? 's' : '') + '</span></div>' +
            tableHTML([
              { label: 'Date' }, { label: 'Jeu' }, { label: 'Player ID' }, { label: 'Pseudo' },
              { label: 'Statut' }, { label: 'Fournisseur' }, { label: 'En cache' }
            ], rows, function (c) {
              return '<tr><td style="color:var(--g-400)">' + fmtDate(c.createdAt) + '</td><td>' + esc(gameMap[c.gameCode] && gameMap[c.gameCode].name || c.gameCode) + '</td><td><code class="code">' + esc(c.playerId) + '</code></td>' +
                '<td>' + esc(c.nickname || (c.found === false ? '— introuvable' : '—')) + '</td>' +
                '<td>' + badge(c.status, CHECK_STATUS) + '</td><td>' + esc(c.provider || '—') + '</td><td>' + cell(c.cached, 'boolean') + '</td></tr>';
            });
          bindPagination($('#pc-pgn'), res && res.meta, function (p) { ui.page = p; loadHistory(); });
        })
        .catch(function (err) { if (seq === state.renderSeq) handleErr(err, {}); });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = { gameCode: $('#f-gameCode').value, playerId: $('#f-playerId').value.trim() };
      if (!body.gameCode) { formMsg($('#pc-msg'), false, 'Choisissez un jeu.'); return; }
      if (!body.playerId || body.playerId.length < 3) { formMsg($('#pc-msg'), false, 'Player ID : 3 caractères minimum.'); return; }
      if ($('#f-server').value.trim()) body.server = $('#f-server').value.trim();
      var btn = form.querySelector('button[type="submit"]');
      btnLoading(btn, true);
      api('POST', '/player-checks', { body: body })
        .then(function (res) {
          btnLoading(btn, false);
          if (res.quota && res.quota.softLimitReached) toast('Quota de vérifications bientôt épuisé (' + res.quota.remaining + ' restantes).');
          renderResult(res);
          loadHistory();
        })
        .catch(function (err) {
          btnLoading(btn, false);
          handleErr(err, { form: form, refetch: loadHistory });
        });
    });
    return Promise.all([gamesCache(), api('GET', '/subscriptions/current')])
      .then(function (r) {
        if (seq !== state.renderSeq) return;
        state._subCache = r[1];
        var c = caps(r[1]);
        if (!c.canVerifyPlayers) {
          showBanner($('#pc-gate'), 'upsell', 'La vérification de pseudo n’est pas incluse dans votre plan.', '#/billing/plans', 'Voir les plans');
        }
        var games = r[0] || [];
        gameMap = {};
        games.forEach(function (g) { gameMap[g.code] = g; });
        gameSlot.innerHTML = fieldHTML({ name: 'gameCode', label: 'Jeu', type: 'select', required: true, options: games.map(function (g) { return { value: g.code, label: g.name }; }) });
        return loadHistory();
      })
      .catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
