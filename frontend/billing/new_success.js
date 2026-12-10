function screenBillingSuccess(view, route, seq) {
    view.innerHTML =
      phead('Paiement en cours de confirmation', 'Le webhook du fournisseur active votre plan — vérification toutes les 5 s pendant 2 minutes.') +
      '<div class="card" id="bsuc-zone">' +
      '<div class="b-hero is-live" style="margin:0;border:0;background:none;padding:0 0 0.9rem">' +
      '<span class="b-hero__ico">' + ki('package-check', 24) + '</span>' +
      '<div><div class="b-hero__title">Vérification de votre abonnement…</div>' +
      '<div class="b-hero__sub"><span>Sondage du webhook du fournisseur</span></div></div></div>' +
      '<div class="loading">Chargement…</div>' +
      '<p class="muted" style="margin-top:1rem"><a href="#/billing/subscription">Voir l’abonnement</a></p></div>';
    var elapsed = 0;
    function check() {
      return api('GET', '/subscriptions/current').then(function (sub) {
        if (seq !== state.renderSeq) return;
        state._subCache = sub;
        if (sub.status === 'ACTIVE' || sub.status === 'TRIALING') {
          toast('Abonnement à jour : ' + esc(sub.plan && sub.plan.name || ''), 'ok');
          go('#/billing/subscription');
          return true;
        }
        $('#bsuc-zone').innerHTML =
          '<div class="b-hero is-live" style="margin:0;border:0;background:none;padding:0 0 0.9rem">' +
          '<span class="b-hero__ico">' + ki('clock', 24) + '</span>' +
          '<div><div class="b-hero__title">Statut actuel : ' + subBadge(sub.status) + '</div>' +
          '<div class="b-hero__sub"><span>Encore en attente du webhook du fournisseur…</span></div></div></div>' +
          '<p class="muted" style="margin-top:1rem"><a href="#/billing/subscription">Voir l’abonnement</a></p>';
        return false;
      }).catch(function () { return false; });
    }
    startPoller(function () {
      elapsed += 5000;
      check().then(function (done) {
        if (done && state.poller) { clearInterval(state.poller); state.poller = null; }
        if (!done && elapsed >= 120000) {
          if (state.poller) { clearInterval(state.poller); state.poller = null; }
          var z = $('#bsuc-zone');
          if (z) z.innerHTML += '<p class="msg is-err">Délai dépassé. Actualisez l’abonnement manuellement.</p>';
        }
      });
    }, 5000, 125000, null);
    return check().then(function (done) { if (!done) { /* le sondage continue */ } });
  }

