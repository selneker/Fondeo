function screenCatalog(view, route, seq) {
    var ui = { gameCode: route.query.gameCode || '', search: route.query.search || '', page: 1, pageSize: 20 };
    view.innerHTML =
      phead('Catalogue', 'Jeux activés pour votre organisation et produits synchronisés.') +
      '<div id="cat-tabs" class="ttabs" aria-label="Filtrer par jeu"></div>' +
      '<div class="filters">' +
      '<label class="field field--grow has-ico"><span class="field__label">Recherche</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('search') + '</span>' +
      '<input id="cat-search" type="search" placeholder="Nom du produit…" value="' + esc(ui.search) + '" aria-label="Rechercher un produit"></span></label>' +
      '</div><div id="cat-table"></div>';
    var tabsEl = $('#cat-tabs');
    /* Onglets à pilule glissante (Arc Tabs, uiarc.dev/components/tabs) :
       la pastille se déplace vers le bouton actif par une transition
       transform/width ; prefers-reduced-motion la réduit à un fondu. */
    function movePill() {
      var pill = $('.ttabs__pill', tabsEl);
      var on = tabsEl.querySelector('button.on:not([disabled])');
      if (!pill || !on) return;
      pill.style.width = on.offsetWidth + 'px';
      pill.style.transform = 'translate(' + on.offsetLeft + 'px,' + on.offsetTop + 'px)';
      pill.style.opacity = '1';
    }
    function renderTabs(games) {
      var list = [{ code: '', name: 'Tous les jeux' }].concat(games || []);
      tabsEl.innerHTML = '<span class="ttabs__pill" aria-hidden="true"></span>' + list.map(function (g) {
        return '<button type="button" data-game="' + esc(g.code) + '" class="' + (ui.gameCode === g.code ? 'on' : '') + '"' +
          ' aria-pressed="' + (ui.gameCode === g.code ? 'true' : 'false') + '"' +
          (g.available === false ? ' disabled title="Jeu indisponible pour votre plan"' : '') + '>' + esc(g.name) + '</button>';
      }).join('');
      movePill();
    }
    function loadTable() {
      $('#cat-table').innerHTML = '<div class="skl-rows"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
      return api('GET', '/catalog/products', { query: { gameCode: ui.gameCode || undefined, search: ui.search || undefined, page: ui.page, pageSize: ui.pageSize } })
        .then(function (res) {
          if (seq !== state.renderSeq) return;
          var rows = (res && res.data) || [];
          var total = (res && res.meta && res.meta.total) || rows.length;
          $('#cat-table').innerHTML =
            '<div class="tmeta"><span><b>' + esc(total) + '</b> produit' + (total > 1 ? 's' : '') + (ui.gameCode ? ' · jeu filtré' : '') + '</span>' +
            '<span class="muted">Synchronisation plateforme</span></div>' +
            (rows.length === 0
              ? '<div class="card"><div class="es"><span class="es__ico">' + ki('shopping-bag', 24) + '</span>' +
                '<b>Aucun produit</b><p>Le catalogue est synchronisé par la plateforme. Essayez un autre jeu ou une recherche.</p>' +
                '<a class="btn btn--outline" href="#/orders/new">Créer une commande</a></div></div>'
              : '<div class="tblwrap"><table class="tbl"><thead><tr>' +
                '<th>Produit</th><th class="num">Prix</th><th>Devise</th><th>Disponible</th><th>Synchronisé</th><th></th>' +
                '</tr></thead><tbody>' + rows.map(function (p) {
                  return '<tr><td class="wrap"><span style="display:inline-flex;align-items:center;gap:.5rem">' + ki('tag', 15) + esc(p.name) + '</span></td>' +
                    '<td class="num" style="font-weight:600">' + fmtMoney(p.price, p.currency) + '</td>' +
                    '<td>' + esc(p.currency || '—') + '</td><td>' + (p.available ? '<span class="bdg bdg--success">Oui</span>' : '<span class="bdg">Non</span>') + '</td>' +
                    '<td style="color:var(--g-400)">' + fmtDate(p.syncedAt, false) + '</td>' +
                    '<td><a class="rowact" href="#/orders/new?productExternalId=' + encodeURIComponent(p.externalId || '') + '&gameCode=' + encodeURIComponent(p.gameCode || '') + '">Commander ' + ki('arrow-right', 14) + '</a></td></tr>';
                }).join('') + '</tbody></table></div>') +
            '<div id="cat-pgn-host"></div>';
          if (res && res.meta) bindPagination($('#cat-pgn-host'), res.meta, function (p) { ui.page = p; loadTable(); });
        })
        .catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
    }
    tabsEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-game]');
      if (!b || b.disabled) return;
      ui.gameCode = b.getAttribute('data-game'); ui.page = 1;
      renderTabs(state.games || []);
      loadTable();
    });
    var deb = null;
    $('#cat-search').addEventListener('input', function () {
      clearTimeout(deb);
      deb = setTimeout(function () { ui.search = $('#cat-search').value.trim(); ui.page = 1; loadTable(); }, 350);
    });
    window.addEventListener('resize', function onResize() {
      if (seq !== state.renderSeq) { window.removeEventListener('resize', onResize); return; }
      movePill();
    });
    return gamesCache().then(function (games) {
      if (seq !== state.renderSeq) return;
      renderTabs(games || []);
      return loadTable();
    }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
