#!/usr/bin/env node
'use strict';
// 赤版・語義目録の下作り：旧約全体で100回以上現れる lemma（キュー #968）・20〜99回の lemma（キュー #971、--band 20-99）・5〜19回の lemma（キュー #972、--band 5-19）・1〜4回の lemma（キュー #973、--band 1-4）
//
//   node hebrew/tools/build-sense-catalog.cjs --macula <macula-hebrew/WLC/lowfat> \
//        --stepbible <STEPBible-Data> [--band 20-99] [--check] [--lint]
//
// 入力：素材（MACULA lowfat XML・TAHOT）と、語義区分の下書き原稿 hebrew/catalog/source/senses-*.txt
// 出力：hebrew/catalog/OT-100.json（目録・未決定）、evidence/*.json（用例の束）、REPORT.json・REPORT.md（件数報告）
// 20〜99回の帯は OT-20-99.json・source/20-99/・evidence/20-99/・REPORT-20-99.* に分ける。5〜19回・1〜4回の帯も同じく OT-5-19.json・OT-1-4.json などに分ける（帯の定義は lib-catalog.cjs の BANDS）
//
// 目録の語義はすべて下書き（status: draft）。用例への割り当てはしない。
// 語義ごとの件数は「区分の根拠にした用例群」の大きさで、割り当て結果ではない。
// 素材はデータファイルだけを読む。TBESH は読まない。TAHOT は意味タグの記号だけを使い、英文の説明は出力しない。
const fs = require('fs');
const path = require('path');
const load = require('./lib-catalog.cjs');
const { DIR, group, count, cmp } = load;

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula'), stepDir = opt('--stepbible');
const CHECK = args.includes('--check'), LINT = args.includes('--lint');
if (!maculaDir || !stepDir) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
const band = load.bandOf(args);
const PER_FILE = 150;     // 用例の束の1ファイルあたりの見出し数
const TOP_GLOSS = 40, TOP_CO = 15, WINDOW = 3;

const { all, words, verses, w2t, tagOf, forbidden, lkey, EXCLUDED, frequent, target, units, order, offset,
  REASONS, errors, draft, PLACE, matcher, placeHits, ruleText } = load(maculaDir, stepDir, band);
const lint = [];
const verseLen = (w) => new Set(verses.get(`${w.book} ${w.verse}`).map((x) => x.wid)).size;
// 代表用例（機械の選択で、確かめたものではない）：原稿で挙げた箇所を先に、足りなければ用例群の多いグロスから、短い節・違う書を優先して最大3件
function representatives(g, placed, doubtful) {
  const out = [], seen = new Set();
  const push = (w) => { const v = `${w.book} ${w.verse}`; if (out.length < 3 && !seen.has(v)) { seen.add(v); out.push({ ref: v, id: w.id }); } };
  placed.forEach(push);
  if (out.length < 3) {
    const top = new Set(count(g.map((w) => w.en)).slice(0, 2).map((x) => x[0]));
    const cand = g.filter((w) => top.has(w.en) && !doubtful.has(`${w.book}${w.verse}`)).map((w) => ({ w, n: verseLen(w) })).sort((a, b) => Math.abs(a.n - 9) - Math.abs(b.n - 9) || cmp(a.w.id, b.w.id));
    const books = new Set(out.map((r) => r.ref.slice(0, 3)));
    for (const { w } of cand) if (out.length < 3 && !books.has(w.book)) { books.add(w.book); push(w); }
    for (const { w } of cand) push(w);
  }
  return out;
}

