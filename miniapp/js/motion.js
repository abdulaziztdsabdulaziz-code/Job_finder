/* JobFinder motion runtime v2 + Telegram theme/viewport bridge. */
(function () {
  'use strict';
  var root = document.documentElement;
  var tg = (window.Telegram && window.Telegram.WebApp) || null;
  var STATE_LOOPS = { 'jf-shimmer': 1, 'jf-dot': 1 };

  function store(key, val) {
    try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { return null; }
  }
  var reduceMq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function pickMode() {
    var pref = store('jf.motion') || 'auto';
    if (reduceMq.matches) return 'off';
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

  function applyTheme() {
    var pref = store('jf.theme') || 'dark';
    var scheme = 'dark';
    if (pref === 'light' || pref === 'dark') {
      scheme = pref;
    } else if (tg && tg.colorScheme) {
      scheme = tg.colorScheme === 'light' ? 'light' : 'dark';
    } else if (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) {
      scheme = 'light';
    }
    root.setAttribute('data-theme', scheme);

    if (tg && tg.themeParams && pref === 'auto') {
      var tp = tg.themeParams;
      if (tp.bg_color && scheme === 'light') root.style.setProperty('--tg-theme-bg-color', tp.bg_color);
      else root.style.removeProperty('--tg-theme-bg-color');
      if (tp.text_color && scheme === 'light') root.style.setProperty('--tg-theme-text-color', tp.text_color);
      else root.style.removeProperty('--tg-theme-text-color');
    } else {
      root.style.removeProperty('--tg-theme-bg-color');
      root.style.removeProperty('--tg-theme-text-color');
    }

    if (tg) {
      var chromeColor = scheme === 'light' ? '#F2F6FF' : '#020F4A';
      try { if (tg.setHeaderColor) tg.setHeaderColor(chromeColor); } catch (e) {}
      try { if (tg.setBackgroundColor) tg.setBackgroundColor(chromeColor); } catch (e) {}
    }
  }
  applyTheme();

  function applyViewport() {
    if (tg && typeof tg.viewportStableHeight === 'number' && tg.viewportStableHeight > 200) {
      root.style.setProperty('--tg-viewport-stable-height', tg.viewportStableHeight + 'px');
    }
  }
  applyViewport();

  if (tg) {
    try { tg.ready(); tg.expand(); } catch (e) {}
    try { tg.onEvent('themeChanged', applyTheme); } catch (e) {}
    try { tg.onEvent('viewportChanged', applyViewport); } catch (e) {}
    try { tg.onEvent('deactivated', function () { root.setAttribute('data-jf-paused', ''); }); } catch (e) {}
    try { tg.onEvent('activated', function () { root.removeAttribute('data-jf-paused'); }); } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) root.setAttribute('data-jf-paused', ''); else root.removeAttribute('data-jf-paused');
  });

  function haptic(kind) {
    if (store('jf.haptics') === 'off') return;
    var h = tg && tg.HapticFeedback; if (!h) return;
    try {
      if (kind === 'select') h.selectionChanged();
      else if (kind === 'light') h.impactOccurred('light');
      else h.notificationOccurred(kind);
    } catch (e) {}
  }

  function play(el, cls) {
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
  function btnState(btn, state, message) {
    if (!btn) return;
    btn.setAttribute('data-state', state);
    btn.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
    var live = btn.querySelector('[data-jf-msg]'); if (live && message) live.textContent = message;
    if (state === 'success') haptic('success'); else if (state === 'error') haptic('warning');
  }
  function audit() {
    var all = document.getAnimations ? document.getAnimations() : [];
    var loops = all.filter(function (a) {
      var t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
      return t && t.iterations === Infinity && !STATE_LOOPS[a.animationName];
    }).map(function (a) { return a.animationName; });
    var res = { mode: root.getAttribute('data-motion'), total: all.length, decorativeLoops: loops };
    if (loops.length > 1 && console && console.warn) console.warn('[JF] >1 decorative loop:', loops);
    return res;
  }

  window.JF = {
    haptic: haptic, play: play, stagger: stagger, countUp: countUp, reveal: reveal, btnState: btnState, audit: audit,
    setMotion: function (m) { store('jf.motion', m); applyMode(); },
    getMotion: function () { return store('jf.motion') || 'auto'; },
    setTheme: function (t) { store('jf.theme', t); applyTheme(); },
    getTheme: function () { return store('jf.theme') || 'dark'; },
    setHaptics: function (on) { store('jf.haptics', on ? 'on' : 'off'); }
  };
  document.addEventListener('DOMContentLoaded', function () { reveal(); });
})();
