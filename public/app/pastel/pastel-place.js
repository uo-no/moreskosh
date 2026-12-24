/*
 * pastel-place.js — 貼った文から箇所を特定する（キュー #830）。window.PastelPlace を公開する。DOM と通信は持たない。
 *
 * 照合データ：/assets/data/pastel-text/ja1955.json（口語訳の全文。scripts/pastel/build-text.cjs が translations/JA1955 から作る）。
 *   { 書: [ [1節, 2節, …], … ] }（句読点とかっこは除いてある）。節の無い番号は空文字。照合は端末の中だけで行い、貼った文は送らない。
 *
 * 1. 参照（書名・章・節）：refs() が文中の表記を拾う。書名の読み方は app/prep/place-input.js。
 *    行の見出し・文末の出典のように、本文から切り離されて書かれたものだけを own とする（文の途中や「参照」の付くものは own にしない）。
 * 2. 本文の照合：match()。訳が違っても残る字の並び（2字の連なりと漢字1字）を、珍しいものほど重く数え、
 *    続いた節の範囲ごとに「重なり×2 ÷（貼った文＋その範囲）」を点にする。1が完全一致。
 * 3. 確信の基準（SURE、sure()）。どれかを満たし、手がかりの量（mass）が足りるときだけ箇所を決める。測った値は docs/development/pastel-page.md：
 *      a. 点が strong 以上で、2位（重ならない別の範囲）の点が1位の ratio 倍以下
 *      b. 点が strong 以上で、1位の手がかりの半分以上が2位には無く、2位だけの手がかりはその other 倍以下（一部だけ似た箇所と競うとき）
 *      c. 点が weak 以上で、2位の点が1位の半分以下（文体の遠い訳）
 *    章をまたぐ範囲は決めない（引用の画面が1つの章の中で引くため）。
 */
