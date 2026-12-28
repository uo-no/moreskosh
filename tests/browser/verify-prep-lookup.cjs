#!/usr/bin/env node
/**
 * verify-prep-lookup.cjs — FishGate 段階3b：調べるの実行（キュー #739）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し、Supabase への通信は Playwright で横取りして模擬する
 * （実プロジェクトには接続しない。verify-prep-greekn.cjs と同じ模擬の collected_items）。
 * 件数の期待値は、画面と別に bible_data・sense-map.json を数えた値（countWord）と、実行部（lookup-core.js）の値の両方に合わせる。
 *
 * 390・375・1280px の3つの幅で同じ流れを通す（L1〜L12。1つでも落ちたら終了コード1）：
 *   L1. 語を選ぶと、語のカード（PC は語義のカード）に組み立て済みのチップ（語・語義・関係・範囲）が出て、そのまま「調べる」が押せる
 *   L2. 押すと結果が節の行で返る。件数は実測。行に箇所と当たった語（印）と本文
 *   L3. 緩め方の階段：件数が実測どおりで減らない。押すとその件数になる
 *   L4. チップを外す・変える（形の欄）・範囲を替えると、その場で件数が変わる
 *   L5. 行の「＋ 記録する」は元の箇所の記録に入る（kind＝search・要約）。二重にならない。取り消せる
 *   L6. 行の「1節ずつ比べる」→ その節の1節ずつの面・当たった語の選択。戻る操作は1つで、元の箇所・語・本文のタブに戻る
 *   L7. 結果の節で再読み込みしても、元の箇所へ戻れる
 *   L8. 結果に戻ると、続きから読める（位置）
 *   L9. 探し方は履歴に残り、保存でき、名前は後から付けられる。箇所を替えて「この書」で再実行すると、新しい書で当て直す
 *   L10. 組み立ての画面で語を探して（日本語・ギリシャ語・Strong）、同じ実行へ（#918：辞書タブの欄は無い）
 *   L11. 旧約には、調べる入口が無い（#918）
 *   L12. 横にはみ出さない・ページのエラー・CSP の拒否なし
 *   L13. 索引を読めないときは理由と「もう一度」を出し、件数を出さない（390px だけ）
 *
 * 実行：node tests/browser/verify-prep-lookup.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { openLookup, closeTab, pcTab, openCond, enterLookup, openFold, lkClick, runSel, DT } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '../..');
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
    db.log.push({ method: req.method(), path: u.pathname, body, url: req.url() });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (/^\/rest\/v1\/rpc\/is_(student|monitor|trial)$/.test(p)) return json(200, false);
    if (p === '/rest/v1/subscriptions') return db.noPlan ? json(200, []) : json(200, ACTIVE_SUB());   /* maybeSingle は配列で受ける（無ければ []） */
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
async function newPage(browser, db, vp, opts) {
  const o = opts || {};
  const ctx = await browser.newContext(Object.assign({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1 }, o.ctx || {}));
  await mockSupabase(ctx, db);
  if (o.signedIn !== false) {
    await ctx.addInitScript(({ key, s }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
    }, { key: STORAGE_KEY, s: sessionJson() });
  }
  /* 初回の案内（#660）は閉じた状態にする（箇所バーの位置を固定するため） */
  await ctx.addInitScript(() => { try { localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); } catch (_) { /* noop */ } });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800), () => false);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

