/* ------------------------------------------------------------------ recharge ---
   Écran « Recharge du portefeuille » (revendeur) : maquette « Add credits »
   fournie par le mainteneur. Packs de crédits, montant personnalisé, recharge
   automatique, carte bancaire (champ numéro segmenté 4-4-4-4 à la façon des
   cases OTP de la vérification e-mail), récapitulatif d'achat CollectUI.
   Aucun appel réel d'argent : le paiement par carte est simulé (règle du dépôt),
   le solde et le journal viennent de l'API. */
  var LS_RC_CARD = 'fondeo.rc.card';
  var LS_RC_AUTO = 'fondeo.rc.auto';

  /* valeurs de référence de la maquette (10 USD pour 1 000 crédits) : la
     tarification définitive sera portée par le serveur quand l'intégration
     paiement existera. */
  var RC_PACKS = [
    { credits: 1000, price: 10, bonus: 0 },
    { credits: 5000, price: 50, bonus: 10 },
    { credits: 20000, price: 200, bonus: 15 }
  ];
  var RC_UNIT = 0.01;
  var RC_MIN = 1000, RC_MAX = 20000, RC_STEP = 100;

  function rcFmtNum(n) {
    try { return new Intl.NumberFormat(LOCALE).format(n); } catch (e) { return String(n); }
  }

  /* cases numériques segmentées : généralisation du composant OTP du panel
     (avance, retour, flèches, collage, pavé numérique) pour N chiffres */
  function digitBoxesHTML(id, count, groupSize, label) {
    var parts = [];
    for (var i = 0; i < count; i++) {
      parts.push('<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="' + count + '" data-dig="' + i + '"' +
        ' autocomplete="off" aria-label="' + esc(label) + ', chiffre ' + (i + 1) + ' sur ' + count + '">');
    }
    if (!groupSize || groupSize >= count) return '<div class="ccmini" id="' + id + '" role="group" aria-label="' + esc(label) + '">' + parts.join('') + '</div>';
    /* groupées par blocs (4-4-4-4 comme le recto d'une carte VISA) */
    var groups = '';
    for (var g = 0; g < Math.ceil(count / groupSize); g++) {
      groups += '<span class="ccnum__g">' + parts.slice(g * groupSize, (g + 1) * groupSize).join('') + '</span>';
    }
    return '<div class="ccnum" id="' + id + '" role="group" aria-label="' + esc(label) + '">' + groups + '</div>';
  }

  function bindDigitBoxes(root, count, onChange) {
    var inputs = Array.prototype.slice.call(root.querySelectorAll('input'));
    function sync() { inputs.forEach(function (x) { x.classList.toggle('is-set', !!x.value); }); }
    function val() { return inputs.map(function (x) { return x.value; }).join(''); }
    function focusAt(i) { if (inputs[i]) { inputs[i].focus(); inputs[i].select(); } }
    function changed() { sync(); if (onChange) onChange(val()); }
    inputs.forEach(function (inp, i) {
      inp.addEventListener('input', function () {
        root.classList.remove('is-err', 'is-ok');
        var digits = inp.value.replace(/\D/g, '');
        if (digits.length > 1) {
          digits = digits.slice(0, count);
          inputs.forEach(function (x, k) { x.value = digits.charAt(k) || ''; });
          focusAt(Math.min(digits.length, count - 1));
        } else {
          inp.value = digits.slice(-1);
          if (inp.value && i < count - 1) focusAt(i + 1);
        }
        changed();
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !inp.value && i > 0) {
          e.preventDefault();
          inputs[i - 1].value = '';
          changed();
          focusAt(i - 1);
        } else if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); focusAt(i - 1); }
        else if (e.key === 'ArrowRight' && i < count - 1) { e.preventDefault(); focusAt(i + 1); }
      });
      inp.addEventListener('focus', function () { inp.select(); });
      inp.addEventListener('paste', function (e) {
        e.preventDefault();
        var t = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, count);
        if (!t) return;
        root.classList.remove('is-err', 'is-ok');
        inputs.forEach(function (x, k) { x.value = t.charAt(k) || ''; });
        focusAt(Math.min(t.length, count - 1));
        changed();
      });
    });
    return {
      val: val,
      focus: function () { focusAt(0); },
      err: function (on) { root.classList.toggle('is-err', !!on); },
      ok: function (on) { root.classList.toggle('is-ok', !!on); },
      disable: function (on) { inputs.forEach(function (x) { x.disabled = !!on; }); },
      clear: function () { inputs.forEach(function (x) { x.value = ''; x.classList.remove('is-set'); }); root.classList.remove('is-err', 'is-ok'); }
    };
  }

  function rcLoadCard() {
    try { return JSON.parse(localStorage.getItem(LS_RC_CARD) || 'null'); } catch (e) { return null; }
  }
  function rcSaveCard(c) { try { localStorage.setItem(LS_RC_CARD, JSON.stringify(c)); } catch (e) { /* stockage indisponible */ } }
  function rcLoadAuto() {
    try { return JSON.parse(localStorage.getItem(LS_RC_AUTO) || 'null') || { on: false, threshold: 1000 }; } catch (e) { return { on: false, threshold: 1000 }; }
  }
  function rcSaveAuto(a) { try { localStorage.setItem(LS_RC_AUTO, JSON.stringify(a)); } catch (e) { /* stockage indisponible */ } }

  function screenWalletRecharge(view, route, seq) {
    view.innerHTML =
      phead('Recharge du portefeuille', 'Créditez votre solde revendeur — packs, montant libre et carte bancaire.', '<a class="btn btn--ghost btn--sm" href="#/wallet">Retour au portefeuille</a>') +
      '<div id="rc-zone"><div class="skl-rows"><i></i><i></i><i></i><i></i></div></div>';

    var ui = { mode: 'pack', packIdx: 1, custom: RC_PACKS[1].credits, auto: rcLoadAuto(), card: rcLoadCard(), done: null };
    var wallet = null, days = [];

    /* journal → consommation des 14 derniers jours (déchets de commandes) */
    function bucketDays(entries) {
      var out = [];
      var tf = null;
      try { tf = new Intl.DateTimeFormat('fr-CA', { timeZone: currentTz(), year: 'numeric', month: '2-digit', day: '2-digit' }); } catch (e) { return out; }
      function keyOf(d) { return tf.format(d); }
      var today = keyOf(new Date());
      var sums = {};
      (entries || []).forEach(function (e) {
        if (e.type !== 'ORDER_DEBIT') return;
        var d = new Date(e.createdAt);
        if (isNaN(d)) return;
        var k = keyOf(d);
        sums[k] = (sums[k] || 0) + Math.abs(parseFloat(e.amount) || 0);
      });
      for (var i = 13; i >= 0; i--) {
        var d = new Date(); d.setDate(d.getDate() - i);
        out.push({ key: keyOf(d), today: keyOf(d) === today, v: sums[keyOf(d)] || 0 });
      }
      return out;
    }

    function amount() {
      if (ui.mode === 'pack') {
        var p = RC_PACKS[ui.packIdx];
        return { credits: p.credits, price: p.price, bonus: p.bonus };
      }
      return { credits: ui.custom, price: Math.round(ui.custom * RC_UNIT * 100) / 100, bonus: 0 };
    }

    function render() {
      var z = $('#rc-zone');
      if (!z || !wallet) return;
      var cur = wallet.currency || DEFAULT_CURRENCY;
      var bal = parseFloat(wallet.balance) || 0;
      var last7 = days.slice(-7).reduce(function (a, d) { return a + d.v; }, 0);
      var avg7 = last7 / 7;
      var daysLeft = avg7 > 0 ? Math.floor(bal / avg7) : null;
      var low = avg7 > 0 && bal < avg7 * 3;
      var max = Math.max.apply(null, days.map(function (d) { return d.v; }).concat([0]));
      var a = amount();
      var totalCredits = a.credits + Math.round(a.credits * a.bonus / 100);
      var bars = days.map(function (d, i) {
        var h = max > 0 ? Math.max(3, Math.round(d.v / max * 44)) : 3;
        return '<i style="height:' + h + 'px' + (d.today ? ';background:var(--g-300)' : '') + '"' + (d.today ? ' title="Aujourd’hui"' : '') + '></i>';
      }).join('');

      z.innerHTML = (ui.done ? '<div class="card"><div class="es"><span class="es__ico" style="color:#8bd5a0">' + ki('circle-check', 24) + '</span>' +
        '<b>Recharge simulée confirmée</b>' +
        '<p>' + rcFmtNum(ui.done.credits) + ' crédits pour ' + fmtMoney(ui.done.price, cur) + '. Simulation d’interface : la créditation réelle suivra l’intégration du prestataire de paiement — aucune somme n’a été débitée.</p>' +
        '<a class="btn btn--outline" href="#/wallet">Voir le portefeuille</a></div></div>' : '') +

        /* solde + mini-graphique 14 jours */
        '<div class="card"><div class="b-rc__bal">' +
        '<div><div class="b-rc__label"><span>Solde du portefeuille</span>' +
        (low ? '<span class="b-rc__low">' + ki('circle-alert', 14) + ' En baisse</span>' : '') + '</div>' +
        '<div class="b-rc__big">' + fmtMoney(wallet.balance, cur) + '</div>' +
        '<p class="b-rc__sub">' + (daysLeft != null
          ? '≈ ' + rcFmtNum(daysLeft) + ' jour' + (daysLeft > 1 ? 's' : '') + ' restants à ' + fmtMoney(Math.round(avg7 * 100) / 100, cur) + ' / jour'
          : 'Aucune consommation mesurée sur les 7 derniers jours.') + '</p></div>' +
        '<div><div class="b-rc__bars" aria-hidden="true">' + bars + '</div>' +
        '<div class="b-rc__bars-label">14 derniers jours</div></div></div></div>' +

        /* packs de crédits */
        '<div class="card"><div class="b-rc__head2"><h2>' + ki('coins', 17) + ' Recharger</h2>' +
        '<span class="b-rc__per">' + fmtMoney(10, cur) + ' pour 1 000 crédits</span></div>' +
        '<div class="b-rc__opts">' + RC_PACKS.map(function (p, i) {
          return '<button type="button" class="b-rc__opt' + (ui.mode === 'pack' && ui.packIdx === i ? ' is-on' : '') + '" data-pack="' + i + '"' +
            ' aria-pressed="' + (ui.mode === 'pack' && ui.packIdx === i ? 'true' : 'false') + '">' +
            '<span class="b-rc__opt-num">' + rcFmtNum(p.credits) + '</span>' +
            '<span class="b-rc__opt-price"><span>' + fmtMoney(p.price, cur) + '</span>' +
            (p.bonus ? '<span class="b-rc__bonus">+' + p.bonus + ' %</span>' : '') + '</span></button>';
        }).join('') + '</div>' +
        '<p class="b-rc__card-note" style="margin:0.8rem 0 0">Tarifs et bonus de référence de la maquette — la tarification définitive sera portée par le serveur.</p></div>' +

        /* montant personnalisé */
        '<div class="card"><div class="b-rc__head2"><h2>' + ki('sliders-horizontal', 17) + ' Montant personnalisé</h2>' +
        '<span class="b-rc__val" id="rc-custom-val">' + rcFmtNum(ui.custom) + ' crédits</span></div>' +
        '<div class="rc-slider"><span class="rc-slider__track" aria-hidden="true"></span>' +
        '<span class="rc-slider__fill" id="rc-fill" aria-hidden="true"></span>' +
        '<input id="rc-slider" type="range" min="' + RC_MIN + '" max="' + RC_MAX + '" step="' + RC_STEP + '" value="' + ui.custom + '"' +
        ' aria-label="Montant en crédits"></div>' +
        '<p class="b-rc__card-note" style="margin:0.6rem 0 0">' + rcFmtNum(RC_MIN) + ' à ' + rcFmtNum(RC_MAX) + ' crédits, par pas de ' + rcFmtNum(RC_STEP) + '.</p></div>' +

        /* recharge automatique */
        '<div class="card"><div class="b-rc__auto-head"><div>' +
        '<h2 style="font-family:var(--font-display);font-weight:600;font-size:1.06rem;margin:0">' + ki('zap', 17) + ' Recharge automatique</h2>' +
        '<p class="b-rc__auto-sub">Recharge automatique du montant sélectionné.</p></div>' +
        '<button type="button" class="rc-switch" id="rc-auto" role="switch" aria-checked="' + (ui.auto.on ? 'true' : 'false') + '" aria-label="Activer la recharge automatique"></button></div>' +
        '<div class="b-rc__refill"><span class="b-rc__refill-label' + (ui.auto.on ? '' : ' is-dim') + '" id="rc-th-label">Recharger sous</span>' +
        '<div class="seg" role="group" aria-label="Seuil de recharge">' + [500, 1000, 2500].map(function (v) {
          return '<button type="button" data-threshold="' + v + '" class="' + (ui.auto.threshold === v ? 'on' : '') + '"' +
            ' aria-pressed="' + (ui.auto.threshold === v ? 'true' : 'false') + '">' + rcFmtNum(v) + '</button>';
        }).join('') + '</div></div>' +
        '<p class="b-rc__card-note" style="margin:0.8rem 0 0">Préférence conservée dans ce navigateur — l’automatisation serveur suivra l’intégration paiement.</p></div>' +

        /* carte bancaire */
        '<div class="card"><h3 class="card__title">' + ki('credit-card', 17) + ' Carte bancaire</h3>' +
        (ui.card
          ? '<div class="b-rc__card"><span class="b-rc__cc">' + esc(ui.card.brand) + '</span>' +
          '<div><div class="b-rc__cc-num">' + esc(ui.card.brand) + ' •••• ' + esc(ui.card.last4) + '</div>' +
          '<div class="b-rc__cc-exp">Expire ' + esc(ui.card.exp) + '</div></div>' +
          '<button type="button" class="btn btn--outline btn--sm" style="margin-left:auto" id="rc-card-change">Changer</button></div>'
          : '<div class="b-rc__card"><span class="b-rc__cc" style="opacity:.35">' + ki('credit-card', 18) + '</span>' +
          '<div><div class="b-rc__cc-num">Aucune carte enregistrée</div>' +
          '<div class="b-rc__cc-exp">Ajoutez une carte pour recharger en un clic.</div></div>' +
          '<button type="button" class="btn btn--primary btn--sm" style="margin-left:auto" id="rc-card-add">' + ki('circle-plus', 15) + '<span>Ajouter</span></button></div>') +
        '<p class="b-rc__card-note" style="margin:0.8rem 0 0">Carte mémorisée localement (marque et quatre derniers chiffres) — aucune donnée de carte n’est envoyée au serveur.</p></div>' +

        /* récapitulatif + achat */
        '<div class="card"><h3 class="card__title">' + ki('receipt', 17) + ' Récapitulatif</h3>' +
        '<div class="b-rc__sum"><div>' +
        '<div class="b-rc__sum-credits" id="rc-sum-credits">' + rcFmtNum(totalCredits) + ' crédits</div>' +
        '<div class="b-rc__sum-bonus" id="rc-sum-bonus">' + (a.bonus ? 'inclut ' + rcFmtNum(Math.round(a.credits * a.bonus / 100)) + ' de bonus' : 'sans bonus') + '</div></div>' +
        '<div class="b-rc__sum-total" id="rc-sum-total">' + fmtMoney(a.price, cur) + '</div></div>' +
        '<div class="form-foot"><button class="btn btn--primary btn--block" type="button" id="rc-buy">Acheter des crédits</button></div>' +
        '<p class="b-rc__note">' + ki('lock', 14) + '<span>Paiement simulé — aucune somme réelle n’est débitée. Les crédits n’expirent pas.</span></p></div>';

      syncFill();
    }

    function syncFill() {
      var f = $('#rc-fill');
      var s = $('#rc-slider');
      if (!f || !s) return;
      f.style.width = ((ui.custom - RC_MIN) / (RC_MAX - RC_MIN) * 100) + '%';
    }
    function updateCustomViews() {
      var a = amount();
      var cv = $('#rc-custom-val');
      if (cv) cv.textContent = rcFmtNum(ui.custom) + ' crédits';
      syncFill();
      var sc = $('#rc-sum-credits'), sb = $('#rc-sum-bonus'), st = $('#rc-sum-total');
      if (sc) sc.textContent = rcFmtNum(a.credits + Math.round(a.credits * a.bonus / 100)) + ' crédits';
      if (sb) sb.textContent = a.bonus ? 'inclut ' + rcFmtNum(Math.round(a.credits * a.bonus / 100)) + ' de bonus' : 'sans bonus';
      if (st) st.textContent = fmtMoney(a.price, wallet ? (wallet.currency || DEFAULT_CURRENCY) : DEFAULT_CURRENCY);
    }

    /* ------------------------------------------------------------- carte --- */
    function openCardForm() {
      var formHTML =
        '<form id="rc-card-form" novalidate>' +
        '<span class="field__label">Numéro de carte (16 chiffres)</span>' +
        digitBoxesHTML('rc-cardnum', 16, 4, 'Numéro de carte') +
        '<p class="field__help">Saisissez le numéro comme sur le recto de votre carte VISA, par blocs de quatre.</p>' +
        '<div style="margin-top:1rem"><span class="field__label">Expiration (MM / AA)</span>' +
        digitBoxesHTML('rc-cardexp', 4, 0, 'Expiration') + '</div>' +
        '<div style="margin-top:1rem"><span class="field__label">CVC</span>' +
        digitBoxesHTML('rc-cardcvc', 3, 0, 'CVC') + '</div>' +
        '<div style="margin-top:1rem">' +
        fieldHTML({ name: 'rcName', label: 'Nom sur la carte', type: 'text', required: true, placeholder: 'Prénom Nom', autocomplete: 'cc-name' }) +
        '</div><p class="msg" id="rc-card-msg" role="status" aria-live="polite"></p>' +
        '<div class="form-foot"><button class="btn btn--primary" type="submit">Enregistrer la carte</button></div></form>';
      modal({ title: 'Carte bancaire', bodyHTML: formHTML, confirmLabel: null, cancelLabel: 'Fermer' });
      /* modal() vide son DOM à la fermeture : les valeurs se lisent au moment
         du clic grâce aux écouteurs posés ici, avant la résolution (leçon du
         correctif « Changer le rôle »). */
      var num = bindDigitBoxes($('#rc-cardnum'), 16);
      var exp = bindDigitBoxes($('#rc-cardexp'), 4);
      var cvc = bindDigitBoxes($('#rc-cardcvc'), 3);
      var form = $('#rc-card-form');
      if (!form) return;
      num.focus();
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var n = num.val(), x = exp.val(), c = cvc.val();
        var name = $('#f-rcName') ? $('#f-rcName').value.trim() : '';
        var bad = [];
        if (n.length !== 16) bad.push('numéro incomplet');
        if (x.length !== 4 || +x.slice(0, 2) < 1 || +x.slice(0, 2) > 12) bad.push('expiration invalide');
        if (c.length !== 3) bad.push('CVC incomplet');
        if (!name) bad.push('nom requis');
        num.err(n.length !== 16); exp.err(x.length !== 4 || +x.slice(0, 2) < 1 || +x.slice(0, 2) > 12); cvc.err(c.length !== 3);
        if (bad.length) { formMsg($('#rc-card-msg'), false, 'Vérifiez : ' + bad.join(', ') + '.'); return; }
        ui.card = { brand: n.charAt(0) === '4' ? 'VISA' : 'Carte', last4: n.slice(-4), exp: x.slice(0, 2) + '/' + x.slice(2) };
        rcSaveCard(ui.card);
        var no = $('#panel-modal [data-pm-no]');
        if (no) no.click();
        toast('Carte enregistrée (simulation locale).', 'ok');
        render();
      });
    }

    /* ------------------------------------------------------------- achat --- */
    function openBuy() {
      if (!ui.card) {
        modal({ title: 'Carte requise', bodyHTML: '<p>Ajoutez d’abord une carte bancaire pour lancer une recharge.</p>', confirmLabel: 'Ajouter une carte' })
          .then(function (ok) { if (ok) openCardForm(); });
        return;
      }
      var a = amount();
      var totalCredits = a.credits + Math.round(a.credits * a.bonus / 100);
      var cur = wallet ? (wallet.currency || DEFAULT_CURRENCY) : DEFAULT_CURRENCY;
      modal({
        title: 'Confirmer la recharge',
        bodyHTML:
          '<div class="osum" style="position:static">' +
          '<div class="card__row"><span>Crédits</span><span>' + rcFmtNum(totalCredits) + '</span></div>' +
          (a.bonus ? '<div class="card__row"><span>Bonus inclus</span><span>+' + rcFmtNum(Math.round(a.credits * a.bonus / 100)) + '</span></div>' : '') +
          '<div class="card__row"><span>Carte</span><span>' + esc(ui.card.brand) + ' •••• ' + esc(ui.card.last4) + '</span></div>' +
          '<div class="osum__total"><span class="b-rc__per">Total</span><b>' + fmtMoney(a.price, cur) + '</b></div></div>' +
          '<p class="b-rc__note" style="margin-top:0.9rem">' + ki('lock', 14) + '<span>Paiement simulé : aucune somme n’est débitée.</span></p>',
        confirmLabel: 'Payer ' + fmtMoney(a.price, cur),
        cancelLabel: 'Annuler'
      }).then(function (ok) {
        if (!ok) return;
        var b = $('#rc-buy');
        if (b) { btnLoading(b, true); b.disabled = true; }
        window.setTimeout(function () {
          if (seq !== state.renderSeq) return;
          if (b && b.isConnected) { btnLoading(b, false); b.disabled = false; }
          ui.done = { credits: totalCredits, price: a.price };
          render();
          toast('Recharge simulée confirmée.', 'ok');
          /* solde rafraîchi depuis l'API : rien n'est inventé localement. */
          api('GET', '/wallet').then(function (w) {
            if (seq !== state.renderSeq) return;
            wallet = w || {};
            render();
          }).catch(function () { /* le solde sera rafraîchi au prochain passage */ });
        }, 1400);
      });
    }

    /* ------------------------------------------------------------ events --- */
    $('#rc-zone').addEventListener('click', function (e) {
      var pk = e.target.closest('[data-pack]');
      if (pk) {
        ui.mode = 'pack'; ui.packIdx = +pk.getAttribute('data-pack');
        ui.custom = RC_PACKS[ui.packIdx].credits;
        render(); return;
      }
      var th = e.target.closest('[data-threshold]');
      if (th) {
        ui.auto.threshold = +th.getAttribute('data-threshold');
        rcSaveAuto(ui.auto); render(); return;
      }
      if (e.target.closest('#rc-auto')) {
        ui.auto.on = !ui.auto.on;
        rcSaveAuto(ui.auto); render(); return;
      }
      if (e.target.closest('#rc-card-add') || e.target.closest('#rc-card-change')) { openCardForm(); return; }
      if (e.target.closest('#rc-buy')) { openBuy(); return; }
    });
    $('#rc-zone').addEventListener('input', function (e) {
      if (e.target.id !== 'rc-slider') return;
      ui.mode = 'custom';
      ui.custom = +e.target.value || RC_MIN;
      updateCustomViews();
    });

    function load() {
      return Promise.all([
        api('GET', '/wallet'),
        api('GET', '/wallet/entries', { query: { pageSize: 50 } }).catch(function () { return { data: [] }; })
      ]).then(function (r) {
        if (seq !== state.renderSeq) return;
        wallet = r[0] || {};
        days = bucketDays((r[1] && r[1].data) || []);
        render();
      }).catch(function (err) { if (seq === state.renderSeq) handleErr(err, { view: view }); });
    }
    return load();
  }

