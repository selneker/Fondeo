function screenApiKeyUsage(view, route, seq) {
    var id = route.params.id;
    var ui = { days: parseInt(route.query.days, 10) || 30 };
    view.innerHTML =
      phead('Usage de la clé', 'Commandes et vérifications par jour.',
        '<a class="btn btn--ghost btn--sm" href="#/settings/api-keys">' + ki('arrow-left', 15) + ' Toutes les clés</a>') +
      '<div class="qa">' + seg('days', [7, 30, 90], ui.days) + '</div>' +
      '<div id="aku-stats"><div class="skl-rows"><i></i><i></i><i></i></div></div>' +
      '<div class="card" id="aku-chart"><div class="skl-rows"><i></i><i></i></div></div>';
    view.addEventListener('click', function (e) {
      var b = e.target.closest('[data-seg-val]');
      if (!b) return;
      ui.days = parseInt(b.getAttribute('data-seg-val'), 10);
      $$('#panel-view [data-seg] button').forEach(function (x) { x.classList.toggle('on', x === b); });
      load();
    });
    function load() {
      $('#aku-stats').innerHTML = '<div class="skl-rows"><i></i><i></i><i></i></div>';
      $('#aku-chart').innerHTML = '<div class="skl-rows"><i></i><i></i></div>';
      return api('GET', '/api-keys/' + encodeURIComponent(id) + '/usage', { query: { days: ui.days } }).then(function (u) {
        if (seq !== state.renderSeq) return;
        var days = (u && u.days) || [];
        /* métriques dérivées de la série chargée — Arc metric card
           (uiarc.dev/components/metric-card), chiffres à tabular-nums */
        var totOrders = 0, totChecks = 0, activeDays = 0;
        days.forEach(function (d) {
          var o = +d.orders || 0, p = +d.playerChecks || 0;
          totOrders += o; totChecks += p;
          if (o || p) activeDays++;
        });
        var avg = activeDays ? Math.round((totOrders + totChecks) / activeDays * 10) / 10 : 0;
        $('#aku-stats').innerHTML = '<div class="tstats tstats--page">' +
          '<div class="tstat"><span class="tstat__ico">' + ki('clock', 19) + '</span><div><div class="tstat__value">' + (u && u.lastUsedAt ? esc(fmtDate(u.lastUsedAt)) : '—') + '</div><div class="tstat__label">Dernière utilisation</div></div></div>' +
          '<div class="tstat tstat--info"><span class="tstat__ico">' + ki('shopping-cart', 19) + '</span><div><div class="tstat__value">' + totOrders + '</div><div class="tstat__label">Commandes · ' + ui.days + ' jours</div></div></div>' +
          '<div class="tstat tstat--success"><span class="tstat__ico">' + ki('search', 19) + '</span><div><div class="tstat__value">' + totChecks + '</div><div class="tstat__label">Vérifications · ' + ui.days + ' jours</div></div></div>' +
          '<div class="tstat tstat--warning"><span class="tstat__ico">' + ki('trending-up', 19) + '</span><div><div class="tstat__value">' + avg + '</div><div class="tstat__label">Appels/jour actif</div></div></div>' +
          '</div>';
        $('#aku-chart').innerHTML = '<div class="tmeta"><span>' + ki('trending-up', 13) + ' <b>Activité quotidienne</b> — commandes et vérifications authentifiées par cette clé</span></div>' +
          barChart(days, 'day', [
            { field: 'orders', label: 'Commandes', cls: 'bar-ok', color: '#111113' },
            { field: 'playerChecks', label: 'Vérifications', cls: 'bar-alt', color: '#2563eb' }
          ], { label: 'Activité de la clé API' });
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view, listHash: '#/settings/api-keys', listLabel: 'Clés API' }); });
    }
    return load();
  }
