#!/usr/bin/env node
'use strict';
// 赤版・旧約39書の棚卸し実測（キュー #964）
//
//   node hebrew/tools/inventory-ot.cjs --macula <macula-hebrew/WLC/lowfat> \
//        --stepbible <STEPBible-Data> [--check]
//
// 出力：hebrew/inventory/OT.json（数えた値と定義）と hebrew/inventory/OT.md（表）。両方とも生成物。
// 素材はデータファイル（XML・TSV）だけを読む。素材側のスクリプトは使わない。
// 件数・lemma・節番号だけを出力する。意味領域・sensenumber の値、辞書の定義文は出力しない。
const fs = require('fs');
const path = require('path');
const { DOMParser } = require('@xmldom/xmldom');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula'), stepDir = opt('--stepbible'), CHECK = args.includes('--check');
if (!maculaDir || !stepDir) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, '..', 'inventory');

// ---- 書の表（MACULA のファイル番号順）。code はリポジトリの書コード（大文字） ----
const BOOKS = [
  ['GEN', '創世記'], ['EXO', '出エジプト記'], ['LEV', 'レビ記'], ['NUM', '民数記'], ['DEU', '申命記'], ['JOS', 'ヨシュア記'],
  ['JDG', '士師記'], ['RUT', 'ルツ記'], ['1SA', 'サムエル記上'], ['2SA', 'サムエル記下'], ['1KI', '列王紀上'], ['2KI', '列王紀下'],
  ['1CH', '歴代志上'], ['2CH', '歴代志下'], ['EZR', 'エズラ記'], ['NEH', 'ネヘミヤ記'], ['EST', 'エステル記'], ['JOB', 'ヨブ記'],
  ['PSA', '詩篇'], ['PRO', '箴言'], ['ECC', '伝道の書'], ['SNG', '雅歌'], ['ISA', 'イザヤ書'], ['JER', 'エレミヤ書'],
  ['LAM', '哀歌'], ['EZK', 'エゼキエル書'], ['DAN', 'ダニエル書'], ['HOS', 'ホセア書'], ['JOL', 'ヨエル書'], ['AMO', 'アモス書'],
  ['OBA', 'オバデヤ書'], ['JON', 'ヨナ書'], ['MIC', 'ミカ書'], ['NAH', 'ナホム書'], ['HAB', 'ハバクク書'], ['ZEP', 'ゼパニヤ書'],
  ['HAG', 'ハガイ書'], ['ZEC', 'ゼカリヤ書'], ['MAL', 'マラキ書'],
];
const CODES = BOOKS.map((b) => b[0]);
const JA = Object.fromEntries(BOOKS);
// 素材側の書名（大文字化）→ リポジトリの書コード
const toCode = (s) => { const u = s.toUpperCase(); return u === 'NAM' ? 'NAH' : u; };

const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; return o; };
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : 0);
const sum = (a) => a.reduce((s, x) => s + x, 0);
const vnum = (v) => v.split(':').map(Number);
const cmpV = (a, b) => { const [c, v] = vnum(a), [d, w] = vnum(b); return c - d || v - w; };

// ---- 読み込み ----
const forbidden = new Set(); // 出力に混ざってはいけない素材の値（意味領域コード）。末尾の残渣検査で使う
function loadMacula() {
  const names = fs.readdirSync(maculaDir).filter((f) => /^\d\d-[A-Za-z0-9]+-\d{3}-lowfat\.xml$/.test(f)).sort();
  const books = [];
  for (const name of names) {
    const [no, , ch] = name.split('-');
    const idx = +no - 1;
    const b = (books[idx] ||= { code: CODES[idx], chapters: 0, tokens: [] });
    if (toCode(name.split('-')[1]) !== b.code) throw new Error('書の順が想定外: ' + name);
    b.chapters++;
    const doc = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') throw new Error(`${name}: ${msg}`); } })
      .parseFromString(fs.readFileSync(path.join(maculaDir, name), 'utf8'), 'text/xml');
    for (const w of Array.from(doc.getElementsByTagName('w'))) {
      const g = (k) => w.getAttribute(k) || '';
      for (const k of ['sdbh', 'lexdomain', 'coredomain', 'contextualdomain']) {
        for (const v of g(k).split(/\s+/)) if (v.length >= 6) forbidden.add(v);
      }
      const m = /^(\S+) (\d+):(\d+)!(\d+)$/.exec(g('ref'));
      if (!m || toCode(m[1]) !== b.code || +m[2] !== +ch) throw new Error('ref が想定外: ' + g('ref'));
      b.tokens.push({
        id: g('xml:id'), verse: `${m[2]}:${m[3]}`, t: w.textContent, after: g('after'), lang: g('lang'),
        lemma: g('lemma'), sx: g('strongnumberx'), morph: g('morph'), pos: g('pos'), stem: g('stem'),
        sense: w.hasAttribute('sensenumber'), sdbh: w.hasAttribute('sdbh'),
      });
    }
  }
  if (books.length !== 39) throw new Error('39書そろっていない: ' + books.length);
  for (const b of books) b.tokens.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)); // xml:id 順＝本文の語順
  return books;
}
const findFile = (dir, re) => {
  const f = fs.readdirSync(path.join(stepDir, dir)).filter((x) => re.test(x)).sort();
  if (!f.length) throw new Error('素材が無い: ' + dir);
  return f.map((x) => path.join(stepDir, dir, x));
};
const lines = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/);

const books = loadMacula();
const all = books.flatMap((b) => b.tokens.map((w) => Object.assign(w, { book: b.code })));
const N = all.length;

const R = { scope: 'OT（39書）', generatedFrom: {
  macula: 'Clear-Bible/macula-hebrew WLC/lowfat（コミット 47db250、CC BY 4.0）',
  tahot: 'STEPBible-Data "Translators Amalgamated OT+NT/TAHOT *"（コミット 5de0a47、CC BY 4.0）',
  tvtms: 'STEPBible-Data "Versification/TVTMS"（同、CC BY 4.0）',
  tbesh: 'STEPBible-Data "Lexicons/TBESH"（同、CC BY 4.0）',
}, items: {} };
const item = (key, def, value) => { R.items[key] = { def, value }; };

// ---- 1. 章・節・トークン・語 ----
const wordId = (w) => w.id.slice(0, 12);
const perBook = {};
for (const b of books) {
  perBook[b.code] = {
    name: JA[b.code], chapters: b.chapters, verses: new Set(b.tokens.map((w) => w.verse)).size,
    tokens: b.tokens.length, tokensWithoutText: b.tokens.filter((w) => w.t === '').length,
    words: new Set(b.tokens.map(wordId)).size,
  };
}
const totals = {};
for (const k of ['chapters', 'verses', 'tokens', 'tokensWithoutText', 'words']) totals[k] = sum(CODES.map((c) => perBook[c][k]));
item('totals', 'tokens＝MACULA lowfat の <w>（形態素単位）、words＝xml:id 先頭12字の異なり数（語の束ね）、verses＝ヘブライ語の節番号体系。書ごとの和', totals);