const entries = [], undecided = [], evidence = [];
const head = (k, no) => { const [lang, lemma, strong, stem] = k.split('\t'); const o = { no, lang, lemma, strong: strong ? strong.split('|').map((s) => 'H' + s).join('|') : '' }; if (stem) o.stem = stem; return o; };
order.forEach((k, i) => {
  const a = units.get(k), d = draft.get(k); if (!d) return;
  for (const w of a) w.tag = tagOf(w);
  const base = { ...head(k, offset + i + 1), pos: count(a.map((w) => w.pos)).map((x) => x[0]).join('/'), tokens: a.length };
  // 用例の束
  const occ = {}; for (const w of a) (occ[w.book] ||= []).push(`${w.verse}!${w.word}`);
  const co = [];
  for (const w of a) {
    const near_ = verses.get(`${w.book} ${w.verse}`).filter((x) => x.wid !== w.wid && Math.abs(x.word - w.word) <= WINDOW && ['noun', 'verb', 'adjective'].includes(x.pos));
    for (const l of new Set(near_.map((x) => x.lemma))) co.push(l);
  }
  const gl = count(a.map((w) => w.en));
  const ev = { no: offset + i + 1, key: [base.lang, base.lemma, base.strong, base.stem || ''].join('|'), tokens: a.length,
    glosses: Object.fromEntries(gl.slice(0, TOP_GLOSS).map(([g, n]) => [g || '（空）', n])) };
  if (gl.length > TOP_GLOSS) ev.glossesOmitted = { kinds: gl.length - TOP_GLOSS, tokens: gl.slice(TOP_GLOSS).reduce((s, x) => s + x[1], 0) };
  ev.tahotTags = Object.fromEntries(count(a.map((w) => w.tag || '（なし）')).slice(0, 12));
  ev.cooccur = Object.fromEntries(count(co).slice(0, TOP_CO));
  ev.occurrences = Object.fromEntries(Object.entries(occ).map(([b, v]) => [b, v.join(' ')]));
  evidence.push(ev);

  if (d.undecided) { undecided.push({ ...base, status: 'undecided', reason: d.undecided.code, note: d.undecided.text }); return; }
  // 用例群：挙げた箇所を最優先し、次に隣の語の条件、その次にグロス・タグの条件を原稿の順で見て、条件に合ったものを入れ、最後に「残り」
  const buckets = d.senses.map(() => []), left = [];
  const placed = d.senses.map((s) => s.sel.filter((x) => PLACE.test(x)).map((x) => [x, placeHits(a, x, s.sel)]));
  placed.forEach((ps, j) => ps.forEach(([x, hit]) => { if (!hit.length) lint.push(`${d.senses[j].at} 箇所に見出しが無い: ${x}（${base.lemma} ${base.strong} ${base.stem || ''}）`); }));
  const where = new Map();
  placed.forEach((ps, j) => ps.forEach(([x, hit]) => hit.forEach((w) => {
    if (where.has(w.id) && where.get(w.id) !== j) lint.push(`${d.senses[j].at} 箇所が二つの語義に重複: ${x}`);
    else where.set(w.id, j);
  })));
  const tests = d.senses.map((s) => s.sel.filter((x) => x !== '*' && !PLACE.test(x)).map((x) => ({ x, ctx: /^[<>]/.test(x), f: matcher(x), n: 0 })));
  const rest = d.senses.findIndex((s) => s.sel.includes('*'));
  if (d.senses.filter((s) => s.sel.includes('*')).length > 1) lint.push(`${d.at} 「残り」が二つ以上`);
  for (const w of a) {
    tests.forEach((ts) => ts.forEach((t) => { if (t.f(w)) t.n++; }));
    let j = where.has(w.id) ? where.get(w.id) : tests.findIndex((ts) => ts.some((t) => t.ctx && t.f(w)));
    if (j < 0) j = tests.findIndex((ts) => ts.some((t) => !t.ctx && t.f(w)));
    if (j < 0) j = rest;
    (j < 0 ? left : buckets[j]).push(w);
  }
  tests.forEach((ts, j) => ts.forEach((t) => { if (!t.n) lint.push(`${d.senses[j].at} 条件に合う用例が無い: ${t.x}（${base.lemma} ${base.strong} ${base.stem || ''}）`); }));
  buckets.forEach((b, j) => { if (!b.length) lint.push(`${d.senses[j].at} 用例群が0件: ${d.senses[j].label}（${base.lemma} ${base.strong} ${base.stem || ''}）`); });
  const doubtful = new Set(d.notes.flatMap((x) => x.match(/[0-9A-Z]{3}\d+:\d+/g) || [])); // 注で「分かれる」とした箇所は代表に選ばない
  const e = { ...base, status: 'draft', senses: d.senses.map((s, j) => ({
    n: j + 1, status: 'draft', label: s.label, definition: s.def,
    basis: { tokens: buckets[j].length, rule: ruleText(s.sel), topGlosses: Object.fromEntries(count(buckets[j].map((w) => w.en || '（空）')).slice(0, 5)) },
    examples: representatives(buckets[j], placed[j].flatMap(([, h]) => h.slice(0, 1)), doubtful),
  })) };
  if (left.length) e.unclassified = left.length;
  if (d.notes.length) e.notes = d.notes;
  entries.push(e);
});

