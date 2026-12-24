/*
 * place-input.js — FishGate のダッシュボードの箇所入力欄の表記解析（キュー #671）
 *
 * DOM・window に依存しない（ブラウザでは window.PrepPlaceInput、Node では module.exports）。
 * 書名の解決は既存の CompareData.resolveBookName、箇所URLは CompareData.placePath を使う。ここに足すのは表記の読み取りだけ：
 *   「ルカ 1:1–2」「ルカ1章1–2節」「ルカ1章」「Luk 1:1–2」「ローマ 8章」「1ヨハネ 4:7」「ルカ 1:1–2:3」（章またぎ）
 * 書名は正式名（book-data.js の name）・書コード・英語名（resolveBookName）に加えて、略した日本語名を読む：
 *   正式名から「の福音書」「人への手紙」「への手紙」「の手紙」「の働き」を外した形（ルカ・ローマ・エペソ・使徒・ヤコブ）、
 *   「第一／第二／第三」「一／二／三」「Ⅰ／Ⅱ／Ⅲ」は先頭の数字に置き換える（ヨハネの手紙 第一 → 1ヨハネ。前にも後ろにも書ける）。
 *   ほかの訳の書名でよく使う形（ヘブライ・エフェソ・フィリピ・使徒言行録・による福音書 等）は ALIAS の表で読む。
 *   旧約は「記」「書」を略した形（イザヤ・ヨシュア）と、上・下で数える形（サムエル記上・列王紀下・歴代志上）も読む（キュー #830）。
 * 読めないもの（書名が分からない・章が書の章数を超える・終わりが始めより前）は null。呼び出し側は書き方の例をその場に出す。
 * 節が章に実在するかは、ここでは確かめない（開いた先のワークスペースが本文を読んでから確かめる）。
 */
