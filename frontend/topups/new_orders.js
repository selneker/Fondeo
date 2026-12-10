function screenOrders(view, route, seq) {
    var ui = { status: '', gameCode: '', search: '', from: '', to: '', page: 1, pageSize: 20 };
    var STATUS_FILTERS = [
      { v: '', label: 'Tous' }, { v: 'PENDING', label: 'En attente' }, { v: 'PROCESSING', label: 'En cours' },
      { v: 'SUCCESS', label: 'Livrées' }, { v: 'FAILED', label: 'Échouées' }
    ];
    view.innerHTML =
      phead('Commandes', 'Historique complet de vos commandes.', '<a class="btn btn--primary btn--sm" href="#/orders/new">' + ki('plus', 15) + ' Nouvelle commande</a>') +
      '<div id="ord-stats"></div>' +
      '<div class="qa"><div class="seg" id="ord-seg" aria-label="Filtrer par statut">' + STATUS_FILTERS.map(function (f) {
        return '<button type="button" data-of-status="' + esc(f.v) + '" class="' + (ui.status === f.v ? 'on' : '') + '">' + esc(f.label) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="filters">' +
      '<div id="of-game-slot"></div>' +
      '<label class="field field--grow has-ico"><span class="field__label">Recherche</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('search') + '</span>' +
      '<input id="of-search" type="search" placeholder="ID, joueur, pseudo…" aria-label="Rechercher une commande"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Du</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('calendar') + '</span>' +
      '<input id="of-from" type="date" aria-label="Date de début"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Au</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('calendar') + '</span>' +
      '<input id="of-to" type="date" aria-label="Date de fin"></span></label>' +
      '</div><div id="orders-table"></div><div id="orders-pgn"></div>';
    var gameMap = {};
    function hasFilters() { return !!(ui.status || ui.gameCode || ui.search || ui.from || ui.to); }
    /* Bandeau de métriques — Arc metric card (uiarc.dev/components/metric-card),
       alimenté par /dashboard/stats (30 derniers jours), mêmes données que le
       tableau de bord. */
    function loadStats() {
      api('GET', '/dashboard/stats', { query: { range: '30d' } }).then(function (stats) {
        if (seq !== state.renderSeq) return;
        var o = (stats && stats.orders) || stats || {};
        var by = o.byStatus || {};
        var live = (by.PENDING || 0) + (by.PROCESSING || 0);
        $('#ord-stats').innerHTML = '<div class="tstats">' +
          '<div class="tstat"><span class="tstat__ico">' + ki('shopping-cart', 19) + '</span><div><div class="tstat__value">' + esc(o.total != null ? o.total : '—') + '</div><div class="tstat__label">Commandes · 30 jours</div></div></div>' +
          '<div class="tstat tstat--success"><span class="tstat__ico">' + ki('package-check', 19) + '</span><div><div class="tstat__value">' + esc(by.SUCCESS != null ? by.SUCCESS : '—') + '</div><div class="tstat__label">Livrées</div></div></div>' +
          '<div class="tstat tstat--info"><span class="tstat__ico">' + ki('clock', 19) + '</span><div><div class="tstat__value">' + esc(live) + '</div><div class="tstat__label">En cours</div></div></div>' +
          '<div class="tstat tstat--danger"><span class="tstat__ico">' + ki('package-x', 19) + '</span><div><div class="tstat__value">' + esc(by.FAILED != null ? by.FAILED : '—') + '</div><div class="tstat__label">Échouées</div></div></div>' +
          '</div>';
      }).catch(function () { /* bandeau facultatif : silencieux si indisponible */ });
    }
    function load() {
      $('#orders-table').innerHTML = '<div class="skl-rows"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
      return api('GET', '/orders', {
        query: {
          status: ui.status || undefined, gameCode: ui.gameCode || undefined, search: ui.search || undefined,
          from: ui.from || undefined, to: ui.to || undefined, page: ui.page, pageSize: ui.pageSize
        }
      }).then(function (res) {
        if (seq !== state.renderSeq) return;
        var rows = (res && res.data) || [];
        var total = (res && res.meta && res.meta.total) || 0;
        $('#orders-table').innerHTML =
          '<div class="tmeta"><span><b>' + esc(total) + '</b> commande' + (total > 1 ? 's' : '') + (hasFilters() ? ' · filtres actifs' : '') + '</span>' +
          (hasFilters() ? '<button type="button" class="btn-link" id="ord-reset">Réinitialiser les filtres</button>' : '') + '</div>' +
          (rows.length
            ? '<div class="tblwrap"><table class="tbl"><thead><tr>' +
              '<th>Créée le</th><th>ID</th><th>Jeu</th><th>Player ID</th><th>Pseudo</th><th class="num">Total</th><th>Statut</th><th>Source</th><th></th>' +
              '</tr></thead><tbody>' + rows.map(function (o) {
                var st = ORDER_STATUS[o.status] || ['neutral', o.status || '—'];
                var live = o.status === 'PENDING' || o.status === 'PROCESSING';
                return '<tr><td style="color:var(--g-400)">' + fmtDate(o.createdAt) + '</td>' +
                  '<td><a href="#/orders/' + encodeURIComponent(o.id) + '"><code class="code">' + esc(o.id) + '</code></a></td>' +
                  '<td>' + esc(gameMap[o.gameCode] && gameMap[o.gameCode].name || o.gameCode) + '</td>' +
                  '<td><code class="code">' + esc(o.playerId) + '</code></td><td>' + esc(o.playerNickname || '—') + '</td>' +
                  '<td class="num" style="font-weight:600">' + fmtMoney(o.totalPrice, o.currency) + '</td>' +
                  '<td><span class="bdg bdg--' + st[0] + (live ? ' bdg--live' : '') + '">' + esc(st[1]) + '</span></td>' +
                  '<td style="color:var(--g-400)">' + esc(o.source || '—') + '</td>' +
                  '<td>' + (o.status === 'FAILED' ? '<a class="rowact" href="#/orders/new?productExternalId=' + encodeURIComponent(o.productExternalId || '') + '&gameCode=' + encodeURIComponent(o.gameCode || '') + '">Nouvelle commande</a>' : '') +
                  '<a class="rowact" href="#/orders/' + encodeURIComponent(o.id) + '">Ouvrir ' + ki('arrow-right', 14) + '</a></td></tr>';
              }).join('') + '</tbody></table></div>'
            : '<div class="card"><div class="es"><span class="es__ico">' + ki('shopping-bag', 24) + '</span>' +
              '<b>Aucune commande</b><p>Aucune commande ne correspond aux filtres actuels. Créez votre première commande pour ce joueur.</p>' +
              '<a class="btn btn--primary" href="#/orders/new">Créer une commande</a></div></div>');
        var reset = $('#ord-reset');
        if (reset) reset.addEventListener('click', function () {
          ui.status = ''; ui.gameCode = ''; ui.search = ''; ui.from = ''; ui.to = ''; ui.page = 1;
          $('#of-search').value = ''; $('#of-from').value = ''; $('#of-to').value = '';
          var gsel = $('#f-gameFilter'); if (gsel) gsel.value = '';
          $$('#ord-seg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-of-status') === ''); });
          load();
        });
        bindPagination($('#orders-pgn'), res && res.meta, function (p) { ui.page = p; load(); });
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
    }
    $('#ord-seg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-of-status]');
      if (!b) return;
      ui.status = b.getAttribute('data-of-status'); ui.page = 1;
      $$('#ord-seg button').forEach(function (x) { x.classList.toggle('on', x === b); });
      load();
    });
    var deb = null;
    $('#of-search').addEventListener('input', function () {
      clearTimeout(deb);
      deb = setTimeout(function () { ui.search = $('#of-search').value.trim(); ui.page = 1; load(); }, 350);
    });
    $('#of-from').addEventListener('change', function () { ui.from = this.value; ui.page = 1; load(); });
    $('#of-to').addEventListener('change', function () { ui.to = this.value; ui.page = 1; load(); });
    function onGame() { ui.gameCode = this.value; ui.page = 1; load(); }
    return gamesCache().then(function (games) {
      if (seq !== state.renderSeq) return;
      (games || []).forEach(function (g) { gameMap[g.code] = g; });
      var slot = $('#of-game-slot');
      slot.innerHTML = gameSelectHTML('gameFilter', ui.gameCode, false);
      $('#of-game-slot select').addEventListener('change', onGame);
      loadStats();
      return load();
    }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
