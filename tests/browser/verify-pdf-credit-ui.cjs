#!/usr/bin/env node
/**
 * verify-pdf-credit-ui.cjs — /pdf の有料化の画面と表記（キュー #635）のブラウザ検証
 *
 * 本番の _redirects・_headers（CSP）を再現して配信し、Supabase（残高・消費・復元・台帳）と /api/billing/pdf-checkout は Playwright の模擬で受ける。
 * 確かめること（基準 → 検証）：
 *   （キュー #659：購入欄は /pdf から /pdf/pricing へ移した。A・D・E・F は /pdf/pricing で、/pdf には購入欄が無くリンクだけが残ることを A0 で確かめる）
 *   A  /pdf/pricing 未ログイン：パック一覧（¥1,000／¥3,000／¥15,000・税込）・返金文言（凍結・一字一句）・特商法リンク・「ログインして購入」・残高は出さない
 *   B  未ログインで無料枠の上限：従来の文A（凍結）に、ログイン導線つきの購入の案内が添わる（文言は暫定・ユーザー確認待ち）
 *   C  ログイン・残高あり：残高の表示・生成前の「無料枠 n ページ＋有料分 m ページ分を使います」
 *   D  残高不足：続き方式のまま、購入の導線が出る
 *   E  使い放題：購入の導線が隠れる・案内文・引き落としなし
 *   F  購入：Stripe の Checkout へ（pack と戻り先に元の冊子の条件が入る）→ 戻り（credit=success）で「反映中」→ 残高に反映 → 元の冊子に戻って生成される。cancel の表示
 *   G  /account：残高・累計の支払い・使い放題・履歴。退会の確認に残高と「消える」旨
 *   H  /tokushoho：販売者・請求時開示・価格・支払い・提供時期・返金（凍結）・動作環境・/prep の条件・停止時の保証。canonical・noindex なし・sitemap・幅390
 *   I  /terms・/privacy の追記（クレジット・台帳・退会・停止時の保証）
 *   J  画面のエラーなし・CSP の拒否なし。モジュール（pdf-credit-ui.js）の文言・判断の単体
 * 実行：node tests/browser/verify-pdf-credit-ui.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');
const { SB, STORAGE_KEY, sessionJson } = require('./lib/account-session.cjs');
require('../../public/app/pdf/pdf-credit-ui.js'); // package.json が type: module なので ESM として読まれ、globalThis に載る
const U = globalThis.PdfCreditUi;

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const QS = 'moreskosh.com/ROM/1';
const Q = '/pdf?url=' + encodeURIComponent(QS);
const P = '/pdf/pricing?url=' + encodeURIComponent(QS); // 購入ページ（キュー #659）
/* 凍結：返金の文言（キュー #635）。コピーして書き換えない（テストの側に原文を置く） */
const REFUND = '購入したページ分は期限なく使えます。生成が完了した分の返金には応じません。生成に失敗した場合は、引いたページ分を戻します。未使用のまま誤って購入した場合は、購入から8日以内にご連絡いただければ未使用分を返金します。サービスを終了する場合は、未使用分を払い戻します。';
const CUT_A = '今日の分（3ページ）はここまでです。残りは明日、続きから印刷できます。';
const CUT_B = '今日の印刷分（3ページ）は終わりました。この冊子の印刷は明日できます。';

