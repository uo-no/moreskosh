/**
 * account-badge.js — 既存画面（/prep・/pdf）に足す「ログイン状態の表示」と「保存先の切り替え（端末内→アカウント）」（キュー #580）。
 *
 * 使い方：AccountBadge.mount(要素, 'prep' | 'pdf')。同じ要素に何度呼んでもよい（描画し直すだけ）。
 * 依存：/assets/js/account.js（window.Account）。無ければ何も描かない（静寂）。
 * これ以外の機能（ログインの操作・退会・書き出し）はアカウント設定の画面（/account）に置き、ここには入口のリンクだけを置く。
 */
(function () {
  'use strict';
  const STYLE_ID = 'acct-badge-style';
  const CSS = `
.acct-badge { display: inline-flex; align-items: center; gap: var(--space-xs); font-size: var(--text-caption); color: var(--text-sub); white-space: nowrap; }
.acct-badge a { color: var(--accent); text-decoration: none; }
.acct-badge a:hover { text-decoration: underline; }
.acct-badge select { font: inherit; color: var(--text-main); background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-s); padding: 0 var(--space-xs); }
.acct-badge .acct-dot { width: 0.45em; height: 0.45em; border-radius: 50%; background: var(--border); display: inline-block; }
.acct-badge.is-in .acct-dot { background: var(--accent); }
`;
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function accountHref() {
    const back = location.pathname + location.search;
    return '/account?return=' + encodeURIComponent(back);
  }

  const mounted = new Map(); // 要素 → サービス
  function render(el, service, st) {
    const A = window.Account;
    el.classList.add('acct-badge');
    el.classList.toggle('is-in', !!(st && st.user));
    if (!st || !st.ready) { el.innerHTML = ''; return; }
    if (!st.user) {
      el.innerHTML = `<span class="acct-dot" aria-hidden="true"></span><span>保存先：この端末</span><a href="${esc(accountHref())}" data-acct-login>ログイン</a>`;
      return;
    }
    const target = A.getSaveTarget(service);
    el.innerHTML = `<span class="acct-dot" aria-hidden="true"></span><span title="${esc(st.user.email)}">ログイン中</span>`
      + `<label>保存先 <select data-acct-target aria-label="保存先">`
      + `<option value="device"${target === 'device' ? ' selected' : ''}>この端末</option>`
      + `<option value="account"${target === 'account' ? ' selected' : ''}>アカウント</option>`
      + `</select></label><a href="${esc(accountHref())}">アカウント</a>`;
    el.querySelector('[data-acct-target]').addEventListener('change', (ev) => { A.setSaveTarget(service, ev.target.value); });
  }

  let subscribed = false;
  function mount(el, service) {
    const A = window.Account;
    if (!el || !A) return;
    ensureStyle();
    mounted.set(el, service);
    if (!subscribed) {
      subscribed = true;
      A.onChange((st) => { for (const [e, sv] of mounted) { if (e.isConnected) render(e, sv, st); else mounted.delete(e); } });
      A.init();
    }
    A.init().then((st) => { if (el.isConnected) render(el, service, st); });
  }

  window.AccountBadge = { mount };
})();
