#!/usr/bin/env node
'use strict';
// 赤版・語義目録の下作り（キュー #968）：旧約全体で100回以上現れる lemma
//
//   node hebrew/tools/build-sense-catalog.cjs --macula <macula-hebrew/WLC/lowfat> \
//        --stepbible <STEPBible-Data> [--check] [--lint]
//
// 入力：素材（MACULA lowfat XML・TAHOT）と、語義区分の下書き原稿 hebrew/catalog/source/senses-*.txt
// 出力：hebrew/catalog/OT-100.json（目録・未決定）、evidence/*.json（用例の束）、REPORT.json・REPORT.md（件数報告）
//
// 目録の語義はすべて下書き（status: draft）。用例への割り当てはしない。
// 語義ごとの件数は「区分の根拠にした用例群」の大きさで、割り当て結果ではない。
// 素材はデータファイルだけを読む。TBESH は読まない。TAHOT は意味タグの記号だけを使い、英文の説明は出力しない。
const fs = require('fs');
const path = require('path');
const { DOMParser } = require('@xmldom/xmldom');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula'), stepDir = opt('--stepbible');
const CHECK = args.includes('--check'), LINT = args.includes('--lint');
if (!maculaDir || !stepDir) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
const DIR = path.join(__dirname, '..', 'catalog');
const MIN = 100;          // 対象 lemma の下限（除外前の全トークンで数える）
const PER_FILE = 150;     // 用例の束の1ファイルあたりの見出し数
const TOP_GLOSS = 40, TOP_CO = 15, WINDOW = 3;

const CODES = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN '
  + 'HOS JOL AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL').split(' ');
const toCode = (s) => { const u = s.toUpperCase(); return u === 'NAM' ? 'NAH' : u; };
const group = (list, key) => { const m = new Map(); for (const w of list) { const k = key(w); let a = m.get(k); if (!a) m.set(k, a = []); a.push(w); } return m; };
const count = (list) => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cons = (s) => s.replace(/[^\u05D0-\u05EA]/g, '');

