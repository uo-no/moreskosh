#!/usr/bin/env node
/**
 * build-static-pages.cjs — #214 静的ページ生成 Phase 1
 *
 * 語ページ（NGSD の全見出し語 × JA/EN/ES/SV）と章ページ（260章 × JA/EN/ES）を、JS なしで読める静的 HTML として
 * words/{lang}/word/{Strong}/index.html ・ public/{lang}/book/{BOOK}/{chapter}/index.html に書き出す。
 * words/ は第2の Pages プロジェクト（moreskosh-words）の公開ルート。語ページの URL は本体のままで、
 * public/_worker.js が /{ja,en,es,sv}/word/* を中継する（1サイト 20,000 ファイルの上限を避けるため。キュー #408 方式A）。
 * public/sitemap-pastel.xml（PasteL の箇所別ページ。#913）も生成する。
 * あわせて public/sitemap-pages-{ja,en,sv}.xml を生成する（sitemap.xml は index 形式で ja だけを載せる。#906。sitemap-core.xml は既存 URL 群）。
 *
 * 語ページの出どころは NGSD データ（assets/data/igsd/index.json・lemmas/*.json・sense-map-gi.json）。キュー #408。
 * 章ページの「頻出語」は #214 の 385 語のまま（CHAPTER_WORDS）。語ページの無い語はリンクにしない。
 *
 * 方針（L-0）:
 *  - 入力は既存データの読み取りのみ。訳文・定義文を創作しない。データに無い項目はブロックごと省略する。
 *  - 日本語の語ページの冒頭の一文・title・description・「関連する語」は #905（回数の丸めと JSON-LD は #909）。数字と語義名はデータから組み立てる。
 *  - 決定的：同じ入力からは同じ出力（時刻・乱数を使わない）。再実行で差分が出ないこと。
 *  - 依存なし Node。実行: node scripts/build-static-pages.cjs [--check]（--check は書き込まず差分があれば exit 1）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const WORDS = path.join(ROOT, 'words'); // 語ページの公開ルート（public の外）
const ORIGIN = 'https://moreskosh.com';
/* es（スペイン語）は #722 で全面非公開（眠らせて残す）：生成も sitemap・hreflang への掲載もしない。既存の words/es・public/es の生成物は消さない。
   復活するときは下の2行へ 'es' を戻して再生成する（T.es・CREDITS.es・MORPH.es ほかは残してある）。 */
const LANGS = ['ja', 'en']; // 章ページ・既存語ページの hreflang 集合（#441 で sv の語ページを追加したが、他言語の生成物は変えない）
const WORD_LANGS = ['ja', 'en', 'sv']; // 語ページの言語（sv は #441。章ページは sv 無し）
const CHECK = process.argv.includes('--check');