// ---- 2. lemma・Strong・頻度帯 ----
const lkey = (w) => `${w.lang}|${w.lemma}`;           // lemma の単位（ヘブライ語とアラム語は別）
const group = (list, key) => { const m = new Map(); for (const w of list) { const k = key(w); let a = m.get(k); if (!a) m.set(k, a = []); a.push(w); } return m; };
const lemmas = group(all, lkey);
const strongs = new Set(all.flatMap((w) => (w.sx ? w.sx.split('|') : [])));
const pairs = new Set(all.map((w) => `${lkey(w)}\t${w.sx}`));
const BANDS = [['1', 1, 1], ['2-4', 2, 4], ['5-9', 5, 9], ['10-19', 10, 19], ['20-49', 20, 49], ['50-99', 50, 99], ['100+', 100, Infinity]];
const bandOf = (n) => BANDS.find(([, a, b]) => n >= a && n <= b)[0];
const bandTable = (groups, total) => Object.fromEntries(BANDS.map(([name]) => {
  const g = [...groups.values()].filter((a) => bandOf(a.length) === name);
  const t = sum(g.map((a) => a.length));
  return [name, { lemmas: g.length, lemmaPct: pct(g.length, groups.size), tokens: t, tokenPct: pct(t, total) }];
}));
item('lemmaTotals', 'lemmas＝(言語, lemma 属性) の異なり数。lemmaStrings＝言語を分けない lemma 文字列の異なり数。strongNumbers＝strongnumberx の異なり数（「|」で2値のものは分ける）。lemmaStrongPairs＝(lemma, strongnumberx) の組', {
  lemmas: lemmas.size, hebrew: [...lemmas.keys()].filter((k) => k[0] === 'H').length, aramaic: [...lemmas.keys()].filter((k) => k[0] === 'A').length,
  lemmaStrings: new Set(all.map((w) => w.lemma)).size, strongNumbers: strongs.size, lemmaStrongPairs: pairs.size,
  tokensWithoutStrong: all.filter((w) => !w.sx).length,
});
item('lemmaBands', '旧約全体での出現数の帯ごとの lemma 数と、その帯が占めるトークン数・割合（分母は全トークン）', bandTable(lemmas, N));
const lemmaBand = new Map([...lemmas].map(([k, a]) => [k, bandOf(a.length)]));
for (const b of books) {
  const g = group(b.tokens, lkey);
  const s = perBook[b.code];
  s.lemmas = g.size;
  s.strongNumbers = new Set(b.tokens.flatMap((w) => (w.sx ? w.sx.split('|') : []))).size;
  s.lemmaStrongPairs = new Set(b.tokens.map((w) => `${w.lemma}\t${w.sx}`)).size;
  s.lemmaBandsInBook = bandTable(g, b.tokens.length);
  s.tokensByOTBand = Object.fromEntries(BANDS.map(([n]) => [n, 0]));
  for (const w of b.tokens) s.tokensByOTBand[lemmaBand.get(lkey(w))]++;
}

// ---- 3. 動詞と語幹 ----
const verbs = all.filter((w) => w.pos === 'verb');
const stemDist = {}; for (const w of verbs) inc(stemDist, `${w.lang} ${w.stem || '(なし)'}`);
const knownStem = (s) => !/^unknown/.test(s);
const verbStemTable = (key) => {
  const g = group(verbs, key);
  const rows = [...g].map(([k, a]) => {
    const st = {}; for (const w of a) inc(st, w.stem);
    return { key: k, tokens: a.length, stems: sortObj(st), known: Object.keys(st).filter(knownStem).length };
  });
  const byKinds = {}; for (const r of rows) inc(byKinds, String(Object.keys(r.stems).length));
  return { rows, total: rows.length, multi: rows.filter((r) => Object.keys(r.stems).length >= 2), byKinds,
    multiKnownOnly: rows.filter((r) => r.known >= 2).length };
};
const vl = verbStemTable(lkey);
const vp = verbStemTable((w) => `${w.lang}|${w.lemma}|${w.sx}`);
item('verbTokens', 'pos=verb のトークン数', verbs.length);
item('stemDistribution', '動詞の stem 属性ごとのトークン数（H＝ヘブライ語、A＝アラム語。unknown は MACULA の値のまま）', sortObj(stemDist));
const multiSummary = (t) => ({ verbUnits: t.total, multiStem: t.multi.length, multiStemPct: pct(t.multi.length, t.total),
  multiStemKnownOnly: t.multiKnownOnly, byStemKinds: t.byKinds, tokensOfMultiStem: sum(t.multi.map((r) => r.tokens)),
  tokenPctOfVerbs: pct(sum(t.multi.map((r) => r.tokens)), verbs.length) });
item('verbLemmas', '動詞 lemma（言語, lemma）の数と、2つ以上の語幹で現れるもの。multiStemKnownOnly は unknown の語幹を数えない場合', multiSummary(vl));
item('verbLemmaStrongUnits', '同じ集計を (言語, lemma, strongnumberx) で行ったもの（同綴異語を分ける）', multiSummary(vp));
item('verbLemmasWithMultipleStrong', '動詞 lemma のうち strongnumberx を2つ以上持つもの（同綴異語の目安）の数',
  [...group(verbs, lkey).values()].filter((a) => new Set(a.map((w) => w.sx)).size > 1).length);
item('multiStemTop10', '2つ以上の語幹で現れる動詞 lemma の頻度上位10と語幹ごとの回数',
  vl.multi.slice().sort((a, b) => b.tokens - a.tokens).slice(0, 10).map((r) => ({ lang: r.key[0], lemma: r.key.slice(2), tokens: r.tokens, stems: r.stems })));
for (const b of books) {
  const v = b.tokens.filter((w) => w.pos === 'verb');
  const g = group(v, lkey);
  Object.assign(perBook[b.code], { verbTokens: v.length, verbLemmas: g.size,
    verbLemmasMultiStemInBook: [...g.values()].filter((a) => new Set(a.map((w) => w.stem)).size > 1).length });
  const st = {}; for (const w of v) inc(st, `${w.lang} ${w.stem}`); perBook[b.code].stems = sortObj(st);
}

// 目録単位の候補ごとの単位数
const unitCount = (key) => {
  const g = group(all, key);
  const once = [...g.values()].filter((a) => a.length === 1).length;
  return { units: g.size, onceOnly: once, under5: [...g.values()].filter((a) => a.length < 5).length };
};
const stemPart = (w) => (w.pos === 'verb' ? `|${w.stem}` : '');
item('catalogUnits', '語義目録の単位の候補ごとの単位数（全トークン。語幹で分けるのは pos=verb だけ）。onceOnly＝出現1回の単位、under5＝4回以下の単位', {
  'lemma': unitCount(lkey),
  'lemma+stem': unitCount((w) => lkey(w) + stemPart(w)),
  'lemma+strong': unitCount((w) => `${lkey(w)}|${w.sx}`),
  'lemma+strong+stem': unitCount((w) => `${lkey(w)}|${w.sx}${stemPart(w)}`),
});

