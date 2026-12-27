/*
 * compare-prelude.js — 比較表示（作業台 /prep/{書名コード}/{範囲}。旧 /prep/compare、キュー #543・#643）で、リーダーの部品を読み込む前に要る準備。
 *
 * 1. 比較表示は日本語の画面（NTSJA の語義は日本語）なので、リーダーの部品（i18n.js 経由で UI 言語を見る）を日本語で動かす。
 * i18n.js は localStorage の app_lang を読んで言語を決めるため、i18n.js の直前に 'ja' を置き、
 * 読み終えたら（compare-page.js の起動時に）元の値へ戻す。利用者のリーダーの言語設定は変えない
 * （値が無かった場合は消して、リーダーの初回の言語判定を残す）。
 * 2. リーダーの app-shell.js は読み込み時に StudyPanel の節ナビ同期（_syncStudyVerseNav。panel-pages.js にある）を
 *    resize／pageshow に結び付ける。この画面には StudyPanel が無く panel-pages.js も読み込まないので、何もしない関数を先に置く。
 * 3. ホーム画面から開いたとき（standalone）は <html> に is-app を付ける（#885。上下の端の帯は prep-workbench.html の .cmp-edge）。
 *    この画面に manifest は無く、iOS で display-mode の条件が成り立つとは限らないので、navigator.standalone も見る。
 */
(function () {
  'use strict';
  try {
    if (navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) document.documentElement.classList.add('is-app');
  } catch (_) { /* 静寂 */ }
  var KEY = 'app_lang';
  var had = false, prev = null;
  try {
    prev = localStorage.getItem(KEY);
    had = prev !== null;
    localStorage.setItem(KEY, 'ja');
  } catch (_) { /* 保存できない環境では i18n.js の既定（判定）に任せる */ }
  if (typeof window._syncStudyVerseNav !== 'function') window._syncStudyVerseNav = function () {};
  window.__cmpRestoreLang = function () {
    try {
      if (had) localStorage.setItem(KEY, prev);
      else localStorage.removeItem(KEY);
    } catch (_) { /* 静寂 */ }
  };
})();
