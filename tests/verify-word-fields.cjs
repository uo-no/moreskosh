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
/* 5. 訂正表：本人確認済みの31語と JHN 8:10 の疑問符、見出し語の取り違え2語（#844）。元の値が原文データと一致し、当てると morph と decoded がそろう */
{
  require(path.join(ROOT, 'public/app/state/nt-corrections.js'));
  const N = globalThis.NtCorrections, ids = Object.keys(N.TABLE), byId = new Map(toks.map((t) => [t.verseId, t]));
  ok(ids.length === 34 && ids.filter((v) => !N.TABLE[v].fix.text && !N.TABLE[v].fix.lemma).length === 31 && ids.filter((v) => N.TABLE[v].fix.lemma).length === 2, `訂正表の語数：${ids.length}`);
  const T = { P: 'present', I: 'imperfect', F: 'future', A: 'aorist', R: 'perfect' }, M = { I: 'indicative', S: 'subjunctive', N: 'infinitive', P: 'participle' }, Nm = { S: 'singular', P: 'plural' }, C = { N: 'nominative', G: 'genitive', D: 'dative', A: 'accusative' }, G = { M: 'masculine', F: 'feminine', N: 'neuter' };
  for (const v of ids) {
    const raw = byId.get(v), e = N.TABLE[v];
    ok(raw && raw.ref === e.ref && Object.entries(e.fix).every(([k, x]) => raw[k] === x[0] && x[0] !== x[1]), `${e.ref}：元の値が原文データと違う`);
    const t = N.apply([{ ...raw }])[0], again = N.apply([{ ...t }])[0];
    ok(JSON.stringify(t) === JSON.stringify(again) && Object.keys(raw).every((k) => (e.fix[k] ? t[k] === e.fix[k][1] : t[k] === raw[k])), `${e.ref}：訂正表の欄だけが変わっていない`);
    let q = t.morph.match(/^V-2?([PIFAR])[A-Z]([ISNP])(?:-(?:([123])([SP])|([NGDA])([SP])([MFN])))?$/), w;
    if (q) w = { tense: T[q[1]], mood: M[q[2]], person: q[3] || '', number: Nm[q[4] || q[6]] || '', case: C[q[5]] || '', gender: G[q[7]] || '' };
    else { q = t.morph.match(/^[AR]-([NGDA])([SP])([MFN])$/); w = { case: C[q[1]], number: Nm[q[2]], gender: G[q[3]] }; }
    ok(Object.entries(w).every(([k, x]) => t[k] === x), `${e.ref}：morph と欄がそろわない ${t.morph} ${JSON.stringify(w)}`);
  }
  const q = N.apply([{ ...byId.get('n43008010014') }])[0];
  ok((q.text + q.after).normalize('NFC') === 'εἰσιν;', `JHN 8:10：${q.text + q.after}`);
  ok(N.apply(null) === null && N.apply([{ verseId: 'constructor' }]).length === 1 && N.morph('n40011017001', 'V-PAP-DPN') === 'V-PAI-3P' && N.morph('n40011017002', 'V-X') === 'V-X', '訂正表の部品の素通し');
  /* 生成物（調べる）にも同じ値が入る */
  const L = J('public/assets/data/lookup/nt.json');
  for (const [v, e] of Object.entries(N.TABLE)) if (e.fix.lemma) { const bi = Number(v.slice(1, 3)) - 40, i = toks.filter((t) => Number(t.verseId.slice(1, 3)) === 40 + bi).findIndex((t) => t.verseId === v); ok(L.lemmas[L.books[bi].l[i]] === e.fix.lemma[1], `lookup/nt.json：${e.ref} の見出し語`); }
  L.books.forEach((bk, bi) => { const own = toks.filter((t) => t.book === bk.b || Number(t.verseId.slice(1, 3)) === 40 + bi); own.forEach((t, i) => { if (N.TABLE[t.verseId]) { const c = N.apply([{ ...t }])[0]; ok(JSON.stringify(L.forms[bk.f[i]]) === JSON.stringify(L.meta.form.map((k) => c[k] || '')), `lookup/nt.json：${t.ref}`); } }); });
  ok(!/;[;\u037e]/.test(read('public/assets/data/lookup/text/JHN.json')), 'lookup/text/JHN.json に疑問符が2つ続く');
  /* 新約の章を読む画面は、必ず訂正表を通す */
  for (const p of ['loaders/data-loaders', 'loaders/chapter-loaders', 'search/search-tool', 'pdf/pdf-page', 'compare/compare-page']) ok(/NtCorrections\.apply/.test(read(`public/app/${p}.js`)), `${p}.js が訂正表を通していない`);
  ok((read('public/app/search/search-tool.js').match(/NtCorrections\.apply/g) || []).length === 2, '検索の2つの読み込み経路（章ごと・一括）の両方で訂正表を通していない');
  for (const h of ['index', 'search-tool', 'pdf-page', 'prep-workbench']) ok(/app\/state\/nt-corrections\.js/.test(read(`public/${h}.html`)), `${h}.html が訂正表を読まない`);
}
console.log(`${fail ? 'FAIL' : 'PASS'} ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