if (LINT) { console.log([...errors, ...lint].join('\n')); console.log(`エラー ${errors.length}・指摘 ${lint.length}`); process.exit(errors.length || lint.length ? 1 : 0); }
if (errors.length || lint.length) { console.error([...errors, ...lint].slice(0, 50).join('\n')); console.error(`原稿の問題 ${errors.length + lint.length} 件。--lint で全件`); process.exit(1); }

// ---- 件数報告 ----
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const lemmaOf = (e) => `${e.lang}\t${e.lemma}`;
const targetLemmas = new Set(target.map(lkey)), inCat = new Set(entries.map(lemmaOf)), inUnd = new Set(undecided.map(lemmaOf));
const missingLemmas = [...targetLemmas].filter((k) => !inCat.has(k) && !inUnd.has(k));
const missingUnits = order.length - entries.length - undecided.length;
const senses = entries.flatMap((e) => e.senses);
const kinds = (s) => (s.basis.rule.rest ? 'rest' : s.basis.rule.gloss || s.basis.rule.tahot || s.basis.rule.context ? 'condition' : 'placesOnly');
const R = {
  status: 'draft', scope: `旧約39書で${band.range}現れる lemma（除外前の全トークンで数える）`,
  coverage: {
    frequentLemmas: new Set(frequent.map(lkey)).size, frequentTokens: frequent.length, allTokens: all.length,
    frequentTokenPct: Math.round(frequent.length / all.length * 1000) / 10,
    excludedOnlyLemmas: new Set(frequent.map(lkey)).size - targetLemmas.size, excludedTokens: frequent.length - target.length,
    excludedByCategory: Object.fromEntries(EXCLUDED.map(([n, f]) => [n, frequent.filter(f).length])),
    targetLemmas: targetLemmas.size, targetUnits: units.size, targetTokens: target.length,
    lemmasInCatalog: inCat.size, lemmasPartlyUndecided: [...inCat].filter((k) => inUnd.has(k)).length,
    lemmasOnlyUndecided: [...inUnd].filter((k) => !inCat.has(k)).map((k) => k.split('\t')[1]), missingLemmas: missingLemmas.length, missingUnits,
    missingTokens: target.length - sum(entries, (e) => e.tokens) - sum(undecided, (e) => e.tokens),
  },
  catalog: {
    entries: entries.length, entryTokens: sum(entries, (e) => e.tokens), verbEntries: entries.filter((e) => e.stem).length, senses: senses.length,
    sensesPerEntry: Object.fromEntries(count(entries.map((e) => String(e.senses.length))).sort((a, b) => a[0] - b[0])),
    entriesWithNotes: entries.filter((e) => e.notes).length, unclassifiedTokens: sum(entries, (e) => e.unclassified || 0), entriesWithUnclassified: entries.filter((e) => e.unclassified).length,
    sensesByBasis: { condition: 0, placesOnly: 0, rest: 0, ...Object.fromEntries(count(senses.map(kinds))) },
    restTokens: sum(senses.filter((s) => kinds(s) === 'rest'), (s) => s.basis.tokens),
  },
  undecided: { entries: undecided.length, tokens: sum(undecided, (e) => e.tokens),
    byReason: Object.fromEntries(Object.keys(REASONS).map((c) => [c, { label: REASONS[c], entries: undecided.filter((e) => e.reason === c).length, tokens: sum(undecided.filter((e) => e.reason === c), (e) => e.tokens) }])) },
  tahotJoin: { words: words.size, joined: w2t.size },
};
if (missingLemmas.length || missingUnits || R.coverage.missingTokens) throw new Error('全数照合に欠けがある');

