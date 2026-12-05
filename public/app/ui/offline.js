/*
 * オフライン化の土台（キュー #553）：リーダーからルートの Service Worker（/sw.js、scope=/）を登録し、
 * オフラインで開けない章の表示（接続が必要な旨）を用意する。
 * SW 本体・キャッシュの持ち方は /sw.js、運用（版上げの手順）は docs/development/offline-foundation.md。
 * ここは表示の文言と登録だけで、解析・描画の判断は持たない。
 */
(function () {
    'use strict';

    /* オフラインか（端末のネットワーク状態。つながらず端末にも無い章を開いたときの表示の切り替えに使う） */
    window._isOfflineNow = function () { return navigator.onLine === false; };

    /* 開けなかった章の表示。オフラインなら接続が必要な旨（白画面・無言の失敗にしない） */
    window._offlineChapterNoticeHTML = function () {
        const t = (window.T ? window.T('ui.offlineChapter', null) : null)
            || 'オフラインのため、この章は開けません。まだこの端末に保存されていない章です。接続してから開いてください。';
        const esc = typeof _escH === 'function' ? _escH : (s) => String(s);
        return '<p class="offline-chapter-notice" role="status">' + esc(t) + '</p>';
    };

    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

    const DATA_DIRS = ['/bible_data/', '/translations/', '/assets/data/', '/assets/fonts/'];

    /* SW が制御する前に取得済みだったデータ（初回の表示分）を SW に渡し、該当のバケツに入れてもらう */
    function handOver(sw) {
        if (!sw || !window.performance || !performance.getEntriesByType) return;
        const urls = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => {
            try { const p = new URL(u); return p.origin === location.origin && DATA_DIRS.some((d) => p.pathname.startsWith(d)); } catch (_) { return false; }
        }))];
        if (urls.length) sw.postMessage({ type: 'app-cache-urls', urls });
    }

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' })
            .then(() => navigator.serviceWorker.ready)
            .then((reg) => handOver(reg.active))
            .catch(() => { /* 登録できなくてもリーダーはそのまま動く（オンライン専用になるだけ） */ });
    });
})();
