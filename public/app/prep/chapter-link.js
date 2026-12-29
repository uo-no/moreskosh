/*
 * chapter-link.js — 「章全体 ↗」（キュー #945）：FishGate で開いている書・章を、章ごと外部サイトで開くリンクを作る
 *
 *   - 渡すのは書と章だけ（URL）。本文は取り込まない・表示しない・保存しない。段落のデータも持たない。
 *   - どのサイトで開くかは /account の「FishGate の設定」で選ぶ（既定は「なし」＝入口を出さない）。保存の形は shelf-link.js と同じ。
 *   - URL の形と章番号の読み替えは、両サイトで実際に開いて確かめたもの（docs/development/fishgate-chapter-link.md）。
 * url() は DOM に触れない（Node からも呼べる）。
 */
(function (root) {
  'use strict';

  const KEY = 'prep_chapter_v1';
  const SETTING_KEY = 'prep.chapter';
  const NONE = 'none';

  /* 書のキー（app/state/book-data.js）の66書。両サイトの書コードは、ナホム書（NAM）を除いてキーと同じ */
  const BOOKS = new Set(('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL '
    + 'MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV').split(' '));
  const CODE = { NAH: 'NAM' };

  /* 新共同訳はヨエル書とマラキ書の章の分け方が画面の番号と違う（ヨエル 2:28–32＝3章・3章＝4章、マラキ4章＝3章の終わり） */
  function shinkyodoChapter(book, ch, from) {
    if (book === 'JOL') return ch === 3 ? 4 : ch === 2 && from >= 28 ? 3 : ch;
    if (book === 'MAL' && ch === 4) return 3;
    return ch;
  }

  const SITES = {
    shinkyodo: { name: '新共同訳（Bible.com）', url: (code, book, ch, from) => `https://www.bible.com/ja/bible/1819/${code}.${shinkyodoChapter(book, ch, from)}` },
    kai17: { name: '新改訳2017（ともに聴く聖書）', url: (code, book, ch) => `https://prs.app/ja/bible/${code.toLowerCase()}.${ch}.jdb` },
  };

  /* r：{ book, ch, from }。作れないとき（「なし」・知らない書）は null */
  function url(site, r) {
    const s = Object.prototype.hasOwnProperty.call(SITES, site) ? SITES[site] : null;
    if (!s || !r || !BOOKS.has(r.book) || !(r.ch >= 1)) return null;
    return s.url(CODE[r.book] || r.book, r.book, r.ch, r.from);
  }
  const siteName = (v) => (Object.prototype.hasOwnProperty.call(SITES, v) ? SITES[v].name : '');

  /* 選んだサイト：'none'（既定）｜'shinkyodo'｜'kai17'。設定同期が JSON を読み書きするので、JSON の文字列で置く */
  const valid = (v) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(SITES, v) ? v : NONE);
  function get() {
    try { return valid(JSON.parse(root.localStorage.getItem(KEY) || 'null')); } catch (_) { return NONE; }
  }
  function set(v) {
    try { root.localStorage.setItem(KEY, JSON.stringify(valid(v))); } catch (_) { return false; }
    if (root.Account) root.Account.notifyLocalChange(KEY);
    return true;
  }
  /* 設定同期につなぐ（保存先が「アカウント」のときだけ動く）。onChange：ほかの端末・ほかのタブで選び直されたとき */
  function link(onChange) {
    if (root.Account) root.Account.linkLocalSetting({ service: 'prep', settingKey: SETTING_KEY, storageKey: KEY, delayMs: 0, onRemoteApplied: onChange });
    root.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) onChange(); });
  }

  const api = { KEY, BOOKS, url, siteName, get, set, link };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChapterLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
