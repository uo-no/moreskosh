#!/usr/bin/env node
/**
 * verify-prep-lookup-clause.cjs — FishGate：節の条件（キュー #751）のブラウザ検証
 *
 * 配信・Supabase の模擬は verify-prep-lookup-rel.cjs（#750）と同じ。件数は索引を通さず、本文データと構造から数え直す。390・375・1280px：
 *   C1. 語のカードで主語と相手の語を両方入れる → 用例 → 印の付いている範囲 → 記録
 *   C2. 相手の語を決める・節の肯定否定を足す
 *   C3. 注記の主語の節は最初から「注記のみ」。相手の語と組にしても出所の区別が残る。0件のときの出所
 *   C4. 片方だけの状態からもう片方を足す（「＋ 主語も指定」）　C5. 否定の節のカード
 *   C6. 式・入れ子のチップ・保存との往復　C7. 横にはみ出さない・エラーなし・節検索だけの画面が無い　C8. 否定の索引が欠けたとき
 *
 * 実行：node tests/browser/verify-prep-lookup-clause.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { pcTab, openLookup, openCond, enterLookup, lkClick, runSel } = require('./lib/prep-mobile-nav.cjs');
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
const countBy = (books, fn) => { const h = [...SR.tok.values()].filter((t) => (!books || books.includes(t.book)) && fn(t)); return `${new Set(h.map((t) => t.verseId.slice(0, 9))).size.toLocaleString('ja-JP')}節（${h.length.toLocaleString('ja-JP')}語）`; };

const vis = async (page, sel) => { for (const h of await page.$$(sel)) if (await h.isVisible()) return h; return null; };
const tap = async (page, sel) => { const h = await vis(page, sel); if (!h) throw new Error('見えない：' + sel); await h.click(); };
/* 件数。スマホ幅では、条件（1行の要約）も開いておく（#903） */
const count = async (page) => { const c = await page.waitForSelector('#cmp-lookup .cmp-lk-count b', { timeout: 20000 }).then((h) => h.textContent()); await openCond(page); return c; };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const st = (page) => page.evaluate(() => { const s = window.__compare.state; return { ref: `${s.ref.book} ${s.ref.ch}:${s.ref.from}-${s.ref.to}`, sel: s.selVid, look: s.look, back: s.linkBack && s.linkBack.label, units: window.__compare.visibleUnits() }; });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#cmp-lookup')].some((e) => !e.hidden && e.scrollWidth > e.clientWidth + 1));


const LK = '#cmp-lookup ';
const [TH, AGA, KOS, DID, APO, PIS, EIS, IES, MEN] = ['θεός', 'ἀγαπάω', 'κόσμος', 'δίδωμι', 'ἀποστέλλω', 'πιστεύω', 'εἰς', 'Ἰησοῦς', 'μένω'].map((x) => x.normalize('NFC'));
const say = (page) => text(page, '[data-lk-say]');
const fxv = (page) => page.$eval(LK + '[data-lk-fxt]', (e) => e.value.normalize('NFC'));
const find = (ref, l) => [...SR.tok.values()].find((t) => t.ref.startsWith(ref + '!') && L(t) === l).verseId;
const pol = (t) => SR.clausePolarity(SR.tokenNode.get(t.verseId));

