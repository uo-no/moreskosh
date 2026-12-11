#!/usr/bin/env node
/**
 * verify-billing.cjs — /prep の有料化（キュー #594）のブラウザ検証：申し込む → 利用できる → 解約する → 書き出し専用、の画面の流れ
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase と /api/billing/*（Worker）への通信は
 * Playwright で横取りして模擬する（実際の Stripe・Supabase には接続しない。Worker 自体は tests/verify-billing-worker.mjs が確かめる）。
 *
 * 確かめること：
 *   A. 申し込み前（ログイン済み・学生でない・サブスクなし）：/prep は本文を読み込まず「ご利用プランが必要です」。/account に月・年の申し込みボタン
 *   B. 申し込む：/account の「月 ¥1,000 で申し込む」で /api/billing/checkout に plan と本人のトークンを送り、返った Stripe の画面へ移る。
 *      戻り（?billing=success）で受け付けの知らせを出し、URL から billing を消す。受け付けがまだ（503）なら知らせだけ
 *   C. 利用できる：サブスクが有効なら /prep が開く。/account に「月額プランをご利用中（次の更新…）」と「お支払いの管理・解約」
 *   D. 解約する：「お支払いの管理・解約」で /api/billing/portal へ。解約予約中は期間の終わりまで /prep が開き、/account にその旨
 *   E. 書き出し専用：期間が終わった（canceled）ら /prep は案内に戻り（「終了しています」）、/account から書き出し（テキスト・全部の控え）はそのまま
 *   F. 学生：申告が有効なら Stripe を通さずに /prep が開き、/account は「学生の申告により無料」で申し込みボタンを出さない
 *   G. 退会：続いているサブスクがあれば止め、解約を先に案内する
 *   I. 無料モニター（#665）：付与が有効なら /prep が開き、/account・ホームは「モニターとして無料（期限）」で申し込みを出さない。
 *      期限切れは通常の案内に戻り、書き出しはできる。重なったときの表示の優先は モニター → 学生 → サブスク
 *   H. 画面のエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-billing.cjs
 */
'use strict';
const fs = require('fs');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, USER, sessionJson } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const PREP = '/prep/rom/1-1-7';
const DAY = 86400e3;
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const subRow = (over) => Object.assign({ status: 'active', plan: 'monthly', current_period_end: new Date(Date.now() + 20 * DAY).toISOString(), cancel_at_period_end: false, updated_at: '2026-12-09T00:00:00Z' }, over);

