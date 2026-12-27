/*
 * compare-links.js — FishGate の「並行箇所」（本文の下の注釈）と「相互参照」（右の面の列）の材料（キュー #685）
 *
 * データ（生成物。直接編集しない）:
 *   並行箇所 assets/data/parallels/<書>.json（scripts/build-fishgate-parallels.cjs。UBS Parallel Passage Database・CC BY-SA 4.0）
 *   相互参照 assets/data/xrefs/<書>.json（scripts/build-openbible-xrefs.cjs。OpenBible.info・CC BY 4.0）
 *   どちらも _index.json（データのある書の一覧）を持つ。一覧に無い書は「つながり無し」、一覧にあって読めない書は静寂（何も出さない）。
 *
 * ここでは箇所の組み合わせを引いて並べるだけ（解析・解釈・要約はしない）。
 *   並行箇所：開いている範囲の節を含むグループから、範囲の外の箇所を集める（同じ表記は1つに、他の箇所に含まれる箇所は落とす）。
 *   相互参照：選択中の1節の参照先を、データの順（投票の多い順）のまま返す。並行箇所に出ている箇所と重なるものには印（dup）を付ける。
 *   語の対応の数字（UBS）：0・3＝対応なし、1・4＝部分対応、2・5＝完全対応（3〜5 は改行示唆つき。表示では改行示唆を使わない）。
 * DOM には触れない（Node からも呼べる）。
 */
