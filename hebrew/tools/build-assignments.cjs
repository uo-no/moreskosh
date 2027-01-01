#!/usr/bin/env node
'use strict';
// 赤版・用例割り当ての下作り：目録 OT-100 の見出しの全用例（キュー #969）・OT-20-99 の見出しの全用例（キュー #971、--band 20-99）・OT-5-19 の見出しの全用例（キュー #972、--band 5-19）・OT-1-4 の見出しの全用例（キュー #973、--band 1-4）
//
//   node hebrew/tools/build-assignments.cjs --macula <macula-hebrew/WLC/lowfat> \
//        --stepbible <STEPBible-Data> [--band 20-99] [--check] [--lint]
//
// 入力：素材（MACULA lowfat XML・TAHOT の意味タグの記号）、目録の原稿 hebrew/catalog/source/senses-*.txt、
//       割り当て条件の原稿 hebrew/assignments/source/conditions.txt（書き方はその冒頭）
// 出力：hebrew/assignments/data/<書>.json（用例ごとの割り当て）、conditions.json（語義ごとの条件と件数）、
//       chapters.json（章ごとの完了率）、REPORT.json・REPORT.md
// 20〜99回の帯は原稿が source/conditions-20-99.txt、出力が assignments/20-99/。5〜19回の帯は source/conditions-5-19.txt と assignments/5-19/、1〜4回の帯は source/conditions-1-4.txt と assignments/1-4/（形は同じ）
//
// 割り当てはすべて下書き（status: draft）。条件で決まらない用例は未決定のまま残し、「残り」を根拠にした割り当てはしない。
// 日本語グロスは割り当てた語義のラベルから導くので、用例ごとのグロスは作らない。
const fs = require('fs');
const path = require('path');
const load = require('./lib-catalog.cjs');
const cand = require('./lib-candidates.cjs');
const { CODES, group, count, cmp } = load;

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula'), stepDir = opt('--stepbible');
const CHECK = args.includes('--check'), LINT = args.includes('--lint');
if (!maculaDir || !stepDir) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
const band = load.bandOf(args);
const BASE = path.join(__dirname, '..', 'assignments'), OUT = path.join(BASE, band.assignOut);
const L = load(maculaDir, stepDir, band);
const { all, tagOf, forbidden, isExcluded, target, units, order, draft, near, nfc, PLACE, matcher, placeHits } = L;
const errors = [...L.errors];
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

// ---- 条件の原稿 ----
const sets = new Map(), extra = new Map();
{
  let cur = null;
  fs.readFileSync(path.join(BASE, 'source', band.conditions), 'utf8').split('\n').forEach((l, i) => {
    const at = `${band.conditions}:${i + 1}`;
    if (!l.trim() || l.startsWith('//')) return;
    if (l[0] === '$') { const [n, ...v] = l.slice(1).split(/\s+/); sets.set(n, new Set(v.map(nfc))); return; }
    if (l[0] === '@') {
      const k = l.slice(1);
      if (!draft.has(k) || draft.get(k).undecided) errors.push(`${at} 目録に無い見出し: ${k}`);
      if (extra.has(k)) errors.push(`${at} 見出しが重複: ${k}`);
      extra.set(k, cur = { at, conds: [], drop: new Set() });
      return;
    }
    if (l[0] === '~') { l.slice(1).trim().split(/\s+/).forEach((g) => cur.drop.add(g)); return; }
    const m = /^(\d+)\|(.+)$/.exec(l);
    if (!m) { errors.push(`${at} 書き方が違う`); return; }
    for (const s of m[2].trim().split(/\s+/)) cur.conds.push({ at, j: +m[1] - 1, src: s });
  });
}

