#!/usr/bin/env node
/**
 * verify-prep-memo-target.cjs — FishGate「加える」のメモの対象範囲を、選択中の節に追随させる（キュー #662）のブラウザ検証
 *
 * 模擬の Supabase（アカウント保存）を使い、実プロジェクトには接続しない。
 *   A. 節を選んでいないとき：対象は「この箇所全体」と読める。保存すると全範囲（1–7節）のメモ
 *   B. 節（3節）を選ぶと対象が「3節」になり、見出しに「選択中の節：3節」。保存結果も3節のメモ（verse=3・verse_end なし）
 *   C. 書き始めた後に別の節（5節）を選んでも、対象は3節のまま（無言で変わらない）。「5節に変える」の明示操作で初めて変わる
 *   D. 手で範囲を広げる（1–7節）と、保存前に「1–7節にメモ」と読め、その範囲で保存される
 *   E. 既存メモの書き直しは元の範囲のまま（節選択に引きずられない。update は body だけ）
 *   F. ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-memo-target.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const REF = 'ROM.1.1-7';
const SHOTS = process.env.SHOTS || '';
const MINE_OLD = '端末の訳文OLD661';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 既存の集めたもの：3節だけのメモ（1–3節）。書き直しで範囲が変わらないことの確認用 */
const SEED = () => [
  { id: 's2', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, verse_end: 3, lemma: null, strong: null, sense_no: null, citation: null, body: '既存のメモ662', created_at: '2026-12-01T00:00:01.000Z', updated_at: '2026-12-01T00:00:01.000Z' },
];

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  let seq = 100;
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
        const now = new Date(Date.UTC(2026, 11, 11, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      if (req.method() === 'PATCH') {
        const id = eq('id');
        const row = db.rows.find((r) => r.id === id);
        if (!row) return json(404, { message: 'no row' });
        Object.assign(row, body);
        return json(200, single ? row : [row]);
      }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s, mine }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    const now = String(Date.now());
    localStorage.setItem('acct_last_used_v1', now);
    localStorage.setItem('acct_last_touch_v1', now);
    localStorage.setItem('compare_texts_v2', mine);
  }, { key: STORAGE_KEY, s: sessionJson(), mine: JSON.stringify({ 'ROM.1': { entries: [{ label: '貼った訳', verses: { 1: MINE_OLD } }], set: ['貼った訳'] } }) });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(350), () => false);
const collWrites = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method !== 'GET');
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const INSP = '.cmp-pane[data-insp="1"]';
const tabsOf = (page) => page.$$eval(`${INSP} .cmp-itab`, (bs) => bs.map((b) => b.dataset.itab + (b.classList.contains('on') ? '*' : '')).join('|')).catch(() => '');
const state = (page) => page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), insp: Object.assign({}, window.__compare.config.insp), layout: window.__compare.config.layout, chip: (document.querySelector('.cmp-itab[data-itab="collected"]') || { getAttribute: () => null }).getAttribute('aria-selected') }));
const tokOf = (page, verse) => page.evaluate((v) => { const t = window.__compare.state.range.find((x) => Number(x.verse) === v); return t ? { vid: t.verseId, tid: String(Number(t.tokenId)) } : null; }, verse);


