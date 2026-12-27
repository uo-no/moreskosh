#!/usr/bin/env node
/**
 * verify-prep-device-check.cjs — FishGate 実機確認の残り（キュー #869）のブラウザ検証
 *
 *   D1. はじめの3問の答えが、既存のアカウント（使える状態）のログインでも捨てられず、完成画面で見せた形（日本語＋英語＝1節ずつの比較）で開く。
 *       設定の保存先が「アカウント」で保存済みの並びがある人には、変えるかを聞いてから（変える・変えない）。保存済みを無言で変えない
 *   D3. 「語を押すと…」の案内は、押せる語（原文と、#876 から口語訳・WEB）が出ているときだけ
 *   D4. 質問2・3は、選ばないまま進もうとしたときにだけ知らせが出る
 *   D5. 「＋N節にメモ」が本文に重ならない（閉じた帯・パネルを開いたとき。390幅・320幅）
 *   D6. 相互参照で移った先で、戻るボタンと今の箇所が画面の上に出る。戻るは1つだけ
 *   A1. 最初に開いた箇所は残した箇所に入る。移った先は押したときだけ。×で外した後に読み込み直しても戻らない
 *   A2. 「手元の訳」：読むもの・比較する翻訳の両シートに見出し1つ・持ち込みのボタン1つ
 *   A3. 言語のタブ：構成の言語が並ぶ・押すと切り替わる・×で消える・最後の1つは消せない・シートで選ぶと足される・多いと横スクロール・旧約も同じ
 *
 * 実行：node tests/browser/verify-prep-device-check.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openTab, closeTab } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 }, SMALL = { width: 320, height: 568 }, PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const errors = [];

/* remote：アカウントに保存済みの構成（null＝無い）。puts に書き込みを控える */
async function context(browser, { vp = SP, store = {}, remote = null, hint = false } = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: vp, serviceWorkers: 'block' }, vp === PC ? {} : { hasTouch: true, isMobile: true }));
  ctx.puts = [];
  await ctx.route(SB + '/**', (route) => {
    const req = route.request(), p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') {
      if (req.method() === 'GET') return route.fulfill(remote ? json(200, req.headers().accept.includes('object') ? { key: 'prep.compare_config', value: remote, updated_at: '2026-01-01T00:00:00Z' } : [{ key: 'prep.compare_config', value: remote, updated_at: '2026-01-01T00:00:00Z' }]) : json(200, []));
      const b = JSON.parse(req.postData()); ctx.puts.push(b); remote = b.value;
      return route.fulfill(json(200, { key: b.key, updated_at: '2026-01-02T00:00:00Z' }));
    }
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s, st, h }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      if (!h) localStorage.setItem('prep_hint_flow_done_v1', '1');
      for (const [k, v] of Object.entries(st)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), st: store, h: hint });
  return ctx;
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(700);
}
async function open(browser, url, opt) {
  const ctx = await context(browser, opt);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  if (/\/prep\/(?!start)/.test(url)) await ready(page);
  return { ctx, page };
}
const cfg = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1') || 'null'));
const tabs = (page) => page.evaluate(() => {
  const row = document.querySelector('.cmp-main > .cmp-pane .cmp-ltabs'); if (!row) return null;
  const all = [...row.querySelectorAll('.cmp-ltab')], c = row.querySelector('.is-cur'), a = row.getBoundingClientRect(), b = c && c.getBoundingClientRect();
  return { k: all.map((x) => x.querySelector('.cmp-ltab-b').dataset.k), n: all.map((x) => x.querySelector('.cmp-ltab-n').textContent), cur: c && c.querySelector('.cmp-ltab-b').dataset.k, sub: (row.querySelector('.cmp-ltab-s') || {}).textContent || '', x: row.querySelectorAll('.cmp-ltab-x').length, scroll: row.scrollWidth > row.clientWidth + 1, curIn: !!b && b.left >= a.left - 1 && b.right <= a.right + 1, minH: Math.min(...[...row.querySelectorAll('button')].map((x) => x.getBoundingClientRect().height)) };
});
const tab = async (page, k, x) => { await page.click(`.cmp-main > .cmp-pane .cmp-ltab-${x ? 'x' : 'b'}[data-k="${k}"]`); await page.waitForTimeout(700); };
const bodyText = (page) => page.evaluate(() => document.querySelector('.cmp-main > .cmp-pane > .cmp-body').textContent);
const R = '.cmp-main > .cmp-pane .cmp-pane-h';
const chips = (page) => page.evaluate(() => ({ c: [...document.querySelectorAll('#cmp-chips .cmp-chip-b')].map((x) => x.textContent), keep: (document.querySelector('#cmp-chips .cmp-chip-keep') || {}).textContent || '' }));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
/* メモのボタンと本文の面・帯・パネル・ナビの重なり */
const memo = (page) => page.evaluate(() => {
  const r = (q) => { const x = document.querySelector(q); return x && x.offsetParent !== null || (x && getComputedStyle(x).position === 'fixed') ? x.getBoundingClientRect() : null; };
  const hit = (a, b) => !!a && !!b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const f = r('.cmp-main > .cmp-pane > .cmp-memofab'), b = r('.cmp-main > .cmp-pane > .cmp-body');
  return { f: !!f && f.height > 0, t: (document.querySelector('.cmp-memofab') || {}).textContent, body: hit(f, b), pn: hit(f, r('#cmp-pn')), nav: hit(f, r('#cmp-mnav')), bodyH: b && Math.round(b.height), in: !!f && f.top >= 0 && f.bottom <= innerHeight };
});

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    /* ── D4：未選択の知らせ ── */
    let start;   /* 回答の後の端末内の保存（この後の D1 で使う） */
    {
      const ctx = await browser.newContext({ viewport: SP, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
      const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/prep/start'); await page.waitForSelector('#st-q1:not([hidden])');
      await page.locator('input[name=lang][value=en]').check();
      await page.locator('input[name=lang][value=grc]').uncheck();
      await page.click('#st-next');
      const m = (n) => page.evaluate((k) => { const x = document.getElementById(`st-q${k}-msg`); return x.hidden || !x.offsetParent ? '' : x.textContent; }, n);
      for (const [n, name, v] of [[2, 'imp', 'later'], [3, 'side', 'tool']]) {
        await page.waitForSelector(`#st-q${n}:not([hidden])`);
        const a = await m(n);
        await shot(page, `d4-q${n}`);
        await page.click('#st-next');
        const b = await m(n), still = await page.isVisible(`#st-q${n}`);
        await page.locator(`input[name=${name}][value=${v}]`).check();
        const c = await m(n);
        check(`D4 質問${n}：開いた直後は知らせなし → 未選択で「次へ」を押すと出て進まない → 選ぶと消える`, a === '' && /選んでください/.test(b) && still && c === '', JSON.stringify([a, b, still, c]));
        await page.click('#st-next');
      }
      await page.waitForSelector('#st-done:not([hidden])');
      await shot(page, 'd1-done');
      check('D1 日本語＋英語：完成画面が約束する形は「1節ずつの比較」', /1節ずつ/.test(await page.textContent('#st-done')), (await page.textContent('#st-done')).replace(/\s+/g, ' ').slice(0, 160));
      start = await page.evaluate(() => Object.fromEntries(['prep_start_answers_v1', 'compare_config_v1', 'prep_start_reg_v1'].map((k) => [k, localStorage.getItem(k)]).filter((x) => x[1])));
      check('D1 回答の言語が、構成のタブに入る（口語訳・WEB）', JSON.stringify(JSON.parse(start.compare_config_v1).tabs) === '["tr:JA1955","tr:WEB"]', start.compare_config_v1.slice(0, 200));
      await ctx.close();
    }
    const toWs = (page) => page.waitForURL(/\/prep\/[a-z0-9]+\/\d/, { timeout: 20000 }).then(() => ready(page));
    /* ── D1：既存のアカウントでログインして戻った ── */
    {
      const { ctx, page } = await open(browser, base + '/prep/start', { store: start });
      await toWs(page);
      const s = await page.evaluate(() => ({ p: window.__compare.state.panel, open: !!document.querySelector('#cmp-pn.is-open .cmp-paged'), h: location.hash, a: localStorage.getItem('prep_start_answers_v1') }));
      const t = await tabs(page);
      check('D1 既存のアカウント（保存先＝この端末）：dashboard へ送られず、比較を開いた形で始まる', s.p === 'cmp' && s.open && s.a === null, JSON.stringify([page.url(), s]));
      check('D1 本文は口語訳、タブは口語訳・WEB', t.k.join() === 'tr:JA1955,tr:WEB' && t.cur === 'tr:JA1955', JSON.stringify(t));
      const rows = await page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-verse[data-v="1"] .cmp-tr')].map((x) => [x.dataset.code, x.textContent]));
      check('D1 日本語＋英語：比較に口語訳と WEB の両方の本文が並ぶ', JSON.stringify(rows.map((x) => x[0]).filter((x) => x === 'JA1955' || x === 'WEB')) === '["JA1955","WEB"]' && rows.some((x) => x[0] === 'WEB' && /In the beginning/.test(x[1])), JSON.stringify(rows));
      await shot(page, 'd1-workspace');
      await page.reload(); await ready(page);
      check('D1 読み込み直しでは比較を開き直さない（最初の1回だけ）', s.h === '' && await page.evaluate(() => window.__compare.state.panel === null), s.h);
      await ctx.close();
    }
    const saved = { v: 1, mats: ['greek', 'wo'], read: 'greek', layout: 'single', panes: ['read'], tabs: ['greek'] };
    for (const [id, name] of [['yes', '変える'], ['no', '変えない']]) {
      const { ctx, page } = await open(browser, base + '/prep/start', { store: Object.assign({ acct_save_target_v1: { prep: 'account' } }, start), remote: saved });
      await page.waitForSelector('#st-remote:not([hidden])', { timeout: 20000 }).catch(() => {});
      const ask = await page.isVisible('#st-remote');
      const before = ctx.puts.length;
      if (id === 'yes') { await page.locator('#st-remote').scrollIntoViewIfNeeded(); await shot(page, 'd1-ask'); }
      check(`D1 アカウントに保存済みの並びがある：開く前に聞く。答えるまで書き換えない（${name}）`, ask && before === 0, `${ask} ${before}`);
      if (!ask) { await ctx.close(); continue; }
      await page.click('#st-rm-' + id);
      await toWs(page);
      await page.waitForTimeout(800);
      const c = await cfg(page), p = await page.evaluate(() => window.__compare.state.panel);
      if (id === 'yes') check('D1 「変える」：答えの形で開き、アカウントの並びも替わる', c.read === 'tr:JA1955' && p === 'cmp' && ctx.puts.length >= 1 && ctx.puts[0].value.read === 'tr:JA1955', JSON.stringify([c.read, c.tabs, p, ctx.puts.length]));
      else check('D1 「変えない」：保存済みのまま開き、アカウントへ書かない', c.read === 'greek' && c.mats.join() === 'greek,wo' && p === null && ctx.puts.every((x) => x.value.read === 'greek' && x.value.mats.join() === 'greek,wo'), JSON.stringify([c.read, c.mats, p, ctx.puts.length]));
      await ctx.close();
    }

    /* ── D3：案内 ── */
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25-1-46', { hint: true, store: { compare_config_v1: { v: 1, mats: ['greek', 'tr:BUN'], read: 'tr:BUN' } } });   /* #876：口語訳は語を押せるようになったので、押せない訳（文語訳）で確かめる */
      const vis = () => page.isVisible('#cmp-hint');
      const a = await vis(), mark = await page.evaluate(() => localStorage.getItem('prep_hint_flow_done_v1'));
      await tab(page, 'greek'); const b = await vis(); const text = await page.textContent('#cmp-hint'); await shot(page, 'd3-greek');
      await tab(page, 'tr:BUN'); const c = await vis();
      await tab(page, 'greek'); const d = await vis(); await page.click('#cmp-hint [data-hint="close"]');
      await tab(page, 'tr:BUN'); await tab(page, 'greek');
      check('D3 案内：文語訳では出ない → ギリシャ語で出る → 文語訳に戻すと消える → 閉じたら出ない', !a && mark === null && b && /語を押すと/.test(text) && !c && d && !(await vis()), JSON.stringify([a, mark, b, c, d]));
      await ctx.close();
    }

    /* ── A1・D5・D6・A3 ── */
    for (const vp of [SP, SMALL]) {
      const w = vp.width;
      const { ctx, page } = await open(browser, base + '/prep/mat/25-1-46', { vp });
      let c = await chips(page);
      check(`A1 ${w}：開いただけでは残した箇所に入らない（#880）`, c.c.length === 0 && c.keep === '＋ この箇所を残す', JSON.stringify(c));
      await shot(page, `a1-first-${w}`);
      /* D5 */
      await page.locator('.cmp-main > .cmp-pane [data-v="13"]').first().scrollIntoViewIfNeeded();
      await page.locator('.cmp-main > .cmp-pane .cmp-vh[data-v="13"], .cmp-main > .cmp-pane .cmp-run-v[data-v="13"]').first().click();
      await page.waitForTimeout(900);
      let m = await memo(page);
      await shot(page, `d5-panel-${w}`);
      check(`D5 ${w}：パネルを開いているとき、メモのボタンはパネル・ナビに重ならない（本文には重ねる。#883）`, m.f && m.body && !m.pn && !m.nav && m.in && m.bodyH >= 100, JSON.stringify(m));
      await closeTab(page);
      m = await memo(page);
      await shot(page, `d5-closed-${w}`);
      check(`D5 ${w}：パネルを閉じているときも、パネル・ナビに重ならない（本文には重ねる。#883）`, m.f && m.body && !m.pn && !m.nav && m.in, JSON.stringify(m));
      /* 本文の最後の節まで送れて、ボタンの上に見える */
      const last = await page.evaluate(() => { const b = document.querySelector('.cmp-main > .cmp-pane > .cmp-body'); b.scrollTop = b.scrollHeight; const f = document.querySelector('.cmp-memofab').getBoundingClientRect(); const e = [...b.querySelectorAll('.cmp-w, [data-token-id]')].pop().getBoundingClientRect(); return { e: Math.round(e.bottom), f: Math.round(f.top) }; });
      check(`D5 ${w}：最後の節の最後の語までボタンの上に見える`, last.e <= last.f, JSON.stringify(last));
      /* D6：関連 → 相互参照の先へ */
      await page.evaluate(() => { document.querySelector('.cmp-main > .cmp-pane > .cmp-body').scrollTop = 0; });
      await page.locator('.cmp-main > .cmp-pane .cmp-vh[data-v="1"], .cmp-main > .cmp-pane .cmp-run-v[data-v="1"]').first().click();
      await openTab(page, 'xref');
      await page.click('#cmp-pn .cmp-relsw-b[data-side="xr"]');   /* #896：相互参照の側へ切り替える */
      const link = page.locator('#cmp-pn .cmp-link-i[data-kind="xref"] [data-link="go"]').first();
      const none = await page.locator('.cmp-linkback:visible').count();
      await link.click(); await page.waitForTimeout(1500); await ready(page);
      const s = await page.evaluate(() => {
        const b = document.querySelector('#cmp-dockl > .cmp-linkback');
        return { name: b && b.getAttribute('aria-label'), h: b && b.getBoundingClientRect().height, more: !!document.querySelector('#cmp-dockl .cmp-more-b'), n: [...document.querySelectorAll('.cmp-linkback')].filter((x) => x.getClientRects().length).length };
      });
      await shot(page, `d6-arrived-${w}`);
      check(`D6 ${w}：移った先で、「…」が「元の箇所（マタイ 25…）へ戻る」に替わる。戻るは1つだけ（移る前は出ていない。#880）`, none === 0 && /^元の箇所（マタイ 25.*）へ戻る$/.test(s.name) && !s.more && s.n === 1 && s.h >= 44, JSON.stringify(s));
      c = await chips(page);
      check(`A1 ${w}：移った先も自動では入らない`, c.c.length === 0 && c.keep === '＋ この箇所を残す', JSON.stringify(c));
      await page.click('#cmp-dockl > .cmp-linkback'); await page.waitForTimeout(1200);
      check(`D6 ${w}：押すと元の箇所に戻り、「…」に戻る`, await page.evaluate(() => window.__compare.state.ref.ch == 25 && !document.querySelector('.cmp-linkback')));
      if (await page.locator('#cmp-pn.is-open').count()) await closeTab(page);
      check(`${w}：横にはみ出さない`, !(await overflow(page)));
      await ctx.close();
    }

    /* ── A3：タブ ── */
    {
      const mine = 'mine:私の試訳';
      const { ctx, page } = await open(browser, base + '/prep/mat/25-1-46', { store: { compare_config_v1: { v: 1, mats: ['greek', 'tr:JA1955', 'tr:WEB'], read: 'greek' } } });
      let t = await tabs(page);
      check('A3 構成の言語が並ぶ（SBLGNT・口語訳・WEB）。押せる高さ', t.n.join() === 'SBLGNT,口語訳,WEB' && t.cur === 'greek' && t.x === 3 && t.minH >= 40, JSON.stringify(t));
      /* #897：本文の呼び名は「SBLGNT」（タブの表示・読み上げ名・title） */
      const nm = await page.evaluate((q) => { const row = document.querySelector('.cmp-main > .cmp-pane .cmp-ltabs'); return { x: row.querySelector('.cmp-ltab-x[data-k="greek"]').getAttribute('aria-label'), all: [row, ...row.querySelectorAll('*')].map((e) => [e.textContent, e.getAttribute('aria-label'), e.getAttribute('title')].join(' ')).join(' ') }; }, R);
      check('#897 タブの表示・読み上げ名・title に「ギリシャ語」が残らない', nm.x === 'SBLGNTのタブを消す' && !nm.all.includes('ギリシャ語'), JSON.stringify(nm.x));
      check('A3 言語を足す入口は「＋」の1つ（#876。押せる大きさ・読み上げの名前つき）', await page.evaluate((q) => { const b = document.querySelectorAll(q + ' .cmp-mat-b'); const r = b[0].getBoundingClientRect(); return b.length === 1 && b[0].textContent.trim() === '' && !!b[0].querySelector('.cmp-mat-plus svg') && /^読むもの/.test(b[0].getAttribute('aria-label')) && r.width >= 44 && r.height >= 44; }, R));
      await shot(page, 'a3-tabs');
      await tab(page, 'tr:JA1955');
      t = await tabs(page);
      check('A3 押すと切り替わる', t.cur === 'tr:JA1955' && /天国/.test(await bodyText(page)), t.cur);
      await tab(page, 'tr:JA1955', true);
      t = await tabs(page);
      check('A3 今のタブを×で消すと隣へ移る', t.k.join() === 'greek,tr:WEB' && t.cur === 'tr:WEB', JSON.stringify(t.k) + t.cur);
      await tab(page, 'greek', true);
      t = await tabs(page);
      check('A3 最後の1つには×が無い', t.k.join() === 'tr:WEB' && t.x === 0, JSON.stringify(t));
      const pick = async (v) => { await page.click(`${R} .cmp-mat-b`); await page.waitForTimeout(300); await page.locator(`${R} input[name="cmp-read"][value="${v}"]`).click(); await page.waitForTimeout(900); if (await page.locator(`${R} .cmp-tmenu:not([hidden]) [data-act="mats-close"]`).count()) await page.locator(`${R} [data-act="mats-close"]`).first().click().catch(() => {}); await page.waitForTimeout(200); };
      await page.click(`${R} .cmp-mat-b`); await page.waitForTimeout(300); await shot(page, 'a2-read-sheet');
      const sh = await page.evaluate((q) => { const m = document.querySelector(q + ' .cmp-tmenu'); return { g: [...m.querySelectorAll('.cmp-mat-g')].map((x) => x.textContent).filter((x) => x === '手元の訳').length, b: [...m.querySelectorAll('[data-act="mats-import"]')].map((x) => x.textContent) }; }, R);
      check('A2 「読むもの」：見出し「手元の訳」1つ・「手元の訳を持ち込む」1つ', sh.g === 1 && sh.b.join() === '手元の訳を持ち込む', JSON.stringify(sh));
      const op = await page.evaluate((q) => { const m = document.querySelector(q + ' .cmp-tmenu'); return { greek: m.querySelector('input[value="greek"]').parentElement.textContent.trim(), has: m.textContent.includes('ギリシャ語') }; }, R);
      check('#897 「＋」の一覧の呼び名は「SBLGNT」', op.greek === 'SBLGNT' && !op.has, JSON.stringify(op));
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await pick('wo');
      t = await tabs(page);
      check('A3 語順を選ぶと SBLGNT のタブが入り、その中の見せ方として出る', t.k.join() === 'tr:WEB,greek' && t.cur === 'greek' && t.sub === '語順', JSON.stringify(t));
      await shot(page, 'a3-wo');
      await tab(page, 'greek');
      check('A3 そのタブを押すと SBLGNT の本文に戻る', (await cfg(page)).read === 'greek' && (await tabs(page)).sub === '');
      for (const v of ['tr:JA1955', 'tr:BUN', 'tr:RVR1909']) if (await page.locator(`${R} input[name="cmp-read"][value="${v}"]`).count()) await pick(v);
      t = await tabs(page);
      check('A3 シートで選んだ言語が足され、多いと横スクロール。今のタブは見えている', t.k.length >= 4 && t.scroll && t.curIn && !(await overflow(page)), JSON.stringify(t));
      await shot(page, 'a3-many');
      const k0 = t.k.join();
      await page.reload(); await ready(page);
      t = await tabs(page);
      check('A3 読み込み直しても同じ並び', t.k.join() === k0 && t.curIn, t.k.join());
      await openTab(page, 'cmp');
      await page.click('#cmp-pn .cmp-mat-b'); await page.waitForTimeout(300); await shot(page, 'a2-cmp-sheet');
      const s2 = await page.evaluate(() => { const m = document.querySelector('#cmp-pn .cmp-tmenu'); return { g: [...m.querySelectorAll('.cmp-mat-g')].map((x) => x.textContent).filter((x) => x === '手元の訳').length, b: [...m.querySelectorAll('[data-act="mats-import"]')].map((x) => x.textContent) }; });
      const cm = await page.evaluate(() => { const m = document.querySelector('#cmp-pn .cmp-tmenu'); return { greek: m.querySelector('input[value="greek"]').parentElement.textContent.trim(), has: m.textContent.includes('ギリシャ語') }; });
      check('#897 「比較する翻訳」の一覧の呼び名は「SBLGNT」', cm.greek === 'SBLGNT' && !cm.has, JSON.stringify(cm));
      check('A2 「比較する翻訳」：見出し「手元の訳」1つ・「手元の訳を持ち込む」1つ', s2.g === 1 && s2.b.join() === '手元の訳を持ち込む', JSON.stringify(s2));
      /* 持ち込むとタブで読める */
      await page.click('#cmp-pn [data-act="mats-import"]');
      await page.waitForSelector('#cmp-mpop:not([hidden]) .cmp-mine-in');
      await page.fill('#cmp-mpop .cmp-mine-in', '1 持ち込んだ本文です');
      await page.fill('#cmp-mpop .cmp-mine-ed .cmp-mine-label', '私の試訳');
      await page.click('#cmp-mpop [data-mine="import"]'); await page.waitForTimeout(900);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      if (await page.locator('#cmp-mpop:not([hidden])').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
      if (await page.locator('#cmp-pn.is-open').count()) await closeTab(page);
      await pick(mine);
      t = await tabs(page);
      check('A3 手元の訳もタブで読める', t.cur === mine && t.curIn && /持ち込んだ本文/.test(await bodyText(page)), JSON.stringify(t.k));
      await ctx.close();
    }
    /* 旧約 */
    {
      const { ctx, page } = await open(browser, base + '/prep/gen/1-1-5');
      const t = await tabs(page);
      check('A3 旧約もタブで並ぶ', !!t && t.k.length >= 1 && t.k.includes(t.cur), JSON.stringify(t));
      const o = await page.evaluate((q) => [...document.querySelectorAll(q + ' input[name="cmp-otread"], ' + q + ' .cmp-tmenu input[type="radio"]')].map((x) => x.value), R);
      check('#897 旧約：SBLGNT はタブにも一覧にも出ない', !t.k.includes('greek') && !t.n.includes('SBLGNT') && !o.includes('greek') && !(await page.evaluate((q) => document.querySelector(q).textContent.includes('SBLGNT'), R)), JSON.stringify([t.n, o]));
      const add = o.find((x) => !t.k.includes(x));
      if (add) {
        await page.click(`${R} .cmp-mat-b`); await page.waitForTimeout(300);
        await page.locator(`${R} .cmp-tmenu input[value="${add}"]`).click(); await page.waitForTimeout(1200);
        const u = await tabs(page);
        check('A3 旧約：シートで選ぶとタブに加わる', u.k.includes(add) && u.cur === add, JSON.stringify(u));
        await shot(page, 'a3-ot');
        await tab(page, add, true);
        const v = await tabs(page);
        check('A3 旧約：×で消える', !v.k.includes(add) && v.k.includes(v.cur), JSON.stringify(v));
      } else check('A3 旧約：足せる言語がある', false, JSON.stringify(o));
      await ctx.close();
    }
    /* PC：従来どおり */
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25-1-46', { vp: PC });
      const s = await page.evaluate(() => ({ t: document.querySelectorAll('.cmp-ltabs').length, chips: localStorage.getItem('prep_place_chips_v1'), back: document.querySelectorAll('.cmp-linkback').length }));
      check('PC：タブ・戻る・自動の箇所チップは出ない（従来どおり）', s.t === 0 && s.chips === null && s.back === 0, JSON.stringify(s));
      await page.locator('.cmp-main .cmp-vh[data-v="1"], .cmp-main .cmp-run-v[data-v="1"]').first().click(); await page.waitForTimeout(500);
      const m = await page.evaluate(() => { const f = document.querySelector('.cmp-memofab'); if (!f) return null; const a = f.getBoundingClientRect(), b = f.parentElement.querySelector('.cmp-body').getBoundingClientRect(); return { a: a.top, b: b.bottom, end: a.bottom <= innerHeight }; });
      check('PC：メモのボタンも本文に重ならない', !!m && m.a >= m.b - 0.5 && m.end, JSON.stringify(m));
      await shot(page, 'pc');
      if (!(await page.locator('.cmp-main option[value="greek"]').count())) { await page.click('.cmp-main .cmp-rtab[data-rtab="read"]'); await page.waitForTimeout(900); }
      const tabName = await page.locator('.cmp-main .cmp-rtab[data-rtab="read"]').textContent();
      const o = await page.locator('.cmp-main option[value="greek"]').textContent();
      await page.click('.cmp-main .cmp-rtab[data-rtab="text"]'); await page.waitForTimeout(900);
      const pc = await page.evaluate(() => { const c = document.querySelector('.cmp-main input[name="cmp-mat"][value="greek"]'); return { c: c && c.parentElement.textContent.trim(), has: [...document.querySelectorAll('.cmp-rtabs, .cmp-rctl')].some((e) => e.textContent.includes('ギリシャ語')) }; });
      check('#897 PC：タブ・プルダウン・比較する翻訳の呼び名は「SBLGNT」', tabName === 'SBLGNTを読む' && o === 'SBLGNT' && pc.c === 'SBLGNT' && !pc.has, JSON.stringify([tabName, o, pc]));
      await ctx.close();
    }
    check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' / '));
  } catch (e) { check('検証の途中で例外', false, e.stack); } finally { await browser.close(); srv.close(); }
  const ng = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})();
