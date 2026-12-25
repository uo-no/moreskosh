#!/usr/bin/env node
/**
 * build-booklet.cjs — /pdf の冊子（キュー #438）を Node で組む（照合・計測用）
 *
 * ブラウザの /pdf と同じ組版部品（public/app/pdf/booklet-builder.js）を、公開データ（public/）から読んで動かす。
 * 本番 UI からは参照しない。用途：組版サンプル生成器（scripts/build-ngsd-pdf-sample.cjs）とのバイト照合、PDF のページ数の確認。
 *
 * 実行：
 *   node scripts/build-booklet.cjs --range "ROM 1"  --out <path-without-ext> [--date 2026-11-28] [--print-view] [--pdf]
 *   node scripts/build-booklet.cjs --hits <hits.json> --out <…>      （hits.json はサンプルと同じ形）
 *   node scripts/build-booklet.cjs --word G3056 --out <…>
 *   単語・ヒットの冊子は、全文の語義に代表例（#445）を付ける。節の索引 booklet/nt-verses.json と、選んだ節の章の本文を読む。
 *   --print-view：ブラウザの印刷用ビューと同じ HTML（自前配信の書体・@page の柱）。書体の URL は public/ への file:// にする。
 *   --pdf：Chromium で PDF に印刷する。--print-view なしはサンプルと同じ印刷（footerTemplate の柱）、ありは CSS の柱で印刷。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
require(path.join(PUB, 'app/pdf/booklet-builder.js')); // package.json が type: module なので ESM として読まれ、globalThis に載る
const B = globalThis.BookletBuilder;
require(path.join(PUB, 'assets/js/translit.js'));
require(path.join(PUB, 'app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = arg('--out', null);
const DATE = arg('--date', new Date().toISOString().slice(0, 10));
const PRINT_VIEW = args.includes('--print-view');
const PDF = args.includes('--pdf');
if (!OUT) { console.error('usage: (--range "ROM 1:1" | --hits <json> | --word G3056) --out <path-without-ext>'); process.exit(2); }

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
/* #482：口語訳・アラインメントは読めなければ null（ブラウザの /pdf と同じく、その分は静寂） */
const readJsonOrNull = (p) => { try { return readJson(p); } catch (_) { return null; } };

function loadData() {
  const D = {
    books: readJson('books.json').NT,
    igsdIndex: readJson('assets/data/igsd/index.json'),
    senseMap: readJson('assets/data/igsd/sense-map-gi.json'),
    stats: readJson('assets/data/booklet/nt-stats.json'),
    properNouns: readJson('assets/data/proper-nouns/identifications.json').entries,
    translit: globalThis.Translit.of,
  };
  const cache = new Map();
  D.lemma = (s) => { if (!cache.has(s)) cache.set(s, readJson(`assets/data/igsd/lemmas/${s}.json`)); return cache.get(s); };
  return D;
}

/* hits モード：ヒットのある章の本文だけを読む（ブラウザと同じ。章は nt-stats.json の chapters〈globalIdx の範囲〉で引く） */
function chaptersForGis(D, gis) {
  const need = new Map();
  for (const g of gis) {
    const c = D.stats.chapters.find((x) => g >= x[2] && g <= x[3]);
    if (c) need.set(c[0] + ' ' + c[1], c);
  }
  return [...need.values()].sort((a, b) => a[2] - b[2]).flatMap((c) => NtCorrections.apply(readJson(`bible_data/nt/${c[0]}/${c[1]}.json`)));
}

