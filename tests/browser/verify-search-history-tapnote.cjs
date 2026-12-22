#!/usr/bin/env node
/**
 * verify-search-history-tapnote.cjs — 検索ページの小さい直し（キュー #747）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers を再現して配信する（lib/pdf-static-server.cjs）。
 *
 * 受け入れ条件との対応：
 *   H. 検索履歴がある状態で検索ページを開き、履歴を表示（検索窓の下の一覧・左の履歴欄）しても JS エラーが出ず、層ラベルが出る。
 *      履歴の項目を押すと、その語と層で再検索できる
 *   N. 読書ページの入口の一文「語をタップすると、原語と語義が見られます」（≤900px は章の先頭、PC は「使い方」の横）を
 *      押すと、押せる語が短く塗られて応える（デッドクリックにならない）。文言と URL は変わらない
 *
 * 実行：node tests/browser/verify-search-history-tapnote.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

const HISTORY = [
  { query: 'λόγος', layers: { lemma: true, phrase: true, prox: true, morph: true }, ts: 2 },
  { query: '愛', layers: { lemma: true, phrase: false, prox: false, morph: false }, ts: 1 },
];
const NOTE = '語をタップすると、原語と語義が見られます';

async function newPage(browser, vp, mobile) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, locale: 'ja-JP', serviceWorkers: 'block', deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route(/clarity\.ms/, (r) => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return { ctx, page };
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── H 検索履歴の表示 ───── */
  for (const [w, h, mobile] of [[390, 844, true], [1280, 800, false]]) {
    const { ctx, page } = await newPage(browser, { width: w, height: h }, mobile);
    await page.addInitScript((v) => { localStorage.setItem('gnt-search-history', v); }, JSON.stringify(HISTORY));
    await page.goto(base + '/ja/search');
    await page.waitForFunction(() => document.documentElement.classList.contains('s-booted'), null, { timeout: 60000 });
    await page.locator('#unified-search-input').focus();
    await page.waitForTimeout(100);
    const s = await page.evaluate(() => ({
      drop: [...document.querySelectorAll('#suggest-dropdown.open .suggest-history')].map((e) => [e.querySelector('.s-h-query').textContent, (e.querySelector('.s-h-layers') || {}).textContent || '']),
      list: [...document.querySelectorAll('#history-list .history-item')].map((e) => [...e.querySelectorAll('.h-badge')].map((b) => b.textContent).join(' · ')),
    }));
    check(`H ${w}px 検索窓の下の履歴に層ラベル`, s.drop.length === 2 && s.drop[0][1] === '語根 · フレーズ · 近接 · 品詞' && s.drop[1][1] === '語根', JSON.stringify(s.drop));
    check(`H ${w}px 履歴欄の層ラベル`, s.list.length === 2 && s.list[0] === '語根 · フレーズ · 近接 · 品詞' && s.list[1] === '語根', JSON.stringify(s.list));
    check(`H ${w}px 履歴の表示で JS エラーなし`, page.errors.length === 0, page.errors.join(' | '));
    await shot(page, `history-${w}`);
    await page.locator('#suggest-dropdown .suggest-history', { hasText: '愛' }).dispatchEvent('mousedown');
    await page.waitForFunction(() => document.getElementById('result-header').classList.contains('visible'), null, { timeout: 60000 }).catch(() => {});
    const r = await page.evaluate(() => ({ q: document.getElementById('unified-search-input').value, header: document.getElementById('result-header').classList.contains('visible') }));
    check(`H ${w}px 履歴の項目から再検索できる`, r.q === '愛' && r.header && page.errors.length === 0, JSON.stringify(r) + page.errors.join(' | '));
    await ctx.close();
  }

  /* ───── N 入口の一文 ───── */
  for (const [w, h, mobile, sel] of [[375, 812, true, '.first10s-tap-note'], [390, 844, true, '.first10s-tap-note'], [1280, 800, false, '.guide-entry-note'], [1366, 768, false, '.guide-entry-note']]) {
    const { ctx, page } = await newPage(browser, { width: w, height: h }, mobile);
    await page.goto(base + '/ja/JHN/1');
    await page.waitForSelector('.jp-text .ja-seg[onclick]', { timeout: 60000 });
    const note = page.locator(sel).first();
    const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('.jp-text .ja-seg[onclick]')).backgroundColor);
    const url0 = page.url();
    const bg0 = await bg();
    check(`N ${w}px 一文が出ている`, await note.isVisible() && (await note.textContent()) === NOTE);
    if (mobile) await note.tap(); else await note.click();
    await page.waitForTimeout(150);
    const n = await page.evaluate(() => document.querySelectorAll('.ja-seg.tap-note-cue').length);
    const bg1 = await bg();
    check(`N ${w}px 押すと語が塗られる`, n > 0 && bg1 !== bg0, `n=${n} ${bg0} → ${bg1}`);
    await shot(page, `note-cue-${w}`);
    await page.waitForTimeout(1400);
    check(`N ${w}px 合図は消え、URL は変わらず、JS エラーなし`, (await page.evaluate(() => document.querySelectorAll('.tap-note-cue').length)) === 0 && (await bg()) === bg0 && page.url() === url0 && page.errors.length === 0, page.errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
