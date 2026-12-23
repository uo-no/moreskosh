/**
 * account-badge.js — 既存画面（/prep・/pdf）に足す「ログイン状態の表示」と「保存先の切り替え（端末内→アカウント）」（キュー #580）。
 *
 * 使い方：AccountBadge.mount(要素, 'prep' | 'pdf')。同じ要素に何度呼んでもよい（描画し直すだけ）。
 * #771：FishGate のメニューの中に置く形（layout: 'menu'）は撤去した。保存先の選択はアカウント設定（/account）だけにある。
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
.acct-badge .acct-dot { width: 0.45em; height: 0.45em; border-radius: 50%; background: var(--border); display: inline-block; }
.acct-badge.is-in .acct-dot { background: var(--accent); }

/* #628：/pdf のヘッダー右端のアカウント表示（ログイン中＝丸いアバター＋メニュー、未ログイン＝「ログイン」ボタン） */
.acct-head { position: relative; display: inline-flex; align-items: center; }
.acct-head-avatar { width: 32px; height: 32px; border-radius: 50%; border: 0; padding: 0; background: var(--accent); color: var(--bg-card); font: inherit; font-size: var(--text-body); font-weight: var(--weight-semibold); text-transform: uppercase; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.acct-head-avatar:focus-visible { outline: 2px solid var(--focus-ring, var(--text-main)); outline-offset: 2px; }
.acct-head-menu { position: absolute; top: calc(100% + var(--space-xs)); right: 0; z-index: 30; min-width: 14em; max-width: 80vw; }
.acct-head-menu .who { padding: var(--space-sm) var(--space-md); font-size: var(--text-caption); color: var(--text-sub); overflow-wrap: anywhere; border-bottom: 1px solid var(--border-soft); }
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

  const mounted = new Map(); // 要素 → service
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
      + `<label>保存先 <select class="app-input app-input--sm" data-acct-target aria-label="保存先">`
      + `<option value="device"${target === 'device' ? ' selected' : ''}>この端末</option>`
      + `<option value="account"${target === 'account' ? ' selected' : ''}>アカウント</option>`
      + `</select></label><a href="${esc(accountHref())}">アカウント</a>`;
    el.querySelector('[data-acct-target]').addEventListener('change', (ev) => { A.setSaveTarget(service, ev.target.value); });
  }

  /* #628：ヘッダー右端のアカウント表示（/pdf 用）。ログイン中は頭文字のアバター→メニュー（メールアドレス・アカウント・ログアウト）、未ログインは「ログイン」ボタン */
  function renderHead(el, st) {
    el.classList.add('acct-head');
    if (!st || !st.ready) { el.innerHTML = ''; return; }
    if (!st.user) {
      el.innerHTML = `<a class="acct-head-login app-btn app-btn--sm" href="${esc(accountHref())}" data-acct-login>ログイン</a>`;
      return;
    }
    const email = st.user.email || '';
    const ini = (email.trim().charAt(0) || '?');
    el.innerHTML = `<button type="button" class="acct-head-avatar" aria-haspopup="menu" aria-expanded="false" aria-label="アカウントのメニュー" data-acct-avatar>${esc(ini)}</button>`
      + `<div class="acct-head-menu app-menu" role="menu" hidden data-acct-menu><div class="who" data-acct-email>${esc(email)}</div>`
      + `<a class="app-menu-item" role="menuitem" href="${esc(accountHref())}" data-acct-account>アカウント</a>`
      + `<button type="button" class="app-menu-item" role="menuitem" data-acct-logout>ログアウト</button></div>`;
    const btn = el.querySelector('[data-acct-avatar]');
    const menu = el.querySelector('[data-acct-menu]');
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', (ev) => { ev.stopPropagation(); const open = menu.hidden; menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
    menu.addEventListener('click', (ev) => ev.stopPropagation());
    el.querySelector('[data-acct-logout]').addEventListener('click', async () => {
      close();
      try { await window.Account.signOut('local'); } catch (_) { /* 失敗しても表示は今のまま（静寂） */ }
    });
    const onDoc = () => { if (!el.isConnected) { document.removeEventListener('click', onDoc); return; } close(); };
    document.addEventListener('click', onDoc);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { close(); btn.focus(); } });
  }
  const headMounted = new Set();
  function mountHeader(el) {
    const A = window.Account;
    if (!el || !A) return;
    ensureStyle();
    headMounted.add(el);
    A.onChange((st) => { if (el.isConnected) renderHead(el, st); });
    A.init().then((st) => { if (el.isConnected) renderHead(el, st); });
  }

  let subscribed = false;
  function mount(el, service) {
    const A = window.Account;
    if (!el || !A) return;
    ensureStyle();
    mounted.set(el, service);
    if (!subscribed) {
      subscribed = true;
      A.onChange((st) => { for (const [e, m] of mounted) { if (e.isConnected) render(e, m, st); else mounted.delete(e); } });
      A.init();
    }
    A.init().then((st) => { if (el.isConnected) render(el, service, st); });
  }

  window.AccountBadge = { mount, mountHeader };
})();
