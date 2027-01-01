#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：未決定の候補の質を測る（キュー #979）。読んだ判定と候補を突き合わせ、表を出すだけ（何も書かない。外部の素材は不要）
//   node hebrew/tools/measure-candidates.cjs
// 判定：signals/readings.tsv（#977）・assignments/READINGS-978.tsv（#978）。読んだのは Claude で、本人の確認ではない
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const open = new Map();
for (const b of ['', '20-99', '5-19', '1-4']) for (const f of fs.readdirSync(path.join(ROOT, 'assignments', b, 'data'))) for (const v of Object.values(JSON.parse(read('assignments', b, 'data', f)).verses)) for (const r of v) if (r[2] === null) open.set(r[0], { cand: r[4], how: r[5] });
const clue = new Set(read('signals', 'picks.tsv').split('\n').map((l) => l.split('\t')[0]));
const rows = (s) => s.trim().split('\n').slice(1).map((l) => l.split('\t'));
const all = [...rows(read('signals', 'readings.tsv')).map((c) => [c[0], c[2], c[3]]), ...rows(read('assignments', 'READINGS-978.tsv')).map((c) => [c[0], c[5], '#978 の見出し'])].map(([id, y, s]) => ({ id, y: y.split('/').map(Number), s }));
const R = all.filter((r) => open.has(r.id)).map((r) => ({ ...r, ...open.get(r.id) }));
const wilson = (k, n) => { const z = 1.96, p = k / n, c = p + z * z / 2 / n, h = z * Math.sqrt(p * (1 - p) / n + z * z / 4 / n / n), d = 1 + z * z / n; return [(c - h) / d, (c + h) / d]; };
const pc = (x) => (100 * x).toFixed(1) + '%', first = (r) => r.cand.includes(r.y[0]), any = (r) => r.y.some((x) => r.cand.includes(x)), rate = (a, f) => a.filter(f).length / a.length, mean = (a) => a.reduce((s, r) => s + r.cand.length, 0) / a.length;
console.log(`未決定 ${open.size}。判定 ${all.length} 件のうち、今も未決定の ${R.length} 件で測る\n\n| 区分 | 件数 | 第一候補の読みが入る | 95%信頼区間 | どれかの読みが入る | 候補の数（平均） |\n| --- | ---: | ---: | --- | ---: | ---: |`);
const line = (name, a) => a.length && console.log(`| ${name} | ${a.length} | ${pc(rate(a, first))}（${a.filter(first).length}） | ${wilson(a.filter(first).length, a.length).map(pc).join('〜')} | ${pc(rate(a, any))} | ${mean(a).toFixed(2)} |`);
for (const s of [...new Set(all.map((r) => r.s))]) line(s, R.filter((r) => r.s === s));
const HOW = { c: '合った条件（c）', e: '手がかりで絞った（e）', a: '見出しの全語義（a）', 1: '語義が一つだけ（1）' };
for (const [h, n] of Object.entries(HOW)) line(`作り方：${n}`, R.filter((r) => r.how === h));
// 無作為の標本は、#977 の手がかりで決まる側・決まらない側から半分ずつ取ってある。未決定全体の割合に直す
const A = R.filter((r) => r.s === '無作為・決まる側'), B = R.filter((r) => r.s === '無作為・決まらない側'), na = [...open.keys()].filter((id) => clue.has(id)).length, wa = na / open.size, wb = 1 - wa, w = (f) => wa * f(A) + wb * f(B), p = w((a) => rate(a, first));
const se = Math.sqrt([[A, wa], [B, wb]].reduce((s, [a, q]) => { const x = rate(a, first); return s + q * q * x * (1 - x) / a.length; }, 0));
console.log(`\n無作為の標本を未決定全体の割合（${na}：${open.size - na}）に直した値：第一候補の読みが入る ${pc(p)}（95%信頼区間 ${pc(p - 1.96 * se)}〜${pc(p + 1.96 * se)}）、どれかの読みが入る ${pc(w((a) => rate(a, any)))}、候補の数の平均 ${w(mean).toFixed(2)}`);
