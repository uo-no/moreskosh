#!/usr/bin/env node
'use strict';
// 赤版・申命記の棚卸し実測（キュー #684 段階0）
//
//   node hebrew/tools/inventory-deu.cjs --macula <WLC/lowfat> --tahot <TAHOT Gen-Deu の .txt> \
//        --tvtms <TVTMS の .txt> [--cherith <sources/Cherith/glosses/wlc-gloss.tsv>]
//
// 出力：hebrew/inventory/DEU.json（数えた値）と hebrew/inventory/DEU.md（表）。
// 数え方の定義は各項目の "def" に書く。推測で埋めた値はない。
const fs = require('fs');
const path = require('path');
const { BOOK, CHAPTERS, loadMacula, parseRef, parseTVTMS } = require('./lib.cjs');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula'), tahotFile = opt('--tahot'), tvtmsFile = opt('--tvtms'), cherithFile = opt('--cherith');
if (!maculaDir || !tahotFile || !tvtmsFile) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, '..', 'inventory');

const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; return o; };
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
const pct = (a, b) => Math.round((a / b) * 10000) / 100;

const chapters = loadMacula(maculaDir);
const all = [];
const perChapter = {};
const verses = new Set();
let compounds = 0;
chapters.forEach((ch, i) => {
  perChapter[i + 1] = ch.ws.length;
  compounds += ch.compounds;
  for (const w of ch.ws) { all.push(w); const r = parseRef(w.ref); verses.add(`${r.chapter}:${r.verse}`); }
});
const versesPerChapter = {};
for (const v of verses) inc(versesPerChapter, v.split(':')[0]);

// 語（wordId＝xml:id の先頭12字）ごとに形態素をまとめる
const words = new Map();
for (const w of all) {
  const k = w['xml:id'].slice(0, 12);
  if (!words.has(k)) words.set(k, []);
  words.get(k).push(w);
}

const R = { book: BOOK, generatedFrom: {}, items: {} };
const item = (key, def, value) => { R.items[key] = { def, value }; };

// ---- 1. トークン数・節数・章数 ----
const elided = all.filter((w) => w['#text'] === '');
item('tokens', 'MACULA lowfat の <w> 要素の数（形態素単位。前置詞に吸収された冠詞 ה を空の要素として含む）', all.length);
item('tokensElidedArticle', '本文に文字の無い <w>（xml:id が「ה」で終わる。前置詞＋冠詞 בַּ 等で吸収された冠詞）', elided.length);
item('tokensWithText', '文字のある <w>', all.length - elided.length);
item('orthographicWords', 'wordId（xml:id の先頭12字＝書・章・節・語番号）の異なり数。マケフ（־）で結ばれた語は別の語として数える', words.size);
item('verses', '<milestone unit="verse"> の数（ヘブライ語の節番号体系）', verses.size);
item('chapters', 'ファイル（章）の数', chapters.length);
item('tokensPerChapter', '章ごとの <w> の数', perChapter);
item('versesPerChapter', '章ごとの節の数（ヘブライ語の節番号体系）', versesPerChapter);
const batches = [[1, 4], [5, 10], [11, 16], [17, 23], [24, 28], [29, 34]];
item('tokensPerBatchPlan', '工程案の6バッチ（章の範囲）ごとの <w> の数（工程案の表は Cherith グロス表の行数で数えたもの）',
  Object.fromEntries(batches.map(([a, b]) => {
    let n = 0; for (let c = a; c <= b; c++) n += perChapter[c];
    return [`${a}-${b}`, n];
  })));

