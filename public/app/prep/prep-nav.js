/*
 * prep-nav.js — FishGate のスマホ幅の下部ナビ（キュー #646。#713 で5項目、#719 段階1で4項目・浮くピル型）
 *
 * スマホ幅（760px 以下）では画面を分割せず、1画面に1つの面だけを出し、面の切り替えを画面下部のこのナビで行う。
 * ダッシュボード（/prep/dashboard）と作業台（/prep/{書名コード}/{範囲}）で同じ4項目を同じ並び・同じ見た目で出し、
 * 移動の感覚を途切れさせない。項目：ホーム（ダッシュボード）／読む（#719 で「本文」から改名。項目の id は text のまま）／
 * 記録（#671 で「集めたもの」から改称。項目の id は collected のまま）／検索（#713。Greekn への入口）。
 * #719：「語」は面から降ろした（語は本文の語のカードの「語義を見る」から開く全画面の詳細）。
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
  const ICON_OF = { home: 'home', text: 'read', collected: 'record', search: 'search' };
  /* 4項目（#646 で4項目、#713 で検索を足して5項目、#719 で「語」を降ろして4項目。本人判断 2026-12-17）。ラベルは作業台・ダッシュボードで共通 */
  const ITEMS = [
    { id: 'home', label: 'ホーム' },
    { id: 'text', label: '読む' },   /* #719：「本文」→「読む」 */
    { id: 'collected', label: '記録' },   /* #671：「集めたもの」→「記録」。#676 でワークスペースの面・タブ名も「記録」に揃えた */
    { id: 'search', label: '検索' },   /* #713：Greekn（/ja/search）を同じタブで開く。現在地にはならない */
  ];
  function icon(id, on) {
    const I = window.PrepIcons;
    return I ? I.svg(ICON_OF[id], { size: 24, fill: on, cls: 'pnav-ico' }) : '';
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
      const inner = `${icon(it.id, on)}<span class="pnav-l">${esc(it.label)}</span>${n > 0 ? `<span class="pnav-n" aria-label="${n}件">${n}</span>` : ''}`;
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
    if (l) l.textContent = '移動中…';   /* 項目の幅に収まる長さ（文の全体は下の1行） */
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