(function (root) {
  'use strict';
  const SURE = { mass: 50, strong: 0.3, ratio: 0.7, other: 0.4, weak: 0.15, weakRatio: 0.5 };

  const STARTS = 1500;
  const nfkc = (s) => String(s || '').normalize('NFKC');
  const strip = (s) => nfkc(s).replace(/[^\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u9fff々]/g, '');
  /* 手がかり：2字の連なりと漢字1字（数にして持つ） */
  function count(t, only) {
    const m = new Map();
    const add = (g) => { if (!only || only.has(g)) m.set(g, (m.get(g) || 0) + 1); };
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (i + 1 < t.length) add((c << 16) | t.charCodeAt(i + 1));
      if (c >= 0x3400 && c <= 0x9fff) add(c);
    }
    return m;
  }

  /* ── 本文の照合 ── */

  /* 貼った文 → 点の高い範囲の一覧（互いに重ならないもの） */
  function match(text, bible, limit) {
    const q = strip(text), want = count(q);
    if (!want.size) return { list: [] };
    const df = new Map(), rows = new Map();
    let verses = 0;
    for (const book of Object.keys(bible)) {
      const row = [];
      bible[book].forEach((ch, c) => ch.forEach((raw, i) => {
        if (!raw) return;
        const m = count(raw, want);
        for (const g of m.keys()) df.set(g, (df.get(g) || 0) + 1);
        row.push({ ch: c + 1, v: i + 1, t: raw, m });
        verses++;
      }));
      rows.set(book, row);
    }
    const w = new Map();
    let total = 0;
    for (const [g, n] of want) { const x = Math.log(verses / ((df.get(g) || 0) + 1)); w.set(g, x); total += x * n; }
    const per = total / q.length;                       /* 1字あたりの重み。範囲の側の大きさは字数から見積もる */
    /* a から z まで1節ずつ伸ばしながら点を出す。f が false を返すと止まる */
    function grow(row, a, z, f) {
      const have = new Map();
      let hit = 0, len = 0;
      for (let k = a; k <= z; k++) {
        len += row[k].t.length;
        for (const [g, n] of row[k].m) {
          const h = have.get(g) || 0, cap = want.get(g);
          if (h < cap) hit += w.get(g) * (Math.min(cap, h + n) - h);
          have.set(g, h + n);
        }
        if (f(k, 2 * hit / (total + per * len), hit, len) === false) return;
      }
    }
    function range(book, a, z) {
      const row = rows.get(book);
      let r = null;
      grow(row, a, z, (k, score, mass) => { if (k === z) r = { book, a, z, ch: row[a].ch, from: row[a].v, ch2: row[z].ch, to: row[z].v, score, mass }; });
      return r;
    }
    /* 2つの範囲のうち、片方にしか無い手がかりの重み → [x だけ, y だけ] */
    function only(x, y) {
      const have = (f) => { const m = new Map(); for (let k = f.a; k <= f.z; k++) for (const [g, n] of rows.get(f.book)[k].m) m.set(g, Math.min(want.get(g), (m.get(g) || 0) + n)); return m; };
      const p = have(x), r = have(y);
      let a = 0, b = 0;
      for (const [g, v] of w) { const d = (p.get(g) || 0) - (r.get(g) || 0); if (d > 0) a += d * v; else b -= d * v; }
      return [a, b];
    }
    const maxLen = q.length * 1.8 + 60, starts = [], found = [];
    /* 先に、節ごとの重なりの足し算（実際の点より必ず大きい）で始まりの節を絞る */
    for (const [book, row] of rows) {
      for (const x of row) { x.u = 0; for (const [g, n] of x.m) x.u += w.get(g) * Math.min(n, want.get(g)); }
      for (let a = 0; a < row.length; a++) {
        if (!row[a].u) continue;
        let u = 0, len = 0, top = 0;
        for (let z = a; z < row.length; z++) {
          len += row[z].t.length;
          if (z > a && len > maxLen) break;
          u += row[z].u;
          top = Math.max(top, 2 * Math.min(u, total) / (total + per * len));
        }
        starts.push({ book, row, a, top });
      }
    }
    starts.sort((x, y) => y.top - x.top);
    for (const { book, row, a } of starts.slice(0, STARTS)) {
      let best = null;
      grow(row, a, row.length - 1, (z, score, _mass, len) => {
        if (z > a && len > maxLen) return false;
        if (!best || score > best.score) best = { book, a, z, score };
        return true;
      });
      found.push(best);
    }
    found.sort((x, y) => y.score - x.score);
    const list = [];
    for (const f of found) {
      if (list.length >= (limit || 2)) break;
      if (!list.some((k) => k.book === f.book && k.a <= f.z && f.a <= k.z)) list.push(f);
    }
    /* 範囲の両端を決め直す。よく重なる節が貼った文のどこにあるかを見て、その前（後ろ）に残る字数の分だけ節を足し引きする */
    function ends(f) {
      const row = rows.get(f.book);
      let len = 0;
      for (let k = f.a; k <= f.z; k++) len += row[k].t.length;
      let rate = q.length / len;
      const spot = [];
      for (let k = f.a; k <= f.z; k++) {
        const n = Math.max(4, Math.min(q.length, Math.round(row[k].t.length * rate))), step = Math.max(1, Math.round(n / 8));
        let best = null;
        for (let at = 0; ; at = Math.min(at + step, q.length - n)) {
          let hit = 0;
          for (const [g, c] of count(q.slice(at, at + n))) hit += w.get(g) * Math.min(c, row[k].m.get(g) || 0);
          const s = 2 * hit / (per * (n + row[k].t.length));
          if (!best || s > best.s) best = { k, at, end: at + n, s };
          if (at >= q.length - n) break;
        }
        if (best.s >= 0.15) spot.push(best);
      }
      if (!spot.length) return f;
      const pickOf = (l) => l.reduce((x, y) => (y.s > x.s * 1.3 ? y : x));
      const head = pickOf(spot.slice(0, 3)), tail = pickOf(spot.slice(-3).reverse());
      if (tail.k > head.k && tail.at > head.at) {
        let between = 0;
        for (let k = head.k; k < tail.k; k++) between += row[k].t.length;
        rate = Math.min(1.8, Math.max(0.5, (tail.at - head.at) / between));
      }
      let a = head.k, z = tail.k;
      /* 残りの字数がその節の半分を超え、残りの文にその節の手がかりがある（または、残りがほぼ1節分ある） */
      const near = (rest, x, part) => {
        const n = rate * x.t.length;
        if (rest <= 0.5 * n) return false;
        if (rest >= 0.9 * n) return true;
        let hit = 0;
        for (const [g, c] of count(part)) hit += w.get(g) * Math.min(c, x.m.get(g) || 0);
        return hit > 0.1 * per * x.t.length;
      };
      for (let rest = head.at; a > 0 && near(rest, row[a - 1], q.slice(0, Math.max(0, Math.round(rest)))); a--) rest -= rate * row[a - 1].t.length;
      for (let rest = q.length - tail.end; z < row.length - 1 && near(rest, row[z + 1], q.slice(q.length - Math.max(0, Math.round(rest)))); z++) rest -= rate * row[z + 1].t.length;
      if (z < a) return f;
      const r = range(f.book, a, z);
      return r.score >= f.score * 0.8 ? r : range(f.book, f.a, f.z);
    }
    return { rows, range, only, list: list.map((f) => { const r = ends(f); return r === f ? range(f.book, f.a, f.z) : r; }) };
  }

  /* 文中の節番号：1ずつ増える数の並びのうち最も長いもの（2つ以上）。先頭の番号より前に文があれば、1つ前の節から始まる */
  function marks(text) {
    const s = nfkc(text), nums = [...s.matchAll(/\d+/g)].map((m) => ({ n: +m[0], at: m.index }));
    let best = null;
    nums.forEach((x, i) => {
      let last = x.n;
      for (let k = i + 1; k < nums.length; k++) if (nums[k].n === last + 1) last++;
      if (last > x.n && (!best || last - x.n > best.last - best.n)) best = { n: x.n, last, at: x.at };
    });
    if (!best) return null;
    const head = s.slice(0, best.at).trim();
    return { from: strip(head).length >= 10 && /[。」』]$/.test(head) && best.n > 1 ? best.n - 1 : best.n, to: best.last };
  }

  /* 本文から特定する → { place, top, second } 。確信できなければ place は null */
  function byText(text, bible) {
    const m = match(text, bible, 8), no = marks(text);
    let list = m.list;
    if (no) {
      /* 節番号が合う範囲に寄せる。合わない候補は点を下げずに残す（節の数え方が違う訳があるため） */
      list = list.map((f) => {
        const row = m.rows.get(f.book);
        for (const ch of [f.ch, f.ch2]) {
          const a = row.findIndex((x) => x.ch === ch && x.v === no.from), z = row.findIndex((x) => x.ch === ch && x.v === no.to);
          if (a < 0 || z < a || a > f.z || z < f.a) continue;
          const r = m.range(f.book, a, z);
          if (r.score >= f.score * 0.8) return { ...r, numbered: true };
        }
        return f;
      }).sort((x, y) => y.score - x.score);
    }
    const top = list[0] || null;
    /* 並行記事は、節番号の合う候補が1つだけならそれに決まる */
    const rivals = top && top.numbered ? list.slice(1).filter((x) => x.numbered) : list.slice(1);
    const second = rivals[0] || null;
    const [mine, other] = top && second ? m.only(top, second) : [top ? top.mass : 0, 0];
    const v = { top, second, ratio: second ? second.score / top.score : 0, mine, other };
    return { place: sure(v) ? { book: top.book, ch: top.ch, from: top.from, to: top.to } : null, ...v };
  }
  function sure({ top, ratio, mine, other }) {
    if (!top || top.ch !== top.ch2 || top.mass < SURE.mass) return false;
    if (top.score >= SURE.strong) return ratio <= SURE.ratio || (mine >= top.mass / 2 && other <= mine * SURE.other);
    return top.score >= SURE.weak && ratio <= SURE.weakRatio;
  }

  /* ── 文中の参照 ── */

  const VERSION = /(?:新改訳|新共同訳|口語訳|文語訳|共同訳|協会訳|フランシスコ会訳|聖書)/;
  const NOTE = /参照|参考|引用|脚注|並行|比較|注\b|[*※†]|cf\./i;
  const REF = /(\d+)\s*(?::|章|篇|編)\s*(?:(\d+)\s*節?\s*(?:[-‐‑‒–—―−~〜～]\s*(?:\d+\s*(?::|章)\s*)?\d+\s*節?)?)?/g;
  /* parse(表記) → 箇所 | null（place-input.js）。返り値の own は、本文から切り離して書かれた参照 */
  function refs(text, parse) {
    const out = [];
    const lines = nfkc(text).split(/\n/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((line, no) => {
      for (const m of line.matchAll(REF)) {
        const before = line.slice(0, m.index);
        let p = null, start = m.index;
        for (let n = Math.min(24, before.length); n >= 1 && !p; n--) {
          const at = m.index - n, name = line.slice(at, m.index);
          if (/^[\s\d]*$|^\s|[。、「」『』（()）\[\]]/.test(name)) continue;
          if (/^[0-9A-Za-z]/.test(name) && at > 0 && /[0-9A-Za-z]/.test(line[at - 1])) continue;
          p = parse(name + m[0].trim());
          if (p) start = at;
        }
        if (!p) continue;
        const head = line.slice(0, start).trim(), tail = line.slice(m.index + m[0].length).trim();
        const bare = (s) => strip(s.replace(new RegExp(VERSION.source + '[^\\s)）]*', 'g'), ''));
        const headOk = !bare(head) || (/[。」』)(\[“”"—–-]$/.test(head) && no === lines.length - 1) || (!/[。、]/.test(head) && bare(head).length <= 12 && !bare(tail));
        const tailOk = !bare(tail) || (!head && no === 0 && (/^[「『“"。:)\]]/.test(tail) || /\s$/.test(line.slice(0, m.index + m[0].length))));
        out.push({ place: p, own: headOk && tailOk && !NOTE.test(head + tail) });
      }
    });
    return out;
  }
  const same = (a, b) => a.book === b.book && a.ch === b.ch && a.from === b.from && a.to === b.to && a.ch2 === b.ch2;

  /*
   * 貼った文 → { place, hint, by }。place が null なら箇所入力を出す（hint は入力欄に先に入れておく箇所。無ければ null）。
   *   本文から切り離した参照が1つ → それで決まり（章だけの参照は、本文でその章の節まで絞れれば絞る）
   *   参照が無い・割れる・文の途中にある → 本文で照合する。確信できなければ place は null
   * loadBible は照合データを読む関数（要るときだけ呼ぶ）
   */
  async function locate(text, parse, loadBible) {
    const all = refs(text, parse), own = [];
    for (const r of all) if (r.own && !own.some((x) => same(x, r.place))) own.push(r.place);
    const one = own.length === 1 && own[0].ch2 == null ? own[0] : null;
    if (one && (one.to !== Infinity || strip(text).length < 30)) return { place: one, hint: null, by: 'ref' };
    if (own.length === 1 && !one) return { place: null, hint: null, by: null };       /* 章をまたぐ参照は、この画面では引けない */
    const r = byText(text, await loadBible());
    if (one) return { place: r.place && r.place.book === one.book && r.place.ch === one.ch ? r.place : one, hint: null, by: 'ref' };
    if (r.place) return { place: r.place, hint: null, by: 'text', why: r };
    const hints = all.map((x) => x.place).filter((x, i, l) => x.ch2 == null && l.findIndex((y) => same(x, y)) === i);
    return { place: null, hint: hints.length === 1 ? hints[0] : null, by: null, why: r };
  }

  const api = { SURE, strip, match, marks, byText, refs, locate };
  root.PastelPlace = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
