(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var tg = (window.Telegram && window.Telegram.WebApp) || null;
  var initData = (tg && tg.initData) || '';
  var UI = window.JFUI;

  var state = {
    lang: 'ru',
    locales: {},
    bootstrap: null,
    requests: [],
    deals: [],
    activeCat: '',
    boardScope: 'all',
    dealFilter: 'all',
    search: '',
    showcaseMode: false,
    route: 'home',
    onbStep: 0,
    mainBtnHandler: null,
  };

  /* Fallback showcase items are explicitly labeled "Пример" / "Namuna" without fake ratings or response counts */
  var SHOWCASE_FALLBACK = {
    categories: [
      { id: 'dev', name_ru: 'Код, боты и вёрстка', name_uz: 'Kod, botlar va verstka' },
      { id: 'design', name_ru: 'Дизайн и баннеры', name_uz: 'Dizayn va bannerlar' },
      { id: 'smm', name_ru: 'SMM и оформление', name_uz: 'SMM va bezak' },
      { id: 'texts', name_ru: 'Тексты и переводы', name_uz: 'Matnlar va tarjimalar' },
      { id: 'video', name_ru: 'Монтаж и субтитры', name_uz: 'Video montaj va subtitrlar' },
      { id: 'education', name_ru: 'Консультации и аудит', name_uz: 'Maslahat va audit' },
    ],
    requests: [
      {
        id: 'demo-req-1',
        is_example: true,
        title: 'Telegram-бот для записи пациентов в клинику (aiogram 3 + PostgreSQL)',
        description: 'Бот с выбором филиала, врача, свободного слота и напоминанием за 2 часа до визита. Нужна выгрузка расписания.',
        expected_result: 'Исходный код, инструкция по деплою и тестовый запуск.',
        category_id: 'dev',
        budget_amount_minor: 2400000,
        currency: 'UZS',
        budget_mode: 'fixed',
        estimated_hours: 18,
        max_responses: 10,
        responses_count: 0,
        is_official: true,
        language: 'ru',
        status: 'published',
        why_seen: ['Пример заказа · Разработка'],
      },
      {
        id: 'demo-req-2',
        is_example: true,
        title: 'Редизайн главной страницы логистической компании в Figma',
        description: 'Чистый макет (десктоп + мобильная версия): калькулятор доставки, тарифная сетка, примеры перевозок.',
        expected_result: 'Макет в Figma с компонентами и UI-китом.',
        category_id: 'design',
        budget_amount_minor: 1800000,
        currency: 'UZS',
        budget_mode: 'fixed',
        estimated_hours: 14,
        max_responses: 10,
        responses_count: 0,
        is_official: false,
        language: 'ru',
        status: 'published',
        why_seen: ['Пример заказа · Дизайн'],
      },
      {
        id: 'demo-req-3',
        is_example: true,
        title: 'Интеграция AmoCRM с Google Таблицами и уведомлениями в Telegram',
        description: 'При переходе сделки на этап оплаты данные клиента автоматически попадают в отчётную таблицу и приходят руководителю.',
        expected_result: 'Рабочий webhook-скрипт и краткая инструкция.',
        category_id: 'dev',
        budget_amount_minor: 1100000,
        currency: 'UZS',
        budget_mode: 'fixed',
        estimated_hours: 8,
        max_responses: 10,
        responses_count: 0,
        is_official: true,
        language: 'ru',
        status: 'published',
        why_seen: ['Пример заказа · Автоматизация'],
      },
      {
        id: 'demo-req-4',
        is_example: true,
        title: 'Юридический и деловой перевод договора поставки (RU → UZ, 14 стр.)',
        description: 'Точный перевод контракта на узбекский язык (латиница) с сохранением терминологии и таблиц в DOCX.',
        expected_result: 'Вычитанный документ DOCX и глоссарий терминов.',
        category_id: 'texts',
        budget_amount_minor: 520000,
        currency: 'UZS',
        budget_mode: 'discuss',
        estimated_hours: 5,
        max_responses: 10,
        responses_count: 0,
        is_official: false,
        language: 'uz',
        status: 'published',
        why_seen: ['Пример заказа · Переводы RU/UZ'],
      },
    ],
    deals: [
      {
        id: 'demo-deal-1',
        is_example: true,
        title: 'Интеграция AmoCRM + уведомления в Telegram',
        amount_minor: 1100000,
        currency: 'UZS',
        status: 'active',
        employer_id: 9001001,
        worker_id: 5376662157,
        acceptance_items: [
          { label: 'Подключение webhook AmoCRM', done: true },
          { label: 'Форматирование отчёта в Google Таблицах', done: true },
          { label: 'Тест уведомлений и передача доступа', done: false },
        ],
        messages: [
          { is_system: true, sender_id: 0, body: 'Пример сделки: переписка и этапы приёмки фиксируются внутри JobFinder.' },
        ],
      },
      {
        id: 'demo-deal-2',
        is_example: true,
        title: 'UI/UX аудит и прототип личного кабинета в Figma',
        amount_minor: 1650000,
        currency: 'UZS',
        status: 'submitted',
        employer_id: 5376662157,
        worker_id: 9001002,
        submission_note: 'Подготовлен интерактивный прототип (8 экранов).',
        acceptance_items: [
          { label: 'Анализ пользовательского пути', done: true },
          { label: 'Прототип ключевых экранов', done: true },
          { label: 'Финальное согласование', done: false },
        ],
        messages: [
          { is_system: true, sender_id: 0, body: 'Пример сделки: исполнитель сдал результат на проверку.' },
        ],
      },
    ],
  };

  function tr(key, fallback) {
    return (state.locales[state.lang] && state.locales[state.lang][key]) || fallback || key;
  }

  function fmtMoneyNbsp(minor, currency) {
    var formatted = Number(minor || 0).toLocaleString('ru-RU').replace(/\s/g, '\u00A0');
    return formatted + '\u00A0' + UI.esc(currency || 'UZS');
  }

  function fmtBudget(r) {
    if (!r.budget_amount_minor || r.budget_mode === 'discuss') {
      return state.lang === 'uz' ? 'Kelishilgan' : 'По договорённости';
    }
    return fmtMoneyNbsp(r.budget_amount_minor, r.currency);
  }

  function catLabel(catId) {
    var cats = (state.bootstrap && state.bootstrap.categories) || SHOWCASE_FALLBACK.categories;
    var found = cats.find(function (c) { return c.id === catId; });
    if (!found) return catId || (state.lang === 'uz' ? 'Umumiy' : 'Общее');
    return state.lang === 'uz' ? found.name_uz : found.name_ru;
  }

  function dealStatusMeta(status) {
    var map = {
      active: { cls: 'info', icon: 'bolt', ru: 'Работа', uz: 'Jarayonda' },
      submitted: { cls: 'warn', icon: 'info', ru: 'Сдача и приёмка', uz: 'Tekshiruvda' },
      revision_requested: { cls: 'warn', icon: 'warn', ru: 'На доработке', uz: 'Qayta ishlashda' },
      completed: { cls: 'ok', icon: 'check', ru: 'Закрытие', uz: 'Yakunlangan' },
      accepted: { cls: 'ok', icon: 'check', ru: 'Принята', uz: 'Qabul qilingan' },
      paused: { cls: 'danger', icon: 'warn', ru: 'Заморожена', uz: 'Muzlatilgan' },
      disputed: { cls: 'danger', icon: 'danger', ru: 'Спор', uz: 'Nizo' },
      cancelled: { cls: 'danger', icon: 'danger', ru: 'Отменена', uz: 'Bekor qilingan' },
    };
    var info = map[status] || { cls: 'info', icon: 'info', ru: status, uz: status };
    return { cls: info.cls, icon: info.icon, label: state.lang === 'uz' ? info.uz : info.ru };
  }

  function dealConstellationSteps(status) {
    var labels = state.lang === 'uz'
      ? ['Kelishuv', 'Ish', 'Topshirish', 'Qabul', 'Yopish']
      : ['Согласование', 'Работа', 'Сдача', 'Приёмка', 'Закрытие'];
    var stageIdx = 1;
    if (status === 'created' || status === 'awaiting_confirmation') stageIdx = 0;
    else if (status === 'active' || status === 'revision_requested') stageIdx = 1;
    else if (status === 'submitted') stageIdx = 3;
    else if (status === 'accepted' || status === 'completed') stageIdx = 4;

    return labels.map(function (lbl, idx) {
      return {
        label: lbl,
        done: status === 'completed' ? true : idx < stageIdx,
        current: status === 'completed' ? false : idx === stageIdx,
      };
    });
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

  /* ---- Telegram MainButton & BackButton ---- */
  function clearMainButton() {
    if (!tg || !tg.MainButton) return;
    try {
      if (state.mainBtnHandler) tg.MainButton.offClick(state.mainBtnHandler);
      state.mainBtnHandler = null;
      tg.MainButton.hide();
    } catch (e) {}
  }

  function setMainButton(text, handler) {
    if (!tg || !tg.MainButton) return;
    try {
      if (state.mainBtnHandler) tg.MainButton.offClick(state.mainBtnHandler);
      state.mainBtnHandler = handler;
      tg.MainButton.setParams({
        text: text,
        color: '#17BEFF',
        text_color: '#020F4A',
        is_active: true,
        is_visible: true,
      });
      tg.MainButton.onClick(handler);
      tg.MainButton.show();
    } catch (e) {}
  }

  function syncBackButton() {
    if (!tg || !tg.BackButton) return;
    var sheetOpen = $('sheet-wrap').classList.contains('on');
    var isSubRoute = ['check', 'support', 'rules', 'path', 'parent'].indexOf(state.route) !== -1;
    try {
      if (sheetOpen || isSubRoute) tg.BackButton.show();
      else tg.BackButton.hide();
    } catch (e) {}
  }

  if (tg && tg.BackButton) {
    try {
      tg.BackButton.onClick(function () {
        if ($('sheet-wrap').classList.contains('on')) {
          closeSheet();
        } else if (state.route !== 'home') {
          navigate('home');
        }
      });
    } catch (e) {}
  }

  /* ---- Sheet helpers (Swipe down, Esc, BackButton, Backdrop) ---- */
  var wrap = $('sheet-wrap'), sheet = $('sheet');
  function openSheet(title, htmlContent) {
    $('sheet-title').textContent = title;
    $('sheet-body').innerHTML = htmlContent;
    wrap.classList.add('on');
    syncBackButton();
    JF.haptic('light');
  }
  function closeSheet() {
    clearMainButton();
    sheet.style.transform = '';
    sheet.classList.add('is-closing');
    setTimeout(function () {
      wrap.classList.remove('on');
      sheet.classList.remove('is-closing');
      syncBackButton();
    }, document.documentElement.getAttribute('data-motion') === 'off' ? 0 : 200);
  }
  $('close-sheet').addEventListener('click', closeSheet);
  $('backdrop').addEventListener('click', closeSheet);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && wrap.classList.contains('on')) closeSheet();
  });

  // Touch swipe down to close sheet
  var touchStartY = 0;
  sheet.addEventListener('touchstart', function (e) {
    if (sheet.scrollTop <= 0 && e.touches && e.touches[0]) touchStartY = e.touches[0].clientY;
    else touchStartY = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', function (e) {
    if (!touchStartY || !e.touches || !e.touches[0]) return;
    var dy = e.touches[0].clientY - touchStartY;
    if (dy > 0) sheet.style.transform = 'translateY(' + Math.min(dy, 220) + 'px)';
  }, { passive: true });
  sheet.addEventListener('touchend', function (e) {
    if (!touchStartY || !e.changedTouches || !e.changedTouches[0]) return;
    var dy = e.changedTouches[0].clientY - touchStartY;
    touchStartY = 0;
    if (dy > 90) closeSheet();
    else sheet.style.transform = '';
  }, { passive: true });

  /* ---- Hash Routing & 4-Tab Navigation ---- */
  var views = {
    home: $('view-home'),
    board: $('view-board'),
    deals: $('view-deals'),
    profile: $('view-profile'),
    check: $('view-check'),
    support: $('view-support'),
    rules: $('view-rules'),
    path: $('view-path'),
    parent: $('view-parent'),
  };
  var tabs = $('tabs');

  function navigate(routeName, skipHash) {
    if (!views[routeName]) routeName = 'home';
    var flags = (state.bootstrap && state.bootstrap.feature_flags) || {};
    if (routeName === 'path' && !flags.teen_mode_learning) routeName = 'home';
    if (routeName === 'parent' && !flags.guardian_panel) routeName = 'home';

    state.route = routeName;
    Object.keys(views).forEach(function (k) {
      views[k].classList.toggle('hidden', k !== routeName);
    });

    var activeTab = ['home', 'board', 'deals', 'profile'].indexOf(routeName) !== -1 ? routeName : 'home';
    tabs.querySelectorAll('.nav-tab').forEach(function (t) {
      t.setAttribute('aria-selected', String(t.dataset.tab === activeTab));
    });

    if (!skipHash) {
      var targetHash = '#' + routeName;
      if (location.hash !== targetHash) {
        try { history.replaceState(null, '', targetHash); } catch (e) { location.hash = targetHash; }
      }
    }
    syncBackButton();
    JF.haptic('select');
    if (routeName === 'deals') loadDeals();
    if (routeName === 'rules') renderRules();
    if (routeName === 'path') renderEarnPath();
  }

  tabs.querySelectorAll('.nav-tab').forEach(function (t) {
    t.addEventListener('click', function () { navigate(t.dataset.tab); });
  });
  window.addEventListener('hashchange', function () {
    var h = (location.hash || '#home').replace(/^#/, '');
    if (h.indexOf('req_') === 0) {
      navigate('board', true);
      openRequestDetail(h.slice(4));
    } else if (views[h]) {
      navigate(h, true);
    }
  });

  $('tile-board').addEventListener('click', function () { navigate('board'); });
  $('tile-check').addEventListener('click', function () { navigate('check'); });
  $('tile-support').addEventListener('click', function () { navigate('support'); });
  $('btn-hero-board').addEventListener('click', function () { navigate('board'); });
  $('btn-hero-check').addEventListener('click', function () { navigate('check'); });
  $('btn-home-all').addEventListener('click', function () { navigate('board'); });
  $('btn-open-path').addEventListener('click', function () { navigate('path'); });
  $('btn-open-parent').addEventListener('click', function () { navigate('parent'); });
  $('btn-open-rules').addEventListener('click', function () { navigate('rules'); });
  $('btn-prof-support').addEventListener('click', function () { navigate('support'); });
  $('btn-check-to-support').addEventListener('click', function () { navigate('support'); });

  /* ---- Static Labels & Banners ---- */
  function applyStaticLabels() {
    $('btn-lang').textContent = state.lang.toUpperCase();
    $('btn-new-req').textContent = tr('board.new_btn', '+ Разместить');
    $('home-banner').src = state.lang === 'uz' ? 'brand/banner-wide-uz.static.svg' : 'brand/banner-wide-ru.static.svg';
    $('home-slogan').textContent = tr('app.slogan');
    $('home-essence').textContent = tr('app.essence');
    $('home-beta-status').textContent = tr('app.beta_status');
    $('home-chips').innerHTML =
      '<span>' + UI.esc(tr('chip.fast')) + '</span><span class="sep" aria-hidden="true">·</span>' +
      '<span>' + UI.esc(tr('chip.reliable')) + '</span><span class="sep" aria-hidden="true">·</span>' +
      '<span>' + UI.esc(tr('chip.promising')) + '</span>';

    $('btn-hero-board').textContent = tr('home.cta_orders');
    $('btn-hero-check').textContent = tr('home.cta_check');
    $('lbl-home-progress').textContent = tr('home.progress_title');
    $('lbl-home-fresh').textContent = tr('home.fresh');
    $('btn-home-all').textContent = tr('home.all_orders');
    $('lbl-safety-head').textContent = tr('home.safety_head');
    $('lbl-safety-1-t').textContent = tr('home.safety_1_t');
    $('lbl-safety-1-d').textContent = tr('home.safety_1_d');
    $('lbl-safety-2-t').textContent = tr('home.safety_2_t');
    $('lbl-safety-2-d').textContent = tr('home.safety_2_d');
    $('lbl-safety-3-t').textContent = tr('home.safety_3_t');
    $('lbl-safety-3-d').textContent = tr('home.safety_3_d');
    $('lbl-tile-board').textContent = tr('home.tile_board');
    $('lbl-tile-board-sub').textContent = tr('home.tile_board_sub');
    $('lbl-tile-check').textContent = tr('home.tile_check');
    $('lbl-tile-check-sub').textContent = tr('home.tile_check_sub');
    $('lbl-tile-support').textContent = tr('home.tile_support');
    $('lbl-tile-support-sub').textContent = tr('home.tile_support_sub');

    $('home-search-input').placeholder = tr('board.search');
    $('search-input').placeholder = tr('board.search');
    $('lbl-deals-head').textContent = tr('deals.head');
    $('lbl-check-title').textContent = tr('check.title');
    $('lbl-check-desc').textContent = tr('check.desc');
    $('btn-scan').textContent = tr('check.btn');
    $('lbl-check-disclaimer').textContent = tr('check.disclaimer');
    $('lbl-calc').textContent = tr('calc.title');
    $('btn-calc').textContent = tr('calc.btn');
    $('lbl-support').textContent = tr('support.title');
    $('lbl-support-desc').textContent = tr('support.desc');
    $('lbl-support-warn').textContent = tr('support.warning');
    $('btn-support-tg').textContent = tr('support.tg');
    $('btn-support-email').textContent = tr('support.email');
    $('lbl-report-title').textContent = tr('support.report_btn');
    $('lbl-earn-path').textContent = tr('path.title');
    $('lbl-quests').textContent = tr('path.quests');
    $('lbl-parent-title').textContent = tr('parent.title');
    $('lbl-theme').textContent = tr('profile.theme');
    $('lbl-motion').textContent = tr('profile.motion');
    $('btn-open-rules').textContent = tr('profile.rules');

    var tabKeys = ['tab.home', 'tab.board', 'tab.deals', 'tab.profile'];
    document.querySelectorAll('#tabs .nav-tab').forEach(function (btn, idx) {
      var span = btn.querySelector('.nav-lbl');
      if (span) span.textContent = tr(tabKeys[idx], span.textContent);
    });
  }

  /* ---- Search & Filters ---- */
  var searchTimer = null;
  $('search-input').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.search = $('search-input').value;
      loadRequests();
    }, 260);
  });
  $('home-search-input').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      state.search = $('home-search-input').value;
      $('search-input').value = state.search;
      navigate('board');
      loadRequests();
    }
  });

  document.querySelectorAll('#board-scope .chip-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.boardScope = btn.dataset.scope;
      document.querySelectorAll('#board-scope .chip-btn').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      JF.haptic('select');
      renderRequests();
    });
  });

  document.querySelectorAll('#deal-filters .chip-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.dealFilter = btn.dataset.df;
      document.querySelectorAll('#deal-filters .chip-btn').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      JF.haptic('select');
      renderDeals();
    });
  });

  /* ---- Home Constellation & Fresh 3 Orders ---- */
  function renderHome() {
    var u = (state.bootstrap && state.bootstrap.user) || {};
    var hasProfile = Boolean(u.skills && u.skills.length);
    var hasDeal = (state.deals || []).length > 0;
    var steps = state.lang === 'uz'
      ? [
          { label: 'Profil', done: true },
          { label: 'Yoʻnalish', done: Boolean(u.onboarding_done || hasProfile), current: !(u.onboarding_done || hasProfile) },
          { label: 'Tekshiruv', done: hasDeal, current: Boolean(u.onboarding_done || hasProfile) && !hasDeal },
          { label: 'Kelishuv', done: false, current: hasDeal },
        ]
      : [
          { label: 'Профиль', done: true },
          { label: 'Навыки', done: Boolean(u.onboarding_done || hasProfile), current: !(u.onboarding_done || hasProfile) },
          { label: 'Отклик', done: hasDeal, current: Boolean(u.onboarding_done || hasProfile) && !hasDeal },
          { label: 'Сделка', done: false, current: hasDeal },
        ];
    $('home-constellation').innerHTML = UI.constellationPath(steps, { compact: true, ariaLabel: tr('home.progress_title') });

    var freshBox = $('home-fresh-list');
    var top3 = (state.requests || []).slice(0, 3);
    if (!top3.length) {
      freshBox.innerHTML = UI.emptyState({
        title: tr('home.fresh'),
        text: tr('board.empty'),
      });
      return;
    }
    freshBox.innerHTML = top3.map(buildOrderCard).join('');
    bindOrderCardEvents(freshBox);
    JF.stagger(freshBox);
  }

  function renderCategories() {
    var cats = (state.bootstrap && state.bootstrap.categories) || SHOWCASE_FALLBACK.categories;
    var container = $('cat-filters');
    var allLbl = state.lang === 'uz' ? 'Barchasi' : 'Все категории';
    var html = '<button class="chip-btn ' + (state.activeCat === '' ? 'is-active' : '') + '" data-cat="">' + UI.esc(allLbl) + '</button>';
    cats.forEach(function (c) {
      var lbl = state.lang === 'uz' ? c.name_uz : c.name_ru;
      html += '<button class="chip-btn ' + (state.activeCat === c.id ? 'is-active' : '') + '" data-cat="' + UI.esc(c.id) + '">' + UI.esc(lbl) + '</button>';
    });
    container.innerHTML = html;
    container.querySelectorAll('[data-cat]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.activeCat = b.dataset.cat;
        renderCategories();
        loadRequests();
      });
    });

    var calcSel = $('calc-cat');
    if (calcSel) {
      calcSel.innerHTML = cats.map(function (c) {
        return '<option value="' + UI.esc(c.id) + '">' + UI.esc(state.lang === 'uz' ? c.name_uz : c.name_ru) + '</option>';
      }).join('');
    }
  }

  function buildOrderCard(r) {
    var exampleTag = r.is_example ? '<span class="sep">·</span><span>' + (state.lang === 'uz' ? 'Namuna' : 'Пример') + '</span>' : '';
    var verifiedTag = r.is_official ? '<span class="sep">·</span><span class="verified">' + (state.lang === 'uz' ? 'Tekshirilgan buyurtmachi' : 'Проверенный заказчик') + '</span>' : '';
    var hoursTxt = '~' + Number(r.estimated_hours || 2) + (state.lang === 'uz' ? ' soat' : ' ч');
    var respTxt = r.is_example
      ? (state.lang === 'uz' ? 'Namuna koʻrinishi' : 'Пример карточки')
      : (Number(r.responses_count || 0) + ' из ' + Number(r.max_responses || 10) + (state.lang === 'uz' ? ' taklif' : ' откликов'));
    var whyTxt = (Array.isArray(r.why_seen) && r.why_seen.length) ? r.why_seen[0] : tr('board.why');

    return '<article class="order-card jf-card-hover">' +
      '<div class="order-kicker"><span>' + UI.esc(catLabel(r.category_id)) + ' · ' + UI.esc(hoursTxt) + '</span>' + verifiedTag + exampleTag + '</div>' +
      '<div class="order-head"><h3 class="order-title">' + UI.esc(r.title) + '</h3><span class="order-budget">' + fmtBudget(r) + '</span></div>' +
      '<p class="order-desc">' + UI.esc(r.description) + '</p>' +
      '<div class="order-why">' + UI.esc(tr('board.why') + ': ' + whyTxt) + '</div>' +
      '<div class="order-foot">' +
        '<span class="order-stats">' + UI.esc(respTxt) + '</span>' +
        '<div class="row" style="flex-wrap:nowrap">' +
          '<button class="btn sm ghost icon-btn jf-press" data-save-req="' + UI.esc(r.id) + '" aria-label="Сохранить">' + UI.svgIcon('bookmark', 18, Boolean(r.saved)) + '</button>' +
          '<button class="btn sm alt jf-press" data-open-req="' + UI.esc(r.id) + '">' + UI.esc(tr('board.details')) + '</button>' +
          '<button class="btn sm jf-press" data-apply-req="' + UI.esc(r.id) + '">' + UI.esc(tr('board.apply')) + '</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function bindOrderCardEvents(rootEl) {
    rootEl.querySelectorAll('[data-open-req]').forEach(function (b) {
      b.addEventListener('click', function () { openRequestDetail(b.dataset.openReq, false); });
    });
    rootEl.querySelectorAll('[data-apply-req]').forEach(function (b) {
      b.addEventListener('click', function () { openRequestDetail(b.dataset.applyReq, true); });
    });
    rootEl.querySelectorAll('[data-save-req]').forEach(function (b) {
      b.addEventListener('click', async function () {
        if (!initData) {
          var item = state.requests.find(function (x) { return x.id === b.dataset.saveReq; });
          if (item) { item.saved = !item.saved; renderRequests(); renderHome(); }
          return;
        }
        await api('/api/v1/requests/' + b.dataset.saveReq + '/save', { method: 'POST' });
        loadRequests();
      });
    });
  }

  function renderRequests() {
    var list = $('board-list');
    var items = state.requests.slice();
    if (state.boardScope === 'official') items = items.filter(function (r) { return Boolean(r.is_official); });
    else if (state.boardScope === 'saved') items = items.filter(function (r) { return Boolean(r.saved); });
    else if (state.boardScope === 'ru' || state.boardScope === 'uz') items = items.filter(function (r) { return (r.language || 'ru') === state.boardScope; });

    if (state.showcaseMode) {
      if (state.activeCat) items = items.filter(function (r) { return r.category_id === state.activeCat; });
      if (state.search.trim()) {
        var q = state.search.trim().toLowerCase();
        items = items.filter(function (r) {
          return (r.title + ' ' + r.description + ' ' + (r.category_id || '')).toLowerCase().indexOf(q) !== -1;
        });
      }
    }

    if (!items.length) {
      list.innerHTML = UI.emptyState({
        title: state.lang === 'uz' ? 'Buyurtmalar topilmadi' : 'Заказов не найдено',
        text: tr('board.empty'),
        actionId: 'btn-reset-filters',
        actionLabel: tr('board.reset_filters'),
      });
      if ($('btn-reset-filters')) {
        $('btn-reset-filters').addEventListener('click', function () {
          state.activeCat = '';
          state.boardScope = 'all';
          state.search = '';
          $('search-input').value = '';
          document.querySelectorAll('#board-scope .chip-btn').forEach(function (b) {
            b.setAttribute('aria-pressed', String(b.dataset.scope === 'all'));
          });
          renderCategories();
          loadRequests();
        });
      }
      return;
    }

    list.innerHTML = items.map(buildOrderCard).join('');
    bindOrderCardEvents(list);
    JF.stagger(list);
  }

  /* ---- Request Detail + <= 3-tap Response Flow ---- */
  function openRequestDetail(reqId, focusPitch) {
    var r = state.requests.find(function (x) { return x.id === reqId; });
    if (!r) return;
    var savedDraft = '';
    try { savedDraft = localStorage.getItem('jf.draft.pitch.' + reqId) || ''; } catch (e) {}
    var isOwner = state.bootstrap && state.bootstrap.user && r.requester_id === state.bootstrap.user.telegram_id;

    var expectedBlock = r.expected_result
      ? '<div class="detail-cell" style="grid-column:1/-1"><div class="k">Ожидаемый результат</div><div style="font-size:14px;margin-top:3px">' + UI.esc(r.expected_result) + '</div></div>'
      : '';

    var html =
      '<div class="detail-grid">' +
        '<div class="detail-cell"><div class="k">Бюджет</div><div class="v">' + fmtBudget(r) + '</div></div>' +
        '<div class="detail-cell"><div class="k">Срок и направление</div><div class="v">' + UI.esc(catLabel(r.category_id)) + ' · ~' + Number(r.estimated_hours || 2) + ' ч</div></div>' +
        expectedBlock +
      '</div>' +
      '<div><div class="muted" style="margin-bottom:4px">Описание задачи</div><p style="font-size:15px;line-height:1.5">' + UI.esc(r.description) + '</p></div>' +
      '<div class="notice-box ok" data-jf-critical>' +
        UI.svgIcon('shield', 18) +
        '<div><strong>' + UI.esc(tr('board.safe_title')) + ':</strong> ' + UI.esc(tr('board.safe_check')) + '</div>' +
      '</div>';

    if (isOwner) {
      html += '<h3>Отклики исполнителей</h3><div id="owner-responses" class="list">' + UI.skeletons(1) + '</div>';
    } else {
      html +=
        '<div id="pitch-box" class="list">' +
          '<div class="grid-two" style="grid-template-columns:1fr 110px">' +
            '<div><label class="field-lbl" for="pitch-price">Ставка (UZS)</label><input class="input num" id="pitch-price" type="number" min="0" inputmode="numeric" value="' + Number(r.budget_amount_minor || 0) + '"></div>' +
            '<div><label class="field-lbl" for="pitch-eta">Срок (дн.)</label><input class="input num" id="pitch-eta" type="number" min="1" max="90" inputmode="numeric" value="3"></div>' +
          '</div>' +
          '<label class="field-lbl" for="pitch-text">Шаблон отклика: Что сделаю / Сроки / Почему я</label>' +
          '<textarea class="textarea" id="pitch-text" maxlength="2000" placeholder="Что сделаю: …\nСроки: …\nПочему я: …">' + UI.esc(savedDraft) + '</textarea>' +
          '<div class="row">' +
            '<button class="btn jf-btn jf-press" style="flex:1" id="btn-send-pitch" data-state="idle">' +
              '<svg data-jf-check width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' +
              '<span>' + UI.esc(tr('board.apply')) + '</span>' +
            '</button>' +
            '<button class="btn sm ghost jf-press" id="btn-report-req">Пожаловаться</button>' +
          '</div>' +
          '<p class="dim" id="pitch-msg" aria-live="polite"></p>' +
        '</div>';
    }

    openSheet(r.title, html);
    if (isOwner) { loadOwnerResponses(reqId); return; }

    var pitchEl = $('pitch-text');
    pitchEl.addEventListener('input', function () {
      try { localStorage.setItem('jf.draft.pitch.' + reqId, pitchEl.value); } catch (e) {}
    });
    if (focusPitch) setTimeout(function () { pitchEl.focus(); }, 180);

    async function doSendPitch() {
      if (!initData) {
        $('pitch-msg').textContent = tr('app.demo_notice');
        UI.toast(tr('app.demo_notice'), 'info');
        return;
      }
      var btn = $('btn-send-pitch');
      JF.btnState(btn, 'loading');
      try {
        await api('/api/v1/requests/' + reqId + '/responses', {
          method: 'POST',
          headers: { 'Idempotency-Key': 'resp-' + reqId + '-' + Date.now() },
          body: JSON.stringify({
            message: pitchEl.value,
            price_amount_minor: parseInt($('pitch-price').value || '0', 10),
            eta_days: Math.max(1, parseInt($('pitch-eta').value || '3', 10)),
          }),
        });
        try { localStorage.removeItem('jf.draft.pitch.' + reqId); } catch (e) {}
        JF.btnState(btn, 'success');
        clearMainButton();
        $('pitch-box').innerHTML =
          '<div class="empty-card jf-pop" style="padding:12px 0">' +
            '<img src="brand/success.static.svg" alt="" width="88" height="88" aria-hidden="true">' +
            '<h3>' + UI.esc(tr('board.applied')) + '</h3>' +
            '<p class="dim">Что дальше: заказчик рассмотрит отклик, и при выборе появится сделка в разделе «Сделки».</p>' +
          '</div>';
        loadRequests();
      } catch (err) {
        JF.btnState(btn, 'error', err.message);
        $('pitch-msg').textContent = 'Не получилось отправить отклик. Проверь интернет и текст (от 10 символов): черновик сохранён.';
      }
    }

    $('btn-send-pitch').addEventListener('click', doSendPitch);
    setMainButton(tr('board.apply'), doSendPitch);

    $('btn-report-req').addEventListener('click', async function () {
      if (!initData) { $('pitch-msg').textContent = tr('app.demo_notice'); return; }
      await api('/api/v1/requests/' + reqId + '/report', {
        method: 'POST',
        body: JSON.stringify({ reason_code: 'suspicious_request', details: 'Reported from Mini App' }),
      });
      $('pitch-msg').textContent = 'Жалоба передана модераторам.';
      UI.toast('Жалоба отправлена', 'warn');
    });
  }

  async function loadOwnerResponses(reqId) {
    var box = $('owner-responses');
    try {
      var res = await api('/api/v1/requests/' + reqId + '/responses');
      if (!res.items.length) { box.innerHTML = '<p class="dim">Откликов пока нет.</p>'; return; }
      box.innerHTML = res.items.map(function (resp) {
        return '<div class="order-card">' +
          '<div class="between"><strong>' + UI.esc(resp.worker_card.display_name) + '</strong>' +
          '<span class="order-budget">' + fmtMoneyNbsp(resp.price_amount_minor, resp.currency) + ' · ' + resp.eta_days + ' дн.</span></div>' +
          '<p class="dim">' + UI.esc(resp.message) + '</p>' +
          '<button class="btn sm jf-press" data-accept-resp="' + UI.esc(resp.id) + '">Выбрать и открыть сделку</button></div>';
      }).join('');
      box.querySelectorAll('[data-accept-resp]').forEach(function (b) {
        b.addEventListener('click', async function () {
          await api('/api/v1/requests/' + reqId + '/responses/' + b.dataset.acceptResp + '/accept', {
            method: 'POST',
            headers: { 'Idempotency-Key': 'acc-' + reqId + '-' + b.dataset.acceptResp },
          });
          closeSheet();
          navigate('deals');
        });
      });
    } catch (e) {
      box.innerHTML = '<p class="dim">' + UI.esc(e.message) + '</p>';
    }
  }

  /* ---- 4-Step New Request Wizard with ConstellationPath ---- */
  function openNewRequestModal() {
    var cats = (state.bootstrap && state.bootstrap.categories) || SHOWCASE_FALLBACK.categories;
    var draft = { step: 1, title: '', cat: cats[0].id, budget: '500000', desc: '' };
    try {
      var raw = localStorage.getItem('jf.draft.wizard');
      if (raw) Object.assign(draft, JSON.parse(raw));
    } catch (e) {}

    function saveDraft() {
      try { localStorage.setItem('jf.draft.wizard', JSON.stringify(draft)); } catch (e) {}
    }

    function renderWizardStep() {
      var wizSteps = [
        { label: 'Название', done: draft.step > 1, current: draft.step === 1 },
        { label: 'Направление', done: draft.step > 2, current: draft.step === 2 },
        { label: 'Детали', done: draft.step > 3, current: draft.step === 3 },
        { label: 'Проверка', done: false, current: draft.step === 4 },
      ];
      var header = UI.constellationPath(wizSteps, { compact: true }) +
        '<div style="margin-top:4px">' + UI.progressDots(draft.step, 4, state.lang) + '</div>';

      var body = '';
      if (draft.step === 1) {
        body = '<label class="field-lbl" for="wiz-title">Название задачи (4–120 символов)</label>' +
          '<input class="input" id="wiz-title" maxlength="120" value="' + UI.esc(draft.title) + '" placeholder="Например: Telegram-бот для записи клиентов">' +
          '<div class="row"><button class="btn full jf-press" id="wiz-next">Дальше</button></div>';
      } else if (draft.step === 2) {
        body = '<label class="field-lbl">Выбери направление</label><div class="row">' +
          cats.map(function (c) {
            return '<button class="chip-btn ' + (draft.cat === c.id ? 'is-active' : '') + '" data-wiz-cat="' + UI.esc(c.id) + '">' +
              UI.esc(state.lang === 'uz' ? c.name_uz : c.name_ru) + '</button>';
          }).join('') + '</div>' +
          '<div class="row"><button class="btn alt jf-press" id="wiz-prev">Назад</button><button class="btn jf-press" style="flex:1" id="wiz-next">Дальше</button></div>';
      } else if (draft.step === 3) {
        body = '<label class="field-lbl" for="wiz-budget">Бюджет в UZS (0 — по договорённости)</label>' +
          '<input class="input num" id="wiz-budget" type="number" min="0" inputmode="numeric" value="' + UI.esc(draft.budget) + '">' +
          '<label class="field-lbl" for="wiz-desc">Подробное описание (от 10 символов)</label>' +
          '<textarea class="textarea" id="wiz-desc" maxlength="4000" placeholder="Опиши задачу, ожидаемый результат и сроки…">' + UI.esc(draft.desc) + '</textarea>' +
          '<div class="row"><button class="btn alt jf-press" id="wiz-prev">Назад</button><button class="btn jf-press" style="flex:1" id="wiz-next">Дальше</button></div>';
      } else {
        body = '<div class="detail-cell"><div class="k">' + UI.esc(catLabel(draft.cat)) + '</div><div class="v">' + UI.esc(draft.title) + '</div>' +
          '<p class="dim" style="margin-top:6px">' + UI.esc(draft.desc) + '</p>' +
          '<p class="num" style="margin-top:8px;font-weight:700">' + (Number(draft.budget) > 0 ? fmtMoneyNbsp(draft.budget, 'UZS') : 'По договорённости') + '</p></div>' +
          '<div class="row"><button class="btn alt jf-press" id="wiz-prev">Назад</button><button class="btn jf-press" style="flex:1" id="wiz-pub">Отправить на модерацию</button></div>';
      }

      openSheet('Новый заказ', header + body + '<p class="dim" id="wiz-msg" aria-live="polite"></p>');

      if ($('wiz-title')) $('wiz-title').addEventListener('input', function () { draft.title = $('wiz-title').value; saveDraft(); });
      if ($('wiz-budget')) $('wiz-budget').addEventListener('input', function () { draft.budget = $('wiz-budget').value; saveDraft(); });
      if ($('wiz-desc')) $('wiz-desc').addEventListener('input', function () { draft.desc = $('wiz-desc').value; saveDraft(); });
      document.querySelectorAll('[data-wiz-cat]').forEach(function (b) {
        b.addEventListener('click', function () {
          draft.cat = b.dataset.wizCat; saveDraft();
          document.querySelectorAll('[data-wiz-cat]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        });
      });
      if ($('wiz-prev')) $('wiz-prev').addEventListener('click', function () { draft.step = Math.max(1, draft.step - 1); saveDraft(); renderWizardStep(); });
      if ($('wiz-next')) $('wiz-next').addEventListener('click', function () {
        if (draft.step === 1 && draft.title.trim().length < 4) { $('wiz-msg').textContent = 'Напиши заголовок от 4 символов.'; return; }
        if (draft.step === 3 && draft.desc.trim().length < 10) { $('wiz-msg').textContent = 'Опиши задачу подробнее (от 10 символов).'; return; }
        draft.step = Math.min(4, draft.step + 1); saveDraft(); renderWizardStep();
      });
      if ($('wiz-pub')) $('wiz-pub').addEventListener('click', async function () {
        if (!initData) { $('wiz-msg').textContent = tr('app.demo_notice'); return; }
        try {
          var res = await api('/api/v1/requests', {
            method: 'POST',
            headers: { 'Idempotency-Key': 'req-' + Date.now() },
            body: JSON.stringify({
              kind: 'request',
              title: draft.title.trim(),
              category_id: draft.cat,
              description: draft.desc.trim(),
              budget_amount_minor: parseInt(draft.budget || '0', 10),
              tags: [draft.cat],
              submit_now: true,
            }),
          });
          try { localStorage.removeItem('jf.draft.wizard'); } catch (e) {}
          JF.haptic('success');
          UI.toast('Заказ отправлен на модерацию (' + res.request.status + ')', 'ok');
          closeSheet();
          loadRequests();
        } catch (e) {
          $('wiz-msg').textContent = e.message;
        }
      });
    }
    renderWizardStep();
  }
  $('btn-new-req').addEventListener('click', openNewRequestModal);

  /* ---- Deals with ConstellationPath ---- */
  function renderDeals() {
    var box = $('deals-list');
    var all = state.deals || [];
    var badge = $('deals-badge');
    if (all.length > 0) {
      badge.textContent = String(all.length);
      badge.classList.remove('hidden');
    } else badge.classList.add('hidden');

    var items = state.dealFilter === 'all' ? all.slice() : all.filter(function (d) { return d.status === state.dealFilter; });
    if (!items.length) {
      box.innerHTML = UI.emptyState({ title: tr('deals.head'), text: tr('deals.empty') });
      return;
    }

    var myId = (state.bootstrap && state.bootstrap.user && state.bootstrap.user.telegram_id) || 5376662157;
    box.innerHTML = items.map(function (d) {
      var st = dealStatusMeta(d.status);
      var roleLbl = d.worker_id === myId ? 'Вы — исполнитель' : 'Вы — заказчик';
      var exTag = d.is_example ? ' · Пример' : '';
      return '<article class="order-card jf-card-hover">' +
        '<div class="between" style="align-items:center">' +
          UI.statusBadge(st.cls, st.label, st.icon) +
          '<span class="order-budget">' + fmtMoneyNbsp(d.amount_minor, d.currency) + '</span>' +
        '</div>' +
        '<h3 class="order-title">' + UI.esc(d.title) + '</h3>' +
        UI.constellationPath(dealConstellationSteps(d.status), { compact: true, ariaLabel: 'Этапы сделки' }) +
        '<div class="order-foot">' +
          '<span class="order-stats">' + UI.esc(roleLbl + exTag) + '</span>' +
          '<button class="btn sm jf-press" data-deal="' + UI.esc(d.id) + '">Открыть сделку</button>' +
        '</div>' +
      '</article>';
    }).join('');

    box.querySelectorAll('[data-deal]').forEach(function (b) {
      b.addEventListener('click', function () { openDealSheet(b.dataset.deal); });
    });
  }

  async function loadDeals() {
    if (!initData) { renderDeals(); return; }
    $('deals-list').innerHTML = UI.skeletons(2);
    try {
      var res = await api('/api/v1/deals');
      state.deals = res.items || [];
      renderDeals();
      renderHome();
    } catch (e) {
      $('deals-list').innerHTML = UI.emptyState({ title: 'Не удалось загрузить сделки', text: e.message });
    }
  }

  async function openDealSheet(dealId) {
    var data;
    if (!initData) {
      var demoDeal = (state.deals || []).find(function (x) { return x.id === dealId; });
      if (!demoDeal) return;
      data = { deal: demoDeal, messages: demoDeal.messages || [] };
    } else {
      data = await api('/api/v1/deals/' + dealId);
    }

    var d = data.deal;
    var me = (state.bootstrap && state.bootstrap.user && state.bootstrap.user.telegram_id) || 5376662157;
    var isWorker = d.worker_id === me;
    var st = dealStatusMeta(d.status);
    var checks = (d.acceptance_items || []).map(function (c) {
      return '<div class="check-row"><span style="color:' + (c.done ? 'var(--jf-success)' : 'var(--jf-text-muted)') + '">' + (c.done ? '✓' : '○') + '</span><span>' + UI.esc(c.label) + '</span></div>';
    }).join('');

    var msgsHtml = (data.messages || []).map(function (m) {
      var cls = m.is_system ? 'sys' : (m.sender_id === me ? 'mine' : '');
      return '<div class="msg-bubble ' + cls + '">' + UI.esc(m.body) + '</div>';
    }).join('') || '<p class="dim">Сообщений в сделке пока нет.</p>';

    var actionsHtml = '';
    if (d.status === 'active' || d.status === 'revision_requested') {
      actionsHtml = isWorker
        ? '<input class="input" id="work-note" placeholder="Комментарий и ссылка на результат"><button class="btn full jf-press" id="btn-submit-work">' + UI.esc(tr('deals.submit_work')) + '</button>'
        : '<div class="notice-box">Ожидаем сдачу результата от исполнителя.</div>';
    } else if (d.status === 'submitted') {
      actionsHtml = !isWorker
        ? '<div class="notice-box ok">' + UI.esc(d.submission_note || 'Результат сдан на проверку.') + '</div><button class="btn full jf-press" id="btn-complete-deal">' + UI.esc(tr('deals.complete')) + '</button>'
        : '<div class="notice-box ok">Результат отправлен на приёмку.</div>';
    } else if (d.status === 'completed') {
      actionsHtml = '<div class="notice-box ok">Сделка закрыта.</div>';
    }

    openSheet(d.title,
      UI.constellationPath(dealConstellationSteps(d.status), { ariaLabel: 'Этапы сделки' }) +
      '<div class="detail-grid">' +
        '<div class="detail-cell"><div class="k">Статус</div><div class="v">' + UI.statusBadge(st.cls, st.label, st.icon) + '</div></div>' +
        '<div class="detail-cell"><div class="k">Ориентир</div><div class="v">' + fmtMoneyNbsp(d.amount_minor, d.currency) + '</div></div>' +
      '</div>' +
      (checks ? '<div><h3>Этапы приёмки</h3><div class="list">' + checks + '</div></div>' : '') +
      '<div><h3>Переписка внутри платформы</h3><div class="list">' + msgsHtml + '</div></div>' +
      '<div class="row" style="flex-wrap:nowrap"><input class="input" id="chat-input" placeholder="Сообщение…"><button class="btn sm jf-press" id="btn-chat-send">' + UI.esc(tr('deals.send')) + '</button></div>' +
      '<div class="list">' + actionsHtml + '</div>' +
      '<div data-jf-critical><button class="btn sm danger jf-press" id="btn-panic">' + UI.esc(tr('deals.panic')) + '</button></div>' +
      '<p class="dim" id="deal-msg" aria-live="polite"></p>'
    );

    $('btn-chat-send').addEventListener('click', async function () {
      if (!initData) { $('deal-msg').textContent = tr('app.demo_notice'); return; }
      try {
        await api('/api/v1/deals/' + dealId + '/messages', { method: 'POST', body: JSON.stringify({ body: $('chat-input').value }) });
        openDealSheet(dealId);
      } catch (e) { $('deal-msg').textContent = e.message; }
    });
    if ($('btn-submit-work')) $('btn-submit-work').addEventListener('click', async function () {
      if (!initData) { $('deal-msg').textContent = tr('app.demo_notice'); return; }
      await api('/api/v1/deals/' + dealId + '/submit', { method: 'POST', body: JSON.stringify({ note: $('work-note').value || 'Результат сдан' }) });
      await loadDeals(); openDealSheet(dealId);
    });
    if ($('btn-complete-deal')) $('btn-complete-deal').addEventListener('click', async function () {
      if (!initData) { $('deal-msg').textContent = tr('app.demo_notice'); return; }
      await api('/api/v1/deals/' + dealId + '/complete', { method: 'POST' });
      await loadDeals(); openDealSheet(dealId);
    });
    $('btn-panic').addEventListener('click', async function () {
      if (!initData) { $('deal-msg').textContent = tr('app.demo_notice'); return; }
      await api('/api/v1/deals/' + dealId + '/uncomfortable', { method: 'POST' });
      await loadDeals(); openDealSheet(dealId);
    });
  }

  /* ---- Offer Scanner (🟢/🟡/🔴 + icon + words + disclaimer) ---- */
  $('btn-scan').addEventListener('click', async function () {
    var txt = $('scanner-input').value.trim();
    if (!txt) return;
    var score = 0;
    var reasons = [];
    if (!initData) {
      if (/(anydesk|teamviewer|rdp)/i.test(txt)) { score += 60; reasons.push('Запрос удалённого доступа к устройству'); }
      if (/(предоплат|залог|карт[ау]|перевод на карту)/i.test(txt)) { score += 50; reasons.push('Требование предоплаты или реквизитов карты'); }
      if (/(t\.me\/|telegram\.me|whatsapp|личку)/i.test(txt)) { score += 30; reasons.push('Попытка увести переписку из платформы'); }
    } else {
      var res = await api('/api/v1/offer-scanner', { method: 'POST', body: JSON.stringify({ text: txt }) });
      score = res.risk_score || 0;
      reasons = res.reasons || [];
    }

    var badge = score >= 60
      ? UI.statusBadge('danger', '🔴 Высокий риск', 'danger')
      : (score >= 25 ? UI.statusBadge('warn', '🟡 Средний риск', 'warn') : UI.statusBadge('ok', '🟢 Низкий риск', 'check'));
    var nextStep = score >= 25
      ? 'Не переводи деньги, не устанавливай программы удалённого доступа и оставайся в чате JobFinder.'
      : 'Явных стоп-сигналов не найдено. Все условия фиксируй в карточке сделки.';
    var reasonList = reasons.length ? reasons.map(function (r) { return '<li>' + UI.esc(r) + '</li>'; }).join('') : '<li>Признаки предоплаты и удалённого доступа не обнаружены.</li>';

    $('scanner-result').innerHTML =
      '<div>' + badge + '</div>' +
      '<ul style="margin:4px 0;padding-left:18px;font-size:13px">' + reasonList + '</ul>' +
      '<div class="notice-box">' + UI.esc(nextStep) + '</div>';
    JF.haptic(score >= 60 ? 'warning' : 'success');
  });

  $('btn-calc').addEventListener('click', async function () {
    var cat = $('calc-cat').value || 'dev';
    var hrs = Math.max(1, Math.min(200, parseInt($('calc-hours').value || '6', 10)));
    try {
      var data = await api('/api/v1/fair-price?category_id=' + encodeURIComponent(cat) + '&hours=' + hrs);
      $('calc-result').innerHTML = 'Ориентир: <strong class="num">' +
        fmtMoneyNbsp(data.min_minor, data.currency) + ' – ' + fmtMoneyNbsp(data.max_minor, data.currency) + '</strong>';
    } catch (e) {
      var hourly = cat === 'dev' ? 120000 : cat === 'design' ? 95000 : 75000;
      $('calc-result').innerHTML = 'Ориентир: <strong class="num">' +
        fmtMoneyNbsp(hourly * hrs, 'UZS') + ' – ' + fmtMoneyNbsp(Math.round(hourly * 1.35 * hrs), 'UZS') + '</strong>';
    }
  });

  /* ---- Gated L1+ Earn Path ---- */
  function renderEarnPath() {
    var ep = (state.bootstrap && state.bootstrap.earn_path) || {
      completed: 2,
      total: 5,
      steps: [
        { done: true, label_ru: 'Профиль', label_uz: 'Profil' },
        { done: true, label_ru: 'Навык', label_uz: 'Koʻnikma' },
        { done: false, label_ru: 'Квест-практика', label_uz: 'Kvest-amaliyot' },
        { done: false, label_ru: 'Первое задание', label_uz: 'Birinchi vazifa' },
        { done: false, label_ru: 'Отзыв и портфолио', label_uz: 'Sharh va portfolio' },
      ],
    };
    $('path-step-badge').textContent = UI.progressDots(Math.max(1, ep.completed || 1), ep.total || 5, state.lang).replace(/^[●○]+\s*/, '');
    $('path-constellation').innerHTML = UI.constellationPath((ep.steps || []).map(function (s, idx) {
      return {
        label: state.lang === 'uz' ? s.label_uz : s.label_ru,
        done: Boolean(s.done),
        current: !s.done && idx === (ep.completed || 0),
      };
    }), { vertical: true });

    var quests = (state.bootstrap && state.bootstrap.quests) || [];
    var done = new Set((state.bootstrap && state.bootstrap.quests_done) || []);
    $('quests-list').innerHTML = quests.map(function (q) {
      var isDone = done.has(q.id);
      return '<div class="check-row" style="justify-content:space-between"><span>' +
        UI.esc(state.lang === 'uz' ? q.title_uz : q.title_ru) + '</span>' +
        '<button class="btn sm ' + (isDone ? 'alt' : '') + '" data-q="' + UI.esc(q.id) + '" ' + (isDone ? 'disabled' : '') + '>' +
        (isDone ? 'Выполнено' : 'Отметить') + '</button></div>';
    }).join('') || '<p class="dim">Квесты открываются на ступени L1.</p>';
  }

  /* ---- Rules & Moderation Public Info ---- */
  function renderRules() {
    var uz = state.lang === 'uz';
    $('rules-content').innerHTML = uz
      ? '<h1 style="font-size:22px">Moderatsiya va kelishuv reglamenti</h1>' +
        '<p class="dim">• Har bir buyurtma nashrdan oldin moderatsiya va xavfsizlik tekshiruvidan oʻtadi.</p>' +
        '<p class="dim">• Oldindan toʻlov talab qilish, AnyDesk/TeamViewer soʻrash va tashqi chatga olib chiqish taqiqlanadi.</p>' +
        '<p class="dim">• Har bir kelishuvda qabul bosqichlari va zaruratda kelishuvni muzlatish tugmasi mavjud.</p>'
      : '<h1 style="font-size:22px">Модерация и регламент сделок</h1>' +
        '<p class="dim">• Каждый заказ проходит модерацию и автоматическую проверку на риски до публикации.</p>' +
        '<p class="dim">• На платформе запрещены требования предоплаты, запросы удалённого доступа (AnyDesk/RDP) и увод переписки во внешние чаты.</p>' +
        '<p class="dim">• Этапы приёмки фиксируются в карточке сделки; при споре любую сделку можно заморозить для разбора.</p>';
  }

  /* ---- Support (openTelegramLink + ?text= local report) ---- */
  $('btn-support-tg').addEventListener('click', function (e) {
    if (tg && tg.openTelegramLink) {
      e.preventDefault();
      tg.openTelegramLink($('btn-support-tg').href);
    }
  });
  $('sup-desc').addEventListener('input', function () {
    $('sup-counter').textContent = $('sup-desc').value.length + ' / 500';
  });
  $('btn-report-danger').addEventListener('click', function () {
    var sup = (state.bootstrap && state.bootstrap.support) || { telegram_handle: 'M1ZERExTG', telegram_url: 'https://t.me/M1ZERExTG' };
    var kind = $('sup-kind').value;
    var txt = ($('sup-desc').value || '').trim().slice(0, 500);
    if (txt.length < 5) {
      $('sup-output').innerHTML = '<p class="dim">Опиши проблему подробнее (от 5 символов).</p>';
      return;
    }
    var summary = 'Опасное предложение (' + kind + '): ' + txt;
    var tgWithText = (sup.telegram_url || 'https://t.me/M1ZERExTG') + '?text=' + encodeURIComponent(summary);
    $('sup-output').innerHTML =
      '<div class="notice-box ok" style="flex-direction:column;align-items:stretch">' +
        '<div><strong>Текст для ' + UI.esc(sup.telegram_handle || 'M1ZERExTG') + ':</strong></div>' +
        '<textarea class="textarea" readonly id="sup-ready-txt" style="min-height:74px">' + UI.esc(summary) + '</textarea>' +
        '<div class="row">' +
          '<button class="btn sm alt jf-press" id="btn-sup-copy">Скопировать</button>' +
          '<a class="btn sm jf-press" id="btn-sup-open-text" href="' + UI.esc(tgWithText) + '" target="_blank" rel="noopener noreferrer">Открыть в Telegram</a>' +
        '</div>' +
      '</div>';
    $('btn-sup-copy').addEventListener('click', function () {
      navigator.clipboard && navigator.clipboard.writeText(summary);
      UI.toast('Текст скопирован', 'ok');
    });
    $('btn-sup-open-text').addEventListener('click', function (e) {
      if (tg && tg.openTelegramLink) { e.preventDefault(); tg.openTelegramLink(tgWithText); }
    });
  });

  /* ---- 3-Screen Skippable Onboarding + 3 Interests ---- */
  function renderOnboarding() {
    var card = $('onboarding-card');
    var u = state.bootstrap && state.bootstrap.user;
    if (!card || !u || u.onboarding_done) {
      if (card) card.classList.add('hidden');
      return;
    }
    var screens = [
      { img: 'brand/hero-find-job.static.svg', title: 'Найди заказ', text: 'Выбирай задачи по навыкам с понятным бюджетом и сроками.' },
      { img: 'brand/hero-apply.static.svg', title: 'Откликнись безопасно', text: 'Общайся внутри платформы без предоплаты и передачи личных контактов.' },
      { img: 'brand/hero-grow.static.svg', title: 'Расти с опытом', text: 'Фиксируй этапы приёмки и собирай подтверждённые отзывы.' },
    ];

    if (state.onbStep < 3) {
      var s = screens[state.onbStep];
      card.innerHTML =
        '<div class="between" style="align-items:center">' +
          UI.progressDots(state.onbStep + 1, 4, state.lang) +
          '<button class="btn sm ghost" id="onb-skip">Пропустить</button>' +
        '</div>' +
        '<div class="row" style="flex-wrap:nowrap;margin:6px 0">' +
          '<img src="' + s.img + '" alt="" width="76" height="76" style="border-radius:16px;flex-shrink:0">' +
          '<div><h3>' + UI.esc(s.title) + '</h3><p class="dim">' + UI.esc(s.text) + '</p></div>' +
        '</div>' +
        '<button class="btn full jf-press" id="onb-next">Дальше</button>';
      card.classList.remove('hidden');
      $('onb-next').addEventListener('click', function () { state.onbStep += 1; renderOnboarding(); });
      $('onb-skip').addEventListener('click', async function () {
        if (initData) await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ onboarding_done: true }) });
        card.classList.add('hidden');
      });
      return;
    }

    var cats = (state.bootstrap && state.bootstrap.categories) || SHOWCASE_FALLBACK.categories;
    var chosen = new Set(u.interests || []);
    card.innerHTML =
      '<div class="between" style="align-items:center">' + UI.progressDots(4, 4, state.lang) + '</div>' +
      '<h2>Выбери до 3 направлений</h2>' +
      '<div class="row" id="onb-cats">' +
        cats.map(function (c) {
          var lbl = state.lang === 'uz' ? c.name_uz : c.name_ru;
          return '<button class="chip-btn ' + (chosen.has(c.id) ? 'is-active' : '') + '" data-onb-cat="' + UI.esc(c.id) + '">' + UI.esc(lbl) + '</button>';
        }).join('') +
      '</div>' +
      '<button class="btn full jf-press" id="onb-save">Готово</button>';
    card.classList.remove('hidden');

    $('onb-cats').querySelectorAll('[data-onb-cat]').forEach(function (b) {
      b.addEventListener('click', function () {
        var cid = b.dataset.onbCat;
        if (chosen.has(cid)) chosen.delete(cid);
        else if (chosen.size < 3) chosen.add(cid);
        b.classList.toggle('is-active', chosen.has(cid));
      });
    });
    $('onb-save').addEventListener('click', async function () {
      var selected = Array.from(chosen).slice(0, 3);
      if (initData) {
        await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ interests: selected, onboarding_done: true }) });
        await loadBootstrap();
        await loadRequests();
      } else card.classList.add('hidden');
    });
  }

  /* ---- Profile & Settings ---- */
  function renderProfile() {
    var u = (state.bootstrap && state.bootstrap.user) || {
      display_name: 'Профиль',
      trust_level: 'L0',
      active_role: 'worker',
      skills: [],
      bio: '',
      study_pause: false,
    };
    var initials = (u.display_name || 'JF').trim().split(/\s+/).slice(0, 2).map(function (w) { return w[0] || ''; }).join('').toUpperCase() || 'JF';
    $('prof-avatar').textContent = initials;
    $('prof-name').textContent = u.display_name || 'Профиль';
    $('prof-trust').textContent = u.trust_level === 'verified' ? 'Проверен' : 'Бета 18+ (L0)';
    $('prof-role-lbl').textContent = u.active_role === 'employer' ? 'Заказчик' : 'Исполнитель';
    $('prof-skills').value = (u.skills || []).join(', ');
    $('prof-bio').value = u.bio || '';
    $('btn-study-pause').textContent = u.study_pause ? 'Возобновить приём заказов' : tr('profile.pause');

    document.querySelectorAll('#prof-role .chip-btn').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.role === (u.active_role || 'worker')));
    });

    var flags = (state.bootstrap && state.bootstrap.feature_flags) || {};
    var anyL1 = Boolean(flags.teen_mode_learning || flags.guardian_panel);
    $('home-l1-row').classList.toggle('hidden', !anyL1);
    $('btn-open-path').classList.toggle('hidden', !flags.teen_mode_learning);
    $('btn-open-parent').classList.toggle('hidden', !flags.guardian_panel);
    $('l1-study-row').classList.toggle('hidden', !flags.teen_mode_learning);
  }

  document.querySelectorAll('#prof-role .chip-btn').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      document.querySelectorAll('#prof-role .chip-btn').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      $('prof-role-lbl').textContent = btn.dataset.role === 'employer' ? 'Заказчик' : 'Исполнитель';
      if (initData) {
        await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ active_role: btn.dataset.role }) });
        await loadBootstrap();
      }
    });
  });

  $('btn-save-profile').addEventListener('click', async function () {
    if (!initData) { $('prof-action-msg').textContent = tr('app.demo_notice'); return; }
    var skills = $('prof-skills').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ skills: skills, bio: $('prof-bio').value }) });
    $('prof-action-msg').textContent = 'Профиль обновлён.';
    await loadBootstrap();
  });

  $('btn-study-pause').addEventListener('click', async function () {
    if (!initData || !state.bootstrap) { $('prof-action-msg').textContent = tr('app.demo_notice'); return; }
    await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ study_pause: !state.bootstrap.user.study_pause }) });
    await loadBootstrap();
  });

  $('btn-guard-code').addEventListener('click', async function () {
    if (!initData) return;
    var res = await api('/api/v1/guardian/invite', { method: 'POST' });
    $('guard-code-out').textContent = 'Код доступа: ' + res.invite_code;
  });

  $('btn-export-data').addEventListener('click', async function () {
    if (!initData) { $('prof-action-msg').textContent = tr('app.demo_notice'); return; }
    var data = await api('/api/v1/me/export');
    $('prof-action-msg').textContent = 'Выгрузка сформирована (' + JSON.stringify(data).length + ' байт).';
  });

  $('btn-delete-me').addEventListener('click', async function () {
    if (!initData) return;
    if (!confirm('Обезличить профиль и закрыть активные заказы?')) return;
    await api('/api/v1/me/delete', { method: 'POST' });
    $('prof-action-msg').textContent = 'Профиль обезличен.';
  });

  document.querySelectorAll('[data-digest]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-digest]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      try { localStorage.setItem('jf.digest', b.dataset.digest); } catch (e) {}
      JF.haptic('select');
    });
  });

  /* ---- Language, Theme & Motion ---- */
  $('btn-lang').addEventListener('click', async function () {
    state.lang = state.lang === 'ru' ? 'uz' : 'ru';
    applyStaticLabels();
    renderCategories();
    renderHome();
    renderRequests();
    renderDeals();
    renderProfile();
    if (initData) await api('/api/v1/profile', { method: 'PATCH', body: JSON.stringify({ language_code: state.lang }) });
  });

  function syncThemeButtons() {
    var cur = JF.getTheme();
    document.querySelectorAll('[data-theme-pref]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.themePref === cur));
    });
  }
  document.querySelectorAll('[data-theme-pref]').forEach(function (b) {
    b.addEventListener('click', function () { JF.setTheme(b.dataset.themePref); JF.haptic('select'); syncThemeButtons(); });
  });
  syncThemeButtons();

  function updateMotionInfo() {
    var m = document.documentElement.getAttribute('data-motion');
    var pref = JF.getMotion();
    $('mode-info').textContent = 'Режим: ' + m + ' (выбрано: ' + pref + ')';
    document.querySelectorAll('[data-m]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.m === pref));
    });
  }
  document.querySelectorAll('[data-m]').forEach(function (b) {
    b.addEventListener('click', function () { JF.setMotion(b.dataset.m); JF.haptic('select'); updateMotionInfo(); });
  });
  updateMotionInfo();

  /* ---- Data Loaders ---- */
  async function loadRequests() {
    if (!initData) { renderHome(); renderRequests(); return; }
    $('board-list').innerHTML = UI.skeletons(2);
    try {
      var qs = new URLSearchParams();
      if (state.activeCat) qs.set('category_id', state.activeCat);
      if (state.search) qs.set('q', state.search);
      var res = await api('/api/v1/requests?' + qs.toString());
      state.requests = res.items || [];
      renderHome();
      renderRequests();
    } catch (err) {
      $('board-list').innerHTML =
        '<div class="card empty-card" style="grid-column:1/-1">' +
          '<p class="dim">Не удалось загрузить заказы. Проверь интернет и повтори.</p>' +
          '<button class="btn sm jf-press" id="btn-retry-reqs">Повторить</button>' +
        '</div>';
      if ($('btn-retry-reqs')) $('btn-retry-reqs').addEventListener('click', loadRequests);
    }
  }

  function applySupportLinks(sup) {
    if (!sup) return;
    if ($('btn-support-tg') && sup.telegram_url) $('btn-support-tg').href = sup.telegram_url;
    if ($('btn-support-email') && sup.email) $('btn-support-email').href = 'mailto:' + sup.email;
  }

  async function loadBootstrap() {
    var res = await api('/api/v1/bootstrap');
    state.bootstrap = res;
    state.lang = res.user.language_code === 'uz' ? 'uz' : 'ru';
    applySupportLinks(res.support);
    applyStaticLabels();
    renderOnboarding();
    renderCategories();
    renderProfile();
  }

  async function loadShowcase() {
    state.showcaseMode = true;
    try {
      var res = await fetch('/api/v1/public-showcase');
      if (res.ok) {
        var data = await res.json();
        state.requests = data.requests && data.requests.length ? data.requests : SHOWCASE_FALLBACK.requests;
        state.deals = data.deals && data.deals.length ? data.deals : SHOWCASE_FALLBACK.deals;
        applySupportLinks(data.support);
      } else {
        state.requests = SHOWCASE_FALLBACK.requests;
        state.deals = SHOWCASE_FALLBACK.deals;
      }
    } catch (e) {
      state.requests = SHOWCASE_FALLBACK.requests;
      state.deals = SHOWCASE_FALLBACK.deals;
    }
    applyStaticLabels();
    renderCategories();
    renderHome();
    renderRequests();
    renderDeals();
    renderProfile();
  }

  async function boot() {
    await loadLocales();
    if (!initData) {
      await loadShowcase();
    } else {
      try {
        await loadBootstrap();
        await Promise.all([loadRequests(), loadDeals()]);
      } catch (e) {
        $('home-fresh-list').innerHTML =
          '<div class="card empty-card" style="grid-column:1/-1">' +
            '<p class="dim">Не удалось загрузить данные: ' + UI.esc(e.message) + '</p>' +
            '<button class="btn sm jf-press" id="btn-retry-boot">Повторить</button>' +
          '</div>';
        if ($('btn-retry-boot')) $('btn-retry-boot').addEventListener('click', boot);
      }
    }

    var startParam = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || new URLSearchParams(location.search).get('startapp') || '';
    if (startParam.indexOf('req_') === 0) {
      navigate('board', true);
      openRequestDetail(startParam.slice(4), false);
    } else if (location.hash) {
      var h = location.hash.replace(/^#/, '');
      if (h.indexOf('req_') === 0) {
        navigate('board', true);
        openRequestDetail(h.slice(4), false);
      } else if (views[h]) {
        navigate(h, true);
      }
    }
  }
  boot();
})();
