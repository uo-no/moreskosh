#!/usr/bin/env node
/**
 * verify-prep-mat-zone.cjs — FishGate の節の材料（並行箇所・相互参照・本文の違い）のブラウザ検証（キュー #726。#775 で置き場所がパネルに替わった）
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   #775：本文の下の「節の材料の置き場所」（.cmp-mz）と境目のドラッグ（旧 Z2）は廃止。並行箇所・相互参照は切り替えの帯の「関連」に出す
 *   （高さのドラッグ・払う・キーボードは verify-prep-mobile-panel.cjs の P4）。
 *   Z1. スマホ（390×844）の「関連」：見出し「並行箇所」「相互参照」（折りたたみではない）とカード（箇所名・＋ 記録する）。本文・比較の中には続けない
 *   Z3. 相互参照は選んでいる節に追随する（比較で次の頁へ送ると、「関連」の見出しの節が替わる）
 *   Z4. 本文の違い：比較ではその節の頁の翻訳の一覧の上に「本文の違い」（#898）。本文の下（末尾の注釈）には出さない。
 *       本文（読む）では違いのある節の番号の横に「*」（#889）だけ。印を押すと比較のその節の頁が開き、「本文の違い」が見える
 *   Z5. 記録する導線：カードの「＋ 記録する」が残り、保存すると記録される
 *   Z6. 本文の最後の行は帯の上で終わる（帯に隠れない）
 *   Z7. 旧約の箇所（スマホ）でも同じ
 *   Z8. PC（1280×900）：従来どおり（本文の下に本文の違いの注釈、印は無い）。材料の一覧に休眠の訳（Karl XII・RVR1909）は出ない（仕様追加）。
 *       保存済みの構成で選んでいるものは外せるよう一覧に残る
 *   あわせて：ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-mat-zone.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { openTab, closeTab } = require('./lib/prep-mobile-nav.cjs');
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
    return route.fulfill(json(200, []));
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
(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    /* ───── Z1〜Z5：スマホの1節ずつ（マルコ 1:1–8。1:1 に本文の違い、並行箇所・相互参照あり）───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/mrk/1-1-8');
      await openTab(page, 'xref');
      await page.waitForSelector('#cmp-pn .cmp-xr-ref .cmp-link-i', { timeout: 15000 }).catch(() => {});
      /* #896：見出し2つの代わりに、切り替えの行（件数と、相互参照の節） */
      const heads = () => page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-relsw-b')].map((b) => b.getAttribute('aria-label')));
      const z1 = await page.evaluate(() => {
        const li = [...document.querySelectorAll('#cmp-pn .cmp-xr-pl .cmp-link-i')];
        return { details: document.querySelectorAll('#cmp-pn .cmp-xr details').length, n: li.length, card: !!li[0] && !!li[0].querySelector('.cmp-link-go') && !!li[0].querySelector('.cmp-link-rec'), xr: document.querySelectorAll('#cmp-pn .cmp-xr-ref .cmp-link-i').length,
          mz: document.querySelectorAll('.cmp-mz').length, inBody: document.querySelectorAll('#cmp-main > .cmp-pane :is(.cmp-pl-note, .cmp-xr-sec, .cmp-na28-note)').length };
      });
      const h1 = await heads();
      check('Z1 「関連」に切り替え「並行箇所」「相互参照」（折りたたみではない）とカード（箇所名・＋ 記録する）', h1.length === 2 && /^並行箇所 \d+件$/.test(h1[0]) && /^相互参照 \d+件（1節）$/.test(h1[1]) && z1.details === 0 && z1.n >= 2 && z1.card && z1.xr >= 2, JSON.stringify({ h1, z1 }));
      check('Z1 本文の下には並行箇所・相互参照・本文の違いを続けない（置き場所も無い）', z1.inBody === 0 && z1.mz === 0, JSON.stringify(z1));
      await shot(page, 'sp-xref');

      /* Z5：記録する */
      const rec = page.locator('#cmp-pn .cmp-xr-pl .cmp-link-rec').first();
      const before = await rec.evaluate((b2) => ({ dis: b2.disabled, t: b2.textContent }));
      await rec.click(); await saveSheet(page);
      await page.waitForTimeout(800);
      const recAfter = await page.evaluate(() => ({ t: document.querySelector('#cmp-pn .cmp-xr-pl .cmp-link-rec').textContent, toast: (document.querySelector('.cmp-toast') || {}).textContent || '' }));
      check('Z5 カードの「＋ 記録する」が残り、保存すると記録される', !before.dis && before.t === '＋ 記録する' && recAfter.t === '記録済み・メモを足す' && /を記録しました/.test(recAfter.toast), JSON.stringify({ before, recAfter }));

      /* Z3：相互参照は選んでいる節 */
      await openTab(page, 'cmp');
      await ready(page);
      await page.click('#cmp-pn [data-act="pg-next"]');
      await page.waitForFunction(() => window.__compare.state.selVerse === 2, null, { timeout: 5000 }).catch(() => {});
      await openTab(page, 'xref');
      await page.waitForTimeout(800);
      const h2 = await heads();
      check('Z3 比較で次の頁へ送ると、「関連」の相互参照の節が替わる（1節 → 2節）', h2.some((h) => /^相互参照 \d+件（2節）$/.test(h)), JSON.stringify(h2));
      await openTab(page, 'cmp');
      await ready(page);

      /* Z4：本文の違い（1節ずつ） */
      const v1 = await page.evaluate(() => {
        const pages = [...document.querySelectorAll('.cmp-body.cmp-paged > .cmp-page')];
        const p1 = pages.find((p) => p.dataset.v === '1');
        const box = p1 && p1.querySelector(':scope > .cmp-vd-box');
        const rows = p1 ? [...p1.children].map((c) => c.className) : [];
        return { has: !!box, head: box ? box.querySelector('.cmp-vd-h').textContent : '', na28: box ? box.querySelector('.cmp-na28-r').textContent : '', beforeRows: rows.indexOf('cmp-vd-box') >= 0 && rows.indexOf('cmp-vd-box') === rows.indexOf('cmp-verse-b') - 1,
          others: pages.filter((p) => p.dataset.v !== '1' && p.querySelector('.cmp-vd-box')).map((p) => p.dataset.v), noteEnd: !!document.querySelector('.cmp-body .cmp-na28-note') };
      });
      check('Z4 1節ずつ：違いのある節（1:1）の頁の翻訳の一覧の上に「本文の違い」。違いの無い節の頁と本文の末尾には出さない', v1.has && v1.head.startsWith('本文の違い') && /NA28/.test(v1.na28) && v1.beforeRows && !v1.noteEnd && !v1.others.includes('2') && !v1.others.includes('3'), JSON.stringify(v1));

      /* Z4：本文（読む）の印 → 1節ずつのその節 */
      await closeTab(page);
      await ready(page);
      const marks = await page.evaluate(() => {
        const ms = [...document.querySelectorAll('.cmp-body .cmp-vd')];
        const r = ms[0] && ms[0].getBoundingClientRect();
        const hit = (m) => { const c = getComputedStyle(m, '::before'), b = m.getBoundingClientRect(); return { w: b.width - parseFloat(c.left) - parseFloat(c.right), h: b.height - parseFloat(c.top) - parseFloat(c.bottom) }; };
        const star = ms.every((m) => getComputedStyle(m, '::after').content === '"*"' && getComputedStyle(m).backgroundColor === 'rgba(0, 0, 0, 0)' && m.textContent === '');
        return { star, hit: ms[0] ? hit(ms[0]) : null, vs: ms.map((m) => m.dataset.v), prevIsVh: ms.every((m) => m.previousElementSibling && m.previousElementSibling.matches('.cmp-vh')), w: r ? Math.round(r.width) : 0, label: ms[0] ? ms[0].getAttribute('aria-label') : '',
          note: document.querySelectorAll('#cmp-main > .cmp-pane .cmp-na28-note, #cmp-main > .cmp-pane .cmp-vd-box').length };
      });
      check('Z4 本文：違いのある節の番号の横に小さい印だけ（本文の違いの中身は出さない）', marks.vs.includes('1') && !marks.vs.includes('2') && marks.prevIsVh && marks.w <= 12 && marks.note === 0 && /本文の違い/.test(marks.label), JSON.stringify(marks));
      check('Z4 本文：印は丸い点ではなく「*」。押せる範囲は点のとき（30×34px）以上（#889）', marks.star && !!marks.hit && marks.hit.w >= 30 && marks.hit.h >= 34, JSON.stringify({ star: marks.star, hit: marks.hit }));
      await shot(page, 'sp-read-mark');
      await page.click('.cmp-body .cmp-vd[data-v="4"]');
      await ready(page);
      const jump = await page.evaluate(() => {
        const body = document.querySelector('.cmp-body.cmp-paged');
        if (!body) return { paged: false };
        const i = Math.round(body.scrollLeft / body.clientWidth);
        const pg = [...body.querySelectorAll(':scope > .cmp-page')][i];
        const box = pg && pg.querySelector('.cmp-vd-box');
        const br = box && box.getBoundingClientRect(), pr = pg.getBoundingClientRect();
        return { paged: true, v: pg && pg.dataset.v, sel: window.__compare.state.selVerse, tab: document.querySelector('#cmp-pn .cmp-pn-b.on').dataset.pn, box: !!box, seen: !!br && br.top < pr.bottom && br.bottom > pr.top };
      });
      check('Z4 印を押すとパネルの比較のその節（1:4）の頁が開き、「本文の違い」が見える', jump.paged && jump.v === '4' && jump.sel === 4 && jump.tab === 'cmp' && jump.box && jump.seen, JSON.stringify(jump));
      await shot(page, 'sp-compare-vd');

      /* Z6：本文の最後の行は帯の上で終わる */
      await closeTab(page);
      const r6 = await page.evaluate(() => {
        const body = document.querySelector('#cmp-main > .cmp-pane > .cmp-body');
        body.scrollTop = body.scrollHeight;
        return { last: Math.round([...body.querySelectorAll('.cmp-run')].pop().getBoundingClientRect().bottom), band: Math.round(document.querySelector('#cmp-pn').getBoundingClientRect().top) };
      });
      check('Z6 本文の最後の行は帯の上で終わる', r6.last <= r6.band, JSON.stringify(r6));
      await shot(page, 'sp-read');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── Z9：マタイの違いのある節・無い節（#898）───── */
    for (const [ch, v, has] of [[23, 4, true], [24, 16, true], [25, 2, false]]) {
      const { ctx, page } = await open(browser, `${base}/prep/mat/${ch}-${v}`);
      await openTab(page, 'cmp');
      await ready(page);
      const r = await page.evaluate((n) => {
        const pg = document.querySelector(`.cmp-body.cmp-paged > .cmp-page[data-v="${n}"]`);
        const box = pg.querySelector('.cmp-vd-box'), list = pg.querySelector(':scope > .cmp-verse-b');
        const nav = document.querySelector('.cmp-pg-n').getBoundingClientRect(), pr = pg.getBoundingClientRect();
        const br = box && box.getBoundingClientRect();
        return { n: pg.querySelectorAll('.cmp-vd-box').length, inList: list.querySelectorAll('.cmp-vd-box, .cmp-na28').length, under: document.querySelectorAll('.cmp-pane .cmp-na28-note, .cmp-pane .cmp-na28-none').length,
          head: box ? box.querySelector('.cmp-vd-h').textContent : '', order: !!box && nav.bottom <= br.top && br.bottom <= list.getBoundingClientRect().top, seen: !!br && br.top >= pr.top && br.top < pr.bottom, top: pg.scrollTop, wide: !!box && Math.abs(br.width - list.getBoundingClientRect().width) <= 1 };
      }, v);
      check(`Z9 マタイ${ch}:${v}：` + (has ? '送りの行の下・最初の翻訳の上に「本文の違い」（翻訳の下には無い）' : '違いが無い節は欄も空の枠も出さない'),
        has ? r.n === 1 && r.inList === 0 && r.under === 0 && /^本文の違い（\d+件）$/.test(r.head) && r.order && r.seen && r.top === 0 && r.wide : r.n === 0 && r.inList === 0 && r.under === 0, JSON.stringify(r));
      await shot(page, `sp-mat-${ch}-${v}`);
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── Z7：旧約の箇所（スマホ）───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/deu/6-4-9');
      await openTab(page, 'xref');
      await page.waitForSelector('#cmp-pn .cmp-link-i', { timeout: 10000 }).catch(() => {});
      const ot = await page.evaluate(() => ({ heads: [...document.querySelectorAll('#cmp-pn .cmp-relsw-b')].map((h) => h.textContent), inBody: document.querySelectorAll('#cmp-main > .cmp-pane :is(.cmp-pl-note, .cmp-xr-sec)').length }));
      check('Z7 旧約の箇所（申命記 6:4–9）でも「関連」に並行箇所・相互参照', /^並行箇所/.test(ot.heads[0]) && /相互参照/.test(ot.heads[1]) && ot.inBody === 0, JSON.stringify(ot));
      await shot(page, 'sp-ot');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── Z8：PC ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/mrk/1-1-8', { vp: PC });
      await page.waitForSelector('.cmp-body .cmp-vd', { timeout: 10000 }).catch(() => {});
      const pc = await page.evaluate(() => ({ zone: document.querySelectorAll('.cmp-mz').length, na28: document.querySelectorAll('.cmp-body .cmp-na28-note').length, pl: document.querySelectorAll('.cmp-body .cmp-pl-note').length, vd: document.querySelectorAll('.cmp-pane[data-unit="read"] .cmp-vd').length }));
      check('Z8 PC：本文の下には何も付かず、本文の違いは該当節の印 * で示す（スマホと同じ。並行箇所は右の「関連」。#901）', pc.zone === 0 && pc.na28 === 0 && pc.pl === 0 && pc.vd >= 1, JSON.stringify(pc));
      const trs = await page.evaluate(() => { const m = document.querySelector('.cmp-pane .cmp-tmenu'); return m ? [...m.querySelectorAll('input[name="cmp-mat"]')].map((x) => x.value).filter((v) => v.startsWith('tr:')) : []; });
      check('Z8 PC：比べるものの一覧に休眠の訳（Karl XII・RVR1909）は出ない', trs.join() === 'tr:JA1955,tr:BUN,tr:WEB', trs.join());
      await shot(page, 'pc-compare');
      errors.push(...page.errors);
      await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, base + '/prep/mrk/1-1-8', { vp: PC, store: { compare_config_v1: null } });
      await page.evaluate(() => { const k = 'compare_config_v1'; const c = JSON.parse(localStorage.getItem(k) || 'null') || JSON.parse(JSON.stringify(window.__compare.config)); c.mats = ['greek', 'tr:JA1955', 'tr:KARLXII1873']; localStorage.setItem(k, JSON.stringify(c)); });
      await page.reload();
      await ready(page);
      const trs = await page.evaluate(() => { const m = document.querySelector('.cmp-pane .cmp-tmenu'); return m ? [...m.querySelectorAll('input[name="cmp-mat"]')].map((x) => x.value).filter((v) => v.startsWith('tr:')) : []; });
      check('Z8 PC：保存済みの構成で選んでいる休眠の訳（Karl XII）は外せるよう一覧に残り、RVR1909 は出ない', trs.includes('tr:KARLXII1873') && !trs.includes('tr:RVR1909'), trs.join());
      const opts = await page.evaluate(() => { const s = document.querySelector('.cmp-read-sel'); return s ? [...s.options].map((o) => o.value) : null; });
      check('Z8 PC：「○○を読む」のプルダウンにも休眠の訳は出ない', !opts || (!opts.includes('tr:RVR1909') && !opts.includes('tr:KARLXII1873')), JSON.stringify(opts));
      if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane .cmp-itab[data-itab="cmp"]');
      await page.waitForTimeout(300);
      await page.click('.cmp-pane .cmp-tmenu:not([hidden]) [data-act="mats-all-tr"]');
      await page.waitForTimeout(400);
      const mats = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).mats);
      check('Z8 PC：「訳文をすべて選ぶ」は休眠の RVR1909 を足さない', !mats.includes('tr:RVR1909') && mats.includes('tr:BUN') && mats.includes('tr:WEB'), mats.join());
      errors.push(...page.errors);
      await ctx.close();
    }
    check('ページのエラーなし', errors.length === 0, errors.join(' / '));
  } finally {
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
