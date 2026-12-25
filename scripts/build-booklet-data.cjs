#!/usr/bin/env node
/**
 * build-booklet-data.cjs — /pdf の冊子（キュー #438）がブラウザで読むデータを生成する
 *
 * 出力（どちらも生成物。直接編集しない）：
 *   1. public/assets/data/booklet/nt-stats.json
 *      - counts：新約本文の Strong 番号＋lemma（アクセント・気息・大文字を除く）ごとのトークン数。
 *        NTSDB に項目のない語（固有名詞・代名詞・冠詞など）の見出しの「新約 N回」に使う。
 *        組版サンプル（scripts/build-ngsd-pdf-sample.cjs）が新約全章を読んで数えている値と同じ定義。
 *        ブラウザで新約全章（約 114MB）を読まずに済ませるための集計。
 *      - headwordPos：NTSDB の見出し語（sense-map-gi の割り当て元）ごとの品詞（トークンの class）を、
 *        新約の出現順（globalIdx 順）に重複なく並べたもの。単語 URL の冊子（単語中心形）の見出しの品詞に使う。
 *      - maxChapterTokens：新約の1章あたりの最大トークン数（検索 URL の生成上限＝「章まで」に使う）。
 *      - chapters：章ごとの [書, 章, 先頭の globalIdx, 末尾の globalIdx]（検索のヒットから、読む本文の章を決める）。
 *   1b. public/assets/data/booklet/direct-index.json（キュー #440：/pdf の直接入力〈単語・Strong 番号〉用）
 *      - lemmas：新約の lemma（検索画面の normalizeGreek と同じ正規化）ごとの、トークンの割り当て先（NTSDB の見出し語。割り当ての無いトークンは null）
 *      - strongs：Strong 番号の数字部分（検索画面の Strong 検索と同じく G4412 と G4412a は同じ番号）ごとの、同じく割り当て先
 *      どちらも重複なし・並べ替え済み。検索画面で検索したときのヒット（新約分）の見出し語の集合と同じ定義。
 *   1c. public/assets/data/booklet/nt-verses.json（キュー #445：単語・ヒット冊子の代表例用の節の索引）
 *      - verses：新約の節ごとの [書, 章, 節, 先頭の globalIdx, 節本文の字数]（新約の書・章・節の順）。ntTokens：新約のトークン数。
 *        作り方と字数の定義は冊子の組版部品（public/app/pdf/booklet-builder.js の buildVerseIndex・verseLen）そのもの（規則を二重に書かない）。
 *        本文（bible_data）だけから作るので、NTSDB の割り当てが変わっても作り直しは要らない（代表例の選択は冊子を組むときに行う）。
 *   2. public/assets/data/proper-nouns/identifications.json
 *      - proper-nouns/drafts/ の固有名詞の同定（全 540 レンマ）を、冊子が読む項目だけにしたもの。
 *        表示しない項目（variants の sources〈裏取り用〉・flagged・note_ja・forms）は含めない。
 *        対象外（status: excluded）のもの（πατήρ G3962）は status と reason だけを持つ。
 *        renderings-ja-modern.json（新改訳2017・新共同訳の表記の裏取り）は組版サンプルと同じく統合しない。
 *
 * 入力（読み取りのみ）：proper-nouns/renderings-ja-modern.json（新改訳2017・新共同訳の形。#456）、public/app/pdf/booklet-builder.js（節の索引の規則）、public/bible_data/nt/、public/books.json、public/assets/data/igsd/sense-map-gi.json、proper-nouns/drafts/
 * 決定的：同じ入力から同じ出力（生成日時を含めない）。
 *
 * 実行： node scripts/build-booklet-data.cjs [--check]
 *   --check：書き込まずに、現在のファイルと生成結果が一致するか確かめる（不一致なら終了コード 1）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
require(path.join(ROOT, 'public/app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const CHECK = process.argv.includes('--check');

const readPub = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
/* 組版サンプルと同じ正規化（NFD で結合文字を落として小文字化） */
const loose = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/* ───────── 1. nt-stats.json ───────── */
const books = readPub('books.json').NT;
const senseMap = readPub('assets/data/igsd/sense-map-gi.json');
const counts = {};
const posByHead = new Map(); // strong → Set（挿入順＝出現順）
let maxChapterTokens = 0, maxChapterRef = '', ntTokens = 0;
const all = [];
const chapters = []; // [BOOK, 章, 先頭の globalIdx, 末尾の globalIdx]（検索のヒットから読む章を決める）
for (const b of books) {
  for (let c = 1; c <= b.chapters; c++) {
    const toks = NtCorrections.apply(readPub(`bible_data/nt/${b.key}/${c}.json`));
    if (toks.length > maxChapterTokens) { maxChapterTokens = toks.length; maxChapterRef = `${b.key} ${c}`; }
    const gis = toks.map((t) => Number(t.globalIdx));
    const lo = Math.min(...gis), hi = Math.max(...gis);
    if (hi - lo + 1 !== toks.length) { console.error(`STOP: ${b.key} ${c} の globalIdx が連続していない`); process.exit(2); }
    chapters.push([b.key, c, lo, hi]);
    for (const t of toks) {
      const k = t.strong + '|' + loose(t.lemma);
      counts[k] = (counts[k] || 0) + 1;
      all.push(t);
      ntTokens++;
    }
  }
}
all.sort((a, b) => Number(a.globalIdx) - Number(b.globalIdx));
for (const t of all) {
  const sm = senseMap[String(t.globalIdx)];
  if (!sm) continue;
  const head = sm.split(':')[0];
  if (!posByHead.has(head)) posByHead.set(head, new Set());
  posByHead.get(head).add(t.class);
}
const sortedObj = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const headwordPos = {};
for (const k of [...posByHead.keys()].sort()) headwordPos[k] = [...posByHead.get(k)];
const stats = {
  about: '/pdf の冊子用の集計（scripts/build-booklet-data.cjs が生成。直接編集しない）',
  ntTokens,
  maxChapterTokens,
  maxChapterRef,
  chapters,
  counts: sortedObj(counts),
  headwordPos,
};