function mock(ctx, st) {
  st.calls = { status: 0, consume: [], restore: [], checkout: [] };
  st.ledger = st.ledger || [];
  ctx.route('**/api/billing/pdf-checkout', async (route) => {
    const body = route.request().postDataJSON(); st.calls.checkout.push(body);
    const ret = new URL(body.returnPath, st.base); ret.searchParams.set('credit', st.checkoutResult || 'success');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: ret.toString() }) });
  });
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname; const m = req.method();
    const cors = { 'access-control-allow-origin': '*' };
    const json = (s, d) => route.fulfill({ status: s, contentType: 'application/json', headers: cors, body: JSON.stringify(d) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    if (p === '/rest/v1/pdf_credit_ledger') return json(200, st.ledger);
    if (p === '/rest/v1/rpc/pdf_credit_status') { st.calls.status++; return json(200, [{ balance: st.balance, yen_paid: st.yen_paid || 0, unlimited: !!st.unlimited }]); }
    if (p === '/rest/v1/rpc/pdf_credit_consume') {
      const a = req.postDataJSON(); st.calls.consume.push(a);
      const want = st.unlimited ? Math.min(a.p_pages, 10) : Math.min(a.p_pages, 10, st.balance);
      if (!st.unlimited) st.balance -= want;
      return json(200, [{ granted: want, balance: st.balance, unlimited: !!st.unlimited, replayed: false }]);
    }
    if (p === '/rest/v1/rpc/pdf_credit_restore') { st.calls.restore.push(req.postDataJSON()); return json(200, [{ restored: 0, balance: st.balance }]); }
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (m === 'GET' && p.startsWith('/rest/v1/')) return json(200, []);
    if (p.startsWith('/rest/v1/')) return json(m === 'POST' ? 201 : 200, {});
    return json(404, { message: 'not mocked ' + p });
  });
}
async function newPage(browser, st, { login = true, used = null, width = 1200 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await mock(ctx, st);
  await ctx.addInitScript(({ key, s, used }) => {
    if (s && !localStorage.getItem(key)) { localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); }
    if (used != null && !sessionStorage.getItem('__seeded')) {
      const d = new Date(); const pad = (x) => String(x).padStart(2, '0');
      localStorage.setItem('pdf_quota_v1', JSON.stringify({ date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, used }));
      sessionStorage.setItem('__seeded', '1');
    }
    window.print = () => { window.__printed = (window.__printed || 0) + 1; };
    window.open = () => null;
  }, { key: STORAGE_KEY, s: login ? sessionJson() : null, used });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (msg) => { const t = msg.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const ready = async (page) => { await page.waitForFunction(() => !document.getElementById('pdf-result').hidden, null, { timeout: 90000 }); await page.waitForTimeout(500); };
const txt = (page, sel) => page.$eval(sel, (e) => (e.hidden ? null : e.textContent.trim())).catch(() => null);
const vis = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
async function printOnce(page) {
  await page.click('#pdf-print');
  await page.waitForFunction(() => window.__pdfPrint !== undefined || !document.getElementById('pdf-limit').hidden, null, { timeout: 30000 });
  await page.waitForTimeout(500);
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  try {
    /* A. 未ログイン */
    {
      const st = { balance: 50, base };
      const { ctx, page } = await newPage(browser, st, { login: false });
      await page.goto(base + '/pdf'); await page.waitForTimeout(800);
      check('A0 /pdf：購入欄（パック・返金文言・購入ボタン）は無く、無料枠の案内だけが残る。「ページ分の購入はこちら」は隠れている（#673。再開時は PURCHASE_LINKS_VISIBLE を true に）', !(await page.$('#pdf-buy')) && !(await page.$('#pdf-packs')) && !(await page.$('[data-buy]')) && !/¥1,000|返金|Stripe|特定商取引/.test(await page.evaluate(() => document.body.textContent)) && /1日3ページまで/.test((await txt(page, '.pdf-intro')) || '') && !(await vis(page, '#pdf-pricing-link')) && (await txt(page, '#pdf-pricing-link')) === 'ページ分の購入はこちら' && (await page.getAttribute('#pdf-pricing-link', 'href')) === '/pdf/pricing');
      await page.goto(base + '/pdf/pricing'); await page.waitForTimeout(800);
      const pt = await page.title();
      check('A0 /pdf/pricing：配信（末尾スラッシュも）・title・canonical・「← Make PDF に戻る」', (await (await page.goto(base + '/pdf/pricing/')).status()) === 200 && /ページ分の購入.*Make PDF/.test(pt) && (await page.$eval('link[rel=canonical]', (l) => l.href)) === 'https://moreskosh.com/pdf/pricing' && (await page.getAttribute('#pdf-back', 'href')) === '/pdf', pt);
      const lis = await page.$$eval('#pdf-packs li', (ls) => ls.map((l) => ({ id: l.dataset.pack, t: l.textContent.replace(/\s+/g, ' ').trim() })));
      check('A パック一覧：25ページ分 ¥1,000／90ページ分（75＋ボーナス15）¥3,000／使い放題 ¥15,000、すべて税込', lis.length === 3 && /25ページ分.*¥1,000.*税込/.test(lis[0].t) && /90ページ分.*75ページ分＋ボーナス15ページ分.*¥3,000.*税込/.test(lis[1].t) && /使い放題.*¥15,000.*税込/.test(lis[2].t), JSON.stringify(lis.map((l) => l.id)));
      /* 一覧の体裁（/pdf から分けたとき〈#659〉に CSS が落ちていた） */
      const sty = await page.evaluate(() => { const s = (q) => getComputedStyle(document.querySelector(q)); return [s('#pdf-packs').listStyleType, s('#pdf-packs li').borderTopStyle, s('#pdf-packs .lab small').display]; });
      check('A パック一覧：箇条書きの点が無く、枠つきの行で、内訳は別の行', JSON.stringify(sty) === JSON.stringify(['none', 'solid', 'block']), sty.join(','));
      const acc = await page.evaluate(() => ({ p: window.Account.pdfCredits.PACKS, per: window.Account.pdfCredits.PRICE_PER_PAGE, cap: window.Account.pdfCredits.UNLIMITED_AT_YEN }));
      check('A 画面の価格・中身が実装の定数と一致（Account.pdfCredits.PACKS・¥40・累計¥18,000）', acc.p.p25.price === 1000 && acc.p.p25.pages === 25 && acc.p.p90.price === 3000 && acc.p.p90.pages + acc.p.p90.bonus === 90 && acc.p.unlimited.price === 15000 && acc.per === 40 && acc.cap === 18000 && U.PACKS.map((x) => x.yen).join() === '1000,3000,15000', JSON.stringify(acc));
      check('A 返金文言は凍結どおり（一字一句。画面・モジュール）', (await txt(page, '#pdf-refund')) === REFUND && U.REFUND_TEXT === REFUND);
      const sec = await page.$eval('#pdf-buy', (e) => e.textContent.replace(/\s+/g, ' '));
      check('A 1ページ分 ¥40（税込）・1回の生成は最大10ページ分（¥400相当）・購入にはログインが必要・再ダウンロードは無消費', /¥40（税込）/.test(sec) && /最大10ページ分（¥400相当）/.test(sec) && /購入にはログインが必要/.test(sec) && /何も使いません/.test(sec));
      const links = await page.$$eval('#pdf-buy a', (as) => as.map((a) => a.getAttribute('href')));
      check('A 特定商取引法表記・利用規約・プライバシーへのリンク', ['/tokushoho', '/terms', '/privacy'].every((h) => links.includes(h)), links.join(','));
      const labels = await page.$$eval('[data-buy]', (bs) => bs.map((b) => b.textContent));
      check('A 未ログイン：ボタンは「ログインして購入」・残高は出さない・クレジットの RPC を呼ばない', labels.every((l) => l === 'ログインして購入') && !(await vis(page, '#pdf-balance')) && st.calls.status === 0 && st.calls.consume.length === 0);
      await page.click('[data-buy="p25"]');
      await page.waitForURL(/\/account\?return=/, { timeout: 10000 });
      check('A 未ログインで購入を押すと、ログイン（/account?return=…）へ', /return=%2Fpdf/.test(page.url()), page.url());
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* B. 未ログインで無料枠の上限 */
    {
      const st = { balance: 50, base };
      const { ctx, page } = await newPage(browser, st, { login: false, used: 3 });
      await page.goto(base + Q); await ready(page);
      await printOnce(page);
      const cut = await txt(page, '#pdf-limit');
      const hint = await txt(page, '#pdf-buy-hint-text');
      const href = await page.getAttribute('#pdf-buy-hint-go', 'href');
      check('B 上限：従来の文B（凍結）のまま', cut === CUT_B || cut === CUT_A, cut);
      check('B 上限：購入の案内は隠れている（#673。購入再開まで）', !(await vis(page, '#pdf-buy-hint')), `${hint} | ${href}`);
      check('B 上限：クレジットの RPC を呼ばない（未ログイン）', st.calls.status === 0 && st.calls.consume.length === 0);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* C. ログイン・残高あり */
    {
      const st = { balance: 50, yen_paid: 1000, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + Q); await ready(page);
      check('C 残高の表示（ログイン時）', (await txt(page, '#pdf-balance')) === 'ページ分の残高 50ページ分', await txt(page, '#pdf-balance'));
      check('C 生成前：「無料枠 3 ページ＋有料分 10 ページ分を使います」', (await txt(page, '#pdf-plan')) === '無料枠 3 ページ＋有料分 10 ページ分を使います', await txt(page, '#pdf-plan'));
      check('C /pdf には購入ボタンが無く、残高・見込み・購入ページへのリンクだけ', !(await page.$('[data-buy]')) && (await page.getAttribute('#pdf-pricing-link', 'href')) === P);
      await printOnce(page);
      check('C 印刷後は消費され、購入の案内は出ない（最後まで印刷できた）', st.calls.consume.length === 1 && st.balance === 40 && !(await vis(page, '#pdf-buy-hint')), JSON.stringify({ c: st.calls.consume.length, b: st.balance }));
      await page.goto(base + P); await page.waitForFunction(() => /ページ分$/.test(document.getElementById('pdf-balance').textContent), null, { timeout: 15000 });
      check('C /pdf/pricing（ログイン時）：残高の表示・ボタンは「購入する」', (await txt(page, '#pdf-balance')) === 'ページ分の残高 40ページ分' && (await page.$$eval('[data-buy]', (bs) => bs.map((b) => b.textContent))).every((l) => l === '購入する'), await txt(page, '#pdf-balance'));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* D. 残高不足 */
    {
      const st = { balance: 2, yen_paid: 1000, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + Q); await ready(page);
      const plan = await txt(page, '#pdf-plan');
      check('D 残高不足：生成前に「無料枠 3 ページ＋有料分 2 ページ分」と、残高の分までである旨', /^無料枠 3 ページ＋有料分 2 ページ分を使います（残高の分までです。残りは続きから）$/.test(plan || ''), plan);
      await printOnce(page);
      const cut = await txt(page, '#pdf-limit');
      check('D 続き方式を維持：途中までの印刷・続きの保存・文A（凍結）', cut === CUT_A && (await page.evaluate(() => localStorage.getItem('pdf_progress_v1'))) !== null, cut);
      check('D 購入の導線は隠れている（#673。購入再開まで）', !(await vis(page, '#pdf-buy-hint')));
      await page.goto(base + '/pdf/pricing?url=' + encodeURIComponent(QS));
      await page.waitForURL(/\/pdf\/pricing\?url=/, { timeout: 10000 });
      check('D 導線を押すと、購入ページ /pdf/pricing へ移る（元の冊子の url= を持つ）・購入欄が見え、「← Make PDF に戻る」は元の冊子へ', (await vis(page, '#pdf-buy')) && decodeURIComponent(page.url()).includes(QS) && decodeURIComponent(await page.getAttribute('#pdf-back', 'href')).includes('/pdf?url=' + QS), page.url());
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* E. 使い放題 */
    {
      const st = { balance: 0, yen_paid: 15000, unlimited: true, base };
      const { ctx, page } = await newPage(browser, st, { used: 1 });
      await page.goto(base + Q); await ready(page);
      check('E 使い放題：残高欄は「使い放題」', (await txt(page, '#pdf-balance')) === '使い放題');
      check('E 生成前：使い放題で最後まで印刷（有料分は引かない）', /^無料枠 2 ページ＋使い放題で、最後まで印刷します（有料分は引きません）$/.test((await txt(page, '#pdf-plan')) || ''), await txt(page, '#pdf-plan'));
      await printOnce(page);
      check('E 印刷後も購入の案内は出ない・/pdf の購入ページへのリンクも隠れる', !(await vis(page, '#pdf-buy-hint')) && !(await vis(page, '#pdf-pricing-link')));
      await page.goto(base + P); await page.waitForFunction(() => /使い放題/.test(document.getElementById('pdf-balance').textContent), null, { timeout: 15000 });
      check('E /pdf/pricing：パック一覧を隠し、案内文を出す・残高欄は「使い放題」', !(await vis(page, '#pdf-packs')) && (await vis(page, '#pdf-buy-unlimited')) && (await txt(page, '#pdf-balance')) === '使い放題');
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* F. 購入 → 戻り → 反映 → 元の冊子 */
    {
      const st = { balance: 0, yen_paid: 0, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + P);
      await Promise.all([page.waitForNavigation({ timeout: 15000 }), page.click('[data-buy="p25"]')]);
      await page.waitForFunction(() => !location.search.includes('credit='), null, { timeout: 15000 });
      const body = st.calls.checkout[0] || {};
      check('F 購入：pack=p25 を送り、戻り先に元の冊子（url=…）が入る', body.pack === 'p25' && /^\/pdf\/pricing\?url=/.test(body.returnPath || '') && decodeURIComponent(body.returnPath).includes(QS), JSON.stringify(body));
      check('F 戻り：購入ページに戻り、credit= を URL から外し、url= は残す', /\/pdf\/pricing\?/.test(page.url()) && page.url().includes('url=') && !page.url().includes('credit='), page.url());
      check('F 戻り：残高がまだ増えていない間は「反映中」', /反映しています/.test((await txt(page, '#pdf-credit-msg')) || ''), await txt(page, '#pdf-credit-msg'));
      st.balance = 25; st.yen_paid = 1000;
      await page.waitForFunction(() => /残高に反映しました/.test((document.getElementById('pdf-credit-msg').textContent || '')), null, { timeout: 15000 });
      check('F 反映：残高に反映した旨と、残高の表示', /残高 25ページ分/.test((await txt(page, '#pdf-credit-msg')) || '') && (await txt(page, '#pdf-balance')) === 'ページ分の残高 25ページ分');
      check('F 反映後は控えを消す（再読み込みで「反映中」を出さない）', (await page.evaluate(() => localStorage.getItem('pdf_credit_pending_v1'))) === null);
      await page.click('#pdf-back');
      await page.waitForURL(/\/pdf\?url=/, { timeout: 10000 });
      await ready(page);
      check('F 「← Make PDF に戻る」で /pdf の元の冊子が自動で生成され、生成前の見込みが出る', await vis(page, '#pdf-result') && decodeURIComponent(page.url()).includes(QS) && /有料分 10 ページ分/.test((await txt(page, '#pdf-plan')) || ''), page.url());
      await printOnce(page);
      check('F 購入後に元の冊子から続きを生成：有料分が引かれる', st.calls.consume.length === 1 && st.balance === 15, JSON.stringify({ c: st.calls.consume.length, b: st.balance }));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    {
      /* 取消し・再読み込みでの確認 */
      const st = { balance: 0, yen_paid: 0, base, checkoutResult: 'cancel' };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + P);
      await Promise.all([page.waitForNavigation({ timeout: 15000 }), page.click('[data-buy="p90"]')]);
      await page.waitForFunction(() => !location.search.includes('credit=') && /完了していません/.test(document.getElementById('pdf-credit-msg').textContent), null, { timeout: 15000 });
      check('F 取り消し：「お支払いは完了していません」・控えなし・URL から外れる', (await page.evaluate(() => localStorage.getItem('pdf_credit_pending_v1'))) === null && page.url().includes('url=') && /\/pdf\/pricing/.test(page.url()));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    {
      const st = { balance: 0, yen_paid: 0, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + '/pdf/pricing?credit=success'); await page.waitForTimeout(1500);
      check('F 反映が遅れる間は「反映中」が出る（控えは残る）', /反映しています/.test((await txt(page, '#pdf-credit-msg')) || '') && (await page.evaluate(() => localStorage.getItem('pdf_credit_pending_v1'))) !== null);
      st.balance = 25; st.yen_paid = 1000;
      await page.reload(); await page.waitForTimeout(2500);
      check('F 再読み込みで確認できる（控えがあれば続きを確かめる）', /残高に反映しました/.test((await txt(page, '#pdf-credit-msg')) || ''), await txt(page, '#pdf-credit-msg'));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    {
      const st = { balance: 0, yen_paid: 15000, unlimited: true, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + P); await page.waitForFunction(() => /使い放題/.test(document.getElementById('pdf-balance').textContent), null, { timeout: 15000 });
      check('F 使い放題の人には購入ボタンが見えない（Checkout へ進む道がない）', !(await vis(page, '[data-buy="p25"]')) && !(await vis(page, '[data-buy="unlimited"]')) && st.calls.checkout.length === 0);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* G. /account */
    {
      const st = { balance: 25, yen_paid: 1000, base, ledger: [
        { id: 2, kind: 'consume', pages: -10, yen_paid: 0, pack: null, created_at: '2026-12-11T01:00:00Z' },
        { id: 1, kind: 'purchase', pages: 25, yen_paid: 1000, pack: 'p25', created_at: '2026-12-10T01:00:00Z' }] };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + '/account'); await page.waitForFunction(() => /ページ分$/.test(document.getElementById('acct-credit-balance').textContent), null, { timeout: 15000 });
      check('G /account：残高・累計の支払い・使い放題か', (await txt(page, '#acct-credit-balance')) === '25ページ分' && /¥1,000/.test((await txt(page, '#acct-credit-paid')) || '') && /¥18,000 に達すると/.test((await txt(page, '#acct-credit-unlimited')) || ''));
      const hist = await page.$$eval('#acct-credit-history li', (ls) => ls.map((l) => l.querySelector('span').textContent));
      check('G /account：購入・使用の履歴（新しい順）', hist.length === 2 && /^使用/.test(hist[0]) && /−10ページ分/.test(hist[0]) && /^購入\s+25ページ分\s+\+25ページ分\s+¥1,000/.test(hist[1]), hist.join(' | '));
      await page.click('#acct-delete');
      await page.waitForFunction(() => !document.getElementById('acct-delete-credit').hidden, null, { timeout: 5000 });
      const w = await txt(page, '#acct-delete-credit');
      check('G 退会の確認：残高を表示し、消える・元に戻せない・返金しない旨', /25ページ分/.test(w || '') && /消えます/.test(w || '') && /元に戻せず、返金もしません/.test(w || ''), w);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    {
      const st = { balance: 0, yen_paid: 0, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + '/account'); await page.waitForFunction(() => /ページ分$/.test(document.getElementById('acct-credit-balance').textContent), null, { timeout: 15000 });
      await page.click('#acct-delete'); await page.waitForTimeout(800);
      check('G 残高0：退会の確認に残高の注意は出さない（静寂）', !(await vis(page, '#acct-delete-credit')) && await vis(page, '#acct-confirm'));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    {
      const st = { balance: 0, yen_paid: 15000, unlimited: true, base };
      const { ctx, page } = await newPage(browser, st);
      await page.goto(base + '/account'); await page.waitForFunction(() => /ページ分$/.test(document.getElementById('acct-credit-balance').textContent), null, { timeout: 15000 });
      check('G 使い放題：/account に使い放題と出て、購入リンクは隠れる', /使い放題です/.test((await txt(page, '#acct-credit-unlimited')) || '') && !(await vis(page, '#acct-credit-buy')));
      await page.click('#acct-delete'); await page.waitForFunction(() => !document.getElementById('acct-delete-credit').hidden, null, { timeout: 5000 });
      check('G 使い放題の退会：権利と台帳が消える旨', /使い放題の権利/.test((await txt(page, '#acct-delete-credit')) || ''));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* H. /tokushoho */
    {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
      const page = await ctx.newPage(); page.errors = []; page.csp = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      page.on('console', (msg) => { if (/Content Security Policy|Refused to connect/.test(msg.text())) page.csp.push(msg.text()); });
      const r1 = await page.goto(base + '/tokushoho'); const r2 = await page.goto(base + '/tokushoho/');
      const T = await page.$eval('main', (m) => m.textContent.replace(/\s+/g, ' '));
      const robots = await page.$eval('head', (h) => (h.querySelector('meta[name=robots]') || {}).content || '');
      const canon = await page.$eval('link[rel=canonical]', (l) => l.href);
      check('H /tokushoho：配信（末尾スラッシュも）・h1 は1つ・canonical・noindex なし', r1.status() === 200 && r2.status() === 200 && (await page.$$('h1')).length === 1 && canon === 'https://moreskosh.com/tokushoho' && !/noindex/i.test(robots) && !/noindex/i.test(r1.headers()['x-robots-tag'] || ''));
      check('H 販売者氏名を表示・住所と電話番号は「請求があれば遅滞なく開示」・連絡先メール', /販売者.*南田浩喜/.test(T) && /所在地・電話番号.*請求があれば、遅滞なく開示します/.test(T) && /info@moreskosh\.com/.test(T) && !/\d{2,4}-\d{2,4}-\d{3,4}/.test(T));
      check('H 販売価格：¥1,000／¥3,000／¥15,000・¥40/ページ・累計18,000円・税込・月1,000円／年9,800円・学生無料', /1,000円/.test(T) && /3,000円/.test(T) && /15,000円/.test(T) && /40円/.test(T) && /18,000円/.test(T) && /税込/.test(T) && /月額プラン 1,000円、年額プラン 9,800円/.test(T) && /学生は、申告だけで無料/.test(T));
      check('H 支払時期・方法（Stripe・購入時／更新時）・提供時期（決済完了後すぐ）・動作環境', /お支払いは Stripe/.test(T) && /購入のときに、一度だけ/.test(T) && /お支払いの完了後、すぐに使えます/.test(T) && /最新の Chrome・Safari・Firefox・Edge/.test(T));
      check('H 返金：MakePDF の文は凍結どおり（一字一句）・/prep の解約（期間末まで・日割りなし）・退会で残高が消える', T.includes(REFUND) && /支払い済みの期間の終わりまでは使えます/.test(T) && /日割りの返金はしません/.test(T) && /退会すると、未使用のページ分も消えます/.test(T));
      check('H 停止時の保証：原則6か月前に告知・その間は生成も再ダウンロードも可・有償分を払い戻し・買い切りは全量辞書PDF', /原則として6か月前/.test(T) && /生成も、保存した冊子の再ダウンロードもできます/.test(T) && /有償で購入した分を払い戻します/.test(T) && /全量の辞書 PDF/.test(T));
      const hs = await page.$$eval('a', (as) => as.map((a) => a.getAttribute('href')));
      check('H /terms・/privacy へのリンク', hs.includes('/terms') && hs.includes('/privacy'));
      await page.setViewportSize({ width: 390, height: 800 });
      check('H 幅390でも横にはみ出さない', !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
      const core = fs.readFileSync(path.join(PUB, 'sitemap-core.xml'), 'utf8');
      check('H sitemap-core.xml に /tokushoho が載る（canonical と一致）', /<loc>https:\/\/moreskosh\.com\/tokushoho<\/loc>/.test(core));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* I. 規約・プライバシー */
    {
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      await page.goto(base + '/terms'); const T = await page.$eval('main', (m) => m.textContent.replace(/\s+/g, ' ')); const tl = await page.$$eval('a', (as) => as.map((a) => a.getAttribute('href')));
      await page.goto(base + '/privacy'); const P = await page.$eval('main', (m) => m.textContent.replace(/\s+/g, ' ')); const pl = await page.$$eval('a', (as) => as.map((a) => a.getAttribute('href')));
      check('I 規約：ページ分の節（無料枠・有料分¥40・パック・返金（凍結）・台帳の預かり・退会で消える・特商法へのリンク）', /8\. MakePDF のページ分（クレジット）/.test(T) && T.includes(REFUND) && /1ページ分 40円/.test(T) && /台帳/.test(T) && /退会すると、未使用のページ分も、台帳とともに消えます/.test(T) && tl.includes('/tokushoho'));
      check('I 規約：サービス停止時の保証（6か月前・再ダウンロード・有償分の払い戻し・全量辞書PDF）', /原則として6か月前にお知らせします/.test(T) && /有償で購入した分を払い戻します/.test(T) && /全量の辞書 PDF/.test(T));
      check('I 規約：「MakePDF は無料のまま」の記述が残っていない（有料化との矛盾なし）', !/MakePDF は、無料のままです/.test(T + P));
      check('I プライバシー：台帳の項目・Stripe（ページ分の決済）・退会で台帳と未使用のページ分が消える・特商法へのリンク', /MakePDF のページ分の台帳/.test(P) && /ページ分の決済/.test(P) && /未使用のページ分も、台帳とともに消えます/.test(P) && pl.includes('/tokushoho'));
      check('I 呼び方の統一：規約・ポリシーは「MakePDF」「ユーザー」（「/pdf」「利用者」を使わない）', !/\/pdf|利用者/.test(T + P));
      await ctx.close();
    }
    /* J. モジュールの単体 */
    check('J planText：有料分あり／使い放題／なしの文', U.planText({ free: 3, paid: 10, unlimited: false, dec: { final: true } }) === '無料枠 3 ページ＋有料分 10 ページ分を使います' && /使い放題で/.test(U.planText({ free: 0, paid: 0, unlimited: true })) && U.planText({ free: 3, paid: 0, unlimited: false, dec: {} }) === null && U.planText(null) === null);
    check('J balanceText／deleteWarn：読めない・残高0は静寂', U.balanceText(null) === null && U.balanceText({ balance: 3 }) === 'ページ分の残高 3ページ分' && U.deleteWarn(null) === null && U.deleteWarn({ balance: 0 }) === null);
    check('J reflected：購入前の控えより累計が増えたら反映／控えなしは支払いの記録があれば反映済み', U.reflected({ yen_paid: 0 }, { yen_paid: 1000 }) && !U.reflected({ yen_paid: 1000 }, { yen_paid: 1000 }) && U.reflected({ yen_paid: 0 }, { yen_paid: 15000, unlimited: true }) && !U.reflected({ ts: 1 }, { yen_paid: 0 }) && U.reflected({ ts: 1 }, { yen_paid: 1000 }) && !U.reflected({ yen_paid: 0 }, null));
    check('J 画面の返金文言とモジュールの文言が同一', U.REFUND_TEXT === REFUND);
    check('J 画面のエラーなし・CSP の拒否なし', errs.length === 0, errs.slice(0, 3).join(' / '));
  } finally {
    await browser.close();
    srv.close();
  }
  const pass = results.filter(Boolean).length;
  console.log(`\n${pass}/${results.length} PASS`);
  process.exit(pass === results.length ? 0 : 1);
})();