// ---- 4. 割り当て対象の線引き材料 ----
// 語の中で、後ろに接尾辞以外の文字のある形態素が続くもの＝接頭辞（申命記の実測と同じ定義）
const prefixed = new Set();
for (const ms of group(all, wordId).values()) {
  let later = false;
  for (let i = ms.length - 1; i >= 0; i--) {
    if (later) prefixed.add(ms[i].id);
    if (ms[i].t !== '' && ms[i].morph[0] !== 'S') later = true;
  }
}
const CATS = [
  ['proper', '固有名詞（Np）', (w) => w.morph === 'Np'],
  ['gentilic', '民族名・地名形容（Ng）', (w) => w.morph.startsWith('Ng')],
  ['pronSuffix', '代名詞接尾辞（Sp）', (w) => w.morph.startsWith('Sp')],
  ['article', '冠詞（Td。文字あり・吸収の両方）', (w) => w.morph === 'Td'],
  ['waw', '接続詞 וְ（C）', (w) => w.morph === 'C' && w.lemma === 'וְ'],
  ['prepPrefix', '前置詞・接頭（R・Rd）', (w) => w.morph[0] === 'R' && (w.morph === 'Rd' || prefixed.has(w.id))],
  ['prepSeparate', '前置詞・独立（接頭でない R）', (w) => w.morph[0] === 'R' && w.morph !== 'Rd' && !prefixed.has(w.id)],
  ['negation', '否定（Tn）', (w) => w.morph === 'Tn'],
  ['relative', '関係詞（Tr）', (w) => w.morph === 'Tr'],
  ['objectMarker', '目的語標識（To）', (w) => w.morph === 'To'],
];
const maskOf = (w) => { let m = 0; CATS.forEach(([, , f], i) => { if (f(w)) { if (m) throw new Error('区分が重複: ' + w.id); m = 1 << i; } }); return m; };
for (const w of all) w.mask = maskOf(w);
const catStat = (list) => Object.fromEntries(CATS.map(([k], i) => {
  const a = list.filter((w) => w.mask === 1 << i);
  return [k, { tokens: a.length, pct: pct(a.length, list.length), lemmas: new Set(a.map(lkey)).size }];
}));
item('categories', '線引き候補の区分ごとのトークン数・割合（区分どうしは重ならない）。labels が区分の定義', {
  labels: Object.fromEntries(CATS.map(([k, l]) => [k, l])), stats: catStat(all),
  articleWithText: all.filter((w) => w.morph === 'Td' && w.t !== '').length,
  articleElided: all.filter((w) => w.morph === 'Td' && w.t === '').length,
  otherConjunctions: all.filter((w) => w.morph === 'C' && w.lemma !== 'וְ').length,
  otherSuffixes: all.filter((w) => w.morph[0] === 'S' && !w.morph.startsWith('Sp')).length,
});
const prepTop = [...group(all.filter((w) => w.morph[0] === 'R'), lkey)].map(([k, a]) => ({
  lang: k[0], lemma: k.slice(2), tokens: a.length,
  prefix: a.filter((w) => w.mask === 1 << 5).length, separate: a.filter((w) => w.mask === 1 << 6).length,
})).sort((a, b) => b.tokens - a.tokens).slice(0, 20);
item('prepositionsTop20', '前置詞の lemma 別の回数（接頭／独立）上位20', prepTop);
for (const b of books) perBook[b.code].categories = catStat(b.tokens);

// 候補の組み合わせ（2^10＝1024通り）
const maskTokens = new Map(); for (const w of all) inc0(maskTokens, w.mask);
function inc0(m, k) { m.set(k, (m.get(k) || 0) + 1); }
const lemmaMasks = [...lemmas.values()].map((a) => new Set(a.map((w) => w.mask)));
const comboCache = [];
for (let c = 0; c < 1 << CATS.length; c++) {
  let excl = 0; CATS.forEach((_, i) => { if (c & (1 << i)) excl += maskTokens.get(1 << i) || 0; });
  const remain = lemmaMasks.filter((s) => [...s].some((m) => !(m & c))).length;
  comboCache.push([c, N - excl, pct(N - excl, N), remain]);
}
item('exclusionCombos', '対象外候補の組み合わせごとの [mask, 残る対象トークン数, 全体比%, 残る lemma 数]。mask のビット順は categories.labels の順（bit0＝proper）', comboCache);
const L = (names) => names.reduce((m, n) => m | (1 << CATS.findIndex((c) => c[0] === n)), 0);
const LADDER = [
  ['なし（全トークン）', []],
  ['固有名詞', ['proper']],
  ['＋民族名', ['proper', 'gentilic']],
  ['＋代名詞接尾辞', ['proper', 'gentilic', 'pronSuffix']],
  ['＋冠詞', ['proper', 'gentilic', 'pronSuffix', 'article']],
  ['＋接続詞 וְ（推奨案）', ['proper', 'gentilic', 'pronSuffix', 'article', 'waw']],
  ['＋目的語標識', ['proper', 'gentilic', 'pronSuffix', 'article', 'waw', 'objectMarker']],
  ['＋接頭前置詞', ['proper', 'gentilic', 'pronSuffix', 'article', 'waw', 'objectMarker', 'prepPrefix']],
  ['＋独立前置詞・否定・関係詞（全候補）', CATS.map((c) => c[0])],
];
item('exclusionLadder', '対象外を順に足した場合の残り（exclusionCombos からの抜き出し）', LADDER.map(([label, names]) => {
  const [, tokens, p, lem] = comboCache[L(names)];
  return { label, excluded: names, tokens, pct: p, lemmas: lem };
}));
for (const b of books) {
  const m = L(['proper', 'gentilic', 'pronSuffix', 'article', 'waw']);
  const n = b.tokens.filter((w) => !(w.mask & m)).length;
  perBook[b.code].targetTokensRecommended = n;
}

// ---- 5. TBESH の被覆 ----
const STEMS = "Qal|Niphal|Niph|Piel|Pual|Hiphil|Hiph|Hophal|Hoph|Hithpael|Hithp|Polel|Poel|Poal|Pulal|Polal|Polpal|Pilpel|Pilel|Palel|Poalal|Hithpolel|Hithpoel|Hithpalpel|Hithpalel|Hothpael|Nithpael|Tiphel|Shaphel|Saphel|Ishtaphel|Hishtaphel|P'al|Pe'al|Peal|Peil|P'il|Pael|Aphel|Haphel|Hithp'al|Hithp'il|Hithpeel|Hithpaal|Hithpa'al|Ithp'al|Ithp'el|Ithp'il|Ithpa'al|Ithpael|Ithpeel|Ithpaal|Ithpoel|Ithpolel";
const stemRe = new RegExp(`\\((?:${STEMS})(?![A-Za-z'])`, 'g');
const tbeshRows = lines(findFile('Lexicons', /^TBESH/)[0]).filter((l) => /^H\d{4}[a-z]?\t/.test(l)).map((l) => {
  const f = l.split('\t');
  return { e: f[0].slice(1), hebrew: f[3], verb: /:V/.test(f[5]), meaning: (f[7] || '').trim(),
    stems: new Set([...(f[7] || '').matchAll(stemRe)].map((m) => m[0].slice(1))) };
});
const byE = group(tbeshRows.filter((r) => r.meaning), (r) => r.e);
const byBase = group(tbeshRows.filter((r) => r.meaning), (r) => r.e.replace(/[a-z]$/, ''));
const cons = (s) => s.replace(/[^\u05D0-\u05EA]/g, '').replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ');
const loose = (s) => cons(s).replace(/[וי]/g, ''); // ו・י の有無（完全綴り／欠如綴り）は同じとみなす
const sameSpelling = (rows, lemma) => rows.some((r) => r.hebrew.split(/[,;\/]/).some((h) => loose(h) === loose(lemma)));
// (lemma, strongnumberx) ごとの当たり方。strongnumberx が2値のものは先頭を使う
const hitCache = new Map();
const hitOf = (w) => {
  const sx = w.sx.split('|')[0], k = `${w.lemma}\t${sx}`;
  if (!hitCache.has(k)) {
    const exact = sx ? byE.get(sx) : null, base = sx ? byBase.get(sx.replace(/[a-z]$/, '')) : null;
    let h = { status: 'none', rows: [], differs: false };
    if (exact) h = { status: 'exact', rows: exact, differs: !sameSpelling(exact, w.lemma) };
    else if (base) {
      const same = base.filter((r) => sameSpelling([r], w.lemma));
      h = same.length ? { status: 'baseSame', rows: same, differs: false } : { status: 'baseOther', rows: [], differs: true };
    }
    hitCache.set(k, h);
  }
  return hitCache.get(k);
};
const STATUS = ['exact', 'baseSame', 'baseOther', 'none'];
// lemma の区分は、その lemma で最も多い strongnumberx の当たり方で決める
const makeCover = (tokens) => [...group(tokens, lkey)].map(([k, a]) => {
  const bySx = [...group(a, (w) => w.sx)].sort((x, y) => y[1].length - x[1].length || (x[0] < y[0] ? -1 : 1));
  const main = hitOf(bySx[0][1][0]);
  return { k, a, sx: bySx[0][0] ? bySx[0][0].split('|') : [], status: main.status, differs: main.status === 'exact' && main.differs,
    rows: a.flatMap((w) => hitOf(w).rows) };
});
const cover = makeCover(all);
const coverStat = (list) => {
  const toks = list.flatMap((c) => c.a);
  return Object.fromEntries(STATUS.map((s) => {
    const x = list.filter((c) => c.status === s), t = toks.filter((w) => hitOf(w).status === s).length;
    return [s, { lemmas: x.length, lemmaPct: pct(x.length, list.length), tokens: t, tokenPct: pct(t, toks.length), spellingDiffers: x.filter((c) => c.differs).length }];
  }));
};
const recMask = L(['proper', 'gentilic', 'pronSuffix', 'article', 'waw']);
item('tbeshCoverage', 'TBESH に定義欄が空でない項目があるか。exact＝拡張 Strong（eStrong 列、英字まで一致）、baseSame＝英字を除いた番号が一致し子音字も一致（ו・י の有無は無視）、baseOther＝番号だけ一致して綴りが違う（別の語とみなし、定義ありに数えない）、none＝番号が無い。lemma の区分はその lemma で最も多い strongnumberx で決め、トークンはそれぞれの strongnumberx で数える。spellingDiffers＝exact のうち子音字（ו・י を除く）が lemma と違う lemma 数（目で確かめる対象）', {
  tbeshRows: tbeshRows.length, all: coverStat(cover),
  recommendedTarget: coverStat(makeCover(all.filter((w) => !(w.mask & recMask)))),
  recommendedTargetWithoutPrefixPrep: coverStat(makeCover(all.filter((w) => !(w.mask & (recMask | L(['prepPrefix'])))))),
});
item('tbeshMissingTop30', 'TBESH で定義が当たらない（baseOther・none）lemma の頻度上位30', cover.filter((c) => c.status === 'none' || c.status === 'baseOther').sort((a, b) => b.a.length - a.a.length).slice(0, 30)
  .map((c) => ({ lang: c.k[0], lemma: c.k.slice(2), status: c.status, strong: c.sx.map((s) => 'H' + s).join('|'), pos: [...new Set(c.a.map((w) => w.pos))].join('/'), tokens: c.a.length })));
