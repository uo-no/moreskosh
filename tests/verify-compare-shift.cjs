/**
 * verify-compare-shift.cjs — 箇所範囲の前／次の移動（FishGate Phase A・A4、キュー #707）のデータ部（compare-data.js の shiftRange）の確認。
 *   S1 同じ章の中：前後とも「いまの範囲の長さ」だけ動き、長さを保つ
 *   S2 章の端：短くせず、範囲を端に寄せて同じ長さにする（前後で同じ規則）
 *   S3 前→次（次→前）で、端に寄せていない範囲は元の位置へ戻る
 *   S4 章をまたぐ：次は次の章の頭から同じ長さ、前は前の章の末尾から同じ長さ（fromEnd）
 *   S5 書の頭・末では前後とも null（ボタンを無効にする）
 *   S6 章全体（to=Infinity）は前後とも章をまたぐ
 * 実行：node tests/verify-compare-shift.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'compare', 'compare-data.js'), 'utf8'), ctx);
const CD = ctx.CompareData;
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const R = (ch, from, to) => ({ book: 'rom', ch, from, to });
const len = (r) => r.to - r.from + 1;
const sh = (r, d, last = 25, chs = 5) => CD.shiftRange(R(r[0], r[1], r[2]), d, last, chs);

let a = sh([2, 6, 10], 1), b = sh([2, 6, 10], -1);
check('S1 同じ章：次は後ろへ5節、前は前へ5節（長さ5を保つ）', a.from === 11 && a.to === 15 && b.from === 1 && b.to === 5 && len(a) === 5 && len(b) === 5, JSON.stringify([a, b]));
a = sh([2, 21, 23], 1); b = sh([2, 3, 5], -1);
check('S2 章の端：次は 23–25（長さ3）、前は 1–3（長さ3）。短くしない', a.from === 23 && a.to === 25 && b.from === 1 && b.to === 3 && !a.fromEnd && !b.fromEnd, JSON.stringify([a, b]));
a = sh([2, 6, 10], 1); b = CD.shiftRange(a, -1, 25, 5);
check('S3 次→前で元の範囲へ戻る（6–10）', b.from === 6 && b.to === 10, JSON.stringify(b));
a = sh([2, 21, 25], 1); b = sh([2, 1, 5], -1);
check('S4 章をまたぐ：次は次の章の 1–5、前は前の章の末尾から5節（fromEnd・長さ5）', a.ch === 3 && a.from === 1 && a.to === 5 && b.ch === 1 && b.fromEnd === true && -b.from === 5, JSON.stringify([a, b]));
check('S5 書の末（最後の章の最後）は次が null、書の頭（1章1節）は前が null', sh([5, 21, 25], 1) === null && sh([1, 1, 5], -1) === null);
a = sh([2, 1, Infinity], 1); b = sh([2, 1, Infinity], -1);
check('S6 章全体：次は次の章の全体、前は前の章の全体（どちらも章をまたぐ）', a.ch === 3 && a.to === Infinity && b.ch === 1 && b.fromEnd === true, JSON.stringify([a, b]));
console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
