#!/usr/bin/env node
/**
 * verify-prep-links.cjs — FishGate の並行箇所（本文の下の注釈）と相互参照（右の面の列）（キュー #685）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-collected-entry.cjs と同じ模擬の collected_items）。
 *
 * 受け入れ条件との対応：
 *   K1. マタイ27:61 を含む範囲（27:57–61）の本文の下の注釈「並行箇所（N件）」に、マルコ15:47 とルカ23:55。箇所名＋本文の冒頭。
 *       語の対応が使える箇所は語の濃淡（完全／部分）。UBS の出典（CC BY-SA 4.0）
 *   K2. 「＋ 記録する」で記録へ入る（collected_items に kind＝parallel・citation＝MRK 15:47、本文は送らない）。押した後は「記録しました」、
 *       記録の件数が増え、記録の面に「記録した箇所」として出る
 *   K3. 箇所名を押すとこの画面でその箇所を開き（/prep/mrk/15-47）、箇所バーの「← 戻る」で元の箇所（/prep/mat/27-57-61）へ戻れる
 *   K4. 右の面のタブは［記録｜語義｜分布｜相互参照］。相互参照は選択中の節（既定は範囲の先頭 27:57）。並行箇所に出ている箇所は
 *       列で重ねて出さず印（「並行箇所に出ています」）だけ。OpenBible.info の出典（CC BY 4.0）
 *   K5. 節を変えると相互参照の列が追随する（27:60 → ISA 53:9 など）。つながりの無い節（27:59）は1行で「ありません」
 *   K6. 範囲を変えると並行箇所の注釈が追随する。並行箇所の無い範囲（ROM 1:1–6）は1行で「ありません」
 *   K7. 既定は10件＋「もっと見る（残りN件）」。押すと全部出る（MAT 5:3、51件）
 *   K8. 相互参照の列からも「＋ 記録する」（kind＝xref）
 *   K9. スマホ幅（390px）：下部ナビは増えない（5項目のまま。#713 で検索を足して5項目）。本文の面の中に並行箇所の注釈と「相互参照」の節が出る
 *   K10（#714）. スマホ幅でヨハネ1:1：「相互参照」の節は見出し＋件数（36件）の1行で畳まれている
 *   K11（#714）. 見出しを押すと開く（中身は従来どおり：既定10件＋「もっと見る」、「＋ 記録する」でトースト・下部ナビ「記録」の件数）。
 *        「もっと見る」で中身を作り直しても開いたまま。もう一度押すと畳む
 *   K12（#714）. 別の節（1:3）を選ぶと、その節の相互参照が畳まれた形で出る。0件の節（1:2）は従来どおり見出し＋「ありません」の1行
 *   K13（#714）. PC幅の旧約の箇所（本文の面の中の節）は畳まない（従来どおり）
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-links.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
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
const plTexts = (page) => page.$$eval('.cmp-pl-note .cmp-link-i', (ls) => ls.map((li) => ({ ref: li.querySelector('.cmp-link-go').textContent.trim(), t: (li.querySelector('.cmp-link-t') || {}).textContent || '', gk: !!li.querySelector('.cmp-link-gk .cmp-pl-w.is-full'), rec: (li.querySelector('[data-link="rec"]') || {}).textContent || '' })));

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
    await page.waitForSelector('.cmp-pl-note .cmp-link-t:not(:empty)', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const sum = await page.$eval('.cmp-pl-note summary', (s) => s.textContent).catch(() => '');
    const items = await plTexts(page);
    const mk = items.find((x) => /^マルコ\S* 15:47$/.test(x.ref));
    const lk = items.find((x) => /^ルカ\S* 23:55$/.test(x.ref));
    check('K1 注釈「並行箇所（N件）」', /^並行箇所（\d+件）$/.test(sum), sum);
    check('K1 マルコ15:47・ルカ23:55 が出る', !!mk && !!lk, items.map((x) => x.ref).join(' / '));
    check('K1 箇所名＋本文の冒頭（口語訳）', mk && mk.t.length > 5 && lk && lk.t.length > 5, mk && mk.t);
    check('K1 語の対応の濃淡（完全対応の語がある）', mk && mk.gk);
    const src = await page.$eval('.cmp-pl-note .cmp-link-src', (e) => e.textContent).catch(() => '');
    check('K1 UBS の出典（CC BY-SA 4.0）', /UBS Parallel Passage Database/.test(src) && /CC BY-SA 4\.0/.test(src), src);
    await page.evaluate(() => document.querySelector('.cmp-pl-note').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(200);
    await shot(page, 'pc-parallels');

    /* K2 記録 */
    await page.waitForFunction(() => { const b = [...document.querySelectorAll('.cmp-pl-note .cmp-link-i')].find((li) => /マルコ\S* 15:47/.test(li.textContent)); return b && !b.querySelector('[data-link="rec"]').disabled; }, null, { timeout: 10000 }).catch(() => {});
    const before = db.rows.length;
    await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-pl-note .cmp-link-i')].find((x) => /マルコ\S* 15:47/.test(x.textContent)); li.querySelector('[data-link="rec"]').click(); });
    await page.waitForTimeout(800);
    const posted = db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    const pr = posted[posted.length - 1] || {};
    check('K2 記録の行（kind＝parallel・citation＝MRK 15:47・起点は範囲の節・本文なし）', db.rows.length === before + 1 && pr.kind === 'parallel' && pr.citation === 'MRK 15:47' && pr.book === 'MAT' && pr.chapter === 27 && pr.verse === 61 && !('body' in pr), JSON.stringify(pr));
    const after = await plTexts(page);
    check('K2 押した後は「記録しました」', (after.find((x) => /^マルコ\S* 15:47$/.test(x.ref)) || {}).rec === '記録しました');
    const chip = await page.$eval('#cmp-bar .cmp-coll-chip', (b) => b.textContent).catch(() => '');
    check('K2 記録の件数が増える', /1/.test(chip), chip);
    await page.click(`${INSP} .cmp-itab[data-itab="collected"]`);
    await page.waitForTimeout(500);
    const collTxt = await page.$eval(`${INSP} .cmp-body`, (b) => b.textContent).catch(() => '');
    check('K2 記録の面に「記録した箇所」', /記録した箇所/.test(collTxt) && /マルコ\S* 15:47/.test(collTxt));

    /* K4 タブ・相互参照の列 */
    const tabs = await page.$$eval(`${INSP} .cmp-itab`, (bs) => bs.map((b) => b.dataset.itab).join('|'));
    check('K4 右の面のタブ［記録｜語義｜分布｜相互参照］', tabs === 'collected|dict|dist|xref', tabs);
    await page.click(`${INSP} .cmp-itab[data-itab="xref"]`);
    await page.waitForSelector(`${INSP} .cmp-xr`, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(500);
    const xr = await page.$eval(`${INSP} .cmp-body`, (b) => ({ lead: (b.querySelector('.cmp-link-lead') || {}).textContent || '', dup: [...b.querySelectorAll('.cmp-link-i.is-dup .cmp-link-go')].map((x) => x.textContent), plain: [...b.querySelectorAll('.cmp-link-i:not(.is-dup) .cmp-link-go')].map((x) => x.textContent), mark: [...b.querySelectorAll('.cmp-link-dup')].map((x) => x.textContent), src: (b.querySelector('.cmp-link-src') || {}).textContent || '' }));
    check('K4 選択中の節（範囲の先頭 27:57）の相互参照', /^27:57 の相互参照（\d+件）$/.test(xr.lead), xr.lead);
    check('K4 並行箇所と重なるものは印だけ（重ねて出さない）', xr.dup.length >= 2 && xr.mark.every((m) => m === '並行箇所に出ています') && !xr.plain.some((p) => xr.dup.includes(p)), `dup=${xr.dup.join(' / ')} plain=${xr.plain.join(' / ')}`);
    check('K4 OpenBible.info の出典（CC BY 4.0）', /OpenBible\.info/.test(xr.src) && /CC BY 4\.0/.test(xr.src), xr.src);
    await shot(page, 'pc-xref-dup');

    /* K5 節の追随 */
    await page.evaluate(() => window.__compare.selectVerse(60));
    await page.waitForTimeout(800);
    const x60 = await page.$eval(`${INSP} .cmp-body`, (b) => ({ lead: (b.querySelector('.cmp-link-lead') || {}).textContent || '', refs: [...b.querySelectorAll('.cmp-link-go')].map((x) => x.textContent) }));
    check('K5 節を変えると追随（27:60 → イザヤ 53:9）', /^27:60 の相互参照/.test(x60.lead) && x60.refs.some((r) => /^イザヤ\S* 53:9/.test(r)), `${x60.lead} ${x60.refs.slice(0, 3).join(' / ')}`);
    await shot(page, 'pc-xref-60');
    /* K8 相互参照の列から記録 */
    await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-pane[data-insp="1"] .cmp-link-i:not(.is-dup)')].find((x) => /イザヤ\S* 53:9/.test(x.textContent)); li.querySelector('[data-link="rec"]').click(); });
    await page.waitForTimeout(700);
    const pr2 = (db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').pop() || {}).body || {};
    check('K8 相互参照の列から記録（kind＝xref・citation＝ISA 53:9・起点 27:60）', pr2.kind === 'xref' && pr2.citation === 'ISA 53:9' && pr2.verse === 60, JSON.stringify(pr2));
    await page.evaluate(() => window.__compare.selectVerse(59));
    await page.waitForTimeout(600);
    const x59 = await page.$eval(`${INSP} .cmp-body`, (b) => b.textContent);
    check('K5 つながりの無い節は1行で（27:59）', /27:59 には相互参照がありません/.test(x59));

    /* K3 箇所を開いて戻る */
    await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-pl-note .cmp-link-i')].find((x) => /マルコ\S* 15:47/.test(x.textContent)); li.querySelector('[data-link="go"]').click(); });
    await settle(page);
    const u1 = new URL(page.url()).pathname;
    const back = await page.$eval('#cmp-bar .cmp-linkback', (b) => b.getAttribute('aria-label')).catch(() => '');
    check('K3 押すとこの画面でその箇所を開く', u1 === '/prep/mrk/15-47', u1);
    check('K3 箇所バーに「← 戻る」（元の箇所の名前つき）', /マタイ.*27:57–61へ戻る/.test(back), back);
    await shot(page, 'pc-opened-mrk');
    await page.click('#cmp-bar .cmp-linkback');
    await settle(page);
    const u2 = new URL(page.url()).pathname;
    check('K3 元の箇所へ戻れる', u2 === '/prep/mat/27-57-61', u2);
    check('K3 戻った後は「← 戻る」を消す', !(await page.$('#cmp-bar .cmp-linkback')));

    /* K6 範囲の追随・無い範囲 */
    await page.goto(base + placeUrl('ROM.1.1-6'));
    await settle(page);
    await page.waitForSelector('.cmp-pl-note', { timeout: 10000 }).catch(() => {});
    const r1 = await page.$eval('.cmp-pl-note', (b) => b.textContent).catch(() => '');
    check('K6 並行箇所の無い範囲は1行で', r1 === 'この範囲には並行箇所がありません', r1);
    await page.selectOption('#cmp-vt', '8');
    await settle(page);
    await page.waitForTimeout(500);
    const r2 = await page.$eval('.cmp-pl-note summary', (b) => b.textContent).catch(() => '');
    check('K6 範囲を変えると追随（ROM 1:1–8 → 1:7・1:8 の並行箇所）', /^並行箇所（\d+件）$/.test(r2), r2);

    /* K7 もっと見る */
    await page.goto(base + placeUrl('MAT.5.3-12'));
    await settle(page);
    if (!(await page.$(`${INSP} .cmp-xr`))) { await page.click(`${INSP} .cmp-itab[data-itab="xref"]`).catch(() => {}); }
    await page.waitForSelector(`${INSP} .cmp-xr`, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
    const m1 = await page.$eval(`${INSP} .cmp-body`, (b) => ({ n: b.querySelectorAll('.cmp-link-i').length, more: (b.querySelector('.cmp-link-more') || {}).textContent || '', lead: (b.querySelector('.cmp-link-lead') || {}).textContent || '' }));
    check('K7 既定は10件＋「もっと見る（残りN件）」', m1.n === 10 && /^もっと見る（残り41件）$/.test(m1.more), `${m1.lead} n=${m1.n} ${m1.more}`);
    await page.click(`${INSP} .cmp-link-more`);
    await page.waitForTimeout(700);
    const m2 = await page.$eval(`${INSP} .cmp-body`, (b) => ({ n: b.querySelectorAll('.cmp-link-i').length, more: !!b.querySelector('.cmp-link-more') }));
    check('K7 押すと全部（51件）', m2.n === 51 && !m2.more, `n=${m2.n}`);
    check('PC：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── スマホ幅 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(base + placeUrl('MAT.27.57-61'));
    await settle(page);
    await page.waitForSelector('.cmp-xr-sec', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    const nav = await page.$$eval('[data-pnav]', (xs) => xs.length).catch(() => -1);
    const m = await page.evaluate(() => ({ pl: !!document.querySelector('.cmp-pl-note .cmp-link-i'), xr: (document.querySelector('.cmp-xr-sec .cmp-link-lead') || {}).textContent || '', tabs: [...document.querySelectorAll('.cmp-itab')].map((b) => b.dataset.itab).join('|') }));
    check('K9 スマホ幅：本文の面に並行箇所の注釈', m.pl);
    check('K9 スマホ幅：本文の面の中に「相互参照」の節（選択中の節）', /^27:57 の相互参照/.test(m.xr), m.xr);
    check('K9 スマホ幅：下部ナビは増えない（4項目。#719 でホーム／読む／記録／検索に）', nav === 4, `nav=${nav}`);
    await page.evaluate(() => document.querySelector('.cmp-pl-note').scrollIntoView());
    await shot(page, 'mobile-parallels');
    await page.evaluate(() => document.querySelector('.cmp-xr-sec').scrollIntoView());
    await shot(page, 'mobile-xref');

    /* K10〜K12（#714）：スマホ幅の相互参照は畳んだ形が既定 */
    await page.goto(base + placeUrl('JHN.1.1-5'));
    await settle(page);
    await page.waitForSelector('.cmp-xr-sec .cmp-xr-d', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const xs = () => page.evaluate(() => {
      const sec = document.querySelector('.cmp-xr-sec');
      if (!sec) return null;
      const d = sec.querySelector('details.cmp-xr-d');
      const vis = [...sec.querySelectorAll('.cmp-link-i')].filter((li) => li.checkVisibility()).length;
      return { v: sec.dataset.v, d: !!d, open: !!(d && d.open), sum: d ? d.querySelector('summary').textContent : '', h3: (sec.querySelector('h3.cmp-xr-h') || {}).textContent || '', lead: (sec.querySelector('.cmp-link-lead') || {}).textContent || '', none: (sec.querySelector('.cmp-na28-none') || {}).textContent || '', vis, more: !!(sec.querySelector('.cmp-link-more') && sec.querySelector('.cmp-link-more').checkVisibility()), h: Math.round(sec.getBoundingClientRect().height) };
    });
    const c1 = await xs();
    check('K10 ヨハネ1:1：見出し＋件数（36件）の1行で畳まれている', c1 && c1.d && !c1.open && c1.sum === '相互参照（36件）' && c1.vis === 0, JSON.stringify(c1));
    await page.evaluate(() => document.querySelector('.cmp-xr-sec').scrollIntoView({ block: 'center' }));
    await shot(page, 'mobile-xref-closed');
    await page.click('.cmp-xr-sec summary');
    await page.waitForTimeout(300);
    await page.waitForFunction(() => { const b = document.querySelector('.cmp-xr-sec [data-link="rec"]'); return b && !b.disabled; }, null, { timeout: 10000 }).catch(() => {});
    const c2 = await xs();
    check('K11 見出しを押すと開く（1:1 の相互参照（36件）・既定10件＋もっと見る）', c2.open && c2.lead === '1:1 の相互参照（36件）' && c2.vis === 10 && c2.more, JSON.stringify(c2));
    await page.evaluate(() => document.querySelector('.cmp-xr-sec summary').scrollIntoView({ block: 'start' }));
    await shot(page, 'mobile-xref-open');
    /* 開いた中の「＋ 記録する」（トースト・下部ナビ「記録」の件数） */
    const navBefore = await page.$eval('[data-pnav="collected"]', (b) => b.textContent).catch(() => '');
    const recRef = await page.evaluate(() => { const li = [...document.querySelectorAll('.cmp-xr-sec .cmp-link-i:not(.is-dup)')].find((x) => x.querySelector('[data-link="rec"]:not([disabled])')); li.querySelector('[data-link="rec"]').click(); return li.querySelector('.cmp-link-go').dataset.ref; });
    await page.waitForTimeout(800);
    const posted = db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    const pr = posted[posted.length - 1] || {};
    const toast = await page.$eval('#cmp-toast', (e) => e.textContent).catch(() => '');
    const navAfter = await page.$eval('[data-pnav="collected"]', (b) => b.textContent).catch(() => '');
    const recDone = await page.evaluate((r) => { const li = [...document.querySelectorAll('.cmp-xr-sec .cmp-link-i')].find((x) => x.querySelector('.cmp-link-go').dataset.ref === r); return (li.querySelector('[data-link="rec"]') || {}).textContent || ''; }, recRef);
    check('K11 開いた中から記録（kind＝xref・起点 1:1）', pr.kind === 'xref' && pr.citation === recRef && pr.book === 'JHN' && pr.verse === 1, JSON.stringify(pr));
    check('K11 記録済みの表示・トースト・下部ナビ「記録」の件数', recDone === '記録しました' && /を記録しました/.test(toast) && navAfter !== navBefore && /1/.test(navAfter), `${recDone} / ${toast} / ${navBefore} → ${navAfter}`);
    check('K11 記録した後も開いたまま', (await xs()).open);
    await page.click('.cmp-xr-sec .cmp-link-more');
    await page.waitForTimeout(700);
    const c3 = await xs();
    check('K11 「もっと見る」で36件・開いたまま', c3.open && c3.vis === 36 && !c3.more, JSON.stringify(c3));
    await page.click('.cmp-xr-sec summary');
    await page.waitForTimeout(200);
    check('K11 もう一度押すと畳む', !(await xs()).open);
    await page.click('.cmp-xr-sec summary');   /* 開いてから節を替える */
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__compare.selectVerse(3));
    await page.waitForTimeout(900);
    const c4 = await xs();
    await page.evaluate(() => document.querySelector('.cmp-xr-sec').scrollIntoView({ block: 'center' }));
    await shot(page, 'mobile-xref-v3');
    check('K12 別の節（1:3）は畳まれた形で出る', c4.v === '3' && c4.d && !c4.open && c4.sum === '相互参照（15件）' && c4.vis === 0, JSON.stringify(c4));
    await page.evaluate(() => window.__compare.selectVerse(2));
    await page.waitForTimeout(900);
    const c5 = await xs();
    check('K12 0件の節（1:2）は従来どおり見出し＋「ありません」', c5.v === '2' && !c5.d && c5.h3 === '相互参照' && /1:2 には相互参照がありません/.test(c5.none), JSON.stringify(c5));
    await page.evaluate(() => window.__compare.selectVerse(1));
    await page.waitForTimeout(900);
    const c6 = await xs();
    check('K12 戻した節（1:1）も畳まれた形から', c6.v === '1' && c6.d && !c6.open && c6.sum === '相互参照（36件）', JSON.stringify(c6));
    check('スマホ幅：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── K13（#714）：PC幅の旧約の箇所（本文の面の中の節）は畳まない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + placeUrl('GEN.1.1-3'));
    await settle(page);
    await page.waitForSelector('.cmp-xr-sec', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const o = await page.evaluate(() => { const sec = document.querySelector('.cmp-xr-sec'); return sec ? { d: !!sec.querySelector('details'), h3: (sec.querySelector('h3.cmp-xr-h') || {}).textContent || '', lead: (sec.querySelector('.cmp-link-lead') || {}).textContent || '' } : null; });
    check('K13 PC幅・旧約（創世記1:1）：見出し＋中身をそのまま（畳まない）', o && !o.d && o.h3 === '相互参照' && /^1:1 の相互参照（\d+件）$/.test(o.lead), JSON.stringify(o));
    check('PC幅・旧約：ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
