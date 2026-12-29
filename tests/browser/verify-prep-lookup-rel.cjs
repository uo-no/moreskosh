#!/usr/bin/env node
/**
 * verify-prep-lookup-rel.cjs — FishGate：関係の条件（キュー #750）のブラウザ検証
 *
 * 配信・Supabase の模擬は verify-prep-lookup-expr.cjs（#749）と同じ。件数は索引を通さず、本文データと構造から数え直す。390・375・1280px：
 *   R1. 代表例（補語の形違い・主語の指定・属格の修飾）：カードの候補 → 条件を変える → 用例 → 記録
 *   R2. 否定・距離
 *   R3. 主語の出所（本文／注記のみ／両方）：チップ・文・式・0件の表示。注記の主語の節では最初から「注記のみ」
 *   R4. 式・入れ子のチップ・保存との往復
 *   R5. 横にはみ出さない・エラーなし　R6. 索引が欠けたとき
 *
 * 実行：node tests/browser/verify-prep-lookup-rel.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { pcTab, openLookup, openCond, enterLookup, lkClick, runSel, openAsk, inAsk, stepOf, askStep, answer, askRun, change } = require('./lib/prep-mobile-nav.cjs');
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

/* 画面とは別に、索引を通さず本文データと構造から数える */
const SR = require('../../scripts/lib/sr-relations.cjs');
const T = (id) => SR.tok.get(id) || {};
const L = (t) => String(t.lemma || '').normalize('NFC');
const ORD = new Map([...SR.tok.keys()].map((id, i) => [id, i]));
const pc = (t) => { const x = SR.tokenNode.get(t.verseId); return x ? SR.predicateClause(x) : null; };
const args = (t, fns) => { const c = pc(t); return c ? c.clause.children.filter((x) => x !== c.self && fns.includes(SR.fnOf(x))) : []; };
const heads = (t, fns) => args(t, fns).flatMap(SR.heads).filter((h) => h.type === 'token').map((h) => T(h.id));
const OBJ = ['OBJECT', 'INDIRECT_OBJECT', 'OBJECT2'];
const objCase = (t, c) => heads(t, OBJ).some((x) => x.case === c);
const subjIn = (t, l) => heads(t, ['SUBJECT']).some((x) => L(x) === l);
const note = (t, l) => SR.verbForm(t) === '定形' && !!pc(t) && !args(t, ['SUBJECT']).length && [t.subjref, SR.frameArgs(t.frame).A0].join(' ').split(/[;\s]+/).some((x) => L(T(x)) === l && T(x).book === t.book);
const genOf = (t, l) => [...SR.tok.values()].filter((g) => g.book === t.book && g.chapter === t.chapter && L(g) === l && g.case === 'genitive').some((g) => { const a = SR.attachment(SR.tokenNode.get(g.verseId)); return a.kind === 'genmod' && SR.headChildren(a.at).flatMap(SR.heads).some((h) => h.id === t.verseId); });
const countBy = (books, fn) => { const h = [...SR.tok.values()].filter((t) => (!books || books.includes(t.book)) && fn(t)); return `${new Set(h.map((t) => t.verseId.slice(0, 9))).size.toLocaleString('ja-JP')}節（${h.length.toLocaleString('ja-JP')}語）`; };

const vis = async (page, sel) => { for (const h of await page.$$(sel)) if (await h.isVisible()) return h; return null; };
const tap = async (page, sel) => { const h = await vis(page, sel); if (!h) throw new Error('見えない：' + sel); await h.click(); };
/* 件数。スマホ幅では、条件（1行の要約）も開いておく（#903） */
/* #946：質問の途中なら「この条件で検索」を押してから読む */
const count = async (page) => { if (await inAsk(page)) await askRun(page); const c = await page.waitForSelector('#cmp-lookup .cmp-lk-count b', { timeout: 20000 }).then((h) => h.textContent()); await openCond(page); return c; };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const st = (page) => page.evaluate(() => { const s = window.__compare.state; return { ref: `${s.ref.book} ${s.ref.ch}:${s.ref.from}-${s.ref.to}`, sel: s.selVid, look: s.look, back: s.linkBack && s.linkBack.label, units: window.__compare.visibleUnits() }; });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#cmp-lookup')].some((e) => !e.hidden && e.scrollWidth > e.clientWidth + 1));


