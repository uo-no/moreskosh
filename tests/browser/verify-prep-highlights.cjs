#!/usr/bin/env node
/**
 * verify-prep-highlights.cjs — FishGate Phase A A2：ハイライト連動（キュー #692）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない）。模擬の表は collected_items と highlights（同じ対象＝利用者・書・章・節・トークン位置で1行。
 * on_conflict の upsert・ignore-duplicates、PATCH、DELETE、記録を消すと昇格の印が外れる＝on delete set null を再現）。
 *
 * 確かめること（受け入れ条件）：
 *   H1. 未登録の端末で引いた線（ルカ1:1 の1語・1:3 の節・既にアカウントにある節・本文に無い語）が、ログインした FishGate で取り込まれる。
 *       取り込んだ件数・重複で省いた件数・取り込まなかった件数を1回だけ知らせる。端末の線は控えとして残り、取り込み済みの印が付く
 *   H2. もう一度開いても二度取り込まない（POST が増えない・知らせも出ない）
 *   H3. 記録タブに「この箇所のハイライト（N件）」（再浮上）と「ハイライト」の節（すべてのハイライト（N件））。色が保たれる
 *   H4. 「＋ 記録する」：1語の線は語カード（見出し語）、節の線は記録した節（kind＝passage）になり「記録済み」。もう一度は作らない。線は残る
 *   H5. コピーには記録に入れたものだけが出る（記録していない線は出ない）。JSON の全データ（exportData）は version 3 で highlights を含む
 *   H6. 線の無い箇所（ローマ1:1–7）は「この箇所のハイライト」の節を出さない。「ハイライト」の節は出る
 *   H7. 保存先の説明は保存ボタンの横の1行だけ（#771）
 *   H8. 読書モード（ログイン中）はアカウントの線を出し、新しく引いた線はアカウントへ書く（端末には書かない）。一覧にログインの案内は出ない
 *   H9. 読書モードでログアウトすると端末の線（控え）に戻る
 *   H10. 線が1本も無い利用者：ハイライトの節ごと出さない（#771）
 *   H11. スマホ幅（390px）：下部ナビは増えない（5項目。#713 で検索を足した）。記録の面にハイライトの節
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-highlights.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const { openExport, closeExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { serve } = require('./lib/pdf-static-server.cjs');
const { openCollected } = require('./lib/prep-mobile-nav.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, USER, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const sameTarget = (a, b) => a.book === b.book && Number(a.chapter) === Number(b.chapter) && Number(a.verse) === Number(b.verse)
  && (a.token_start == null ? b.token_start == null : Number(a.token_start) === Number(b.token_start))
  && (a.token_end == null ? b.token_end == null : Number(a.token_end) === Number(b.token_end));

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  db.rows = db.rows || [];
  db.hls = db.hls || [];
  let seq = 100;
  const stamp = () => new Date(Date.UTC(2026, 11, 16, 0, 0, ++seq)).toISOString();
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, search: u.search, body, prefer: req.headers()['prefer'] || '' });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (/^\/rest\/v1\/rpc\/is_(student|monitor|trial)$/.test(p)) return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, req.method() === 'GET' && !single ? [ACTIVE_SUB()] : ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(single ? 406 : 200, single ? { code: 'PGRST116', message: 'no rows' } : []);
    if (p === '/rest/v1/viewed_items') return json(req.method() === 'GET' ? 200 : 201, []);
    if (p === '/rest/v1/pdf_history') return json(200, []);
    if (p === '/rest/v1/student_declarations') return single ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: 'null' }) : json(200, []);
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter'), v = eq('verse');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c) && (v == null || String(r.verse) === v)));
      }
      if (req.method() === 'POST') {
        const now = stamp();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      if (req.method() === 'DELETE') {
        const id = eq('id');
        db.rows = db.rows.filter((r) => r.id !== id);
        db.hls.forEach((h) => { if (h.promoted_item_id === id) h.promoted_item_id = null; });   /* on delete set null */
        return json(204, null);
      }
      return json(405, { message: 'not used here' });
    }
    if (p === '/rest/v1/highlights') {
      if (req.method() === 'GET') return json(200, db.hls);
      if (req.method() === 'POST') {
        const list = Array.isArray(body) ? body : [body];
        const ignore = /ignore-duplicates/.test(req.headers()['prefer'] || '');
        const out = [];
        for (const r0 of list) {
          const r = Object.assign({ token_start: null, token_end: null, surface: null }, r0);
          const cur = db.hls.find((h) => sameTarget(h, r));
          if (cur) { if (ignore) continue; Object.assign(cur, { color: r.color, surface: r.surface, updated_at: stamp() }); out.push(cur); continue; }
          const now = stamp();
          const row = Object.assign({ id: 'h' + seq, promoted_item_id: null, created_at: now, updated_at: now }, r);
          db.hls.push(row); out.push(row);
        }
        return json(201, single ? out[0] : out);
      }
      if (req.method() === 'PATCH') {
        const row = db.hls.find((h) => h.id === eq('id'));
        if (!row) return json(406, { code: 'PGRST116', message: 'no rows' });
        Object.assign(row, body, { updated_at: stamp() });
        return json(200, single ? row : [row]);
      }
      if (req.method() === 'DELETE') {
        const t = { book: eq('book'), chapter: eq('chapter'), verse: eq('verse'), token_start: eq('token_start'), token_end: eq('token_end') };
        db.hls = db.hls.filter((h) => !sameTarget(h, t));
        return json(204, null);
      }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}
