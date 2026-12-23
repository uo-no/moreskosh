#!/usr/bin/env node
/**
 * verify-prep-copy.cjs — FishGate の記録のコピー（キュー #686・Phase A A5）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で横取りして模擬する。
 * クリップボードは、ページの navigator.clipboard を差し替えて書かれた中身を受け取る（ok：書ける／deny：拒否される・旧い方法も失敗）。
 *
 * 確かめること（受け入れ条件）：
 *   A. 記録のある箇所で、記録タブに2つのボタン（「書式つきでコピー（Word・Pages向け）」「Markdownでコピー（Notion・Obsidian向け）」）が出る
 *   B. 記録の無い箇所では出ない
 *   C. 書式つき：text/html と text/plain の両方。箇所名の見出し（FishGate のその箇所へのリンク）・訳文・メモ・語カード（語義の名前・出典 NTSJA（2026年版）・語ページへのリンク）・記録した箇所
 *   D. Markdown：text/plain だけ。「## [箇所名](URL)」・語カードの箇条書き・[表示](URL)
 *   E. 成功すると確認表示を1つ（「…の記録を書式つきでコピーしました。」）
 *   F. コピーの操作で通信が起きない（自分の訳文を含む箇所でも、何も送らない）
 *   G. リンク先が実際に開ける：箇所 URL はこの配信で 200、語ページは words/ja/word/<Strong>/index.html が実在する
 *   H. クリップボードが使えないときは、成功表示を出さず、選んでコピーできる文（textarea）を出す
 *   I. スマホ幅（390px）：記録の面に2つのボタンが出て、横にはみ出さない。コピーできる
 *   J. 画面のエラー・CSP の拒否なし
 *   K. 本物のクリップボード（Chromium）でも、書いた形のまま読み戻せる
 *   #689（本文の面の「自分の訳文」レーン＝この端末だけ。印のある訳名だけをコピーに入れる）
 *   L. 印が無いうちは、レーンの訳文はコピーに入らない（従来どおり）
 *   M. 取り込みの管理画面の各訳名に「自分の訳としてコピーに入れる」のチェックと注記が出る。印は compare_own_labels_v1 にだけ保存し、通信しない
 *   N. 印を付けた訳名だけが「自分の訳文」の節に入る（訳名を括弧で添える・1節＝1行・合節は範囲・範囲外の節は入れない）。印の無い訳（新改訳2017）は入らない
 *   O. 記録（アカウント）が無い箇所でも、印のある訳文があればコピーのボタンが出る
 *   P. 未ログインでは、印があってもコピーのボタンを出さない
 *   Q. スマホ幅（390px）：管理画面のチェックが横にはみ出さない
 *
 * 実行：node tests/browser/verify-prep-copy.cjs  （SHOTS=<dir> で画面のスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openCollected: openCollectedSp } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const REF = 'ROM.1.1-7';
const SHOTS = process.env.SHOTS || '';
const TR_MARK = '自分の訳文MARK686';
const BTN_HTML = '書式つきでコピー（Word・Pages向け）';
const BTN_MD = 'Markdownでコピー（Notion・Obsidian向け）';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };

const ROWS = () => [
  { id: 'k1', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: 'εὐαγγέλιον', strong: 'G2098', sense_no: '1', citation: null, body: null, created_at: '2026-12-08T00:00:00Z' },
  { id: 'k2', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, verse_end: 7, lemma: null, strong: null, sense_no: null, citation: null, body: '挨拶の構造を見る\n2行目', created_at: '2026-12-08T00:00:01Z' },
  { id: 'k3', kind: 'translation', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: TR_MARK, created_at: '2026-12-08T00:00:02Z' },
  { id: 'k4', kind: 'xref', book: 'ROM', chapter: 1, verse: 3, verse_end: null, lemma: null, strong: null, sense_no: null, citation: 'MAT 1:1', body: null, created_at: '2026-12-08T00:00:03Z' },
];

function mockSupabase(ctx, db) {
  db.log = [];
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    db.log.push({ method: req.method(), path: u.pathname, raw: req.postData() || '' });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor' || p === '/rest/v1/rpc/is_trial') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/collected_items' && req.method() === 'GET') {
      const b = (u.searchParams.get('book') || '').replace(/^eq\./, ''), c = (u.searchParams.get('chapter') || '').replace(/^eq\./, '');
      return json(200, db.rows.filter((r) => (!b || r.book === b) && (!c || String(r.chapter) === c)));
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, { vp, clip = 'ok', seed = null, login = true } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  if (clip === 'real') await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s, clip: mode, seed: sd, login: li }) => {
    /* #689：端末のレーン・印を最初の1回だけ置く */
    if (sd && !sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); for (const [k, v] of Object.entries(sd)) localStorage.setItem(k, v); }
    if (li && !localStorage.getItem(key)) {
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
    }
    /* クリップボードの差し替え：書かれた中身を window.__clip に積む */
    window.__clip = [];
    if (mode === 'real') return;   /* ブラウザの本物のクリップボードを使う */
    const fake = {
      async write(list) {
        if (mode === 'deny') throw new DOMException('denied', 'NotAllowedError');
        const out = {};
        for (const it of list) for (const t of it.types) out[t] = await (await it.getType(t)).text();
        window.__clip.push(out);
      },
      async writeText(t) {
        if (mode === 'deny') throw new DOMException('denied', 'NotAllowedError');
        window.__clip.push({ 'text/plain': t, via: 'writeText' });
      },
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => fake });
    if (mode === 'deny') document.execCommand = () => false;
  }, { key: STORAGE_KEY, s: sessionJson(), clip, seed, login });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(300), () => false);