require(path.join(PUB, 'assets/js/translit.js'));
require(path.join(PUB, 'app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const translit = globalThis.Translit.of;
require(path.join(PUB, 'app/compare/compare-data.js'));   /* #920：用例の分布の引き当て・表示名（FishGate と同じ規則） */
const CD = globalThis.CompareData;

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nfc = (s) => String(s).normalize('NFC');

/* ───────── 章ページの「頻出語」に使う 385 語（#214 の集合を固定。章ページの内容を変えないため） ───────── */
const CHAPTER_WORDS = ('G18, G25, G26, G27, G32, G38, G40, G71, G80, G129, G139, G142, G154, G165, G166, G190, G191, G225, G235, G243, G266, G281, G302, G305, G342, G386, G435, G444, G450, G455, G458, G499, G500, G541, G565, G575, G599, G602, G603, G611, G615, G622, G629, G630, G646, G649, G652, G720, G725, G728, G733, G740, G746, G749, G756, G766, G782, G863, G906, G907, G908, G932, G935, G991, G1063, G1080, G1093, G1096, G1097, G1122, G1125, G1135, G1140, G1161, G1162, G1163, G1167, G1174, G1188, G1209, G1223, G1242, G1247, G1248, G1249, G1320, G1321, G1325, G1342, G1343, G1347, G1352, G1380, G1381, G1391, G1392, G1401, G1410, G1411, G1417, G1427, G1437, G1453, G1466, G1484, G1487, G1492, G1495, G1504, G1515, G1519, G1520, G1525, G1535, G1537, G1538, G1544, G1563, G1577, G1589, G1680, G1699, G1722, G1753, G1785, G1799, G1831, G1849, G1854, G1860, G1905, G1909, G1967, G1985, G2033, G2041, G2054, G2064, G2065, G2078, G2087, G2089, G2097, G2098, G2099, G2117, G2127, G2147, G2169, G2192, G2193, G2198, G2207, G2212, G2222, G2228, G2235, G2250, G2258, G2281, G2288, G2307, G2309, G2316, G2334, G2356, G2362, G2372, G2378, G2398, G2400, G2428, G2434, G2435, G2440, G2443, G2453, G2476, G2521, G2531, G2532, G2540, G2564, G2570, G2588, G2590, G2596, G2597, G2643, G2665, G2671, G2758, G2776, G2783, G2784, G2817, G2818, G2821, G2889, G2896, G2919, G2962, G2980, G2983, G2992, G2999, G3004, G3009, G3037, G3050, G3056, G3062, G3101, G3115, G3120, G3123, G3140, G3173, G3195, G3303, G3306, G3316, G3319, G3326, G3339, G3361, G3366, G3367, G3384, G3439, G3441, G3444, G3466, G3498, G3516, G3551, G3563, G3568, G3571, G3598, G3614, G3623, G3624, G3650, G3686, G3699, G3704, G3708, G3709, G3727, G3735, G3752, G3753, G3754, G3756, G3761, G3762, G3767, G3772, G3777, G3779, G3780, G3788, G3793, G3813, G3824, G3825, G3844, G3857, G3860, G3862, G3870, G3875, G3952, G3956, G3957, G3962, G3982, G3986, G3992, G4005, G4012, G4043, G4088, G4095, G4098, G4100, G4102, G4103, G4106, G4124, G4137, G4143, G4151, G4160, G4166, G4172, G4183, G4190, G4198, G4226, G4228, G4245, G4268, G4309, G4314, G4334, G4335, G4336, G4352, G4383, G4396, G4413, G4416, G4442, G4459, G4487, G4521, G4561, G4592, G4625, G4634, G4647, G4678, G4687, G4747, G4750, G4862, G4863, G4864, G4893, G4964, G4973, G4976, G4978, G4982, G4983, G4991, G4997, G5037, G5043, G5046, G5055, G5059, G5083, G5087, G5117, G5119, G5140, G5154, G5179, G5204, G5206, G5207, G5217, G5225, G5228, G5241, G5259, G5281, G5287, G5315, G5331, G5342, G5346, G5355, G5368, G5399, G5456, G5457, G5463, G5479, G5481, G5485, G5486, G5495, G5498, G5547, G5550, G5578, G5590, G5602, G5610, G5613, G5620').split(/,\s*/);

/* ───────── 入力 ───────── */
const books = readJson('books.json').NT; // [{key,name,chapters}]
const i18n = { en: readJson('assets/i18n/en.json'), es: readJson('assets/i18n/es.json'), sv: readJson('assets/i18n/sv.json') };
const bookName = (lang, b) => (lang === 'ja' ? b.name : i18n[lang]['book.' + b.key] || b.key);
const igsdIndex = readJson('assets/data/igsd/index.json');
const igsdByStrong = new Map(igsdIndex.map((e) => [e.strong, e]));
const lemmaDict = readJson('bible_data/lemma_dict.json');
/* 見出し語の形で検索しても0件になる見出し → 原文の lemma（strong-alias.json の tokenLemmas から。#822） */
const _formOf = new Map(Object.values(readJson('assets/data/igsd/strong-alias.json').tokenLemmas || {}).flatMap((m) => Object.entries(m).map(([l, h]) => [h, l])));
const _bare = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const searchLemma = (rep, lemma) => (_formOf.has(rep) && _bare(_formOf.get(rep)) !== _bare(lemma) ? _formOf.get(rep) : lemma);
const glossEn = readJson('assets/data/lexicon/gloss-en-senses.json');
const glossEs = readJson('assets/data/lexicon/gloss-es-senses.json');
/* 判断が分かれる箇所の競合する候補（キュー #488。scripts/build-igsd-divided.cjs の生成物）。表示は日本語の語ページのみ */
const divided = readJson('assets/data/igsd/divided.json');
/* 語源注記（キュー #527。#521 の抽出物。Strong 番号キー）。日本語の語ページのみ、text をそのまま転記する */
const etymology = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/igsd/etymology.json'), 'utf8'));
const TRANS = { ja: 'JA1955', en: 'WEB', es: 'RVR1909', sv: 'KARLXII1873' };
const trans = { ja: {}, en: {}, es: {}, sv: {} };
for (const lang of WORD_LANGS) {
  for (const b of books) {
    for (let c = 1; c <= b.chapters; c++) {
      trans[lang][b.key + ' ' + c] = readJson(`translations/${TRANS[lang]}/${b.key}/${c}.json`).verses;
    }
  }
}

/* ───────── 語の集合 ───────── */
/* 語ページ：NGSD の index の全見出し語。章ページの頻出語：CHAPTER_WORDS。 */
const strongKey = (s) => { const m = /^G(\d+)(.*)$/.exec(s); return [Number(m[1]), m[2]]; };
const byStrong = (a, b) => { const x = strongKey(a), y = strongKey(b); return x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0); };
const pageSet = igsdIndex.map((e) => e.strong).sort(byStrong);
const pageHas = new Set(pageSet);
if (pageHas.size !== igsdIndex.length || pageSet.some((s) => !/^G\d+[a-z]?(\+\d+[a-z]?)*$/.test(s))) {
  console.error('STOP: NGSD の index の strong に重複か想定外の形がある');
  process.exit(2);
}
const wordSet = CHAPTER_WORDS;
const entryStrongs = new Map(); // 代表 Strong → 集計対象 Strong 集合
for (const s of wordSet) entryStrongs.set(s, new Set((igsdByStrong.get(s) && igsdByStrong.get(s).strongs) || [s]));

/* ───────── NT 本文の集計 ───────── */
const chapters = []; // {book, ch, verses:[{v, greek}], strongCount:Map}
const occ = new Map(); // 章の頻出語の代表 Strong → {lemmas:Map}
const tokenByGi = new Map(); // globalIdx → {book,ch,v,form}
const strongToRep = new Map();
/* 集計対象：各ページ自身の Strong を最優先で割り当て、IGSD が同一語としてまとめた他の Strong は、
   他ページの自身の Strong と衝突しないものだけを加える（例：G1519 と G1722 は互いの strongs に含まれるため）。 */
for (const rep of wordSet) strongToRep.set(rep, rep);
for (const [rep, set] of entryStrongs) for (const s of [...set].sort()) if (!strongToRep.has(s)) strongToRep.set(s, rep);
for (const s of wordSet) occ.set(s, { lemmas: new Map() });

for (const b of books) {
  for (let c = 1; c <= b.chapters; c++) {
    const toks = NtCorrections.apply(readJson(`bible_data/nt/${b.key}/${c}.json`));
    const byVerse = new Map();
    const chCount = new Map();
    for (const t of toks) {
      const v = Number(t.verse);
      if (!byVerse.has(v)) byVerse.set(v, []);
      byVerse.get(v).push(t);
      tokenByGi.set(String(t.globalIdx), {
        book: b.key, ch: c, v, strong: t.strong, cls: t.class || '',
        form: nfc(t.text) + '|' + ['person', 'number', 'gender', 'case', 'tense', 'voice', 'mood', 'degree', 'class'].map((k) => t[k] || '').join(','),
      });
      const rep = strongToRep.get(t.strong);
      if (rep) {
        chCount.set(rep, (chCount.get(rep) || 0) + 1);
        const o = occ.get(rep);
        o.lemmas.set(t.lemma, (o.lemmas.get(t.lemma) || 0) + 1);
      }
    }
    const verses = [...byVerse.keys()].sort((x, y) => x - y).map((v) => ({
      v,
      greek: byVerse.get(v).map((t) => nfc(t.text) + (t.after || '')).join(' ').replace(/\s+([,.·;])/g, '$1'),
    }));
    chapters.push({ book: b, ch: c, verses, chCount });
  }
}
const greekOf = new Map();
for (const c of chapters) for (const v of c.verses) greekOf.set(c.book.key + ' ' + c.ch + ':' + v.v, v.greek);

/* 対応表（sense-map-gi：globalIdx → "Strong:senseId"）を見出し語ごと・語義ごとにまとめる（本文順）。
   NTSDB 0.5.0：値が "Strong:1|2" のトークンは複数割り振り（候補の集合）。件数は按分（1件を候補数で割って各語義に配る。
   内部は分母 SHARE_DEN の整数）。候補のトークンは語義の代表例には使わない（確定した用例だけを例に出す） */
const SHARE_DEN = 420;
const senseMap = readJson('assets/data/igsd/sense-map-gi.json');
const assigned = new Map(); // Strong → {count, multi, forms:Map, senses:Map(senseId → {count(分母 SHARE_DEN), verses, seen})}
for (const gi of Object.keys(senseMap).sort((a, b) => Number(a) - Number(b))) {
  const [strong, sidStr] = senseMap[gi].split(':');
  const sids = String(sidStr).split('|');
  const tk = tokenByGi.get(gi);
  if (!tk || !pageHas.has(strong)) { console.error(`STOP: sense-map-gi ${gi} → ${senseMap[gi]} が本文か index に無い`); process.exit(2); }
  if (!assigned.has(strong)) assigned.set(strong, { count: 0, multi: 0, forms: new Map(), senses: new Map(), tokenStrongs: new Map() });
  const a = assigned.get(strong);
  a.count++;
  /* #920：分布の集計は bible_data の Strong ごと。この見出し語の用例が持つ Strong と、その品詞の数 */
  if (!a.tokenStrongs.has(tk.strong)) a.tokenStrongs.set(tk.strong, new Map());
  a.tokenStrongs.get(tk.strong).set(tk.cls, (a.tokenStrongs.get(tk.strong).get(tk.cls) || 0) + 1);
  if (sids.length > 1) a.multi++;
  a.forms.set(tk.form, (a.forms.get(tk.form) || 0) + 1);
  for (const sid of sids) {
    if (!a.senses.has(sid)) a.senses.set(sid, { count: 0, verses: [], seen: new Set(), candVerses: [], candSeen: new Set() });
    const sv = a.senses.get(sid);
    sv.count += SHARE_DEN / sids.length;
    /* #637：候補の用例の節は candVerses に別に持つ（確定した用例の verses には混ぜない）。代表例に使うのは、確定した用例が無い語義だけ */
    const cand = sids.length > 1;
    const vk = `${tk.book} ${tk.ch}:${tk.v}`;
    const seen = cand ? sv.candSeen : sv.seen;
    if (!seen.has(vk)) { seen.add(vk); (cand ? sv.candVerses : sv.verses).push({ book: tk.book, ch: tk.ch, v: tk.v }); }
  }
}
/* 按分の件数の表示（小数は2桁まで。整数はそのまま） */
const fmtCount = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

/* #488：競合のある用例（日本語の語ページ用）。Strong → Map(語義 → Map(節キー → { entry, assigned:bool }))。
   読みテキスト型は割り当て側の語義にだけ、語義参照型は割り当て側と競合する語義の両方に置く（双方向） */
const dividedBySense = new Map();
const addDivided = (strong, sid, x, entry, assigned) => {
  if (!dividedBySense.has(strong)) dividedBySense.set(strong, new Map());
  const m = dividedBySense.get(strong);
  if (!m.has(sid)) m.set(sid, new Map());
  const vk = `${x.book} ${x.ch}:${x.v}`;
  if (!m.get(sid).has(vk)) m.get(sid).set(vk, { x, entry, assigned });
};
for (const vid of Object.keys(divided.tokens)) {
  const d = divided.tokens[vid];
  const e = divided.entries[d.entry];
  const tk = tokenByGi.get(String(d.gi));
  const dv0 = String(senseMap[String(d.gi)] || '');
  if (!tk || dv0.split(':')[0] !== d.strong || !dv0.split(':')[1].split('|').includes(d.sense) || e.strong !== d.strong || e.sense !== d.sense) { console.error(`STOP: divided.json の ${vid} が本文・対応表と食い違う（build-igsd-divided.cjs を再実行）`); process.exit(2); }
  const x = { book: tk.book, ch: tk.ch, v: tk.v };
  addDivided(d.strong, d.sense, x, e, true);
  if (e.kind === 'sense') addDivided(d.strong, e.rivalSense, x, e, false);
}

/* ───────── ラベル表 ───────── */
const MORPH = {
  ja: {
    person: { 1: '1人称', 2: '2人称', 3: '3人称' }, number: { singular: '単数', plural: '複数' },
    gender: { masculine: '男性', feminine: '女性', neuter: '中性' },
    case: { nominative: '主格', genitive: '属格', dative: '与格', accusative: '対格', vocative: '呼格' },
    tense: { present: '現在', imperfect: '未完了過去', future: '未来', aorist: 'アオリスト', perfect: '完了', pluperfect: '過去完了' },
    voice: { active: '能動', middle: '中動', passive: '受動' },
    mood: { indicative: '直説法', subjunctive: '接続法', optative: '希求法', imperative: '命令法', infinitive: '不定詞', participle: '分詞' },
    degree: { comparative: '比較級', superlative: '最上級' },
  },
  en: {
    person: { 1: '1st person', 2: '2nd person', 3: '3rd person' }, number: { singular: 'singular', plural: 'plural' },
    gender: { masculine: 'masculine', feminine: 'feminine', neuter: 'neuter' },
    case: { nominative: 'nominative', genitive: 'genitive', dative: 'dative', accusative: 'accusative', vocative: 'vocative' },
    tense: { present: 'present', imperfect: 'imperfect', future: 'future', aorist: 'aorist', perfect: 'perfect', pluperfect: 'pluperfect' },
    voice: { active: 'active', middle: 'middle', passive: 'passive' },
    mood: { indicative: 'indicative', subjunctive: 'subjunctive', optative: 'optative', imperative: 'imperative', infinitive: 'infinitive', participle: 'participle' },
    degree: { comparative: 'comparative', superlative: 'superlative' },
  },
  es: {
    person: { 1: '1.ª persona', 2: '2.ª persona', 3: '3.ª persona' }, number: { singular: 'singular', plural: 'plural' },
    gender: { masculine: 'masculino', feminine: 'femenino', neuter: 'neutro' },
    case: { nominative: 'nominativo', genitive: 'genitivo', dative: 'dativo', accusative: 'acusativo', vocative: 'vocativo' },
    tense: { present: 'presente', imperfect: 'imperfecto', future: 'futuro', aorist: 'aoristo', perfect: 'perfecto', pluperfect: 'pluscuamperfecto' },
    voice: { active: 'activa', middle: 'media', passive: 'pasiva' },
    mood: { indicative: 'indicativo', subjunctive: 'subjuntivo', optative: 'optativo', imperative: 'imperativo', infinitive: 'infinitivo', participle: 'participio' },
    degree: { comparative: 'comparativo', superlative: 'superlativo' },
  },
  sv: {
    person: { 1: '1:a person', 2: '2:a person', 3: '3:e person' }, number: { singular: 'singular', plural: 'plural' },
    gender: { masculine: 'maskulinum', feminine: 'femininum', neuter: 'neutrum' },
    case: { nominative: 'nominativ', genitive: 'genitiv', dative: 'dativ', accusative: 'ackusativ', vocative: 'vokativ' },
    tense: { present: 'presens', imperfect: 'imperfekt', future: 'futurum', aorist: 'aorist', perfect: 'perfekt', pluperfect: 'pluskvamperfekt' },
    voice: { active: 'aktiv', middle: 'medium', passive: 'passiv' },
    mood: { indicative: 'indikativ', subjunctive: 'konjunktiv', optative: 'optativ', imperative: 'imperativ', infinitive: 'infinitiv', participle: 'particip' },
    degree: { comparative: 'komparativ', superlative: 'superlativ' },
  },
};
const MORPH_ORDER = ['mood', 'tense', 'voice', 'person', 'case', 'gender', 'number', 'degree'];
const SEP = { ja: '・', en: ' · ', es: ' · ', sv: ' · ' };
function morphLabel(lang, key) {
  const f = key.split('|')[1].split(',');
  const names = ['person', 'number', 'gender', 'case', 'tense', 'voice', 'mood', 'degree', 'class'];
  const o = {}; names.forEach((n, i) => { o[n] = f[i]; });
  const parts = MORPH_ORDER.map((k) => (o[k] && MORPH[lang][k][o[k]]) || '').filter(Boolean);
  return parts.join(SEP[lang]);
}

const T = {
  ja: {
    candNote: '候補として現れる箇所',
    siteName: 'BibleGreen', htmlLang: 'ja',
    wordTitle: (lemma, g) => `${lemma}（${g}）の意味・語義と用例｜BibleGreen`,
    freq: '新約での出現', freqUnit: '回', senses: '語義（NTSDB）',
    multiNote: (n) => `うち ${n} 回は語義を1つに決めず、複数の語義の候補として示しています（確定した語義ではありません）。語義ごとの回数は、その ${n} 回を候補の数で割って配った値を含みます。`, forms: '出現形', formsMore: (n) => `ほか ${n} 形`,
    readVerse: (bk, c, v) => `${bk} ${c}:${v} を本文で読む`, allUses: 'この語の用例をすべて見る',
    readChapter: '本文で読む', prev: '前の章', next: '次の章', chapterWords: 'この章の頻出語',
    chapterHead: (bk, c) => `${bk} ${c}章`, verseLabel: (v) => `${v}節`, greekLabel: 'ギリシャ語', tr: { JA1955: '口語訳' },
    credits: '出典', home: 'BibleGreen', transLabel: '口語訳（1955）', chapterTitle: (bk, c) => `${bk} ${c}章｜ギリシャ語本文と口語訳｜BibleGreen`,
    chapterDesc: (bk, c, n) => `${bk} ${c}章（全${n}節）のギリシャ語本文と口語訳（1955）。頻出語の語ページへ進めます。`,
    ptype: '語', in: 'ギリシャ語新約聖書',
    dictLang: 'en',
  },
  en: {
    candNote: 'Passage where this appears as a candidate sense',
    siteName: 'BibleGreen', htmlLang: 'en',
    freq: 'Occurrences in the New Testament', freqUnit: '', senses: 'Senses (NTSDB)',
    multiNote: (n) => `Of these, ${n} ${n === '1' ? 'is' : 'are'} not assigned to a single sense but kept as candidates for several senses (not a settled sense). The per-sense counts include ${n === '1' ? 'it' : 'them'}, divided equally among the candidates.`, forms: 'Forms in the text', formsMore: (n) => `and ${n} more forms`,
    readVerse: (bk, c, v) => `Read ${bk} ${c}:${v} closely`, allUses: 'See every use of this word',
    readChapter: 'Read with the meanings', prev: 'Previous chapter', next: 'Next chapter', chapterWords: 'Frequent words in this chapter',
    chapterHead: (bk, c) => `${bk} ${c}`, verseLabel: (v) => String(v), greekLabel: 'Greek', credits: 'Sources', home: 'BibleGreen',
    transLabel: 'World English Bible', chapterTitle: (bk, c) => `${bk} ${c} — Greek text with English | BibleGreen`,
    wordTitle: (lemma, g) => `${lemma} (${g}) — Greek New Testament word | BibleGreen`,
    wordDesc: (lemma, g, tr, n, senses) => `${lemma} (${tr}, ${g}): ${n} ${n === '1' ? 'occurrence' : 'occurrences'} in the New Testament. Senses: ${senses}. Examples and forms, read from the Greek.`,
    chapterDesc: (bk, c, n) => `${bk} ${c} (${n} verses): the Greek text with the World English Bible, and links to the words that recur in it.`,
    dictLang: 'en',
  },
  es: {
    candNote: 'Pasaje donde aparece como acepción candidata',
    siteName: 'BibleGreen', htmlLang: 'es',
    freq: 'Apariciones en el Nuevo Testamento', freqUnit: '', senses: 'Acepciones (NTSDB)',
    multiNote: (n) => `De ellas, ${n} no se asigna${n === '1' ? '' : 'n'} a una sola acepción, sino que se mantiene${n === '1' ? '' : 'n'} como candidata${n === '1' ? '' : 's'} a varias (no es una acepción establecida). Los recuentos por acepción la${n === '1' ? '' : 's'} incluyen, repartida${n === '1' ? '' : 's'} a partes iguales entre las candidatas.`, forms: 'Formas en el texto', formsMore: (n) => `y ${n} formas más`,
    readVerse: (bk, c, v) => `Leer ${bk} ${c}:${v} en detalle`, allUses: 'Ver todos los usos de esta palabra',
    readChapter: 'Leer con los significados', prev: 'Capítulo anterior', next: 'Capítulo siguiente', chapterWords: 'Palabras frecuentes en este capítulo',
    chapterHead: (bk, c) => `${bk} ${c}`, verseLabel: (v) => String(v), greekLabel: 'Griego', credits: 'Fuentes', home: 'BibleGreen',
    transLabel: 'Reina-Valera 1909', chapterTitle: (bk, c) => `${bk} ${c} — texto griego con Reina-Valera 1909 | BibleGreen`,
    wordTitle: (lemma, g) => `${lemma} (${g}) — palabra del Nuevo Testamento griego | BibleGreen`,
    wordDesc: (lemma, g, tr, n, senses) => `${lemma} (${tr}, ${g}): ${n} ${n === '1' ? 'aparición' : 'apariciones'} en el Nuevo Testamento. Acepciones: ${senses}. Ejemplos y formas, leídos desde el griego.`,
    chapterDesc: (bk, c, n) => `${bk} ${c} (${n} versículos): el texto griego con la Reina-Valera 1909 y enlaces a las palabras que se repiten.`,
    dictLang: 'es',
  },
  sv: {
    candNote: 'Ställe där den förekommer som kandidatbetydelse',
    siteName: 'BibleGreen', htmlLang: 'sv',
    freq: 'Förekomster i Nya testamentet', freqUnit: '', senses: 'Betydelser (NTSDB)',
    multiNote: (n) => `Av dessa är ${n} inte knutna till en enda betydelse utan står kvar som kandidater för flera (ingen fastställd betydelse). Antalen per betydelse inkluderar dem, jämnt fördelade mellan kandidaterna.`, forms: 'Former i texten', formsMore: (n) => `och ${n} former till`,
    readVerse: (bk, c, v) => `Läs ${bk} ${c}:${v} närmare`, allUses: 'Se alla förekomster av ordet',
    readChapter: 'Läs med betydelserna', prev: 'Föregående kapitel', next: 'Nästa kapitel', chapterWords: 'Vanliga ord i kapitlet',
    chapterHead: (bk, c) => `${bk} ${c}`, verseLabel: (v) => String(v), greekLabel: 'Grekiska', credits: 'Källor', home: 'BibleGreen',
    transLabel: 'Karl XII:s bibel (1873)', chapterTitle: (bk, c) => `${bk} ${c} — grekisk text med Karl XII:s bibel | BibleGreen`,
    wordTitle: (lemma, g) => `${lemma} (${g}) — ord i det grekiska Nya testamentet | BibleGreen`,
    wordDesc: (lemma, g, tr, n, senses) => `${lemma} (${tr}, ${g}): ${n} ${n === '1' ? 'förekomst' : 'förekomster'} i Nya testamentet. Betydelser: ${senses}. Exempel och former, lästa utifrån grekiskan.`,
    chapterDesc: (bk, c, n) => `${bk} ${c} (${n} verser): den grekiska texten med Karl XII:s bibel och länkar till de ord som återkommer.`,
    dictLang: 'sv',
  },
};
const CREDITS = {
  ja: ['ギリシャ語本文・形態：SBLGNT（© SBL / Faithlife、CC BY 4.0）／MACULA Greek（© Biblica, Inc.、CC BY 4.0）に基づく派生データ',
    '英語グロス：Cherith Glosses（Andi Wu、© 2023 Cherith Analytics、CC BY 4.0。MACULA Greek 経由）',
    '辞書：Abbott-Smith, A Manual Greek Lexicon of the New Testament を基にした構造化データ',
    '語義：NTSDB（本プロジェクト作成）',
    'LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく',
    '訳文：聖書 口語訳（日本聖書協会、1955年）'],
  en: ['Greek text and morphology: derived from SBLGNT (© SBL / Faithlife, CC BY 4.0) and MACULA Greek (© Biblica, Inc., CC BY 4.0)',
    'English glosses: Cherith Glosses (Andi Wu, © 2023 Cherith Analytics, CC BY 4.0; via MACULA Greek)',
    'Dictionary: structured data based on Abbott-Smith, A Manual Greek Lexicon of the New Testament',
    'Senses: NTSDB (created by this project)',
    'LXX and Fathers attestation checks are based on the GLAUx corpus (Alek Keersmaekers, KU Leuven, CC BY-SA 4.0)',
    'Translation: World English Bible (public domain)'],
  es: ['Texto griego y morfología: datos derivados de SBLGNT (© SBL / Faithlife, CC BY 4.0) y MACULA Greek (© Biblica, Inc., CC BY 4.0)',
    'Glosas en inglés: Cherith Glosses (Andi Wu, © 2023 Cherith Analytics, CC BY 4.0; vía MACULA Greek)',
    'Diccionario: datos estructurados basados en Abbott-Smith, A Manual Greek Lexicon of the New Testament',
    'Acepciones: NTSDB (creado por este proyecto)',
    'La verificación de atestación en la LXX y los Padres se basa en el corpus GLAUx (Alek Keersmaekers, KU Leuven, CC BY-SA 4.0)',
    'Traducción: Reina-Valera 1909 (dominio público, eBible.org)'],
  sv: ['Grekisk text och morfologi: härledda data från SBLGNT (© SBL / Faithlife, CC BY 4.0) och MACULA Greek (© Biblica, Inc., CC BY 4.0)',
    'Engelska glosor: Cherith Glosses (Andi Wu, © 2023 Cherith Analytics, CC BY 4.0; via MACULA Greek)',
    'Lexikon: strukturerade data baserade på Abbott-Smith, A Manual Greek Lexicon of the New Testament',
    'Betydelser: NTSDB (framtagen av det här projektet)',
    'Kontrollen av belägg i LXX och hos kyrkofäderna bygger på korpusen GLAUx (Alek Keersmaekers, KU Leuven, CC BY-SA 4.0)',
    'Översättning: Karl XII:s bibel (1873 års revidering, allmän egendom; CrossWire SWORD Project, modulen SweKarlXII1873)'],
};

/* 拡張照合の出どころ（文言はキュー #406 の指定どおり） */
const PROV = {
  ja: {
    extended: '拡張照合 — 語義は新約の用例から立て、LXX・教父の用例で裏づけを確認した',
    extendedNtOnly: '拡張照合（新約のみ） — LXX・教父に用例がないため、語義は新約の用例のみに基づく',
    attested: '裏づけ：{list}', attestedNtOnly: '裏づけ：新約のみ', layerNt: '新約', layerLxx: 'LXX', layerFathers: '教父',
  },
  en: {
    extended: 'Extended collation — senses established from NT occurrences, checked against LXX and Fathers usage',
    extendedNtOnly: 'Extended collation (NT only) — no LXX or Fathers occurrences; senses rest on NT usage alone',
    attested: 'Attested: {list}', attestedNtOnly: 'Attested: NT only', layerNt: 'NT', layerLxx: 'LXX', layerFathers: 'Fathers',
  },
  es: {
    extended: 'Colación ampliada — sentidos establecidos desde las apariciones en el NT, verificados con el uso de la LXX y los Padres',
    extendedNtOnly: 'Colación ampliada (solo NT) — sin apariciones en la LXX ni en los Padres; los sentidos se basan solo en el uso del NT',
    attested: 'Atestiguado: {list}', attestedNtOnly: 'Atestiguado: solo NT', layerNt: 'NT', layerLxx: 'LXX', layerFathers: 'Padres',
  },
  sv: {
    extended: 'Utökad kollationering — betydelserna är fastställda utifrån förekomsterna i NT och kontrollerade mot bruket i LXX och hos kyrkofäderna',
    extendedNtOnly: 'Utökad kollationering (endast NT) — inga förekomster i LXX eller hos kyrkofäderna; betydelserna bygger enbart på bruket i NT',
    attested: 'Belägg: {list}', attestedNtOnly: 'Belägg: endast NT', layerNt: 'NT', layerLxx: 'LXX', layerFathers: 'Kyrkofäderna',
  },
};
const prov = (lang, k) => PROV[lang][k];
function sourceText(lang, data) {
  if (data.collation !== 'extended') return '';
  const ntOnly = data.senses.length > 0 && data.senses.every((x) => x.layers && x.layers.lxx === 'none' && x.layers.fathers === 'none');
  return prov(lang, ntOnly ? 'extendedNtOnly' : 'extended');
}
function attestText(lang, layers) {
  const names = [prov(lang, 'layerNt')];
  if (layers.lxx === 'attested') names.push(prov(lang, 'layerLxx'));
  if (layers.fathers === 'attested') names.push(prov(lang, 'layerFathers'));
  return names.length === 1 ? prov(lang, 'attestedNtOnly') : prov(lang, 'attested').replace('{list}', names.join(SEP[lang]));
}

/* ───────── #905：冒頭の答えの一文・description（日本語の語ページ） ───────── */
/* 語義の件数は SHARE_DEN の整数で比べる（index の小数は丸め値なので、同数が別の数に見える） */
const senseUnits = (s) => Math.round(s.count * SHARE_DEN);
const sensesByCount = (entry) => [...entry.senses].sort((x, y) => senseUnits(y) - senseUnits(x)); // 同数は語義の番号順（安定ソート）
/* #909：冒頭の一文と description には小数を出さない（本文の語義ごとの回数は正確な値のまま）。
   候補の配分で整数にならない回数は四捨五入して「約N回」。0.5回に満たないものは「約0回」にせず「1回未満」 */
const jaTimes = (s) => {
  const u = senseUnits(s), n = Math.round(u / SHARE_DEN).toLocaleString('en-US');
  if (u % SHARE_DEN === 0) return `${n}回`;
  return u * 2 < SHARE_DEN ? '1回未満' : `約${n}回`;
};
function answerJa(lemma, entry, a, labelOf) {
  const head = `${lemma}は新約聖書に${a.count.toLocaleString('en-US')}回現れ`;
  const n = entry.senses.length;
  if (n === 1) return `${head}ます。語義は『${labelOf(entry.senses[0].id)}』の1つです。`;
  const sorted = sensesByCount(entry);
  const top = sorted.filter((s) => senseUnits(s) === senseUnits(sorted[0]));
  const shared = top.some((s) => (a.senses.get(String(s.id)) || { candVerses: [] }).candVerses.length) ? '（候補の配分を含む）' : '';
  const names = top.map((s) => `『${labelOf(s.id)}』`).join('と');
  const tail = top.length === 1
    ? `最も多いのは${names}で${jaTimes(top[0])}${shared}です。`
    : `最も多いのは${names}で、それぞれ${jaTimes(top[0])}${shared}です。`;
  return `${head}、語義は${n}つに分けられます。${tail}`;
}
function descJa(lemma, entry, a, labelOf) {
  const head = `${lemma}は新約に${a.count.toLocaleString('en-US')}回。`;
  const sorted = sensesByCount(entry);
  if (sorted.length === 1) return `${head}語義は『${labelOf(sorted[0].id)}』の1つ。代表用例を日本語で示します。`;
  const list = sorted.slice(0, 2).map((s) => `${labelOf(s.id)}${jaTimes(s)}`).join('、') + (sorted.length > 2 ? 'ほか' : '');
  return `${head}語義${sorted.length}つ（${list}）の分布と代表用例を日本語で示します。`;
}

/* ───────── #905：語ページ同士の内部リンク（日本語） ─────────
   出どころは2つだけ：Abbott-Smith の語源注記の「< …」（派生）と、本人が確定した語族表（word-families.json。#845）。
   語形の一致だけで結び、同じ見出し形が2ページ以上ある語はどれとも決めずに結ばない。 */
const MAX_RELATED = 8;
const lemmaKey = (x) => String(x).normalize('NFD').replace(/\u0300/g, '\u0301').normalize('NFC'); // 重アクセント → 鋭アクセント
const byLemma = new Map();
for (const e of igsdIndex) { const k = lemmaKey(e.lemma); byLemma.set(k, byLemma.has(k) ? null : e.strong); }
/* 語源注記の中の派生元の語と、その位置。「<」の後の、語1つだけの区切りを拾う。cf.・v.・q.v. などの参照より後は読まない */
function etymParents(text) {
  const out = [];
  const seg = /<([^<;()]*)/g;
  for (let m; (m = seg.exec(text));) {
    const body = m[1].split(/\b(?:cf|v|q|i\.e|whence|for|used|in|and|also)\b/)[0];
    let at = m.index + 1;
    for (const part of body.split(/([,+])/)) {
      const word = part.trim();
      if (/^[\u0370-\u03ff\u1f00-\u1fff]+$/.test(word)) out.push({ word, at: at + part.indexOf(word) });
      at += part.length;
    }
  }
  return out;
}
const childrenOf = new Map(); // 派生元 Strong → 派生語 Strong
const soleParent = new Map(); // 派生元が1語だけの派生語：Strong → 派生元の語形
for (const rep of pageSet) {
  const text = (etymology[rep] || {}).text;
  if (!text) continue;
  const found = etymParents(text);
  for (const p of new Set(found.map((x) => byLemma.get(lemmaKey(x.word))))) {
    if (!p || p === rep) continue;
    if (!childrenOf.has(p)) childrenOf.set(p, []);
    childrenOf.get(p).push(rep);
  }
  /* 合成語（派生元が2語以上、または ἀ- などの接頭や別の注記を伴う）は、兄弟語の根拠にしない */
  if (found.length === 1 && !/[-,+;]/.test(text)) soleParent.set(rep, lemmaKey(found[0].word));
}
const siblingsOf = new Map(); // 派生元の語形 → Strong
for (const [rep, p] of soleParent) { if (!siblingsOf.has(p)) siblingsOf.set(p, []); siblingsOf.get(p).push(rep); }
const familyOf = new Map(); // Strong → 同じ語族の Strong
for (const f of readJson('assets/data/word-families.json').families) {
  const ms = f.lemmas.map((l) => byLemma.get(lemmaKey(l))).filter(Boolean);
  for (const m of ms) familyOf.set(m, ms);
}
/* 語源の行：派生元が語ページを持てばリンクにする。linked に入れた語は「関連する語」に重ねて出さない */
function etymHtml(rep, text, linked) {
  let out = '', last = 0;
  for (const p of etymParents(text)) {
    const to = byLemma.get(lemmaKey(p.word));
    if (!to || to === rep || linked.has(to)) continue;
    linked.add(to);
    out += `${esc(text.slice(last, p.at))}<a href="${wordUrl('ja', to)}" lang="grc">${esc(p.word)}</a>`;
    last = p.at + p.word.length;
  }
  return out + esc(text.slice(last));
}
/* 並び：語族 → この語からの派生語 → 同じ1語から派生した語。それぞれ新約の出現が多い順 */
function relatedOf(rep, linked) {
  const byTotal = (xs) => [...(xs || [])].sort((a, b) => igsdByStrong.get(b).total - igsdByStrong.get(a).total || byStrong(a, b));
  const all = [...byTotal(familyOf.get(rep)), ...byTotal(childrenOf.get(rep)), ...byTotal(siblingsOf.get(soleParent.get(rep)))];
  return [...new Set(all)].filter((s) => s !== rep && !linked.has(s)).slice(0, MAX_RELATED);
}
function relatedSection(rep, linked) {
  const items = relatedOf(rep, linked).map((s) => {
    const e = igsdByStrong.get(s);
    const top = sensesByCount(e)[0];
    const label = (readLemma(s).senses.find((x) => String(x.id) === String(top.id)) || {}).label;
    return `<li><a class="sp-greek" lang="grc" href="${wordUrl('ja', s)}">${esc(nfc(e.lemma))}</a>${label ? ` — ${esc(label)}` : ''}</li>`;
  });
  return items.length ? `<section><h2>関連する語</h2><ul class="sp-forms">${items.join('')}</ul></section>` : '';
}

/* ───────── #920：用例の分布（日本語の語ページのみ） ─────────
   FishGate の辞書タブにあった「著者ごと・一緒に出る語・役割ごと（構文候補を含む）・意味の分類」を、同じデータ・同じ引き当てで
   語ページに静的に出す。数と分布だけで、解釈・評価の文は足さない。折りたたんで置く（本文の流れを増やさない）。
   語の位置ごとの「構文の候補」と判断軸は、節の中の1語に対するものなので語ページには出せない（分布の「構文候補」だけ）。 */
const byAuthorData = readJson('assets/data/igsd/sense-by-author.json');
const coocData = readJson('assets/data/igsd/cooccurrence.json');
const synData = readJson('assets/data/igsd/syntax-patterns.json');
const domData = readJson('assets/data/igsd/sense-domains.json');
const aliasData = readJson('assets/data/igsd/strong-alias.json');
const indexMap = CD.indexByStrong(igsdIndex);
/* #663：利用者向けの数は小数を出さない（0 より大きく 1 未満は「1未満」） */
const numJa = (x) => { const v = Number(x); if (v > 0 && v < 1) return '1未満'; return Math.round(v).toLocaleString('ja-JP'); };
const COOC_TOP = 8;
const COOC_CLASSES = new Set(['noun', 'verb', 'adj']);
const SYN_NOMINAL = new Set(['noun', 'adj']);
const DOM_SAME_MAX = 30;
const DOM_CREDIT = '意味の分類は UBS Dictionary of the Greek New Testament（© United Bible Societies）に基づきます。この分類データは CC BY-SA 4.0 で提供します。NTSDB の語義への対応付けは本サイトによるものです。';

const row = (label, value, { gk = false } = {}) => `<li><span${gk ? ' class="sp-greek" lang="grc"' : ''}>${esc(label)}</span> <span class="sp-cnt">${esc(value)}</span></li>`;
const list = (rows) => (rows.length ? `<ul class="sp-forms">${rows.join('')}</ul>` : '');
const note = (text) => `<p class="sp-note">${esc(text)}</p>`;
const sub = (title, meta, inner) => (inner ? `<h3>${esc(title)}${meta ? ` <span class="sp-cnt">${esc(meta)}</span>` : ''}</h3>${inner}` : '');
const fold = (key, title, inner) => (inner ? `<section class="sp-dist" data-dist="${key}"><details><summary>${esc(title)}</summary>${inner}</details></section>` : '');

/* この見出し語の分布を引く Strong（用例の多い順）。データの見出し語が違う Strong（対応表だけで結ばれたもの）は混ぜない */
function distStrongs(rep, lemma, data) {
  const a = assigned.get(rep);
  if (!a) return [];
  return [...a.tokenStrongs.entries()]
    .filter(([s]) => data[s] && (s === rep || nfc(data[s].lemma || '') === lemma))
    .map(([s, cls]) => ({ strong: s, n: [...cls.values()].reduce((x, y) => x + y, 0), cls: [...cls.entries()].sort((x, y) => y[1] - x[1])[0][0] }))
    .sort((x, y) => y.n - x.n || byStrong(x.strong, y.strong));
}
/* 同じ語で Strong が分かれるもの（形ごとの番号）は、番号ごとに分けて出す（数を足し合わせない） */
const perStrong = (items, render) => items.map((x) => {
  const h = render(x);
  return h ? (items.length > 1 ? `<h3>${esc(x.strong)} の形</h3>${h}` : h) : '';
}).join('');

function authorHtml(rep, data, labelOf) {
  return data.senses.map((s) => {
    const dist = CD.senseByAuthor(byAuthorData, rep, s.id);
    if (!dist) return '';
    const total = dist.reduce((x, d) => x + d.count, 0);
    return sub(labelOf(s.id), `この語義の用例 ${numJa(total)}`, list(dist.filter((d) => d.count).map((d) => row(d.label, numJa(d.count)))));
  }).join('');
}
function coocHtml(rep, lemma) {
  return perStrong(distStrongs(rep, lemma, coocData), (x) => {
    if (!COOC_CLASSES.has(x.cls)) return '';
    const c = CD.coocFor(coocData, x.strong, { limit: COOC_TOP, indexMap, alias: aliasData, lang: 'ja' });
    if (!c.pairs.length) return note('同じ文に3回以上一緒に出る語はありません。');
    return note(`同じ文に出る語・多い順に${COOC_TOP}語まで`)
      + list(c.pairs.map((p) => `<li><span class="sp-greek" lang="grc">${esc(p.lemma)}</span>${p.labels.length ? ` ${esc(p.labels.join('／'))}` : ''} <span class="sp-cnt">${numJa(p.count)}</span></li>`));
  });
}
function syntaxHtml(rep, lemma) {
  return perStrong(distStrongs(rep, lemma, synData.words), (x) => {
    const syn = CD.syntaxFor(synData, x.strong);
    const sumOf = (o) => Object.values(o || {}).reduce((a, v) => a + Number(v), 0);
    const dist = (rows, d, opt) => list(rows.map((r) => row(r.label, numJa(r.count) + (d ? `（${CD.pct(r.count, d)}）` : ''), opt)));
    const prepRows = (rows) => rows.map(([key, k]) => ({ label: CD.synPrepLabelJa(key), count: Number(k) }));
    let h = '';
    if (x.cls === 'verb') {
      if (syn.comp) {
        const rows = syn.comp.top.map(([sig, k]) => ({ label: CD.synSigLabelJa(sig), count: Number(k) }));
        h += sub('補語パターン', `主語を除く項の形・項の順（上位${rows.length}）／数えた用例 ${numJa(syn.comp.n)}`,
          dist(rows, syn.comp.n) + note(`主語が明示された用例 ${numJa(syn.comp.subj)}／${numJa(syn.comp.n)}（${CD.pct(syn.comp.subj, syn.comp.n)}）`));
      }
      if (syn.ppSentN) {
        const rows = prepRows((syn.ppSent || []).map(([p, cs, k]) => [`${p}|${cs}`, k]));
        h += sub('文に出る前置詞句', `この動詞を含む文 ${numJa(syn.ppSentN)}・上位${rows.length}（3件以上）`,
          note('同じ文に出る前置詞句です。その語の補語とは限りません。') + (rows.length ? dist(rows, 0) : note('3件以上出る前置詞句はありません。')));
      }
      for (const [k, title] of [['tense', '時制'], ['voice', '態'], ['mood', '法']]) if (syn[k]) h += sub(title, '', dist(CD.synDist(syn[k], CD.MORPH_JA[k]), sumOf(syn[k])));
    } else if (SYN_NOMINAL.has(x.cls)) {
      if (syn.case) h += sub('格', '', dist(CD.synDist(syn.case, CD.MORPH_JA.case), sumOf(syn.case)));
      if (syn.prep) {
        const rows = prepRows(syn.prep.top);
        h += sub('前置詞支配', `前置詞＋格（上位${rows.length}）／名詞・形容詞の用例 ${numJa(syn.prep.n)}`,
          rows.length ? dist(rows, syn.prep.n) : note('前置詞に支配される用例はありません。'));
      }
    } else h += note('補語・形態・格の集計は動詞・名詞・形容詞だけを数えています。');
    if (syn.role) h += sub('役割', `役割の分かる用例 ${numJa(syn.role.n)}／${numJa(syn.total)}（${CD.pct(syn.role.n, syn.total)}）`, dist(CD.synDist(syn.role.d, CD.SYN_ROLE_JA), syn.role.n));
    const cand = syn.cand ? syn.cand.top.map(([id, k]) => ({ label: CD.synCandLabel(synData, id, 'ja'), count: Number(k) })) : [];
    h += sub('構文候補', `判定した用例 ${numJa(syn.total)}`,
      note('ルール判定による候補の数です。確定した用法ではありません。') + (cand.length ? dist(cand, 0) : note('2件以上の候補はありません。')));
    return h;
  });
}
function domainHtml(rep, data, labelOf) {
  let found = false;
  const h = data.senses.map((s) => {
    const id = `${rep}:${s.id}`;
    const d = CD.domainFor(domData, id);
    if (!d) return '';
    found = true;
    const same = CD.sameDomainSenses(domData, id, DOM_SAME_MAX);
    const meta = `同じ分類の語義 全${numJa(same.total)}件${same.ids.length < same.total ? `・上位${same.ids.length}件` : ''}`;
    const items = same.ids.map((sid) => { const e = CD.senseEntryOf(indexMap, sid); return `<li><span class="sp-greek" lang="grc">${esc(e.lemma)}</span> <span class="sp-note">語義 ${esc(e.num)}</span> ${esc(e.label)}</li>`; });
    return `<h3>${esc(labelOf(s.id))}</h3><p>${esc(d.top.ja)}${d.sub ? ` › <strong>${esc(d.sub.ja)}</strong>` : ''}</p>${note(meta)}${list(items)}`;
  }).join('');
  return found ? h + `<p class="sp-note">${esc(DOM_CREDIT)} <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" rel="license">CC BY-SA 4.0</a></p>` : '';
}
function distSections(rep, lemma, data, labelOf) {
  return [
    fold('author', '著者ごと', authorHtml(rep, data, labelOf)),
    fold('cooc', '一緒に出る語', coocHtml(rep, lemma)),
    fold('syntax', '役割ごと', syntaxHtml(rep, lemma)),
    fold('domains', '意味の分類', domainHtml(rep, data, labelOf)),
  ].join('');
}

/* ───────── 語データの組み立て ───────── */
const omitted = { senseExamples: [], langFallback: [] };
function lemmaOf(rep) {
  const e = igsdByStrong.get(rep);
  if (e) return nfc(e.lemma);
  const o = occ.get(rep);
  return nfc([...o.lemmas.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0]);
}
function glossOf(lang, rep, lemma) {
  const n = rep.slice(1);
  if (lang === 'ja') { const d = lemmaDict[lemma] || lemmaDict[lemma.normalize('NFD')]; return d && d.japanese ? d.japanese : ''; }
  if (lang === 'en') { const g = glossEn[n]; if (g && g.length) return g.join('; '); const d = lemmaDict[lemma]; return d && d.english ? d.english : ''; }
  const g = glossEs[n]; return g && g.length ? g.join('; ') : '';
}
/* #722：英語の語ページ冒頭に置く未確認の明示（凍結。出典・ポリシーの AI 節の英語文と同一） */
const EN_UNVERIFIED = 'The Japanese dictionary text has been checked by the author. The English text is a machine translation and has not yet been checked by a native speaker. Corrections are welcome.';
const EXAMPLES_PER_SENSE = 3;
function pickExamples(all) {
  const short = all.filter((x) => (greekOf.get(`${x.book} ${x.ch}:${x.v}`) || '').length <= 200);
  const pool = short.length >= EXAMPLES_PER_SENSE ? short : all;
  const k = Math.min(EXAMPLES_PER_SENSE, pool.length);
  const out = [];
  for (let i = 0; i < k; i++) out.push(pool[Math.floor((i * pool.length) / k)]);
  return out;
}
const bookByKey = new Map(books.map((b) => [b.key, b]));
const refUrl = (lang, x) => `/${lang}/${x.book}/${x.ch}/${x.v}`;

function wordUrl(lang, rep) { return `/${lang}/word/${rep}/`; }
function chapterUrl(lang, key, ch) { return `/${lang}/book/${key}/${ch}/`; }
function altLinks(urlFn, langs = LANGS) {
  return langs.map((l) => `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${urlFn(l)}">`).join('\n') +
    `\n<link rel="alternate" hreflang="x-default" href="${ORIGIN}${urlFn('ja')}">`;
}
function shell(lang, { title, desc, canon, alts, jsonld, body }) {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}${canon}">
${alts}
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${canon}">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/static-pages.css">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>\n` : ''}</head>
<body>
<header class="sp-top"><a href="/${lang}">${T[lang].home}</a></header>
<main class="sp-main">
${body}
</main>
<footer class="sp-foot">
<h2>${T[lang].credits}</h2>
<ul>
${CREDITS[lang].map((c) => `<li>${esc(c)}</li>`).join('\n')}
</ul>
</footer>
</body>
</html>
`;
}

