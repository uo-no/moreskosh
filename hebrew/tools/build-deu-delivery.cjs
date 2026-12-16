#!/usr/bin/env node
'use strict';
// 赤版・申命記：配信用のファイルを作る（キュー #693 段階2）
//
//   node hebrew/tools/build-deu-delivery.cjs           # hebrew/dist/DEU/<章>.json（34ファイル）を書く
//   node hebrew/tools/build-deu-delivery.cjs --check   # 書かずに、置いてあるファイルとの一致だけ確かめる
//
// 入力：hebrew/data/DEU/<章>.json（#684 の変換データ。ヘブライ語の章ごと）。
// 出力：日本語訳（口語訳・文語訳）の章ごとのファイル。FishGate の作業台は日本語訳の節番号で箇所を開くので、
//       1つの日本語訳の章＝1ファイルにする（例：日本語訳 12章のファイルには、ヘブライ語 13:1 の本文が 12:32 として入る）。
//
// 置き場：hebrew/dist/（public/ の外）。公開ファイルとしては配信しない。本人が Supabase Storage の非公開バケット red-edition に
//         DEU/<章>.json として置き、RLS（red_edition_access に自分の行がある利用者だけ読める）を通して画面が読む。
//
// 入れるもの（許可リスト）：本文の形・語の後ろの文字・吸収された冠詞の印・拡張 Strong 番号・lemma・形態コード・品詞・語幹・
//   人称・性・数・状態・形の種類。英語グロス（english・gloss）は入れない（表示で代用しない。画面に届けない）。
//   role・class・strongLemma・corpusId 等の、この段階の表示で使わない欄も入れない。
const fs = require('fs');
const path = require('path');

const BOOK = 'DEU';
const CHAPTERS = 34;
const SRC_DIR = path.join(__dirname, '..', 'data', BOOK);
const OUT_DIR = path.join(__dirname, '..', 'dist', BOOK);
const CHECK = process.argv.includes('--check');

const SOURCE = Object.freeze({
  text: 'MACULA Hebrew Linguistic Datasets（© 2022-2024 Biblica, Inc.、CC BY 4.0。本文は Westminster Leningrad Codex、形態は OpenScriptures Hebrew Bible）',
  versification: 'TVTMS（Tyndale House Cambridge / STEPBible.org、CC BY 4.0）',
});

// 形態素1つ。値の無い欄は書かない（ファイルを小さくする）
function morpheme(t) {
  const m = { id: t.tokenId, t: t.text };
  if (t.after) m.a = t.after;
  if (t.elided) m.e = 1;
  const put = (k, v) => { if (v) m[k] = v; };
  put('s', t.strong);
  put('l', t.lemma);
  put('mo', t.morph);
  put('p', t.pos);
  put('st', t.stem);
  put('pe', t.person);
  put('g', t.gender);
  put('n', t.number);
  put('sa', t.state);
  put('ty', t.type);
  return m;
}

function build() {
  const byJa = new Map(); // 日本語訳の章 → Map(日本語訳の節 → { v, hc, hv, words: Map(wordId → morphemes) })
  for (let c = 1; c <= CHAPTERS; c++) {
    const tokens = JSON.parse(fs.readFileSync(path.join(SRC_DIR, `${c}.json`), 'utf8'));
    for (const t of tokens) {
      const cj = Number(t.chapterJa);
      const vj = Number(t.verseJa);
      if (!byJa.has(cj)) byJa.set(cj, new Map());
      const vs = byJa.get(cj);
      if (!vs.has(vj)) vs.set(vj, { v: vj, hc: Number(t.chapter), hv: Number(t.verse), words: new Map() });
      const ve = vs.get(vj);
      if (ve.hc !== Number(t.chapter) || ve.hv !== Number(t.verse)) throw new Error(`日本語訳 ${cj}:${vj} に複数のヘブライ語の節が対応している（${ve.hc}:${ve.hv} と ${t.chapter}:${t.verse}）`);
      if (!ve.words.has(t.wordId)) ve.words.set(t.wordId, []);
      ve.words.get(t.wordId).push(morpheme(t));
    }
  }
  const out = {};
  for (const [cj, vs] of [...byJa].sort((a, b) => a[0] - b[0])) {
    const verses = [...vs.values()].sort((a, b) => a.v - b.v).map((ve) => {
      const o = { v: ve.v };
      if (ve.hc !== cj || ve.hv !== ve.v) { o.hc = ve.hc; o.hv = ve.hv; }  // ヘブライ語の番号は、ずれる節だけに書く
      o.words = [...ve.words].map(([id, m]) => ({ id, m }));
      return o;
    });
    out[cj] = { book: BOOK, chapter: cj, numbering: 'ja', source: SOURCE, verses };
  }
  return out;
}

const files = build();
let diff = 0;
if (!CHECK) fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [cj, data] of Object.entries(files)) {
  const file = path.join(OUT_DIR, `${cj}.json`);
  const text = JSON.stringify(data) + '\n';
  if (CHECK) {
    const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (cur !== text) { diff++; console.log(`DIFF  ${path.relative(process.cwd(), file)}`); }
  } else fs.writeFileSync(file, text);
}
const n = Object.keys(files).length;
if (CHECK) {
  console.log(diff ? `FAIL  ${diff}/${n} ファイルが再生成の結果と違う` : `PASS  ${n} ファイルが再生成の結果と一致`);
  process.exit(diff ? 1 : 0);
}
console.log(`書いた：${path.relative(process.cwd(), OUT_DIR)}/ に ${n} ファイル`);
