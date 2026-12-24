#!/usr/bin/env node
/**
 * build-text.cjs — PasteL の箇所の特定（キュー #830）に使う、口語訳の全文を1ファイルにまとめる。
 * 入力 public/translations/JA1955/<書>/<章>.json → 出力 public/assets/data/pastel-text/ja1955.json（{ 書: [ [1節, 2節, …], … ] }。無い節は空文字。句読点とかっこは除く＝pastel-place.js の strip）
 * data/pastel/ とは分ける（索引の生成 build.cjs が、自分の出力でないファイルを消すため）。
 * 実行：node scripts/pastel/build-text.cjs（--check は書き込まず、今の生成物と一致するかだけを調べる）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
const SRC = path.join(PUB, 'translations', 'JA1955');
const OUT = path.join(PUB, 'assets', 'data', 'pastel-text', 'ja1955.json');
const SB = new Function(fs.readFileSync(path.join(PUB, 'app/state/book-data.js'), 'utf8') + ';return SB_BOOKS;')();
const { strip } = (() => { const m = { exports: {} }; new Function('module', fs.readFileSync(path.join(PUB, 'app/pastel/pastel-place.js'), 'utf8'))(m); return m.exports; })();

const out = {};
for (const b of SB.ot.concat(SB.nt)) {
  out[b.key] = [];
  for (let c = 1; c <= b.ch; c++) {
    const v = JSON.parse(fs.readFileSync(path.join(SRC, b.key, `${c}.json`), 'utf8')).verses;
    const last = Math.max(...Object.keys(v).map(Number));
    out[b.key].push(Array.from({ length: last }, (_, i) => strip(v[i + 1])));
  }
}
const s = JSON.stringify(out) + '\n';
if (process.argv.includes('--check')) {
  const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === s;
  console.log(same ? 'PASS  ja1955.json は口語訳から作り直したものと同じ' : 'FAIL  ja1955.json が口語訳と違う（作り直す）');
  process.exit(same ? 0 : 1);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, s);
console.log(`${path.relative(process.cwd(), OUT)}  ${Object.keys(out).length}書  ${Buffer.byteLength(s)} バイト`);
