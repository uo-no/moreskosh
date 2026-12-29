#!/usr/bin/env node
/**
 * verify-google-login.cjs — Google ログインの新しい方式（キュー #878。Google Identity Services ＋ signInWithIdToken）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し、https://moreskosh.com への要求をそこへ向ける
 * （方式の既定は生成元で決まるため）。Google の部品（gsi/client）と Supabase は模擬。実際の Google・Supabase には接続しない。
 *
 * 確かめること：
 *   A. moreskosh.com では4画面（ワークスペースとホームの案内・/account・/prep/start）とも Google の既製ボタンが出て、ログイン後に戻り先が開く
 *   B. nonce：Google にはハッシュ、Supabase には元の値。毎回違う。失敗したら新しい nonce で出し直す
 *   C. ID トークンを URL・localStorage に残さない
 *   D. iPhone・iPad も既定で新しい方式（2026-12-27 実機確認済み）。?google=redirect で従来の方式を指定できる
 *   E. moreskosh.com 以外・部品を読み込めないときは従来の方式
 *   F. ログイン済みの /account と、登録の欄を開く前の /prep/start では、Google に通信しない
 *
 * 実行：node tests/browser/verify-google-login.cjs  （SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, USER, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SITE = 'https://moreskosh.com';
const PREP = '/prep/ROM/1/1-7';
const TOKEN = 'test-google-id-token';
const SHOTS = process.env.SHOTS || '';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* gsi/client の模擬：initialize の内容を残し、renderButton でボタンを1つ置く。押すと callback に ID トークンを渡す */
const GSI = `window.__gsi = [];
window.google = { accounts: { id: {
  initialize(c) { window.__gsi.push(c); },
  renderButton(el, o) { const b = document.createElement('button'); b.type = 'button'; b.className = 'gsi-stub'; b.dataset.text = o.text; b.style.cssText = 'height:40px;width:' + o.width + 'px'; b.textContent = 'Google(stub)';
    b.onclick = () => { o.click_listener(); const c = window.__gsi[window.__gsi.length - 1]; c.callback({ credential: '${TOKEN}' }); }; el.appendChild(b); },
} } };`;

async function newPage(browser, local, { ua, touch, session, gsi = 'ok', vp } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 860 }, userAgent: ua, serviceWorkers: 'block' });
  const st = { log: [], gsi: 0, failToken: 0 };
  if (touch) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
  await ctx.route(SITE + '/**', async (r) => {
    const u = new URL(r.request().url());
    try { await r.fulfill({ response: await r.fetch({ url: local + u.pathname + u.search, maxRedirects: 0 }) }); }
    catch (e) { if (!st.closed) throw e; }   /* 画面を閉じた後に届いた応答だけは捨てる */
  });
  await ctx.route('https://accounts.google.com/**', (r) => { st.gsi++; return gsi === 'ok' ? r.fulfill({ status: 200, contentType: 'text/javascript', body: GSI }) : r.abort(); });
  await ctx.route(SB + '/**', (r) => {
    const req = r.request(); const u = new URL(req.url()); const p = u.pathname;
    let body = null; try { body = req.postDataJSON(); } catch (_) { /* 本文なし */ }
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    st.log.push({ p, q: u.searchParams, body });
    const json = (status, d) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(d) });
    if (p === '/auth/v1/token') return st.failToken-- > 0 ? json(400, { error_code: 'bad_jwt', msg: 'nonce mismatch' }) : json(200, JSON.parse(sessionJson()));
    if (p === '/auth/v1/user') return json(200, USER);
    if (p === '/auth/v1/authorize') return r.fulfill({ status: 200, contentType: 'text/html', body: '<title>authorize</title>' });
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (/\/rpc\/is_/.test(p)) return json(200, false);
    if (/\/rpc\//.test(p)) return json(200, null);
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    return json(200, []);
  });
  if (session) await ctx.addInitScript(({ k, s }) => { localStorage.setItem(k, s); localStorage.setItem('acct_last_used_v1', String(Date.now())); localStorage.setItem('acct_last_touch_v1', String(Date.now())); }, { k: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  const close = ctx.close.bind(ctx);
  ctx.close = () => { st.closed = true; return close(); };
  page.errors = []; page.csp = []; page.urls = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy|Refused to/.test(m.text())) page.csp.push(m.text()); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) page.urls.push(f.url()); });
  return { ctx, page, st };
}
const see = (page, sel) => page.waitForSelector(sel, { state: 'visible', timeout: 15000 }).then(() => true, () => false);
/* #908：Google のボタンと「メールでログイン」の枠（幅・高さ・左端）と角丸 */
const frames = (page, box, google) => page.evaluate(([b, g]) => [g, '.login-email-open'].map((s) => {
  const e = document.querySelector(`${b} ${s}`); const r = e.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), r: getComputedStyle(e).borderTopLeftRadius };
}), [box, google]);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const signedIn = (page) => page.waitForFunction(() => window.Account && window.Account.user && window.Account.user(), null, { timeout: 15000 }).then(() => true, () => false);
/* 3問に答えて、登録の欄を開く */
async function openStart(page, url) {
  await page.goto(url);
  await see(page, '#st-q1');
  for (let i = 0; i < 3; i++) {
    if (i === 1) await page.check('input[name=imp][value=later]');
    if (i === 2) await page.check('input[name=side][value=see]');
    await page.click('#st-next');
  }
  await see(page, '#st-save');
}

