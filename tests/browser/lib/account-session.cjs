/**
 * account-session.cjs — ブラウザ検証で「ログイン中」の状態を作る（キュー #588：/prep はログインが必要になった）。
 *
 * 端末に Supabase のセッション（期限は1時間先）と最終利用日時・サーバーへの記録日時（どちらも今）を置くだけで、
 * Supabase への通信は起きない（getSession は期限内のセッションを通信なしで返し、最終利用日時の記録は1日1回までのため）。
 * 通信が起きれば各検証の「外部への取得が無い」等の検査がそれを捕まえる。
 *
 * signInContext(ctx)：その context の全ページで、端末にセッションが無ければ置く。
 * signInBrowser(browser)：以後の browser.newContext() で作る context をすべてログイン中にする（既存の検証をそのまま流すため）。
 */
'use strict';

const STORAGE_KEY = 'sb-qtybsbykpkdkpbfvxnwa-auth-token';
const USER = { id: '11111111-2222-3333-4444-555555555555', aud: 'authenticated', role: 'authenticated', email: 'reader@example.com', app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };

function sessionJson(expiresInSec) {
  const now = Math.floor(Date.now() / 1000);
  const ttl = expiresInSec == null ? 3600 : expiresInSec;
  return JSON.stringify({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: ttl, expires_at: now + ttl, user: USER });
}

async function signInContext(ctx) {
  await ctx.addInitScript(({ key, s }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
    } catch (_) { /* about:blank 等 */ }
  }, { key: STORAGE_KEY, s: sessionJson() });
}

function signInBrowser(browser) {
  const orig = browser.newContext.bind(browser);
  browser.newContext = async (opts) => { const ctx = await orig(opts); await signInContext(ctx); return ctx; };
  return browser;
}

module.exports = { STORAGE_KEY, USER, sessionJson, signInContext, signInBrowser };
