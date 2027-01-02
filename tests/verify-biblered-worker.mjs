#!/usr/bin/env node
/**
 * verify-biblered-worker.mjs — BibleRed の章のデータ（public/_worker.js の /api/biblered/*、キュー #988）の単体検証
 *
 * Worker をそのまま import し、Supabase への通信は globalThis.fetch の差し替えで模擬する（実際には接続しない）。
 *   A. ログインの情報なしで、その章のファイルの中身がそのまま返る。取りに行くのは red-edition の、その章の1つだけ
 *   B. 許可した形でないパスでは取りに行かない（ほかのバケット・上の階層・一覧・書き込み）
 *   C. 設定なし 503、無い章 404、上流の失敗 502。失敗はキャッシュに置かない。鍵は応答に出ない
 *   D. キャッシュに置いた後は取りに行かない
 *   E. _routes.json がこのパスを Worker に渡し、規則は 100 以下
 * 実行：node tests/verify-biblered-worker.mjs
 */
import fs from 'fs';
const worker = (await import('../public/_worker.js')).default;
const KEY = 'service-role-dummy', ENV = { SUPABASE_SERVICE_ROLE_KEY: KEY, ASSETS: { fetch: async () => new Response('asset') } };
let ng = 0, calls = [], upstream;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
globalThis.fetch = async (u, init = {}) => { calls.push({ u: String(u), init }); return upstream(); };
const store = new Map();
globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, x) => { store.set(r.url, x); } } };
const call = async (path, init, env = ENV) => { const w = []; calls = []; const r = await worker.fetch(new Request('https://moreskosh.com' + path, init), env, { waitUntil: (p) => w.push(p) }); await Promise.all(w); return r; };
const body = '{"book":"GEN","chapter":1}\n', good = () => new Response(body, { status: 200 });

upstream = good;
let r = await call('/api/biblered/GEN/1.json');
check('A 200 と中身', r.status === 200 && (await r.text()) === body && /json/.test(r.headers.get('content-type')));
check('A 取り先は red-edition/GEN/1.json の1つだけ（GET）', calls.length === 1 && calls[0].u === 'https://qtybsbykpkdkpbfvxnwa.supabase.co/storage/v1/object/red-edition/GEN/1.json' && !calls[0].init.method, calls);
check('D 2回目はキャッシュから', (r = await call('/api/biblered/GEN/1.json?x=1')).status === 200 && calls.length === 0);
r = await call('/api/biblered/1SA/31.json', { method: 'HEAD' });
check('A HEAD は中身なし', r.status === 200 && (await r.text()) === '');
for (const p of ['/api/biblered/', '/api/biblered/GEN', '/api/biblered/GEN/0.json', '/api/biblered/GEN/1000.json', '/api/biblered/gen/1.json', '/api/biblered/ROM/1.json', '/api/biblered/../billing/x', '/api/biblered/GEN/%2e%2e/1.json', '/api/biblered/GEN/..%2F..%2Fother/1.json', '/api/biblered/GEN/1.json/x', '/api/biblered//GEN/1.json']) {
  r = await call(p);
  check(`B 取りに行かない：${p}`, calls.length === 0 && r.status >= 400, [r.status, calls.length]);
}
for (const method of ['POST', 'PUT', 'DELETE']) check(`B ${method} は 405`, (r = await call('/api/biblered/GEN/2.json', { method })).status === 405 && calls.length === 0);
check('C 設定なし 503', (r = await call('/api/biblered/GEN/2.json', {}, { ASSETS: ENV.ASSETS })).status === 503 && calls.length === 0);
const fails = [['404', 404, () => new Response('{}', { status: 404 })], ['400（中身が not found）', 404, () => new Response('{"statusCode":"404","error":"not_found","message":"Object not found"}', { status: 400 })],
  ['403', 502, () => new Response('no', { status: 403 })], ['500', 502, () => new Response(KEY, { status: 500 })], ['通信の失敗', 502, () => { throw new Error(KEY); }]];
for (const [name, want, f] of fails) {
  upstream = f;
  r = await call('/api/biblered/GEN/3.json');
  const t = await r.text();
  check(`C 上流 ${name} → ${want}、置かない・鍵を出さない`, r.status === want && r.headers.get('cache-control') === 'no-store' && store.size === 1 && !t.includes(KEY), [r.status, t]);
}
const routes = JSON.parse(fs.readFileSync(new URL('../public/_routes.json', import.meta.url)));
check('E _routes.json', routes.include.includes('/api/biblered/*') && routes.include.length + routes.exclude.length <= 100, routes.include.length);
console.log(ng ? `\n${ng} FAIL` : '\nALL PASS');
process.exit(ng ? 1 : 0);
