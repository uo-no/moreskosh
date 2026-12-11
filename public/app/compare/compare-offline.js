/*
 * /prep のオフライン化：Service Worker の登録（キュー #552）。
 * 登録するのはこの画面（作業台 /prep/{書名コード}/{範囲}、#643）だけ。scope は /prep/ に限り、リーダー等の他の面は制御しない。
 * SW 本体と版の持ち方は /prep/sw.js、運用（版上げの手順）は docs/development/comparison-view-phase-a.md。
 */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  const DATA_DIRS = ['/bible_data/', '/translations/', '/assets/data/', '/assets/fonts/'];

  /* SW が制御する前に取得済みだったデータ（初回の表示分）を SW に渡し、データ層に入れてもらう */
  function handOver(sw) {
    if (!sw || !window.performance || !performance.getEntriesByType) return;
    const urls = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => {
      try { const p = new URL(u); return p.origin === location.origin && DATA_DIRS.some((d) => p.pathname.startsWith(d)); } catch (_) { return false; }
    }))];
    if (urls.length) sw.postMessage({ type: 'prep-cache-urls', urls });
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/prep/sw.js', { scope: '/prep/' })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => handOver(reg.active))
      .catch(() => { /* 登録できなくても画面はそのまま動く（オンライン専用になるだけ） */ });
  });
})();
