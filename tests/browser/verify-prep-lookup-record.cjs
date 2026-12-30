#!/usr/bin/env node
/**
 * verify-prep-lookup-record.cjs — 「用例を調べる」の結果から箇所の記録を作る（キュー #921）のブラウザ検証。スマホ幅・PC 幅
 *
 *   マタイ 25:14 の ἄνθρωπος を開いて調べ、結果の行の「＋ 記録する」→ ポップアップでメモ → 保存。
 *   記録に語・語義・用例の箇所・メモが残る（辞書の文は入らない）→ 記録の一覧に出る → 書き出し・コピーに出る → 外せる。
 *
 * 使い方：node tests/browser/verify-prep-lookup-record.cjs   /  SHOTS=/tmp/shots で写真も出す
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { SHEET, saveSheet } = require('./lib/record-sheet.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 }, PC = { width: 1366, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, vp, hls = []) {
  const db = { rows: [], hls, writes: [], fail: '', n: 0 };
  const ctx = await browser.newContext(Object.assign({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'ja-JP', serviceWorkers: 'block' }, vp === PC ? {} : { hasTouch: true, isMobile: true }));
  await ctx.route((u) => /^https?:/.test(u.protocol) && u.hostname !== '127.0.0.1' && !u.href.startsWith(SB), (r) => r.abort());
  await ctx.route(SB + '/**', (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
    const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || ''), out = (st, row) => route.fulfill(json(st, one ? row : [row]));
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, one ? ACTIVE_SUB() : [ACTIVE_SUB()]));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/highlights') {
      if (m === 'PATCH') { const h = db.hls.find((x) => x.id === q('id')); db.writes.push(['PATCH', 'highlights']); Object.assign(h, req.postDataJSON()); return out(200, h); }
      return route.fulfill(json(200, m === 'GET' ? db.hls : []));
    }
    if (p === '/rest/v1/prep_workspaces') return route.fulfill(json(200, null));   /* #958：表の無い環境と同じ扱い */
    if (p !== '/rest/v1/collected_items') return route.fulfill(json(200, []));
    if (m === 'GET') return route.fulfill(json(200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter')) && (!q('verse') || String(r.verse) === q('verse')))));
    const b = m === 'DELETE' ? null : req.postDataJSON();
    db.writes.push([m, b]);
    if (db.fail && b && (db.fail === 'all' || db.fail === b.kind)) return route.fulfill(json(500, { message: 'x' }));
    if (m === 'POST') {
      /* DB の形の制約（20261226000000_word_card_memo.sql）のうち、ここで効くもの */
      if (['parallel', 'xref', 'passage'].includes(b.kind) && b.body != null) return route.fulfill(json(400, { code: '23514', message: 'shape' }));
      const row = Object.assign({ id: 'c' + (++db.n), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: new Date().toISOString() }, b);
      db.rows.push(row); return out(201, row);
    }
    if (m === 'PATCH') { const row = db.rows.find((r) => r.id === q('id')); Object.assign(row, b); return out(200, row); }
    db.rows = db.rows.filter((r) => r.id !== q('id'));
    db.hls.forEach((h) => { if (h.promoted_item_id === q('id')) h.promoted_item_id = null; });
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      for (const k of ['prep_hint_flow_done_v1', 'prep_hint_mine_done_v1', 'prep_hint_rednote_done_v1']) localStorage.setItem(k, '1');
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  return { ctx, page, db };
}
const ready = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800));

