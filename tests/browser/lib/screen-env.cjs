/**
 * screen-env.cjs — 見た目の自動比較と主要動線の検証で共通の、ブラウザの条件とテストデータ（キュー #782）
 *
 *  - 配信は public/ だけ（lib/pdf-static-server.cjs：本番の _redirects・_headers の再現）。
 *  - 日時・時間帯・乱数・動きを固定する。外部（書体の CDN・解析など）への要求は止める。本番のアカウント・データには接続しない。
 *  - Supabase は下の小さな模擬（メモリ上の数行）だけ。未ログインの画面（login: false）では全部 404。
 */
'use strict';
const path = require('path');
const { serve } = require('./pdf-static-server.cjs');
const { SB, STORAGE_KEY, ACTIVE_SUB, sessionJson } = require('./account-session.cjs');

const PUB = path.resolve(__dirname, '..', '..', '..', 'public');
const NOW = new Date('2026-06-15T12:00:00+09:00');   /* 画面の日付・季節の出し分けを固定する */
const VIEWPORTS = {
  sp: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  pc: { viewport: { width: 1280, height: 800 } },
};

/* テストデータ（自分で書いた短い文だけ。実データは使わない） */
const ROWS = [
  { id: 'r1', kind: 'memo', book: 'JHN', chapter: 3, verse: 16, body: 'テストのメモ：神の愛', created_at: '2026-06-14T01:00:00Z', updated_at: '2026-06-14T01:00:00Z' },
  { id: 'r2', kind: 'word_card', book: 'ROM', chapter: 8, verse: 28, lemma: 'ἀγαπάω', strong: 'G25', created_at: '2026-06-10T01:00:00Z', updated_at: '2026-06-10T01:00:00Z' },
].map((r) => Object.assign({ verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null }, r));

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };
const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

function mockSupabase(ctx, db, login) {
  return ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const u = new URL(req.url()), p = u.pathname, m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (!login) return json(route, 404, { message: 'not mocked' });
    if (p === '/auth/v1/user') return json(route, 200, JSON.parse(sessionJson()).user);
    if (p === '/rest/v1/subscriptions') return json(route, 200, [ACTIVE_SUB()]);
    if (/^\/rest\/v1\/rpc\//.test(p)) return json(route, 200, false);
    if (p === '/rest/v1/user_settings' && m === 'GET' && /vnd\.pgrst\.object/.test(req.headers()['accept'] || '')) return json(route, 406, { code: 'PGRST116' });   /* 保存した設定は無い */
    if (p === '/rest/v1/collected_items') {
      if (m === 'POST') {
        const b = JSON.parse(req.postData() || '{}');
        const now = NOW.toISOString();
        const row = Object.assign({ id: 'n' + db.rows.length, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
        db.rows.push(row);
        return json(route, 201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]);
      }
      const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
      return json(route, 200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter'))));
    }
    if (/prep_workspaces/.test(route.request().url())) return json(route, 200, null);   /* #958：表の無い環境（SQL の実行前）と同じ扱い */
    return m === 'GET' ? json(route, 200, []) : json(route, 201, {});
  });
}

/* 1画面ぶんの context と page。vp は 'sp' | 'pc'。storage は端末に先に置く値 */
async function openPage(browser, base, vp, { login = false, rows = ROWS, storage = {}, fixedDate = true } = {}) {
  const ctx = await browser.newContext(Object.assign({ deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block', acceptDownloads: true }, VIEWPORTS[vp]));
  const db = { rows: rows.map((r) => Object.assign({}, r)) };
  const blocked = [];
  await ctx.route((url) => !url.href.startsWith(base) && !url.href.startsWith(SB) && /^https?:/.test(url.protocol), (route) => { blocked.push(route.request().url()); return route.abort(); });
  await mockSupabase(ctx, db, login);
  if (fixedDate) await ctx.addInitScript((start) => {
    /* Date だけをずらす（進み方は実時間のまま）。page.clock は performance まで差し替えるため、検索画面が動かなくなる */
    const Real = Date, off = start - Real.now();
    window.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
      static now() { return Real.now() + off; }
    };
  }, NOW.getTime());
  await ctx.addInitScript(({ key, s, storage }) => {
    let seed = 42;
    Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    try {
      if (sessionStorage.getItem('__screen_init')) return;
      sessionStorage.setItem('__screen_init', '1');
      if (s) {
        localStorage.setItem(key, s);
        const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      }
      for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    } catch (_) { /* about:blank 等 */ }
  }, { key: STORAGE_KEY, s: login ? sessionJson() : null, storage: Object.assign({ prep_hint_flow_done_v1: '1', prep_hint_mine_done_v1: '1', prep_hint_rednote_done_v1: '1' }, storage) });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return { ctx, page, db, blocked };
}

/* 通信が止まり、書体が読み込まれ、読み込み中の表示が消えるまで待つ */
async function settle(page, ms = 500) {
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

module.exports = { serve: () => serve(PUB), PUB, NOW, ROWS, VIEWPORTS, openPage, settle };