(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const db = { rows: SEED() };
  const { ctx, page } = await newPage(browser, db, { width: 1400, height: 900 });
  await page.goto(`${base}${placeUrl(REF)}`);
  await settle(page);
  await openRecord(page); await settle(page);
  const lane = `${INSP} .cmp-body`;
  const memo = `${lane} .cmp-coll-form`;
  /* #771：対象は入力欄の見出し1つ。変えられる操作はボタンの名前で読む */
  const tgt = () => page.$eval(`${memo} .cmp-coll-tgt-main`, (e) => e.textContent.trim());
  const acts = () => page.$$eval(`${memo} .cmp-coll-tgt button`, (bs) => bs.map((b) => b.textContent.trim()).join('|'));
  const picked = () => page.$$eval('.cmp-pane[data-idx="0"] .cmp-vh[aria-pressed="true"]', (bs) => bs.map((b) => b.dataset.v).join());
  const marks = () => page.$$eval('.cmp-pane[data-idx="0"] .cmp-vsel', (x) => x.length);
  const posts = () => collWrites(db).filter((r) => r.method === 'POST').map((r) => r.body);

  /* A：節を選んでいない */
  const a = await tgt();
  check('A 節を選んでいないとき、見出しは「この箇所全体にメモ」（説明の文・「全体に戻す」は無い）', a === 'この箇所全体にメモ' && (await acts()) === '', a);
  check('A 初期表示：本文のどの節にも選択の見た目が付かない（対象＝全体と一致。#771）', (await picked()) === '' && (await marks()) === 0, await picked());
  check('A 対象の表示は1か所だけ・メモの欄が先頭（#935 の中心命題のすぐ下）・保存先は保存ボタンの横の1行だけ（#771）', await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-insp="1"] .cmp-body'); const d = [...b.querySelectorAll('.cmp-coll-dest')]; const s = b.querySelector('[data-coll="save"]').getBoundingClientRect(); const r = d[0].getBoundingClientRect(); return b.firstElementChild.matches('[data-prop-box]') && b.children[1].classList.contains('cmp-coll-form') && !/選択中の節|対象：/.test(b.textContent) && d.length === 1 && d[0].textContent === 'アカウントに保存（手元の訳はこの端末だけ）' && r.top < s.bottom && r.bottom > s.top && r.left >= s.right; }));
  await shot(page, 'a-no-selection');

  /* B：3節を選ぶ */
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="3"]'); await settle(page);
  const b = await tgt();
  check('B 3節を選ぶと対象が「3節」になる', b === '3節にメモ' && (await acts()) === '全体に戻す', b + ' ' + await acts());
  check('B 選択中の節は本文の節番号に出る', (await picked()) === '3', await picked());
  await shot(page, 'b-verse3-selected');
  await page.fill(`${memo} .cmp-coll-in`, '3節のメモ662');
  await page.click(`${memo} [data-coll="save"]`);
  await page.waitForFunction(() => /メモを保存しました/.test(document.querySelector('.cmp-pane[data-insp="1"] .cmp-body').textContent), null, { timeout: 5000 }).catch(() => {});
  const p1 = posts();
  check('B 保存結果も3節のメモ（verse=3・verse_end なし）', p1.length === 1 && p1[0].verse === 3 && !p1[0].verse_end && p1[0].body === '3節のメモ662', JSON.stringify(p1));
  check('B 保存の知らせに対象が入る（3節にメモを保存しました）', /3節にメモを保存しました/.test(await page.textContent(lane)));

  /* C：書き始めた後に別の節を選ぶ */
  await page.fill(`${memo} .cmp-coll-in`, '書きかけ662');
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="5"]'); await settle(page);
  const c = await tgt();
  check('C 書きかけの途中で5節を選んでも、対象は3節のまま（無言で変わらない）', c === '3節にメモ' && (await acts()) === '5節に変える|全体に戻す', c + ' ' + await acts());
  check('C 書きかけの文も残る', (await page.inputValue(`${memo} .cmp-coll-in`)) === '書きかけ662');
  check('C 本文の選択の印は5節に移る', (await picked()) === '5');
  await shot(page, 'c-locked-after-select');
  await page.click(`${memo} [data-coll="retarget"]`);
  const c2 = await tgt();
  check('C 「5節に変える」の明示操作で初めて対象が5節になる', c2 === '5節にメモ' && (await acts()) === '全体に戻す', c2);
  await page.click(`${memo} [data-coll="save"]`);
  await page.waitForFunction(() => /5節にメモを保存しました/.test(document.querySelector('.cmp-pane[data-insp="1"] .cmp-body').textContent), null, { timeout: 5000 }).catch(() => {});
  const p2 = posts();
  check('C 保存結果は5節のメモ', p2.length === 2 && p2[1].verse === 5 && !p2[1].verse_end && p2[1].body === '書きかけ662', JSON.stringify(p2[1]));

  /* D：手で広げる */
  await page.click(`${memo} .cmp-coll-widen summary`);
  await page.selectOption(`${memo} .cmp-coll-f`, '1');
  await page.selectOption(`${memo} .cmp-coll-t`, '7');
  const d = await tgt();
  check('D 手で全部の節まで広げると、保存前に「この箇所全体にメモ」と読める', d === 'この箇所全体にメモ', d);
  await shot(page, 'd-widened');
  await page.fill(`${memo} .cmp-coll-in`, '広げたメモ662');
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="2"]'); await settle(page);
  check('D 広げた後に別の節を選んでも、対象は1–7節のまま', (await tgt()) === 'この箇所全体にメモ' && (await acts()) === '2節に変える', await acts());
  await page.click(`${memo} [data-coll="save"]`);
  await page.waitForFunction(() => /1–7節にメモを保存しました/.test(document.querySelector('.cmp-pane[data-insp="1"] .cmp-body').textContent), null, { timeout: 5000 }).catch(() => {});
  const p3 = posts();
  check('D 保存結果は1–7節のメモ（verse=1・verse_end=7）', p3.length === 3 && p3[2].verse === 1 && p3[2].verse_end === 7, JSON.stringify(p3[2]));
  check('D 保存後、書きかけは空に戻り、対象は選択中の2節に追随する', (await page.inputValue(`${memo} .cmp-coll-in`)) === '' && (await tgt()) === '2節にメモ', await tgt());

  /* E：既存メモの書き直し（1–3節のまま） */
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="6"]'); await settle(page);
  await page.click(`${lane} .cmp-coll-i[data-id="s2"] [data-coll="edit"]`);
  await page.fill(`${lane} .cmp-coll-ed .cmp-coll-in`, '書き直した662');
  await page.click(`${lane} [data-coll="update"]`);
  await page.waitForFunction(() => /書き直しを保存しました/.test(document.querySelector('.cmp-pane[data-insp="1"] .cmp-body').textContent), null, { timeout: 5000 }).catch(() => {});
  const patch = collWrites(db).filter((r) => r.method === 'PATCH');
  const row = db.rows.find((r) => r.id === 's2');
  check('E 書き直しの送信は body だけ（範囲を送らない）', patch.length === 1 && Object.keys(patch[0].body || {}).join() === 'body', JSON.stringify(patch.map((x) => x.body)));
  check('E 6節を選んでいても、既存メモの範囲は1–3節のまま', row && row.verse === 1 && row.verse_end === 3 && row.body === '書き直した662', JSON.stringify(row));

  /* G（#771）：選択の解除と「全体に戻す」・キャンセル */
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="4"]'); await settle(page);
  const g0 = [await tgt(), await picked()];
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="4"]'); await settle(page);
  check('G 選んでいる節の番号をもう一度押すと選択が外れ、対象は全体に戻る', g0.join() === '4節にメモ,4' && (await tgt()) === 'この箇所全体にメモ' && (await picked()) === '' && (await marks()) === 0, g0.join('/') + ' → ' + await tgt());
  await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="4"]'); await settle(page);
  await page.fill(`${memo} .cmp-coll-in`, '戻す前の文771');
  await page.click(`${memo} [data-coll="whole"]`); await settle(page);
  check('G 「全体に戻す」で対象も本文の選択も全体に戻り、書きかけの文は残る', (await tgt()) === 'この箇所全体にメモ' && (await picked()) === '' && (await page.inputValue(`${memo} .cmp-coll-in`)) === '戻す前の文771', await tgt());
  const nw = collWrites(db).length;
  await page.click(`${memo} [data-coll="cancel"]`); await settle(page);
  const g2 = [await page.inputValue(`${memo} .cmp-coll-in`), await page.$eval(`${memo} [data-coll="cancel"]`, (x) => x.hidden)];
  await page.click('#cmp-toast button'); await settle(page);
  check('G 「キャンセル」で書きかけが消え（何も送らない）、「取り消す」で戻る', g2[0] === '' && g2[1] === true && (await page.inputValue(`${memo} .cmp-coll-in`)) === '戻す前の文771' && collWrites(db).length === nw, JSON.stringify(g2));

  check('F ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, page.errors.concat(page.csp).join(' / '));
  await ctx.close();
  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
