function screenProfile(view, route, seq) {
    view.innerHTML =
      phead('Profil', 'Vos informations, mot de passe et sessions actives.',
        '<a class="btn btn--outline btn--sm" href="#/settings/organization">' + ki('users', 15) + ' Organisation</a>' +
        '<a class="btn btn--outline btn--sm" href="#/settings/api-keys">' + ki('key', 15) + ' Clés API</a>') +
      '<div class="two-col">' +
      '<div><div class="card"><h3 class="card__title">Mes informations</h3>' +
      /* bandeau identité — Arc avatar (uiarc.dev/components/avatar) : cadre
         rond vivant, repli sur l'icône Keyline « user » si l'URL échoue */
      '<div class="pav"><span class="pav__frame" id="pav-frame">' + ki('user', 26) + '</span>' +
      '<div style="min-width:0"><div class="pav__name" id="pav-name">—</div>' +
      '<div class="pav__mail" id="pav-mail"></div></div></div>' +
      '<form id="prof-form" novalidate>' +
      '<label class="field has-ico"><span class="field__label">Nom</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('user') + '</span>' +
      '<input id="f-name" type="text" maxlength="80" autocomplete="name" aria-label="Nom"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Avatar (URL)</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('arrow-up-right') + '</span>' +
      '<input id="f-avatarUrl" type="url" maxlength="500" placeholder="https://…" aria-label="URL de l’avatar"></span></label>' +
      '<label class="field has-ico"><span class="field__label">E-mail <span class="field__req" aria-hidden="true">*</span></span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('mail') + '</span>' +
      '<input id="f-email" type="email" readonly aria-readonly="true" aria-label="E-mail (non modifiable)"></span></label>' +
      '<p class="msg" id="prof-badge" role="status" aria-live="polite"></p>' +
      '<div class="form-foot"><button class="btn btn--secondary" type="submit">' + ki('check', 15) + ' Enregistrer</button>' +
      '<button class="btn btn--outline" type="button" id="prof-resend" hidden>' + ki('send', 15) + ' Renvoyer l’e-mail de vérification</button></div>' +
      '<p class="msg" id="prof-msg" role="status" aria-live="polite"></p></form></div>' +
      '<div class="card"><h3 class="card__title">Mot de passe</h3>' +
      '<form id="pwd-form" novalidate>' +
      '<label class="field has-ico"><span class="field__label">Mot de passe actuel</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('shield-check') + '</span>' +
      '<input id="f-currentPassword" type="password" autocomplete="current-password" aria-label="Mot de passe actuel"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Nouveau mot de passe</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('key') + '</span>' +
      '<input id="f-newPassword" type="password" autocomplete="new-password" aria-label="Nouveau mot de passe"></span>' +
      '<span class="field__help">10 caractères minimum. Toutes vos sessions seront déconnectées.</span></label>' +
      '<div class="form-foot"><button class="btn btn--secondary" type="submit">' + ki('shield-check', 15) + ' Modifier</button></div>' +
      '<p class="msg" id="pwd-msg" role="status" aria-live="polite"></p></form></div></div>' +
      '<div class="card"><h3 class="card__title">Sessions actives</h3>' +
      '<p class="muted" style="margin-bottom:0.8rem">' + ki('clock', 13) + ' Connexions ouvertes avec ce compte — révoquez celles que vous ne reconnaissez pas.</p>' +
      '<div id="sess-table"><div class="skl-rows"><i></i><i></i><i></i></div></div></div>' +
      '</div>';
    function paintPav() {
      var me = state.me || {};
      var url = $('#f-avatarUrl').value.trim();
      var frame = $('#pav-frame');
      if (url) {
        frame.innerHTML = '<img id="pav-img" alt="Avatar">';
        var img = $('#pav-img');
        img.addEventListener('error', function () { frame.innerHTML = ki('user', 26); });
        img.src = url;
      } else {
        frame.innerHTML = ki('user', 26);
      }
      $('#pav-name').textContent = $('#f-name').value.trim() || me.name || '—';
      var verified = !!me.emailVerifiedAt;
      $('#pav-mail').innerHTML = '<span>' + esc(me.email || '—') + '</span>' +
        (verified
          ? '<span class="bdg bdg--success">' + ki('circle-check', 12) + ' E-mail vérifié</span>'
          : '<span class="bdg bdg--warning">' + ki('circle-x', 12) + ' E-mail non vérifié</span>');
      $('#prof-badge').innerHTML = '';
      $('#prof-resend').hidden = verified;
    }
    function loadSessions() {
      $('#sess-table').innerHTML = '<div class="skl-rows"><i></i><i></i><i></i></div>';
      return api('GET', '/auth/sessions').then(function (res) {
        if (seq !== state.renderSeq) return;
        var rows = Array.isArray(res) ? res : (res && res.data) || [];
        $('#sess-table').innerHTML = rows.length
          ? tableHTML([
              { label: 'Ouverte le' }, { label: 'Dernière utilisation' }, { label: 'IP' },
              { label: 'Navigateur' }, { label: 'Expire le' }, { label: '' }
            ], rows, function (s) {
              return '<tr><td>' + fmtDate(s.createdAt) + '</td><td>' + fmtDate(s.lastUsedAt) + '</td><td>' + esc(s.ip || '—') + '</td>' +
                '<td class="wrap" style="max-width:18rem">' + esc(s.userAgent || '—') + '</td><td>' + fmtDate(s.expiresAt) + '</td>' +
                '<td><button type="button" class="rowact" data-revoke-session="' + esc(s.id) + '">' + ki('log-out', 13) + ' Révoquer</button></td></tr>';
            })
          /* état vide illustré — Arc empty state (uiarc.dev/components/empty-state) */
          : '<div class="es"><span class="es__ico">' + ki('clock', 24) + '</span>' +
            '<b>Aucune session listée</b><p>Aucune session active n’est associée à ce compte pour le moment.</p></div>';
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, {}); });
    }
    $('#sess-table').addEventListener('click', function (e) {
      var b = e.target.closest('[data-revoke-session]');
      if (!b) return;
      confirmAction('Révoquer cette session ?').then(function (ok) {
        if (!ok) return;
        api('DELETE', '/auth/sessions/' + encodeURIComponent(b.getAttribute('data-revoke-session')))
          .then(function () { toast('Session révoquée.', 'ok'); loadSessions(); })
          .catch(function (err) { handleErr(err, { refetch: loadSessions }); });
      });
    });
    $('#prof-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var body = { name: $('#f-name').value.trim(), avatarUrl: $('#f-avatarUrl').value.trim() || undefined };
      if (!body.name || body.name.length < 2) { formMsg($('#prof-msg'), false, 'Nom : 2 caractères minimum.'); return; }
      api('PATCH', '/auth/me', { body: body })
        .then(function () { toast('Profil enregistré.', 'ok'); return refreshMe(); })
        .then(function () { if (seq === state.renderSeq) fill(); })
        .catch(function (err) { handleErr(err, { form: $('#prof-form') }); });
    });
    $('#pwd-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var cur = $('#f-currentPassword').value, nw = $('#f-newPassword').value;
      if (!cur || nw.length < 10) { formMsg($('#pwd-msg'), false, 'Renseignez le mot de passe actuel (10 car. min pour le nouveau).'); return; }
      api('POST', '/auth/password/change', { body: { currentPassword: cur, newPassword: nw } })
        .then(function () {
          clearSession(); buildChrome();
          toast('Toutes les sessions ont été révoquées, reconnectez-vous.');
          go('#/login');
        })
        .catch(function (err) { handleErr(err, { form: $('#pwd-form') }); });
    });
    function fill() {
      var me = state.me || {};
      $('#f-name').value = me.name || '';
      $('#f-avatarUrl').value = me.avatarUrl || '';
      $('#f-email').value = me.email || '';
      $('#f-email').readOnly = true;
      paintPav();
    }
    $('#f-name').addEventListener('input', paintPav);
    $('#f-avatarUrl').addEventListener('input', paintPav);
    $('#prof-resend').addEventListener('click', function () {
      api('POST', '/auth/email/resend')
        .then(function () { toast('E-mail de vérification envoyé (3 envois max / 10 min).', 'ok'); })
        .catch(function (err) { handleErr(err, {}); });
    });
    return api('GET', '/auth/me').then(function (me) {
      if (seq !== state.renderSeq) return;
      state.me = me;
      fill();
      return loadSessions();
    }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