const vRows = tbeshRows.filter((r) => r.verb);
const verbCover = cover.filter((c) => c.a.some((w) => w.pos === 'verb'));
const stemsOfHit = (c) => new Set(c.rows.flatMap((r) => [...r.stems]));
const multiKeys = new Set(vl.multi.map((r) => r.key));
const multiCover = verbCover.filter((c) => multiKeys.has(c.k));
item('tbeshStemLabels', '定義欄に「(Qal)」「(Hiphil)」などの語幹ラベルがある割合（定義文そのものは読み出さず件数だけ）', {
  verbEntries: vRows.length, verbEntriesWithStemLabel: vRows.filter((r) => r.stems.size).length, pct: pct(vRows.filter((r) => r.stems.size).length, vRows.length),
  verbEntriesWith2PlusLabels: vRows.filter((r) => r.stems.size >= 2).length,
  maculaVerbLemmas: verbCover.length, maculaVerbLemmasWithLabel: verbCover.filter((c) => stemsOfHit(c).size).length,
  maculaMultiStemLemmas: multiCover.length, maculaMultiStemLemmasWith2PlusLabels: multiCover.filter((c) => stemsOfHit(c).size >= 2).length,
});
const statusByKey = new Map(cover.map((c) => [c.k, c.status]));
for (const b of books) {
  const g = group(b.tokens, lkey);
  const s = Object.fromEntries(STATUS.map((x) => [x, 0])); for (const k of g.keys()) s[statusByKey.get(k)]++;
  perBook[b.code].tbeshLemmas = s;
}

// ---- 6. sensenumber・sdbh（件数のみ） ----
for (const b of books) {
  Object.assign(perBook[b.code], { sensenumberTokens: b.tokens.filter((w) => w.sense).length, sdbhTokens: b.tokens.filter((w) => w.sdbh).length });
}
const nSense = all.filter((w) => w.sense).length, nSdbh = all.filter((w) => w.sdbh).length;
item('sensenumber', 'sensenumber 属性を持つトークンの件数と割合（値は読み出さない・出力しない）', { tokens: nSense, pct: pct(nSense, N) });
item('sdbh', 'sdbh 属性を持つトークンの件数と割合（同上）', { tokens: nSdbh, pct: pct(nSdbh, N) });