const LK = '#cmp-lookup ';
const [PIS, LOG, TH, AGA, EIS, IES, LEG] = ['πιστεύω', 'λόγος', 'θεός', 'ἀγαπάω', 'εἰς', 'Ἰησοῦς', 'λέγω'].map((x) => x.normalize('NFC'));
const say = (page) => text(page, '[data-lk-say]');
const fxv = (page) => page.$eval(LK + '[data-lk-fxt]', (e) => e.value.normalize('NFC'));

const find = (ref, l, extra) => [...SR.tok.values()].find((t) => t.ref.startsWith(ref + '!') && L(t) === l && (!extra || extra(t))).verseId;
const VID = { edo: find('JHN 3:16', 'δίδωμι'.normalize('NFC')), pis: find('JHN 2:11', PIS), log: find('JHN 10:35', LOG) };

async function flow(browser, base, w, h) {
  const ok = (n, c, d) => check(`[${w}] ${n}`, c, d), mob = w < 760;
  const db = { rows: [] };
  const { ctx, page } = await newPage(browser, db, { width: w, height: h });
  page.setDefaultTimeout(12000);
  const sh = (n) => shot(page, `${n}-${w}`);
  const click = (sel) => lkClick(page, sel);
  const see = async (sel) => page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
  const entry = mob ? '#cmp-pn .cmp-card.is-open' : '.cmp-card.is-open';   /* #776：スマホはパネルの「辞書」のカード */
  const chipOf = (root, t) => `${root} [data-chip="cand"] .cmp-lk-t:has-text("${t}")`;
  const runBtn = '[data-lk="run-token"]';
  const entryChips = () => page.$$eval(LK + '.cmp-lk-chips .cmp-lk-chip', (a) => a.map((x) => x.textContent.normalize('NFC') + (x.classList.contains('on') ? '*' : '')));
  /* 本文の語を選び、カードの候補が出るまで待つ */
  const openWord = async (place, vid) => {
    await page.goto(base + place); await wsReady(page);
    const tid = await page.evaluate((v) => { window.__compare.selectToken(v); return String(Number(window.__compare.state.byVid.get(v).tokenId)); }, vid);
    /* スマホは、カードが出ていなければ語を押して出す（出る途中に押すと閉じるので、少し待ってから確かめ直す） */
    for (let i = 0; mob && i < 5; i++) { await page.waitForTimeout(600); if (await vis(page, entry)) break; await tap(page, `#cmp-main > .cmp-pane [data-token-id="${tid}"]`); }
    /* #771：カードに条件のチップは無く、「用例を調べる」1つ。条件は、押した先で1問ずつ答える（#946） */
    if (!mob) await pcTab(page, 'dict');
    await page.waitForFunction(([e, b]) => !!document.querySelector(`${e} ${b}`), [entry, runBtn], { timeout: 20000 });
    await page.waitForTimeout(700);   /* 語義などが入ってカードが描き直されるのを待つ */
    ok('カードに条件のチップの列は無く、調べるボタンが1つ', (await page.$$(`${entry} .cmp-lk-chip`)).length === 0 && (await page.$$(`${entry} ${runBtn}`)).length === 1 && (await text(page, `${entry} ${runBtn}`)).replace(/\s*↗$/, '').trim() === '用例を調べる');
    /* #946：押すと最初の質問。この検証の数え直しに合わせて、始まりに入る語義（#949）を外し、範囲を「この書」にしてから関係の質問を開く */
    await openAsk(page);
    ok('最初の質問は「語」で、範囲は新約全体から始まる', (await stepOf(page)) === 'word' && /^新約全体/.test(await say(page)), await say(page));
    await answer(page, 'sense', []); await answer(page, 'scope', 'book'); await askStep(page, 'rel');
  };
  const runEntry = () => page.waitForTimeout(300);
  const is = async (n, fn, books) => { await page.waitForTimeout(200); const g = await count(page), e = countBy(books || ['JHN'], fn); ok(n, g === e, `画面 ${g}／数え直し ${e}`); return g; };
  const setSel = async (k, v) => { await page.selectOption(LK + `[data-slot="rel"] [data-rl="${k}"]`, v); await page.waitForTimeout(250); };
  try {
    /* R1 代表例1：補語の形違い。πιστεύω（ヨハネ 3:36 εἰς τὸν υἱόν は分詞なので、2:11 の定形で） */
    await openWord('/prep/jhn/2-11-12', VID.pis);
    let c = await entryChips();
    ok('R1 この箇所の関係の候補が2件、先に出る。まだどれも選んでいない（πιστεύω：εἰς＋対格・主語）', c.length === 2 && c[0] === `前置詞句：${EIS}＋対格` && /^主語/.test(c[1]), c.join(' / '));
    await sh('01-entry');
    await tap(page, chipOf(LK + '.cmp-lk-chips', '前置詞句')); await page.waitForTimeout(200);
    await runEntry(); await count(page);
    ok('R1 元の節が結果に入る', /元の節/.test(await text(page, '#cmp-lookup')) || (await page.$$('.cmp-lk-r')).length >= 20);
    ok('R1 文・式に関係が出る', new RegExp(`「前置詞句：${EIS}＋対格」の関係がある`).test((await say(page)).normalize('NFC')) && (await fxv(page)).includes(`pp(prep = "${EIS}", case = accusative)`), await say(page));
    await click('[data-lk="ask"][data-c="rel"]'); await page.waitForSelector(LK + '[data-slot="rel"] [data-rl="rel"]');
    await setSel('rel', 'obj'); await setSel('case', 'dative');
    await see(LK + '[data-slot="rel"]'); await sh('02-edit');
    ok('R5 横にはみ出さない（関係の質問）', !(await wide(page)));
    await is('R1 形を与格の相手に変える', (t) => L(t) === PIS && objCase(t, 'dative'));
    await askStep(page, 'rel'); await page.check(LK + '[data-slot="rel"] [data-rl="not"]');
    await is('R2 代表例2：この関係がない用例', (t) => L(t) === PIS && !!pc(t) && !objCase(t, 'dative'));
    ok('R2 チップと文と式で「ない」が分かる', /この関係がない：相手の語：与格/.test(await text(page, LK + '.cmp-lk-chips')) && /の関係がない/.test(await say(page)) && /NOT object\(case = dative\)/.test(await fxv(page)));
    await askStep(page, 'rel'); await page.uncheck(LK + '[data-slot="rel"] [data-rl="not"]'); await setSel('dist', '2');
    await is('R2 距離を足す（2語以内）', (t) => L(t) === PIS && heads(t, OBJ).some((x) => x.case === 'dative' && Math.abs(ORD.get(x.verseId) - ORD.get(t.verseId)) <= 2));
    await askStep(page, 'rel'); await setSel('dist', ''); await count(page);
    /* 記録まで通る */
    await see('.cmp-lk-r:nth-child(2)');
    await page.waitForFunction(() => { const b = document.querySelector('.cmp-lk-r:nth-child(2) [data-lk="rec"]'); return b && !b.disabled; });
    await page.click('.cmp-lk-r:nth-child(2) [data-lk="rec"]'); await saveSheet(page);
    await page.waitForFunction(() => /記録済み/.test(document.querySelector('.cmp-lk-r:nth-child(2) [data-lk="rec"]').textContent), null, { timeout: 8000 }).catch(() => {});
    ok('R1 記録まで通る（出典に関係が残る）', db.rows.length === 1 && /相手の語：与格/.test(db.rows[0].body) && db.rows[0].verse === 11, JSON.stringify(db.rows.map((r) => [r.book, r.chapter, r.verse, r.citation, r.body])));

    /* R1 代表例3：主語の指定（本文） */
    await openWord('/prep/jhn/3-16-18', 'n43003016003');
    c = await entryChips();
    ok('R1 ἠγάπησεν：主語（本文）の候補', c.includes(`主語（本文）：${TH}`), c.join(' / '));
    await tap(page, chipOf(LK + '.cmp-lk-chips', '相手の語：対格')); await page.waitForTimeout(300);
    await tap(page, chipOf(LK + '.cmp-lk-chips', '主語（本文）')); await page.waitForTimeout(300);
    c = await entryChips();
    ok('R1 主語と相手の語は両方入る（#751 で「入れ替わる」から変更）', c.includes(`主語（本文）：${TH}*`) && c.includes('相手の語：対格*'), c.join(' / '));
    await tap(page, chipOf(LK + '.cmp-lk-chips', '相手の語：対格')); await page.waitForTimeout(300);   /* 相手の語を外し、主語だけにする */
    await runEntry(); await count(page);
    await is('R3 主語が神（本文）', (t) => L(t) === AGA && subjIn(t, TH));
    ok('R3 どの出所で数えたかの注記', /主語は「本文」で数えます/.test(await text(page, '#cmp-lookup')));
    await click('[data-lk="ask"][data-c="rel"]'); await page.waitForSelector(LK + '[data-rl="src"]');
    await page.check(LK + '[data-rl="src"][value="both"]');
    await see(LK + '[data-slot="rel"]'); await sh('03-source');
    await is('R3 両方（注記含む）', (t) => L(t) === AGA && (subjIn(t, TH) || note(t, TH)));
    ok('R3 チップ・文・式で区別できる（注記含む）', new RegExp(`主語（注記含む）：${TH}`).test((await text(page, LK + '.cmp-lk-chips')).normalize('NFC')) && /主語（注記含む）/.test(await say(page)) && /source = both/.test(await fxv(page)));
    await askStep(page, 'rel');
    await page.fill(LK + '[data-slot="rel"] [data-lk-rword] input', 'ιησους'); await page.press(LK + '[data-slot="rel"] [data-lk-rword] input', 'Enter');
    await page.waitForSelector(LK + '[data-slot="rel"] [data-lk-rsugg] [data-lk="rel-word"]', { timeout: 20000 });
    await click('[data-slot="rel"] [data-lk-rsugg] [data-lk="rel-word"]');
    await is('R3 相手の語を選び直す（Ἰησοῦς）', (t) => L(t) === AGA && (subjIn(t, IES) || note(t, IES)));

    /* R3 注記の主語の節：最初から「注記のみ」。その節自身が結果に入る */
    await openWord('/prep/jhn/3-16-18', VID.edo);
    c = await entryChips();
    ok('R3 ἔδωκεν：主語は「注記のみ」で出る', c.some((x) => x === `主語（注記のみ）：${TH}`), c.join(' / '));
    await tap(page, chipOf(LK + '.cmp-lk-chips', '主語（注記のみ）'));
    await runEntry(); await count(page);
    ok('R3 その節自身が結果に入る', /元の節/.test(await text(page, '#cmp-lookup')));
    await sh('04-note');

    /* R1 代表例4：名詞に属格が付く */
    await openWord('/prep/jhn/10-34-36', VID.log);
    c = await entryChips();
    ok('R1 λόγος：属格が付く の候補', c.some((x) => new RegExp(`属格が付く：${TH}`).test(x)), c.join(' / '));
    await tap(page, chipOf(LK + '.cmp-lk-chips', '属格が付く'));
    await runEntry(); await count(page);
    await change(page, 'scope', 'nt');
    await is('R1 λόγος＋θεοῦ（新約全体）', (t) => L(t) === LOG && genOf(t, TH), SR.NT);

    /* R3 0件：どの出所で数えたか＋ほかの出所の件数 */
    const write = async (v) => { if (!(await page.$eval(LK + '.cmp-lk-fx', (e) => e.open))) await click('.cmp-lk-fx summary'); await page.fill(LK + '[data-lk-fxt]', v); await click('[data-lk-fxform] button[type="submit"]'); await page.waitForTimeout(400); };
    await write(`lemma = "${'μένω'.normalize('NFC')}" AND subject(lemma = "${IES}", source = text)\nIN JHN`);
    const zero = await text(page, '#cmp-lookup');
    ok('R3 0件のとき、出所と、ほかの出所の件数が出る', /当たる節はありません。主語は「本文」で数えました/.test(zero) && /出所を「注記のみ」にする/.test(zero) && /出所を「両方」にする/.test(zero), (await text(page, LK + '.cmp-lk-items')).replace(/\n/g, ' '));
    await see('[data-lk="rel-src"]'); await sh('05-zero');
    ok('R5 横にはみ出さない（0件）', !(await wide(page)));
    await click('[data-lk="rel-src"][data-c="note"]');
    await is('R3 押すと、その出所で数え直す', (t) => L(t) === 'μένω'.normalize('NFC') && note(t, IES));

    /* R4 式 → 入れ子のチップ → 式。注記が分かれる語 */
    await write(`lemma = "${PIS}" AND (object(case = dative) OR pp(prep = "${EIS}", case = accusative)) AND NOT subject(lemma = "${IES}", source = both)\nIN NT`);
    const f0 = await fxv(page);
    ok('R4 「与格 または εἰς＋対格」が式からチップになる', (await page.$$(LK + '.cmp-lk-g')).length === 2 && /この関係がない：主語（注記含む）/.test(await text(page, LK + '.cmp-lk-tree')), (await text(page, LK + '.cmp-lk-tree')).replace(/\n/g, ' '));
    await see('[data-lk-say]'); await sh('06-tree');
    await click('[data-lk="x-sel"][data-p="1.1"]'); await click('[data-lk="x-set"]');
    await page.waitForSelector(LK + '[data-lk-x] [data-rl="case"]');
    await page.selectOption(LK + '[data-lk-x] [data-rl="rel"]', 'obj'); await page.waitForTimeout(200);
    await page.selectOption(LK + '[data-lk-x] [data-rl="case"]', 'accusative'); await page.waitForTimeout(200);
    await click('[data-lk="x-rel"]'); await page.waitForTimeout(400);
    ok('R4 入れ子のチップでも関係を変えられる', (await fxv(page)) === f0.replace(`pp(prep = "${EIS}", case = accusative)`, 'object(case = accusative)'), await fxv(page));
    ok('R5 横にはみ出さない（入れ子）', !(await wide(page)));
    await write(`subject(lemma = "${'ἄνθρωπος'.normalize('NFC')}", source = note)\nIN MAT`);
    ok('R3 注記が分かれる語は、分けて知らせる', /主語の注記が2通りに分かれている語です/.test(await text(page, LK + '[data-lk-split]')), await text(page, LK + '[data-lk-split]'));
    await write(`lemma = "${LOG}" AND object(case = dative)`);
    ok('R4 品詞の合わない関係は、日本語で止まる', /動詞の条件/.test(await text(page, LK + '.cmp-lk-fxerr')));

    /* R4 保存 → 再読み込み */
    await write(`lemma = "${LEG}" AND NOT subject(lemma = "${IES}", source = text)\nIN JHN`);
    const saved = await fxv(page);
    await click('[data-lk="pin"]'); await page.goto(base + '/prep/jhn/3-3-5'); await wsReady(page);   /* 同じ語（λέγω）のある箇所で開く（#918：当て直す先は開いた語） */
    await openLookup(page); await enterLookup(page, LEG); await click('[data-lk="run-item"]');
    await is('R4 保存した関係の条件が残る', (t) => L(t) === LEG && args(t, ['SUBJECT']).length > 0 && !subjIn(t, IES));
    ok('R4 式も同じ', (await fxv(page)) === saved, await fxv(page));
    ok('R5 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).slice(0, 2).join(' | '));
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 700)); await shot(page, 'error-' + w); }
  await ctx.close();
}
/* 関係の索引だけが読めないとき */
async function broken(browser, base) {
  const { ctx, page } = await newPage(browser, { rows: [] }, { width: 390, height: 844 }, { ctx: { serviceWorkers: 'block' } });
  try {
    let down = true;
    await page.route('**/assets/data/lookup/rel/REV.json', (r) => (down ? r.abort() : r.continue()));
    await page.goto(base + '/prep/jhn/3-16-18#t=16.3'); await wsReady(page);
    await openLookup(page);
    await runSel(page);
    await page.waitForSelector('[data-lk="retry"]', { timeout: 20000 });
    check('R6 関係の索引が1書でも欠けたら、件数を出さずに理由を出す', /読み込めません/.test(await text(page, '#cmp-lookup')) && !(await page.$('.cmp-lk-count')));
    down = false; await page.click('[data-lk="retry"]');
    check('R6 もう一度で実行できる', /節/.test(await count(page)));
  } catch (e) { check('R6 流れの途中で止まった', false, String(e.stack || e).slice(0, 300)); }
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