const readLemma = (s) => readJson('assets/data/igsd/lemmas/' + s + '.json');
const files = new Map(); // 絶対パス → 内容
const stats = { wordFiles: 0, chapterFiles: 0, perLang: { ja: 0, en: 0, es: 0, sv: 0 } };

/* #488：競合の注記（日本語のみ）。読みテキスト型は候補をすべて並べる（どれが割り当て側かは決めない。ユーザー決定 2026-12-02）。
   語義参照型は、割り当て側に競合する語義への参照、競合する語義側に割り当て先への参照 */
function dividedNote(d, labelOf) {
  const e = d.entry;
  if (e.kind === 'reading') return `（読みが分かれる${e.axis ? `（${e.axis}）` : ''}：${e.readings.map((r) => r.ja).join('／')}）`;
  return d.assigned ? `（語義${e.rivalSense}「${labelOf(e.rivalSense)}」とも読める）` : `（語義${e.sense}に割り当て。こちらでも読める）`;
}
function exampleItem(lang, x, note, reason, candNote) {
  const t = T[lang];
  const vt = (trans[lang][x.book + ' ' + x.ch] || {})[String(x.v)];
  const gk = greekOf.get(`${x.book} ${x.ch}:${x.v}`);
  const bn = bookName(lang, bookByKey.get(x.book));
  return `<li><p class="sp-ref">${esc(bn)} ${x.ch}:${x.v}${candNote ? ` <span class="sp-note sp-cand">${esc(candNote)}</span>` : ''}</p><p class="sp-greek" lang="grc">${esc(gk)}</p>${vt ? `<p class="sp-trans">${esc(vt)}</p>` : ''}${note ? `<p class="sp-note sp-divided">${esc(note)}</p>` : ''}${reason ? `<p class="sp-note sp-reason">理由：${esc(reason)}</p>` : ''}<p><a href="${refUrl(lang, x)}">${esc(t.readVerse(bn, x.ch, x.v))}</a></p></li>`;
}