// ---- 7. アラム語・ケティブ／ケレ ----
for (const b of books) perBook[b.code].aramaicTokens = b.tokens.filter((w) => w.lang === 'A').length;
item('aramaic', 'lang="A" のトークン数', sum(CODES.map((c) => perBook[c].aramaicTokens)));
const tahot = findFile('Translators Amalgamated OT+NT', /^TAHOT/).flatMap(lines).filter((l) => /^\w{3}\.\d+\.\d+/.test(l));
const tahotVerses = new Map(); // "GEN 32:1" → Set("31:55")
const types = {};
for (const c of CODES) Object.assign(perBook[c], { ketivQere: { meaningful: 0, spellingOnly: 0 }, tahotRestored: 0, tahotLxxAdded: 0 });
for (const l of tahot) {
  const [ref, type] = l.split('\t')[0].split('=');
  const m = /^(\w{3})\.(\d+)\.(\d+)(?:\((\d+)\.(\d+)\))?#/.exec(ref);
  if (!m) throw new Error('TAHOT の参照が想定外: ' + ref);
  const code = toCode(m[1]);
  if (!perBook[code]) throw new Error('TAHOT の書が想定外: ' + ref);
  inc(types, type);
  if (/^Q\(K/.test(type)) perBook[code].ketivQere.meaningful++;
  else if (/^Q\(k/.test(type)) perBook[code].ketivQere.spellingOnly++;
  else if (/^Q/.test(type)) throw new Error('Q の型が想定外: ' + type);
  if (/^R/.test(type)) perBook[code].tahotRestored++;
  if (/^X/.test(type)) perBook[code].tahotLxxAdded++;
  if (/^X/.test(type)) continue;
  const hv = `${code} ${m[4] ?? m[2]}:${m[5] ?? m[3]}`;
  if (!tahotVerses.has(hv)) tahotVerses.set(hv, new Set());
  tahotVerses.get(hv).add(`${+m[2]}:${+m[3]}`);
}
const kq = { meaningful: sum(CODES.map((c) => perBook[c].ketivQere.meaningful)), spellingOnly: sum(CODES.map((c) => perBook[c].ketivQere.spellingOnly)) };
item('ketivQere', 'TAHOT の本文種別が Q の行数（語単位）。meaningful＝Q(K)、spellingOnly＝Q(k)', { ...kq, total: kq.meaningful + kq.spellingOnly });

// ---- 8. 節番号（TVTMS、TAHOT と照合、口語訳・文語訳の節と照合） ----
function parseTVTMS() {
  const all_ = lines(findFile('Versification', /^TVTMS/)[0]);
  const s = all_.findIndex((l) => l.startsWith('#DataStart(Condensed)')), e = all_.findIndex((l) => l.startsWith('#DataEnd(Condensed)'));
  if (s < 0 || e < 0) throw new Error('TVTMS の凝縮表が見つからない');
  const map = new Map(), skipped = [];
  const expand = (x) => {
    x = x.replace(/\*+$/, '').trim();
    let m;
    if ((m = /^\w{3}\.(\d+):Title$/.exec(x))) return [`${m[1]}:0`];
    if (x.includes(';')) { // "Num.25:19; 26:1"
      const [a, ...rest] = x.split(';').map((y) => y.trim());
      const parts = [expand(a), ...rest.map((y) => expand(a.slice(0, 4) + y))];
      return parts.every(Boolean) ? parts.flat() : null;
    }
    if (!(m = /^\w{3}\.(\d+):(\d+)(?:\.\d+)?(?:-(\d+))?$/.exec(x))) return null;
    return Array.from({ length: (+(m[3] || m[2])) - +m[2] + 1 }, (_, i) => `${m[1]}:${+m[2] + i}`);
  };
  let book = null, head = null;
  for (let i = s + 1; i < e; i++) {
    const f = all_[i].split('\t').map((x) => x.trim());
    const t = /^\$(\w{3})\./.exec(f[0]);
    if (t) { book = CODES.includes(toCode(t[1])) ? toCode(t[1]) : null; head = f[1] === 'English KJV' ? f.slice(1) : null; continue; }
    if (!book) continue;
    if (f[0] === 'BIBLES') { head = f.slice(1); continue; }
    if (!head || !f[0] || /^TEST/.test(f[0])) continue;
    const h = f[1 + head.indexOf('Hebrew')] || '', en = f[1 + head.indexOf('English KJV')] || '';
    if (!h || /^(Absent|NoVerse)/.test(h)) continue;
    const H = expand(h), E = expand(en);
    if (!H || !E || (H.length !== E.length && H.length > 1 && E.length > 1)) { skipped.push({ book, type: f[0], english: en, hebrew: h }); continue; }
    const add = (hv, ev) => { const k = `${book} ${hv}`; if (!map.has(k)) map.set(k, new Set()); map.get(k).add(ev); };
    if (H.length === E.length) H.forEach((x, j) => add(x, E[j]));
    else H.forEach((x) => E.forEach((y) => add(x, y)));
  }
  return { map, skipped };
}
const tv = parseTVTMS();
const shifts = {}, diffs = [];
const sv = (set) => [...set].sort(cmpV);
for (const b of books) {
  const verses = [...new Set(b.tokens.map((w) => w.verse))].sort(cmpV);
  const list = [];
  for (const v of verses) {
    const key = `${b.code} ${v}`;
    const t = sv(tv.map.get(key) || new Set([v]));
    const h = tahotVerses.get(key);
    if (!h) throw new Error('TAHOT に無い節: ' + key);
    const th = sv(h);
    if (t.join() !== th.join()) diffs.push({ book: b.code, hebrew: v, tvtms: t, tahot: th,
      kind: th.some((x) => x.endsWith(':0')) && t.every((x) => th.includes(x)) ? '表題が1節と同じ節' : '節の区切り位置が違う' });
    // 一覧は、TVTMS の対応に TAHOT の細かい分け（1つのヘブライ語の節が日本語訳の2節に当たる）を足したもの
    const ja = sv(new Set([...t, ...th]));
    if (ja.join() !== v) list.push({ hebrew: v, ja });
  }
  shifts[b.code] = list;
}
if (tahotVerses.size !== totals.verses) throw new Error(`TAHOT の節数 ${tahotVerses.size} が MACULA の ${totals.verses} と違う`);
// 連続する節をまとめる（章と節の差が同じで1節ずつ進むもの）
const label = (x) => (x.endsWith(':0') ? x.replace(/:0$/, ' 表題') : x);
const ranges = (list) => {
  const out = [];
  for (const s of list) {
    const p = out[out.length - 1];
    if (p && s.ja.length === 1 && p.n) {
      const [c, v] = vnum(s.hebrew), [jc, jv] = vnum(s.ja[0]);
      if (c === p.hc && v === p.hv + 1 && jc === p.jc && jv === p.jv + 1 && p.jv > 0) { Object.assign(p, { hv: v, jv, n: p.n + 1 }); continue; }
    }
    const [hc, hv] = vnum(s.hebrew), [jc, jv] = vnum(s.ja[0]);
    out.push({ h0: s.hebrew, j0: s.ja.map(label).join('・'), hc, hv, jc, jv, n: s.ja.length === 1 ? 1 : 0 });
  }
  return out.map((r) => (r.n > 1 ? { hebrew: `${r.h0}-${r.hv}`, ja: `${r.j0}-${r.jv}`, verses: r.n } : { hebrew: r.h0, ja: r.j0, verses: 1 }));
};
const checkJa = (dirName, code, mapped) => {
  const dir = path.join(ROOT, 'public/translations', dirName, code);
  const ja = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
    for (const v of Object.keys(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).verses)) ja.add(`${+f.replace('.json', '')}:${+v}`);
  }
  return { onlyInJa: [...ja].filter((v) => !mapped.has(v)).sort(cmpV), onlyInMapped: [...mapped].filter((v) => !ja.has(v)).sort(cmpV) };
};
const jaCheck = {};
for (const b of books) {
  const changed = new Map(shifts[b.code].map((s) => [s.hebrew, s.ja]));
  const mapped = new Set();
  for (const w of b.tokens) for (const x of changed.get(w.verse) || [w.verse]) if (!x.endsWith(':0')) mapped.add(x);
  const kougo = checkJa('JA1955', b.code, mapped), bungo = checkJa('BUN', b.code, mapped);
  if (kougo.onlyInJa.length || kougo.onlyInMapped.length || bungo.onlyInJa.length || bungo.onlyInMapped.length) jaCheck[b.code] = { JA1955: kougo, BUN: bungo };
  Object.assign(perBook[b.code], { shiftedVerses: shifts[b.code].length });
}
item('verseShifts', 'ヘブライ語の節番号が日本語訳（英語 KJV 系）と違う節。TVTMS の凝縮表を基本に、TAHOT の語単位の参照で分かる細かい分けを足した。表題＝詩篇の表題（日本語訳では1節の前または1節の中）。書ごとに連続範囲でまとめた',
  Object.fromEntries(CODES.filter((c) => shifts[c].length).map((c) => [c, { verses: shifts[c].length, ranges: ranges(shifts[c]) }])));
item('verseShiftTvtmsVsTahot', 'TVTMS の凝縮表と TAHOT の参照が食い違う節（上の一覧は両方を合わせた）', {
  count: diffs.length, byKind: diffs.reduce((o, d) => inc(o, d.kind), {}), list: diffs, tvtmsRowsNotParsed: tv.skipped });
item('verseShiftVsTranslations', '上の対応で写した節番号の集合と、public/translations の口語訳（JA1955）・文語訳（BUN）の節の集合の差（差のある書だけ）。節の有無の照合であり、中身の区切り位置までは確かめていない', jaCheck);

// ---- 9. 語の切れ目が無い箇所 ----
for (const b of books) {
  let n = 0;
  for (let i = 0; i + 1 < b.tokens.length; i++) {
    const a = b.tokens[i], c = b.tokens[i + 1];
    if (a.verse === c.verse && wordId(a) !== wordId(c) && a.after === '') n++;
  }
  perBook[b.code].missingWordBreaks = n;
}
item('missingWordBreaks', '同じ節で、語の最後の形態素の after が空なのに次の語が続く箇所（申命記の実測の96件と同じ定義）', sum(CODES.map((c) => perBook[c].missingWordBreaks)));

R.books = perBook;