// ---- 素材の読み込み ----
const forbidden = new Set(); // 意味領域の値。末尾の残渣検査でだけ使う
function loadMacula() {
  const names = fs.readdirSync(maculaDir).filter((f) => /^\d\d-[A-Za-z0-9]+-\d{3}-lowfat\.xml$/.test(f)).sort();
  const out = [];
  for (const name of names) {
    const book = CODES[+name.slice(0, 2) - 1];
    const doc = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') throw new Error(`${name}: ${msg}`); } })
      .parseFromString(fs.readFileSync(path.join(maculaDir, name), 'utf8'), 'text/xml');
    for (const w of Array.from(doc.getElementsByTagName('w'))) {
      const g = (k) => w.getAttribute(k) || '';
      for (const k of ['sdbh', 'lexdomain', 'coredomain', 'contextualdomain']) for (const v of g(k).split(/\s+/)) if (v.length >= 6) forbidden.add(v);
      const m = /^(\S+) (\d+):(\d+)!(\d+)$/.exec(g('ref'));
      if (!m || toCode(m[1]) !== book) throw new Error('ref が想定外: ' + g('ref'));
      out.push({ id: g('xml:id'), book, verse: `${m[2]}:${m[3]}`, word: +m[4], t: w.textContent, lang: g('lang'), lemma: g('lemma'),
        sx: g('strongnumberx'), morph: g('morph'), pos: g('pos'), stem: g('stem'), en: g('english').toLowerCase().trim() });
    }
  }
  if (new Set(out.map((w) => w.book)).size !== 39) throw new Error('39書そろっていない');
  return out.sort((x, y) => cmp(x.id, y.id));
}
function loadTahot() {
  const dir = path.join(stepDir, 'Translators Amalgamated OT+NT');
  const m = new Map(); // "GEN 1:1" → [{ n, h, full }]
  for (const f of fs.readdirSync(dir).filter((x) => /^TAHOT/.test(x)).sort()) {
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) {
      const r = /^(\w{3})\.(\d+)\.(\d+)(?:\((\d+)\.(\d+)\))?#(\d+)=/.exec(l);
      if (!r) continue;
      const c = l.split('\t'), k = `${toCode(r[1])} ${+(r[4] || r[2])}:${+(r[5] || r[3])}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push({ n: +r[6], h: cons(c[1]), full: c[11] || '' });
    }
  }
  for (const a of m.values()) a.sort((x, y) => x.n - y.n);
  return m;
}
const all = loadMacula();
const words = group(all, (w) => w.id.slice(0, 12));
const verses = group(all, (w) => `${w.book} ${w.verse}`);
all.forEach((w) => { w.wid = w.id.slice(0, 12); });

// TAHOT との突き合わせ：同じ節の中で子音字の列の最長共通部分をとり、残りは同じ語番号で子音の半分以上が一致するもの
const lcs = (a, b) => {
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const pairs = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) { if (a[i] === b[j]) pairs.push([i++, j++]); else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  return pairs;
};
const w2t = new Map();
{
  const tahot = loadTahot();
  for (const [k, ms] of verses) {
    const ws = [...group(ms, (w) => w.wid)].map(([id, a]) => ({ id, n: a[0].word, c: cons(a.map((x) => x.t).join('')) }));
    const ts = tahot.get(k) || [];
    for (const [i, j] of lcs(ws.map((x) => x.c), ts.map((x) => x.h))) w2t.set(ws[i].id, ts[j]);
    for (const x of ws) if (!w2t.has(x.id)) {
      const t = ts.find((y) => y.n === x.n);
      if (t && 2 * lcs([...x.c], [...t.h]).length >= 0.5 * (x.c.length + t.h.length)) w2t.set(x.id, t);
    }
  }
}
const tagOf = (w) => {
  const t = w2t.get(w.wid); if (!t) return '';
  if (w.morph[0] === 'R' && words.get(w.wid).length > 1 && t.full.includes('{')) {
    for (const p of t.full.split(/[/\\]/)) {
      const m = /^\{?(H\d+[A-Z]?)=([^=]*)=/.exec(p);
      if (m && cons(m[2]) && cons(w.lemma).startsWith(cons(m[2]))) return m[1];
    }
  }
  const m = /\{(H\d+[A-Za-z]?)=/.exec(t.full);
  return m ? m[1] : '';
};

// ---- 対象と見出し ----
const lkey = (w) => `${w.lang}\t${w.lemma}`;
const freq = new Map([...group(all, lkey)].map(([k, a]) => [k, a.length]));
const EXCLUDED = [
  ['固有名詞（Np）', (w) => w.morph === 'Np'], ['民族名・地名形容（Ng）', (w) => w.morph.startsWith('Ng')],
  ['代名詞接尾辞（Sp）', (w) => w.morph.startsWith('Sp')], ['冠詞（Td）', (w) => w.morph === 'Td'],
  ['接続詞 וְ', (w) => w.morph === 'C' && w.lemma === 'וְ'],
];
const isExcluded = (w) => EXCLUDED.some(([, f]) => f(w));
const frequent = all.filter((w) => freq.get(lkey(w)) >= MIN);
const target = frequent.filter((w) => !isExcluded(w));
const ukey = (w) => `${lkey(w)}\t${w.sx}\t${w.pos === 'verb' ? w.stem : ''}`;
const units = group(target, ukey);
const order = [...units.keys()].sort((a, b) => {
  const [x, y] = [a, b].map((k) => { const [l, m, s, st] = k.split('\t'); return { f: freq.get(`${l}\t${m}`), l, m, s, st, n: units.get(k).length }; });
  return y.f - x.f || cmp(x.l, y.l) || cmp(x.m, y.m) || y.n - x.n || cmp(x.s, y.s) || cmp(x.st, y.st);
});

// ---- 原稿の読み込み ----
const REASONS = { A: '素材の付け違い（lemma と番号・品詞が合わない、番号が空）', B: '一つの形態素に二つの番号', C: '語幹が素材で不明',
  D: '本文または語の理解が分かれる', N: '固有名の一部（対象外にする候補）', M: '別の見出しと同じ語（まとめるかどうかの判断待ち）' };
const errors = [];
const draft = new Map();
for (const f of fs.readdirSync(path.join(DIR, 'source')).filter((x) => /^senses-\d+\.txt$/.test(x)).sort()) {
  let cur = null;
  fs.readFileSync(path.join(DIR, 'source', f), 'utf8').split('\n').forEach((l, i) => {
    const at = `${f}:${i + 1}`;
    if (!l.trim() || l.startsWith('//')) return;
    if (l[0] === '@') {
      const k = l.slice(1);
      if (!units.has(k)) errors.push(`${at} 素材に無い見出し: ${k}`);
      if (draft.has(k)) errors.push(`${at} 見出しが重複: ${k}`);
      draft.set(k, cur = { at, senses: [], notes: [], undecided: null });
    } else if (l[0] === '?') {
      const [, c, s] = /^\?(\w) (.+)$/.exec(l) || [];
      if (c === '1') cur.notes.push(s);
      else if (REASONS[c]) cur.undecided = { code: c, text: s };
      else errors.push(`${at} 理由の記号が不明`);
    } else {
      const p = l.split('|');
      if (p.length !== 3 || p.some((x) => !x.trim())) { errors.push(`${at} 欄の数が違う`); return; }
      if (/[A-Za-z]/.test(p[0] + p[1])) errors.push(`${at} ラベル・定義に英字`);
      cur.senses.push({ at, label: p[0], def: p[1], sel: p[2].trim().split(/\s+/) });
    }
  });
}
for (const k of order) if (!draft.has(k)) errors.push('原稿に無い見出し: ' + k);
for (const [k, d] of draft) if (!!d.undecided === !!d.senses.length) errors.push(`${d.at} 語義と未決定のどちらか一方でない: ${k}`);

// ---- 用例群の条件（セレクタ） ----
// =GEN1:1#2＝その節の2つ目の用例。英単語＝MACULA の英語グロス（空白は _、末尾 * は前方一致）／#G＝TAHOT タグの末尾の英字／=GEN1:1＝挙げた箇所
// >X・<X＝同じ語の残りか隣の語に lemma X がある／>inf＝次の形態素が不定詞／∅＝グロスが空／*＝残り
const index = new Map(all.map((w, i) => [w.id, i]));
const near = (w, dir) => {
  const out = [], v = w.book + w.verse; let otherWord = null;
  for (let i = index.get(w.id) + dir; all[i] && all[i].book + all[i].verse === v; i += dir) {
    if (all[i].wid !== w.wid) { if (otherWord && all[i].wid !== otherWord) break; otherWord = all[i].wid; }
    out.push(all[i]);
  }
  return out;
};
const nfc = (s) => s.normalize('NFC');
const PLACE = /^=([0-9A-Z]{3})(\d+:\d+)(?:#(\d+))?$/;
function matcher(s) {
  let m;
  if (s === '∅') return (w) => !w.en;
  if (s === '>inf') return (w) => { const n = near(w, 1)[0]; return !!n && /^V.c/.test(n.morph); };
  if (/^[<>]/.test(s)) return (w) => near(w, s[0] === '>' ? 1 : -1).some((x) => nfc(x.lemma) === nfc(s.slice(1)));
  if ((m = /^#([A-Z])$/.exec(s))) return (w) => /\d[A-Z]$/.test(w.tag) && w.tag.endsWith(m[1]);
  if (/^#H/.test(s)) return (w) => w.tag === s.slice(1);
  const g = s.replace(/_/g, ' ');
  if (g.endsWith('*')) return (w) => w.en.startsWith(g.slice(0, -1));
  return (w) => w.en === g;
}
// 挙げた箇所に同じ見出しが2つ以上あるとき：#n があれば n 番目、無ければその語義のグロスに合うもの、それも無ければ全部
const placeHits = (a, x, sel) => {
  const [, b, v, n] = PLACE.exec(x), hit = a.filter((w) => w.book === b && w.verse === v);
  if (n) return hit.slice(+n - 1, +n);
  if (hit.length < 2) return hit;
  const own = sel.filter((s) => s !== '*' && !PLACE.test(s)).map(matcher), fit = hit.filter((w) => own.some((f) => f(w)));
  return fit.length ? fit : hit;
};
const ruleText = (sel) => {
  const by = { gloss: [], tahot: [], places: [], context: [] };
  for (const s of sel) {
    if (s === '*') continue;
    const m = PLACE.exec(s);
    if (m) by.places.push(`${m[1]} ${m[2]}`);
    else if (s[0] === '#') by.tahot.push(s.slice(1));
    else if (/^[<>]/.test(s)) by.context.push(s === '>inf' ? '次が不定詞' : `${s[0] === '>' ? '次' : '前'}の語 ${s.slice(1)}`);
    else by.gloss.push(s === '∅' ? '（空）' : s.replace(/_/g, ' '));
  }
  const o = {}; if (sel.includes('*')) o.rest = true;
  for (const k of Object.keys(by)) if (by[k].length) o[k] = by[k];
  return o;
};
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
  const base = { ...head(k, i + 1), pos: count(a.map((w) => w.pos)).map((x) => x[0]).join('/'), tokens: a.length };
  // 用例の束
  const occ = {}; for (const w of a) (occ[w.book] ||= []).push(`${w.verse}!${w.word}`);
  const co = [];
  for (const w of a) {
    const near_ = verses.get(`${w.book} ${w.verse}`).filter((x) => x.wid !== w.wid && Math.abs(x.word - w.word) <= WINDOW && ['noun', 'verb', 'adjective'].includes(x.pos));
    for (const l of new Set(near_.map((x) => x.lemma))) co.push(l);
  }
  const gl = count(a.map((w) => w.en));
  const ev = { no: i + 1, key: [base.lang, base.lemma, base.strong, base.stem || ''].join('|'), tokens: a.length,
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
  status: 'draft', scope: `旧約39書で${MIN}回以上現れる lemma（除外前の全トークンで数える）`,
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
const md = `# 語義目録の下作り：件数報告（キュー #968）

\`tools/build-sense-catalog.cjs\` の生成物。**目録の語義はすべて下書き（draft）で、確定したものは無い。** 用例への割り当てはしていない。

## 全数照合

| 項目 | 数 |
| --- | ---: |
| 旧約全体で${MIN}回以上の lemma（言語, lemma） | ${c.frequentLemmas} |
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
files.set('OT-100.json', `{"status":"draft","note":"語義はすべて下書き。用例への割り当てではない。basis は区分の根拠にした用例群の条件と件数","versification":"ヘブライ語の節番号","reasons":${JSON.stringify(REASONS)},\n"entries":[\n${rows(entries)}\n],\n"undecided":[\n${rows(undecided)}\n]}\n`);
for (let i = 0; i < evidence.length; i += PER_FILE) {
  files.set(`evidence/${String(i / PER_FILE + 1).padStart(2, '0')}.json`, `{"note":"語義区分の内部材料。glosses は MACULA の英語グロスで、表示用ではない","units":[\n${rows(evidence.slice(i, i + PER_FILE))}\n]}\n`);
}
files.set('REPORT.json', JSON.stringify(R, null, 2) + '\n');
files.set('REPORT.md', md);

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

const evDir = path.join(DIR, 'evidence');
if (CHECK) {
  const bad = [...files].filter(([n, s]) => !fs.existsSync(path.join(DIR, n)) || fs.readFileSync(path.join(DIR, n), 'utf8') !== s).map((x) => x[0]);
  const extra = fs.readdirSync(evDir).filter((f) => !files.has('evidence/' + f));
  if (bad.length || extra.length) { console.error('一致しない: ' + [...bad, ...extra].join(', ')); process.exit(1); }
  console.log('再生成結果と一致');
} else {
  fs.mkdirSync(evDir, { recursive: true });
  for (const [n, s] of files) fs.writeFileSync(path.join(DIR, n), s);
}
console.log(`対象 ${c.targetLemmas} lemma・${c.targetUnits} 見出し／目録 ${g.entries} 見出し・${g.senses} 語義／未決定 ${u.entries}／欠け ${c.missingUnits}／未分類 ${g.unclassifiedTokens}`);