async function newPage(browser, db, vp, { signedIn = true } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'ja-JP' });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s, signedIn: si }) => {
    if (si && !localStorage.getItem(key) && !sessionStorage.getItem('__noSession')) {
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
    }
    /* 知らせ（トースト）を拾う */
    window.__toasts = [];
    new MutationObserver(() => {
      document.querySelectorAll('.cmp-toast-t, #share-toast.visible').forEach((el) => {
        const t = el.textContent.trim();
        if (t && window.__toasts[window.__toasts.length - 1] !== t) window.__toasts.push(t);
      });
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    window.__clip = [];
    const fake = {
      async write(list) { const out = {}; for (const it of list) for (const t of it.types) out[t] = await (await it.getType(t)).text(); window.__clip.push(out); },
      async writeText(t) { window.__clip.push({ 'text/plain': t }); },
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => fake });
  }, { key: STORAGE_KEY, s: sessionJson(), signedIn });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(600), () => false);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const PANE = '.cmp-pane[data-unit="collected"] .cmp-body';
async function openCollectedPc(page) {
  await page.waitForFunction(() => document.querySelector('.cmp-itab[data-itab="collected"]'), null, { timeout: 10000 }).catch(() => {});
  await openRecord(page);
  await settle(page);
  await page.waitForFunction((sel) => document.querySelector(sel) && !document.querySelector(`${sel} .cmp-loading`), PANE, { timeout: 10000 }).catch(() => {});
}
const waitHl = (page) => page.waitForFunction((sel) => { const b = document.querySelector(sel); return b && b.querySelector('.cmp-hl-all') && !/読み込んでいます/.test(b.querySelector('.cmp-hl-all').textContent); }, PANE, { timeout: 15000 }).then(() => page.waitForTimeout(400), () => false);
const hlState = (page) => page.evaluate((sel) => {
  const b = document.querySelector(sel);
  const here = b && b.querySelector('.cmp-hl-here');
  const all = b && b.querySelector('.cmp-hl-all');
  const items = (box) => (box ? [...box.querySelectorAll('.cmp-hl-i')].map((li) => ({ key: li.dataset.key, color: li.dataset.color, dot: (li.querySelector('.cmp-hl-dot') || {}).className || '', rec: ((li.querySelector('.cmp-hl-rec') || {}).textContent || '').trim(), w: ((li.querySelector('.cmp-hl-w') || {}).textContent || '').trim(), snip: ((li.querySelector('.cmp-hl-t') || {}).textContent || '').trim() })) : []);
  return {
    hereH: here ? here.querySelector('h3').textContent : '',
    here: items(here),
    allH: all ? all.querySelector('h3').textContent : '',
    sum: ((all && all.querySelector('summary')) || {}).textContent || '',
    all: items(all),
    empty: ((all && all.querySelector('.cmp-hl-empty')) || {}).textContent || '',
    passageSec: !!(b && [...b.querySelectorAll('.cmp-coll-h')].some((h) => /記録した節/.test(h.textContent))),
  };
}, PANE);

