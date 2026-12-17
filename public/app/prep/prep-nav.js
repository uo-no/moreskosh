/*
 * prep-nav.js — FishGate のスマホ幅の下部ナビ（キュー #646。#713 で5項目）
 *
 * スマホ幅（760px 以下）では画面を分割せず、1画面に1つの面だけを出し、面の切り替えを画面下部のこのナビで行う。
 * ダッシュボード（/prep/dashboard）と作業台（/prep/{書名コード}/{範囲}）で同じ5項目を同じ並び・同じ見た目で出し、
 * 移動の感覚を途切れさせない。項目：ホーム（ダッシュボード）／本文／語／記録（#671 で「集めたもの」から改称。項目の id は collected のまま）／
 * 検索（#713。Greekn への入口。上部バーの虫眼鏡から移した）。アイコンと文字の両方を付ける。
 * 現在地は aria-current="page" と下線の印で示す。PC 幅では出さない（見た目は css/prep-nav.css）。
 *
 * この部品は並びと見た目だけを持つ。各項目を押したときの動き（面の切り替え・ページの移動）は各ページが決める：
 *   - href のある項目はリンク（<a>）、無い項目はボタン（<button data-pnav="id">）として出す。
 *   - disabled の項目は押せない印（aria-disabled）だけを出す。
 */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* 線のアイコン（24×24、線は文字色）。色は持たない（白黒の面にそのままなじむ） */
  const ICONS = {
    home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h5v-6h3v6h5V9"/>',
    text: '<path d="M4 5.5h16M4 10h16M4 14.5h16M4 19h10"/>',
    word: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8.8 16.5 12 7.5l3.2 9M9.9 13.5h4.2"/>',
    collected: '<path d="M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20"/><path d="M6.2 5h11.6L20 13.5V19H4v-5.5z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  };
  /* 5項目（キュー #646 で4項目、#713 で「検索」を足して5項目。本人判断 2026-12-17）。ラベルは作業台・ダッシュボードで共通 */
  const ITEMS = [
    { id: 'home', label: 'ホーム' },
    { id: 'text', label: '本文' },
    { id: 'word', label: '語' },
    { id: 'collected', label: '記録' },   /* #671：「集めたもの」→「記録」。#676 でワークスペースの面・タブ名も「記録」に揃えた */
    { id: 'search', label: '検索' },   /* #713：Greekn（/ja/search）を同じタブで開く。現在地にはならない */
  ];
  function icon(id) {
    return `<svg class="pnav-ico" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">${ICONS[id] || ''}</svg>`;
  }
  /* opts: { current: 項目id, href: { id: URL }, badge: { id: 件数 }, disabled: { id: 理由の文 } } */
  function html(opts) {
    const o = opts || {};
    const href = o.href || {};
    const badge = o.badge || {};
    const disabled = o.disabled || {};
    return ITEMS.map((it) => {
      const on = it.id === o.current;
      const n = Number(badge[it.id]) || 0;
      const inner = `${icon(it.id)}<span class="pnav-l">${esc(it.label)}</span>${n > 0 ? `<span class="pnav-n" aria-label="${n}件">${n}</span>` : ''}`;
      const cur = on ? ' aria-current="page"' : '';
      const cls = `pnav-i${on ? ' on' : ''}`;
      if (disabled[it.id]) return `<span class="${cls} is-off" role="link" aria-disabled="true" title="${esc(disabled[it.id])}" data-pnav="${it.id}">${inner}</span>`;
      if (href[it.id]) return `<a class="${cls}" href="${esc(href[it.id])}" data-pnav="${it.id}"${cur}>${inner}</a>`;
      return `<button type="button" class="${cls}" data-pnav="${it.id}"${cur}>${inner}</button>`;
    }).join('');
  }
  /* #713：「検索」を押した直後の表示。Greekn の読み込みの間、白い画面のまま待たせない（ボタンの文字を替え、画面の下に1行を出す）。
     ブラウザの「戻る」でこのページが戻ってきたとき（bfcache）は元に戻す */
  const BUSY_TEXT = 'Greeknを開いています…';
  function markBusy(el) {
    if (!el) return;
    const l = el.querySelector('.pnav-l');
    if (l && !el.dataset.label) el.dataset.label = l.textContent;
    if (l) l.textContent = '移動中…';   /* 5項目の幅に収まる長さ（文の全体は下の1行） */
    el.classList.add('is-busy');
    el.setAttribute('aria-busy', 'true');
    let line = document.getElementById('pnav-busy');
    if (!line) {
      line = document.createElement('div');
      line.id = 'pnav-busy';
      line.className = 'pnav-busy';
      line.setAttribute('role', 'status');
      document.body.appendChild(line);
    }
    line.textContent = BUSY_TEXT;
    line.hidden = false;
  }
  function clearBusy() {
    document.querySelectorAll('.pnav-i.is-busy').forEach((el) => {
      const l = el.querySelector('.pnav-l');
      if (l && el.dataset.label) l.textContent = el.dataset.label;
      el.classList.remove('is-busy');
      el.removeAttribute('aria-busy');
    });
    const line = document.getElementById('pnav-busy');
    if (line) line.hidden = true;
  }
  window.addEventListener('pageshow', (e) => { if (e.persisted) clearBusy(); });
  window.PrepNav = { ITEMS, html, markBusy, clearBusy, BUSY_TEXT };
})();
