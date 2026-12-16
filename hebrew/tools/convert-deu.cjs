#!/usr/bin/env node
'use strict';
// 赤版・申命記：MACULA Hebrew lowfat XML → 章単位 JSON（キュー #684 段階1）
//
//   node hebrew/tools/convert-deu.cjs --macula <macula-hebrew/WLC/lowfat> --tvtms <TVTMS の .txt>
//   node hebrew/tools/convert-deu.cjs ... --check   # 書かずに、既存ファイルとの一致だけ確かめる
//
// 出力：hebrew/data/DEU/<章>.json（34ファイル）と hebrew/data/DEU/verse-map.json。
// 収録する属性は下の FIELDS だけ（許可リスト方式）。意味領域・sensenumber・LXX 対応は収録しない。
const fs = require('fs');
const path = require('path');
const { BOOK, CHAPTERS, loadMacula, parseRef, parseTVTMS } = require('./lib.cjs');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula');
const tvtmsFile = opt('--tvtms');
const CHECK = args.includes('--check');
if (!maculaDir || !tvtmsFile) {
  console.error('使い方: --macula <WLC/lowfat のフォルダ> --tvtms <TVTMS の .txt> [--check]');
  process.exit(2);
}
const OUT_DIR = path.join(__dirname, '..', 'data', BOOK);

// MACULA の属性 → 出力の欄。ここに無い属性は出力しない。
const COPY = [
  ['lemma', 'lemma'],
  ['stronglemma', 'strongLemma'],
  ['morph', 'morph'],
  ['pos', 'pos'],
  ['class', 'class'],
  ['type', 'type'],
  ['stem', 'stem'],
  ['person', 'person'],
  ['gender', 'gender'],
  ['number', 'number'],
  ['state', 'state'],
  ['role', 'role'],
  ['lang', 'lang'],
  ['english', 'english'],
  ['gloss', 'gloss'],
];
// 明示的に落とす属性（権利確認まで収録しない／本段階で使わない）。想定外の属性が出たら止める。
const DROP = new Set([
  'sdbh', 'lexdomain', 'coredomain', 'contextualdomain', 'sensenumber',
  'greek', 'greekstrong', 'mandarin', 'frame', 'subjref', 'participantref',
  'transliteration', // 素材に「**」の印や置換文字（U+FFFD）が混じる値がある（実測）。本段階では収録しない
  'unicode', // 形態素の切り方が text と違うだけの重複（複合固有名詞では名前全体が両方の語に入る）
  'xml:id', 'ref', 'strongnumberx', 'after', '#text', '#c', // 別の欄に入れ直す
]);

const { map: hebToEng } = parseTVTMS(tvtmsFile);

const chapters = loadMacula(maculaDir);
const verseMap = {}; // "13:1" → "12:32"（全節）
const files = {};
for (let c = 1; c <= CHAPTERS; c++) {
  const { ws } = chapters[c - 1];
  const tokens = ws.map((w) => {
    for (const k of Object.keys(w)) {
      if (!DROP.has(k) && !COPY.some(([a]) => a === k)) throw new Error(`想定外の属性 ${k}（${w['xml:id']}）`);
    }
    const id = w['xml:id'];
    const r = parseRef(w.ref);
    if (r.chapter !== c) throw new Error('章が合わない: ' + id);
    const hv = `${r.chapter}:${r.verse}`;
    const jv = hebToEng[hv] || hv;
    verseMap[hv] = jv;
    const [jc, jvv] = jv.split(':');
    const t = {
      corpusId: 'OT',
      language: 'hbo',
      tokenId: id,
      wordId: id.slice(0, 12),
      ref: w.ref,
      book: BOOK,
      chapter: String(r.chapter),
      verse: String(r.verse),
      chapterJa: jc,
      verseJa: jvv,
      text: w['#text'],
      after: w.after || '',
      elided: w['#text'] === '',
      strong: w.strongnumberx ? 'H' + w.strongnumberx : '',
    };
    for (const [a, k] of COPY) t[k] = w[a] || '';
    t.japanese = '';
    return t;
  });
  files[`${c}.json`] = JSON.stringify(tokens, null, 2) + '\n';
}
const vm = {
  description: '申命記の節番号の対応。キーはヘブライ語（WLC／MACULA）の「章:節」、値は日本語訳（口語訳・文語訳。英語 KJV 系と同じ）の「章:節」。全節を列挙する。',
  source: 'TVTMS（STEPBible.org, CC BY 4.0）の申命記の凝縮表から作成',
  book: BOOK,
  hebrewToJa: verseMap,
};
files['verse-map.json'] = JSON.stringify(vm, null, 2) + '\n';

if (CHECK) {
  let bad = 0;
  for (const [name, body] of Object.entries(files)) {
    const p = path.join(OUT_DIR, name);
    if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== body) { console.log('DIFF', name); bad++; }
  }
  console.log(bad ? `FAIL ${bad} ファイルが再生成結果と一致しない` : `PASS ${Object.keys(files).length} ファイル一致`);
  process.exit(bad ? 1 : 0);
}
fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(OUT_DIR, name), body);
console.log(`書き出し: ${OUT_DIR}（${Object.keys(files).length} ファイル）`);
