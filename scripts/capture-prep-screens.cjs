#!/usr/bin/env node
/**
 * capture-prep-screens.cjs — /prep の入口ページに置く実画面の画像を撮り直す（キュー #743・#957）
 *
 * public/ を配信し（tests/browser/lib/pdf-static-server.cjs）、実際の作業台 /prep/jhn/1-1-3 を操作して撮る。
 * Supabase への通信は模擬する（tests/browser/lib/prep-export-mock.cjs。実プロジェクトには接続しない）。
 * 画面の描き直し・色の付け直しはしない。記録・見たもの・命題は見本の値で、画面の操作で作る。
 *
 * 出力（public/assets/img/prep/）：
 *   pc-columns.png  PC の列表示（本文・比較・辞書）。1440×900 を 1.5 倍
 *   step-1.png      スマホ：箇所を開く（本文と、訳との比較）
 *   step-2.png      スマホ：語と節を見る（語を選んだところ）
 *   step-3.png      スマホ：命題を自分の言葉で書く
 *   step-4.png      スマホ：見たものから選んで書き出す
 * スマホは 390×844 を 2 倍（780×1688）。
 * 実行：node scripts/capture-prep-screens.cjs  （寸法は prep-page.html の img の width・height と一致）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const { serve } = require(path.join(ROOT, 'tests/browser/lib/pdf-static-server.cjs'));
const { newDb, newPage } = require(path.join(ROOT, 'tests/browser/lib/prep-export-mock.cjs'));

const OUT = path.join(ROOT, 'public/assets/img/prep');
const LOGOS = 'n43001001005';   /* ヨハネ1:1 の λόγος */
const PROP = '初めからおられた言は神であり、すべてのものはこの言によってできた。';
const RECORDS = [
  { id: 'r1', kind: 'memo', book: 'JHN', chapter: 1, verse: 1, body: '「言」の語は用例でも確かめる', created_at: '2026-12-01T00:00:00Z' },
  { id: 'r2', kind: 'passage', book: 'JHN', chapter: 1, verse: 3, created_at: '2026-12-01T00:00:01Z' },
];
const VIEWED = [
  { kind: 'word', book: 'JHN', chapter: 1, verse: 1, lemma: 'λόγος', strong: 'G3056', pos: 5 },
  { kind: 'word', book: 'JHN', chapter: 1, verse: 1, lemma: 'θεός', strong: 'G2316', pos: 12 },
];
const PHONE = { viewport: { width: 390, height: 844 }, mobile: true };
const PC = { viewport: { width: 1440, height: 900 } };
const PC_SCALE = 1.5;

const ready = async (page) => {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
};

(async () => {
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/prep/jhn/1-1-3`;
  const browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [];
  const db = () => {
    const d = newDb({ records: RECORDS.slice(), viewed: VIEWED.slice() });
    d.drafts.set('JHN.1.1.3', { book: 'JHN', chapter: 1, verse_from: 1, verse_to: 3, proposition: PROP, choice: {} });
    return d;
  };
  const storage = { prep_hint_flow_done_v1: '1', prep_hint_mine_done_v1: '1' };
  const open = async (opts, extra) => {
    const page = await newPage(browser, db(), Object.assign({}, opts, { storage: Object.assign({}, storage, extra) }));
    await page.goto(url);
    await ready(page);
    return page;
  };
  const shot = async (page, name) => {
    await page.screenshot({ path: path.join(OUT, name) });
    console.log(name);
    errors.push(...page.errors);
    await page.context().close();
  };

  /* PC：列表示（本文・比較・辞書）。辞書の列は λόγος を選んだ状態 */
  {
    const d = db();
    const ctx = await browser.newContext({ viewport: PC.viewport, deviceScaleFactor: PC_SCALE });
    await ctx.close();
    const orig = browser.newContext.bind(browser);
    browser.newContext = (o) => orig(Object.assign({}, o, { deviceScaleFactor: PC_SCALE }));
    const page = await newPage(browser, d, { viewport: PC.viewport, storage: Object.assign({ compare_config_v1: JSON.stringify({ cols: ['read', 'cmp', 'dict'], uiv: 901 }) }, storage) });
    browser.newContext = orig;
    await page.goto(url);
    await ready(page);
    await page.evaluate((v) => window.__compare.selectToken(v), LOGOS);
    await page.waitForTimeout(2500);
    await shot(page, 'pc-columns.png');
  }
  /* 1：箇所を開く */
  {
    const page = await open(PHONE);
    await page.locator('#cmp-pn button:text-is("比較")').click();
    await page.waitForTimeout(2000);
    await shot(page, 'step-1.png');
  }
  /* 2：語と節を見る */
  {
    const page = await open(PHONE);
    await page.locator(`.cmp-pane .gk-word:text-is("λόγος")`).first().tap();
    await page.waitForTimeout(2500);
    await shot(page, 'step-2.png');
  }
  /* 3：命題を自分の言葉で書く */
  {
    const page = await open(PHONE);
    await page.click('#cmp-pn .cmp-pn-prop');
    await page.waitForSelector('#cmp-prop:not([hidden]) textarea');
    await page.waitForTimeout(800);
    await shot(page, 'step-3.png');
  }
  /* 4：見たものから選んで書き出す */
  {
    const page = await open(PHONE);
    await page.click('#cmp-mnav [data-pnav="export"]');
    await page.waitForSelector('#cmp-pex [data-pex-foot]');
    await page.waitForTimeout(800);
    /* 選ぶ欄（チェックの並び）が見える位置へ */
    await page.evaluate(() => { const s = document.querySelector('#cmp-export'), v = document.querySelector('#cmp-pex .cmp-pex-v'); s.scrollTop += v.getBoundingClientRect().top - 150; });
    await page.waitForTimeout(600);
    await shot(page, 'step-4.png');
  }

  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  await browser.close();
  srv.close();
})();