// ---- 申命記の既存実測（DEU.json）との照合 ----
const deu = JSON.parse(fs.readFileSync(path.join(OUT, 'DEU.json'), 'utf8')).items;
const d = perBook.DEU, dv = (k) => deu[k].value;
const dt = books[CODES.indexOf('DEU')].tokens;
const dGroups = group(dt, lkey);
const cmp = [
  ['トークン', dv('tokens'), d.tokens], ['文字の無いトークン', dv('tokensElidedArticle'), d.tokensWithoutText], ['語', dv('orthographicWords'), d.words],
  ['節', dv('verses'), d.verses], ['章', dv('chapters'), d.chapters], ['lemma', dv('lemmas'), d.lemmas], ['拡張 Strong', dv('strongnumberx'), d.strongNumbers],
  ['(lemma, Strong)', dv('lemmaStrongPairs'), d.lemmaStrongPairs], ['動詞トークン', dv('verbTokens'), d.verbTokens],
  ...Object.entries(dv('lemmaFrequencyBands')).map(([k, v]) => [`頻度帯 ${k} の lemma`, v, d.lemmaBandsInBook[k].lemmas]),
  ['2語幹以上の動詞', dv('verbLemmasMultiStem').length, group(dt.filter((w) => w.pos === 'verb'), (w) => `${w.lemma}|${w.sx}`).size && [...group(dt.filter((w) => w.pos === 'verb'), (w) => `${w.lemma}|${w.sx}`).values()].filter((a) => new Set(a.map((w) => w.stem)).size > 1).length],
  ['固有名詞', dv('properNouns').tokens, d.categories.proper.tokens], ['代名詞接尾辞', dv('suffixes').byMorph.Sp, d.categories.pronSuffix.tokens],
  ['冠詞（文字あり＋吸収）', dv('prefixes').article + dv('prefixes').articleElided + dv('standaloneParticles').article, d.categories.article.tokens],
  ['接頭の前置詞', dv('prefixes').preposition + dv('prefixes').prepositionWithArticle, d.categories.prepPrefix.tokens],
  ['独立の前置詞', dv('standaloneParticles').preposition, d.categories.prepSeparate.tokens],
  ['sensenumber', dv('sensenumber').tokens, d.sensenumberTokens], ['sdbh', dv('sdbh').tokens, d.sdbhTokens],
  ['ケティブ／ケレ', dv('ketivQere').total, d.ketivQere.meaningful + d.ketivQere.spellingOnly],
  ['節番号のずれ', dv('verseMapping').shiftedCount, d.shiftedVerses], ['語の切れ目なし', 96, d.missingWordBreaks],
].map(([name, before, now]) => ({ name, deu: before, ot: now, same: before === now }));
item('deuComparison', '申命記だけを取り出した値と、既存の hebrew/inventory/DEU.json（語の切れ目は hebrew/README.md）の値の照合', cmp);
if (dGroups.size !== d.lemmas) throw new Error('internal');

// ---- 整合の検査 ----
const assert = (c, m) => { if (!c) throw new Error('検査 FAIL: ' + m); };
assert(totals.tokens === N, 'トークンの和');
assert(sum(Object.values(R.items.lemmaBands.value).map((x) => x.tokens)) === N, '頻度帯のトークンの和');
assert(sum(Object.values(R.items.lemmaBands.value).map((x) => x.lemmas)) === lemmas.size, '頻度帯の lemma の和');
assert(sum(Object.values(stemDist)) === verbs.length, '語幹の和');
for (const [k] of CATS) assert(sum(CODES.map((c) => perBook[c].categories[k].tokens)) === R.items.categories.value.stats[k].tokens, '区分の和 ' + k);
assert(sum(Object.values(types)) === tahot.length, 'TAHOT の行の和');

