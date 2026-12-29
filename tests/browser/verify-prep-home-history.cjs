#!/usr/bin/env node
/**
 * verify-prep-home-history.cjs — FishGate のスマホのホーム（/prep/home）の「…」→「履歴」（キュー #938）
 *
 *   A. 390・375：「…」→「履歴」で全画面の一覧。ピン留め済み→最近開いた箇所、日付の区切り、新しい順。件数の上限なし（スクロールで最後まで）。横はみ出しなし
 *   B. 行を押すとその箇所へ移る
 *   C. ピン留め：同じ保存（prep_place_history）へ書き、PC の左の面と同じ内容。PC で付け外ししたピンもスマホに出る。残せなければ元に戻して知らせる
 *   D. PC 幅には「…」が無い。ホームの「続きから」「履歴」の節は変わらない。作業台の「…」に履歴は無い。読めないときは1行で知らせる
 *
 * 実行：node tests/browser/verify-prep-home-history.cjs  （SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, d) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
const ago = (days, min = 0) => { const d = new Date(); d.setDate(d.getDate() - days); return new Date(d.getTime() - min * 60e3).toISOString(); };
const SP = { width: 390, height: 844 };
const PC = { width: 1440, height: 900 };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (r, status, data) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
  const newDb = (rows, o) => Object.assign({ rows: new Map(rows.map((r) => [r.path, Object.assign({ pinned_at: null }, r)])), failRead: false, failPut: false }, o);

  async function device(db, viewport) {
    const mob = viewport.width < 761;
    const ctx = await browser.newContext(Object.assign({ viewport, serviceWorkers: 'block' }, mob ? { isMobile: true, hasTouch: true } : {}));
    ctx.setDefaultTimeout(15000);
    await ctx.route(SB + '/rest/v1/prep_place_history*', (r) => {
      const q = r.request(), u = new URL(q.url());
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (q.method() === 'GET') {
        if (db.failRead) return json(r, 500, { message: 'x' });
        const all = [...db.rows.values()].sort((a, b) => Date.parse(b.opened_at) - Date.parse(a.opened_at) || (a.path < b.path ? -1 : 1));
        const from = Number(u.searchParams.get('offset') || 0), n = Math.min(1000, Number(u.searchParams.get('limit') || 1000));
        return json(r, 200, all.slice(from, from + n));
      }
      if (db.failPut) return json(r, 500, { message: 'x' });
      for (const x of [].concat(q.postDataJSON())) db.rows.set(x.path, Object.assign({ opened_at: new Date().toISOString(), pinned_at: null }, db.rows.get(x.path), x));
      return r.fulfill({ status: 201, headers: cors });
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    return { ctx, page };
  }
  const until = async (fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  const home = async (page) => {
    await page.goto(base + '/prep/home');
    await page.waitForFunction(() => { const p = document.getElementById('dsh-plan'); return p && !/確かめています/.test(p.textContent); }, null, { timeout: 20000 });
  };
  const openHist = async (page) => {
    await page.click('#dsh-more-b'); await page.click('#dsh-hist-go');
    await page.waitForSelector('#dsh-hist .dsh-h-go');
  };
  const sheet = (page) => page.evaluate(() => {
    const el = document.getElementById('dsh-hist-body'), out = { heads: [], days: [], pins: [], hist: [] };
    let sec = '';
    el.querySelectorAll('.dsh-h-t, .dsh-h-d, .dsh-h-go').forEach((x) => {
      const t = x.textContent;
      if (x.matches('.dsh-h-t')) { sec = t; out.heads.push(t); } else if (x.matches('.dsh-h-d')) out.days.push(t);
      else (sec === 'ピン留め済み' ? out.pins : out.hist).push(t);
    });
    const s = document.getElementById('dsh-hist-scroll');
    return Object.assign(out, { over: document.documentElement.scrollWidth - innerWidth, sideOver: s.scrollWidth - s.clientWidth });
  });
  /* PC の左の面の同じ一覧 */
  const pcSide = async (page) => {
    await page.goto(base + '/prep/MAT/3');
    await page.waitForFunction(() => document.querySelector('.cmp-side .cmp-side-g') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 });
    return page.evaluate(() => {
      const out = { pins: [], hist: [] };
      let sec = '';
      document.querySelectorAll('.cmp-side :is(.cmp-side-t, .cmp-side-g)').forEach((x) => { if (x.matches('.cmp-side-t')) sec = x.textContent; else (sec === 'ピン留め済み' ? out.pins : out.hist).push(x.textContent); });
      return out;
    });
  };
  const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };

  const SEED = [
    { path: '/prep/rom/8-1-11', opened_at: ago(0, 1) }, { path: '/prep/jhn/3-16-18', opened_at: ago(1) }, { path: '/prep/luk/15', opened_at: ago(3) },
    { path: '/prep/1co/13-1-14-1', opened_at: ago(12) }, { path: '/prep/gen/1-1-5', opened_at: ago(200) },
  ];
  try {
    const db = newDb(SEED);
    for (const vp of [SP, { width: 375, height: 667 }]) {
      const { ctx, page } = await device(newDb(SEED), vp);
      await home(page);
      await page.click('#dsh-more-b');
      const items = await page.$$eval('#dsh-more-menu .app-menu-item', (a) => a.map((x) => x.textContent));
      check(`A ${vp.width}：「…」のメニューは「履歴」の1行`, items.join() === '履歴', items);
      await page.click('#dsh-hist-go'); await page.waitForSelector('#dsh-hist .dsh-h-go');
      const s = await sheet(page);
      const m = new Date(ago(200));
      check(`A ${vp.width}：新しい順・日付の区切り`, s.hist.join('|') === 'ローマ 8:1–11|ヨハネ 3:16–18|ルカ 15章|第一コリント 13:1–14:1|創世記 1:1–5' && s.days.join('|') === `今日|昨日|過去7日間|過去30日間|${m.getFullYear()}年${m.getMonth() + 1}月` && s.heads.join() === '最近開いた箇所', s);
      check(`A ${vp.width}：横はみ出しなし`, s.over <= 0 && s.sideOver <= 0, [s.over, s.sideOver]);
      await shot(page, `home-history-${vp.width}`);
      await page.click('#dsh-hist-x');
      check(`A ${vp.width}：閉じるとホームに戻る。エラーなし`, !(await page.isVisible('#dsh-hist')) && !page.errors.length, page.errors);
      if (vp === SP) await shot(page, 'home-390');
      await ctx.close();
    }

    const { ctx, page } = await device(db, SP);
    await home(page); await openHist(page);
    const hit = await page.evaluate(() => {
      const b = document.querySelector('.dsh-h-p').getBoundingClientRect(), y = b.top + b.height / 2;
      return [b.left + 6, b.left + b.width / 2, b.right - 20].map((x) => (document.elementFromPoint(x, y).closest('.dsh-h-go') ? 'go' : document.elementFromPoint(x, y).closest('.dsh-h-pin') ? 'pin' : 'none'));
    });
    check('B 行全体は箇所へ、右端はピン留め', hit.join() === 'go,go,pin', hit);
    await page.click('.dsh-h-pin[aria-label="創世記 1:1–5をピン留め"]');
    let s = await sheet(page);
    check('C 付けると「ピン留め済み」に移り、下に重複しない', s.pins.join() === '創世記 1:1–5' && !s.hist.includes('創世記 1:1–5') && s.heads.join() === 'ピン留め済み,最近開いた箇所', s);
    check('C 同じ保存（prep_place_history）に書く', await until(() => db.rows.get('/prep/gen/1-1-5').pinned_at));
    await shot(page, 'home-history-pinned-390');
    const d = await device(db, PC);
    let p = await pcSide(d.page);
    check('C PC の左の面に同じピンが出る', p.pins.join() === '創世記 1:1–5', p);
    await d.page.click('.cmp-side-pin[aria-label="ルカ 15章をピン留め"]');
    await d.page.click('.cmp-side-pin[aria-label="創世記 1:1–5をピン留め"]');
    await until(() => db.rows.get('/prep/luk/15').pinned_at && !db.rows.get('/prep/gen/1-1-5').pinned_at);
    p = await pcSide(d.page);
    await page.click('#dsh-hist-x'); await openHist(page);   /* 開き直すと読み直す */
    await until(async () => (await sheet(page)).pins.join() === 'ルカ 15章');
    s = await sheet(page);
    check('C PC で付け外しした結果がスマホに出て、並びも同じ', s.pins.join() === p.pins.join() && s.pins.join() === 'ルカ 15章' && s.hist.join() === p.hist.join(), [s, p]);
    await d.ctx.close();
    db.failPut = true;
    await page.click('.dsh-h-pin[aria-label="ローマ 8:1–11をピン留め"]');
    check('C 残せなければ元に戻して知らせる', (await until(async () => /ピン留めを保存できませんでした/.test(await page.textContent('#dsh-hist-msg')))) && !(await sheet(page)).pins.includes('ローマ 8:1–11'));
    db.failPut = false;
    await page.click('.dsh-h-go[href="/prep/JHN/3/16-18"]');
    await page.waitForURL((u) => u.pathname === '/prep/JHN/3/16-18');
    check('B 行を押すとその箇所へ移る', true);
    await page.waitForFunction(() => document.querySelector('.cmp-more-b'), null, { timeout: 30000 });
    await page.click('.cmp-more-b');
    check('D 作業台の「…」に履歴は無い', !/履歴/.test(await page.textContent('#cmp-settings')));
    check('B〜C エラーなし', !page.errors.length, page.errors);
    await ctx.close();

    {
      const many = [];
      for (let c = 1; many.length < 1200; c++) for (let v = 1; v <= 10; v++) many.push({ path: `/prep/psa/${c}-${v}`, opened_at: ago(2, many.length) });
      many.push({ path: '/prep/rom/8-1-11', opened_at: ago(400) });
      const x = await device(newDb(many), SP);
      await home(x.page); await openHist(x.page);
      const b = await sheet(x.page);
      const last = x.page.locator('.dsh-h-go').last();
      await last.scrollIntoViewIfNeeded();
      check('A 1,201件でも全部出て、スクロールで最後まで見られる', b.hist.length === 1201 && b.hist[1200] === 'ローマ 8:1–11' && await last.isVisible(), [b.hist.length]);
      await x.ctx.close();
    }
    {
      const y = await device(newDb(SEED), PC);
      await home(y.page);
      check('D PC 幅には「…」が無い', !(await y.page.isVisible('#dsh-more-b')) && !y.page.errors.length, y.page.errors);
      await y.ctx.close();
      const z = await device(newDb(SEED, { failRead: true }), SP);
      await home(z.page);
      await z.page.click('#dsh-more-b'); await z.page.click('#dsh-hist-go');
      check('D 読めないときは1行で知らせる。エラーなし', (await until(async () => /読み込めませんでした/.test(await z.page.textContent('#dsh-hist-body')))) && !z.page.errors.length, z.page.errors);
      await z.ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
