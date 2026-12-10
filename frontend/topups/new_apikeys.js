function screenApiKeys(view, route, seq) {
    view.innerHTML =
      phead('Clés API', 'Créez, révoquez et faites tourner vos clés (plan Pro).',
        '<a class="btn btn--outline btn--sm" href="#/billing/plans">' + ki('arrow-up-right', 15) + ' Voir les plans</a>') +
      '<div id="ak-gate"></div><div id="ak-reveal"></div>' +
      '<div class="card"><h3 class="card__title">Créer une clé</h3>' +
      '<form id="ak-form" novalidate><div class="fgrid">' +
      '<label class="field has-ico"><span class="field__label">Nom</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('key') + '</span>' +
      '<input id="f-name" type="text" maxlength="60" placeholder="ex. Intégration boutique" aria-label="Nom de la clé"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Expire le (optionnel)</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('calendar') + '</span>' +
      '<input id="f-expiresAt" type="date" aria-label="Date d’expiration"></span></label>' +
      '</div><fieldset class="field" style="border:0;padding:0;margin:0"><span class="field__label">Scopes</span>' +
      '<div class="field--check" style="display:flex;gap:1.1rem;flex-wrap:wrap;margin-top:.4rem">' +
      checkHTML('scope_READ', 'READ — lecture', true) + checkHTML('scope_WRITE', 'WRITE — écriture (inclut READ)') + checkHTML('scope_VERIFY_ONLY', 'VERIFY_ONLY — vérifications uniquement') +
      '</div><span class="field__help">WRITE inclut READ et VERIFY_ONLY. VERIFY_ONLY ne se combine pas.</span></fieldset>' +
      '<div class="form-foot"><button class="btn btn--secondary" type="submit">' + ki('plus', 15) + ' Créer la clé</button></div>' +
      '<p class="msg" id="ak-msg" role="status" aria-live="polite"></p></form></div>' +
      '<div class="card"><h3 class="card__title">Clés existantes</h3><div id="ak-table"><div class="skl-rows"><i></i><i></i><i></i></div></div></div>';
    var allowed = true;
    /* Copie en un clic — Arc copy button (uiarc.dev/components/copy-button) :
       l'icône morph en validation pendant 1,6 s puis retombe. */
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
    function loadKeys() {
      $('#ak-table').innerHTML = '<div class="skl-rows"><i></i><i></i><i></i></div>';
      return api('GET', '/api-keys').then(function (res) {
        if (seq !== state.renderSeq) return;
        var rows = Array.isArray(res) ? res : (res && res.data) || [];
        $('#ak-table').innerHTML = rows.length
          ? '<div class="tmeta"><span><b>' + rows.length + '</b> clé' + (rows.length > 1 ? 's' : '') + '</span>' +
            '<span>' + ki('key', 13) + ' Le préfixe suffit à identifier une clé, le secret ne s’affiche qu’une fois.</span></div>' +
            '<div class="tblwrap"><table class="tbl"><thead><tr>' +
            '<th>Nom</th><th>Préfixe</th><th>Scopes</th><th>Statut</th><th>Créée le</th><th>Dernière utilisation</th><th>Expire le</th><th>Créée par</th><th></th>' +
            '</tr></thead><tbody>' + rows.map(function (k) {
              var active = !k.revokedAt && (!k.expiresAt || new Date(k.expiresAt) > new Date());
              return '<tr><td>' + esc(k.name) + '</td>' +
                '<td><span style="display:inline-flex;align-items:center;gap:.4rem"><code class="code">' + esc(k.prefix) + '…</code>' +
                '<button type="button" class="copybtn" data-copy="' + esc(k.prefix) + '" aria-label="Copier le préfixe">' + ki('copy', 13) + '</button></span></td>' +
                '<td class="wrap">' + esc((k.scopes || []).join(', ') || '—') + '</td><td>' + badge(active ? 'active' : 'revoked', { active: ['success', 'Active'], revoked: ['neutral', 'Révoquée'], expired: ['danger', 'Expirée'] }) + '</td>' +
                '<td>' + fmtDate(k.createdAt, false) + '</td><td>' + fmtDate(k.lastUsedAt) + '</td><td>' + fmtDate(k.expiresAt, false) + '</td>' +
                '<td>' + esc(k.createdBy && k.createdBy.name || '—') + '</td>' +
                '<td class="wrap"><a class="rowact" href="#/settings/api-keys/' + encodeURIComponent(k.id) + '/usage">' + ki('arrow-up-right', 13) + ' Usage</a>' +
                (active ? '<button type="button" class="rowact" data-rotate="' + esc(k.id) + '">' + ki('refresh-cw', 13) + ' Renouveler</button>' +
                  '<button type="button" class="rowact rowact--danger" data-revoke="' + esc(k.id) + '">' + ki('x', 13) + ' Révoquer</button>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
          /* état vide illustré — Arc empty state (uiarc.dev/components/empty-state) */
          : '<div class="es"><span class="es__ico">' + ki('key', 24) + '</span>' +
            '<b>Aucune clé API</b><p>Créez votre première clé pour authentifier vos appels serveur à l’API Fondeo.</p></div>';
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { refetch: loadKeys }); });
    }
    /* révélation unique du secret — Arc password-field : trait d'alerte,
       secret monospace copiable, accusé de réception explicite */
    function reveal(key) {
      $('#ak-reveal').innerHTML = '<div class="sreveal">' +
        '<div class="sreveal__title">' + ki('key', 19) + ' Nouvelle clé créée</div>' +
        '<p class="sreveal__warn">' + ki('circle-alert', 15) + '<span>Ce secret n’est affiché qu’une seule fois et ne pourra plus être récupéré.</span></p>' +
        '<div class="sreveal__key"><code>' + esc(key) + '</code>' +
        '<button type="button" class="copybtn" data-copy="' + esc(key) + '" aria-label="Copier la clé secrète">' + ki('copy', 13) + '<span> Copier la clé</span></button></div>' +
        '<div class="sreveal__foot"><button class="btn btn--secondary btn--sm" type="button" id="ak-ack">' + ki('check', 15) + ' Je l’ai enregistrée</button></div>' +
        '</div>';
      $('#ak-ack').addEventListener('click', function () { $('#ak-reveal').innerHTML = ''; });
      $('#ak-reveal').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    $('#ak-table').addEventListener('click', function (e) {
      var rot = e.target.closest('[data-rotate]');
      var rev = e.target.closest('[data-revoke]');
      if (rot) {
        confirmAction('L’ancienne clé cessera immédiatement de fonctionner. Continuer ?').then(function (ok) {
          if (!ok) return;
          api('POST', '/api-keys/' + encodeURIComponent(rot.getAttribute('data-rotate')) + '/rotate')
            .then(function (res) { toast('Clé renouvelée.', 'ok'); reveal(res.key); return loadKeys(); })
            .catch(function (err) { handleErr(err, { refetch: loadKeys }); });
        });
      } else if (rev) {
        confirmAction('Révoquer cette clé ? Les appels en cours échoueront dès l’appel suivant.').then(function (ok) {
          if (!ok) return;
          api('DELETE', '/api-keys/' + encodeURIComponent(rev.getAttribute('data-revoke')))
            .then(function () { toast('Clé révoquée.', 'ok'); return loadKeys(); })
            .catch(function (err) { handleErr(err, { refetch: loadKeys }); });
        });
      }
    });
    $('#ak-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!allowed) { formMsg($('#ak-msg'), false, 'Création réservée au plan Pro avec e-mail vérifié.'); return; }
      var scopes = [];
      var scR = $('#ak-form [name=scope_READ]'), scW = $('#ak-form [name=scope_WRITE]'), scV = $('#ak-form [name=scope_VERIFY_ONLY]');
      if (scW.checked) scopes = ['WRITE'];
      else {
        if (scR.checked) scopes.push('READ');
        if (scV.checked) scopes.push('VERIFY_ONLY');
      }
      if (!scopes.length) { formMsg($('#ak-msg'), false, 'Choisissez au moins un scope.'); return; }
      var body = { name: $('#f-name').value.trim(), scopes: scopes };
      if ($('#f-expiresAt').value) body.expiresAt = $('#f-expiresAt').value;
      api('POST', '/api-keys', { body: body })
        .then(function (res) { toast('Clé créée.', 'ok'); reveal(res.key); return loadKeys(); })
        .catch(function (err) { handleErr(err, { form: $('#ak-form'), refetch: loadKeys }); });
    });
    return api('GET', '/subscriptions/current').then(function (sub) {
      if (seq !== state.renderSeq) return;
      state._subCache = sub;
      var c = caps(sub);
      if (!c.canUseApiKeys) showBanner($('#ak-gate'), 'upsell', 'L’accès API nécessite le plan Pro et un rôle Owner/Admin.', '#/billing/plans', 'Passer au Pro');
      if (!c.emailVerified) showBanner($('#ak-gate'), 'warning', 'Vérifiez votre e-mail pour créer des clés API.', '#/settings/profile', 'Profil');
      allowed = c.canUseApiKeys && c.emailVerified;
      return loadKeys();
    }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
