/*
 * prep-icons.js — FishGate のスマホ画面のアイコン一式（キュー #719 段階1：アイコンの全面統一）
 *
 * スマホ幅に出るアイコンはすべてこの1か所から出す（下部ナビ・上部バー・語のカード・戻る／閉じる／前後／開閉・シートの操作）。
 * 仕様：24px のグリッド（viewBox 0 0 24 24）、線幅はすべて同じ（1.75。css/prep-nav.css の svg.fg-ico）、端と角は丸（round）、
 * 角丸の半径も揃える（四角い形は r＝1）。色は持たない（文字色を使う）。
 * 塗りの形（FILL）は下部ナビの「選択中」だけで使う（非選択は線画）。
 * アイコン単独で意味が伝わらない操作には、呼び出し側で文字のラベルを併記する。
 */
(function () {
  'use strict';
  /* 線画（stroke） */
  const LINE = {
    home: '<path d="M4 10.4 12 4l8 6.4V19a1 1 0 0 1-1 1h-4.25v-5.5h-5.5V20H5a1 1 0 0 1-1-1z"/>',
    read: '<path d="M12 6.6C10.2 5.3 7.7 4.75 4 4.75V18.5c3.7 0 6.2.55 8 1.85 1.8-1.3 4.3-1.85 8-1.85V4.75c-3.7 0-6.2.55-8 1.85z"/><path d="M12 6.6v13.75"/>',
    record: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3.75L6 20V5a1 1 0 0 1 1-1z"/>',
    search: '<circle cx="10.75" cy="10.75" r="6"/><path d="m15.25 15.25 4.75 4.75"/>',
    export: '<path d="M12 14.5V4"/><path d="m8 8 4-4 4 4"/><path d="M5 13.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5.5"/>',
    memo: '<path d="M18.5 12.5V19a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1H12"/><path d="m9.5 14.5.75-3.25 7.9-7.9a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2l-7.9 7.9z"/>',   /* #954：PC のヘッダーの「メモ」（紙と鉛筆） */
    back: '<path d="m14.5 5-7 7 7 7"/>',
    prev: '<path d="m14.5 5-7 7 7 7"/>',
    next: '<path d="m9.5 5 7 7-7 7"/>',
    right: '<path d="m9.5 5 7 7-7 7"/>',
    down: '<path d="m6 9.5 6 6 6-6"/>',
    up: '<path d="m6 14.5 6-6 6 6"/>',   /* #960：アウトラインの節の一覧を閉じる */
    close: '<path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    sense: '<path d="M6 4h8l4 4v11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M14 4v4h4M8.5 12.5h7M8.5 16h7"/>',
    /* #839：「…」のメニューの「本棚で開く」（棚に並ぶ本） */
    shelf: '<path d="M4 19.5h16"/><path d="M5.5 5h3.5v14.5H5.5zM9 7.5h3.5v12H9z"/><path d="m13.9 7.6 3-.8 3.1 12-3 .7z"/>',
    import: '<path d="M9 5H7a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2"/><path d="M9 4h6v2.5H9z"/><path d="M9.5 12h5M9.5 15.5h5"/>',
    role: '<circle cx="6" cy="6.5" r="2"/><circle cx="18" cy="6.5" r="2"/><circle cx="12" cy="17.5" r="2"/><path d="m7.3 8 3.4 7.9M16.7 8l-3.4 7.9"/>',
    user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.3 3.6-5.25 7-5.25s6.2 1.95 7 5.25"/>',
    /* #723 段階2：下部の丸ボタン「…」（頻度の低い操作のメニュー）と、その中の「使い方」「FishGateについて」 */
    /* #724：1節ずつのピルの「比べるもの（n）」（重ねた材料）。幅が足りないため文字でなくアイコン＋数で出し、文字は読み上げ用に持つ */
    /* #944：PC の列の「比較」（並べた2つの文） */
    compare: '<path d="M4 7h6.25M4 12h6.25M4 17h4.25M13.75 7H20M13.75 12H20M13.75 17H18"/>',
    /* #955：PC の列の「新しい列」（右に面を足す）と「この列を閉じる」（右の面に×）。輪郭は左の面の開閉のアイコンと同じ */
    coladd: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M9 5v14M14.75 9.25v5.5M12 12h5.5"/>',
    colclose: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M9 5v14M12.75 10l4 4M16.75 10l-4 4"/>',
    /* #966：PC の列の帯の「翻訳を追加」（本に＋） */
    bookadd: '<path d="M5.5 18.5v-13a2 2 0 0 1 2-2H18.5v13H7.5a2 2 0 0 0 0 4h11v-4"/><path d="M12 7v6M9 10h6"/>',
    /* #936：「比較する翻訳」の行の右端の三本線（つかんで並び替える） */
    grip: '<path d="M5 8h14M5 12h14M5 16h14"/>',
    layers: '<path d="m12 4.5 8 4-8 4-8-4z"/><path d="m4 12.5 8 4 8-4"/><path d="m4 16.5 8 4 8-4"/>',
    more: '<circle cx="5.5" cy="12" r="1.25"/><circle cx="12" cy="12" r="1.25"/><circle cx="18.5" cy="12" r="1.25"/>',
    help: '<circle cx="12" cy="12" r="8"/><path d="M9.75 9.75a2.25 2.25 0 1 1 3.4 1.95c-.7.4-1.15.95-1.15 1.8M12 16.25h.01"/>',
    info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h.01"/>',
    /* #725：「…」のメニューの「本文の文字の大きさ」（大小2つの A） */
    textsize: '<path d="M3.5 19 8.5 5.5 13.5 19M5.4 14h6.2"/><path d="m14.5 19 3.25-8 3.25 8M15.6 16.25h4.3"/>',
    /* #727：「…」のメニューの「この箇所を残す」（画面の上に箇所を並べる。押しピン） */
    pin: '<path d="M9 4h6l-1 5.5 3 3V14H7v-1.5l3-3z"/><path d="M12 14v6"/>',
    /* #930：PC の左の面の「本文の違い」（本文の節番号の横の印「*」と同じ形） */
    diff: '<path d="M12 5v14M5.95 8.5l12.1 7M18.05 8.5l-12.1 7"/>',
  };
  /* 塗り（fill。下部ナビの選択中）。線画と同じ輪郭を塗り、内側の線は地の色で抜く */
  const FILL = {
    home: '<path d="M4 10.4 12 4l8 6.4V19a1 1 0 0 1-1 1h-4.25v-5.5h-5.5V20H5a1 1 0 0 1-1-1z"/>',
    read: '<path d="M11.1 5.9C9.3 4.6 6.9 3.9 3.1 3.9v15.5c3.6 0 6 .55 8 1.7zM12.9 5.9c1.8-1.3 4.2-2 8-2v15.5c-3.6 0-6 .55-8 1.7z"/>',   /* 2枚の頁を塗る（線は付けない：css の .fg-ico-f-read） */
    record: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3.75L6 20V5a1 1 0 0 1 1-1z"/>',
    search: '<circle cx="10.75" cy="10.75" r="6"/><path d="m15.25 15.25 4.75 4.75"/>',
    export: '<path d="M12 13V8"/><path d="m8.25 8 3.75-4 3.75 4z"/><path d="M5 13.5h3.5V16h7v-2.5H19V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/>',   /* #775：下部ナビの「書き出す」 */
    pin: '<path d="M9 4h6l-1 5.5 3 3V14H7v-1.5l3-3z"/><path d="M12 14v6"/>',   /* #930：ピン留めしている */
  };
  /* name：アイコンの名前、opts：{ size（px。既定 20）, fill（塗りの形を使う）, cls（足すクラス） } */
  function svg(name, opts) {
    const o = opts || {};
    const size = Number(o.size) || 20;
    const filled = !!o.fill && !!FILL[name];
    const body = filled ? FILL[name] : (LINE[name] || '');
    const cls = `fg-ico fg-ico-${name}${filled ? ` fg-ico-f fg-ico-f-${name}` : ''}${o.cls ? ' ' + o.cls : ''}`;
    return `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  /* アカウントのアバター（#719：右上の円）。ワークスペースとダッシュボードで共通。
   * Google のプロフィール画像（Account.user().avatar、https だけ）があれば画像、無ければ名前（無ければメール）の頭文字、
   * それも無ければ人の形のアイコン。形（円・色）は css/prep-nav.css の .fg-av。
   * #951：PC・スマホの両方で使う。画像も頭文字も無いときに今の別のアイコンを残す場所は、fallback（HTML）を渡す。 */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initialOf = (u) => ((u && (u.name || u.email)) || '').trim().charAt(0).toUpperCase();
  const hasFace = (u) => !!(u && (u.avatar || initialOf(u)));   /* 画像か頭文字が出せる */
  const personHtml = (fallback) => fallback || svg('user', { size: 20 });
  function avatar(user, fallback) {
    if (user && user.avatar) return `<img class="fg-av-img" src="${esc(user.avatar)}" alt="" referrerpolicy="no-referrer">`;
    const ini = initialOf(user);
    return ini ? `<span class="fg-av-i">${esc(ini)}</span>` : personHtml(fallback);
  }
  /* 画像が読めないとき（回線・期限切れ・CSP）は頭文字に戻す。avatar() の HTML を入れた直後に呼ぶ */
  function bindAvatar(root, user, fallback) {
    const img = root && root.querySelector('.fg-av-img');
    if (!img) return;
    img.addEventListener('error', () => {
      const ini = initialOf(user);
      const tmp = document.createElement('span');
      tmp.innerHTML = ini ? `<span class="fg-av-i">${esc(ini)}</span>` : personHtml(fallback);
      img.replaceWith(tmp.firstChild);
    }, { once: true });
  }
  window.PrepIcons = { svg, avatar, bindAvatar, hasFace };
})();
