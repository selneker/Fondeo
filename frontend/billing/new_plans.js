function screenPlans(view, route, seq) {
    var ui = { interval: 'MONTH' };
    view.innerHTML =
      phead('Plans', 'Abonnement fixe, zéro commission. Paiement chez le fournisseur (Polar / Lemon Squeezy).') +
      '<div id="pl-gate"></div>' +
      '<div id="pl-interval" class="b-seg" role="group" aria-label="Intervalle de facturation"></div>' +
      '<div id="pl-cards"><div class="skl-rows"><i></i><i></i><i></i></div></div>' +
      '<p class="muted" style="margin-top:1rem">Après le paiement, le webhook du fournisseur active le plan. La page « Abonnement » suit l’état en direct.</p>';
    function checkout(planCode, interval) {
      api('POST', '/subscriptions/checkout', { body: { planCode: planCode, interval: interval } })
        .then(function (res) {
          if (res && res.url) window.location.href = res.url;
          else toast('URL de paiement manquante dans la réponse.');
        })
        .catch(function (err) { handleErr(err, { bannerHost: $('#pl-gate') }); });
    }
    /* bascule d'intervalle (Arc segmented control) : re-rendu local des cartes,
       aucun rappel API — les deux prix viennent de la même réponse. */
    function renderInterval() {
      $('#pl-interval').innerHTML =
        '<button type="button" data-interval="MONTH" class="' + (ui.interval === 'MONTH' ? 'on' : '') + '" aria-pressed="' + (ui.interval === 'MONTH' ? 'true' : 'false') + '">' + ki('calendar', 15) + '<span>Mensuel</span></button>' +
        '<button type="button" data-interval="YEAR" class="' + (ui.interval === 'YEAR' ? 'on' : '') + '" aria-pressed="' + (ui.interval === 'YEAR' ? 'true' : 'false') + '">' + ki('coins', 15) + '<span>Annuel</span></button>';
    }
    function featRow(label, ok) {
      return '<li' + (ok ? '' : ' class="no"') + '>' + ki(ok ? 'circle-check' : 'circle-x', 15) + '<span>' + esc(label) + '</span></li>';
    }
    function renderPlans(plans, sub) {
      var container = $('#pl-cards');
      if (!plans.length) {
        container.innerHTML = '<div class="card"><div class="es"><span class="es__ico">' + ki('tag', 24) + '</span>' +
          '<b>Aucun plan disponible</b><p>Le catalogue de plans est momentanément vide. Réessayez plus tard.</p></div></div>';
        return;
      }
      container.innerHTML = '<div class="b-plans">' + plans.map(function (p) {
        var current = sub && sub.plan && sub.plan.code === p.code;
        var price = ui.interval === 'MONTH' ? p.priceMonthly : p.priceYearly;
        var hasPrice = price != null;
        var lim = p.limits || {};
        var feats =
          featRow('Top-ups / jour : ' + (lim.dailyTopups != null ? esc(String(lim.dailyTopups)) : 'illimité'), true) +
          featRow('Accès API' + (p.apiAccess ? '' : ' : non inclus'), !!p.apiAccess) +
          featRow('Vérification de pseudo' + (p.nameVerification ? '' : ' : non incluse'), !!p.nameVerification) +
          featRow('Support prioritaire' + (p.prioritySupport ? '' : ' : standard'), !!p.prioritySupport) +
          (p.trialDays ? featRow('Essai de ' + esc(String(p.trialDays)) + ' jours', true) : '');
        return '<div class="card b-plan' + (current ? ' is-current' : '') + '">' +
          '<div class="b-plan__head"><div>' +
          '<div class="b-plan__name">' + esc(p.name || p.code) + '</div>' +
          '<p class="b-plan__desc">' + esc(p.description || '—') + '</p></div>' +
          (current ? '<span class="bdg bdg--info">Actuel</span>' : '') + '</div>' +
          '<div class="b-plan__price">' +
          '<span class="b-plan__amount">' + (hasPrice ? fmtMoney(price, p.currency) : '—') + '</span>' +
          '<span class="b-plan__per">' + (ui.interval === 'MONTH' ? '/ mois' : '/ an') + '</span></div>' +
          '<ul class="b-plan__feats">' + feats + '</ul>' +
          '<div class="b-plan__foot">' +
          (p.code === 'TRIAL' ? '<p class="b-rc__card-note" style="margin:0">Plan d’essai — activé à l’inscription.</p>'
            : hasPrice
              ? '<button type="button" class="btn btn--primary btn--block" data-checkout="' + esc(p.code) + '|' + ui.interval + '">' +
                (current ? 'Renouveler · ' : 'Choisir · ') + (ui.interval === 'MONTH' ? 'mensuel' : 'annuel') + '</button>'
              : '<p class="b-rc__card-note" style="margin:0">Pas de tarif ' + (ui.interval === 'MONTH' ? 'mensuel' : 'annuel') + ' pour ce plan.</p>') +
          '</div></div>';
      }).join('') + '</div>';
    }
    $('#pl-interval').addEventListener('click', function (e) {
      var b = e.target.closest('[data-interval]');
      if (!b) return;
      ui.interval = b.getAttribute('data-interval');
      renderInterval();
      renderPlans(state._plansCache || [], state._subCache || null);
    });
    $('#pl-cards').addEventListener('click', function (e) {
      var b = e.target.closest('[data-checkout]');
      if (!b) return;
      var p = b.getAttribute('data-checkout').split('|');
      checkout(p[0], p[1]);
    });
    return Promise.all([
      api('GET', '/billing/plans'),
      api('GET', '/subscriptions/current')
    ]).then(function (r) {
      if (seq !== state.renderSeq) return;
      var plans = Array.isArray(r[0]) ? r[0] : (r[0] && r[0].data) || [];
      var sub = r[1];
      state._subCache = sub;
      state._plansCache = plans;
      var c = caps(sub);
      if (!c.emailVerified) showBanner($('#pl-gate'), 'warning', 'Vérifiez votre e-mail avant de démarrer un paiement.', '#/settings/profile', 'Profil');
      if (!c.canManageBilling) showBanner($('#pl-gate'), 'warning', 'Seuls les propriétaires et admins peuvent lancer un paiement.');
      renderInterval();
      renderPlans(plans, sub);
    }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
  }

