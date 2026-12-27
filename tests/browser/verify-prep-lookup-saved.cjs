#!/usr/bin/env node
/**
 * verify-prep-lookup-saved.cjs — FishGate 検索拡張5（キュー #752）：当て直し・保存した探し方のアカウント保存・検索式のコピーと貼り付け
 *
 * 390・375・1280px で同じ流れを通す（Supabase は模擬。db.saved が表 saved_lookups、db.table=false は「SQL の実行前」）：
 *   D1. SQL の実行前：端末の保存だけで動き、説明文もそのとおり。端末の保存は消えない
 *   D2. SQL の実行後に開くと、端末の保存分がアカウントに入り、1回だけ知らせる。最近の探し方は送らない
 *   D3. 当て直し：いまの語に差し替えて実行。元の保存は残る。合わない語は理由を出して止まる
 *   D4. 式をコピー → 貼り付けて調べる。読めない式は、日本語で箇所を示して止まり、直せば動く
 *   D5. 別の端末（別の context）に同じ一覧が出る。名前・消すが伝わる。消したものは戻らない
 *   D6. 保存に失敗しても端末に残り、つながると入る
 *   D7. 別のアカウントに替わると、前のアカウントの保存は出ない・送らない
 *   D8. 横にはみ出さない・ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-lookup-saved.cjs  （SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { mob: mobOf, openLookup, closeLookup, openCond, openFold, lkClick, DT } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInContext, STORAGE_KEY, sessionJson, SB, USER } = require('./lib/account-session.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const g = (s) => s.normalize('NFC');
const LOG = g('λόγος'), THE = g('θεός'), PIS = g('πιστεύω');
const LK = '#cmp-lookup ';

async function open(browser, base, db, vp, { local = null, user = USER } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' });
  if (user !== USER) await ctx.addInitScript(({ k, s }) => localStorage.setItem(k, s), { k: STORAGE_KEY, s: JSON.stringify({ ...JSON.parse(sessionJson()), user }) });
  await signInContext(ctx);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (route, status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
  await ctx.route(SB + '/rest/v1/saved_lookups*', (route) => {
    const req = route.request(), m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    db.calls.push(m);
    if (!db.table) return json(route, 404, { code: 'PGRST205', message: 'Could not find the table' });
    if (db.down) return json(route, 500, { message: 'x' });
    const mine = db.saved.filter((r) => r.user_id === user.id);
    if (m === 'GET') return json(route, 200, mine.sort((a, b) => a.ord - b.ord));
    if (m === 'DELETE') { const ids = new URL(req.url()).searchParams.get('id').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')); db.saved = db.saved.filter((r) => r.user_id !== user.id || !ids.includes(r.id)); return route.fulfill({ status: 204, headers: cors }); }
    for (const r of req.postDataJSON()) {
      if (r.user_id !== user.id) return json(route, 403, { message: 'rls' });
      const old = db.saved.find((x) => x.user_id === r.user_id && x.id === r.id);
      if (old) Object.assign(old, r); else db.saved.push({ created_at: new Date().toISOString(), ...r });
    }
    return route.fulfill({ status: 201, headers: cors });
  });
  await ctx.addInitScript((v) => {
    localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1');
    if (v && !localStorage.getItem('prep_lookup_v1')) localStorage.setItem('prep_lookup_v1', v);
    /* クリップボードは模擬（端末のものは使わない） */
    const c = { text: '', async writeText(t) { c.text = t; }, async readText() { return c.text; } };
    Object.defineProperty(navigator, 'clipboard', { value: c, configurable: true });
  }, local);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return { ctx, page };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(500));
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const look = async (page) => { await openLookup(page); await page.waitForFunction(([a, b]) => !!document.querySelector(a + '[data-lk-dest], ' + b + '[data-lk-dest], ' + b + '.cmp-lk-top'), [DT, LK]); };
/* #903：スマホ幅の一覧は辞書タブの上部（「保存した探し方」を開く） */
const home = async (page) => ((await mobOf(page)) ? DT : LK);
const count = async (page) => { const c = await page.waitForSelector(LK + '.cmp-lk-count b').then((h) => h.textContent()); await openCond(page); return c; };
const saved = async (page) => { const m = await mobOf(page); if (m && !(await openFold(page, 'pins'))) return []; return page.evaluate(([root, m]) => [...document.querySelectorAll(root + '.cmp-lk-item')].filter((x) => m || x.querySelector('[data-lk="rename"], [data-lk-name]')).map((x) => (x.querySelector('.cmp-lk-run b') || x.querySelector('.cmp-lk-run') || x).textContent.normalize('NFC')), [await home(page), m]); };
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#cmp-lookup, #cmp-pn .cmp-body')].some((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1));
const item = (name) => `.cmp-lk-item:has-text("${name}") `;
const pick = async (page, lemma) => { const v = await page.evaluate((l) => { const t = [...window.__compare.state.byVid.values()].find((x) => x.lemma.normalize('NFC') === l); if (t) window.__compare.selectToken(t.verseId); return !!t; }, lemma); if (!v) throw new Error('語が無い：' + lemma); await page.waitForTimeout(200); };
const Q = (lemma, more) => Object.assign({ lemma, strong: '', sense: null, form: null, role: null, rel: null, rel2: null, pol: null, dom: null, on: { word: true }, scope: 'book' }, more);
const LOCAL = JSON.stringify({ v: 1, list: [
  { id: 'a', at: 3000, pin: true, ord: 0, name: '与格の語', q: Q(LOG, { form: { case: 'dative' }, on: { word: true, form: true } }) },
  { id: 'b', at: 2000, pin: true, ord: 1, name: '信じる相手', q: Q(PIS, { rel: { rel: 'obj', case: 'dative' }, on: { word: true, rel: true } }) },
  { id: 'c', at: 1000, pin: false, name: '', q: Q(THE) },
] });

