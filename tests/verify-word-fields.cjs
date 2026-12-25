#!/usr/bin/env node
'use strict';
/* 新約原文の語の欄の吸収（キュー #827）：見出し語のかっこ・english の「*」・許容一覧・γνοῖ の主語注記。
   原文データ（bible_data）は変えず、検索キー・表示・検査・生成の側で扱えているかを、実物の関数と全語で確かめる。
   使い方：node tests/verify-word-fields.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const J = (p) => JSON.parse(read(p));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
function fn(src, name) {
  const i = src.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'));
  if (i < 0) throw new Error('関数が無い：' + name);
  for (let k = src.indexOf('{', i), d = 0; ; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && !--d) return src.slice(i, k + 1); }
}
const toks = [];
for (const b of J('public/books.json').NT) for (let c = 1; c <= b.chapters; c++) for (const t of J(`public/bible_data/nt/${b.key}/${c}.json`)) { t.globalIdx = toks.length; toks.push(t); }

/* 1. 検索：5つの見出し語が、両方の形で全件に当たる */
const PAREN = { 'ἔξεστι(ν)': ['ἔξεστι', 'ἔξεστιν', 'εξεστι'], 'οὕτω(ς)': ['οὕτω', 'οὕτως'], 'μέχρι(ς)': ['μέχρι', 'μέχρις'], 'εἴκοσι(ν)': ['εἴκοσι', 'εἴκοσιν'], 'πέρυσι(ν)': ['πέρυσι', 'πέρυσιν'] };
const inData = [...new Set(toks.map((t) => t.lemma).filter((l) => /[()]/.test(l)))].sort();
ok(JSON.stringify(inData) === JSON.stringify(Object.keys(PAREN).sort()), `かっこ書きの見出し語が5つと違う：${inData}`);
{
  const src = read('public/app/search/search-tool.js');
  const ctx = vm.createContext({ console: { log() {}, info() {}, warn() {} }, window: {}, ALL_TOKENS: [], IDX: { ready: true }, SEARCH_INDEX: { text: new Map(), lemma: new Map(), strong: new Map() }, TEXT_TO_JP: new Map(), toks: toks.map((t) => ({ text: t.text, lemma: t.lemma, strong: t.strong })) });
  vm.runInContext(['normalizeGreek', 'normalizeStrong', 'lemmaKeys', '_lemmaMatches', 'addToIndex', '_indexChapter', 'searchGreek', 'buildLemmaIndex'].map((n) => fn(src, n)).join('\n') + '\n_indexChapter(toks);window.lemmaIndex=buildLemmaIndex(ALL_TOKENS);this.api={searchGreek,normalizeGreek};', ctx);
  for (const [l, qs] of Object.entries(PAREN)) {
    const want = toks.filter((t) => t.lemma === l).length;
    for (const q of qs) {
      ctx.IDX.ready = true; const a = [...ctx.api.searchGreek([], q)].filter((g) => toks[g].lemma === l).length;
      ctx.IDX.ready = false; const b = [...ctx.api.searchGreek(ctx.ALL_TOKENS, q)].filter((g) => toks[g].lemma === l).length;
      const x = ctx.window.lemmaIndex.get(ctx.api.normalizeGreek(q)) || [];
      ok(a === want && b === want && x.length === want && new Set(x).size === want, `${q} → ${l}：索引 ${a}・走査 ${b}・lemmaIndex ${x.length}／${want}`);
    }
  }
  ok(toks.filter((t) => t.lemma === 'ἔξεστι(ν)').length === 31, 'ἔξεστι(ν) が新約31件でない');
}
/* 2. /pdf の直接入力と FishGate「調べる」 */
{
  const d = J('public/assets/data/booklet/direct-index.json').lemmas;
  const n = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ').toLowerCase();
  for (const [l, qs] of Object.entries(PAREN)) for (const q of qs) ok(JSON.stringify(d[n(q)]) === JSON.stringify(d[n(l)]), `/pdf：${q} が ${l} と同じ割り当て先を引けない`);
  require(path.join(ROOT, 'public/app/compare/lookup-core.js'));
  const LC = globalThis.LookupCore;
  const ix = LC.prepare({ data: J('public/assets/data/lookup/nt.json'), senseMap: {}, domains: null, na28: null, parseLoc: () => null });
  for (const [l, qs] of Object.entries(PAREN)) for (const q of qs.slice(0, 2)) ok(ix.lemmaId.get(q.normalize('NFC')) === ix.lemmaId.get(l.normalize('NFC')), `調べる：${q} が ${l} を引けない`);
}
/* 3. 英語表示の「*」：全語で、記号が残らず、文字の無い値は空になる */
{
  const f = vm.runInNewContext(fn(read('public/app/ui/reading-support.js'), '_enWordGloss') + ';_enWordGloss');
  const star = toks.filter((t) => t.english.includes('*'));
  ok(star.length === 688, `「*」を含む english が688でない：${star.length}`);
  ok(star.every((t) => !f(t).includes('*')), '「*」が残る語がある');
  ok(f({ english: '*' }) === '' && f({ english: '*????' }) === '' && f({ english: '* never' }) === 'never' && f({ english: 'except*' }) === 'except', '「*」の外し方が違う');
  ok(toks.every((t) => t.english.includes('*') || f(t) === t.english), '「*」の無い語の値が変わる');
  const raw = ['public/app/renderers/phrase-renderers.js', 'public/app/renderers/word-renderers.js', 'public/app/renderers/role-renderers.js', 'public/app/ui/panel-pages.js'].filter((p) => /\w\??\.english\b/.test(read(p).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
  ok(!raw.length, `english を直接読む描画部品がある：${raw}`);
}
/* 4. 許容一覧が今の原文データに合っている。γνοῖ（LUK 19:15）の主語注記に τίς が入らない */
{
  const A = J('scripts/audit-allow-nt.json'), by = new Map(toks.map((t) => [t.ref, t])), ids = new Map(toks.map((t) => [t.verseId, t]));
  for (const e of A.entries) ok(by.has(e.ref) && (!e.target || (ids.get(e.target) || {}).text === e.targetText || ids.get(e.target).text.normalize('NFD').replace(/\u0300/g, '\u0301').normalize('NFC') === e.targetText.normalize('NFC')), `許容一覧：${e.ref} の語・指す語が無い`);
  const luk = toks.filter((t) => t.book === 'LUK'), rel = J('public/assets/data/lookup/rel/LUK.json').note;
  const at = luk.findIndex((t) => t.verseId === 'n42019015022'), got = [];
  for (let i = 0, p = 0; i < rel.length; i += 3) { p += rel[i]; if (p === at) got.push(luk[p + rel[i + 2]].lemma); }
  ok(got.length === 1 && got[0] === 'ἄνθρωπος', `γνοῖ の主語注記：${got}`);
}
console.log(`${fail ? 'FAIL' : 'PASS'} ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
