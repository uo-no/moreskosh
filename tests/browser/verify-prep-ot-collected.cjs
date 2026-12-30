#!/usr/bin/env node
/**
 * verify-prep-ot-collected.cjs — 旧約でも「記録」を使えるようにする（キュー #720）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。collected_items は配列に持つ模擬）。
 *
 *   A. PC（申命記 6:4–9）：箇所バーの「記録」が出て、押すと本文の右に記録の面が並ぶ。もう一度押す／「本文だけにする」で本文だけに戻る
 *   B. メモを保存：POST /rest/v1/collected_items に book＝DEU・chapter＝6・verse＝4・verse_end＝9・kind＝memo が送られる。
 *      再読み込み後も（箇所バーの件数と記録の面に）残る
 *   C. 書き出し：パネルの件数に旧約のメモが入り、テキストの書き出しに箇所（申命記 6:4–9）とメモの本文が含まれる
 *   D. スマホ幅：下部ナビは3項目で押せないものが無い。記録を押すと記録の1面（理由の知らせは出ない）。読むで本文に戻る。件数のバッジ。はみ出しなし
 *   E. 新約の回帰：ローマ 1:1–7 の記録（PC のインスペクタ・スマホの下部ナビ）は従来どおり。旧約から新約へ移ると旧約の記録の面は閉じる
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-ot-collected.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const { openExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：メモはポップアップの「保存」を通る */
const { openCollected, pcTab } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
const MEMO = '申命記6章のメモ720';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  let seq = 100;
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, search: u.search, body });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor' || p === '/rest/v1/rpc/is_trial') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []);
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/highlights') return json(200, []);
    if (p === '/rest/v1/red_edition_access') return json(200, []);
    if (p === '/rest/v1/pdf_history' || p === '/rest/v1/student_declarations') return json(200, []);
    if (p === '/rest/v1/student_declaration') return json(200, []);
    if (p === '/rest/v1/collected_items') {
      const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c)));
      }
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 17, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, vp) {
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true, hasTouch: vp.width < 500 });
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
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(400), () => false);
const units = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join());
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const writes = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST');

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const db = { rows: [], log: [] };

  /* ───── A・B・C：PC ───── */
  {
    const { ctx, page } = await newPage(browser, db, { width: 1400, height: 900 });
    await page.goto(base + '/prep/deu/6-4-9');
    await settle(page);
    const chip0 = await page.evaluate(() => { return { open: document.querySelectorAll('.cmp-pane [data-act="col-add"]').length, chip: document.querySelectorAll('#cmp-bar .cmp-coll-chip').length }; });
    /* #730 追加指示：ヘブライ語の無いアカウントの旧約の本文の面は、既定が口語訳（unit＝otread）。以前は自分の訳文（mine） */
    check('A PC・旧約：新約と同じ3面で開く（右は比較。各列に＋（#944）。記録の入口は左の面。ヘッダーの「記録」は無い。#901）', chip0.open === 2 && chip0.chip === 0 && (await units(page)) === 'otread,otcmp', JSON.stringify(chip0));
    await openRecord(page);
    await page.waitForTimeout(500);
    const a1 = await page.evaluate(() => ({ units: [...document.querySelectorAll('#cmp-main > .cmp-pane')].map((p) => p.dataset.unit).join(), head: (document.querySelector('.cmp-pane[data-unit="collected"] .cmp-pane-h') || {}).textContent || '', form: !!document.querySelector('.cmp-pane[data-unit="collected"] [data-coll="save"]'), pressed: String(!!document.querySelector('.cmp-pane[data-unit="collected"] [data-act="col-x"]')), toast: document.querySelectorAll('#cmp-toast').length, tgt: (document.querySelector('.cmp-coll-tgt') || {}).textContent || '' }));
    check('A 記録を押すと本文の右に記録の面（メモの欄あり・押下状態・知らせなし）', a1.units === 'otread,collected' && !/メモ|記録する/.test(a1.head) && a1.form && a1.pressed === 'true' && a1.toast === 0, JSON.stringify(a1));
    check('A 対象は開いている箇所全体（#771：見出し「この箇所全体にメモ」の1か所）', a1.tgt.trim() === 'この箇所全体にメモ', a1.tgt);
    await shot(page, 'pc-ot-collected');
    /* B：メモを保存 */
    await page.fill('.cmp-pane[data-unit="collected"] .cmp-coll-in', MEMO);
    await page.click('.cmp-pane[data-unit="collected"] [data-coll="save"]');
    await page.waitForTimeout(600);
    const w = writes(db);
    const wb = w[0] && w[0].body;
    check('B メモの保存：book＝DEU・chapter＝6・verse＝4・verse_end＝9・kind＝memo・本文', w.length === 1 && wb.kind === 'memo' && wb.book === 'DEU' && wb.chapter === 6 && wb.verse === 4 && wb.verse_end === 9 && wb.body === MEMO, JSON.stringify(wb));
    const b1 = await page.evaluate(() => ({ list: [...document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-body')].map((e) => e.textContent), n: String(document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-body').length) }));
    check('B 保存すると記録の面に出て、件数は1', b1.list.join() === MEMO && b1.n === '1', JSON.stringify(b1));
    /* #947：関連の行に「＋ 記録する」は無い。節のメモは右の面の「メモ」から書く */
    await pcTab(page, 'xref'); await page.waitForSelector('.cmp-link-i', { timeout: 15000 }).catch(() => {});   /* #901：旧約も右の面の「関連」 */
    const links = await page.locator('.cmp-link-i').count(), rec = await page.locator('[data-link="rec"]').count();
    check('B 旧約の「関連」に「＋ 記録する」は無い', links > 0 && rec === 0, JSON.stringify([links, rec]));
    await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="5"]'); await page.waitForTimeout(400);
    await page.click('.cmp-pn-rec [data-pnrec="memo"]'); await saveSheet(page, '5節のメモ'); await page.waitForTimeout(600);
    const w2 = writes(db).slice(1);
    check('B 「メモ」で旧約の節のメモを書ける（kind＝memo・book＝DEU）', w2.length === 1 && w2[0].body.kind === 'memo' && w2[0].body.book === 'DEU' && w2[0].body.chapter === 6 && w2[0].body.verse === 5, JSON.stringify(w2.map((x) => x.body)));
    /* もう一度押す（記録の面が出ているときは本文だけに戻さず、その面へ移るだけ＝新約の挙動に合わせる）→ 閉じるのは「本文だけにする」 */
    await page.click('.cmp-pane[data-insp="1"] [data-act="col-x"]');
    await page.waitForTimeout(400);
    check('A 「本文だけにする」で本文だけに戻る', (await units(page)) === 'otread', await units(page));
    /* B：再読み込み後も残る */
    await page.reload();
    await settle(page);
    await openRecord(page);
    await page.waitForTimeout(500);
    const b2 = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-body')].map((e) => e.textContent).join());
    const n2 = (await page.evaluate(() => window.Account.collected.listAll())).length;
    check('B 再読み込み後も残る（件数2＝箇所全体と5節のメモ・記録の面にメモ）', n2 === 2 && b2.includes(MEMO) && b2.includes('5節のメモ'), JSON.stringify({ n2, b2 }));
    /* C：書き出し */
    const tab = await openExport(page);
    await tab.click('#cmp-export [data-exp-tab="all"]');   /* #935：すべての箇所は書き出しの中のタブ */
    await tab.waitForTimeout(600);
    const c1 = await tab.evaluate(() => (document.querySelector('#cmp-export .cmp-exp-items') || {}).textContent || '');
    check('C 書き出しの件数に旧約のメモが入る', /自分のメモ2件/.test(c1), c1);
    const [dl] = await Promise.all([tab.waitForEvent('download', { timeout: 8000 }).catch(() => null), tab.click('#cmp-export [data-exp="txt"]')]);
    let txt = '';
    if (dl) txt = fs.readFileSync(await dl.path(), 'utf8');
    check('C テキストの書き出しに箇所（申命記 6:4–9）とメモの本文が含まれる', /申命記/.test(txt) && /6:4/.test(txt) && txt.includes(MEMO), txt.replace(/\r?\n/g, ' / ').slice(0, 260));
    check('A-C ページのエラー・CSP の拒否なし（PC）', page.errors.length === 0 && page.csp.length === 0, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── D：スマホ幅 ───── */
  {
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(base + '/prep/deu/6-4-9');
    await settle(page);
    const nav = await page.$$eval('#cmp-mnav .pnav-i', (els) => els.map((e) => ({ id: e.dataset.pnav, l: e.querySelector('.pnav-l').textContent.trim(), off: e.classList.contains('is-off'), cur: e.getAttribute('aria-current') === 'page', n: (e.querySelector('.pnav-n') || {}).textContent || '' })));
    check('D スマホ・旧約：下部ナビは3項目で、押せないものは無い（バッジは書き出すに2。#775）', nav.map((x) => x.l).join() === 'ホーム,読む,書き出す' && nav.every((x) => !x.off) && nav.find((x) => x.cur).id === 'text' && nav.find((x) => x.id === 'export').n === '2', JSON.stringify(nav));
    await openCollected(page);
    await page.waitForTimeout(500);
    const d1 = await page.evaluate(() => ({ units: [...document.querySelectorAll('#cmp-main > .cmp-pane')].map((p) => p.dataset.unit).join(), cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset.pnav, toast: document.querySelectorAll('#cmp-toast').length, memo: [...document.querySelectorAll('.cmp-coll-body')].map((e) => e.textContent).join(), over: document.documentElement.scrollWidth - innerWidth }));
    check('D スマホ：書き出すの「記録を開く」を押すと（#775）記録の1面（メモが出る・理由の知らせなし・はみ出しなし）', d1.units === 'collected' && d1.cur === 'export' && d1.toast === 0 && d1.memo.includes(MEMO) && d1.memo.includes('5節のメモ') && d1.over <= 0, JSON.stringify(d1));
    await shot(page, 'phone-ot-collected');
    await page.tap('#cmp-mnav [data-pnav="text"]');
    await page.waitForTimeout(500);
    const d2 = await page.evaluate(() => ({ units: [...document.querySelectorAll('#cmp-main > .cmp-pane')].map((p) => p.dataset.unit).join(), cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset.pnav }));
    check('D スマホ：読むで本文（旧約の本文の面。既定は口語訳。#730）に戻る', d2.units === 'otread' && d2.cur === 'text', JSON.stringify(d2));
    await shot(page, 'phone-ot-read');
    check('D ページのエラー・CSP の拒否なし（スマホ）', page.errors.length === 0 && page.csp.length === 0, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── E：新約の回帰・旧約→新約 ───── */
  {
    const { ctx, page } = await newPage(browser, db, { width: 1400, height: 900 });
    await page.goto(base + '/prep/deu/6-4-9');
    await settle(page);
    await openRecord(page);
    await page.waitForTimeout(400);
    await pickPlace(page, { book: 'ROM' });
    await page.waitForTimeout(1200);
    const e1 = await page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), insp: !!document.querySelector('.cmp-pane[data-insp="1"]') }));
    check('E 旧約→新約へ移ると旧約の記録の面は閉じ、新約は従来の2面（本文＋インスペクタ）', !/collected/.test(e1.units.split(',')[0]) && e1.insp && e1.units.split(',').length === 2, JSON.stringify(e1));
    await openRecord(page);
    await page.waitForTimeout(400);
    const e2 = await page.evaluate(() => ({ tab: (document.querySelector('.cmp-itab.on') || { dataset: {} }).dataset.itab, units: window.__compare.visibleUnits().join() }));
    check('E 新約：記録の一覧は右の欄に開く（タブは選択なし。#901）', !e2.tab && e2.units === 'read,collected', JSON.stringify(e2));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(base + '/prep/rom/1-1-7');
    await settle(page);
    const nav = await page.$$eval('#cmp-mnav .pnav-i', (els) => els.map((e) => e.dataset.pnav + (e.classList.contains('is-off') ? '(off)' : '')).join());
    await openCollected(page);
    await page.waitForTimeout(400);
    const u = await units(page);
    check('E 新約・スマホ：下部ナビ3項目・記録で記録の面（従来どおり）', nav === 'home,text,export' && u === 'collected', nav + ' / ' + u);
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} PASS`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
