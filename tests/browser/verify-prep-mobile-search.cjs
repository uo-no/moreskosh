#!/usr/bin/env node
/**
 * verify-prep-mobile-search.cjs — FishGate スマホ幅の、検索からの移動と戻る（キュー #777）のブラウザ検証
 *
 *   S1. 検索結果の行を押しても本文は動かず、パネルの中で当たった節と前後の節を見られる。「← 結果へ」で同じ位置の一覧へ
 *   S2. 「この箇所を読む」で本文がその箇所へ（パネルは閉じる）。「← 戻る」で元の箇所・語の選択・本文の位置と、パネル（辞書・プレビュー・条件・高さ）に戻る
 *   S3. 移った先で別の探し方をしてから戻っても、移る前の探し方と結果に戻る
 *   S4. 再読み込みした後でも、戻ると元の箇所と検索の条件に戻る
 *   S5. 比較の節送りが、パネルの中で最後の節まで通る（ほぼ全画面でも）
 *   S6. PC（1280×900）の結果の行は従来どおり
 *
 * 実行：node tests/browser/verify-prep-mobile-search.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { lkClick, runSel } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const db = { rows: opt.rows || [], fail: false, n: 0 };
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const u = new URL(req.url()), p = u.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'POST') {
        if (db.fail) return route.fulfill(json(500, { message: 'x' }));
        const b = JSON.parse(req.postData() || '{}');
        const now = new Date().toISOString();
        const row = Object.assign({ id: 'c' + (++db.n), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
        db.rows.push(row);
        return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
      }
      if (req.method() === 'DELETE') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); db.rows = db.rows.filter((r) => r.id !== id); return route.fulfill(json(200, [])); }
      const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
      return route.fulfill(json(200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter')))));
    }
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      for (const k of ['prep_hint_flow_done_v1', 'prep_hint_mine_done_v1', 'prep_hint_rednote_done_v1']) localStorage.setItem(k, '1');
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  if (!opt.raw) await ready(page);
  return { ctx, page, db };
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(700);
}
const settle = async (page) => { await page.waitForTimeout(250); await page.waitForFunction(() => !document.querySelector('#cmp-pn .cmp-loading'), null, { timeout: 15000 }); await page.waitForTimeout(250); };
const BASE = '#cmp-main > .cmp-pane';
const LK = '#cmp-lookup ';
const st = (page) => page.evaluate((BASE) => {
  const S = window.__compare.state, pn = document.querySelector('#cmp-pn'), lk = document.querySelector('#cmp-lookup'), body = document.querySelector(BASE + ' .cmp-body');
  const t = S.selVid ? S.byVid.get(S.selVid) : null;
  return { ref: `${S.ref.book} ${S.ref.ch}:${S.ref.from}-${S.ref.to}`, sel: S.selVid, lemma: t && t.lemma, open: !!pn && pn.classList.contains('is-open'), on: S.panel, h: pn ? pn.offsetHeight : 0,
    view: lk.dataset.view || '', say: (lk.querySelector('.cmp-lk-say') || {}).innerText || '', count: (lk.querySelector('.cmp-lk-count') || {}).innerText || '',
    pref: (lk.querySelector('.cmp-lk-rh .cmp-lk-ref') || {}).innerText || '', top: Math.round(lk.scrollTop), bscroll: Math.round(body.scrollTop),
    back: S.linkBack && S.linkBack.label, overX: document.documentElement.scrollWidth - innerWidth };
}, BASE);
const tab = async (page, id) => { await page.click(`#cmp-pn [data-pn="${id}"]`); await settle(page); };
const rowsReady = (page) => page.waitForFunction(() => { const a = [...document.querySelectorAll('#cmp-lookup .cmp-lk-r .cmp-lk-gk')].slice(0, 3); return a.length && a.every((x) => x.textContent); }, null, { timeout: 40000 });
const goBack = async (page) => { await page.locator('[data-act="link-back"]:visible').first().click(); await page.waitForTimeout(400); await ready(page); await settle(page); };
const read = async (page) => { await page.click(LK + '[data-lk="read"]'); await page.waitForTimeout(400); await ready(page); };
const peek = async (page, k) => {
  await page.$eval(`${LK}.cmp-lk-r[data-k="${k}"]`, (e) => e.scrollIntoView({ block: 'center' }));
  /* 押した瞬間の一覧の位置を控える（押す前に画面の外なら、ブラウザが寄せるため） */
  await page.evaluate(() => document.addEventListener('click', () => { window.__atClick = Math.round(document.querySelector('#cmp-lookup').scrollTop); }, { capture: true, once: true }));
  await page.click(`${LK}.cmp-lk-r[data-k="${k}"] [data-lk="peek"]`);
  await page.waitForFunction(() => { const a = [...document.querySelectorAll('#cmp-lookup .cmp-lk-pv .cmp-lk-gk')]; return a.length && a.every((x) => x.textContent); }, null, { timeout: 20000 });
};

