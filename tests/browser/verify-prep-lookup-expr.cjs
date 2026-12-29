#!/usr/bin/env node
/**
 * verify-prep-lookup-expr.cjs — FishGate：検索式の編集（キュー #749）のブラウザ検証
 *
 * 配信・Supabase の模擬・件数の数え直しは verify-prep-lookup-build.cjs（#742）と同じ。390・375・1280px で同じ流れを通す：
 *   E1. 検索式は閉じている。開いて書き換え、反映すると、チップ・日本語の文・件数が変わる（OR・NOT・括弧）
 *   E2. 読めない式は、日本語で箇所を示して止まる。条件と結果は元のまま
 *   E3. チップ側の操作（ではない・または・かつ・値を変える・消す）が式に反映される
 *   E4. 「かんたんな表示」との行き来。保存して再読み込みの後も残る
 *   E5. 横にはみ出さない・エラーなし
 *
 * 実行：node tests/browser/verify-prep-lookup-expr.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { openLookup, openCond, enterLookup, lkClick, inAsk, stepOf, askStep, askRun } = require('./lib/prep-mobile-nav.cjs');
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
const NT = fs.readdirSync(path.join(ROOT, 'public/bible_data/nt')).filter((b) => /^[1-3]?[A-Z]{2,3}$/.test(b));
/* 任意の条件で数える */
const countBy = (books, fn) => {
  let v = 0, k = 0;
  for (const b of books) for (const f of fs.readdirSync(path.join(ROOT, 'public/bible_data/nt', b))) {
    if (!/^\d+\.json$/.test(f)) continue;
    const h = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt', b, f), 'utf8')).filter(fn);
    k += h.length; v += new Set(h.map((t) => t.verse)).size;
  }
  return `${v.toLocaleString('ja-JP')}節（${k.toLocaleString('ja-JP')}語）`;
};
const WORD = 'ζωή'.normalize('NFC');

const vis = async (page, sel) => { for (const h of await page.$$(sel)) if (await h.isVisible()) return h; return null; };
const tap = async (page, sel) => { const h = await vis(page, sel); if (!h) throw new Error('見えない：' + sel); await h.click(); };
/* 件数。スマホ幅では、条件（1行の要約）も開いておく（#903） */
/* #946：質問の途中なら「この条件で検索」を押してから読む */
const count = async (page) => { if (await inAsk(page)) await askRun(page); const c = await page.waitForSelector('#cmp-lookup .cmp-lk-count b', { timeout: 20000 }).then((h) => h.textContent()); await openCond(page); return c; };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const st = (page) => page.evaluate(() => { const s = window.__compare.state; return { ref: `${s.ref.book} ${s.ref.ch}:${s.ref.from}-${s.ref.to}`, sel: s.selVid, look: s.look, back: s.linkBack && s.linkBack.label, units: window.__compare.visibleUnits() }; });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#cmp-lookup')].some((e) => !e.hidden && e.scrollWidth > e.clientWidth + 1));


const LK = '#cmp-lookup ';
const PIS = 'πιστεύω'.normalize('NFC'), LOG = 'λόγος'.normalize('NFC'), ZOE = 'ζωή'.normalize('NFC');
const say = (page) => text(page, '[data-lk-say]');
const fxv = (page) => page.$eval(LK + '[data-lk-fxt]', (e) => e.value.normalize('NFC'));