/* 画面とは別に、本文データと語義の割り当てを直接数える */
const senseMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/igsd/sense-map.json'), 'utf8'));
function countWord(books, { lemma, sense, role, form }) {
  let verses = 0, tokens = 0;
  for (const b of books) for (const f of fs.readdirSync(path.join(ROOT, 'public/bible_data/nt', b))) {
    if (!/^\d+\.json$/.test(f)) continue;
    const seen = new Set();
    for (const t of JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt', b, f), 'utf8'))) {
      if (lemma && String(t.lemma).normalize('NFC') !== lemma) continue;
      if (role && t.role !== role) continue;
      if (form && t.case !== form) continue;
      if (sense) { const m = senseMap[t.verseId]; if (!m) continue; const [s, ids] = m.split(':'); if (s !== sense[0] || !ids.split('|').includes(sense[1])) continue; }
      tokens++; seen.add(t.verse);
    }
    verses += seen.size;
  }
  return `${verses.toLocaleString('ja-JP')}節（${tokens.toLocaleString('ja-JP')}語）`;
}
/* #750：最初の条件は「役割」（語に直接ある印だけ）でなく、構造から見た関係。「主語として」を、索引を通さずに構造から数える */
const SR = require('../../scripts/lib/sr-relations.cjs');
function countAsSubject(books, { lemma, sense }) {
  const hit = [...SR.tok.values()].filter((t) => {
    if (!books.includes(t.book) || String(t.lemma).normalize('NFC') !== lemma) return false;
    if (sense) { const m = senseMap[t.verseId]; if (!m) return false; const [s, i] = m.split(':'); if (s !== sense[0] || !i.split('|').includes(sense[1])) return false; }
    const a = SR.attachment(SR.tokenNode.get(t.verseId));
    return a.kind === 'clause' && a.fn === 'SUBJECT';
  });
  return `${new Set(hit.map((t) => t.verseId.slice(0, 9))).size.toLocaleString('ja-JP')}節（${hit.length.toLocaleString('ja-JP')}語）`;
}
const NT = fs.readdirSync(path.join(ROOT, 'public/bible_data/nt')).filter((b) => /^[1-3]?[A-Z]{2,3}$/.test(b));
const AUTHOR = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/lookup/nt.json'), 'utf8')).meta.authors.find((a) => a.books.includes('JHN')).books;
const WORD = 'ζωή'.normalize('NFC');

const vis = async (page, sel) => { for (const h of await page.$$(sel)) if (await h.isVisible()) return h; return null; };
const tap = async (page, sel) => { const h = await vis(page, sel); if (!h) throw new Error('見えない：' + sel); await h.click(); };
/* #871：パネルを送らずに、下部ナビより上に全部見えているか */
const seen = (page, sels) => page.evaluate((a) => {
  const p = document.querySelector('#cmp-pn .cmp-pane .cmp-body'), nav = document.getElementById('cmp-mnav');
  p.scrollTop = 0;
  const box = p.getBoundingClientRect(), limit = Math.min(box.bottom, nav && nav.offsetHeight ? nav.getBoundingClientRect().top : innerHeight);
  return a.every((s) => { const e = p.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= box.top && r.bottom <= limit + 1; });
}, sels);
/* 件数。スマホ幅では、条件（1行の要約）も開いておく（#903） */
const count = async (page) => { const c = await page.waitForSelector('#cmp-lookup .cmp-lk-count b', { timeout: 20000 }).then((h) => h.textContent()); await openCond(page); return c; };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const st = (page) => page.evaluate(() => { const s = window.__compare.state; return { ref: `${s.ref.book} ${s.ref.ch}:${s.ref.from}-${s.ref.to}`, sel: s.selVid, look: s.look, back: s.linkBack && s.linkBack.label, units: window.__compare.visibleUnits(), pn: s.panel }; });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#cmp-lookup')].some((e) => !e.hidden && e.scrollWidth > e.clientWidth + 1));

