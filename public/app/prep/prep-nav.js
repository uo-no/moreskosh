/*
 * prep-nav.js — FishGate のスマホ幅の下部ナビ（キュー #646）
 *
 * スマホ幅（760px 以下）では画面を分割せず、1画面に1つの面だけを出し、面の切り替えを画面下部のこのナビで行う。
 * ダッシュボード（/prep/dashboard）と作業台（/prep/{書名コード}/{範囲}）で同じ4項目を同じ並び・同じ見た目で出し、
 * 移動の感覚を途切れさせない。項目：ホーム（ダッシュボード）／本文／語／記録（#671 で「集めたもの」から改称。項目の id は collected のまま）。
 * アイコンと文字の両方を付ける。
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
  };
  /* 4項目（キュー #646：ナビ項目は4つまで）。ラベルは作業台・ダッシュボードで共通 */
  const ITEMS = [
    { id: 'home', label: 'ホーム' },
    { id: 'text', label: '本文' },
    { id: 'word', label: '語' },
    { id: 'collected', label: '記録' },   /* #671：「集めたもの」→「記録」。#676 でワークスペースの面・タブ名も「記録」に揃えた */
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
  window.PrepNav = { ITEMS, html };
})();
