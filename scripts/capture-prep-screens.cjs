#!/usr/bin/env node
/**
 * capture-prep-screens.cjs — /prep の3段階に置く実画面の画像を撮り直す（キュー #743）
 *
 * public/ を配信し（tests/browser/lib/pdf-static-server.cjs）、実際の作業台 /prep/jhn/1-1-3 を操作して、
 * 面（約 387px 幅）だけを上端基準で切り出し、上にステータスバーの帯を足して 9:19.5 のスマホ画面の比率にそろえる（#755）。
 * 面の中身の描き直し・色の付け直しはしない。例外は step-2 の開いている語カードの太い枠だけで、ほかのカードと同じ細い枠にして撮る（#755）。
 * Supabase への通信は模擬する（実プロジェクトには接続しない）。記録の面の記録は、画面の「記録する」を実際に押して作る。
 *
 * 出力：public/assets/img/prep/step-1.png（1節ずつ比較して読む）・step-2.png（語義の語カード）・step-3.png（記録の面）
 * 実行：node scripts/capture-prep-screens.cjs  （3枚とも 1161×2517。prep-page.html の img の width・height と一致）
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
const VIEW = { width: 780, height: 1100 };  /* 2面が出る最も狭い幅の近く。片面がスマホの画面幅に近くなる。高さは面がスマホ1画面分以上になる値 */
const BAR = 44;                             /* ステータスバーの帯の高さ（CSS px） */
const FRAME_H = (w) => Math.round(w * 19.5 / 9);
const LOGOS = 'n43001001005';               /* ヨハネ1:1 の λόγος */
const THEOS = 'n43001001012';               /* ヨハネ1:1 の θεόν */
const WORDS = [LOGOS, THEOS, 'n43001001002', 'n43001001010', 'n43001001003'];  /* step-3 の語カード。画面が埋まる件数 */
const XREFS = 2;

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
  /* 面の上端から スマホ1画面分（帯を除いた高さ）を撮り、帯を足して 9:19.5 の1枚にする */
  const shot = async (name, unit) => {
    const box = await page.locator(`.cmp-pane[data-unit="${unit}"]`).boundingBox();
    const w = Math.round(box.width);
    const h = FRAME_H(w);
    if (box.y + h - BAR > VIEW.height) throw new Error(`${name}: 画面の高さが足りない`);
    const body = await page.screenshot({ clip: { x: box.x, y: box.y, width: w, height: h - BAR } });
    const frame = await ctx.newPage();
    await frame.setViewportSize({ width: w, height: h });
    await frame.setContent(`<!DOCTYPE html><body style="margin:0;background:#f9f8f6;font:600 15px/1 -apple-system,'Segoe UI',Roboto,sans-serif;color:#1a1a1a">
      <div style="display:flex;align-items:center;justify-content:space-between;height:${BAR}px;padding:0 30px">
        <span>9:41</span>
        <svg width="62" height="12" viewBox="0 0 62 12" fill="#1a1a1a"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="6" width="3" height="6" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/><rect x="34" y="0.5" width="24" height="11" rx="3" fill="none" stroke="#1a1a1a"/><rect x="36" y="2.5" width="18" height="7" rx="1.5"/><rect x="59.5" y="4" width="2" height="4" rx="1"/></svg>
      </div>
      <img src="data:image/png;base64,${body.toString('base64')}" style="display:block;width:${w}px;height:${h - BAR}px">`);
    await frame.locator('img').evaluate((e) => e.decode());
    await frame.screenshot({ path: path.join(OUT, name) });
    await frame.close();
    console.log(name, w * SCALE, h * SCALE);
  };

  fs.mkdirSync(OUT, { recursive: true });
  await open();
  await shot('step-1.png', 'text');

  await page.evaluate((v) => window.__compare.selectToken(v), LOGOS);
  await page.waitForSelector(`.cmp-card.is-open[data-vid="${LOGOS}"] .cmp-gc[data-state="shown"]`);
  await page.evaluate((v) => document.querySelector(`.cmp-card[data-vid="${v}"]`).scrollIntoView({ block: 'start' }), LOGOS);
  await page.waitForTimeout(600);
  const thin = await page.addStyleTag({ content: '.cmp-card.is-open { border: 1px solid var(--border) !important; box-shadow: none !important; }' });
  await shot('step-2.png', 'dict');
  await thin.evaluate((e) => e.remove());

  /* 記録：語カードと相互参照を画面の操作で作り、開き直して（知らせを消して）記録の面を撮る */
  for (const vid of WORDS) {
    await page.evaluate((v) => window.__compare.selectToken(v), vid);
    await page.click(`.cmp-card[data-vid="${vid}"] .cmp-coll-add`);
    await page.click('#cmp-memo [data-memo="save"]');
    await page.waitForTimeout(600);
  }
  await page.getByRole('tab', { name: '相互参照' }).click();
  for (let i = 0; i < XREFS; i++) {   /* 押したボタンは「記録する」でなくなるので、毎回いちばん上の未記録を押す */
    await page.locator('.cmp-pane[data-unit="xref"] button:has-text("＋ 記録する")').first().click();
    await page.waitForTimeout(600);
  }
  await open();
  await page.click('#cmp-bar .cmp-coll-chip');
  await page.waitForSelector('.cmp-pane[data-unit="collected"] .cmp-coll-i.is-card');
  await page.waitForTimeout(1500);
  const low = await page.locator('.cmp-pane[data-unit="collected"] [data-coll="copy-md"]').boundingBox();
  const pane = await page.locator('.cmp-pane[data-unit="collected"]').boundingBox();
  if (low.y + low.height - pane.y > FRAME_H(Math.round(pane.width)) - BAR) throw new Error('step-3: コピーのボタンが画面の下に切れる（記録を減らす）');
  await shot('step-3.png', 'collected');

  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  await browser.close();
  srv.close();
})();
