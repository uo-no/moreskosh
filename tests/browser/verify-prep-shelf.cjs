#!/usr/bin/env node
/**
 * verify-prep-shelf.cjs — FishGate「本棚で開く」（キュー #839）のブラウザ検証
 *
 *   B1. 既定（使わない）ではボタンが出ない
 *   B2. /account の「FishGate の設定」で Logos／Accordance を選ぶとワークスペースの上部バーに1つだけ出る。選び直すと開く先が替わる。使わないに戻すと消える
 *   B3. 仕様の6か所で、押すと期待する URL が新しいタブで開き、ワークスペースの箇所・記録の対象・URL は変わらない
 *   B4. 別のタブで選び直すと、開いているワークスペースのボタンもそろう
 *   B5. スマホ幅では「…」のメニューに1行だけ出る（帯・下部ナビには無い）。使わないなら出ない。押したときの動きは PC と同じ。
 *       幅を変えても、入口は画面ごとに1つだけ
 *   B6. 上部バーは PC の各幅で画面内に収まる
 * 外部（ref.ly・accordance.bible）へは接続しない（要求を止めて URL だけを見る）。
 * 実行：node tests/browser/verify-prep-shelf.cjs  （SHOTS=<dir> でスクリーンショットを保存）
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
const SP = { width: 390, height: 844 };
const BTN = '[data-act="shelf"]';
const L = 'https://ref.ly/', A = 'https://accordance.bible/link/read/';
const CASES = [
  ['/prep/jhn/3-16', L + 'Jn3.16', A + 'John_3:16'],
  ['/prep/gen/1-1-4', L + 'Ge1.1-4', A + 'Gen_1:1-4'],
  ['/prep/jhn/1', L + 'Jn1', A + 'John_1'],
  ['/prep/luk/1-1-2-3', L + 'Lk1.1-2.3', A + 'Luke_1:1-2:3'],
  ['/prep/psa/23-1', L + 'Ps23.1', A + 'Psa_23:1'],
  ['/prep/1co/13-4-7', L + '1Co13.4-7', A + '1Cor_13:4-7'],
];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  const newCtx = async (vp, dsf) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf || 1 });
    await ctx.route(/^https:\/\/(ref\.ly|accordance\.bible)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>shelf</title>' }));
    await ctx.addInitScript(() => { try { localStorage.setItem('prep_hint_flow_done_v1', '1'); } catch (_) { /* 外部のタブ */ } });
    return ctx;
  };
  const watch = (page) => { page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message)); return page; };
  const ws = async (page, p) => {
    await page.goto(base + p);
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(300);
  };
  const pick = async (page, v) => {
    await page.goto(base + '/account?return=%2Fprep%2Fhome#fishgate');
    await page.waitForSelector('#acct-shelf', { state: 'visible', timeout: 20000 });
    const before = await page.inputValue('#acct-shelf');
    if (v) await page.selectOption('#acct-shelf', v);
    return before;
  };
  const press = async (ctx, page) => {
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), page.click(BTN)]);
    await pop.waitForURL(/^https:/, { timeout: 10000 });
    const u = pop.url();
    await pop.close();
    return u;
  };
  const state = (page) => page.evaluate(() => JSON.stringify({ ref: window.__compare.state.ref, span: window.__compare.state.span, verse: window.__compare.state.selVerse, url: location.href }));

  try {
    const ctx = await newCtx(PC, SHOTS ? 2 : 1);
    const page = watch(await ctx.newPage());
    await ws(page, '/prep/jhn/3-16');
    check('B1 既定ではボタンが出ない', (await page.locator(BTN).count()) === 0);

    check('B2 設定の既定は「使わない」', (await pick(page)) === 'none');
    const opts = await page.$$eval('#acct-shelf option', (o) => o.map((x) => x.textContent).join('／'));
    check('B2 選択肢は「使わない／Logos／Accordance」', opts === '使わない／Logos／Accordance', opts);
    for (const [shelf, col] of [['logos', 1], ['accordance', 2]]) {
      await pick(page, shelf);
      if (shelf === 'logos') { await page.locator('#fishgate').scrollIntoViewIfNeeded(); await shot(page, 'account-pc'); }
      for (const c of CASES) {
        await ws(page, c[0]);
        if (c === CASES[0]) {
          const b = await page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => ({ tag: e.tagName, t: e.textContent, tools: !!e.closest('.cmp-bar-place') })), BTN);
          check(`B2 ${shelf}：箇所名の横に（#944。右端はメモと書き出すだけ）開く先の名前のボタンが1つだけ`, b.length === 1 && b[0].tag === 'BUTTON' && b[0].t === (shelf === 'logos' ? 'Logosで開く' : 'Accordanceで開く') && b[0].tools, JSON.stringify(b));
          await shot(page, `workspace-pc-${shelf}`);
        }
        const before = await state(page);
        const u = await press(ctx, page);
        check(`B3 ${shelf} ${c[0]} → ${c[col]}`, u === c[col], u);
        check(`B3 ${shelf} ${c[0]}：箇所・選んでいる節・URL は変わらない`, (await state(page)) === before);
      }
    }
    /* B3：章またぎの範囲の外へ移った後は、移った先の箇所になる */
    await ws(page, '/prep/luk/1-1-2-3');
    await pickPlace(page, { ch: 5 });
    await page.waitForFunction(() => window.__compare.state.ref.ch === 5 && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    const moved = await page.evaluate(() => { const r = window.__compare.state.ref; return `${r.ch}:${r.from}`; });
    const mu = await press(ctx, page);
    check('B3 画面の中で箇所を移ると、移った先が開く', mu.startsWith(A + 'Luke_5'), `${moved} ${mu}`);

    /* B4 */
    const p2 = watch(await ctx.newPage());
    await pick(p2, 'none');
    await page.waitForFunction((s) => !document.querySelector(s), BTN, { timeout: 5000 }).catch(() => {});
    check('B4 別のタブで「使わない」にすると、開いているワークスペースのボタンも消える', (await page.locator(BTN).count()) === 0);
    await p2.selectOption('#acct-shelf', 'logos');
    await page.waitForSelector(BTN, { timeout: 5000 }).catch(() => {});
    check('B4 選び直すと、その場で出る', (await page.locator(BTN).count()) === 1);
    await p2.close();

    /* B6 */
    for (const w of [1400, 1280, 1024, 900, 768, 761]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(150);
      const r = await page.evaluate((s) => {
        const b = document.querySelector(s).getBoundingClientRect(), bar = document.getElementById('cmp-bar');
        const hit = [...document.querySelectorAll('.cmp-bar-tools > *, .cmp-bar-place > button, .cmp-side .cmp-brand')].filter((e) => !e.matches(s)).some((e) => { const x = e.getBoundingClientRect(); return x.width && x.left < b.right && b.left < x.right && x.top < b.bottom && b.top < x.bottom; });
        return { inside: b.left >= 0 && b.right <= innerWidth, over: bar.scrollWidth > bar.clientWidth, hit, h: Math.round(bar.getBoundingClientRect().height), oneLine: b.height < 44 };
      }, BTN);
      check(`B6 幅 ${w}：画面内・重なりなし・バーは2段まで`, r.inside && r.h <= 100 && !r.over && !r.hit && r.oneLine, JSON.stringify(r));
      if (w === 768 || w === 1024) await shot(page, `workspace-${w}`);
    }
    check('PC：ページのエラーなし', page.errs.length === 0 && p2.errs.length === 0, page.errs.concat(p2.errs).join(' / '));
    await ctx.close();

    /* B5 */
    const m = await newCtx(SP, SHOTS ? 2 : 1);
    const mp = watch(await m.newPage());
    const MORE = '#cmp-dockl [data-act="settings"]';
    const entries = (pg) => pg.evaluate((q) => [...document.querySelectorAll(q)].map((e) => (e.closest('.cmp-bar-place') ? 'bar' : e.closest('#cmp-settings, #cmp-view') ? 'menu' : 'other')).join(), BTN);
    await ws(mp, '/prep/jhn/3-16');
    await mp.click(MORE);
    check('B5 スマホ：使わないなら「…」のメニューに出ない', (await entries(mp)) === '');
    for (const [shelf, col] of [['logos', 1], ['accordance', 2]]) {
      await pick(mp, shelf);
      if (shelf === 'logos') { await mp.locator('#fishgate').scrollIntoViewIfNeeded(); await shot(mp, 'account-sp'); }
      for (const c of CASES) {
        await ws(mp, c[0]);
        if (c === CASES[0]) {
          check(`B5 スマホ ${shelf}：入口は「…」のメニューの1行だけで、開くまで見えない`, (await entries(mp)) === 'menu' && !(await mp.isVisible(BTN)), await entries(mp));
        }
        const before = await state(mp);
        await mp.click(MORE);
        if (c === CASES[0]) {
          const t = await mp.$eval(BTN + ' b', (e) => e.textContent);
          const box = await mp.locator(BTN).boundingBox();
          check(`B5 スマホ ${shelf}：名前は開く先の名前、押せる高さ 44px 以上で画面内`, t === (shelf === 'logos' ? 'Logosで開く' : 'Accordanceで開く') && box.height >= 44 && box.x >= 0 && box.x + box.width <= SP.width && box.y + box.height <= SP.height, JSON.stringify({ t, box }));
          await shot(mp, `workspace-sp-${shelf}`);
        }
        const u = await press(m, mp);
        check(`B5 スマホ ${shelf} ${c[0]} → ${c[col]}`, u === c[col], u);
        check(`B5 スマホ ${shelf} ${c[0]}：メニューが閉じ、箇所・選んでいる節・URL は変わらない`, (await state(mp)) === before && !(await mp.isVisible('#cmp-settings')));
      }
    }
    await mp.setViewportSize(PC);
    await mp.waitForSelector('.cmp-bar-tools');
    await mp.click('.cmp-side [data-act="view"]');
    check('B5 PC 幅にすると上部バーだけになる（「設定」の中には出ない）', (await entries(mp)) === 'bar', await entries(mp));
    await mp.setViewportSize(SP);
    await mp.waitForSelector(MORE);
    check('B5 スマホ幅に戻すと「…」のメニューだけになる', (await entries(mp)) === 'menu', await entries(mp));
    check('スマホ：ページのエラーなし', mp.errs.length === 0, mp.errs.join(' / '));
    await m.close();
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
