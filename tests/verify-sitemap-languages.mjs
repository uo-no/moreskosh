#!/usr/bin/env node
/* #906：生成ページのサイトマップは言語別。index（sitemap.xml）に載せるのは core・blog・pages-ja と、pastel（#913）・biblered（#997）だけ。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const PUB = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };

const O = 'https://moreskosh.com';
const words = JSON.parse(read('assets/data/igsd/index.json')).length;
const chapters = JSON.parse(read('books.json')).NT.reduce((n, b) => n + b.chapters, 0);
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

const index = locs(read('sitemap.xml'));
check('index は core・pages-ja・blog・pastel・biblered の5本', JSON.stringify(index.sort()) === JSON.stringify(['sitemap-biblered.xml', 'sitemap-blog.xml', 'sitemap-core.xml', 'sitemap-pages-ja.xml', 'sitemap-pastel.xml'].map((f) => `${O}/${f}`)), index.join(' '));
const viaIndex = index.flatMap((u) => locs(read(u.slice(O.length + 1))));
check('index 経由に en・sv の語ページ・章ページが無い', !viaIndex.some((u) => /\/(en|sv)\/(word|book)\//.test(u)));

for (const [lang, want] of [['ja', words + chapters], ['en', words + chapters], ['sv', words]]) {
  const xml = read(`sitemap-pages-${lang}.xml`);
  const urls = locs(xml);
  check(`pages-${lang} の件数 ${want}`, urls.length === want && new Set(urls).size === want, String(urls.length));
  check(`pages-${lang} は ${lang} の URL だけ`, urls.every((u) => u.startsWith(`${O}/${lang}/`)));
  const alts = lang === 'sv' ? ['ja', 'en', 'sv', 'x-default'] : ['ja', 'en', 'x-default'];
  const bad = xml.split('<url>').slice(1).filter((b) => JSON.stringify([...b.matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1])) !== JSON.stringify(alts));
  check(`pages-${lang} の hreflang は ${alts.join('・')}`, bad.length === 0, String(bad.length));
  check(`pages-${lang} に priority・changefreq・lastmod が無い`, !/<(priority|changefreq|lastmod)>/.test(xml));
}
/* #997：BibleRed は章だけ。章の数は口語訳の章のファイルと同じ（配信データも口語訳の章ごと） */
const { BOOKS } = createRequire(import.meta.url)('../hebrew/tools/build-delivery.cjs');
const red = locs(read('sitemap-biblered.xml'));
const wantRed = Object.entries(BOOKS).flatMap(([b, n]) => Array.from({ length: n }, (_, i) => `${O}/biblered/${b}/${i + 1}`));
check('biblered は39書929章だけ（節・語の URL が無い）', red.length === 929 && JSON.stringify(red) === JSON.stringify(wantRed), String(red.length));
check('biblered の章の数は口語訳の章のファイルと同じ', Object.entries(BOOKS).every(([b, n]) => fs.readdirSync(path.join(PUB, 'translations/JA1955', b)).filter((f) => /^\d+\.json$/.test(f)).length === n));
check('biblered の URL はほかの sitemap に無い', !index.filter((u) => !u.endsWith('/sitemap-biblered.xml')).some((u) => locs(read(u.slice(O.length + 1))).some((x) => x.includes('/biblered'))));
const ja = locs(read('sitemap-pages-ja.xml'));
check('pages-ja に G4102 と マタイ8章', ja.includes(`${O}/ja/word/G4102/`) && ja.includes(`${O}/ja/book/MAT/8/`));
check('旧 sitemap-pages.xml が無い', !fs.existsSync(path.join(PUB, 'sitemap-pages.xml')));
check('robots.txt は index を指す', /^Sitemap: https:\/\/moreskosh\.com\/sitemap\.xml$/m.test(read('robots.txt')) && !read('robots.txt').includes('sitemap-pages'));

console.log(`${fail ? 'FAIL' : 'ALL PASS'} ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
