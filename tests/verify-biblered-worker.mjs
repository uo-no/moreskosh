#!/usr/bin/env node
/**
 * verify-biblered-worker.mjs — BibleRed の章のデータ（public/_worker.js の /api/biblered/*、キュー #988）と、章のページ（/biblered/*、キュー #997。画面は読書画面 index.html、#1003）の単体検証
 *
 * Worker をそのまま import し、Supabase への通信は globalThis.fetch の差し替えで模擬する（実際には接続しない）。
 *   Z. 一時非公開（BIBLERED_PUBLIC が false）：そのままの Worker は、本文を返さず 404・noindex。A〜H は、テストの中だけで true に替えた Worker で見る（lib/red-gate.cjs）
 *   A. ログインの情報なしで、その章のファイルの中身がそのまま返る。取りに行くのは red-edition の、その章の1つだけ
 *   B. 許可した形でないパスでは取りに行かない（ほかのバケット・上の階層・一覧・書き込み）
 *   C. 設定なし 503、無い章 404、上流の失敗 502。失敗はキャッシュに置かない。鍵は応答に出ない
 *   D. キャッシュに置いた後は取りに行かない
 *   E. _routes.json がこのパスを Worker に渡し、規則は 100 以下
 *   F. 章のページ：929章すべてで noindex が無く、題・説明・正規 URL・OGP・見出し・冒頭の本文がその章のもの（中身は配置するファイルと同じ。tests/browser/lib/red-dist.cjs）
 *   G. 節の URL・?w= 付き・末尾のスラッシュは、章の URL を正規とする
 *   H. 無い書・章・節、/biblered、データが読めない・返ってこないときは、読書画面のまま（X-Robots-Tag: noindex）
 *   HTMLRewriter は Node に無いので、使っている操作だけの代わりを置く（本物での確認は wrangler pages dev）
 * 実行：node tests/verify-biblered-worker.mjs
 */
import fs from 'fs';
import { createRequire } from 'module';
const { loadWorker } = createRequire(import.meta.url)('./browser/lib/red-gate.cjs');
let worker = (await import('../public/_worker.js')).default;
const KEY = 'service-role-dummy', ENV = { SUPABASE_SERVICE_ROLE_KEY: KEY, ASSETS: { fetch: async () => new Response('asset') } };
let ng = 0, calls = [], upstream;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
globalThis.fetch = async (u, init = {}) => { calls.push({ u: String(u), init }); return upstream(); };
const store = new Map();
globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone(), put: async (r, x) => { store.set(r.url, x); } } };
const call = async (path, init, env = ENV) => { const w = []; calls = []; const r = await worker.fetch(new Request('https://moreskosh.com' + path, init), env, { waitUntil: (p) => w.push(p) }); await Promise.all(w); return r; };
const body = '{"book":"GEN","chapter":1}\n', good = () => new Response(body, { status: 200 });

/* Z 一時非公開（2027-01-02〜。公開へ戻すのは #1005）：本文を返さず 404・noindex。復活したらこの節を外す */
upstream = good;
{
  for (const p of ['/api/biblered/GEN/1.json', '/biblered', '/biblered/', '/biblered/GEN/1', '/biblered/GEN/1/1']) {
    const r = await call(p);
    check(`一時非公開 ${p} は 404・noindex・本文なし`, r.status === 404 && r.headers.get('x-robots-tag') === 'noindex' && !(await r.text()).includes('GEN'), r.status);
  }
  check('一時非公開 上流へ取りに行かない', calls.length === 0, calls.length);
  const routes0 = JSON.parse(fs.readFileSync(new URL('../public/_routes.json', import.meta.url)));
  check('一時非公開 _routes.json', routes0.include.includes('/biblered') && routes0.include.includes('/biblered/*') && routes0.include.includes('/api/biblered/*') && routes0.include.length + routes0.exclude.length <= 100, routes0.include.length);
}
worker = await loadWorker();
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
check('E _routes.json（章のページ）', routes.include.includes('/biblered/*'));