// ---- 条件の部品 ----
const lemmaTest = (x, at) => {
  if (x[0] === '@') { const s = sets.get(x.slice(1)); if (!s) { errors.push(`${at} 語の組が無い: ${x}`); return () => false; } return (w) => s.has(nfc(w.lemma)); }
  if (x === 'sfx') return (w) => w.morph.startsWith('Sp');
  if (/^sfx[123]$/.test(x)) return (w) => w.morph.startsWith('Sp' + x[3]);
  if (x === 'np') return (w) => w.morph === 'Np';
  if (x === 'inf') return (w) => /^V.c/.test(w.morph);
  const n = nfc(x); return (w) => nfc(w.lemma) === n;
};
const index = new Map(all.map((w, i) => [w.id, i]));
// 後ろの語。すぐ次の語が目的語のしるし אֵת だけなら、その先の語も見る
const OBJ = nfc('אֵת');
const after = (w) => {
  const a = near(w, 1), nx = a.filter((x) => x.wid !== w.wid);
  return nx.length === 1 && nfc(nx[0].lemma) === OBJ ? [...a, ...near(nx[0], 1)] : a;
};
// 同じ節の後ろ5語以内に、f に当たる語がある
const ahead = (w, f) => {
  const seen = new Set();
  for (let i = index.get(w.id) + 1; all[i] && all[i].book === w.book && all[i].verse === w.verse; i++) {
    if (all[i].wid !== w.wid) seen.add(all[i].wid);
    if (seen.size > 5) return false;
    if (all[i].wid !== w.wid && f(all[i])) return true;
  }
  return false;
};
// 後ろ3語以内に「בְּ＋心」がある（「心の中で言う」）
const inHeart = (w) => {
  const seen = new Set();
  for (let i = index.get(w.id) + 1; all[i] && all[i].book === w.book && all[i].verse === w.verse; i++) {
    if (all[i].wid !== w.wid) seen.add(all[i].wid);
    if (seen.size > 3) return false;
    if (['לֵב', 'לֵבָב'].some((x) => nfc(x) === nfc(all[i].lemma)) && all[i - 1].wid === all[i].wid && nfc(all[i - 1].lemma) === nfc('בְּ')) return true;
  }
  return false;
};
// 同じ節の前8語以内に、f に当たる語がある
const BACK = 8;
const before = (w, f) => {
  const seen = new Set();
  for (let i = index.get(w.id) - 1; all[i] && all[i].book === w.book && all[i].verse === w.verse; i--) {
    if (all[i].wid !== w.wid) seen.add(all[i].wid);
    if (seen.size > BACK) return false;
    if (all[i].wid !== w.wid && f(all[i])) return true;
  }
  return false;
};
// 構文の部品（#974）。代名詞は指す相手までたどる
const byId = new Map(all.map((w) => [w.id, w]));
const whom = (id, d = 0) => { const w = byId.get(id); if (!w) return []; return w.ref && d < 5 ? [w, ...w.ref.flatMap((r) => whom(r, d + 1))] : [w]; };
const ownSfx = (w) => near(w, 1).filter((y) => y.wid === w.wid && y.morph.startsWith('Sp'));
const SYN = {
  v: (w) => (w.gv ? [byId.get(w.gv)] : []), // かかる動詞
  h: (w) => (w.hn ? [byId.get(w.hn)] : []), // 前置詞句の中心の名詞（代名詞ならその代名詞）
  hr: (w) => (w.hn ? whom(w.hn) : []), // 同じく、代名詞なら指す相手も
  host: (w) => (w.host ? [byId.get(w.host)] : []), // 前置詞句がかかる名詞
  of: (w) => [...(w.gen ? whom(w.gen) : []), ...ownSfx(w).flatMap((y) => whom(y.id))], // 後ろからかかる名詞か接尾辞（その指す相手）
  s: (w) => (w.sb || []).flatMap((i) => whom(i)), // 動詞の主語
  o: (w) => (w.ob || []).flatMap((i) => whom(i)), // 動詞の目的語
  vs: (w) => (w.gv ? SYN.s(byId.get(w.gv)) : []), // かかる動詞の主語
  vo: (w) => (w.gv ? SYN.o(byId.get(w.gv)) : []), // かかる動詞の目的語
};
function atom(x, at) {
  if (x[0] === '!') { const f = atom(x.slice(1), at); return (w) => !f(w); }
  if (x[0] === '-') { const m = PLACE.exec('=' + x.slice(1)); if (!m) { errors.push(`${at} 箇所の書き方が違う: ${x}`); return () => false; } return (w) => !(w.book === m[1] && w.verse === m[2]); }
  if (x === '@inheart') return inHeart;
  if (/^<<./.test(x)) { const f = lemmaTest(x.slice(2), at); return (w) => before(w, f); }
  if (/^>>./.test(x)) { const f = lemmaTest(x.slice(2), at); return (w) => ahead(w, f); }
  if (/^>e:./.test(x)) { const f = matcher(x.slice(3)); return (w) => after(w).some(f); }
  if (/^sfx[123]?$/.test(x)) { const f = lemmaTest(x, at); return (w) => ownSfx(w).some(f); }
  if (x === 'o0') return (w) => !(w.ob || []).length;
  // 次の形態素（同じ語の残りか次の語の先頭）の品詞（#985）。>noun＝名詞（固有名詞を除く）か数詞／>part＝分詞／>vfin＝次の語までに定動詞がある
  if (x === '>noun') return (w) => { const n = near(w, 1)[0]; return !!n && /^(?:N[^p]|Ac)/.test(n.morph); };
  if (x === '>part') return (w) => { const n = near(w, 1)[0]; return !!n && /^V.[rs]/.test(n.morph); };
  if (x === '>vfin') return (w) => near(w, 1).some((n) => /^V.[pqiwhjv]/.test(n.morph));
  if (/^[<>]./.test(x)) { const f = lemmaTest(x.slice(1), at), d = x[0] === '>' ? 1 : -1; return x === '>inf' ? (w) => { const n = near(w, 1)[0]; return !!n && f(n); } : (w) => (d > 0 ? after(w) : near(w, -1)).some(f); }
  if (x.startsWith('pre:')) { const f = lemmaTest(x.slice(4), at); return (w) => near(w, -1).some((y) => y.wid === w.wid && f(y)); }
  if (x.startsWith('in:')) { if (!CODES.includes(x.slice(3))) errors.push(`${at} 書コードが違う: ${x}`); return (w) => w.book === x.slice(3); }
  // 名詞・形容詞の形態コード：3文字目が性、4文字目が数。分詞は動詞の3文字目が r（能動）・s（受動）
  { const m = /^(v|h|hr|host|of|s|o|vs|vo):(.+)$/.exec(x); if (m) { const f = lemmaTest(m[2], at), g = SYN[m[1]]; return (w) => g(w).some((y) => y && f(y)); } }
  if (x.startsWith('vstem:')) { const r = x.slice(6).split(','); return (w) => !!w.gv && r.includes(byId.get(w.gv).stem); }
  if (x.startsWith('ven:')) { const f = matcher(x.slice(4)); return (w) => !!w.gv && f(byId.get(w.gv)); }
  if (x.startsWith('role:')) { const r = x.slice(5); return (w) => w.cr === r; }
  if (x === 'dir') return (w) => !!w.dir;
  if (x === 'nv') return (w) => !!w.nv;
  if (x === 'hc') return (w) => !!w.hc;
  if (x === 'sg') return (w) => /^[NA]..s/.test(w.morph);
  if (x === 'pl') return (w) => /^[NA]..p/.test(w.morph);
  if (x === 'fem') return (w) => /^[NA].f/.test(w.morph);
  if (x === 'ptc') return (w) => /^V.[rs]/.test(w.morph);
  if (x === 'imp') return (w) => /^V.v/.test(w.morph);
  return matcher(x);
}
const compile = (c) => {
  c.only = c.src.length > 1 && c.src.endsWith('^');
  const parts = (c.only ? c.src.slice(0, -1) : c.src).split('+');
  const fs_ = parts.map((x) => atom(x, c.at));
  c.f = (w) => fs_.every((f) => f(w)); c.n = 0; c.kind = 'added';
  return c;
};

