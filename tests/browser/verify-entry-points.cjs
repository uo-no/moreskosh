#!/usr/bin/env node
/**
 * verify-entry-points.cjs — ボタンと入口の整備（キュー #754）の検証
 *
 * 確かめること：
 *   1. Greekn（/search）と MakePDF（/pdf・/pdf/pricing）にアプリ切替の3つ組が無く、行き先は名前つきの入口で届く
 *   2. MakePDF への入口の表示名が「冊子にする」（読書メニュー・Greekn の結果・使い方ガイド・各言語の辞書）
 *   3. /pdf に購入の導線が見えない（/pdf/pricing は残る）
 *   4. 公開面の日本語に「全用例」が残らず、/pdf の説明が 97,165／137,741 用例（固有名詞・機能語を除く）と読める
 *
 * 実行：node tests/browser/verify-entry-points.cjs [--shots <dir>]（--shots で 375・390・1280・1366px の画面を書き出す）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, PUB, ROOT } = require('./lib/pdf-static-server.cjs');

const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;
const WIDTHS = [375, 390, 1280, 1366];

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  — ' + JSON.stringify(detail)}`);
}

/* 見えている要素だけ（hidden・display:none・大きさ0 は数えない） */
const visibleLinks = (page) => page.$$eval('a', (as) => as.filter((a) => a.getClientRects().length && getComputedStyle(a).visibility !== 'hidden')
  .map((a) => ({ href: a.getAttribute('href'), text: a.textContent.trim() })));
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, ext, out);
    else if (ext.test(e.name)) out.push(f);
  }
  return out;
}

