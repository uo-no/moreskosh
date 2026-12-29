/**
 * prep-export-mock.cjs — 書き出しの検証（#935）用の Supabase の模擬。記録・見たもの・下書き（place_drafts）を1つの db に持ち、読み書きを実際の表と同じ形で返す。
 *   db：{ records, viewed, drafts（Map）, noTable（SQL の実行前）, fail（{ drafts, viewed, records } を 500 にする）, log }
 */
'use strict';
const { STORAGE_KEY, sessionJson, ACTIVE_SUB, SB } = require('./account-session.cjs');
const DRAFT_KEY = ['book', 'chapter', 'verse_from', 'verse_to'];
const keyOf = (r) => DRAFT_KEY.map((k) => r[k]).join('.');

const newDb = (o) => Object.assign({ records: [], viewed: [], drafts: new Map(), fail: {}, log: [], n: 0 }, o);
const eq = (u, k) => (u.searchParams.get(k) || '').replace(/^eq\./, '');

async function handle(route, db) {
  const req = route.request(), u = new URL(req.url()), p = u.pathname.replace('/rest/v1/', ''), m = req.method();
  let body = null;
  try { body = req.postDataJSON(); } catch (_) { /* 本文なし */ }
  db.log.push({ method: m, path: p, search: u.search, body });
  const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' };
  const json = (status, data, h) => route.fulfill({ status, contentType: 'application/json', headers: Object.assign({}, cors, h), body: JSON.stringify(data) });
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
  if (/rpc\/is_/.test(p)) return json(200, false);
  if (p === 'rpc/touch_last_active') return json(200, null);
  if (p === 'subscriptions') return json(200, ACTIVE_SUB());
  if (p === 'user_settings' || p === 'highlights' || p === 'prep_places' || p === 'prep_place_history' || p === 'saved_lookups' || p === 'pdf_history' || p === 'pastel_pastes') return m === 'GET' ? json(200, []) : json(201, []);
  if (p === 'student_declarations') return json(200, []);
  if (p === 'collected_items') {
    if (db.fail.records) return json(500, { message: 'down' });
    if (m === 'GET') return json(200, db.records.filter((r) => (!eq(u, 'book') || r.book === eq(u, 'book')) && (!/^\d/.test(eq(u, 'chapter')) || String(r.chapter) === eq(u, 'chapter'))));
    if (m === 'POST') { const row = Object.assign({ id: `new-${++db.n}`, created_at: `2026-12-30T00:00:${String(db.n).padStart(2, '0')}Z`, updated_at: '2026-12-30T00:00:00Z' }, body); db.records.push(row); return json(201, row); }
    if (m === 'DELETE') {
      const gone = u.searchParams.get('kind') ? db.records.filter((r) => r.kind !== 'translation') : db.records.filter((r) => r.id === eq(u, 'id'));
      db.records = db.records.filter((r) => !gone.includes(r));
      return route.fulfill({ status: 204, headers: Object.assign({ 'content-range': `*/${gone.length}` }, cors) });
    }
  }
  if (p === 'rpc/record_viewed_items') {
    for (const r of body.items) if (!db.viewed.some((x) => ['kind', 'book', 'chapter', 'verse', 'pos', 'target', 'lemma'].every((k) => (x[k] ?? null) === (r[k] ?? null)))) db.viewed.push(r);
    return json(204, null);
  }
  if (p === 'viewed_items') {
    if (db.fail.viewed) return json(500, { message: 'down' });
    const to = Number((u.searchParams.get('verse') || '').replace('lte.', '')), from = Number((/verse\.gte\.(\d+)/.exec(u.searchParams.get('or') || '') || [])[1]);
    const rows = db.viewed.filter((r) => (!eq(u, 'book') || (r.book === eq(u, 'book') && String(r.chapter) === eq(u, 'chapter') && r.verse <= to && (r.verse_end || r.verse) >= from)));
    const off = Number(u.searchParams.get('offset') || 0);
    return json(200, rows.slice(off, off + Number(u.searchParams.get('limit') || 1000)));
  }
  if (p === 'place_drafts') {
    if (db.noTable) return json(404, { code: 'PGRST205', message: 'no table' });
    if (db.fail.drafts) return json(500, { message: 'down' });
    if (m === 'GET') return json(200, [...db.drafts.values()].filter((r) => !eq(u, 'book') || DRAFT_KEY.every((k) => String(r[k]) === eq(u, k))));
    if (m === 'DELETE') { db.drafts.clear(); return route.fulfill({ status: 204, headers: cors }); }
    /* upsert：送った列だけを上書き */
    const row = Array.isArray(body) ? body[0] : body;
    db.drafts.set(keyOf(row), Object.assign({ proposition: '', choice: {} }, db.drafts.get(keyOf(row)), row));
    return route.fulfill({ status: 201, headers: cors });
  }
  if (p === 'rpc/export_my_fishgate_records') return json(200, Object.assign({ collected: db.records, viewed: db.viewed, prep_places: null, saved_lookups: [], prep_place_history: [] }, db.noTable ? {} : { place_drafts: [...db.drafts.values()].map(({ user_id, ...r }) => r) }));   // eslint-disable-line no-unused-vars
  return json(404, { message: 'not mocked: ' + p });
}

/* ログイン中のページ。clipboard：'ok'（書かれた中身を window.__clip に残す）｜'deny' */
async function newPage(browser, db, { viewport = { width: 1400, height: 900 }, mobile = false, clipboard = 'ok', storage = {} } = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport, acceptDownloads: true }, mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}));
  await ctx.route(SB + '/**', (route) => handle(route, db));
  await ctx.addInitScript(({ key, s, clip, st }) => {
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, s);
      localStorage.setItem('acct_last_used_v1', String(Date.now())); localStorage.setItem('acct_last_touch_v1', String(Date.now()));
      for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v);
    }
    window.__clip = null;
    const fake = {
      write: async (items) => { if (clip !== 'ok') throw new Error('denied'); window.__clip = { html: await (await items[0].getType('text/html')).text(), text: await (await items[0].getType('text/plain')).text() }; },
      writeText: async (t) => { if (clip !== 'ok') throw new Error('denied'); window.__clip = { text: t }; },
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => fake });
    if (clip !== 'ok') document.execCommand = () => false;
  }, { key: STORAGE_KEY, s: sessionJson(), clip: clipboard, st: storage });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return page;
}
module.exports = { newDb, newPage, keyOf };
