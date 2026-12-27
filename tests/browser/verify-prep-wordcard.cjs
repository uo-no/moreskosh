#!/usr/bin/env node
/**
 * verify-prep-wordcard.cjs — FishGate スマホ：語タップ（#776 からパネルの「辞書」）＋下部ナビの「検索」＋Greekn 導線の整理（キュー #713）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-greekn.cjs と同じ模擬）。
 *
 * 受け入れ条件との対応（スマホ幅 390×844）：
 *   #776：語のカードは無くなり、本文の語を押すとパネルの「辞書」がその語で開く。W1〜W7 は、カードで確かめていたことをパネルで確かめる。
 *   W1. 本文の語（ヨハネ1:1 の λόγος）を押すと、パネルの「辞書」に見出し語・箇所・この箇所での意味・操作が出る。押した語はパネルに隠れない
 *   W2. 選んだ語の行が開いて見えている
 *   W3. パネルを閉じても選択の枠は残る
 *   W4. 右上の「＋ 記録する」→ 語カードが記録され（kind＝word_card）、下部ナビ「書き出す」の件数が増え、その場で取り消せる
 *   W5. 別の語を押すとその語に替わる。節番号を押すと節の選択に移る
 *   W6. 開いている語の見出しを押すと、語の選択が外れる（節の選択は残る）
 *   W7. 記録の面へ移るとパネルは出ない。訳文の箱を押しても選択は変わらない
 *   W8. 下部ナビは3項目（#738：ホーム／読む／記録する）。上部バーに虫眼鏡が無い。読むの中に［本文｜調べる］
 *   K.  #738：［本文｜調べる］を切り替えても、箇所・選択中の節と語・材料・スクロールの位置が保たれる。記録する面では切り替えを出さない
 *   W9. 「調べる」側の検索ボタン（語を選んでいない）→「Greeknを開いています…」が出て、/ja/search?fg=… へ。戻る帯が出て、元の箇所へ戻れる
 *   W10. 辞書の「この条件で調べる」→ 探し方の一覧の「この語を Greekn で検索」（#739 で導線を移した）→ /ja/search/λόγος?fg=…&fgw=1.5。検索結果で「ワークスペースで開く」が実線の主操作、
 *        「本文で読む」は控えめ、凡例1行（記録先・七十人訳）が読める。下部帯「FishGateから検索中」が切れない。戻ると λόγος が選ばれている
 *   W11. 初回の案内・記録の空状態の文が実挙動に合う文になっている
 *   W12. PC 幅（1366）：語を押すと右の面の語義が開き、パネルは出ない。PC の検索の入口は「調べる」側（#738）
 *   W13. Greekn へ直接来た（fg なし）ときは、ヒットの見た目（「本文で読む」・凡例なし）を変えない
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-wordcard.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openTab, closeTab, openLookup, closeLookup, openCollected } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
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
    if (/^\/rest\/v1\/rpc\/is_(student|monitor|trial)$/.test(p)) return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/trial_grants') return json(200, []);
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/highlights') return json(200, []);
    if (p === '/auth/v1/user') return json(200, JSON.parse(sessionJson()).user);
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
      if (req.method() === 'DELETE') { const id = eq('id'); db.rows = db.rows.filter((r) => r.id !== id); return json(204, null); }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}
async function newPage(browser, db, vp, opts) {
  const o = opts || {};
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: !!o.touch, isMobile: !!o.touch, serviceWorkers: o.noSw ? 'block' : 'allow' });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    const now = String(Date.now());
    localStorage.setItem('acct_last_used_v1', now);
    localStorage.setItem('acct_last_touch_v1', now);
  }, { key: STORAGE_KEY, s: sessionJson() });
  if (!o.keepHints) await ctx.addInitScript(() => { try { localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); } catch (_) { /* noop */ } });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800), () => false);