const PANE = '.cmp-pane[data-unit="collected"] .cmp-body';
const btnTexts = (page) => page.$$eval(`${PANE} .cmp-coll-copy button`, (l) => l.map((b) => b.textContent.trim())).catch(() => []);
async function openCollected(page) {
  await page.waitForFunction(() => document.querySelector('.cmp-itab[data-itab="collected"]'), null, { timeout: 10000 }).catch(() => {});
  await openRecord(page);
  await settle(page);
  await page.waitForFunction((sel) => document.querySelector(sel) && !document.querySelector(`${sel} .cmp-loading`), PANE, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(300);
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── A・C〜G・J：PC 幅 ───── */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await openCollected(page);
    await page.waitForFunction((sel) => document.querySelector(`${sel} .cmp-coll-copy`), PANE, { timeout: 10000 }).catch(() => {});
    check('A 記録のある箇所で、記録タブに2つのコピーボタンが出る（名前は確定どおり）', JSON.stringify(await btnTexts(page)) === JSON.stringify([BTN_HTML, BTN_MD]), JSON.stringify(await btnTexts(page)));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pc-copy-buttons.png') });

    /* F：コピーの間の通信を数える */
    const reqs = [];
    const onReq = (r) => reqs.push(r.url() + ' ' + (r.postData() || ''));
    page.on('request', onReq);
    await page.click(`${PANE} [data-coll="copy-html"]`);
    await page.waitForTimeout(400);
    const toast1 = await page.textContent('#cmp-toast .cmp-toast-t').catch(() => '');
    await page.click(`${PANE} [data-coll="copy-md"]`);
    await page.waitForTimeout(800);
    page.off('request', onReq);
    const toast2 = await page.textContent('#cmp-toast .cmp-toast-t').catch(() => '');
    const clip = await page.evaluate(() => window.__clip);
    const [h, m] = clip;
    const origin = base;
    const placeHref = `${origin}/prep/rom/1-1-7`;
    const wordHref = `${origin}/ja/word/G2098/`;

    check('C 書式つき：text/html と text/plain の両方を入れる', h && typeof h['text/html'] === 'string' && typeof h['text/plain'] === 'string', JSON.stringify(h && Object.keys(h)));
    const H = (h && h['text/html']) || '';
    check('C 書式つき（HTML）：箇所名の見出しに FishGate のその箇所へのリンク', H.startsWith(`<h2><a href="${placeHref}">ローマ人への手紙 1:1–7</a></h2>`), H.slice(0, 120));
    check('C 書式つき（HTML）：訳文・メモ・語カード（語義の名前「福音」・出典・語ページへのリンク）・記録した相互参照',
      H.includes(TR_MARK) && H.includes('挨拶の構造を見る<br>2行目') && H.includes(`<strong>εὐαγγέλιον</strong>（G2098） 語義 1「福音」 — 出典：<a href="${wordHref}">NTSJA（2026年版）</a>`) && H.includes('<h3>記録した相互参照</h3>') && H.includes('3節 → マタイの福音書 1:1'), H);
    check('C 書式つき（HTML）：色・フォント・class・style の指定なし', !/style=|class=|<font|color:/i.test(H));
    const P = (h && h['text/plain']) || '';
    check('C 書式つき（プレーン）：箇所名・URL・メモ・語カードがそのまま読める', P.startsWith(`ローマ人への手紙 1:1–7\n${placeHref}\n`) && P.includes('【自分のメモ】') && P.includes(`・1節 εὐαγγέλιον（G2098） 語義 1「福音」 — 出典：NTSJA（2026年版） ${wordHref}`), P);

    const M = (m && m['text/plain']) || '';
    check('D Markdown：text/plain だけ（writeText）', m && m.via === 'writeText' && !m['text/html']);
    check('D Markdown：「## [箇所名](URL)」・語カードの箇条書き・[表示](URL)', M.startsWith(`## [ローマ人への手紙 1:1–7](${placeHref})\n`) && M.includes(`- 1節 **εὐαγγέλιον**（G2098） 語義 1「福音」 — 出典：[NTSJA（2026年版）](${wordHref})`) && M.includes('### 自分のメモ'), M);
    check('E 成功すると確認表示（何をコピーしたか）', toast1 === 'ローマ人への手紙 1:1–7の記録を書式つきでコピーしました。' && toast2 === 'ローマ人への手紙 1:1–7の記録をMarkdownでコピーしました。', `${toast1} / ${toast2}`);
    check('F コピーの操作で通信が起きない（自分の訳文を含む箇所でも何も送らない）', reqs.length === 0 && !db.log.some((x) => x.raw.includes(TR_MARK)), reqs.join(' | '));

    /* G：リンク先が開ける */
    const st = await page.request.get(placeHref).then((r) => r.status()).catch(() => 0);
    const wordFile = path.join(ROOT, 'words/ja/word/G2098/index.html');
    check('G リンク先：箇所 URL は 200、語ページは words/ja/word/G2098/ が実在する（本番は _worker.js が中継）', st === 200 && fs.existsSync(wordFile), `place=${st} word=${fs.existsSync(wordFile)}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pc-copy-done.png') });
    check('J PC：画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── B：記録の無い箇所では出ない ───── */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}${placeUrl('ROM.2.1-5')}`);
    await settle(page);
    await openCollected(page);
    const t = await page.textContent(PANE).catch(() => '');
    check('B 記録の無い箇所ではコピーのボタンを出さない', /記録はまだありません/.test(t) && (await btnTexts(page)).length === 0, t.slice(0, 80));
    await ctx.close();
  }

  /* ───── H：クリップボードが使えない ───── */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db, { clip: 'deny' });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await openCollected(page);
    await page.click(`${PANE} [data-coll="copy-md"]`);
    await page.waitForTimeout(500);
    const r = await page.evaluate((sel) => {
      const fb = document.querySelector(`${sel} .cmp-coll-copyfb`);
      const ta = fb && fb.querySelector('textarea');
      return { shown: !!fb && !fb.hidden, text: ta ? ta.value : '', toast: (document.querySelector('#cmp-toast .cmp-toast-t') || {}).textContent || '', clip: window.__clip.length, msg: fb ? fb.textContent : '' };
    }, PANE);
    check('H 書けないときは成功表示を出さず、選んでコピーできる文を出す', r.shown && r.text.startsWith('## [ローマ人への手紙 1:1–7]') && !/コピーしました/.test(r.toast) && r.clip === 0 && /コピーできませんでした/.test(r.msg), JSON.stringify(r).slice(0, 300));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pc-copy-fallback.png') });
    await page.click(`${PANE} [data-coll="copy-close"]`);
    check('H 「閉じる」で代わりの文を閉じる', await page.$eval(`${PANE} .cmp-coll-copyfb`, (e) => e.hidden).catch(() => false));
    await ctx.close();
  }

  /* ───── I：スマホ幅 ───── */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db, { vp: { width: 390, height: 844 } });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav [data-pnav="export"] .pnav-n'), null, { timeout: 10000 }).catch(() => {});
    await openCollectedSp(page);
    await settle(page);
    await page.waitForFunction((sel) => document.querySelector(`${sel} .cmp-coll-copy`), PANE, { timeout: 10000 }).catch(() => {});
    await page.$eval(`${PANE} .cmp-coll-copy`, (e) => e.scrollIntoView({ block: 'center' })).catch(() => {});
    const g = await page.evaluate((sel) => {
      const bs = [...document.querySelectorAll(`${sel} .cmp-coll-copy button`)];
      return { n: bs.length, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, over: bs.some((b) => b.getBoundingClientRect().right > document.documentElement.clientWidth || b.scrollWidth > b.clientWidth + 1) };
    }, PANE);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mobile-copy-buttons.png') });
    await page.click(`${PANE} [data-coll="copy-html"]`);
    await page.waitForTimeout(400);
    const clip = await page.evaluate(() => window.__clip);
    const toast = await page.textContent('#cmp-toast .cmp-toast-t').catch(() => '');
    check('I スマホ幅：記録の面に2つのボタン、横にはみ出さない、コピーできる', g.n === 2 && g.sw <= g.cw && !g.over && clip.length === 1 && /書式つきでコピーしました/.test(toast), JSON.stringify(g) + ' ' + toast);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mobile-copy-done.png') });
    check('J スマホ幅：画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── K：本物のクリップボード（Chromium）。書いた text/html・text/plain を読み戻す ───── */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db, { clip: 'real' });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await openCollected(page);
    await page.click(`${PANE} [data-coll="copy-html"]`);
    await page.waitForTimeout(500);
    const r1 = await page.evaluate(async () => {
      const out = {};
      for (const it of await navigator.clipboard.read()) for (const t of it.types) out[t] = await (await it.getType(t)).text();
      return out;
    }).catch((e) => ({ err: String(e) }));
    await page.click(`${PANE} [data-coll="copy-md"]`);
    await page.waitForTimeout(500);
    const r2 = await page.evaluate(() => navigator.clipboard.readText()).catch((e) => 'ERR ' + e);
    check('K 本物のクリップボード：書式つきは text/html と text/plain、Markdown は text/plain で読み戻せる',
      /<h2><a href=/.test(r1['text/html'] || '') && /^ローマ人への手紙 1:1–7\n/.test(r1['text/plain'] || '') && /^## \[ローマ人への手紙 1:1–7\]/.test(r2), JSON.stringify(r1).slice(0, 200) + ' / ' + String(r2).slice(0, 80));
    await ctx.close();
  }

  /* ───── #689：端末の「自分の訳文」レーンと「自分の訳としてコピーに入れる」の印 ───── */
  const LANE = JSON.stringify({
    'ROM.1': {
      entries: [
        { label: '私訳', verses: { 1: '私訳の1節MARK689', 3: '私訳の合節MARK689', 9: '範囲外の節MARK689' }, spans: { 3: 4 } },
        { label: '新改訳2017', verses: { 1: '他の訳の本文MARK689' } },
      ],
      set: ['新改訳2017', '私訳'],
    },
    'ROM.2': { entries: [{ label: '私訳', verses: { 1: '二章の私訳MARK689' } }], set: ['私訳'] },
  });
  const OWN_LABEL = '自分の訳としてコピーに入れる';
  const copyMd = async (page) => {
    await page.evaluate(() => { window.__clip = []; });
    await page.click(`${PANE} [data-coll="copy-md"]`);
    await page.waitForTimeout(500);
    return page.evaluate(() => (window.__clip[0] || {})['text/plain'] || '');
  };
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db, { seed: { compare_texts_v2: LANE } });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await openCollected(page);
    await page.waitForFunction((sel) => document.querySelector(`${sel} .cmp-coll-copy`), PANE, { timeout: 10000 }).catch(() => {});
    const m0 = await copyMd(page);
    check('L 印が無いうちは、レーンの訳文はコピーに入らない', m0.includes(TR_MARK) && !/MARK689/.test(m0), m0);

    /* 取り込みの管理画面を開く（記録タブの「自分の訳文の画面を開く」） */
    await page.evaluate(() => document.querySelector('[data-coll="mine"]').click());
    await page.waitForFunction(() => document.querySelector('.cmp-mine-ownck'), null, { timeout: 10000 }).catch(() => {});
    const boxes = await page.$$eval('.cmp-mine-own', (l) => l.map((x) => ({ t: x.textContent.trim(), label: x.querySelector('input').dataset.label, on: x.querySelector('input').checked, aria: x.querySelector('input').getAttribute('aria-label') })));
    const note = await page.textContent('.cmp-mine-ownnote').catch(() => '');
    check('M 管理画面：各訳名に「自分の訳としてコピーに入れる」のチェック（最初は印なし）と注記',
      boxes.length === 2 && boxes.every((b) => b.t === OWN_LABEL && !b.on) && boxes.some((b) => b.aria === `「私訳」を${OWN_LABEL}`) && note === '印を付けた訳名だけが、記録のコピー（書式つき・Markdown）に入ります。印はこの端末だけに保存します。', JSON.stringify(boxes) + ' ' + note);
    const reqs = [];
    const onReq = (r) => reqs.push(r.url());
    page.on('request', onReq);
    await page.check('.cmp-mine-ownck[data-label="私訳"]');
    await page.waitForTimeout(400);
    const msg = await page.textContent('#cmp-mpop .cmp-mine-msg').catch(() => '');   /* #708：管理は入力のポップアップの中 */
    const stored = await page.evaluate(() => localStorage.getItem('compare_own_labels_v1'));
    check('M 印を付けると一言が出て、compare_own_labels_v1 にだけ保存される', msg.trim() === '「私訳」を自分の訳にしました。記録のコピーに入ります。' && stored === '["私訳"]', `${msg} / ${stored}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pc-own-mark.png') });
    await page.click('#cmp-mpop [data-mpop="close"]').catch(() => {});
    await settle(page);
    if (!(await page.$(`${PANE} .cmp-coll-copy`))) await openCollected(page);
    const m1 = await copyMd(page);
    await page.evaluate(() => { window.__clip = []; });
    await page.click(`${PANE} [data-coll="copy-html"]`);
    await page.waitForTimeout(500);
    const h1 = await page.evaluate(() => window.__clip[0] || {});
    page.off('request', onReq);
    const iT = m1.indexOf('### 自分の訳文'), iA = m1.indexOf(TR_MARK), iL = m1.indexOf('**1–4節（私訳）**'), iMemo = m1.indexOf('### 自分のメモ');
    check('N Markdown：印のある「私訳」だけが「自分の訳文」の節の、アカウントの訳文の後ろに入る（訳名を括弧・1節＝1行・合節は範囲）',
      iT >= 0 && iT < iA && iA < iL && iL < iMemo && m1.includes('1 私訳の1節MARK689\n3–4 私訳の合節MARK689'), m1);
    check('N 範囲外の節・印の無い訳（新改訳2017）・訳名の既定でない括弧の誤用は入らない', !m1.includes('範囲外の節MARK689') && !m1.includes('他の訳の本文MARK689') && !m1.includes('（新改訳2017）'), m1);
    check('N 書式つき（HTML・プレーン）にも同じく入る', (h1['text/html'] || '').includes('<strong>1–4節（私訳）</strong>') && (h1['text/html'] || '').includes('1 私訳の1節MARK689<br>3–4 私訳の合節MARK689') && (h1['text/plain'] || '').includes('1–4節（私訳）：\n1 私訳の1節MARK689'), JSON.stringify(h1).slice(0, 300));
    check('N 印を付ける・コピーする操作で通信が起きない（レーンの訳文はどこへも送らない）', reqs.length === 0 && !db.log.some((x) => /MARK689/.test(x.raw)), reqs.join(' | '));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'pc-own-copy.png') });

    /* O：記録の無い章（ROM 2）でも、印のある訳文があればコピーできる */
    await page.goto(`${base}${placeUrl('ROM.2.1-5')}`);
    await settle(page);
    await openCollected(page);
    await page.waitForFunction((sel) => document.querySelector(`${sel} .cmp-coll-copy`), PANE, { timeout: 10000 }).catch(() => {});
    const m2 = await copyMd(page);
    check('O 記録が無い箇所でも、印のある訳文があればコピーのボタンが出て、その訳文だけが入る', (await btnTexts(page)).length === 2 && m2.includes('**1節（私訳）**') && m2.includes('1 二章の私訳MARK689') && !/自分のメモ|語カード/.test(m2), m2);

    /* 印を外すと入らなくなる */
    await page.evaluate(() => document.querySelector('[data-coll="mine"]').click());
    await page.waitForFunction(() => document.querySelector('.cmp-mine-ownck'), null, { timeout: 10000 }).catch(() => {});
    await page.uncheck('.cmp-mine-ownck[data-label="私訳"]');
    await page.waitForTimeout(300);
    const msg2 = await page.textContent('#cmp-mpop .cmp-mine-msg').catch(() => '');
    await page.click('#cmp-mpop [data-mpop="close"]').catch(() => {});
    await settle(page);
    if (!(await page.$(PANE))) await openCollected(page);
    await page.waitForTimeout(300);
    check('O 印を外すと一言が出て、この箇所ではコピーのボタンが出なくなる（空のコピーを成功にしない）', msg2.trim() === '「私訳」の印を外しました。記録のコピーには入りません。' && (await btnTexts(page)).length === 0, msg2);
    check('J #689 PC：画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }
  /* P：未ログイン */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db, { login: false, seed: { compare_texts_v2: LANE, compare_own_labels_v1: '["私訳"]' } });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await openRecord(page).catch(() => {});
    await page.waitForTimeout(800);
    const n = await page.$$eval('.cmp-coll-copy', (l) => l.length);
    check('P 未ログインでは、印があってもコピーのボタンを出さない', n === 0, String(n));
    await ctx.close();
  }
  /* Q：スマホ幅の管理画面 */
  {
    const db = { rows: ROWS() };
    const { ctx, page } = await newPage(browser, db, { vp: { width: 390, height: 844 }, seed: { compare_texts_v2: LANE, compare_own_labels_v1: '["私訳"]' } });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav [data-pnav="export"]'), null, { timeout: 10000 }).catch(() => {});
    await openCollectedSp(page);
    await settle(page);
    await page.evaluate(() => document.querySelector('[data-coll="mine"]').click());
    await page.waitForFunction(() => document.querySelector('.cmp-mine-ownck'), null, { timeout: 10000 }).catch(() => {});
    await page.$eval('.cmp-mine-ctl', (e) => e.scrollIntoView({ block: 'start' })).catch(() => {});
    await page.waitForTimeout(300);
    const g = await page.evaluate(() => {
      const cw = document.documentElement.clientWidth;
      const ls = [...document.querySelectorAll('.cmp-mine-own')];
      return { n: ls.length, on: ls.filter((x) => x.querySelector('input').checked).length, sw: document.documentElement.scrollWidth, cw, over: ls.some((x) => x.getBoundingClientRect().right > cw + 1) };
    });
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mobile-own-mark.png') });
    check('Q スマホ幅：管理画面のチェックが出て（印は保存どおり）、横にはみ出さない', g.n === 2 && g.on === 1 && g.sw <= g.cw && !g.over, JSON.stringify(g));
    check('J #689 スマホ幅：画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