// 複合固有名詞（<c> でまとめられ、語ごとに <w> が分かれるもの）
const compoundList = [];
{
  const byC = new Map();
  for (const w of all) if (w['#c']) { if (!byC.has(w['#c'])) byC.set(w['#c'], []); byC.get(w['#c']).push(w); }
  for (const [, ws] of byC) compoundList.push({ verse: ws[0].ref.split('!')[0], name: ws[0].unicode, tokens: ws.map((w) => w['xml:id']) });
}
item('compoundProperNames', '<c> 要素（複合固有名詞）の数と一覧。名前全体が1つの unicode 値で、語ごとに <w> が分かれる',
  { cElements: compounds, groups: compoundList.length, extraTokens: compoundList.reduce((s, c) => s + c.tokens.length - 1, 0),
    list: compoundList.map((c) => ({ ref: c.verse, name: c.name, tokens: c.tokens.length })) });

// Cherith グロス表との照合
if (cherithFile) {
  const rows = fs.readFileSync(cherithFile, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('05'));
  const cv = {}; for (const l of rows) inc(cv, l.slice(0, 8));
  const mv = {}; for (const w of all) inc(mv, w['xml:id'].slice(1, 9));
  const diffs = [];
  for (const v of new Set([...Object.keys(cv), ...Object.keys(mv)])) {
    if ((cv[v] || 0) !== (mv[v] || 0)) diffs.push({ verse: `${+v.slice(2, 5)}:${+v.slice(5, 8)}`, macula: mv[v] || 0, cherith: cv[v] || 0 });
  }
  diffs.sort((a, b) => a.verse.localeCompare(b.verse, 'en', { numeric: true }));
  item('cherithComparison', 'Cherith グロス表（macula-hebrew/sources/Cherith/glosses/wlc-gloss.tsv）の申命記の行数（ID が 05 で始まる行）と、節ごとの件数の差',
    { cherithRows: rows.length, cherithEmptySurface: rows.filter((l) => l.split('\t')[1] === '').length,
      maculaTokens: all.length, difference: all.length - rows.length, versesWithDifference: diffs });
}

// ---- 2. lemma・拡張 Strong 番号 ----
const lemmaCount = {}, strongCount = {}, pairCount = {}, lemmaStrongs = {}, strongLemmas = {};
for (const w of all) {
  inc(lemmaCount, w.lemma);
  const s = w.strongnumberx ? 'H' + w.strongnumberx : '(なし)';
  inc(strongCount, s);
  inc(pairCount, `${w.lemma}\t${s}`);
  (lemmaStrongs[w.lemma] ||= new Set()).add(s);
  (strongLemmas[s] ||= new Set()).add(w.lemma);
}
item('lemmas', 'lemma 属性の異なり数（全 <w>）', Object.keys(lemmaCount).length);
item('strongnumberx', 'strongnumberx 属性の異なり数（属性の無い <w> は数えない）', Object.keys(strongCount).filter((k) => k !== '(なし)').length);
item('tokensWithoutStrongnumberx', 'strongnumberx 属性の無い <w> の数と内訳（class/type）', (() => {
  const o = {}; for (const w of all) if (!w.strongnumberx) inc(o, `${w.class}/${w.type || ''}`); return { total: all.filter((w) => !w.strongnumberx).length, byClassType: o };
})());
item('lemmaStrongPairs', '(lemma, strongnumberx) の組の異なり数', Object.keys(pairCount).length);
item('lemmasWithMultipleStrong', '2つ以上の strongnumberx を持つ lemma（件数と一覧）', (() => {
  const l = Object.entries(lemmaStrongs).filter(([, s]) => s.size > 1).map(([k, s]) => ({ lemma: k, strongs: [...s].sort(), tokens: lemmaCount[k] }));
  l.sort((a, b) => b.tokens - a.tokens); return { count: l.length, list: l };
})());
item('strongsWithMultipleLemma', '2つ以上の lemma を持つ strongnumberx（件数と一覧）', (() => {
  const l = Object.entries(strongLemmas).filter(([k, s]) => s.size > 1 && k !== '(なし)').map(([k, s]) => ({ strong: k, lemmas: [...s].sort(), tokens: strongCount[k] }));
  l.sort((a, b) => b.tokens - a.tokens); return { count: l.length, list: l };
})());
item('lemmaFrequencyBands', 'lemma の申命記内出現数の帯ごとの lemma 数（全 <w>）', (() => {
  const bands = { '1': 0, '2-4': 0, '5-9': 0, '10-19': 0, '20-49': 0, '50-99': 0, '100+': 0 };
  for (const n of Object.values(lemmaCount)) {
    const b = n === 1 ? '1' : n < 5 ? '2-4' : n < 10 ? '5-9' : n < 20 ? '10-19' : n < 50 ? '20-49' : n < 100 ? '50-99' : '100+';
    bands[b]++;
  }
  return bands;
})());
item('topLemmas', '出現数の多い lemma 上位30（lemma・pos・数）', Object.entries(lemmaCount).sort((a, b) => b[1] - a[1]).slice(0, 30)
  .map(([l, n]) => ({ lemma: l, pos: [...new Set(all.filter((w) => w.lemma === l).map((w) => w.pos))].join('/'), tokens: n })));