/* ───────── 章のページ（#997） ───────── */
const { BOOKS, object } = createRequire(import.meta.url)('./browser/lib/red-dist.cjs');
const pub = (f) => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
/* 929章ぶん書き換えるので、関係のない style の中身だけ除いて軽くする */
const PAGE = pub('index.html').replace(/<style[\s\S]*?<\/style>/g, ''), names = new Map(JSON.parse(pub('books.json')).OT.map((b) => [b.key, b.name]));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
globalThis.HTMLRewriter = class {
  constructor() { this.rules = []; }
  on(sel, h) { this.rules.push([sel, h.element]); return this; }
  transform(res) {
    const body = new ReadableStream({ start: async (c) => {
      let html = await res.text();
      for (const [sel, fn] of this.rules) {
        const [, tag, id, attr, val] = /^(\w+)(?:#([\w-]+))?(?:\[(\w+)="([\w:]+)"\])?$/.exec(sel), isVoid = tag === 'meta';
        const re = new RegExp(`(<${tag}(?=[\\s>])[^>]*${id ? `id="${id}"` : ''}${attr ? `${attr}="${val}"` : ''}[^>]*>)${isVoid ? '' : `([\\s\\S]*?)(</${tag}>)`}`);
        if (!re.test(html)) throw new Error('no element ' + sel);
        html = html.replace(re, (_, open, ...rest) => {
          let [inner, close] = isVoid ? ['', ''] : rest;   /* 中身の無い要素では、rest は位置と全文 */
          fn({
            remove() { open = inner = close = ''; },
            setInnerContent(t) { inner = esc(t); },
            append(t, o) { inner += o && o.html ? t : esc(t); },
            setAttribute(k, v) { open = open.replace(new RegExp(` ${k}="[^"]*"`), () => ` ${k}="${esc(v)}"`); },
          });
          return open + inner + close;
        });
      }
      c.enqueue(new TextEncoder().encode(html)); c.close();
    } });
    return new Response(body, { status: res.status, headers: res.headers });
  }
};
const assets = { fetch: async (q) => {
  const p = new URL(q.url || q).pathname;
  return p === '/books.json' ? new Response(pub('books.json')) : new Response(PAGE, { headers: { ETag: '"v1"', 'Content-Type': 'text/html', 'X-Frame-Options': 'DENY' } });
} };
const PENV = { ...ENV, ASSETS: assets };
const fromDist = () => { const t = object(calls.at(-1).u.split('/red-edition/')[1]); return t ? new Response(t) : new Response('{"error":"not_found"}', { status: 400 }); };
const get = (html, re) => (re.exec(html) || [])[1];
const facts = (html) => ({
  noindex: /<meta name="robots"/.test(html), title: get(html, /<title>([^<]*)</), desc: get(html, /<meta name="description" content="([^"]*)"/), canon: get(html, /<link rel="canonical" href="([^"]*)"/),
  ogUrl: get(html, /<meta property="og:url"\s+content="([^"]*)"/), ogTitle: get(html, /<meta property="og:title"\s+content="([^"]*)"/), ogDesc: get(html, /<meta property="og:description"\s+content="([^"]*)"/),
  h1: get(html, /<h1[^>]*id="reading-h1"[^>]*>([^<]*)</), text: get(html, /<div id="bible-text-area"[^>]*>[\s\S]*?<div class="app-vh" id="biblered-text">([\s\S]*?)<\/div>/),
  once: ['og:title', 'og:url', 'og:description', 'og:site_name'].every((p) => html.split(`property="${p}"`).length === 2) && html.split('rel="canonical"').length === 2 && /<meta property="og:site_name"\s+content="BibleRed"/.test(html),
});
upstream = fromDist;
const bad = [], seen = { title: new Set(), desc: new Set() };
let pages = 0;
for (const [b, n] of Object.entries(BOOKS)) for (let c = 1; c <= n; c++) {
  store.clear();
  r = await call(`/biblered/${b}/${c}`, {}, PENV);
  const f = facts(await r.text()), label = `${names.get(b)} ${c}章`, canon = `https://moreskosh.com/biblered/${b}/${c}`;
  pages++; seen.title.add(f.title); seen.desc.add(f.desc);
  const ok = r.status === 200 && f.once && !f.noindex && !r.headers.get('x-robots-tag') && !r.headers.get('etag') && r.headers.get('x-frame-options') === 'DENY' && f.title === `${label}｜BibleRed` && f.h1 === label && f.canon === canon && f.ogUrl === canon && f.ogTitle === f.title && f.ogDesc === f.desc
    && f.desc.startsWith(label) && f.desc.includes('語義は下書きを含みます。') && f.desc.length <= 160 && /冒頭：[\u0590-\u05FF]/.test(f.desc) && (f.text || '').split('<p>').length >= 3 && /[\u05D0-\u05EA]/.test(f.text) && !/undefined|null/.test(f.text + f.desc);
  if (!ok) bad.push([b, c, r.status, f]);
}
check('F 929章すべて、noindex が無く（OGP・正規 URL は1つずつ）、題・説明・正規 URL・OGP・見出し・冒頭の本文がその章のもの', pages === 929 && !bad.length, [pages, bad.length, bad[0]]);
check('F 題と説明は章ごとに違う', seen.title.size === 929 && seen.desc.size === 929, [seen.title.size, seen.desc.size]);
let f = facts(await (await call('/biblered/GEN/1', {}, PENV)).text());
const plain = (s) => s.normalize('NFD').replace(/[^\u05D0-\u05EA ־]/g, '').replace(/ +/g, ' ').trim();
check('F 創世記1:1 の本文（子音字）', plain(get(f.text, /^<p>1節 <span lang="hbo" dir="rtl">([^<]*)</)) === 'בראשית ברא אלהים את השמים ואת הארץ', plain(f.text));
check('F 詩篇3篇は「表題」から', facts(await (await call('/biblered/PSA/3', {}, PENV)).text()).text.startsWith('<p>表題 <span'));
for (const p of ['/biblered/GEN/1/3', '/biblered/GEN/1?w=o01001001001', '/biblered/GEN/1/3?w=o01001001001&x=1', '/biblered/GEN/1/', '/biblered/GEN/1/31/']) {
  r = await call(p, {}, PENV); f = facts(await r.text());
  check(`G 正規は章の URL：${p}`, r.status === 200 && !f.noindex && f.canon === 'https://moreskosh.com/biblered/GEN/1' && f.ogUrl === f.canon && f.h1 === '創世記 1章', f);
}
const same = async (name, p, init, env = PENV) => { r = await call(p, init, env); const t = await r.text(); check(`H 読書画面のまま（noindex）：${name}`, r.status === 200 && t === PAGE && r.headers.get('x-robots-tag') === 'noindex' && r.headers.get('x-frame-options') === 'DENY', [r.status, t.slice(0, 80)]); };
for (const p of ['/biblered', '/biblered/', '/biblered/GEN', '/biblered/GEN/0', '/biblered/GEN/01', '/biblered/GEN/51', '/biblered/GEN/1/32', '/biblered/GEN/1/0', '/biblered/GEN/1/3/4', '/biblered/gen/1', '/biblered/XXX/1', '/biblered/MAT/1', '/biblered/PSA/151', '/biblered/JOL/4', '/biblered/GEN/abc']) await same(p, p);
store.clear();
await same('鍵が無い', '/biblered/GEN/1', {}, { ASSETS: assets });
for (const [name, , fail] of fails) { upstream = fail; await same(`上流 ${name}`, '/biblered/GEN/1'); }
upstream = () => new Response('{"book":"GEN"'); await same('壊れた JSON', '/biblered/GEN/1'); store.clear();
upstream = () => new Response('{"book":"GEN","chapter":1,"verses":[]}'); await same('節の無いデータ', '/biblered/GEN/1'); store.clear();
upstream = () => new Promise(() => {}); const t0 = Date.now(); await same('返ってこない', '/biblered/GEN/1'); check('H 待つのは約5秒まで', Date.now() - t0 < 7000, Date.now() - t0);
upstream = fromDist;
check('H データの API は noindex のまま', (await call('/api/biblered/GEN/1.json', {}, PENV)).headers.get('x-robots-tag') === 'noindex');
console.log(ng ? `\n${ng} FAIL` : '\nALL PASS');
process.exit(ng ? 1 : 0);
