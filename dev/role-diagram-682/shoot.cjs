#!/usr/bin/env node
/* #682：FishGate「語の役割で読む」独立レイヤーの確認（スクリーンショット＋挙動）。node dev/role-diagram-682/shoot.cjs
   スマホ幅は rk-availability の sp=false のため、このスクリプトの中だけ応答を上書きして撮る（本番の公開可否は変えない） */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('../../tests/browser/lib/account-session.cjs');
const { serve, PUB } = require('../../tests/browser/lib/pdf-static-server.cjs');
const OUT = path.join(__dirname, 'screenshots');
const ok = (n, c, d) => console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`);
(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  for (const [name, vp, override] of [['pc', { width: 1440, height: 900 }, false], ['sp', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    if (override) await page.route('**/rk-availability.json', async (r) => { const res = await r.fetch(); const j = await res.json(); for (const b of Object.values(j)) for (const c of Object.values(b)) if (c && typeof c === 'object') c.sp = true; await r.fulfill({ response: res, json: j }); });
    await page.goto(base + '/prep/luk/1-1-4');
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(400);
    const before = await page.$$eval('.cmp-rtab', (a) => a.map((x) => x.textContent));
    ok(`${name} 入口がある`, !!(await page.$('[data-act="role-open"]')));
    await page.click('[data-act="role-open"]');
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-layer="role"] svg') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ tabs: document.querySelectorAll('.cmp-pane[data-layer="role"] .cmp-rtab').length, svgs: document.querySelectorAll('.cmp-pane[data-layer="role"] section.sd-sentence:not([hidden]) svg').length, back: !!document.querySelector('[data-act="role-back"]'), sw: document.querySelector('.cmp-pane[data-layer="role"] .cmp-body').scrollWidth, cw: document.querySelector('.cmp-pane[data-layer="role"] .cmp-body').clientWidth }));
    ok(`${name} レイヤーに図だけ（タブ無し・戻る有り）`, st.tabs === 0 && st.svgs > 0 && st.back, JSON.stringify(st));
    await page.screenshot({ path: path.join(OUT, `after-layer-luk1-${name}.png`) });
    /* 語を押す → 選択が入り、右ペイン（PC）/ StudyPanel を開かない */
    const w = await page.$('.cmp-pane[data-layer="role"] [data-token-id]');
    if (w) { await w.click({ force: true }); await page.waitForTimeout(500); }
    const sel = await page.evaluate(() => ({ sel: document.querySelectorAll('.cmp-sel').length, sp: !!document.querySelector('#studyPanel.open, .study-panel.open'), insp: (document.querySelector('.cmp-pane[data-insp="1"] .cmp-body') || {}).textContent?.length || 0 }));
    ok(`${name} 語の連携`, !!w && sel.sel > 0 && !sel.sp, JSON.stringify(sel));
    await page.screenshot({ path: path.join(OUT, `after-layer-luk1-${name}-word.png`) });
    await page.click('[data-act="role-back"]');
    await page.waitForFunction(() => !document.querySelector('.cmp-loading') && document.querySelector('.cmp-rtab'), null, { timeout: 20000 });
    const after = await page.$$eval('.cmp-rtab', (a) => a.map((x) => x.textContent));
    ok(`${name} 戻るで本文のタブが従来どおり`, JSON.stringify(before) === JSON.stringify(after) && !(await page.$('[data-layer]')), JSON.stringify(after));
    ok(`${name} ページエラーなし`, errs.length === 0, errs.join('|'));
    await ctx.close();
  }
  await browser.close(); srv.close();
})();
