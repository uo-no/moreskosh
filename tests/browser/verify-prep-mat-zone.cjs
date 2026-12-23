#!/usr/bin/env node
/**
 * verify-prep-mat-zone.cjs — FishGate 節の材料の置き場所（キュー #726）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   Z1. スマホ（390×844）の1節ずつ：本文の面の下に別の領域（.cmp-mz）。中は見出し「並行箇所」「相互参照」（折りたたみではない）。
 *       カードは今の形（箇所名・＋ 記録する）のまま横に並び、横スクロールで選べる（スクロールバーなし）。本文の下には並行箇所・相互参照を続けない
 *   Z2. 境目：上下にドラッグで配分が変わる。下へ寄せると見出しの帯（件数の1行）だけ残る（本文側は広がる）。
 *       上へ寄せても本文は消えない（最小の高さが残る）。押すと見出しだけ⇄元の高さ。高さは端末に残る（再読み込み後も同じ）。キーボード（↑↓）でも動く
 *   Z3. 相互参照は今の頁の節に追随する（1節ずつで次の頁へ送ると見出しの節が替わる）
 *   Z4. 本文の違い：1節ずつではその節の頁の本文の行の下に「本文の違い」。本文の下（末尾の注釈）には出さない。
 *       本文（読む）では違いのある節の番号の横に小さい印だけ。印を押すと1節ずつのその節の頁が開き、「本文の違い」が見える
 *   Z5. 記録する導線：カードの「＋ 記録する」が残り、押すと記録される
 *   Z6. 本文（読む）でも同じ領域が出て、本文の最後の行は領域の上で終わる（ピルに隠れない）
 *   Z7. 旧約の箇所（スマホ）でも同じ領域
 *   Z8. PC（1280×900）：従来どおり（本文の下に本文の違い・並行箇所の注釈、領域・印は無い）。材料の一覧に休眠の訳（Karl XII・RVR1909）は出ない（仕様追加）。
 *       保存済みの構成で選んでいるものは外せるよう一覧に残る
 *   あわせて：ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-mat-zone.cjs  （SHOTS=<dir> でスクリーンショットを保存）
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
const zoneInfo = (page) => page.evaluate(() => {
  const z = document.querySelector('.cmp-pane > .cmp-mz');
  if (!z) return null;
  const bar = z.querySelector('.cmp-mz-bar').getBoundingClientRect();
  const pill = document.querySelector('.cmp-pill-h');
  const pr = pill && getComputedStyle(pill).display !== 'none' ? pill.getBoundingClientRect() : null;
  const body = document.querySelector('.cmp-pane:has(> .cmp-mz) > .cmp-body').getBoundingClientRect();
  return {
    h: parseFloat(z.style.getPropertyValue('--mz-h')), barTop: Math.round(bar.top), barBottom: Math.round(bar.bottom), pillTop: pr ? Math.round(pr.top) : null,
    bodyH: Math.round(body.height), bodyBottom: Math.round(body.bottom), sum: z.querySelector('.cmp-mz-sum').textContent, min: z.classList.contains('is-min'),
  };
});
/* 境目をドラッグ（マウスの押す・動かす・離す＝pointer の一連） */
async function dragBar(page, dy) {
  const b = await page.locator('.cmp-mz-bar').boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x, y + (dy * i) / 8);
  await page.mouse.up();
  await page.waitForTimeout(200);
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    /* ───── Z1〜Z5：スマホの1節ずつ（マルコ 1:1–8。1:1 に本文の違い、並行箇所・相互参照あり）───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/mrk/1-1-8', { store: { prep_mz_h_v1: '200' } });
      const z1 = await page.evaluate(() => {
        const z = document.querySelector('.cmp-pane > .cmp-mz');
        const pane = z && z.parentElement;
        const body = pane && pane.querySelector(':scope > .cmp-body');
        const heads = z ? [...z.querySelectorAll('.cmp-mz-h')].map((h) => ({ tag: h.tagName, t: h.firstChild.textContent })) : [];
        return {
          zone: !!z, after: !!(z && z.previousElementSibling === body), heads, details: z ? z.querySelectorAll('details').length : -1,
          inBody: body ? body.querySelectorAll('.cmp-pl-note, .cmp-xr-sec, .cmp-na28-note, .cmp-page-x').length : -1,
          paged: !!(body && body.classList.contains('cmp-paged')),
        };
      });
      check('Z1 1節ずつ：本文の面の下に別の領域があり、見出しは「並行箇所」「相互参照」（折りたたみではない）', z1.zone && z1.after && z1.paged && z1.heads.map((h) => h.tag + ':' + h.t).join() === 'H3:並行箇所,H3:相互参照' && z1.details === 0, JSON.stringify(z1));
      check('Z1 本文の下（末尾の注釈の頁）には並行箇所・相互参照・本文の違いを続けない', z1.inBody === 0, JSON.stringify(z1));
      const row = await page.evaluate(() => {
        const ol = document.querySelector('.cmp-mz-pl .cmp-link-list');
        const li = [...ol.querySelectorAll(':scope > .cmp-link-i')];
        const tops = li.slice(0, 3).map((e) => Math.round(e.getBoundingClientRect().top));
        const cs = getComputedStyle(ol);
        const before = ol.scrollLeft;
        ol.scrollLeft = 400;
        const moved = ol.scrollLeft > before;
        ol.scrollLeft = 0;
        return { n: li.length, sameRow: tops.every((t) => t === tops[0]), ox: cs.overflowX, sbw: cs.scrollbarWidth, wide: ol.scrollWidth > ol.clientWidth, moved,
          card: !!li[0].querySelector('.cmp-link-go') && !!li[0].querySelector('.cmp-link-rec'), xr: document.querySelectorAll('.cmp-mz-xr .cmp-link-list > .cmp-link-i').length };
      });
      check('Z1 カード（箇所名・＋ 記録する）は横に並び、横スクロールで選べる（スクロールバーなし）', row.n >= 2 && row.sameRow && row.ox === 'auto' && row.sbw === 'none' && row.wide && row.moved && row.card && row.xr >= 2, JSON.stringify(row));
      await shot(page, 'sp-compare');

      /* Z2：境目 */
      const a = await zoneInfo(page);
      check('Z2 既定（保存 200px）：境目の帯はピルの上に見えている', a && a.h === 200 && a.barBottom <= a.pillTop && /並行箇所 \d+・相互参照 \d+/.test(a.sum), JSON.stringify(a));
      await dragBar(page, -150);
      const b = await zoneInfo(page);
      check('Z2 境目を上へドラッグすると領域が広がり、本文が狭まる', b.h >= a.h + 120 && b.bodyH <= a.bodyH - 120, `${a.h}→${b.h} / 本文 ${a.bodyH}→${b.bodyH}`);
      await dragBar(page, -900);
      const c = await zoneInfo(page);
      check('Z2 上へ寄せきっても本文は消えない（96px 以上残る）', c.bodyH >= 96 && c.barTop >= 96, JSON.stringify(c));
      await dragBar(page, 1200);
      const d = await zoneInfo(page);
      const sumVisible = await page.evaluate(() => { const r = document.querySelector('.cmp-mz-sum').getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('.cmp-mz-bar')); });
      check('Z2 下へ寄せきると見出しの帯（件数の1行）だけが残り、本文側が広がる', d.min && d.h === 44 && d.barBottom <= d.pillTop && sumVisible && d.bodyH > a.bodyH + 100, JSON.stringify(d));
      await shot(page, 'sp-compare-min');
      await page.click('.cmp-mz-bar');
      await page.waitForTimeout(200);
      const e = await zoneInfo(page);
      check('Z2 境目を押すと元の高さへ戻る（見出しだけ⇄元の高さ）', !e.min && e.h > 44, JSON.stringify(e));
      await page.click('.cmp-mz-bar');
      await page.waitForTimeout(200);
      const f = await zoneInfo(page);
      check('Z2 もう一度押すと見出しだけ', f.min && f.h === 44, JSON.stringify(f));
      await page.focus('.cmp-mz-bar');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(150);
      const g = await zoneInfo(page);
      const aria = await page.evaluate(() => { const b2 = document.querySelector('.cmp-mz-bar'); return { role: b2.getAttribute('role'), now: b2.getAttribute('aria-valuenow'), tab: b2.tabIndex }; });
      check('Z2 キーボード（↑）でも広がる（role=separator・aria-valuenow）', g.h === 44 + 96 && aria.role === 'separator' && aria.now === '140' && aria.tab === 0, JSON.stringify({ g, aria }));
      await page.reload();
      await ready(page);
      const h2 = await zoneInfo(page);
      check('Z2 高さは端末に残る（再読み込み後も同じ）', h2 && h2.h === 140, JSON.stringify(h2));
      await page.evaluate(() => { const z = document.querySelector('.cmp-mz-bar'); z.focus(); });
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(150);

      /* Z3：相互参照は今の頁の節 */
      const x1 = await page.evaluate(() => document.querySelector('.cmp-mz-xr .cmp-mz-at').textContent);
      await page.click('.cmp-pill-h [data-act="pg-next"]');
      await page.waitForFunction(() => window.__compare.state.selVerse === 2, null, { timeout: 5000 }).catch(() => {});
      await page.waitForFunction(() => { const e = document.querySelector('.cmp-mz-xr .cmp-mz-at'); return e && e.textContent === '2節'; }, null, { timeout: 8000 }).catch(() => {});
      const x2 = await page.evaluate(() => ({ at: document.querySelector('.cmp-mz-xr .cmp-mz-at').textContent, sum: document.querySelector('.cmp-mz-sum').textContent, n: document.querySelector('.cmp-mz-xr .cmp-mz-n').textContent }));
      check('Z3 1節ずつで次の頁へ送ると、相互参照の見出しの節が替わる（1節 → 2節）', x1 === '1節' && x2.at === '2節' && x2.sum.includes('相互参照 ' + x2.n.replace(/[^\d]/g, '')), JSON.stringify({ x1, x2 }));
      await page.click('.cmp-pill-h [data-act="pg-prev"]');
      await page.waitForTimeout(800);

      /* Z4：本文の違い（1節ずつ） */
      const v1 = await page.evaluate(() => {
        const pages = [...document.querySelectorAll('.cmp-body.cmp-paged > .cmp-page')];
        const p1 = pages.find((p) => p.dataset.v === '1');
        const box = p1 && p1.querySelector(':scope > .cmp-vd-box');
        const rows = p1 ? [...p1.children].map((c) => c.className) : [];
        return { has: !!box, head: box ? box.querySelector('.cmp-vd-h').textContent : '', na28: box ? box.querySelector('.cmp-na28-r').textContent : '', afterRows: rows.indexOf('cmp-vd-box') > rows.indexOf('cmp-verse-b'),
          others: pages.filter((p) => p.dataset.v !== '1' && p.querySelector('.cmp-vd-box')).map((p) => p.dataset.v), noteEnd: !!document.querySelector('.cmp-body .cmp-na28-note') };
      });
      check('Z4 1節ずつ：違いのある節（1:1）の頁の本文の行の下に「本文の違い」。違いの無い節の頁と本文の末尾には出さない', v1.has && v1.head.startsWith('本文の違い') && /NA28/.test(v1.na28) && v1.afterRows && !v1.noteEnd && !v1.others.includes('2') && !v1.others.includes('3'), JSON.stringify(v1));

      /* Z5：記録する */
      const rec = page.locator('.cmp-mz-pl .cmp-link-rec').first();
      const before = await rec.evaluate((b2) => ({ dis: b2.disabled, t: b2.textContent }));
      await rec.evaluate((b2) => b2.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      await rec.click();
      await page.waitForTimeout(800);
      const recAfter = await page.evaluate(() => ({ t: document.querySelector('.cmp-mz-pl .cmp-link-rec').textContent, toast: (document.querySelector('.cmp-toast') || {}).textContent || '' }));
      check('Z5 カードの「＋ 記録する」が残り、押すと記録される', !before.dis && before.t === '＋ 記録する' && recAfter.t === '記録しました' && /を記録しました/.test(recAfter.toast), JSON.stringify({ before, recAfter }));

      /* Z4：本文（読む）の印 → 1節ずつのその節 */
      await page.click('.cmp-pill-h .cmp-rtab[data-rtab="read"]');
      await ready(page);
      const marks = await page.evaluate(() => {
        const ms = [...document.querySelectorAll('.cmp-body .cmp-vd')];
        const r = ms[0] && ms[0].getBoundingClientRect();
        return { vs: ms.map((m) => m.dataset.v), prevIsVh: ms.every((m) => m.previousElementSibling && m.previousElementSibling.matches('.cmp-vh')), w: r ? Math.round(r.width) : 0, label: ms[0] ? ms[0].getAttribute('aria-label') : '',
          note: document.querySelectorAll('.cmp-body .cmp-na28-note, .cmp-body .cmp-vd-box').length };
      });
      check('Z4 本文：違いのある節の番号の横に小さい印だけ（本文の違いの中身は出さない）', marks.vs.includes('1') && !marks.vs.includes('2') && marks.prevIsVh && marks.w <= 12 && marks.note === 0 && /本文の違い/.test(marks.label), JSON.stringify(marks));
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
        return { paged: true, v: pg && pg.dataset.v, sel: window.__compare.state.selVerse, tab: document.querySelector('.cmp-pill-h .cmp-rtab.on').dataset.rtab, box: !!box, seen: !!br && br.top < pr.bottom && br.bottom > pr.top };
      });
      check('Z4 印を押すと1節ずつのその節（1:4）の頁が開き、「本文の違い」が見える', jump.paged && jump.v === '4' && jump.sel === 4 && jump.tab === 'text' && jump.box && jump.seen, JSON.stringify(jump));
      await shot(page, 'sp-compare-vd');

      /* Z6：本文（読む）でも同じ領域。最後の行は領域の上で終わる */
      await page.click('.cmp-pill-h .cmp-rtab[data-rtab="read"]');
      await ready(page);
      const r6 = await page.evaluate(() => {
        const body = document.querySelector('.cmp-pane:has(> .cmp-mz) > .cmp-body');
        if (!body) return null;
        body.scrollTop = body.scrollHeight;
        const last = body.querySelector('.cmp-run').getBoundingClientRect();
        const z = document.querySelector('.cmp-mz').getBoundingClientRect();
        return { last: Math.round(last.bottom), zoneTop: Math.round(z.top), heads: [...document.querySelectorAll('.cmp-mz-h')].length };
      });
      check('Z6 本文（読む）でも同じ領域が出て、本文の最後の行は領域の上で終わる', r6 && r6.heads === 2 && r6.last <= r6.zoneTop, JSON.stringify(r6));
      await shot(page, 'sp-read');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── Z7：旧約の箇所（スマホ）───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/deu/6-4-9');
      await page.waitForSelector('.cmp-pane > .cmp-mz', { timeout: 10000 }).catch(() => {});
      const ot = await page.evaluate(() => ({ zone: !!document.querySelector('.cmp-pane > .cmp-mz'), heads: [...document.querySelectorAll('.cmp-mz-h')].map((h) => h.firstChild.textContent), inBody: document.querySelectorAll('.cmp-body .cmp-pl-note, .cmp-body .cmp-xr-sec').length }));
      check('Z7 旧約の箇所（申命記 6:4–9）でも同じ領域（並行箇所・相互参照）', ot.zone && ot.heads.join() === '並行箇所,相互参照' && ot.inBody === 0, JSON.stringify(ot));
      await shot(page, 'sp-ot');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── Z8：PC ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/mrk/1-1-8', { vp: PC });
      await page.waitForSelector('.cmp-body .cmp-pl-note', { timeout: 10000 }).catch(() => {});
      const pc = await page.evaluate(() => ({ zone: document.querySelectorAll('.cmp-mz').length, na28: document.querySelectorAll('.cmp-body .cmp-na28-note').length, pl: document.querySelectorAll('.cmp-body .cmp-pl-note details').length, vd: document.querySelectorAll('.cmp-vd, .cmp-vd-box').length }));
      check('Z8 PC：本文の下は本文の違いの注釈だけ（並行箇所は「関連箇所」のタブへ。#771）。領域・印は無い', pc.zone === 0 && pc.na28 >= 1 && pc.pl === 0 && pc.vd === 0, JSON.stringify(pc));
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
      await page.click('.cmp-pane .cmp-tmenu-b');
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