// ---- 割り当て ----
const WHY = {
  X: '条件の食い違い：英語グロスと TAHOT の意味タグなど、二つの条件が別の語義を指す',
  S: '条件が分けない：同じ条件（同じ英語グロス・同じ意味タグ）の用例が、ほかの語義の箇所としても挙がっている',
  N: '条件なし：どの語義の条件にも合わない',
  D: '読みが分かれる：目録の「要確認」の注にある箇所',
};
const entries = [], result = new Map();
const KINDS = fs.readFileSync(path.join(BASE, '..', 'signals', 'kinds.txt'), 'utf8');
const clues = cand.features({ SYN, near, nfc, kinds: cand.loadKinds(KINDS, nfc) });
order.forEach((k, i) => {
  const d = draft.get(k); if (!d || d.undecided) return;
  const a = units.get(k), [lang, lemma, strong, stem] = k.split('\t'), no = L.offset + i + 1, ex = extra.get(k);
  for (const w of a) w.tag = tagOf(w);
  const single = d.senses.length === 1, rest = d.senses.findIndex((s) => s.sel.includes('*'));
  const placed = new Map();
  d.senses.forEach((s, j) => s.sel.filter((x) => PLACE.test(x)).forEach((x) => placeHits(a, x, s.sel).forEach((w) => { if (!placed.has(w.id)) placed.set(w.id, j); })));
  const drop = ex ? ex.drop : new Set();
  const base = d.senses.flatMap((s, j) => s.sel.filter((x) => x !== '*' && !PLACE.test(x) && !drop.has(x)).map((x) => ({ at: d.senses[j].at, j, src: x, f: matcher(x), n: 0, kind: /^[<>]/.test(x) ? 'ctx' : 'base' })));
  for (const g of drop) if (!d.senses.some((s) => s.sel.includes(g))) errors.push(`${ex.at} 外す条件が目録に無い: ${g}`);
  const added = ex ? ex.conds.map(compile) : [];
  for (const c of added) if (!d.senses[c.j]) errors.push(`${c.at} 語義の番号が無い: ${c.j + 1}`);
  if (!single && rest >= 0 && !ex) errors.push(`${d.at} 「残り」の語義の条件が書かれていない: ${k}`);
  const own = added.filter((c) => c.j !== rest || rest < 0), fromRest = added.filter((c) => c.j === rest && rest >= 0);
  const doubtful = new Set(d.notes.flatMap((x) => x.match(/[0-9A-Z]{3}\d+:\d+/g) || []));
  // 挙げた箇所のうち、その語義に固有の文脈条件では説明できないもの：これと同じ条件・グロス・タグの用例は分けられない
  const ctxConds = [...base.filter((c) => c.kind === 'ctx'), ...own];
  const block = new Map();
  for (const w of a) if (placed.has(w.id)) {
    const j = placed.get(w.id);
    if (base.some((c) => c.j === j && c.f(w)) || ctxConds.some((c) => c.j === j && c.f(w))) continue;
    const s = w.en + '\t' + w.tag; if (!block.has(s)) block.set(s, []); block.get(s).push([w, j]);
  }
  const blocked = (w, c) => !c.only && (block.get(w.en + '\t' + w.tag) || []).some(([v, j]) => j !== c.j && c.f(v));
  const conds = [...own, ...base, ...fromRest];
  const tally = d.senses.map(() => ({ tokens: 0, places: 0 })), und = { X: 0, S: 0, N: 0, D: 0 }, open = new Map();
  for (const w of a) {
    let r = null;
    const pick = (cs) => {
      const hit = cs.filter((c) => c.f(w)); if (!hit.length) return false;
      if (new Set(hit.map((c) => c.j)).size > 1) r = { u: 'X' };
      else { const ok = hit.find((c) => !blocked(w, c)); r = ok ? { j: ok.j, c: ok } : { u: 'S' }; }
      return true;
    };
    if (placed.has(w.id)) r = { j: placed.get(w.id), c: 'place' };
    else if (doubtful.has(w.book + w.verse)) r = { u: 'D' };
    else if (single && rest === 0) r = { j: 0, c: 'only' };
    else if (!(pick(own) || pick(base.filter((c) => c.kind === 'ctx')) || pick(base.filter((c) => c.kind === 'base')) || pick(fromRest))) r = { u: 'N' };
    if (r.u) { und[r.u]++; const g = w.en || '（空）'; open.set(g, (open.get(g) || 0) + 1); }
    else { tally[r.j].tokens++; if (r.c === 'place') tally[r.j].places++; else if (r.c !== 'only') r.c.n++; }
    result.set(w.id, { no, ...r });
  }
  // 未決定の用例に候補を置く（#979。作り方は lib-candidates.cjs）
  const openToks = a.filter((w) => result.get(w.id).u), K = d.senses.length, everySense = d.senses.map((_, j) => j);
  if (openToks.length) {
    const narrow = openToks.some((w) => result.get(w.id).u === 'N') ? cand.narrower(a.filter((w) => !result.get(w.id).u).map((w) => ({ j: result.get(w.id).j, f: clues(w) })), K) : null;
    for (const w of openToks) {
      const r = result.get(w.id);
      let js = null, how = 'a';
      if (K === 1) { js = [0]; how = '1'; }
      else if (r.u === 'X' || r.u === 'S') {
        const hit = conds.filter((c) => c.f(w)), other = hit.flatMap((c) => (block.get(w.en + '\t' + w.tag) || []).filter(([v, j]) => j !== c.j && c.f(v)).map((x) => x[1]));
        js = [...new Set([...hit.map((c) => c.j), ...other])].sort((x, y) => x - y); how = 'c';
        if (js.length < 2) throw new Error('条件の候補が二つに満たない: ' + w.id);
      } else if (r.u === 'N') { js = narrow(clues(w)); if (js) how = 'e'; }
      r.cand = (js || everySense).map((j) => j + 1); r.how = how;
    }
  }
  for (const c of added) if (!a.some((w) => c.f(w))) errors.push(`${c.at} 条件に合う用例が無い: ${c.src}（${no} ${lemma}）`);
  // 語義ごとの記録
  const senses = d.senses.map((s, j) => {
    const cs = conds.filter((c) => c.j === j);
    cs.forEach((c, x) => { c.id = x + 1; });
    const places = s.sel.filter((x) => PLACE.test(x)).map((x) => x.slice(1));
    const o = { n: j + 1, status: 'draft', label: s.label, assigned: tally[j].tokens };
    if (j === rest) o.rest = single ? '見出しの語義が一つだけ' : cs.length ? '条件を書いた' : '条件化できない（未決定に残す）';
    if (places.length) { o.places = places; o.byPlace = tally[j].places; }
    if (cs.length) o.conditions = cs.map((c) => ({ id: c.id, if: c.src, tokens: c.n }));
    return o;
  });
  const e = { no, lang, lemma, strong: strong ? strong.split('|').map((s) => 'H' + s).join('|') : '' };
  if (stem) e.stem = stem;
  const u = sum(Object.values(und), (x) => x);
  Object.assign(e, { tokens: a.length, assigned: a.length - u, undecided: u });
  if (u) { e.undecidedBy = Object.fromEntries(Object.entries(und).filter((x) => x[1])); e.undecidedGlosses = Object.fromEntries([...open].sort((x, y) => y[1] - x[1] || cmp(x[0], y[0])).slice(0, 8)); }
  if (drop.size) e.dropped = [...drop];
  e.senses = senses; e.single = single; e.rest = rest;
  entries.push(e);
});
if (LINT) { console.log(errors.join('\n')); console.log(`指摘 ${errors.length}`); process.exit(errors.length ? 1 : 0); }
if (errors.length) { console.error(errors.slice(0, 50).join('\n')); console.error(`原稿の問題 ${errors.length} 件。--lint で全件`); process.exit(1); }

