#!/usr/bin/env node
/**
 * verify-prep-links.cjs — FishGate の並行箇所（本文の下の注釈）と相互参照（右の面の列）（キュー #685）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-collected-entry.cjs と同じ模擬の collected_items）。
 *
 * 受け入れ条件との対応：
 *   K1. マタイ27:61 を含む範囲（27:57–61）の本文の下の注釈「並行箇所（N件）」に、マルコ15:47 とルカ23:55。箇所名＋本文の冒頭。
 *       カードは口語訳だけ（#895：ギリシャ語と語の対応の印は出さない）。UBS の出典（CC BY-SA 4.0）
 *   K2. 「＋ 記録する」で記録へ入る（collected_items に kind＝parallel・citation＝MRK 15:47、本文は送らない）。保存した後は「記録済み・メモを足す」、
 *       記録の件数が増え、記録の面に「記録した箇所」として出る
 *   K3. 箇所名を押すとこの画面でその箇所を開き（/prep/mrk/15-47）、箇所バーの「← 戻る」で元の箇所（/prep/mat/27-57-61）へ戻れる
 *   K4. 右の面のタブは［記録｜語義｜用例｜関連箇所］。相互参照は選択中の節（既定は範囲の先頭 27:57）。並行箇所に出ている箇所は
 *       列で重ねて出さず印（「並行箇所に出ています」）だけ。OpenBible.info の出典（CC BY 4.0）
 *   K5. 節を変えると相互参照の列が追随する（27:60 → ISA 53:9 など）。つながりの無い節（27:59）は1行で「ありません」
 *   K6. 範囲を変えると並行箇所の注釈が追随する。並行箇所の無い範囲（ROM 1:1–6）は1行で「ありません」
 *   K7. 既定は10件＋「もっと見る（残りN件）」。押すと全部出る（MAT 5:3、51件）
 *   K8. 相互参照の列からも「＋ 記録する」（kind＝xref）
 *   K9. スマホ幅（390px）：下部ナビは増えない（5項目のまま。#713 で検索を足して5項目）。並行箇所と「相互参照」は本文の面の下の領域（#726）に出る
 *   K10（#726 で #714 を置き換え）. スマホ幅でヨハネ1:1：「相互参照」は見出し（件数・節）＋横に並ぶカード（折りたたまない）
 *   K11（#726）. カードの中身は従来どおり（既定10件＋「もっと見る」、「＋ 記録する」でトースト・下部ナビ「書き出す」の件数）
 *   K12（#726）. 別の節（1:3）を選ぶと、その節の相互参照に替わる。0件の節（1:2）は見出し＋「ありません」の1行
 *   K13（#714）. PC幅の旧約の箇所（#901：新約と同じ右の面の「関連」）（従来どおり）
 *   #888（スマホ幅、マタイ25:1–13）：R1 選んだ節に並行箇所が無くても、ほかの節の並行箇所が相互参照より前（#916：折りたたまず一覧で出す）／R2 「＋ 記録する」は右上で行を取らない／
 *       R3 押すとポップアップが出て、保存までは記録しない／R4 出典は末尾にまとめる／R5（#895 で置き換え）説明の行・ギリシャ語・語の対応の印が無く、並行箇所は左の線で区別／R6 本文は節の終わりまで、切るときは理由
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-links.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { openTab } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  let seq = 100;
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, body });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/collected_items') {
      const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c)));
      }
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 16, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      if (req.method() === 'DELETE') { const id = eq('id'); db.rows = db.rows.filter((r) => r.id !== id); return json(204, null); }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}
async function newPage(browser, db, vp) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1 });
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
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(600), () => false);
const shot = async (page, name, el) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); const p = path.join(SHOTS, name + '.png'); if (el) await (await page.$(el)).screenshot({ path: p }); else await page.screenshot({ path: p }); };
const INSP = '.cmp-pane[data-insp="1"]';
/* #771：新約の箇所の並行箇所は、右の欄の「関連箇所」タブに相互参照とまとめて出す。#896：切り替えの行で選んだ側だけが出る */
const openXref = async (page) => { await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="xref"]'); await page.waitForSelector('.cmp-relsw, .cmp-pane[data-unit="xref"] .cmp-empty', { timeout: 15000 }); };
/* #896：「並行箇所 n件｜相互参照 m件」の切り替え。state＝件数・押下・無効・出ている側 */
const side = async (page, s, root = INSP) => { await page.click(`${root} .cmp-relsw-b[data-side="${s}"]`); await page.waitForTimeout(200); };
const relState = (page, root = INSP) => page.evaluate((r) => {
  const body = document.querySelector(`${r} .cmp-pane[data-unit="xref"] .cmp-body`) || document.querySelector(`${r} .cmp-body`);
  const sw = body && body.querySelector('.cmp-relsw');
  if (!sw) return null;
  const vis = (q) => [...body.querySelectorAll(q)].filter((e) => e.getClientRects().length).length;
  return { text: [...sw.querySelectorAll('.cmp-relsw-b, .cmp-relsw-sep')].map((e) => e.textContent).join(''), on: [...sw.querySelectorAll('[aria-pressed="true"]')].map((e) => e.dataset.side).join(), off: [...sw.querySelectorAll('button:disabled')].map((e) => e.dataset.side).join(), name: sw.querySelector('[data-side="xr"]').getAttribute('aria-label'), label: sw.getAttribute('aria-label'), v: sw.querySelector('.cmp-relsw-v').getClientRects().length ? sw.querySelector('.cmp-relsw-v').textContent : '', pl: vis('.cmp-xr-pl .cmp-link-i, .cmp-xr-rest .cmp-link-i'), xr: vis('.cmp-xr-ref .cmp-link-i'), src: (body.querySelector('.cmp-link-srcs') || {}).textContent || '' };
}, root);
const plTexts = (page) => page.$$eval('.cmp-xr-pl .cmp-link-i', (ls) => ls.map((li) => ({ ref: li.querySelector('.cmp-link-l').lastChild.textContent.trim(), t: (li.querySelector('.cmp-link-t') || {}).textContent || '', gk: li.querySelectorAll('.cmp-link-gk, .cmp-pl-w, [lang="grc"], .cmp-gk-l').length + (/[\u0370-\u03ff\u1f00-\u1fff]/.test(li.textContent) ? 1 : 0), rec: (li.querySelector('[data-link="rec"]') || {}).textContent || '' })));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── PC ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + placeUrl('MAT.27.57-61'));
    await settle(page);
    await openXref(page);
    await page.waitForSelector('.cmp-xr-pl .cmp-link-t:not(:empty)', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const st0 = await relState(page);
    const items = await plTexts(page);
    const mk = items.find((x) => /^マルコ\S* 15:47$/.test(x.ref));
    const lk = items.find((x) => /^ルカ\S* 23:55$/.test(x.ref));
    check('K1 切り替え「並行箇所 n件｜相互参照 m件」。既定は並行箇所の一覧だけ（#896）', st0 && /^並行箇所 [1-9]\d*件｜相互参照 [1-9]\d*件$/.test(st0.text) && st0.on === 'par' && st0.pl > 0 && st0.xr === 0 && !st0.v && st0.label === '関連箇所の切り替え', JSON.stringify(st0));
    check('K1 マルコ15:47・ルカ23:55 が出る', !!mk && !!lk, items.map((x) => x.ref).join(' / '));
    check('K1 箇所名＋本文の冒頭（口語訳）', mk && mk.t.length > 5 && lk && lk.t.length > 5, mk && mk.t);
    check('K1 カードは口語訳だけ（ギリシャ語と語の対応の印が無い。#895）', items.length > 0 && items.every((x) => x.gk === 0), JSON.stringify(items.map((x) => x.gk)));
    const src = await page.$eval('.cmp-link-srcs', (e) => e.textContent).catch(() => '');
    check('K1 UBS の出典（CC BY-SA 4.0）', /UBS Parallel Passage Database/.test(src) && /CC BY-SA 4\.0/.test(src), src);
    await page.evaluate(() => document.querySelector('.cmp-xr-pl').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    await shot(page, 'pc-parallels');

    /* K2 記録 */
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('.cmp-xr-pl .cmp-link-i')].find((li) => /マルコ\S* 15:47/.test(li.textContent)); return b && !b.querySelector('[data-link="rec"]').disabled; }, null, { timeout: 10000 }).catch(() => {});
    const before = db.rows.length;
    await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-xr-pl .cmp-link-i')].find((x) => /マルコ\S* 15:47/.test(x.textContent)); li.querySelector('[data-link="rec"]').click(); }); await saveSheet(page);
    await page.waitForTimeout(800);
    const posted = db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    const pr = posted[posted.length - 1] || {};
    check('K2 記録の行（kind＝parallel・citation＝MRK 15:47・起点は範囲の節・本文なし）', db.rows.length === before + 1 && pr.kind === 'parallel' && pr.citation === 'MRK 15:47' && pr.book === 'MAT' && pr.chapter === 27 && pr.verse === 61 && !('body' in pr), JSON.stringify(pr));
    const after = await plTexts(page);
    check('K2 保存した後は「記録済み・メモを足す」', (after.find((x) => /^マルコ\S* 15:47$/.test(x.ref)) || {}).rec === '記録済み・メモを足す');
    const chip = await page.$eval('.cmp-side [data-side-act="rec"]', (b) => b.textContent).catch(() => '');   /* #901：件数は左の面 */
    check('K2 記録の件数が増える', /1/.test(chip), chip);
    await page.click('.cmp-side [data-side-act="rec"]');
    await page.waitForTimeout(500);
    const collTxt = await page.$eval(`${INSP} .cmp-body`, (b) => b.textContent).catch(() => '');
    check('K2 記録の面に「記録した箇所」', /記録した箇所/.test(collTxt) && /マルコ\S* 15:47/.test(collTxt));

    /* K4 タブ・相互参照の列 */
    const tabs = await page.$$eval(`${INSP} .cmp-itab`, (bs) => bs.map((b) => b.dataset.itab).join('|'));
    check('K4 右の面のタブ［比較｜関連｜辞書］（#901）', tabs === 'cmp|xref|dict', tabs);
    await page.click(`${INSP} .cmp-itab[data-itab="xref"]`);
    await page.waitForSelector(`${INSP} .cmp-relsw`, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(500);
    await side(page, 'xr');
    const st1 = await relState(page);
    check('#896 相互参照を選ぶと相互参照の一覧だけ（件数は両方見えたまま。節は「57節」）', st1.on === 'xr' && st1.pl === 0 && st1.xr > 0 && st1.text === st0.text && st1.v === '57節' && /^相互参照 \d+件（57節）$/.test(st1.name), JSON.stringify(st1));
    check('#896 出典（UBS・OpenBible.info）はどちらの側でも末尾に両方', [st0, st1].every((x) => /CC BY-SA 4\.0/.test(x.src) && /OpenBible\.info（CC BY 4\.0/.test(x.src)), st1.src);
    await side(page, 'par');
    const st2 = await relState(page);
    check('#896 並行箇所へ戻せる', st2.on === 'par' && st2.pl === st0.pl && st2.xr === 0, JSON.stringify(st2));
    await side(page, 'xr');
    const xr = await page.$eval(`${INSP} .cmp-body`, (b) => ({ lead: (b.querySelector('.cmp-relsw [data-side="xr"]') || { getAttribute: () => '' }).getAttribute('aria-label'), dup: [...b.querySelectorAll('.cmp-link-i.is-dup .cmp-link-l')].map((x) => x.textContent), plain: [...b.querySelectorAll('.cmp-xr-ref .cmp-link-i:not(.is-dup) .cmp-link-l')].map((x) => x.textContent), mark: [...b.querySelectorAll('.cmp-link-dup')].map((x) => x.textContent), src: (b.querySelector('.cmp-link-srcs') || {}).textContent || '' }));
    check('K4 選択中の節（範囲の先頭 27:57）の相互参照', /^相互参照 \d+件（57節）$/.test(xr.lead), xr.lead);
    check('K4 並行箇所と重なるものは印だけ（重ねて出さない）', xr.dup.length >= 2 && xr.mark.every((m) => m === '並行箇所') && !xr.plain.some((p) => xr.dup.includes(p)), `dup=${xr.dup.join(' / ')} plain=${xr.plain.join(' / ')}`);
    check('K4 OpenBible.info の出典（CC BY 4.0）', /OpenBible\.info/.test(xr.src) && /CC BY 4\.0/.test(xr.src), xr.src);
    await shot(page, 'pc-xref-dup');

    /* K5 節の追随 */
    await page.evaluate(() => window.__compare.selectVerse(60));
    await page.waitForTimeout(800);
    const x60 = await page.$eval(`${INSP} .cmp-body`, (b) => ({ lead: (b.querySelector('.cmp-relsw-v') || {}).textContent || '', refs: [...b.querySelectorAll('.cmp-xr-ref .cmp-link-l')].map((x) => x.textContent) }));
    check('K5 節を変えると追随（27:60 → イザヤ 53:9）', x60.lead === '60節' && x60.refs.some((r) => /^イザヤ\S* 53:9/.test(r)), `${x60.lead} ${x60.refs.slice(0, 3).join(' / ')}`);
    await shot(page, 'pc-xref-60');
    /* K8 相互参照の列から記録 */
    await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-pane[data-insp="1"] .cmp-link-i:not(.is-dup)')].find((x) => /イザヤ\S* 53:9/.test(x.textContent)); li.querySelector('[data-link="rec"]').click(); }); await saveSheet(page);
    await page.waitForTimeout(700);
    const pr2 = (db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').pop() || {}).body || {};
    check('K8 相互参照の列から記録（kind＝xref・citation＝ISA 53:9・起点 27:60）', pr2.kind === 'xref' && pr2.citation === 'ISA 53:9' && pr2.verse === 60, JSON.stringify(pr2));
    await page.evaluate(() => window.__compare.selectVerse(59));
    await page.waitForTimeout(600);
    const x59 = await page.$eval(`${INSP} .cmp-body`, (b) => b.textContent);
    const st59 = await relState(page);
    check('K5 つながりの無い節（27:59）は「相互参照 0件」が押せず、並行箇所の一覧を出す。「ありません」の文は出さない', /相互参照 0件/.test(st59.text) && st59.off === 'xr' && st59.on === 'par' && st59.pl > 0 && !/ありません/.test(x59), JSON.stringify(st59));

    /* K3 箇所を開いて戻る */
    /* #771：語を選び、「関連箇所」のタブを開いた状態から移る。押す前から、行の全体がボタンで右端に矢印がある */
    const vid = await page.evaluate(() => { const v = window.__compare.state.range[3].verseId; window.__compare.selectToken(v); return v; });
    await settle(page); await openXref(page); await side(page, 'par');
    check('K3 参照先は行の全体がボタンで、右端に矢印がある（下線のリンクではない。#771）', await page.$$eval(`${INSP} .cmp-xr-pl .cmp-link-go`, (bs) => bs.length >= 2 && bs.every((b) => b.tagName === 'BUTTON' && !!b.querySelector('svg') && getComputedStyle(b).textDecorationLine === 'none' && b.getBoundingClientRect().width > b.closest('li').getBoundingClientRect().width * 0.9)));
    await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-xr-pl .cmp-link-i')].find((x) => /マルコ\S* 15:47/.test(x.textContent)); li.querySelector('[data-link="go"]').click(); });
    await settle(page);
    const u1 = new URL(page.url()).pathname;
    const back = await page.$eval('#cmp-bar .cmp-linkback', (b) => b.textContent.trim()).catch(() => '');
    check('K3 押すとこの画面でその箇所を開く', u1 === '/prep/mrk/15-47', u1);
    const gkThere = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane .cmp-body *')].filter((w) => !w.children.length && /[\u0370-\u03ff\u1f00-\u1fff]/.test(w.textContent) && w.getClientRects().length).map((w) => w.className + ':' + w.textContent).slice(0, 5));
    check('#895 移った先ではギリシャ語の本文が見える', gkThere.length >= 3, gkThere.join(' '));
    check('K3 箇所バーに「← 戻る」（元の箇所の名前つき）', /← 戻る（マタイ.*27:57–61）/.test(back), back);
    await shot(page, 'pc-opened-mrk');
    await page.click('#cmp-bar .cmp-linkback');
    await settle(page);
    const u2 = new URL(page.url()).pathname;
    check('K3 元の箇所へ戻れる', u2 === '/prep/mat/27-57-61', u2);
    const rs = await page.evaluate(() => ({ sel: window.__compare.state.selVid, insp: window.__compare.config.insp.tab, unit: window.__compare.visibleUnits().join() }));
    check('K3 戻ると、選んでいた語と「関連箇所」のタブが元どおり（#771）', rs.sel === vid && rs.insp === 'xref' && rs.unit === 'read,xref', JSON.stringify(rs));
    check('K3 戻った後は「← 戻る」を消す', !(await page.$('#cmp-bar .cmp-linkback')));

    /* K6 範囲の追随・無い範囲 */
    await page.goto(base + placeUrl('ROM.1.1-6'));
    await settle(page);
    await openXref(page);
    const st6 = await relState(page);
    check('K6 並行箇所の無い範囲では「並行箇所 0件」が押せず、相互参照の一覧を出す', !(await page.$('.cmp-xr-pl')) && /^並行箇所 0件｜/.test(st6.text) && st6.off === 'par' && st6.on === 'xr' && st6.xr > 0, JSON.stringify(st6));
    await pickPlace(page, { from: await page.evaluate(() => window.__compare.state.ref.from), to: 8 });
    await settle(page);
    await page.waitForTimeout(500);
    const r2 = await relState(page);
    check('K6 範囲を変えると追随（ROM 1:1–8 → 1:7・1:8 の並行箇所。既定の並行箇所の側）', r2 && /^並行箇所 [1-9]\d*件｜/.test(r2.text) && r2.on === 'par' && r2.pl > 0, JSON.stringify(r2));

    /* K7 もっと見る */
    await page.goto(base + placeUrl('MAT.5.3-12'));
    await settle(page);
    if (!(await page.$(`${INSP} .cmp-xr`))) { await page.click(`${INSP} .cmp-itab[data-itab="xref"]`).catch(() => {}); }
    await page.waitForSelector(`${INSP} .cmp-relsw`, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
    if ((await relState(page)).on !== 'xr') await side(page, 'xr');
    const m1 = await page.$eval(`${INSP} .cmp-body`, (b) => ({ n: b.querySelectorAll('.cmp-xr-ref .cmp-link-i').length, more: (b.querySelector('.cmp-link-more') || {}).textContent || '', lead: (b.querySelector('.cmp-relsw [data-side="xr"]') || {}).textContent || '' }));
    check('K7 既定は10件＋「もっと見る（残りN件）」', m1.n === 10 && /^もっと見る（残り41件）$/.test(m1.more), `${m1.lead} n=${m1.n} ${m1.more}`);
    await page.click(`${INSP} .cmp-link-more`);
    await page.waitForTimeout(700);
    const m2 = await page.$eval(`${INSP} .cmp-body`, (b) => ({ n: b.querySelectorAll('.cmp-xr-ref .cmp-link-i').length, more: !!b.querySelector('.cmp-link-more') }));
    check('K7 押すと全部（51件）', m2.n === 51 && !m2.more, `n=${m2.n}`);
    check('#896 「もっと見る」の後も相互参照の側のまま', (await relState(page)).on === 'xr');
    await page.$eval(`${INSP} .cmp-body`, (b) => { b.scrollTop = b.scrollHeight; });
    check('#896 一覧の下の方でも切り替えの行が上に残る', await page.$eval(`${INSP} .cmp-body`, (b) => Math.abs(b.querySelector('.cmp-relsw').getBoundingClientRect().top - b.getBoundingClientRect().top) <= 1));
    check('PC：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── スマホ幅 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(base + placeUrl('MAT.27.57-61'));
    await settle(page);
    /* #775：スマホ幅の並行箇所・相互参照は、切り替えの帯の「関連」（#726 の「節の材料の置き場所」から移した） */
    await openTab(page, 'xref');
    await page.waitForSelector('#cmp-pn .cmp-relsw', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    const nav = await page.$$eval('[data-pnav]', (xs) => xs.length).catch(() => -1);
    const m = await page.evaluate(() => ({ pl: !!document.querySelector('#cmp-pn .cmp-xr-pl .cmp-link-i'), inBody: document.querySelectorAll('.cmp-body .cmp-pl-note, .cmp-body .cmp-xr-sec').length, xr: (document.querySelector('#cmp-pn .cmp-relsw [data-side="xr"]') || { getAttribute: () => '' }).getAttribute('aria-label'), tabs: [...document.querySelectorAll('.cmp-itab')].map((b) => b.dataset.itab).join('|') }));
    check('K9 スマホ幅：並行箇所は「関連」に出る（本文の中には続けない。#775）', m.pl && m.inBody === 0, JSON.stringify(m));
    check('K9 スマホ幅：同じタブに「相互参照」の切り替え（選択中の節）', /^相互参照 \d+件（57節）$/.test(m.xr), m.xr);
    check('K9 スマホ幅：下部ナビは増えない（3項目。#775：ホーム／読む／書き出す）', nav === 3, `nav=${nav}`);
    await shot(page, 'mobile-parallels');

    /* K10〜K12（#726 で #714 の畳んだ形を置き換え）：スマホ幅の相互参照は見出し＋カード（#775：「関連」のタブ）。選択中の節に追随する */
    await page.goto(base + placeUrl('JHN.1.1-5'));
    await settle(page);
    await openTab(page, 'xref');
    await page.waitForSelector('#cmp-pn .cmp-relsw', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    if ((await relState(page, '#cmp-pn')).on !== 'xr') await side(page, 'xr', '#cmp-pn');
    const xs = () => page.evaluate(() => {
      const sec = document.querySelector('#cmp-pn .cmp-xr-ref');
      const v = document.querySelector('#cmp-pn .cmp-pane[data-unit="xref"] .cmp-body').dataset.v;
      if (!sec) return { v, d: false, head: '', n: 0, more: false };
      return { v, d: !!sec.querySelector('details'), head: document.querySelector('#cmp-pn .cmp-relsw [data-side="xr"]').getAttribute('aria-label'), n: sec.querySelectorAll('.cmp-link-i').length, more: !!sec.querySelector('.cmp-link-more') };
    });
    const c1 = await xs();
    check('K10 ヨハネ1:1：切り替え「相互参照 36件」（折りたたまない）、既定10件のカード＋もっと見る', c1 && !c1.d && c1.head === '相互参照 36件（1節）' && c1.n === 10 && c1.more, JSON.stringify(c1));
    await shot(page, 'mobile-xref');
    await page.waitForFunction(() => { const b = document.querySelector('#cmp-pn .cmp-xr-ref [data-link="rec"]'); return b && !b.disabled; }, null, { timeout: 10000 }).catch(() => {});
    /* カードの「＋ 記録する」（トースト・下部ナビ「書き出す」の件数） */
    const navBefore = await page.$eval('[data-pnav="export"]', (b) => b.textContent).catch(() => '');
    const recRef = await page.evaluate(() => { const li = [...document.querySelectorAll('#cmp-pn .cmp-xr-ref .cmp-link-i:not(.is-dup)')].find((x) => x.querySelector('[data-link="rec"]:not([disabled])')); li.querySelector('[data-link="rec"]').click(); return li.querySelector('.cmp-link-go').dataset.ref; }); await saveSheet(page);
    await page.waitForTimeout(800);
    const posted = db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    const pr = posted[posted.length - 1] || {};
    const toast = await page.$eval('#cmp-toast', (e) => e.textContent).catch(() => '');
    const navAfter = await page.$eval('[data-pnav="export"]', (b) => b.textContent).catch(() => '');
    const recDone = await page.evaluate((r) => { const li = [...document.querySelectorAll('#cmp-pn .cmp-xr-ref .cmp-link-i')].find((x) => x.querySelector('.cmp-link-go').dataset.ref === r); return (li.querySelector('[data-link="rec"]') || {}).textContent || ''; }, recRef);
    check('K11 カードから記録（kind＝xref・起点 1:1）', pr.kind === 'xref' && pr.citation === recRef && pr.book === 'JHN' && pr.verse === 1, JSON.stringify(pr));
    check('K11 記録済みの表示・トースト・下部ナビ「書き出す」の件数', recDone === '記録済み・メモを足す' && /を記録しました/.test(toast) && navAfter !== navBefore && /1/.test(navAfter), `${recDone} / ${toast} / ${navBefore} → ${navAfter}`);
    await page.evaluate(() => document.querySelector('#cmp-pn .cmp-xr-ref .cmp-link-more').click());
    await page.waitForTimeout(700);
    const c3 = await xs();
    check('K11 「もっと見る」で36件', c3.n === 36 && !c3.more, JSON.stringify(c3));
    await page.evaluate(() => window.__compare.selectVerse(3));
    await page.waitForTimeout(900);
    const c4 = await xs();
    await shot(page, 'mobile-xref-v3');
    check('K12 別の節（1:3）へ移ると件数が替わる（相互参照の側のまま）', c4.v === '3' && c4.head === '相互参照 15件（3節）', JSON.stringify(c4));
    await page.evaluate(() => window.__compare.selectVerse(2));
    await page.waitForTimeout(900);
    const c5 = await xs();
    check('K12 0件の節（1:2）は一覧を出さない', c5.v === '2' && !c5.head && c5.n === 0, JSON.stringify(c5));
    await page.evaluate(() => window.__compare.selectVerse(1));
    await page.waitForTimeout(900);
    const c6 = await xs();
    check('K12 戻した節（1:1）', c6.v === '1' && c6.head === '相互参照 36件（1節）', JSON.stringify(c6));
    check('スマホ幅：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── #888：スマホ幅の「関連」の並びとカードの形（マタイ25:1–13。1節の並行箇所は無い） ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(base + placeUrl('MAT.25.1-13'));
    await settle(page);
    await page.evaluate(() => window.__compare.selectVerse(1));
    await openTab(page, 'xref');
    await page.waitForSelector('#cmp-pn .cmp-xr-ref .cmp-link-t:not(:empty)', { timeout: 15000, state: 'attached' }).catch(() => {});
    await page.waitForTimeout(800);
    const s25 = await relState(page, '#cmp-pn');
    check('#896 マタイ25:1–13：件数が両方見え、既定は並行箇所だけ', s25 && /^並行箇所 [1-9]\d*件｜相互参照 \d+件$/.test(s25.text) && s25.on === 'par' && s25.pl > 0 && s25.xr === 0, JSON.stringify(s25));
    const order = await page.evaluate(() => [...document.querySelector('#cmp-pn .cmp-pane[data-unit="xref"] .cmp-body').children].map((c) => ['cmp-xr-pl', 'cmp-xr-rest', 'cmp-xr-ref', 'cmp-link-srcs'].find((k) => c.classList.contains(k)) || c.className));
    const heads = await page.$$eval('#cmp-pn .cmp-xr-rest .cmp-xr-t', (a) => a.length);
    const flat = await page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-pane[data-unit="xref"] .cmp-body'), a = [...b.querySelectorAll('.cmp-xr-rest .cmp-link-i')]; return { fold: b.querySelectorAll('details, summary').length, n: a.length, seen: a.filter((e) => e.getClientRects().length).length, none: /節の関連箇所はありません/.test(b.textContent) }; });
    check('#916・#940 折りたたみも見出しも無く、ほかの節の並行箇所が最初からカードで出る（「n節の関連箇所はありません。」は出さない）', flat.fold === 0 && flat.n > 0 && flat.seen === flat.n && !flat.none && heads === 0, JSON.stringify({ ...flat, heads }));
    check('R1 1節に並行箇所が無くても、ほかの節の並行箇所が相互参照より前', order.join('|') === 'cmp-relsw|cmp-xr-rest|cmp-xr-ref|cmp-link-srcs', order.join('|'));
    const gap = await page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-pane[data-unit="xref"] .cmp-body'); return b.querySelector('.cmp-xr-rest .cmp-link-i').getBoundingClientRect().top - b.querySelector('.cmp-relsw').getBoundingClientRect().bottom; });
    check('#940 見出しが無い分、一覧は切り替えの行のすぐ下（16px 以内）', gap >= 0 && gap <= 16, String(gap));
    const src = await page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-pane[data-unit="xref"] .cmp-body'); return { end: (b.lastElementChild.textContent || ''), mid: b.querySelectorAll('.cmp-xr .cmp-link-src').length }; });
    check('R4 出典とライセンス（UBS・OpenBible.info）は末尾にまとめ、一覧の途中に置かない', /CC BY-SA 4\.0/.test(src.end) && /OpenBible\.info（CC BY 4\.0/.test(src.end) && src.mid === 0, JSON.stringify(src));
    const look = await page.evaluate(() => {
      const body = document.querySelector('#cmp-pn .cmp-pane[data-unit="xref"] .cmp-body');
      const cards = [...body.querySelectorAll('.cmp-link-i')];
      return {
        n: cards.length,
        legend: body.querySelectorAll('.cmp-link-legend').length,
        text: /口語訳＋ギリシャ語|口語訳のみ|語の対応/.test(body.textContent),
        gk: body.querySelectorAll('.cmp-link-gk, .cmp-pl-w').length + cards.filter((l) => /[\u0370-\u03ff\u1f00-\u1fff]/.test(l.textContent)).length,
        plMark: [...body.querySelectorAll('.cmp-xr-rest .cmp-link-i')].every((l) => l.classList.contains('app-card--mark')),
        xrMark: !!body.querySelector('.cmp-xr-ref .app-card--mark'),
      };
    });
    check('R5（#895）並行箇所・相互参照のカードにギリシャ語と語の対応の印が無い。説明の行も出さない（並行箇所は左の線で区別）', look.n > 10 && look.legend === 0 && !look.text && look.gk === 0 && look.plMark && !look.xrMark, JSON.stringify(look));
    await side(page, 'xr', '#cmp-pn');
    const s25x = await relState(page, '#cmp-pn');
    check('#896 マタイ25:1–13：相互参照を選ぶと相互参照の一覧だけ', s25x.on === 'xr' && s25x.pl === 0 && s25x.xr > 0 && s25x.text === s25.text, JSON.stringify(s25x));
    const cards = await page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-xr-ref .cmp-link-i:not(.is-dup)')].map((li) => {
      const c = li.getBoundingClientRect(), g = li.querySelector('.cmp-link-go').getBoundingClientRect(), r = li.querySelector('.cmp-link-rec').getBoundingClientRect(), l = li.querySelector('.cmp-link-l').getBoundingClientRect(), a = li.querySelector('.cmp-link-head > svg').getBoundingClientRect();
      return { extra: c.height - g.height, top: r.top - c.top, right: c.right - r.right, w: r.width, h: r.height, overlap: Math.max(l.right, a.right) > r.left && Math.min(l.top, a.top) < r.bottom };
    }));
    check('R2 「＋ 記録する」はカードの右上の小さな形で、ボタンの行を取らない（カードの高さ＝本体＋余白 12px 以内）', cards.length === 10 && cards.every((c) => c.extra <= 12 && c.top <= 6 && c.right <= 6 && c.w <= 120 && c.h >= 32 && c.h <= 40 && !c.overlap), JSON.stringify(cards.slice(0, 2)));
    const snips = await page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-xr .cmp-link-t')].map((t) => ({ ref: t.closest('button').dataset.ref, t: t.textContent, why: (t.querySelector('.cmp-link-cut') || {}).textContent || '' })));
    const cut = snips.filter((s) => s.t.includes('…'));
    const many = snips.filter((s) => /\d-\d/.test(s.ref));
    check('R6 本文は節の終わりまで出す。途中で切るとき・範囲の最初の節だけのときは理由を添える', snips.length >= 10 && cut.every((s) => /途中まで）$/.test(s.why)) && many.length > 0 && many.every((s) => /^（\d+節(のみ|の途中まで)）$/.test(s.why)) && snips.some((s) => !s.why && !s.t.includes('…')), JSON.stringify({ n: snips.length, cut: cut.length, many: many.slice(0, 2) }));
    await shot(page, 'mobile-888');
    if (SHOTS) { await side(page, 'par', '#cmp-pn'); await page.evaluate(() => document.querySelector('#cmp-pn .cmp-xr-rest').scrollIntoView({ block: 'start' })); await shot(page, 'mobile-895'); await side(page, 'xr', '#cmp-pn'); }
    await page.waitForFunction(() => { const b = document.querySelector('#cmp-pn .cmp-xr-ref [data-link="rec"]'); return b && !b.disabled; }, null, { timeout: 10000 }).catch(() => {});
    const posts = () => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').length;
    await page.click('#cmp-pn .cmp-xr-ref [data-link="rec"]');
    await page.waitForTimeout(500);
    const before = posts();
    await saveSheet(page);
    await page.waitForTimeout(700);
    const done = await page.evaluate(() => { const li = document.querySelector('#cmp-pn .cmp-xr-ref .cmp-link-i'); const r = li.querySelector('.cmp-link-rec').getBoundingClientRect(), l = li.querySelector('.cmp-link-l').getBoundingClientRect(); return { t: li.querySelector('.cmp-link-rec').textContent, overlap: l.right > r.left && l.top < r.bottom }; });
    check('R3 押すとポップアップが出て、保存するまでは記録しない。保存後の長いボタンも箇所名に重ならない', before === 0 && posts() === 1 && done.t === '記録済み・メモを足す' && !done.overlap, JSON.stringify({ before, after: posts(), done }));
    await page.goto(base + placeUrl('MAT.25.1-46'));
    await settle(page);
    await openTab(page, 'xref');
    await page.waitForSelector('#cmp-pn .cmp-xr-pl .cmp-link-t:not(:empty)', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);
    const ch = await relState(page, '#cmp-pn');
    check('#896 マタイ25章：「並行箇所 18件｜相互参照 n件」が両方見え、既定は並行箇所の一覧だけ', ch && /^並行箇所 18件｜相互参照 \d+件$/.test(ch.text) && ch.on === 'par' && ch.pl === 18 && ch.xr === 0, JSON.stringify(ch));
    await shot(page, 'mobile-896-par');
    await side(page, 'xr', '#cmp-pn');
    await shot(page, 'mobile-896-xr');
    const chx = await relState(page, '#cmp-pn');
    check('#896 マタイ25章：相互参照へ替わり、件数は両方見えたまま', chx.on === 'xr' && chx.pl === 0 && chx.xr > 0 && chx.text === ch.text, JSON.stringify(chx));
    check('#888：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── K13（#714）：PC幅の旧約の箇所（本文の面の中の節）は畳まない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + placeUrl('GEN.1.1-3'));
    await settle(page);
    await openXref(page);
    await page.waitForTimeout(400);
    const o = await relState(page);
    check('K13 PC幅・旧約（創世記1:1）：右の面の「関連」に相互参照が出て、本文の下には何も付かない（#901）', o && o.xr > 0 && !(await page.$('.cmp-xr-sec, .cmp-pl-note')), JSON.stringify(o));
    await page.goto(base + placeUrl('PSA.2.1-2'));
    await settle(page);
    await openXref(page);
    await page.waitForSelector('.cmp-xr-pl .cmp-link-t:not(:empty)', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);
    const ot = await page.evaluate(() => { const b = document.querySelector('.cmp-xr-pl'); if (!b) return null; const cs = [...b.querySelectorAll('.cmp-link-i')]; return { n: cs.length, nt: cs.filter((c) => /^ACT /.test(c.querySelector('.cmp-link-go').dataset.ref)).length, legend: b.querySelectorAll('.cmp-link-legend').length, gk: b.querySelectorAll('.cmp-link-gk, .cmp-pl-w').length + cs.filter((c) => /[\u0370-\u03ff\u1f00-\u1fff]/.test(c.textContent)).length }; });
    check('#895 PC幅・旧約の右の面の並行箇所（詩篇2:1–2→使徒4章）も口語訳だけで、説明の行が無い', ot && ot.n > 0 && ot.nt > 0 && ot.legend === 0 && ot.gk === 0, JSON.stringify(ot));
    if (SHOTS) await page.evaluate(() => document.querySelector('.cmp-pl-note').scrollIntoView({ block: 'start' }));
    await shot(page, 'pc-ot-parallels');
    check('PC幅・旧約：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
