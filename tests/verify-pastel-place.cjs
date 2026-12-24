#!/usr/bin/env node
/**
 * verify-pastel-place.cjs — PasteL の箇所の特定（キュー #830、app/pastel/pastel-place.js）の検査。
 *   T. 照合データ ja1955.json が口語訳から作り直したものと同じ
 *   C. 検証ケース（tests/fixtures/pastel-place-cases.json）：特定できる／できないと、箇所
 *   B. 文語訳（文体の遠い訳）の抜き取り：確信したものに誤りが無い
 *   N. 聖書に似た、聖書でない文（ヨセフス・教父の下訳）の抜き取り：聖書の長い引用を含むもの以外は決めない
 * 実行：node tests/verify-pastel-place.cjs（--show でケースごとの点を表示）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
const read = (p) => fs.readFileSync(path.join(PUB, p), 'utf8');
const ctx = { globalThis: {} };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['app/compare/compare-data.js', 'app/prep/place-input.js', 'app/pastel/pastel-place.js']) vm.runInContext(read(f), ctx);
const SB = new Function(read('app/state/book-data.js') + ';return SB_BOOKS;')();
const BOOKS = SB.nt.concat(SB.ot).map((b) => ({ key: b.key, name: b.name, chapters: b.ch }));
const parse = (s) => ctx.PrepPlaceInput.parse(s, BOOKS, ctx.CompareData);
const Finder = ctx.PastelPlace;
const bible = JSON.parse(read('assets/data/pastel-text/ja1955.json'));

let ng = 0, n = 0;
const check = (name, ok, detail) => { n++; if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const label = (p) => (p ? `${p.book} ${p.ch}:${p.to === Infinity ? '章' : p.from + (p.to !== p.from ? '-' + p.to : '')}` : null);
const ends = (s) => { const m = /^(\S+ \d+):(\d+)(?:-(\d+))?$/.exec(s || ''); return m && [m[1], +m[2], +(m[3] || m[2])]; };
const near = (a, b) => { const x = ends(a), y = ends(b); return !!x && !!y && x[0] === y[0] && Math.abs(x[1] - y[1]) <= 1 && Math.abs(x[2] - y[2]) <= 1; };

(async () => {
  /* T */
  try { execFileSync('node', [path.join(ROOT, 'scripts/pastel/build-text.cjs'), '--check'], { stdio: 'pipe' }); check('T 照合データは口語訳から作り直したものと同じ', true); }
  catch (e) { check('T 照合データは口語訳から作り直したものと同じ', false, String(e.stdout)); }

  /* C */
  let wrong = 0;
  for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/pastel-place-cases.json'), 'utf8')).cases) {
    let loaded = 0;
    const r = await Finder.locate(c.text, parse, async () => { loaded++; return bible; });
    const got = label(r.place), hit = got === c.want || (c.near && near(got, c.want)) || (c.either && got === null);
    if (got && !hit) wrong++;
    const w = r.why, show = process.argv.includes('--show') && w && w.top ? `（点 ${w.top.score.toFixed(2)}・2位との比 ${w.ratio.toFixed(2)}・固有 ${w.mine.toFixed(0)}:${w.other.toFixed(0)}）` : '';
    check(`C ${c.kind}：${c.name}`, hit && (!c.by || r.by === c.by) && label(r.hint) === (c.hint || null), `${got || '箇所入力を出す'}${show}${hit ? '' : ` 期待 ${c.want}`}`);
    if (c.by === 'ref' && ends(c.want) && c.name.indexOf('章だけ')) check(`C ${c.name}：照合データを読まない`, loaded === 0);
  }
  check('C 誤った箇所に決めたケースが無い', wrong === 0, `${wrong}件`);

  /* B：各書から1か所ずつ、章と始まりの節をずらして5節 */
  let sure = 0, bad = [];
  BOOKS.forEach((b, i) => {
    const ch = 1 + (i * 7) % b.chapters, v = JSON.parse(read(`translations/BUN/${b.key}/${ch}.json`)).verses, last = Object.keys(v).length;
    const from = 1 + (i * 5) % Math.max(1, last - 5), to = Math.min(last, from + 4);
    let t = ''; for (let k = from; k <= to; k++) t += v[k] || '';
    const p = Finder.byText(t, bible).place;
    if (!p) return;
    sure++;
    if (p.book !== b.key || p.ch !== ch || p.from > to || p.to < from) bad.push(`${b.key} ${ch}:${from}-${to} → ${label(p)}`);
  });
  check('B 文語訳：確信したものに誤りが無い', bad.length === 0 && sure >= 20, `66か所のうち確信 ${sure}・誤り ${bad.length} ${bad.join(' / ')}`);

  /* N：ヨセフス（語り直しで、聖書の引用文ではない）を全部のファイルから等間隔に */
  const jos = [];
  for (const f of fs.readdirSync(path.join(PUB, 'assets/data/pastel')).filter((x) => /^j-\d+\.json$/.test(x))) jos.push(...Object.entries(JSON.parse(read('assets/data/pastel/' + f)).ja));
  const took = jos.filter((_, i) => i % 3 === 0).map(([id, t]) => [id, Finder.byText(t, bible).place]);
  const fixed = took.filter((x) => x[1]);
  check('N ヨセフスの語り直しを聖書の箇所に決めない', fixed.length === 0, `${took.length}件のうち ${fixed.length}件 ${fixed.map((x) => x[0] + ' ' + label(x[1])).join(' / ')}`);

  console.log(ng ? `\n${ng} 件 FAIL（${n}件中）` : `\nすべて PASS（${n}件）`);
  process.exit(ng ? 1 : 0);
})();