// ---- 3. 語幹 ----
const verbs = all.filter((w) => w.pos === 'verb');
const stemDist = {}; for (const w of verbs) inc(stemDist, w.stem || '(なし)');
item('verbTokens', 'pos が verb の <w> の数', verbs.length);
item('stemDistribution', '動詞（pos=verb）の stem 属性ごとの <w> の数。"unknown: v"・"unknown: u" は MACULA の値のまま（morph の2文字目はそれぞれ v・u）', sortObj(stemDist));
const verbLemmaStems = {};
for (const w of verbs) (verbLemmaStems[`${w.lemma}\t${w.strongnumberx}`] ||= {})[w.stem] = ((verbLemmaStems[`${w.lemma}\t${w.strongnumberx}`] || {})[w.stem] || 0) + 1;
item('verbLemmasByStemCount', '動詞の (lemma, strongnumberx) ごとに、申命記内で現れる語幹の種類数で分けた数', (() => {
  const o = {}; for (const s of Object.values(verbLemmaStems)) inc(o, String(Object.keys(s).length)); return { verbLemmas: Object.keys(verbLemmaStems).length, byStemKinds: o };
})());
item('verbLemmasMultiStem', '申命記内で2つ以上の語幹で現れる動詞（lemma・Strong・語幹ごとの数）。出現数順', Object.entries(verbLemmaStems)
  .filter(([, s]) => Object.keys(s).length > 1)
  .map(([k, s]) => ({ lemma: k.split('\t')[0], strong: 'H' + k.split('\t')[1], stems: sortObj(s), tokens: Object.values(s).reduce((a, b) => a + b, 0) }))
  .sort((a, b) => b.tokens - a.tokens));

// ---- 4. 品詞・形態素種別 ----
const posD = {}, classD = {}, typeD = {}, morphHead = {};
for (const w of all) {
  inc(posD, w.pos); inc(classD, w.class); inc(typeD, w.type || '(なし)');
  const m = w.morph; inc(morphHead, /^[VNASPT]/.test(m) ? m.slice(0, 2) : m.slice(0, m[0] === 'R' && m[1] === 'd' ? 2 : 1));
}
item('pos', 'pos 属性ごとの <w> の数', sortObj(posD));
item('class', 'class 属性ごとの <w> の数', sortObj(classD));
item('type', 'type 属性ごとの <w> の数', sortObj(typeD));
item('morphHead', 'morph の先頭（品詞＋下位分類の2字。C・D・R は1字、Rd は2字）ごとの <w> の数（OSHB の形態コード）', sortObj(morphHead));

