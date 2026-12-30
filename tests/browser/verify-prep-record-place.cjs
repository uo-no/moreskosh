#!/usr/bin/env node
/**
 * verify-prep-record-place.cjs — FishGate の記録を、作ったときに開いていた範囲ごとに分ける（キュー #953）のブラウザ検証
 *
 * public/ を配信し（lib/pdf-static-server.cjs）、Supabase は Playwright で横取りする（実プロジェクトには接続しない）。
 *   A. 範囲の違う記録は、一覧・左の面の件数・節の印・この箇所の書き出しに混ざらない。範囲の分からない以前の記録はどちらにも出る。
 *      ほかの記録は一覧の終わりの畳みから見られ、そこで外せる
 *   B. 保存入口（記録の一覧のメモ・節のメモ・語のメモ・調べた結果・ハイライト）が範囲を送る。同じ語・同じ線・同じ用例でも、範囲が違えば別の記録になり、
 *      元の範囲の記録を書き換えない。章全体は place_to なし
 *   C. Greekn（ヒット・語のページ）は元の箇所の範囲を送る。元の箇所が無ければ範囲なし
 *   D. ホーム：範囲ごとの件数、履歴に無い範囲の行、過去の記録の行き先
 *   E. 全部の控え（JSON）に範囲が入る（書き出し専用の関数は範囲を返さない）
 *   F. SQL の実行前（列が無い）：読む・足す・直す・外す・控えが動き、範囲なしで保存する
 *   G. スマホ幅：件数と一覧。横にはみ出さない
 * 実行：node tests/browser/verify-prep-record-place.cjs  （ONLY=ws,old… で一部だけ。SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const { openExport, closeExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInBrowser, SB } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');
const { saveSheet, SHEET } = require('./lib/record-sheet.cjs');
const { enterLookup } = require('./lib/prep-mobile-nav.cjs');
const pickPlace = require('./lib/pick-place.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0, base = '', browser = null;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`); };
const PC = { width: 1400, height: 900 }, SP = { width: 390, height: 844 };
const LANE = '.cmp-pane[data-unit="collected"] .cmp-body';
let seq = 0;
const row = (o) => Object.assign({ id: 'r' + (++seq), kind: 'memo', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: `2026-12-30T00:00:${String(seq).padStart(2, '0')}Z`, updated_at: `2026-12-30T00:00:${String(seq).padStart(2, '0')}Z`, place_from: null, place_to: null }, o);
const at = (x) => `${x.place_from == null ? '' : x.place_from}-${x.place_to == null ? '' : x.place_to}`;

/* db：{ rows, hls, old（範囲の列が無い）, posts, patches } */
async function open(db, vp = PC) {
  Object.assign(db, { posts: [], patches: [], history: db.history || [], hls: db.hls || [] });
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.route(SB + '/rest/v1/**', (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), t = u.pathname.replace('/rest/v1/', '');
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: data === null ? '' : JSON.stringify(data) });
    const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
    const single = /vnd\.pgrst\.object/.test(req.headers().accept || '');
    if (m === 'OPTIONS') return route.fallback();
    if (t === 'rpc/export_my_fishgate_records') return json(200, { collected: db.rows.map((r) => { const x = Object.assign({}, r); delete x.place_from; delete x.place_to; return x; }), viewed: [], prep_places: null, saved_lookups: [], prep_place_history: [], place_drafts: [] });
    if (t === 'prep_place_history' && m === 'GET') return json(200, db.history);
    if (t === 'highlights') {
      if (m === 'GET') return json(200, db.hls);
      if (m === 'PATCH') { const h = db.hls.find((x) => x.id === eq('id')); Object.assign(h, req.postDataJSON()); return json(200, single ? h : [h]); }
    }
    if (['settings', 'user_settings', 'pdf_history', 'student_declarations', 'pastel_pastes'].includes(t) && m === 'GET') return json(200, []);
    if (t !== 'collected_items') return route.fallback();
    const sel = u.searchParams.get('select') || '', body = m === 'POST' || m === 'PATCH' ? req.postDataJSON() : null;
    if (db.old && body && 'place_from' in body) { db.refused = (db.refused || 0) + 1; return json(400, { code: 'PGRST204', message: "Could not find the 'place_from' column of 'collected_items' in the schema cache" }); }
    if (db.old && sel.includes('place_from')) { db.refused = (db.refused || 0) + 1; return json(400, { code: '42703', message: 'column collected_items.place_from does not exist' }); }
    const out = (r) => { if (!db.old) return r; const x = Object.assign({}, r); delete x.place_from; delete x.place_to; return x; };
    if (m === 'GET') return json(200, db.rows.filter((r) => ['book', 'chapter', 'verse'].every((k) => eq(k) == null || String(r[k]) === eq(k)) && (u.searchParams.get('place_from') !== 'not.is.null' || r.place_from != null)).map(out));
    if (m === 'POST') { const r = row(body); db.rows.push(r); db.posts.push(body); return json(201, single ? out(r) : [out(r)]); }
    if (m === 'PATCH') { const r = db.rows.find((x) => x.id === eq('id')); Object.assign(r, body); db.patches.push(Object.assign({ id: r.id }, body)); return json(200, single ? out(r) : [out(r)]); }
    if (m === 'DELETE') { db.rows = db.rows.filter((r) => r.id !== eq('id')); return json(204, null); }
    return route.fallback();
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(500));
const go = async (page, p) => { await page.goto(base + p); await settle(page); };
const lane = (page) => page.evaluate((s) => {
  const b = document.querySelector(s), out = b && b.querySelector('.cmp-coll-out');
  const texts = (l) => l.map((x) => x.textContent);
  return { items: b ? texts([...b.querySelectorAll('.cmp-coll-i')].filter((x) => !x.closest('.cmp-coll-out'))) : null, fold: out ? out.querySelector('summary').textContent : '', open: !!out && out.open, outs: out ? texts([...out.querySelectorAll('.cmp-coll-i')]) : [],
    side: ((/\d+/.exec((document.querySelector('.cmp-side [data-side-act="rec"] .n, .cmp-side [data-side-act="rec"]') || {}).textContent || '') || [])[0] || ''), marks: [...document.querySelectorAll('.cmp-vh.has-rec')].map((x) => x.dataset.v).join() };
}, LANE);
const has = (list, ...words) => list.length === words.length && words.every((w) => list.some((t) => t.includes(w)));
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const clearToast = (page) => page.waitForFunction(() => !document.querySelector('#cmp-toast'), null, { timeout: 12000 }).catch(() => {});