const LOCAL = [
  { book: 'LUK', chapter: 1, verse: 1, tokenStart: 8, tokenEnd: 8, color: 'yellow' },    /* 1語（πεπληροφορημένων＝口語訳「成就された」） */
  { book: 'LUK', chapter: 1, verse: 3, tokenStart: null, tokenEnd: null, color: 'blue' }, /* 節単位 */
  { book: 'MAT', chapter: 5, verse: 3, tokenStart: null, tokenEnd: null, color: 'green' },/* アカウントに既にある（重複） */
  { book: 'LUK', chapter: 1, verse: 1, tokenStart: 999, tokenEnd: 999, color: 'red' },   /* 本文に無い語（取り込まない） */
];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── PC：取り込み → 記録タブ → 昇格 → コピー・JSON ───── */
  const db = { rows: [], hls: [{ id: 'h1', book: 'MAT', chapter: 5, verse: 3, token_start: null, token_end: null, color: 'green', surface: null, promoted_item_id: null, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T00:00:00Z' }] };
  {
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 }, { signedIn: false });
    /* 未登録の端末で線を引く（読書モードの端末の置き場所） */
    await page.goto(`${base}/?book=LUK&ch=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.App && App.storage && App.highlights && window.HighlightSync, null, { timeout: 30000 });
    const devMode = await page.evaluate(() => HighlightSync.status().mode);
    await page.evaluate((list) => { for (const h of list) App.highlights.addHighlight(h); }, LOCAL);
    const local0 = await page.evaluate(() => App.storage.getHighlights().length);
    check('前提：未登録の間は端末に保存（mode＝device・4本）', devMode === 'device' && local0 === 4, `mode=${devMode} n=${local0}`);
    check('前提：未登録の間は Supabase へ何も送らない', !db.log.some((x) => /highlights/.test(x.path)), db.log.map((x) => x.path).join(','));
    await page.evaluate(() => showHighlights());
    await page.waitForTimeout(600);
    const loginLine = await page.$eval('.hl-sync-line', (e) => e.textContent).catch(() => '');
    check('前提：未登録の一覧に1行のログイン案内', /ログインすると、ハイライトをアカウントに保存/.test(loginLine), loginLine);
    await shot(page, 'pc-reader-list-device');

    /* ログインして FishGate を開く */
    await page.evaluate(({ key, s }) => { localStorage.setItem(key, s); const now = String(Date.now()); localStorage.setItem('acct_last_used_v1', now); localStorage.setItem('acct_last_touch_v1', now); }, { key: STORAGE_KEY, s: sessionJson() });
    await page.goto(base + placeUrl('LUK.1.1-4'));
    await settle(page);
    await page.waitForFunction(() => window.__toasts.some((t) => /取り込みました/.test(t)), null, { timeout: 20000 }).catch(() => {});
    const toasts1 = await page.evaluate(() => window.__toasts.filter((t) => /ハイライト/.test(t)));
    check('H1 知らせ：取り込み1件ずつ・重複1件・取り込まなかった1件', toasts1.length === 1 && /アカウントに2件取り込みました（重複していた1件は省きました）/.test(toasts1[0]) && /見つからなかった1件は取り込まず/.test(toasts1[0]), toasts1.join(' / '));
    check('H1 アカウントは3本（重複は増えない・本文に無い語は入らない）', db.hls.length === 3 && db.hls.some((h) => h.book === 'LUK' && h.verse === 1 && h.token_start === 8 && h.color === 'yellow' && h.surface === 'πεπληροφορημένων') && db.hls.some((h) => h.book === 'LUK' && h.verse === 3 && h.token_start == null && h.color === 'blue'), JSON.stringify(db.hls.map((h) => [h.book, h.verse, h.token_start, h.color, h.surface])));
    const local1 = await page.evaluate((uid) => App.storage.getHighlights().map((h) => ({ k: `${h.book}${h.verse}:${h.tokenStart}`, imp: (h.importedFor || []).includes(uid), bad: !!h.importInvalid })), USER.id);
    check('H1 端末の線は控えとして残り、取り込み済みの印が付く', local1.length === 4 && local1.every((x) => x.imp) && local1.filter((x) => x.bad).length === 1, JSON.stringify(local1));
    const posts1 = db.log.filter((x) => x.method === 'POST' && x.path === '/rest/v1/highlights').length;
    check('H1 送ったのは「無い対象だけ作る」の1回（ignore-duplicates・on_conflict）', posts1 === 1 && db.log.some((x) => x.method === 'POST' && x.path === '/rest/v1/highlights' && /ignore-duplicates/.test(x.prefer) && /on_conflict=user_id%2Cbook%2Cchapter%2Cverse%2Ctoken_start%2Ctoken_end|on_conflict=user_id,book,chapter,verse,token_start,token_end/.test(x.search)), `posts=${posts1}`);

    /* 記録タブ */
    await openCollectedPc(page);
    await waitHl(page);
    await page.evaluate((sel) => { const d = document.querySelector(`${sel} .cmp-hl-d`); if (d) d.open = true; }, PANE);
    await page.waitForTimeout(800);
    let st = await hlState(page);
    check('H3 「この箇所のハイライト（2件）」（ルカ1:1–4 の2本）', st.hereH === 'この箇所のハイライト（2件）' && st.here.length === 2, st.hereH);
    check('H3 「ハイライト」の節と「すべてのハイライト（3件）」', st.allH === 'ハイライト' && st.sum === 'すべてのハイライト（3件）' && st.all.length === 3, `${st.allH} / ${st.sum}`);
    check('H3 色が保たれる（黄・青・緑）', ['yellow', 'blue', 'green'].every((c) => st.all.some((x) => x.color === c && x.dot.includes('is-' + c))), st.all.map((x) => x.color).join());
    check('H3 1語の線は語（πεπληροφορημένων）、節の線は「節全体」・本文の冒頭（口語訳）', st.here.some((x) => x.w === 'πεπληροφορημένων') && st.all.every((x) => x.snip.length > 3), JSON.stringify(st.here));
    const dest = await page.evaluate(() => document.body.innerText);
    check('H7 （#771）保存先は保存ボタンの横の1行だけ（3行の説明は出さない）', dest.includes('アカウントに保存（手元の訳はこの端末だけ）') && !/ログイン時に取り込みます|アカウントには上げません/.test(dest));
    await page.evaluate((sel) => document.querySelector(`${sel} .cmp-hl-here`).scrollIntoView({ block: 'start' }), PANE);
    await page.waitForTimeout(200);
    await shot(page, 'pc-record-highlights');

    /* 昇格 */
    const before = db.rows.length;
    await page.click(`${PANE} .cmp-hl-here .cmp-hl-i[data-color="yellow"] [data-hl="rec"]`); await saveSheet(page);
    await page.waitForFunction((sel) => /記録済み/.test((document.querySelector(`${sel} .cmp-hl-here .cmp-hl-i[data-color="yellow"] .cmp-hl-rec`) || {}).textContent || ''), PANE, { timeout: 10000 }).catch(() => {});
    const wc = db.rows.find((r) => r.kind === 'word_card');
    check('H4 1語の線 → 語カード（πληροφορέω・LUK 1:1・語義の番号は空）', db.rows.length === before + 1 && wc && wc.lemma === 'πληροφορέω' && wc.book === 'LUK' && wc.verse === 1 && wc.sense_no == null, JSON.stringify(wc));
    check('H4 線に昇格の印（promoted_item_id）', wc && db.hls.find((h) => h.token_start === 8).promoted_item_id === wc.id);
    await page.click(`${PANE} .cmp-hl-here .cmp-hl-i[data-color="blue"] [data-hl="rec"]`); await saveSheet(page);
    await page.waitForFunction((sel) => /記録済み/.test((document.querySelector(`${sel} .cmp-hl-here .cmp-hl-i[data-color="blue"] .cmp-hl-rec`) || {}).textContent || ''), PANE, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(500);
    const ps = db.rows.find((r) => r.kind === 'passage');
    check('H4 節の線 → 記録した節（kind＝passage・LUK 1:3・本文は送らない）', ps && ps.book === 'LUK' && ps.verse === 3 && ps.body == null && ps.lemma == null && ps.citation == null, JSON.stringify(ps));
    st = await hlState(page);
    check('H4 記録した線は「記録済み・メモを足す」・線は残る', st.here.every((x) => x.rec === '記録済み・メモを足す') && db.hls.length === 3, st.here.map((x) => x.rec).join());
    check('H4 記録の面に「記録した節」', st.passageSec);
    const nRows = db.rows.length;
    for (const c of ['yellow', 'blue']) { await page.click(`${PANE} .cmp-hl-here .cmp-hl-i[data-color="${c}"] [data-hl="rec"]`); await saveSheet(page); }
    await page.waitForTimeout(800);
    check('H4 もう一度押して、メモを書かずに保存しても記録は増えない', db.rows.length === nRows, `${nRows} → ${db.rows.length}`);
    await shot(page, 'pc-record-promoted');

    /* コピー（Markdown）：記録したものだけ */
    const tab = await openExport(page);   /* #935：コピーは「書き出す」→この箇所の一覧から */
    await tab.waitForSelector('#cmp-pex [data-pex="md"]:not([disabled])', { timeout: 20000 });
    await tab.click('#cmp-pex [data-pex="md"]');
    await tab.waitForFunction(() => window.__clip.length > 0, null, { timeout: 5000 }).catch(() => {});
    const md = await tab.evaluate(() => (window.__clip[0] || {})['text/plain'] || '');
    check('H5 コピーに語カード（πληροφορέω）と「記録した節」（3節）', /πληροφορέω/.test(md) && /### 3節\n[\s\S]*\n- 記録した節/.test(md), md.slice(0, 300));
    check('H5 記録していない線（マタイ5:3）はコピーに出ない', !/5:3/.test(md) && !/マタイ/.test(md));
    await closeExport(tab);
    const exp = await page.evaluate(async () => { const d = await Account.exportData(); return { v: d.version, keys: Object.keys(d), n: (d.highlights || []).length }; });
    check('H5 JSON の全データ：version 3・highlights を含む（3本）', exp.v === 3 && exp.keys.includes('highlights') && exp.n === 3, JSON.stringify(exp));

    /* 線の無い箇所 */
    await page.goto(base + placeUrl('ROM.1.1-7'));
    await settle(page);
    await openCollectedPc(page);
    await waitHl(page);
    st = await hlState(page);
    check('H6 線の無い箇所は「この箇所のハイライト」を出さない', !st.hereH && st.allH === 'ハイライト' && st.sum === 'すべてのハイライト（3件）', `${st.hereH} / ${st.sum}`);
    /* H2：取り込み直さない */
    const toasts2 = await page.evaluate(() => window.__toasts.filter((t) => /取り込/.test(t)));
    const posts2 = db.log.filter((x) => x.method === 'POST' && x.path === '/rest/v1/highlights').length;
    check('H2 もう一度開いても取り込まない（POST が増えない・知らせなし）', posts2 === posts1 && !toasts2.length, `posts=${posts2} toasts=${toasts2.join('/')}`);
    /* 一覧の行の箇所名で開く */
    await page.evaluate((sel) => { const d = document.querySelector(`${sel} .cmp-hl-d`); if (d) d.open = true; }, PANE);
    await page.click(`${PANE} .cmp-hl-all .cmp-hl-i[data-color="green"] [data-hl="go"]`);
    await page.waitForFunction(() => /\/prep\/MAT\/5\/3/.test(location.pathname), null, { timeout: 10000 }).catch(() => {});
    check('H6 一覧の箇所名でその箇所を開く（/prep/MAT/5/3）', /\/prep\/MAT\/5\/3/.test(await page.evaluate(() => location.pathname)), await page.evaluate(() => location.pathname));
    check('PC（FishGate）：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));

    /* 読書モード（ログイン中） */
    await page.goto(`${base}/?book=LUK&ch=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.HighlightSync && HighlightSync.status().mode === 'account' && HighlightSync.status().state === 'ready', null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const rs = await page.evaluate(() => ({ st: HighlightSync.status(), n: App.highlights.getHighlights().length, word: document.querySelectorAll('.hl-word-yellow').length, verse: document.querySelectorAll('.hl-verse-blue').length }));
    check('H8 読書モード（ログイン中）はアカウントの線（3本）を出す', rs.st.mode === 'account' && rs.st.state === 'ready' && rs.n === 3, JSON.stringify(rs));
    check('H8 本文に色が付く（1語＝黄・節＝青）', rs.word > 0 && rs.verse > 0, JSON.stringify(rs));
    await shot(page, 'pc-reader-account');
    const local2 = await page.evaluate(() => App.storage.getHighlights().length);
    await page.evaluate(() => App.highlights.addHighlight({ book: 'LUK', chapter: 1, verse: 2, color: 'red' }));
    await page.waitForTimeout(1200);
    const put = db.hls.find((h) => h.book === 'LUK' && h.verse === 2);
    check('H8 新しく引いた線はアカウントへ（LUK 1:2・赤）', put && put.color === 'red' && put.token_start == null, JSON.stringify(put));
    check('H8 端末の置き場所には書かない（控えの本数は変わらない）', (await page.evaluate(() => App.storage.getHighlights().length)) === local2);
    await page.evaluate(() => App.highlights.updateHighlightColor({ book: 'LUK', chapter: 1, verse: 2, tokenStart: null, tokenEnd: null }, 'green'));
    await page.waitForTimeout(800);
    check('H8 色の変更もアカウントへ（赤→緑・同じ行）', db.hls.filter((h) => h.book === 'LUK' && h.verse === 2).length === 1 && db.hls.find((h) => h.book === 'LUK' && h.verse === 2).color === 'green');
    await page.evaluate(() => App.highlights.removeHighlight({ book: 'LUK', chapter: 1, verse: 2, tokenStart: null, tokenEnd: null }));
    await page.waitForTimeout(800);
    check('H8 消すとアカウントから消える', !db.hls.some((h) => h.book === 'LUK' && h.verse === 2) && db.hls.length === 3, `n=${db.hls.length}`);
    await page.evaluate(() => showHighlights());
    await page.waitForTimeout(800);
    const list = await page.evaluate(() => ({ line: (document.querySelector('.hl-sync-line') || {}).textContent || '', rows: document.querySelectorAll('#bible-text-area .list-page .hl-list-row, #bible-text-area .list-page li, #bible-text-area .list-page [data-hl-row]').length }));
    check('H8 ログイン中の一覧にログインの案内は出ない', !/ログインすると/.test(list.line), list.line);
    await shot(page, 'pc-reader-list-account');
    /* ログアウト */
    await page.evaluate(() => Account.signOut('local'));
    await page.waitForTimeout(800);
    const out = await page.evaluate(() => ({ st: HighlightSync.status(), n: App.highlights.getHighlights().length, cache: localStorage.getItem(HighlightSync.CACHE_KEY) }));
    check('H9 ログアウトすると端末の線（控え4本）に戻る・アカウントの写しは消える', out.st.mode === 'device' && out.n === 4 && !out.cache, JSON.stringify(out));
    check('PC（読書モード）：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── 線の無い利用者（空の状態） ───── */
  {
    const db2 = { rows: [], hls: [] };
    const { ctx, page } = await newPage(browser, db2, { width: 1366, height: 900 });
    await page.goto(base + placeUrl('LUK.1.1-4'));
    await settle(page);
    await openCollectedPc(page);
    await waitHl(page);
    const st = await hlState(page);
    check('H10 （#771）ハイライトが0件なら、節も案内の文も出さない', !st.empty && !st.hereH && !st.allH && !(await page.$('.cmp-hl-all')), JSON.stringify(st));
    check('H10 取り込みの通信も知らせも無い（端末に線が無い）', !db2.log.some((x) => x.method === 'POST' && x.path === '/rest/v1/highlights') && !(await page.evaluate(() => window.__toasts.some((t) => /取り込/.test(t)))));
    await shot(page, 'pc-record-empty');
    check('空の状態：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── スマホ幅 ───── */
  {
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(base + placeUrl('LUK.1.1-4'));
    await settle(page);
    const nav = await page.$$eval('#cmp-mnav [data-pnav]', (xs) => xs.length).catch(() => -1);
    check('H11 スマホ幅：下部ナビは増えない（3項目。#775：ホーム／読む／書き出す）', nav === 3, `nav=${nav}`);
    await openCollected(page);
    await settle(page);
    await waitHl(page);
    const st = await hlState(page);
    check('H11 スマホ幅：記録の面に「この箇所のハイライト（2件）」と「ハイライト」', st.hereH === 'この箇所のハイライト（2件）' && st.allH === 'ハイライト', `${st.hereH} / ${st.allH}`);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    check('H11 スマホ幅：横にはみ出さない', sw);
    await page.evaluate((sel) => document.querySelector(`${sel} .cmp-hl-here`).scrollIntoView({ block: 'start' }), PANE);
    await page.waitForTimeout(300);
    await shot(page, 'mobile-record-highlights');
    await page.evaluate((sel) => { const d = document.querySelector(`${sel} .cmp-hl-d`); d.open = true; document.querySelector(`${sel} .cmp-hl-all`).scrollIntoView({ block: 'start' }); }, PANE);
    await page.waitForTimeout(600);
    await shot(page, 'mobile-record-all');
    check('スマホ幅：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