const c = R.coverage, g = R.catalog, u = R.undecided;
const name = (e) => `${e.lemma}${e.lang === 'A' ? '（アラム語）' : ''} ${e.strong.replace('|', '／') || '番号なし'}${e.stem ? ' ' + e.stem : ''}`;
const md = `# 語義目録の下作り：件数報告（キュー ${band.catalogQueue}）

\`tools/build-sense-catalog.cjs\` の生成物。**目録の語義はすべて下書き（draft）で、確定したものは無い。** 用例への割り当てはしていない。

## 全数照合

| 項目 | 数 |
| --- | ---: |
| 旧約全体で${band.range}の lemma（言語, lemma） | ${c.frequentLemmas} |
| そのトークン（全${c.allTokens}の${c.frequentTokenPct}%） | ${c.frequentTokens} |
| うち対象外の区分だけの lemma | ${c.excludedOnlyLemmas} |
| 対象外のトークン | ${c.excludedTokens} |
| **対象 lemma** | **${c.targetLemmas}** |
| 対象の見出し（lemma・Strong、動詞は語幹ごと） | ${c.targetUnits} |
| 対象のトークン | ${c.targetTokens} |
| 目録に見出しのある lemma | ${c.lemmasInCatalog} |
| すべての見出しが未決定の lemma | ${c.lemmasOnlyUndecided.length} |
| **どちらにも無い lemma・見出し・トークン** | **${c.missingLemmas}・${c.missingUnits}・${c.missingTokens}** |

対象外の内訳（トークン）：${Object.entries(c.excludedByCategory).map(([k, n]) => `${k} ${n}`).join('、')}。

目録に見出しのある lemma のうち ${c.lemmasPartlyUndecided} は、一部の見出しが未決定。

## 目録

| 項目 | 数 |
| --- | ---: |
| 見出し | ${g.entries}（うち動詞の語幹別 ${g.verbEntries}） |
| 語義 | ${g.senses} |
| 見出しのトークン | ${g.entryTokens} |
| 要確認の注がある見出し | ${g.entriesWithNotes} |
| どの用例群にも入らなかったトークン | ${g.unclassifiedTokens}（${g.entriesWithUnclassified}見出し） |

見出しあたりの語義数：${Object.entries(g.sensesPerEntry).map(([k, n]) => `${k}つ＝${n}`).join('、')}。

語義の根拠の種類（数字は語義数）：

- 条件に合う用例群から立てたもの（英語グロス・TAHOT の意味タグ・隣の語）：${g.sensesByBasis.condition}
- 挙げた箇所だけから立てたもの：${g.sensesByBasis.placesOnly}
- 「残り」（ほかの語義の条件に合わなかった用例）を根拠とするもの：${g.sensesByBasis.rest}（${g.restTokens}トークン）。いちばん普通の意味に当てているが、ほかの語義の用例が混じっている可能性がいちばん高い

## 未決定

${u.entries}見出し・${u.tokens}トークン。

| 記号 | 理由 | 見出し | トークン |
| --- | --- | ---: | ---: |
${Object.entries(u.byReason).map(([k, r]) => `| ${k} | ${r.label} | ${r.entries} | ${r.tokens} |`).join('\n')}

### 一覧

| 番号 | 見出し | 件数 | 記号 | 理由 |
| ---: | --- | ---: | --- | --- |
${undecided.map((e) => `| ${e.no} | ${name(e)} | ${e.tokens} | ${e.reason} | ${e.note.replace(/\|/g, '／')} |`).join('\n')}

## 要確認の注がある見出し

| 番号 | 見出し | 注 |
| ---: | --- | --- |
${entries.filter((e) => e.notes).map((e) => `| ${e.no} | ${name(e)} | ${e.notes.join(' ')} |`).join('\n')}
`;

