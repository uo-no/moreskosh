#!/usr/bin/env node
/**
 * verify-legacy-redirects.mjs — 旧 Shopify 時代 URL の 301 転送（キュー #904）
 *
 * 確かめること：
 *   A. 旧 URL（末尾スラッシュの有無とも）が、対応表の転送先へプレーンな 301 で向く。301! を使わない
 *   B. 転送先のページの実体がある
 *   C. SPA フォールバック（/* /index.html 200）が残り、最後の行である（新しい行はその前）
 *   D. /es の 410（Worker）が保たれ、旧 URL は Worker を通らない（_routes.json に含まれない）
 *   E. 対応先の無い旧 URL と /search には転送の行を足さない
 *
 * 実行：node tests/verify-legacy-redirects.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0; const fails = [];
const ok = (c, m) => { if (c) pass++; else { fails.push(m); console.log('  FAIL ' + m); } };

const lines = rd('public/_redirects').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const rules = lines.map((l) => l.split(/\s+/));
const fallback = lines.indexOf('/* /index.html 200');

const MAP = {
  '/pages/about': ['/about', 'public/about-page.html'],
  '/pages/contact': ['/tokushoho', 'public/tokushoho-page.html'],
  '/pages/privacy-policy': ['/privacy', 'public/privacy-page.html'],
  '/blogs/news': ['/ja/blog/', 'public/ja/blog/index.html'],
  '/policies/refund-policy': ['/tokushoho#c6', 'public/tokushoho-page.html'],
};
ok(lines.every((l) => !/\s\d{3}!/.test(l)), 'A 301! のような ! 付きの行が無い');
for (const [from, [to, file]] of Object.entries(MAP)) {
  for (const src of [from, from + '/']) {
    const i = rules.findIndex((r) => r[0] === src);
    ok(i >= 0 && rules[i].length === 3 && rules[i][1] === to && rules[i][2] === '301', `A ${src} → ${to} 301`);
    ok(i >= 0 && i < fallback, `C ${src} はフォールバックより前`);
  }
  ok(fs.existsSync(path.join(ROOT, file)), `B ${to} の実体 ${file}`);
}
ok(rd('public/tokushoho-page.html').includes('id="c6"'), 'B /tokushoho#c6 の節がある');
ok(fallback === lines.length - 1, 'C SPA フォールバックが最後の行として残る');

const include = JSON.parse(rd('public/_routes.json')).include;
const worker = (await import('../public/_worker.js')).default;
for (const p of ['/es', '/es/', '/es/word/G3056/']) {
  const r = await worker.fetch(new Request('https://moreskosh.com' + p), {}, {});
  ok(r.status === 410, `D ${p} は 410`);
}
ok(include.includes('/es') && include.includes('/es/*'), 'D _routes.json に /es が残る');
ok(!include.some((r) => /^\/(\*|pages|blogs|policies|products|search)/.test(r)), 'D 旧 URL は Worker を通らない');

for (const src of ['/pages/shipping', '/products', '/products/', '/search']) {
  const r = rules.filter((x) => x[0] === src);
  ok(src === '/search' ? r.length === 1 && r[0][1] === '/search-tool' && r[0][2] === '200' : r.length === 0, `E ${src} の扱いが変わらない`);
}

console.log(`\nverify-legacy-redirects: ${pass} PASS / ${fails.length} FAIL`);
process.exit(fails.length ? 1 : 0);
