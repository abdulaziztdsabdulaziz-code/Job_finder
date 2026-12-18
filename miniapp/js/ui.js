/* JobFinder Mini App UI Kit (TG-REDESIGN).
   Single source for SVG icons, StatusBadges, ConstellationPath, ProgressDots, Stepper, EmptyState, Skeleton, and Toast. */
(function () {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
    board: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>',
    deals: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
    support: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    danger: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    arrowLeft: '<path d="m15 18-6-6 6-6"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>'
  };

  function svgIcon(name, size, filled) {
    var s = size || 20;
    var body = ICONS[name] || ICONS.info;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="' + (filled ? 'currentColor' : 'none') +
      '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function statusBadge(cls, text, iconName) {
    var ico = iconName || (cls === 'ok' ? 'check' : cls === 'warn' ? 'warn' : cls === 'danger' ? 'danger' : 'info');
    return '<span class="status-tag ' + esc(cls) + '">' + svgIcon(ico, 14) + '<span>' + esc(text) + '</span></span>';
  }

  function progressDots(step, total, lang) {
    var safe = Math.max(1, Math.min(total, step));
    var dots = '';
    for (var i = 1; i <= total; i++) dots += i <= safe ? '●' : '○';
    var txt = lang === 'uz' ? (total + ' dan ' + safe + '-qadam') : ('Шаг ' + safe + ' из ' + total);
    return '<span class="jf-progress-dots" aria-label="' + esc(txt) + '">' + dots + ' ' + esc(txt) + '</span>';
  }

  /* <ConstellationPath> SVG Component:
     Horizontal for Home / Deal / Wizard; Vertical for 5-step Earn Path */
  function constellationPath(steps, opts) {
    opts = opts || {};
    var list = Array.isArray(steps) && steps.length ? steps : [];
    if (!list.length) return '';

    if (opts.vertical) {
      var rows = list.map(function (s, idx) {
        var stateCls = s.done ? 'is-done' : (s.current ? 'is-current' : 'is-future');
        var dot = s.done
          ? '<circle cx="16" cy="16" r="8" fill="var(--jf-success)"/>'
          : (s.current
            ? '<circle cx="16" cy="16" r="11" fill="none" stroke="var(--jf-cyan-300)" stroke-width="2" class="jf-const-node-active"/><circle cx="16" cy="16" r="7" fill="var(--jf-accent)"/>'
            : '<circle cx="16" cy="16" r="6" fill="var(--jf-text-muted)" opacity="0.35"/>');
        var line = idx < list.length - 1
          ? '<line x1="16" y1="26" x2="16" y2="54" stroke="' + (s.done ? 'var(--jf-accent)' : 'var(--jf-glass-border)') + '" stroke-width="2" stroke-linecap="round"/>'
          : '';
        return '<div class="const-v-row ' + stateCls + '">' +
          '<svg class="const-v-svg" width="32" height="' + (idx < list.length - 1 ? 56 : 32) + '" viewBox="0 0 32 ' + (idx < list.length - 1 ? 56 : 32) + '" aria-hidden="true">' +
            line + dot +
          '</svg>' +
          '<div class="const-v-body"><div class="const-v-title">' + esc(s.label) + '</div>' +
          (s.sub ? '<div class="muted">' + esc(s.sub) + '</div>' : '') + '</div>' +
        '</div>';
      }).join('');
      return '<div class="const-v" role="list">' + rows + '</div>';
    }

    var n = list.length;
    var w = 320;
    var h = opts.compact ? 36 : 44;
    var padX = 20;
    var stepX = n > 1 ? (w - padX * 2) / (n - 1) : 0;
    var pts = list.map(function (s, i) {
      var x = Math.round(padX + i * stepX);
      var y = (i % 2 === 0) ? (opts.compact ? 14 : 16) : (opts.compact ? 22 : 26);
      return { x: x, y: y, s: s };
    });

    var dAll = pts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x + ' ' + p.y; }).join(' ');
    var doneIdx = -1;
    pts.forEach(function (p, i) { if (p.s.done || p.s.current) doneIdx = i; });
    var activePts = doneIdx >= 0 ? pts.slice(0, doneIdx + 1) : [pts[0]];
    var dDone = activePts.map(function (p, i) { return (i === 0 ? 'M' : 'L') + p.x + ' ' + p.y; }).join(' ');

    var nodes = pts.map(function (p) {
      if (p.s.done) {
        return '<circle cx="' + p.x + '" cy="' + p.y + '" r="5" fill="var(--jf-success)"/>';
      }
      if (p.s.current) {
        return '<circle cx="' + p.x + '" cy="' + p.y + '" r="9" fill="none" stroke="var(--jf-cyan-300)" stroke-width="2" class="jf-const-node-active"/>' +
          '<circle cx="' + p.x + '" cy="' + p.y + '" r="5.5" fill="var(--jf-accent)"/>';
      }
      return '<circle cx="' + p.x + '" cy="' + p.y + '" r="4.5" fill="var(--jf-text-muted)" opacity="0.32"/>';
    }).join('');

    var labels = opts.hideLabels ? '' : '<div class="const-h-labels">' + pts.map(function (p) {
      var cls = p.s.done ? 'done' : (p.s.current ? 'current' : 'future');
      return '<span class="' + cls + '">' + esc(p.s.label) + '</span>';
    }).join('') + '</div>';

    return '<div class="const-h" aria-label="' + esc(opts.ariaLabel || 'Прогресс') + '">' +
      '<svg class="const-h-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="' + dAll + '" fill="none" stroke="var(--jf-glass-border)" stroke-width="2" stroke-linecap="round"/>' +
        (activePts.length > 1 ? '<path class="jf-const-line" style="--const-len:340" d="' + dDone + '" fill="none" stroke="var(--jf-accent)" stroke-width="2.5" stroke-linecap="round"/>' : '') +
        nodes +
      '</svg>' +
      labels +
    '</div>';
  }

  function emptyState(opts) {
    return '<div class="card empty-card" style="grid-column:1/-1">' +
      '<img src="' + esc(opts.img || 'brand/empty-state.static.svg') + '" alt="" width="112" height="112" aria-hidden="true">' +
      '<h3>' + esc(opts.title || '') + '</h3>' +
      '<p class="dim">' + esc(opts.text || '') + '</p>' +
      (opts.actionId ? '<button class="btn sm jf-press" id="' + esc(opts.actionId) + '">' + esc(opts.actionLabel || 'Сбросить') + '</button>' : '') +
    '</div>';
  }

  function skeletons(count) {
    var html = '';
    for (var i = 0; i < (count || 2); i++) {
      html += '<div class="jf-skeleton" style="height:142px;border-radius:var(--jf-radius-md)"></div>';
    }
    return html;
  }

  var toastTimer = null;
  function toast(msg, kind) {
    var el = document.getElementById('jf-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'jf-toast';
      el.className = 'jf-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.className = 'jf-toast show ' + (kind || 'info');
    el.innerHTML = svgIcon(kind === 'ok' ? 'check' : kind === 'warn' ? 'warn' : kind === 'danger' ? 'danger' : 'info', 16) +
      '<span>' + esc(msg) + '</span>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  window.JFUI = {
    esc: esc,
    svgIcon: svgIcon,
    statusBadge: statusBadge,
    progressDots: progressDots,
    constellationPath: constellationPath,
    emptyState: emptyState,
    skeletons: skeletons,
    toast: toast
  };
})();
