#!/usr/bin/env node
/**
 * verify-prep-na28-inline.cjs — FishGate の本文の違いを SBLGNT の節の下に常時出す（キュー #969）のブラウザ検証
 *
 *   A. PC：違いのある節の下に、違いの部分だけ（MRK 1:41）。意味に影響する違いは一言をデータのまま。比較の「本文の違い」のカードは無い
 *   B. 同じ節の複数の違いは積む（MAT 3:16）。ルカ10章（違いのある節が10）は横にはみ出さない
 *   C. 「*」を押すと、その節の下の注記へ寄る。訳を読んでいるときは比較の SBLGNT の下の注記へ
 *   D. スマホ：本文（段落）には差し込まない。「*」から比較のその節の注記へ。比較に SBLGNT が無いときは知らせる
 *   E. 旧約の画面には出ない
 */
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const J = require(path.join('..', '..', 'public', 'assets', 'data', 'na28-judgments.json'));

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(sameTabEntries(await chromium.launch()));
  const errors = [];
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(500);
  };
  async function open(url, { mobile, conf } = {}) {
    const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } });
    if (conf) await ctx.addInitScript((c) => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); localStorage.setItem('compare_config_v1', c); } }, JSON.stringify(conf));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const notes = (page, sel) => page.$$eval(sel, (xs) => xs.map((b) => ({ v: b.dataset.v, items: [...b.querySelectorAll('.cmp-nan-r')].map((r) => r.textContent), notes: [...b.querySelectorAll('.cmp-nan-n')].map((r) => r.textContent), target: b.classList.contains('is-target'), seen: (() => { const sc = b.closest('.cmp-page') || b.closest('.cmp-body'), x = sc.getBoundingClientRect(), y = b.getBoundingClientRect(); return y.top >= x.top - 1 && y.top < x.bottom - 10; })() })));
  const MID = '.cmp-pane[data-idx="0"] .cmp-run-gk + .cmp-nan';
  const CMP = '.cmp-gk + .cmp-nan';

  {
    const { ctx, page } = await open('/prep/MRK/1/38-45');
    const e = J.items.find((i) => i.ref === 'MRK 1:41');
    const mid = await notes(page, MID), v41 = mid.find((x) => x.v === '41');
    check('A MRK 1:41：節の下に NA28 の違いの語と、データのままの一言', v41 && v41.items.join() === `NA28：${e.na28}` && v41.notes.join() === e.note, v41);
    check('A 比較の行にも同じ注記。「本文の違い」のカードは無い', (await notes(page, CMP)).some((x) => x.v === '41') && (await page.locator('.cmp-pane[data-unit="text"] .cmp-na28, .cmp-vd-box').count()) === 0);
    check('A 違いの無い節（42）には何も出さない', !mid.some((x) => x.v === '42'), mid.map((x) => x.v));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/MAT/3');
    const n = J.items.filter((i) => i.ref === 'MAT 3:16').length, v = (await notes(page, MID)).find((x) => x.v === '16');
    check(`B MAT 3:16：${n}件を節の下に積む`, n > 1 && v && v.items.length === n, v);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/LUK/10');
    const mid = await notes(page, MID);
    const over = await page.evaluate(() => [...document.querySelectorAll('.cmp-nan')].filter((e) => e.scrollWidth > e.clientWidth + 1).length + Math.max(0, document.documentElement.scrollWidth - innerWidth));
    check('B ルカ10章：違いのある10節すべての下に注記。はみ出さない', mid.length === 10 && over === 0, { n: mid.length, over });
    await page.click('.cmp-pane[data-idx="0"] .cmp-vd[data-v="42"]');
    await page.waitForTimeout(400);
    const t = (await notes(page, MID)).find((x) => x.v === '42');
    check('C 「*」を押すと、その節の下の注記へ寄って色が付く', t && t.target && t.seen, t);
    const help = (p) => p.$$eval('.cmp-nan-help', (a) => a.filter((e) => e.getClientRects().length).map((e) => ({ v: (e.closest('.cmp-nan') || { dataset: {} }).dataset.v, t: e.textContent })));
    const h = (await help(page)).filter((x) => x.v === '42');
    check('#987 寄せた注記の中に、SBLGNT・NA28・「＊」の説明', h.length >= 1 && h[0].t.includes('ギリシャ語本文の校訂版です') && h[0].t.includes('表示中の本文はSBLGNT'), h);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/MRK/1/38-45', { conf: { panes: ['read', 'insp'], read: 'tr:JA1955' } });
    check('C 訳を読んでいるときは、本文の下には出さない（「*」は残る）', (await page.locator('.cmp-pane[data-idx="0"] .cmp-nan').count()) === 0 && (await page.locator('.cmp-pane[data-idx="0"] .cmp-vd[data-v="41"]').count()) === 1);
    await page.click('.cmp-pane[data-idx="0"] .cmp-vd[data-v="41"]');
    await page.waitForTimeout(800); await settle(page);
    const t = (await notes(page, CMP)).find((x) => x.v === '41');
    check('C 訳を読んでいるときの「*」は、比較の SBLGNT の下の注記へ', t && t.target && t.seen, t);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/MRK/1/38-45', { mobile: true });
    check('D スマホの本文：段落には差し込まず「*」だけ', (await page.locator('#cmp-main > .cmp-pane .cmp-nan').count()) === 0 && (await page.locator('.cmp-vd[data-v="41"]').count()) === 1);
    await page.click('.cmp-vd[data-v="41"]');
    await page.waitForTimeout(1200); await settle(page);
    const t = (await notes(page, CMP)).find((x) => x.v === '41');
    check('D 「*」→ 比較の 1:41 の頁の SBLGNT の下の注記', t && t.target && t.seen, t);
    check('#987 スマホ：その注記の中に説明', (await page.locator('.cmp-gk + .cmp-nan[data-v="41"] .cmp-nan-help').count()) === 1);
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/MRK/1/38-45', { mobile: true, conf: { mats: ['tr:JA1955'], matsKeep: true } });
    await page.click('.cmp-vd[data-v="41"]');
    await page.waitForTimeout(800);
    check('D 比較に SBLGNT が無いときは、注記の出る場所を知らせる', /SBLGNT の節の下/.test(await page.evaluate(() => document.body.innerText)));
    await ctx.close();
  }
  for (const mobile of [false, true]) {
    const { ctx, page } = await open('/prep/DEU/2/24-37', { mobile });
    check(`E 旧約（${mobile ? 'スマホ' : 'PC'}）：注記も「*」も出ない`, (await page.locator('.cmp-nan, .cmp-vd').count()) === 0);
    await ctx.close();
  }
  check('エラーなし', !errors.length, errors.join(' | '));

  await browser.close();
  srv.close();
  const ng = results.filter((x) => !x).length;
  console.log(ng ? `FAIL ${ng}/${results.length}` : `ALL PASS ${results.length}`);
  process.exit(ng ? 1 : 0);
})();