function buildWord(lang, rep) {
  const t = T[lang];
  const entry = igsdByStrong.get(rep);
  const data = readLemma(rep);
  const lemma = nfc(entry.lemma);
  const tr = translit(lemma);
  const a = assigned.get(rep) || { count: 0, multi: 0, forms: new Map(), senses: new Map() };
  if (a.count !== entry.total) { console.error(`STOP: ${rep} の index total(${entry.total}) と対応表(${a.count})が一致しない`); process.exit(2); }
  const count = a.count.toLocaleString('en-US');
  const lk = lang === 'ja' ? '' : '_' + lang;
  const pick = (s, field) => {
    if (!s[field + lk] && s[field]) omitted.langFallback.push(`${lang}:${rep}:${s.id}:${field}`);
    return s[field + lk] || s[field] || '';
  };
  const parts = [];
  const jaLabel = (sid) => (data.senses.find((x) => String(x.id) === String(sid)) || {}).label || '';
  const linked = new Set(); // #905：このページですでにリンクした語ページ
  parts.push(`<h1><span class="sp-greek" lang="grc">${esc(lemma)}</span> <span class="sp-tr">${esc(tr)}</span> <span class="sp-id">${esc(rep)}</span></h1>`);
  if (lang === 'en') parts.push(`<p class="sp-note sp-unverified">${esc(EN_UNVERIFIED)}</p>`); // #722：英語の未確認の明示（文面は凍結）。h1 の直後＝ページ冒頭
  if (lang === 'ja') parts.push(`<p class="sp-answer">${esc(answerJa(lemma, entry, a, jaLabel))}</p>`); // #905：見出しの直後・語源の前
  const ety = lang === 'ja' ? etymology[rep] : null; // 語義の前。語源のない語・他言語には出さない
  if (ety && ety.text) parts.push(`<p class="sp-note sp-etym">語源 ${etymHtml(rep, ety.text, linked)}</p>`);
  const src = sourceText(lang, data);
  if (src) parts.push(`<p class="sp-note">${esc(src)}</p>`);
  // 主ボタン（全用例へ）は見出し語ブロックの直後に置く（#437：表示順と HTML の順番を一致させる）
  // 見出し語の形が原文の lemma と違う見出し（σύμφορος／原文は σύμφορον）は、原文の lemma で検索へ送る（見出し語の形では0件になる。#822）
  parts.push(`<p class="sp-bridge"><a href="/${lang}/search/${encodeURIComponent(searchLemma(rep, lemma))}">${esc(t.allUses)}</a></p>`);
  parts.push(`<section><h2>${t.freq}</h2><p class="sp-num">${count}${t.freqUnit}</p>${a.multi ? `<p class="sp-note sp-multi">${esc(t.multiNote(a.multi.toLocaleString('en-US')))}</p>` : ''}</section>`);

  // NGSD の語義（用例は対応表で語義ごとに）
  const labels = [];
  const dv = lang === 'ja' ? dividedBySense.get(rep) : null; // #488：日本語の語ページのみ
  const labelOf = (sid) => { const s2 = data.senses.find((x) => String(x.id) === String(sid)); return s2 ? pick(s2, 'label') : ''; };
  const items = data.senses.map((s) => {
    const label = pick(s, 'label'), def = pick(s, 'def');
    labels.push(label);
    const sv = a.senses.get(String(s.id));
    const cnt = (entry.senses.find((x) => String(x.id) === String(s.id)) || {}).count;
    if ((sv ? sv.count : 0) !== Math.round(cnt * SHARE_DEN)) { console.error(`STOP: ${rep} 語義 ${s.id} の件数が index と対応表で一致しない`); process.exit(2); }
    let ex = sv ? pickExamples(sv.verses) : [];
    /* #488：競合のある用例は、代表の3例に入っていなくても必ず載せる（本文の順）。語義参照型は競合する語義側にも載せる */
    const dm = dv && dv.get(String(s.id));
    if (dm) {
      const key = (x) => `${x.book} ${x.ch}:${x.v}`;
      const have = new Set(ex.map(key));
      const pos = (x) => { const b = bookByKey.get(x.book); return [books.indexOf(b), x.ch, x.v]; };
      const cmp = (a, b) => { const p = pos(a), q = pos(b); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; };
      ex = [...ex, ...[...dm.values()].map((d) => d.x).filter((x) => !have.has(key(x)))].sort(cmp);
    }
    /* #637：確定した用例が無く候補としてだけ現れる語義には、候補の用例を1件、注記つきで出す（確定した用例とは言わない） */
    const candEx = !ex.length && sv && sv.candVerses.length ? pickExamples(sv.candVerses).slice(0, 1) : [];
    if (!ex.length && !candEx.length) omitted.senseExamples.push(`${lang}:${rep}:${s.id}`);
    const exNote = (x) => { const d = dm && dm.get(`${x.book} ${x.ch}:${x.v}`); return d ? dividedNote(d, labelOf) : ''; };
    /* #491：理由は項目（語義）単位なので、この語義の用例の並びで項目ごとに最初の注記の直後に1回だけ出す（日本語のみ） */
    const reasonShown = new Set();
    const exReason = (x) => {
      const d = dm && dm.get(`${x.book} ${x.ch}:${x.v}`);
      if (!d || !d.entry.reason || !d.entry.reason.ja || reasonShown.has(d.entry)) return '';
      reasonShown.add(d.entry);
      return d.entry.reason.ja;
    };
    return `<li><strong>${esc(label)}</strong> <span class="sp-cnt">(${fmtCount(cnt)})</span>${def ? `<br>${esc(def)}` : ''}${s.layers ? `<br><span class="sp-note">${esc(attestText(lang, s.layers))}</span>` : ''}${ex.length ? `<ul class="sp-ex">${ex.map((x) => exampleItem(lang, x, exNote(x), exReason(x))).join('')}</ul>` : ''}${candEx.length ? `<ul class="sp-ex sp-ex-cand">${candEx.map((x) => exampleItem(lang, x, '', '', t.candNote)).join('')}</ul>` : ''}</li>`;
  });
  parts.push(`<section><h2>${t.senses}</h2><ol>${items.join('')}</ol></section>`);

  // 出現形（対応表で割り当てられたトークン）
  const agg = new Map();
  for (const [k, n] of a.forms) { const form = k.split('|')[0]; const lab = morphLabel(lang, k); const kk = form + '\u0000' + lab; agg.set(kk, (agg.get(kk) || 0) + n); }
  const formRows = [...agg.entries()].map(([k, n]) => { const [form, lab] = k.split('\u0000'); return { form, lab, n }; })
    .sort((x, y) => y.n - x.n || (x.form < y.form ? -1 : x.form > y.form ? 1 : x.lab < y.lab ? -1 : 1));
  const shown = formRows.slice(0, 40);
  parts.push(`<section><h2>${t.forms}</h2><ul class="sp-forms">${shown.map((f) => `<li><span class="sp-greek" lang="grc">${esc(f.form)}</span>${f.lab ? ` — ${esc(f.lab)}` : ''} <span class="sp-cnt">${f.n.toLocaleString('en-US')}</span></li>`).join('')}</ul>${formRows.length > shown.length ? `<p class="sp-note">${esc(t.formsMore(formRows.length - shown.length))}</p>` : ''}</section>`);

  if (lang === 'ja') { const dist = distSections(rep, lemma, data, jaLabel); if (dist) parts.push(dist); } // #920
  if (lang === 'ja') { const rel = relatedSection(rep, linked); if (rel) parts.push(rel); } // #905：本文の末尾

  const canon = wordUrl(lang, rep);
  const title = t.wordTitle(lemma, rep, tr);
  const desc = lang === 'ja' ? descJa(lemma, entry, a, jaLabel) : t.wordDesc(lemma, rep, tr, count, labels.slice(0, 5).join('; '));
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'DefinedTerm', name: lemma, termCode: rep, alternateName: tr,
    inLanguage: 'grc', url: ORIGIN + canon,
    inDefinedTermSet: { '@type': 'DefinedTermSet', name: lang === 'ja' ? 'ギリシャ語新約聖書の語（BibleGreen）' : lang === 'sv' ? 'Ord i det grekiska Nya testamentet (BibleGreen)' : 'Greek New Testament words (BibleGreen)' },
    description: lang === 'ja' ? desc : labels.join('; '), // #909：日本語は meta description と同じ文
  };
  return shell(lang, { title, desc, canon, alts: altLinks((l) => wordUrl(l, rep), lang === 'sv' ? WORD_LANGS : LANGS), jsonld, body: parts.join('\n') });
}