function main() {
  const t0 = Date.now();
  const D = loadData();
  const opts = { date: DATE, printView: PRINT_VIEW, assetBase: 'file://' + PUB + '/' };
  const range = arg('--range', null), hitsFile = arg('--hits', null), word = arg('--word', null);
  if (range) {
    const m = /^([1-3]?[A-Z]{2,3})\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/.exec(range.trim());
    if (!m) { console.error('STOP: 範囲の形式が不正: ' + range); process.exit(2); }
    opts.mode = 'range';
    opts.range = { book: m[1], ch: Number(m[2]), v1: m[3] ? Number(m[3]) : null, v2: m[4] ? Number(m[4]) : null };
    D.chTokens = NtCorrections.apply(readJson(`bible_data/nt/${m[1]}/${Number(m[2])}.json`));
    /* #482：本文ブロック（口語訳＋アラインメント） */
    D.align = readJsonOrNull(`assets/data/alignment/JA1955/${m[1]}/${Number(m[2])}.json`);
    D.jaText = readJsonOrNull(`translations/JA1955/${m[1]}/${Number(m[2])}.json`);
  } else if (hitsFile) {
    opts.mode = 'hits';
    opts.hits = JSON.parse(fs.readFileSync(path.resolve(hitsFile), 'utf8'));
    D.tokens = chaptersForGis(D, opts.hits.gis.map(Number));
  } else if (word) {
    opts.mode = 'word';
    opts.word = { strong: word };
  } else { console.error('--range / --hits / --word のいずれかが必要'); process.exit(2); }

  /* #488：判断が分かれる箇所の競合（箇所・単語の冊子のみ。ブラウザと同じ） */
  if (opts.mode === 'range' || opts.mode === 'word') D.divided = readJsonOrNull('assets/data/igsd/divided.json');

  let out;
  try {
    const plan = B.plan(opts, D);
    /* #445：代表例（単語・ヒット冊子の全文の語義）。節の索引と、選んだ節の章の本文を読む（ブラウザと同じ） */
    if (plan.EX) {
      D.verseIndex = readJson('assets/data/booklet/nt-verses.json');
      const exChs = B.planExamples(plan, D);
      D.exTokens = exChs.flatMap(([b, c]) => NtCorrections.apply(readJson(`bible_data/nt/${b}/${c}.json`)));
      /* #482：代表例の口語訳（その章のアラインメント） */
      D.exAlign = new Map(exChs.map(([b, c]) => [`${b} ${c}`, readJsonOrNull(`assets/data/alignment/JA1955/${b}/${c}.json`)]));
    }
    out = B.render(plan, D);
  } catch (e) {
    if (e instanceof B.BookletError) { console.error('STOP: ' + e.message); process.exit(2); }
    throw e;
  }
  const htmlPath = path.resolve(ROOT, OUT + '.html');
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
  fs.writeFileSync(htmlPath, out.html);
  console.log(`HTML: ${path.relative(ROOT, htmlPath)}  tokens=${out.stats.tokens} lemmas=${out.stats.headwords} ngsd=${out.stats.ngsd} (${Date.now() - t0} ms)`);
  for (const w of out.warnings) console.log('WARN ' + w);
  if (!PDF) return;
  (async () => {
    const t1 = Date.now();
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto('file://' + htmlPath, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ media: 'print' });
    const contentPx = Math.round((182 / 25.4) * 96);
    await page.setViewportSize({ width: contentPx, height: 1200 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > contentPx + 0.5) { console.error(`STOP: 横方向のはみ出し（印刷幅 ${contentPx}px、scrollWidth ${sw}px）`); await browser.close(); process.exit(3); }
    const pdfPath = path.resolve(ROOT, OUT + '.pdf');
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    await page.pdf(PRINT_VIEW
      ? { path: pdfPath, format: 'A4', printBackground: true, preferCSSPageSize: true }
      : {
        path: pdfPath, format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<div></div>',
        footerTemplate: `<div style="width:100%;font-size:7pt;color:#666;font-family:'Noto Serif CJK JP',serif;padding:0 14mm;display:flex;justify-content:space-between"><span>NTSJA　${esc(out.rangeJa)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      });
    await browser.close();
    const buf = fs.readFileSync(pdfPath);
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log(`PDF: ${path.relative(ROOT, pdfPath)}  pages=${pages}  size=${(buf.length / 1024).toFixed(0)} KB  (print ${Date.now() - t1} ms)`);
  })().catch((e) => { console.error(e); process.exit(1); });
}
main();
