#!/usr/bin/env node
/**
 * verify-greekn-boot.cjs — Greekn（検索画面）の初期描画（キュー #717）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信する（lib/pdf-static-server.cjs）。
 *
 * 受け入れ条件との対応：
 *   B1. 静的：search-tool.html に本体の大きなインラインスクリプトが無い（本体は /app/search/search-tool.js。読み込みの順番は従来どおり
 *       共通部品の後）。起動用の小さなスクリプト（#s-boot）は本体より前。fonts.css は最初の描画を止めない読み込み
 *   B2. 遅い回線の模擬（1.6Mbps・遅延150ms・CPU 4倍遅、390×844）で、最初の描画の時点で骨格（上部の Greekn・検索窓）と「検索中…」が見えている。
 *       FishGate から来た場合（/ja/search/<語>?fg=…&fgw=…）と、Greekn へ直接来た場合（/ja/search）の両方。最初の描画までの時間も出す（情報）
 *   B3. 通常の回線：起動が終わると s-booted が付き、「検索中…」の起動表示は外れ、従来の画面に置き換わる
 *       （語の検索 → 結果の見出し・件数、直接来たときは入口〈ロビー〉。FishGate から来たときは戻る帯）。fonts.css も適用される
 *   B4. 読み込みに失敗したとき（本体スクリプトが 503／本体が途中で止まる／本体が頼る共通部品 book-master.js が 503）は、白画面・「検索中…」のまま止めず、
 *       失敗の表示（文＋「再読み込み」）に替わる。「再読み込み」で読み直せる。本体が起動できる欠け（i18n.js だけが 503）は失敗にしない
 *   あわせて：ページのエラー・CSP の拒否なし（失敗の模擬を除く）
 *
 * FishGate との往復（ワークスペースで開く／＋ 記録する／読書モードで開く、戻る帯）は verify-prep-greekn.cjs が見る。
 *
 * 実行：node tests/browser/verify-greekn-boot.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

const Q_FG = '/ja/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/jhn/1-1-5') + '&fgw=1.6';
const Q_DIRECT = '/ja/search';

/* 最初の描画（first-contentful-paint）の直後に、見えているものを控える（PerformanceObserver はその描画の後に呼ばれる） */
const FCP_PROBE = () => {
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      if (e.name !== 'first-contentful-paint') continue;
      const vis = (sel) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
      window.__fcp = {
        t: Math.round(e.startTime),
        title: vis('.s-search-title') ? document.querySelector('.s-search-title').textContent.trim() : '',
        input: vis('#unified-search-input'),
        loading: vis('#s-boot-ind') ? document.querySelector('#s-boot-ind .loading-label').textContent : '',
        empty: vis('#state-empty'),
        booted: document.documentElement.classList.contains('s-booted'),
      };
    }
  }).observe({ type: 'paint', buffered: true });
};

async function newPage(browser, vp) {
  const ctx = await browser.newContext({ viewport: vp || { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/.test(t)) page.csp.push(t); });
  /* 外部の計測（clarity）は止める。HTTP キャッシュを切らないよう route ではなく CDP で止める */
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['*clarity.ms*', '*supabase.co*'] });
  return { ctx, page, cdp };
}
const state = (page) => page.evaluate(() => {
  const vis = (sel) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  return {
    booted: document.documentElement.classList.contains('s-booted'),
    failed: document.documentElement.classList.contains('s-boot-failed'),
    boot: vis('#s-boot-ind'),
    loading: vis('#state-loading') ? document.getElementById('loading-label').textContent : '',
    fail: vis('#s-boot-fail') ? document.getElementById('s-boot-fail').innerText.replace(/\s+/g, ' ').trim() : '',
    empty: vis('#state-empty'),
    header: document.getElementById('result-header').classList.contains('visible'),
    count: (document.getElementById('result-count') || {}).textContent || '',
    query: (document.getElementById('unified-search-input') || {}).value || '',
    back: !!document.querySelector('.fg-back, .fgl-back, [data-fg-back]') || /戻る/.test((document.querySelector('[class*="fg"][class*="back"]') || {}).textContent || ''),
    fonts: [...document.querySelectorAll('link[href$="fonts/fonts.css"]')].map((l) => l.media).join(','),
  };
});