const searchReady = (page) => page.waitForSelector('.hit-card .hit-more-btn', { timeout: 120000 }).then(() => page.waitForTimeout(800), () => false);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const dec = (u) => { try { return decodeURIComponent(u); } catch (_) { return u; } };
const LOGOS = 'n43001001005';   /* ヨハネ1:1 の5語目 λόγος（節.語順 1.5） */
const THEOS = 'n43001001012';   /* ヨハネ1:1 の12語目 θεόν */
/* 本文の面のその語（表示されているもの）を押す */
async function tapWord(page, vid) {
  const tid = await page.evaluate((v) => String(Number(window.__compare.state.byVid.get(v).tokenId)), vid);
  const el = await page.evaluateHandle((t) => [...document.querySelectorAll(`.cmp-pane [data-token-id="${t}"]`)].find((x) => x.offsetParent), tid);
  await el.asElement().click();
  await page.waitForTimeout(150);
}
const wcReady = (page) => page.waitForFunction(() => { const v = window.__compare.state.selVid, c = document.querySelector('#cmp-pn .cmp-card.is-open'); return !!c && c.dataset.vid === v; }, null, { timeout: 15000 }).then(() => page.waitForTimeout(400), () => {});
const wcState = (page) => page.evaluate(() => {
  const s = window.__compare.state;
  const pn = document.querySelector('#cmp-pn.is-open'), w = pn && pn.querySelector('.cmp-card.is-open');
  const T = (e) => (e ? e.textContent.trim() : '');
  const r = w && (w.querySelector('.cmp-card-h') || w).getBoundingClientRect(), b = w && w.closest('.cmp-body').getBoundingClientRect();
  return {
    vis: !!w, vid: w ? w.dataset.vid : '', sel: s.selVid, verse: s.selVerse, units: window.__compare.visibleUnits().join(), on: s.panel,
    lemma: T(w && w.querySelector('.cmp-card-m .cmp-gk-l')), ref: T(pn && pn.querySelector('.cmp-pn-tgt')), sense: T(w && w.querySelector('.cmp-sense, .cmp-fb')),
    acts: w ? [...w.querySelectorAll('.cmp-card-a button, .cmp-card-a a')].map(T) : [], rec: T(pn && pn.querySelector('.cmp-pn-rec')), inView: !!(r && r.top >= b.top - 1 && r.top < b.bottom),
  };
});
/* 押した語が本文の面の見える範囲（パネルより上）にあるか */
const wordVisible = (page, vid) => page.evaluate((v) => {
  const t = window.__compare.state.byVid.get(v);
  const el = [...document.querySelectorAll(`#cmp-main > .cmp-pane [data-token-id="${Number(t.tokenId)}"]`)].find((x) => x.offsetParent);
  const body = el && el.closest('.cmp-body');
  if (!el || !body) return { ok: false };
  const r = el.getBoundingClientRect(), b = body.getBoundingClientRect(), w = document.getElementById('cmp-pn').getBoundingClientRect();
  return { ok: r.top >= b.top - 1 && r.bottom <= w.top, wordBottom: Math.round(r.bottom), panelTop: Math.round(w.top) };
}, vid);
const navItems = (page) => page.$$eval('#cmp-mnav .pnav-i', (els) => els.map((e) => ({ id: e.dataset.pnav, l: e.querySelector('.pnav-l').textContent.trim(), n: (e.querySelector('.pnav-n') || {}).textContent || '' })));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const MOB = { width: 390, height: 844 };

  /* ───── スマホ：語のカード ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true });
    await page.goto(base + '/prep/jhn/1-1-5');
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav .pnav-i'), null, { timeout: 10000 }).catch(() => {});

    const nav = await navItems(page);
    const barSearch = await page.$$eval('#cmp-bar [data-act="search"]', (b) => b.length);
    check('W8 下部ナビは3項目（#775：ホーム・読む・書き出す）。上部バーに虫眼鏡が無い', nav.map((x) => x.l).join() === 'ホーム,読む,書き出す' && barSearch === 0, JSON.stringify({ nav: nav.map((x) => x.l), barSearch }));
    const seg = await page.$$eval('#cmp-pn .cmp-pn-b', (bs) => bs.map((b) => `${b.textContent}${b.getAttribute('aria-expanded') === 'true' ? '*' : ''}`).join());
    check('W8 読むの中の切り替えは帯［比較｜関連｜辞書］で、開いたときはどれも閉じている（#775・#903）', seg === '比較,関連,辞書', seg);
    const navOver = await page.evaluate(() => [...document.querySelectorAll('#cmp-mnav .pnav-l')].some((e) => e.scrollWidth > e.clientWidth + 1) || document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('W8 3項目の文字が切れず、横にあふれない', !navOver);
    await shot(page, 'm-0-nav5');

    /* W1 */
    await tapWord(page, LOGOS);
    await wcReady(page);
    const w1 = await wcState(page);
    check('W1 語を押すと、パネルの「辞書」がその語で開く：見出し語・箇所', w1.on === 'dict' && w1.vid === LOGOS && w1.lemma === 'λόγος' && /λόγος\s*1:1/.test(w1.ref), JSON.stringify(w1));
    check('W1 この箇所での意味が読める', w1.sense.length > 4 && !/読み込み中/.test(w1.sense), w1.sense);
    check('W1 操作は「この語の用例を調べる」と「語ページへ」。記録は右上の1つ（#776・#903）', w1.acts.join('|') === 'この語の用例を調べる|語ページへ' && w1.rec === '＋ 記録する', w1.acts.join('|') + ' / ' + w1.rec);
    const dictSense = await page.evaluate(async (v) => {
      const s = window.__compare.state; const t = s.byVid.get(v);
      const sm = await fetch('/assets/data/igsd/sense-map.json').then((r) => r.json());
      return { t: t.lemma, sv: sm[v] || null };
    }, LOGOS);
    check('W1 意味は sense-map の割り当てに沿う（割り当てがあれば「語義 N」、無ければ記載なし）', dictSense.sv ? /語義 \d|候補/.test(w1.sense) : /語義の記載なし|固有名詞/.test(w1.sense), JSON.stringify(dictSense));
    let vis = await wordVisible(page, LOGOS);
    check('W1 押した語はパネルに隠れていない', vis.ok, JSON.stringify(vis));
    check('W2 選んだ語の行が開いて見えている', w1.inView, JSON.stringify(w1.inView));
    await shot(page, 'm-1-wordcard');

    /* 本文の面の下端に見えている語を押しても、パネルの分だけ本文を送って語が見える（5節の語を、帯のすぐ上に置いてから押す） */
    await closeTab(page);
    const lowVid = await page.evaluate(() => window.__compare.state.range.filter((t) => Number(t.verse) === 5)[2].verseId);
    await page.evaluate((v) => {
      const t = window.__compare.state.byVid.get(v);
      const el = [...document.querySelectorAll(`.cmp-pane [data-token-id="${Number(t.tokenId)}"]`)].find((x) => x.offsetParent);
      el.closest('.cmp-body').scrollTop += el.getBoundingClientRect().bottom - document.getElementById('cmp-pn').getBoundingClientRect().top + 2;
    }, lowVid);
    await page.waitForTimeout(200);
    await tapWord(page, lowVid);
    await wcReady(page);
    vis = await wordVisible(page, lowVid);
    check('W1 面の下端の語を押しても、パネルの分だけ本文を送って語が見える', vis.ok, JSON.stringify(vis));
    await shot(page, 'm-1b-lowword');

    /* W5：別の語・節番号 */
    await page.evaluate(() => { document.querySelector('#cmp-main > .cmp-pane .cmp-body').scrollTop = 0; });
    await tapWord(page, LOGOS);
    await wcReady(page);
    await tapWord(page, THEOS);
    await wcReady(page);
    const w5 = await wcState(page);
    check('W5 別の語を押すとその語に替わる', w5.vis && w5.sel === THEOS && w5.lemma === 'θεός', JSON.stringify({ sel: w5.sel, lemma: w5.lemma }));
    const vh = await page.$('#cmp-main > .cmp-pane .cmp-vh[data-v="2"]');
    if (vh) { await vh.click(); await page.waitForTimeout(400); }
    const w5b = await wcState(page);
    check('W5 節番号を押すと節の選択に移る（関連）', !!vh && !w5b.vis && w5b.sel === null && w5b.verse === 2 && w5b.on === 'xref', JSON.stringify(w5b));

    /* W6：開いている語をもう一度押す */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.click('#cmp-pn .cmp-card.is-open .cmp-card-h');
    await page.waitForTimeout(300);
    const w6 = await wcState(page);
    const selMark = await page.$$eval('.cmp-pane .cmp-sel[data-token-id]', (e) => e.length);
    check('W6 開いている語の見出しを押すと、語の選択が外れる（節の選択は残る）', !w6.vis && w6.sel === null && w6.verse === 1 && selMark === 0, JSON.stringify({ w6, selMark }));

    /* W4：＋ 記録する */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.click('#cmp-pn [data-pnrec="word"]');
    await page.click('#cmp-memo [data-memo="save"]');   /* #876：ポップアップで保存（メモは空のまま） */
    await page.waitForSelector('#cmp-pn [data-pnrec="undo"]', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const post = db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    const badge = () => page.evaluate(() => (document.querySelector('#cmp-mnav [data-pnav="export"] .pnav-n') || {}).textContent || '');
    const w4 = await wcState(page);
    check('W4 語カードを記録（kind＝word_card・JHN 1:1・λόγος）', post.length === 1 && post[0].kind === 'word_card' && post[0].book === 'JHN' && post[0].chapter === 1 && post[0].verse === 1 && post[0].lemma === 'λόγος', JSON.stringify(post));
    check('W4 その場に「記録しました・取り消す」・下部ナビ「書き出す」の件数・パネルは開いたまま・トーストは重ねない', /記録しました/.test(w4.rec) && w4.vis && await badge() === '1' && !(await page.$('#cmp-toast')), JSON.stringify(w4.rec));
    await shot(page, 'm-2-recorded');
    await page.click('#cmp-pn [data-pnrec="undo"]');
    await page.waitForTimeout(600);
    check('W4 取り消すと「＋ 記録する」に戻り、件数も戻る', (await wcState(page)).rec === '＋ 記録する' && await badge() === '' && db.rows.length === 0, (await wcState(page)).rec);

    /* W3 */
    await closeTab(page);
    await wsReady(page);
    const w3 = await wcState(page);
    const sel3 = await page.$$eval('.cmp-pane .cmp-sel[data-token-id]', (e) => e.length);
    check('W3 パネルを閉じても同じ語が選ばれたまま', !w3.on && w3.sel === LOGOS && sel3 > 0, JSON.stringify({ w3, sel3 }));

    /* W7 */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await openCollected(page);
    await page.waitForTimeout(500);
    const w7 = await wcState(page);
    check('W7 記録の面へ移るとパネルは出ない', !w7.vis && w7.units === 'collected', JSON.stringify(w7));
    await page.click('#cmp-mnav [data-pnav="text"]');
    await wsReady(page);
    await openTab(page, 'cmp');
    await wsReady(page);
    const w7a = await wcState(page);
    const tr = await page.$('#cmp-pn .cmp-tr[data-v="1"]');
    if (tr) { await tr.click({ position: { x: 4, y: 4 } }).catch(() => {}); await page.waitForTimeout(200); }
    const w7b = await wcState(page);
    check('W7 訳文の箱を押しても選択もタブも変わらない', !!tr && w7b.on === 'cmp' && w7b.sel === w7a.sel && w7b.verse === w7a.verse, JSON.stringify({ tr: !!tr, on: w7b.on }));

    check('スマホ：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, JSON.stringify({ e: page.errors, c: page.csp }));
    await ctx.close();
  }

  /* ───── #738：読むの中の［本文｜調べる］（スマホは #775 から帯の「検索」） ───── */
  for (const [w, vp, touch] of [['390', MOB, true], ['375', { width: 375, height: 667 }, true], ['PC', { width: 1366, height: 800 }, false]]) {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, vp, { touch });
    await page.goto(base + '/prep/jhn/1-1-5');
    await wsReady(page);
    await tapWord(page, LOGOS);
    if (touch) { await wcReady(page); await closeTab(page); }
    const st = () => page.evaluate(() => {
      const s = window.__compare.state;
      const body = [...document.querySelectorAll('#cmp-main > .cmp-pane .cmp-body')].find((b) => b.scrollHeight > b.clientHeight + 40) || document.querySelector('.cmp-pane .cmp-body');
      const panel = document.querySelector('#cmp-pn .cmp-dt') || document.getElementById('cmp-lookup'), pill = document.querySelector('#cmp-bar .cmp-place-b');
      const vis = (e) => !!e && !e.hidden && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0;
      return { url: location.pathname, sel: s.selVid, verse: s.selVerse, mats: window.__compare.orderedMats().join(), units: window.__compare.visibleUnits().join(), top: body ? body.scrollTop : -1,
        panel: vis(panel), text: vis(panel) ? panel.textContent : '', main: vis(document.getElementById('cmp-main')), pill: vis(pill),
        over: document.documentElement.scrollWidth - innerWidth };
    });
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cmp-pane .cmp-body')].find((x) => x.scrollHeight > x.clientHeight + 40); if (b) b.scrollTop = 30; });
    await page.waitForTimeout(150);
    const a = await st();
    await shot(page, `k-${w}-read`);
    await openLookup(page);
    await page.waitForTimeout(150);
    const b = await st();
    await shot(page, `k-${w}-lookup`);
    /* #903：スマホは辞書タブ（上部に語を探す欄と「条件を組み立てる」。Greekn の入口は #871 で外した） */
    if (touch) check(`K ${w}：辞書タブに調べるの入口が出る。本文が見えたまま。横にあふれない`,
      b.panel && b.main && !b.pill && /探す/.test(b.text) && /条件を組み立てる/.test(b.text) && !/Greekn/.test(b.text) && b.over <= 0, JSON.stringify(b));
    else check(`K ${w}：「調べる」で調べる面が出る（箇所と選択中の語を示し、検索への入口がある）。横にあふれない`,
      b.panel && !b.main && !b.pill && /ヨハネの福音書 1:1–5/.test(b.text) && /λόγος（1節）/.test(b.text) && /この語を Greekn で検索/.test(b.text) && b.over <= 0, JSON.stringify(b));
    if (touch) {
      await openCollected(page); await page.waitForTimeout(300);
      const c = await page.evaluate(() => ({ row: !!document.getElementById('cmp-pn'), panel: !document.getElementById('cmp-lookup').hidden || !!document.querySelector('.cmp-dt'), units: window.__compare.visibleUnits().join() }));
      check(`K ${w}：記録の面では帯も調べる面も出さない`, !c.row && !c.panel && c.units === 'collected', JSON.stringify(c));
      await page.click('#cmp-mnav [data-pnav="text"]'); await page.waitForTimeout(500);
      const d = await st();
      check(`K ${w}：読むへ戻ると「調べる」の状態のまま`, d.panel && d.url === a.url, JSON.stringify(d));
    }
    await closeLookup(page);
    await page.waitForTimeout(200);
    const e = await st();
    check(`K ${w}：「本文」へ戻ると、箇所・材料・面が同じ`, !e.panel && e.main && e.url === a.url && e.mats === a.mats && e.units === a.units, JSON.stringify({ a, e }));
    if (!touch) check(`K ${w}：選択中の節と語・スクロールの位置が同じ（PC）`, e.sel === a.sel && e.verse === a.verse && e.top === a.top, JSON.stringify({ a, e }));
    else {
      await openLookup(page); await closeLookup(page); await page.waitForTimeout(200);
      await tapWord(page, LOGOS); await wcReady(page); await closeTab(page); await page.waitForTimeout(200);
      const f0 = await st();
      await openLookup(page); await closeLookup(page); await page.waitForTimeout(200);
      const f1 = await st();
      check(`K ${w}：往復しても選択中の節と語・スクロールの位置が同じ`, f0.sel === LOGOS && f1.sel === f0.sel && f1.verse === f0.verse && f1.top === f0.top, JSON.stringify({ f0, f1 }));
    }
    check(`K ${w}：ページのエラーなし`, page.errors.length === 0, JSON.stringify(page.errors));
    await ctx.close();
  }

  /* ───── スマホ：検索（調べる側・カード）と Greekn 側 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true, noSw: true });
    await page.goto(base + '/prep/jhn/1-1');
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav .pnav-i'), null, { timeout: 10000 }).catch(() => {});

    /* W9：語を選んでいない。押した直後（同じクリックの処理の直後）の表示を sessionStorage に控えて、移った先で読む */
    await openLookup(page);
    await page.evaluate(() => document.getElementById('cmp-lookup').addEventListener('click', () => {
      const l = document.getElementById('pnav-busy');
      sessionStorage.setItem('__busy', JSON.stringify({ line: l ? l.textContent : '', vis: !!l && !l.hidden, btn: (document.querySelector('#cmp-lookup [data-act="search"]') || {}).textContent }));
    }));
    const isSearch = (u) => /^\/(ja\/)?search(\/|$)/.test(new URL(u).pathname);
    await page.route(isSearch, async (route) => { await new Promise((r) => setTimeout(r, 1200)); try { await route.continue(); } catch (_) { /* noop */ } });
    const navP = page.waitForNavigation({ timeout: 120000 });
    await shot(page, 'm-4-lookup-noword');
    await page.click('#cmp-lookup [data-act="search"]');
    await navP;
    const busy = JSON.parse(await page.evaluate(() => sessionStorage.getItem('__busy') || '{}'));
    check('W9 「調べる」側の検索ボタンを押した直後に「Greeknを開いています…」（画面の1行＋ボタンの文字）', busy.vis && busy.line === 'Greeknを開いています…' && busy.btn === '開いています…', JSON.stringify(busy));
    await page.unroute(isSearch);
    const u9 = dec(page.url());
    check('W9 語を選んでいないときは空の検索（/ja/search?fg=/prep/jhn/1-1）', /\/search\?fg=\/prep\/jhn\/1-1$/.test(u9) || /\/search\?fg=%2Fprep/.test(page.url()), u9);
    await page.waitForSelector('#fg-return', { timeout: 60000 }).catch(() => {});
    const rb = await page.evaluate(() => { const n = document.querySelector('#fg-return .fg-return-n'); const a = document.querySelector('#fg-return .fg-return-a'); return { n: n ? n.textContent : '', cut: n ? n.scrollWidth > n.clientWidth + 1 : true, a: a ? a.textContent : '' }; });
    check('W9 戻る帯：戻るボタン（箇所名つき）と短い添え書き「FishGateから検索中」が切れない', /ヨハネの福音書 1:1へ戻る/.test(rb.a) && rb.n === 'FishGateから検索中' && !rb.cut, JSON.stringify(rb));
    await Promise.all([page.waitForNavigation(), page.click('#fg-return .fg-return-a')]);
    await wsReady(page);
    check('W9 元の箇所へ戻れる', /\/prep\/jhn\/1-1$/.test(new URL(page.url()).pathname), page.url());

    /* W10：辞書の「この条件で調べる」から Greekn へ（#739） */
    await page.waitForFunction(() => document.querySelector('#cmp-mnav .pnav-i'), null, { timeout: 10000 }).catch(() => {});
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.click('#cmp-pn .cmp-card.is-open [data-lk="run-token"]');
    await page.waitForSelector('#cmp-lookup [data-lk="home"]');
    await page.click('#cmp-lookup [data-lk="home"]');
    await Promise.all([page.waitForNavigation({ timeout: 120000 }), page.click('#cmp-lookup [data-act="search"]')]);
    const u10 = dec(page.url());
    check('W10 「調べる」側の「この語を Greekn で検索」→ /ja/search/λόγος?fg=/prep/jhn/1-1&fgw=1.5', /\/search\/λόγος\?fg=\/prep\/jhn\/1-1&fgw=1\.5$/.test(u10), u10);
    await searchReady(page);
    const g = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.hit-card')].find((c) => c.querySelector('.fg-open'));
      const open = card && card.querySelector('.fg-open'), rec = card && card.querySelector('.fg-rec'), read = card && card.querySelector('.hit-open-btn-lg');
      const menu = card && card.querySelector('.hit-menu'), closed = !!menu && menu.getClientRects().length === 0;
      card.querySelector('.hit-more-btn').click();
      const box = (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) }; };
      const items = [...menu.querySelectorAll('.app-menu-item')].map(box);
      card.querySelector('.hit-more-btn').click();
      const lg = document.getElementById('fg-legend');
      const lgr = lg && lg.getBoundingClientRect(), list = document.getElementById('hits-list').getBoundingClientRect();
      return {
        open: open && open.textContent, rec: rec && rec.textContent, read: read && read.textContent, closed, items,
        outside: [open, rec, read].filter((e) => !e || !e.closest('.hit-menu')).length,
        legend: lg ? lg.textContent : '', legendAbove: !!(lgr && lgr.bottom <= list.top + 1), over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    /* #842：節の操作は「…」の中の、同じ形の3行だけ（主操作だけ色を変える・破線にする、はやめた） */
    check('W10 「本文で読む」「ワークスペースで開く」「＋ 記録する」は「…」の中だけ（閉じている間は見えない）', g.read === '本文で読む' && g.open === 'ワークスペースで開く' && g.rec === '＋ 記録する' && g.outside === 0 && g.closed, JSON.stringify(g));
    check('W10 3つの項目は、幅と左端のそろった44px以上の行', g.items.length === 3 && g.items.every((i) => i.x === g.items[0].x && i.w === g.items[0].w && i.h >= 44), JSON.stringify(g.items));
    check('W10 凡例1行：記録先（ヨハネの福音書 1:1の記録）と七十人訳の扱いが読める。結果の先頭', /ヨハネの福音書 1:1の記録に入ります/.test(g.legend) && /七十人訳（LXX）のヒットにはFishGateのボタンは出ません/.test(g.legend) && g.legendAbove, g.legend);
    check('W10 横にはみ出さない', g.over <= 0, `over=${g.over}`);
    await shot(page, 'm-5-results');
    /* 凡例は閉じられ、閉じたら出さない */
    await page.click('#fg-legend .fg-guide-x');
    await page.reload();
    await searchReady(page);
    check('W10 凡例は閉じられ、閉じた後は出さない', !(await page.$('#fg-legend')));
    await Promise.all([page.waitForNavigation(), page.click('#fg-return .fg-return-a')]);
    await wsReady(page);
    const back = await page.evaluate(() => window.__compare.state.selVid);
    check('W10 戻ると λόγος が選ばれている（パネルは閉じたまま）', back === LOGOS && (await wcState(page)).vis === false, String(back));
    check('スマホ検索：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, JSON.stringify({ e: page.errors, c: page.csp }));
    await ctx.close();
  }

  /* ───── W11：案内の文 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true, keepHints: true });
    await page.goto(base + '/prep/jhn/1-1');
    await wsReady(page);
    const hint = await page.evaluate(() => (document.querySelector('#cmp-hint .cmp-hint-t') || {}).textContent || '');
    check('W11 初回の案内は実挙動に合う文（語を押すと、意味と次の操作が出ます）', hint === '語を押すと、意味と次の操作が出ます。気になるものは記録して、最後に書き出せます。', hint);
    await openCollected(page);
    await page.waitForTimeout(800);
    const empty = await page.evaluate(() => (document.querySelector('.cmp-pane[data-unit="collected"] .cmp-coll-lead') || {}).textContent || '');
    check('W11 記録の空状態は1行だけ（#771：手順の説明は出さない）', empty.trim() === '記録はまだありません。', empty);
    await shot(page, 'm-6-empty');
    await ctx.close();
  }

  /* ───── W12：PC 幅は変えない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + '/prep/jhn/1-1');
    await wsReady(page);
    await tapWord(page, LOGOS);
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open'), null, { timeout: 15000 }).catch(() => {});
    const pc = await page.evaluate(() => ({ hidden: !document.getElementById('cmp-pn'), open: (document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open') || {}).dataset?.vid, search: document.querySelectorAll('#cmp-bar [data-act="search"]').length, seg: [...document.querySelectorAll('#cmp-bar .cmp-look-b')].map((b) => b.textContent).join(), nav: getComputedStyle(document.getElementById('cmp-mnav')).display }));
    check('W12 PC：語を押すと右の面の語義が開き、パネルは出ない。上部バーは検索ボタンでなく［本文｜調べる］（#738）', pc.open === LOGOS && pc.hidden && pc.search === 0 && pc.seg === '本文,調べる' && pc.nav === 'none', JSON.stringify(pc));
    await shot(page, 'pc-1-unchanged');
    /* スマホで開いていたパネルは PC 幅で閉じる */
    await page.setViewportSize(MOB);
    await page.waitForTimeout(800);
    await tapWord(page, LOGOS);
    await wcReady(page);
    const m = await wcState(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.waitForTimeout(800);
    const p2 = await wcState(page);
    check('W12 スマホ幅で開いたパネルは、PC 幅に変わると無くなる', m.vis && !p2.vis, JSON.stringify({ m: m.vis, p: p2.vis }));
    check('PC：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, JSON.stringify({ e: page.errors, c: page.csp }));
    await ctx.close();
  }

  /* ───── W13：Greekn へ直接来たとき（fg なし）は見た目を変えない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true });
    await page.goto(base + '/ja/search/λόγος');
    await searchReady(page);
    const d = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.hit-card')].find((c) => c.querySelector('.fg-open'));
      const open = card && card.querySelector('.fg-open');
      return { open: open && open.textContent, read: (card && card.querySelector('.hit-open-btn-lg') || {}).textContent, legend: !!document.getElementById('fg-legend'), ret: !!document.getElementById('fg-return') };
    });
    check('W13 直接来たとき：「ワークスペースで開く」・「本文で読む」・凡例なし・戻る帯なし', d.open === 'ワークスペースで開く' && d.read === '本文で読む' && !d.legend && !d.ret, JSON.stringify(d));
    check('W13 ページのエラーなし', page.errors.length === 0, JSON.stringify(page.errors));
    await ctx.close();
  }

  /* ───── ホーム：下部ナビは置かない（#840） ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true });
    await page.goto(base + '/prep/home');
    await page.waitForFunction(() => !document.getElementById('dsh-in').hidden, null, { timeout: 30000 }).catch(() => {});
    check('ホームに下部ナビは無い（#840）', (await page.isVisible('#dsh-in')) && (await page.$$('.pnav, .pnav-i')).length === 0);
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