(async () => {
  const srv = await serve();
  const local = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const nonces = new Set();

  /* ───── A・B・C：4画面 ───── */
  const CASES = [
    ['ワークスペースの案内', PREP, '.cmp-gate', (p) => p === PREP],
    ['ホームの案内', '/prep/home', '#dsh-gate', (p) => p === '/prep/home'],
    ['/account（戻り先つき）', '/account?return=' + encodeURIComponent(PREP), '#acct-signin', (p) => p === PREP],
    ['/account', '/account', '#acct-signin', (p) => p === '/account'],
    ['/prep/start', '/prep/start', '#st-login', (p) => /^\/prep\/[A-Z0-9]+\/[0-9]+(\/[0-9-]+)?$/.test(p)],   /* 登録の続き：ワークスペースを開くところまで進む */
  ];
  for (const [name, url, box, dest] of CASES) {
    const { ctx, page, st } = await newPage(browser, local);
    if (url === '/prep/start') {
      await openStart(page, SITE + url);
      check('F /prep/start：登録の欄を開くまで Google に通信しない', st.gsi === 0);
      await page.click('#st-save');
    } else await page.goto(SITE + url);
    const shown = await see(page, `${box} .gsi-stub`);
    const g = await page.evaluate((b) => { const c = window.__gsi[0]; const e = document.querySelector(b + ' .gsi-stub'); return { n: c && c.nonce, mode: c && c.ux_mode, id: c && c.client_id, auto: c && c.auto_select, text: e && e.dataset.text, w: e && e.offsetWidth, hw: e && e.closest('.login-google').clientWidth, dup: document.querySelectorAll(b + ' .login-google button').length }; }, box);
    check(`A ${name}：Google の既製ボタンが1つ出る（従来のボタンは出ない）`, shown && g.mode === 'popup' && g.auto === false && g.dup === 1 && g.w <= g.hw && g.text === (url === '/prep/start' ? 'signup_with' : 'signin_with'), JSON.stringify(g));
    if (!url.startsWith('/prep/start')) {
      /* 模擬のボタンは角丸を持たないので、大きさだけを比べる。角丸は pill（999px） */
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 860 });
        await page.waitForTimeout(300);
        const [a, m] = await frames(page, box, '.gsi-stub');
        check(`G ${name}（幅 ${width}）：「メールでログイン」の枠が Google のボタンと同じ大きさ`, a.w === m.w && a.h === 40 && m.h === 40 && Math.abs(a.x - m.x) <= 1 && m.r === '999px', JSON.stringify([a, m]));
      }
    }
    await shot(page, 'gsi-' + name.replace(/[^\w]+/g, '_') + CASES.findIndex((c) => c[0] === name));
    await page.click(`${box} .gsi-stub`);
    await page.waitForURL((u) => dest(u.pathname), { timeout: 15000 }).catch(() => null);
    await page.waitForLoadState('load');
    const ok = await signedIn(page);
    await page.waitForTimeout(800);
    const left = await page.$eval(box, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
    check(`A ${name}：ログインすると戻り先が開く`, ok && !left && dest(new URL(page.url()).pathname), page.url());
    const tk = st.log.filter((r) => r.p === '/auth/v1/token');
    const b = tk[0] && tk[0].body;
    check(`B ${name}：ID トークンと元の nonce を Supabase に渡し、Google へはそのハッシュ`, tk.length === 1 && tk[0].q.get('grant_type') === 'id_token' && b.provider === 'google' && b.id_token === TOKEN && crypto.createHash('sha256').update(b.nonce).digest('hex') === g.n && b.nonce !== g.n);
    nonces.add(g.n);
    const dump = await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
    check(`C ${name}：ID トークンを URL・端末に残さない・従来の方式へ移動しない`, !dump.includes(TOKEN) && !page.urls.some((u) => u.includes(TOKEN)) && !st.log.some((r) => r.p === '/auth/v1/authorize'));
    check(`A ${name}：画面のエラーなし・CSP の拒否なし`, !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }
  check('B nonce は毎回違う', nonces.size === CASES.length, String(nonces.size));

  /* ───── B2：失敗 → 知らせ → 新しい nonce でもう一度 ───── */
  {
    const { ctx, page, st } = await newPage(browser, local);
    st.failToken = 1;
    await page.goto(SITE + PREP);
    await see(page, '.gsi-stub');
    await page.click('.gsi-stub');
    await page.waitForFunction(() => window.__gsi.length === 2 && document.querySelector('.gsi-stub'), null, { timeout: 10000 }).catch(() => null);
    const r = await page.evaluate(() => ({ n: window.__gsi.map((c) => c.nonce), m: document.querySelector('.login-msg').textContent, err: document.querySelector('.login-msg').classList.contains('err') }));
    check('B2 失敗したら知らせを出し、新しい nonce で出し直す', r.err && /うまくいきませんでした/.test(r.m) && r.n.length === 2 && r.n[0] !== r.n[1], JSON.stringify(r));
    await page.click('.gsi-stub');
    check('B2 もう一度押すとログインできる', await signedIn(page));
    await ctx.close();
  }

  /* ───── D・E：従来の方式になる場合 ───── */
  const legacy = async (label, opts, url) => {
    const { ctx, page, st } = await newPage(browser, local, opts);
    await page.goto(url);
    const ok = await see(page, '#cmp-gate-google');
    const [a, m] = ok ? await frames(page, '.cmp-gate', '#cmp-gate-google') : [{}, {}];
    check(`G ${label}：従来の方式でも2つの枠は同じ大きさ`, ok && a.w === m.w && a.h === m.h && a.x === m.x && a.r === m.r, JSON.stringify([a, m]));
    const nav = page.waitForRequest((r) => r.url().startsWith(SB + '/auth/v1/authorize'), { timeout: 10000 }).catch(() => null);
    if (ok) await page.click('#cmp-gate-google');
    const r = await nav;
    const to = r && new URL(r.url()).searchParams.get('redirect_to');
    check(label, ok && to === url, `gsi=${st.gsi} ${to}`);
    const n = st.gsi;
    await ctx.close();
    return n;
  };
  for (const [n, opts] of [['iPhone', { ua: IPHONE, vp: { width: 390, height: 844 } }], ['iPad（Mac を名乗る）', { ua: IPAD, touch: true }]]) {
    const { ctx, page, st } = await newPage(browser, local, opts);
    await page.goto(SITE + PREP);
    const ok = await see(page, '.gsi-stub');
    check(`D ${n} も既定で新しい方式`, ok && st.gsi === 1, `gsi=${st.gsi}`);
    await ctx.close();
  }
  await legacy('D ?google=redirect で従来の方式を指定できる', {}, SITE + PREP + '?google=redirect');
  await legacy('E Google の部品を読み込めないときは従来の方式', { gsi: 'fail' }, SITE + PREP);
  await legacy('E moreskosh.com 以外（プレビュー・手元）は従来の方式', {}, local + PREP);
  for (const [n, ua, vp] of [['iPhone', IPHONE, { width: 390, height: 844 }], ['幅 320px', undefined, { width: 320, height: 640 }]]) {
    const { ctx, page } = await newPage(browser, local, { ua, vp });
    await page.goto(SITE + PREP + '?google=popup');
    const ok = await see(page, '.gsi-stub');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`D ${n}：?google=popup で新しい方式が出て、横にはみ出さない`, ok && over <= 0, String(over));
    await ctx.close();
  }
  {
    const { ctx, page, st } = await newPage(browser, local, { session: true });
    await page.goto(SITE + '/account');
    await see(page, '#acct-in');
    await page.waitForTimeout(500);
    check('F ログイン済みの /account では Google に通信しない', st.gsi === 0, String(st.gsi));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
