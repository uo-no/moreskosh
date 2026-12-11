/**
 * account-badge.js — 既存画面（/prep・/pdf）に足す「ログイン状態の表示」と「保存先の切り替え（端末内→アカウント）」（キュー #580）。
 *
 * 使い方：AccountBadge.mount(要素, 'prep' | 'pdf'[, { layout: 'menu' }])。同じ要素に何度呼んでもよい（描画し直すだけ）。
 * layout: 'menu' は FishGate のアカウントのアイコンのメニューの中に縦に置く形（#647）。中身と動作は同じ。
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
/* #647：メニューの中の形（縦に並べる） */
.acct-badge.acct-badge-menu { display: flex; flex-direction: column; align-items: stretch; gap: var(--space-xs); white-space: normal; }
.acct-badge-menu .acct-m-who { display: flex; align-items: center; flex-wrap: wrap; gap: 0 var(--space-xs); margin: 0; color: var(--text-main); }
.acct-badge-menu .acct-m-mail { flex-basis: 100%; color: var(--text-sub); overflow-wrap: anywhere; }
.acct-badge-menu .acct-m-target { display: flex; align-items: center; gap: var(--space-xs); color: var(--text-sub); }
.acct-badge-menu .acct-m-target select { min-height: 30px; }
.acct-badge-menu .acct-m-link { color: var(--link, var(--accent)); text-decoration: underline; text-underline-offset: 2px; }

/* #628：/pdf のヘッダー右端のアカウント表示（ログイン中＝丸いアバター＋メニュー、未ログイン＝「ログイン」ボタン） */
.acct-head { position: relative; display: inline-flex; align-items: center; }
.acct-head-login { font: inherit; font-size: var(--text-caption); color: var(--accent); background: transparent; border: 1px solid var(--border); border-radius: var(--radius-s); padding: 0 var(--space-sm); min-height: 32px; min-width: 0; text-decoration: none; display: inline-flex; align-items: center; white-space: nowrap; }
.pdf-apps a.acct-head-login { min-width: 0; min-height: 32px; }
.acct-head-login:hover { background: var(--bg-panel); }
.acct-head-avatar { width: 32px; height: 32px; border-radius: 50%; border: 0; padding: 0; background: var(--accent); color: var(--bg-card); font: inherit; font-size: var(--text-body); font-weight: var(--weight-semibold); text-transform: uppercase; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.acct-head-avatar:focus-visible, .acct-head-login:focus-visible, .acct-head-menu a:focus-visible, .acct-head-menu button:focus-visible { outline: 2px solid var(--focus-ring, var(--text-main)); outline-offset: 2px; }
.acct-head-menu { position: absolute; top: calc(100% + var(--space-xs)); right: 0; z-index: 30; min-width: 14em; max-width: 80vw; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-m); padding: var(--space-xs) 0; box-shadow: 0 2px 8px rgba(0,0,0,.12); }
.acct-head-menu .who { padding: var(--space-sm) var(--space-md); font-size: var(--text-caption); color: var(--text-sub); overflow-wrap: anywhere; border-bottom: 1px solid var(--border-soft); }
.acct-head-menu a, .acct-head-menu button { display: block; width: 100%; box-sizing: border-box; text-align: left; font: inherit; font-size: var(--text-body); color: var(--text-main); background: transparent; border: 0; padding: var(--space-sm) var(--space-md); cursor: pointer; text-decoration: none; }
.acct-head-menu a:hover, .acct-head-menu button:hover { background: var(--bg-panel); }
.acct-head-menu[hidden] { display: none; }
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

  const mounted = new Map(); // 要素 → { service, opts }
  /* #647：FishGate のアイコンのメニューの中に置く形（縦に並べる）。中身・動作は横並びの形と同じ（ログイン状態・保存先・アカウント設定への入口） */
  function renderMenu(el, service, st) {
    const A = window.Account;
    el.classList.add('acct-badge', 'acct-badge-menu');
    el.classList.toggle('is-in', !!(st && st.user));
    if (!st || !st.ready) { el.innerHTML = ''; return; }
    if (!st.user) {
      el.innerHTML = `<p class="acct-m-who"><span class="acct-dot" aria-hidden="true"></span><span>ログインしていません</span></p><a class="acct-m-link" href="${esc(accountHref())}" data-acct-login>ログイン</a>`;
      return;
    }
    const target = A.getSaveTarget(service);
    el.innerHTML = `<p class="acct-m-who"><span class="acct-dot" aria-hidden="true"></span><span>ログイン中</span><span class="acct-m-mail">${esc(st.user.email || '')}</span></p>`
      + `<label class="acct-m-target">保存先 <select data-acct-target aria-label="保存先">`
      + `<option value="device"${target === 'device' ? ' selected' : ''}>この端末</option>`
      + `<option value="account"${target === 'account' ? ' selected' : ''}>アカウント</option>`
      + `</select></label><a class="acct-m-link" href="${esc(accountHref())}">アカウント設定</a>`;
    el.querySelector('[data-acct-target]').addEventListener('change', (ev) => { A.setSaveTarget(service, ev.target.value); });
  }
  function render(el, service, st, opts) {
    if (opts && opts.layout === 'menu') { renderMenu(el, service, st); return; }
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

  /* #628：ヘッダー右端のアカウント表示（/pdf 用）。ログイン中は頭文字のアバター→メニュー（メールアドレス・アカウント・ログアウト）、未ログインは「ログイン」ボタン */
  function renderHead(el, st) {
    el.classList.add('acct-head');
    if (!st || !st.ready) { el.innerHTML = ''; return; }
    if (!st.user) {
      el.innerHTML = `<a class="acct-head-login" href="${esc(accountHref())}" data-acct-login>ログイン</a>`;
      return;
    }
    const email = st.user.email || '';
    const ini = (email.trim().charAt(0) || '?');
    el.innerHTML = `<button type="button" class="acct-head-avatar" aria-haspopup="menu" aria-expanded="false" aria-label="アカウントのメニュー" data-acct-avatar>${esc(ini)}</button>`
      + `<div class="acct-head-menu" role="menu" hidden data-acct-menu><div class="who" data-acct-email>${esc(email)}</div>`
      + `<a role="menuitem" href="${esc(accountHref())}" data-acct-account>アカウント</a>`
      + `<button type="button" role="menuitem" data-acct-logout>ログアウト</button></div>`;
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
  /* opts.layout：'menu'＝アイコンのメニューの中に縦に並べる形（#647）。省略時は従来の横並び */
  function mount(el, service, opts) {
    const A = window.Account;
    if (!el || !A) return;
    ensureStyle();
    mounted.set(el, { service, opts: opts || null });
    if (!subscribed) {
      subscribed = true;
      A.onChange((st) => { for (const [e, m] of mounted) { if (e.isConnected) render(e, m.service, st, m.opts); else mounted.delete(e); } });
      A.init();
    }
    A.init().then((st) => { if (el.isConnected) render(el, service, st, opts); });
  }

  window.AccountBadge = { mount, mountHeader };
})();
