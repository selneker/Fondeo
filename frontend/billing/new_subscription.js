function screenSubscription(view, route, seq) {
    view.innerHTML =
      phead('Abonnement', 'Plan courant, limites et historique.') +
      '<div id="bs-zone"><div class="skl-rows"><i></i><i></i><i></i></div></div>';
    function load() {
      return Promise.all([
        api('GET', '/subscriptions/current'),
        api('GET', '/subscriptions/history')
      ]).then(function (r) {
        if (seq !== state.renderSeq) return;
        var sub = r[0], hist = r[1];
        state._subCache = sub;
        var rows = Array.isArray(hist) ? hist : (hist && hist.data) || [];
        var s = sub.subscription || {};
        var isOwner = role() === 'OWNER';
        var active = sub.status === 'ACTIVE' || sub.status === 'TRIALING';
        $('#bs-zone').innerHTML =
          /* bandeau de statut : plan, état, dates, actions (composant ohero du panel) */
          '<div class="b-hero' + (sub.status === 'PAST_DUE' ? '' : (active ? ' is-live' : '')) + '">' +
          '<span class="b-hero__ico">' + ki(active ? 'shield-check' : 'circle-alert', 24) + '</span>' +
          '<div><div class="b-hero__title">' + esc(sub.plan && sub.plan.name || sub.plan && sub.plan.code || '—') + ' ' + subBadge(sub.status) + '</div>' +
          '<div class="b-hero__sub">' +
          '<span>Intervalle : ' + esc(s.interval || '—') + '</span>' +
          '<span>Renouvellement / fin : ' + fmtDate(s.currentPeriodEnd, false) + '</span>' +
          (s.trialEndsAt ? '<span>Fin d’essai : ' + fmtDate(s.trialEndsAt, false) + '</span>' : '') +
          '</div></div>' +
          '<div class="b-hero__actions">' +
          (sub.active && !s.cancelAtPeriodEnd && isOwner ? '<button class="btn btn--destructive btn--sm" type="button" id="bs-cancel">Annuler en fin de période</button>' : '') +
          (s.cancelAtPeriodEnd && isOwner ? '<button class="btn btn--secondary btn--sm" type="button" id="bs-resume">Garder mon abonnement</button>' : '') +
          '<a class="btn btn--secondary btn--sm" href="#/billing/plans">Changer de plan</a>' +
          '</div></div>' +
          '<div class="card">' + kvSections([{ title: 'Plan actuel', fields: [
            { label: 'Plan', value: esc(sub.plan && sub.plan.name || sub.plan && sub.plan.code || '—') },
            { label: 'Statut', value: subBadge(sub.status) },
            { label: 'Intervalle', value: esc(s.interval || '—') },
            { label: 'Renouvellement / fin', value: fmtDate(s.currentPeriodEnd, false) },
            { label: 'Fin d’essai', value: fmtDate(s.trialEndsAt, false) },
            { label: 'Annulation en fin de période', value: cell(s.cancelAtPeriodEnd, 'boolean') }
          ] } ]) +
          '<div class="form-foot"><p class="b-rc__card-note" style="margin:0">Le paiement et la facturation sont gérés chez le fournisseur (Polar / Lemon Squeezy).</p></div></div>' +
          '<div class="card"><h3 class="card__title">Limites</h3>' + statGrid([
            { label: 'Jeux', value: fmtLimit(sub.limits && sub.limits.maxGames) },
            { label: 'Vérifications / jour', value: fmtLimit(sub.limits && sub.limits.dailyPlayerChecks) },
            { label: 'Top-ups / jour', value: fmtLimit(sub.limits && sub.limits.dailyTopups) },
            { label: 'Clés API', value: fmtLimit(sub.limits && sub.limits.maxApiKeys) }
          ]) + (sub.override ? '<p class="muted">Quota spécifique appliqué par un administrateur.</p>' : '') + '</div>' +
          '<div class="card"><h3 class="card__title">Historique</h3>' + timeline(rows.map(function (e) {
            return { title: esc(e.type || '—') + (e.toStatus ? ' ' + subBadge(e.toStatus) : ''), at: fmtDate(e.createdAt), detail: e.fromStatus ? 'depuis ' + e.fromStatus : (e.detail || '') };
          })) + '</div>';
        var cb = $('#bs-cancel');
        if (cb) cb.addEventListener('click', function () {
          confirmAction('Annuler à la fin de la période payée ?').then(function (ok) {
            if (!ok) return;
            api('POST', '/subscriptions/cancel').then(function () { toast('Annulation programmée en fin de période.', 'ok'); load(); })
              .catch(function (err) { handleErr(err, { refetch: load }); });
          });
        });
        var rb = $('#bs-resume');
        if (rb) rb.addEventListener('click', function () {
          api('POST', '/subscriptions/resume').then(function () { toast('Annulation annulée.', 'ok'); load(); })
            .catch(function (err) { handleErr(err, { refetch: load }); });
        });
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
    }
    return load();
  }