/* ───────── 1b. direct-index.json（#440） ───────── */
/* search-tool.html の normalizeGreek と同じ（結合文字 U+0300–036F を落とし、校訂記号・句読点を除き、ς→σ、小文字、前後の空白を除く） */
const normalizeGreek = (str) => (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[⸀⸁⸂⸃⌈⌉.,;:·]/g, '').replace(/ς/g, 'σ').toLowerCase().trim();
/* 語末がかっこ書きの見出し語（ἔξεστι(ν) など）は、かっこ無し・中身ありの形でも引けるようにする（#827。search-tool.js の lemmaKeys と同じ規則） */
const lemmaKeys = (lemma) => { const k = normalizeGreek(lemma), m = k.match(/^([^()]+)\(([^()]+)\)$/); return m ? [k, m[1], m[1] + m[2]] : [k]; };
const lemmaHeads = new Map(), strongHeads = new Map();
const addHead = (m, k, h) => { if (!k) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(h); };
for (const t of all) {
  const sm = senseMap[String(t.globalIdx)];
  const head = sm ? sm.split(':')[0] : null;
  for (const k of lemmaKeys(t.lemma || t.text)) addHead(lemmaHeads, k, head);
  const n = /\d+/.exec(String(t.strong || ''));
  addHead(strongHeads, n ? String(Number(n[0])) : null, head);
}
const headList = (set) => [...set].sort((a, b) => (a === null ? -1 : b === null ? 1 : a < b ? -1 : a > b ? 1 : 0));
const toObj = (m) => Object.fromEntries([...m.keys()].sort().map((k) => [k, headList(m.get(k))]));
const direct = {
  about: '/pdf の直接入力（単語・Strong 番号）用の索引（scripts/build-booklet-data.cjs が生成。直接編集しない）。値は新約トークンの割り当て先の見出し語（null＝NTSDB の割り当てなし）',
  lemmas: toObj(lemmaHeads),
  strongs: toObj(strongHeads),
};

/* ───────── 1c. nt-verses.json（#445） ───────── */
require(path.join(PUB, 'app/pdf/booklet-builder.js')); // package.json が type: module なので ESM として読まれ、globalThis に載る
const chapterToks = new Map();
for (const t of all) {
  const k = t.book + ' ' + Number(t.chapter);
  if (!chapterToks.has(k)) chapterToks.set(k, []);
  chapterToks.get(k).push(t);
}
const vIndex = globalThis.BookletBuilder.buildVerseIndex(books, (b, c) => chapterToks.get(b + ' ' + c) || []);
const verses = {
  about: '/pdf の冊子の代表例（#445）用の節の索引（scripts/build-booklet-data.cjs が生成。直接編集しない）。[書, 章, 節, 先頭の globalIdx, 節本文の字数]',
  ntTokens: vIndex.ntTokens,
  verses: vIndex.verses,
};
if (vIndex.ntTokens !== ntTokens) { console.error(`STOP: 節の索引のトークン数 ${vIndex.ntTokens} が新約のトークン数 ${ntTokens} と違う`); process.exit(2); }