// ---- 書き出しの形 ----
const files = new Map(), rows = (a) => a.map((x) => JSON.stringify(x)).join(',\n');
const code = (r) => (r.u ? r.u : r.c === 'place' ? 'p' : r.c === 'only' ? 'o' : r.c.id);
const targetSet = new Set(target.map((w) => w.id));
const chapters = [];
let written = 0;
for (const [book, ws] of group(all, (w) => w.book)) {
  const out = [];
  for (const [ch, cs] of group(ws, (w) => w.verse.split(':')[0])) {
    const c = { book, chapter: ch, tokens: cs.length, assigned: 0, undecided: 0, entryUndecided: 0, excluded: 0, [band.othersKey]: 0 };
    const lines = [];
    for (const [v, vs] of group(cs, (w) => w.verse)) {
      const row = [];
      for (const w of vs) {
        const r = result.get(w.id);
        if (r) { row.push(r.u ? [w.id, r.no, null, r.u, r.cand, r.how] : [w.id, r.no, r.j + 1, code(r)]); c[r.u ? 'undecided' : 'assigned']++; written++; }
        else if (isExcluded(w)) c.excluded++;
        else if (targetSet.has(w.id)) c.entryUndecided++;
        else c[band.othersKey]++;
      }
      if (row.length) lines.push(`${JSON.stringify(v)}:${JSON.stringify(row)}`);
    }
    chapters.push(c); out.push(lines.join(',\n'));
  }
  files.set(`data/${book}.json`, `{"status":"draft","book":"${book}","columns":["tokenId","entry","sense","by","candidates","candidatesBy"],\n"verses":{\n${out.filter(Boolean).join(',\n')}\n}}\n`);
}
const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0);
for (const c of chapters) c.assignedPct = pct(c.assigned, c.assigned + c.undecided);
files.set('chapters.json', `{"status":"draft","note":"assigned＝割り当て済み（下書き）、undecided＝用例が未決定、entryUndecided＝見出しごと未決定（目録）、excluded＝対象外の区分、${band.othersKey}＝${band.others}の lemma。assignedPct＝割り当て済み÷（割り当て済み＋未決定）","chapters":[\n${rows(chapters)}\n]}\n`);

