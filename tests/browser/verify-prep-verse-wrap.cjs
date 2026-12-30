#!/usr/bin/env node
/**
 * verify-prep-verse-wrap.cjs — FishGate 本文：節番号だけが行末に残らないこと（キュー #939）
 *
 * public/ を配信し（lib/pdf-static-server.cjs）、Supabase は模擬する。読み画面の各形（原文・語順・訳文・手元の訳・ヘブライ語）を、
 * 複数の章と複数の幅（PC とスマホ）で開き（ヘブライ語は本人アカウントを模した申命記）、節番号（.cmp-vh-in・.red-vn）ごとに、その直後の最初の文字（語順は最初の語チップ）が
 * 番号と同じ行にあることを測る。番号の後ろで折り返していれば FAIL。
 *
 * 実行：node tests/browser/verify-prep-verse-wrap.cjs  （SHOTS=<dir> でスクリーンショット）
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
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const WIDTHS = [320, 344, 360, 375, 390, 414, 430, 540, 1280];
const PLACES = ['mat/25', 'rom/8', 'jhn/1', 'deu/3', 'psa/51'];
const HEB_PLACES = ['deu/3', 'deu/13', 'deu/32'];   /* deu/13 は日本語訳とヘブライ語の節番号がずれる章 */
const DIST = path.resolve(__dirname, '..', '..', 'hebrew', 'dist', 'DEU');
/* 読むもの（cfg.read）。旧約の箇所では使えない形は画面が切り替える */
const READS = ['greek', 'wo', 'tr:JA1955', 'tr:WEB', 'mine', 'heb'];
const MINE = '自分の訳';

async function open(browser, width, read, place) {
  const [book, ch] = place.split('/');
  const mob = width < 900;
  const ctx = await browser.newContext(Object.assign({ viewport: { width, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/red_edition_access') return route.fulfill(json(200, [{ user_id: 'owner' }]));
    if (p === '/rest/v1/rpc/has_red_edition_access') return route.fulfill(json(200, true));
    const obj = /\/storage\/v1\/object\/red-edition\/(.+)$/.exec(p);
    if (obj) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(DIST, path.basename(obj[1])), 'utf8') });
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    return route.fulfill(json(200, /prep_workspaces/.test(route.request().url()) ? null : []));
  });
  const sel = read === 'mine' ? 'mine:' + MINE : read;
  const verses = {};
  for (let v = 1; v <= 60; v++) verses[String(v)] = 'そして彼らは言った、これは手元の訳の本文です。' + 'あ'.repeat(v % 7);
  await ctx.addInitScript(({ key, s, store }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, JSON.stringify(v));
    const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
    localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); localStorage.setItem('prep_hint_rednote_done_v1', '1');
  }, { key: STORAGE_KEY, s: sessionJson(), store: {
    compare_config_v1: { read: read === 'heb' ? 'greek' : sel, rv: 666, uiv: 901 },
    compare_ot_read_v1: ['greek', 'wo', 'heb'].includes(read) ? 'heb' : sel,
    compare_texts_v2: { [`${book.toUpperCase()}.${ch}`]: { entries: [{ label: MINE, verses }], set: [MINE] } },
  } });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  const srvUrl = open.base;
  await page.goto(`${srvUrl}/prep/${place}`);
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}

/* 番号ごとに、直後の最初の文字（語順は最初の語チップ）の行が番号の行と重なるかを測る。戻り値は行末に残った番号の一覧 */
const measure = (page) => page.evaluate(() => {
  const marks = [...document.querySelectorAll('#cmp-main .cmp-vh-in, #cmp-main .red-vn')].filter((x) => x.getClientRects().length);
  const bad = [];
  for (const m of marks) {
    const box = m.closest('.cmp-run, .red-v');
    const a = m.getBoundingClientRect();
    let next = null;
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    w.currentNode = m;
    let n = w.nextNode();
    while (n && m.contains(n)) n = w.nextNode();
    for (; n; n = w.nextNode()) {
      if (n.nodeType === 1) { if (n.matches('.wlv-chip') && n.getClientRects().length) { next = n.getClientRects()[0]; break; } continue; }
      if (n.parentElement.closest('.cmp-vh-in, .cmp-vd, .red-vn, .wlv-chip, .cmp-mine-span')) continue;
      const i = n.data.search(/\S/);
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
      next = r.getClientRects()[0]; break;
    }
    if (next && (next.top > a.bottom - 2 || next.bottom < a.top + 2)) bad.push(m.textContent.trim().slice(0, 12));
  }
  return { n: marks.length, bad, overX: document.documentElement.scrollWidth - innerWidth };
});

(async () => {
  const srv = await serve();
  open.base = srv.url || `http://127.0.0.1:${srv.address ? srv.address().port : srv.port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const read of READS) {
      for (const width of WIDTHS) {
        let total = 0, over = 0; const bad = [];
        for (const place of (read === 'heb' ? HEB_PLACES : PLACES)) {
          const { ctx, page } = await open(browser, width, read, place);
          const r = await measure(page);
          total += r.n; over = Math.max(over, r.overX);
          if (r.bad.length) bad.push(`${place}:${r.bad.join(',')}`);
          if (SHOTS && place === 'mat/25' && (width === 390 || width === 1280)) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${read.replace(':', '-')}-${width}.png`) }); }
          errors.push(...page.errors);
          await ctx.close();
        }
        check(`${read} 幅${width}：行末に残る節番号なし（番号 ${total} 個）`, !bad.length, bad.join(' / '));
        check(`${read} 幅${width}：横にはみ出さない`, over <= 0, String(over));
      }
    }
    check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    if (srv.close) srv.close();
  }
  const ng = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})();