// ---- 5. 接頭辞・接尾辞・固有名詞 ----
const prefix = { conjunction: 0, preposition: 0, prepositionWithArticle: 0, article: 0, articleElided: 0, interrogativeHe: 0, relativeShe: 0, other: {} };
const standalone = { conjunction: 0, preposition: 0, article: 0 };
for (const [, ms] of words) {
  ms.forEach((w, i) => {
    const last = i === ms.length - 1;
    // 語の中で、後ろに文字のある形態素が続くもの＝接頭辞
    const hasLaterText = ms.slice(i + 1).some((x) => x['#text'] !== '');
    const isSuffix = w.morph[0] === 'S';
    const m = w.morph;
    if (isSuffix) return;
    const lex = !last && hasLaterText && !(i === ms.length - 1);
    if (m === 'C') { if (lex && isPrefixPos(ms, i)) prefix.conjunction++; else standalone.conjunction++; }
    else if (m === 'R') { if (lex && isPrefixPos(ms, i)) prefix.preposition++; else standalone.preposition++; }
    else if (m === 'Rd') { prefix.prepositionWithArticle++; }
    else if (m === 'Td') { if (w['#text'] === '') prefix.articleElided++; else if (lex && isPrefixPos(ms, i)) prefix.article++; else standalone.article++; }
    else if (m === 'Ti' && lex && isPrefixPos(ms, i)) prefix.interrogativeHe++;
    else if (m === 'Tr' && lex && isPrefixPos(ms, i)) prefix.relativeShe++;
    else if (lex && isPrefixPos(ms, i)) inc(prefix.other, m);
  });
}
// 接頭辞：その形態素の後ろに、接尾辞以外の文字のある形態素（語の本体）が続くこと
function isPrefixPos(ms, i) { return ms.slice(i + 1).some((x) => x['#text'] !== '' && x.morph[0] !== 'S'); }
item('prefixes', '接頭辞のトークン数。定義：同じ wordId の中で、後ろに接尾辞以外の文字のある形態素が続く形態素。C＝接続詞、R＝前置詞、Rd＝前置詞（冠詞を吸収した形。必ず語頭）、Td＝冠詞（文字あり）、articleElided＝吸収されて文字の無い冠詞、Ti＝疑問の ה、Tr＝関係詞 שֶׁ。other はそれ以外の morph', prefix);
item('standaloneParticles', '接頭辞でない（独立した語、またはマケフで結ばれた別の語として現れる）接続詞・前置詞・冠詞のトークン数', standalone);
const suf = {}; for (const w of all) if (w.morph[0] === 'S') inc(suf, w.morph.slice(0, 2));
item('suffixes', '接尾辞のトークン数（morph が S で始まる <w>）。Sp＝代名詞接尾辞、Sd＝方向の ה、Sn＝付加の נ、Sh＝付加の ה', { total: Object.values(suf).reduce((a, b) => a + b, 0), byMorph: sortObj(suf) });
const spLemma = {}, spStrong = {}; for (const w of all) if (w.morph.startsWith('Sp')) { inc(spLemma, w.lemma); inc(spStrong, 'H' + w.strongnumberx); }
item('pronominalSuffixLemma', '代名詞接尾辞（Sp）の lemma と strongnumberx の内訳（lemma は人称によらず הוּא が付く等、目録の単位に関わる事実）', { lemma: sortObj(spLemma), strongnumberx: sortObj(spStrong) });
const proper = all.filter((w) => w.morph === 'Np');
const gentilic = all.filter((w) => w.morph.startsWith('Ng'));
item('properNouns', '固有名詞のトークン数（morph が Np）と lemma の異なり数。type=proper の数も併記', {
  tokens: proper.length, lemmas: new Set(proper.map((w) => w.lemma)).size, typeProper: all.filter((w) => w.type === 'proper').length });
item('gentilicNouns', '民族名・地名形容（morph が Ng、type=gentilic）のトークン数と lemma の異なり数', { tokens: gentilic.length, lemmas: new Set(gentilic.map((w) => w.lemma)).size });

