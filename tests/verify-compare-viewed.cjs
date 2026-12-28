#!/usr/bin/env node
/**
 * verify-compare-viewed.cjs — 閲覧履歴「見たもの」の行の形（キュー #934。app/compare/compare-viewed.js）の検証
 *
 *   V1. 新約の語：全書の全語で行が作れ、位置（pos）まで含めると全部が別の項目になる。同じ節の同じ見出し語も区別できる
 *   V2. 七十人訳の語：全書の全語で行が作れ、DB の形の制約（target）に合う。どの節を開いても同じ項目は同じ行。推定の見出し語は入れない
 *   V3. 本文の違い：全件の識別子が別々。並び順・画面に出さない欄・空白の違いでは変わらず、読みが変われば変わる
 *   V4. 並行箇所：全書・全部の組で行が作れる。起点の節は、範囲をどう開いても同じ組なら同じ
 *   V5. 相互参照：全件の行き先が DB の形の制約に合う
 *   V6. 行の欄は決めたものだけ（本文・訳文・読みは入らない）。作れないものは null
 *
 * 実行：node tests/verify-compare-viewed.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', 'public');
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
for (const f of ['compare-data.js', 'compare-links.js', 'compare-lxx.js', 'compare-viewed.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'app/compare', f), 'utf8'), ctx);
const { CompareData: CD, CompareLinks: CL, CompareLxx: LX, CompareViewed: CV } = ctx;
const json = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const dir = (rel) => fs.readdirSync(path.join(ROOT, rel));
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const keyOf = (r) => [r.book, r.chapter, r.verse, r.kind, r.target, r.lemma, r.strong, r.pos].join('|');   /* DB の一意の索引と同じ */
/* DB の制約 viewed_items_shape の写し（SQL から読む） */
const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261229000000_viewed_items_all_time.sql'), 'utf8');
const reOf = (kind) => new RegExp(new RegExp(`when '${kind}' +then target is not null and target ~ '([^']+)'`).exec(sql)[1]);
const RE = Object.fromEntries(['lxx_word', 'variant', 'parallel', 'xref'].map((k) => [k, reOf(k)]));
const KEYS = ['kind', 'book', 'chapter', 'verse', 'verse_end', 'lemma', 'strong', 'pos', 'target'];
const fields = new Set();
const good = (r) => { if (!r) return false; Object.keys(r).forEach((k) => fields.add(k)); return Number.isInteger(r.verse) && r.verse >= 1 && (r.verse_end === undefined || r.verse_end > r.verse) && (!RE[r.kind] || RE[r.kind].test(r.target)); };

