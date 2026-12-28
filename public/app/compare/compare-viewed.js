/*
 * compare-viewed.js — 閲覧履歴「見たもの」の1項目を、保存する行の形にする（キュー #934）。window.CompareViewed を公開する。
 *
 * 行：{ kind, book, chapter, verse, verse_end?, lemma?, strong?, pos?, target? }（DB の形と制約は supabase/migrations/20261229000000_viewed_items_all_time.sql）
 *   word      新約の語。pos＝節の何番目の語か（本文データの tokenIndex）。同じ見出し語が同じ節に複数あっても区別できる
 *   lxx_word  七十人訳の語。target＝七十人訳の「章:節」、pos＝その節の何番目の語か。verse は、日本語訳で対応する節
 *             見出し語は、付いているものだけ（語形からの推定・無い語は入れない。推測で決めない）
 *   variant   本文の違い。target＝章節と読みの内容から作る16進14桁（並び順・画面の書き方が変わっても同じ。読みそのものは持たない）
 *   parallel  並行箇所。target＝行き先の箇所（データの表記。記録の citation と同じ）。verse〜verse_end＝起点の箇所
 *   xref      相互参照。target＝行き先の箇所。verse＝起点の節
 * verse は、開いている範囲の取り方によらず同じになるように決める（範囲が変わるたびに別の行にしない）。
 * 作れないものは null（何も残さない）。本文・訳文・辞書の説明・メモは入れない。DOM には触れない（Node からも呼べる）。
 */
(function (root) {
  'use strict';
  const place = (ref) => ({ book: ref.book, chapter: Number(ref.ch) });
  const num = (x) => { const n = Number(x); return Number.isInteger(n) && n >= 1 ? n : null; };
  const span = (from, to) => (to > from ? { verse: from, verse_end: to } : { verse: from });

  function word(ref, t) {
    const v = t && num(t.verse), pos = t && num(t.tokenIndex);
    if (!v || !pos || !t.lemma) return null;
    return Object.assign({ kind: 'word' }, place(ref), { verse: v, lemma: t.lemma, strong: t.strong || null, pos });
  }

  /* L：CompareLxx.load の結果、wid：「七十人訳の節/語の位置（0から）」 */
  function lxxWord(ref, L, wid) {
    const m = /^(.+)\/(\d+)$/.exec(String(wid || ''));
    if (!m || !L || !L.ok || !L.rows) return null;
    const vs = [];
    let w = null;
    for (const [v, r] of L.rows) {
      const hit = [...r.before, ...r.main, ...r.after].find((x) => x.id === m[1]);
      if (hit) { vs.push(Number(v)); w = w || hit.verse.w[Number(m[2])]; }
    }
    if (!w) return null;
    const lemma = (w[2] === 'A' || w[2] === 'G') && typeof w[3] === 'string' ? w[3] : null;
    return Object.assign({ kind: 'lxx_word' }, place(ref), span(Math.min(...vs), Math.max(...vs)), { lemma, pos: Number(m[2]) + 1, target: m[1] });
  }

  /* 53ビットの散らし値（cyrb53）を16進14桁で */
  function digest(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
  }
  const norm = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const variantId = (it) => digest([it.book, it.loc, norm(it.sbl), norm(it.na28)].join('|'));
  /* it：CompareData.na28ForRange の1件（verseFrom・verseTo つき） */
  function variant(ref, it) {
    return it && num(it.verseFrom) ? Object.assign({ kind: 'variant' }, place(ref), span(it.verseFrom, it.verseTo), { target: variantId(it) }) : null;
  }

  /* 並行箇所。data：並行箇所のデータ、v：起点として画面に出ている節（開いている範囲の中の最初の節なので、範囲によって変わる）。
     その節と行き先を結ぶ組の、こちら側の箇所の全体を起点にする */
  function parallel(ref, data, v, label) {
    const ch = Number(ref.ch), at = num(v);
    if (!at || !label) return null;
    let best = null;
    for (const gid of (data && data.v && data.v[`${ch}:${at}`]) || []) {
      const g = data.g[gid] || [];
      if (!g.some((m) => m.a === label)) continue;
      for (const m of g) {
        const vs = m.b === ref.book ? (m.p || []).filter(([c]) => c === ch).map(([, x]) => x) : [];
        if (!vs.includes(at)) continue;
        const s = [Math.min(...vs), Math.max(...vs)];
        if (!best || s[0] < best[0] || (s[0] === best[0] && s[1] > best[1])) best = s;
      }
    }
    return Object.assign({ kind: 'parallel' }, place(ref), span(...(best || [at, at])), { target: label });
  }
  function xref(ref, v, label) {
    return num(v) && label ? Object.assign({ kind: 'xref' }, place(ref), { verse: num(v), target: label }) : null;
  }

  const api = { word, lxxWord, variant, variantId, parallel, xref };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompareViewed = api;
})(typeof window !== 'undefined' ? window : globalThis);
