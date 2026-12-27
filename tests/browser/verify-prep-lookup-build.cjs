#!/usr/bin/env node
/**
 * verify-prep-lookup-build.cjs — FishGate 段階4b：探し方の自由な組み立てと保存の仕上げ（キュー #742）のブラウザ検証
 *
 * 配信・Supabase の模擬・件数の数え直しは verify-prep-lookup.cjs（#739）と同じ。390・375・1280px で同じ流れを通す：
 *   B1. 語を選んでいなくても「調べる」から組み立ての画面に入れる。条件が無いうちは押せない
 *   B2. 「何を」：形・役割・語・語義・意味領域（一覧から）・本文の違いを付け外しでき、日本語の文 → チップ → 検索式の順に出る
 *   B3. 「どの範囲で」：4つの範囲と、著者を選ぶ
 *   B4. 実行：件数は実測どおり、緩め方の段も実測どおり。行から比べる・記録する・元の箇所と語へ戻る
 *   B5. 「どう並べる」：分布（書ごと・章ごと。押すとその節の行）・件数
 *   B6. 保存：名前なし・名前つき・並べ替え・消す（取り消せる）。再読み込みの後も残る
 *   B7. #739 で保存した一覧（ord なし）がそのまま読める
 *   B8. 旧約の箇所：著者を選ぶか新約全体で実行できる
 *   B9. 語のカードの入口は変わらない・横にはみ出さない・エラーなし
 *
 * 実行：node tests/browser/verify-prep-lookup-build.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { openLookup, closeLookup, openCond, openFold, lkClick, DT } = require('./lib/prep-mobile-nav.cjs');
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
const count = async (page) => { const c = await page.waitForSelector('#cmp-lookup .cmp-lk-count b', { timeout: 20000 }).then((h) => h.textContent()); await openCond(page); return c; };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const st = (page) => page.evaluate(() => { const s = window.__compare.state; return { ref: `${s.ref.book} ${s.ref.ch}:${s.ref.from}-${s.ref.to}`, sel: s.selVid, look: s.look, back: s.linkBack && s.linkBack.label, units: window.__compare.visibleUnits() }; });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || [...document.querySelectorAll('#cmp-lookup')].some((e) => !e.hidden && e.scrollWidth > e.clientWidth + 1));


const LK = '#cmp-lookup ';
const say = (page) => text(page, '[data-lk-say]');
const PAUL = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/lookup/nt.json'), 'utf8')).meta.authors.find((a) => a.id === 'paul').books;

async function flow(browser, base, w, h) {
  const mob = w < 760;
  const ok = (n, c, d) => check(`[${w}] ${n}`, c, d);
  const db = { rows: [] };
  const { ctx, page } = await newPage(browser, db, { width: w, height: h });
  page.setDefaultTimeout(12000);
  const sh = (n) => shot(page, `${n}-${w}`);
  const click = (sel) => lkClick(page, sel);
  const openRow = async (n) => { if (mob) { await click(`.cmp-lk-r:nth-child(${n}) [data-lk="peek"]`); await click('[data-lk="read"]'); } else await click(`.cmp-lk-r:nth-child(${n}) [data-lk="open"]`); await page.waitForTimeout(300); await wsReady(page); };   /* #777：スマホはプレビューから */
  const chip = (c) => `[data-chip="${c}"]`;
  const HM = mob ? DT : LK;   /* #903：スマホ幅の一覧は辞書タブの上部（「保存した探し方」を開く） */
  const items = async () => { if (mob) await openFold(page, 'pins'); return page.$$eval(HM + (mob ? '.cmp-lk-item .cmp-lk-run' : '.cmp-lk-item:has([data-lk="rename"], [data-lk-name]) .cmp-lk-run'), (a) => a.map((x) => x.innerText.split('\n')[0].normalize('NFC'))); };
  try {
    /* B7：#739 の形で保存した2件（新しい順） */
    const old = (id, lemma, at, name) => ({ id, at, pin: true, name, q: { lemma, strong: '', sense: null, form: null, role: null, dom: null, on: { word: true, sense: false, form: false, role: false, dom: false, na28: false }, scope: 'nt' } });
    await ctx.addInitScript((v) => { if (!localStorage.getItem('prep_lookup_v1')) localStorage.setItem('prep_lookup_v1', v); }, JSON.stringify({ v: 1, list: [old('a', 'ἀγάπη'.normalize('NFC'), 1000, '愛の語'), old('b', WORD, 2000, '')] }));
    await page.goto(base + '/prep/jhn/1-1-5'); await wsReady(page);
    await openLookup(page);
    await page.waitForSelector(HM + '[data-lk="build"]');
    ok('B7 #739 で保存した一覧が、それまでの並びで読める', JSON.stringify(await items()) === JSON.stringify([WORD + '／新約全体', '愛の語']), JSON.stringify(await items()));
    await sh('01-home');

    await click('[data-lk="build"]');
    ok('B1 条件が無いうちは押せない', await page.$eval(LK + '[data-lk="run-build"]', (b) => b.disabled) && /まだ条件がありません/.test(await say(page)));
    await sh('02-build-empty');
    await click('[data-lk="edit"][data-c="sense"]');
    await page.waitForFunction(() => /先に「語」/.test(document.querySelector('[data-lk-edit]').textContent));
    ok('B2 語義は先に語を選ぶよう案内する', true);

    /* 語なし：形＋役割（#771：最初の範囲は「この箇所」。数え直しは「この書」で行う） */
    ok('B1 最初の範囲は「この箇所」', (await page.getAttribute(LK + '[data-lk="scope"][data-c="here"]', 'aria-pressed')) === 'true');
    await click('[data-lk="scope"][data-c="book"]'); await page.waitForTimeout(150);
    await click('[data-lk="edit"][data-c="form"]');
    await page.selectOption('[data-lk-form="class"]', 'noun'); await page.waitForSelector('[data-lk-form="case"]');
    await page.waitForTimeout(150);
    await page.selectOption('[data-lk-form="case"]', 'dative'); await page.waitForTimeout(150);
    await click('[data-lk="edit"][data-c="role"]');
    await page.check(LK + 'input[value="io"]'); await page.waitForTimeout(150);
    ok('B2 日本語の文', (await say(page)) === 'この書（ヨハネの福音書）から、形が「名詞・与格」、役割が「間接目的語」の語を含む節を探します。', await say(page));
    const order = await page.evaluate(() => { const y = (s) => document.querySelector('#cmp-lookup ' + s).getBoundingClientRect().top; return [y('[data-lk-say]'), y('[data-chip="form"]'), y('.cmp-lk-fx')]; });
    ok('B2 文 → チップ → 検索式の順。検索式は閉じている', order[0] < order[1] && order[1] < order[2] && !(await page.$eval(LK + '.cmp-lk-fx', (e) => e.open)));
    await click('[data-lk="run-build"]');
    const form1 = countBy(['JHN'], (t) => t.class === 'noun' && t.case === 'dative' && t.role === 'io');
    ok('B4 語なしの条件：件数は実測どおり', (await count(page)) === form1, `${await count(page)}／${form1}`);

    /* 組み立てに戻る → 語を足す（活用しない見出し語の検索）・範囲を著者に */
    await click('[data-lk="home"]'); await click('[data-lk="build"]');
    ok('B1 組み立ては続きから開ける', /間接目的語/.test(await say(page)));
    await click(`${chip('role')} [data-lk="toggle"]`); await click(`${chip('form')} [data-lk="toggle"]`);
    ok('B2 チップで外せる（値は残る）', /まだ条件がありません/.test(await say(page)) && /名詞・与格/.test(await text(page, LK + chip('form'))));
    await click('[data-lk="edit"][data-c="word"]');
    await page.fill('[data-lk-word] input', '命');
    await page.press('[data-lk-word] input', 'Enter');
    await page.waitForSelector('[data-lk="pick-word"]', { timeout: 20000 });
    await sh('03-build-word');
    await page.fill('[data-lk-word] input', 'ζωη'); await page.press('[data-lk-word] input', 'Enter');
    await page.waitForFunction(() => /G2222/.test((document.querySelector('[data-lk="pick-word"]') || {}).textContent || ''));
    await click('[data-lk="pick-word"]');
    ok('B2 語を選ぶと文に入る', (await say(page)).normalize('NFC') === `この書（ヨハネの福音書）から、「${WORD}」を含む節を探します。`, await say(page));
    await click('[data-lk="edit"][data-c="sense"]');
    await page.check(LK + 'input[value="1"]'); await page.waitForTimeout(150);
    ok('B2 語義を選べる', /（語義 1：/.test(await say(page)), await say(page));
    ok('B3 範囲は4つ', (await page.$$(LK + '[data-lk="scope"]')).length === 4);
    await click(`${chip('author')} [data-lk="edit"]`);
    await click('input[value="paul"]'); await page.waitForTimeout(150);
    ok('B3 著者を選べる', /^パウロの書から、/.test(await say(page)) && /著者：パウロ/.test(await text(page, LK + chip('author'))), await say(page));
    await page.$eval('#cmp-lookup', (e) => { e.scrollTop = 0; });
    await sh('04-build-ready');
    await click('[data-lk="run-build"]');
    const exp = countWord(PAUL, { lemma: WORD, sense: ['G2222', '1'] });
    ok('B4 件数は実測どおり（著者を選ぶ）', (await count(page)) === exp, `${await count(page)}／${exp}`);
    const steps = await page.$$eval('.cmp-lk-step', (a) => a.map((x) => [x.querySelector('span').textContent, x.querySelector('b').textContent]));
    ok('B4 緩め方の段も実測どおり', steps.length === 2 && steps[0][1] === countWord(PAUL, { lemma: WORD }) && steps[1][1] === countWord(NT, { lemma: WORD }), JSON.stringify(steps));
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('.cmp-lk-r')]; return r.length && r.every((x) => x.querySelector('mark')); }, null, { timeout: 20000 });
    ok('B4 結果にも日本語の文', /^パウロの書から、/.test(await say(page)));
    await sh('05-result');

    /* 記録・比べる・戻る */
    const s0 = await st(page);
    await page.click('.cmp-lk-r:nth-child(2) [data-lk="rec"]'); await saveSheet(page);
    await page.waitForFunction(() => /記録済み/.test(document.querySelector('.cmp-lk-r:nth-child(2) [data-lk="rec"]').textContent), null, { timeout: 8000 }).catch(() => {});
    const rec = db.rows[0] || {};
    ok('B4 記録は元の箇所に入る', db.rows.length === 1 && rec.kind === 'search' && rec.book === 'JHN' && rec.chapter === 1 && /^調べる「.*著者：パウロ」/.test(rec.body), JSON.stringify([rec.book, rec.chapter, rec.verse, rec.citation, rec.body]));
    await openRow(2);
    let s = await st(page);
    const hit = await page.evaluate(() => { const x = window.__compare.state, t = x.byVid.get(x.selVid); return t && t.lemma; });
    ok('B4 1節ずつ比べる：その節・当たった語', !s.look && /^ROM /.test(s.ref) && String(hit).normalize('NFC') === WORD, JSON.stringify(s));
    await tap(page, '[data-act="link-back"]'); await page.waitForTimeout(300); await wsReady(page);
    s = await st(page);
    ok('B4 戻ると元の箇所・語の選択', s.ref === s0.ref && s.sel === s0.sel && !s.back, JSON.stringify(s));

    /* 並べ方 */
    await openLookup(page);
    if (await page.$(LK + '[data-lk="peek-off"]')) await click('[data-lk="peek-off"]');   /* #777：戻ると離れる前のプレビュー */
    if (await page.$(HM + '[data-lk="results"]')) await click('[data-lk="results"]');
    await count(page);
    await click('[data-lk="show"][data-c="dist"]');
    await page.waitForSelector('.cmp-lk-dr');
    const d = await page.$$eval('.cmp-lk-dr', (a) => a.map((x) => [x.dataset.c, x.querySelector('b').textContent]));
    ok('B5 分布（書ごと）は実測どおり', d.length > 1 && d.every(([b, c]) => c === countWord([b], { lemma: WORD, sense: ['G2222', '1'] })) && !(await page.$('.cmp-lk-r')), JSON.stringify(d));
    const bars = await page.$$eval('.cmp-lk-dr .cmp-adist-bar', (a) => [...new Set(a.map((x) => Math.round(x.getBoundingClientRect().width)))]);
    ok('B5 棒の全長はどの行も同じ（長さを比べられる）', bars.length === 1 && bars[0] > 60, bars.join());
    await page.$eval('.cmp-lk-dist', (e) => e.scrollIntoView({ block: 'center' }));
    await sh('06-dist');
    ok('B9 横にはみ出さない（分布）', !(await wide(page)));
    await click('[data-lk="only"][data-c="ROM"]');
    await page.waitForSelector('.cmp-lk-r');
    const only = await page.$$eval('.cmp-lk-r .cmp-lk-ref', (a) => a.map((x) => x.textContent));
    ok('B5 押すと、その書の節の行', only.length && only.every((x) => /^ローマ/.test(x)) && d.find((x) => x[0] === 'ROM')[1].startsWith(only.length + '節'), only.join('、').slice(0, 80));
    await openRow(1);
    const s3 = await st(page);
    ok('B5 分布から開いた行も、その節へ', `ローマ人への手紙 ${s3.ref.replace(/^ROM /, '').replace(/-.*/, '')}` === only[0] || only[0].endsWith(' ' + s3.ref.replace(/^ROM /, '').replace(/-.*/, '')), s3.ref + ' ' + only[0]);
    await tap(page, '[data-act="link-back"]'); await page.waitForTimeout(300); await wsReady(page);
    await openLookup(page);
    if (await page.$(LK + '[data-lk="peek-off"]')) await click('[data-lk="peek-off"]');   /* #777 */
    if (await page.$(HM + '[data-lk="results"]')) await click('[data-lk="results"]');
    await click('[data-lk="only-off"]');
    ok('B5 分布に戻る', (await page.$$('.cmp-lk-dr')).length === d.length);
    await click('[data-lk="show"][data-c="count"]'); await page.waitForTimeout(150);
    ok('B5 件数だけ', (await count(page)) === exp && !(await page.$('.cmp-lk-r')) && !(await page.$('.cmp-lk-dr')) && (await page.$$('.cmp-lk-step')).length === 2);

    /* 保存：名前なし → 結果の画面で名前。別の探し方を名前なしで */
    await click('[data-lk="pin"]');
    ok('B6 名前なしで保存できる', /名前は付けなくても使えます/.test(await text(page, '#cmp-lookup')));
    await click('[data-lk="rename"]');
    await page.fill('[data-lk-name] input', 'パウロの命'); await page.click('[data-lk-name] button');
    ok('B6 結果の画面で名前を付けられる', /名前：パウロの命/.test(await text(page, '#cmp-lookup')));
    await click('[data-lk="home"]'); await click('[data-lk="build"]'); await click('[data-lk="build-clear"]');
    await click(`${chip('na28')} [data-lk="toggle"]`);
    await click('[data-lk="edit"][data-c="dom"]');
    await page.waitForSelector('[data-lk-dom="top"]');
    await page.selectOption('[data-lk-dom="top"]', '025');
    await page.waitForSelector('[data-lk-dom="sub"]');
    ok('B2 意味領域を一覧から選べる（領域の全体）', /意味の分類が「.+（全体）」の語を含む、本文の違いのある節/.test(await say(page)), await say(page));
    await page.waitForTimeout(150);
    await page.$eval('#cmp-lookup [data-lk-edit]', (e) => e.scrollIntoView({ block: 'center' }));
    await sh('07-build-domain');
    ok('B9 横にはみ出さない（意味領域）', !(await wide(page)));
    await click('[data-lk="scope"][data-c="nt"]'); await click('[data-lk="run-build"]');
    ok('B4 意味領域＋本文の違い', /節/.test(await count(page)), await count(page));
    await click('[data-lk="pin"]'); await click('[data-lk="home"]');
    let it = await items();
    ok('B6 保存した順（新しく保存したものが上）', it.length === 4 && /^意味の分類/.test(it[0]) && it[1] === 'パウロの命' && it[3] === '愛の語', JSON.stringify(it));
    const named = '.cmp-lk-item:has-text("パウロの命") ';
    await click(named + '[data-lk="up"]');
    ok('B6 上へ動かすと、フォーカスは同じ項目のボタンに残る', (await items())[0] === 'パウロの命' && await page.evaluate(() => document.activeElement.dataset.lk === 'down' && document.activeElement.closest('.cmp-lk-item').textContent.includes('パウロの命')));
    await click('.cmp-lk-item:has-text("愛の語") [data-lk="up"]');
    const want = await items();
    ok('B6 並べ替え', want[2] === '愛の語', JSON.stringify(want));
    await page.$eval(mob ? '.cmp-dt-ops' : '.cmp-lk-mv', (e) => e.closest('section').scrollIntoView({ block: 'start' }));
    await sh('08-saved');
    ok('B9 横にはみ出さない（一覧）', !(await wide(page)));
    await page.reload(); await wsReady(page);
    await openLookup(page); await page.waitForSelector(HM + (mob ? '[data-lk="fold"]' : '[data-lk="run-item"]'));
    ok('B6 再読み込みの後も、名前と順序が残る', JSON.stringify(await items()) === JSON.stringify(want), JSON.stringify(await items()));
    await click('.cmp-lk-item:has-text("愛の語") [data-lk="del"]');
    const n1 = (await items()).length;
    await page.click('.cmp-toast-b');
    ok('B6 消しても取り消せる（元の位置）', n1 === 3 && JSON.stringify(await items()) === JSON.stringify(want));
    await click('.cmp-lk-item:has-text("愛の語") [data-lk="del"]');
    await page.reload(); await wsReady(page);
    await openLookup(page); await page.waitForSelector(HM + (mob ? '[data-lk="fold"]' : '[data-lk="run-item"]'));
    ok('B6 消したものは再読み込みの後も戻らない', !(await items()).includes('愛の語') && (await items()).length === 3);
    await click(named + '[data-lk="run-item"]');
    ok('B6 保存した探し方は、並べ方ごと再実行できる', (await count(page)) === exp && !(await page.$('.cmp-lk-r')));

    /* 語を選ぶと、その語の組み立てに替わる（#739 の入口）。自由な組み立ては続きに残る */
    await click('[data-lk="home"]'); await click('[data-lk="build"]'); await click(`${chip('na28')} [data-lk="toggle"]`);
    await closeLookup(page);
    await page.evaluate(() => window.__compare.selectToken('n43001004004')); await page.waitForTimeout(300);
    const entry = mob ? '#cmp-pn .cmp-card.is-open' : '.cmp-card.is-open';   /* #776：スマホはパネルの「辞書」のカード */
    if (mob) await tap(page, `.cmp-pane [data-token-id="${await page.evaluate(() => { const x = window.__compare.state; return String(Number(x.byVid.get(x.selVid).tokenId)); })}"]`);
    await page.waitForSelector(`${entry} [data-lk="run-token"]`, { timeout: 20000 });   /* #771：カードの入口はボタン1つ */
    ok('B9 語のカードに自由な組み立ては出ない', !(await page.$(`${entry} [data-lk="build"], ${entry} [data-lk="show"]`)));
    await openLookup(page);
    if (!mob) await page.waitForSelector(LK + '[data-lk="run-sel"]');
    /* #871：スマホのボタンの名前は「条件を組み立てる」のまま。続きが残っていることは、開いて確かめる */
    if (mob) {   /* #903：本文で語を押すとその語の塊に戻る。組み立ては消えない */
      ok('B9 組み立ての途中で本文の語を押すと、その語の塊が出る', !!(await vis(page, `${entry} [data-lk="run-token"]`)) && !(await vis(page, LK + '[data-lk="run-build"]')) && (await text(page, HM + '[data-lk="build"]')) === '条件を組み立てる');
      await click('[data-lk="build"]');
      ok('B9 自由な組み立ては続きから開く', !!(await page.$(`${LK}${chip('na28')} [data-lk="toggle"][aria-pressed="true"]`)));
      await click('[data-lk="home"]');
    } else ok('B9 別の語を選んで戻ると、その語の組み立て', /続きを開く/.test(await text(page, LK + '[data-lk="build"]')));

    /* 旧約 */
    await page.goto(base + '/prep/gen/1-1-5'); await wsReady(page);
    await openLookup(page); await click('[data-lk="build"]');
    await click('[data-lk="edit"][data-c="role"]'); await page.check(LK + 'input[value="o2"]'); await page.waitForTimeout(150);
    ok('B8 旧約：最初は新約全体', /^新約全体から、/.test(await say(page)) && (await page.$$(LK + '[data-lk="scope"]')).length === 1, await say(page));
    await click('[data-lk="edit"][data-c="author"]'); await click('input[value="paul"]'); await page.waitForTimeout(150);
    await sh('09-ot');
    await click('[data-lk="run-build"]');
    ok('B8 旧約でも著者を選んで実行できる', (await count(page)) === countWord(PAUL, { role: 'o2' }), await count(page));
    ok('B9 横にはみ出さない（旧約）', !(await wide(page)));
    ok('B9 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).slice(0, 2).join(' | '));
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 500)); await shot(page, 'error-' + w); }
  await ctx.close();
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