async function flow(browser, base, w, h) {
  const ok = (n, c, d) => check(`[${w}] ${n}`, c, d);
  const mob = w < 760, HM = mob ? DT : LK;   /* #871・#903：スマホは説明文と式の貼り付けを置かない */
  const db = { table: false, saved: [], calls: [], down: false }, vp = { width: w, height: h };
  const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`) }); };
  const all = [];
  let cur = null;
  try {
    /* D1：SQL の実行前 */
    const a = await open(browser, base, db, vp, { local: LOCAL }); all.push(a);
    const p = cur = a.page;
    await p.goto(base + '/prep/jhn/1-1-5'); await wsReady(p); await look(p);
    if (mob) ok('D1 SQL の実行前：説明文は出ない', !(await text(p, HM + '[data-lk-dest]')));
    else ok('D1 SQL の実行前：端末にだけ保存、と出る', await until(async () => (await text(p, LK + '[data-lk-dest]')) === '探し方はこの端末にだけ保存されます。'), await text(p, LK + '[data-lk-dest]'));
    ok('D1 端末の保存がそのまま使える', (await saved(p)).join() === '与格の語,信じる相手' && (mob || /語を選ぶと、保存した探し方をその語に当て直せます/.test(await text(p, '#cmp-lookup'))));
    await lkClick(p, item('与格の語') + '[data-lk="run-item"]');
    ok('D1 実行できる', /節/.test(await count(p)));

    /* D2：SQL の実行後 */
    db.table = true;
    await p.reload(); await wsReady(p); await look(p);
    ok('D2 端末の保存分がアカウントに入る', await until(() => db.saved.length === 2) && db.saved.every((r) => r.user_id === USER.id && /^[a-z0-9]{1,24}$/.test(r.id)) && db.saved.map((r) => r.name).sort().join() === ['与格の語', '信じる相手'].sort().join(), JSON.stringify(db.saved.map((r) => [r.id, r.name, r.ord])));
    ok('D2 1回だけ知らせる', await until(async () => /探し方2件を、アカウントに入れました/.test(await text(p, '#cmp-toast'))));
    if (!mob) ok('D2 説明文が、アカウントに保存に変わる', await until(async () => /^保存した探し方は、アカウントに保存します。.*最近の探し方は、この端末にだけ/.test(await text(p, LK + '[data-lk-dest]'))));
    ok('D2 聖書本文は送らない', !/[Ͱ-Ͽἀ-῿]{2,} [Ͱ-Ͽἀ-῿]{2,}/.test(JSON.stringify(db.saved)));

    /* D3：当て直し（θεός を選ぶ） */
    await closeLookup(p);
    await pick(p, THE); await look(p);
    if (mob) { await openFold(p, 'pins'); await p.waitForSelector('#cmp-pn .cmp-card.is-open [data-lk="run-token"]'); await p.click(DT + item('与格の語') + '[data-lk="more-item"]'); }
    await p.waitForSelector(HM + '[data-lk="reapply"]');
    if (!mob) await p.waitForSelector(LK + '[data-lk="run-sel"]');
    await p.$eval(HM + item('与格の語'), (e) => e.scrollIntoView({ block: 'center' }));
    await shot(p, '01-saved');
    ok('D8 横にはみ出さない（一覧）', !(await wide(p)));
    await lkClick(p, item('信じる相手') + '[data-lk="reapply"]');
    await p.waitForSelector(HM + '[data-lk-no]').catch(() => {});
    ok('D3 合わない語は、理由を出して止まる', /関係「相手の語」の条件を使っているため、名詞の「θεός」には当て直せません/.test((await text(p, HM + '[data-lk-no]')).normalize('NFC')), await text(p, HM + '[data-lk-no]'));
    await shot(p, '02-cannot');
    await lkClick(p, item('与格の語') + '[data-lk="reapply"]');
    const c1 = await count(p), from = g(await text(p, LK + '[data-lk-from]')), fx = g(await p.$eval('[data-lk-fxt]', (e) => e.value));
    ok('D3 中心の語だけを替えて実行', fx === `lemma = "${THE}" AND case = dative\nIN JHN` && /^\d+節/.test(c1), fx.replace('\n', ' ') + ' ' + c1);
    ok('D3 何をしたかが出る', from === `保存した探し方「与格の語」の語を、${THE} に替えて調べています。元の保存はそのままです。`, from);
    await shot(p, '03-reapplied');
    ok('D8 横にはみ出さない（結果）', !(await wide(p)));

    /* D4：コピーと貼り付け */
    await p.click(LK + '.cmp-lk-fx summary');
    await lkClick(p, '[data-lk="fx-copy"]');
    ok('D4 式をコピー', g(await p.evaluate(() => navigator.clipboard.text)) === fx && /検索式をコピーしました/.test(await text(p, '#cmp-toast')));
    await shot(p, '04-copy');
    await lkClick(p, '[data-lk="home"]');
    ok('D3 元の保存は残る（語も名前もそのまま）', (await saved(p)).join() === '与格の語,信じる相手' && g(await text(p, HM + item('与格の語'))).includes(LOG) && db.saved.length === 2);
    /* スマホ（#871）は「条件を組み立てる」の画面の式の欄に貼る。PC は一覧の貼り付けの欄 */
    const box = mob ? '[data-lk-fxt]' : '[data-lk-pxt]', send = mob ? '[data-lk-fxform] [type="submit"]' : '[data-lk-pxform] [type="submit"]';
    if (mob) {
      ok('D4 スマホの一覧に貼り付けの欄は無い', !(await p.$(HM + '.is-paste')));
      await lkClick(p, '[data-lk="build"]');
      if (!(await p.$eval(LK + '.cmp-lk-fx', (e) => e.open))) await p.click(LK + '.cmp-lk-fx summary');
      await p.fill(box, fx.replace('dative', 'dativ'));
    } else {
      await p.click(LK + '.is-paste summary');
      await lkClick(p, '[data-lk="px-paste"]');
      ok('D4 貼り付けボタンで欄に入る', await until(async () => g(await p.$eval(box, (e) => e.value)) === fx));
      await p.fill(box, fx.replace('dative', 'dativ'));
    }
    await p.click(send);
    await p.waitForSelector(LK + '.cmp-lk-fxerr');
    ok('D4 読めない式は、日本語で箇所を示して止まる', /格に「dativ」は書けません/.test(await text(p, '.cmp-lk-fxerr')) && (await text(p, '.cmp-lk-fxerr mark')) === 'dativ' && !(await p.$(LK + '.cmp-lk-count')) && await p.$eval(box, (e) => e.value.slice(e.selectionStart, e.selectionEnd) === 'dativ'));
    await shot(p, '05-paste-error');
    ok('D8 横にはみ出さない（貼り付け）', !(await wide(p)));
    await p.fill(box, fx);
    await p.click(send);
    if (mob) await lkClick(p, '[data-lk="run-build"]');
    ok('D4 直すと、コピー元と同じ結果になる', (await count(p)) === c1, c1);

    /* D5：別の端末 */
    const b = await open(browser, base, db, vp); all.push(b);
    const q = cur = b.page;
    await q.goto(base + '/prep/rom/8-1-5'); await wsReady(q); await look(q);
    ok('D5 別の端末にも、同じ名前・順で出る', await until(async () => (await saved(q)).join() === '与格の語,信じる相手'), (await saved(q)).join());
    ok('D5 別の端末では、取り込みの知らせは出ない', !/アカウントに入れました/.test(await text(q, '#cmp-toast')));
    await lkClick(q, item('与格の語') + '[data-lk="run-item"]');
    ok('D5 別の端末で実行できる（範囲はその端末の箇所）', /節/.test(await count(q)) && g(await q.$eval('[data-lk-fxt]', (e) => e.value)) === `lemma = "${LOG}" AND case = dative\nIN ROM`);
    await lkClick(q, '[data-lk="home"]');
    await lkClick(q, item('与格の語') + '[data-lk="rename"]');
    await q.fill('[data-lk-name] input', 'PCで変えた名前'); await q.click('[data-lk-name] button');
    ok('D5 名前の変更が伝わる', await until(() => db.saved.some((r) => r.name === 'PCで変えた名前')));
    await lkClick(q, item('信じる相手') + '[data-lk="del"]');
    ok('D5 消すと、アカウントからも消える', await until(() => db.saved.length === 1));
    await q.click('#cmp-toast .cmp-toast-b');
    ok('D5 取り消すと戻る', await until(() => db.saved.length === 2) && (await saved(q)).join() === 'PCで変えた名前,信じる相手', (await saved(q)).join());
    await lkClick(q, item('信じる相手') + '[data-lk="del"]');
    await until(() => db.saved.length === 1);
    cur = p;
    await p.reload(); await wsReady(p); await look(p);
    ok('D5 元の端末でも、名前が変わり、消したものは出ない・戻らない', await until(async () => (await saved(p)).join() === 'PCで変えた名前') && db.saved.length === 1, (await saved(p)).join());

    /* D6：保存先につながらない */
    db.down = true;
    await p.reload(); await wsReady(p); await look(p);
    ok('D6 つながらないときは、そのことを出す。一覧は残る', await until(async () => /いまはアカウントに保存できないため/.test(await text(p, HM + '[data-lk-dest]'))) && (await saved(p)).length === 1);
    if (mob) { await openFold(p, 'hist'); await p.click(DT + '[data-lk="more-item"]'); await p.click(DT + '[data-lk="pin"]'); }
    else await p.click(LK + '.cmp-lk-item:has([data-lk="pin"]:text("保存する")) [data-lk="pin"]');
    ok('D6 端末には保存できる', (await saved(p)).length === 2 && db.saved.length === 1);
    db.down = false;
    await p.reload(); await wsReady(p); await look(p);
    ok('D6 つながると、アカウントに入る', await until(() => db.saved.length === 2));

    /* D7：別のアカウント（同じ端末の控えを持つ） */
    await until(() => p.evaluate(() => JSON.parse(localStorage.getItem('prep_lookup_v1')).list.filter((x) => x.pin).every((x) => x.u)));   /* 送り終えた印が付くまで待つ */
    const store = await p.evaluate(() => localStorage.getItem('prep_lookup_v1'));
    const c = await open(browser, base, db, vp, { local: store, user: { ...USER, id: '99999999-2222-3333-4444-555555555555', email: 'other@example.com' } }); all.push(c);
    cur = c.page;
    const n = db.calls.length;
    await c.page.goto(base + '/prep/jhn/1-1-5'); await wsReady(c.page); await look(c.page);
    await until(() => db.calls.length > n); await c.page.waitForTimeout(500);
    ok('D7 別のアカウントには、前のアカウントの保存を出さない・送らない', (await saved(c.page)).length === 0 && db.saved.length === 2 && db.saved.every((r) => r.user_id === USER.id), (await saved(c.page)).join());
    ok('D8 ページのエラーなし', all.every((x) => !x.page.errors.length), all.flatMap((x) => x.page.errors).join(' | '));
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 700)); if (cur) await shot(cur, 'error'); }
  for (const x of all) await x.ctx.close();
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  await Promise.all([flow(browser, base, 390, 844), flow(browser, base, 375, 667), flow(browser, base, 1280, 900)]);
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
