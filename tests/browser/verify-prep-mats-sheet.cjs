#!/usr/bin/env node
/**
 * verify-prep-mats-sheet.cjs — FishGate の「比較する翻訳」「読むもの」シートと手元の訳（キュー #867、追加指示1・2）
 *
 *   S1. 「比較する翻訳」は1つの一覧で、手元の訳は名前の行だけ（置き場所の行は無い。#936）。入口ボタン「手元の訳を持ち込む」は1つ。
 *       名前を付けて複数持ち込める。チェックを外しても行が残り、開き直し・読み込み直しでもあり、入れ直すと戻る。「比較する翻訳（n）」はチェックの数
 *   S2. スマホ幅（390・320）で名前が折れない
 *   S3. シートから今の章（マタイ25）へ持ち込むと、その訳の行がチェック済みで出て、比較に表示される
 *   S4. 「読むもの」シートも同じ見出し・同じボタン。そこから持ち込んだ訳が読むものに出る
 *   S5. PC の「比較する翻訳」も同じ
 *   S6. 旧約の「比較する翻訳」も同じ
 *   M1〜M5（#894）. スマホ幅の「比較する翻訳」は画面中央のポップアップ（背景は暗く、下のパネルは触れない）。閉じ方は ×・外側タップ・Esc。
 *       低い画面でも中で送れて × は見えたまま。「読むもの」と箇所のシートは下からのまま。旧約も中央。PC は本文の面のメニューのまま
 *   あわせて：「持ち込んだ訳」「自分の訳」が画面に出ない・ページのエラーなし
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openTab } = require('./lib/prep-mobile-nav.cjs');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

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
    if (p === '/rest/v1/collected_items' && req.method() === 'POST') {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (_) { /* noop */ }
      const now = new Date().toISOString();
      const row = Object.assign({ id: 'c' + Date.now(), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
      return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
    }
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
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  await ready(page);
  return { ctx, page };
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(1000);
}
const cfg = (mats) => ({ layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats, read: 'greek', matsKeep: true, insp: { tab: 'dict', dist: 'author' }, m: { lane: 'text', text: 'text' } });
const MATS = '#cmp-pn .cmp-pane-h .cmp-mat-b';
const openSheet = async (page) => { await page.click(MATS); await page.waitForTimeout(300); };
const closeSheet = async (page) => { await page.click('#cmp-pn .cmp-tmenu [data-act="sheet-close"]'); await page.waitForTimeout(300); };
/* シートの行（値・チェック）、「比較する翻訳（n）」、1頁目に出ている項目 */
const sheet = (page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll('#cmp-pn .cmp-tmenu input[name="cmp-mat"]')].map((x) => [x.value, x.checked]);
  const n = Number(((document.querySelector('#cmp-pn .cmp-pane-h .cmp-mat-c') || {}).textContent || '').replace(/\D/g, ''));
  const v = document.querySelector('.cmp-body.cmp-paged .cmp-verse-b');
  return { rows: Object.fromEntries(rows), keys: rows.map((r) => r[0]), n, shown: v ? v.querySelectorAll(':scope > :is(.cmp-gk, .cmp-wo-row, .cmp-da-row, .cmp-tr)').length : -1 };
});
const toggle = async (page, key) => { await page.click(`#cmp-pn .cmp-tmenu input[name="cmp-mat"][value="${key}"]`); await page.waitForTimeout(700); };
/* 行の名前が1行か（名前の文字の矩形の段が1つ） */
const labelLines = (page) => page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-tmenu .cmp-mat-l')].map((el) => {
  const r = document.createRange(); r.selectNodeContents(el.firstChild);
  const note = el.querySelector('.cmp-note-i'), rects = [...r.getClientRects()];
  return { t: el.firstChild.textContent, lines: new Set(rects.map((x) => Math.round(x.top))).size, below: !note || note.getBoundingClientRect().top >= rects[0].bottom - 1 };
}));
async function importHere(page, label, text) {
  await page.click('#cmp-pn .cmp-tmenu [data-act="mats-import"]');
  await page.waitForSelector('#cmp-mpop:not([hidden]) .cmp-mine-in', { timeout: 10000 });
  const ref = await page.textContent('#cmp-mpop .cmp-mpop-ref');
  await page.fill('#cmp-mpop .cmp-mine-in', text);
  await page.fill('#cmp-mpop .cmp-mine-ed .cmp-mine-label', label);
  await page.click('#cmp-mpop [data-mine="import"]');
  await page.waitForTimeout(800);
  await page.click('#cmp-mpop [data-mpop="close"]');
  await page.waitForTimeout(800);
  return ref;
}
(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    const heads = (page) => page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-tmenu .cmp-mat-g')].map((x) => x.textContent));
    const oldWords = (page) => page.evaluate(() => (document.body.innerText.match(/持ち込んだ訳|自分の訳|取り込んだ訳/g) || []).join());
    const btns = (page) => page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-tmenu [data-act="mats-import"]')].map((x) => x.textContent));
    {
      const { ctx, page } = await open(browser, base + '/prep/luk/2-1-20', { store: { compare_config_v1: cfg(['greek', 'slot:imp', 'slot:own', 'tr:JA1955']) } });
      await openTab(page, 'cmp'); await ready(page);
      await openSheet(page);
      const z = await sheet(page), h = await heads(page), bt = await btns(page);
      check('S1 持ち込む前：置き場所の行は無い・組の見出しは無い（#936：1つの一覧）・ボタン「手元の訳を持ち込む」が1つ・数はチェックの数', !z.keys.some((k) => k.startsWith('slot:')) && !h.length && bt.join() === '手元の訳を持ち込む' && z.n === 2, JSON.stringify({ z, h, bt }));
      check('S1 画面に「持ち込んだ訳」「自分の訳」が無い', !(await oldWords(page)), await oldWords(page));
      await importHere(page, '新改訳2017', '1 そのころ\n2 これは');
      await openSheet(page);
      await importHere(page, '私の試訳', '1 その頃\n2 この');
      await openSheet(page);
      const a = await sheet(page);
      check('S1 名前を付けて複数持ち込むと、名前の一覧にチェック済みで並ぶ', a.rows['mine:新改訳2017'] && a.rows['mine:私の試訳'] && a.n === 4 && a.shown === 4, JSON.stringify(a));
      await toggle(page, 'mine:新改訳2017');
      await toggle(page, 'mine:私の試訳');
      const b = await sheet(page);
      check('S1 外しても行が残る・数が追随（4→2）', b.rows['mine:新改訳2017'] === false && b.rows['mine:私の試訳'] === false && b.keys.join() === a.keys.join() && b.n === 2 && b.shown === 2, JSON.stringify(b));
      await closeSheet(page); await openSheet(page);
      const c = await sheet(page);
      check('S1 開き直しても全項目がある', c.keys.join() === a.keys.join(), JSON.stringify(c.keys));
      await page.reload(); await ready(page); await openTab(page, 'cmp'); await ready(page); await openSheet(page);
      const r = await sheet(page);
      check('S1 読み込み直しても全項目がある（外したまま）', r.keys.join() === a.keys.join() && r.rows['mine:新改訳2017'] === false, JSON.stringify(r));
      await toggle(page, 'mine:新改訳2017');
      await toggle(page, 'mine:私の試訳');
      const d = await sheet(page);
      check('S1 入れ直すと表示が戻る', d.rows['mine:新改訳2017'] && d.rows['mine:私の試訳'] && d.n === 4 && d.shown === 4, JSON.stringify(d));
      for (const w of [390, 320]) {
        await page.setViewportSize({ width: w, height: 844 }); await page.waitForTimeout(800);
        if (!(await page.isVisible('#cmp-pn .cmp-tmenu'))) await openSheet(page);
        const l = await labelLines(page);
        const over = await page.evaluate(() => { const m = document.querySelector('#cmp-pn .cmp-tmenu'); return m.scrollWidth > m.clientWidth; });
        check(`S2 幅${w}：名前は折れない・横にはみ出さない`, l.length >= 5 && l.every((x) => x.lines === 1 && x.below) && !over, JSON.stringify(l.filter((x) => x.lines !== 1 || !x.below)));
        await shot(page, `sp-mats-${w}`);
      }
      errors.push(...page.errors); await ctx.close();
    }
    /* S3・S4：マタイ25 へ、比較のシートと読むもののシートから持ち込む */
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { store: { compare_config_v1: cfg(['greek', 'tr:JA1955']) } });
      await openTab(page, 'cmp'); await ready(page); await openSheet(page);
      const ref = await importHere(page, '私の試訳', '1 そこで天の国は\n2 五人は愚かで');
      check('S3 持ち込みの画面は今の書・章が対象', /マタイ.*25/.test(ref), ref);
      await openSheet(page);
      const a = await sheet(page);
      check('S3 持ち込んだ訳の行がチェック済み・比較に出る', a.rows['mine:私の試訳'] === true && a.n === 3 && a.shown === 3, JSON.stringify(a));
      const t = await page.textContent('.cmp-body.cmp-paged .cmp-mine-t[data-v="1"]');
      check('S3 比較の本文に持ち込んだ文が出る', /そこで天の国は/.test(t), t);
      await toggle(page, 'mine:私の試訳');
      await importHere(page, '私の試訳', '1 そこで天の王国は');
      await openSheet(page);
      const b = await sheet(page);
      check('S3 外していた訳をシートから持ち込み直すと、チェックが入る', b.rows['mine:私の試訳'] === true && b.shown === 3, JSON.stringify(b));
      await closeSheet(page);
      await openTab(page, 'read').catch(() => {});
      await page.click('.cmp-pane[data-unit="read"] .cmp-mat-b').catch(async () => { await page.click('.cmp-mat-b'); });
      await page.waitForTimeout(500);
      const R = '.cmp-tmenu:not([hidden])';
      const rs = await page.evaluate((q) => { const m = document.querySelector(q); return { h: [...m.querySelectorAll('.cmp-mat-g')].map((x) => x.textContent), btn: [...m.querySelectorAll('[data-act="mats-import"]')].map((x) => x.textContent), names: [...m.querySelectorAll('input[name="cmp-read"][value^="mine:"]')].map((x) => x.value) }; }, R);
      check('S4 「読むもの」シート：見出し「手元の訳」に名前の一覧・ボタン「手元の訳を持ち込む」が1つ', rs.h.includes('手元の訳') && rs.btn.join() === '手元の訳を持ち込む' && rs.names.join() === 'mine:私の試訳' && !(await oldWords(page)), JSON.stringify(rs));
      await shot(page, 'sp-read-sheet');
      await page.click(`${R} [data-act="mats-import"]`);
      await page.waitForSelector('#cmp-mpop:not([hidden]) .cmp-mine-add');
      await page.click('#cmp-mpop [data-mine="new"]').catch(() => {});
      await page.fill('#cmp-mpop .cmp-mine-in', '1 読みから持ち込んだ文');
      await page.fill('#cmp-mpop .cmp-mine-ed .cmp-mine-label', '読み訳');
      await page.click('#cmp-mpop [data-mine="import"]'); await page.waitForTimeout(800);
      await page.click('#cmp-mpop [data-mpop="close"]'); await page.waitForTimeout(800);
      await page.click('.cmp-mat-b'); await page.waitForTimeout(400);
      await page.click(`${R} input[name="cmp-read"][value="mine:読み訳"]`); await page.waitForTimeout(900);
      const body = await page.evaluate(() => [...document.querySelectorAll('.cmp-body')].map((x) => x.textContent).join(' '));
      check('S4 読むものから持ち込んだ訳が選べて表示される', /読みから持ち込んだ文/.test(body), '');
      errors.push(...page.errors); await ctx.close();
    }
    /* S5：PC */
    {
      const { ctx, page } = await open(browser, base + '/prep/luk/2-1-20', { vp: PC, store: { compare_config_v1: cfg(['greek', 'slot:imp', 'tr:JA1955']) } });
      if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="text"] .cmp-itab[data-itab="cmp"]');
      const r = await page.evaluate(() => { const m = document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu'); return { slot: m.querySelectorAll('input[value^="slot:"]').length, h: [...m.querySelectorAll('.cmp-mat-g')].map((x) => x.textContent), imp: [...m.querySelectorAll('[data-act="mats-import"]')].map((x) => x.textContent), btn: '比較する翻訳（' + m.querySelectorAll('input[name="cmp-mat"]:checked').length + '）' }; });
      check('S5 PC も組の見出しと置き場所の行は無い・ボタンは1つ・数はチェックの数', r.slot === 0 && !r.h.length && r.imp.join() === '手元の訳を持ち込む' && /（2）/.test(r.btn), JSON.stringify(r));
      await page.click('.cmp-pane[data-unit="text"] .cmp-tmenu [data-act="mats-import"]');
      check('S5 PC のボタンから持ち込みのポップアップが開く', await page.isVisible('#cmp-mpop .cmp-mine-in'), '');
      await shot(page, 'pc-mats-pop');
      errors.push(...page.errors); await ctx.close();
    }
    /* S6：旧約の「比較する翻訳」にも同じボタン */
    {
      const { ctx, page } = await open(browser, base + '/prep/gen/1-1-5');
      await openTab(page, 'cmp'); await ready(page); await openSheet(page);
      await importHere(page, '私の試訳', '1 はじめに神は');
      await openSheet(page);
      const r = await page.evaluate(() => { const x = document.querySelector('#cmp-pn .cmp-tmenu input[value="mine:私の試訳"]'); return { on: !!x && x.checked, body: (document.querySelector('#cmp-pn .cmp-body') || {}).textContent.includes('はじめに神は') }; });
      check('S6 旧約でもシートから取り込むと、行がチェック済みで比較に出る', r.on && r.body, JSON.stringify(r));
      errors.push(...page.errors); await ctx.close();
    }
    /* M（#894）：スマホの「比較する翻訳」はポップアップ */
    const popup = (page) => page.evaluate(() => {
      const m = document.querySelector('.cmp-tmenu.cmp-sheet-p:not([hidden])');
      if (!m) return null;
      const r = m.getBoundingClientRect(), bg = m.parentElement.querySelector('.cmp-sheet-bg'), b = bg.getBoundingClientRect();
      const x = m.querySelector('.cmp-sheet-h [data-act="sheet-close"]').getBoundingClientRect();
      const at = (px, py) => document.elementFromPoint(px, py);
      const nav = [...document.querySelectorAll('.cmp-mnav, .cmp-dockl')].map((n) => getComputedStyle(n).visibility);
      return { title: m.querySelector('.cmp-sheet-h b').textContent, l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom,
        bg: getComputedStyle(bg).display !== 'none' && b.width === innerWidth && b.height === innerHeight && getComputedStyle(bg).backgroundColor !== 'rgba(0, 0, 0, 0)',
        under: at(innerWidth / 2, innerHeight - 4) === bg && at(innerWidth / 2, 4) === bg && at(4, innerHeight / 2) === bg,
        x: m.contains(at(x.left + x.width / 2, x.top + x.height / 2)), scroll: m.scrollHeight > m.clientHeight, nav };
    });
    const centered = (p) => !!p && p.t > 0 && p.b > 0 && p.l > 0 && p.r > 0 && Math.abs(p.t - p.b) <= 1 && Math.abs(p.l - p.r) <= 1;
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { store: { compare_config_v1: cfg(['greek', 'tr:JA1955']) } });
      await openTab(page, 'cmp'); await ready(page); await openSheet(page);
      const p = await popup(page);
      check('M1 画面中央のポップアップ・背景は暗く全面・下のパネルは背景の下・ナビは隠れる', centered(p) && p.title === '比較する翻訳' && p.bg && p.under && p.x && p.nav.every((v) => v === 'hidden'), JSON.stringify(p));
      await shot(page, 'sp-mats-popup');
      const shut = async () => { await page.waitForTimeout(300); return (await popup(page)) === null; };
      await closeSheet(page); const byX = await shut();
      await openSheet(page); await page.mouse.click(195, 8); const byTop = await shut();
      await openSheet(page); await page.mouse.click(195, 836); const byBottom = await shut();
      await openSheet(page); await page.keyboard.press('Escape'); const byEsc = await shut();
      const panel = await page.evaluate(() => !!document.querySelector('#cmp-pn.is-open'));
      check('M2 閉じ方は ×・外側タップ（上・下）・Esc。閉じてもパネルは開いたまま', byX && byTop && byBottom && byEsc && panel, JSON.stringify({ byX, byTop, byBottom, byEsc, panel }));
      await openSheet(page); await toggle(page, 'tr:JA1955');
      check('M2 チェックを替えてもポップアップは開いたまま', centered(await popup(page)), '');
      for (const [w, h] of [[320, 420], [700, 360]]) {
        await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(900);
        if (!(await page.isVisible('#cmp-pn .cmp-tmenu'))) await openSheet(page);
        await page.evaluate(() => { const m = document.querySelector('#cmp-pn .cmp-tmenu'); m.scrollTop = m.scrollHeight; });
        const q = await popup(page);
        const last = await page.evaluate(() => { const m = document.querySelector('#cmp-pn .cmp-tmenu'); return m.lastElementChild.getBoundingClientRect().bottom <= m.getBoundingClientRect().bottom + 1; });
        check(`M3 ${w}×${h}：中で送れて、× は見えたまま・最後まで届く`, centered(q) && q.scroll && q.x && last, JSON.stringify({ q, last }));
        await shot(page, `sp-mats-popup-${w}x${h}`);
      }
      await page.setViewportSize(SP); await page.waitForTimeout(900);
      if (await page.isVisible('#cmp-pn .cmp-tmenu')) await closeSheet(page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(800);   /* パネルを閉じて本文の面へ */
      await page.click('.cmp-mat-b'); await page.waitForTimeout(400);
      const rd = await popup(page);
      check('M4 「読むもの」は下からのシートのまま', !!rd && rd.title === '読むもの' && rd.b === 0 && rd.l === 0 && rd.r === 0, JSON.stringify(rd));
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await page.click('.cmp-place-b'); await page.waitForTimeout(500);
      const pk = await page.evaluate(() => { const r = document.querySelector('#cmp-place .cmp-sheet-p').getBoundingClientRect(); return { l: r.left, b: innerHeight - r.bottom, w: r.width, W: innerWidth }; });
      check('M4 箇所のシートは下からのまま', pk.l === 0 && pk.b === 0 && pk.w === pk.W, JSON.stringify(pk));
      errors.push(...page.errors); await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, base + '/prep/gen/1-1-5');
      await openTab(page, 'cmp'); await ready(page); await openSheet(page);
      const p = await popup(page);
      check('M5 旧約の「比較する翻訳」も中央のポップアップ', centered(p) && p.title === '比較する翻訳' && p.bg && p.under, JSON.stringify(p));
      errors.push(...page.errors); await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { vp: PC });
      if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="text"] .cmp-itab[data-itab="cmp"]');
      const r = await page.evaluate(() => { const m = document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu'); return { cls: m.className, pos: getComputedStyle(m).position, tf: getComputedStyle(m).transform, bg: !!m.parentElement.querySelector('.cmp-sheet-bg') }; });
      check('M5 PC は本文の面のメニューのまま（ポップアップの指定・背景は無い）', r.cls === 'cmp-tmenu' && r.pos !== 'fixed' && r.tf === 'none' && !r.bg, JSON.stringify(r));
      errors.push(...page.errors); await ctx.close();
    }
  } finally {
    await browser.close(); srv.close();
  }
  check('ページのエラーなし', errors.length === 0, errors.join(' | '));
  const ng = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