const flows = {
  async list() {
    const db = { rows: [row({ verse: 2, body: '範囲AのメモA', place_from: 1, place_to: 7 }), row({ verse: 3, body: '範囲Bのメモ', place_from: 1, place_to: 4 }), row({ verse: 4, body: '以前の記録' }), row({ verse: 20, body: '離れた節の記録' }), row({ verse: 5, body: '章全体の記録', place_from: 1, place_to: null })] };
    const { ctx, page } = await open(db);
    await go(page, '/prep/ROM/1/1-7'); await openRecord(page); await settle(page);
    const a = await lane(page);
    check('A 1–7節：その範囲の記録と以前の記録だけ。件数・節の印も同じ', has(a.items, '範囲Aのメモ', '以前の記録') && a.side === '2' && a.marks === '2,4', a);
    check('A ほかの記録は畳んで件数だけ', /ほかの箇所の記録：3件/.test(a.fold) && !a.open && !a.outs.length, a);
    await page.click('.cmp-coll-out > summary'); await page.waitForSelector('.cmp-coll-out .cmp-coll-i');
    const f = await lane(page);
    check('A 開くと3件と、作ったときの範囲が出る', has(f.outs, '範囲Bのメモ', '離れた節の記録', '章全体の記録') && f.outs.some((t) => /3節1–4節で作成/.test(t)) && f.outs.some((t) => /章全体で作成/.test(t)), f.outs);
    await shot(page, 'pc-list-open');
    await page.click('.cmp-coll-out .cmp-coll-i:has-text("離れた節の記録") [data-coll="del"]');
    await page.waitForFunction(() => /：2件/.test((document.querySelector('.cmp-coll-out > summary') || {}).textContent || ''));
    const d = await lane(page);
    check('A 畳みの中から外せて、開いたまま', d.open && d.outs.length === 2 && d.items.length === 2, d);
    await clearToast(page); await page.waitForTimeout(300);
    check('A 外した記録だけが消える', db.rows.length === 4 && !db.rows.some((r) => r.body === '離れた節の記録'));
    await pickPlace(page, { from: 1, to: 4 }); await settle(page);
    const b = await lane(page);
    check('A 1–4節に替えると、1–4節の記録と以前の記録だけ（畳みは閉じる）', has(b.items, '範囲Bのメモ', '以前の記録') && b.side === '2' && !b.open, b);
    /* 書き出し */
    const tab = await openExport(page); await tab.waitForFunction(() => /範囲Bのメモ/.test((document.querySelector('#cmp-pex') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
    const x = await tab.textContent('#cmp-pex'); await closeExport(tab);
    check('A この箇所の書き出し一覧も同じ範囲だけ', /範囲Bのメモ/.test(x) && /以前の記録/.test(x) && !/範囲Aのメモ|章全体の記録/.test(x));
    await go(page, '/prep/ROM/1'); await openRecord(page); await settle(page);
    const w = await lane(page);
    check('A 章全体：章全体の記録と以前の記録だけ', has(w.items, '章全体の記録', '以前の記録'), w);
    check('A 画面のエラーなし', !page.errors.length, page.errors);
    await ctx.close();
  },
  async save() {
    const db = { rows: [], hls: [{ id: 'h1', book: 'ROM', chapter: 1, verse: 3, token_start: null, token_end: null, color: 'blue', surface: null, promoted_item_id: null, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T00:00:00Z' }] };
    const { ctx, page } = await open(db);
    const word = async (memo) => {
      await page.evaluate(() => window.__compare.selectToken(window.__compare.state.range[0].verseId)); await page.waitForTimeout(400);
      if (!(await page.locator('[data-pnrec]').isVisible())) { await page.click('.cmp-side [data-side-act="rec"]').catch(() => {}); }
      await page.click('[data-pnrec]'); await page.waitForSelector(SHEET);
      const was = await page.inputValue(`${SHEET} textarea`);
      await saveSheet(page, memo); await clearToast(page);
      return was;
    };
    await go(page, '/prep/ROM/1/1-7');
    const w1 = await word('Aの語メモ');
    check('B 語のメモ：1–7節の範囲を送る', w1 === '' && db.posts.length === 1 && db.posts[0].kind === 'word_card' && at(db.posts[0]) === '1-7', db.posts);
    await openRecord(page); await page.fill(`${LANE} .cmp-coll-form .cmp-coll-in`, '一覧から'); await page.click(`${LANE} [data-coll="save"]`);
    await page.waitForFunction((s) => /保存しました/.test(document.querySelector(s).textContent), LANE);
    check('B 記録の一覧のメモ：範囲を送る', at(db.posts[1]) === '1-7' && db.posts[1].kind === 'memo', db.posts[1]);
    const rec = async (memo) => { await page.click('.cmp-hl-here [data-hl="rec"]'); await page.waitForSelector(SHEET); await saveSheet(page, memo); await clearToast(page); await page.waitForTimeout(300); };
    await page.waitForSelector('.cmp-hl-here [data-hl="rec"]'); await rec('Aの線メモ');
    const [p1, m1] = db.posts.slice(2);
    check('B ハイライト：節の記録とそのメモの両方に範囲', p1.kind === 'passage' && at(p1) === '1-7' && m1.kind === 'memo' && at(m1) === '1-7', db.posts.slice(2));
    const first = db.hls[0].promoted_item_id;
    /* 別の範囲 */
    await go(page, '/prep/ROM/1/1-4');
    const w2 = await word('Bの語メモ');
    check('B 1–4節で同じ語：前の範囲のメモは出ず、別の記録になる（1–7節の記録は書き換えない）', w2 === '' && !db.patches.length && db.posts.length === 5 && at(db.posts[4]) === '1-4' && db.rows.some((r) => r.body === 'Aの語メモ' && at(r) === '1-7'), db.posts.slice(4));
    const w3 = await word('Bの語メモ2');
    check('B もう一度押すと、その範囲の記録を直す（二重にしない）', w3 === 'Bの語メモ' && db.posts.length === 5 && db.patches.length === 1 && at(db.rows.find((r) => r.id === db.patches[0].id)) === '1-4', db.patches);
    await openRecord(page); await page.waitForSelector('.cmp-hl-here [data-hl="rec"]');
    const label = await page.textContent('.cmp-hl-here [data-hl="rec"]');
    await rec('Bの線メモ');
    check('B 1–4節で同じ線：まだ記録していない扱いで、その範囲の記録を作る', /＋ 記録する/.test(label) && db.posts.length === 7 && at(db.posts[5]) === '1-4' && at(db.posts[6]) === '1-4' && db.hls[0].promoted_item_id !== first, { label, posts: db.posts.slice(5) });
    await go(page, '/prep/ROM/1/1-7'); await openRecord(page); await page.waitForSelector('.cmp-hl-here [data-hl="rec"]');
    const back = await page.textContent('.cmp-hl-here [data-hl="rec"]'), l = await lane(page);
    check('B 1–7節に戻ると、線は記録済みのまま・Aの記録4件だけ', /記録済み/.test(back) && has(l.items, 'Aの語メモ', '一覧から', 'Aの線メモ', '3節') && !l.items.some((t) => /B/.test(t)), { back, l });
    /* 調べた結果 */
    await page.evaluate(() => window.__compare.selectToken(window.__compare.state.range[0].verseId)); await page.locator('button:visible', { hasText: /^辞書$/ }).first().click(); await enterLookup(page); const n0 = db.posts.length;
    await page.click('#cmp-lookup [data-lk="rec"]'); await saveSheet(page, '用例のメモ'); await clearToast(page);
    const lk = db.posts.slice(n0);
    check('B 調べた結果：用例とメモに範囲', lk.length === 2 && lk[0].kind === 'search' && lk.every((r) => at(r) === '1-7'), lk);
    /* 章全体 */
    await go(page, '/prep/ROM/1'); await word('章の語メモ');
    const c = db.posts[db.posts.length - 1];
    check('B 章全体：1節から・終わりなし', c.body === '章の語メモ' && c.place_from === 1 && c.place_to === null, c);
    /* 旧約・章またぎ */
    await go(page, '/prep/DEU/3/1-5'); await openRecord(page); await page.fill(`${LANE} .cmp-coll-form .cmp-coll-in`, '旧約'); await page.click(`${LANE} [data-coll="save"]`); await page.waitForTimeout(500);
    check('B 旧約：範囲を送る', db.posts[db.posts.length - 1].body === '旧約' && at(db.posts[db.posts.length - 1]) === '1-5', db.posts[db.posts.length - 1]);
    await go(page, '/prep/LUK/1/78-2-3'); await openRecord(page); await page.fill(`${LANE} .cmp-coll-form .cmp-coll-in`, 'またぎ'); await page.click(`${LANE} [data-coll="save"]`); await page.waitForTimeout(600);
    const sp = await page.textContent('#cmp-span');
    check('B 章またぎ：開いている章の分の範囲（78–80節）。件数にも入る', at(db.posts[db.posts.length - 1]) === '78-80' && /1章 78節–1/.test(sp), { p: db.posts[db.posts.length - 1], sp });
    check('B 画面のエラーなし', !page.errors.length, page.errors);
    await ctx.close();
  },
  async mobile() {
    const db = { rows: [row({ verse: 2, body: '範囲Aのメモ', place_from: 1, place_to: 7 }), row({ verse: 3, body: '範囲Bのとても長いメモ'.repeat(8), place_from: 1, place_to: 4 })] };
    const { ctx, page } = await open(db, SP);
    await go(page, '/prep/ROM/1/1-7');
    await page.locator('.cmp-vh[data-v="5"]').first().click(); await page.click('.cmp-memofab'); await saveSheet(page, '節のメモ');
    check('G スマホ：節のメモに範囲', db.posts.length === 1 && db.posts[0].verse === 5 && at(db.posts[0]) === '1-7', db.posts);
    const n = await page.textContent('#cmp-mnav [data-pnav="export"] .pnav-n');
    await openRecord(page); await settle(page);
    await page.click('.cmp-coll-out > summary'); await page.waitForSelector('.cmp-coll-out .cmp-coll-i');
    const a = await lane(page), o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check('G スマホ：件数2・一覧2件・畳み1件・はみ出しなし', n === '2' && a.items.length === 2 && a.outs.length === 1 && o <= 0, { n, a, o });
    await page.locator('.cmp-coll-out').scrollIntoViewIfNeeded(); await shot(page, 'sp-list-open');
    check('G 画面のエラーなし', !page.errors.length, page.errors);
    await ctx.close();
  },
  async old() {
    const db = { old: true, rows: [row({ verse: 2, body: '以前の記録' })] };
    const { ctx, page } = await open(db);
    await go(page, '/prep/ROM/1/1-7'); await openRecord(page); await settle(page);
    check('F SQL の実行前：記録を読める', has((await lane(page)).items, '以前の記録'), await lane(page));
    await page.fill(`${LANE} .cmp-coll-form .cmp-coll-in`, '実行前のメモ'); await page.click(`${LANE} [data-coll="save"]`);
    await page.waitForFunction((s) => /保存しました/.test(document.querySelector(s).textContent), LANE);
    check('F 範囲なしで1件だけ保存する。列の有無は1度だけ確かめる', db.posts.length === 1 && !('place_from' in db.posts[0]) && db.refused === 1, { p: db.posts, r: db.refused });
    await page.click(`${LANE} .cmp-coll-i:has-text("実行前のメモ") [data-coll="edit"]`); await page.fill(`${LANE} .cmp-coll-ed textarea`, '直した'); await page.click(`${LANE} [data-coll="update"]`);
    await page.waitForFunction((s) => /書き直しを保存/.test(document.querySelector(s).textContent), LANE);
    check('F 直せる', db.rows.some((r) => r.body === '直した'));
    await pickPlace(page, { from: 1, to: 4 }); await settle(page);
    const b = await lane(page);
    check('F どの範囲でも見える（これまでどおり）・畳みは出ない', b.items.length === 2 && !b.fold, b);
    const first = await page.evaluate(async () => { const A = window.Account; return (await Promise.all([A.collected.listByPlace('ROM', 1), A.collected.listAll(), A.collected.add({ kind: 'memo', book: 'ROM', chapter: 1, verse: 1, body: 'z', place_from: 1, place_to: 4 })])).length; });
    check('F 同時の読み書きも動く', first === 3);
    await page.reload(); await settle(page);
    const two = await page.evaluate(async () => { const A = window.Account; const n = await Promise.allSettled([A.collected.listAll(), A.collected.listByPlace('ROM', 1), A.collected.add({ kind: 'memo', book: 'ROM', chapter: 1, verse: 1, body: 'y', place_from: 1, place_to: 4 })]); return n.map((x) => x.status).join(); });
    check('F 開き直した直後の同時の読み書きも動く', two === 'fulfilled,fulfilled,fulfilled' && db.rows.filter((r) => r.body === 'y').length === 1, two);
    check('F 画面のエラーなし', !page.errors.length, page.errors);
    await ctx.close();
  },
  async json() {
    const db = { rows: [row({ body: 'A', place_from: 1, place_to: 7 }), row({ body: '以前' })] };
    const { ctx, page } = await open(db);
    await go(page, '/prep/ROM/1/1-7');
    const run = () => page.evaluate(async () => { const A = window.Account; return A.collected.addPlaces([{ id: 'none', body: 'q' }].concat((await A.collected.listAll()).map((r) => ({ id: r.id, body: r.body })))); });
    const r = await run();
    check('E 全部の控え：範囲のある記録にだけ範囲を足す', r.length === 3 && r.find((x) => x.body === 'A').place_to === 7 && !('place_from' in r.find((x) => x.body === '以前')) && !('place_from' in r[0]), r);
    await ctx.close();
  },
  async home() {
    const db = {
      rows: [row({ verse: 2, body: 'A1', place_from: 1, place_to: 7 }), row({ verse: 3, body: 'B1', place_from: 1, place_to: 4 }), row({ verse: 3, body: 'B2', place_from: 1, place_to: 4 }), row({ verse: 4, body: '以前' }),
        row({ verse: 5, body: '章の記録', place_from: 1, place_to: null }), row({ book: 'JHN', chapter: 3, verse: 16, body: '履歴に無い範囲', place_from: 14, place_to: 21 }), row({ book: 'JHN', chapter: 3, verse: 17, body: '履歴に無い章全体', place_from: 1, place_to: null })],
      history: [['/prep/ROM/1/1-7', 1], ['/prep/ROM/1/1-4', 2], ['/prep/ROM/1', 3]].map(([p, d]) => ({ path: p, opened_at: new Date(Date.now() - d * 3600e3).toISOString(), pinned_at: null })),
    };
    const { ctx, page } = await open(db);
    await page.goto(base + '/prep/home'); await page.waitForFunction(() => document.querySelectorAll('#dsh-recent .dsh-item').length >= 4, null, { timeout: 20000 }).catch(() => {});
    const rows = await page.$$eval('#dsh-recent .dsh-item, #dsh-cont-sec a[href^="/prep/"]', (l) => Object.fromEntries(l.filter((a) => !a.getAttribute('href').includes('#')).map((a) => [a.getAttribute('href'), (/メモ (\d+)/.exec(a.textContent) || [])[1] || '0'])));
    check('D 履歴の行の件数は範囲ごと（以前の記録はどれにも入る）', rows['/prep/ROM/1/1-7'] === '2' && rows['/prep/ROM/1/1-4'] === '3' && rows['/prep/ROM/1'] === '2', rows);
    check('D 履歴に無い範囲は、その範囲の行になる', rows['/prep/JHN/3/14-21'] === '1' && rows['/prep/JHN/3'] === '1' && Object.keys(rows).length === 5, rows);
    await page.fill('#dsh-past-q', '履歴に無い'); await page.waitForTimeout(200);
    const past = await page.$$eval('#dsh-past .dsh-item', (l) => l.map((a) => a.getAttribute('href')).sort().join(' '));
    check('D 過去の記録は、作った範囲を開く', past === '/prep/JHN/3#m=collected /prep/JHN/3/14-21#m=collected', past);
    check('D 画面のエラーなし', !page.errors.length, page.errors);
    await ctx.close();
  },
  async greekn() {
    const db = { rows: [row({ kind: 'search', book: 'JHN', chapter: 1, verse: 1, citation: 'MAT 5:32', body: '検索「λόγος」', place_from: 1, place_to: 5 })] };
    const { ctx, page } = await open(db);
    const hit = async (url) => {
      await page.goto(base + url); await page.waitForSelector('.hit-card .hit-more-btn', { timeout: 120000 }); await page.waitForTimeout(1200);
      const card = page.locator('.hit-card', { has: page.locator('.fg-rec[data-cite="MAT 5:32"]') }).first();
      await card.locator('.hit-more-btn').click(); const b = card.locator('.fg-rec'), t = await b.textContent(); await b.click();
      await page.waitForSelector(SHEET); await saveSheet(page, 'メモ'); await page.waitForTimeout(300);
      return t;
    };
    const q = '/ja/search/' + encodeURIComponent('λόγος');
    const a = await hit(q + '?fg=/prep/JHN/1/1-18&fgw=1.5');
    check('C 別の範囲（1–18節）から来たら、1–5節の記録は記録済みにならず、1–18節の記録とメモを作る', /＋ 記録する/.test(a) && db.posts.length === 2 && db.posts.every((r) => at(r) === '1-18'), { a, p: db.posts });
    const b = await hit(q + '?fg=/prep/JHN/1/1-5&fgw=1.5');
    check('C 同じ範囲（1–5節）からは記録済み。足したメモは同じ範囲', /記録済み/.test(b) && db.posts.length === 3 && db.posts[2].kind === 'memo' && at(db.posts[2]) === '1-5', { b, p: db.posts.slice(2) });
    await hit(q + '?fg=/prep/JHN/1');
    check('C 章全体から', db.posts.length === 5 && db.posts[3].place_from === 1 && db.posts[3].place_to === null, db.posts.slice(3));
    await hit(q + '?fg=/prep/JHN/1/40-2-3');
    check('C 章またぎから：始めの章の終わりまで（40–51節）', db.posts.length === 7 && at(db.posts[5]) === '40-51', db.posts.slice(5));
    await hit(q);
    check('C 元の箇所が無い：範囲なし', db.posts.length === 9 && !('place_from' in db.posts[7]) && !('place_from' in db.posts[8]), db.posts.slice(7));
    check('C 画面のエラーなし', !page.errors.length, page.errors);
    await ctx.close();
  },
};
(async () => {
  const srv = await serve();
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = signInBrowser(await chromium.launch());
  const names = (process.env.ONLY || Object.keys(flows).join()).split(',');
  /* 流れは互いに独立（context も模擬の表も別）。2つずつ同時に動かす */
  const work = async () => { for (let n = names.shift(); n; n = names.shift()) { try { await flows[n](); } catch (e) { check(`${n} が最後まで動く`, false, String(e.message).slice(0, 600)); } } };
  await Promise.all([work(), work()]);
  await browser.close(); srv.close();
  console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