const wordGlossShort = (lang, rep) => glossOf(lang, rep, lemmaOf(rep));
function buildChapter(lang, idx) {
  const t = T[lang];
  const { book, ch, verses, chCount } = chapters[idx];
  const bn = bookName(lang, book);
  const tv = trans[lang][book.key + ' ' + ch] || {};
  const parts = [];
  parts.push(`<h1>${esc(t.chapterHead(bn, ch))}</h1>`);
  parts.push(`<p class="sp-bridge"><a href="/${lang}/${book.key}/${ch}">${esc(t.readChapter)}</a></p>`);
  const vs = verses.map((v) => `<li id="v${v.v}"><span class="sp-vn">${esc(t.verseLabel(v.v))}</span><p class="sp-greek" lang="grc">${esc(v.greek)}</p>${tv[String(v.v)] ? `<p class="sp-trans">${esc(tv[String(v.v)])}</p>` : ''}</li>`);
  parts.push(`<section><h2>${t.greekLabel} / ${esc(t.transLabel)}</h2><ol class="sp-verses">${vs.join('')}</ol></section>`);
  const top = [...chCount.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || Number(a[0].slice(1)) - Number(b[0].slice(1))).slice(0, 8);
  if (top.length) {
    parts.push(`<section><h2>${t.chapterWords}</h2><ul class="sp-words">${top.map(([rep, n]) => { const g = wordGlossShort(lang, rep); const w = `<span class="sp-greek" lang="grc">${esc(lemmaOf(rep))}</span>`; return `<li>${pageHas.has(rep) ? `<a href="${wordUrl(lang, rep)}">${w}</a>` : w}${g ? ` — ${esc(g)}` : ''} <span class="sp-cnt">${n}</span></li>`; }).join('')}</ul></section>`);
  }
  const prev = chapters[idx - 1], next = chapters[idx + 1];
  const nav = [];
  if (prev) nav.push(`<a href="${chapterUrl(lang, prev.book.key, prev.ch)}" rel="prev">← ${esc(t.prev)}（${esc(t.chapterHead(bookName(lang, prev.book), prev.ch))}）</a>`);
  if (next) nav.push(`<a href="${chapterUrl(lang, next.book.key, next.ch)}" rel="next">${esc(t.next)}（${esc(t.chapterHead(bookName(lang, next.book), next.ch))}） →</a>`);
  parts.push(`<nav class="sp-nav">${nav.join(' ')}</nav>`);
  const canon = chapterUrl(lang, book.key, ch);
  return shell(lang, {
    title: t.chapterTitle(bn, ch), desc: t.chapterDesc(bn, ch, verses.length), canon,
    alts: altLinks((l) => chapterUrl(l, book.key, ch)), jsonld: null, body: parts.join('\n'),
  });
}

