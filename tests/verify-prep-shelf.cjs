#!/usr/bin/env node
/**
 * verify-prep-shelf.cjs — 「本棚で開く」（キュー #839、app/prep/shelf-link.js）のリンクの形
 * 実行: node tests/verify-prep-shelf.cjs
 *
 *   U1. 仕様の6か所が、Logos・Accordance とも期待する URL になる
 *   U2. 略称の表は66書ぶん（book-data.js の書と過不足なし）で、本棚ごとに重複なし。URL に使える文字だけ
 *   U3. 1章だけの書は、章全体でも節の範囲で渡す
 *   U4. 「使わない」・未知の本棚・未知の書は null。設定の既定は「使わない」、壊れた値も「使わない」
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
vm.runInContext(read('app', 'prep', 'shelf-link.js'), ctx);
vm.runInContext(read('app', 'state', 'book-data.js') + ';window.__SB = SB_BOOKS;', ctx);
const SL = ctx.ShelfLink;
const BOOKS = [...ctx.__SB.nt, ...ctx.__SB.ot];

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  — ' + detail}`); };

const L = 'https://ref.ly/', A = 'https://accordance.bible/link/read/';
const CASES = [
  ['ヨハネ3:16', { book: 'JHN', ch: 3, from: 16, to: 16 }, false, L + 'Jn3.16', A + 'John_3:16'],
  ['創世記1:1-4', { book: 'GEN', ch: 1, from: 1, to: 4 }, false, L + 'Ge1.1-4', A + 'Gen_1:1-4'],
  ['ヨハネ1章（章全体）', { book: 'JHN', ch: 1, from: 1, to: 51 }, true, L + 'Jn1', A + 'John_1'],
  ['ルカ1:1-2:3（章またぎ）', { book: 'LUK', ch: 1, from: 1, ch2: 2, to2: 3 }, false, L + 'Lk1.1-2.3', A + 'Luke_1:1-2:3'],
  ['詩篇23:1', { book: 'PSA', ch: 23, from: 1, to: 1 }, false, L + 'Ps23.1', A + 'Psa_23:1'],
  ['第一コリント13:4-7', { book: '1CO', ch: 13, from: 4, to: 7 }, false, L + '1Co13.4-7', A + '1Cor_13:4-7'],
];
for (const [name, r, whole, lo, ac] of CASES) {
  const l = SL.url('logos', r, whole), a = SL.url('accordance', r, whole);
  check(`U1 ${name}：Logos ${lo}`, l === lo, l);
  check(`U1 ${name}：Accordance ${ac}`, a === ac, a);
}

const keys = Object.keys(SL.ABBR);
check('U2 略称の表は66書ぶんで、書の一覧と過不足なし', keys.length === 66 && BOOKS.length === 66 && BOOKS.every((b) => SL.ABBR[b.key]), String(keys.length));
for (const [i, n] of [[0, 'Logos'], [1, 'Accordance']]) {
  const v = keys.map((k) => SL.ABBR[k][i]);
  check(`U2 ${n} の略称に重複が無く、英数字だけ`, new Set(v).size === 66 && v.every((x) => /^[1-3]?[A-Z][a-z]+$/.test(x)), v.join());
}

const one = BOOKS.filter((b) => b.ch === 1).map((b) => b.key);
check('U3 1章だけの書は5つで、章全体でも節の範囲で渡す', one.length === 5 && one.every((k) => SL.url('logos', { book: k, ch: 1, from: 1, to: 9 }, true).endsWith('1.1-9') && SL.url('accordance', { book: k, ch: 1, from: 1, to: 9 }, true).endsWith('_1:1-9')), one.join());

const jn = CASES[0][1];
check('U4 使わない・未知の本棚・未知の書・箇所なしは null', [SL.url('none', jn), SL.url('toString', jn), SL.url('logos', { book: 'XXX', ch: 1, from: 1, to: 1 }), SL.url('logos', null)].every((x) => x === null));
check('U4 設定の既定は「使わない」', SL.get() === 'none');
SL.set('logos');
check('U4 選んだ本棚を読み戻せる（保存は JSON）', SL.get() === 'logos' && store[SL.KEY] === '"logos"', store[SL.KEY]);
store[SL.KEY] = '{こわれた値';
check('U4 壊れた値は「使わない」', SL.get() === 'none');
SL.set('kindle');
check('U4 未知の値は「使わない」として保存する', store[SL.KEY] === '"none"', store[SL.KEY]);

console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
