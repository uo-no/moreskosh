#!/usr/bin/env node
/* #913：PasteL の箇所別ページ（/pastel/{書}/{章}/。public/_worker.js が生成）。全章を作り、件数・内容をデータと突き合わせる。--show で例を表示 */
import fs from 'node:fs';
import path from 'node:path';
import worker from '../public/_worker.js';

const PUB = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const json = (f) => JSON.parse(read(f));
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };

const m = { exports: {} };
new Function('module', read('app/pastel/pastel-index.js'))(m);
const Index = m.exports;

const env = {
  ASSETS: { fetch: async (u) => {
    const p = new URL(u.url || u).pathname;
    const f = path.join(PUB, p);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? new Response(fs.readFileSync(f)) : new Response('asset', { status: 200, headers: { 'X-Asset': p } });
  } },
};
const get = (p, init) => worker.fetch(new Request('https://moreskosh.com' + p, init), env, {});

const ix = json('assets/data/pastel/index.json');
const books = json('books.json');
const text = {};
for (const e of Object.values(ix.excerpts)) Object.assign(text, json(`assets/data/pastel/${e[3]}.json`).ja);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const chapters = [...books.OT, ...books.NT].flatMap((b) => Array.from({ length: b.chapters }, (_, i) => ({ b, ch: i + 1 })))
  .filter((c) => (ix.verses[c.b.key] || {})[c.ch]);
check('当たりのある章は 740', chapters.length === 740, String(chapters.length));

const bad = [], titles = { fathers: 0, josephus: 0 }, big = [], links = new Set();
for (let i = 0; i < chapters.length; i++) {
  const { b, ch } = chapters[i];
  const url = `/pastel/${b.key}/${ch}/`;
  const res = await get(url);
  const html = await res.text();
  const want = Index.find(ix, b.key, ch);
  const n = (lane, g) => want.filter((e) => e.lane === lane && (!g || e.grade === g)).length;
  const answer = (html.match(/<p class="sp-answer">([^<]*)<\/p>/) || [])[1] || '';
  const meta = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1];
  const ld = JSON.parse((html.match(/<script type="application\/ld\+json">(.*?)<\/script>/) || [])[1] || '{}');
  const ids = [...html.matchAll(/<li id="(PL-[^"]+)">/g)].map((x) => x[1]);
  const num = (who) => (answer.match(new RegExp(`${who}の抜粋(\\d+)件（直接引用(\\d+)件・言及(\\d+)件）`)) || [0, 0, 0, 0]).slice(1).map(Number);
  const errs = [];
  if (res.status !== 200) errs.push('status ' + res.status);
  for (const [who, lane] of [['教父', 'fathers'], ['ヨセフス', 'josephus']]) if (String(num(who)) !== String([n(lane), n(lane, 'A'), n(lane, 'B')])) errs.push('count ' + lane);
  if (ids.length !== want.length || num('教父')[0] + num('ヨセフス')[0] !== ids.length || new Set(ids).size !== ids.length || want.some((e) => !ids.includes(e.id))) errs.push('list');
  const key = (id) => { const e = want.find((x) => x.id === id); return [Math.min(...e.verses), e.lane === 'josephus' ? -1 : e.order]; };
  if (ids.some((id, k) => k && (key(ids[k - 1])[0] - key(id)[0] || key(ids[k - 1])[1] - key(id)[1]) > 0)) errs.push('order');
  if (ids.some((id) => !html.includes(`<p class="sp-trans">${esc(text[id])}</p>`))) errs.push('text');
  if ((html.match(/未確認の下訳<\/p>/g) || []).length !== ids.length || html.includes('確認済')) errs.push('status-label');
  if (meta !== answer || ld.description !== answer || !answer.endsWith('訳文は未確認の下訳です。')) errs.push('description');
  if (!html.includes(`<link rel="canonical" href="https://moreskosh.com${url}">`)) errs.push('canonical');
  const hrefs = [...html.matchAll(/<a href="([^"]+)"/g)].map((x) => x[1]);
  const expected = ['/pastel', `/ja/${b.key}/${ch}/`, ...[chapters[i - 1], chapters[i + 1]].filter(Boolean).map((c) => `/pastel/${c.b.key}/${c.ch}/`)];
  if (String(hrefs) !== String(expected) || /<(button|form|input)\b/.test(html)) errs.push('links ' + hrefs.join(' '));
  hrefs.forEach((h) => links.add(h));
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1];
  const label = `${b.name}${ch}章`;
  const wantTitle = n('fathers') ? `${label}を引いた教父たち｜PasteL` : n('josephus', 'A') ? `${label}を引いたヨセフス｜PasteL` : `${label}に言及したヨセフス｜PasteL`;
  if (title !== wantTitle) errs.push('title ' + title);
  titles[n('fathers') ? 'fathers' : 'josephus']++;
  if (errs.length) bad.push(url + ' ' + errs.join(','));
  big.push([ids.length, url, html.length]);
  if (process.argv.includes('--show') && ['/pastel/MAT/8/', '/pastel/GEN/44/', '/pastel/EXO/29/'].includes(url)) console.log(url, title, answer);
}
check('全章：冒頭の件数＝本文の抜粋数＝データ。節順・訳文・状態・description・canonical・リンク・題', !bad.length, bad.slice(0, 5).join(' / '));
check('題：教父のある章 671・ヨセフスだけの章 69', titles.fathers === 671 && titles.josephus === 69, JSON.stringify(titles));

const locs = [...read('sitemap-pastel.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((x) => x[1]);
const want3 = chapters.filter((c) => Index.find(ix, c.b.key, c.ch).length >= 3).map((c) => `https://moreskosh.com/pastel/${c.b.key}/${c.ch}/`);
check('サイトマップは抜粋3件以上の 368 章', locs.length === 368 && String(locs) === String(want3), String(locs.length));
let ng = 0;
for (const u of locs) if ((await get(new URL(u).pathname)).status !== 200) ng++;
check('サイトマップの全 URL が 200', !ng, String(ng));
check('sitemap index に sitemap-pastel.xml', read('sitemap.xml').includes('<loc>https://moreskosh.com/sitemap-pastel.xml</loc>'));

for (const p of ['/pastel/DEU/3/', '/pastel/DEU/3', '/pastel/MAT/999/', '/pastel/XXX/1/', '/pastel/MAT/08/', '/pastel/mat/8/', '/pastel/constructor/1/']) {
  const res = await get(p);
  check(`404 ${p}`, res.status === 404 && /ページがありません/.test(await res.text()), String(res.status));
}
const r301 = await get('/pastel/MAT/8');
check('末尾スラッシュなしは 301', r301.status === 301 && r301.headers.get('Location') === '/pastel/MAT/8/');
const head = await get('/pastel/MAT/8/', { method: 'HEAD' });
check('HEAD は本文なしの 200・長めの Cache-Control', head.status === 200 && (await head.text()) === '' && head.headers.get('Cache-Control') === 'public, max-age=86400');
check('POST は 405', (await get('/pastel/MAT/8/', { method: 'POST' })).status === 405);
const routes = json('_routes.json');
check('_routes.json：/pastel/* を中継し、貼る面の /pastel/ は外す（合計 100 以内）', routes.include.includes('/pastel/*') && routes.exclude.includes('/pastel/') && routes.include.length + routes.exclude.length <= 100, `${routes.include.length}+${routes.exclude.length}`);

big.sort((a, b) => b[0] - a[0]);
console.log('抜粋の多い章', JSON.stringify(big.slice(0, 3)));
console.log(`${fail ? 'FAIL' : 'ALL PASS'} ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
