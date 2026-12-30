#!/usr/bin/env node
/**
 * verify-prep-save-safety.cjs — FishGate の記録・メモの保存の安全網と、失敗の理由の出し分けのブラウザ検証
 *
 * public/ を配信し、Supabase は Playwright で横取りする（実プロジェクトには接続しない）。
 *   A. 範囲・ワークスペースの番号が DB の制約（23514）で断られたら、それらを外して1度だけ送り直し、記録は1件だけ残る。どの範囲でも見える
 *   B. 範囲を外しても断られたら保存しない。送り直しは1度まで。「制約」の文が出て、書いた文は残る
 *   C. 接続できないときは「接続」の文、保存先の不調・権限は別の文。どちらも送り直さない（二重に保存しない）
 *   D. 入口ごと：記録の一覧のメモ・節のメモ（スマホ）・語のメモ・メモの書き直し
 * 実行：node tests/browser/verify-prep-save-safety.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInBrowser, SB } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');
const { SHEET } = require('./lib/record-sheet.cjs');

let bad = 0, base = '', browser = null;
const check = (name, ok, detail) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  — ' + JSON.stringify(detail)}`); };
const LANE = '.cmp-pane[data-unit="collected"] .cmp-body';
const CHECK = /保存先の決まりに合わない内容のため、受け付けられませんでした（接続の問題ではありません）/, NET = /接続を確かめて、もう一度お試しください/, OTHER = /保存先でエラーが起きました。時間をおいて/;

/* db.mode：'' ＝保存できる、'range' ＝範囲か番号が付いていると制約違反、'check' ＝いつも制約違反、'net' ＝届かない、'500'・'denied' */
async function open(url, vp = { width: 1400, height: 900 }, rows = []) {
  const db = { mode: '', rows, posts: [], patches: 0 }, ctx = await browser.newContext({ viewport: vp });
  await ctx.route(SB + '/rest/v1/collected_items**', (route) => {
    const req = route.request(), m = req.method(), u = new URL(req.url());
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) });
    if (m === 'OPTIONS') return route.fallback();
    if (m === 'GET') return json(200, db.rows);
    const b = req.postDataJSON();
    if (m === 'POST') db.posts.push(b); else db.patches++;
    if (db.mode === 'net') return route.abort('internetdisconnected');
    if (db.mode === '500') return route.fulfill({ status: 502, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<html>Bad Gateway</html>' });
    if (db.mode === 'denied') return json(403, { code: '42501', message: 'new row violates row-level security policy for table "collected_items"' });
    if (db.mode === 'check' || (db.mode === 'range' && (b.place_from != null || b.workspace_id != null))) return json(400, { code: '23514', message: 'new row for relation "collected_items" violates check constraint "collected_items_place_to_check"' });
    if (m === 'PATCH') { const r = db.rows.find((x) => 'eq.' + x.id === u.searchParams.get('id')); return json(200, Object.assign(r, b)); }
    const r = Object.assign({ id: 'r' + db.posts.length, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, place_from: null, place_to: null, workspace_id: null, created_at: '2026-12-30T00:00:00Z', updated_at: '2026-12-30T00:00:00Z' }, b);
    db.rows.push(r);
    return json(201, r);
  });
  const page = await ctx.newPage();
  page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(base + url); await settle(page);
  return { db, page, done: async (n) => { check(`${n}：画面のエラーなし`, !page.errors.length, page.errors); await ctx.close(); } };
}
const settle = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(400));
const ranged = (b) => b.place_from != null || b.workspace_id != null;
const FAILS = [['check', CHECK, 2], ['net', NET, 1], ['500', OTHER, 1], ['denied', OTHER, 1]];
const only = (t, re) => re.test(t) && [CHECK, NET, OTHER].filter((x) => x.test(t)).length === 1;

