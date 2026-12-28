/*
 * pastel-index.js — PasteL（/pastel）の索引の引き方と、上位5件の選び方（キュー #828）。window.PastelIndex を公開する。DOM と通信は持たない。
 *
 * データ（生成物。scripts/pastel/build.cjs）：
 *   /assets/data/pastel/index.json    箇所（口語訳の番号）→ 抜粋、抜粋の書誌と状態
 *   /assets/data/pastel/<file>.json   訳文。選んだ抜粋の file だけ取得する
 *
 * 選び方の決めごと
 *   1. 箇所に重なる抜粋を集める。1つの抜粋に当たりがいくつあっても1件。その範囲に直接引用（A）が1つでもあれば直接引用、無ければ言及（B）。
 *   2. 並べる強さ：直接引用 → 言及、同じ区分なら score の高い順、同点は ID 順。
 *   3. 重複を畳む：同じ文書が同じ節を引いている抜粋は、強い1件だけを残し、残りは folded に入れる。著者や文書が違えば別の証人なので畳まない。
 *      続けて、同じ文書で本文の範囲（section）が重なる抜粋は、範囲の長い1件に畳む（キュー #872。同じ長さなら強い方）。範囲の無い抜粋はこの対象外。
 *   4. 上位5件：直接引用から選び、足りない分だけ言及で埋める。毎回、まだ少ない時代（層）→ まだ少ない著者 → 強い順、で1件ずつ取る。
 *   5. 出す順：直接引用の段、言及の段。段の中は時代順（層の順、同じ層は ID 順）。
 *   ヨセフスは教父の一覧に混ぜず、background に分けて返す（選び方は同じ）。
 */
(function (root) {
  'use strict';
  const LIMIT = 5;

  function entry(index, id) {
    const e = index.excerpts[id]; if (!e) return null;
    const doc = index.docs[e[0]];
    const no = index.tiers.findIndex((t) => t.id === doc.tier);
    return { id, doc: e[0], ...doc, section_start: e[1], section_end: e[2], file: e[3], status: e[4], statusLabel: index.status[e[4]], era: index.tiers[no].era, lane: index.tiers[no].lane, order: no };
  }

  /* 箇所に重なる抜粋。to を省くと1節、from も省くと章全体 */
  function find(index, book, chapter, from, to) {
    const ch = (index.verses[book] || {})[chapter] || {};
    const a = from == null ? 1 : +from, z = from == null ? Infinity : to == null ? a : +to;
    const m = new Map();
    for (const v of Object.keys(ch)) {
      if (+v < a || +v > z) continue;
      for (const [id, grade, score] of ch[v]) {
        if (!m.has(id)) m.set(id, { ...entry(index, id), grade, score, verses: [] });
        const e = m.get(id);
        if (grade < e.grade || (grade === e.grade && score > e.score)) { e.grade = grade; e.score = score; }
        e.verses.push([+v, grade]);
      }
    }
    return [...m.values()].map((e) => ({ ...e, gradeLabel: index.grades[e.grade], main: e.verses.filter((x) => x[1] === e.grade).map((x) => x[0]), verses: e.verses.map((x) => x[0]) })).sort(stronger);
  }
  function stronger(a, b) { return (a.grade < b.grade ? -1 : a.grade > b.grade ? 1 : 0) || b.score - a.score || (a.id < b.id ? -1 : 1); }

  /* 本文の範囲（"1.18"、"12.8"、"praef.1"…）を比べられる数の列にする。数でない部分（序）は先頭より前 */
  const point = (s) => String(s).split('.').map((x) => (/^\d/.test(x) ? parseFloat(x) + (/\D/.test(x) ? 0.5 : 0) : -1));
  /* 短い方の番号（"2"）は、始まりなら章の頭（fill＝-∞）、終わりなら章の末（fill＝∞）まで */
  function compare(a, b, fillA, fillB) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = i < a.length ? a[i] : fillA, y = i < b.length ? b[i] : fillB;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }
  const range = (e) => (e.section_start ? [point(e.section_start), point(e.section_end || e.section_start)] : null);
  function overlaps(a, b) {
    const x = range(a), y = range(b);
    return !!x && !!y && a.doc === b.doc && compare(x[0], y[1], -Infinity, Infinity) <= 0 && compare(y[0], x[1], -Infinity, Infinity) <= 0;
  }
  /* 範囲の長さ：[章の差, 節の差]。章をまたぐ方が長い */
  function span(e) {
    const [a, z] = range(e), major = z[0] - a[0];
    return [major, (z.length > 1 ? z[z.length - 1] : Infinity) - (major ? 0 : a[a.length - 1])];
  }
  const longer = (a, b) => compare(span(a), span(b), 0, 0) > 0;

  /* 強い順の一覧 → 範囲の重なる抜粋を長い方に畳んだ一覧（強い順のまま） */
  function foldSections(list) {
    let kept = [];
    for (const e of list) {
      const same = kept.filter((k) => overlaps(k, e));
      const folded = e.folded || [];
      if (!same.length) { kept.push({ ...e, folded }); continue; }
      if (same.every((k) => longer(e, k))) {
        kept = kept.filter((k) => !same.includes(k));
        kept.push({ ...e, folded: folded.concat(...same.map((k) => [k.id].concat(k.folded))) });
      } else same[0].folded.push(e.id, ...folded);
    }
    return kept.sort(stronger);
  }

  /* 強い順の一覧 → 重複を畳んだ一覧。main＝その抜粋の区分の当たりがある節 */
  function fold(list) {
    const kept = [];
    for (const e of list) {
      const same = kept.find((k) => k.doc === e.doc && e.main.some((v) => k.verses.includes(v)));
      if (same) same.folded.push(e.id); else kept.push({ ...e, folded: [] });
    }
    return foldSections(kept);
  }

  function pick(list, limit) {
    const got = [], n = { order: {}, author_en: {} };
    const count = (k, e) => n[k][e[k]] || 0;
    for (const grade of [...new Set(list.map((e) => e.grade))]) {
      const rest = list.filter((e) => e.grade === grade);
      while (rest.length && got.length < limit) {
        let best = 0;
        for (let i = 1; i < rest.length; i++) if ((count('order', rest[i]) - count('order', rest[best]) || count('author_en', rest[i]) - count('author_en', rest[best])) < 0) best = i;
        const e = rest.splice(best, 1)[0];
        for (const k of Object.keys(n)) n[k][e[k]] = count(k, e) + 1;
        got.push(e);
      }
    }
    return got.sort((a, b) => (a.grade < b.grade ? -1 : a.grade > b.grade ? 1 : 0) || a.order - b.order || (a.id < b.id ? -1 : 1));
  }

  /* 画面が使う入口。total は畳んだ後の件数。空振りは fathers・background とも空の配列 */
  function select(index, book, chapter, from, to, limit) {
    const all = find(index, book, chapter, from, to), max = limit || LIMIT;
    const lane = (name) => { const kept = fold(all.filter((e) => e.lane === name)); return { items: pick(kept, max), total: kept.length }; };
    const f = lane('fathers'), b = lane('josephus');
    return { fathers: f.items, fathersTotal: f.total, background: b.items, backgroundTotal: b.total };
  }

  const api = { LIMIT, entry, find, fold, foldSections, pick, select };
  root.PastelIndex = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
