/*
 * pastel-collection.js — PasteL で貼った文と出会った引用のまとめ方（キュー #831）。window.PastelCollection を公開する。DOM と通信は持たない。
 *
 * 行（row）は表 pastel_pastes の1行：{ id, book, chapter, verse, verse_end, body か head, quotes: [{ id, status, grade }], created_at }。
 * 箇所（p）は画面の形：{ book, ch, from, to }（章全体は to が Infinity）。
 * 引用の書誌・訳文は保存せず、索引（index.json）と訳文のファイルから抜粋IDで引く。
 */
(function (root) {
  'use strict';
  const SOURCE_URL = { GLAUx: 'https://github.com/alekkeersmaekers/glaux', First1KGreek: 'https://github.com/OpenGreekAndLatin/First1KGreek' };
  const LICENCE_URL = { 'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/' };

  /* ───────── 引用の書き方（画面・コピー・FishGate の記録・書き出しで同じ） ───────── */
  const section = (e) => (e.section_start ? e.section_start + (e.section_end && e.section_end !== e.section_start ? '–' + e.section_end : '') : '');
  const who = (e) => `${e.author_ja}『${e.work_ja}』${section(e) ? ' ' + section(e) : ''}`;
  /* 下訳の状態を先頭と末尾の両方に残す（一部だけ切り取って使われにくいように） */
  function copyText(e, ja) {
    return [
      `【${e.statusLabel}】${e.grade === 'B' ? `（${e.gradeLabel}）` : ''}`,
      ja,
      `— ${who(e)}（時代の目安：${e.era}）`,
      `出典：${e.source} ${SOURCE_URL[e.source] || ''}（${e.licence} ${LICENCE_URL[e.licence] || ''}）／日本語は機械による${e.statusLabel}`,
    ].join('\n');
  }

  /* ───────── 箇所 ───────── */
  const toPlace = (row) => (row.verse == null ? { book: row.book, ch: +row.chapter, from: 1, to: Infinity }
    : { book: row.book, ch: +row.chapter, from: +row.verse, to: +(row.verse_end || row.verse) });
  const toRow = (p) => (p.to === Infinity ? { book: p.book, chapter: p.ch, verse: null, verse_end: null }
    : { book: p.book, chapter: p.ch, verse: p.from, verse_end: p.to > p.from ? p.to : null });
  function placeText(row, name) {
    return row.verse == null ? `${name} ${row.chapter}章` : `${name} ${row.chapter}:${row.verse}${row.verse_end ? '–' + row.verse_end : ''}`;
  }

  /* 貼った文の表示から、末尾の箇所の行と©の行を除く（#873。保存する本文は変えない）。全部が除かれる時は元のまま。isRef(行)＝箇所だけの行か */
  const CREDIT = /[©Ⓒ]|\(c\)\s*\d{4}|copyright/i;
  function trimTail(text, isRef) {
    const lines = String(text).split(/\r?\n/);
    let n = lines.length;
    while (n && (!lines[n - 1].trim() || CREDIT.test(lines[n - 1]) || isRef(lines[n - 1].trim()))) n--;
    return n ? lines.slice(0, n).join('\n') : String(text);
  }

  /* ───────── 引用 ───────── */
  const quoteRefs = (r) => r.fathers.concat(r.background).map((e) => ({ id: e.id, status: e.status, grade: e.grade }));
  /* 保存した引用を、そのとき見えていた形（教父／背景、直接引用→言及、時代順）に戻す。索引から無くなった抜粋は入らない */
  function restore(Index, index, row) {
    const p = toPlace(row), ids = new Set((row.quotes || []).map((q) => q.id));
    const all = Index.find(index, p.book, p.ch, p.to === Infinity ? null : p.from, p.to === Infinity ? null : p.to).filter((e) => ids.has(e.id));
    const lane = (n) => Index.pick(Index.foldSections(all.filter((e) => e.lane === n)), all.length);
    return { fathers: lane('fathers'), background: lane('josephus') };
  }
  const authorsOf = (Index, index, rows) => new Set(rows.flatMap((r) => (r.quotes || []).map((q) => Index.entry(index, q.id)).filter(Boolean).map((e) => e.author_en)));

  /* ───────── 証人の声（キュー #852） ─────────
     表示した引用（r＝{ fathers, background }）の著者を、時代順に1人1件ずつ。ヨセフスは最後に分ける。1件は、その著者の中で先に表示しているもの（直接引用 → 言及）。
     先頭＝教父のうち最も古い時代の著者（既定の選択） */
  function witnesses(r) {
    const one = (list) => [...new Map(list.slice().reverse().map((e) => [e.author_en, e])).values()].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
    return one(r.fathers).concat(one(r.background));
  }
  /* 一行：訳文の中の1文をそのまま取り出す（言葉は足さない）。索引は当たりの位置を持たないので、貼った文と漢字まじりの2字の重なりが一番多い文を当たりとする。
     3つ以上重ならなければ、最初の文。ただし「〔……〕道を。」のような切れ端（10字未満か、欠けの印入り）は飛ばす。60字を超えたら読点で切って「……」を付ける。body＝訳文の部分文字列 */
  const LINE = 60, HIT = 3;
  const pairs = (s) => { const m = new Set(), t = s || ''; for (let i = 0; i + 1 < t.length; i++) { const x = t.slice(i, i + 2); if (/^[\p{L}ー々]{2}$/u.test(x) && !/^[ぁ-ん]{2}$/.test(x)) m.add(x); } return m; };
  function lineOf(ja, pasted) {
    const all = (ja.match(/[^。！？\n]*[。！？]+[」』〕）”]*|[^。！？\n]+/g) || [ja]).map((s) => s.trim()).filter(Boolean), want = pairs(pasted);
    let best = null, top = 0;
    for (const s of all) {
      const have = [...pairs(s)], n = have.filter((x) => want.has(x)).length, score = n / Math.sqrt(have.length || 1);
      if (n >= HIT && score > top) { best = s; top = score; }
    }
    const s = best || all.find((x) => x.length >= 10 && !x.includes('〔……')) || all[0] || '';
    if (s.length <= LINE) return { text: s, body: s, cut: false };
    const at = s.lastIndexOf('、', LINE), body = s.slice(0, at > 0 ? at : LINE);
    return { text: body + '……', body, cut: true };
  }
  /* 初めての出会い：その著者の引用が入った、一番古い行と、そのときの声の1件。索引から無くなっていれば null */
  function firstMeeting(Index, index, rows, key) {
    let hit = null;
    for (const row of rows) if ((!hit || row.created_at <= hit.created_at) && (row.quotes || []).some((q) => (Index.entry(index, q.id) || {}).author_en === key)) hit = row;
    if (!hit) return null;
    const e = witnesses(restore(Index, index, hit)).find((x) => x.author_en === key) || hit.quotes.map((q) => Index.entry(index, q.id)).find((x) => x && x.author_en === key);
    return { row: hit, e };
  }

  /* ───────── ヒートマップ：章ごとに、貼った回数を4段にする（0＝まだ） ───────── */
  const level = (n) => (n >= 5 ? 4 : n >= 3 ? 3 : n);
  function heat(rows, books) {
    const n = {};
    for (const r of rows) n[`${r.book}.${r.chapter}`] = (n[`${r.book}.${r.chapter}`] || 0) + 1;
    return books.map((b) => ({ key: b.key, name: b.name, levels: Array.from({ length: b.chapters }, (_, i) => level(n[`${b.key}.${i + 1}`] || 0)) }));
  }

  /* ───────── 文書の棚：著者 → 文書 → 出会った引用（貼った行つき。行は渡された順＝新しい順） ───────── */
  function shelves(Index, index, rows, lane) {
    const authors = new Map();
    for (const [doc, d] of Object.entries(index.docs)) {
      const order = index.tiers.findIndex((t) => t.id === d.tier);
      if (index.tiers[order].lane !== lane) continue;
      if (!authors.has(d.author_en)) authors.set(d.author_en, { key: d.author_en, name: d.author_ja, era: index.tiers[order].era, order, works: [] });
      authors.get(d.author_en).works.push({ doc, name: d.work_ja, quotes: new Map() });
    }
    for (const row of rows) for (const q of row.quotes || []) {
      const e = Index.entry(index, q.id);
      if (!e || e.lane !== lane) continue;
      const w = authors.get(e.author_en).works.find((x) => x.doc === e.doc);
      if (!w.quotes.has(e.id)) w.quotes.set(e.id, { ...e, rows: [] });
      w.quotes.get(e.id).rows.push(row);
    }
    return [...authors.values()].map((a) => ({ ...a, works: a.works.map((w) => ({ ...w, quotes: [...w.quotes.values()].sort((x, y) => (x.id < y.id ? -1 : 1)) })).filter((w) => w.quotes.length) }))
      .sort((a, b) => a.order - b.order);
  }

  /* ───────── 段階（キュー #851）：著者ごとに、出会った抜粋（重複なし）÷ 索引にある抜粋の総数 ─────────
     0＝まだ、1＝出会い（1件以上）、2＝10%以上、3＝40%以上、4＝80%以上、5＝全部。満たす一番上の段階。索引に無い ID は数えない */
  const STEPS = [10, 40, 80, 100];
  const need = (total, stage) => (stage <= 1 ? 1 : Math.ceil(total * STEPS[stage - 2] / 100));   /* その段階に入る件数 */
  const stageOf = (got, total) => (got > 0 && total > 0 ? 1 + STEPS.filter((s) => got * 100 >= total * s).length : 0);
  function progress(index, rows) {
    const authorOf = (id) => index.docs[index.excerpts[id][0]];
    const met = new Set(rows.flatMap((r) => (r.quotes || []).map((q) => q.id)).filter((id) => Object.hasOwn(index.excerpts, id)));
    const m = new Map();
    for (const id of Object.keys(index.excerpts)) {
      const d = authorOf(id);
      if (!m.has(d.author_en)) m.set(d.author_en, { key: d.author_en, name: d.author_ja, got: 0, total: 0, docs: new Map() });
      const a = m.get(d.author_en);
      const doc = index.excerpts[id][0], w = a.docs.get(doc) || { got: 0, total: 0 };
      a.docs.set(doc, w);
      a.total++; w.total++;
      if (met.has(id)) { a.got++; w.got++; }
    }
    for (const a of m.values()) { a.ratio = a.got / a.total; a.stage = stageOf(a.got, a.total); }
    return m;
  }
  /* 次の段階が近いか（影を重ねる）：残りが、今の段階の区間の最後の1割か、3件以内の、どちらか大きい方に入ったとき */
  function near(got, total) {
    const s = stageOf(got, total);
    if (s < 1 || s > 4) return false;
    return need(total, s + 1) - got <= Math.max(3, (need(total, s + 1) - need(total, s)) / 10);
  }
  /* 次に埋まる1冊を示す文書：まだ満ちていない文書のうち、残りが一番少ないもの（同じなら索引の順） */
  const nextDoc = (a) => (near(a.got, a.total) ? [...a.docs].filter(([, w]) => w.got < w.total).sort((x, y) => (x[1].total - x[1].got) - (y[1].total - y[1].got))[0][0] : null);
  /* before → after で段階が上がった著者のうち、最も進んだ1人（段階 → 割合 → ID 順）。初めて出会った著者は「初めての出会い」で知らせるので入れない */
  function grown(index, before, after) {
    const was = progress(index, before);
    return [...progress(index, after).values()].filter((a) => was.get(a.key).stage > 0 && a.stage > was.get(a.key).stage)
      .sort((a, b) => b.stage - a.stage || b.ratio - a.ratio || (a.key < b.key ? -1 : 1))[0] || null;
  }
  /* 代表の引用：その著者の抜粋のうち、直接引用（A）の当たりの節が最も多いもの。同点は ID 順。直接引用が1つも無い著者は、言及（B）で同じように選ぶ */
  function representative(Index, index, key) {
    const n = {};
    for (const chapters of Object.values(index.verses)) for (const verses of Object.values(chapters)) for (const hits of Object.values(verses)) {
      for (const [id, grade] of hits) { n[id] = n[id] || { A: 0, B: 0 }; n[id][grade]++; }
    }
    const ids = Object.keys(n).filter((id) => index.docs[index.excerpts[id][0]].author_en === key);
    const grade = ids.some((id) => n[id].A) ? 'A' : 'B';
    const id = ids.sort((a, b) => n[b][grade] - n[a][grade] || (a < b ? -1 : 1))[0];
    return id ? { ...Index.entry(index, id), grade, gradeLabel: index.grades[grade] } : null;
  }

  /* ───────── 書き出し：引用に書誌・翻訳状態・訳文を足す。読めなかったものは id と状態のまま残す（落とさない） ───────── */
  async function expand(Index, rows, load) {
    const index = await load('index').catch(() => null);
    const files = index ? [...new Set(rows.flatMap((r) => (r.quotes || []).map((q) => (Index.entry(index, q.id) || {}).file)).filter(Boolean))] : [];
    const ja = Object.assign({}, ...(await Promise.all(files.map((f) => load(f).then((x) => x.ja, () => ({}))))));
    return rows.map((r) => ({ ...r, quotes: (r.quotes || []).map((q) => {
      const e = index && Index.entry(index, q.id);
      if (!e) return { ...q };
      return { ...q, status_label: index.status[q.status] || q.status, grade_label: index.grades[q.grade], author: e.author_ja, work: e.work_ja, section: section(e), era: e.era, source: e.source, licence: e.licence, ja: ja[q.id] || null };
    }) }));
  }

  const api = { SOURCE_URL, section, who, copyText, toPlace, toRow, placeText, trimTail, quoteRefs, restore, authorsOf, witnesses, lineOf, firstMeeting, level, heat, shelves, stageOf, near, nextDoc, progress, grown, representative, expand };
  root.PastelCollection = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