// ---- 書き出し ----
const rows = (a) => a.map((x) => JSON.stringify(x)).join(',\n');
const files = new Map();
files.set(`${band.file}.json`, `{"status":"draft","note":"語義はすべて下書き。用例への割り当てではない。basis は区分の根拠にした用例群の条件と件数","versification":"ヘブライ語の節番号","reasons":${JSON.stringify(REASONS)},\n"entries":[\n${rows(entries)}\n],\n"undecided":[\n${rows(undecided)}\n]}\n`);
for (let i = 0; i < evidence.length; i += PER_FILE) {
  files.set(`${band.evidence}/${String(i / PER_FILE + 1).padStart(2, '0')}.json`, `{"note":"語義区分の内部材料。glosses は MACULA の英語グロスで、表示用ではない","units":[\n${rows(evidence.slice(i, i + PER_FILE))}\n]}\n`);
}
files.set(`${band.catalogReport}.json`, JSON.stringify(R, null, 2) + '\n');
files.set(`${band.catalogReport}.md`, md);

// ---- 残渣検査 ----
const glossSet = new Set(all.map((w) => w.en));
for (const [n, s] of files) {
  if (n.endsWith('.json')) JSON.parse(s);
  if (s.includes('\uFFFD')) throw new Error('置換文字: ' + n);
  if (/<\/?[A-Za-z][^>]*>|&(?:amp|lt|gt|quot|#\d+);|xml:id|strongnumberx|sdbh|lexdomain|coredomain|contextualdomain|sensenumber|greekstrong/.test(s)) throw new Error('マークアップ・属性名の残り: ' + n);
  for (const t of s.match(/\d{6,}/g) || []) if (forbidden.has(t)) throw new Error('意味領域の値: ' + n);
}
// 英文の出どころ：目録に出る英語はすべて MACULA の英語グロスか原稿の条件（前方一致）で、他の辞書の文が無いこと
for (const e of entries) for (const s of e.senses) {
  if (/[A-Za-z]/.test(s.label + s.definition)) throw new Error('定義に英字');
  for (const x of [...Object.keys(s.basis.topGlosses), ...(s.basis.rule.gloss || [])]) if (x !== '（空）' && !glossSet.has(x) && !x.endsWith('*')) throw new Error('MACULA に無い英語: ' + x);
}
for (const e of evidence) for (const x of Object.keys(e.glosses)) if (x !== '（空）' && !glossSet.has(x)) throw new Error('MACULA に無い英語: ' + x);

const evDir = path.join(DIR, band.evidence);
if (CHECK) {
  const bad = [...files].filter(([n, s]) => !fs.existsSync(path.join(DIR, n)) || fs.readFileSync(path.join(DIR, n), 'utf8') !== s).map((x) => x[0]);
  const extra = fs.readdirSync(evDir).filter((f) => f.endsWith('.json') && !files.has(`${band.evidence}/${f}`));
  if (bad.length || extra.length) { console.error('一致しない: ' + [...bad, ...extra].join(', ')); process.exit(1); }
  console.log('再生成結果と一致');
} else {
  fs.mkdirSync(evDir, { recursive: true });
  for (const [n, s] of files) fs.writeFileSync(path.join(DIR, n), s);
}
console.log(`対象 ${c.targetLemmas} lemma・${c.targetUnits} 見出し／目録 ${g.entries} 見出し・${g.senses} 語義／未決定 ${u.entries}／欠け ${c.missingUnits}／未分類 ${g.unclassifiedTokens}`);
