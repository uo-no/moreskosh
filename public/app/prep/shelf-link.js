/*
 * shelf-link.js — 「本棚で開く」（キュー #839）：FishGate で開いている箇所を、Logos／Accordance の同じ箇所として開くリンクを作る
 *
 *   - 渡すのは箇所（書・章・節）だけ。本文や注解書は取り込まない。
 *   - 章・節の番号は、画面に出ている番号をそのまま渡す（番号の変換表は持たない）。
 *   - どちらの本棚を使うかは /account の「FishGate の設定」で選ぶ。端末内の保存（KEY）が基本で、保存先が「アカウント」のときは既存の設定同期に乗る。
 *   - 略称の根拠と、実際に開いての確認の状態は docs/development/fishgate-shelf.md。
 * url() は DOM に触れない（Node からも呼べる）。
 */
(function (root) {
  'use strict';

  const KEY = 'prep_shelf_v1';
  const SETTING_KEY = 'prep.shelf';
  const NONE = 'none';

  /* 書のキー（app/state/book-data.js）→ [Logos の略称, Accordance の略称] */
  const ABBR = {
    GEN: ['Ge', 'Gen'], EXO: ['Ex', 'Ex'], LEV: ['Le', 'Lev'], NUM: ['Nu', 'Num'], DEU: ['Dt', 'Deut'],
    JOS: ['Jos', 'Josh'], JDG: ['Jdg', 'Judg'], RUT: ['Ru', 'Ruth'], '1SA': ['1Sa', '1Sam'], '2SA': ['2Sa', '2Sam'],
    '1KI': ['1Ki', '1Kings'], '2KI': ['2Ki', '2Kings'], '1CH': ['1Ch', '1Chr'], '2CH': ['2Ch', '2Chr'],
    EZR: ['Ezr', 'Ezra'], NEH: ['Ne', 'Neh'], EST: ['Es', 'Esth'], JOB: ['Job', 'Job'], PSA: ['Ps', 'Psa'], PRO: ['Pr', 'Prov'],
    ECC: ['Ec', 'Eccl'], SNG: ['So', 'Song'], ISA: ['Is', 'Is'], JER: ['Je', 'Jer'], LAM: ['La', 'Lam'], EZK: ['Eze', 'Ezek'],
    DAN: ['Da', 'Dan'], HOS: ['Ho', 'Hos'], JOL: ['Joe', 'Joel'], AMO: ['Am', 'Amos'], OBA: ['Ob', 'Obad'], JON: ['Jon', 'Jonah'],
    MIC: ['Mic', 'Mic'], NAH: ['Na', 'Nah'], HAB: ['Hab', 'Hab'], ZEP: ['Zep', 'Zeph'], HAG: ['Hag', 'Hag'], ZEC: ['Zec', 'Zech'], MAL: ['Mal', 'Mal'],
    MAT: ['Mt', 'Matt'], MRK: ['Mk', 'Mark'], LUK: ['Lk', 'Luke'], JHN: ['Jn', 'John'], ACT: ['Ac', 'Acts'], ROM: ['Ro', 'Rom'],
    '1CO': ['1Co', '1Cor'], '2CO': ['2Co', '2Cor'], GAL: ['Ga', 'Gal'], EPH: ['Eph', 'Eph'], PHP: ['Php', 'Phil'], COL: ['Col', 'Col'],
    '1TH': ['1Th', '1Th'], '2TH': ['2Th', '2Th'], '1TI': ['1Ti', '1Tim'], '2TI': ['2Ti', '2Tim'], TIT: ['Tt', 'Titus'], PHM: ['Phm', 'Philem'],
    HEB: ['Heb', 'Heb'], JAS: ['Jas', 'James'], '1PE': ['1Pe', '1Pet'], '2PE': ['2Pe', '2Pet'],
    '1JN': ['1Jn', '1John'], '2JN': ['2Jn', '2John'], '3JN': ['3Jn', '3John'], JUD: ['Jud', 'Jude'], REV: ['Re', 'Rev'],
  };
  /* 1章だけの書。章だけの形（Jud1）は「1節」とも読めるので、章全体でも節の範囲で渡す */
  const ONE_CHAPTER = ['OBA', 'PHM', '2JN', '3JN', 'JUD'];

  /* sep：章と節の間の記号 */
  const SHELVES = {
    logos: { base: 'https://ref.ly/', col: 0, gap: '', sep: '.' },
    accordance: { base: 'https://accordance.bible/link/read/', col: 1, gap: '_', sep: ':' },
  };

  /* r：{ book, ch, from, to } か、章またぎの { book, ch, from, ch2, to2 }。whole＝章全体。作れないときは null */
  function url(shelf, r, whole) {
    const s = Object.prototype.hasOwnProperty.call(SHELVES, shelf) ? SHELVES[shelf] : null;
    const ab = r && Object.prototype.hasOwnProperty.call(ABBR, r.book) ? ABBR[r.book] : null;
    if (!s || !ab) return null;
    const head = `${s.base}${ab[s.col]}${s.gap}${r.ch}`;
    if (r.ch2 != null && r.ch2 > r.ch) return `${head}${s.sep}${r.from}-${r.ch2}${s.sep}${r.to2}`;
    if (whole && !ONE_CHAPTER.includes(r.book)) return head;
    return `${head}${s.sep}${r.from}${r.to !== r.from ? '-' + r.to : ''}`;
  }

  /* 選んだ本棚：'none'（既定）｜'logos'｜'accordance'。設定同期が JSON を読み書きするので、JSON の文字列で置く */
  const valid = (v) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(SHELVES, v) ? v : NONE);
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

  /* ボタンの名前は開く先の名前（2026-12-30 本人決定。「本棚で開く」から変更） */
  const label = (v) => (valid(v) === 'logos' ? 'Logosで開く' : valid(v) === 'accordance' ? 'Accordanceで開く' : '');

  const api = { KEY, ABBR, url, get, set, link, label };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShelfLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