/* ───────── 生成 ───────── */
const t0 = Date.now();
for (const lang of WORD_LANGS) {
  for (const rep of pageSet) {
    files.set(path.join(WORDS, lang, 'word', rep, 'index.html'), buildWord(lang, rep));
    stats.wordFiles++; stats.perLang[lang]++;
  }
  if (!LANGS.includes(lang)) continue; // 章ページは ja・en・es のみ（sv は語ページだけ。#441）
  chapters.forEach((c, i) => {
    files.set(path.join(PUB, lang, 'book', c.book.key, String(c.ch), 'index.html'), buildChapter(lang, i));
    stats.chapterFiles++; stats.perLang[lang]++;
  });
}

/* sitemap-pages-{ja,en,sv}.xml（言語別。#906。各 URL に hreflang の相互参照）。
   sitemap.xml（index）に載せるのは ja だけ。en・sv は作るが載せない（巡回の優先を日本語に寄せる。ページ・URL・hreflang は変えない） */
const sitemapOf = (lang) => {
  const sm = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- 生成物（scripts/build-static-pages.cjs）。直接編集しない。 -->',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];
  const addUrl = (urlFn, alts) => {
    sm.push('  <url>');
    sm.push(`    <loc>${ORIGIN}${urlFn(lang)}</loc>`);
    for (const a of alts) sm.push(`    <xhtml:link rel="alternate" hreflang="${a}" href="${ORIGIN}${urlFn(a)}"/>`);
    sm.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${ORIGIN}${urlFn('ja')}"/>`);
    sm.push('  </url>');
  };
  /* sv の語ページ（#441）：hreflang は sv 側のみ 3 言語で相互参照を持つ。章ページは無い */
  for (const rep of pageSet) addUrl((l) => wordUrl(l, rep), LANGS.includes(lang) ? LANGS : WORD_LANGS);
  if (LANGS.includes(lang)) for (const c of chapters) addUrl((l) => chapterUrl(l, c.book.key, c.ch), LANGS);
  sm.push('</urlset>');
  return sm.join('\n') + '\n';
};
for (const lang of WORD_LANGS) files.set(path.join(PUB, `sitemap-pages-${lang}.xml`), sitemapOf(lang));

/* PasteL の箇所別ページ（#913。ページ自体は public/_worker.js が作る）のサイトマップ：抜粋が3件以上ある章だけを、旧約 → 新約の順に載せる。
   それ未満の章は、ページの前後の章へのリンクから辿る。件数の数え方は Worker と同じ（1つの抜粋は章の中で1件） */
const PASTEL_SITEMAP_MIN = 3;
{
  const ix = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/pastel/index.json'), 'utf8'));
  const all = JSON.parse(fs.readFileSync(path.join(PUB, 'books.json'), 'utf8'));
  const sm = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- 生成物（scripts/build-static-pages.cjs）。直接編集しない。 -->',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const b of [...all.OT, ...all.NT]) {
    for (let ch = 1; ch <= b.chapters; ch++) {
      const verses = (ix.verses[b.key] || {})[ch];
      if (!verses || new Set(Object.values(verses).flat().map((x) => x[0])).size < PASTEL_SITEMAP_MIN) continue;
      sm.push('  <url>', `    <loc>${ORIGIN}/pastel/${b.key}/${ch}/</loc>`, '  </url>');
    }
  }
  sm.push('</urlset>');
  files.set(path.join(PUB, 'sitemap-pastel.xml'), sm.join('\n') + '\n');
}

/* 語ページ側のプロジェクト：本体の _headers の全パス共通ヘッダーを引き継ぐ（中継した応答には本体の _headers が掛からない）。
   404.html が無いと Pages は SPA 扱いになり、無い語でも 200 を返すので置く。 */
const commonHeaders = /^\/\*\r?\n(?:[ \t]+.*\r?\n)+/m.exec(fs.readFileSync(path.join(PUB, '_headers'), 'utf8'));
if (!commonHeaders) { console.error('STOP: public/_headers に /* の節が無い'); process.exit(2); }
/* #722：語ページ側のプロジェクトに眠らせてある words/es は、中継先の直接 URL からも検索に載せない（本体の /es/word/* は Worker が 410 で閉じる） */
files.set(path.join(WORDS, '_headers'), commonHeaders[0].replace(/\s*$/, '\n') + '\n/es/*\n  X-Robots-Tag: noindex\n');
files.set(path.join(WORDS, '404.html'), '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="robots" content="noindex">\n<title>404 | BibleGreen</title>\n</head>\n<body>\n<p>404 — Not found. <a href="/">BibleGreen</a></p>\n</body>\n</html>\n');

/* ───────── 書き出し ───────── */
let changed = 0;
for (const [abs, content] of files) {
  const cur = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  if (cur !== content) {
    changed++;
    if (!CHECK) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, content); }
  }
}
/* index に無い語ページと、public 側に残った語ページ（方式A以前の出力）は削除 */
const removed = [];
const drop = (abs) => { removed.push(path.relative(ROOT, abs)); changed++; if (!CHECK) fs.rmSync(abs, { recursive: true }); };
for (const lang of WORD_LANGS) {
  const dir = path.join(WORDS, lang, 'word');
  for (const name of (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [])) if (!pageHas.has(name)) drop(path.join(dir, name));
  const old = path.join(PUB, lang, 'word'); // 方式A以前の出力
  if (fs.existsSync(old)) drop(old);
}
const oldSitemap = path.join(PUB, 'sitemap-pages.xml'); // #906 以前の1本にまとめた出力
if (fs.existsSync(oldSitemap)) drop(oldSitemap);
const ms = Date.now() - t0;
const total = stats.wordFiles + stats.chapterFiles;
console.log(JSON.stringify({
  words: pageSet.length, assignments: Object.keys(senseMap).length,
  wordFiles: stats.wordFiles, chapterFiles: stats.chapterFiles, totalHtml: total, perLang: stats.perLang,
  sitemapUrls: total, changedFiles: changed, removed, check: CHECK, ms,
  omitted: {
    senseWithoutExamples: omitted.senseExamples.length, langFallbackToJa: omitted.langFallback.length,
  },
}, null, 1));
if (CHECK && changed) process.exit(1);