(function (root) {
  'use strict';

  const XREF_DEFAULT = 10;   /* 相互参照の既定の表示件数（#685 の実測で決めた。根拠は docs/development/fishgate-links.md） */
  const PAR_NOTICE = '並行箇所データ：UBS Parallel Passage Database © 2023 United Bible Societies（CC BY-SA 4.0）';
  const XREF_NOTICE = '相互参照データ：OpenBible.info（CC BY 4.0。Treasury of Scripture Knowledge をもとにした、利用者の投票の多い順）';

  /* 表記 → 区間の並び [{ c, a, z }]（z＝Infinity は章の終わりまで）。
     "MAT 27:61" ／ "MRK 10:7-8" ／ "MRK 1:32,34" ／ "DEU 12:32-13:1"（章またぎ）／ "1CH 6:1-3; 7:2"（章ごとの並び） */
  function parseSegs(label) {
    const m = /^([1-3]?[A-Z]{2,3}) (.+)$/.exec(String(label || '').trim());
    if (!m) return null;
    const segs = [];
    const cross = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(m[2]);
    if (cross) {
      const [c1, v1, c2, v2] = cross.slice(1).map(Number);
      if (c2 <= c1) return null;
      segs.push({ c: c1, a: v1, z: Infinity });
      for (let c = c1 + 1; c < c2; c++) segs.push({ c, a: 1, z: Infinity });
      segs.push({ c: c2, a: 1, z: v2 });
      return { book: m[1], segs };
    }
    for (const part of m[2].split(/;\s*/)) {
      const x = /^(\d+):([\d,\-]+)$/.exec(part);
      if (!x) return null;
      const c = Number(x[1]);
      for (const r of x[2].split(',')) {
        const y = /^(\d+)(?:-(\d+))?$/.exec(r);
        if (!y) return null;
        const a = Number(y[1]), z = y[2] ? Number(y[2]) : a;
        if (z < a) return null;
        segs.push({ c, a, z });
      }
    }
    return segs.length ? { book: m[1], segs } : null;
  }
  /* 開く範囲（FishGate の箇所）：{ book, ch, from, to }。章またぎは始めの章の、始めの節から章の終わりまで */
  function placeOf(label) {
    const s = parseSegs(label);
    if (!s) return null;
    const first = s.segs[0];
    const same = s.segs.filter((x) => x.c === first.c);
    return { book: s.book, ch: first.c, from: first.a, to: Math.max(...same.map((x) => x.z)) };
  }
  function overlaps(a, b) {
    if (!a || !b || a.book !== b.book) return false;
    return a.segs.some((x) => b.segs.some((y) => x.c === y.c && x.a <= y.z && y.a <= x.z));
  }
  function contains(outer, inner) {
    if (!outer || !inner || outer.book !== inner.book) return false;
    return inner.segs.every((y) => outer.segs.some((x) => x.c === y.c && x.a <= y.a && y.z <= x.z));
  }

  /* 並行箇所：範囲 ref（{ book, ch, from, to }）の節を含むグループの、範囲の外の箇所。
     戻り値：[{ a, b, l, d, w, p, v }]（v＝つながりの起点になった範囲内の最初の節）。データの無い範囲は [] */
  function parallelsForRange(data, ref) {
    if (!data || !data.v || !data.g || !ref) return [];
    const here = { book: ref.book, segs: [{ c: Number(ref.ch), a: Number(ref.from), z: Number(ref.to) }] };
    const seen = new Map();
    const out = [];
    const to = Number.isFinite(Number(ref.to)) ? Number(ref.to) : 999;
    for (let v = Number(ref.from); v <= to; v++) {
      const gids = data.v[`${ref.ch}:${v}`];
      if (!gids) continue;
      for (const gid of gids) {
        for (const m of data.g[gid] || []) {
          const segs = { book: m.b, segs: (m.p || []).map(([c, x]) => ({ c, a: x, z: x })) };
          if (overlaps(segs, here)) continue;
          if (seen.has(m.a)) continue;
          const item = { a: m.a, b: m.b, l: m.l, d: m.d, w: m.w === 1, p: m.p, v, segs };
          seen.set(m.a, item);
          out.push(item);
        }
      }
    }
    /* 他の箇所に含まれる箇所は落とす（同じ範囲どうしは先に出たほうを残す。表記が同じものは上で除いている） */
    return out.filter((x, i) => !out.some((y, j) => j !== i && contains(y.segs, x.segs) && (!contains(x.segs, y.segs) || j < i)))
      .map(({ segs, ...rest }) => rest);
  }

  /* 相互参照：章 ch・節 v の参照先 [{ ref, votes }]（データの順＝投票の多い順） */
  function xrefsForVerse(data, ch, v) {
    const arr = data && data.v ? data.v[`${ch}:${v}`] : null;
    return Array.isArray(arr) ? arr.map(([ref, votes]) => ({ ref, votes })) : [];
  }
  /* 並行箇所の注釈に出ている箇所と重なる相互参照に dup を付ける（列からは重ねて出さず、印にする） */
  function markDupes(xrefs, parallels) {
    const ps = (parallels || []).map((p) => ({ book: p.b, segs: (p.p || []).map(([c, x]) => ({ c, a: x, z: x })) }));
    return (xrefs || []).map((x) => {
      const s = parseSegs(x.ref);
      return Object.assign({}, x, { dup: !!s && ps.some((p) => overlaps(s, p)) });
    });
  }

  /* 語の対応の数字 → 'full'｜'part'｜'none' */
  function alignClass(ch) {
    const n = Number(ch);
    if (n === 2 || n === 5) return 'full';
    if (n === 1 || n === 4) return 'part';
    return 'none';
  }

  /* 表示用の箇所名：書名（books：{ key → 名前 }）＋章節。範囲の「-」は「–」に */
  function displayLabel(label, names) {
    const m = /^([1-3]?[A-Z]{2,3}) (.+)$/.exec(String(label || ''));
    if (!m) return String(label || '');
    const nm = names && names[m[1]] ? names[m[1]] : m[1];
    return `${nm} ${m[2].replace(/-/g, '–')}`;
  }
  /* 本文の冒頭（訳文の始めの n 文字。空白をつめる。切ったときは「…」） */
  function snippet(text, n) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    const k = n || 40;
    return t.length > k ? t.slice(0, k) + '…' : t;
  }

  /* #888：関連箇所のカードの本文。n 文字までなら節の終わりまで出す。超えるときは、後ろ半分にある句読点の所で切る（無ければ n 文字）。
     「…」と理由の添え書きは表示側が付ける（cut） */
  function excerpt(text, n) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= n) return { text: t, cut: false };
    const head = t.slice(0, n);
    const at = Math.max(head.lastIndexOf('。'), head.lastIndexOf('、'), head.lastIndexOf('」'));
    return { text: at >= n / 2 ? head.slice(0, at + 1) : head, cut: true };
  }

  const api = { XREF_DEFAULT, PAR_NOTICE, XREF_NOTICE, parseSegs, placeOf, overlaps, contains, parallelsForRange, xrefsForVerse, markDupes, alignClass, displayLabel, snippet, excerpt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompareLinks = api;
})(typeof window !== 'undefined' ? window : globalThis);