/* V1 */
{
  let n = 0, bad = 0, twice = 0; const seen = new Set(), noPos = new Set();
  for (const b of dir('bible_data/nt')) for (const f of dir(`bible_data/nt/${b}`)) for (const t of json(`bible_data/nt/${b}/${f}`)) {
    const r = CV.word({ book: b, ch: f.replace('.json', '') }, t);
    n++;
    if (!good(r)) { bad++; continue; }
    seen.add(keyOf(r));
    const k = keyOf(Object.assign({}, r, { pos: null }));
    if (noPos.has(k)) twice++;
    noPos.add(k);
  }
  check('V1 新約の全語で行が作れ、全部が別の項目', !bad && seen.size === n && n > 137000, `${n}語、うち同じ節で2度目以降の見出し語 ${twice}`);
}
/* V2 */
(async () => {
  const read = async (u) => { try { return json(u.replace(/^\//, '')); } catch (_) { return null; } };
  const vm_ = json('assets/data/lxx-swete/versemap.json').lxx;
  let n = 0, bad = 0, guess = 0, multi = 0; const seen = new Set();
  for (const book of Object.keys(vm_)) {
    const chs = new Map();
    for (const [a] of vm_[book]) for (const k of LX.expand(a)) { const [c, v] = k.split(':').map(Number); if (!chs.has(c)) chs.set(c, new Set()); chs.get(c).add(v); }
    for (const [ch, set] of chs) {
      const L = await LX.load(read, book, ch, [...set].sort((x, y) => x - y));
      if (!L.ok) { bad++; continue; }
      const ids = new Map();
      for (const r of L.rows.values()) for (const x of [...r.before, ...r.main, ...r.after]) ids.set(x.id, x.verse);
      for (const [id, verse] of ids) verse.w.forEach((w, i) => {
        const r = CV.lxxWord({ book, ch }, L, `${id}/${i}`);
        n++;
        if (!good(r) || r.pos !== i + 1 || (r.lemma !== null) !== ['A', 'G'].includes(w[2])) { bad++; return; }
        if (r.lemma === null) guess++;
        if (r.verse_end) multi++;
        seen.add(keyOf(r));
      });
    }
  }
  check('V2 七十人訳の全語で行が作れ、全部が別の項目・見出し語は付いているものだけ', !bad && seen.size === n && n > 470000, `${n}語、見出し語なし ${guess}、節をまたぐ ${multi}、不備 ${bad}`);

  /* V3 */
  const items = json('assets/data/na28-judgments.json').items;
  const ids = items.map((it) => CV.variantId(it));
  check('V3 本文の違いの識別子は全件が別々で、制約の形', new Set(ids).size === items.length && ids.every((x) => RE.variant.test(x)), `${items.length}件`);
  const it = items.find((x) => x.sbl.includes(' ')), id = CV.variantId(it);
  check('V3 判定・一言・空白・合成の違いでは変わらない', id === CV.variantId(Object.assign({}, it, { note: '別の一言', judgment: 'x', sbl: it.sbl.normalize('NFD').replace(' ', '  ') })));
  check('V3 読みが変われば別の対象', id !== CV.variantId(Object.assign({}, it, { sbl: it.sbl + ' καὶ' })));
  const all = items.map((x) => { const l = CD.parseNa28Loc(x.loc); return CV.variant({ book: x.book, ch: l.ch }, CD.na28ForRange({ items: [x] }, { book: x.book, ch: l.ch, from: l.to, to: l.to })[0]); });
  check('V3 またぐ違いは、後ろの節から開いても先頭の節に付く', all.every((r, i) => good(r) && r.verse === CD.parseNa28Loc(items[i].loc).from), `またぐ ${all.filter((r) => r.verse_end).length}件`);

  /* V4 */
  let pn = 0, pbad = 0, moved = 0;
  for (const f of dir('assets/data/parallels').filter((x) => !x.startsWith('_'))) {
    const book = f.replace('.json', ''), d = json('assets/data/parallels/' + f);
    for (const k of Object.keys(d.v)) {
      const [ch, v] = k.split(':').map(Number);
      for (const x of CL.parallelsForRange(d, { book, ch, from: v, to: v })) {
        const r = CV.parallel({ book, ch }, d, x.v, x.a);
        pn++;
        if (!good(r) || r.verse > v || (r.verse_end || r.verse) < v) pbad++;
        if (r && r.verse < v) moved++;
      }
    }
  }
  check('V4 並行箇所の全部の組で行が作れ、起点の節を含む', !pbad && pn > 5000, `${pn}件、先頭の節に寄せたもの ${moved}`);
  const D = { v: { '3:1': ['7'], '3:2': ['7'], '3:3': ['7'] }, g: { 7: [{ a: 'DEU 3:1-3', b: 'DEU', p: [[3, 1], [3, 2], [3, 3]] }, { a: 'NUM 21:33-35', b: 'NUM', p: [[21, 33]] }] } };
  const from = [1, 2, 3].map((v) => CL.parallelsForRange(D, { book: 'DEU', ch: 3, from: v, to: 3 })[0]);
  check('V4 範囲を 3:1–3・3:2–3・3:3 のどれで開いても同じ項目', from.map((x) => x.v).join() === '1,2,3' && new Set(from.map((x) => JSON.stringify(CV.parallel({ book: 'DEU', ch: 3 }, D, x.v, x.a)))).size === 1);

  /* V5 */
  let xn = 0, xbad = 0;
  for (const f of dir('assets/data/xrefs').filter((x) => !x.startsWith('_'))) {
    const book = f.replace('.json', ''), d = json('assets/data/xrefs/' + f);
    for (const [k, arr] of Object.entries(d.v)) { const [ch, v] = k.split(':'); for (const [label] of arr) { xn++; if (!good(CV.xref({ book, ch }, v, label))) xbad++; } }
  }
  check('V5 相互参照の全件で行が作れる', !xbad && xn > 340000, `${xn}件`);

  /* V6 */
  check('V6 行の欄は決めたものだけ', [...fields].every((k) => KEYS.includes(k)), [...fields].join(','));
  check('V6 作れないものは null', [CV.word({ book: 'ROM', ch: 1 }, null), CV.word({ book: 'ROM', ch: 1 }, { verse: '1', lemma: 'x' }), CV.lxxWord({ book: 'DEU', ch: 3 }, null, '3:1/0'), CV.lxxWord({ book: 'DEU', ch: 3 }, { ok: true, rows: new Map() }, '3:1/0'),
    CV.variant({ book: 'ROM', ch: 1 }, null), CV.parallel({ book: 'ROM', ch: 1 }, null, 0, 'x'), CV.xref({ book: 'ROM', ch: 1 }, 1, '')].every((x) => x === null));
  console.log(fail ? `\nFAIL ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