// ---- Markdown ----
const n = (x) => x.toLocaleString('en-US');
const table = (head, rows) => `| ${head.join(' | ')} |\n| ${head.map((_, i) => (i ? '---:' : '---')).join(' | ')} |\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`;
const bookTable = (head, cells, totalRow) => table(['書', ...head], [...CODES.map((c) => [`${c} ${JA[c]}`, ...cells(perBook[c], c)]), ...(totalRow ? [['**合計**', ...totalRow]] : [])]);
const V = (k) => R.items[k].value;
const bsum = (f) => n(sum(CODES.map((c) => f(perBook[c]))));
const lt = V('lemmaTotals'), bands = V('lemmaBands'), cu = V('catalogUnits'), tc = V('tbeshCoverage'), sl = V('tbeshStemLabels'), cats = V('categories'), vlv = V('verbLemmas'), diffV = V('verseShiftTvtmsVsTahot');
const covered = (x, k) => { const v = x.exact[k] + x.baseSame[k]; return k === 'lemmas' ? n(v) : Math.round(v * 100) / 100; };
const ladder = V('exclusionLadder'), rec = ladder.find((x) => x.label.includes('推奨'));
const md = [];
md.push(`# 旧約39書の棚卸し実測（キュー #964）

このファイルと \`OT.json\` は \`hebrew/tools/inventory-ot.cjs\` の生成物（手で直さない）。各値の数え方の定義は \`OT.json\` の \`def\` にある。**判定はしていない。**末尾の推奨は提案で、決定は本人がする。

素材と出典（すべて CC BY 4.0。データファイルだけを読み、素材側のスクリプトは実行していない。素材はリポジトリに入れていない）：

- MACULA Hebrew Linguistic Datasets, https://github.com/Clear-Bible/macula-hebrew/ （© 2022-2024 Biblica, Inc.、CC BY 4.0）コミット 47db250
- TAHOT・TVTMS・TBESH, Tyndale House Cambridge / STEPBible.org（CC BY 4.0）, https://github.com/STEPBible/STEPBible-Data コミット 5de0a47

**TBESH の定義欄についての注意**：ファイル冒頭に、簡約版の定義は Online Bible の Abridged BDB に基づき「適用する前に Online Bible の許可を得ること」と書かれている（CC BY 4.0 の表示と並んでいる）。この実測は件数だけで定義文は使っていないが、定義文を画面・生成物・下訳の材料に使う前に、権利の扱いを決める必要がある。

## 1. 全体

${table(['項目', '値'], [['章', n(totals.chapters)], ['節（ヘブライ語の節番号）', n(totals.verses)], ['形態素トークン', n(totals.tokens)], ['うち文字の無いトークン', n(totals.tokensWithoutText)], ['語（束ね）', n(totals.words)], ['lemma（言語別）', `${n(lt.lemmas)}（ヘブライ ${n(lt.hebrew)}・アラム ${n(lt.aramaic)}。文字列だけなら ${n(lt.lemmaStrings)}）`], ['拡張 Strong 番号', n(lt.strongNumbers)], ['(lemma, Strong) の組', n(lt.lemmaStrongPairs)]])}
${bookTable(['章', '節', 'トークン', '全体比%', '語', 'lemma', 'Strong', '組'], (b) => [b.chapters, n(b.verses), n(b.tokens), pct(b.tokens, N), n(b.words), n(b.lemmas), n(b.strongNumbers), n(b.lemmaStrongPairs)],
  [totals.chapters, n(totals.verses), n(totals.tokens), 100, n(totals.words), n(lt.lemmas), n(lt.strongNumbers), n(lt.lemmaStrongPairs)])}
書ごとの lemma・Strong・組の合計欄は、旧約全体の異なり数（書ごとの和ではない）。

### 申命記の既存実測との照合

${table(['項目', 'DEU.json', '今回の申命記', '一致'], cmp.map((c) => [c.name, n(c.deu), n(c.ot), c.same ? '○' : '×']))}
## 2. lemma 頻度帯（旧約全体の出現数）

${table(['帯', 'lemma 数', 'lemma 比%', 'トークン数', 'トークン比%'], BANDS.map(([k]) => [k, n(bands[k].lemmas), bands[k].lemmaPct, n(bands[k].tokens), bands[k].tokenPct]))}
書ごとのトークンが、旧約全体のどの帯の lemma か（%）：

${bookTable(BANDS.map((b) => b[0]), (b) => BANDS.map(([k]) => pct(b.tokensByOTBand[k], b.tokens)))}
書の中の出現数で分けた帯ごとの lemma 数は \`OT.json\` の \`books.<書>.lemmaBandsInBook\`。

## 3. 動詞と語幹

動詞トークン ${n(V('verbTokens'))}、動詞 lemma ${n(vlv.verbUnits)}。2つ以上の語幹で現れる lemma は **${n(vlv.multiStem)}（${vlv.multiStemPct}%）**で、動詞トークンの ${vlv.tokenPctOfVerbs}% を占める（unknown の語幹を除くと ${n(vlv.multiStemKnownOnly)}）。(lemma, Strong) 単位では ${n(V('verbLemmaStrongUnits').verbUnits)} のうち ${n(V('verbLemmaStrongUnits').multiStem)}。Strong を2つ以上持つ動詞 lemma（同綴異語の目安）は ${n(V('verbLemmasWithMultipleStrong'))}。

語幹の種類数ごとの動詞 lemma 数：${Object.entries(vlv.byStemKinds).map(([k, v]) => `${k}種 ${n(v)}`).join('、')}。

${table(['語幹（H＝ヘブライ語・A＝アラム語）', 'トークン', '動詞比%'], Object.entries(V('stemDistribution')).map(([k, v]) => [k, n(v), pct(v, V('verbTokens'))]))}
2つ以上の語幹で現れる動詞、頻度上位10：

${table(['lemma', '回数', '語幹ごと'], V('multiStemTop10').map((r) => [`${r.lemma}${r.lang === 'A' ? '（アラム）' : ''}`, n(r.tokens), Object.entries(r.stems).map(([k, v]) => `${k} ${n(v)}`).join('・')]))}
${bookTable(['動詞トークン', '動詞 lemma', '書内で2語幹以上'], (b) => [n(b.verbTokens), n(b.verbLemmas), n(b.verbLemmasMultiStemInBook)], [n(V('verbTokens')), n(vlv.verbUnits), '—'])}
書ごとの語幹分布は \`books.<書>.stems\`。

目録単位の候補ごとの単位数：

${table(['単位', '単位数', '1回だけ', '4回以下'], [['lemma のみ', 'lemma'], ['lemma＋語幹', 'lemma+stem'], ['(lemma, Strong)', 'lemma+strong'], ['(lemma, Strong)＋語幹', 'lemma+strong+stem']].map(([l, k]) => [l, n(cu[k].units), n(cu[k].onceOnly), n(cu[k].under5)]))}
## 4. 割り当て対象の線引き材料

区分ごと（区分どうしは重ならない）：

${table(['区分', 'トークン', '全体比%', 'lemma'], Object.entries(cats.labels).map(([k, l]) => [l, n(cats.stats[k].tokens), cats.stats[k].pct, n(cats.stats[k].lemmas)]))}
冠詞は文字あり ${n(cats.articleWithText)}・吸収（文字なし）${n(cats.articleElided)}。アラム語の限定形語尾も Td として冠詞に数えている。וְ 以外の接続詞（כִּי・אִם 等）は ${n(cats.otherConjunctions)}、代名詞以外の接尾辞（方向の ה 等）は ${n(cats.otherSuffixes)}。

対象外を順に足した場合：

${table(['対象外', '残る対象トークン', '全体比%', '残る lemma'], ladder.map((r) => [r.label, n(r.tokens), r.pct, n(r.lemmas)]))}
全 ${n(V('exclusionCombos').length)} 通りの組み合わせは \`OT.json\` の \`exclusionCombos\`。

前置詞（上位20）：

${table(['lemma', '計', '接頭', '独立'], V('prepositionsTop20').map((r) => [`${r.lemma}${r.lang === 'A' ? '（アラム）' : ''}`, n(r.tokens), n(r.prefix), n(r.separate)]))}
書ごとの区分別割合（%）と、推奨案（固有名詞・民族名・代名詞接尾辞・冠詞・וְ を外す）で残るトークン：

${bookTable(['固有名詞', '民族名', '代名詞接尾辞', '冠詞', 'וְ', '接頭前置詞', '独立前置詞', '否定', '関係詞', '目的語標識', '推奨案の対象'], (b) => [...Object.keys(cats.labels).map((k) => b.categories[k].pct), n(b.targetTokensRecommended)])}
## 5. TBESH の被覆

拡張 Strong 番号（eStrong）で突き合わせた。MACULA と TBESH は接頭辞などの番号の振り方が違い、英字を除いた番号だけの一致は別の語に当たることがある（例：MACULA の וְ＝2050b、TBESH の 2050 は別の語）。このため綴りも一致するものだけを「定義あり」に数えた。

${table(['区分', 'lemma', 'lemma %', 'トークン %'], [['定義あり：完全一致', 'exact'], ['定義あり：番号（英字なし）と綴りが一致', 'baseSame'], ['定義なし：番号だけ一致（別の語）', 'baseOther'], ['定義なし：番号が無い', 'none']].flatMap(([l, k]) => [[`全 lemma／${l}`, n(tc.all[k].lemmas), tc.all[k].lemmaPct, tc.all[k].tokenPct], [`推奨案の対象／${l}`, n(tc.recommendedTarget[k].lemmas), tc.recommendedTarget[k].lemmaPct, tc.recommendedTarget[k].tokenPct]]))}
定義あり（上の2区分の合計）は、全 lemma の ${covered(tc.all, 'lemmas')}（${covered(tc.all, 'lemmaPct')}%、トークン ${covered(tc.all, 'tokenPct')}%）、推奨案の対象の ${covered(tc.recommendedTarget, 'lemmas')}（${covered(tc.recommendedTarget, 'lemmaPct')}%、トークン ${covered(tc.recommendedTarget, 'tokenPct')}%）。定義なしのトークンの大半は接頭辞と接尾辞（TBESH は接頭辞・接尾辞に別の番号 H9000 番台を使う）。推奨案の対象から接頭の前置詞も除くと、定義ありは lemma ${covered(tc.recommendedTargetWithoutPrefixPrep, 'lemmaPct')}%・トークン ${covered(tc.recommendedTargetWithoutPrefixPrep, 'tokenPct')}%。完全一致のうち ${n(tc.all.exact.spellingDiffers)} lemma は、ו・י を除いても綴りが違う（多くは見出し形の違いとみられるが、1件ずつは確かめていない）。

定義なしの頻度上位（全30件は \`tbeshMissingTop30\`）：

${table(['lemma', 'Strong', '品詞', '回数'], V('tbeshMissingTop30').slice(0, 15).map((r) => [r.lemma, r.strong || '—', r.pos, n(r.tokens)]))}
語幹ラベル：TBESH の動詞項目 ${n(sl.verbEntries)} のうち ${n(sl.verbEntriesWithStemLabel)}（${sl.pct}%）に語幹ラベルがある（2種以上は ${n(sl.verbEntriesWith2PlusLabels)}）。MACULA の動詞 lemma ${n(sl.maculaVerbLemmas)} のうちラベルのある項目に当たるのは ${n(sl.maculaVerbLemmasWithLabel)}。2語幹以上の ${n(sl.maculaMultiStemLemmas)} lemma のうち、TBESH 側に2種以上のラベルがあるのは ${n(sl.maculaMultiStemLemmasWith2PlusLabels)}。

## 6. sensenumber・sdbh（件数のみ）

sensenumber の付いたトークン ${n(V('sensenumber').tokens)}（${V('sensenumber').pct}%）、sdbh は ${n(V('sdbh').tokens)}（${V('sdbh').pct}%）。値は読み出さず、成果物に入れていない。

${bookTable(['sensenumber %', 'sdbh %'], (b) => [pct(b.sensenumberTokens, b.tokens), pct(b.sdbhTokens, b.tokens)], [V('sensenumber').pct, V('sdbh').pct])}
## 7. アラム語・ケティブ／ケレ

アラム語 ${n(V('aramaic'))} トークン。ケティブ／ケレ ${n(V('ketivQere').total)} 語（意味の違う Q(K) ${n(V('ketivQere').meaningful)}、綴りだけの Q(k) ${n(V('ketivQere').spellingOnly)}）。MACULA lowfat にはケティブ／ケレを示す属性が無い（申命記の実測で確認）。

${bookTable(['アラム語', 'Q(K)', 'Q(k)', 'TAHOT 復元 R', 'TAHOT 七十人訳の補い X'], (b) => [n(b.aramaicTokens), n(b.ketivQere.meaningful), n(b.ketivQere.spellingOnly), n(b.tahotRestored), n(b.tahotLxxAdded)],
  [n(V('aramaic')), n(V('ketivQere').meaningful), n(V('ketivQere').spellingOnly), bsum((b) => b.tahotRestored), bsum((b) => b.tahotLxxAdded)])}
## 8. 節番号が日本語訳とずれる箇所

「ヘブライ語の番号 → 日本語訳の番号」。詩篇の表題は、日本語訳では1節の前か1節の中にある。

${table(['書', 'ずれる節', '範囲（ヘブライ→日本語訳）'], CODES.filter((c) => shifts[c].length && c !== 'PSA').map((c) => [`${c} ${JA[c]}`, n(shifts[c].length), V('verseShifts')[c].ranges.map((r) => `${r.hebrew}→${r.ja}`).join('、')]))}
### 詩篇（${n(shifts.PSA.length)}節）

${(() => {
  const one = [], two = [], inV1 = [], other = [];
  const byCh = group(shifts.PSA, (s) => vnum(s.hebrew)[0]);
  for (const [c, list] of byCh) {
    const first = list.find((s) => s.hebrew === `${c}:1`);
    if (first && first.ja.join() === `${c}:0` && list.some((s) => s.hebrew === `${c}:3` && s.ja.join() === `${c}:1`)) two.push(c);
    else if (first && first.ja.join() === `${c}:0`) one.push(c);
    else if (first && first.ja.join() === `${c}:0,${c}:1` && list.length === 1) inV1.push(c);
    else other.push(c);
  }
  return `- 表題がヘブライ語の1節を占め、以下の節が1つずれる詩（${one.length}篇）：${one.join(', ')}\n- 表題がヘブライ語の1〜2節を占め、2つずれる詩（${two.length}篇）：${two.join(', ')}\n- 表題がヘブライ語の1節の中にあり、番号はずれない詩（${inV1.length}篇）：${inV1.join(', ')}\n- それ以外（区切り位置の違いを含む。${other.length}篇）：${other.map((c) => `${c}篇（${ranges(byCh.get(c)).map((r) => `${r.hebrew}→${r.ja}`).join('、')}）`).join('、')}`;
})()}

全範囲は \`OT.json\` の \`verseShifts\`。TVTMS の凝縮表と TAHOT の参照が食い違うのは ${n(diffV.count)} 節（${Object.entries(diffV.byKind).map(([k, v]) => `${k} ${v}`).join('、')}）。一覧は両方を合わせた。

### 口語訳・文語訳の節との照合

${Object.keys(jaCheck).length ? table(['書', '訳', '訳にあって対応に無い', '対応にあって訳に無い'], Object.entries(jaCheck).flatMap(([c, v]) => Object.entries(v).filter(([, x]) => x.onlyInJa.length || x.onlyInMapped.length).map(([t, x]) => [c, t, x.onlyInJa.join(' ') || '—', x.onlyInMapped.join(' ') || '—']))) : '全39書で一致した。\n'}
「対応にあって訳に無い」は訳の JSON にその番号の節が無いもの（前後の節にまとめられていると見られるが、本文の中身は確かめていない）。詩篇47:10は、口語訳が KJV 系の47:9を2節に分けている。この照合は節の有無だけで、同じ番号の中の区切り位置の違いは確かめていない。

## 9. 語の切れ目が無い箇所

素材の \`after\` が空なのに次の語が続く箇所は ${n(V('missingWordBreaks'))} 件。

${bookTable(['件数', 'ずれる節'], (b) => [n(b.missingWordBreaks), n(b.shiftedVerses)], [n(V('missingWordBreaks')), bsum((b) => b.shiftedVerses)])}
## 10. 線引きの推奨（提案。決定は本人）

**目録単位：(lemma, Strong) を見出しにし、動詞はその下を語幹で分ける（lemma＋語幹、同綴異語は分ける）。**
- 2つ以上の語幹で現れる動詞 lemma は ${vlv.multiStemPct}% だが、動詞トークンの ${vlv.tokenPctOfVerbs}% がそこに集まる。lemma だけの単位では、頻度の高い動詞で語幹による意味の違いが1つの見出しに混ざる。
- 増える単位は (lemma, Strong) ${n(cu['lemma+strong'].units)} → 語幹つき ${n(cu['lemma+strong+stem'].units)}（＋${n(cu['lemma+strong+stem'].units - cu['lemma+strong'].units)}）。
- lemma の文字列だけでは同綴異語が混ざる（Strong を2つ以上持つ動詞 lemma ${n(V('verbLemmasWithMultipleStrong'))}）。ただし Strong の英字は語の違いと用法の違いの両方を含みうるので、分け方は目録を作るときに個別に確認が要る。

**割り当て対象：固有名詞・民族名・代名詞接尾辞・冠詞・接続詞 וְ を対象外にする。前置詞・否定・関係詞は対象に残す。**
- 残る対象は ${n(rec.tokens)} トークン（全体の ${rec.pct}%）、lemma ${n(rec.lemmas)}。
- 外す5区分は、語義の選択ではなく形態の情報（人称・性・数、冠詞の有無、固有名）で読みが決まるものが大半。
- 前置詞（בְּ・לְ・מִן 等）は文の読みを左右するので残す。外した場合の数は上の表にある。
- וְ も文のつながりを担うが、用法の区別は語義というより構文の判定になる。語義目録とは別の扱いにするかは本人の判断。
`);
const mdText = md.join('\n');
const jsonText = JSON.stringify(R, (k, v) => v, 1) + '\n';