async function mobile(browser, base) {
  const { ctx, page } = await open(browser, `${base}/prep/jhn/1-1-18`);
  const vid = await page.evaluate(() => window.__compare.state.range.find((t) => t.lemma === 'ζωή').verseId);
  await page.evaluate((v) => window.__compare.selectToken(v), vid);
  await tab(page, 'dict');
  await runSel(page);   /* #903：開いた語の「この語の用例を調べる」 */
  await rowsReady(page);
  await lkClick(page, '[data-lk="scope"][data-c="nt"]');
  await page.waitForFunction(() => document.querySelectorAll('#cmp-lookup .cmp-lk-r').length > 8, null, { timeout: 20000 });
  await rowsReady(page);
  await page.locator('#cmp-pn .cmp-pn-grip').press('ArrowUp');
  await page.$eval(`${LK}.cmp-lk-r[data-k="6"]`, (e) => e.scrollIntoView({ block: 'center' }));
  await page.$eval(BASE + ' .cmp-body', (e) => { e.scrollTop = 80; });   /* 読んでいた位置 */
  const s0 = await st(page);
  await shot(page, '01-results');

  /* S1 */
  await peek(page, 6);
  s0.top = await page.evaluate(() => window.__atClick);
  let s = await st(page);
  check('S1 行を押すと、本文は動かさずパネルの中で見る', s.view === 'peek' && s.ref === s0.ref && s.open && s.bscroll === s0.bscroll && !!s.pref, JSON.stringify([s.view, s.ref, s.pref]));
  const pv = await page.$$eval('#cmp-lookup .cmp-lk-pv', (a) => a.map((x) => [x.classList.contains('is-hit'), !!x.querySelector('mark')]));
  check('S1 当たった節と前後の節', pv.length >= 3 && pv.filter((x) => x[0]).length === 1 && pv.every((x) => x[0] === x[1]) && s.overX <= 0, JSON.stringify(pv));
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => { const h = document.querySelector('#cmp-lookup .cmp-lk-pv.is-hit').getBoundingClientRect(), b = document.querySelector('#cmp-lookup [data-lk="read"]').getBoundingClientRect(), n = document.querySelector('#cmp-mnav').getBoundingClientRect(); return [Math.round(b.bottom), Math.round(h.top), Math.round(h.bottom), Math.round(n.top)]; });
  check('S1 当たった節とボタンが見える位置にある', seen[1] >= seen[0] && seen[2] <= seen[3], JSON.stringify(seen));
  await shot(page, '02-peek');
  await page.click(LK + '[data-lk="peek-off"]'); await page.waitForTimeout(300);
  s = await st(page);
  check('S1 「← 結果へ」で一覧の同じ位置へ', s.view === 'result' && Math.abs(s.top - s0.top) <= 2, JSON.stringify([s0.top, s.top]));

  /* S2 */
  await peek(page, 6);
  const p0 = await st(page);
  await read(page);
  s = await st(page);
  const hit = s.lemma;
  check('S2 「この箇所を読む」で本文がその箇所へ（パネルは閉じる）', !s.open && s.ref !== s0.ref && hit === 'ζωή' && !!s.back, JSON.stringify([s.ref, p0.pref, hit]));
  await shot(page, '03-read');
  await goBack(page);
  s = await st(page);
  check('S2 戻ると元の箇所・語の選択・本文の位置', s.ref === s0.ref && s.sel === vid && !s.back && s0.bscroll > 0 && Math.abs(s.bscroll - s0.bscroll) <= 4, JSON.stringify([s.ref, s.sel, s0.bscroll, s.bscroll]));
  check('S2 戻るとパネル（辞書・プレビュー・条件・高さ）', s.open && s.on === 'dict' && s.view === 'peek' && s.pref === p0.pref && s.h === p0.h, JSON.stringify([s.on, s.view, s.pref, p0.h, s.h]));
  await shot(page, '04-back');
  await page.click(LK + '[data-lk="peek-off"]'); await page.waitForTimeout(300);
  s = await st(page);
  check('S2 結果の一覧・件数・位置も同じ', s.count === s0.count && s.say === s0.say && Math.abs(s.top - s0.top) <= 2, JSON.stringify([s.count, s.top, s0.top]));

  /* S3 */
  await peek(page, 6);
  await read(page);
  await tab(page, 'dict');
  check('S3 移った先の辞書は、当たった語の塊（#903）', !(await page.locator('#cmp-lookup').isVisible()) && /ζωή/.test((await page.innerText('#cmp-pn .cmp-card.is-open')).normalize('NFC')));
  await lkClick(page, '[data-lk="results"]'); await settle(page);
  s = await st(page);
  check('S3 「さきほどの結果を開く」で結果の一覧', s.view === 'result' && s.count === s0.count, s.view);
  await page.click(LK + '[data-lk="home"]'); await settle(page);
  await tab(page, 'dict');   /* 閉じる */
  await goBack(page);
  s = await st(page);
  check('S3 移った先で探し方を変えても、移る前の結果に戻る', s.ref === s0.ref && s.open && s.view === 'peek' && s.pref === p0.pref, JSON.stringify([s.ref, s.view, s.pref]));

  /* S4 */
  await read(page);
  await page.reload(); await ready(page);
  await goBack(page);
  await rowsReady(page);
  s = await st(page);
  check('S4 再読み込みの後も、元の箇所と検索の条件に戻る', s.ref === s0.ref && s.sel === vid && s.open && s.on === 'dict' && s.count === s0.count && s.say === s0.say, JSON.stringify([s.ref, s.on, s.count]));
  check('S1〜S4 画面のエラーなし', !page.errors.length, page.errors.join(' / '));
  await ctx.close();
}

