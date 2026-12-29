#!/usr/bin/env node
/**
 * verify-prep-chapter.cjs — FishGate「章全体 ↗」（キュー #945）のブラウザ検証
 *
 *   C1. 既定（なし）では出ない
 *   C2. /account の「FishGate の設定」で選ぶと、PC は箇所名の横に1つだけ出る。旧約・新約で章全体の URL が新しいタブで開き、箇所・選んでいる節・URL は変わらない
 *   C3. 本棚も選んでいるときは、PC の「本棚で開く」はアカウントのメニューの中（外へ開くボタンが2つ並ばない）。「なし」に戻すと上部バーに戻る
 *   C4. スマホは下の帯の箇所名の横に1つ。帯は画面内に収まり、タブは 44px を保つ
 *   C5. PC の各幅でヘッダーがはみ出さない
 * 外部（bible.com・prs.app）へは接続しない（要求を止めて URL だけを見る）。
 * 実行：node tests/browser/verify-prep-chapter.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const BTN = '.cmp-chapter:not([hidden])';
const B = 'https://www.bible.com/ja/bible/1819/', P = 'https://prs.app/ja/bible/';
const CASES = [
  ['/prep/jhn/3-16', B + 'JHN.3', P + 'jhn.3.jdb'],
  ['/prep/gen/1-1-4', B + 'GEN.1', P + 'gen.1.jdb'],
  ['/prep/jol/3-1', B + 'JOL.4', P + 'jol.3.jdb'],
];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  const newCtx = async (vp) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.route(/^https:\/\/(www\.bible\.com|prs\.app)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>x</title>' }));
    await ctx.addInitScript(() => { try { localStorage.setItem('prep_hint_flow_done_v1', '1'); } catch (_) { /* 外部のタブ */ } });
    return ctx;
  };
  const watch = (page) => { page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message)); return page; };
  const ws = async (page, p) => {
    await page.goto(base + p);
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(300);
  };
  const pick = async (page, sel, v) => {
    await page.goto(base + '/account?return=%2Fprep%2Fhome#fishgate');
    await page.waitForSelector(sel, { state: 'visible', timeout: 20000 });
    const before = await page.inputValue(sel);
    if (v) await page.selectOption(sel, v);
    return before;
  };
  const press = async (ctx, page) => {
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), page.click(BTN)]);
    await pop.waitForURL(/^https:/, { timeout: 10000 });
    const u = pop.url();
    const opener = await pop.evaluate(() => [!!window.opener, document.referrer]);
    await pop.close();
    return { u, opener };
  };
  const state = (page) => page.evaluate(() => JSON.stringify({ ref: window.__compare.state.ref, span: window.__compare.state.span, verse: window.__compare.state.selVerse, url: location.href }));

  try {
    const ctx = await newCtx(PC);
    const page = watch(await ctx.newPage());
    await ws(page, '/prep/jhn/3-16');
    check('C1 既定では出ない', (await page.locator(BTN).count()) === 0);
    check('C2 設定の既定は「なし」', (await pick(page, '#acct-chapter')) === 'none');
    for (const [site, col] of [['shinkyodo', 1], ['kai17', 2]]) {
      await pick(page, '#acct-chapter', site);
      for (const c of CASES) {
        await ws(page, c[0]);
        const n = await page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => !!e.closest('.cmp-bar-place')), BTN);
        check(`C2 ${site} ${c[0]}：箇所名の横に1つだけ`, n.length === 1 && n[0], JSON.stringify(n));
        const before = await state(page);
        const { u, opener } = await press(ctx, page);
        check(`C2 ${site} ${c[0]} → ${c[col]}`, u === c[col], u);
        check(`C2 ${site} ${c[0]}：箇所・節・URL は変わらず、相手に戻り先を渡さない`, (await state(page)) === before && !opener[0] && !opener[1], JSON.stringify(opener));
        if (c === CASES[0]) await shot(page, `pc-${site}`);
      }
    }
    await ws(page, '/prep/jhn/3-16');
    await pickPlace(page, { ch: 5 });
    await page.waitForFunction(() => window.__compare.state.ref.ch === 5 && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    check('C2 画面の中で箇所を移ると、移った先の章になる', (await page.getAttribute(BTN, 'href')) === P + 'jhn.5.jdb');

    /* C3 */
    await pick(page, '#acct-shelf', 'logos');
    await ws(page, '/prep/jhn/3-16');
    check('C3 上部バーに「Logosで開く」は並ばない', (await page.locator('.cmp-bar-tools [data-act="shelf"]:visible').count()) === 0);
    await page.click('.cmp-bar-tools [data-act="settings"]');
    check('C3 アカウントのメニューに「Logosで開く」がある', await page.isVisible('#cmp-settings [data-act="shelf"]') && (await page.textContent('#cmp-settings [data-act="shelf"]')).trim() === 'Logosで開く');
    await shot(page, 'pc-menu');
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), page.click('#cmp-settings [data-act="shelf"]')]);
    await pop.close();
    check('C3 押すとメニューが閉じる', !(await page.isVisible('#cmp-settings')));
    /* C5 */
    for (const w of [1400, 1280, 1024, 900, 768, 761]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(150);
      const r = await page.evaluate((s) => {
        const b = document.querySelector(s).getBoundingClientRect(), bar = document.getElementById('cmp-bar');
        const hit = [...document.querySelectorAll('.cmp-bar-tools > *, .cmp-bar-place > button, .cmp-bar-prop, .cmp-side .cmp-brand')].some((e) => { const x = e.getBoundingClientRect(); return x.width && x.left < b.right - 1 && b.left < x.right - 1 && x.top < b.bottom - 1 && b.top < x.bottom - 1; });
        return { inside: b.left >= 0 && b.right <= innerWidth, over: bar.scrollWidth > bar.clientWidth, hit, h: Math.round(bar.getBoundingClientRect().height) };
      }, BTN);
      check(`C5 幅 ${w}：画面内・重なりなし`, r.inside && !r.over && !r.hit && r.h <= 100, JSON.stringify(r));
      if (w === 761 || w === 1024) await shot(page, `pc-${w}`);
    }
    await page.setViewportSize(PC);
    await pick(page, '#acct-chapter', 'none');
    await ws(page, '/prep/jhn/3-16');
    check('C3 「なし」に戻すと章全体は消え、「Logosで開く」は上部バーに戻る', (await page.locator(BTN).count()) === 0 && (await page.locator('.cmp-bar-tools [data-act="shelf"]').count()) === 1);
    check('PC：ページのエラーなし', page.errs.length === 0, page.errs.join(' / '));
    await ctx.close();

    /* C4 */
    for (const w of [390, 320]) {
      const m = await newCtx({ width: w, height: w === 320 ? 640 : 844 });
      const mp = watch(await m.newPage());
      await ws(mp, '/prep/jhn/3-16');
      check(`C4 幅 ${w}：なしでは出ない`, (await mp.locator(BTN).count()) === 0);
      await pick(mp, '#acct-chapter', 'shinkyodo');
      if (SHOTS && w === 390) { await mp.locator('#fishgate').scrollIntoViewIfNeeded(); await shot(mp, 'account-sp'); }
      for (const c of CASES) {
        await ws(mp, c[0]);
        const n = await mp.evaluate((s) => [...document.querySelectorAll(s)].map((e) => !!e.closest('.cmp-pn-band')), BTN);
        check(`C4 幅 ${w} ${c[0]}：下の帯に1つだけ`, n.length === 1 && n[0], JSON.stringify(n));
        const r = await mp.evaluate((s) => {
          const band = document.querySelector('.cmp-pn-band');
          const kids = [...band.children].filter((e) => e.getBoundingClientRect().width);
          const b = document.querySelector(s).getBoundingClientRect();
          return { over: band.scrollWidth > band.clientWidth + 1, right: Math.max(...kids.map((e) => e.getBoundingClientRect().right)), w: innerWidth, b: [b.width, b.height], tabs: [...band.querySelectorAll('.cmp-pn-b')].map((e) => e.getBoundingClientRect().width), place: band.querySelector('.cmp-place-b').textContent, cut: (() => { const e = band.querySelector('.cmp-place-r'), p = e.closest('.cmp-place-b').getBoundingClientRect(), x = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || x.right > p.right + 1 || x.width < 10; })() };
        }, BTN);
        check(`C4 幅 ${w} ${c[0]}：帯に収まり、押せる大きさ、節の番号が切れない`, !r.over && r.right <= r.w && r.b[0] >= 44 && r.b[1] >= 44 && r.tabs.every((x) => x >= 44) && !r.cut, JSON.stringify(r));
        if (c === CASES[0]) await shot(mp, `sp-${w}`);
        const before = await state(mp);
        const { u } = await press(m, mp);
        check(`C4 幅 ${w} ${c[0]} → ${c[1]}`, u === c[1], u);
        check(`C4 幅 ${w} ${c[0]}：箇所・節・URL は変わらない`, (await state(mp)) === before);
      }
      await mp.click('.cmp-pn-b[data-pn="cmp"]');
      await mp.waitForTimeout(400);
      check(`C4 幅 ${w}：パネルを開いている間は、箇所名と一緒に隠れる`, !(await mp.isVisible('.cmp-pn-ch')));
      check(`スマホ ${w}：ページのエラーなし`, mp.errs.length === 0, mp.errs.join(' / '));
      await m.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