// ---- 残渣検査：マークアップ断片・属性文字列・意味領域の値の混入 ----
const residue = [];
for (const [name, text] of [['OT.json', jsonText], ['OT.md', mdText]]) {
  const bad = text.replace(/books\.<書>/g, '').match(/<\/?[A-Za-z][^>\n]{0,60}>|&(?:amp|lt|gt|quot|nbsp);|\b(?:sensenumber|sdbh|lexdomain|coredomain|contextualdomain|strongnumberx|lemma|morph)=\\?"|\uFFFD/g) || [];
  // def の文中の「<w>」は素材の要素名の説明
  for (const b of bad) if (b !== '<w>') residue.push(`${name}: ${b}`);
  const tokens = new Set(text.split(/[^0-9]+/).filter((x) => x.length >= 6));
  for (const v of forbidden) if (tokens.has(v)) residue.push(`${name}: 意味領域の値 ${v}`);
}
assert(!residue.length, '残渣 ' + residue.slice(0, 10).join(' / '));

if (CHECK) {
  const same = fs.readFileSync(path.join(OUT, 'OT.json'), 'utf8') === jsonText && fs.readFileSync(path.join(OUT, 'OT.md'), 'utf8') === mdText;
  console.log(same ? 'PASS 再生成結果と一致' : 'FAIL 再生成結果と一致しない');
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(path.join(OUT, 'OT.json'), jsonText);
fs.writeFileSync(path.join(OUT, 'OT.md'), mdText);
console.log(`書き出し: hebrew/inventory/OT.json・OT.md。残渣 0（照合した意味領域の値 ${forbidden.size} 種）`);
console.log(cmp.filter((c) => !c.same));
