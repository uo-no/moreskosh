#!/usr/bin/env node
/**
 * capture-prep-screens.cjs — /prep の3段階に置く実画面の画像を撮り直す（キュー #743）
 *
 * public/ を配信し（tests/browser/lib/pdf-static-server.cjs）、実際の作業台 /prep/jhn/1-1-3 を操作して、
 * 面（約 387px 幅）だけを切り出す。描き直し・色の付け直しはしない。
 * Supabase への通信は模擬する（実プロジェクトには接続しない）。記録の面の記録は、画面の「記録する」を実際に押して作る。
 *
 * 出力：public/assets/img/prep/step-1.png（1節ずつ比較して読む）・step-2.png（語義の語カード）・step-3.png（記録の面）
 * 実行：node scripts/capture-prep-screens.cjs  （撮り直したら prep-page.html の img の width・height も合わせる）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const { serve } = require(path.join(ROOT, 'tests/browser/lib/pdf-static-server.cjs'));
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require(path.join(ROOT, 'tests/browser/lib/account-session.cjs'));

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const OUT = path.join(ROOT, 'public/assets/img/prep');
const SCALE = 3;                          /* /prep では最大 540px 幅（面の実寸の約 1.4 倍）で置くので、2倍の画面でもにじまない */
const VIEW = { width: 780, height: 900 };   /* 2面が出る最も狭い幅の近く。片面がスマホの画面幅に近くなる */
const LOGOS = 'n43001001005';               /* ヨハネ1:1 の λόγος */
const THEOS = 'n43001001012';               /* ヨハネ1:1 の θεόν */

function mockSupabase(ctx, rows) {
  let seq = 0;
  return ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (/^\/rest\/v1\/rpc\/is_(student|monitor|trial)$/.test(p)) return json(200, false);
    if (p === '/rest/v1/highlights' || p === '/rest/v1/trial_grants') return json(200, []);
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'GET') return json(200, rows);
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 22, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, req.postDataJSON());
        rows.push(row);
        return json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]);
      }
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

(async () => {
  const srv = await serve();
  const browser = await chromium.launch();
  const rows = [];
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE, serviceWorkers: 'block' });
  await mockSupabase(ctx, rows);
  await ctx.addInitScript(({ key, s }) => {
    localStorage.setItem(key, s);
    localStorage.setItem('acct_last_used_v1', String(Date.now()));
    localStorage.setItem('acct_last_touch_v1', String(Date.now()));
    localStorage.setItem('prep_hint_flow_done_v1', '1');
    localStorage.setItem('prep_hint_mine_done_v1', '1');
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const open = async () => {
    await page.goto(`http://127.0.0.1:${srv.address().port}/prep/jhn/1-1-3`);
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
  };
  /* 面の上端から、指定した要素の下端まで（左右は面の幅）を撮る */
  const shot = async (name, unit, lastSelector, pad = 16) => {
    const clip = await page.evaluate(([u, sel, gap]) => {
      const p = document.querySelector(`.cmp-pane[data-unit="${u}"]`).getBoundingClientRect();
      const els = [...document.querySelectorAll(sel)];
      const bottom = els[els.length - 1].getBoundingClientRect().bottom + gap;
      return { x: p.x, y: p.y, width: p.width, height: Math.min(bottom, window.innerHeight) - p.y };
    }, [unit, lastSelector, pad]);
    await page.screenshot({ path: path.join(OUT, name), clip });
    console.log(name, Math.round(clip.width * SCALE), Math.round(clip.height * SCALE));
  };

  fs.mkdirSync(OUT, { recursive: true });
  await open();
  await shot('step-1.png', 'text', '.cmp-pane[data-unit="text"] .cmp-verse');

  await page.evaluate((v) => window.__compare.selectToken(v), LOGOS);
  await page.waitForSelector(`.cmp-card.is-open[data-vid="${LOGOS}"] .cmp-gc[data-state="shown"]`);
  await page.evaluate((v) => document.querySelector(`.cmp-card[data-vid="${v}"]`).scrollIntoView({ block: 'start' }), LOGOS);
  await page.waitForTimeout(600);
  await shot('step-2.png', 'dict', `.cmp-card[data-vid="${LOGOS}"]`, 3);

  /* 記録：語カード2つと相互参照1件を画面の操作で作り、開き直して（知らせを消して）記録の面を撮る */
  for (const vid of [LOGOS, THEOS]) {
    await page.evaluate((v) => window.__compare.selectToken(v), vid);
    await page.click(`.cmp-card[data-vid="${vid}"] .cmp-coll-add`);
    await page.waitForTimeout(600);
  }
  await page.getByRole('tab', { name: '相互参照' }).click();
  await page.locator('.cmp-pane[data-unit="xref"] button:has-text("記録する")').first().click();
  await page.waitForTimeout(600);
  await open();
  await page.click('#cmp-bar .cmp-coll-chip');
  await page.waitForSelector('.cmp-pane[data-unit="collected"] .cmp-coll-i.is-card');
  await page.waitForTimeout(1500);
  await shot('step-3.png', 'collected', '.cmp-pane[data-unit="collected"] [data-coll="copy-md"]');

  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  await browser.close();
  srv.close();
})();
