#!/usr/bin/env node
/* #683：FishGate 本文側の「語の役割」を外し、独立レイヤーに一本化した確認。node dev/role-diagram-683/check.cjs
   スマホ幅は rk-availability の sp=false のため、このスクリプトの中だけ応答を上書きして撮る（本番の公開可否は変えない） */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('../../tests/browser/lib/account-session.cjs');
const { serve } = require('../../tests/browser/lib/pdf-static-server.cjs');
const OUT = path.join(__dirname, 'screenshots');
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
/* 保存済み構成：語の役割を含み、かつ他の設定（材料・訳・タブ）がある状態 */
const SEEDS = {
  matsRole: { mats: ['greek', 'role', 'tr:JA1955', 'da'], read: 'wo', insp: { tab: 'dist', dist: 'author', distPicked: false } },
  readRole: { mats: ['greek', 'tr:WEB'], read: 'role' },
  onlyRole: { mats: ['role'], read: 'role' },
};
(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const wait = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(400));
  for (const [name, vp, override] of [['pc', { width: 1440, height: 900 }, false], ['sp', { width: 390, height: 844 }, true]]) {
    for (const [seedName, seed] of [['none', null], ...Object.entries(SEEDS)]) {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
      if (seed) await ctx.addInitScript((v) => { if (!localStorage.getItem('compare_config_v1')) localStorage.setItem('compare_config_v1', JSON.stringify(Object.assign({ uiv: 615, rv: 666 }, v))); }, seed);
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', (e) => errs.push(e.message));
      if (override) await page.route('**/rk-availability.json', async (r) => { const res = await r.fetch(); const j = await res.json(); for (const b of Object.values(j)) for (const c of Object.values(b)) if (c && typeof c === 'object') c.sp = true; await r.fulfill({ response: res, json: j }); });
      await page.goto(base + '/prep/luk/1-1-4'); await wait(page);
      const tag = `${name}/${seedName}`;
      if (await page.$('[data-rtab="read"]:not(.on)')) { await page.click('[data-rtab="read"]'); await wait(page); }
      const opts = await page.$$eval('.cmp-read-sel option', (a) => a.map((o) => o.value));
      ok(`${tag} 「○○を読む」に語の役割が無い`, opts.length > 0 && !opts.includes('role'), opts.slice(0, 4).join());
      ok(`${tag} 入口は独立レイヤーだけ`, !!(await page.$('[data-act="role-open"]')));
      /* 比較タブの材料 */
      await page.click('[data-rtab="text"]'); await wait(page);
      await page.click('.cmp-tmenu-b'); await page.waitForTimeout(200);
      const mats = await page.$$eval('.cmp-tmenu input[name="cmp-mat"]', (a) => a.map((x) => x.value + (x.checked ? '*' : '')));
      ok(`${tag} 材料に語の役割が無い`, !mats.some((m) => m.startsWith('role')), mats.join());
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1') || 'null'));
      if (seed && seed.mats) {
        const want = seed.mats.filter((k) => k !== 'role');
        ok(`${tag} 保存構成：role だけ外れ、他の材料は残る`, !saved || (saved.mats && JSON.stringify(saved.mats) === JSON.stringify(want.length ? want : saved.mats) && !saved.mats.includes('role') && saved.read !== 'role'), JSON.stringify(saved && { mats: saved.mats, read: saved.read, insp: saved.insp && saved.insp.tab }));
        if (seedName === 'matsRole') ok(`${tag} 他の設定（read=wo・右の面のタブ dist）が保たれる`, saved.read === 'wo' && saved.insp.tab === 'dist', JSON.stringify({ read: saved.read, tab: saved.insp.tab }));
        if (seedName === 'readRole') ok(`${tag} read=role は既定のギリシャ語へ`, saved.read === 'greek' && saved.mats.join() === 'greek,tr:WEB', JSON.stringify(saved));
        if (seedName === 'onlyRole') ok(`${tag} 全部 role のときは既定の材料`, saved.mats.length > 0 && !saved.mats.includes('role'), JSON.stringify(saved.mats));
      }
      if (seedName === 'none') {
        if (name === 'pc') await page.screenshot({ path: path.join(OUT, 'after-mats-pc.png') });
        await page.click('.cmp-tmenu-b'); await page.click('[data-rtab="read"]'); await wait(page);
        if (name === 'pc') await page.screenshot({ path: path.join(OUT, 'after-read-pc.png') });
        /* 独立レイヤー：開く・図・破線・語の連携・戻る */
        const before = await page.$$eval('.cmp-rtab', (a) => a.map((x) => x.textContent));
        await page.click('[data-act="role-open"]');
        await page.waitForFunction(() => document.querySelector('.cmp-pane[data-layer="role"] svg') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
        await page.waitForTimeout(500);
        const st = await page.evaluate(() => ({ tabs: document.querySelectorAll('.cmp-pane[data-layer="role"] .cmp-rtab').length, svgs: document.querySelectorAll('.cmp-pane[data-layer="role"] section.sd-sentence:not([hidden]) svg').length, back: !!document.querySelector('[data-act="role-back"]'), dashed: [...document.querySelectorAll('.cmp-pane[data-layer="role"] svg *')].filter((e) => { const d = getComputedStyle(e).strokeDasharray; return d && d !== 'none'; }).length }));
        ok(`${tag} レイヤーに図だけ（タブ無し・戻る有り・破線あり）`, st.tabs === 0 && st.svgs > 0 && st.back && st.dashed > 0, JSON.stringify(st));
        await page.screenshot({ path: path.join(OUT, `after-layer-luk1-${name}.png`) });
        const w = await page.$('.cmp-pane[data-layer="role"] [data-token-id]');
        if (w) { await w.click({ force: true }); await page.waitForTimeout(500); }
        const sel = await page.evaluate(() => ({ sel: document.querySelectorAll('.cmp-sel').length, sp: !!document.querySelector('#studyPanel.open, .study-panel.open') }));
        ok(`${tag} 語の連携`, !!w && sel.sel > 0 && !sel.sp, JSON.stringify(sel));
        await page.click('[data-act="role-back"]');
        await page.waitForFunction(() => !document.querySelector('.cmp-loading') && document.querySelector('.cmp-rtab'), null, { timeout: 20000 });
        const after = await page.$$eval('.cmp-rtab', (a) => a.map((x) => x.textContent));
        ok(`${tag} 戻るで本文のタブが従来どおり`, JSON.stringify(before) === JSON.stringify(after) && !(await page.$('[data-layer]')), JSON.stringify(after));
      }
      ok(`${tag} ページエラーなし`, errs.length === 0, errs.join('|'));
      await ctx.close();
    }
  }
  /* 公開不可の章（既定の rk-availability のまま・スマホ幅）では入口が出ない */
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); await page.goto(base + '/prep/luk/1-1-4'); await wait(page);
  ok('sp（上書きなし・本番どおり sp=false）で入口が出ない', !(await page.$('[data-act="role-open"]')));
  await ctx.close();
  await browser.close(); srv.close();
  process.exit(fails ? 1 : 0);
})();
