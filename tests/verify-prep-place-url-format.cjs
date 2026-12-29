/**
 * verify-prep-place-url-format.cjs — FishGate の箇所URLの形（キュー #952：/prep/DEU/2/24-37）と旧形式の読み替え。
 * 実行: node tests/verify-prep-place-url-format.cjs
 *
 *   F1. 作る形：範囲・単節・章全体・章またぎ（書名コードは大文字）
 *   F2. 旧形式（小文字・章と節を「-」でつないだ形）が今の形になる。新しい形は変わらない。読めないものは ''
 *   F3. 保存（place-sync）：アカウントの表へは旧形式（DB の check 制約を満たす形）、画面へは今の形
 *   F4. Service Worker と _redirects が両方の形を受ける
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const store = new Map();
const ctx = {
  localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  document: { addEventListener() {} },
  setTimeout, clearTimeout,
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('public', 'app', 'compare', 'compare-data.js'), ctx);
vm.runInContext(read('public', 'app', 'prep', 'place-sync.js'), ctx);
const CD = ctx.CompareData;
const PP = ctx.PrepPlaces;
const BOOKS = [{ key: 'DEU', chapters: 34 }, { key: 'LUK', chapters: 24 }, { key: '1JN', chapters: 5 }];

let fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + JSON.stringify(got)}`);
};

/* F1 */
check('F1 範囲', CD.placePath({ book: 'DEU', ch: 2, from: 24, to: 37 }), '/prep/DEU/2/24-37');
check('F1 単節', CD.placePath({ book: 'DEU', ch: 2, from: 24, to: 24 }), '/prep/DEU/2/24');
check('F1 章全体', CD.placePath({ book: 'DEU', ch: 2, from: 1, to: 37 }, true), '/prep/DEU/2');
check('F1 章またぎ', CD.placePath({ book: 'LUK', ch: 1, from: 1, ch2: 2, to2: 3 }), '/prep/LUK/1/1-2-3');

/* F2 */
for (const [from, to] of [
  ['/prep/deu/2-24-37', '/prep/DEU/2/24-37'], ['/prep/deu/2-24', '/prep/DEU/2/24'], ['/prep/deu/2', '/prep/DEU/2'],
  ['/prep/luk/1-1-2-3', '/prep/LUK/1/1-2-3'], ['/prep/luk/1-1-1-3', '/prep/LUK/1/1-3'], ['/prep/1jn/4-7-12/', '/prep/1JN/4/7-12'],
  ['/prep/DEU/2/24-37', '/prep/DEU/2/24-37'], ['/prep/deu/2/24-37', '/prep/DEU/2/24-37'], ['/prep/DEU/2', '/prep/DEU/2'],
  ['/prep/DEU/2/37-24', ''], ['/prep/DEU/35', ''], ['/prep/DEU/2-1/3', ''], ['/prep/DEU/2/1/3', ''], ['/prep/XXX/1', ''], ['/prep/home', ''], ['/prep/start', ''],
]) check(`F2 ${from} → ${to || '読まない'}`, CD.canonicalPlacePath(from, BOOKS), to);

/* F3：アカウントの表の模擬（DB の制約と同じ正規表現で、書く形を確かめる） */
const DB_RE = /^\/prep\/[1-3]?[a-z]{2,3}\/[0-9]+(-[0-9]+){0,3}$/;
const written = [];
let row = { last_path: null, last_at: null, recent: [{ path: '/prep/luk/1-1-2', at: 1000 }], cleared_at: null };
const A = {
  user: () => ({ id: 'u1' }),
  prepPlaces: { get: async () => row, put: async (r) => { written.push(r); row = r; return true; } },
  prepHistory: {
    list: async () => [{ path: '/prep/deu/2-24-37', opened_at: '2026-12-01T00:00:00Z', pinned_at: '2026-12-02T00:00:00Z' }],
    put: async (rows) => { written.push(...rows); return true; },
  },
};
(async () => {
  await PP.save(A, { last: { path: '/prep/DEU/2/24-37', at: 5000 }, tr: { path: '/prep/DEU/2/24', at: 6000, has: true } });
  check('F3 表の最後の箇所は旧形式', row.last_path, '/prep/deu/2-24-37');
  check('F3 表の訳文の箇所は旧形式（章ごとに1つ）', row.recent.map((x) => x.path), ['/prep/deu/2-24', '/prep/luk/1-1-2']);
  const v = await PP.load(A);
  check('F3 画面へは今の形（続きから）', v.last.path, '/prep/DEU/2/24-37');
  check('F3 画面へは今の形（訳文の箇所）', v.recent.map((x) => x.path), ['/prep/DEU/2/24', '/prep/LUK/1/1-2']);
  store.set('prep_last_place_v1', '/prep/luk/3-1'); store.set('prep_last_place_at_v1', '9000');
  check('F3 端末に残った旧形式の最後の箇所も開ける', (await PP.load(A)).last.path, '/prep/LUK/3/1');

  await PP.history.load(A);
  check('F3 履歴は今の形で出る', PP.history.view(A).map((r) => r.path), ['/prep/DEU/2/24-37']);
  written.length = 0;
  PP.history.open(A, '/prep/DEU/2/24-37');
  await PP.history.pin(A, '/prep/DEU/2/24-37', false);
  check('F3 開く・ピン留めを外すは、同じ行（旧形式）に書く', written.map((r) => r.path), ['/prep/deu/2-24-37', '/prep/deu/2-24-37']);
  check('F3 書いた形は DB の制約を満たす', written.every((r) => DB_RE.test(r.path)), true);
  check('F3 履歴の行は増えない', PP.history.view(A).length, 1);

  /* F4 */
  const re = new RegExp(/const PLACE_PATH = \/(.*)\/;/.exec(read('public', 'prep', 'sw.js'))[1]);
  for (const p of ['/prep/DEU/2', '/prep/DEU/2/24', '/prep/DEU/2/24-37', '/prep/LUK/1/1-2-3', '/prep/deu/2-24-37']) check(`F4 SW ${p}`, re.test(p), true);
  for (const p of ['/prep/home', '/prep/start', '/prep']) check(`F4 SW は ${p} に介入しない`, re.test(p), false);
  const red = read('public', '_redirects');
  check('F4 _redirects に3区切りの書き換え', red.includes('/prep/:book/:chapter/:range /prep-workbench 200'), true);

  console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
