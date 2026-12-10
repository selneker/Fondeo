function screenOrderNew(view, route, seq) {
    var idemKey = uuid4(); /* UUID v4 par instance de formulaire, conservé jusqu'à la création */
    var ui = { productExternalId: route.query.productExternalId || '', gameCode: route.query.gameCode || '' };
    view.innerHTML =
      phead('Nouvelle commande', 'Vérifiez le joueur, choisissez le package, envoyez.') +
      '<div id="on-gate"></div>' +
      '<div class="two-col">' +
      '<div class="card"><form id="on-form" novalidate>' +
      '<div class="fgrid">' +
      '<div id="on-game-slot"></div>' +
      '<div id="on-product-slot"></div>' +
      '<label class="field has-ico"><span class="field__label">Player ID <span class="field__req">*</span></span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('user') + '</span>' +
      '<input id="f-playerId" name="playerId" type="text" required minlength="3" maxlength="64" placeholder="ex. 12345678"></span>' +
      '<span class="field__err"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Serveur / zone</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('server') + '</span>' +
      '<input id="f-server" name="server" type="text" placeholder="ex. 15748"></span>' +
      '<span class="field__help">Requis pour certains jeux (ex. Mobile Legends)</span><span class="field__err"></span></label>' +
      '<div class="field"><span class="field__label">Quantité</span>' +
      '<div class="stepper" data-stepper="quantity">' +
      '<button type="button" data-step="-" aria-label="Diminuer la quantité">' + ki('minus', 16) + '</button>' +
      '<input id="f-quantity" name="quantity" type="number" min="1" max="100" value="1" required inputmode="numeric" aria-label="Quantité">' +
      '<button type="button" data-step="+" aria-label="Augmenter la quantité">' + ki('plus', 16) + '</button>' +
      '</div><span class="field__help" id="on-price"></span><span class="field__err"></span></div>' +
      '<label class="field has-ico"><span class="field__label">Référence client</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('file-text') + '</span>' +
      '<input id="f-metadata_customerRef" name="metadata_customerRef" type="text" placeholder="ex. shop-42"></span>' +
      '<span class="field__help">Référence optionnelle pour votre rapprochement</span><span class="field__err"></span></label>' +
      '</div>' +
      '<div class="form-foot form-foot--split">' +
      '<button class="btn btn--outline" type="button" id="on-verify">' + ki('search', 16) + ' Vérifier le joueur</button>' +
      '<button class="btn btn--primary" type="submit">' + ki('send', 16) + ' Envoyer la commande</button></div>' +
      '<p class="msg" id="on-msg" role="status" aria-live="polite"></p>' +
      '<div id="on-player"></div></form></div>' +
      /* Récapitulatif de paiement — inspiration CollectUI « checkout flows » :
         la fiche suit le défilement et récapitule produit, prix et total. */
      '<div class="osum"><div class="card"><h3 class="card__title">Récapitulatif</h3>' +
      '<div class="card__row"><span>Produit</span><span id="sum-product">—</span></div>' +
      '<div class="card__row"><span>Prix unitaire</span><span id="sum-unit">—</span></div>' +
      '<div class="card__row"><span>Quantité</span><span id="sum-qty">1</span></div>' +
      '<div class="osum__total"><span style="color:var(--g-400)">Total estimé</span><b id="sum-total">—</b></div>' +
      '<div class="osum__idem">' + ki('key', 15) + '<span>Clé d’idempotence <code class="code">' + esc(idemKey) + '</code><br>Réutilisée en cas de nouvel essai, jamais deux débits.</span></div>' +
      '</div></div>' +
      '</div>';
    var products = [];
    var sub = null;
    var gameMap = {};
    /* total estimé en unités micro (6 décimales) : pas de parsing flottant
       intermédiaire, la convention money de panel.v2.json reste respectée */
    function estTotal(p, qty) {
      var m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(p && p.price != null ? p.price : ''));
      if (!m) return '—';
      var frac6 = ((m[3] || '') + '000000').slice(0, 6);
      var micro = Number(m[2]) * 1000000 + Number(frac6);
      if (m[1] === '-') micro = -micro;
      var n = (micro * (qty || 0)) / 1000000;
      try { return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: p.currency || DEFAULT_CURRENCY }).format(n); }
      catch (e) { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: p.currency || DEFAULT_CURRENCY }).format(n); }
    }
    function findProduct() {
      var id = $('#f-productExternalId') ? $('#f-productExternalId').value : '';
      for (var i = 0; i < products.length; i++) if (String(products[i].externalId) === String(id)) return products[i];
      return null;
    }
    function syncSummary() {
      var p = findProduct();
      var q = $('#f-quantity') ? Math.max(0, parseInt($('#f-quantity').value, 10) || 0) : 0;
      var cur = p ? (p.currency || 'USD') : '';
      $('#sum-product').textContent = p ? (p.name || '—') : '—';
      $('#sum-unit').textContent = p ? fmtMoney(p.price, cur) : '—';
      $('#sum-qty').textContent = String(q || 0);
      $('#sum-total').textContent = p ? estTotal(p, q) : '—';
      var hp = $('#on-price');
      if (hp) hp.textContent = p ? (p.minQuantity != null || p.maxQuantity != null ? 'Entre ' + (p.minQuantity != null ? p.minQuantity : 1) + ' et ' + (p.maxQuantity != null ? p.maxQuantity : '∞') + ' pour ce produit' : '') : '';
    }
    function syncQuantity() {
      var p = findProduct();
      var q = $('#f-quantity');
      if (!p || !q) return;
      if (p.minQuantity != null) q.min = p.minQuantity;
      if (p.maxQuantity != null) q.max = p.maxQuantity;
      if (p.minQuantity != null && +q.value < p.minQuantity) q.value = p.minQuantity;
      if (p.maxQuantity != null && +q.value > p.maxQuantity) q.value = p.maxQuantity;
      syncSummary();
    }
    function loadProducts() {
      var gc = $('#f-gameCode') ? $('#f-gameCode').value : '';
      if (!gc) {
        $('#on-product-slot').innerHTML = '<label class="field has-ico"><span class="field__label">Produit</span>' +
          '<span class="field__wrap"><span class="field__ico">' + ki('package') + '</span>' +
          '<select disabled><option>Choisissez d’abord un jeu</option></select></span><span class="field__err"></span></label>';
        syncSummary();
        return Promise.resolve();
      }
      $('#on-product-slot').innerHTML = '<label class="field has-ico"><span class="field__label">Produit</span>' +
        '<span class="field__wrap"><span class="field__ico">' + ki('package') + '</span>' +
        '<div class="loading" style="width:100%">Chargement…</div></span></label>';
      return api('GET', '/catalog/products', { query: { gameCode: gc, available: true, pageSize: 100 } })
        .then(function (res) {
          if (seq !== state.renderSeq) return;
          products = (res && res.data) || [];
          $('#on-product-slot').innerHTML =
            '<label class="field has-ico"><span class="field__label">Produit <span class="field__req">*</span></span>' +
            '<span class="field__wrap"><span class="field__ico">' + ki('package') + '</span>' +
            '<select id="f-productExternalId" name="productExternalId" required>' +
            '<option value="">— Sélectionner —</option>' +
            products.map(function (p) {
              return '<option value="' + esc(p.externalId) + '"' + (String(ui.productExternalId) === String(p.externalId) ? ' selected' : '') + '>' +
                esc(p.name) + ' — ' + fmtMoney(p.price, p.currency) + '</option>';
            }).join('') + '</select></span><span class="field__err"></span></label>';
          $('#f-productExternalId').addEventListener('change', function () { ui.productExternalId = this.value; syncQuantity(); });
          syncQuantity();
        })
        .catch(function (err) { handleErr(err, {}); });
    }
    /* Stepper quantité — Arc number field (uiarc.dev/components/number-field) :
       pas bornés par les limites du produit, largeur stable. */
    view.addEventListener('click', function (e) {
      var b = e.target.closest('.stepper [data-step]');
      if (!b) return;
      var q = $('#f-quantity');
      if (!q || q.disabled) return;
      var n = parseInt(q.value, 10) || 0;
      n = b.getAttribute('data-step') === '+' ? n + 1 : n - 1;
      var min = q.min !== '' ? parseInt(q.min, 10) : 1;
      var max = q.max !== '' ? parseInt(q.max, 10) : 100;
      if (n < min) n = min;
      if (n > max) n = max;
      q.value = n;
      syncSummary();
    });
    $('#on-verify').addEventListener('click', function () {
      var gc = $('#f-gameCode').value;
      var pid = $('#f-playerId').value.trim();
      if (!gc || !pid) { formMsg($('#on-msg'), false, 'Choisissez un jeu et saisissez un Player ID.'); return; }
      var body = { gameCode: gc, playerId: pid };
      if ($('#f-server').value.trim()) body.server = $('#f-server').value.trim();
      var b = this;
      btnLoading(b, true);
      api('POST', '/player-checks', { body: body })
        .then(function (res) {
          btnLoading(b, false);
          if (res.quota && res.quota.softLimitReached) toast('Quota de vérifications bientôt épuisé (' + res.quota.remaining + ' restantes).');
          var ok = !!res.found;
          $('#on-player').innerHTML =
            '<div class="pcheck pcheck--' + (ok ? 'ok' : 'ko') + '">' +
            '<span class="pcheck__badge">' + ki(ok ? 'circle-check' : 'circle-x', 22) + '</span>' +
            '<div style="flex:1;min-width:0"><div class="pcheck__name">' + (ok ? esc(res.nickname || 'Joueur confirmé') : 'Joueur introuvable') + '</div>' +
            '<div class="pcheck__meta"><span>' + (res.cached ? 'lu depuis le cache' : 'interrogation directe') + '</span></div></div></div>';
        })
        .catch(function (err) { btnLoading(b, false); handleErr(err, { form: $('#on-form') }); });
    });
    $('#on-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (formBusy(this)) return;
      var gc = $('#f-gameCode').value;
      var pid = $('#f-playerId').value.trim();
      var prod = $('#f-productExternalId') ? $('#f-productExternalId').value : '';
      var qty = parseInt($('#f-quantity').value, 10) || 1;
      if (!gc || !pid || !prod) { formMsg($('#on-msg'), false, 'Jeu, produit et Player ID sont requis.'); return; }
      var body = { gameCode: gc, productExternalId: prod, playerId: pid, quantity: qty };
      if ($('#f-server').value.trim()) body.server = $('#f-server').value.trim();
      var ref = $('#f-metadata_customerRef').value.trim();
      if (ref) body.metadata = { customerRef: ref };
      var btn = this.querySelector('button[type="submit"]');
      btnLoading(btn, true);
      api('POST', '/orders', { headers: { 'Idempotency-Key': idemKey }, body: body })
        .then(function (res) {
          if (res.replayed) toast('Commande existante renvoyée (clé d’idempotence rejouée).');
          if (res.quota && res.quota.softLimitReached) toast('Quota de top-ups bientôt épuisé (' + res.quota.remaining + ' restantes).');
          go('#/orders/' + encodeURIComponent(res.order.id));
        })
        .catch(function (err) {
          btnLoading(btn, false);
          if (err.code === 'IDEMPOTENCY_CONFLICT') {
            idemKey = uuid4();
            var code = $('.osum__idem .code', view);
            if (code) code.textContent = idemKey;
          }
          handleErr(err, { form: $('#on-form'), bannerHost: $('#on-gate') });
        });
    });
    $('#f-quantity').addEventListener('input', syncSummary);
    return Promise.all([gamesCache(), api('GET', '/subscriptions/current')])
      .then(function (r) {
        if (seq !== state.renderSeq) return;
        state._subCache = r[1];
        sub = r[1];
        var c = caps(sub);
        if (!c.canWrite) {
          showBanner($('#on-gate'), 'warning', 'Votre abonnement est inactif : les nouvelles commandes sont bloquées.', '#/billing/plans', 'Renouveler');
          var sb = $('#on-form button[type="submit"]');
          if (sb) { sb.setAttribute('aria-disabled', 'true'); }
        }
        var games = r[0] || [];
        gameMap = {};
        games.forEach(function (g) { gameMap[g.code] = g; });
        $('#on-game-slot').innerHTML =
          '<label class="field has-ico"><span class="field__label">Jeu <span class="field__req">*</span></span>' +
          '<span class="field__wrap"><span class="field__ico">' + ki('grid-2x2') + '</span>' +
          '<select id="f-gameCode" name="gameCode" required>' +
          '<option value="">— Sélectionner —</option>' +
          games.map(function (g) {
            return '<option value="' + esc(g.code) + '"' + (g.code === ui.gameCode ? ' selected' : '') + (g.available === false ? ' disabled' : '') + '>' +
              esc(g.name) + (g.available === false ? ' — indisponible' : '') + '</option>';
          }).join('') + '</select></span><span class="field__err"></span></label>';
        $('#f-gameCode').addEventListener('change', function () { ui.gameCode = this.value; ui.productExternalId = ''; $('#on-player').innerHTML = ''; loadProducts(); });
        if (!c.canVerifyPlayers) $('#on-verify').style.display = 'none';
        return loadProducts();
      })
      .catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