const { enterLookup, openCollected, pcTab, change } = require('./lib/prep-mobile-nav.cjs');
const MEMO = '人が主語の譬えの語り出しとして近い';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(await chromium.launch());
  try {
    for (const [tag, vp] of [['SP', SP], ['PC', PC]]) {
      const { ctx, page, db } = await open(browser, `${base}/prep/mat/25-14`, vp);
      await ready(page);
      if (vp === PC) await pcTab(page, 'dict');
      else await page.click('#cmp-pn [data-pn="dict"]');
      await enterLookup(page, 'ἄνθρωπος');
      await page.waitForSelector('.cmp-lk-r [data-lk="rec"]:not([disabled])', { timeout: 40000 });
      /* 既定の範囲（この箇所）は元の節だけなので、この書に広げて、元の節（25:14）ではない用例を選ぶ */
      await change(page, 'scope', 'book');
      await page.waitForFunction(() => [...document.querySelectorAll('.cmp-lk-r')].some((li) => !/元の節/.test(li.textContent)) && document.querySelector('.cmp-lk-r [data-lk="rec"]:not([disabled])'), null, { timeout: 40000 });
      const k = await page.$$eval('.cmp-lk-r', (a) => Number(a.find((li) => !/元の節/.test(li.textContent)).dataset.k));
      const btn = `.cmp-lk-r[data-k="${k}"] [data-lk="rec"]`;
      await page.click(btn);
      await page.waitForSelector(SHEET);
      const ph = await page.getAttribute(`${SHEET} textarea`, 'placeholder');
      check(`${tag} 1 ポップアップのメモ欄は根拠を書ける。保存前は何も送らない`, /根拠/.test(ph) && db.writes.length === 0, ph);
      await shot(page, `${tag}-1-sheet`);
      await saveSheet(page, MEMO);
      await page.waitForTimeout(500);
      const rec = db.rows.find((r) => r.kind === 'search') || {}, memo = db.rows.find((r) => r.kind === 'memo') || {};
      check(`${tag} 2 記録：元の箇所・用例の箇所・見出し語・Strong・語義番号`, rec.book === 'MAT' && rec.chapter === 25 && rec.verse === 14 && /^[A-Z0-9]+ \d+:\d+$/.test(rec.citation || '') && rec.strong === 'G444' && !!rec.sense_no && rec.body.includes('ἄνθρωπος（G444） 語義 ') && rec.body.length <= 200 && rec.lemma == null, JSON.stringify(rec));
      check(`${tag} 3 メモは起点の節のメモ（どの用例のものかを持つ）`, memo.body === MEMO && memo.verse === 14 && memo.citation === `${rec.citation} G444` && db.rows.length === 2, JSON.stringify(memo));
      check(`${tag} 4 記録済みの表示`, /記録済み・メモを直す/.test(await page.textContent(btn)));
      await shot(page, `${tag}-2-recorded`);
      /* 記録の一覧：スマホは「書き出す」→「記録を開く」、PC は住所の #m=collected */
      if (vp === PC) { await page.goto(`${base}/prep/mat/25-14#m=collected`); await page.reload(); await ready(page); }
      else { await page.click('#cmp-pn .cmp-pn-b.on'); await openCollected(page); }
      await page.waitForSelector('.cmp-coll-i.is-link', { timeout: 15000 });
      const list = await page.evaluate(() => [...document.querySelectorAll('.cmp-coll-i')].filter((x) => x.offsetParent).map((x) => x.textContent).join(' ／ '));
      check(`${tag} 5 記録の一覧に、語・語義・用例の箇所・メモ`, /『調べる』から/.test(list) && list.includes('ἄνθρωπος（G444） 語義') && list.includes(MEMO) && /用例 .+ のメモ/.test(list), list);
      await shot(page, `${tag}-3-list`);
      /* 書き出し（アカウント）とコピー */
      const out = await page.evaluate((rows) => ({ txt: window.AccountExport.toText({ collected: rows, exported_at: new Date().toISOString() }) }), db.rows);
      check(`${tag} 6 書き出しに、語・語義・用例の箇所・メモ`, out.txt.includes('ἄνθρωπος（G444） 語義') && out.txt.includes(MEMO) && /自分のメモ（用例 /.test(out.txt), out.txt);
      /* 外す（記録した箇所の従来の操作） */
      await page.locator('.cmp-coll-i.is-link [data-coll="del"]').first().click();
      for (let i = 0; i < 100 && db.rows.some((r) => r.kind === 'search'); i++) await page.waitForTimeout(250);
      check(`${tag} 7 一覧から外せる（メモは従来どおり別の行で残る）`, !db.rows.some((r) => r.kind === 'search') && db.rows.some((r) => r.kind === 'memo'), JSON.stringify(db.rows.map((r) => r.kind)));
      check(`${tag} 8 ページのエラーなし`, !page.errors.length, page.errors.join(' | '));
      await ctx.close();
    }
  } finally { await browser.close(); srv.close(); }
  const ng = results.filter((x) => !x).length;
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
