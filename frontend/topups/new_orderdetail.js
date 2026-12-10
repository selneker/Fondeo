function screenOrderDetail(view, route, seq) {
    var id = route.params.id;
    view.innerHTML = phead('Commande', '', '') + '<div id="od-body"><div class="skl-rows"><i></i><i></i><i></i><i></i></div></div>';
    /* Bouton copier — Arc copy button (uiarc.dev/components/copy-button) :
       l'icône morph en validation pendant 1,6 s, retombe ensuite. */
    function copyBtn(text, label) {
      return '<button type="button" class="copybtn" data-copy="' + esc(text) + '" aria-label="' + esc(label || 'Copier') + '">' +
        ki('copy', 13) + '<span> ' + esc(label || 'Copier') + '</span></button>';
    }
    view.addEventListener('click', function (e) {
      var b = e.target.closest('[data-copy]');
      if (!b) return;
      var txt = b.getAttribute('data-copy');
      function done() {
        b.classList.add('is-ok');
        b.innerHTML = ki('check', 13) + '<span> Copié</span>';
        setTimeout(function () {
          b.classList.remove('is-ok');
          b.innerHTML = ki('copy', 13) + '<span> Copier</span>';
        }, 1600);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done, done);
      } else {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (err2) {}
        ta.remove(); done();
      }
    });
    function renderHeader(o) {
      var h = $('.phead', view);
      if (h) h.remove();
      var prev = $('.ohero', view);
      if (prev) prev.remove();
      var st = ORDER_STATUS[o.status] || ['neutral', o.status || '—'];
      var live = o.status === 'PENDING' || o.status === 'PROCESSING';
      /* le bandeau héros tient lieu d'en-tête de page : statut, identifiant
         copiable, joueur et actions regroupés au même endroit */
      var hero = document.createElement('div');
      hero.className = 'ohero' + (o.status === 'SUCCESS' || o.status === 'FAILED' ? ' is-' + o.status : '') + (live ? ' is-live' : '');
      hero.innerHTML =
        '<span class="ohero__status">' + ki(o.status === 'SUCCESS' ? 'package-check' : o.status === 'FAILED' ? 'package-x' : 'clock', 26) + '</span>' +
        '<div style="flex:1;min-width:0">' +
        '<div class="ohero__title">' + esc(st[1]) +
        '<span style="display:inline-flex;align-items:center;gap:.4rem"><code class="code">' + esc(o.id) + '</code>' + copyBtn(o.id, 'Copier') + '</span></div>' +
        '<div class="ohero__sub">' +
        '<span>' + esc(o.gameCode || '—') + '</span>' +
        '<span>Player ID <code class="code">' + esc(o.playerId || '—') + '</code></span>' +
        (o.playerNickname ? '<span>' + esc(o.playerNickname) + '</span>' : '') +
        '<span>Créée le ' + fmtDate(o.createdAt) + '</span>' +
        '</div></div>' +
        '<div class="ohero__actions">' +
        (o.status === 'FAILED' ? '<a class="btn btn--secondary btn--sm" href="#/orders/new?productExternalId=' + encodeURIComponent(o.productExternalId || '') + '&gameCode=' + encodeURIComponent(o.gameCode || '') + '">' + ki('plus', 15) + ' Nouvelle commande</a>' : '') +
        '<button type="button" class="btn btn--outline btn--sm btn__refresh" id="od-refresh" aria-label="Actualiser la commande">' + ki('refresh-cw', 15) + ' Actualiser</button>' +
        '<a class="btn btn--ghost btn--sm" href="#/orders">' + ki('arrow-left', 15) + ' Toutes les commandes</a>' +
        '</div>';
      view.insertBefore(hero, view.firstChild);
      var rf = $('#od-refresh');
      if (rf) {
        rf.addEventListener('click', function () { load(); });
        if (live) rf.classList.add('is-loading');
      }
    }
    function load(restartPoll) {
      var rf = $('#od-refresh');
      if (rf) rf.classList.add('is-loading');
      return api('GET', '/orders/' + encodeURIComponent(id)).then(function (o) {
        if (seq !== state.renderSeq) return;
        renderHeader(o);
        var done = o.status === 'SUCCESS' || o.status === 'FAILED';
        $('#od-body').innerHTML =
          '<div class="two-col">' +
          '<div class="card">' + kvSections([
            { title: 'Statut', fields: [
              { label: 'Statut', value: orderBadge(o.status) },
              { label: 'Tentatives', value: esc(o.attempts != null ? o.attempts : '—') },
              { label: 'Sondages amont', value: esc(o.pollAttempts != null ? o.pollAttempts : '—') },
              { label: 'Code d’échec', value: o.failureCode ? '<code class="code">' + esc(o.failureCode) + '</code>' : '—' },
              { label: 'Message d’échec', value: esc(o.failureMessage || '—') },
              { label: 'Créée le', value: fmtDate(o.createdAt) },
              { label: 'Réglée le', value: fmtDate(o.completedAt) }
            ] }]) +
          (done ? '' : '<p class="muted" id="od-pollnote" style="margin-top:1rem">' + ki('clock', 13) + ' Actualisation automatique toutes les 5 s…</p>') +
          '</div>' +
          '<div class="card">' + kvSections([
            { title: 'Livraison', fields: [
              { label: 'Produit', value: '<code class="code">' + esc(o.productExternalId || '—') + '</code>' },
              { label: 'Quantité', value: esc(o.quantity != null ? o.quantity : '—') },
              { label: 'Prix unitaire', value: fmtMoney(o.unitPrice, o.currency) },
              { label: 'Total', value: '<b>' + fmtMoney(o.totalPrice, o.currency) + '</b>' },
              { label: 'Devise', value: esc(o.currency || '—') },
              { label: 'Pseudo du joueur', value: esc(o.playerNickname || '—') },
              { label: 'Fournisseur amont', value: esc(o.upstream || '—') },
              { label: 'Commande amont', value: o.upstreamOrderId ? '<span style="display:inline-flex;align-items:center;gap:.4rem"><code class="code">' + esc(o.upstreamOrderId) + '</code>' + copyBtn(o.upstreamOrderId, 'Copier') + '</span>' : '—' }
            ] }]) + '</div>' +
          '</div>' +
          '<div class="card">' + kvSections([
            { title: 'Origine', fields: [
              { label: 'Source', value: esc(o.source || '—') },
              { label: 'Créée par', value: esc(o.createdBy && o.createdBy.name || '—') },
              { label: 'Clé API', value: o.apiKey && o.apiKey.prefix ? '<code class="code">' + esc(o.apiKey.prefix) + '…</code>' : '—' },
              { label: 'Clé d’idempotence', value: o.idempotencyKey ? '<code class="code">' + esc(o.idempotencyKey) + '</code>' : '—' }
            ] }]) +
          '<h3 class="card__title" style="margin-top:1.5rem">Chronologie</h3>' +
          timeline([
            { title: 'Créée', at: fmtDate(o.createdAt), badge: orderBadge(o.status) },
            o.completedAt ? { title: 'Réglée', at: fmtDate(o.completedAt), badge: orderBadge(o.status) } : { title: 'En attente de règlement', at: '—' }
          ]) +
          '</div>';
        if (restartPoll) startPoll();
      }).catch(function (err) {
        if (seq !== state.renderSeq) return;
        handleErr(err, { view: view, listHash: '#/orders', listLabel: 'Commandes' });
      });
    }
    function startPoll() {
      startPoller(function () {
        api('GET', '/orders/' + encodeURIComponent(id)).then(function (o) {
          if (seq !== state.renderSeq) return;
          if (['PENDING', 'PROCESSING'].indexOf(o.status) === -1) { load(); toast('Commande mise à jour : ' + (ORDER_STATUS[o.status] || ['neutral', o.status])[1] + '.', o.status === 'SUCCESS' ? 'ok' : 'err'); }
        }).catch(function () { /* silence : le sondage reprendra */ });
      }, 5000, 600000, function () {
        var note = $('#od-pollnote');
        if (note) note.textContent = 'Actualisation automatique arrêtée — utilisez le bouton Actualiser ou rechargez la page.';
      });
    }
    startPoll();
    return load(true);
  }
