#!/usr/bin/env node
/**
 * verify-prep-login.cjs — /prep のログイン必須化と未ログイン時の導線（キュー #588）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない）。
 *
 * 確かめること：
 *   A. 未ログインで作業台の箇所URL（/prep/rom/1-1-7。#643 で /prep/compare?ref=… から移行）を開くと、本文・訳・辞書のデータを読まずにログインの案内だけが出る（箇所バー・下部ナビも出ない）
 *   B. 案内で直接ログインできる（#878。Google・メールリンク。/account を経由しない）。戻り先が元の箇所。Google の新しい方式は verify-google-login.cjs
 *   C. ログインから戻る（#access_token=… 付きで元の箇所に来る）と、ログイン済みになり元の箇所がそのまま開く（URL からトークンは消える）
 *   D. ログイン中は従来どおり開く。ログアウト（/account の「この端末でログアウト」・画面を開いたままのログアウト）で案内に切り替わる
 *   E. 無活動30日：31日ぶりに /prep を開くと、この端末をログアウトして案内に知らせを出す（全端末は切らない）
 *   F. リンク切れ等で戻ってきたときは、案内に理由を出し、URL のエラー情報を消す
 *   G. オフラインでトークンの期限が切れていても、ログイン中の端末なら開ける（#552 のオフライン利用を止めない）
 *   H. 本文を読む（リーダー）と検索はログインなしのまま
 *   I. モバイル幅（390px）でも案内が横にはみ出さない。画面のエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-login.cjs  （SHOTS=<dir> で案内の画面のスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, USER, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const DAY = 24 * 60 * 60 * 1000;
const REF = 'ROM.1.1-7';
const PREP = placeUrl(REF);
const SHOTS = process.env.SHOTS || '';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function mockSupabase(ctx, state) {
  state.log = [];
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    state.log.push({ method: req.method(), path: u.pathname, search: u.search, body });
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const p = u.pathname;
    if (p === '/auth/v1/token' && state.offline) return route.abort('internetdisconnected');
    if (p === '/auth/v1/otp') return json(200, {});
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (p === '/auth/v1/user') return json(200, USER);
    if (p === '/auth/v1/authorize') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>authorize</title>' });
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    /* /prep を使える条件の確認（#594）：サブスクが有効な利用者として答える（lib/account-session.cjs の ACTIVE_SUB） */
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/pdf_history') return json(200, []);
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, { session, lastUsed, vp } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 860 } });
  const state = {};
  await mockSupabase(ctx, state);
  await ctx.addInitScript(({ key, s, lu }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    if (s) localStorage.setItem(key, s);
    if (lu != null) { localStorage.setItem('acct_last_used_v1', String(lu)); localStorage.setItem('acct_last_touch_v1', String(Date.now())); }
  }, { key: STORAGE_KEY, s: session || null, lu: lastUsed == null ? null : lastUsed });
  const page = await ctx.newPage();
  page.errors = []; page.csp = []; page.reqs = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  page.on('request', (r) => page.reqs.push(r.url()));
  return { ctx, page, state };
}
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
const gateShown = (page) => visible(page, '.cmp-gate');
const opened = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => true, () => false);
const dataReqs = (page) => page.reqs.filter((u) => /\/(bible_data|translations)\/|\/assets\/data\/(igsd|proper-nouns|sr)\//.test(u));
async function shot(page, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name), fullPage: false }); }

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── A・B：未ログイン ───── */
  {
    const { ctx, page, state } = await newPage(browser);
    await page.goto(base + PREP);
    await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    await page.waitForTimeout(600);
    check('A 未ログイン：ログインの案内が出て、本文の面は出ない', (await gateShown(page)) && !(await page.$('.cmp-pane')) && !(await page.evaluate(() => window.__compare && window.__compare.state.ref)));
    check('A 本文・訳・辞書のデータを読み込まない', dataReqs(page).length === 0, dataReqs(page).slice(0, 3).join(' '));
    check('A 箇所バー・下部ナビ・案内（自分の訳文）は出ない', !(await visible(page, '#cmp-bar')) && !(await visible(page, '#cmp-mnav')) && !(await visible(page, '#cmp-hint')));
    const ret = await page.$eval('[data-gate-login]', (e) => e.dataset.return);
    check('B 案内に「Google でログイン」「メールでログイン」があり、戻り先は元の箇所（#878：/account を経由しない）', ret === PREP && (await visible(page, '#cmp-gate-google')) && (await visible(page, '#cmp-gate-email-open')) && !(await page.$('.cmp-gate a[href^="/account"]')), ret);
    check('B 案内に利用規約・プライバシーポリシーへのリンク', (await visible(page, '.cmp-gate a[href="/terms"]')) && (await visible(page, '.cmp-gate a[href="/privacy"]')));
    check('B 案内に戻り先の箇所を示す', /ローマ.* 1:1–7 に戻ります/.test(await page.textContent('.cmp-gate')), await page.textContent('.cmp-gate p:not(.cmp-gate-sub)'));
    check('A URL の箇所（箇所URL、#643）はそのまま', new URL(page.url()).pathname === PREP && !new URL(page.url()).search, page.url());
    check('A・B 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await shot(page, 'gate-pc.png');
    check('B メール欄は最初は出ない（「メールでログイン」の奥）', !(await visible(page, '#cmp-gate-email')));
    await page.click('#cmp-gate-email-open');
    await page.fill('#cmp-gate-email', 'reader@example.com');
    await page.click('#cmp-gate-email-go');
    await page.waitForTimeout(600);
    const otp = state.log.find((r) => r.path === '/auth/v1/otp');
    check('B メールリンクの戻り先が元の箇所（箇所URL）', otp && new URLSearchParams(otp.search).get('redirect_to') === base + PREP, otp ? decodeURIComponent(otp.search) : 'なし');
    const nav = page.waitForRequest((r) => r.url().startsWith(SB + '/auth/v1/authorize'));
    await page.click('#cmp-gate-google');
    const ar = new URL((await nav).url());
    check('B Google の戻り先も元の箇所', ar.searchParams.get('redirect_to') === base + PREP, ar.searchParams.get('redirect_to'));
    await ctx.close();
  }

  /* ───── C：ログインから戻る（メールリンク・Google とも implicit：#access_token=… が付いて元の箇所へ来る） ───── */
  {
    const { ctx, page, state } = await newPage(browser);
    const now = Math.floor(Date.now() / 1000);
    const hash = `#access_token=test-access-token&refresh_token=test-refresh-token&expires_in=3600&expires_at=${now + 3600}&token_type=bearer&type=magiclink`;
    await page.goto(base + PREP + hash);
    const ok = await opened(page);
    const st = await page.evaluate((k) => ({ stored: !!localStorage.getItem(k), url: location.href, user: window.Account && window.Account.user() }), STORAGE_KEY);
    check('C ログインから戻ると、ログイン済みになり元の箇所が開く', ok && !(await gateShown(page)) && st.stored && st.user && st.user.email === USER.email, JSON.stringify({ ok, stored: st.stored }));
    check('C 開いた箇所は元の箇所（ROM 1:1–7）', ok && JSON.stringify(await page.evaluate(() => window.__compare.state.ref)) === JSON.stringify({ book: 'ROM', ch: 1, from: 1, to: 7 }));
    check('C URL からトークンが消え、箇所URLは残る', !/access_token/.test(st.url) && new URL(st.url).pathname === PREP, st.url);
    check('C 利用者の確認（/auth/v1/user）を経ている', state.log.some((r) => r.path === '/auth/v1/user'));
    check('C 画面のエラーなし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }

  /* ───── C2：入口ページ（/prep）の CTA → dashboard の案内 → /account。ログイン後の戻り先は /prep/dashboard（#657）。
     戻り先の指定が無いときの既定（/account）は変えない ───── */
  {
    const { ctx, page, state } = await newPage(browser);
    await page.goto(base + '/prep');
    await page.click('a.fg-btn >> nth=0');
    await page.waitForSelector('#st-q1:not([hidden])', { timeout: 15000 }).catch(() => null);
    check('C2 CTA → /prep/start（#668：登録なしで3問に答える面）が開く', new URL(page.url()).pathname === '/prep/start' && (await visible(page, '#st-q1')), page.url());
    /* ダッシュボードの未ログイン案内（直接開いた場合）。CTA の行き先は #668 で /prep/start になった */
    await page.goto(base + '/prep/dashboard');
    await page.waitForSelector('#dsh-login', { state: 'visible', timeout: 15000 }).catch(() => null);
    check('C2 /prep/dashboard で、未ログインの案内が出る', new URL(page.url()).pathname === '/prep/dashboard' && (await visible(page, '#dsh-gate')), page.url());
    check('C2 ホームの案内にも、方法選び・無料の範囲・規約とプライバシーのリンクがある（/account を経由しない）', (await visible(page, '#dsh-google')) && (await visible(page, '#dsh-email-open')) && (await visible(page, '#dsh-gate a[href="/terms"]')) && (await visible(page, '#dsh-gate a[href="/privacy"]')) && /ログインなしで使えます/.test(await page.textContent('#dsh-gate')) && !(await page.$('#dsh-gate a[href^="/account"]')));
    await page.click('#dsh-email-open');
    await page.fill('#dsh-email', 'reader@example.com');
    await page.click('#dsh-email-go');
    await page.waitForTimeout(600);
    const otp = state.log.find((r) => r.path === '/auth/v1/otp');
    check('C2 メールで届くリンクの戻り先が /prep/dashboard', otp && new URLSearchParams(otp.search).get('redirect_to') === base + '/prep/dashboard', otp ? decodeURIComponent(otp.search) : 'なし');
    const nav = page.waitForRequest((r) => r.url().startsWith(SB + '/auth/v1/authorize'));
    await page.click('#dsh-google');
    const ar = new URL((await nav).url());
    check('C2 Google の戻り先も /prep/dashboard', ar.searchParams.get('redirect_to') === base + '/prep/dashboard', ar.searchParams.get('redirect_to'));
    await ctx.close();
  }

  /* ───── C2b（#668）：/prep/start の完成画面から登録する。戻り先は /prep/start（戻ってきたら「2週間無料ではじめる」を出す） ───── */
  {
    const { ctx, page, state } = await newPage(browser);
    await page.goto(base + '/prep/start');
    await page.waitForSelector('#st-q1:not([hidden])', { timeout: 15000 });
    for (let i = 0; i < 3; i++) {
      if (i === 1) await page.check('input[name=imp][value=later]');
      if (i === 2) await page.check('input[name=side][value=see]');
      await page.click('#st-next');
    }
    await page.waitForSelector('#st-save', { state: 'visible', timeout: 15000 });
    await page.click('#st-save');
    await page.fill('#st-email', 'reader@example.com');
    await page.click('#st-email-go');
    await page.waitForTimeout(600);
    const otp = state.log.find((r) => r.path === '/auth/v1/otp');
    check('C2b /prep/start：メールで届くリンクの戻り先が /prep/start', otp && new URLSearchParams(otp.search).get('redirect_to') === base + '/prep/start', otp ? decodeURIComponent(otp.search) : 'なし');
    const nav = page.waitForRequest((r) => r.url().startsWith(SB + '/auth/v1/authorize'));
    await page.click('#st-google');
    const ar = new URL((await nav).url());
    check('C2b /prep/start：Google の戻り先も /prep/start', ar.searchParams.get('redirect_to') === base + '/prep/start', ar.searchParams.get('redirect_to'));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(base + '/account');
    await page.waitForSelector('#acct-signin:not([hidden])', { timeout: 15000 }).catch(() => null);
    const nav = page.waitForRequest((r) => r.url().startsWith(SB + '/auth/v1/authorize'));
    await page.click('#acct-google');
    const ar = new URL((await nav).url());
    check('C2 戻り先の指定が無いときの既定は /account のまま', ar.searchParams.get('redirect_to') === base + '/account', ar.searchParams.get('redirect_to'));
    await ctx.close();
  }

  /* ───── D：ログイン中・ログアウト ───── */
  {
    const { ctx, page, state } = await newPage(browser, { session: sessionJson(), lastUsed: Date.now() - DAY });
    await page.goto(base + PREP);
    const ok = await opened(page);
    check('D ログイン中は従来どおり開く（案内は出ない）', ok && !(await gateShown(page)) && /アカウント設定.*@/.test(await page.textContent('#cmp-bar [data-acct-link]')));
    const acctHref = await page.$eval('#cmp-bar [data-acct-link]', (a) => a.getAttribute('href'));
    check('D 箇所バーの「アカウント」は /account?return=<この箇所>', acctHref === '/account?return=' + encodeURIComponent(PREP), acctHref);
    await page.click('#cmp-bar [data-act="settings"]');   /* #647：アカウント設定への入口はアイコンのメニューの中 */
    await page.click('#cmp-bar [data-acct-link]');
    await page.waitForSelector('#acct-in:not([hidden])', { timeout: 15000 }).catch(() => null);
    await page.click('#acct-out-local');
    await page.waitForSelector('#acct-signin:not([hidden])', { timeout: 15000 }).catch(() => null);
    const lo = state.log.filter((r) => r.path === '/auth/v1/logout');
    check('D /account で「この端末でログアウト」（scope=local）', lo.length === 1 && /scope=local/.test(lo[0].search) && !(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)));
    await page.click('#acct-back');
    await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    check('D ログアウト後に戻ると /prep は開けず、案内が出る', (await gateShown(page)) && !(await page.$('.cmp-pane')) && new URL(page.url()).pathname === PREP && !new URL(page.url()).search);
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, { session: sessionJson(), lastUsed: Date.now() });
    await page.goto(base + PREP);
    await opened(page);
    await page.evaluate(() => window.Account.signOut('local'));
    await page.waitForSelector('.cmp-gate', { timeout: 10000 }).catch(() => null);
    check('D 開いたままログアウトすると、本文の面が消えて案内に切り替わる', (await gateShown(page)) && !(await page.$('.cmp-pane')) && !(await visible(page, '#cmp-bar')));
    check('D 画面のエラーなし', !page.errors.length, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── E：無活動30日 ───── */
  {
    const { ctx, page, state } = await newPage(browser, { session: sessionJson(), lastUsed: Date.now() - 31 * DAY });
    await page.goto(base + PREP);
    await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    check('E 31日ぶりなら、この端末をログアウトして案内に知らせる', (await gateShown(page)) && /30日間お使いがなかったため/.test(await page.textContent('.cmp-gate')) && !(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)));
    check('E 全端末は切らない・データは読み込まない', !state.log.some((r) => r.path === '/auth/v1/logout' && /global/.test(r.search)) && dataReqs(page).length === 0);
    await page.reload(); await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    check('E 知らせは一度だけ', !/30日間/.test(await page.textContent('.cmp-gate')));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, { session: sessionJson(), lastUsed: Date.now() - 29 * DAY });
    await page.goto(base + PREP);
    check('E 29日なら続く（使っている限りは切れない・絶対期限なし）', (await opened(page)) && !(await gateShown(page)));
    await ctx.close();
  }

  /* ───── F：リンク切れで戻ってきた ───── */
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(base + PREP + '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    check('F リンク切れ：案内に理由を出す', (await gateShown(page)) && /期限が切れているか、すでに使われています/.test(await page.textContent('.cmp-gate')));
    check('F URL のエラー情報を消し、箇所URLは残す', !/error/.test(page.url()) && new URL(page.url()).pathname === PREP && !new URL(page.url()).search, page.url());
    await ctx.close();
  }

  /* ───── F2（#878）：ホームの案内にも同じ知らせを出す（ホームから送ったリンクは、ホームへ戻ってくるため） ───── */
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(base + '/prep/dashboard#error=access_denied&error_code=otp_expired&error_description=x');
    await page.waitForSelector('#dsh-gate:not([hidden])', { timeout: 15000 }).catch(() => null);
    check('F2 ホーム：リンク切れの理由を出し、説明文は残る', /期限が切れているか、すでに使われています/.test(await page.textContent('#dsh-gate-msg')) && (await visible(page, '#dsh-gate-text')) && !/error/.test(page.url()));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, { session: sessionJson(), lastUsed: Date.now() - 31 * DAY });
    await page.goto(base + '/prep/dashboard');
    await page.waitForSelector('#dsh-gate:not([hidden])', { timeout: 15000 }).catch(() => null);
    check('F2 ホーム：31日ぶりのログアウトを知らせる', /30日間お使いがなかったため/.test(await page.textContent('#dsh-gate-msg')));
    await page.reload(); await page.waitForSelector('#dsh-gate:not([hidden])', { timeout: 15000 }).catch(() => null);
    check('F2 ホーム：知らせは一度だけ', !(await visible(page, '#dsh-gate-msg')));
    await ctx.close();
  }

  /* ───── G：オフラインで期限切れのトークン ───── */
  {
    const { ctx, page, state } = await newPage(browser, { session: sessionJson(-600), lastUsed: Date.now() - DAY });
    state.offline = true;
    /* 本文データは配信を続けたまま、ブラウザにはオフラインと見せ、Supabase への通信は切る（SW のキャッシュでの開き直しは verify-compare-page.cjs の #552） */
    await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false }); });
    /* #594：使える条件（サブスク・学生）はオンラインで確かめた結果をこの端末に残し、オフラインではその期限まで使う。ここでは前にオンラインで確かめた端末を再現する */
    await ctx.addInitScript((uid) => { if (!localStorage.getItem('acct_prep_access_v1')) localStorage.setItem('acct_prep_access_v1', JSON.stringify({ uid, allowed: true, reason: 'subscription', until: new Date(Date.now() + 10 * 86400e3).toISOString() })); }, USER.id);
    const t0 = Date.now();
    await page.goto(base + PREP);
    const ok = await opened(page);
    check('G オフラインでトークンを更新できなくても、ログイン中の端末なら開ける（セッションは消さない）', ok && !(await gateShown(page)) && !!(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)), `開いた=${ok}`);
    check('G トークンの更新を待たずに開く（10秒以内）', ok && Date.now() - t0 < 10000, `${Date.now() - t0}ms`);
    await page.waitForTimeout(35000);  /* supabase-js がトークンの更新をあきらめる（約30秒）まで待つ */
    check('G 更新をあきらめた後も案内に切り替わらない（ログアウト扱いにしない）', !(await gateShown(page)) && !!(await page.$('.cmp-pane')));
    await ctx.close();
  }

  /* ───── G2（#594）：オフラインで、この端末に使える条件の記録が無い（一度もオンラインで確かめていない） ───── */
  {
    const { ctx, page, state } = await newPage(browser, { session: sessionJson(-600), lastUsed: Date.now() - DAY });
    state.offline = true;
    await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false }); });
    await page.goto(base + PREP);
    await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    const h = await page.textContent('#cmp-gate-h').catch(() => '');
    check('G2 オフラインで使える条件の記録が無い端末：本文は開かず「状態を確かめられません」の案内（ログアウト扱いにはしない）', h === 'ご利用の状態を確かめられません' && !(await page.$('[data-gate-login]')) && !!(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)), h);
    await ctx.close();
  }

  /* ───── H：リーダー・検索はログインなし ───── */
  {
    const { ctx, page } = await newPage(browser);
    await page.goto(base + '/ROM/1');
    await page.waitForTimeout(1500);
    check('H リーダーはログインなしで開く（/account にも案内にも行かない）', new URL(page.url()).pathname === '/ROM/1' && !(await page.$('.cmp-gate')) && !page.reqs.some((u) => u.startsWith(SB)));
    const res = await page.goto(base + '/search');
    await page.waitForTimeout(800);
    check('H 検索はログインなしで開く', res.status() === 200 && new URL(page.url()).pathname === '/search' && !(await page.$('.cmp-gate')), page.url());
    await ctx.close();
  }

  /* ───── I：モバイル幅 ───── */
  {
    const { ctx, page } = await newPage(browser, { vp: { width: 390, height: 844 } });
    await page.goto(base + PREP);
    await page.waitForSelector('.cmp-gate', { timeout: 15000 }).catch(() => null);
    await page.waitForTimeout(400);
    const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, btn: Math.min(...[...document.querySelectorAll('.cmp-gate .login-btn')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height)) }));
    check('I モバイル幅：案内が出て横にはみ出さない・ボタンは押しやすい高さ（44px 以上）', (await gateShown(page)) && w.sw <= w.cw && w.btn >= 44 && !(await visible(page, '#cmp-mnav')), JSON.stringify(w));
    check('I 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await shot(page, 'gate-mobile.png');
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
