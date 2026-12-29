#!/usr/bin/env node
/**
 * verify-prep-dict-na28.cjs — FishGate の辞書タブの「本文の違い」と、新しいタブで開く2つの入口（キュー #923）
 *
 *   N1. 390・1440：NA28 と違う節では、語の並びの下に違いの読みと「違いのある語」が出る。違いの無い節・追加だけの節に、開く語は出ない
 *   N2. 違いの語を押すと、語の並びと同じ形（語義と2つの入口だけ）で開く。もう一度で閉じ、別の語で切り替わる。開くのは押した側だけ
 *   N3. 2つの入口は、新しいタブのリンク（↗つき。#930：PC は ↗ だけが新しいタブで、本体は4つ目の面＝verify-prep-entry-four.cjs）。元のタブは開いたまま。新しいタブで用例の結果・語の詳細が出る
 *   N4. 開ける語の決め方（na28TextWords）：本文にちょうど1か所ある読みだけ。決められないときは空
 *
 * 実行：node tests/browser/verify-prep-dict-na28.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openTab, pcTab } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const DNA = '.cmp-dna';
const WD = '.cmp-pane[data-unit="word"]';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(500);
  };
  async function dict(page, mobile, url) {
    await page.goto(base + url);
    await settle(page);
    if (mobile) await openTab(page, 'dict'); else await pcTab(page, 'dict');
    await page.waitForSelector('.cmp-cards .cmp-card');
    await settle(page);
  }
  const openCards = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-card.is-open')].map((c) => ({ diff: !!c.closest('.cmp-dna'), gk: c.querySelector('.cmp-card-gk').textContent, sense: !!c.querySelector('.cmp-sense, .cmp-fb'), acts: [...c.querySelectorAll('.cmp-card-a > *')].map((a) => a.textContent.trim()), tags: [...c.querySelectorAll('.cmp-card-a a[target="_blank"]')].map((a) => `${a.tagName} ${a.target} ${a.getAttribute('href')}`), more: c.querySelectorAll('.cmp-use-s, .cmp-gc').length })));

  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const mobile = w <= 760, at = `${w}px`;
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 }, mobile ? { isMobile: true, hasTouch: true } : {}));
    const page = await ctx.newPage();
    const errors = [];
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));

    await dict(page, mobile, '/prep/MAT/25/1');
    check(`N1 ${at}：違いの無い節には何も出さない`, await page.locator(DNA).count() === 0);
    await dict(page, mobile, '/prep/MAT/3/16');
    check(`N1 ${at}：追加だけの節は読みだけ（開く語は出さない）`, await page.locator(DNA + ' .cmp-na28-i').count() > 0 && await page.locator(DNA + ' .cmp-card').count() === 0);

    await dict(page, mobile, '/prep/MAT/20/30');
    const d = await page.evaluate(() => {
      const s = document.querySelector('.cmp-dna'), list = document.querySelector('.cmp-cards');
      return { below: !!(list.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING), head: s.querySelector('.cmp-vd-h').textContent, reads: s.querySelector('.cmp-na28-r').textContent, words: [...s.querySelectorAll('.cmp-card-gk')].map((x) => x.textContent), over: document.documentElement.scrollWidth > innerWidth };
    });
    check(`N1 ${at}：語の並びの下に、読みと違いのある語`, d.below && /本文の違い/.test(d.head) && /SBLGNT.*NA28/.test(d.reads) && d.words.length >= 2 && !d.over, d);
    const first = page.locator(DNA + ' .cmp-card-h').nth(0), second = page.locator(DNA + ' .cmp-card-h').nth(1);
    await first.click(); await page.waitForTimeout(300);
    let o = await openCards(page);
    check(`N2 ${at}：違いの語を押すと、その側だけが開く。語義と2つの入口だけ`, o.length === 1 && o[0].diff && o[0].sense && o[0].acts.join('|') === '用例を調べる↗|もう少し見る↗' && !o[0].more, o);
    check(`N3 ${at}：2つの入口に新しいタブのリンク（PC は右端の ↗。#930）があり、入口は1つずつ`, o[0].tags.length === 2 && o[0].tags.every((t) => /^A _blank \/prep\/MAT\/20\/30#t=30\.\d+&open=(use|word)$/.test(t)) && await page.locator('[data-lk="run-token"]:visible').count() === 1 && await page.locator('[data-word="open"]:visible').count() === 1, o[0].tags);
    if (SHOTS) { await page.locator(DNA + ' .cmp-card.is-open .cmp-card-a').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, `n2-${w}.png`) }); }
    await second.click(); await page.waitForTimeout(300);
    const o2 = await openCards(page);
    check(`N2 ${at}：別の語を押すと切り替わる`, o2.length === 1 && o2[0].diff && o2[0].gk !== o[0].gk, o2);
    await second.click(); await page.waitForTimeout(300);
    check(`N2 ${at}：もう一度押すと閉じる`, (await openCards(page)).length === 0);
    await first.click(); await page.waitForTimeout(300);
    await page.locator('.cmp-cards').first().locator('.cmp-card', { hasText: o[0].gk }).first().locator('.cmp-card-h').click(); await page.waitForTimeout(300);
    const o3 = await openCards(page);
    check(`N2 ${at}：同じ語を語の並びで押すと、並びの側が開く`, o3.length === 1 && !o3[0].diff && o3[0].gk === o[0].gk, o3);
    await first.click(); await page.waitForTimeout(300);

    for (const kind of ['use', 'word']) {
      const url = page.url();
      const [tab] = await Promise.all([ctx.waitForEvent('page'), page.click(`.cmp-card.is-open a[target="_blank"][href$="open=${kind}"]`)]);
      await tab.setViewportSize({ width: w, height: h });
      /* #927：開いた先は中身だけのページ（本文の面は無い）。形は verify-prep-solo.cjs で確かめる */
      await tab.waitForSelector(kind === 'use' ? '#cmp-lookup .cmp-lk-say' : WD + ' .cmp-use', { timeout: 60000 });
      await tab.waitForTimeout(500);
      const z = await tab.evaluate(([k, WD]) => ({ path: location.pathname, sel: window.__compare.state.selVid, text: (document.querySelector(k === 'use' ? '#cmp-lookup .cmp-lk-say' : WD + ' .cmp-word-t') || {}).textContent }), [kind, WD]);
      check(`N3 ${at}：新しいタブで${kind === 'use' ? '用例の結果' : '語の詳細'}が出る`, z.path === '/prep/MAT/20/30' && !!z.sel && !!z.text, z);
      check(`N3 ${at}：元のタブはそのまま（${kind}）`, page.url() === url && (await openCards(page)).length === 1 && await page.locator(WD).count() === 0 && !(await page.locator('#cmp-lookup').isVisible()));
      if (SHOTS) await tab.screenshot({ path: path.join(SHOTS, `n3-${kind}-${w}.png`) });
      await tab.close();
    }
    check(`${at}：スクリプトの失敗なし`, !errors.length, errors);
    await ctx.close();
  }

  /* ───── N4：開ける語の決め方 ───── */
  {
    global.window = global;
    await import(require('url').pathToFileURL(path.join(__dirname, '../../public/app/compare/compare-data.js')).href);
    const words = (sbl, na28, text) => global.CompareData.na28TextWords({ sbl, na28 }, text.split(' ').map((t) => ({ text: t }))).map((t) => t.text).join(' ');
    check('N4 違う語だけを返す', words('πολλοὺς ὄχλους', 'ὄχλον', 'ἰδὼν πολλοὺς ὄχλους περὶ') === 'πολλοὺς ὄχλους');
    check('N4 読みが本文に2か所あるときは空（推測しない）', words('καὶ', '', 'καὶ ὁ καὶ') === '');
    check('N4 追加だけ・本文に無い読みは空', words('πνεῦμα', 'τὸ πνεῦμα', 'τὸ πνεῦμα') === '' && words('ἄλλο', 'x', 'καὶ') === '');
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/assets/data/na28-judgments.json')));
    check('N4 データの形（読みと節）がある', data.items.every((x) => typeof x.sbl === 'string' && typeof x.na28 === 'string' && x.loc));
  }

  await browser.close(); srv.close();
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
