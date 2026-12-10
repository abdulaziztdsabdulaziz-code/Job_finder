(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var tg = (window.Telegram && window.Telegram.WebApp) || null;
  var initData = (tg && tg.initData) || '';

  var state = {
    lang: 'ru',
    locales: {},
    bootstrap: null,
    requests: [],
    deals: [],
    activeCat: '',
    search: '',
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function tr(key, fallback) {
    return (state.locales[state.lang] && state.locales[state.lang][key]) || fallback || key;
  }

  function updateOnlineStatus() {
    var banner = $('offline-banner');
    if (navigator.onLine === false) banner.classList.remove('hidden');
    else banner.classList.add('hidden');
  }
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();

  async function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    if (initData) headers['Authorization'] = 'tma ' + initData;
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    var res = await fetch(path, Object.assign({}, opts, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var msg = (data.error && (data.error.detail || data.error.message)) || ('HTTP ' + res.status);
      throw new Error(msg);
    }
    return data;
  }

  async function loadLocales() {
    var results = await Promise.all([
      fetch('locales/ru.json').then(function (r) { return r.json(); }).catch(function () { return {}; }),
      fetch('locales/uz.json').then(function (r) { return r.json(); }).catch(function () { return {}; }),
    ]);
    state.locales.ru = results[0];
    state.locales.uz = results[1];
  }

  function applyStaticLabels() {
    $('btn-lang').textContent = state.lang.toUpperCase();
    $('btn-new-req').textContent = tr('board.new_btn', '+ Запрос');
    $('search-input').placeholder = tr('board.search');
    $('lbl-earn-path').textContent = tr('learn.earn_path');
    $('lbl-scanner').textContent = tr('learn.scanner');
    $('btn-scan').textContent = tr('learn.scan_btn');
    $('lbl-quests').textContent = tr('learn.quests');
    $('lbl-academy').textContent = tr('learn.academy');
    $('lbl-motion').textContent = tr('profile.motion');
    var tabKeys = ['tab.board', 'tab.deals', 'tab.learn', 'tab.profile'];
    document.querySelectorAll('#tabs .tab').forEach(function (btn, idx) {
      btn.textContent = tr(tabKeys[idx], btn.textContent);
    });
  }

  /* ---- Sheet helpers ---- */
  var wrap = $('sheet-wrap'), sheet = $('sheet');
  function openSheet(title, htmlContent) {
    $('sheet-title').textContent = title;
    $('sheet-body').innerHTML = htmlContent;
    wrap.classList.add('on');
    JF.haptic('light');
  }
  function closeSheet() {
    sheet.classList.add('is-closing');
    setTimeout(function () {
      wrap.classList.remove('on');
      sheet.classList.remove('is-closing');
    }, document.documentElement.getAttribute('data-motion') === 'off' ? 0 : 240);
  }
  $('close-sheet').addEventListener('click', closeSheet);
  $('backdrop').addEventListener('click', closeSheet);

  /* ---- Tabs ---- */
  var tabs = $('tabs');
  var views = { board: $('view-board'), deals: $('view-deals'), learn: $('view-learn'), profile: $('view-profile') };
  tabs.querySelectorAll('.tab').forEach(function (t, i) {
    t.addEventListener('click', function () {
      var name = t.dataset.tab;
      tabs.style.setProperty('--i', i);
      tabs.querySelectorAll('.tab').forEach(function (x, j) { x.setAttribute('aria-selected', j === i); });
      Object.keys(views).forEach(function (k) { views[k].classList.toggle('hidden', k !== name); });
      JF.haptic('select');
      if (name === 'deals') loadDeals();
    });
  });

  /* ---- Renderers ---- */
  function renderCategories() {
    var cats = (state.bootstrap && state.bootstrap.categories) || [];
    var container = $('cat-filters');
    var html = '<button class="btn sm ' + (state.activeCat === '' ? '' : 'alt') + '" data-cat="">Все</button>';
    cats.forEach(function (c) {
      var lbl = state.lang === 'uz' ? c.name_uz : c.name_ru;
      html += '<button class="btn sm ' + (state.activeCat === c.id ? '' : 'alt') + '" data-cat="' + escapeHtml(c.id) + '">' + escapeHtml(lbl) + '</button>';
    });
    container.innerHTML = html;
    container.querySelectorAll('[data-cat]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.activeCat = b.dataset.cat;
        renderCategories();
        loadRequests();
      });
    });
  }

  function renderRequests() {
    var list = $('board-list');
    if (!state.requests.length) {
      list.innerHTML = '<div class="card" style="text-align:center"><img src="brand/empty-state.static.svg" alt="" width="180" class="jf-float"><p class="dim">' + escapeHtml(tr('board.empty')) + '</p></div>';
      return;
    }
    var html = '';
    state.requests.forEach(function (r) {
      var why = (r.why_seen && r.why_seen[0]) ? '<span class="chip">' + escapeHtml(r.why_seen[0]) + '</span>' : '';
      var off = r.is_official ? '<span class="chip ok">JobFinder Official</span>' : '';
      html += '<article class="item jf-card-hover">' +
        '<div class="row" style="justify-content:space-between"><strong>' + escapeHtml(r.title) + '</strong><span>' + Number(r.budget_amount_minor || 0).toLocaleString('ru-RU') + ' ' + escapeHtml(r.currency || 'UZS') + '</span></div>' +
        '<p class="dim" style="margin:6px 0">' + escapeHtml(r.description.slice(0, 120)) + '</p>' +
        '<div class="row" style="margin-bottom:8px">' + off + why + '<span class="dim">' + Number(r.responses_count || 0) + '/' + Number(r.max_responses || 10) + ' откл.</span></div>' +
        '<div class="row"><button class="btn sm jf-press" data-open-req="' + escapeHtml(r.id) + '">Подробнее</button>' +
        '<button class="btn sm alt jf-press" data-save-req="' + escapeHtml(r.id) + '">' + (r.saved ? '♥' : '♡') + '</button></div>' +
        '</article>';
    });
    list.innerHTML = html;
    JF.stagger(list);
    list.querySelectorAll('[data-open-req]').forEach(function (b) {
      b.addEventListener('click', function () { openRequestDetail(b.dataset.openReq); });
    });
    list.querySelectorAll('[data-save-req]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!initData) return;
        await api('/api/v1/requests/' + b.dataset.saveReq + '/save', { method: 'POST' });
        loadRequests();
      });
    });
  }

  function openRequestDetail(reqId) {
    var r = state.requests.find(function (x) { return x.id === reqId; });
    if (!r) return;
    var savedDraft = '';
    try { savedDraft = localStorage.getItem('jf.draft.pitch.' + reqId) || ''; } catch (e) {}
    var isOwner = state.bootstrap && state.bootstrap.user && r.requester_id === state.bootstrap.user.telegram_id;
    var html = '<p>' + escapeHtml(r.description) + '</p>' +
      '<div class="warn-box" data-jf-critical>' + escapeHtml(tr('board.safe_check')) + '</div>';

    if (isOwner) {
      html += '<h3>Отклики на ваш запрос</h3><div id="owner-responses" class="list"><div class="jf-skeleton" style="height:44px"></div></div>';
    } else {
      html += '<label class="dim">Твой отклик (автосохранение черновика)</label>' +
        '<textarea class="textarea" id="pitch-text" placeholder="Что сделаю, сроки и похожий пример…">' + escapeHtml(savedDraft) + '</textarea>' +
        '<div class="row">' +
        '<button class="btn jf-btn jf-press" id="btn-send-pitch" data-state="idle">' +
        '<svg data-jf-check width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' +
        '<span>' + escapeHtml(tr('board.apply')) + '</span></button>' +
        '<button class="btn sm alt jf-press" id="btn-report-req">Пожаловаться</button>' +
        '</div><p class="dim" id="pitch-msg"></p>';
    }
    openSheet(r.title, html);

    if (isOwner) {
      loadOwnerResponses(reqId);
      return;
    }
    var pitchEl = $('pitch-text');
    pitchEl.addEventListener('input', function () {
      try { localStorage.setItem('jf.draft.pitch.' + reqId, pitchEl.value); } catch (e) {}
    });
    $('btn-send-pitch').addEventListener('click', async function () {
      var btn = $('btn-send-pitch');
      JF.btnState(btn, 'loading');
      try {
        await api('/api/v1/requests/' + reqId + '/responses', {
          method: 'POST',
          headers: { 'Idempotency-Key': 'resp-' + reqId + '-' + Date.now() },
          body: JSON.stringify({ message: pitchEl.value, price_amount_minor: r.budget_amount_minor || 0, eta_days: 3 }),
        });
        try { localStorage.removeItem('jf.draft.pitch.' + reqId); } catch (e) {}
        JF.btnState(btn, 'success');
        $('pitch-msg').textContent = tr('board.applied');
        loadRequests();
      } catch (err) {
        JF.btnState(btn, 'error', err.message);
        $('pitch-msg').textContent = err.message;
      }
    });
    $('btn-report-req').addEventListener('click', async function () {
      await api('/api/v1/requests/' + reqId + '/report', {
        method: 'POST',
        body: JSON.stringify({ reason_code: 'suspicious_request', details: 'Reported from Mini App' }),
      });
      $('pitch-msg').textContent = 'Жалоба отправлена модераторам.';
    });
  }

  async function loadOwnerResponses(reqId) {
    var box = $('owner-responses');
    try {
      var res = await api('/api/v1/requests/' + reqId + '/responses');
      if (!res.items.length) { box.innerHTML = '<p class="dim">Откликов пока нет.</p>'; return; }
      box.innerHTML = res.items.map(function (resp) {
        return '<div class="item"><strong>' + escapeHtml(resp.worker_card.display_name) + ' (Lv.' + resp.worker_card.level + ')</strong>' +
          '<p class="dim">' + escapeHtml(resp.message) + '</p>' +
          '<button class="btn sm jf-press" data-accept-resp="' + escapeHtml(resp.id) + '">Выбрать и создать сделку</button></div>';
      }).join('');
      box.querySelectorAll('[data-accept-resp]').forEach(function (b) {
        b.addEventListener('click', async function () {
          await api('/api/v1/requests/' + reqId + '/responses/' + b.dataset.acceptResp + '/accept', {
            method: 'POST',
            headers: { 'Idempotency-Key': 'acc-' + reqId + '-' + b.dataset.acceptResp },
          });
          closeSheet();
          loadDeals();
        });
      });
    } catch (e) {
      box.innerHTML = '<p class="dim">' + escapeHtml(e.message) + '</p>';
    }
  }

  function openNewRequestModal() {
    var cats = (state.bootstrap && state.bootstrap.categories) || [];
    var catOpts = cats.map(function (c) {
      return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(state.lang === 'uz' ? c.name_uz : c.name_ru) + '</option>';
    }).join('');
    var draftTitle = '';
    try { draftTitle = localStorage.getItem('jf.draft.req.title') || ''; } catch (e) {}
    openSheet('Новый запрос на доску',
      '<input class="input" id="nr-title" placeholder="Короткий заголовок (например: Нужен баннер)" value="' + escapeHtml(draftTitle) + '">' +
      '<select class="select" id="nr-cat">' + catOpts + '</select>' +
      '<textarea class="textarea" id="nr-desc" placeholder="Подробно опишите задачу и ожидаемый результат…"></textarea>' +
      '<input class="input" id="nr-budget" type="number" min="0" value="100000" placeholder="Бюджет в UZS">' +
      '<button class="btn jf-press" id="nr-submit">Отправить на модерацию</button>' +
      '<p class="dim" id="nr-msg"></p>'
    );
    $('nr-title').addEventListener('input', function () {
      try { localStorage.setItem('jf.draft.req.title', $('nr-title').value); } catch (e) {}
    });
    $('nr-submit').addEventListener('click', async function () {
      try {
        var res = await api('/api/v1/requests', {
          method: 'POST',
          headers: { 'Idempotency-Key': 'req-' + Date.now() },
          body: JSON.stringify({
            kind: 'request',
            title: $('nr-title').value,
            category_id: $('nr-cat').value,
            description: $('nr-desc').value,
            budget_amount_minor: parseInt($('nr-budget').value || '0', 10),
            tags: [$('nr-cat').value],
            submit_now: true,
          }),
        });
        try { localStorage.removeItem('jf.draft.req.title'); } catch (e) {}
        $('nr-msg').textContent = 'Статус: ' + res.request.status + ' (риск ' + res.request.risk_score + '/100)';
        loadRequests();
      } catch (e) {
        $('nr-msg').textContent = e.message;
      }
    });
  }
  $('btn-new-req').addEventListener('click', openNewRequestModal);

  async function loadDeals() {
    if (!initData) return;
    var res = await api('/api/v1/deals');
    state.deals = res.items || [];
    var box = $('deals-list');
    if (!state.deals.length) {
      box.innerHTML = '<div class="card"><p class="dim">' + escapeHtml(tr('deals.empty')) + '</p></div>';
      return;
    }
    box.innerHTML = state.deals.map(function (d) {
      return '<div class="item"><strong>' + escapeHtml(d.title) + '</strong>' +
        '<div class="row" style="margin-top:6px"><span class="chip">' + escapeHtml(d.status) + '</span>' +
        '<button class="btn sm jf-press" data-deal="' + escapeHtml(d.id) + '">Открыть сделку</button></div></div>';
    }).join('');
    box.querySelectorAll('[data-deal]').forEach(function (b) {
      b.addEventListener('click', function () { openDealSheet(b.dataset.deal); });
    });
  }

  async function openDealSheet(dealId) {
    var data = await api('/api/v1/deals/' + dealId);
    var d = data.deal;
    var me = state.bootstrap.user.telegram_id;
    var isWorker = d.worker_id === me;
    var msgsHtml = (data.messages || []).map(function (m) {
      return '<div class="msg-bubble ' + (m.is_system ? 'sys' : '') + '">' + escapeHtml(m.body) + '</div>';
    }).join('');
    var actionsHtml = isWorker
      ? '<input class="input" id="work-note" placeholder="Описание сдачи работы"><button class="btn sm jf-press" id="btn-submit-work">' + escapeHtml(tr('deals.submit_work')) + '</button>'
      : '<button class="btn sm jf-press" id="btn-complete-deal">' + escapeHtml(tr('deals.complete')) + '</button>';

    openSheet(d.title,
      '<div class="row"><span class="chip">' + escapeHtml(d.status) + '</span>' +
      (d.safety_frozen ? '<span class="chip warn">Заморожено безопасностью</span>' : '') + '</div>' +
      '<div class="list">' + msgsHtml + '</div>' +
      '<div class="row"><input class="input" id="chat-input" placeholder="Сообщение внутри платформы…"><button class="btn sm jf-press" id="btn-chat-send">' + escapeHtml(tr('deals.send')) + '</button></div>' +
      '<div class="row">' + actionsHtml + '</div>' +
      '<div data-jf-critical><button class="btn sm danger" id="btn-panic">' + escapeHtml(tr('deals.panic')) + '</button></div>' +
      '<p class="dim" id="deal-msg"></p>'
    );

    $('btn-chat-send').addEventListener('click', async function () {
      try {
        await api('/api/v1/deals/' + dealId + '/messages', { method: 'POST', body: JSON.stringify({ body: $('chat-input').value }) });
        openDealSheet(dealId);
      } catch (e) { $('deal-msg').textContent = e.message; }
    });
    if ($('btn-submit-work')) {
      $('btn-submit-work').addEventListener('click', async function () {
        try {
          await api('/api/v1/deals/' + dealId + '/submit', { method: 'POST', body: JSON.stringify({ note: $('work-note').value || 'Готово' }) });
          openDealSheet(dealId);
        } catch (e) { $('deal-msg').textContent = e.message; }
      });
    }
    if ($('btn-complete-deal')) {
      $('btn-complete-deal').addEventListener('click', async function () {
        try {
          await api('/api/v1/deals/' + dealId + '/complete', { method: 'POST' });
          openDealSheet(dealId);
        } catch (e) { $('deal-msg').textContent = e.message; }
      });
    }
    $('btn-panic').addEventListener('click', async function () {
      await api('/api/v1/deals/' + dealId + '/uncomfortable', { method: 'POST' });
      openDealSheet(dealId);
    });
  }

  function renderLearn() {
    if (!state.bootstrap) return;
    var ep = state.bootstrap.earn_path || { steps: [], completed: 0, total: 5 };
    $('earn-bar').style.setProperty('--p', String((ep.completed || 0) / Math.max(1, ep.total || 5)));
    $('earn-steps').innerHTML = (ep.steps || []).map(function (s) {
      return '<span class="chip ' + (s.done ? 'ok' : '') + '">' + (s.done ? '✓ ' : '') + escapeHtml(state.lang === 'uz' ? s.label_uz : s.label_ru) + '</span>';
    }).join('');

    var done = new Set(state.bootstrap.quests_done || []);
    $('quests-list').innerHTML = (state.bootstrap.quests || []).map(function (q) {
      var isDone = done.has(q.id);
      return '<div class="item row" style="justify-content:space-between"><div><strong>' + escapeHtml(state.lang === 'uz' ? q.title_uz : q.title_ru) + '</strong><div class="dim">+' + q.xp + ' XP</div></div>' +
        '<button class="btn sm ' + (isDone ? 'alt' : '') + ' jf-press" data-q="' + escapeHtml(q.id) + '" ' + (isDone ? 'disabled' : '') + '>' + (isDone ? 'Готово' : 'Отметить') + '</button></div>';
    }).join('');
    $('quests-list').querySelectorAll('[data-q]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!initData) return;
        await api('/api/v1/quests/' + b.dataset.q + '/complete', { method: 'POST' });
        await loadBootstrap();
      });
    });

    $('academy-list').innerHTML = (state.bootstrap.academy || []).map(function (a) {
      return '<div class="item"><strong>' + escapeHtml(state.lang === 'uz' ? a.title_uz : a.title_ru) + '</strong><p class="dim" style="margin:4px 0 0">' + escapeHtml(state.lang === 'uz' ? a.summary_uz : a.summary_ru) + '</p></div>';
    }).join('');
  }

  $('btn-scan').addEventListener('click', async function () {
    var txt = $('scanner-input').value.trim();
    if (!txt) return;
    if (!initData) { $('scanner-result').textContent = 'Открой через Telegram для серверной проверки.'; return; }
    var res = await api('/api/v1/offer-scanner', { method: 'POST', body: JSON.stringify({ text: txt }) });
    $('scanner-result').textContent = 'Риск: ' + res.risk_score + '/100 (' + res.risk_level + '). ' + (res.reasons.join('; ') || res.safe_advice);
  });

  function renderProfile() {
    var u = state.bootstrap && state.bootstrap.user;
    if (!u) return;
    $('prof-name').textContent = u.display_name || 'Профиль';
    $('prof-xp').textContent = (u.xp || 0) + ' XP · Lv.' + (u.level || 1);
    $('prof-trust').textContent = (u.trust_level || 'new').toUpperCase();
    $('prof-skills').value = (u.skills || []).join(', ');
    $('prof-bio').value = u.bio || '';
    $('btn-study-pause').textContent = u.study_pause ? 'Возобновить профиль' : tr('profile.pause');
  }

  $('btn-save-profile').addEventListener('click', async function () {
    if (!initData) return;
    var skills = $('prof-skills').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ skills: skills, bio: $('prof-bio').value }) });
    $('prof-action-msg').textContent = 'Профиль сохранён.';
    await loadBootstrap();
  });

  $('btn-study-pause').addEventListener('click', async function () {
    if (!initData || !state.bootstrap) return;
    var nextPause = !state.bootstrap.user.study_pause;
    await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ study_pause: nextPause }) });
    await loadBootstrap();
  });

  $('btn-guard-code').addEventListener('click', async function () {
    if (!initData) return;
    var res = await api('/api/v1/guardian/invite', { method: 'POST' });
    $('prof-action-msg').textContent = 'Код для родителя/опекуна: ' + res.invite_code;
  });

  $('btn-export-data').addEventListener('click', async function () {
    if (!initData) return;
    var data = await api('/api/v1/me/export');
    $('prof-action-msg').textContent = 'Экспорт готов (' + JSON.stringify(data).length + ' байт).';
  });

  $('btn-delete-me').addEventListener('click', async function () {
    if (!initData) return;
    if (!confirm('Обезличить профиль и закрыть активные запросы?')) return;
    await api('/api/v1/me/delete', { method: 'POST' });
    $('prof-action-msg').textContent = 'Профиль обезличен.';
  });

  /* ---- Language & Motion ---- */
  $('btn-lang').addEventListener('click', async function () {
    state.lang = state.lang === 'ru' ? 'uz' : 'ru';
    applyStaticLabels();
    renderCategories();
    renderRequests();
    renderLearn();
    if (initData) await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ language_code: state.lang }) });
  });

  function updateMotionInfo() {
    var m = document.documentElement.getAttribute('data-motion');
    $('mode-info').textContent = 'Сейчас: ' + m + ' (выбор: ' + JF.getMotion() + ')';
  }
  document.querySelectorAll('[data-m]').forEach(function (b) {
    b.addEventListener('click', function () { JF.setMotion(b.dataset.m); JF.haptic('select'); updateMotionInfo(); });
  });
  updateMotionInfo();

  /* ---- Data loaders ---- */
  var searchTimer = null;
  $('search-input').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.search = $('search-input').value;
      loadRequests();
    }, 280);
  });

  async function loadRequests() {
    if (!initData) { state.requests = []; renderRequests(); return; }
    var qs = new URLSearchParams();
    if (state.activeCat) qs.set('category_id', state.activeCat);
    if (state.search) qs.set('q', state.search);
    var res = await api('/api/v1/requests?' + qs.toString());
    state.requests = res.items || [];
    renderRequests();
  }

  async function loadBootstrap() {
    var res = await api('/api/v1/bootstrap');
    state.bootstrap = res;
    state.lang = res.user.language_code === 'uz' ? 'uz' : 'ru';
    $('who').textContent = 'Привет, ' + (res.user.display_name || 'друг') + '!';
    applyStaticLabels();
    renderCategories();
    renderLearn();
    renderProfile();
  }

  async function boot() {
    await loadLocales();
    if (!initData) {
      $('who').textContent = tr('app.demo_notice');
      applyStaticLabels();
      renderRequests();
      return;
    }
    try {
      await loadBootstrap();
      await loadRequests();
      var startParam = (tg.initDataUnsafe && tg.initDataUnsafe.start_param) || new URLSearchParams(location.search).get('startapp') || '';
      if (startParam.indexOf('req_') === 0) {
        openRequestDetail(startParam.slice(4));
      }
    } catch (e) {
      $('who').textContent = 'Ошибка входа: ' + e.message;
    }
  }
  boot();
})();