(function (root) {
  'use strict';
  const NUM = { '一': '1', '二': '2', '三': '3', 'Ⅰ': '1', 'Ⅱ': '2', 'Ⅲ': '3' };
  /* 正式名から略名を作るときに外す語尾（長いものから順に試す） */
  const SUFFIXES = ['による福音書', 'の福音書', '福音書', '人への手紙', 'の信徒への手紙', 'への手紙', 'の手紙', 'の働き', '言行録', '行伝'];
  /* ほかの訳の書名（略名に直した後の形）→ 書のキー */
  const ALIAS = {
    'ヘブライ': 'HEB', 'エフェソ': 'EPH', 'フィリピ': 'PHP', 'フィレモン': 'PHM', 'テトス': 'TIT',
    '使徒': 'ACT', 'ヨハネの黙示録': 'REV', '黙示': 'REV', 'ペトロ': 'PE', 'ユダ': 'JUD',
    '詩': 'PSA', '詩編': 'PSA', '伝道者': 'ECC', '伝道の書': 'ECC', 'コヘレト': 'ECC', 'コヘレトの言葉': 'ECC', 'エレミヤの哀歌': 'LAM', 'ゼファニヤ': 'ZEP',
  };
  /* 旧約の書名の末尾の「記」「書」（列王紀・歴代志の表記も）。書名どうしを比べるときだけ外す（画面に出す shortName は変えない） */
  const loose = (t) => (t.length > 2 ? t.replace(/[記紀書誌志]$/, '') : t);
  const norm = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, '');
  /* 書名の表記 → { num: '1'|'2'|'3'|'', base: 略名 }。「第一」「一」「Ⅰ」は前でも後ろでも数字にする */
  function splitNum(s) {
    let t = norm(s);
    let num = '';
    t = t.replace(/^(サムエル|列王|歴代)([記紀誌志]?)([上下])$/, (_, b, k, n) => (n === '上' ? '1' : '2') + b + k)   /* サムエル記上 → 1サムエル記 */
      .replace(/^(.+?)第([一二三])の手紙$/, '$1手紙第$2');   /* コリント人への第一の手紙・ヨハネの第一の手紙 */
    let m = /^([1-3])(.+)$/.exec(t) || /^第?([一二三ⅠⅡⅢ])(.+)$/.exec(t);
    if (m) { num = NUM[m[1]] || m[1]; t = m[2]; }
    else if ((m = /^(.+?)(?:第([一二三]|[1-3])|([ⅠⅡⅢ1-3]))$/.exec(t))) { num = NUM[m[2] || m[3]] || m[2] || m[3]; t = m[1]; }
    else if ((m = /^(.+?(?:手紙|書簡))([一二三])$/.exec(t))) { num = NUM[m[2]]; t = m[1]; }
    return { num, base: shorten(t) };
  }
  function shorten(t) {
    for (const s of SUFFIXES) if (t.length > s.length && t.endsWith(s)) return t.slice(0, -s.length);
    return t;
  }
  function resolveBook(name, books, CD) {
    const direct = CD.resolveBookName(name, books);
    if (direct) return direct;
    const { num, base } = splitNum(name);
    if (!base) return null;
    for (const b of books || []) {
      const x = splitNum(b.name);
      if (x.num === num && (x.base === base || loose(x.base) === loose(base))) return b.key;
    }
    const a = ALIAS[base] || ALIAS[loose(base)] || ALIAS[norm(name)];
    if (a) {
      const key = a.length === 2 ? (num ? num + a : null) : a;
      if (key && (books || []).some((b) => b.key === key)) return key;
    }
    return null;
  }
  /* 入力 → { book, ch, from, to[, ch2, to2] }（CompareData.placePath に渡せる形）| null。章だけなら from=1, to=Infinity */
  function parse(input, books, CD) {
    if (!CD) return null;
    const s = String(input || '').normalize('NFKC').trim()
      .replace(/[‐‑‒–—―−~〜～]/g, '-')   /* 長音「ー」は書名に使うので範囲の記号にしない */
      .replace(/第\s*([0-9]+)\s*(?=[章篇編])/, '$1')   /* 第53章 */
      .replace(/\s+/g, ' ');
    if (!s) return null;
    /* 書名＋数の部分。書名は数字で始まってよい（1ヨハネ・1 John） */
    const m = /^(.+?)\s*([0-9].*)$/.exec(s.replace(/^([1-3])\s*(?=\D)/, '$1'));
    if (!m) return null;
    const rest = m[2].replace(/\s+/g, '').replace(/[篇編]/, '章');   /* 詩篇 23篇 */
    const book = resolveBook(m[1].trim(), books, CD);
    if (!book) return null;
    const bk = (books || []).find((b) => b.key === book);
    const chs = Number(bk && bk.chapters);
    const okCh = (c) => c >= 1 && c <= chs;
    let r;
    let x;
    if ((x = /^([0-9]+)章?$/.exec(rest))) {
      r = { book, ch: +x[1], from: 1, to: Infinity };
    } else if ((x = /^([0-9]+)(?::|章)([0-9]+)節?(?:-([0-9]+)節?)?$/.exec(rest))) {
      const from = +x[2], to = x[3] != null ? +x[3] : from;
      if (!(from >= 1 && to >= from)) return null;
      r = { book, ch: +x[1], from, to };
    } else if ((x = /^([0-9]+)(?::|章)([0-9]+)節?-([0-9]+)(?::|章)([0-9]+)節?$/.exec(rest))) {
      const ch = +x[1], from = +x[2], ch2 = +x[3], to2 = +x[4];
      if (!(from >= 1 && to2 >= 1) || !okCh(ch2) || ch2 < ch) return null;
      if (ch2 === ch) { if (to2 < from) return null; r = { book, ch, from, to: to2 }; }
      else r = { book, ch, from, to: Infinity, ch2, to2 };
    } else return null;
    if (!okCh(r.ch)) return null;
    return r;
  }
  /* 入力 → 箇所のパス（/prep/luk/1-1-2）| null。*/
  function toPath(input, books, CD) {
    const r = parse(input, books, CD);
    if (!r) return null;
    return CD.placePath(r, r.ch2 == null && r.to === Infinity);
  }
  /* 画面に出す短い書名（ルカの福音書 → ルカ、ヨハネの手紙 第一 → 1ヨハネ、黙示録 → 黙示録） */
  function shortName(name) {
    const x = splitNum(name);
    return x.base ? x.num + x.base : String(name || '');
  }
  const api = { parse, toPath, resolveBook, shortName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PrepPlaceInput = api;
})(typeof window !== 'undefined' ? window : globalThis);
