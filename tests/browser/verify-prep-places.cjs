#!/usr/bin/env node
/**
 * verify-prep-places.cjs — FishGate 段階3c（キュー #740）：気づきメモの入口と、続きから・最近の備えのアカウント保存
 *
 *   M1. 節を選ぶと「N節にメモ」が出る。押すと下から入力シートが開き、保存すると元の画面のまま（面は変わらない）
 *   M2. 保存したメモは記録と同じ形（collected_items の kind=memo）で、記録の面にも出る。知らせから取り消せる
 *   M3. 語を選んだまま下端の「この語にメモ」（スマホ幅）から書くと、カードのある画面へ戻る。375px で操作4つが2列2段に収まる
 *   M4. 書きかけは閉じても残る。空では保存しない
 *   P1. 箇所を開くと、prep_places の自分の1行を上書きする（最後の箇所。訳文の本文は送らない）
 *   P2. 別の端末：アカウントの最後の箇所が「続きから」に出る。訳文のある章が、時刻の順で「最近の備え」に並ぶ
 *   P3. 「消す」で保存した続きから・最近の備えが消える（記録は消さない）。開き直しても戻らない
 *   P4. 表が無い（SQL の実行前）：端末内の保存で従来どおり動く。「消す」も端末の分だけ効く
 *   P5. アカウントの分が消せないときは、知らせて何も消さない
 *
 * 実行：node tests/browser/verify-prep-places.cjs  （SHOTS=<dir> でスクリーンショット。DSF=2 で高精細）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, SB, USER } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openCollected } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0, pass = 0;
const check = (name, ok, detail) => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : '  — ' + detail}`); };
const PC = { width: 1400, height: 900 };
const SP390 = { width: 390, height: 844 };
const SP375 = { width: 375, height: 667 };
const day = (n) => new Date(Date.now() - n * 86400e3).toISOString();

/* 擬似のアカウント。db.table=false は「SQL の実行前」（表が無い） */
const newDb = (o) => Object.assign({ table: true, places: null, items: [], placeWrites: [], seq: 0, failPut: false }, o);
async function open(browser, db, vp, { local = {} } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: Number(process.env.DSF) || 1, serviceWorkers: 'block' });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (route, status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
  await ctx.route(SB + '/rest/v1/prep_places*', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (!db.table) return json(route, 404, { code: 'PGRST205', message: 'Could not find the table' });
    if (req.method() === 'GET') return json(route, 200, db.places ? [db.places] : []);
    if (db.failPut) return json(route, 500, { message: 'x' });
    const body = req.postDataJSON();
    db.placeWrites.push(body);
    db.places = body;
    return route.fulfill({ status: 201, headers: cors });
  });
  await ctx.route(SB + '/rest/v1/collected_items*', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'GET') return json(route, 200, db.items.filter((r) => (eq('book') == null || r.book === eq('book')) && (eq('chapter') == null || String(r.chapter) === eq('chapter'))));
    if (req.method() === 'DELETE') { db.items = db.items.filter((r) => r.id !== eq('id')); return route.fulfill({ status: 204, headers: cors }); }
    const now = new Date(Date.now() + ++db.seq).toISOString();
    const row = Object.assign({ id: 'n' + db.seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, created_at: now, updated_at: now }, req.postDataJSON());
    db.items.push(row);
    return json(route, 201, row);
  });
  await ctx.addInitScript((local) => {
    try {
      if (sessionStorage.getItem('__pl_init')) return;
      sessionStorage.setItem('__pl_init', '1');
      localStorage.setItem('prep_hint_flow_done_v1', '1');
      localStorage.setItem('prep_hint_mine_done_v1', '1');
      for (const [k, v] of Object.entries(local)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) { /* 静寂 */ }
  }, local);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  return { ctx, page };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(700));
const homeReady = (page) => page.waitForFunction(() => { const p = document.getElementById('dsh-plan'); return p && p.textContent && !/確かめています/.test(p.textContent) && !/記録を確かめています/.test(document.body.innerText); }, null, { timeout: 20000 }).then(() => page.waitForTimeout(300));
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
/* #770：消す操作と保存先はアカウント設定の「FishGate の設定」にある */
const goAccount = async (page, base) => { await page.goto(base + '/account?return=%2Fprep%2Fhome#fishgate'); await page.waitForSelector('#acct-clear', { state: 'visible', timeout: 20000 }); };
const clearSaid = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.getElementById('acct-clear-msg').textContent), re.source, { timeout: 10000 });
const until = async (fn) => { for (let i = 0; i < 60; i++) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };

(async () => {
  const srv = await serve(path.join(__dirname, '..', '..', 'public'));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  try {
    /* ───── M1・M2・M4：節を選んでメモ ───── */
    for (const [name, vp] of [['390', SP390], ['375', SP375]]) {
      const db = newDb();
      const { ctx, page } = await open(browser, db, vp);
      await page.goto(base + '/prep/JHN/1/1-5');
      await wsReady(page);
      check(`M1 ${name}：節を選ぶ前は入口を出さない`, !(await page.$('.cmp-memofab')));
      await page.evaluate(() => window.__compare.selectVerse(3));
      const fab = await page.waitForSelector('.cmp-memofab', { timeout: 5000 });
      const units = await page.evaluate(() => window.__compare.visibleUnits().join());
      const box = await fab.boundingBox();
      const nav = vp === PC ? null : await (await page.$('#cmp-mnav')).boundingBox();
      check(`M1 ${name}：「3節にメモ」が画面内に出る（下部ナビに重ならない）`, (await fab.innerText()).trim() === '3節にメモ' && box.x >= 0 && box.x + box.width <= vp.width && box.y + box.height <= (nav ? nav.y : vp.height), JSON.stringify({ box, nav }));
      if (nav) { const b = await (await page.$('#cmp-pn')).boundingBox(); check(`M1 ${name}：切り替えの帯に重ねない（#775）`, box.y + box.height <= b.y + 1, JSON.stringify({ box, b })); }
      await shot(page, `memo-fab-${name}`);
      await fab.click();
      await page.waitForSelector('#cmp-memo:not([hidden]) textarea');
      const sheet = await page.evaluate(() => { const p = document.querySelector('.cmp-memo-p').getBoundingClientRect(); return { h: document.getElementById('cmp-memo-h').textContent, note: document.querySelector('.cmp-memo-note').textContent, bottom: Math.round(p.bottom), gap: Math.round(p.top - (innerHeight - p.bottom)), w: innerHeight, focus: document.activeElement.tagName }; });
      check(`M1 ${name}：入力シート（スマホは中央・PC は下から）が開き、節と保存先が読める`, /1:3 にメモ$/.test(sheet.h) && sheet.note === 'アカウントに保存' && (vp === PC ? sheet.bottom === sheet.w : sheet.bottom < sheet.w && Math.abs(sheet.gap) <= 1) && sheet.focus === 'TEXTAREA', JSON.stringify(sheet));
      await page.click('[data-memo="save"]');
      check(`M4 ${name}：空では保存しない`, /本文を書いてから/.test(await page.textContent('.cmp-memo-msg')) && db.items.length === 0);
      await page.fill('#cmp-memo textarea', '「すべて」の位置に注目');
      await shot(page, `memo-sheet-${name}`);
      await page.keyboard.press('Escape');
      await page.click('.cmp-memofab');
      check(`M4 ${name}：閉じても書きかけは残る`, (await page.inputValue('#cmp-memo textarea')) === '「すべて」の位置に注目');
      await page.click('[data-memo="save"]');
      await page.waitForSelector('#cmp-memo[hidden]', { state: 'attached' });
      const after = await page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), verse: window.__compare.state.selVerse, toast: (document.getElementById('cmp-toast') || {}).textContent || '' }));
      check(`M1 ${name}：保存すると元の画面のまま（面も節も変わらない）`, after.units === units && after.verse === 3 && /3節にメモを保存しました/.test(after.toast), JSON.stringify(after));
      const m = db.items[0] || {};
      check(`M2 ${name}：記録と同じ形（memo・節・本文）で保存`, db.items.length === 1 && m.kind === 'memo' && m.book === 'JHN' && m.chapter === 1 && m.verse === 3 && m.body === '「すべて」の位置に注目', JSON.stringify(db.items));
      await openCollected(page);
      await page.waitForSelector('.cmp-coll-body');
      check(`M2 ${name}：記録の面に同じメモが出る。「加える」も残る`, (await page.textContent('.cmp-coll-body')) === '「すべて」の位置に注目' && !!(await page.$('.cmp-coll-form')));
      check(`M1 ${name}：エラーなし`, page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* #901・#947：PC の節のメモは、右の面の見出しの「メモ」1つ（本文の下端の「3節にメモ」は無い）。メモだけを保存し、面も節も変わらない */
    {
      const db = newDb();
      const { ctx, page } = await open(browser, db, PC);
      await page.goto(base + '/prep/JHN/1/1-5');
      await wsReady(page);
      await page.evaluate(() => window.__compare.selectVerse(3));
      await page.waitForSelector('.cmp-pn-rec [data-pnrec="memo"]:not([disabled])', { timeout: 10000 });
      const units = await page.evaluate(() => window.__compare.visibleUnits().join());
      check('M1 PC：メモの入口は右の面の見出しの1つで、対象は 1:3（#941：見出しには出さない）', (await page.$$('.cmp-memofab, [data-pnrec]')).length === 1 && (await page.textContent('.cmp-pn-tgt')).trim() === '' && (await page.getAttribute('.cmp-pn-rec [data-pnrec]', 'aria-label')) === 'メモ（1:3）');
      await page.click('.cmp-pn-rec [data-pnrec="memo"]');
      await page.waitForSelector('#cmp-memo:not([hidden]) textarea');
      await page.fill('#cmp-memo textarea', '「すべて」の位置に注目');
      await page.keyboard.press('Escape');
      await page.click('.cmp-pn-rec [data-pnrec="memo"]');
      check('M4 PC：閉じても書きかけは残る', (await page.inputValue('#cmp-memo textarea')) === '「すべて」の位置に注目' && db.items.length === 0);
      await page.click('[data-memo="save"]');
      await page.waitForSelector('#cmp-memo[hidden]', { state: 'attached' });
      const after = await page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), verse: window.__compare.state.selVerse }));
      const m = db.items.find((x) => x.kind === 'memo') || {};
      check('M1 PC：保存すると元の画面のまま（面も節も変わらない）', after.units === units && after.verse === 3, JSON.stringify(after));
      check('M2 PC：メモ（memo）1件だけを、その節に保存（対象の行は作らない）', db.items.length === 1 && m.book === 'JHN' && m.chapter === 1 && m.verse === 3 && m.body === '「すべて」の位置に注目', JSON.stringify(db.items));
      await openRecord(page);
      await page.waitForSelector('.cmp-coll-body');
      check('M2 PC：記録の一覧に同じメモが出る。メモの欄も残る', (await page.textContent('.cmp-insp-2, .cmp-pane[data-unit="collected"] .cmp-body')).length > 0 && (await page.$$eval('.cmp-coll-body', (a) => a.map((x) => x.textContent))).includes('「すべて」の位置に注目') && !!(await page.$('.cmp-coll-form')));
      check('M1 PC：エラーなし', page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* 取り消し */
    {
      const db = newDb();
      const { ctx, page } = await open(browser, db, SP390);
      await page.goto(base + '/prep/JHN/1/1-5');
      await wsReady(page);
      await page.evaluate(() => window.__compare.selectVerse(2));
      await page.click('.cmp-memofab');
      await page.fill('#cmp-memo textarea', 'x');
      await page.click('[data-memo="save"]');
      await page.click('#cmp-toast .cmp-toast-b');
      check('M2 知らせから取り消せる', await until(() => db.items.length === 0));
      await ctx.close();
    }
    /* ───── M3：語を選んでいるとき ───── */
    for (const [name, vp] of [['390', SP390], ['375', SP375]]) {
      const db = newDb();
      const { ctx, page } = await open(browser, db, vp);
      await page.goto(base + '/prep/JHN/1/1-5');
      await wsReady(page);
      const tid = await page.evaluate(() => String(Number(window.__compare.state.byVid.get('n43001001005').tokenId)));
      await page.locator(`.cmp-pane [data-token-id="${tid}"]:visible`).first().click();
      /* #947：語を選んでいる間の入口は本文の下端の「この語にメモ」1つ（パネルの右上に記録の入口は無い）。語のメモ（語カードの本文）として保存する */
      await page.waitForSelector('#cmp-pn .cmp-card.is-open');
      const ent = await page.evaluate(() => ({ fab: [...document.querySelectorAll('.cmp-memofab')].map((b) => b.textContent).join('|'), rec: document.querySelectorAll('[data-pnrec]').length }));
      check(`M3 ${name}：語を選んでいる間の入口は「この語にメモ」1つ`, ent.fab === 'この語にメモ' && ent.rec === 0, JSON.stringify(ent));
      await shot(page, `memo-card-${name}`);
      await page.click('.cmp-memofab');
      await page.waitForSelector('#cmp-memo:not([hidden]) textarea');
      await page.fill('#cmp-memo textarea', 'λόγος の繰り返し');
      await page.click('[data-memo="save"]');
      await page.waitForSelector('#cmp-memo[hidden]', { state: 'attached' });
      const st = await page.evaluate(() => ({ card: !!document.querySelector('#cmp-pn.is-open .cmp-card.is-open'), sel: window.__compare.state.selVid, units: window.__compare.visibleUnits().join() }));
      check(`M3 ${name}：保存すると、語の辞書を開いた画面へ戻る。語のメモになる`, st.card && st.sel === 'n43001001005' && st.units === 'read' && db.items.length === 1 && db.items[0].kind === 'word_card' && db.items[0].verse === 1 && db.items[0].body === 'λόγος の繰り返し', JSON.stringify(st));
      check(`M3 ${name}：エラーなし`, page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* ───── P1〜P3：アカウント保存 ───── */
    {
      const db = newDb();
      const trAt = Date.now() - 2 * 86400e3;
      const a = await open(browser, db, PC, { local: { compare_texts_v2: { 'GAL.5': { entries: [{ label: '自分の訳文', verses: { 1: '上げてはいけない本文' } }], set: [] } }, compare_texts_at_v1: { 'GAL.5': trAt } } });
      await a.page.goto(base + '/prep/GAL/5/1-5');
      await wsReady(a.page);
      await until(() => db.places && db.places.recent.length);
      await a.page.goto(base + '/prep/LUK/1/1-2');
      await wsReady(a.page);
      await until(() => db.places && db.places.last_path === '/prep/luk/1-1-2');
      const p = db.places || {};
      check('P1 開くたびに自分の1行を上書き（最後の箇所と、訳文のある章の時刻）', p.user_id === USER.id && p.last_path === '/prep/luk/1-1-2' && p.recent.length === 1 && p.recent[0].path === '/prep/gal/5-1-5' && p.recent[0].at === trAt, JSON.stringify(p));
      check('P1 訳文の本文は送らない', !JSON.stringify(db.placeWrites).includes('上げてはいけない'));
      await a.ctx.close();

      db.items = [{ id: 'r', kind: 'memo', book: 'ROM', chapter: 8, verse: 28, verse_end: null, body: 'x', updated_at: day(1) }, { id: 'e', kind: 'memo', book: 'EPH', chapter: 2, verse: 8, verse_end: null, body: 'x', updated_at: day(3) }];
      for (const [name, vp] of [['PC', PC], ['390', SP390], ['375', SP375]]) {
        const copy = newDb({ items: db.items, places: JSON.parse(JSON.stringify(db.places)) });
        const b = await open(browser, copy, vp);
        await b.page.goto(base + '/prep/home');
        await homeReady(b.page);
        const read = () => b.page.evaluate(() => ({ cont: (document.querySelector('#dsh-cont') || { getAttribute: () => null }).getAttribute('href'), rows: [...document.querySelectorAll('#dsh-recent .dsh-item')].map((x) => [x.getAttribute('href'), x.textContent]), over: document.documentElement.scrollWidth - innerWidth }));
        const d = await read();
        check(`P2 ${name}：別の端末でも続きからが出て、最近の備えが時刻の順（記録と訳文）に並ぶ`, d.cont === '/prep/LUK/1/1-2' && d.rows.map((r) => r[0]).join() === '/prep/ROM/8/28,/prep/GAL/5,/prep/EPH/2/8' && (vp === PC ? /手元の訳：あり（別の端末）/ : /記録なし・最後に触れた日/).test(d.rows[1][1]) && d.over <= 0, JSON.stringify(d));
        await shot(b.page, `home-synced-${name}`);
        /* #768・#770：別の端末の訳文があるときは、置き場所と保存先の設定への入口を添える。ボタンでアカウント設定の保存先へ移る */
        /* #840：スマホ幅の履歴の行は箇所・記録の有無・日付だけなので、注記は続きからの箇所の分だけ。保存先へは右上のメニューから */
        if (vp === PC) await Promise.all([b.page.waitForURL(/\/account\?/, { timeout: 15000 }), b.page.click('[data-open-target]')]);
        else { check(`P2 ${name}：履歴の行だけの分の注記は出さない（#840）`, (await b.page.$$('[data-open-target]')).length === 0); await b.page.click('#dsh-menu-b'); await Promise.all([b.page.waitForURL(/\/account\?/, { timeout: 15000 }), b.page.click('#dsh-mi-account')]); }
        await b.page.waitForSelector('#acct-target', { state: 'visible', timeout: 20000 });
        const before = await b.page.inputValue('#acct-target');
        await b.page.selectOption('#acct-target', 'account');
        const stored = await b.page.evaluate(() => window.Account.getSaveTarget('prep'));
        check(`P2 ${name}：「保存先の設定を開く」でアカウント設定の保存先へ。既定は「この端末」で、変更できる`, before === 'device' && stored === 'account', JSON.stringify({ before, stored }));
        await b.page.click('#acct-clear');
        await shot(b.page, `account-clear-ask-${name}`);
        await b.page.click('#acct-clear-cancel');
        check(`P3 ${name}：「やめる」では何も消えない`, copy.placeWrites.length === 0 && await b.page.isHidden('#acct-clear-confirm'));
        await b.page.click('#acct-clear');
        await b.page.click('#acct-clear-go');
        await clearSaid(b.page, /消しました/);
        /* #768：「元に戻す」で、消す前の続きから・最近の備えに戻る */
        await b.page.click('#acct-clear-undo');
        await clearSaid(b.page, /元に戻しました/);
        await b.page.goto(base + '/prep/home');
        await homeReady(b.page);
        const undone = await read();
        check(`P3 ${name}：「元に戻す」で消す前の表示に戻る`, undone.cont === d.cont && JSON.stringify(undone.rows) === JSON.stringify(d.rows) && copy.places.last_path === '/prep/luk/1-1-2' && !copy.places.cleared_at, JSON.stringify({ undone, w: copy.places }));
        await goAccount(b.page, base);
        await b.page.click('#acct-clear');
        await b.page.click('#acct-clear-go');
        await clearSaid(b.page, /^消しました/);
        await shot(b.page, `account-cleared-${name}`);
        await b.page.goto(base + '/prep/home');
        await homeReady(b.page);
        const after = await read();
        const w = copy.places;
        check(`P3 ${name}：消すと続きから・最近の備えが消え、アカウントの箇所は空。記録は残る`, !after.cont && after.rows.length === 0 && w.last_path === null && w.recent.length === 0 && !!w.cleared_at && copy.items.length === 2, JSON.stringify({ after, w }));
        await shot(b.page, `home-cleared-${name}`);
        await b.page.reload();
        await homeReady(b.page);
        const again = await read();
        check(`P3 ${name}：開き直しても戻らない（過去の記録を探すは残る）`, !again.cont && again.rows.length === 0 && await b.page.isVisible('#dsh-past-q'), JSON.stringify(again));
        check(`P3 ${name}：エラーなし`, b.page.errors.length === 0, b.page.errors.join(' | '));
        await b.ctx.close();
      }
    }
    /* ───── P4：表が無い（SQL の実行前） ───── */
    {
      const db = newDb({ table: false });
      const { ctx, page } = await open(browser, db, SP390);
      await page.goto(base + '/prep/LUK/1/1-2');
      await wsReady(page);
      await page.goto(base + '/prep/home');
      await homeReady(page);
      check('P4 表が無くても、端末の最後の箇所が続きからに出る', (await page.getAttribute('#dsh-cont', 'href')) === '/prep/LUK/1/1-2');
      await goAccount(page, base);
      await page.click('#acct-clear');
      await page.click('#acct-clear-go');
      await clearSaid(page, /消しました/);
      await page.goto(base + '/prep/home');
      await homeReady(page);
      check('P4 表が無くても、「消す」は端末の分に効く', !(await page.$('#dsh-cont')) && page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* ───── P5：消せないとき ───── */
    {
      const db = newDb({ failPut: true });
      const { ctx, page } = await open(browser, db, SP390, { local: { prep_last_place_v1: '/prep/ROM/8' } });
      await page.goto(base + '/prep/home');
      await homeReady(page);
      await goAccount(page, base);
      await page.click('#acct-clear');
      await page.click('#acct-clear-go');
      await clearSaid(page, /消せませんでした/);
      await page.goto(base + '/prep/home');
      await homeReady(page);
      check('P5 消せないときは知らせて、何も消さない', (await page.getAttribute('#dsh-cont', 'href')) === '/prep/ROM/8');
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
