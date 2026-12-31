/**
 * prep-export-mock.cjs — 書き出しの検証（#935）用の Supabase の模擬。記録・見たもの・下書き（place_drafts）を1つの db に持ち、読み書きを実際の表と同じ形で返す。
 *   works（#958）：{ rows: Map（番号 → 行）, places: Map（番号|箇所 → 行） } を渡すと、ワークスペースの表がある環境になる（無ければ 404＝SQL の実行前）。place：prep_places の1行
 *   works.noOutline（#960）：アウトラインの列が無い環境（SQL の実行前）。works.noHidden（#965）：非表示の列が無い環境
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
  const done = () => route.fulfill({ status: m === 'POST' ? 201 : 204, headers: cors });
  if (db.works && p === 'prep_places') {
    if (m === 'GET') return json(200, db.place ? [db.place] : []);
    db.place = Object.assign({}, db.place, Array.isArray(body) ? body[0] : body);
    return done();
  }
  if (db.works && (p === 'prep_workspaces' || p === 'prep_workspace_places')) {
    if (db.fail.works && (db.fail.works === true || m !== 'GET')) return json(500, { message: 'down' });
    const { works } = db, { rows, places } = works, main = p === 'prep_workspaces', ids = (/^in\.\((.*)\)$/.exec(u.searchParams.get('id') || '') || [])[1];
    if (main && works.noOutline) {   /* PostgREST と同じ断り方 */
      if (m === 'GET' && (u.searchParams.has('outline') || /outline/.test(u.searchParams.get('select') || ''))) return json(400, { code: '42703', message: 'column prep_workspaces.outline does not exist' });
      if (m !== 'GET' && 'outline' in ((Array.isArray(body) ? body[0] : body) || {})) return json(400, { code: 'PGRST204', message: "Could not find the 'outline' column of 'prep_workspaces' in the schema cache" });
    }
    if (main && works.noHidden) {
      if (m === 'GET' && /hidden_at/.test(u.searchParams.get('select') || '')) return json(400, { code: '42703', message: 'column prep_workspaces.hidden_at does not exist' });
      if (m !== 'GET' && 'hidden_at' in ((Array.isArray(body) ? body[0] : body) || {})) return json(400, { code: 'PGRST204', message: "Could not find the 'hidden_at' column of 'prep_workspaces' in the schema cache" });
    }
    if (m === 'GET') {
      if (main && u.searchParams.get('outline')) return json(200, [...rows.values()].filter((r) => r.outline != null).map((r) => ({ id: r.id })));
      if (main && u.searchParams.get('proposition')) return json(200, [...rows.values()].filter((r) => r.proposition != null).map((r) => ({ id: r.id })));
      if (main) return json(200, [...rows.values()].map((r) => Object.assign({}, r, { prep_workspace_places: [...places.values()].filter((x) => x.workspace_id === r.id).map((x) => ({ path: x.path, added_at: x.added_at })) })));
      if (u.searchParams.get('workspace_id')) return json(200, [...places.values()].filter((x) => x.workspace_id === eq(u, 'workspace_id')));
      return json(200, [...places.values()].filter((x) => x.choice != null));
    }
    if (m === 'POST') {
      const row = Array.isArray(body) ? body[0] : body;
      if (main) {
        if (!/^[a-z0-9]{10}$/.test(row.id)) return json(400, { code: '23514', message: 'id' });
        rows.set(row.id, Object.assign({ proposition: null, outline: null, last_path: null, opened_at: new Date().toISOString(), pinned_at: null, created_at: new Date().toISOString() }, rows.get(row.id), row));
      } else {
        if (!rows.has(row.workspace_id)) return json(409, { code: '23503', message: 'fk' });
        if (!/^\/prep\/[1-3]?[a-z]{2,3}\/[0-9-]+$/.test(row.path)) return json(400, { code: '23514', message: 'path' });
        const k = `${row.workspace_id}|${row.path}`;
        places.set(k, Object.assign({ choice: null, added_at: new Date().toISOString() }, places.get(k), row));
      }
      return done();
    }
    if (m === 'PATCH') { for (const r of (main ? rows : places).values()) Object.assign(r, body); return done(); }
    if (main) (ids || '').split(',').map((x) => x.replace(/"/g, '')).forEach((id) => { rows.delete(id); [...places.keys()].filter((k) => k.startsWith(id + '|')).forEach((k) => places.delete(k)); });
    else places.delete(`${eq(u, 'workspace_id')}|${eq(u, 'path')}`);
    return done();
  }
  if (p === 'user_settings' || p === 'highlights' || p === 'prep_places' || p === 'prep_place_history' || p === 'saved_lookups' || p === 'pdf_history' || p === 'pastel_pastes') return m === 'GET' ? json(200, []) : json(201, []);
  if (p === 'student_declarations') return json(200, []);
  if (p === 'collected_items') {
    if (db.fail.records) return json(500, { message: 'down' });
    if (m === 'GET' && u.searchParams.get('workspace_id') === 'not.is.null') return json(200, db.records.filter((r) => r.workspace_id).map((r) => ({ workspace_id: r.workspace_id })));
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
/* ワークスペースの表の中身。list：[{ id, places: ['/prep/jhn/3-16-18', …], proposition?, outline?, opened?（ミリ秒前）, pinned? }] */
function newWorks(list) {
  const w = { rows: new Map(), places: new Map() }, now = Date.now();
  for (const x of list || []) {
    const at = new Date(now - (x.opened || 0)).toISOString();
    w.rows.set(x.id, { id: x.id, proposition: x.proposition == null ? null : x.proposition, outline: x.outline || null, last_path: x.last || x.places[0], opened_at: at, pinned_at: x.pinned ? at : null, created_at: at });
    x.places.forEach((path, i) => w.places.set(`${x.id}|${path}`, { workspace_id: x.id, path, added_at: new Date(now - 9e8 + i * 1000).toISOString(), choice: (x.choices || {})[path] || null }));
  }
  return w;
}
module.exports = { newDb, newPage, newWorks, keyOf };
