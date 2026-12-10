#!/usr/bin/env node
/**
 * verify-pdf-credit.cjs — /pdf の有料分（キュー #634）の印刷の経路のブラウザ検証
 *
 * 本番の _redirects・_headers（CSP）を再現して配信し、Supabase（残高・消費・復元の RPC）は Playwright の模擬（メモリ上の台帳）で受ける。
 * 冊子は ROM 1（箇所。一括で3ページを超える）。確かめること：
 *   1. 未ログイン：従来どおり1日3ページ。クレジットの RPC を一切呼ばない
 *   2. ログイン中・残高0：従来どおり。消費の RPC を呼ばない
 *   3. 残高あり：無料枠3ページを先に使い、残りを有料分で最後まで印刷（引くのは min(残り, 10)）。台帳の残高が減る
 *   4. 無料枠を使い切った日：全部が有料分（10ページ分まで）
 *   5. 残高不足（残高2）：無料3＋有料2 のページまで印刷し、続きを保存（続き方式）
 *   6. 画面の見込みより引けた数が少ない（サーバーの残高1）：引けた数で決め直す（無料3＋有料1）
 *   7. 使い放題：引かずに最後まで（無料枠は先に使う）
 *   8. 印刷画面を出せなかった（print() の例外）：無料枠・続き・引いた有料分を戻す（restore を呼ぶ）
 *   9. 二度押し：1回の生成で消費は1回だけ（generation_id は1つ）
 *  10. 画面のエラーなし・CSP の拒否なし
 * 実行：node tests/browser/verify-pdf-credit.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { SB, STORAGE_KEY, sessionJson } = require('./lib/account-session.cjs');

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const Q = '/pdf?url=' + encodeURIComponent('moreskosh.com/ROM/1');

/* 模擬の台帳：balance（ページ分）・unlimited。consume/restore は DB の関数（20261210010000_pdf_credit_ledger.sql）と同じ規則 */
function mock(ctx, st) {
  st.log = []; st.consumed = {}; st.restored = {}; st.calls = { status: 0, consume: [], restore: [] };
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const m = req.method();
    const cors = { 'access-control-allow-origin': '*' };
    st.log.push(m + ' ' + p);
    const json = (s, d) => route.fulfill({ status: s, contentType: 'application/json', headers: cors, body: JSON.stringify(d) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    if (p === '/rest/v1/collected_items' || p === '/rest/v1/viewed_items' || p === '/rest/v1/pdf_history' || p === '/rest/v1/pdf_print_unlimited') return m === 'GET' ? json(200, []) : json(201, {});
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/pdf_credit_status') { st.calls.status++; return json(200, [{ balance: st.clientBalance != null ? st.clientBalance : st.balance, yen_paid: 0, unlimited: !!st.unlimited }]); }
    if (p === '/rest/v1/rpc/pdf_credit_consume') {
      const a = req.postDataJSON(); st.calls.consume.push(a);
      if (st.consumed[a.p_generation_id] != null) return json(200, [{ granted: st.consumed[a.p_generation_id], balance: st.balance, unlimited: false, replayed: true }]);
      let want = Math.min(Math.max(a.p_pages | 0, 0), 10);
      if (st.unlimited) return json(200, [{ granted: want, balance: st.balance, unlimited: true, replayed: false }]);
      want = Math.min(want, st.balance);
      if (want > 0) { st.balance -= want; st.consumed[a.p_generation_id] = want; }
      return json(200, [{ granted: want, balance: st.balance, unlimited: false, replayed: false }]);
    }
    if (p === '/rest/v1/rpc/pdf_credit_restore') {
      const a = req.postDataJSON(); st.calls.restore.push(a);
      const taken = st.consumed[a.p_generation_id] || 0; const back = st.restored[a.p_generation_id] || 0;
      const n = Math.min(taken - back, a.p_pages == null ? taken - back : Math.max(a.p_pages, 0));
      if (n > 0) { st.balance += n; st.restored[a.p_generation_id] = back + n; }
      return json(200, [{ restored: Math.max(n, 0), balance: st.balance }]);
    }
    return json(404, { message: 'not mocked ' + p });
  });
}