async function flow(browser, base, w, h) {
  const ok = (n, c, d) => check(`[${w}] ${n}`, c, d), mob = w < 760;
  const db = { rows: [] };
  const { ctx, page } = await newPage(browser, db, { width: w, height: h });
  page.setDefaultTimeout(12000);
  const sh = (n) => shot(page, `${n}-${w}`);
  const click = (sel) => lkClick(page, sel);
  const see = async (sel) => page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
  const entry = mob ? '#cmp-pn .cmp-card.is-open' : '.cmp-card.is-open';   /* #776：スマホはパネルの「辞書」のカード */
  const runBtn = '[data-lk="run-token"]';
  const entryChips = () => page.$$eval(LK + '.cmp-lk-chips .cmp-lk-chip', (a) => a.map((x) => x.textContent.normalize('NFC') + (x.classList.contains('on') ? '*' : '')));
  const tapChip = async (t) => { await tap(page, `${LK}.cmp-lk-chips .cmp-lk-t:has-text("${t}")`); await page.waitForTimeout(300); };
  const chips = async () => (await page.$$eval(LK + '.cmp-lk-chip.on', (a) => a.map((x) => x.textContent.normalize('NFC')))).join(' / ');
  const openWord = async (place, vid) => {
    await page.goto(base + place); await wsReady(page);
    const tid = await page.evaluate((v) => { window.__compare.selectToken(v); return String(Number(window.__compare.state.byVid.get(v).tokenId)); }, vid);
    /* スマホは、カードが出ていなければ語を押して出す（出る途中に押すと閉じるので、少し待ってから確かめ直す） */
    for (let i = 0; mob && i < 5; i++) { await page.waitForTimeout(600); if (await vis(page, entry)) break; await tap(page, `#cmp-main > .cmp-pane [data-token-id="${tid}"]`); }
    /* #771：カードに条件のチップは無く、「この条件で調べる」1つ。条件は結果の画面のチップで見て、そこで足し引きする。
       最初の範囲は「この箇所」なので、この検証の数え直しに合わせて「この書」へ広げる */
    if (!mob) await pcTab(page, 'dict');
    await page.waitForFunction(([e, b]) => !!document.querySelector(`${e} ${b}`), [entry, runBtn], { timeout: 20000 });
    await page.waitForTimeout(700);   /* 語義などが入ってカードが描き直されるのを待つ */
    ok('カードに条件のチップの列は無く、調べるボタンが1つ', (await page.$$(`${entry} .cmp-lk-chip`)).length === 0 && (await page.$$(`${entry} ${runBtn}`)).length === 1 && (await text(page, `${entry} ${runBtn}`)).replace(/\s*↗$/, '').trim() === '用例を調べる');
    await tap(page, `${entry} ${runBtn}`); await count(page);
    ok('最初の範囲は「この箇所」', /^この箇所/.test(await say(page)), await say(page));
    await click('[data-lk="scope"][data-c="book"]'); await page.waitForTimeout(300); await count(page);
  };
  const runEntry = () => count(page);
  const senseOff = async () => { if (await page.$(LK + '[data-lk="toggle"][data-c="sense"][aria-pressed="true"]')) await click('[data-lk="toggle"][data-c="sense"]'); };
  const is = async (n, fn, books) => { await page.waitForTimeout(250); const g = await count(page), e = countBy(books || ['JHN'], fn).replace(/^0節（0語）$/, '0節'); ok(n, g === e, `画面 ${g}／数え直し ${e}`); };
  const write = async (v) => { if (!(await page.$eval(LK + '.cmp-lk-fx', (e) => e.open))) await click('.cmp-lk-fx summary'); await page.fill(LK + '[data-lk-fxt]', v); await click('[data-lk-fxform] button[type="submit"]'); await page.waitForTimeout(400); };
  try {
    /* C1 */
    await openWord('/prep/jhn/3-16-18', 'n43003016003');
    await tapChip('主語（本文）');
    let c = await entryChips();
    ok('C1 結果の画面で主語と相手の語が両方入る', c.includes(`主語（本文）：${TH}*`) && c.includes('相手の語：対格*'), c.join(' / '));
    await sh('01-entry');
    await runEntry(); await senseOff();
    const both = (t) => L(t) === AGA && subjIn(t, TH) && objCase(t, 'accusative');
    await is('C1 主語が神・相手の語が対格', both);
    ok('C1 元の節が結果に入る', /元の節/.test(await text(page, '#cmp-lookup')));
    ok('C1 文と式に両方が出る', /の関係があり、「相手の語：対格」の関係がある/.test(await say(page)) && (await fxv(page)).includes(`subject(lemma = "${TH}", source = text) AND object(case = accusative)`), await say(page));
    const agIn = [...SR.tok.values()].filter((t) => t.book === 'JHN' && L(t) === AGA), hasS = (t) => args(t, ['SUBJECT']).length > 0, hasO = (t) => args(t, OBJ).length > 0;
    const cover = await text(page, LK + '[data-lk-cover]');
    ok('C1 印の付いている範囲が実測で出る', cover.includes(`ほかの条件に当たる${agIn.length}語のうち、主語の語が本文にあるのは${agIn.filter(hasS).length}語、相手の語の印があるのは${agIn.filter(hasO).length}語、両方そろうのは${agIn.filter((t) => hasS(t) && hasO(t)).length}語`), cover);
    const lad = await text(page, LK + '.cmp-lk-ladder');
    ok('C1 緩め方で、どちらの関係を外すかが分かる', /関係（相手の語）を外す/.test(lad) && /関係（主語）を外す/.test(lad));
    await page.$eval('#cmp-lookup', (e) => { e.scrollTop = 0; }); await sh('02-result');
    ok('C7 横にはみ出さない（結果）', !(await wide(page)));
    await see('.cmp-lk-r:nth-child(1)');
    const rec = '.cmp-lk-r:has([data-lk="rec"]:not([disabled])) [data-lk="rec"]';
    await page.waitForSelector(rec); await page.click(rec); await saveSheet(page);
    await page.waitForFunction(() => /記録済み/.test(document.querySelector('#cmp-lookup').textContent), null, { timeout: 8000 }).catch(() => {});
    ok('C1 記録まで通る（出典に両方の条件が残る）', db.rows.length === 1 && /主語（本文）/.test(db.rows[0].body) && /相手の語：対格/.test(db.rows[0].body) && db.rows[0].verse === 16, JSON.stringify(db.rows.map((r) => [r.verse, r.citation, r.body])));

    /* C2 */
    await click('[data-lk="edit"][data-c="rel2"]'); await page.waitForSelector(LK + '[data-lk-edit] [data-rl="rel"]');
    ok('C2 2つ目の関係は、主語と組にできる種類だけを選べる', (await page.$$eval(LK + '[data-lk-edit] [data-rl="rel"] option', (a) => a.map((x) => x.value).join())) === ',obj,pp,comp');
    await click(`[data-lk="rel-word"][data-v="${KOS}"]`);
    await is('C2 相手の語を κόσμος に決める', (t) => both(t) && heads(t, OBJ).some((x) => L(x) === KOS && x.case === 'accusative'));
    await see(LK + '[data-lk-edit]'); await sh('03-edit');
    ok('C7 横にはみ出さない（変える欄）', !(await wide(page)));
    await click('[data-lk="rel-any"]'); await page.waitForTimeout(200);
    await click('[data-lk="edit"][data-c="rel2"]');
    await click('[data-lk="toggle"][data-c="pol"]');
    await is('C2 節：肯定を足す', (t) => both(t) && pol(t) === 'aff');
    await click('[data-lk="edit"][data-c="pol"]'); await page.check(LK + '[data-lk-edit] input[value="neg"]');
    await is('C2 節：否定に変える', (t) => both(t) && pol(t) === 'neg');
    ok('C2 チップ・文・式で否定が分かる', /節：否定/.test(await chips()) && /否定の節の中心にある/.test(await say(page)) && /clause = negative/.test(await fxv(page)), await say(page));
    ok('C2 何を否定と数えるかの説明', /疑問の οὐ・μή/.test(await text(page, '#cmp-lookup')));

    /* C3 */
    await openWord('/prep/jhn/3-16-18', find('JHN 3:16', DID));
    c = await entryChips();
    ok('C3 注記の主語の節は、最初から「注記のみ」のチップ', c.includes(`＋ 主語（注記のみ）：${TH}`) && !c.some((x) => /主語（本文）/.test(x)), c.join(' / '));
    await tapChip('主語（注記のみ）'); await runEntry(); await senseOff();
    const gave = (t, s) => L(t) === DID && s(t) && objCase(t, 'accusative');
    await is('C3 主語が神（注記のみ）・相手の語が対格', (t) => gave(t, (x) => note(x, TH)));
    ok('C3 その節自身が結果に入る', /元の節/.test(await text(page, '#cmp-lookup')));
    await sh('04-note');
    await click('[data-lk="edit"][data-c="rel"]'); await page.check(LK + '[data-rl="src"][value="both"]');
    await is('C3 出所を両方に変えても、相手の語は残る', (t) => gave(t, (x) => note(x, TH) || subjIn(x, TH)));
    ok('C3 チップ・文・式の全部で「注記含む」', /主語（注記含む）/.test(await chips()) && /主語（注記含む）/.test(await say(page)) && /source = both\) AND object/.test(await fxv(page)));
    await write(`lemma = "${MEN}" AND subject(lemma = "${IES}", source = text) AND pp(prep = "${'ἐν'.normalize('NFC')}")\nIN JHN`);
    const zero = await text(page, '#cmp-lookup');
    ok('C3 0件のとき、数えた出所と、ほかの出所の件数が出る', /当たる節はありません。主語は「本文」で数えました/.test(zero) && /出所を「注記のみ」にする/.test(zero) && /印が付いている範囲だけ/.test(zero), (await text(page, LK + '.cmp-lk-items')).replace(/\n/g, ' '));
    await see('[data-lk="rel-src"]'); await sh('05-zero');
    await click('[data-lk="rel-src"][data-c="note"]'); await page.waitForTimeout(300);
    ok('C3 押すと出所だけが変わる（前置詞句は残る）', /source = note\) AND pp\(/.test(await fxv(page)), await fxv(page));

    /* C4 */
    await write(`lemma = "${AGA}" AND object(case = accusative)\nIN JHN`);
    await click('[data-lk="edit"][data-c="rel2"]'); await page.waitForSelector(LK + '[data-lk-edit] [data-rl="rel"]');
    await page.selectOption(LK + '[data-lk-edit] [data-rl="rel"]', 'subj'); await page.waitForTimeout(300);
    ok('C4 「＋ 主語も指定」から主語を足せて、欄は主語のまま開いている', (await page.$$(LK + '[data-lk-edit] [data-rl="src"]')).length === 3 && /subject\(source = text\) AND object/.test(await fxv(page)), await fxv(page));
    await is('C4 主語の語があり、相手の語が対格', (t) => L(t) === AGA && args(t, ['SUBJECT']).length > 0 && objCase(t, 'accusative'));

    /* C5 */
    await openWord('/prep/jhn/3-16-18', find('JHN 3:17', APO));
    c = await entryChips();
    ok('C5 否定の節の語には「節：否定」が添えてある', c.includes('＋ 節：否定'), c.join(' / '));
    await tapChip('節：否定'); await runEntry(); await senseOff();
    if (await page.$(LK + '[data-lk="rel-cand"][aria-pressed="true"]')) for (const x of await page.$$eval(LK + '[data-lk="rel-cand"][aria-pressed="true"]', (a) => a.map((y) => y.dataset.c))) await click(`[data-lk="rel-cand"][data-c="${x}"]`);
    await is('C5 ἀποστέλλω の否定の節', (t) => L(t) === APO && pol(t) === 'neg');

    /* C6 */
    await write(`subject AND object AND complement\nIN JHN`);
    ok('C6 関係を3つ重ねた式は、日本語で止まる', /関係は2つまで/.test(await text(page, LK + '.cmp-lk-fxerr')));
    await write(`lemma = "${PIS}" AND subject AND (object(case = dative) OR pp(prep = "${EIS}", case = accusative)) AND NOT clause = negative\nIN NT`);
    ok('C6 入れ子のチップにも節の条件が出る', /ではない：節：否定/.test(await text(page, LK + '.cmp-lk-tree')), (await text(page, LK + '.cmp-lk-tree')).replace(/\n/g, ' '));
    const paths = await page.$$eval(LK + '.cmp-lk-tree .cmp-lk-chip [data-lk="x-sel"]', (a) => a.map((x) => x.dataset.p));
    await click(`[data-lk="x-sel"][data-p="${paths[paths.length - 1]}"]`); await click('[data-lk="x-set"]');
    await page.waitForSelector(LK + '[data-lk-x] [data-lk="x-val"][data-v="aff"]'); await click('[data-lk-x] [data-lk="x-val"][data-v="aff"]'); await page.waitForTimeout(400);
    ok('C6 入れ子のチップで値を変えられる', /NOT clause = affirmative/.test(await fxv(page)), await fxv(page));
    ok('C7 横にはみ出さない（入れ子）', !(await wide(page)));
    await write(`object(case = accusative) AND clause = negative AND subject(lemma = "${IES}", source = both) AND lemma = "${DID}"\nIN NT`);
    const saved = await fxv(page), n0 = await count(page);
    ok('C6 式の順が違っても、ふつうのチップに戻る', !(await page.$(LK + '.cmp-lk-tree')) && /主語（注記含む）.* \/ 相手の語：対格.* \/ 節：否定/.test(await chips()), await chips());
    await click('[data-lk="pin"]'); await page.reload(); await wsReady(page);
    await openLookup(page);
    ok('C7 節検索だけの画面・入口は増えていない', !/節検索/.test(await text(page, mob ? '#cmp-pn' : '.cmp-pane[data-insp]')));
    await enterLookup(page, DID); await click('[data-lk="run-item"]');
    ok('C6 保存した探し方が、同じ条件・同じ件数で動く', (await count(page)) === n0 && (await fxv(page)) === saved, n0 + ' ' + saved);
    ok('C7 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).slice(0, 2).join(' | '));
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 700)); await shot(page, 'error-' + w); }
  await ctx.close();
}
/* 否定の索引だけが読めないとき：関係の条件は使え、肯定否定を使うと理由が出る */
async function broken(browser, base) {
  const { ctx, page } = await newPage(browser, { rows: [] }, { width: 390, height: 844 }, { ctx: { serviceWorkers: 'block' } });
  try {
    let down = true;
    await page.route('**/assets/data/lookup/neg.json', (r) => (down ? r.abort() : r.continue()));
    await page.goto(base + '/prep/jhn/3-16-18#t=16.3'); await wsReady(page);
    await openLookup(page);
    await runSel(page);
    check('C8 否定の索引が無くても、関係の条件は使える', /節/.test(await count(page)));
    await lkClick(page, '[data-lk="edit"][data-c="pol"]'); await page.check(LK + '[data-lk-edit] input[value="neg"]');
    await page.waitForSelector('[data-lk="retry"]', { timeout: 20000 });
    check('C8 肯定否定を使うと、件数でなく理由を出す', /読み込めません/.test(await text(page, '#cmp-lookup')) && !(await page.$('.cmp-lk-count')));
    down = false; await page.click('[data-lk="retry"]');
    check('C8 もう一度で実行できる', /節/.test(await count(page)));
  } catch (e) { check('C8 流れの途中で止まった', false, String(e.stack || e).slice(0, 300)); }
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
