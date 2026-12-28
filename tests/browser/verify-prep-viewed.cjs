#!/usr/bin/env node
/**
 * verify-prep-viewed.cjs — 枠2「見たもの」（キュー #590）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない）。
 *
 * 確かめること（完了条件の「/prep の利用で履歴が貯まること」。200件の頭打ちはサーバー側のトリガーが守るので、実 Postgres で
 * supabase/tests/viewed_items_test.sql が確かめる）：
 *   A. 本文の面で語を押すと、viewed_items へ1行 POST。中身は 箇所（書・章・節）・見出し語・Strong・レーンだけ（日時はサーバーが付ける）
 *   B. 辞書の面のカードを押すと、レーンは dict。別の語・別の面は別の行として貯まる
 *   C. 本文・訳文・メモ・語義・引用・形態は送らない（送った全要求に、範囲のギリシャ語の語形・訳文・語義の定義が無い）
 *   D. 同じ語を同じ面で続けて押しても1回だけ。節の選択（語の無い選択）・キーボードの前後移動は記録しない
 *   E. 枠1（collected_items）・設定同期（user_settings）へは何も書かない。編集（PATCH）・削除の要求も出さない
 *   F. 記録に失敗しても画面は止まらず、選択は動く。旧約の箇所では記録しない
 *
 * 実行：node tests/browser/verify-prep-viewed.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const REF = 'ROM.1.1-7';
const ROW_KEYS = ['book', 'chapter', 'lane', 'lemma', 'strong', 'verse'];

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function mockSupabase(ctx, db) {
  db.log = [];
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, search: u.search, raw: req.postData() || '', body });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    /* /prep を使える条件の確認（#594）：サブスクが有効な利用者として答える（lib/account-session.cjs の ACTIVE_SUB） */
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/collected_items') return json(200, []);
    if (p === '/rest/v1/viewed_items') {
      if (db.fail) return json(500, { message: 'down' });
      if (req.method() === 'POST') { db.rows.push(body); return route.fulfill({ status: 201, headers: cors }); }
      return json(200, []);
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    const now = String(Date.now());
    localStorage.setItem('acct_last_used_v1', now);
    localStorage.setItem('acct_last_touch_v1', now);
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(300), () => false);
const writes = (db, table, methods) => db.log.filter((r) => r.path === '/rest/v1/' + table && (methods || ['POST', 'PATCH', 'PUT', 'DELETE']).includes(r.method));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const toks = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt/ROM/1.json'), 'utf8')).filter((t) => Number(t.verse) <= 7);
  const forms = [...new Set(toks.map((t) => t.text).filter((x) => x && x.length >= 4))];
  const trs = [];
  for (const code of ['JA1955', 'WEB']) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, `public/translations/${code}/ROM/1.json`), 'utf8'));
    for (let v = 1; v <= 7; v++) if (d.verses && d.verses[String(v)]) trs.push(String(d.verses[String(v)]).slice(0, 12));
  }

  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    const tokId = (n) => page.$$eval('.cmp-pane[data-unit="read"] [data-token-id]', (els, i) => els[i] && els[i].dataset.tokenId, n);
    const byId = (id) => toks.find((t) => String(Number(t.tokenId)) === String(Number(id)));
    const flush = () => page.waitForTimeout(400);

    check('A 開いただけでは記録しない（箇所を開く・面を出すだけ）', db.rows.length === 0, JSON.stringify(db.rows));

    const id1 = await tokId(1);
    await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${id1}"]`);
    await flush();
    const t1 = byId(id1);
    const r1 = db.rows[0];
    check('A 本文の面で語を押すと1行 POST。欄は 書・章・節・見出し語・Strong・レーン だけ',
      db.rows.length === 1 && JSON.stringify(Object.keys(r1).sort()) === JSON.stringify(ROW_KEYS) && r1.book === 'ROM' && r1.chapter === 1 && r1.verse === Number(t1.verse) && r1.lemma === t1.lemma && r1.strong === t1.strong && r1.lane === 'read', JSON.stringify(r1));

    /* 辞書のカードを押す（別の語） */
    const vid2 = await page.evaluate(() => { const c = [...document.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-card')][3]; return c ? c.dataset.vid : null; });
    await page.click(`.cmp-pane[data-unit="dict"] .cmp-card[data-vid="${vid2}"] .cmp-card-h`);
    await flush();
    const r2 = db.rows[1];
    const t2 = toks.find((t) => t.verseId === vid2);
    check('B 辞書の面のカードを押すと、レーンは dict で別の行として貯まる', db.rows.length === 2 && r2.lane === 'dict' && r2.lemma === t2.lemma && r2.strong === t2.strong && r2.verse === Number(t2.verse), JSON.stringify(r2));

    /* 同じ語を別の面（本文）で押す → 別の行。開いている語を押すと閉じるので（#930）、先に閉じる */
    await page.click('.cmp-card.is-open .cmp-card-x');
    const id2 = String(Number(t2.tokenId));
    await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${id2}"]`);
    await flush();
    check('B 同じ語でも見た面が違えば別の行（中央の本文はレーン read）', db.rows.length === 3 && db.rows[2].lane === 'read' && db.rows[2].lemma === t2.lemma, JSON.stringify(db.rows[2]));

    /* D：同じ語を同じ面で続けて（辞書で閉じて開く）→ 増えない */
    const n = db.rows.length;
    await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${id2}"]`);   /* 閉じる（#930） */
    await flush();
    await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${id2}"]`);
    await flush();
    check('D 同じ語を同じ面で続けて押しても1回だけ', db.rows.length === n, String(db.rows.length));

    /* 節の選択・キーボード */
    await page.click('.cmp-pane[data-unit="read"] .cmp-vh[data-v="3"]');
    await flush();
    await page.keyboard.press('ArrowRight');
    await flush();
    check('D 節の選択・キーボードの前後移動は記録しない', db.rows.length === n, String(db.rows.length));

    /* 数件貯める */
    for (const i of [5, 8, 12, 20]) { await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${await tokId(i)}"]`); await flush(); }
    check('A 使うたびに貯まる（語を選んだ回数だけ行が増える）', db.rows.length === n + 4, String(db.rows.length));

    /* C：本文・訳文・語義の定義が送られていない */
    const sent = db.log.map((r) => r.raw + '\n' + r.search).join('\n');
    const lemmas = new Set(db.rows.map((r) => r.lemma));
    /* 見出し語は送ってよい。語形が見出し語の一部に当たるだけの誤検出を避けるため、見出し語を取り除いてから語形を探す */
    const sentNoLemma = [...lemmas].reduce((a, l) => a.split(l).join(''), sent);
    const leakForms = forms.filter((f) => sentNoLemma.includes(f));
    const leakTrs = trs.filter((t) => sent.includes(t));
    const defs = await page.$$eval('.cmp-sense-d', (els) => els.map((e) => e.textContent).filter(Boolean));
    check('C 送った要求に範囲の語形（見出し語以外）・訳文・語義の定義が無い', !leakForms.length && !leakTrs.length && defs.every((d) => !sent.includes(d)), `語形=${leakForms.join(',')} 訳=${leakTrs.join(',')}`);
    check('C 欄は常に 書・章・節・見出し語・Strong・レーン だけ（メモ・語義・引用・形態・本文の欄なし）', db.rows.every((r) => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(ROW_KEYS)));

    /* E：別枠 */
    check('E 枠1（collected_items）・設定同期（user_settings）へは書かない', !writes(db, 'collected_items').length && !writes(db, 'user_settings').length && !writes(db, 'pdf_history').length);
    check('E 編集（PATCH・PUT）・削除の要求は出さない', !writes(db, 'viewed_items', ['PATCH', 'PUT', 'DELETE']).length);
    check('A〜E 画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── F：記録に失敗しても画面は止まらない ───── */
  {
    const db = { rows: [], fail: true };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    const id = await page.$$eval('.cmp-pane[data-unit="read"] [data-token-id]', (els) => els[1].dataset.tokenId);
    await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${id}"]`);
    await page.waitForTimeout(500);
    const sel = await page.evaluate(() => window.__compare.state.selVid);
    check('F 記録に失敗（500）しても選択は動き、画面のエラーなし', !!sel && !page.errors.length, page.errors.join(' | '));
    db.fail = false;
    await page.click(`.cmp-pane[data-unit="read"] [data-token-id="${await page.$$eval('.cmp-pane[data-unit="read"] [data-token-id]', (els) => els[6].dataset.tokenId)}"]`);
    await page.waitForTimeout(400);
    check('F 失敗の後も、次の選択からまた記録できる', db.rows.length === 1, String(db.rows.length));
    await ctx.close();
  }

  /* ───── F：旧約では記録しない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}/prep/gen/1-1-3`);
    await settle(page);
    await page.waitForTimeout(500);
    check('F 旧約の箇所（語の選択が無い）では記録しない', db.rows.length === 0 && !page.errors.length, page.errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} PASS${failed ? `（FAIL ${failed}）` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