async function flow(browser, base, w, h) {
  const W = `[${w}] `, mob = w < 760, HM = DT;   /* #903・#901：保存した探し方・最近は結果の画面の中（#918。PC も同じ） */
  const ok = (n, c, d) => check(W + n, c, d);
  const db = { rows: [] };
  const { ctx, page } = await newPage(browser, db, { width: w, height: h });
  page.setDefaultTimeout(12000);
  const sh = (n) => shot(page, `${n}-${w}`);
  try {
    await page.goto(base + '/prep/jhn/1-1-5#t=4.3');
    await wsReady(page);
    /* 起動時の #t= は語を選ぶだけなので、本文の語を押して選び直す */
    const tid = await page.evaluate(() => { const s = window.__compare.state; return String(Number(s.byVid.get(s.selVid).tokenId)); });
    const entry = mob ? '#cmp-pn .cmp-card.is-open' : '.cmp-card.is-open';   /* #776：スマホはパネルの「辞書」のカード */
    if (mob) await tap(page, `.cmp-pane [data-token-id="${tid}"]`); else { await pcTab(page, 'dict'); await wsReady(page); }   /* #901：PC の辞書は右の面のタブ */
    await page.waitForSelector(`${entry} [data-lk="run-token"]`, { timeout: 20000 });
    await page.waitForTimeout(400);
    const start = await st(page);
    ok('L1 カードには条件のチップを並べず、調べるボタン1つ（#771・#903）', (await page.$$(`${entry} .cmp-lk-chip`)).length === 0 && (await text(page, `${entry} [data-lk="run-token"]`)).replace(/\s*↗$/, '').trim() === '用例を調べる');
    await sh('01-entry');

    await tap(page, `${entry} [data-lk="run-token"]`);
    await count(page);
    const chips = await page.$$eval('#cmp-lookup .cmp-lk-chips[aria-label="条件"] .cmp-lk-chip.on', (a) => a.map((x) => x.textContent + '*'));
    ok('L1 組み立て済みの条件（語・語義・関係）は結果の画面に出る', chips.length === 3 && /ζωή\*/.test(chips[0].normalize('NFC')) && /^語義 1：.+\*$/.test(chips[1]) && /^主語として\*$/.test(chips[2]), chips.join(' / '));
    ok('L1 最初の範囲は「この箇所」（#771）', (await page.getAttribute('#cmp-lookup [data-lk="scope"][data-c="here"]', 'aria-pressed')) === 'true');
    await lkClick(page, '[data-lk="scope"][data-c="book"]'); await page.waitForTimeout(300);
    const exp = countAsSubject(['JHN'], { lemma: WORD, sense: ['G2222', '1'] });
    const got = await count(page);
    ok('L2 件数は実測どおり', got === exp, `画面 ${got}／実測 ${exp}`);
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('.cmp-lk-r')]; return r.length && r.every((x) => x.querySelector('mark')); }, null, { timeout: 20000 });
    await page.waitForTimeout(300);
    const row = await text(page, '.cmp-lk-r');
    ok('L2 行に箇所・当たった語・本文', /ヨハネの福音書 1:4/.test(row) && /元の節/.test(row) && (await page.$$eval('.cmp-lk-r:first-child mark', (a) => a.length)) >= 1 && /命/.test(row), row.replace(/\n/g, ' ').slice(0, 110));
    await sh('02-result');

    const steps = await page.$$eval('.cmp-lk-step', (a) => a.map((x) => [x.querySelector('span').textContent, x.querySelector('b').textContent]));
    const num = (s) => Number(s.replace(/,/g, '').match(/^\d+/)[0]);
    const all = countWord(NT, { lemma: WORD });
    ok('L3 階段：関係→語義→範囲、件数は減らない', steps.length === 4 && steps.every((s, i) => num(s[1]) >= num(i ? steps[i - 1][1] : got)) && /関係を外す/.test(steps[0][0]) && /語義を外す/.test(steps[1][0]) && /新約全体/.test(steps[3][0]), JSON.stringify(steps));
    ok('L3 階段の件数は実測どおり', steps[0][1] === countWord(['JHN'], { lemma: WORD, sense: ['G2222', '1'] }) && steps[1][1] === countWord(['JHN'], { lemma: WORD }) && steps[2][1] === countWord(AUTHOR, { lemma: WORD }) && steps[3][1] === all, `著者＝${AUTHOR.join('・')}、新約全体 ${all}`);
    await page.click('.cmp-lk-step >> nth=3');
    ok('L3 段を押すと、その件数になる', (await count(page)) === all, await count(page));
    await lkClick(page, '[data-lk="more"]');
    ok('L3 続きを見る（20節ずつ）', (await page.$$('.cmp-lk-r')).length === 40);

    await lkClick(page, '[data-lk="scope"][data-c="book"]');
    ok('L4 範囲を替える', (await count(page)) === countWord(['JHN'], { lemma: WORD }), await count(page));
    await lkClick(page, '[data-lk="edit"][data-c="form"]');
    await page.waitForSelector('[data-lk-form="case"]');
    await sh('03-edit');
    await page.selectOption('[data-lk-form="case"]', 'accusative').catch(async () => { throw new Error(await page.$eval('[data-lk-form="case"]', (e) => e.innerHTML)); });
    await page.waitForTimeout(200);
    ok('L4 形を変える（対格）', (await count(page)) === countWord(['JHN'], { lemma: WORD, form: 'accusative' }), await count(page));
    await lkClick(page, '[data-lk="edit"][data-c="form"]');
    const fx = await page.$eval('.cmp-lk-fx', (e) => [e.open, e.querySelector('textarea').value]);   /* #749：式は書き換えられる欄 */
    ok('L4 検索式は閉じていて、開ける', fx[0] === false && /case = accusative[\s\S]*IN JHN/.test(fx[1]), fx[1].replace(/\n/g, ' '));
    await lkClick(page, '[data-lk="toggle"][data-c="form"]');
    ok('L4 チップを外す', (await count(page)) === countWord(['JHN'], { lemma: WORD }), await count(page));

    const label = await text(page, '.cmp-lk-r:nth-child(3) .cmp-lk-ref');
    await page.click('.cmp-lk-r:nth-child(3) [data-lk="rec"]'); await saveSheet(page);
    await page.waitForFunction(() => /記録済み/.test(document.querySelector('.cmp-lk-r:nth-child(3) [data-lk="rec"]').textContent), null, { timeout: 8000 }).catch(() => {});
    const rec = db.rows[0] || {};
    ok('L5 記録は元の箇所に入る', db.rows.length === 1 && rec.kind === 'search' && rec.book === 'JHN' && rec.chapter === 1 && rec.verse === 4 && label.endsWith(rec.citation.replace(/^JHN /, '')) && /調べる「/.test(rec.body), JSON.stringify([rec.kind, rec.book, rec.chapter, rec.verse, rec.citation, rec.body]));
    {
      /* #741：「調べる」で記録した分の札は「『調べる』から」（Greekn の「検索から」と分ける。札の条件は CompareData.isLookupRow） */
      const flags = await page.evaluate((body) => [window.CompareData.isLookupRow({ kind: 'search', body }), window.CompareData.isLookupRow({ kind: 'search', body: '検索「λόγος」' })], rec.body);
      ok('L5 「調べる」の記録と Greekn の検索の記録を見分ける', flags[0] === true && flags[1] === false, JSON.stringify(flags));
    }
    ok('L5 記録済みの行は、メモを足すボタンになる（二重に記録しない）', (await text(page, '.cmp-lk-r:nth-child(3) [data-lk="rec"]')) === '記録済み・メモを足す');
    await sh('04-recorded');
    await page.click('.cmp-toast-b');
    await page.waitForFunction(() => /＋ 記録する/.test(document.querySelector('.cmp-lk-r:nth-child(3) [data-lk="rec"]').textContent), null, { timeout: 8000 }).catch(() => {});
    ok('L5 取り消せる', db.rows.length === 0 && /＋ 記録する/.test(await text(page, '.cmp-lk-r:nth-child(3) [data-lk="rec"]')));

    /* 別の章の行を開く */
    const openRow = async (k) => { await page.$eval(`.cmp-lk-r[data-k="${k}"]`, (e) => e.scrollIntoView({ block: 'center' })); if (mob) { await page.click(`.cmp-lk-r[data-k="${k}"] [data-lk="peek"]`); await lkClick(page, '[data-lk="read"]'); }   /* #777：スマホはプレビューから */
      else await page.click(`.cmp-lk-r[data-k="${k}"] [data-lk="open"]`);
      await page.waitForTimeout(300); await wsReady(page); };
    await openRow(4);
    let s = await st(page);
    const hit = await page.evaluate(() => { const x = window.__compare.state; const t = x.byVid.get(x.selVid); return t && t.lemma; });
    ok('L6 その節の本文・当たった語の選択（PC は4つ目の面に結果が残る。#930）', (mob ? !s.pn && !s.look : s.units.join() === 'read,dict' && s.look) && s.ref !== start.ref && String(hit).normalize('NFC') === WORD, JSON.stringify(s));
    const backs = await page.$$eval('[data-act="link-back"], [data-lk="back"]', (a) => a.filter((x) => x.offsetParent).length);
    ok('L6 戻る操作は1つ', backs === 1, String(backs));
    await sh('05-compare');
    await page.reload(); await wsReady(page);
    ok('L7 再読み込みしても戻り先が残る', (await st(page)).back === s.back && !!s.back, s.back);
    await tap(page, '[data-act="link-back"]'); await page.waitForTimeout(300); await wsReady(page);
    await page.waitForFunction(() => window.__compare.state.selVid, null, { timeout: 8000 }).catch(() => {});
    s = await st(page);
    ok('L7 戻ると元の箇所・語・本文のタブ', s.ref === start.ref && s.sel === start.sel && s.units[0] === start.units[0] && !s.back && (mob ? s.pn === 'dict' : !s.pn), JSON.stringify(s));

    /* 履歴から再実行 → 開く → 結果へ戻る → 元の箇所へ */
    await openLookup(page);
    if (mob) {   /* #777・#903：戻ると辞書タブの結果。移った先で再読み込みしたので、同じ条件で調べ直した結果の一覧（プレビューそのものは verify-prep-mobile-search） */
      await page.waitForSelector('.cmp-lk-r');
      ok('L7 戻ると検索の結果に戻る', !!(await page.$('#cmp-lookup [data-lk="home"]')));
      await lkClick(page, '[data-lk="home"]');
    }
    else await lkClick(page, '[data-lk="home"]');
    await page.waitForSelector(`${entry} [data-lk="run-token"]`);
    ok('L14 辞書タブに、語を探す欄・条件の組み立て・保存・最近・Greekn が無い（#918）', !(await vis(page, '[data-lk-find], .cmp-dt, [data-lk="build"], [data-lk="results"], [data-act="search"]')) && !/保存した探し方|さきほどの結果|Greekn/.test(await text(page, mob ? '#cmp-pn' : '.cmp-pane[data-insp]')));
    ok('L9 実行した探し方が履歴に残る（結果の画面の中）', (await openFold(page, 'hist')) && (await page.$$(HM + '[data-lk="run-item"]')).length >= 1);
    await sh('06-home');
    await lkClick(page, (mob ? '' : '.cmp-lk-item:nth-child(2) ') + '[data-lk="run-item"]');   /* PC は上の再読み込みで画面の状態が消えたので、1つ目はいま押した既定の条件。離れる前の条件は2つ目 */
    await count(page);
    await openRow(6);
    /* #903・#918：スマホは、移った先の辞書タブは語の塊。結果へは「← 戻る」で（離れる前のプレビュー → 一覧）。PC は右に結果が残っている */
    if (mob) { await tap(page, '[data-act="link-back"]'); await page.waitForTimeout(300); await wsReady(page); await openLookup(page); await lkClick(page, '[data-lk="peek-off"]'); }
    else await openLookup(page);
    await page.waitForSelector('.cmp-lk-r'); await page.waitForTimeout(300);
    ok('L8 結果に戻ると続きから', (await page.$eval('#cmp-lookup', (e) => e.scrollTop)) > 100, String(await page.$eval('#cmp-lookup', (e) => e.scrollTop)));
    if (!mob) ok('L8 PC：閉じるのは4つ目の面の「×」1つ（#930）', !(await page.$('#cmp-lookup [data-lk="home"]')) && (await page.getAttribute('.cmp-pane[data-unit="lookup"] [data-word="close"]', 'aria-label')) === '用例を閉じる' && !(await page.$('[data-lk="back"]')));
    else ok('L8 結果の「← 戻る」は辞書へ', (await text(page, '#cmp-lookup [data-lk="home"]')).trim() === '← 戻る' && (await page.getAttribute('#cmp-lookup [data-lk="home"]', 'aria-label')) === '辞書へ戻る' && !(await page.$('[data-lk="back"]')));
    await openRow(2);
    await tap(page, '[data-act="link-back"]');   /* 元の箇所へ戻るのは、ナビ（PC は箇所バー）の「←」1つ */
    await page.waitForTimeout(300); await wsReady(page);
    s = await st(page);
    ok('L6 続けて開いても、1回で元の箇所・語へ戻る', s.ref === start.ref && s.sel === start.sel && !!s.look && !s.back, JSON.stringify(s));

    /* 保存・名前・別の箇所での再適用 */
    /* 本文で別の語を選んでから「調べる」へ：その語の組み立てが出る。前の条件は、元の語に戻って押すと続きから（#918） */
    if (mob) await closeTab(page);   /* #777：戻るとパネルは開いたまま。本文の語を選ぶのは、閉じてから */
    if (mob) {   /* #903：本文の語を押すと、結果を出していても、その語の塊になる */
      await tap(page, `#cmp-main > .cmp-pane [data-token-id="${await page.evaluate(() => String(Number(window.__compare.state.byVid.get('n43001004004').tokenId)))}"]`);
      await page.waitForSelector(`${entry} [data-lk="run-token"]`);
      ok('L1 別の語を選ぶと、その語の塊に替わる', /εἰμί/.test((await text(page, entry)).normalize('NFC')) && !(await vis(page, '#cmp-lookup .cmp-lk-count')));
    } else {
      await page.evaluate(() => window.__compare.selectToken('n43001004004'));
      await page.waitForTimeout(300);
      await openLookup(page);
      await page.waitForSelector(`${entry} [data-lk="run-token"]`);
      ok('L1 別の語を選ぶと辞書はその語の行。用例は開き直すまで残る（#930）', /εἰμί/.test((await text(page, entry)).normalize('NFC')) && !!(await vis(page, '#cmp-lookup .cmp-lk-count')));
    }
    await page.evaluate((v) => window.__compare.selectToken(v), start.sel); await page.waitForTimeout(400);
    await enterLookup(page, WORD);
    await count(page);
    await lkClick(page, '[data-lk="scope"][data-c="book"]'); await page.waitForTimeout(300);
    ok('L9 元の語に戻って押すと、直前の条件のまま', (await count(page)) === countWord(['JHN'], { lemma: WORD }), await count(page));
    await lkClick(page, '[data-lk="pin"]');
    await lkClick(page, '[data-lk="rename"]');
    await page.fill('[data-lk-name] input', 'いのちをこの書で');
    await page.click('[data-lk-name] button');
    await openFold(page, 'pins');
    ok('L9 保存と、後からの名前', /いのちをこの書で/.test(await text(page, HM + '[data-lk="run-item"]')));
    await sh('07-saved');
    await page.goto(base + '/prep/rom/8-1-2'); await wsReady(page);
    await openLookup(page); await enterLookup(page, WORD);
    await lkClick(page, '[data-lk="run-item"]');
    ok('L9 箇所を替えても、その箇所の書で当て直す（開いた語が同じ語）', (await count(page)) === countWord(['ROM'], { lemma: WORD }), await count(page));

    /* 語を探して始める：組み立ての画面の「語」から */
    await lkClick(page, '[data-lk="build"]');
    await lkClick(page, '[data-lk="edit"][data-c="word"]');
    for (const q of ['G26', 'αγαπη', '愛']) {
      await page.fill('[data-lk-word] input', q);
      await page.press('[data-lk-word] input', 'Enter');
      await page.waitForFunction(() => [...document.querySelectorAll('[data-lk="pick-word"]')].some((x) => /ἀγάπη/.test(x.textContent.normalize('NFC'))), null, { timeout: 20000 }).catch(() => {});
      const got = (await page.$$eval('[data-lk="pick-word"]', (a) => a.map((x) => x.textContent))).join(' ').normalize('NFC');
      ok(`L10 語を探す「${q}」`, /ἀγάπη/.test(got), got.slice(0, 60));
    }
    await sh('08-free');
    await lkClick(page, '[data-lk="pick-word"]'); await lkClick(page, '[data-lk="scope"][data-c="nt"]'); await lkClick(page, '[data-lk="run-build"]');
    ok('L10 選んだ語で実行', /節/.test(await count(page)), await count(page));
    ok('L12 横にはみ出さない（結果）', !(await wide(page)));

    if (mob) {   /* #871：何も保存していない別の端末で、語を選んでいないとき */
      const clean = await newPage(browser, { rows: [] }, { width: w, height: h });
      await clean.page.goto(base + '/prep/jhn/1-1-5'); await wsReady(clean.page);
      await openLookup(clean.page);
      await clean.page.waitForSelector('#cmp-pn .cmp-inter .cmp-card');
      ok('L14 語の未選択では、語の並びだけ（調べる入口が無い。#918）', await seen(clean.page, ['.cmp-inter .cmp-card']) && !(await vis(clean.page, '[data-lk], [data-lk-find], .cmp-dt')));
      await enterLookup(clean.page); await openCond(clean.page);
      ok('L14 保存した探し方が無ければ、見出しも一覧も出ない', !(await clean.page.$(`${DT}:is(.cmp-lk-items, [data-c="pins"])`)));
      await shot(clean.page, '10-tab-' + w);
      await clean.ctx.close();
    }

    /* 旧約 */
    await page.goto(base + '/prep/gen/1-1-5'); await wsReady(page);
    ok('L11 旧約：辞書のタブも、調べる入口も無い（#918）', !(await vis(page, '[data-pn="dict"], [data-itab="dict"], [data-lk], [data-lk-find], .cmp-dt')) && !(await vis(page, '#cmp-lookup')));
    await sh('09-ot');
    ok('L12 横にはみ出さない（旧約）', !(await wide(page)));
    ok('L12 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).slice(0, 2).join(' | '));
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 500)); await shot(page, 'error-' + w); }
  await ctx.close();
}
async function broken(browser, base) {
  const { ctx, page } = await newPage(browser, { rows: [] }, { width: 390, height: 844 }, { ctx: { serviceWorkers: 'block' } });
  try {
    let down = true;
    await page.route('**/assets/data/lookup/nt.json', (r) => (down ? r.abort() : r.continue()));
    await page.goto(base + '/prep/jhn/1-1-5#t=4.3'); await wsReady(page);
    await openLookup(page);
    await runSel(page);
    await page.waitForSelector('[data-lk="retry"]', { timeout: 20000 });
    check('L13 索引を読めないときは理由を出し、件数を出さない', /読み込めません/.test(await text(page, '#cmp-lookup')) && !(await page.$('.cmp-lk-count')));
    down = false;
    await page.click('[data-lk="retry"]');
    check('L13 もう一度で実行できる', /節/.test(await count(page)));
  } catch (e) { check('L13 流れの途中で止まった', false, String(e.stack || e).slice(0, 300)); }
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(await chromium.launch());
  await Promise.all([flow(browser, base, 390, 844), flow(browser, base, 375, 667), flow(browser, base, 1280, 900), broken(browser, base)]);
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