(async () => {
  /* ── 静的 ── */
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  /* 公開面（画面・スクリプト・辞書・語ページ）。コメント行の「全用例」は数えない */
  const files = [
    ...walk(PUB, /\.(html|js)$/).filter((f) => !/[\\/](assets[\\/](data|vendor)|bible_data)[\\/]/.test(f)),
    ...walk(path.join(ROOT, 'words', 'ja'), /\.html$/),
  ];
  const left = files.filter((f) => fs.readFileSync(f, 'utf8').split('\n')
    .some((l) => l.includes('全用例') && !/^\s*(\/\/|\/\*|\*)/.test(l)));
  check('S1 公開面に「全用例」が残っていない', left.length === 0, left.slice(0, 5).map((f) => path.relative(ROOT, f)));
  for (const [lang, label] of [['en', 'Make a booklet'], ['es', 'Crear un cuadernillo'], ['sv', 'Gör ett häfte']]) {
    const d = JSON.parse(read(`public/assets/i18n/${lang}.json`));
    check(`S2 ${lang}：読書メニューの入口名が結果の「冊子にする」と同じ`, d['nav.pdfDictionary'] === label && d['search.pdf.make'] === label, [d['nav.pdfDictionary'], d['search.pdf.make']]);
  }
  const guide = read('public/app/ui/guide-mode.js');
  check('S3 使い方ガイドの MakePDF への入口が「冊子にする」', /label: '冊子にする', href: '\/pdf'/.test(guide) && !/Make PDF を開く/.test(guide));

  /* ── ブラウザ ── */
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    for (const width of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 812 : 800 }, locale: 'ja-JP' });
      await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort()); // 外部（計測など）には出ない
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`) }); };
      const switcher = '.s-cur-search, .s-btn-pdf, .s-search-badge, .s-pdf-badge, .pdf-badge, .pdf-apps img, .s-back-ico';

      /* Greekn：検索前 */
      await page.goto(`${base}/search`, { waitUntil: 'load' });
      await page.waitForTimeout(500);
      check(`G1 ${width} Greekn 検索前：切替の3つ組が無い`, (await page.$$(switcher)).length === 0);
      const back = await page.$eval('.s-header .s-btn-back', (b) => ({ text: b.textContent.trim(), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }));
      check(`G2 ${width} Greekn 検索前：読むページへの入口が名前で見える`, back.text === '聖書を読む' && back.w > 40 && back.h >= 24, back);
      check(`G3 ${width} Greekn 検索前：横はみ出しなし`, await noOverflow(page));
      await shot('search-lobby');
      /* Greekn：結果 */
      await page.goto(`${base}/search?q=${encodeURIComponent('福音')}`, { waitUntil: 'load' });
      await page.waitForSelector('#pdf-entry:not([hidden])', { timeout: 30000 });
      await page.waitForTimeout(800);
      const entry = await page.$eval('#pdf-entry', (a) => ({ text: a.textContent.trim(), href: a.getAttribute('href'), w: a.getBoundingClientRect().width }));
      check(`G4 ${width} Greekn 結果：「冊子にする」が検索の URL を引き継ぐ`, entry.text === '冊子にする' && entry.w > 0 && /^\/pdf\?url=.*search/.test(entry.href), entry);
      const backs = await page.$$eval('.s-btn-back', (bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()));
      check(`G5 ${width} Greekn 結果：「聖書を読む」が1つ見える・切替の3つ組が無い`, backs.length === 1 && backs[0] === '聖書を読む' && (await page.$$(switcher)).length === 0, backs);
      check(`G6 ${width} Greekn 結果：横はみ出しなし`, await noOverflow(page));
      await shot('search-result');

      const isReader = await page.evaluate((ps) => ps.map((p) => _READER_PATH.test(p)),
        ['/', '/ROM/1', '/1CO/13/4', '/ROM/1/5/WO', '/en', '/en/JHN/3', '/search', '/en/search/x', '/pdf', '/prep/JHN/3-16', '/ja/word/G26/', '/ja/book/JHN/1/', '/ja/blog/']);
      check(`G7 ${width} 読書モードの URL の見分け（語ページ・章ページ・/pdf・ワークスペースは該当しない）`, JSON.stringify(isReader) === JSON.stringify([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0].map(Boolean)), isReader);

      /* MakePDF */
      for (const [id, url] of [['pdf', '/pdf'], ['pricing', '/pdf/pricing']]) {
        const res = await page.goto(base + url, { waitUntil: 'load' });
        await page.waitForTimeout(800);
        const nav = await page.$$eval('.pdf-apps > a', (as) => as.map((a) => [a.textContent.trim(), a.getAttribute('href'), a.getBoundingClientRect().height]));
        check(`P1 ${width} ${url}：右上は名前つきの2つの入口（切替の3つ組は無い）`,
          res.status() === 200 && JSON.stringify(nav.map((n) => n.slice(0, 2))) === JSON.stringify([['聖書を読む', '/'], ['Greekn で検索', '/search']]) && nav.every((n) => n[2] >= 44) && (await page.$$(switcher)).length === 0, nav);
        check(`P2 ${width} ${url}：横はみ出しなし`, await noOverflow(page));
        await shot(id);
        if (id !== 'pdf') continue;
        const buy = (await visibleLinks(page)).filter((a) => /pdf\/pricing/.test(a.href || '') || /購入/.test(a.text));
        const body = await page.evaluate(() => document.body.innerText);
        check(`P3 ${width} /pdf：購入の導線が見えない`, buy.length === 0 && !/ページ分の購入|ページ分を購入|購入はこちら/.test(body), buy);
        check(`P4 ${width} /pdf：説明が対象の用例数を示し「全用例」と言わない`,
          body.includes('137,741用例のうち97,165用例（固有名詞・機能語を除く）') && !body.includes('全用例'));
      }

      /* #800：「聖書を読む」は、読書モードから来たときは元の箇所へ戻り、それ以外から来たときはホーム（/）を開く。
         ホームは前回の箇所を復元して URL を書き換えるので、「/ を取得したか」で見る */
      for (const [from, want] of [['/ROM/3', '/ROM/3'], ['/ja/JHN/3/16', '/JHN/3'], ['/pdf', '/'], ['/about', '/']]) {
        await page.goto(base + from, { waitUntil: 'load' });
        await page.waitForTimeout(800);
        await Promise.all([page.waitForURL(/\/search/), page.evaluate(() => { location.href = '/search?q=G26'; })]);
        await page.waitForLoadState('load');
        const ref = await page.evaluate(() => document.referrer);
        const navs = [];
        const onReq = (q) => { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) navs.push(new URL(q.url()).pathname); };
        page.on('request', onReq);
        await Promise.all([page.waitForURL((u) => !/search/.test(u.pathname)), page.evaluate(() => document.querySelector('.s-btn-back').click())]);
        const got = decodeURI(new URL(page.url()).pathname);
        check(`B ${width} ${from} → Greekn → 「聖書を読む」`, want === '/' ? navs[0] === '/' : got.includes(want) && navs[0] !== '/', { ref, got, navs });
        page.off('request', onReq);
      }

      /* 読書メニュー（PC はサイドバー、スマホは同じ要素が引き出しの中） */
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await page.waitForTimeout(1200);
      const menu = await page.$eval('#nav-pdf', (e) => e.textContent.replace(/\s+/g, ' ').trim());
      check(`R1 ${width} 読書メニュー：「冊子にする ↗」`, menu === '冊子にする ↗', menu);
      await ctx.close();
    }
    check('E 画面のエラーなし', errors.length === 0, errors.slice(0, 3));
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(failed ? `\nVERIFY: FAIL (${failed})` : '\nVERIFY: PASS');
  process.exit(failed ? 1 : 0);
})();