(async () => {
  /* ───── B1 静的 ───── */
  {
    const html = fs.readFileSync(path.join(PUB, 'search-tool.html'), 'utf8');
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1].length);
    const srcs = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    check('B1 HTML に大きなインラインスクリプトが無い（各 4KB 未満）', inline.every((n) => n < 4096), `inline=${inline.join(',')} html=${html.length}`);
    check('B1 本体は /app/search/search-tool.js（最後に読み込む）', srcs[srcs.length - 1] === '/app/search/search-tool.js', srcs.join(' '));
    check('B1 起動用の #s-boot は本体・共通部品より前', html.indexOf('<script id="s-boot">') > 0 && html.indexOf('<script id="s-boot">') < html.indexOf('../assets/js/i18n.js'));
    check('B1 fonts.css は最初の描画を止めない読み込み（noscript の通常の読み込みつき）', /<link rel="stylesheet" href="\.\.\/assets\/fonts\/fonts\.css" media="print" onload="this\.media='all'">/.test(html) && /<noscript><link rel="stylesheet" href="\.\.\/assets\/fonts\/fonts\.css"><\/noscript>/.test(html));
    const js = fs.readFileSync(path.join(PUB, 'app/search/search-tool.js'), 'utf8');
    check('B1 本体の最後で起動の完了を知らせる（DOMContentLoaded の後）', /document\.addEventListener\('DOMContentLoaded', \(\) => \{ if \(window\.__sBoot\) window\.__sBoot\.done\(\); \}\);\s*$/.test(js));
  }

  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── B2 遅い回線の模擬：最初の描画で骨格＋「検索中…」 ───── */
  for (const [label, url] of [['FishGate から', Q_FG], ['直接', Q_DIRECT]]) {
    const { ctx, page, cdp } = await newPage(browser);
    await page.addInitScript(FCP_PROBE);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.goto(base + url, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__fcp, null, { timeout: 60000, polling: 50 }).catch(() => {});
    const f = await page.evaluate(() => window.__fcp || null);
    check(`B2 遅い回線（${label}）：最初の描画で骨格（Greekn・検索窓）と「検索中…」`, f && f.title === 'Greekn' && f.input && f.loading === '検索中…' && !f.empty && !f.booted, JSON.stringify(f));
    console.log(`INFO  B2 遅い回線（${label}）：最初の描画まで ${f ? f.t : '?'}ms（非圧縮の配信・キャッシュなし）`);
    if (label === '直接') await shot(page, 'slow-first-paint');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await ctx.close();
  }

  /* ───── B3 通常の回線：起動後は従来の画面 ───── */
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(base + Q_FG);
    await page.waitForFunction(() => document.getElementById('result-header').classList.contains('visible'), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(300);
    const s = await state(page);
    check('B3 FishGate から：起動後に s-booted、「検索中…」の起動表示は外れる', s.booted && !s.failed && !s.boot && !s.loading, JSON.stringify(s));
    check('B3 FishGate から：語の検索の結果（見出し・件数）と検索窓の語', s.header && /\d/.test(s.count) && s.query === 'λόγος', `${s.count} q=${s.query}`);
    const band = await page.evaluate(() => document.body.innerText.includes('FishGateから検索中'));
    check('B3 FishGate から：戻る帯（従来どおり）', band);
    check('B3 fonts.css は読み込み後に適用（media=all）', s.fonts === 'all', s.fonts);
    await shot(page, 'normal-fg-result');
    check('B3 ページのエラー・CSP の拒否なし（FishGate から）', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(base + Q_DIRECT);
    await page.waitForFunction(() => document.documentElement.classList.contains('s-booted'), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(800);
    const s = await state(page);
    check('B3 直接：起動後は入口（従来の空の状態・検索窓）、「検索中…」の起動表示は外れる', s.booted && s.empty && !s.boot && !s.loading && !s.fail, JSON.stringify(s));
    /* 入口から検索を実行できる（従来どおり） */
    await page.fill('#unified-search-input', 'ἀγάπη');
    await page.press('#unified-search-input', 'Enter');
    await page.waitForFunction(() => document.getElementById('result-header').classList.contains('visible'), null, { timeout: 60000 }).catch(() => {});
    const s2 = await state(page);
    check('B3 直接：入口から語を検索できる（結果の見出し・件数）', s2.header && /\d/.test(s2.count), s2.count);
    check('B3 ページのエラー・CSP の拒否なし（直接）', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── B4 読み込みの失敗 ───── */
  const failCase = async (label, setup) => {
    const { ctx, page } = await newPage(browser);
    await setup(page);
    await page.goto(base + Q_FG).catch(() => {});
    await page.waitForFunction(() => document.documentElement.classList.contains('s-boot-failed') || document.documentElement.classList.contains('s-booted'), null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(300);
    const s = await state(page);
    check(`B4 ${label}：失敗の表示（文＋「再読み込み」）に替わり、「検索中…」のまま止まらない`, s.failed && !s.booted && !s.boot && !s.loading && /検索画面を読み込めませんでした/.test(s.fail) && /再読み込み/.test(s.fail), JSON.stringify(s));
    await ctx.close();
    return page;
  };
  await failCase('本体スクリプトが 503', (page) => page.route('**/app/search/search-tool.js', (r) => r.fulfill({ status: 503, body: '' })));
  await failCase('本体が途中で止まる（例外）', (page) => page.route('**/app/search/search-tool.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("boot-test");' })));
  await failCase('共通部品 book-master.js が 503（本体が起動できない）', (page) => page.route('**/assets/js/book-master.js', (r) => r.fulfill({ status: 503, body: '' })));
  {
    /* 本体が起動できる欠け（i18n.js が無くても日本語の既定文言で動く）は失敗にしない */
    const { ctx, page } = await newPage(browser);
    await page.route('**/assets/js/i18n.js', (r) => r.fulfill({ status: 503, body: '' }));
    await page.goto(base + Q_FG).catch(() => {});
    await page.waitForFunction(() => document.getElementById('result-header').classList.contains('visible'), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(300);
    const s = await state(page);
    check('B4 i18n.js だけが 503（本体は起動できる）：失敗の表示は出さず、検索は従来どおり', s.booted && !s.failed && !s.fail && s.header, JSON.stringify({ booted: s.booted, failed: s.failed, header: s.header }));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser);
    await page.route('**/app/search/search-tool.js', (r) => r.fulfill({ status: 503, body: '' }));
    await page.goto(base + Q_FG).catch(() => {});
    await page.waitForFunction(() => document.documentElement.classList.contains('s-boot-failed'), null, { timeout: 30000 }).catch(() => {});
    await shot(page, 'boot-failed');
    /* 「再読み込み」で読み直す（読み込めるようになっていれば従来の画面） */
    await page.unroute('**/app/search/search-tool.js');
    await Promise.all([page.waitForNavigation({ timeout: 30000 }).catch(() => {}), page.click('#s-boot-fail-b')]);
    await page.waitForFunction(() => document.documentElement.classList.contains('s-booted'), null, { timeout: 60000 }).catch(() => {});
    const s = await state(page);
    check('B4 「再読み込み」で読み直すと従来の画面に戻る', s.booted && !s.failed, JSON.stringify({ booted: s.booted, failed: s.failed }));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
