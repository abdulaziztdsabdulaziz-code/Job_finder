/* JobFinder motion runtime v2 (без зависимостей, ~3 КБ gzip).
   Делает: режим движения (full | lite | off), тема из Telegram, пауза в фоне,
   haptics, count-up, reveal, повтор одноразовых анимаций, аудит «один цикл на экран». */
(function () {
  'use strict';
  var root = document.documentElement;
  var tg = (window.Telegram && window.Telegram.WebApp) || null;
  var STATE_LOOPS = { 'jf-shimmer': 1, 'jf-dot': 1 };   // служебные циклы загрузки не считаются декоративными

  function store(key, val) {
    try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { return null; }
  }
  var reduceMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /* ---------- режим движения ---------- */
  function pickMode() {
    var pref = store('jf.motion') || 'auto';                    // auto | full | lite | off
    if (reduceMq.matches) return 'off';                          // системная настройка сильнее всего
    if (pref !== 'auto') return pref;
    var n = navigator, c = n.connection || {};
    if ((n.hardwareConcurrency && n.hardwareConcurrency <= 4) ||
        (n.deviceMemory && n.deviceMemory <= 2) ||
        c.saveData || /(^|-)2g$/.test(c.effectiveType || '')) return 'lite';
    return 'full';
  }
  function applyMode() { root.setAttribute('data-motion', pickMode()); }
  applyMode();
  if (reduceMq.addEventListener) reduceMq.addEventListener('change', applyMode);
  root.classList.add('jf-js');

  /* ---------- тема и Telegram ---------- */
  function applyTheme() {
    if (tg && tg.colorScheme) root.setAttribute('data-theme', tg.colorScheme === 'light' ? 'light' : 'dark');
    else if (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) root.setAttribute('data-theme', 'light');
  }
  applyTheme();
  if (tg) {
    try { tg.ready(); tg.expand(); } catch (e) {}
    try { tg.onEvent('themeChanged', applyTheme); } catch (e) {}
    try { tg.onEvent('deactivated', function () { root.setAttribute('data-jf-paused', ''); }); } catch (e) {}
    try { tg.onEvent('activated', function () { root.removeAttribute('data-jf-paused'); }); } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) root.setAttribute('data-jf-paused', ''); else root.removeAttribute('data-jf-paused');
  });

  /* ---------- haptics (выключаемые в настройках) ---------- */
  function haptic(kind) {
    if (store('jf.haptics') === 'off') return;
    var h = tg && tg.HapticFeedback; if (!h) return;
    try {
      if (kind === 'select') h.selectionChanged();
      else if (kind === 'light') h.impactOccurred('light');
      else h.notificationOccurred(kind);                          // success | warning | error
    } catch (e) {}
  }

  /* ---------- помощники ---------- */
  function play(el, cls) {                                        // повторить одноразовую анимацию
    if (!el) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    el.addEventListener('animationend', function done() { el.classList.remove(cls); el.removeEventListener('animationend', done); });
  }
  function stagger(container) {
    if (!container) return;
    Array.prototype.forEach.call(container.children, function (ch, i) { ch.style.setProperty('--i', i); });
  }
  function countUp(el, to, ms) {
    if (!el) return;
    var mode = root.getAttribute('data-motion');
    if (mode !== 'full') { el.textContent = String(to); return; }
    var from = parseInt(el.textContent, 10) || 0, t0 = performance.now(); ms = ms || 600;
    (function tick(now) {
      var k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = String(Math.round(from + (to - from) * e));
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  }
  var io = null;
  function reveal(scope) {
    var els = (scope || document).querySelectorAll('.jf-reveal:not(.is-in)');
    if (!('IntersectionObserver' in window)) { Array.prototype.forEach.call(els, function (e) { e.classList.add('is-in'); }); return; }
    io = io || new IntersectionObserver(function (list) {
      list.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('is-in'); io.unobserve(x.target); } });
    }, { threshold: 0.15 });
    Array.prototype.forEach.call(els, function (e) { io.observe(e); });
  }
  /* кнопка: idle → loading → success | error. Текст причины передаём вторым аргументом. */
  function btnState(btn, state, message) {
    if (!btn) return;
    btn.setAttribute('data-state', state);
    btn.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
    var live = btn.querySelector('[data-jf-msg]'); if (live && message) live.textContent = message;
    if (state === 'success') haptic('success'); else if (state === 'error') haptic('warning');
  }
  /* аудит для dev и Playwright: не больше одного декоративного цикла; при off — ноль анимаций */
  function audit() {
    var all = document.getAnimations ? document.getAnimations() : [];
    var loops = all.filter(function (a) {
      var t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
      return t && t.iterations === Infinity && !STATE_LOOPS[a.animationName];
    }).map(function (a) { return a.animationName; });
    var res = { mode: root.getAttribute('data-motion'), total: all.length, decorativeLoops: loops };
    if (loops.length > 1 && console && console.warn) console.warn('[JF] больше одного декоративного цикла на экране:', loops);
    return res;
  }

  window.JF = {
    haptic: haptic, play: play, stagger: stagger, countUp: countUp, reveal: reveal, btnState: btnState, audit: audit,
    setMotion: function (m) { store('jf.motion', m); applyMode(); },
    getMotion: function () { return store('jf.motion') || 'auto'; },
    setHaptics: function (on) { store('jf.haptics', on ? 'on' : 'off'); }
  };
  document.addEventListener('DOMContentLoaded', function () { reveal(); });
})();
