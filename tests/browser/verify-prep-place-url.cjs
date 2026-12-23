#!/usr/bin/env node
/**
 * verify-prep-place-url.cjs — FishGate のダッシュボード＋箇所URL作業台（キュー #643）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。行は RLS の後の「自分の行」を、アクセストークンごとに分けて返す）。
 *
 * 確かめること：
 *   A. 箇所URL：/prep/luk/1・/prep/luk/1-1・/prep/luk/1-1-2 がそれぞれの箇所で作業台を開き、画面内で箇所を移ると URL が追随する
 *   B. 章またぎ：/prep/luk/1-1-2-3 は始めの章（1:1–章末）で開き、章ごとのボタンで 2:1–3 へ移れる。その間 URL は章またぎのまま。
 *      集めたものは範囲の章すべてから引く（章ごとの件数）。箇所バーで別の範囲を開くと章またぎを解く
 *   C. 存在しない書名・範囲・逆向きの範囲は、壊れたページにせずダッシュボードへ戻る案内を出す
 *   D. その箇所の自分のメモ・集めたもの・訳文が作業台に出る。別アカウントでは他人のデータが出ない
 *   E. ダッシュボード：未ログインではログインの案内（データを読まない）。ログイン中は最近の備え（#671：記録と自分の訳文のある箇所を
 *      最近触った順に。訳文はアカウント分・端末内の分とも「自分の訳文あり」の印。最近見た箇所は出さない）・ご利用の状態・
 *      /account への導線。箇所入力（#671）で作業台へ。画面の詳細は verify-prep-dashboard.cjs
 *   F. 廃止：/prep/compare・/build/compare は作業台を配信しない（転送もしない）。他の書き換え（/privacy・/terms・/pdf・/search・
 *      /account・/* フォールバック）と /prep/sw.js の配信は壊れていない
 *   G. noindex：ダッシュボードと作業台に robots noindex。sitemap に /prep/dashboard・箇所URL が無い。利用者の目に触れる面に
 *      compare／比較表示 の名が無い（タイトル・ホーム画面名・画面内の名称）
 *   H. PC 幅とスマホ幅（390px）で横にはみ出さない。画面のエラー・CSP の拒否なし
 *   I. 白黒化と表記（#644）・グレー階調と --link（#645）：ダッシュボード・作業台・各案内が無彩色、タイトルとヘッダーに FishGate、BibleGreen のロゴ・リンクなし。
 *      共有 tokens.css と読書画面の緑は不変
 *   J. スマホ表示（#646）：ダッシュボードにも作業台と同じ下部ナビ（ホーム／本文／語／記録／検索。#671 で「集めたもの」から改称、#713 で検索を追加）。まだ箇所を開いていない端末では
 *      本文・語・集めたものは押せない印。作業台を開いた後は、最後に開いた箇所のその面へ移る。下部ナビは本文の最後の行を隠さず、
 *      無彩色。PC 幅では出さない
 *
 * 実行：node tests/browser/verify-prep-place-url.cjs  （SHOTS=<dir> で画面のスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openTab, closeTab } = require('./lib/prep-mobile-nav.cjs');
const http = require('http');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { STORAGE_KEY, USER, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
const PC = { width: 1280, height: 860 };
const SP = { width: 390, height: 844 };

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 利用者ごとの行（RLS の後の自分の行）。トークンで分ける */
const OWNER_B = { id: '99999999-8888-7777-6666-555555555555', aud: 'authenticated', role: 'authenticated', email: 'other@example.com', app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const T = (n) => new Date(Date.UTC(2026, 11, 10, 0, 0, n)).toISOString();
const DB = {
  'token-a': {
    collected: [
      { id: 'a1', kind: 'memo', book: 'LUK', chapter: 1, verse: 1, verse_end: 2, lemma: null, strong: null, sense_no: null, citation: null, body: 'Aのメモ：序文の宛先MARK643A', created_at: T(1), updated_at: T(1) },
      { id: 'a2', kind: 'word_card', book: 'LUK', chapter: 1, verse: 3, verse_end: null, lemma: 'καθεξῆς', strong: 'G2517', sense_no: null, citation: null, body: null, created_at: T(2), updated_at: T(2) },
      { id: 'a3', kind: 'translation', book: 'LUK', chapter: 2, verse: 1, verse_end: 2, lemma: null, strong: null, sense_no: null, citation: null, body: 'Aの訳文：そのころ勅令が出たMARK643T', created_at: T(3), updated_at: T(3) },
      { id: 'a4', kind: 'memo', book: 'LUK', chapter: 2, verse: 10, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: '範囲外のメモ', created_at: T(4), updated_at: T(4) },
      { id: 'a5', kind: 'memo', book: 'ROM', chapter: 8, verse: 28, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: 'ローマのメモ', created_at: T(5), updated_at: T(5) },
    ],
    viewed: [
      { id: 2, viewed_at: T(20), book: 'LUK', chapter: 2, verse: 1, lemma: 'δόγμα', strong: 'G1378', lane: 'text' },
      { id: 1, viewed_at: T(10), book: 'ROM', chapter: 8, verse: 28, lemma: 'ἀγαπάω', strong: 'G25', lane: 'text' },
    ],
    user: USER,
  },
  'token-b': {
    collected: [{ id: 'b1', kind: 'memo', book: 'LUK', chapter: 1, verse: 1, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: 'Bの私的なメモMARK643B', created_at: T(1), updated_at: T(1) }],
    viewed: [],
    user: OWNER_B,
  },
};
const session = (token, user) => {
  const now = Math.floor(Date.now() / 1000);
  return JSON.stringify({ access_token: token, refresh_token: 'r-' + token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user });
};

function mockSupabase(ctx, log) {
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const tok = String(req.headers()['authorization'] || '').replace(/^Bearer\s+/i, '');
    const me = DB[tok];
    log.push({ method: req.method(), path: u.pathname, search: u.search, tok });
    const p = u.pathname;
    if (p === '/auth/v1/user') return me ? json(200, me.user) : json(401, {});
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (!me) return json(401, { message: 'no session' });
    if (p === '/rest/v1/collected_items' && req.method() === 'GET') {
      const f = (k) => u.searchParams.getAll(k);
      let rows = me.collected.slice();
      for (const v of f('book')) if (v.startsWith('eq.')) rows = rows.filter((r) => r.book === v.slice(3));
      for (const v of f('chapter')) {
        const n = Number(v.slice(v.indexOf('.') + 1));
        if (v.startsWith('eq.')) rows = rows.filter((r) => r.chapter === n);
        if (v.startsWith('gte.')) rows = rows.filter((r) => r.chapter >= n);
        if (v.startsWith('lte.')) rows = rows.filter((r) => r.chapter <= n);
      }
      return json(200, rows);
    }
    if (p === '/rest/v1/viewed_items') return req.method() === 'GET' ? json(200, me.viewed) : route.fulfill({ status: 201, headers: cors });
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function open(browser, url, { vp, token, storage } = {}) {
  const ctx = await browser.newContext({ viewport: vp || PC });
  const log = [];
  await mockSupabase(ctx, log);
  const seed = {};
  if (token) { seed[STORAGE_KEY] = session(token, DB[token].user); seed.acct_last_used_v1 = String(Date.now()); seed.acct_last_touch_v1 = String(Date.now()); }
  Object.assign(seed, storage || {});
  await ctx.addInitScript((s) => {
    try { if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); } catch (_) { /* about:blank */ }
  }, seed);
  const page = await ctx.newPage();
  page.errors = []; page.csp = []; page.reqs = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/.test(t)) page.csp.push(t); });
  page.on('request', (r) => page.reqs.push(r.url()));
  const res = await page.goto(url);
  return { ctx, page, log, res };
}
const opened = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => true, () => false);
const refOf = (page) => page.evaluate(() => { const r = window.__compare.state.ref; return r ? `${r.book}.${r.ch}.${r.from}-${r.to}` : ''; });
const pathOf = (page) => new URL(page.url()).pathname;
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const robots = (page) => page.$eval('meta[name="robots"]', (m) => m.content).catch(() => '');
async function shot(page, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name) }); }
const httpGet = (base, p) => new Promise((res) => http.get(base + p, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: b })); }));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── A：箇所URL ───── */
  {
    const cases = [['/prep/luk/1', 'LUK.1.1-80', '/prep/luk/1'], ['/prep/luk/1-1', 'LUK.1.1-1', '/prep/luk/1-1'], ['/prep/luk/1-1-2', 'LUK.1.1-2', '/prep/luk/1-1-2'], ['/prep/1co/13-4-7/', '1CO.13.4-7', '/prep/1co/13-4-7']];
    for (const [u, want, wantPath] of cases) {
      const { ctx, page } = await open(browser, base + u, { token: 'token-a' });
      const ok = await opened(page);
      const r = ok ? await refOf(page) : '';
      check(`A ${u} は ${want} でワークスペースを開く（URL は ${wantPath}）`, ok && r === want && pathOf(page) === wantPath, `${r} ${pathOf(page)}`);
      if (u === '/prep/luk/1-1-2') {
        await page.selectOption('#cmp-vt', '4');
        await page.waitForFunction(() => window.__compare.state.ref.to === 4, null, { timeout: 15000 }).catch(() => {});
        check('A 箇所バーで終わりの節を 4 にすると、URL が /prep/luk/1-1-4 に追随する', pathOf(page) === '/prep/luk/1-1-4', pathOf(page));
        const h0 = await page.evaluate(() => history.length);
        await page.click('[data-act="next"]');
        await page.waitForFunction(() => window.__compare.state.ref.from === 5, null, { timeout: 15000 }).catch(() => {});
        check('A 次の範囲へ移ると URL も /prep/luk/1-5-8 に追随する（履歴は積まない）', pathOf(page) === '/prep/luk/1-5-8' && (await page.evaluate(() => history.length)) === h0, pathOf(page));
        await page.selectOption('#cmp-ch', '2');
        await page.waitForFunction(() => window.__compare.state.ref.ch === 2, null, { timeout: 15000 }).catch(() => {});
        check('A 章を替えると章のみの形 /prep/luk/2 になる', pathOf(page) === '/prep/luk/2', pathOf(page));
        check('A 箇所バーにダッシュボードへの導線（#660：上部左の FishGate）', (await page.getAttribute('#cmp-bar .cmp-brand', 'href')) === '/prep/dashboard');
        check('A タイトルは FishGate（compare の名が無い）', /^FishGate：/.test(await page.title()) && !/compare|比較/.test(await page.title()), await page.title());
        check('A ワークスペースに noindex', /noindex/.test(await robots(page)), await robots(page));
        check('A 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
        const deep = page.reqs.filter((u) => /^\/prep\/(?!sw\.js)[^?]*\.(json|js|css)(\?|$)/.test(new URL(u).pathname + '?'));   /* 先頭の /prep/ だけを見る（/app/prep/… は部品の正しい置き場、#646） */
        check('A 箇所URLの階層でも、データ・部品の取得は /prep/ の下にずれない（<base href="/">）', !deep.length, deep.slice(0, 3).join(' '));
        await shot(page, 'workbench-pc.png');
      }
      await ctx.close();
    }
    /* 旧約（自分の訳文だけの書）も箇所URLで開く */
    const ot = await open(browser, base + '/prep/gen/1-1-3', { token: 'token-a' });
    await ot.page.waitForFunction(() => window.__compare && window.__compare.state.ref, null, { timeout: 30000 }).catch(() => {});
    check('A 旧約 /prep/gen/1-1-3 も開く', (await refOf(ot.page)) === 'GEN.1.1-3' && pathOf(ot.page) === '/prep/gen/1-1-3', await refOf(ot.page));
    await ot.ctx.close();
  }

  /* ───── B・D：章またぎと、箇所に束ねた自分のデータ ───── */
  {
    const { ctx, page, log } = await open(browser, base + '/prep/luk/1-1-2-3', { token: 'token-a' });
    const ok = await opened(page);
    check('B /prep/luk/1-1-2-3 は始めの章（1:1–80）で開く', ok && (await refOf(page)) === 'LUK.1.1-80', await refOf(page).catch(() => ''));
    check('B URL は章またぎのパスのまま', pathOf(page) === '/prep/luk/1-1-2-3', pathOf(page));
    await page.waitForFunction(() => /この範囲の記録/.test((document.querySelector('#cmp-span') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
    const span = await page.$eval('#cmp-span', (e) => ({ hidden: e.hidden, text: e.textContent, btns: [...e.querySelectorAll('[data-span-ch]')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()) })).catch(() => null);
    check('B 章ごとのボタン（1章 1節–・2章 1–3節）が出る', span && !span.hidden && span.btns.length === 2 && /^1章 1節–/.test(span.btns[0]) && /^2章 1–3節/.test(span.btns[1]), JSON.stringify(span && span.btns));
    check('B 集めたものは範囲の章すべてから引く（1章2件＋2章1件＝3件。範囲外の2:10とローマは数えない）', span && /この範囲の記録：3件/.test(span.text) && /2$/.test(span.btns[0]) && /1$/.test(span.btns[1]), span && span.text);
    check('B 章をまたいで引く要求（chapter=gte.1&chapter=lte.2）', log.some((r) => r.path === '/rest/v1/collected_items' && /chapter=gte\.1/.test(r.search) && /chapter=lte\.2/.test(r.search)), '');
    await page.click('#cmp-span [data-span-ch="2"]');
    await page.waitForFunction(() => window.__compare.state.ref.ch === 2, null, { timeout: 20000 }).catch(() => {});
    await opened(page);
    check('B 「2章」で 2:1–3 を開き、URL は章またぎのまま', (await refOf(page)) === 'LUK.2.1-3' && pathOf(page) === '/prep/luk/1-1-2-3', `${await refOf(page)} ${pathOf(page)}`);
    /* D：その箇所の自分のデータ（集めたもの：インスペクタのタブ） */
    await openRecord(page);
    await page.waitForFunction(() => /MARK643T/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => {});
    const body = await page.textContent('body');
    check('D ワークスペースに、その箇所の自分の訳文（2:1–2）が出る', /MARK643T/.test(body), '');
    check('D 範囲外（2:10）のメモは出ない', !/範囲外のメモ/.test(body), '');
    await page.selectOption('#cmp-vt', '2');
    await page.waitForFunction(() => window.__compare.state.ref.to === 2, null, { timeout: 15000 }).catch(() => {});
    check('B 箇所バーで別の範囲を開くと章またぎを解き、URL は /prep/luk/2-1-2', pathOf(page) === '/prep/luk/2-1-2' && (await page.$eval('#cmp-span', (e) => e.hidden)), pathOf(page));
    check('B・D 画面のエラーなし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await shot(page, 'span-pc.png');
    await ctx.close();

    const a = await open(browser, base + '/prep/luk/1-1-3', { token: 'token-a' });
    await opened(a.page);
    await openRecord(a.page);
    await a.page.waitForFunction(() => /MARK643A/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => {});
    const ta = await a.page.textContent('body');
    check('D A さんのワークスペース（ルカ 1:1–3）に A さんのメモが出て、B さんのメモは出ない', /MARK643A/.test(ta) && !/MARK643B/.test(ta), '');
    await a.ctx.close();
    const b = await open(browser, base + '/prep/luk/1-1-3', { token: 'token-b' });
    await opened(b.page);
    await openRecord(b.page);
    await b.page.waitForFunction(() => /MARK643B/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => {});
    const tb = await b.page.textContent('body');
    check('D 同じ URL を B さんが開くと、B さんのメモだけが出る（A さんのものは出ない）', /MARK643B/.test(tb) && !/MARK643A/.test(tb) && !/MARK643T/.test(tb), '');
    await b.ctx.close();
  }

  /* ───── C：存在しない書名・範囲 ───── */
  {
    for (const u of ['/prep/xyz/1', '/prep/luk/99', '/prep/luk/1-100', '/prep/luk/1-5-3', '/prep/luk/2-1-1-3', '/prep/luk/1-1-2-99', '/prep/luk/abc', '/prep/LUK/1']) {
      const { ctx, page } = await open(browser, base + u, { token: 'token-a' });
      await page.waitForSelector('.cmp-gate', { timeout: 20000 }).catch(() => null);
      const g = await page.$('[data-gate-dashboard]');
      check(`C ${u}：壊れたページにせず「ダッシュボードへ戻る」の案内`, !!g && (await g.getAttribute('href')) === '/prep/dashboard' && !(await page.$('.cmp-pane')) && !page.errors.length, page.errors.join(' / '));
      await ctx.close();
    }
  }

  /* ───── E：ダッシュボード ───── */
  {
    const g = await open(browser, base + '/prep/dashboard');
    await g.page.waitForSelector('#dsh-gate:not([hidden])', { timeout: 15000 }).catch(() => null);
    check('E 未ログイン：ログインの案内（戻り先は /prep/dashboard）', (await g.page.isVisible('#dsh-gate')) && (await g.page.getAttribute('#dsh-login', 'href')) === '/account?return=%2Fprep%2Fdashboard');
    check('E 未ログイン：アカウントのデータを読まない', !g.log.some((r) => /collected_items|viewed_items/.test(r.path)), '');
    check('E ダッシュボードに noindex', /noindex/.test(await robots(g.page)), await robots(g.page));
    await g.ctx.close();

    const local = JSON.stringify({ 'ROM.8': { entries: [{ label: '新改訳2017', verses: { 28: 'ローマ8:28の端末内の訳' } }], set: ['新改訳2017'] } });
    for (const [vp, nm] of [[PC, 'pc'], [SP, 'sp']]) {
      const { ctx, page, log } = await open(browser, base + '/prep/dashboard', { token: 'token-a', vp, storage: { compare_texts_v2: local } });
      await page.waitForFunction(() => !document.getElementById('dsh-in').hidden && !document.querySelector('#dsh-main .dsh-loading:not([hidden])') && !/確かめています/.test(document.getElementById('dsh-plan').textContent), null, { timeout: 15000 }).catch(() => {});
      if (nm === 'pc') {
        /* #671：最近見た箇所（viewed_items）は表示から外した。記録と自分の訳文は「最近の備え」1つにまとめ、最近触った順（最大5件）。
           訳文（アカウントの translation・この端末の compare_texts_v2）は「自分の訳文あり」の印 */
        /* #738：続き（最後に開いた箇所）が無いので、最近の備えの先頭は「続きから」のカードへ上がる */
        const top = await page.$eval('#dsh-cont', (a) => [a.getAttribute('href'), a.textContent]).catch(() => ['', '']);
        check('E 続きから（#738）：最後に開いた箇所が無ければ、いちばん最近の備えを大きく出す', top[0] === '/prep/rom/8-28' && /メモ 1/.test(top[1]) && /自分の訳文：あり/.test(top[1]), JSON.stringify(top));
        const rows = await page.$$eval('#dsh-recent .dsh-item', (as) => as.map((a) => [a.getAttribute('href'), (a.querySelector('.dsh-item-m') || {}).textContent || '', /自分の訳文あり/.test(a.textContent)]));
        check('E 最近の備え（#671）：記録のある箇所を最近触った順に、範囲のリンクと種類ごとの件数・自分の訳文の印', JSON.stringify(rows) === JSON.stringify([['/prep/luk/2-1-10', 'メモ 1', true], ['/prep/luk/1-1-3', '語カード 1・メモ 1', false]]), JSON.stringify(rows));
        check('E 最近見た箇所（viewed_items）は読まない・出さない（#671）', !(await page.$('#dsh-viewed')) && !log.some((r) => /viewed_items/.test(r.path)), log.filter((r) => /viewed/.test(r.path)).map((r) => r.path).join(' '));
        const plan = await page.textContent('#dsh-plan');
        check('E ご利用の状態（/account と同じ判定）と /account への導線（#647：導線は右上のアカウントのアイコンのメニューの1か所。ご利用中は欄にボタンを重ねない）', /月額プランをご利用中です/.test(plan) && (await page.$$('#dsh-mi-account[href^="/account"]')).length === 1 && await page.$eval('#dsh-plan-go', (a) => a.hidden), plan);
        check('E 他人のデータは出ない', !/MARK643B/.test(await page.textContent('body')));
        const heads = await page.$$eval('#dsh-in h2', (hs) => hs.filter((h) => h.offsetParent).map((h) => h.textContent));
        check('E 統計や飾りなし（#738：記録があるので テーマ・語のカードは出さない）', JSON.stringify(heads) === JSON.stringify(['別の箇所を開く', '最近の備え', '過去の記録を探す']), JSON.stringify(heads));
        check('E タイトルに FishGate（#671：「ダッシュボード」の文字は外した。compare の名が無い）', (await page.title()) === 'FishGate');
        check('E 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
        check('E 読み込むのは自分の一覧だけ（書き込みなし）', !log.some((r) => r.method !== 'GET' && r.method !== 'OPTIONS' && !/touch_last_active|is_student|is_monitor|is_trial/.test(r.path)), log.filter((r) => r.method !== 'GET').map((r) => r.method + r.path).join(' '));
        await shot(page, 'dashboard-pc.png');
        await page.fill('#dsh-q', 'ヨハネ 3章');
        await Promise.all([page.waitForURL('**/prep/jhn/3', { timeout: 15000 }).catch(() => {}), page.press('#dsh-q', 'Enter')]);
        check('E 箇所入力（#671）「ヨハネ 3章」で /prep/jhn/3 へ', pathOf(page) === '/prep/jhn/3' && (await opened(page)) && (await refOf(page)) === 'JHN.3.1-36', pathOf(page));
      } else {
        check('H スマホ幅（390px）：ダッシュボードが横にはみ出さない', await noOverflow(page));
        await shot(page, 'dashboard-sp.png');
      }
      await ctx.close();
    }
    const sp = await open(browser, base + '/prep/luk/1-1-2-3', { token: 'token-a', vp: SP });
    await opened(sp.page);
    check('H スマホ幅（390px）：章またぎのワークスペースが横にはみ出さない', await noOverflow(sp.page));
    await shot(sp.page, 'span-sp.png');
    await sp.ctx.close();
  }

  /* ───── F：廃止と他の配信 ───── */
  {
    for (const u of ['/prep/compare', '/prep/compare/', '/prep/compare?ref=ROM.1.1-7', '/build/compare', '/build/compare/']) {
      const r = await httpGet(base, u);
      check(`F ${u} はワークスペースを配信しない（転送もしない）`, r.status !== 301 && r.status !== 302 && !/id="cmp-root"/.test(r.body) && !/prep-workbench|prep\/compare/.test(r.headers.location || ''), `${r.status} ${r.headers.location || ''}`);
    }
    const sw = await httpGet(base, '/prep/sw.js');
    check('F /prep/sw.js は従来どおり配信（JS・no-cache）', sw.status === 200 && /javascript/.test(sw.headers['content-type'] || '') && sw.headers['cache-control'] === 'no-cache', `${sw.status} ${sw.headers['content-type']}`);
    for (const [u, mark] of [['/privacy', 'プライバシー'], ['/terms', '利用規約'], ['/pdf', '<title>'], ['/search', '<title>'], ['/account', '<title>'], ['/luk/1', 'id="app"']]) {
      const r = await httpGet(base, u);
      check(`F ${u} は従来どおり 200`, r.status === 200 && r.body.includes(mark) && !/id="cmp-root"/.test(r.body), String(r.status));
    }
    const dash = await httpGet(base, '/prep/dashboard/');
    check('F /prep/dashboard/（末尾 /）もダッシュボード', dash.status === 200 && /dsh-main/.test(dash.body), String(dash.status));
  }

  /* ───── G：静的な確認 ───── */
  {
    const sm = fs.readdirSync(PUB).filter((f) => /^sitemap.*\.xml$/.test(f)).map((f) => fs.readFileSync(path.join(PUB, f), 'utf8')).join('\n');
    check('G sitemap に /prep/dashboard・箇所URL・/prep/compare が無い', !/\/prep\/(dashboard|compare|[1-3]?[a-z]{2,3}\/)/.test(sm));
    const red = fs.readFileSync(path.join(PUB, '_redirects'), 'utf8');
    check('G _redirects：/prep/compare・/build/compare の行が無く、! 強制フラグも無い', !/\/prep\/compare|\/build\/compare/.test(red) && !/\s\d+!/.test(red));
    const lines = red.split('\n').map((l) => l.trim()).filter(Boolean);
    check('G _redirects：ダッシュボード・箇所URLの書き換えは末尾の /* より前', lines.indexOf('/prep/:book/:range /prep-workbench 200') >= 0 && lines.indexOf('/prep/dashboard /prep-dashboard 200') < lines.indexOf('/prep/:book/:range /prep-workbench 200') && lines[lines.length - 1] === '/* /index.html 200');
    const wb = fs.readFileSync(path.join(PUB, 'prep-workbench.html'), 'utf8');
    const db = fs.readFileSync(path.join(PUB, 'prep-dashboard.html'), 'utf8');
    const visibleText = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
    check('G ワークスペース・ダッシュボードの HTML（タイトル・ホーム画面名・本文）に compare／比較表示 の名が無い', !/compare|比較表示|比較画面/i.test(visibleText(wb).replace(/\/app\/compare\/[\w.-]+/g, '')) && !/compare|比較表示|比較画面/i.test(visibleText(db)));
    const pageJs = fs.readFileSync(path.join(PUB, 'app/compare/compare-page.js'), 'utf8');
    const strings = (pageJs.match(/(['`])(?:(?!\1)[^\\]|\\.)*\1/g) || []).filter((s) => /[ぁ-んァ-ン一-龥]/.test(s));
    check('G ワークスペースの画面の文言に 比較表示／比較画面／compare の名が無い', !strings.some((s) => /比較表示|比較画面|compare/i.test(s)), strings.filter((s) => /比較表示|比較画面|compare/i.test(s)).slice(0, 3).join(' '));
  }

  /* ───── I：白黒化と表記（#644）。FishGate は BibleGreen から独立。共有 tokens.css は不変、読書画面の緑はそのまま ───── */
  {
    const rgb = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? [+m[1], +m[2], +m[3]] : null; };
    const ACCENT = ['117,70,0', '134,97,15', '203,189,152', '60,48,20'];   /* #744：黄色版の差し色 */
    const gray = (c) => { const v = rgb(c); return !!v && (ACCENT.includes(v.join()) || Math.max(...v) - Math.min(...v) <= 14); };   /* 中立色か差し色（緑でない） */
    const AMBER = 'rgb(117, 70, 0)'; const OCHRE = 'rgb(134, 97, 15)';
    const styleOf = (page, sel, prop) => page.$eval(sel, (e, p) => getComputedStyle(e)[p], prop);
    for (const [vp, nm] of [[PC, 'PC'], [SP, 'スマホ']]) {
      const d = await open(browser, base + '/prep/dashboard', { token: 'token-a', vp });
      await d.page.waitForFunction(() => !document.getElementById('dsh-in').hidden, null, { timeout: 15000 });
      const btn = await styleOf(d.page, '.dsh-btn', 'backgroundColor');
      const toks = await d.page.evaluate(() => { const t = document.createElement('i'); document.body.appendChild(t); const out = {}; for (const k of ['--accent', '--accent-light', '--accent-mid', '--border', '--bg-panel', '--text-sub']) { t.style.color = `var(${k})`; out[k] = getComputedStyle(t).color; } t.remove(); return out; });
      const dl = await d.page.evaluate(() => { const a = document.querySelector('.dsh-list .dsh-item-t'); return a ? { c: getComputedStyle(a).color, d: getComputedStyle(a).textDecorationLine } : null; });   /* #671：一覧は行全体のリンク。下線は箇所名に付ける */
      check(`I ダッシュボード（${nm}）：一覧のリンクは無彩色で下線つき、背景は純白でない`, (!dl || (gray(dl.c) && /underline/.test(dl.d))) && gray(await styleOf(d.page, 'body', 'backgroundColor')) && rgb(await styleOf(d.page, 'body', 'backgroundColor'))[0] < 255, JSON.stringify(dl));
      check(`I ダッシュボード（${nm}）：主ボタンの背景が黄土色（#744）`, btn === OCHRE, btn);
      check(`I ダッシュボード（${nm}）：アクセント・枠線・面の色が中立色と差し色だけ（緑なし）`, Object.values(toks).every(gray), JSON.stringify(toks));
      check(`I ダッシュボード（${nm}）：タイトル・見出しに FishGate、BibleGreen への導線なし`, /FishGate/.test(await d.page.title()) && /FishGate/.test(await d.page.textContent('.dsh-top h1')) && !(await d.page.$('a[href="/"], a[href="/index.html"]')) && !/BibleGreen/i.test(await d.page.evaluate(() => document.body.innerText)), await d.page.title());
      check(`I ダッシュボード（${nm}）：横にはみ出さない`, await noOverflow(d.page));
      await shot(d.page, `644-dashboard-${nm}.png`);
      await d.ctx.close();

      const w = await open(browser, base + '/prep/luk/1-1-2', { token: 'token-a', vp });
      await opened(w.page);
      const wt = await w.page.evaluate(() => { const t = document.createElement('i'); document.body.appendChild(t); const out = {}; for (const k of ['--accent', '--accent-light', '--accent-mid', '--border', '--border-strong', '--bg', '--bg-panel', '--text', '--text-sub', '--text-hint', '--link', '--core', '--mod', '--adv', '--rule', '--structural-function-fill', '--structural-construction-fill']) { t.style.color = `var(${k})`; out[k] = getComputedStyle(t).color; } t.remove(); return out; });
      const h = await w.page.evaluate(() => ({ title: document.title, app: (document.querySelector('meta[name="apple-mobile-web-app-title"]') || {}).content, dash: (document.querySelector('#cmp-bar .cmp-brand') || { getAttribute: () => '' }).getAttribute('href'), brand: (document.querySelector('#cmp-bar .cmp-brand-n') || {}).textContent, pane: getComputedStyle(document.querySelector('.cmp-pane-h')).backgroundColor, bar: getComputedStyle(document.querySelector('.cmp-pane-h')).borderTopColor }));
      check(`I ワークスペース（${nm}）：色トークンが中立色と差し色だけ（緑なし）`, Object.values(wt).every(gray), JSON.stringify(wt));
      /* #645：グレー階調。語リンクは紫紅でなく下線で示す。選択中タブは黒い塊でなく濃い灰。背景・文字・枠は階調の範囲 */
      /* #775：スマホ幅の選択中のタブは、切り替えの帯の「比較」を開いて見る */
      const band = await w.page.$('#cmp-pn');
      if (band) await openTab(w.page, 'cmp');
      const g2 = await w.page.evaluate(() => {
        const a = document.createElement('a'); a.className = 'cmp-wordlink'; a.href = '#'; a.textContent = '語ページへ'; document.querySelector('.cmp-root, body').appendChild(a);
        const wl = getComputedStyle(a); const out = { link: wl.color, deco: wl.textDecorationLine }; a.remove();
        const on = document.querySelector('.cmp-rtab.on'); out.tab = on ? getComputedStyle(on).borderBottomColor : '';   /* #666：本文の面の選択中タブ（下線の色） */
        /* #719：スマホの読む／比較は区切りの切り替え（.cmp-seg）。印は下線でなく白い地のカプセル（地の色と影） */
        out.seg = !!(on && on.closest('.cmp-seg')); if (out.seg) { out.segBg = getComputedStyle(on).backgroundColor; out.segShadow = getComputedStyle(on).boxShadow; }
        const pn = document.querySelector('.cmp-pn-b.on'); if (pn) { const t = document.createElement('i'); t.style.color = 'var(--accent-mid)'; document.body.appendChild(t); out.pnBg = getComputedStyle(pn).backgroundColor; out.pnWant = getComputedStyle(t).color; t.remove(); }
        out.body = getComputedStyle(document.body).backgroundColor; out.text = getComputedStyle(document.body).color;
        return out;
      });
      const lum = (c) => rgb(c)[0];
      check(`I ワークスペース（${nm}）：語リンクは濃い琥珀色で下線つき（紫紅でない。#744）`, g2.link === AMBER && /underline/.test(g2.deco), JSON.stringify({ c: g2.link, d: g2.deco }));
      if (band) { check(`I ワークスペース（${nm}）：切り替えの帯の選択中の印は差し色の琥珀（黒い塊でない。#775）`, !!g2.pnBg && g2.pnBg === g2.pnWant, JSON.stringify(g2)); await closeTab(w.page); }
      else if (!g2.seg) check(`I ワークスペース（${nm}）：選択中タブの印は濃い琥珀色（#744）`, g2.tab === AMBER, g2.tab);
      else check(`I ワークスペース（${nm}）：選択中タブの印は黒い塊でなく、白い地のカプセル（#719 の区切りの切り替え）`, gray(g2.segBg) && lum(g2.segBg) >= 0xf5 && g2.segShadow !== 'none', JSON.stringify(g2));
      check(`I ワークスペース（${nm}）：背景は純白でない（#fafafa 付近）、本文の文字は純黒でない（#1a1a1a 付近）`, gray(g2.body) && lum(g2.body) >= 0xf5 && lum(g2.body) < 255 && gray(g2.text) && lum(g2.text) >= 0x14 && lum(g2.text) <= 0x28, `${g2.body} / ${g2.text}`);
      check(`I ワークスペース（${nm}）：面ヘッダーの帯・上線が無彩色`, gray(h.pane) && gray(h.bar), `${h.pane} / ${h.bar}`);
      /* #646：スマホ幅は下部ナビの［ホーム］がダッシュボードへ。#660 から PC・スマホとも上部左の「FishGate」もダッシュボードへの導線 */
      const homeHref = await w.page.getAttribute('#cmp-mnav a[data-pnav="home"]', 'href').catch(() => null);
      /* #719：スマホの上部バーは1段（左＝箇所名）。FishGate のロゴは外し、ホームへの導線は下部ナビの［ホーム］だけ */
      check(`I ワークスペース（${nm}）：タイトル・ホーム画面名に FishGate。バーのヘッダーの FishGate は PC だけ（スマホは下部ナビのホームがダッシュボードへ）`, /^FishGate：/.test(h.title) && h.app === 'FishGate' && (vp === SP ? (!h.brand && homeHref === '/prep/dashboard') : (h.brand === 'FishGate' && h.dash === '/prep/dashboard')), JSON.stringify(h));
      check(`I ワークスペース（${nm}）：BibleGreen のリンクが無く、横にはみ出さない`, !(await w.page.$('a[href="/"]')) && (await noOverflow(w.page)));
      await shot(w.page, `644-workbench-${nm}.png`);
      await w.ctx.close();
    }
    /* ログイン案内・見つからない箇所・プランの案内：白黒で、ロゴ（BibleGreen）・本文を読むリンクなし。戻り先表示は従来どおり */
    const g = await open(browser, base + '/prep/luk/1-1-2');
    await g.page.waitForSelector('[data-gate-login]', { timeout: 15000 });
    const gt = await g.page.evaluate(() => { const b = document.querySelector('.cmp-gate-btn'); return { bg: getComputedStyle(b).backgroundColor, logo: !!document.querySelector('.cmp-gate-logo, .cmp-gate img'), home: !!document.querySelector('.cmp-gate a[href="/"]'), href: b.getAttribute('href'), title: document.title, text: document.querySelector('.cmp-gate').textContent }; });
    check('I ログイン案内：ボタンが黄土色、ロゴ・BibleGreen へのリンクなし、タイトルに FishGate、戻り先は従来どおり', gt.bg === OCHRE && !gt.logo && !gt.home && /^FishGate：/.test(gt.title) && gt.href === '/account?return=%2Fprep%2Fluk%2F1-1-2' && /ルカの福音書 1:1–2/.test(gt.text), JSON.stringify({ bg: gt.bg, logo: gt.logo, home: gt.home, href: gt.href, title: gt.title }));
    await shot(g.page, '644-login-gate.png');
    await g.ctx.close();
    const nf = await open(browser, base + '/prep/xyz/1', { token: 'token-a' });
    await nf.page.waitForSelector('[data-gate-dashboard]', { timeout: 15000 });
    check('I 見つからない箇所の案内：ボタンが黄土色、BibleGreen へのリンクなし、タイトルに FishGate', await nf.page.evaluate(() => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(document.querySelector('.cmp-gate-btn')).backgroundColor); return `${m[1]},${m[2]},${m[3]}` === '134,97,15' && !document.querySelector('.cmp-gate a[href="/"]') && /^FishGate：/.test(document.title); }));
    await nf.ctx.close();
    /* 共有 tokens.css は不変。読書画面（/）の緑はそのまま */
    const tk = fs.readFileSync(path.join(PUB, 'css/tokens.css'), 'utf8');
    check('I 共有 tokens.css の --accent は緑のまま（BibleGreen 読書画面は不変）', /--accent:\s*#2c4f34/.test(tk));
    const rdr = await open(browser, base + '/');
    await rdr.page.waitForLoadState('domcontentloaded');
    const racc = await rdr.page.evaluate(() => { const t = document.createElement('i'); document.body.appendChild(t); t.style.color = 'var(--accent)'; const c = getComputedStyle(t).color; t.remove(); return c; });
    check('I 読書画面（/）の --accent は緑のまま', rgb(racc) && rgb(racc)[1] > rgb(racc)[0], racc);
    await rdr.ctx.close();
  }

  /* ───── J：スマホ表示（#646）：ダッシュボードの下部ナビ ───── */
  {
    const rgb = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? [+m[1], +m[2], +m[3]] : null; };
    const gray = (c) => { const v = rgb(c); return !!v && (v.join() === '117,70,0' || Math.max(...v) - Math.min(...v) <= 6); };   /* #744：選択中の文字は濃い琥珀色 */
    const navOf = (page) => page.evaluate(() => [...document.querySelectorAll('#dsh-nav .pnav-i')].map((e) => ({ id: e.dataset.pnav, l: e.querySelector('.pnav-l').textContent, ico: !!e.querySelector('svg'), href: e.getAttribute('href'), off: e.classList.contains('is-off'), cur: e.getAttribute('aria-current') })));
    const ready = (page) => page.waitForFunction(() => !document.getElementById('dsh-in').hidden && !document.querySelector('#dsh-viewed .dsh-loading'), null, { timeout: 15000 });
    /* 1. まだ箇所を開いていない端末 */
    const d0 = await open(browser, base + '/prep/dashboard', { token: 'token-a', vp: SP });
    await ready(d0.page);
    const n0 = await navOf(d0.page);
    check('J スマホのホームに下部ナビ3項目（ホーム・読む・書き出す。#775）、アイコンと文字、現在地はホーム', n0.map((x) => x.l).join() === 'ホーム,読む,書き出す' && n0.every((x) => x.ico) && n0[0].cur === 'page' && n0[0].href === '/prep/dashboard', JSON.stringify(n0));
    check('J この端末でまだ箇所を開いていなくても、記録があれば読む・書き出すは続きからの箇所へのリンク（#775）', n0[1].href === '/prep/rom/8-28#m=text' && n0[2].href === '/prep/rom/8-28#m=export', JSON.stringify(n0));
    const geo = await d0.page.evaluate(() => { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }); const n = document.getElementById('dsh-nav').getBoundingClientRect(); const last = [...document.querySelectorAll('#dsh-main > *')].filter((e) => e.offsetParent).pop().getBoundingClientRect();   /* #671：最後の行は白地（#dsh-main）の最後の要素。#dsh-main の下の余白が下部ナビの分 */ const s = getComputedStyle(document.getElementById('dsh-nav')); return { navTop: Math.round(n.top), navBottom: Math.round(n.bottom), vh: window.innerHeight, lastBottom: Math.round(last.bottom), bg: s.backgroundColor, border: s.borderTopColor, on: getComputedStyle(document.querySelector('#dsh-nav .pnav-i.on')).color }; });
    check('J 下部ナビは画面の下に固定され（#719：下端から浮くピル。下の余白 8px 以上）、いちばん下までスクロールしても最後の行を隠さない', geo.navBottom <= geo.vh - 8 && geo.navBottom >= geo.vh - 40 && geo.lastBottom <= geo.navTop, JSON.stringify(geo));
    check('J 下部ナビは中立色と差し色だけ', gray(geo.bg) && gray(geo.border) && gray(geo.on), JSON.stringify(geo));
    check('J スマホのダッシュボード：横にはみ出さない・エラーなし', (await noOverflow(d0.page)) && !d0.page.errors.length, d0.page.errors.join(' / '));
    await shot(d0.page, '646-dashboard-sp.png');
    /* 2. 作業台を開いた後：最後に開いた箇所のその面へ */
    await d0.page.goto(base + '/prep/luk/1-1-2');
    await opened(d0.page);
    await d0.page.goto(base + '/prep/dashboard');
    await ready(d0.page);
    const n1 = await navOf(d0.page);
    check('J ワークスペースで箇所を開いた後は、読む・書き出すが最後の箇所（/prep/luk/1-1-2）へのリンクになる（#775）', n1[1].href === '/prep/luk/1-1-2#m=text' && n1[2].href === '/prep/luk/1-1-2#m=export' && n1.every((x) => !x.off), JSON.stringify(n1));
    for (const [id, unit] of [['export', 'read'], ['text', 'read']]) {   /* #719：語の詳細は本文の語のカードから開く（下部ナビには無い） */
      await d0.page.click(`#dsh-nav [data-pnav="${id}"]`);
      await opened(d0.page);
      const st = await d0.page.evaluate(() => ({ u: window.__compare.visibleUnits().join(), p: location.pathname + location.hash, on: (document.querySelector('#cmp-mnav .pnav-i.on') || {}).dataset?.pnav, exp: !document.getElementById('cmp-export').hidden, panes: document.querySelectorAll('.cmp-pane').length }));
      check(`J ダッシュボードの［${id === 'text' ? '読む' : '書き出す'}］でワークスペースの本文が1面で開き${id === 'export' ? '、書き出すのシートが出る（#775）' : ''}（URL は箇所のパスに戻る）`, st.u === unit && st.on === 'text' && st.exp === (id === 'export') && st.panes === 1 && st.p === '/prep/luk/1-1-2', JSON.stringify(st));
      if (st.exp) await d0.page.click('#cmp-export [data-act="export-close"]');
      await d0.page.click('#cmp-mnav [data-pnav="home"]');
      await ready(d0.page);
    }
    check('J 行き来の間のエラーなし', !d0.page.errors.length, d0.page.errors.join(' / '));
    await d0.ctx.close();
    /* 3. PC 幅では出さない */
    const dp = await open(browser, base + '/prep/dashboard', { token: 'token-a', vp: PC, storage: { prep_last_place_v1: '/prep/luk/1-1-2' } });
    await ready(dp.page);
    const pcNav = await dp.page.evaluate(() => getComputedStyle(document.getElementById('dsh-nav')).display);
    check('J PC 幅のダッシュボードには下部ナビを出さない', pcNav === 'none', pcNav);
    await dp.ctx.close();
    /* 4. 未ログインの案内では出さない */
    const dg = await open(browser, base + '/prep/dashboard', { vp: SP });
    await dg.page.waitForFunction(() => !document.getElementById('dsh-gate').hidden, null, { timeout: 15000 });
    check('J 未ログインのログインの案内には下部ナビを出さない', (await dg.page.$$('#dsh-nav .pnav-i')).length === 0);
    await dg.ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} PASS`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
