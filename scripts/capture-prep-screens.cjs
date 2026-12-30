#!/usr/bin/env node
/**
 * capture-prep-screens.cjs — /prep の入口ページに置く実画面の画像を撮り直す（キュー #743・#957・#961）
 *
 * public/ を配信し（tests/browser/lib/pdf-static-server.cjs）、実際の作業台 /prep/jhn/1-1-3（命題と書き出しは /prep/jhn/1-1）を操作して撮る。
 * Supabase への通信は模擬する（tests/browser/lib/prep-export-mock.cjs。実プロジェクトには接続しない）。
 * 画面の描き直し・色の付け直しはしない。記録・見たもの・命題は見本の値で、画面の操作で作る。
 *
 * 出力（public/assets/img/prep/）：
 *   pc-columns.png  PC の列表示（本文・比較・辞書）。1440×900 を 1.5 倍
 *   step-1.png      スマホ：箇所を開く（本文と、訳との比較）
 *   step-2.png      スマホ：語と節を見る（語を選んだところ）
 *   step-3.png      スマホ：命題を自分の言葉で書く
 *   step-4.png      スマホ：見たものから選んで書き出す（新しいタブの書き出しの画面だけ。アウトラインの項目ごとのチェックが見える位置）
 * スマホは 390×844 を 2 倍（780×1688）。
 * 実行：node scripts/capture-prep-screens.cjs  （寸法は prep-page.html の img の width・height と一致）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const { serve } = require(path.join(ROOT, 'tests/browser/lib/pdf-static-server.cjs'));
const { newDb, newPage, newWorks } = require(path.join(ROOT, 'tests/browser/lib/prep-export-mock.cjs'));

const OUT = path.join(ROOT, 'public/assets/img/prep');
const LOGOS = 'n43001001005';   /* ヨハネ1:1 の λόγος */
/* 命題の例の文（#961 の本人指定。文を変えない。だれかの引用とは書かない） */
const PROP = '永遠の神である『ことば』が、人となって私たちの間に住まわれた。';
const OUTLINE = [{ t: '永遠の神である『ことば』', v: ['JHN.1.1'] }];
const WS_ID = 'aaaaaaaaaa', PLACE = '/prep/jhn/1-1-3';
const PLACE_PROP = '/prep/jhn/1-1';   /* 命題と書き出しの画面（3・4）はヨハネ 1:1 */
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
  const urlOf = (place) => `http://127.0.0.1:${srv.address().port}${place}?ws=${WS_ID}`;
  const url = urlOf(PLACE);
  const browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [];
  const db = (place = PLACE) => {
    const d = newDb({ records: RECORDS.slice(), viewed: VIEWED.slice(), works: newWorks([{ id: WS_ID, places: [place], proposition: PROP, outline: OUTLINE, opened: 0 }]) });
    return d;
  };
  const storage = { prep_hint_flow_done_v1: '1', prep_hint_mine_done_v1: '1' };
  const open = async (opts, place = PLACE) => {
    const page = await newPage(browser, db(place), Object.assign({}, opts, { storage: Object.assign({}, storage) }));
    await page.goto(urlOf(place));
    await ready(page);
    return page;
  };
  const shot = async (page, name) => {
    await page.screenshot({ path: path.join(OUT, name) });
    console.log(name);
    errors.push(...page.errors.filter((e) => !/localStorage' property from 'Window': Access is denied/.test(e)));   /* 空のページで模擬の用意が走ったもの。画面のエラーではない */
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
    const page = await open(PHONE, PLACE_PROP);
    await page.click('#cmp-pn .cmp-pn-prop');
    await page.waitForSelector('#cmp-prop:not([hidden]) textarea');
    await page.waitForTimeout(800);
    await shot(page, 'step-3.png');
  }
  /* 4：見たものから選んで書き出す */
  {
    const page = await open(PHONE, PLACE_PROP);
    /* 書き出しは新しいタブで開く（#954）。同じタブで開いても同じ画面になる */
    const href = await page.locator('#cmp-mnav [data-pnav="export"]').getAttribute('href');
    await page.goto('about:blank');
    await page.goto(new URL(href, url).href);
    await page.waitForSelector('#cmp-pex [data-pex-foot]');
    await page.waitForSelector('#cmp-pex [data-pex-ol]');
    await page.waitForTimeout(1200);
    /* 1つ目のアウトラインの中を開き、「中心命題」の見出しを面の上端にそろえる（上のタブを写し込まない。アウトラインごとのチェックが見える） */
    await page.locator('#cmp-pex .cmp-pex-gs summary').first().click();
    await page.waitForTimeout(400);
    await page.evaluate(() => { const s = document.querySelector('#cmp-export'), v = [...document.querySelectorAll('#cmp-pex .cmp-prop-h, #cmp-pex label, #cmp-pex h3')].find((e) => e.textContent.trim() === '中心命題'); s.scrollTop += v.getBoundingClientRect().top - s.getBoundingClientRect().top - 12; });
    await page.waitForTimeout(600);
    await shot(page, 'step-4.png');
  }

  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  await browser.close();
  srv.close();
})();
