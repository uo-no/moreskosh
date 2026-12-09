#!/usr/bin/env node
/**
 * verify-prep-billing.cjs — /prep のサブスクリプション（キュー #594）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、
 * Supabase（auth・RPC・表）と Cloudflare の /api/billing/*（Stripe との橋渡し。本体は tests/verify-billing-worker.mjs で検証）は
 * Playwright で横取りして模擬する。実際の Stripe・Supabase には接続しない。
 *
 * 確かめること（完了条件の流れ）：
 *   P1 ログイン済み・未申し込み：/prep は本文の代わりに案内。申し込み（月額・年額）と「学生の方は、申告だけで無料で使えます」が並ぶ
 *   P2 申し込む：月額のボタン → /api/billing/checkout（トークン付き・同じ箇所への戻り先）→ 決済から戻る → 知らせが届くまで待つ → 利用できる
 *   P3 解約する：/account の「お支払いの管理・解約」→ /api/billing/portal → Stripe のポータルへ
 *   P4 解約の後（期間の終わり）：/prep は止まり「書き出し専用」の案内。/account はプランが「書き出し専用」で、書き出しのボタンはそのまま使える
 *   P5 学生：/prep の案内 → 学生の申告 → 申告 → そのまま /prep のその箇所に入れる
 *   P6 /account：プランの状態と学生の状態が同じ欄（/prep の利用とお支払い）に出る。独立した「学生の申告」の欄は無い
 *   P7 壁なし（環境変数 PREP_PAYWALL なし・/api が無い静的配信）：ログインだけで /prep が開く（#588 のまま）
 *   P8 退会：有効な申し込みがあれば先に /api/billing/cancel-now。解約できなければ退会を止める
 *   P9 決済を途中でやめて戻った（?billing=cancel）：案内に「お申し込みは完了していません。」
 *
 * 実行：node tests/browser/verify-prep-billing.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const STORAGE_KEY = 'sb-qtybsbykpkdkpbfvxnwa-auth-token';
const USER = { id: '11111111-2222-3333-4444-555555555555', aud: 'authenticated', role: 'authenticated', email: 'reader@example.com', app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const REF = '/prep/compare?ref=ROM.1.1-7';
const DAY = 86400000;

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function sessionJson() {
  const now = Math.floor(Date.now() / 1000);
  return JSON.stringify({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: USER });
}

/* state：{ sub, subActiveAfter, student, config, cancelNowStatus, log, api } */
async function newPage(browser, base, state) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  state.log = []; state.api = [];
  await ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null; try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    state.log.push({ method: req.method(), path: u.pathname, body });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: data === undefined ? '' : JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    const p = u.pathname;
    if (p === '/auth/v1/user') return json(200, USER);
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student') return json(200, !!(state.student && state.student.student_until >= new Date().toISOString().slice(0, 10)));
    if (p === '/rest/v1/rpc/has_active_subscription') {
      const s = state.sub;
      const ok = !!(s && ['active', 'trialing'].includes(s.status) && (!state.subActiveAfter || Date.now() >= state.subActiveAfter));
      return json(200, ok);
    }
    if (p === '/rest/v1/prep_subscriptions') {
      const s = state.sub && (!state.subActiveAfter || Date.now() >= state.subActiveAfter) ? state.sub : null;
      return one ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: s ? JSON.stringify(s) : 'null' }) : json(200, s ? [s] : []);
    }
    if (p === '/rest/v1/student_declarations') {
      if (req.method() === 'POST') { state.student = Object.assign({ declared_at: '2026-12-09T00:00:00Z', updated_at: '2026-12-09T00:00:00Z', student_until: body.graduation_ym.slice(0, 8) + '31' }, body); return json(201, state.student); }
      return one ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: state.student ? JSON.stringify(state.student) : 'null' }) : json(200, state.student ? [state.student] : []);
    }
    if (p === '/rest/v1/collected_items') return json(200, []);
    if (p === '/rest/v1/viewed_items') return route.fulfill({ status: 201, headers: cors });
    if (p === '/rest/v1/pdf_history') return json(200, []);
    if (p === '/rest/v1/user_settings') return json(200, []);
    if (p === '/rest/v1/rpc/delete_my_account') return json(200, null);
    if (p.startsWith('/storage/v1/object/list/pdf-exports')) return json(200, []);
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    return json(404, { message: 'not mocked: ' + p });
  });
  /* Cloudflare の /api/billing/*（state.config が null なら、本番の Worker が無い静的配信と同じく横取りしない） */
  if (state.config !== null) {
    await ctx.route(base + '/api/billing/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      let body = null; try { body = req.postDataJSON(); } catch (_) { body = null; }
      state.api.push({ method: req.method(), path, body, auth: req.headers()['authorization'] || '' });
      const json = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (path === '/api/billing/config') return json(200, state.config || { paywall: true, billing: 'test' });
      if (path === '/api/billing/checkout') {
        /* 決済が済んだことにする：Webhook の反映は少し遅れて届く（2.5 秒後から有効） */
        state.sub = { status: 'active', plan: body.plan, current_period_end: new Date(Date.now() + 30 * DAY).toISOString(), cancel_at_period_end: false, updated_at: new Date().toISOString() };
        state.subActiveAfter = Date.now() + 2500;
        const u = new URL(body.return, base); u.searchParams.set('billing', 'done');
        return json(200, { url: u.toString() });
      }
      if (path === '/api/billing/portal') return json(200, { url: base + '/__fake_stripe_portal' });
      if (path === '/api/billing/cancel-now') {
        if (state.cancelNowStatus && state.cancelNowStatus !== 200) return json(state.cancelNowStatus, { error: 'billing_failed' });
        if (state.sub) state.sub.status = 'canceled';
        return json(200, { ok: true, canceled: true });
      }
      return json(404, { error: 'not_found' });
    });
  }
  await ctx.route(base + '/__fake_stripe_portal', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe portal (fake)</title>' }));
  await ctx.addInitScript(({ key, s }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem(key, s);
    localStorage.setItem('acct_last_used_v1', String(Date.now()));
    localStorage.setItem('acct_last_touch_v1', String(Date.now()));
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  page.on('dialog', (d) => d.dismiss());
  return { ctx, page };
}
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
const text = (page, sel) => page.textContent(sel).catch(() => '');
const contentOpen = (page) => page.waitForFunction(() => { const b = document.querySelector('#cmp-bar'); return b && !b.hidden && b.children.length > 0; }, null, { timeout: 30000 }).then(() => true, () => false);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── P1・P2：未申し込み → 申し込む → 利用できる ───── */
  {
    const state = { sub: null, student: null };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + REF);
    await page.waitForSelector('#cmp-gate-h', { timeout: 20000 });
    const h = await text(page, '#cmp-gate-h');
    const plans = await page.$$eval('[data-plan]', (a) => a.map((b) => b.dataset.plan + '|' + b.textContent.trim()));
    const stu = await page.getAttribute('[data-gate-student]', 'href');
    const body = await text(page, '#cmp-main');
    check('P1a 未申し込み：本文の代わりに「/prep のご利用」の案内（箇所バーは出さない）', h === '/prep のご利用' && !(await visible(page, '#cmp-bar')), h);
    check('P1b 申し込みの案内：月額 ¥1,000・年額 ¥9,800 のボタン', plans.join() === 'monthly|月額で申し込む（月 ¥1,000）,yearly|年額で申し込む（年 ¥9,800）', plans.join());
    check('P1c 並べて「学生の方は、申告だけで無料で使えます」と申告ページ（戻り先＝この箇所）への入口', /学生の方は、申告だけで無料で使えます。/.test(body) && stu === '/account/student?return=' + encodeURIComponent(REF), stu);
    check('P1d 読むことと検索は無料のまま、と案内する', /本文を読むことと検索は、ログインなしで、無料で使えます/.test(body));
    check('P1e 判定に is_student と has_active_subscription を読む（1か所の判定）', state.log.some((l) => l.path === '/rest/v1/rpc/is_student') && state.log.some((l) => l.path === '/rest/v1/rpc/has_active_subscription'));

    await page.click('[data-plan="monthly"]');
    const req = state.api.find((a) => a.path === '/api/billing/checkout');
    check('P2a 申し込み：/api/billing/checkout に月額・トークン付き・戻り先＝この箇所', !!req && req.body.plan === 'monthly' && req.auth === 'Bearer test-access-token' && req.body.return === REF, req && JSON.stringify(req.body));
    const sawWait = await page.waitForSelector('text=お申し込みを確かめています', { timeout: 5000 }).then(() => true, () => false);
    check('P2b 決済から戻った直後：知らせが届くまで「確かめています」で待つ', sawWait);
    const opened = await contentOpen(page);
    const u = new URL(page.url());
    check('P2c 知らせが届いたら、そのまま /prep のその箇所が開く（利用できる）', opened && u.searchParams.get('ref') === 'ROM.1.1-7', page.url());
    check('P2d 戻りの印（billing=done）は URL から消える', !u.searchParams.has('billing'));
    check('P2e エラー・CSP 違反なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));

    /* ───── P3：/account から解約の入口 ───── */
    state.sub.cancel_at_period_end = false;
    await page.goto(base + '/account');
    await page.waitForFunction(() => !/確かめています/.test(document.getElementById('acct-plan-status').textContent), null, { timeout: 10000 });
    const plan = await text(page, '#acct-plan-status');
    check('P3a /account：プラン「月額（次の更新：…）」', /^月額（次の更新：\d{4}年\d{1,2}月\d{1,2}日）$/.test(plan.trim()), plan);
    check('P3b 申し込み中は申し込みボタンを出さず、「お支払いの管理・解約」を出す', !(await visible(page, '#acct-plan-monthly')) && await visible(page, '#acct-plan-portal'));
    await page.click('#acct-plan-portal');
    await page.waitForURL(base + '/__fake_stripe_portal', { timeout: 10000 }).catch(() => {});
    const pr = state.api.find((a) => a.path === '/api/billing/portal');
    check('P3c 解約の入口：/api/billing/portal（戻り先 /account）→ Stripe のポータルへ移る', !!pr && pr.body.return === '/account' && page.url() === base + '/__fake_stripe_portal', page.url());

    /* ポータルで解約を予約した → 期間の終わりまでは使える */
    state.sub.cancel_at_period_end = true;
    await page.goto(base + '/account');
    await page.waitForFunction(() => /解約/.test(document.getElementById('acct-plan-status').textContent), null, { timeout: 10000 }).catch(() => {});
    check('P3d 解約の予約中：「月額（…で解約。それまでは使えます）」', /^月額（\d{4}年\d{1,2}月\d{1,2}日で解約。それまでは使えます）$/.test((await text(page, '#acct-plan-status')).trim()), await text(page, '#acct-plan-status'));
    await page.goto(base + REF);
    check('P3e 解約の予約中も /prep は使える', await contentOpen(page));

    /* ───── P4：期間が終わった（canceled）→ 書き出し専用 ───── */
    state.sub.status = 'canceled';
    await page.goto(base + REF);
    await page.waitForSelector('#cmp-gate-h', { timeout: 20000 });
    const g = await text(page, '#cmp-main');
    check('P4a 解約の後：/prep は止まり、アカウントは残って書き出せる旨の案内', /お申し込みの期間が終わったため、\/prep は使えなくなっています/.test(g) && /書き出せます/.test(g) && !(await visible(page, '#cmp-bar')));
    check('P4b 書き出し専用の案内からアカウントの画面へ行ける・もう一度申し込める', (await page.$$('a[href="/account"]')).length > 0 && (await page.$$('[data-plan]')).length === 2);
    await page.goto(base + '/account');
    await page.waitForFunction(() => /書き出し専用/.test(document.getElementById('acct-plan-status').textContent), null, { timeout: 10000 }).catch(() => {});
    check('P4c /account：プラン「書き出し専用」', /^書き出し専用/.test((await text(page, '#acct-plan-status')).trim()), await text(page, '#acct-plan-status'));
    check('P4d 書き出しの3つのボタンはそのまま使える・領収書のためポータルの入口も残る', await visible(page, '#acct-export-txt') && await visible(page, '#acct-export-docx') && await visible(page, '#acct-export') && await visible(page, '#acct-plan-portal'));
    const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
    await page.click('#acct-export');
    const d = await dl;
    check('P4e 書き出し専用の状態でも、全部の控え（JSON）を書き出せる', !!d && /\.json$/.test(d.suggestedFilename()), d && d.suggestedFilename());
    check('P4f エラー・CSP 違反なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }

  /* ───── P5・P6：学生の申告 → そのまま /prep ───── */
  {
    const state = { sub: null, student: null };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + REF);
    await page.waitForSelector('[data-gate-student]', { timeout: 20000 });
    await page.click('[data-gate-student]');
    await page.waitForSelector('#acct-student-form', { state: 'visible', timeout: 10000 });
    const su = new URL(page.url());
    check('P5a 案内から学生の申告ページへ（戻り先＝この /prep の箇所）', su.pathname === '/account/student' && su.searchParams.get('return') === REF && (await page.getAttribute('#acct-back', 'href')) === REF, page.url());
    const nextYear = new Date().getFullYear() + 1;
    await page.fill('#acct-st-school', 'テスト神学校');
    await page.fill('#acct-st-grade', '2年');
    await page.fill('#acct-st-ym', `${nextYear}-03`);
    await page.click('#acct-st-save');
    await page.waitForURL((u) => u.pathname === '/prep/compare', { timeout: 10000 }).catch(() => {});
    const opened = await contentOpen(page);
    check('P5b 申告したら、そのまま /prep のその箇所に入れる（Stripe は通らない）', opened && new URL(page.url()).searchParams.get('ref') === 'ROM.1.1-7' && !state.api.some((a) => a.path === '/api/billing/checkout'), page.url());

    await page.goto(base + '/account');
    await page.waitForFunction(() => /学生/.test(document.getElementById('acct-plan-status').textContent), null, { timeout: 10000 }).catch(() => {});
    const plan = (await text(page, '#acct-plan-status')).trim();
    const stu = (await text(page, '#acct-student-status')).trim();
    check('P6a /account：プラン「学生（…まで。お支払いはありません）」', new RegExp(`^学生（${nextYear}年3月31日まで。お支払いはありません）$`).test(plan), plan);
    check('P6b 学生の状態は同じ欄の1行（申告済み・期限）＋変更へのリンク', (await page.$('#acct-plan #acct-student')) !== null && new RegExp(`^申告済み（${nextYear}年3月31日まで学生の扱い）$`).test(stu) && (await text(page, '#acct-student-link')).trim() === '変更・取り消し' && (await page.getAttribute('#acct-student-link', 'href')) === '/account/student', stu);
    check('P6c 独立した「学生の申告」の欄（見出し）は無い', (await page.$$eval('#acct-in h2', (a) => a.map((x) => x.textContent.trim()))).join('|') === 'ログイン|/prep の利用とお支払い|データの書き出し|退会');
    check('P6d 学生には申し込みボタンを出さない', !(await visible(page, '#acct-plan-monthly')) && !(await visible(page, '#acct-plan-yearly')));
    check('P6e エラー・CSP 違反なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }

  /* ───── P6f：未申し込み・未申告の /account ───── */
  {
    const state = { sub: null, student: null };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account');
    await page.waitForFunction(() => !/確かめています/.test(document.getElementById('acct-plan-status').textContent), null, { timeout: 10000 });
    check('P6f 未申し込み：プラン「無料」・学生の行「未申告」＋申告するリンク・申し込みボタン2つ', /^無料/.test((await text(page, '#acct-plan-status')).trim()) && /^未申告/.test((await text(page, '#acct-student-status')).trim()) && (await text(page, '#acct-student-link')).trim() === '申告する' && await visible(page, '#acct-plan-monthly') && await visible(page, '#acct-plan-yearly') && !(await visible(page, '#acct-plan-portal')));
    await page.click('#acct-plan-yearly');
    await page.waitForFunction(() => /反映されました/.test(document.getElementById('acct-msg').textContent), null, { timeout: 15000 }).catch(() => {});
    const req = state.api.find((a) => a.path === '/api/billing/checkout');
    check('P6g /account からの申し込み：年額・決済の後は /account に戻り（/prep への導線は足さない）、知らせが届いたらプランが「年額」になる', !!req && req.body.plan === 'yearly' && req.body.return === '/account' && new URL(page.url()).pathname === '/account' && !new URL(page.url()).searchParams.has('billing') && /^年額（次の更新：/.test((await text(page, '#acct-plan-status')).trim()), await text(page, '#acct-plan-status'));
    await ctx.close();
  }

  /* ───── P7：壁なし（/api が無い静的配信＝環境変数なしと同じ） ───── */
  {
    const state = { sub: null, student: null, config: null };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + REF);
    check('P7a 壁なし：未申し込み・未申告でも、ログインだけで /prep が開く（#588 のまま）', await contentOpen(page) && !(await page.$('#cmp-gate-h')));
    check('P7b 壁なしでは申し込み・学生の判定を読みに行かない', !state.log.some((l) => /has_active_subscription|is_student/.test(l.path)));
    await page.goto(base + '/account');
    await page.waitForFunction(() => !/確かめています/.test(document.getElementById('acct-plan-status').textContent), null, { timeout: 10000 });
    check('P7c /account：壁なしの間は「ログインだけで /prep を使えます」と添え、申し込みボタンは出さない', /ログインだけで \/prep を使えます/.test(await text(page, '#acct-plan-status')) && !(await visible(page, '#acct-plan-monthly')));
    await ctx.close();
  }

  /* ───── P8：退会の前の解約 ───── */
  {
    const state = { sub: { status: 'active', plan: 'monthly', current_period_end: new Date(Date.now() + 20 * DAY).toISOString(), cancel_at_period_end: false }, student: null, cancelNowStatus: 502 };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account');
    await page.waitForSelector('#acct-delete', { state: 'visible', timeout: 10000 });
    await page.click('#acct-delete');
    await page.click('#acct-delete-go');
    await page.waitForTimeout(800);
    check('P8a 解約できない（/api の失敗）なら退会を止める（delete_my_account を呼ばない・エラーを出す）', state.api.some((a) => a.path === '/api/billing/cancel-now') && !state.log.some((l) => l.path === '/rest/v1/rpc/delete_my_account') && /解約できなかったため、退会を止めました/.test(await text(page, '#acct-msg')));
    state.cancelNowStatus = 200;
    await page.click('#acct-delete-go');
    await page.waitForFunction(() => /退会しました/.test(document.getElementById('acct-msg').textContent), null, { timeout: 10000 }).catch(() => {});
    const iCancel = state.api.map((a) => a.path).lastIndexOf('/api/billing/cancel-now');
    check('P8b 解約できたら退会（cancel-now の後に delete_my_account）', iCancel >= 0 && state.log.some((l) => l.path === '/rest/v1/rpc/delete_my_account') && /退会しました/.test(await text(page, '#acct-msg')));
    await ctx.close();
  }

  /* ───── P9：決済を途中でやめた ───── */
  {
    const state = { sub: null, student: null };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + REF + '&billing=cancel');
    await page.waitForSelector('#cmp-gate-h', { timeout: 20000 });
    check('P9 決済を途中でやめて戻った：「お申し込みは完了していません。」と案内し、印は URL から消す', /お申し込みは完了していません。/.test(await text(page, '.cmp-gate-msg')) && !new URL(page.url()).searchParams.has('billing'));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} PASS`);
  if (failed) process.exit(1);
  console.log('ALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
