(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var csrfToken = '';
  var tg = (window.Telegram && window.Telegram.WebApp) || null;
  if (tg && tg.initData) $('admin-init-data').value = tg.initData;

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    var res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opts, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data.error && (data.error.detail || data.error.message)) || ('HTTP ' + res.status));
    return data;
  }

  $('btn-tg-auth').addEventListener('click', async function () {
    try {
      var res = await api('/admin/v1/auth/telegram', { method: 'POST', body: JSON.stringify({ init_data: $('admin-init-data').value }) });
      if (!res.totp_enrolled && res.manual_secret) {
        $('totp-setup').classList.remove('hidden');
        $('totp-secret').textContent = res.manual_secret;
      }
      $('totp-step').classList.remove('hidden');
      $('auth-msg').textContent = 'Введите 6-значный код из приложения-аутентификатора.';
    } catch (e) { $('auth-msg').textContent = e.message; }
  });

  $('btn-verify-2fa').addEventListener('click', async function () {
    try {
      var res = await api('/admin/v1/auth/verify-2fa', { method: 'POST', body: JSON.stringify({ code: $('totp-code').value }) });
      csrfToken = res.csrf_token;
      $('auth-box').classList.add('hidden');
      $('admin-app').classList.remove('hidden');
      $('btn-logout').classList.remove('hidden');
      loadView('queue');
    } catch (e) { $('auth-msg').textContent = e.message; }
  });

  $('btn-logout').addEventListener('click', async function () {
    await api('/admin/v1/auth/logout', { method: 'POST' });
    location.reload();
  });

  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () { loadView(b.dataset.view); });
  });

  async function loadView(view) {
    var box = $('panel-content');
    try {
      if (view === 'queue') {
        var q = await api('/admin/v1/requests/queue');
        var rows = (q.items || []).map(function (r) {
          return '<div class="card" style="margin-bottom:10px"><strong>' + esc(r.title) + '</strong> (Risk: ' + r.risk_score + '/100)<p>' + esc(r.description) + '</p>' +
            '<div class="row">' +
            '<button class="btn" data-mod="' + esc(r.id) + '" data-act="approve">Approve</button>' +
            '<button class="btn alt" data-mod="' + esc(r.id) + '" data-act="request_changes">Changes</button>' +
            '<button class="btn danger" data-mod="' + esc(r.id) + '" data-act="reject">Reject</button>' +
            '</div></div>';
        }).join('') || '<p>Очередь модерации пуста.</p>';
        box.innerHTML = '<h3>Очередь запросов</h3>' + rows;
        box.querySelectorAll('[data-mod]').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            await api('/admin/v1/requests/' + btn.dataset.mod + '/moderate', {
              method: 'POST', body: JSON.stringify({ action: btn.dataset.act, minor_safe: btn.dataset.act === 'approve' }),
            });
            loadView('queue');
          });
        });
      } else if (view === 'reports') {
        var rep = await api('/admin/v1/reports');
        box.innerHTML = '<h3>Жалобы и Safety Dossier</h3>' + ((rep.items || []).map(function (x) {
          return '<div class="card" style="margin-bottom:8px"><strong>[' + esc(x.severity) + '] ' + esc(x.reason_code) + '</strong> — ' + esc(x.status) +
            '<p class="blur-pii" onclick="this.classList.toggle(\'open\')">' + esc(x.details) + ' (клик для показа)</p>' +
            '<button class="btn alt" data-res-rep="' + esc(x.id) + '">Закрыть</button></div>';
        }).join('') || '<p>Открытых жалоб нет.</p>');
        box.querySelectorAll('[data-res-rep]').forEach(function (b) {
          b.addEventListener('click', async function () {
            await api('/admin/v1/reports/' + b.dataset.resRep + '/resolve', { method: 'POST' });
            loadView('reports');
          });
        });
      } else if (view === 'users') {
        var u = await api('/admin/v1/users');
        box.innerHTML = '<h3>Пользователи (PII замаскировано)</h3><table><tr><th>ID</th><th>Имя</th><th>Trust</th><th>Действие</th></tr>' +
          (u.items || []).map(function (x) {
            return '<tr><td>' + esc(x.masked_id) + '</td><td>' + esc(x.display_name) + '</td><td>' + esc(x.trust_level) + '</td>' +
              '<td><button class="btn alt" data-verify-u="' + x.telegram_id + '">Verify</button></td></tr>';
          }).join('') + '</table>';
        box.querySelectorAll('[data-verify-u]').forEach(function (b) {
          b.addEventListener('click', async function () {
            await api('/admin/v1/users/' + b.dataset.verifyU + '/update', {
              method: 'POST', body: JSON.stringify({ trust_level: 'verified', reason: 'Admin verification' }),
            });
            loadView('users');
          });
        });
      } else if (view === 'flags') {
        var f = await api('/admin/v1/flags');
        box.innerHTML = '<h3>Feature Flags & Kill Switch</h3>' + Object.values(f.flags || {}).map(function (fl) {
          var cls = fl.key.indexOf('kill_switch_') === 0 ? 'danger' : 'alt';
          return '<div class="row" style="justify-content:space-between;margin-bottom:8px"><span><strong>' + esc(fl.key) + '</strong> — ' + esc(fl.description) + '</span>' +
            '<button class="btn ' + cls + '" data-flag="' + esc(fl.key) + '" data-next="' + (!fl.enabled) + '">' + (fl.enabled ? 'ON' : 'OFF') + '</button></div>';
        }).join('');
        box.querySelectorAll('[data-flag]').forEach(function (b) {
          b.addEventListener('click', async function () {
            await api('/admin/v1/flags/' + b.dataset.flag, {
              method: 'POST', body: JSON.stringify({ enabled: b.dataset.next === 'true', reason: 'Admin panel toggle' }),
            });
            loadView('flags');
          });
        });
      } else if (view === 'audit') {
        var res = await Promise.all([api('/admin/v1/analytics'), api('/admin/v1/audit-logs')]);
        box.innerHTML = '<h3>Аналитика</h3><pre>' + esc(JSON.stringify(res[0].summary, null, 2)) + '</pre>' +
          '<h3>Неизменяемый аудит-лог (Hash Chain)</h3><pre>' + esc(JSON.stringify((res[1].items || []).slice(0, 15), null, 2)) + '</pre>';
      }
    } catch (e) {
      box.innerHTML = '<p style="color:var(--jf-danger)">' + esc(e.message) + '</p>';
    }
  }
})();