// ---- 全数照合と件数報告 ----
const total = sum(entries, (e) => e.tokens), assigned = sum(entries, (e) => e.assigned), undecidedN = sum(entries, (e) => e.undecided);
const senses = entries.flatMap((e) => e.senses.map((s, j) => ({ e, s, j, isRest: j === e.rest })));
const restMulti = senses.filter((x) => x.isRest && !x.e.single);
const by = { X: 0, S: 0, N: 0, D: 0 }; for (const e of entries) for (const [k, n] of Object.entries(e.undecidedBy || {})) by[k] += n;
const R = {
  status: 'draft', scope: `目録 ${band.file} の見出しの全用例`,
  coverage: { entries: entries.length, senses: senses.length, tokens: total, assigned, undecided: undecidedN, missing: total - assigned - undecidedN, written, assignedPct: pct(assigned, total) },
  assignedBy: {
    condition: assigned - sum(senses, (x) => x.s.byPlace || 0) - sum(entries.filter((e) => e.single && e.rest === 0), (e) => e.assigned - (e.senses[0].byPlace || 0)),
    place: sum(senses, (x) => x.s.byPlace || 0),
    onlySense: sum(entries.filter((e) => e.single && e.rest === 0), (e) => e.assigned - (e.senses[0].byPlace || 0)), withoutCondition: 0,
  },
  undecidedBy: Object.fromEntries(Object.entries(by).map(([k, n]) => [k, { label: WHY[k], tokens: n }])),
  restSenses: {
    total: senses.filter((x) => x.isRest).length, onlySense: senses.filter((x) => x.isRest && x.e.single).length,
    conditioned: restMulti.filter((x) => x.s.conditions).length, leftUndecided: restMulti.filter((x) => !x.s.conditions).length,
  },
  sensesWithoutTokens: senses.filter((x) => !x.s.assigned).length,
  entriesFullyAssigned: entries.filter((e) => !e.undecided).length, entriesFullyUndecided: entries.filter((e) => !e.assigned).length,
  chapters: { total: chapters.length, min: Math.min(...chapters.map((c) => c.assignedPct)), max: Math.max(...chapters.map((c) => c.assignedPct)) },
};
// 未決定の用例の候補（#979）
{
  const open = [...result.values()].filter((r) => r.u), count = (f) => { const o = {}; for (const r of open) { const k = f(r); o[k] = (o[k] || 0) + 1; } return Object.fromEntries(Object.entries(o).sort((x, y) => (+x[0] - +y[0]) || cmp(x[0], y[0]))); };
  const senseCount = new Map(entries.map((e) => [e.no, e.senses.length]));
  for (const r of open) if (!r.cand || !r.cand.length || new Set(r.cand).size !== r.cand.length || r.cand.some((n) => n < 1 || n > senseCount.get(r.no))) throw new Error('候補の無い、または目録に無い候補のある未決定がある');
  R.candidates = { tokens: open.length, missing: undecidedN - open.length, by: Object.fromEntries(Object.entries(count((r) => r.how)).map(([k, n]) => [k, { label: cand.BY[k], tokens: n }])), size: count((r) => r.cand.length), reasonBy: count((r) => r.u + r.how) };
  if (R.candidates.missing) throw new Error('候補の件数が未決定と合わない');
}
const catalogTokens = JSON.parse(fs.readFileSync(path.join(L.dir, `${band.catalogReport}.json`), 'utf8')).catalog.entryTokens;
if (R.coverage.missing || written !== total || total !== catalogTokens || result.size !== total) throw new Error('全数照合に欠けがある');
if (sum(senses, (x) => x.s.assigned) !== assigned || sum(chapters, (c) => c.assigned) !== assigned || sum(chapters, (c) => c.undecided) !== undecidedN) throw new Error('件数の内訳が合わない');
if (sum(chapters, (c) => c.tokens - c.assigned - c.undecided - c.entryUndecided - c.excluded - c[band.othersKey])) throw new Error('章の内訳が合わない');
if (sum(senses, (x) => sum(x.s.conditions || [], (c) => c.tokens)) !== R.assignedBy.condition) throw new Error('条件ごとの件数が合わない');