// ---- 6. sensenumber・意味領域（件数の報告のみ。値は成果物に入れない） ----
const nSense = all.filter((w) => w.sensenumber !== undefined).length;
const nSdbh = all.filter((w) => w.sdbh !== undefined).length;
const withText = all.filter((w) => w['#text'] !== '');
item('sensenumber', 'sensenumber 属性を持つ <w> の数と割合（分母は全 <w>、および文字のある <w>）', {
  tokens: nSense, pctOfAll: pct(nSense, all.length), pctOfWithText: pct(nSense, withText.length),
  byPos: sortObj(all.filter((w) => w.sensenumber !== undefined).reduce((o, w) => inc(o, w.pos), {})) });
item('sdbh', '参考：sdbh 属性（SDBH の語義コード）を持つ <w> の数と割合（分母は全 <w>）', { tokens: nSdbh, pctOfAll: pct(nSdbh, all.length) });

// ---- 7. TAHOT の異読 ----
{
  const lines = fs.readFileSync(tahotFile, 'utf8').split(/\r?\n/).filter((l) => /^Deu\./.test(l));
  const byType = {}, qk = [], x = [];
  let meaningVar = 0, spellingVar = 0;
  for (const l of lines) {
    const f = l.split('\t');
    const [ref, type] = f[0].split('=');
    inc(byType, type);
    if (/^Q/.test(type)) qk.push({ ref, type, hebrew: f[1], ketiv: f[6] || f[7] || '' });
    if (/^X/.test(type)) x.push(ref);
    if (f[6]) meaningVar++;
    if (f[7]) spellingVar++;
  }
  item('tahotRows', 'TAHOT（Gen-Deu ファイル）の申命記の行数（ヘブライ語の語単位。接頭辞・接尾辞は同じ行に入る）', lines.length);
  item('tahotTextType', 'TAHOT の本文種別ごとの行数（L＝レニングラード写本、Q＝ケレ〈括弧内の K/k がケティブ。大文字は意味の違う異読、小文字は綴りだけの違い〉、X＝七十人訳に基づき BHS の欄外から補った語、括弧内のその他の文字は異読の出典）', sortObj(byType));
  item('ketivQere', 'ケティブ／ケレ：本文種別が Q で始まる行（TAHOT は本文にケレを採り、ケティブを異読として持つ）', {
    total: qk.length, meaningful_QK: qk.filter((r) => r.type.startsWith('Q(K')).length, spellingOnly_Qk: qk.filter((r) => r.type.startsWith('Q(k')).length,
    list: qk.map((r) => ({ ref: r.ref, type: r.type })) });
  item('lxxAdditions', 'TAHOT の X 行（七十人訳に基づく補い。WLC／MACULA には無い語）', { total: x.length, refs: x });
  item('tahotVariantColumns', 'TAHOT の「Meaning Variants」欄・「Spelling Variants」欄が空でない行の数', { meaningVariants: meaningVar, spellingVariants: spellingVar });
}
item('maculaKetivQere', 'MACULA lowfat にケティブ／ケレを示す属性があるか（<w> の属性名を全件で確認）', (() => {
  const names = new Set(); for (const w of all) Object.keys(w).forEach((k) => names.add(k));
  return { attributeNames: [...names].filter((k) => !k.startsWith('#')).sort(), hasKetivQereAttribute: [...names].some((k) => /ketiv|qere|kethiv|qr/i.test(k)) };
})());