/* ───────── 2. proper-nouns/identifications.json ───────── */
const DRAFTS = path.join(ROOT, 'proper-nouns/drafts');
const entries = {};
const files = fs.readdirSync(DRAFTS).filter((f) => /^G\d+[a-z]?\.json$/.test(f)).sort((a, b) => Number(a.slice(1).replace(/\D.*/, '')) - Number(b.slice(1).replace(/\D.*/, '')) || (a < b ? -1 : 1));
/* 新改訳2017・新共同訳で確認済みの名前の形（proper-nouns/renderings-ja-modern.json。#456）。
   drafts の variants.ja に形（form）単位で統合する：既存の並びはそのまま、新しい形だけ後ろに足し、重複は1つに。
   出典（sources）は公開データに含めない */
const MODERN = JSON.parse(fs.readFileSync(path.join(ROOT, 'proper-nouns/renderings-ja-modern.json'), 'utf8')).lemmas || {};
const modernUsed = new Set();
let nDraft = 0, nExcluded = 0;
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(DRAFTS, f), 'utf8'));
  const m = /^grc:(G\d+[a-z]?)$/.exec(d.lemmaId || '');
  if (!m || m[1] + '.json' !== f) { console.error(`STOP: ${f} の lemmaId が想定外：${d.lemmaId}`); process.exit(2); }
  if (d.status === 'excluded') {
    nExcluded++;
    entries[m[1]] = { lemmaId: d.lemmaId, lemma: d.lemma, status: 'excluded' };
    continue;
  }
  if (d.status !== 'draft' || !Array.isArray(d.identifications) || !d.identifications.length) {
    console.error(`STOP: ${f} の status / identifications が想定外`); process.exit(2);
  }
  nDraft++;
  entries[m[1]] = {
    lemmaId: d.lemmaId,
    lemma: d.lemma,
    strong: d.strong,
    total: d.total,
    status: d.status,
    identifications: d.identifications.map((i) => {
      const o = { id: i.id, label_ja: i.label_ja, count: i.count, refs: i.refs || [] };
      if (Array.isArray(i.roles) && i.roles.length) o.roles = i.roles.map((r) => ({ id: r.id, label_ja: r.label_ja, count: r.count, refs: r.refs || [] }));
      const ja = ((i.variants || {}).ja || []).map((v) => ({ form: v.form })).filter((v) => v.form);
      const mod = ((((MODERN[m[1]] || {}).identifications || {})[i.id] || {}).ja) || [];
      if (mod.length) modernUsed.add(m[1] + '/' + i.id);
      for (const v of mod) if (v.form && !ja.some((x) => x.form === v.form)) ja.push({ form: v.form });
      o.variants = { ja };
      return o;
    }),
  };
}
for (const [lid, e] of Object.entries(MODERN)) for (const iid of Object.keys(e.identifications || {})) {
  if (!modernUsed.has(lid + '/' + iid)) { console.error(`STOP: renderings-ja-modern.json の ${lid}/${iid} に対応する同定が drafts に無い`); process.exit(2); }
}
const ident = {
  about: '固有名詞の同定（proper-nouns/drafts/ から scripts/build-booklet-data.cjs が生成。直接編集しない）。表示用の項目のみ',
  count: files.length,
  drafts: nDraft,
  excluded: nExcluded,
  entries,
};

/* ───────── 書き出し／照合 ───────── */
const outs = [
  ['assets/data/booklet/nt-stats.json', JSON.stringify(stats) + '\n'],
  ['assets/data/booklet/direct-index.json', JSON.stringify(direct) + '\n'],
  ['assets/data/booklet/nt-verses.json', JSON.stringify(verses) + '\n'],
  ['assets/data/proper-nouns/identifications.json', JSON.stringify(ident) + '\n'],
];
let bad = 0;
for (const [rel, text] of outs) {
  const p = path.join(PUB, rel);
  if (CHECK) {
    const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
    if (cur !== text) { console.log(`DIFF ${rel}`); bad++; } else console.log(`OK   ${rel}`);
  } else {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
    console.log(`WROTE ${rel} (${(Buffer.byteLength(text) / 1024).toFixed(0)} KB)`);
  }
}
console.log(`NT tokens ${ntTokens}・counts ${Object.keys(counts).length}・headwords ${Object.keys(headwordPos).length}・最大の章 ${maxChapterRef}（${maxChapterTokens} 語）・固有名詞 ${files.length}（同定 ${nDraft}・対象外 ${nExcluded}）`);
if (bad) process.exit(1);