files.set('conditions.json', `{"status":"draft","note":"語義ごとの割り当て条件と件数。if の書き方は source/conditions.txt の冒頭。英語は MACULA の英語グロスで、表示用ではない","sets":${JSON.stringify(Object.fromEntries([...sets].map(([k, v]) => [k, [...v]])))},"undecided":${JSON.stringify(WHY)},"candidatesBy":${JSON.stringify(cand.BY)},\n"entries":[\n${rows(entries.map(({ single, rest, ...e }) => e))}\n]}\n`);
files.set('REPORT.json', JSON.stringify(R, null, 2) + '\n');
const name = (e) => `${e.lemma}${e.lang === 'A' ? '（アラム語）' : ''} ${e.strong.replace('|', '／')}${e.stem ? ' ' + e.stem : ''}`;
const books = [...group(chapters, (c) => c.book)].map(([b, cs]) => { const f = (k) => sum(cs, (c) => c[k]); return { b, a: f('assigned'), u: f('undecided'), x: f('excluded'), l: f(band.othersKey), e: f('entryUndecided') }; });
const T = (h, r) => `| ${h.join(' | ')} |\n| ${h.map((_, i) => (i ? '---:' : '---')).join(' | ')} |\n${r.map((x) => `| ${x.join(' | ')} |`).join('\n')}`;
const c = R.coverage, q = R.restSenses;
files.set('REPORT.md', `# 用例割り当ての下作り：件数報告（キュー ${band.assignQueue}）

\`tools/build-assignments.cjs\` の生成物。**割り当てはすべて下書き（draft）で、確定したものは無い。** 条件で決まらない用例は未決定に残した。

## 全数照合

${T(['項目', '数'], [['見出し', c.entries], ['語義', c.senses], ['**対象の用例**', `**${c.tokens}**`], ['割り当て済み（下書き）', `${c.assigned}（${c.assignedPct}%）`], ['未決定', c.undecided], ['**どちらにも無い用例**', `**${c.missing}**`]])}

## 割り当ての根拠

${T(['根拠', '用例'], [['条件（英語グロス・TAHOT の意味タグ・隣の語・構文の関係など）', R.assignedBy.condition], ['挙げた箇所', R.assignedBy.place], ['見出しの語義が一つだけ（lemma・Strong・語幹の一致が条件）', R.assignedBy.onlySense], ['条件なし', R.assignedBy.withoutCondition]])}

## 未決定の理由

${T(['理由', '用例'], Object.values(R.undecidedBy).map((x) => [x.label, x.tokens]))}

## 未決定の候補

未決定の用例には、ありうる語義を候補として置いた（キュー #979）。**候補は決定ではない。**一つだけの候補も同じ。作り方は \`tools/lib-candidates.cjs\`。

${T(['候補の作り方', '用例'], Object.values(R.candidates.by).map((x) => [x.label, x.tokens]))}

${T(['候補の数', '用例'], Object.entries(R.candidates.size))}

## 目録で「残り」を根拠にしていた語義

全 ${q.total}。「残り」を根拠にした割り当ては残していない。語義ごとの判断は \`conditions.json\` の \`rest\` にある。

- 見出しの語義が一つだけ：${q.onlySense}
- 条件を書いた：${q.conditioned}（条件に合わない用例は未決定）
- 条件化できない（未決定に残す）：${q.leftUndecided}

${T(['番号', '見出し', '語義', '未決定'], restMulti.filter((x) => !x.s.conditions).map((x) => [x.e.no, name(x.e), x.s.label, x.e.undecided]))}

## 未決定の多い見出し（上位40）

${T(['番号', '見出し', '用例', '未決定', '未決定の用例の英語グロス（上位）'], [...entries].sort((x, y) => y.undecided - x.undecided || x.no - y.no).slice(0, 40).map((e) => [e.no, name(e), e.tokens, e.undecided, Object.entries(e.undecidedGlosses || {}).slice(0, 4).map(([g, n]) => `${g} ${n}`).join('、').replace(/\|/g, '／')]))}

## 用例の付かなかった語義（${R.sensesWithoutTokens}）

${senses.filter((x) => !x.s.assigned).map((x) => `${x.e.no} ${name(x.e)}「${x.s.label}」`).join('、') || 'なし'}

## 書ごとの完了率

完了率＝割り当て済み÷（割り当て済み＋未決定）。章ごとの数は \`chapters.json\`（全${R.chapters.total}章、${R.chapters.min}%〜${R.chapters.max}%）。

${T(['書', '割り当て済み', '未決定', '完了率', '対象外の区分', band.others, '見出しが未決定'], books.map((b) => [b.b, b.a, b.u, pct(b.a, b.a + b.u) + '%', b.x, b.l, b.e]))}
`);