// ---- 8. 節番号の対応（TVTMS） ----
{
  const { map, blocks } = parseTVTMS(tvtmsFile);
  const full = {}; for (const v of verses) full[v] = map[v] || v;
  // 日本語訳（口語訳・文語訳）の節の集合と照合
  const checkJa = (dir) => {
    const ja = new Set();
    for (let c = 1; c <= CHAPTERS; c++) {
      const j = JSON.parse(fs.readFileSync(path.join(dir, String(c) + '.json'), 'utf8'));
      Object.keys(j.verses).forEach((v) => ja.add(`${c}:${v}`));
    }
    const mapped = new Set(Object.values(full));
    return { jaVerses: ja.size, mappedVerses: mapped.size, onlyInJa: [...ja].filter((v) => !mapped.has(v)), onlyInMapped: [...mapped].filter((v) => !ja.has(v)) };
  };
  item('verseMapping', 'ヘブライ語の節番号 → 日本語訳（英語 KJV 系）の節番号。TVTMS の凝縮表（$Deu.… の塊）の English KJV 列と Hebrew 列から作成し、ずれる節だけを挙げる。日本語訳との照合は public/translations の JA1955（口語訳）・BUN（文語訳）の節の集合との一致', {
    tvtmsBlocks: blocks.map((b) => ({ title: b.title, rows: b.rows.map((r) => r.join(' | ')) })),
    shifted: Object.fromEntries(Object.entries(map).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))),
    shiftedCount: Object.keys(map).length,
    ranges: [
      { hebrew: '13:1', ja: '12:32' }, { hebrew: '13:2-19', ja: '13:1-18' },
      { hebrew: '23:1', ja: '22:30' }, { hebrew: '23:2-26', ja: '23:1-25' },
      { hebrew: '28:69', ja: '29:1' }, { hebrew: '29:1-28', ja: '29:2-29' },
    ].filter((r) => { // 実データと照合して、書いた範囲が map と一致するものだけ残す（不一致なら止める）
      const ex = (s) => { const [c, v] = s.split(':'); const [a, b] = v.split('-').map(Number); return Array.from({ length: (b || a) - a + 1 }, (_, i) => `${c}:${a + i}`); };
      const h = ex(r.hebrew), j = ex(r.ja);
      h.forEach((x, i) => { if (map[x] !== j[i]) throw new Error(`範囲の記述が TVTMS と合わない: ${x}`); });
      return true;
    }),
    greekOnly: '5:17-18（十戒の殺人・姦淫の順）と 14:14-29（14:15 の有無）は Greek 列だけが違う。英語・ヘブライ語・日本語訳は同じ番号',
    checkJA1955: checkJa(path.join(ROOT, 'public/translations/JA1955/DEU')),
    checkBUN: checkJa(path.join(ROOT, 'public/translations/BUN/DEU')),
  });
  // TAHOT の「英語(ヘブライ語)」参照との照合
  const lines = fs.readFileSync(tahotFile, 'utf8').split(/\r?\n/).filter((l) => /^Deu\./.test(l));
  const tahotPairs = new Map();
  for (const l of lines) {
    const m = /^Deu\.(\d+)\.(\d+)(?:\((\d+)\.(\d+)\))?#/.exec(l);
    const eng = `${m[1]}:${m[2]}`, heb = m[3] ? `${m[3]}:${m[4]}` : eng;
    tahotPairs.set(heb, eng);
  }
  const mism = [...tahotPairs].filter(([h, e]) => (map[h] || h) !== e);
  item('verseMappingVsTahot', 'TAHOT の参照「英語の節(ヘブライ語の節)」と上の対応表の照合（TAHOT に出る全節）', { tahotVerses: tahotPairs.size, mismatches: mism });
}

R.generatedFrom = {
  macula: 'Clear-Bible/macula-hebrew WLC/lowfat/05-Deu-*-lowfat.xml',
  tahot: 'STEPBible/STEPBible-Data "Translators Amalgamated OT+NT/TAHOT Gen-Deu …"',
  tvtms: 'STEPBible/STEPBible-Data "Versification/TVTMS …"',
  cherith: cherithFile ? 'Clear-Bible/macula-hebrew sources/Cherith/glosses/wlc-gloss.tsv' : null,
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'DEU.json'), JSON.stringify(R, null, 2) + '\n');
console.log('書き出し: hebrew/inventory/DEU.json');
for (const [k, v] of Object.entries(R.items)) {
  const s = typeof v.value === 'object' ? JSON.stringify(v.value) : String(v.value);
  console.log(k.padEnd(28), s.length > 200 ? s.slice(0, 200) + '…' : s);
}
