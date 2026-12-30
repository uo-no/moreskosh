#!/usr/bin/env node
/**
 * verify-prep-place-chips.cjs — FishGate 残した箇所・戻る先・ホーム画面から開いたときの上下の端（キュー #727・#728・#880）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   C1. スマホ：上端に箇所チップの帯が無く、本文の面（言語のタブ）が画面の上端から始まる。開いただけでは残した箇所に入らない
 *   C2. 箇所シートの中に「＋ この箇所を残す」と残した箇所。残す・×で外す・読み込み直しても保たれる・以前の保存データを出す
 *   C3. 残した箇所を押すと移ってシートが閉じる（章またぎ・旧約も）。多いときは横スクロール
 *   B1. 箇所シート・残した箇所・取り込みの知らせから移ると「…」が「←」に替わり、戻ると「…」に戻る。読み込み直しても戻れる
 *   B2. 前後の範囲では出ない。戻り先があるときに前後へ移っても、戻り先は保つ。同じ箇所を開き直しても出ない。往復しても溜まらない
 *   B3. 調べる語の位置・スクロール位置を戻す。アカウントは「…」のメニューから
 *   M1. ホーム画面から開いたとき（standalone）だけ、上下の端に不透明な帯
 *   P1. PC：残した箇所は出ない。取り込みの知らせから移ったら上部バーの「← 戻る」で戻れる
 *
 * 実行：node tests/browser/verify-prep-place-chips.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(700);
}
async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    return route.fulfill(json(200, /prep_workspaces/.test(route.request().url()) ? null : []));
  });
  await ctx.addInitScript(({ key, s, store }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); localStorage.setItem('prep_hint_rednote_done_v1', '1');
      for (const [k, v] of Object.entries(store || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), store: opt.store || null });
  if (opt.before) await opt.before(ctx);
  const page = await ctx.newPage();
  if (opt.page) await opt.page(ctx, page);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  await ready(page);
  return { ctx, page };
}
const KEY = 'prep_place_chips_v1';
const state = (page) => page.evaluate((key) => {
  const q = (x) => document.querySelector(x);
  const h = (e) => (e ? e.getBoundingClientRect() : { top: 0, height: 0 });
  const lbs = [...document.querySelectorAll('.cmp-linkback')].filter((x) => x.getClientRects().length), lb = lbs[0];
  const chain = []; for (let b = window.__compare.state.linkBack; b; b = b.prev) chain.push(b.path || b.label);
  return {
    path: location.pathname, sheet: !q('#cmp-place').hidden,
    chips: [...document.querySelectorAll('#cmp-chips .cmp-chip')].map((c) => c.querySelector('.cmp-chip-b').dataset.path + (c.classList.contains('is-cur') && c.querySelector('.cmp-chip-b').getAttribute('aria-current') === 'location' ? '*' : '')).join(),
    add: (q('#cmp-chips .cmp-chip-keep') || {}).textContent || '', head: (q('#cmp-chips .cmp-chips-h') || {}).textContent || '',
    stored: localStorage.getItem(key),
    back: lb ? ((lb.getAttribute('aria-label').match(/^元の箇所（(.+)）へ戻る$/) || [])[1] || '?') : '', backN: lbs.length, more: !!q('#cmp-dockl .cmp-more-b'), chain,
    paneTop: Math.round(h(q('#cmp-main > .cmp-pane')).top), tabTop: Math.round(h(q('.cmp-ltabs')).top),
    bodyH: Math.round(h(q('#cmp-main > .cmp-pane > .cmp-body')).height), top: Math.round(q('#cmp-main > .cmp-pane > .cmp-body').scrollTop),
  };
}, KEY);
async function at(page, p) {
  await page.waitForFunction((w) => location.pathname === w && !document.querySelector('.cmp-loading'), p, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(500);
  return state(page);
}
const sheet = async (page) => { await page.click('#cmp-pn [data-act="place"]'); await page.waitForTimeout(250); return state(page); };
const shut = async (page) => { await page.click('#cmp-place .cmp-ibtn[data-act="place-close"]'); await page.waitForTimeout(200); };
/* 箇所シートで書と章を選んで開く（章全体） */
async function pick(page, book, ch) {
  await sheet(page);
  await page.click('#cmp-pk-steps [data-v="book"]');
  if (!(await page.locator(`#cmp-pk-book .cmp-pk-i[data-v="${book}"]`).count())) await page.click('.cmp-pk-part:not(.on)');   /* #944：旧約と新約は切り替え */
  await page.click(`#cmp-pk-book .cmp-pk-i[data-v="${book}"]`);
  await page.click(`#cmp-pk-ch .cmp-pk-i[data-v="${ch}"]`);
  await page.waitForTimeout(400);
  await page.click('#cmp-place [data-act="pk-go"]');
  return at(page, `/prep/${book}/${ch}`);
}
const shift = async (page, dir) => { await page.click(`#cmp-main .cmp-range [data-act="${dir}"]`); await page.waitForTimeout(1200); await ready(page); return state(page); };
const goBack = async (page, p) => { await page.click('#cmp-dockl .cmp-linkback'); return at(page, p); };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  const done = async (o) => { errors.push(...o.page.errors); await o.ctx.close(); };
  try {
    /* ───── C1・C2 ───── */
    await Promise.all([(async () => {
    for (const vp of [SP, { width: 320, height: 568 }]) {
      const o = await open(browser, base + '/prep/MAT/25', { vp }), { page } = o, w = vp.width;
      let s = await state(page);
      check(`C1 ${w}：上端の帯・アバターが無く、本文の面が画面の上端から始まる`, s.paneTop === 0 && s.tabTop < 20 && await page.evaluate(() => !document.querySelector('.cmp-root > .cmp-chips, .cmp-chips-av')), JSON.stringify(s));
      console.log(`INFO  C1 ${w}：面の上端 ${s.paneTop}px・本文の高さ ${s.bodyH}px`);
      check(`C1 ${w}：開いただけでは残した箇所に入らない`, s.stored === null);
      await shot(page, `sp-read-${w}`);
      s = await sheet(page);
      check(`C2 ${w}：シートに「＋ この箇所を残す」だけ（残した箇所が無いとき）`, s.sheet && s.add === '＋ この箇所を残す' && s.chips === '' && s.head === '', JSON.stringify(s));
      await shot(page, `sp-sheet-empty-${w}`);
      await page.click('.cmp-chip-keep'); await page.waitForTimeout(300);
      s = await state(page);
      check(`C2 ${w}：今の箇所だけを残したとき、保存はされ、チップも見出しも空の枠も出ない（#890）`, s.sheet && s.chips === '' && s.add === '' && s.head === '' && s.stored === '["/prep/MAT/25"]' && await page.evaluate(() => !document.querySelector('#cmp-chips').offsetParent), JSON.stringify(s));
      await page.evaluate((k) => localStorage.setItem(k, '["/prep/MAT/25","/prep/JHN/1"]'), KEY);
      await shut(page); s = await sheet(page);
      check(`C2 ${w}：ほかの残した箇所は見出し「残した箇所」とチップで並ぶ（今の箇所は除く）`, s.chips === '/prep/JHN/1' && s.head === '残した箇所' && s.add === '', JSON.stringify(s));
      const box = await page.evaluate(() => { const r = (x) => document.querySelector(x).getBoundingClientRect(); const c = r('#cmp-chips'), st = r('#cmp-pk-steps'), h = r('#cmp-place .cmp-sheet-h'), b = r('.cmp-chip-b'), x = r('.cmp-chip-x'); return { order: h.bottom <= c.top + 1 && c.bottom <= st.top + 1, b: b.height, x: [x.width, x.height], grid: r('#cmp-pk-ch').height, over: document.documentElement.scrollWidth > innerWidth }; });
      check(`C2 ${w}：シートの上のほう（見出しと［書｜章｜節］の間）。押せる高さ 40px、選ぶ面も残る`, box.order && box.b >= 40 && box.x[1] >= 40 && box.x[0] >= 36 && box.grid >= 120 && !box.over, JSON.stringify(box));
      await page.reload(); await ready(page);
      s = await sheet(page);
      check(`C2 ${w}：読み込み直しても残る`, s.chips === '/prep/JHN/1' && s.stored === '["/prep/MAT/25","/prep/JHN/1"]', s.chips);
      await page.click('.cmp-chip-x'); await page.waitForTimeout(300);
      s = await state(page);
      check(`C2 ${w}：×で外れ、今の箇所の保存は残る`, s.sheet && s.chips === '' && s.head === '' && s.stored === '["/prep/MAT/25"]', JSON.stringify(s));
      await done(o);
    }

    })(), (async () => {
    /* ───── C3・B1（残した箇所） ───── */
    {
      const many = ['/prep/LUK/1/1-2-3', '/prep/DEU/6/4-9', '/prep/ROM/8/1-4', '/prep/JHN/1', '/prep/1CO/13/4-7', '/prep/MAT/5/1-12', '/prep/PHP/2/5-11', '/prep/HEB/11/1-6'];
      const o = await open(browser, base + '/prep/HEB/11/1-6', { store: { [KEY]: many } }), { page } = o;
      let s = await sheet(page);
      const l = await page.evaluate(() => { const e = document.querySelector('.cmp-chips-l'), r = e.getBoundingClientRect(); return { sw: e.scrollWidth, cw: e.clientWidth, bar: e.offsetHeight - e.clientHeight, left: e.scrollLeft, n: [...e.querySelectorAll('.cmp-chip-b')].slice(0, 4).map((x) => x.textContent).join('|') }; });
      check('C3 以前の保存データがそのまま並ぶ（章またぎ・旧約の名前）。横スクロール、今の箇所は並ばない', s.chips === many.slice(0, -1).join() && l.n === 'ルカ 1:1–2:3|申命 6:4–9|ローマ 8:1–4|ヨハネ 1章' && l.sw > l.cw && l.bar === 0 && l.left === 0, JSON.stringify(l));
      await shot(page, 'sp-sheet-many');
      await page.click('.cmp-chip-b[data-path="/prep/LUK/1/1-2-3"]');
      s = await at(page, '/prep/LUK/1/1-2-3');
      check('B1 残した箇所（章またぎ）へ：シートが閉じ、「← ヘブル 11:1–6」が出る', !s.sheet && /^ヘブ.* 11:1–6$/.test(s.back) && s.backN === 1 && await page.isVisible('#cmp-span'), JSON.stringify(s));
      await shot(page, 'sp-back-span');
      await sheet(page); await page.click('.cmp-chip-b[data-path="/prep/DEU/6/4-9"]');
      s = await at(page, '/prep/DEU/6/4-9');
      check('B1 続けて旧約へ：戻る先は直前の章またぎの箇所', s.back === 'ルカ 1:1–2:3', JSON.stringify(s));
      s = await goBack(page, '/prep/LUK/1/1-2-3');
      check('B1 戻ると章またぎで開き、その前の箇所へも戻れる', /11:1–6$/.test(s.back) && await page.isVisible('#cmp-span'), JSON.stringify(s));
      await page.reload(); await ready(page); s = await state(page);
      check('B1 章またぎを読み込み直しても戻る先が残る', /11:1–6$/.test(s.back), JSON.stringify(s));
      s = await goBack(page, '/prep/HEB/11/1-6');
      check('B1 最初の箇所まで戻ると戻るは消える', s.back === '' && s.chain.length === 0, JSON.stringify(s));
      await done(o);
    }

    })(), (async () => {
    /* ───── B1〜B3（箇所シート・前後） ───── */
    {
      const o = await open(browser, base + '/prep/MAT/25'), { page } = o;
      await page.evaluate(() => { document.querySelector('#cmp-main > .cmp-pane > .cmp-body').scrollTop = 900; });
      await page.waitForTimeout(200);
      const from = (await state(page)).top;
      let s = await pick(page, 'ROM', 8);
      check('B1 箇所シートで移ると「…」が「←（マタイ 25章へ戻る）」に替わる（行は増えない）', s.back === 'マタイ 25章' && s.backN === 1 && s.paneTop === 0 && s.stored === null, JSON.stringify(s));
      await shot(page, 'sp-back');
      await page.reload(); await ready(page); s = await state(page);
      check('B1 読み込み直しても残る', s.back === 'マタイ 25章', JSON.stringify(s));
      s = await goBack(page, '/prep/MAT/25');
      check('B1・B3 押すと元の箇所・元のスクロール位置に戻り、戻るは消える', s.path === '/prep/MAT/25' && s.back === '' && s.paneTop === 0 && from > 0 && Math.abs(s.top - from) <= 4, JSON.stringify({ from, s }));
      s = await pick(page, 'MAT', 25);
      check('B2 同じ箇所を開き直しても出ない', s.back === '', JSON.stringify(s));
      s = await shift(page, 'next');
      check('B2 次の範囲では出ない', s.path !== '/prep/MAT/25' && s.back === '', JSON.stringify(s));
      s = await shift(page, 'prev');
      check('B2 前の範囲でも出ない', s.back === '', JSON.stringify(s));
      const home = s.path;
      s = await pick(page, 'ROM', 8);
      const label = s.back;
      s = await shift(page, 'next');
      check('B2 戻り先があるときに次の範囲へ移っても、元の箇所への戻りは保つ', s.path !== '/prep/ROM/8' && s.back === label && s.chain.length === 1, JSON.stringify(s));
      s = await goBack(page, home);
      check('B2 そこから元の箇所へ1回で戻れる', s.path === home && s.back === '', JSON.stringify(s));
      for (let i = 0; i < 3; i++) { await pick(page, 'ROM', 8); s = await pick(page, 'JHN', 1); }
      check('B2 3往復しても戻り先は溜まらない（同じ箇所は1つ・今の箇所は入らない）', s.chain.length === new Set(s.chain).size && s.chain.length <= 2 && !s.chain.includes('/prep/JHN/1') && s.back === 'ローマ 8章', JSON.stringify(s.chain));
      while ((await state(page)).back) { await page.click('#cmp-dockl .cmp-linkback'); await page.waitForTimeout(900); await ready(page); }
      await page.click('.cmp-more-b'); await page.waitForTimeout(200);
      await page.click('#cmp-settings [data-act="m-acct"]');
      check('B3 戻り切ると「…」に戻り、アカウントはそのメニューから開ける', await page.isVisible('#cmp-macct [data-acct-link]'));
      await done(o);
    }

    })(), (async () => {
    /* ───── T1：「…」⇄「←」（位置・大きさ・色・読み上げ・焦点） ───── */
    for (const vp of [SP, { width: 320, height: 568 }]) {
      const o = await open(browser, base + '/prep/LUK/24/44-49', { vp }), { page } = o, w = vp.width;
      const geo = () => page.evaluate(() => {
        const d = document.querySelector('#cmp-dockl'), b = d.firstElementChild, r = b.getBoundingClientRect(), c = getComputedStyle(b);
        return { n: d.children.length, box: [r.left, r.top, r.width, r.height].map(Math.round).join(), bg: c.backgroundColor, fg: c.color, name: b.getAttribute('aria-label'), more: b.classList.contains('cmp-more-b'), focus: document.activeElement === b, body: Math.round(document.querySelector('#cmp-main > .cmp-pane > .cmp-body').getBoundingClientRect().height), row: !!document.querySelector('#cmp-backrow') };
      });
      const lum = (x) => { const v = x.match(/[\d.]+/g).slice(0, 3).map((n) => { const k = n / 255; return k <= 0.03928 ? k / 12.92 : ((k + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
      const g0 = await geo();
      await pick(page, '1CO', 13);
      await shot(page, `sp-dock-back-${w}`);
      const g1 = await geo();
      check(`T1 ${w}：戻れるあいだ、「…」と同じ場所・同じ大きさで「←」に替わる。読み上げは「元の箇所（○○）へ戻る」。本文の高さは変わらない`, g0.more && !g1.more && g1.n === 1 && g1.box === g0.box && g1.name === '元の箇所（ルカ 24:44–49）へ戻る' && g1.body === g0.body && !g1.row, JSON.stringify([g0, g1]));
      check(`T1 ${w}：色で見分けがつく（「…」の地との差 3:1 以上、矢印と地の差 4.5:1 以上）`, ratio(g0.bg, g1.bg) >= 3 && ratio(g1.fg, g1.bg) >= 4.5, `${ratio(g0.bg, g1.bg).toFixed(1)} / ${ratio(g1.fg, g1.bg).toFixed(1)}`);
      const s = await goBack(page, '/prep/LUK/24/44-49');
      await page.mouse.move(w / 2, 200); await page.waitForTimeout(200);   /* 押した位置に残るホバーの色を避ける */
      const g2 = await geo();
      check(`T1 ${w}：戻ると「…」に戻り（色・名前も）、焦点もそこにある`, s.back === '' && g2.more && g2.bg === g0.bg && g2.name === g0.name && g2.focus, JSON.stringify(g2));
      await page.click('#cmp-dockl .cmp-more-b'); await page.waitForTimeout(200);
      check(`T1 ${w}：戻り先が無いときは「…」でメニューが開く`, await page.isVisible('#cmp-settings [data-act="m-acct"]'));
      await done(o);
    }
    })(), (async () => {
    /* ───── B1・P1：取り込みの知らせの「その箇所を開く」（data-mine="goto"） ───── */
    for (const vp of [SP, PC]) {
      const o = await open(browser, base + (vp === PC ? '/prep/DEU/6/4-9' : '/prep/MAT/25/1-13'), { vp, store: vp === PC ? { compare_ot_read_v1: '"mine"' } : null }), { page } = o, pc = vp === PC;   /* PC は旧約の「自分の訳文」の面にボタンがある */
      if (!(await page.locator('[data-mine="pop"]:visible').count())) { await page.locator('.cmp-main .cmp-mat-b:visible').first().click(); await page.waitForTimeout(400); }
      await page.locator('button:visible', { hasText: '手元の訳を持ち込む' }).first().click();
      await page.waitForTimeout(500);
      /* 知らせのボタンは別の章の訳を貼ったときだけ出る。同じ data 属性のボタンを足して、同じ処理を通す */
      const ok = await page.evaluate(() => { const b = document.querySelector('.cmp-mpop [data-mine]'); if (!b) return false; const g = document.createElement('button'); g.dataset.mine = 'goto'; g.dataset.ref = 'ROM.8.1-4'; b.parentElement.appendChild(g); g.click(); return true; });
      await page.waitForTimeout(1200); await ready(page);
      if (pc) {
        const p = await page.evaluate((key) => ({ path: location.pathname, t: (document.querySelector('#cmp-bar .cmp-linkback') || {}).textContent, chips: !!document.querySelector('#cmp-chips'), n: document.querySelectorAll('.cmp-linkback').length, stored: localStorage.getItem(key) }), KEY);
        check('P1 PC：上部バーの「← 戻る」が出る。残した箇所は出ない・戻るは1つ', ok && p.path === '/prep/ROM/8/1-4' && p.t === '← 戻る（申命記 6:4–9）' && !p.chips && p.n === 1 && p.stored === null, JSON.stringify(p));
        await shot(page, 'pc');
        await page.click('#cmp-bar .cmp-linkback'); await page.waitForTimeout(1200);
        check('P1 PC：押すと戻る', await page.evaluate(() => location.pathname === '/prep/DEU/6/4-9' && !document.querySelector('#cmp-bar .cmp-linkback')));
      } else {
        const s = await state(page);
        check('B1 取り込みの知らせから開いても「← マタイ 25:1–13」が出る', ok && s.path === '/prep/ROM/8/1-4' && s.back === 'マタイ 25:1–13', JSON.stringify(s));
      }
      await done(o);
    }

    })(), (async () => {
    /* ───── M1：ホーム画面から開いたとき（#880・#885）。navigator.standalone を iOS と同じ true にして開く。
       モヤそのものは iOS の描画なので出せない。代わりに iOS が帯を見つける条件（端の中央から 4px 内側を当てた先が、固定・不透明・全幅・10px 超の実要素）を測る ───── */
    const strips = (page) => page.evaluate(() => {
      const at = (y) => {
        let el = document.elementFromPoint(innerWidth / 2, y);
        while (el && !/^(fixed|sticky)$/.test(getComputedStyle(el).position)) el = el.parentElement;
        if (!el) return null;
        const c = getComputedStyle(el), r = el.getBoundingClientRect();
        return { cls: el.className, top: r.top, bottom: r.bottom, h: r.height, w: r.width, bg: c.backgroundColor, op: c.opacity, z: c.zIndex };
      };
      const r = (q) => document.querySelector(q).getBoundingClientRect();
      return { t: at(4), b: at(innerHeight - 4), tab: r('.cmp-text-h').top, tabs: r('.cmp-ltabs').top, pane: r('#cmp-main > .cmp-pane').top, navTop: r('#cmp-mnav').top, vh: innerHeight, page: getComputedStyle(document.body).backgroundColor,
        edges: [...document.querySelectorAll('.cmp-edge')].filter((e) => getComputedStyle(e).display !== 'none').length, pseudo: getComputedStyle(document.body, '::before').content };
    });
    const solid = (e) => !!e && e.w === 390 && e.h > 10 && e.op === '1' && /^rgb\(/.test(e.bg);
    const topOk = (m, want) => solid(m.t) && m.t.top === 0 && m.t.h === want && m.t.bg === m.page && m.pane === want && m.tab >= m.t.bottom && m.tabs >= m.t.bottom;
    const asApp = (ctx) => ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true }));
    for (const inset of [0, 59]) {
      const area = async (ctx, page) => { const c = await ctx.newCDPSession(page); await c.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset, bottom: inset ? 34 : 0 } }); };
      const o = await open(browser, base + '/prep/MAT/25', { before: asApp, page: area }), { page } = o;
      const want = Math.max(inset, 12);
      let m = await strips(page);
      check(`M1 standalone（上の安全域 ${inset}px）：上端の当たり判定で ${want}px の不透明な帯が見つかり、言語のタブはその下から`, topOk(m, want), JSON.stringify(m));
      check(`M1 standalone（${inset}px）：下端も帯が見つかり、ナビの後ろまで覆う（ナビより下の重なり）`, solid(m.b) && m.b.bottom === m.vh && Math.abs(m.b.top - m.navTop) <= 1 && Number(m.b.z) < 28, JSON.stringify(m.b));
      await shot(page, `standalone-${inset}`);
      const y = await page.evaluate(() => { const b = document.querySelector('.cmp-pane .cmp-body'); b.scrollTop = 600; return b.scrollTop; });
      await page.waitForTimeout(200);
      m = await strips(page);
      check(`M1 standalone（${inset}px）：スクロールの途中でも同じ`, y > 300 && topOk(m, want) && solid(m.b), `scrollTop=${y}`);
      await shot(page, `standalone-scrolled-${inset}`);
      await page.click('.cmp-pn-band [role="tab"], .cmp-pn-band [data-pn]'); await page.waitForTimeout(600);
      m = await strips(page);
      const opened = await page.evaluate(() => !!document.querySelector('.cmp-pn.is-open'));
      check(`M1 standalone（${inset}px）：パネルを開いていても上端は同じ`, opened && topOk(m, want), JSON.stringify({ opened, t: m.t }));
      await shot(page, `standalone-panel-${inset}`);
      await done(o);
      const q = await open(browser, base + '/prep/MAT/25', { before: asApp, page: area });
      await pick(q.page, 'ROM', 8);
      check(`M1 standalone（${inset}px）：戻るが出ても中身は帯の下から`, topOk(await strips(q.page), want));
      await shot(q.page, `standalone-back-${inset}`);
      await done(q);
      const n = await open(browser, base + '/prep/MAT/25', { page: area });
      const k = await strips(n.page);
      check(`M1 ブラウザで開いたとき（${inset}px）：帯は無い（中身は安全域の下から）`, k.edges === 0 && !k.t && k.pseudo === 'none' && k.pane === inset, JSON.stringify(k));
      await done(n);
    }
    {
      const o = await open(browser, base + '/prep/MAT/25', { vp: PC, before: asApp });
      const m = await o.page.evaluate(() => ({ app: document.documentElement.classList.contains('is-app'), edges: [...document.querySelectorAll('.cmp-edge')].filter((e) => getComputedStyle(e).display !== 'none').length, sb: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content, tc: document.querySelector('meta[name="theme-color"]').content, bg: getComputedStyle(document.body).backgroundColor }));
      const hex = '#' + m.bg.match(/\d+/g).map((x) => Number(x).toString(16).padStart(2, '0')).join('');
      check('M1 PC では帯を出さない。meta の色はページの背景と同じ', m.app && m.edges === 0 && m.sb === 'default' && m.tc === hex, JSON.stringify(m));
      await done(o);
    }
    })()]);
    check('ページのエラーなし', errors.length === 0, errors.join(' / '));
  } finally {
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
