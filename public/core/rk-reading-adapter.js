/**
 * rk-reading-adapter.js
 *
 * bible_data の章データから、verseId で語を引く表（Map<verseId, bdToken>）を作る。
 * SR（構造表現）を RK の語配列へ変換する処理は、使う画面が無くなったため削除した（#803。必要なら Git の履歴から戻す）。
 *
 * Exports: window.RKReadingAdapter = { buildTokenMap }
 */

(function (global) {
  'use strict';

  // ── Build token map from bible_data chapter JSON ─────────────────────

  /**
   * Build a Map<verseId, bdToken> from a bible_data chapter object.
   * bible_data chapter JSON format: { "0": bdToken, "1": bdToken, ... }
   */
  function buildTokenMap(bdChapter) {
    const m = new Map();
    for (const tok of Object.values(bdChapter)) {
      if (tok && tok.verseId) m.set(tok.verseId, tok);
    }
    return m;
  }

  global.RKReadingAdapter = { buildTokenMap };

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
