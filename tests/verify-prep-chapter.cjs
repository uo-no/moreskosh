#!/usr/bin/env node
/**
 * verify-prep-chapter.cjs — 「章全体 ↗」（キュー #945、app/prep/chapter-link.js）のリンクの形
 * 実行: node tests/verify-prep-chapter.cjs
 *
 *   U1. 旧約・新約の代表が、新共同訳（Bible.com）・新改訳2017（ともに聴く聖書）とも章全体の URL になる
 *   U2. 書の表は book-data.js の66書と過不足なし
 *   U3. 章番号の読み替えは新共同訳のヨエル書・マラキ書だけ
 *   U4. 「なし」・未知のサイト・未知の書は null。設定の既定は「なし」、壊れた値も「なし」
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const store = {};
const ctx = { localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } } };
ctx.window = ctx;
vm.createContext(ctx);
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'public', ...p), 'utf8');
vm.runInContext(read('app', 'prep', 'chapter-link.js'), ctx);
vm.runInContext(read('app', 'state', 'book-data.js') + ';window.__SB = SB_BOOKS;', ctx);
const CL = ctx.ChapterLink;
const BOOKS = [...ctx.__SB.nt, ...ctx.__SB.ot];

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  — ' + detail}`); };

const B = 'https://www.bible.com/ja/bible/1819/', P = 'https://prs.app/ja/bible/';
const CASES = [
  ['ヨハネ3:16', { book: 'JHN', ch: 3, from: 16 }, B + 'JHN.3', P + 'jhn.3.jdb'],
  ['創世記1章', { book: 'GEN', ch: 1, from: 1 }, B + 'GEN.1', P + 'gen.1.jdb'],
  ['第一コリント13:4', { book: '1CO', ch: 13, from: 4 }, B + '1CO.13', P + '1co.13.jdb'],
  ['オバデヤ1', { book: 'OBA', ch: 1, from: 1 }, B + 'OBA.1', P + 'oba.1.jdb'],
  ['ナホム2', { book: 'NAH', ch: 2, from: 1 }, B + 'NAM.2', P + 'nam.2.jdb'],
  ['ヨエル2:1', { book: 'JOL', ch: 2, from: 1 }, B + 'JOL.2', P + 'jol.2.jdb'],
  ['ヨエル2:28', { book: 'JOL', ch: 2, from: 28 }, B + 'JOL.3', P + 'jol.2.jdb'],
  ['ヨエル3:1', { book: 'JOL', ch: 3, from: 1 }, B + 'JOL.4', P + 'jol.3.jdb'],
  ['マラキ3:1', { book: 'MAL', ch: 3, from: 1 }, B + 'MAL.3', P + 'mal.3.jdb'],
  ['マラキ4:1', { book: 'MAL', ch: 4, from: 1 }, B + 'MAL.3', P + 'mal.4.jdb'],
];
for (const [name, r, sk, kai] of CASES) {
  const a = CL.url('shinkyodo', r), b = CL.url('kai17', r);
  check(`U1・U3 ${name}：新共同訳 ${sk}`, a === sk, a);
  check(`U1 ${name}：新改訳 ${kai}`, b === kai, b);
}
const keys = BOOKS.map((b) => b.key);
check('U2 書の表は66書で過不足なし', keys.length === 66 && CL.BOOKS.size === 66 && keys.every((k) => CL.BOOKS.has(k)));
const r = { book: 'JHN', ch: 3, from: 16 };
check('U4 「なし」・未知のサイト・未知の書は null', [CL.url('none', r), CL.url('toString', r), CL.url('kai17', { book: 'TOB', ch: 1, from: 1 })].every((u) => u === null));
check('U4 設定の既定は「なし」', CL.get() === 'none');
store[CL.KEY] = 'こわれた';
check('U4 壊れた値も「なし」', CL.get() === 'none');
CL.set('kai17');
check('U4 選んだ値が読める', CL.get() === 'kai17' && store[CL.KEY] === '"kai17"');

console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