async function newPage(browser, { session = true, st, used, printFail }) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await mock(ctx, st);
  await ctx.addInitScript(({ key, s, used, fail }) => {
    if (s && !localStorage.getItem(key)) { localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); }
    if (used != null && !sessionStorage.getItem('__seeded')) {
      const d = new Date(); const pad = (x) => String(x).padStart(2, '0');
      localStorage.setItem('pdf_quota_v1', JSON.stringify({ date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, used }));
      sessionStorage.setItem('__seeded', '1');
    }
    window.print = fail ? () => { throw new Error('print blocked'); } : () => { window.__printed = (window.__printed || 0) + 1; };
    window.open = () => null;
  }, { key: STORAGE_KEY, s: session ? sessionJson() : null, used: used == null ? null : used, fail: !!printFail });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
async function generate(page, base) {
  await page.goto(base + Q);
  await page.waitForFunction(() => !document.getElementById('pdf-result').hidden, null, { timeout: 90000 });
  await page.waitForTimeout(500);
}
async function printOnce(page) {
  await page.evaluate(() => { window.__pdfPrint = undefined; });
  await page.click('#pdf-print');
  await page.waitForFunction(() => window.__pdfPrint !== undefined || !document.getElementById('pdf-limit').hidden, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  return page.evaluate(() => (window.__pdfPrint ? Object.assign({}, window.__pdfPrint, { html: undefined }) : null));
}
const usedToday = (page) => page.evaluate(() => { const v = JSON.parse(localStorage.getItem('pdf_quota_v1') || 'null'); return v ? v.used : 0; });
const progress = (page) => page.evaluate(() => localStorage.getItem('pdf_progress_v1'));
const creditCalls = (log) => log.filter((l) => /rpc\/pdf_credit_/.test(l));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  let N = 0;
  try {
    /* 1. 未ログイン */
    {
      const st = { balance: 50 };
      const { ctx, page } = await newPage(browser, { session: false, st });
      await generate(page, base);
      N = await page.evaluate(() => window.__pdfMetrics.bulkPages);
      const pr = await printOnce(page);
      check(`1 未ログイン：従来どおり今日の3ページまで（一括 ${N} ページ）`, N > 13 && pr && pr.pages <= 3 && pr.paid === undefined && (await usedToday(page)) === pr.pages, JSON.stringify({ N, pages: pr && pr.pages }));
      check('1 未ログイン：クレジットの RPC を呼ばない', creditCalls(st.log).length === 0, creditCalls(st.log).join(','));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 2. 残高0 */
    {
      const st = { balance: 0 };
      const { ctx, page } = await newPage(browser, { st });
      await generate(page, base);
      const pr = await printOnce(page);
      check('2 残高0：従来どおり3ページまで・消費の RPC を呼ばない', pr && pr.pages <= 3 && pr.paid === undefined && st.calls.consume.length === 0 && st.calls.status >= 1, JSON.stringify({ pages: pr && pr.pages, consume: st.calls.consume.length }));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 3. 残高あり */
    {
      const st = { balance: 50 };
      const { ctx, page } = await newPage(browser, { st });
      await generate(page, base);
      const pr = await printOnce(page);
      const expPaid = Math.min(N - 3, 10);
      check(`3 残高50：無料3＋有料${expPaid}で全体（${N}ページ）を印刷`, pr && pr.whole && pr.final && pr.pages === N && pr.free === 3 && pr.paid === expPaid, JSON.stringify({ pages: pr && pr.pages, free: pr && pr.free, paid: pr && pr.paid }));
      check('3 残高50：消費は1回・求めた数どおり・台帳の残高が減る・無料枠は3', st.calls.consume.length === 1 && st.calls.consume[0].p_pages === expPaid && st.balance === 50 - expPaid && (await usedToday(page)) === 3 && (await progress(page)) === null, JSON.stringify({ consume: st.calls.consume, balance: st.balance }));
      check('3 印刷された（プレビューの印刷）', (await page.evaluate(() => window.__printed || 0)) + (await page.frames().reduce(async (a, f) => (await a) + (await f.evaluate(() => window.__printed || 0).catch(() => 0)), Promise.resolve(0))) >= 1);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 4. 無料枠を使い切った日 */
    {
      const st = { balance: 50 };
      const { ctx, page } = await newPage(browser, { st, used: 3 });
      await generate(page, base);
      const pr = await printOnce(page);
      check('4 無料枠を使い切った日：全部が有料分（10ページ分まで）で全体を印刷', pr && pr.whole && pr.free === 0 && pr.paid === Math.min(N, 10) && st.balance === 50 - Math.min(N, 10) && (await usedToday(page)) === 3, JSON.stringify({ free: pr && pr.free, paid: pr && pr.paid }));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 5. 残高不足 */
    {
      const st = { balance: 2 };
      const { ctx, page } = await newPage(browser, { st });
      await generate(page, base);
      const pr = await printOnce(page);
      const prog = JSON.parse((await progress(page)) || 'null');
      check('5 残高2：無料3＋有料2のページまで印刷し、続きを保存（続き方式）', pr && !pr.final && pr.pages <= 5 && pr.pages >= 4 && pr.free === 3 && pr.paid === pr.pages - 3 && st.balance === 2 - pr.paid && prog && Object.keys(prog).length === 1, JSON.stringify({ pages: pr && pr.pages, paid: pr && pr.paid, balance: st.balance }));
      check('5 有料分を使い切った後は従来の文A（文言は #635 で改める）', await page.$eval('#pdf-limit', (e) => !e.hidden && /続きから/.test(e.textContent)));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 6. サーバーで引けた数が見込みより少ない */
    {
      const st = { balance: 1, clientBalance: 50 };
      const { ctx, page } = await newPage(browser, { st });
      await generate(page, base);
      const pr = await printOnce(page);
      check('6 見込み50・サーバーの残高1：引けた1で決め直し（無料3＋有料1）', pr && !pr.final && pr.paid === 1 && pr.pages === 4 && st.balance === 0 && st.calls.restore.length === 0, JSON.stringify({ pages: pr && pr.pages, paid: pr && pr.paid, restore: st.calls.restore }));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 7. 使い放題 */
    {
      const st = { balance: 0, unlimited: true };
      const { ctx, page } = await newPage(browser, { st, used: 1 });
      await generate(page, base);
      const pr = await printOnce(page);
      check('7 使い放題：無料枠（残り2）を先に使い、引かずに全体を印刷', pr && pr.whole && pr.final && pr.paid === 0 && pr.free === 2 && pr.unlimitedPaid === true && st.balance === 0 && (await usedToday(page)) === 3, JSON.stringify({ free: pr && pr.free, paid: pr && pr.paid }));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 8. 印刷画面を出せなかった */
    {
      const st = { balance: 2 };
      const { ctx, page } = await newPage(browser, { st, printFail: true });
      await generate(page, base);
      await page.click('#pdf-print');
      await page.waitForFunction(() => /開けませんでした/.test(document.getElementById('pdf-limit').textContent), null, { timeout: 30000 });
      await page.waitForTimeout(800);
      check('8 印刷の失敗：無料枠・続きを戻し、引いた有料分も戻す（restore）', (await usedToday(page)) === 0 && (await progress(page)) === null && st.calls.consume.length === 1 && st.calls.restore.length === 1 && st.calls.restore[0].p_generation_id === st.calls.consume[0].p_generation_id && st.balance === 2, JSON.stringify({ used: await usedToday(page), balance: st.balance, restore: st.calls.restore }));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 9. 二度押し */
    {
      const st = { balance: 50 };
      const { ctx, page } = await newPage(browser, { st });
      await generate(page, base);
      await page.evaluate(() => { document.getElementById('pdf-print').click(); document.getElementById('pdf-print').click(); });
      await page.waitForFunction(() => window.__pdfPrint, null, { timeout: 30000 });
      await page.waitForTimeout(800);
      check('9 二度押し：消費は1回だけ', st.calls.consume.length === 1, String(st.calls.consume.length));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    check('10 画面のエラーなし・CSP の拒否なし', errs.length === 0, errs.slice(0, 3).join(' / '));
  } finally {
    await browser.close();
    srv.close();
  }
  const pass = results.filter(Boolean).length;
  console.log(`\n${pass}/${results.length} PASS`);
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
