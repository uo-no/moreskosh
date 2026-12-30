/**
 * account-session.cjs — ブラウザ検証で「ログイン中」の状態を作る（キュー #588：/prep はログインが必要になった）。
 *
 * 端末に Supabase のセッション（期限は1時間先）と最終利用日時・サーバーへの記録日時（どちらも今）を置くだけで、
 * 認証の通信は起きない（getSession は期限内のセッションを通信なしで返し、最終利用日時の記録は1日1回までのため）。
 * #589 から /prep は箇所を開くたびに枠1「集めたもの」をアカウントから読む（GET /rest/v1/collected_items）。これは Playwright で
 * 横取りして空の一覧を返す（実プロジェクトには接続しない。#692 のハイライト GET /rest/v1/highlights も同様：HIGHLIGHTS_READ）。#590 から語を選ぶたびの記録（POST /rest/v1/viewed_items）も同様に横取りして
 * 空の成功で返す（各検証の除外：VIEWED_WRITE）。それ以外の Supabase への要求は 404 を返し、各検証の
 * 「外部への取得が無い」等の検査が捕まえる（集めたものの読み込みだけは各検証で除外してある：COLLECTED_READ）。
 *
 * #594 から /prep はログインに加えて「学生の申告」か「サブスク」が有効でないと開かない（Account.prepAccess()）。ここでは
 * サブスクが有効な利用者として、その確認（GET /rest/v1/subscriptions・POST /rest/v1/rpc/is_student・#665 の POST /rest/v1/rpc/is_monitor・#667 の POST /rest/v1/rpc/is_trial）も横取りして返す（ACCESS_CHECK）。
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

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
/* 集めたもの（#589）の読み込み（自分の一覧の取得だけ。何も送らない） */
const COLLECTED_READ = /^https:\/\/qtybsbykpkdkpbfvxnwa\.supabase\.co\/rest\/v1\/collected_items\?/;
/* 見たもの（#590）の記録（語を選ぶたびの POST。日時・箇所・語・レーンだけ）。これも空の成功で返す */
/* ハイライト（#692）の読み込み（自分の一覧の取得だけ。何も送らない）。空の一覧で返す */
const HIGHLIGHTS_READ = /^https:\/\/qtybsbykpkdkpbfvxnwa\.supabase\.co\/rest\/v1\/highlights\?/;
/* 保存した探し方（#752）の読み込み。スマホ幅は「辞書」を開いたとき（#903） */
const LOOKUPS_READ = /^https:\/\/qtybsbykpkdkpbfvxnwa\.supabase\.co\/rest\/v1\/saved_lookups\?/;
const VIEWED_WRITE = /^https:\/\/qtybsbykpkdkpbfvxnwa\.supabase\.co\/rest\/v1\/(viewed_items(\?|$)|rpc\/record_viewed_items$)/;

/* 続きから・最近の備え（#740）と、開いた箇所の履歴・ピン留め（#930。prep_place_history）、中心命題と書き出しの選択（#935。place_drafts）：自分の行の読み書き（箇所と時刻だけ）。読み込みは空、書き込みは成功で返す */
const PLACES = /^https:\/\/qtybsbykpkdkpbfvxnwa\.supabase\.co\/rest\/v1\/(prep_places|prep_place_history|place_drafts|prep_workspaces)(\?|$)/;
/* ワークスペース（#958）：既定は表の無い環境（SQL の実行前）と同じ扱いになる応答（一覧でない null）。404 にしないのは、ブラウザが 404 をコンソールのエラーに出し、
   「エラーが無い」の検査に当たるため。本物の 404 と、表がある環境の検証は lib/prep-export-mock.cjs（verify-prep-workspaces.cjs） */
const WORKSPACES = /\/rest\/v1\/prep_workspaces\?/;

/* /prep を使える条件の確認（#594）：自分のサブスクの状態の読み込みと、学生の判定。何も送らない */
const ACCESS_CHECK = /^https:\/\/qtybsbykpkdkpbfvxnwa\.supabase\.co\/rest\/v1\/(subscriptions\?|rpc\/is_student$|rpc\/is_monitor$|rpc\/is_trial$)/;
/* 「次の更新」の日付は固定する（#846。今日から計算すると dashboard の基準画像が日替わりで変わる）。
   実際の時計で動く検証でも、時計を 2026-06-15 や 2027年に固定する検証でも「期限内」になる先の日付で、
   日本時間の正午なので時間帯の境目でも日がずれない。期限切れの検証は各ファイルが自分の行を作る */
const SUB_PERIOD_END = '2099-01-14T03:00:00.000Z';
const ACTIVE_SUB = () => ({ status: 'active', plan: 'monthly', current_period_end: SUB_PERIOD_END, cancel_at_period_end: false, updated_at: '2026-12-09T00:00:00Z' });

async function signInContext(ctx) {
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    if (req.method() === 'GET' && COLLECTED_READ.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '[]' });
    if (req.method() === 'GET' && (HIGHLIGHTS_READ.test(req.url()) || LOOKUPS_READ.test(req.url()))) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '[]' });
    if (WORKSPACES.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: 'null' });
    if (PLACES.test(req.url())) return req.method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '[]' }) : route.fulfill({ status: 201, headers: cors });
    if (req.method() === 'GET' && VIEWED_WRITE.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '[]' });   /* #935：書き出しの一覧が、その範囲の「見たもの」を読む */
    if (req.method() === 'POST' && VIEWED_WRITE.test(req.url())) return route.fulfill({ status: 201, headers: cors });
    if (ACCESS_CHECK.test(req.url())) {
      if (/is_(student|monitor|trial)$/.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: 'false' });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(ACTIVE_SUB()) });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', headers: cors, body: JSON.stringify({ message: 'not mocked' }) });
  });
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

module.exports = { STORAGE_KEY, USER, SB, COLLECTED_READ, HIGHLIGHTS_READ, LOOKUPS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK, ACTIVE_SUB, sessionJson, signInContext, signInBrowser };
