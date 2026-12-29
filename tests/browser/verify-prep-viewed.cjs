#!/usr/bin/env node
/**
 * verify-prep-viewed.cjs — 閲覧履歴「見たもの」（キュー #590 → #934）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない）。模擬の表は、SQL（20261229000000_viewed_items_all_time.sql）と同じ「1項目1行」で持つ。
 * 本人だけ・資格・上限なし・まとめは、実 Postgres で supabase/tests/viewed_items_test.sql が、行の形は tests/verify-compare-viewed.cjs が確かめる。
 *
 *   A. ローマ1:16–17：語を押すと残る。同じ節の同じ語の別の出現は別。面が違っても・何度見ても1行。再読み込みの後も残る
 *   B. 残さないもの：開いただけ・節の選択・キーボードの移動・違いの印が出ただけ・関連の一覧が出ただけ・#w= の自動の選択
 *   C. ローマ10:5：本文の違いは、印から開いたとき・違う語を押したときに、その節の全部。違わない語を押しただけでは残らない
 *   D. 申命記3:1：七十人訳の語・並行箇所・相互参照（行き先を開いたとき）。一覧に出ただけでは残らない。再読み込みの後も残る
 *   E. 送るのは決めた欄だけ（本文・訳文・語義の定義なし）。ほかの表へは書かない。編集・削除の要求なし
 *   F. 失敗（500）でも画面は止まらない／SQL の実行前（関数が無い）は、従来どおり新約の語だけを残し、画面は壊れない
 *   G. 読み出し：範囲の分だけ・1000件を超えても全部・SQL の実行前は前の列で読む
 *   H. スマホ幅でも、違いの印・七十人訳の語・関連の行き先が残る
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
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const newDb = (o) => Object.assign({ rows: new Map(), sent: [], oldRows: [] }, o);
const keyOf = (r) => [r.book, r.chapter, r.verse, r.kind, r.target, r.lemma, r.strong, r.pos].join('|');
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
    if (p === '/rest/v1/rpc/record_viewed_items') {
      if (db.fail) return json(500, { message: 'down' });
      if (db.old) return json(404, { code: 'PGRST202', message: 'no function' });
      db.sent.push(...body.items);
      for (const r of body.items) { const k = keyOf(r), x = db.rows.get(k); if (x) x.times++; else db.rows.set(k, Object.assign({ times: 1 }, r)); }
      return json(204, null);
    }
    if (p === '/rest/v1/viewed_items') {
      if (db.fail) return json(500, { message: 'down' });
      if (req.method() === 'POST') { db.oldRows.push(body); return route.fulfill({ status: 201, headers: cors }); }
      if (db.old && /pos/.test(u.searchParams.get('select'))) return json(400, { code: '42703', message: 'column viewed_items.first_viewed_at does not exist' });
      const from = Number(u.searchParams.get('offset') || 0), n = Number(u.searchParams.get('limit') || 1000);
      return json(200, Array.from({ length: db.total || 0 }, (_, i) => ({ id: i })).slice(from, from + n));
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, viewport = { width: 1400, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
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

const KEYS = ['kind', 'book', 'chapter', 'verse', 'verse_end', 'lemma', 'strong', 'pos', 'target'];
const list = (db, kind) => [...db.rows.values()].filter((r) => !kind || r.kind === kind);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const data = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', rel), 'utf8'));
  const flush = (page) => page.waitForTimeout(450);
  const tok = (id, unit = 'read') => `.cmp-pane[data-unit="${unit}"] [data-token-id="${Number(id)}"]`;
  const open = async (page, url) => { await page.goto('about:blank'); page.errors = page.errors.filter((m) => !/'localStorage' property/.test(m)); /* about:blank で初期化の台本が落ちた分だけを除く（画面のエラーではない） */ await page.goto(base + url); await settle(page); await flush(page); };
  const noErr = (page) => !page.errors.length && !page.csp.length;

  /* ───── A・B・E：ローマ1:16–17 ───── */
  {
    const db = newDb(), { ctx, page } = await newPage(browser, db);
    const toks = data('bible_data/nt/ROM/1.json').filter((t) => ['16', '17'].includes(t.verse));
    await open(page, placeUrl('ROM.1.16-17'));
    check('B 開いただけでは残らない', !db.sent.length, JSON.stringify(db.sent));
    const faith = toks.filter((t) => t.verse === '17' && t.lemma === 'πίστις');
    await page.click(tok(faith[0].tokenId)); await flush(page);
    const r = list(db)[0];
    check('A 本文の語を押すと残る（箇所・見出し語・Strong・節の中の位置）', db.rows.size === 1 && r.kind === 'word' && r.book === 'ROM' && r.chapter === 1 && r.verse === 17 && r.lemma === 'πίστις' && r.strong === faith[0].strong && r.pos === Number(faith[0].tokenIndex), JSON.stringify(r));
    await page.click(tok(faith[1].tokenId)); await flush(page);
    check('A 同じ節の同じ見出し語でも、別の出現は別の項目', faith.length > 1 && db.rows.size === 2 && list(db).map((x) => x.pos).join() === faith.slice(0, 2).map((t) => Number(t.tokenIndex)).join(), list(db).map((x) => x.pos).join());
    /* 別の面（辞書のカード）で同じ語、続けて別の語を挟んでもう一度 */
    await page.click('.cmp-card.is-open .cmp-card-x');
    await page.click(`.cmp-pane[data-unit="dict"] .cmp-card[data-vid="${faith[0].verseId}"] .cmp-card-h`); await flush(page);
    await page.click(tok(faith[1].tokenId)); await flush(page);
    check('A 面が違っても、何度見ても行は増えない', db.rows.size === 2 && list(db).every((x) => x.times >= 2), list(db).map((x) => x.times).join());
    const n = db.sent.length;
    await page.click('.cmp-pane[data-unit="read"] .cmp-vh[data-v="16"]'); await flush(page);
    check('B 節の選択では残らない', db.sent.length === n);
    await page.click(tok(toks[0].tokenId)); await flush(page);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const n2 = db.sent.length, before = await page.evaluate(() => window.__compare.state.selVid);
    await page.keyboard.press('ArrowRight'); await flush(page);
    const after = await page.evaluate(() => window.__compare.state.selVid);
    check('B キーボードの前後移動では残らない', before !== after && db.sent.length === n2, `${before} → ${after}`);
    /* 訳文の対応する区間（口語訳）を押す */
    const seg = await page.$('[data-seg]');
    if (seg) {
      const id = (await seg.getAttribute('data-seg')).split(' ')[0], t = toks.find((x) => Number(x.tokenId) === Number(id));
      await seg.click(); await flush(page);
      const last = db.sent[db.sent.length - 1];
      check('A 訳文の対応する区間から選んでも、同じ語として残る', !!t && last.lemma === t.lemma && last.pos === Number(t.tokenIndex) && last.verse === Number(t.verse), JSON.stringify(last));
    }
    const size = db.rows.size;
    await open(page, placeUrl('ROM.1.16-17'));
    await page.click(tok(faith[0].tokenId)); await flush(page);
    check('A 再読み込みの後も残り、同じ語を見ても増えない', db.rows.size === size && size >= 3, String(size));
    const n3 = db.sent.length;
    await open(page, placeUrl('ROM.1.16-17') + '#w=' + faith[0].strong);
    check('B #w= で自動で選ばれた語は残らない', !!(await page.evaluate(() => window.__compare.state.selVid)) && db.sent.length === n3);

    const raw = db.log.filter((x) => /viewed/.test(x.path)).map((x) => x.raw).join('\n');
    const lemmas = new Set(list(db).map((x) => x.lemma)), rest = [...lemmas].reduce((x, l) => x.split(l).join(''), raw);
    const forms = [...new Set(toks.map((t) => t.text).filter((x) => x.length >= 4))].filter((f) => rest.includes(f));
    const trs = ['16', '17'].map((v) => data('translations/JA1955/ROM/1.json').verses[v].slice(0, 12)).filter((t) => raw.includes(t));
    const defs = (await page.$$eval('.cmp-sense-d', (els) => els.map((e) => e.textContent).filter(Boolean))).filter((d) => raw.includes(d));
    check('E 本文の語形・訳文・語義の定義を送らない', !forms.length && !trs.length && !defs.length, forms.concat(trs, defs).join());
    check('E 欄は決めたものだけ（面の名前も送らない）', db.sent.every((x) => Object.keys(x).every((k) => KEYS.includes(k))));
    check('E ほかの表へは書かない・編集や削除の要求なし', !['collected_items', 'user_settings', 'pdf_history', 'highlights'].some((t) => writes(db, t).length) && !writes(db, 'viewed_items').length);
    check('A〜E 画面のエラー・CSP の拒否なし', noErr(page), page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── C：ローマ10:5 の本文の違い ───── */
  const na = data('assets/data/na28-judgments.json').items.filter((x) => x.book === 'ROM' && x.loc === '10:5');
  {
    const db = newDb(), { ctx, page } = await newPage(browser, db);
    await open(page, placeUrl('ROM.10.4-6'));
    await page.waitForSelector('.cmp-vd[data-v="5"]');
    check('B 違いの印・比較の「本文の違い」が出ただけでは残らない', !db.sent.length);
    /* 違わない語（10:5 の最初の語 Μωϋσῆς）／違う語 */
    const toks = data('bible_data/nt/ROM/10.json').filter((t) => t.verse === '5');
    const vids = await page.evaluate(async () => { const d = await (await fetch('/assets/data/na28-judgments.json')).json(); const S = window.__compare.state; const its = CompareData.na28ForRange(d, { book: 'ROM', ch: 10, from: 5, to: 5 }); const ts = S.tokens.filter((t) => Number(t.verse) === 5); return its.flatMap((it) => CompareData.na28TextWords(it, ts).map((t) => t.verseId)); });
    const same = toks.find((t) => !vids.includes(t.verseId)), diff = toks.find((t) => vids.includes(t.verseId));
    await page.click(tok(same.tokenId)); await flush(page);
    check('C 違わない語を押しただけでは、本文の違いは残らない', list(db, 'word').length === 1 && !list(db, 'variant').length);
    if (diff) {
      await page.click(tok(diff.tokenId)); await flush(page);
      check('C 違う語を押すと、その節の本文の違いが全部残る', list(db, 'variant').length === na.length, `${diff.text}：${list(db, 'variant').length}/${na.length}`);
      db.rows.clear();
    }
    await page.click('.cmp-vd[data-v="5"]'); await flush(page);
    const v = list(db, 'variant');
    check('C 印から開くと、その節の本文の違いが全部残る（読みは送らない）', v.length === na.length && v.every((x) => x.verse === 5 && /^[0-9a-f]{14}$/.test(x.target) && !x.lemma) && !list(db, 'word').length, JSON.stringify(v));
    const ids = v.map((x) => x.target).sort().join();
    await open(page, placeUrl('ROM.10.5'));
    await page.click('.cmp-vd[data-v="5"]'); await flush(page);
    check('C 再読み込みして別の範囲から開いても、同じ項目', list(db, 'variant').length === na.length && list(db, 'variant').map((x) => x.target).sort().join() === ids && v.every((x) => x.times === 2));
    check('C 画面のエラーなし', noErr(page), page.errors.join(' | '));
    await ctx.close();
  }

  /* ───── D：申命記3:1 ───── */
  const deut = async (name, viewport) => {
    const mob = !!viewport, db = newDb(), { ctx, page } = await newPage(browser, db, viewport);
    const lxx = async () => {
      if (mob) await page.click('[data-pn="cmp"]');
      await page.waitForSelector('[data-lxx-w="3:1/0"]', { state: 'attached', timeout: 15000 });
      const h = await page.evaluateHandle(() => [...document.querySelectorAll('[data-lxx-w^="3:1/"]')].filter((x) => x.getClientRects().length)[3]);
      await h.asElement().scrollIntoViewIfNeeded(); await h.asElement().click(); await flush(page);
    };
    const related = async () => {
      await page.click(mob ? '[data-pn="xref"]' : '.cmp-itab[data-itab="xref"]');
      await page.waitForSelector('.cmp-pane[data-unit="xref"] .cmp-relsw'); await flush(page);
    };
    const goFirst = async (kind) => {
      const b = page.locator(`.cmp-pane[data-unit="xref"] li[data-kind="${kind}"] [data-link="go"]:visible`).first();
      const ref = await b.getAttribute('data-ref');
      await b.click(); await settle(page); await flush(page);
      return ref;
    };
    await open(page, '/prep/deu/3-1');
    check(`B ${name}：旧約を開いただけでは残らない`, !db.sent.length, JSON.stringify(db.sent));
    await lxx();
    const w = data('assets/data/lxx-swete/DEU/3.json').verses.find((x) => x.v === '1').w[3];
    const r = list(db, 'lxx_word')[0];
    check(`D ${name}：七十人訳の語を押すと残る（七十人訳の節と位置）`, db.rows.size === 1 && r && r.book === 'DEU' && r.chapter === 3 && r.verse === 1 && r.target === '3:1' && r.pos === 4 && r.lemma === (typeof w[3] === 'string' ? w[3] : null), JSON.stringify(r));
    await open(page, '/prep/deu/3-1');
    await related();
    const kinds = await page.$eval('.cmp-relsw', (e) => [Number(e.dataset.par), Number(e.dataset.xr)]);
    check(`B ${name}：並行箇所・相互参照が一覧に出ただけでは残らない`, kinds[0] + kinds[1] > 0 && db.rows.size === 1, kinds.join('／'));
    let made = 1;
    for (const [i, side, kind] of [[0, 'par', 'parallel'], [1, 'xr', 'xref']]) {
      if (!kinds[i]) { console.log(`      ${name}：申命記3:1 に ${kind} は無い`); continue; }
      await open(page, '/prep/deu/3-1'); await related();
      await page.click(`.cmp-relsw [data-side="${side}"]`); await flush(page);
      check(`B ${name}：${kind} の側に切り替えただけでは残らない`, db.rows.size === made);
      const ref = await goFirst(kind);
      made++;
      const x = list(db, kind);
      check(`D ${name}：${kind} の行き先を開くと、その1件だけ残る`, db.rows.size === made && x.length === 1 && x[0].target === ref && x[0].book === 'DEU' && x[0].chapter === 3 && x[0].verse === 1 && !x[0].lemma, JSON.stringify(x));
      await open(page, '/prep/deu/3-1'); await related();
      await page.click(`.cmp-relsw [data-side="${side}"]`); await flush(page);
      await goFirst(kind);
      check(`D ${name}：再読み込みの後も残り、もう一度開いても増えない（${kind}）`, db.rows.size === made && list(db, kind)[0].times === 2);
    }
    check(`D ${name}：画面のエラーなし`, noErr(page), page.errors.join(' | '));
    await ctx.close();
  };
  await deut('PC');
  await deut('スマホ', { width: 390, height: 844 });
  {
    const db = newDb(), { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await open(page, placeUrl('ROM.10.4-6'));
    await page.click('.cmp-vd[data-v="5"]'); await flush(page);
    check('H スマホ：違いの印から開くと、その節の本文の違いが残る', list(db, 'variant').length === na.length && db.rows.size === na.length && noErr(page));
    await ctx.close();
  }

  /* ───── F・G ───── */
  {
    const db = newDb({ fail: true }), { ctx, page } = await newPage(browser, db);
    await open(page, placeUrl('ROM.1.16-17'));
    const ids = await page.$$eval('.cmp-pane[data-unit="read"] [data-token-id]', (els) => els.map((e) => e.dataset.tokenId));
    await page.click(tok(ids[1])); await flush(page);
    check('F 失敗（500）しても選択は動き、画面のエラーなし', !!(await page.evaluate(() => window.__compare.state.selVid)) && noErr(page), page.errors.join(' | '));
    db.fail = false;
    await page.click(tok(ids[5])); await flush(page);
    check('F 失敗の後も、次の選択からまた残る', db.rows.size === 1);
    db.total = 2345;
    const g = await page.evaluate(async () => [(await Account.viewed.list()).length, (await Account.viewed.listByRange('ROM', 1, 16, 17)).length]);
    const q = db.log.filter((x) => x.path === '/rest/v1/viewed_items' && x.method === 'GET').map((x) => new URLSearchParams(x.search));
    check('G 1000件を超えても全部読む', g[0] === 2345, g.join());
    const range = q.filter((x) => x.get('book'));
    check('G 範囲の分だけを読む（書・章・節で絞る。またぐ項目も入る）', range.length === 3 && range[0].get('book') === 'eq.ROM' && range[0].get('chapter') === 'eq.1' && range[0].get('verse') === 'lte.17' && range[0].get('or') === '(verse.gte.16,verse_end.gte.16)', decodeURIComponent(String(range[0])));
    await ctx.close();
  }
  {
    const db = newDb({ old: true, total: 3 }), { ctx, page } = await newPage(browser, db);
    await open(page, placeUrl('ROM.10.4-6'));
    const ids = await page.$$eval('.cmp-pane[data-unit="read"] [data-token-id]', (els) => els.map((e) => e.dataset.tokenId));
    await page.click(tok(ids[1])); await flush(page);
    await page.click('.cmp-vd[data-v="5"]'); await flush(page);
    await page.click(tok(ids[4])); await flush(page);
    const calls = db.log.filter((x) => /record_viewed_items/.test(x.path) && x.method === 'POST').length;
    check('F SQL の実行前：新約の語だけを前の形で残し、関数は1度だけ確かめる', db.oldRows.length === 2 && db.oldRows.every((r) => Object.keys(r).sort().join() === 'book,chapter,lemma,strong,verse') && calls === 1, `${calls} ${JSON.stringify(db.oldRows)}`);
    const g = await page.evaluate(async () => [(await Account.viewed.list()).length, (await Account.viewed.listByRange('ROM', 10, 5, 5)).length]);
    check('F SQL の実行前：前の列で読める', g.join() === '3,3', g.join());
    await open(page, '/prep/deu/3-1');
    await page.locator('[data-lxx-w="3:1/3"]:visible').first().click(); await flush(page);
    check('F SQL の実行前：旧約では何も送らず、語の詳細は開く。画面のエラーなし', db.oldRows.length === 2 && !!(await page.$('.cmp-lxx-d')) && noErr(page), page.errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} PASS${failed ? `（FAIL ${failed}）` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