// ---- 残渣検査 ----
const ids = new Set(all.map((w) => w.id)), glossSet = new Set(all.map((w) => w.en));
for (const [n, s] of files) {
  if (n.endsWith('.json')) JSON.parse(s);
  if (s.includes('\uFFFD')) throw new Error('置換文字: ' + n);
  if (/<\/?[A-Za-z][^>]*>|&(?:amp|lt|gt|quot|#\d+);|xml:id|strongnumberx|sdbh|lexdomain|coredomain|contextualdomain|sensenumber|greekstrong/.test(s)) throw new Error('マークアップ・属性名の残り: ' + n);
  for (const t of s.match(/(?<![o\d])\d{6,}/g) || []) if (forbidden.has(t) && t !== String(total) && t !== String(assigned)) throw new Error('意味領域の値: ' + n);
  for (const t of s.match(/"o\d{12}[^"]*"/g) || []) if (!ids.has(t.slice(1, -1))) throw new Error('素材に無い識別子: ' + t);
}
for (const e of entries) for (const g of Object.keys(e.undecidedGlosses || {})) if (g !== '（空）' && !glossSet.has(g)) throw new Error('MACULA に無い英語: ' + g);

const dataDir = path.join(OUT, 'data');
if (CHECK) {
  const bad = [...files].filter(([n, s]) => !fs.existsSync(path.join(OUT, n)) || fs.readFileSync(path.join(OUT, n), 'utf8') !== s).map((x) => x[0]);
  const surplus = fs.readdirSync(dataDir).filter((f) => !files.has('data/' + f));
  if (bad.length || surplus.length) { console.error('一致しない: ' + [...bad, ...surplus].join(', ')); process.exit(1); }
  console.log('再生成結果と一致');
} else {
  fs.mkdirSync(dataDir, { recursive: true });
  for (const [n, s] of files) fs.writeFileSync(path.join(OUT, n), s);
}
console.log(`用例 ${c.tokens}／割り当て ${c.assigned}（${c.assignedPct}%）／未決定 ${c.undecided}／欠け ${c.missing}`);
console.log(JSON.stringify({ ...R.assignedBy, ...by, ...q }));