async function compare(browser, base) {
  const { ctx, page } = await open(browser, `${base}/prep/jhn/1-1-18`);
  await tab(page, 'cmp');
  const at = () => page.evaluate(() => { const p = document.querySelector('#cmp-pn'); const b = p.querySelector('.cmp-body.cmp-paged'); const i = Math.round(b.scrollLeft / b.clientWidth); const pg = b.querySelectorAll(':scope > .cmp-page')[i];
    return { v: pg && pg.dataset.v, open: p.classList.contains('is-open'), h: p.offsetHeight, end: p.querySelector('[data-act="pg-next"]').disabled, sel: window.__compare.state.selVerse, ref: window.__compare.state.ref.from + '-' + window.__compare.state.ref.to }; });
  const walk = async () => { const seen = [(await at()).v]; for (let k = 0; k < 40 && !(await at()).end; k++) { await page.click('#cmp-pn [data-act="pg-next"]'); await page.waitForTimeout(500); const a = await at(); if (a.v) seen.push(a.v); } return seen; };
  const all = Array.from({ length: 18 }, (_, i) => String(i + 1));
  let seen = await walk(), a = await at();
  check('S5 比較の節送りが、パネルの中で最後の節まで通る', all.every((v) => seen.includes(v)) && a.open && a.ref === '1-18', `${seen.join()} ${a.ref}`);
  await shot(page, '05-compare-last');
  await page.locator('#cmp-pn .cmp-pn-grip').press('End'); await page.waitForTimeout(400);
  for (let k = 0; k < 40; k++) { const b = page.locator('#cmp-pn [data-act="pg-prev"]'); if (await b.isDisabled()) break; await b.click(); await page.waitForTimeout(400); }
  seen = await walk(); a = await at();
  check('S5 ほぼ全画面に広げても最後まで通る', all.every((v) => seen.includes(v)) && a.open && a.h > 844 * 0.85, `${a.h} ${seen.length}`);
  await shot(page, '06-compare-full');
  check('S5 画面のエラーなし', !page.errors.length, page.errors.join(' / '));
  await ctx.close();
}

async function desktop(browser, base) {
  const { ctx, page } = await open(browser, `${base}/prep/jhn/1-1-18`, { vp: PC });
  await page.click('#cmp-bar [data-look="lookup"]');
  await page.locator(LK + '[data-lk="build"]').first().waitFor({ timeout: 20000 });
  const vid = await page.evaluate(() => window.__compare.state.range.find((t) => t.lemma === 'ζωή').verseId);
  await page.evaluate((v) => window.__compare.selectToken(v), vid);
  await page.click('#cmp-bar [data-look="read"]'); await page.click('#cmp-bar [data-look="lookup"]');
  await page.waitForFunction(() => { const b = document.querySelector('#cmp-lookup [data-lk="run-sel"]'); return b && !b.disabled; }, null, { timeout: 40000 });
  await page.click(LK + '[data-lk="run-sel"]');
  await rowsReady(page);
  check('S6 PC の行は「1節ずつ比べる」のまま（プレビューは無い）', !!(await page.$(LK + '.cmp-lk-r [data-lk="open"]')) && !(await page.$(LK + '[data-lk="peek"]')));
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = srv.url || `http://127.0.0.1:${srv.address ? srv.address().port : srv.port}`;
  const browser = await chromium.launch();
  try {
    await mobile(browser, base);
    await compare(browser, base);
    await desktop(browser, base);
  } finally {
    await browser.close();
    if (srv.close) await srv.close(); else if (srv.server) srv.server.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