const flows = [
  async function list() {
    const { db, page, done } = await open('/prep/ROM/1/1-7');
    await openRecord(page); await settle(page);
    const save = async (text) => { await page.fill(`${LANE} .cmp-coll-form .cmp-coll-in`, text); await page.click(`${LANE} [data-coll="save"]`); await page.waitForTimeout(500); return page.textContent(LANE); };
    for (const [mode, re, n] of FAILS) {
      db.mode = mode; db.posts.length = 0;
      const t = await save('一覧のメモ');
      check(`B・C 一覧のメモ（${mode}）：理由の文は1つ、送信は${n}回、保存なし、文は残る`, only(t, re) && db.posts.length === n && !db.rows.length && (await page.inputValue(`${LANE} .cmp-coll-form .cmp-coll-in`)) === '一覧のメモ', { t: t.slice(-200), posts: db.posts });
    }
    db.mode = 'range'; db.posts.length = 0;
    const t = await save('一覧のメモ');
    check('A 一覧のメモ：範囲付きで断られ、範囲なしで1件保存。失敗の文は出ない', db.posts.length === 2 && ranged(db.posts[0]) && !ranged(db.posts[1]) && db.posts[1].body === '一覧のメモ' && db.rows.length === 1 && /メモを保存しました/.test(t) && !/保存できませんでした/.test(t), { p: db.posts, t: t.slice(-200) });
    await page.goto(base + '/prep/ROM/1/1-4'); await settle(page); await openRecord(page); await settle(page);
    check('A 別の範囲でも見える', /一覧のメモ/.test(await page.textContent(LANE)));
    db.mode = ''; db.posts.length = 0;
    await save('ふつうのメモ');
    check('A 断られなければ、範囲付きで1回だけ送る', db.posts.length === 1 && db.posts[0].place_from === 1 && db.posts[0].place_to === 4, db.posts);
    db.mode = 'range'; db.posts.length = 0;
    const r = await page.evaluate(() => window.Account.collected.add({ kind: 'memo', book: 'ROM', chapter: 1, verse: 2, body: '番号', workspace_id: 'abcdefghij' }));
    check('A ワークスペースの番号だけが付いた記録も、番号なしで保存', db.posts.length === 2 && r.workspace_id == null && r.body === '番号', db.posts);
    db.mode = 'check'; db.posts.length = 0;
    await page.evaluate(() => window.Account.collected.add({ kind: 'memo', book: 'ROM', chapter: 1, verse: 2, body: 'x' }).catch(() => {}));
    check('B もともと範囲の無い記録は送り直さない', db.posts.length === 1, db.posts);
    await page.click(`${LANE} [data-coll="edit"]`);
    for (const [mode, re] of FAILS) {
      db.mode = mode; db.patches = 0;
      await page.click(`${LANE} [data-coll="update"]`); await page.waitForTimeout(400);
      check(`D メモの書き直し（${mode}）：理由の文、送信は1回`, only(await page.textContent(LANE), re) && db.patches === 1, db.patches);
    }
    await done('一覧');
  },
  async function verse() {
    const { db, page, done } = await open('/prep/ROM/1/1-7', { width: 390, height: 844 });
    await page.click('.cmp-vh-in[data-v="3"], .cmp-vh[data-v="3"]'); await settle(page);
    await page.click('.cmp-memofab'); await page.waitForSelector(SHEET);
    await page.fill(`${SHEET} textarea`, '節のメモ');
    for (const [mode, re, n] of FAILS) {
      db.mode = mode; db.posts.length = 0;
      await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(500);
      check(`D 節のメモ（スマホ・${mode}）：理由の文、送信は${n}回、文は残る`, only(await page.textContent(`${SHEET} .cmp-memo-msg`), re) && db.posts.length === n && (await page.inputValue(`${SHEET} textarea`)) === '節のメモ', db.posts);
    }
    const w = await page.evaluate((s) => { const m = document.querySelector(s + ' .cmp-memo-msg'); return m.scrollWidth <= m.clientWidth && document.documentElement.scrollWidth <= innerWidth; }, SHEET);
    check('D 節のメモ（スマホ）：文が横にはみ出さない', w);
    db.mode = 'range'; db.posts.length = 0;
    await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(600);
    check('A 節のメモ（スマホ）：範囲なしで1件保存', db.rows.length === 1 && !ranged(db.rows[0]) && db.rows[0].verse === 3 && /3節にメモを保存しました/.test(await page.textContent('#cmp-toast')), db.rows);
    await done('節のメモ');
  },
  async function word() {
    const { db, page, done } = await open('/prep/ROM/1/1-7');
    await page.evaluate(() => window.__compare.selectToken(window.__compare.state.range[0].verseId)); await page.waitForTimeout(500);
    await page.click('[data-pnrec]'); await page.waitForSelector(SHEET);
    await page.fill(`${SHEET} textarea`, '語のメモ');
    for (const [mode, re] of FAILS.slice(1)) {
      db.mode = mode; db.posts.length = 0;
      await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(500);
      check(`D 語のメモ（${mode}）：理由の文、送信は1回`, only(await page.textContent(`${SHEET} .cmp-memo-msg`), re) && db.posts.length === 1, db.posts);
    }
    db.mode = 'range'; db.posts.length = 0;
    await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(600);
    check('A 語のメモ：節のメモに分けず、語カード1件に範囲なしで保存', db.rows.length === 1 && db.rows[0].kind === 'word_card' && db.rows[0].body === '語のメモ' && !ranged(db.rows[0]), db.rows);
    await done('語のメモ');
  },
];
(async () => {
  const srv = await serve(); base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch(); signInBrowser(browser);
  await Promise.all(flows.map((f) => f().catch((e) => check(f.name + ' が最後まで動く', false, String(e).slice(0, 400)))));
  await browser.close(); srv.close();
  console.log(bad ? `\nFAIL ${bad}` : '\nALL PASS');
  process.exit(bad ? 1 : 0);
})();
