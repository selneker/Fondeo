function screenOrganization(view, route, seq) {
    view.innerHTML =
      phead('Organisation', 'Nom, fuseau horaire, membres et jeux sélectionnés.') +
      '<div id="org-gate"></div>' +
      '<div class="card"><h3 class="card__title">Paramètres</h3>' +
      '<form id="org-form" novalidate><div class="fgrid">' +
      '<label class="field has-ico"><span class="field__label">Nom de l’organisation</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('users') + '</span>' +
      '<input id="f-name" type="text" maxlength="80" aria-label="Nom de l’organisation"></span></label>' +
      '<label class="field has-ico"><span class="field__label">Fuseau horaire</span>' +
      '<span class="field__wrap"><span class="field__ico">' + ki('pin') + '</span>' +
      '<input id="f-timezone" type="text" placeholder="Indian/Antananarivo" aria-label="Fuseau horaire"></span>' +
      '<span class="field__help">Fuseau IANA — pilote l’affichage des dates et le reset des quotas.</span></label>' +
      '</div><div class="form-foot"><button class="btn btn--secondary" type="submit">' + ki('check', 15) + ' Enregistrer</button></div>' +
      '<p class="msg" id="org-msg" role="status" aria-live="polite"></p></form></div>' +
      '<div class="card"><h3 class="card__title">Membres</h3><div id="mem-table"><div class="skl-rows"><i></i><i></i><i></i></div></div></div>' +
      '<div class="card"><h3 class="card__title">Jeux du catalogue</h3>' +
      /* jauge de sélection — Arc usage meter (uiarc.dev/components/usage-meter) :
         la limite de jeux du plan se lit d’un coup d’œil, warning puis
         dépassement en rose, bouton bloqué au-delà de la limite */
      '<div class="pick-meter" id="org-games-meter"></div>' +
      '<div id="games-table"><div class="skl-rows"><i></i><i></i><i></i></div></div>' +
      '<div class="form-foot"><button class="btn btn--secondary" type="button" id="games-save">' + ki('gamepad', 15) + ' Enregistrer la sélection</button></div>' +
      '<p class="msg" id="games-msg" role="status" aria-live="polite"></p></div>';
    var canAdmin = false, isOwner = false, maxGames = null;
    function loadMembers() {
      return api('GET', '/organizations/current/members').then(function (res) {
        if (seq !== state.renderSeq) return;
        var rows = Array.isArray(res) ? res : (res && res.data) || [];
        $('#mem-table').innerHTML = rows.length
          ? '<div class="tmeta"><span><b>' + rows.length + '</b> membre' + (rows.length > 1 ? 's' : '') + '</span>' +
            '<span>' + ki('users', 13) + ' Seul le propriétaire peut changer les rôles.</span></div>' +
            tableHTML([
              { label: 'Membre' }, { label: 'E-mail' }, { label: 'Rôle' }, { label: 'Membre depuis' }, { label: 'Dernière connexion' }, { label: '' }
            ], rows, function (m) {
              return '<tr><td>' + esc(m.user && m.user.name || '—') + '</td><td>' + esc(m.user && m.user.email || '—') + '</td>' +
                '<td>' + badge(m.role, ROLE_STATUS) + '</td><td>' + fmtDate(m.joinedAt, false) + '</td><td>' + fmtDate(m.user && m.user.lastLoginAt) + '</td>' +
                '<td>' + (isOwner && m.role !== 'OWNER'
                  ? '<button type="button" class="rowact" data-role-user="' + esc(m.userId) + '" data-role-cur="' + esc(m.role) + '">Changer le rôle</button>' : '') + '</td></tr>';
            })
          : '<div class="es"><span class="es__ico">' + ki('users', 24) + '</span>' +
            '<b>Aucun membre</b><p>Aucun membre n’est rattaché à cette organisation.</p></div>';
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, {}); });
    }
    $('#mem-table').addEventListener('click', function (e) {
      var b = e.target.closest('[data-role-user]');
      if (!b) return;
      var uid = b.getAttribute('data-role-user');
      /* Défaut préexistant corrigé : modal() vide son DOM avant de résoudre
         la promesse, donc #role-select n’existe plus dans le .then. Le choix
         est capturé par un écouteur « once » posé AVANT l’ouverture — il
         s’exécute avant le gestionnaire interne de la modale et lit la valeur
         pendant que le <select> est encore dans le DOM. */
      var newRole = 'ADMIN';
      $('#panel-modal').addEventListener('click', function rolePick(e2) {
        if (!e2.target.closest('[data-pm-yes]')) return;
        var s = document.getElementById('role-select');
        if (s) newRole = s.value;
      }, { once: true });
      modal({
        title: 'Changer le rôle',
        bodyHTML: '<label class="field"><span class="field__label">Nouveau rôle</span>' +
          '<select id="role-select"><option value="ADMIN">Admin</option><option value="MEMBER">Membre</option></select></label>',
        confirmLabel: 'Appliquer'
      }).then(function (ok) {
        if (!ok) return;
        api('PATCH', '/organizations/current/members/' + encodeURIComponent(uid), { body: { role: newRole } })
          .then(function () { toast('Rôle modifié.', 'ok'); loadMembers(); })
          .catch(function (err) { handleErr(err, { refetch: loadMembers }); });
      });
    });
    function loadGames(selectedCodes) {
      return api('GET', '/organizations/current/games').then(function (res) {
        if (seq !== state.renderSeq) return;
        var rows = Array.isArray(res) ? res : (res && res.data) || [];
        var sel = selectedCodes || rows.filter(function (g) { return g.selected; }).map(function (g) { return g.code; });
        $('#games-table').innerHTML = rows.length
          ? '<div class="tblwrap"><table class="tbl games-pick"><thead><tr><th></th><th>Jeu</th><th>Code</th><th>Autorisé à l’essai</th><th>Disponible</th><th>Sélectionné</th></tr></thead><tbody>' +
            rows.map(function (g) {
              return '<tr><td><input type="checkbox" aria-label="Sélectionner ' + esc(g.name) + '" data-game-code="' + esc(g.code) + '"' + (sel.indexOf(g.code) !== -1 ? ' checked' : '') + (g.available === false ? ' title="Indisponible pour votre plan"' : '') + '></td>' +
                '<td>' + esc(g.name) + '</td><td><code class="code">' + esc(g.code) + '</code></td>' +
                '<td>' + cell(g.trialAllowed, 'boolean') + '</td><td>' + cell(g.available, 'boolean') + '</td><td>' + cell(g.selected, 'boolean') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div class="es"><span class="es__ico">' + ki('gamepad', 24) + '</span>' +
            '<b>Aucun jeu disponible</b><p>Aucun jeu du catalogue n’est proposé à votre organisation pour l’instant.</p></div>';
        $$('#games-table [data-game-code]').forEach(function (cb) {
          cb.addEventListener('change', checkLimit);
        });
        checkLimit();
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, {}); });
    }
    function selectedCodes() {
      return $$('#games-table [data-game-code]').filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-game-code'); });
    }
    function checkLimit() {
      var n = selectedCodes().length;
      var meter = $('#org-games-meter');
      if (!meter) return;
      if (maxGames != null) {
        var pct = Math.min(100, Math.round(n / maxGames * 100));
        var over = n > maxGames, warn = !over && pct >= 80;
        meter.innerHTML = '<div class="qm-row"><span>' + (over ? 'Trop de jeux pour votre plan' : 'Limite du plan') + '</span>' +
          '<span><b>' + n + '</b> / ' + maxGames + ' sélectionné(s)</span></div>' +
          '<div class="qm' + (over ? ' qm--ko' : warn ? ' qm--warn' : '') + '"><i style="width:' + pct + '%"></i></div>';
        $('#games-save').disabled = over;
        $('#games-msg').className = 'msg' + (over ? ' is-err' : '');
        if (over) $('#games-msg').textContent = 'Trop de jeux sélectionnés pour votre plan.';
        else if ($('#games-msg').classList.contains('is-err')) $('#games-msg').textContent = '';
      } else {
        meter.innerHTML = '<div class="qm-row"><span>Aucune limite de plan</span><span><b>' + n + '</b> jeu(x) sélectionné(s)</span></div>';
      }
    }
    $('#games-save').addEventListener('click', function () {
      api('PUT', '/organizations/current/games', { body: { gameCodes: selectedCodes() } })
        .then(function () {
          toast('Catalogue de l’organisation enregistré.', 'ok');
          state.games = null;
          return loadGames();
        })
        .catch(function (err) { handleErr(err, {}); });
    });
    $('#org-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!canAdmin) { formMsg($('#org-msg'), false, 'Réservé aux propriétaires et admins.'); return; }
      var body = { name: $('#f-name').value.trim() };
      var tz = $('#f-timezone').value.trim();
      if (tz) body.timezone = tz;
      api('PATCH', '/organizations/current', { body: body })
        .then(function () { toast('Organisation enregistrée.', 'ok'); return refreshMe(); })
        .catch(function (err) { handleErr(err, { form: $('#org-form') }); });
    });
    return Promise.all([
      api('GET', '/organizations/current'),
      api('GET', '/subscriptions/current')
    ]).then(function (r) {
      if (seq !== state.renderSeq) return;
      var org = r[0], sub = r[1];
      state._subCache = sub;
      maxGames = (org.limits && org.limits.maxGames != null) ? org.limits.maxGames : (sub.limits && sub.limits.maxGames != null ? sub.limits.maxGames : null);
      canAdmin = role() === 'OWNER' || role() === 'ADMIN';
      isOwner = role() === 'OWNER';
      $('#f-name').value = org.name || '';
      $('#f-timezone').value = org.timezone || '';
      if (!canAdmin) showBanner($('#org-gate'), 'warning', 'Seuls les propriétaires et admins peuvent modifier ces paramètres.');
      return Promise.all([loadMembers(), loadGames()]);
    }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }
