#!/usr/bin/env node
/**
 * build-ngsd-pdf-sample.cjs — キュー #411 NGSD辞書 PDF の組版サンプル（箇所中心形）
 *
 * #413 改訂：範囲の本文（ギリシャ語＋口語訳）の節を除き、収録順をギリシャ語アルファベット順から範囲内の初出順に変更。
 *
 * #414 改訂：各項目から状態行（確定・全用例割り当て＋拡張照合の出どころ）と語義ごとの裏づけ行、「NGSD 未収録」の説明行を除いた。
 * 根拠の説明（拡張照合／拡張照合（新約のみ））は凡例に一度だけ載せる。固有名詞は、同定ドラフト（proper-nouns/drafts/）が
 * あれば、範囲内のトークンが属する同定（と役割・表記）を見出しの下に示す。ドラフトがない固有名詞は注記なしで見出し・用例・形のみ。
 *
 * #418 拡張：検索のヒット集合を入力にするモード（--hits <json>）を追加。Greekn（/search）の URL が小辞典として何を意味するかの
 * 検証用。入力 JSON は { title, url, note?, allSenses?, gis:[globalIdx…] }（scripts/search-hits-harness.cjs で検索画面から取り出した
 * 新約のヒット）。項目＝ヒットしたトークンの見出し語、並び＝ヒット集合内の初出順（新約の書・章・節の順）、中心の語義＝ヒットに
 * 割り当てられた語義（ヒット件数の多い順）。allSenses（単一の見出し語に解決されるパターン）は全語義を全文で載せる。
 * 範囲モード（--range）の出力は変えない。
 *
 * #419 拡張（--hits のみ。範囲モードの出力は変えない）：ユーザー決定（2026-11-28）の反映。入力 JSON に任意項目を追加：
 *   notes[]（冒頭の注記）・formLine（活用形の1行）・boldGis[]（用例の中で太字にする入力形のトークン。省略時はヒット全部）・
 *   conf{gi:%}（用例ごとの確信度）・revSenses["G4166:1",…]（語義ラベルへの照合で当たった語義。全文で先に並べる。ヒットのトークンが
 *   無い見出し語も項目に立てる）・revCount{senses,headwords}。allSenses は見出し語が1つに決まる場合だけ有効（複数にまたがれば
 *   ヒットの語義を全文・他は1行）。
 *
 * #417 改訂：利用者に見える用語を置き換えた（レンマ→見出し語、成句→フレーズ。冒頭の「収録見出し語」、凡例、各項目のフレーズ欄）。
 *
 * #416 改訂：出典欄の語義クレジットから編者名を外し、ヘッダーと同じ「NGSD（New Testament Greek Sense Database）」の表記にそろえた。
 *
 * #415 改訂：低頻度帯（collation: extended）の語義に、裏づけの範囲を示すタグ（新約のみ／新約・LXX／新約・使徒教父／
 * 新約・LXX・使徒教父）を付けた。データ源は lemmas/*.json の senses[].layers（Greekn 語ページの出どころ表示 #406 と同じ系）。
 * 本体（collation なし）の語義にはタグを付けない。語ページへのリンクはクリックできるリンクに短い URL を併記。
 * ヘッダーの語義クレジットを「NGSD（New Testament Greek Sense Database）」に変更。
 * 縮小印刷の再発防止：印刷幅で横方向のはみ出しを検査し、あれば停止する（#413 で約74%に縮小された事故への対策）。
 *
 * 範囲（例：ROM 1:1 / ROM 1）に出るレンマを集め、NGSD の公開データから箇所中心形の小辞典を
 * A4 の HTML に組み、Playwright（Chromium）で PDF に印刷する。サンプル提示用で、/pdf の生成サービスではない。
 *
 * 入力（読み取りのみ）：
 *   proper-nouns/drafts/<Strong>.json（固有名詞の同定ドラフト。あれば）
 *   public/assets/data/igsd/index.json・lemmas/*.json・sense-map-gi.json（NGSD）
 *   public/bible_data/nt/{BOOK}/{ch}.json（本文・形態）
 *   public/books.json（書名）
 *
 * 方針（L-0）：
 *   - データにある語義・件数・定義文・成句をそのまま載せる。語義を選ばない・補わない・言い換えない。
 *   - 「その箇所の語義」は sense-map-gi の割り当てのみに従う。NGSD に項目のない語は、見出しと
 *     本文由来の事実（品詞・出現数・出現形）と、あれば同定ドラフトの内容だけを載せ、説明は添えない（静寂）。
 *   - LXX の用例は載せない（キュー #411 の指定）。lemma の note（LXX の箇所を含む）も載せない。
 *   - 生成日以外は決定的（同じ入力から同じ HTML）。
 *
 * #445 拡張（--hits の日本語のみ。範囲モード・--lang sv の出力は変えない）：ユーザー決定（2026-12-01）。全文で載せる語義ごとに
 *   代表例（箇所とギリシャ語本文。その語義が割り当てられた語を太字）を1つ付ける。選び方・節本文の字数・組版は /pdf の組版部品
 *   （public/app/pdf/booklet-builder.js の pickExamples・buildVerseIndex・exampleHtml・EX_CSS・EX_HOWTO）をそのまま使い、ここには書かない。
 *
 * #482 拡張（日本語のみ。--lang sv の出力は変えない）：ユーザー決定（2026-12-02）。範囲モードを「ギリシャ語の文ごとの本文ブロック（口語訳を主の行とし、
 *   アラインメントで対応するギリシャ語を語順番号つきで真下に置く）＋その文に初めて出る見出し語の項目」の繰り返しにし、代表例に口語訳を添え、出典に口語訳の行を足す。
 *   組版は /pdf の組版部品（booklet-builder.js の textUnits・interleave・TX_CSS・TX_HOWTO・exampleHtml・CREDIT_JA）をそのまま使う。
 *   （#413 で外した「範囲の本文」の節を、/pdf の冊子として新しい体裁で戻したもの）
 *
 * #NTSSV 拡張：--lang sv（スウェーデン語版。ラベル・凡例・出典を sv にする。語義の label_sv / def_sv を使う）と --no-here（単語中心形：用例・形の列を省く）。
 *   --lang を省くと従来どおり日本語（出力はバイト単位で不変）。
 *
 * 実行：
 *   node scripts/build-ngsd-pdf-sample.cjs --range "ROM 1:1" --out docs/samples/ngsd-pdf/rom-1-1 [--date 2026-11-27] [--no-pdf]
 *   --out は拡張子なしのパス。<out>.html と <out>.pdf を書く。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const LINK_HOST = 'moreskosh.com'; // 語ページへのリンク（https://moreskosh.com/ja/word/G…/）

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const RANGE = arg('--range', 'ROM 1:1');
const HITS_FILE = arg('--hits', null);   // #418：検索のヒット集合モード
const HITS = HITS_FILE ? JSON.parse(fs.readFileSync(path.resolve(HITS_FILE), 'utf8')) : null;
const OUT = arg('--out', null);
const LANG = arg('--lang', 'ja');
const SV = LANG === 'sv';
const NO_HERE = args.includes('--no-here');
if (!['ja', 'sv'].includes(LANG)) { console.error('STOP: --lang は ja か sv'); process.exit(2); }
const DATE = arg('--date', new Date().toISOString().slice(0, 10));
const NO_PDF = args.includes('--no-pdf');
const EX = !!HITS && !SV; // #445：代表例は日本語のヒット冊子（全文の語義）に付ける。範囲モードには付けない
const TX = !HITS && !SV; // #482：本文ブロックは日本語の範囲モード（箇所中心形）にだけ付ける。--lang sv の出力は変えない
if (!OUT) { console.error('usage: (--range "ROM 1:1" | --hits <hits.json>) --out <path-without-ext>'); process.exit(2); }

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nfc = (s) => String(s).normalize('NFC');
const num = (n) => Number(n).toLocaleString(SV ? 'sv-SE' : 'en-US', { maximumFractionDigits: 2 }); // count は按分で小数になり得る（NTSDB 0.5.0）

require(path.join(PUB, 'assets/js/translit.js'));
const translit = globalThis.Translit.of;
require(path.join(PUB, 'app/pdf/booklet-builder.js')); // #445 代表例の規則（package.json が type: module なので ESM として読まれ、globalThis に載る）
const BB = globalThis.BookletBuilder;
/* #488：判断が分かれる箇所の競合（日本語の範囲モードのみ。/pdf の組版部品と同じ行を BB.dividedLines で組む） */
const DIVIDED = !HITS && !SV ? JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/igsd/divided.json'), 'utf8')) : null;


/* ───────── スウェーデン語の固定文言（--lang sv のときだけ使う） ───────── */
const SVI = SV ? JSON.parse(fs.readFileSync(path.join(PUB, 'assets/i18n/sv.json'), 'utf8')) : null;
const SVT = {
  product: 'NTSSV — Grekisk-svensk ordbok till Nya testamentet',
  formPlace: 'Platscentrerad form', formWord: 'Ordcentrerad form',
  range: 'Område', words: 'ord', hw: 'Ingående uppslagsord', of: 'varav NTSDB', gen: 'Genererad', senses: 'Betydelser',
  word: 'Uppslagsord', occ: 'Förekomster', occNt: 'Nya testamentet', nt: 'NT', times: 'ggr',
  other: 'Övriga betydelser', phrases: 'Fraser', forms: 'Former i passagen', role: 'Roll', url: 'Alla betydelser och exempel',
  cred: 'Källor',
  tags: { ntOnly: 'Endast NT', lxx: 'NT · LXX', fa: 'NT · apostoliska fäder', both: 'NT · LXX · apostoliska fäder' },
  pos: { noun: 'Substantiv', adj: 'Adjektiv', verb: 'Verb', prep: 'Preposition', conj: 'Konjunktion', det: 'Artikel', pron: 'Pronomen', adv: 'Adverb', ptcl: 'Partikel', num: 'Räkneord', intj: 'Interjektion' },
  morph: {
    person: { 1: '1:a person', 2: '2:a person', 3: '3:e person' }, number: { singular: 'singular', plural: 'plural' },
    gender: { masculine: 'maskulinum', feminine: 'femininum', neuter: 'neutrum' },
    case: { nominative: 'nominativ', genitive: 'genitiv', dative: 'dativ', accusative: 'ackusativ', vocative: 'vokativ' },
    tense: { present: 'presens', imperfect: 'imperfekt', future: 'futurum', aorist: 'aorist', perfect: 'perfekt', pluperfect: 'pluskvamperfekt' },
    voice: { active: 'aktiv', middle: 'medium', passive: 'passiv' },
    mood: { indicative: 'indikativ', subjunctive: 'konjunktiv', optative: 'optativ', imperative: 'imperativ', infinitive: 'infinitiv', participle: 'particip' },
    degree: { comparative: 'komparativ', superlative: 'superlativ' },
  },
  /* NTSDB の公開データにスウェーデン語が無い、同定ドラフト（label_ja）とフレーズ注釈（gloss）の文言。
     日本語の原文に対応するサンプル用の対訳で、データ本体には書き戻さない（要レビュー）。 */
  ident: {
    'G3972:1': 'aposteln Paulus (kallad även Saulus; missionär till hedningarna)',
    'G5547:1': 'Jesus (den som kallas Kristus)',
    'G2424:1': 'Jesus från Nasaret (Nya testamentets centrala gestalt; den som kallas Kristus)',
  },
  gloss: {
    'G2316:ὁ θεὸς καὶ πατήρ': '”Gud och Fader”. Fast benämning på Gud som Kristi Fader',
    'G2316:κύριος ὁ θεός': '”Herren Gud”. Benämning med ursprung i LXX som motsvarar hebreiskans יהוה אלהים',
    'G1519:εἰς τὸν αἰῶνα': 'för evigt',
    'G1519:εἰς τέλος': 'till slutet · fullständigt',
    'G1519:εἰς τὸ ὄνομα': 'i någons namn · som någons egen',
    'G1519:εἰς οὐδέν': 'till ingen nytta',
    'G1519:εἰς κενόν': 'förgäves · i onödan',
    'G3056:συναίρω λόγον': 'hålla uppgörelse; ordna ett tillfälle för uppgörelse. Fast uttryck för att kräva uträkning och redovisning av pengar eller handlingar',
  },
};
const svStop = (what) => { console.error('STOP: スウェーデン語の対訳表に無い：' + what); process.exit(2); };

/* ───────── 範囲 ───────── */
const m = /^([1-3]?[A-Z]{2,3})\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/.exec(HITS ? 'ROM 1' : RANGE.trim());
if (!m) { console.error('STOP: 範囲の形式が不正: ' + RANGE); process.exit(2); }
const BOOK = m[1], CH = Number(m[2]);
const V1 = m[3] ? Number(m[3]) : null, V2 = m[4] ? Number(m[4]) : V1;
const books = readJson('books.json').NT;
const bookByKey = new Map(books.map((b) => [b.key, b]));
if (!bookByKey.has(BOOK)) { console.error('STOP: 書名が不明: ' + BOOK); process.exit(2); }
const BOOK_JA = SV ? SVI['book.' + BOOK] : bookByKey.get(BOOK).name;
const rangeJa = HITS ? HITS.title : V1 == null ? (SV ? `${BOOK_JA} ${CH}` : `${BOOK_JA} ${CH}章`) : V1 === V2 ? `${BOOK_JA} ${CH}:${V1}` : `${BOOK_JA} ${CH}:${V1}–${V2}`;

/* ───────── 入力 ───────── */
const t0 = Date.now();
const igsdIndex = readJson('assets/data/igsd/index.json');
const igsdByStrong = new Map(igsdIndex.map((e) => [e.strong, e]));
const senseMap = readJson('assets/data/igsd/sense-map-gi.json');
const chTokens = HITS ? [] : readJson(`bible_data/nt/${BOOK}/${CH}.json`);
const inRange = (t) => V1 == null || (Number(t.verse) >= V1 && Number(t.verse) <= V2);
let rangeTokens = chTokens.filter(inRange);

/* 新約全体の Strong ごとのトークン数（NGSD 未収録語の出現数に使う。lemma 一致はアクセント・大文字を無視） */
const loose = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const ntCount = new Map(); // strong + '\u0000' + loose(lemma) → n
const verseKey = (t) => `${t.book} ${t.chapter}:${t.verse}`;
const byVerse = new Map();   // "ROM 1:1" → その節のトークン（KWIC 用）
const byGi = new Map();      // globalIdx → トークン（--hits 用）
const chapterToks = new Map(); // "ROM 1" → その章のトークン（#445 節の索引用）
for (const b of books) {
  for (let c = 1; c <= b.chapters; c++) {
    const toks = (!HITS && b.key === BOOK && c === CH) ? chTokens : readJson(`bible_data/nt/${b.key}/${c}.json`);
    chapterToks.set(b.key + ' ' + c, toks);
    for (const t of toks) {
      const k = t.strong + '\u0000' + loose(t.lemma);
      ntCount.set(k, (ntCount.get(k) || 0) + 1);
      const vk = verseKey(t);
      if (!byVerse.has(vk)) byVerse.set(vk, []);
      byVerse.get(vk).push(t);
      if (HITS) byGi.set(Number(t.globalIdx), t);
    }
  }
}
/* #445：節の索引（/pdf では生成物 booklet/nt-verses.json。ここでは同じ関数で本文から作る） */
const verseIndex = EX ? BB.buildVerseIndex(books, (k, c) => chapterToks.get(k + ' ' + c)) : null;
/* #482：アラインメント（JA1955）。読めない章は null（その分は口語訳なし＝静寂。/pdf と同じ） */
const readJsonOrNull = (p) => { try { return readJson(p); } catch (_) { return null; } };
const exHtml = (strong, sid) => {
  const p = BB.pickExamples([`${strong}:${sid}`], senseMap, verseIndex, books).get(`${strong}:${sid}`);
  return p ? BB.exampleHtml(p, byVerse.get(`${p.book} ${p.ch}:${p.verse}`), bookByKey.get(p.book).name, BB.alignSegs(readJsonOrNull(`assets/data/alignment/JA1955/${p.book}/${p.ch}.json`), p.book, p.ch, p.verse)) : '';
};
/* --hits：ヒットの globalIdx を本文データのトークンに引き当てる（新約の書・章・節の順＝globalIdx 順） */
if (HITS) {
  const miss = [];
  rangeTokens = [...new Set(HITS.gis.map(Number))].sort((a, b) => a - b).map((gi) => { const t = byGi.get(gi); if (!t) miss.push(gi); return t; }).filter(Boolean);
  if (miss.length) { console.error(`STOP: 本文データに無い globalIdx ${miss.length} 件：${miss.slice(0, 5).join(', ')}`); process.exit(2); }
}
const refLabel = (t) => (HITS ? `${SV ? SVI['book.' + t.book] : bookByKey.get(t.book).name} ${t.chapter}:${t.verse}` : `${CH}:${t.verse}`);
/* 用例ごとの確信度は印字しない（ユーザー決定 2026-12-01、キュー #435）。hits.json に conf があっても無視する */
const confOf = () => '';
/* cand：複数割り振りの用例（この語義は候補の1つ）。組版部品（booklet-builder.js）の hereLi と同じ形 */
const hereLi = (t, cand) => `<li${HITS ? ' class="lg"' : ''}><span class="ref">${esc(refLabel(t))}</span>${confOf(t)}${cand ? ' <span class="cand" title="複数の語義の候補です。確定した語義ではありません。">候補</span>' : ''} <span class="gk" lang="grc">${kwic(t)}</span></li>`;

/* ───────── ラベル表（品詞は app/ui/app-shell.js の pos、形態は scripts/build-static-pages.cjs の MORPH.ja と同じ） ───────── */
const POS = SV ? SVT.pos : { noun: '名詞', adj: '形容詞', verb: '動詞', prep: '前置詞', conj: '接続詞', det: '限定詞', pron: '代名詞', adv: '副詞', ptcl: '添語', num: '数詞', intj: '間投詞' };
const MORPH = SV ? SVT.morph : {
  person: { 1: '1人称', 2: '2人称', 3: '3人称' }, number: { singular: '単数', plural: '複数' },
  gender: { masculine: '男性', feminine: '女性', neuter: '中性' },
  case: { nominative: '主格', genitive: '属格', dative: '与格', accusative: '対格', vocative: '呼格' },
  tense: { present: '現在', imperfect: '未完了過去', future: '未来', aorist: 'アオリスト', perfect: '完了', pluperfect: '過去完了' },
  voice: { active: '能動', middle: '中動', passive: '受動' },
  mood: { indicative: '直説法', subjunctive: '接続法', optative: '希求法', imperative: '命令法', infinitive: '不定詞', participle: '分詞' },
  degree: { comparative: '比較級', superlative: '最上級' },
};
const MORPH_ORDER = ['mood', 'tense', 'voice', 'person', 'case', 'gender', 'number', 'degree'];
const morphLabel = (t) => MORPH_ORDER.map((k) => (t[k] && MORPH[k][t[k]]) || '').filter(Boolean).join(SV ? ' · ' : '・');

/* 語義ごとの根拠タグ（#415）。低頻度帯（collation: extended）の語義だけに付ける。
   データ源は lemmas/*.json の senses[].layers（{ nt, lxx, fathers }。lxx・fathers は 'attested' か 'none'）。
   本体（collation なし）の語義は layers を持たず、タグも付けない。想定外の値は推測せず停止する。 */
function tagText(data, s) {
  if (data.collation !== 'extended') return '';
  const L = s.layers;
  const ok = (v) => v === 'attested' || v === 'none';
  if (!L || !ok(L.lxx) || !ok(L.fathers)) { console.error(`STOP: ${data.strong} 語義 ${s.id} の layers が想定外：${JSON.stringify(L)}`); process.exit(2); }
  const lxx = L.lxx === 'attested', fa = L.fathers === 'attested';
  if (SV) return lxx && fa ? SVT.tags.both : lxx ? SVT.tags.lxx : fa ? SVT.tags.fa : SVT.tags.ntOnly;
  return lxx && fa ? '新約・LXX・使徒教父' : lxx ? '新約・LXX' : fa ? '新約・使徒教父' : '新約のみ';
}
const tagHtml = (data, s) => { const t = tagText(data, s); return t ? ` <span class="tg" data-sense="${esc(data.strong)}:${esc(s.id)}">${esc(t)}</span>` : ''; };

/* 固有名詞の同定ドラフト（proper-nouns/drafts/<Strong>.json。lemmaId grc:G3972 → G3972.json）。無ければ null */
let modernCache = null;
const modernRenderings = () => modernCache || (modernCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'proper-nouns/renderings-ja-modern.json'), 'utf8')));
const draftCache = new Map();
function loadDraft(lemmaId) {
  if (draftCache.has(lemmaId)) return draftCache.get(lemmaId);
  const m2 = /^grc:(G\d+)$/.exec(lemmaId || '');
  const p = m2 && path.join(ROOT, 'proper-nouns/drafts', m2[1] + '.json');
  const d = p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  /* #456：新改訳2017・新共同訳の形を形（form）単位で後ろに足す（scripts/build-booklet-data.cjs と同じ統合。出典は使わない） */
  if (d && Array.isArray(d.identifications)) {
    const mod = (modernRenderings().lemmas || {})[m2[1]] || {};
    for (const i of d.identifications) {
      const add = (((mod.identifications || {})[i.id] || {}).ja) || [];
      if (!add.length) continue;
      i.variants = i.variants || {};
      const ja = i.variants.ja = (i.variants.ja || []).slice();
      for (const v of add) if (v.form && !ja.some((x) => x.form === v.form)) ja.push({ form: v.form });
    }
  }
  draftCache.set(lemmaId, d);
  return d;
}
const warnings = [];

/* 成句の参照（"ROM 15:6"）を書名に */
const refJa = (r) => { const x = /^(\S+)\s+(.+)$/.exec(r); const b = x && bookByKey.get(x[1]); return b ? `${SV ? SVI['book.' + b.key] : b.name} ${x[2]}` : r; };

/* ───────── 範囲の語をレンマに寄せる ───────── */
/* キー：NGSD の割り当てがあれば割り当て元の見出し語の strong、無ければ lemma（アクセント・大文字を無視）。
   NGSD 未収録語は同じ lemma の別 Strong（例：ἐγώ の G1473・G1691・G2257・G3450）を1項目にまとめる。 */
const entries = new Map();
for (const t of rangeTokens) {
  const sm = senseMap[String(t.globalIdx)];
  const key = sm ? sm.split(':')[0] : 'X:' + loose(t.lemma);
  if (!entries.has(key)) entries.set(key, { key, ngsd: !!sm, strong: sm ? key : t.strong, strongsX: new Set(), lemmaIds: new Set(), lemma: sm ? nfc(igsdByStrong.get(key).lemma) : nfc(t.lemma), toks: [] });
  const e = entries.get(key);
  if (!sm) { e.strongsX.add(t.strong); e.lemmaIds.add(t.lemmaId); }
  const sv = sm ? sm.split(':')[1] : null; // 複数割り振り（NTSDB 0.5.0）の "1|2" は候補の集合
  e.toks.push({ t, sense: sv, senses: sv ? sv.split('|') : [] });
}

/* 収録順：範囲内での初出順（各レンマの最初のトークンの位置。節、次いで章ファイル内の配列順）。
   Map は挿入順を保つので、rangeTokens を配列順に走査した上のループの挿入順がそのまま初出順になる。 */
let list = [...entries.values()];
/* #419：語義ラベルへの照合で当たった語義（revSenses）。ヒットのトークンが無い見出し語も項目に立て、逆引きの見出し語を先に並べる
   （ヒットのトークンがある見出し語は初出順、無いものは Strong 番号順。続けて、グロスの部分一致でのみ当たった見出し語を初出順） */
const REV = HITS && Array.isArray(HITS.revSenses) ? HITS.revSenses.map((x) => { const [st, sid] = x.split(':'); return { strong: st, sense: String(sid) }; }) : [];
const revBy = (strong) => REV.filter((r) => r.strong === strong).map((r) => r.sense).sort((a, b) => Number(a) - Number(b));
if (REV.length) {
  for (const r of REV) {
    if (!igsdByStrong.has(r.strong)) { console.error(`STOP: revSenses の見出し語が NTSDB に無い ${r.strong}`); process.exit(2); }
    if (!entries.has(r.strong)) entries.set(r.strong, { key: r.strong, ngsd: true, strong: r.strong, strongsX: new Set(), lemmaIds: new Set(), lemma: nfc(igsdByStrong.get(r.strong).lemma), toks: [] });
  }
  const isRev = (e) => REV.some((r) => r.strong === e.strong && e.ngsd);
  const all = [...entries.values()];
  const withToks = all.filter((e) => isRev(e) && e.toks.length);
  const noToks = all.filter((e) => isRev(e) && !e.toks.length).sort((a, b) => Number(a.strong.slice(1).replace(/\D.*/, '')) - Number(b.strong.slice(1).replace(/\D.*/, '')) || (a.strong < b.strong ? -1 : 1));
  list = [...withToks, ...noToks, ...all.filter((e) => !isRev(e))];
}
/* 全語義を全文にするのは、見出し語が1つに決まる場合だけ（複数にまたがる場合はヒットの語義を全文・他は1行） */
const ALL_SENSES = !!(HITS && HITS.allSenses && list.length === 1 && list[0].ngsd);

/* ───────── KWIC（その箇所の用例：節の中の語を前後5語で示す） ───────── */
const tokText = (t) => nfc(t.text) + (t.after || '');
const BOLD_GIS = HITS && Array.isArray(HITS.boldGis) ? new Set(HITS.boldGis.map(Number)) : null;
function kwic(t) {
  const vs = byVerse.get(verseKey(t));
  const i = vs.indexOf(t);
  const W = 5;
  const a = Math.max(0, i - W), b = Math.min(vs.length, i + W + 1);
  /* #434：pairWords（関係タブの語1・語2）があるとき、窓の中の相手の語（この項目の語でないほう）のトークンに点線の下線 */
  const PW = HITS && Array.isArray(HITS.pairWords) && HITS.pairWords.length === 2 ? HITS.pairWords.map(loose) : null;
  const partner = PW ? (loose(t.lemma) === PW[0] ? PW[1] : loose(t.lemma) === PW[1] ? PW[0] : null) : null;
  const tt = (u) => (partner && loose(u.lemma) === partner ? `<span class="hl">${esc(tokText(u))}</span>` : esc(tokText(u)));
  const pre = partner ? vs.slice(a, i).map(tt).join(' ') : vs.slice(a, i).map(tokText).join(' ');
  const post = partner ? vs.slice(i + 1, b).map(tt).join(' ') : vs.slice(i + 1, b).map(tokText).join(' ');
  const hitTag = BOLD_GIS && !BOLD_GIS.has(Number(t.globalIdx)) ? 'span class="hl"' : 'b'; // #419：boldGis があるとき、入力した形以外のヒットは太字にしない
  return `${a > 0 ? '… ' : ''}${partner ? pre : esc(pre)} <${hitTag}>${esc(tokText(t))}</${hitTag.split(' ')[0]}> ${partner ? post : esc(post)}${b < vs.length ? ' …' : ''}`.replace(/\s+/g, ' ').trim();
}

/* ───────── 固有名詞の同定（ドラフトがあるときだけ。範囲内のトークンが属する同定・役割のみ） ───────── */
function identHtml(e) {
  const out = [];
  for (const lid of e.lemmaIds) {
    const d = loadDraft(lid);
    if (!d) continue;
    const hit = new Map(); // 同定 id → { ident, roles: Map }
    for (const x of e.toks) {
      if (x.t.lemmaId !== lid) continue;
      const ref = verseKey(x.t);
      const ids = d.identifications.filter((i) => (i.refs || []).includes(ref));
      if (ids.length > 1) warnings.push(`複数の同定に該当 ${lid} ${ref}: ${ids.map((i) => i.id).join('・')}（候補をすべて表示）`);
      for (const i of ids) {
        if (!hit.has(i.id)) hit.set(i.id, { ident: i, roles: new Map() });
        for (const r of (i.roles || [])) if ((r.refs || []).includes(ref)) hit.get(i.id).roles.set(r.id, r);
      }
    }
    for (const { ident, roles } of hit.values()) {
      let identLabel = ident.label_ja;
      if (SV) { identLabel = SVT.ident[d.strong + ':' + ident.id]; if (!identLabel) svStop('同定 ' + d.strong + ':' + ident.id); }
      const p = [`<div class="cs"><p class="cl"><span class="lb">${esc(identLabel)}</span></p>`];
      if (SV && roles.size) svStop('役割 ' + d.strong);
      for (const r of roles.values()) {
        p.push(`<p class="rl"><span class="k">役割</span>${esc(r.label_ja)} <span class="cnt">${num(r.count)}回</span> <span class="refs">（${esc((r.refs || []).map(refJa).join('、'))}）</span></p>`);
      }
      const forms = ((ident.variants || {}).ja || []).map((v) => v.form).filter(Boolean);
      if (forms.length && !SV) p.push(`<p class="rl"><span class="k">表記</span>${esc(forms.join('、'))}</p>`);
      p.push('</div>');
      out.push(p.join(''));
    }
  }
  return out.join('\n');
}

/* ───────── エントリの組版 ───────── */
const omitted = { noNgsd: [], noDef: [] };
function entryHtml(e) {
  const pos = [...new Set(e.toks.map((x) => POS[x.t.class] || x.t.class))].join('・');
  const tr = translit(e.lemma);
  const h = [];
  if (e.ngsd) {
    const idx = igsdByStrong.get(e.strong);
    const data = readJson(`assets/data/igsd/lemmas/${e.strong}.json`);
    const strongs = (idx.strongs || [e.strong]).filter((s) => s !== e.strong);
    h.push(`<div class="hw"><span class="gk lemma" lang="grc">${esc(e.lemma)}</span> <span class="tr">${esc(tr)}</span> <span class="meta">${esc(e.strong)}${strongs.length ? `（${esc(strongs.join('・'))} を含む）` : ''}　<span class="nw">${pos ? esc(pos) + '　' : ''}${SV ? `${SVT.nt} ${num(idx.total)} ${SVT.times}` : `新約 ${num(idx.total)}回`}</span></span></div>`);

    /* 中心の語義：範囲モードは番号順。--hits はヒット件数の多い順（同数は番号順）。allSenses は全語義（番号順） */
    const hitN = (sid) => e.toks.filter((x) => x.senses.includes(sid)).length;
    const revIds = HITS ? revBy(e.strong) : [];
    const central = ALL_SENSES ? data.senses.map((x) => String(x.id))
      : [...new Set([...revIds, ...[...new Set(e.toks.flatMap((x) => x.senses))].sort((a, b) => (HITS ? hitN(b) - hitN(a) : 0) || Number(a) - Number(b))])];
    for (const sid of central) {
      const s = data.senses.find((x) => String(x.id) === sid);
      const cnt = idx.senses.find((x) => String(x.id) === sid).count;
      if (!s.def) omitted.noDef.push(`${e.strong}:${sid}`);
      const here = NO_HERE ? [] : e.toks.filter((x) => x.senses.includes(sid));
      const sLabel = SV ? s.label_sv : s.label, sDef = SV ? s.def_sv : s.def;
      if (SV && (!sLabel || (s.def && !sDef))) { console.error(`STOP: label_sv/def_sv が無い ${e.strong}:${sid}`); process.exit(2); }
      h.push(`<div class="cs"><p class="cl"><span class="sn">${esc(sid)}</span><span class="lb">${esc(sLabel)}</span> <span class="cnt">${SV ? `${SVT.nt} ${num(cnt)} ${SVT.times}` : `新約 ${num(cnt)}回`}</span>${tagHtml(data, s)}</p>` +
        (s.def ? `<p class="df">${esc(sDef)}</p>` : '') + (EX ? exHtml(e.strong, sid) : '') +
        (here.length ? `<ul class="here">${here.map((x) => hereLi(x.t, x.senses.length > 1)).join('')}</ul>` : '') +
        (DIVIDED ? BB.dividedLines(DIVIDED, here.map((x) => Number(x.t.globalIdx)), data, (gi) => refLabel(here.find((x) => Number(x.t.globalIdx) === gi).t), sid) : '') + '</div>');
    }
    const others = data.senses.filter((s) => !central.includes(String(s.id)));
    if (others.length) {
      h.push(`<p class="ot"><span class="k">${SV ? SVT.other : '他の語義'}</span>${others.map((s) => `<span class="o"><span class="sn2">${esc(s.id)}</span>${esc(SV ? s.label_sv : s.label)} <span class="cnt">${num(idx.senses.find((x) => String(x.id) === String(s.id)).count)}</span>${tagHtml(data, s)}</span>`).join('')}</p>`);
    }
    if (data.idioms && data.idioms.length) {
      h.push(`<div class="id"><span class="k">${SV ? SVT.phrases : 'フレーズ'}</span>${data.idioms.map((i) => `<p><span class="gk" lang="grc">${esc(nfc(i.form))}</span>　${esc(SV ? (SVT.gloss[e.strong + ':' + nfc(i.form)] || svStop('フレーズ ' + e.strong + ':' + i.form)) : i.gloss)}${i.refs && i.refs.length ? ` <span class="refs">（${esc(i.refs.map(refJa).join('、'))}）</span>` : ''}</p>`).join('')}</div>`);
    }
  } else {
    const sx = [...e.strongsX].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    omitted.noNgsd.push(`${sx.join('+')} ${e.lemma}`);
    const n = sx.reduce((acc, s) => acc + (ntCount.get(s + '\u0000' + loose(e.lemma)) || 0), 0);
    h.push(`<div class="hw"><span class="gk lemma" lang="grc">${esc(e.lemma)}</span> <span class="tr">${esc(tr)}</span> <span class="meta">${esc(sx.join('・'))}　${esc(pos)}　${SV ? `${SVT.nt} ${num(n)} ${SVT.times}` : `新約 ${num(n)}回`}</span></div>`);
    h.push(identHtml(e));
    if (!NO_HERE) h.push(`<ul class="here">${e.toks.map((x) => hereLi(x.t)).join('')}</ul>`);
  }
  // 活用形：この範囲に出た形のみ
  const forms = new Map();
  for (const x of e.toks) { const k = nfc(x.t.text) + '\u0000' + morphLabel(x.t); forms.set(k, (forms.get(k) || 0) + 1); }
  const fl = [...forms.entries()].map(([k, n]) => { const [f, l] = k.split('\u0000'); return { f, l, n }; })
    .sort((a, b) => b.n - a.n || (a.f < b.f ? -1 : a.f > b.f ? 1 : a.l < b.l ? -1 : 1));
  if (!NO_HERE && e.toks.length) h.push(`<p class="fm"><span class="k">${SV ? SVT.forms : HITS ? 'ヒットした形' : 'この箇所の形'}</span>${fl.map((x) => `<span class="o"><span class="gk" lang="grc">${esc(x.f)}</span>${x.l ? ` ${esc(x.l)}` : ''}${x.n > 1 ? ` <span class="cnt">×${x.n}</span>` : ''}</span>`).join('')}</p>`);
  if (e.ngsd) h.push(`<p class="url">${SV ? SVT.url : '全語義・用例'}：<a href="https://${LINK_HOST}/${LANG}/word/${esc(e.strong)}/">${LINK_HOST}/${LANG}/word/${esc(e.strong)}</a></p>`);
  return `<article class="en">${h.join('\n')}</article>`;
}

const ngsdN = list.filter((e) => e.ngsd).length;
/* #482：箇所中心形は「文ごとの本文ブロック＋その文に初めて出る見出し語の項目」の繰り返し（組版部品の textUnits・interleave） */
const body = TX ? BB.interleave(BB.textUnits({ book: BOOK, ch: CH, v1: V1, v2: V2 }, chTokens, readJsonOrNull(`assets/data/alignment/JA1955/${BOOK}/${CH}.json`), readJsonOrNull(`translations/JA1955/${BOOK}/${CH}.json`)), list, entryHtml) : list.map(entryHtml).join('\n');

const CREDITS = SV ? [
  'Betydelser: NTSDB (New Testament Sense Database, framställd inom projektet). Betydelserna fastställdes med Abbott-Smith och analys av beläggen som grund, och där bedömningen var delad jämfördes de med BDAG. Alla etiketter och definitioner är projektets egna formuleringar; BDAG:s text ingår inte.',
  'Grekisk text och morfologi: härledda data från SBLGNT (© SBL / Faithlife, CC BY 4.0) och MACULA Greek (© Biblica, Inc., CC BY 4.0)',
  'Typsnitt: Noto Serif (SIL Open Font License 1.1)',
] : [
  '語義：NTSDB（New Testament Sense Database、本プロジェクト作成）。語義の確定は Abbott-Smith と用例分析を基礎とし、判断の分かれる箇所では BDAG を参照して照合しました。語義ラベルと定義はすべて本プロジェクトの独自記述で、BDAG の本文は含みません。',
  'ギリシャ語本文・形態：SBLGNT（© SBL / Faithlife、CC BY 4.0）／MACULA Greek（© Biblica, Inc.、CC BY 4.0）に基づく派生データ',
  BB.CREDIT_JA, // #482：本文ブロック・代表例の口語訳
  '書体：Noto Serif CJK JP・Noto Serif（SIL Open Font License 1.1）',
];

const html0 = `<!doctype html>
<html lang="${LANG}">
<head>
<meta charset="utf-8">
<title>${SV ? 'NTSSV' : 'NTSJA'} — ${esc(rangeJa)}</title>
<style>
@page { size: A4; margin: 16mm 14mm 16mm 14mm; }
/* ギリシャ文字は和文の中でも Noto Serif で組む（和文書体の単調ギリシャ字形に落ちないように） */
@font-face { font-family: "GkSerif"; src: local("Noto Serif"), local("NotoSerif-Regular"); unicode-range: U+0300-036F, U+0370-03FF, U+1F00-1FFF; font-weight: 400; }
@font-face { font-family: "GkSerif"; src: local("Noto Serif Bold"), local("NotoSerif-Bold"); unicode-range: U+0300-036F, U+0370-03FF, U+1F00-1FFF; font-weight: 700; }
:root { --ink: #1a1a1a; --sub: #555; --rule: #bbb; --accent: #2f5d3a; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: var(--ink); background: #fff; font-family: ${SV ? '"GkSerif", "HbSerif", "Noto Serif", serif' : '"GkSerif", "Noto Serif CJK JP", "Noto Serif", serif'}; font-size: 8.6pt; line-height: 1.55; }
.gk { font-family: "Noto Serif", "Noto Serif CJK JP", serif; }${SV ? `
@font-face { font-family: "HbSerif"; src: local("Noto Serif Hebrew"), local("NotoSerifHebrew-Regular"); unicode-range: U+0590-05FF; }` : ''}
b { font-weight: 700; }
header.cv { border-bottom: 0.6pt solid var(--ink); padding-bottom: 3mm; margin-bottom: 4mm; }
header.cv .series { font-size: 8pt; letter-spacing: 0.2em; color: var(--accent); margin: 0; }
header.cv h1 { font-size: 20pt; font-weight: 700; margin: 1mm 0 2mm; letter-spacing: 0.04em; }
header.cv dl { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 0.5mm 4mm; margin: 0; font-size: 8.2pt; }
header.cv dt { color: var(--sub); }
header.cv dd { margin: 0; }${HITS ? `
header.cv dd.q { font-family: "Noto Serif", "Noto Serif CJK JP", serif; word-break: break-all; }` : ''}
h2 { font-size: 9pt; font-weight: 700; color: var(--accent); margin: 0 0 1.5mm; letter-spacing: 0.1em; }
.howto { font-size: 7.4pt; color: var(--sub); border: 0.4pt solid var(--rule); padding: 1.5mm 2.5mm; margin-bottom: 4mm; }
.howto p { margin: 0; }
${TX ? '.ents' : 'main'} { -webkit-column-count: 2; -webkit-column-gap: 7mm; -webkit-column-rule: 0.3pt solid var(--rule); column-count: 2; column-gap: 7mm; column-rule: 0.3pt solid var(--rule); }
.en { -webkit-column-break-inside: avoid; break-inside: avoid-column; margin: 0 0 3.2mm; padding-bottom: 2.4mm; border-bottom: 0.3pt solid #ddd; }
.en p { margin: 0; }
.hw { line-height: 1.35; margin-bottom: 0.6mm; }
.hw .lemma { font-size: 12.5pt; font-weight: 700; }
.hw .tr { font-style: italic; color: var(--sub); font-size: 8.4pt; font-family: "Noto Serif", serif; }
.hw .meta { font-size: 7.6pt; color: var(--sub); }
.hw .meta .nw { white-space: nowrap; }
.cs { margin: 1mm 0 1.2mm; }
.cl .sn { display: inline-block; min-width: 3.6mm; height: 3.6mm; line-height: 3.6mm; text-align: center; font-size: 6.8pt; color: #fff; background: var(--accent); border-radius: 0.8mm; margin-right: 1.2mm; vertical-align: 0.3mm; padding: 0 0.6mm; }
.cl .lb { font-weight: 700; font-size: 9.4pt; }
.cnt { font-size: 7pt; color: var(--sub); }
.cand { font-size: 6.5pt; color: var(--sub); border: 0.2mm solid var(--sub); border-radius: 0.6mm; padding: 0 0.6mm; }
.df { margin-top: 0.4mm !important; text-align: justify; }
.rl { font-size: 7.8pt; margin-top: 0.6mm !important; }
.rl .refs { color: var(--sub); font-size: 7pt; }
ul.here { list-style: none; margin: 0.6mm 0 0; padding: 0; }
ul.here li { font-size: 8.6pt; line-height: 1.45; padding-left: 7mm; text-indent: -7mm; }
${HITS ? `/* --hits：1項目や1語義が1段に収まらないこと（単一見出し語の全語義、用例の多い語義など）があるので、段をまたげるようにする。
   語義名の直後と、用例1行の途中では改段しない */
.en, .cs { -webkit-column-break-inside: auto; break-inside: auto; }${NO_HERE ? '\n.cs, .id { -webkit-column-break-inside: avoid; break-inside: avoid-column; }\nmain { -webkit-column-count: 1; column-count: 1; }' : ''}
.cl, .df { -webkit-column-break-after: avoid; break-after: avoid-column; }
ul.here li { -webkit-column-break-inside: avoid; break-inside: avoid-column; }
ul.here li.lg { padding-left: 0; text-indent: 0; }
ul.here li.lg .ref { width: auto; margin-right: 1.4mm; }
.cf { font-size: 6.8pt; color: var(--sub); margin-right: 1.4mm; }
.hl { text-decoration: underline dotted; text-decoration-thickness: 0.3pt; text-underline-offset: 0.5mm; }
header.cv p.fline { margin: 2mm 0 0; font-size: 9.4pt; }
.howto.hn { background: #f6f6f1; }
.howto.hn p + p { margin-top: 1mm; }
` : ''}${EX ? BB.EX_CSS : ''}${TX ? BB.TX_CSS : ''}ul.here .ref { display: inline-block; width: 7mm; text-indent: 0; font-size: 7pt; color: var(--accent); font-family: "Noto Serif CJK JP", serif; }
.k { display: inline-block; font-size: 6.8pt; color: var(--sub); border: 0.3pt solid var(--rule); border-radius: 0.8mm; padding: 0 1mm; margin-right: 1.4mm; line-height: 1.5; }
.ot, .fm { font-size: 7.8pt; margin-top: 0.8mm !important; }
.ot .o, .fm .o { margin-right: 2.4mm; }
.ot .o::after, .fm .o::after { content: ""; }
/* 行末の最後の項目の右マージンが枠の外に出て、横幅（スクロール幅）に数えられるのを防ぐ（縮小印刷の原因になりうる） */
.ot .o:last-child, .fm .o:last-child { margin-right: 0; }
/* 行末がタグ（インラインブロック）で終わる項目の右マージンも枠外に出うる。余白だけなので横方向をクリップして、スクロール幅に数えさせない */
.ot, .fm { overflow-x: clip; }
.sn2 { font-size: 6.8pt; color: var(--accent); margin-right: 0.6mm; }
.id { font-size: 7.8pt; margin-top: 0.8mm; }
.id p { padding-left: 2mm; }
.id .refs { color: var(--sub); font-size: 7pt; }
.url { font-size: 6.6pt; color: var(--sub); margin-top: 0.8mm !important; font-family: "Noto Serif", serif; word-break: break-all; }
.url a { color: var(--accent); text-decoration: underline; text-decoration-thickness: 0.2pt; }
.tg { display: inline-block; font-size: 6.2pt; line-height: 1.4; color: var(--accent); border: 0.3pt solid var(--accent); border-radius: 0.8mm; padding: 0 0.9mm; margin-left: 0.8mm; vertical-align: 0.2mm; white-space: nowrap; }
footer.cr { margin-top: 5mm; border-top: 0.6pt solid var(--ink); padding-top: 2mm; font-size: 7pt; color: #333; break-inside: avoid; }
footer.cr h2 { font-size: 7.6pt; }
footer.cr ul { margin: 0; padding-left: 4mm; }
</style>
</head>
<body>
<header class="cv">
<p class="series">${SV ? `${SVT.product}　${HITS ? SVT.formWord : SVT.formPlace}` : `NTSJA　${HITS ? '検索から' : '箇所中心形'}`}</p>
<h1>${esc(rangeJa)}</h1>
<dl>
${SV ? (HITS
  ? `<dt>${SVT.word}</dt><dd class="q">${esc(HITS.url)}</dd>
<dt>${SVT.occ}</dt><dd>${SVT.occNt} ${num(HITS.gis.length)} ${SVT.words}</dd>`
  : `<dt>${SVT.range}</dt><dd>${esc(rangeJa)} (${num(rangeTokens.length)} ${SVT.words})</dd>`) + `
<dt>${SVT.hw}</dt><dd>${num(list.length)} (${SVT.of} ${num(ngsdN)})</dd>
<dt>${SVT.gen}</dt><dd>${esc(DATE)}</dd>
<dt>${SVT.senses}</dt><dd>NTSDB (New Testament Sense Database)</dd>` : `${HITS ? `<dt>検索</dt><dd class="q">${esc(HITS.url)}</dd>
<dt>ヒット</dt><dd>新約 ${num(rangeTokens.length)}語${HITS.note ? `（${esc(HITS.note)}）` : ''}${HITS.revCount ? `　語義ラベル一致 ${num(HITS.revCount.senses)}語義（${num(HITS.revCount.headwords)}見出し語）` : ''}</dd>` : `<dt>範囲</dt><dd>${esc(rangeJa)}（${num(rangeTokens.length)}語）</dd>`}
<dt>収録見出し語</dt><dd>${num(list.length)}（うち NTSDB 収録 ${num(ngsdN)}）</dd>
<dt>版</dt><dd>${esc(BB.EDITION_JA)}</dd>
<dt>生成日</dt><dd>${esc(DATE)}</dd>
<dt>語義</dt><dd>NTSDB（New Testament Sense Database）</dd>`}
</dl>${HITS && HITS.formLine ? `\n<p class="fline">${HITS.formLine}</p>` : ''}
</header>
${HITS && HITS.notes && HITS.notes.length ? `<div class="howto hn">\n${HITS.notes.map((n) => `<p>${n}</p>`).join('\n')}\n</div>\n` : ''}<div class="howto">
${SV ? (HITS ? `<p>Eftersom det är ett enda uppslagsord anges <b>alla dess betydelser i full text</b>, med nummer, etikett, antal förekomster i Nya testamentet och definition. Efter betydelserna kommer fraser. Förekomsterna och formerna i texten är inte med i den här ordcentrerade formen; de finns på ordets sida (länken under posten).</p>`
  : `<p>Uppslagsorden står i den ordning de första gången förekommer i området. Varje post har en rubrik (grundform, Strong-nummer, ordklass, totalt antal förekomster i Nya testamentet), den betydelse som används på stället (nummer, etikett, antal i Nya testamentet, definition, belägg på stället), en lista över övriga betydelser (etikett, antal), fraser och de former som förekommer på stället. För egennamn anges i stället för betydelser en identifiering (vem eller vad namnet avser) där sådana data finns; för övriga egennamn anges bara rubrik, belägg och former. Definitioner och belägg för övriga betydelser finns på ordets sida (länken i slutet av posten).</p>`) + `
<p>Taggen till höger om en betydelse anger vilket underlag den vilar på. <b>Endast NT</b>: inga belägg i LXX eller hos de apostoliska fäderna; vilar enbart på beläggen i Nya testamentet. <b>NT · LXX</b>: upprättad utifrån alla belägg i Nya testamentet och bekräftad med belägg i LXX. <b>NT · apostoliska fäder</b>: detsamma, bekräftad med belägg hos de apostoliska fäderna. <b>NT · LXX · apostoliska fäder</b>: bekräftad i båda. En betydelse utan tagg har stämts av mot ordböcker och tilldelats alla belägg i Nya testamentet.</p>` : ''}${SV ? '' : `<p>${HITS ? (ALL_SENSES
  ? '検索が一つの見出し語に解決されるので、その語の全語義を全文で載せ、ヒットした用例をそれぞれの語義の下に置いています。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、語義（番号・ラベル・新約での件数・定義・ヒットした用例）、フレーズ、ヒットした形の順です。'
  : '収録順は検索結果の中での初出順（新約の書・章・節の順）。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、ヒットした用例で使われた語義（ヒットの多い順。番号・ラベル・新約での件数・定義・ヒットした用例）、他の語義の一覧（ラベル・件数）、フレーズ、ヒットした形の順に載せています。' + (HITS.allSenses ? '検索が複数の見出し語にまたがるので、全語義を全文にはせず、ヒットした語義だけを全文、他の語義は1行にしています。' : '') + (REV.length ? '語義ラベルに当たった語義は、ヒットした用例の語義より先に全文で載せています。' : '')) + (EX ? BB.EX_HOWTO : '')
  : '収録順は範囲内での初出順。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、この箇所で使われた語義（番号・ラベル・新約での件数・定義・この箇所の用例）、他の語義の一覧（ラベル・件数）、フレーズ、この箇所に出た形の順に載せています。' + (TX ? BB.TX_HOWTO : '')}固有名詞は語義の代わりに、同定データがあるものは同定（その名前が誰・何を指すか。役割・表記を含む）を載せ、データのないものは見出しと用例のみです。代名詞と冠詞（限定詞）は語義を分けず、見出しと用例と文法の形のみを示します。他の語義の定義と用例は、項目の末尾のリンク先（語ページ）にあります。</p>
<p>語義の右のタグは、その語義の裏づけの範囲です。<b>新約のみ</b>：LXX・使徒教父に用例がなく、新約の用例のみに基づく。<b>新約・LXX</b>：新約の全用例から立て、LXX の用例で裏づけを確認した。<b>新約・使徒教父</b>：同、使徒教父の用例で確認した。<b>新約・LXX・使徒教父</b>：同、LXX と使徒教父の両方で確認した。タグのない語義は、辞書との照合を経て新約の全用例に割り当てたものです。</p>`}
</div>
<main>
${body}
</main>
<footer class="cr">
<h2>${SV ? SVT.cred : '出典'}</h2>
<ul>
${CREDITS.map((c) => `<li>${esc(c)}</li>`).join('\n')}
</ul>
</footer>
</body>
</html>
`;

/* sv：組版の全角記号（テンプレート由来）を半角に。ギリシャ語・スウェーデン語の本文には全角記号が無い */
const html = SV ? html0.replace(/"Noto Serif CJK JP", /g, '').replace(/"Noto Serif CJK JP"/g, '"Noto Serif"').replace(/（/g, '(').replace(/）/g, ')').replace(/：/g, ': ').replace(/、/g, ', ').replace(/・/g, ' · ').replace(/\u3000/g, '\u00a0\u00a0') : html0;
fs.mkdirSync(path.dirname(path.resolve(ROOT, OUT)), { recursive: true });
const htmlPath = path.resolve(ROOT, OUT + '.html');
fs.writeFileSync(htmlPath, html);
const tHtml = Date.now() - t0;
console.log(`HTML: ${path.relative(ROOT, htmlPath)}  tokens=${rangeTokens.length} lemmas=${list.length} ngsd=${ngsdN} (${tHtml} ms)`);
if (omitted.noNgsd.length) console.log(`NGSD 未収録 ${omitted.noNgsd.length}: ${omitted.noNgsd.join(', ')}`);
for (const w of warnings) console.log('WARN ' + w);
if (omitted.noDef.length) console.log(`定義文なし ${omitted.noDef.length}: ${omitted.noDef.join(', ')}`);

if (!NO_PDF) {
  (async () => {
    const t1 = Date.now();
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto('file://' + htmlPath, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    /* 縮小印刷の再発防止（#415）：印刷の内容幅（A4 210mm − 左右余白 14mm×2 ＝ 182mm）で組んだとき、横にはみ出す要素が
       あると Chromium は全体を縮小して印刷する（#413 で約74%）。はみ出しがあれば PDF を書かずに停止する。 */
    await page.emulateMedia({ media: 'print' });
    const contentPx = Math.round((182 / 25.4) * 96);
    await page.setViewportSize({ width: contentPx, height: 1200 });
    const over = await page.evaluate((w) => {
      const bad = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > w + 0.5) bad.push(`${el.tagName.toLowerCase()}.${el.className} right=${r.right.toFixed(1)} > ${w}`);
      }
      return { scrollWidth: document.documentElement.scrollWidth, bad: bad.slice(0, 10) };
    }, contentPx);
    if (over.scrollWidth > contentPx + 0.5 || over.bad.length) {
      console.error(`STOP: 横方向のはみ出し（印刷幅 ${contentPx}px、scrollWidth ${over.scrollWidth}px）\n` + over.bad.join('\n'));
      await browser.close();
      process.exit(3);
    }
    console.log(`OVERFLOW CHECK: OK（印刷幅 ${contentPx}px、scrollWidth ${over.scrollWidth}px、はみ出す要素 0）`);
    const pdfPath = path.resolve(ROOT, OUT + '.pdf');
    await page.pdf({
      path: pdfPath, format: 'A4', printBackground: true, preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `<div style="width:100%;font-size:7pt;color:#666;font-family:${SV ? "'Noto Serif'" : "'Noto Serif CJK JP'"},serif;padding:0 14mm;display:flex;justify-content:space-between"><span>${SV ? 'NTSSV' : 'NTSJA'}　${esc(rangeJa)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
    await browser.close();
    const buf = fs.readFileSync(pdfPath);
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log(`PDF: ${path.relative(ROOT, pdfPath)}  pages=${pages}  size=${(buf.length / 1024).toFixed(0)} KB  (print ${Date.now() - t1} ms, total ${Date.now() - t0} ms)`);
  })().catch((e) => { console.error(e); process.exit(1); });
}