async function newPage(browser, base, state) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  state.log = [];
  await ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*' };
    state.log.push({ method: req.method(), path: u.pathname });
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/auth/v1/user') return json(200, USER);
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student') return json(200, !!state.student);
    /* #665：無料モニター。state.monitor が無いケースは、マイグレーション未実行（404）のまま＝付与なしとして動くことも兼ねて確かめる */
    if (p === '/rest/v1/rpc/is_monitor' && state.monitor) return json(200, state.monitor.active);
    if (p === '/rest/v1/monitor_grants' && state.monitor) return json(200, [{ expires_on: state.monitor.expires_on, granted_at: '2026-12-12T00:00:00Z' }]);
    if (p === '/rest/v1/student_declarations') return state.student ? json(200, { school: 'X', grade: '2年', graduation_ym: '2027-03-01', student_until: '2027-03-31', declared_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }) : json(200, []);
    if (p === '/rest/v1/subscriptions') return json(200, state.sub ? [state.sub] : []);  /* maybeSingle は配列で受ける（無ければ []） */
    if (p === '/rest/v1/rpc/delete_my_account') return state.sub && !state.sub.cancel_at_period_end && state.sub.status === 'active' ? json(400, { code: 'P0001', message: 'subscription active', hint: '先に解約' }) : json(200, null);
    if (p === '/rest/v1/user_settings') return json(200, []);
    if (p === '/rest/v1/collected_items') return json(200, state.collected || []);
    if (p === '/rest/v1/viewed_items' || p === '/rest/v1/pdf_history') return json(req.method() === 'POST' ? 201 : 200, []);
    if (p.startsWith('/storage/v1/object/list/')) return json(200, []);
    return json(404, { message: 'not mocked: ' + p });
  });
  /* Worker の /api/billing/*（同じサイト）。本番では Stripe の画面の URL を返す。ここでは同じサイトの目印のページへ */
  await ctx.route(base + '/api/billing/**', async (route) => {
    const req = route.request();
    state.api = state.api || [];
    state.api.push({ path: new URL(req.url()).pathname, auth: req.headers()['authorization'], body: req.postDataJSON() });
    if (state.apiStatus) return route.fulfill({ status: state.apiStatus, contentType: 'application/json', body: JSON.stringify({ error: state.apiError }) });
    const kind = /portal/.test(req.url()) ? 'portal' : 'checkout';
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: `${base}/favicon.svg?stripe=${kind}` }) });
  });
  await ctx.addInitScript(({ key, s }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem(key, s);
    localStorage.setItem('acct_last_used_v1', String(Date.now()));
    localStorage.setItem('acct_last_touch_v1', String(Date.now()));
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  page.errors = []; page.csp = []; page.reqs = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/.test(t)) page.csp.push(t); });
  page.on('request', (r) => page.reqs.push(r.url()));
  return { ctx, page };
}
const settle = (page, ms) => page.waitForTimeout(ms || 700);
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
async function prepState(page) {
  await page.waitForSelector('.cmp-gate, .cmp-pane', { timeout: 20000 }).catch(() => null);
  await settle(page, 400);
  return { gate: await page.textContent('#cmp-gate-h').catch(() => null), pane: !!(await page.$('.cmp-pane')), bible: page.reqs.some((u) => /\/bible_data\//.test(u)) };
}
const allErrors = [];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── A・B：申し込み前 → 申し込む ───── */
  {
    const state = { sub: null };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('A 申し込み前：/prep は本文を読み込まず「ご利用プランが必要です」', st.gate === 'ご利用プランが必要です' && !st.pane && !st.bible, JSON.stringify(st));
    const links = await page.$$eval('.cmp-gate a', (a) => a.map((x) => x.getAttribute('href')));
    check('A 案内からご利用プラン（/account・戻り先付き）と学生の申告へ行ける。ログインの案内ではない', links.some((h) => h.startsWith('/account?return=%2Fprep%2From%2F1-1-7') && h.endsWith('#acct-billing')) && links.includes('/account/student') && !(await page.$('[data-gate-login]')), links.join(' '));
    await page.goto(base + '/account');
    await settle(page, 900);
    check('A /account：申し込みボタン（月 ¥1,000・年 ¥9,800）が出て、管理・解約は出ない', (await visible(page, '#acct-buy-monthly')) && (await visible(page, '#acct-buy-yearly')) && !(await visible(page, '#acct-portal')) && /ご利用プランでお使いいただけます/.test(await page.textContent('#acct-billing-status')), await page.textContent('#acct-billing-status'));
    await Promise.all([page.waitForURL(/stripe=checkout/, { timeout: 10000 }).catch(() => null), page.click('#acct-buy-monthly')]);
    const call = (state.api || []).find((x) => x.path === '/api/billing/checkout');
    check('B 申し込む：/api/billing/checkout に月額と本人のトークンを送り、返った画面（Stripe）へ移る', call && call.body.plan === 'monthly' && call.auth === 'Bearer test-access-token' && /stripe=checkout/.test(page.url()), JSON.stringify(call) + ' ' + page.url());
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }
  {
    const state = { sub: null, apiStatus: 503, apiError: 'billing_not_configured' };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account');
    await settle(page, 900);
    await page.click('#acct-buy-yearly');
    await settle(page, 600);
    check('B 受け付けがまだ（Worker が 503）なら、移らずに知らせだけ出す', new URL(page.url()).pathname === '/account' && /まだ始まっていません/.test(await page.textContent('#acct-msg')) && state.api[0].body.plan === 'yearly', await page.textContent('#acct-msg'));
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── B（戻り）・C：利用できる ───── */
  {
    const state = { sub: subRow() };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account?billing=success');
    await settle(page, 900);
    check('B 戻り（?billing=success）：受け付けの知らせを出し、URL から billing を消す', /お申し込みを受け付けました/.test(await page.textContent('#acct-msg')) && !/billing=/.test(page.url()), page.url());
    check('C /account：「月額プランをご利用中（次の更新…）」と「お支払いの管理・解約」。申し込みボタンは出ない', /月額プランをご利用中です（次の更新：\d{4}年\d+月\d+日）/.test(await page.textContent('#acct-billing-status')) && (await visible(page, '#acct-portal')) && !(await visible(page, '#acct-buy-monthly')), await page.textContent('#acct-billing-status'));
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('C 利用できる：サブスクが有効なら /prep が開く', st.pane && !st.gate && st.bible, JSON.stringify(st));
    /* D：解約する（ポータルへ） */
    await page.goto(base + '/account');
    await settle(page, 900);
    await Promise.all([page.waitForURL(/stripe=portal/, { timeout: 10000 }).catch(() => null), page.click('#acct-portal')]);
    check('D 解約する：「お支払いの管理・解約」で /api/billing/portal へ送り、返った画面（Stripe のカスタマーポータル）へ移る', state.api.some((x) => x.path === '/api/billing/portal' && x.auth === 'Bearer test-access-token') && /stripe=portal/.test(page.url()), page.url());
    /* G：退会は止める */
    await page.goto(base + '/account');
    await settle(page, 900);
    await page.click('#acct-delete'); await page.click('#acct-delete-go');
    await settle(page, 800);
    check('G 退会：続いているサブスクがあれば止め、先に解約するよう案内する', /先に「お支払いの管理・解約」で解約してから退会してください/.test(await page.textContent('#acct-msg')), await page.textContent('#acct-msg'));
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── D：解約予約中（期間の終わりまでは使える） ───── */
  {
    const state = { sub: subRow({ cancel_at_period_end: true, plan: 'yearly', current_period_end: new Date(Date.now() + 5 * DAY).toISOString() }) };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account');
    await settle(page, 900);
    check('D 解約予約中：/account に「解約の手続き済み、○○まで使える・その後も書き出しはできる」', /年額プランは解約の手続き済みです。\d{4}年\d+月\d+日まで \/prep を使えます。その後も、持ち物の書き出しはできます。/.test(await page.textContent('#acct-billing-status')), await page.textContent('#acct-billing-status'));
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('D 解約予約中：期間の終わりまでは /prep が開く', st.pane && !st.gate, JSON.stringify(st));
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── E：期間が終わった（書き出し専用） ───── */
  {
    const state = { sub: subRow({ status: 'canceled', current_period_end: new Date(Date.now() - DAY).toISOString(), cancel_at_period_end: true }), collected: [{ id: 'c1', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, body: '解約前のメモ', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }] };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('E 解約後（canceled）：/prep は本文を読み込まず案内に戻る（「ご利用プランは終了しています」）', st.gate === 'ご利用プランが必要です' && !st.pane && !st.bible && /ご利用プランは終了しています/.test(await page.textContent('.cmp-gate')), JSON.stringify(st));
    await page.goto(base + '/account');
    await settle(page, 900);
    check('E /account：「終了しています・書き出しはいつでもできる」と、申し込み直しのボタン', /ご利用プランは終了しています。.*持ち物の書き出しは、このページからいつでもできます。/.test(await page.textContent('#acct-billing-status')) && (await visible(page, '#acct-buy-monthly')), await page.textContent('#acct-billing-status'));
    const dl = page.waitForEvent('download');
    await page.click('#acct-export-txt');
    const txt = fs.readFileSync(await (await dl).path(), 'utf8');
    const dl2 = page.waitForEvent('download');
    await page.click('#acct-export');
    const js = JSON.parse(fs.readFileSync(await (await dl2).path(), 'utf8'));
    check('E 書き出し専用：解約後もテキスト・全部の控えを書き出せる（持ち物はそのまま）', txt.includes('解約前のメモ') && js.collected.length === 1 && js.collected[0].body === '解約前のメモ', `txt=${txt.length}B collected=${js.collected.length}`);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── F：学生（Stripe を通さない） ───── */
  {
    const state = { sub: null, student: true };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('F 学生：申告が有効ならサブスクなしで /prep が開く', st.pane && !st.gate, JSON.stringify(st));
    await page.goto(base + '/account');
    await settle(page, 900);
    check('F 学生：/account は「学生の申告により、/prep を無料で使えます（2027年3月31日まで）」で、申し込みボタンを出さない', /学生の申告により、\/prep を無料で使えます（2027年3月31日まで）/.test(await page.textContent('#acct-billing-status')) && !(await visible(page, '#acct-buy-monthly')), await page.textContent('#acct-billing-status'));
    check('F 学生：/api/billing（Stripe）には一度も行かない', !(state.api || []).length);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── I：無料モニター（#665。運営者が付与・期限1年。Stripe を通さない） ───── */
  {
    const state = { sub: null, monitor: { active: true, expires_on: '2027-12-12' } };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('I モニター：付与が有効ならサブスクも学生の申告もなしで /prep が開く', st.pane && !st.gate && st.bible, JSON.stringify(st));
    await page.goto(base + '/account');
    await settle(page, 900);
    const t = await page.textContent('#acct-billing-status');
    check('I モニター：/account は「モニターとして、/prep を無料で使えます（2027年12月12日まで）」で、申し込みボタンも管理・解約も出さない', /^モニターとして、\/prep を無料で使えます（2027年12月12日まで）。$/.test(t) && !(await visible(page, '#acct-buy-monthly')) && !(await visible(page, '#acct-portal')), t);
    await page.goto(base + '/prep/dashboard');
    await page.waitForFunction(() => { const e = document.getElementById('dsh-plan'); return e && /無料|ご利用|確かめられません/.test(e.textContent); }, null, { timeout: 15000 }).catch(() => null);
    const dt = await page.textContent('#dsh-plan').catch(() => '');
    check('I モニター：ホーム（/prep/dashboard）も同じ言い方で、申し込みへのボタンを出さない', /モニターとして、\/prep を無料で使えます（2027年12月12日まで）/.test(dt) && !(await visible(page, '#dsh-plan-go')), dt);
    check('I モニター：/api/billing（Stripe）には一度も行かない', !(state.api || []).length);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }
  {
    /* 期限切れ：行は残るが is_monitor() が false。通常の案内（課金画面）に戻り、書き出しはそのまま */
    const state = { sub: null, monitor: { active: false, expires_on: '2026-12-01' }, collected: [{ id: 'c1', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, body: 'モニター中のメモ', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }] };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + PREP);
    const st = await prepState(page);
    check('I モニター期限切れ：/prep は本文を読み込まず「ご利用プランが必要です」に戻る', st.gate === 'ご利用プランが必要です' && !st.pane && !st.bible, JSON.stringify(st));
    await page.goto(base + '/account');
    await settle(page, 900);
    const t = await page.textContent('#acct-billing-status');
    check('I モニター期限切れ：/account は通常の案内と申し込みボタンに戻る（モニターの表示は出ない）', /ご利用プランでお使いいただけます/.test(t) && !/モニター/.test(t) && (await visible(page, '#acct-buy-monthly')), t);
    const dl = page.waitForEvent('download');
    await page.click('#acct-export-txt');
    const txt = fs.readFileSync(await (await dl).path(), 'utf8');
    check('I モニター期限切れ：集めたもの・メモの書き出しは従来どおりできる', txt.includes('モニター中のメモ'), `txt=${txt.length}B`);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }
  {
    /* 重なり：モニター＋学生＋有効なサブスク。表示はモニターを先に（無料の理由が先）、サブスクが残っているので管理・解約は出す */
    const state = { sub: subRow(), student: true, monitor: { active: true, expires_on: '2027-12-12' } };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account');
    await settle(page, 900);
    const t = await page.textContent('#acct-billing-status');
    check('I 重なり（モニター＋学生＋サブスク）：表示の優先はモニター。申し込みボタンは出さず、続いているサブスクの「管理・解約」は出す', /^モニターとして/.test(t) && !(await visible(page, '#acct-buy-monthly')) && (await visible(page, '#acct-portal')), t);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }
  {
    /* 重なり：学生＋有効なサブスク（モニターなし）は従来どおり学生の表示（優先順位 monitor → student → subscription の後半） */
    const state = { sub: subRow(), student: true, monitor: { active: false, expires_on: '2026-12-01' } };
    const { ctx, page } = await newPage(browser, base, state);
    await page.goto(base + '/account');
    await settle(page, 900);
    const t = await page.textContent('#acct-billing-status');
    check('I 重なり（期限切れモニター＋学生＋サブスク）：期限切れのモニターは表示に出ず、学生の表示になる', /^学生の申告により/.test(t) && (await visible(page, '#acct-portal')), t);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  check('H 画面のエラー・CSP の拒否なし', !allErrors.length, allErrors.join(' | '));
  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
