/*
 * prep-nav.js — FishGate のスマホ幅の下部ナビ（キュー #646。#719 で浮くピル型、#738 で3項目、#775 でホーム／読む／書き出す）
 *
 * スマホ幅（760px 以下）では画面を分割せず、1画面に1つの面だけを出し、面の切り替えを画面下部のこのナビで行う。
 * 出すのは作業台（/prep/{書名コード}/{範囲}）だけ。ホーム（/prep/home）には置かない（#840）。
 * 項目：ホーム／読む（項目の id は text）／書き出す（id は export）。
 * アイコン（app/prep/prep-icons.js。読み込まれていなければ文字だけ）と文字の両方を付ける。
 * 現在地は aria-current="page" と、カプセル型の背景＋塗りのアイコン＋濃い文字で示す（非選択は線画＋文字）。PC 幅では出さない（見た目は css/prep-nav.css）。
 *
 * この部品は並びと見た目だけを持つ。各項目を押したときの動き（面の切り替え・ページの移動）は各ページが決める：
 *   - href のある項目はリンク（<a>）、無い項目はボタン（<button data-pnav="id">）として出す。
 *   - disabled の項目は押せない印（aria-disabled）だけを出す。
 */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* 項目 id → アイコンの名前（app/prep/prep-icons.js） */
  const ICON_OF = { home: 'home', text: 'read', export: 'export' };
  /* 3項目（#775）。比較／関連／辞書は、読むの中の切り替えの帯に置く（compare-page.js の renderPanel）。
     記録の面は「書き出す」の画面の「記録を開く」から開く（下部ナビの「記録する」は外した）。*/
  const ITEMS = [
    { id: 'home', label: 'ホーム' },
    { id: 'text', label: '読む' },   /* #719：「本文」→「読む」 */
    { id: 'export', label: '書き出す' },
  ];
  function icon(id, on) {
    const I = window.PrepIcons;
    return I ? I.svg(ICON_OF[id], { size: 24, fill: on, cls: 'pnav-ico' }) : '';
  }
  /* opts: { current: 項目id, href: { id: URL }, blank: { id: 真なら新しいタブ }, badge: { id: 件数 }, disabled: { id: 理由の文 } } */
  function html(opts) {
    const o = opts || {};
    const href = o.href || {};
    const badge = o.badge || {};
    const disabled = o.disabled || {};
    return ITEMS.map((it) => {
      const on = it.id === o.current;
      const n = Number(badge[it.id]) || 0;
      const inner = `${icon(it.id, on)}<span class="pnav-l">${esc(it.label)}</span>${n > 0 ? `<span class="pnav-n" aria-label="${n}件">${n}</span>` : ''}`;
      const cur = on ? ' aria-current="page"' : '';
      const cls = `pnav-i${on ? ' on' : ''}`;
      if (disabled[it.id]) return `<span class="${cls} is-off" role="link" aria-disabled="true" title="${esc(disabled[it.id])}" data-pnav="${it.id}">${inner}</span>`;
      if (href[it.id]) return `<a class="${cls}" href="${esc(href[it.id])}" data-pnav="${it.id}"${o.blank && o.blank[it.id] ? ' target="_blank" rel="noopener"' : ''}${cur}>${inner}</a>`;
      return `<button type="button" class="${cls}" data-pnav="${it.id}"${cur}>${inner}</button>`;
    }).join('');
  }
  window.PrepNav = { ITEMS, html };
})();