async function flow(browser, base, w, h) {
  const ok = (n, c, d) => check(`[${w}] ${n}`, c, d);
  const { ctx, page } = await newPage(browser, { rows: [] }, { width: w, height: h });
  page.setDefaultTimeout(12000);
  const sh = (n) => shot(page, `${n}-${w}`);
  const click = (sel) => lkClick(page, sel);
  const L = (x) => String(x.lemma).normalize('NFC');
  const write = async (v) => {
    if (!(await page.$eval(LK + '.cmp-lk-fx', (e) => e.open))) await click('.cmp-lk-fx summary');
    await page.fill(LK + '[data-lk-fxt]', v);
    await click('[data-lk-fxform] button[type="submit"]');
    await page.waitForTimeout(1500);   /* 初回は辞書の読み込みを待つ（250ms では間に合わず、変更前から時々落ちていた） */
  };
  const see = async (sel) => page.$eval(LK + sel, (e) => e.scrollIntoView({ block: 'center' }));
  try {
    await page.goto(base + '/prep/jhn/1-1-5'); await wsReady(page);
    await openLookup(page);
    /* #946：何も選ばずに検索しても、式の欄はある */
    await enterLookup(page, LOG); await askStep(page, 'word'); await click('[data-lk="ask-clear"]'); await page.waitForTimeout(200); await page.check(LK + '[data-ask="word"][value="any"]'); await count(page);
    ok('E1 条件が無くても、式の欄は閉じて置いてある', !(await page.$eval(LK + '.cmp-lk-fx', (e) => e.open)) && (await fxv(page)) === '', await fxv(page));

    /* 式から作る */
    await write(`lemma = "${PIS}" AND (mood = participle OR mood = indicative) AND NOT tense = aorist\nIN NT`);
    ok('E1 式から、入れ子のチップができる', (await page.$$(LK + '.cmp-lk-g')).length === 2 && (await page.$$(LK + '.cmp-lk-chip.is-not')).length === 1, await text(page, LK + '.cmp-lk-tree'));
    ok('E1 日本語の文にも出る', /次の条件に当たる語を含む節/.test(await say(page)) && /または/.test(await say(page)) && /ではない/.test(await say(page)), await say(page));
    ok('E1 反映した後も、欄は開いたまま', await page.$eval(LK + '.cmp-lk-fx', (e) => e.open));
    await see('[data-lk-say]'); await sh('01-tree');
    /* #946：「または」「ではない」の形のときの質問は、範囲と並べ方だけ。木の中の条件を変えるのは木の上だけ（入口は1つ） */
    const tr0 = await text(page, LK + '.cmp-lk-tree');
    await askStep(page, 'scope');
    ok('E1 質問は範囲と並べ方だけ', /1 \/ 2/.test(await text(page, LK + '[data-ask-prog]')) && !(await page.$(LK + '[data-lk="ask-prev"]')));
    await askStep(page, 'show'); await askRun(page);
    ok('E1 質問を通っても、木はそのまま', (await count(page)) && (await text(page, LK + '.cmp-lk-tree')) === tr0);
    const f0 = (t) => L(t) === PIS && (t.mood === 'participle' || t.mood === 'indicative') && t.tense !== 'aorist';
    const c1 = await count(page);
    ok('E1 件数は実測どおり', c1 === countBy(NT, f0), `${c1}／${countBy(NT, f0)}`);
    ok('E1 「ではない」の注記', /「ではない」は1つの語にかかります/.test(await text(page, '#cmp-lookup')));

    /* 比べる形 */
    await write(`(lemma = "${PIS}" AND mood = participle) OR (lemma = "${LOG}" AND case = dative)\nIN JHN`);
    const f2 = (t) => (L(t) === PIS && t.mood === 'participle') || (L(t) === LOG && t.case === 'dative');
    const exp2 = countBy(['JHN'], f2);
    ok('E1 比べる形が1つの式で引ける（範囲も式で替わる）', (await count(page)) === exp2 && /この書/.test(await say(page)), `${await count(page)}／${exp2}`);
    ok('E1 緩め方は範囲だけ', (await page.$$eval('.cmp-lk-step span', (a) => a.map((x) => x.textContent))).every((t) => /範囲を/.test(t)));
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('.cmp-lk-r')]; return r.length && r.every((x) => x.querySelector('mark')); }, null, { timeout: 20000 });
    await see('[data-lk-say]'); await sh('02-or-result');

    /* E2 読めない式 */
    const chips = await text(page, LK + '.cmp-lk-tree');
    const bads = [
      [`lemma = "${PIS}" AND case = dativ`, /格に「dativ」は書けません/, 'dativ'],
      [`(lemma = "${PIS}"`, /\) がありません/, '('],
      [`lemma = "${PIS}" AND lemma = "${LOG}"`, /同時に持つことはありません/, null],
    ];
    for (const [v, re, mark] of bads) {
      await write(v);
      const err = await text(page, LK + '.cmp-lk-fxerr');
      const m = await text(page, LK + '.cmp-lk-fxerr mark');
      ok(`E2 読めない式は日本語で止まる：${v}`, re.test(err) && (mark == null || m === mark) && (await fxv(page)) === v, err.replace(/\n/g, ' '));
      ok('E2 条件と件数は元のまま', (await text(page, LK + '.cmp-lk-tree')) === chips && (await count(page)) === exp2);
    }
    await write(`lemma = "${PIS}" AND case = dativ`);
    const selText = await page.$eval(LK + '[data-lk-fxt]', (e) => e.value.slice(e.selectionStart, e.selectionEnd));
    ok('E2 欄の中でも、読めない所が選ばれる', selText === 'dativ', selText);
    await see('.cmp-lk-fxerr'); await sh('03-error');
    ok('E5 横にはみ出さない（エラー）', !(await wide(page)));
    await click('[data-lk="fx-reset"]');
    ok('E2 「元に戻す」で今の条件の式になる', /OR/.test(await fxv(page)) && !(await page.$(LK + '.cmp-lk-fxerr')));

    /* E3 チップ側の操作 → 式 */
    await write(`lemma = "${LOG}"\nIN JHN`);
    ok('E3 1つの条件の式は、これまでのチップに戻る', !!(await page.$(LK + '[data-chip="word"]')) && !(await page.$(LK + '.cmp-lk-tree')));
    await click('[data-lk="x-tree"]');
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p=""]');
    await click('[data-lk="x-or"]');
    await page.fill(LK + '[data-lk-xword] input', 'ζωη'); await page.press(LK + '[data-lk-xword] input', 'Enter');
    await page.waitForFunction(() => /G2222/.test((document.querySelector('[data-lk="x-word"]') || {}).textContent || ''), null, { timeout: 20000 });
    await click('[data-lk="x-word"]'); await page.waitForTimeout(250);
    ok('E3 「または」で足すと式に入る', (await fxv(page)).startsWith(`lemma = "${LOG}" OR lemma = "${ZOE}"`), await fxv(page));
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p="0"]');
    await click('[data-lk="x-and"]');
    await page.selectOption(LK + '[data-lk-xf]', 'case'); await page.waitForTimeout(150);
    await click('[data-lk="x-val"][data-v="nominative"]'); await page.waitForTimeout(250);
    ok('E3 「かつ」で足すと括弧つきの式になる', (await fxv(page)).startsWith(`(lemma = "${LOG}" AND case = nominative) OR lemma = `), await fxv(page));
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p="0.1"]');
    await click('[data-lk="x-not"]'); await page.waitForTimeout(250);
    ok('E3 「ではない」', /NOT case = nominative/.test(await fxv(page)));
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p="0.1"]');
    await click('[data-lk="x-set"]');
    await page.waitForSelector(LK + '[data-lk="x-val"][data-v="genitive"]');
    await click('[data-lk="x-val"][data-v="genitive"]'); await page.waitForTimeout(250);
    ok('E3 値を変える（「ではない」は保つ）', /NOT case = genitive/.test(await fxv(page)));
    const f3 = (t) => (L(t) === LOG && t.case !== 'genitive') || L(t) === ZOE;
    ok('E3 件数も追いかける', (await count(page)) === countBy(['JHN'], f3), `${await count(page)}／${countBy(['JHN'], f3)}`);
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p="0"]');
    await see('.cmp-lk-tree'); await sh('04-chip-ops');
    ok('E5 横にはみ出さない（チップの操作）', !(await wide(page)));

    /* E4 保存 → 再読み込み */
    const sum = await fxv(page);
    await click('[data-lk="pin"]');
    await page.reload(); await wsReady(page);
    await openLookup(page); await enterLookup(page, LOG); await click('[data-lk="run-item"]');
    await count(page);
    ok('E4 保存した探し方は、式のまま残る', (await fxv(page)) === sum, await fxv(page));
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p="1"]'); await click('[data-lk="x-del"]'); await page.waitForTimeout(250);
    await click('.cmp-lk-tree [data-lk="x-sel"][data-p="1"]'); await click('[data-lk="x-del"]'); await page.waitForTimeout(250);
    ok('E3 消すと式からも消える', (await fxv(page)) === `lemma = "${LOG}"\nIN JHN`, await fxv(page));
    await click('[data-lk="x-flat"]'); await page.waitForTimeout(200);
    ok('E4 かんたんな表示に戻る', !!(await page.$(LK + '[data-chip="word"]')) && !(await page.$(LK + '.cmp-lk-tree')));
    ok('E5 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).slice(0, 2).join(' | '));
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 500)); await shot(page, 'error-' + w); }
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(await chromium.launch());
  await Promise.all([flow(browser, base, 390, 844), flow(browser, base, 375, 667), flow(browser, base, 1280, 900)]);
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
