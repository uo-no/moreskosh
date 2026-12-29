#!/usr/bin/env node
/**
 * verify-input-escape.cjs — 利用者の入力が HTML・スクリプトとして働かないことのブラウザ検証（キュー #769）
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し、Supabase は Playwright で横取りして模擬する（実プロジェクトには接続しない。
 * 本人の記録・訳文は使わない）。攻撃用の入力を、URL・端末の保存（localStorage）・アカウントの行・入力欄に入れて画面を開き、
 *   ・スクリプトが動かない（top.__xss が立たない・ダイアログが出ない）
 *   ・入力から要素が作られない（印 data-xp の付いた要素が無い）
 *   ・山括弧・引用符・改行を含む通常の文が、入れたとおりの文字で出る
 * を確かめる。
 *   A. /pdf?url=（検索 URL の形態の値・除外の語 → 冊子の題と柱。#769 で直した箇所）、部分印刷の切り出しの後も同じ
 *   B. 読書モードの一覧（ハイライト・最近読んだ箇所・最近見た単語・旧ブックマーク。onclick の移動先。#769 で直した箇所）
 *   C. /account?return=（別のサイトへ向かない。#769 で直した箇所）
 *   D. 検索画面の URL（検索語・構文・除外・タブ・形態）と検索履歴   E. 読書モードの URL
 *   F. FishGate（記録・語カード・自分の訳文・拡張のメモ・保存した探し方・表示名）とダッシュボードの検索
 *   G. /pdf の「保存した冊子」を開き直すとき（保存した中身に余計な要素があっても動かない・通常の冊子はそのまま。#781 で直した箇所）
 *   H. 書き出し（テキスト・Word・JSON の中身とファイル名）、コピー（書式つき）、共有リンクの生成（#781）
 *
 * 実行：node tests/browser/verify-input-escape.cjs [部の文字。例 GH]
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInContext, sessionJson, STORAGE_KEY, USER, SB } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');
const { mob: isMob, openLookup, openFold, DT } = require('./lib/prep-mobile-nav.cjs');

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const HIT = 'top.__xss=(top.__xss||0)+1';
const P = {
  script: `<script>${HIT}</script>`,
  img: `<img src=x data-xp onerror="${HIT}">`,
  attr: `" data-xp onmouseover="${HIT}" x="`,
  attr1: `' data-xp onmouseover='${HIT}' x='`,
  style: `</style><script>${HIT}</script><b data-xp>`,
  js: `'-alert(1)-'`,   /* encodeURIComponent を通っても変わらない文字だけで、'…' で囲んだ JS の文字列を抜ける形 */
  url: `javascript:${HIT}`,
};
const ALL = Object.values(P).join(' ');
const PLAIN = '彼は「1 < 2 & 3 > 2」と"言った"。It\'s <b>ok</b>\n二行目 &amp; \\3c';
const enc = encodeURIComponent;
const LEMMA = 'συμβαίνω';

const state = (page) => page.evaluate(() => {
  const docs = [document, ...[...document.querySelectorAll('iframe')].map((f) => { try { return f.contentDocument; } catch (_) { return null; } })].filter(Boolean);
  return { xss: window.__xss || 0, el: docs.reduce((n, d) => n + d.querySelectorAll('[data-xp]').length, 0) };
});
async function safe(page, name, detail) {
  /* 差し込まれた onmouseover・onerror も拾えるよう、見えている要素に mouseover を送ってから見る */
  await page.evaluate(() => document.querySelectorAll('[onmouseover]').forEach((e) => e.dispatchEvent(new MouseEvent('mouseover'))));
  const s = await state(page);
  check(name, s.xss === 0 && s.el === 0 && page.dialogs === 0, `実行 ${s.xss}・作られた要素 ${s.el}・ダイアログ ${page.dialogs}${detail ? '・' + detail : ''}`);
}
async function open(browser, { local = {}, signedIn = false, rows = null, ua } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: 'block', userAgent: ua });
  await ctx.route(/clarity\.ms/, (r) => r.abort());
  if (signedIn) {
    if (rows && rows.user) await ctx.addInitScript(({ k, s }) => { if (!localStorage.getItem(k)) localStorage.setItem(k, s); }, { k: STORAGE_KEY, s: JSON.stringify({ ...JSON.parse(sessionJson()), user: rows.user }) });
    await signInContext(ctx);
    for (const t of ['collected_items', 'highlights', 'saved_lookups']) if (rows && rows[t]) await ctx.route(new RegExp(`^${SB.replace(/\./g, '\\.')}/rest/v1/${t}\\?`), (r) => (r.request().method() === 'GET'
      ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(rows[t]) }) : r.fallback()));
  }
  await ctx.addInitScript((o) => { if (window !== top) return; for (const [k, v] of Object.entries(o)) if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, local);
  const page = await ctx.newPage();
  page.dialogs = 0; page.on('dialog', (d) => { page.dialogs++; d.dismiss(); });
  return { ctx, page };
}

/* ── A ── */
async function partA(browser, base) {
  const one = async (label, qs, want) => {
    const { ctx, page } = await open(browser);
    await page.goto(`${base}/pdf?url=${enc(`${base}/ja/search/${enc(LEMMA)}?${qs}`)}`);
    if (!(await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some((f) => f.srcdoc && f.srcdoc.length > 5000 && f.contentDocument && f.contentDocument.querySelector('h1')), null, { timeout: 90000 }).then(() => true, () => false))) {
      check(`A ${label}：冊子ができる`, false, await page.$eval('body', (b) => b.innerText.slice(0, 200))); await ctx.close(); return;
    }
    /* 測ったあとに明示的なページ組の HTML へ差し替わるので、差し替わりが落ち着くのを待つ */
    await page.waitForFunction(() => { const f = [...document.querySelectorAll('iframe')].find((x) => x.srcdoc && x.srcdoc.length > 5000); const d = f && f.contentDocument; const k = f && f.srcdoc.length;
      if (!d || d.readyState !== 'complete' || !d.querySelector('h1') || window.__k !== k) { window.__k = k; window.__n = 0; return false; } return ++window.__n > 6; }, null, { timeout: 60000, polling: 300 });
    const got = await page.evaluate(() => {
      const fr = [...document.querySelectorAll('iframe')].find((f) => f.srcdoc && f.srcdoc.length > 5000);
      /* 部分印刷と同じ切り出し（DOM に読んでから書き戻す）を通しても抜けない */
      const again = window.PdfPageSplit.build(fr.srcdoc, { from: 1, to: 1, i0: 0, i1: 1, final: false }, '全体 1〜1 / 2ページ　');
      const d2 = new DOMParser().parseFromString(again, 'text/html');
      return { h1: fr.contentDocument.querySelector('h1').textContent, scripts: fr.contentDocument.scripts.length, again: d2.scripts.length + d2.querySelectorAll('[data-xp]').length, css: (/@bottom-left \{ content: (.*?); font-size/s.exec(fr.srcdoc) || [])[1] || '' };
    });
    await safe(page, `A ${label}：冊子のプレビューで動かない`, `冊子の中の script ${got.scripts}`);
    check(`A ${label}：部分印刷の切り出しの後も script・要素が増えない`, got.scripts === 0 && got.again === 0, `${got.again}`);
    check(`A ${label}：題は入れたとおりの文字`, got.h1.includes(want), got.h1.slice(0, 120));
    /* 柱の CSS 文字列を戻すと題と同じ（刷られる文字が変わらない） */
    const back = got.css.slice(1, -1).replace(/\\([0-9a-f]{1,6}) |\\([\s\S])/g, (_, h, c) => (h ? String.fromCharCode(parseInt(h, 16)) : c));
    check(`A ${label}：柱も同じ文字`, back === `NTSJA　${got.h1}`, back.slice(0, 120));
    await ctx.close();
  };
  await Promise.all([
    one('形態の値（case=）', 'case=' + enc('N,' + P.style), P.style),
    one('除外の語（excl=）', 'excl=' + enc(`${LEMMA}:${P.style}`), P.style),
    one('$ と引用符を含む語', 'excl=' + enc(`${LEMMA}:a$'b$\`c"d'e<f&g>h\\3c`), `a$'b$\`c"d'e<f&g>h\\3c`),
    one('通常の検索', '', `「${LEMMA}」`),
  ]);
}

/* ── B ── */
async function partB(browser, base) {
  const bad = { book: `ROM${P.js}`, bookKey: `ROM${P.js}`, chapter: `1${P.js}`, verse: `1${P.js}`, ref: ALL, lemma: ALL, strong: 'G1', color: 'yellow', timestamp: 1, createdAt: 1, tokenStart: null, tokenEnd: null };
  const good = { ...bad, book: 'ROM', bookKey: 'ROM', chapter: 1, verse: 3, ref: 'ROM 1:3', lemma: PLAIN, strong: 'G2' };
  const store = (x) => JSON.stringify({ highlights: [x], recentVerses: [x, { ...x, ref: x.ref + '2' }], recentWords: [x], bookmarks: [x, { ...x, ref: x.ref, chapter: null, verse: null }], notes: [] });
  const run = async (which, x, view, call) => {
    const { ctx, page } = await open(browser, { local: { app_user_data: store(x) } });
    await page.goto(`${base}/ROM/1`);
    await page.waitForFunction(() => document.querySelector('.verse-block, .verse-pair-left'), null, { timeout: 40000 });
    await page.evaluate(call);
    const sel = '#bible-text-area .list-item-card, #bible-text-area .rv-continue-card';
    await page.waitForSelector(sel);
    const cards = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((c) => c.getAttribute('onclick')).length, sel);
    if (which === '攻撃') {
      /* 移動はさせず、onclick・onkeydown の中身を順に動かす */
      const nav = [];
      await page.route('**/index.html?**', (r) => { nav.push(r.request().url()); return r.abort(); });
      for (let i = 0; i < cards; i++) await page.evaluate(({ s, i: k }) => { const c = [...document.querySelectorAll(s)].filter((e) => e.getAttribute('onclick'))[k]; c.click(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); }, { s: sel, i }).catch(() => {});
      await page.waitForTimeout(300);
      await safe(page, `B ${view}：押しても動かない`, `押せるカード ${cards}・移動 ${nav.length}`);
      check(`B ${view}：カードの onclick は動いている（移動が起きる）`, cards > 0 && nav.length > 0);
    } else {
      if (view === '最近見た単語') check('B 最近見た単語：通常の文がそのまま出る', (await page.$eval('#bible-text-area .list-item-title', (e) => e.textContent)) === PLAIN);
      await Promise.all([page.waitForURL(/ROM/, { timeout: 15000 }), page.click(sel)]);
      await page.waitForFunction(() => window.AppState ? AppState.selectedVerse.vNum : true, null, { timeout: 20000 }).catch(() => {});
      check(`B ${view}：通常の項目は節へ移動する`, /ROM(%2F|\/|&ch=)1/.test(page.url()) && /3/.test(page.url()), page.url().replace(base, ''));
    }
    await ctx.close();
  };
  const views = [['ハイライト', () => showHighlights()], ['最近読んだ箇所', () => showRecentVerses()], ['最近見た単語', () => showRecentWords()]];
  for (const [w, x] of [['攻撃', bad], ['通常', good]]) await Promise.all(views.map(([v, c]) => run(w, x, v, c)));
}

/* ── C ── */
async function partC(browser, base) {
  const { ctx, page } = await open(browser);
  const home = await (async () => { await page.goto(`${base}/account`); return page.$eval('#acct-back', (a) => a.href); })();
  for (const r of ['/\\evil.example', '/\t/evil.example', '/\n\\evil.example', '//evil.example', 'https://evil.example', P.url]) {
    await page.goto(`${base}/account?return=${enc(r)}`);
    const h = await page.$eval('#acct-back', (a) => a.href);
    check(`C return=${JSON.stringify(r)}：既定の戻り先のまま`, h === home, h.replace(base, ''));
  }
  for (const r of ['/pdf?url=ROM%201', '/prep/home']) {
    await page.goto(`${base}/account?return=${enc(r)}`);
    check(`C return=${r}：通常の戻り先は使える`, (await page.$eval('#acct-back', (a) => a.href)) === base + r);
  }
  await ctx.close();
}

/* ── D ── */
async function partD(browser, base) {
  const hist = JSON.stringify([{ query: ALL, layers: { lemma: true }, ts: 1 }, { query: PLAIN, layers: { lemma: true }, ts: 2 }]);
  const one = async (label, url) => {
    const { ctx, page } = await open(browser, { local: { 'gnt-search-history': hist } });
    await page.goto(base + url);
    /* 検索（または構文の読み込み）が終わるまで待つ */
    const done = await page.waitForFunction((syn) => { try { if (syn) { const l = document.getElementById('syn-label'); return !!document.querySelector('#syn-results-list .empty') && !!l; } return !isSearching && !!_lastQuery; } catch (_) { return false; } }, /syntax_id/.test(url), { timeout: 90000 }).then(() => true, () => false);
    check(`D ${label}：検索が終わる`, done);
    await page.waitForTimeout(1000);
    await safe(page, `D ${label}`);
    if (label === '検索語') {
      const m = await page.evaluate(() => ({ label: document.getElementById('result-query-label').textContent, h: [...document.querySelectorAll('.h-query')].map((e) => e.textContent) }));
      check('D 検索語が文字のまま出る', m.label === ALL, m.label.slice(0, 80));
      check('D 履歴の通常の文がそのまま出る', m.h.includes(PLAIN));
    }
    await ctx.close();
  };
  await Promise.all([one('検索語', `/ja/search/${enc(ALL)}`), one('?q=・?tab=・?lemma_tab=', `/ja/search?q=${enc(P.img)}&tab=${enc(P.attr)}&lemma_tab=${enc(P.img)}`)]);
  await Promise.all([one('?syntax_id=', `/ja/search?syntax_id=${enc(ALL)}`), one('?excl=・形態・?fg=', `/ja/search/${enc(LEMMA)}?excl=${enc(LEMMA + ':' + ALL)}&case=${enc('N,' + ALL)}&fg=${enc('/prep/ROM/1' + P.attr)}&fgw=${enc(P.img)}`)]);
}

/* ── E ── */
async function partE(browser, base) {
  await Promise.all([
    ['book・ch', `/?book=${enc(P.img)}&ch=${enc(P.img)}`],
    ['ch（実在する章のファイルを指す形）', `/?book=ROM&ch=${enc('1.json?' + P.img + P.attr)}`],
    ['verse・word・panel・mode・訳', `/?book=ROM&ch=1&verse=${enc(P.img)}&word=${enc(P.img)}&panel=study&mode=${enc(P.img)}&transA=${enc(P.img)}&transB=${enc(P.attr)}`],
    ['import', `/?import=${enc(P.url)}`],
  ].map(async ([label, url]) => {
    const { ctx, page } = await open(browser, { local: {} });
    await page.goto(base + url); await page.waitForTimeout(4000);
    await safe(page, `E 読書モードの URL：${label}`);
    await ctx.close();
  }));
}

/* ── F ── */
async function partF(browser, base) {
  const at = '2026-12-08T00:00:00.000Z';
  const row = (id, kind, o) => Object.assign({ id, user_id: USER.id, kind, book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: at, updated_at: at }, o);
  const label = `訳${P.img}`.slice(0, 200);
  const rows = {
    user: Object.assign({}, USER, { email: `a${P.img}@example.com`, user_metadata: { full_name: P.img, name: P.img, avatar_url: 'https://lh3.googleusercontent.com/x' + P.attr } }),
    collected_items: [row('m1', 'memo', { body: ALL }), row('m2', 'memo', { body: PLAIN }), row('t1', 'translation', { body: ALL }), row('w1', 'word_card', { lemma: ALL, strong: 'G1' + P.attr, sense_no: 1, citation: ALL }),
      row('p1', 'parallel', { citation: ALL }), row('x1', 'xref', { citation: ALL }), row('s1', 'search', { citation: ALL, body: ALL }), row('s2', 'search', { citation: ALL, body: '調べる「' + ALL }), row('g1', 'passage', { citation: ALL, body: ALL })],
    highlights: [{ id: 'h1', user_id: USER.id, book: 'ROM', chapter: 1, verse: 1, token_start: 1, token_end: 1, color: 'yellow' + P.attr, surface: ALL, promoted_item_id: null, created_at: at, updated_at: at }],
    saved_lookups: [{ id: 'a1', user_id: USER.id, name: P.img, q: { lemma: ALL, strong: '', sense: null, form: null, role: null, rel: null, rel2: null, pol: null, dom: null, on: { word: true }, scope: 'book' }, ord: 0, created_at: at }],
  };
  const local = {
    prep_hint_flow_done_v1: '1', prep_hint_mine_done_v1: '1',
    compare_texts_v2: JSON.stringify({ 'ROM.1': { entries: [{ label, verses: { 1: ALL, 2: PLAIN } }], set: [label] } }),
    compare_ext_memos_v1: JSON.stringify({ 'ROM.1': { at, memos: [{ v: 1, mode: ALL, pair: ALL, text: ALL }] } }),
    prep_lookup_v1: JSON.stringify({ v: 1, list: [{ id: 'c1', at: 1, pin: false, name: P.img, q: rows.saved_lookups[0].q }] }),
  };
  await Promise.all([{ width: 1400, height: 900 }, { width: 390, height: 844 }].map(async (vp) => {
    const { ctx, page } = await open(browser, { signedIn: true, rows, local });
    await page.setViewportSize(vp);
    const w = `[${vp.width}]`;
    await page.goto(base + '/prep/ROM/1/1-5');
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(800);
    await safe(page, `F ${w} ワークスペースを開く`);
    await openRecord(page); await page.waitForTimeout(500);
    await safe(page, `F ${w} 記録の一覧`, `一覧の行 ${await page.$$eval('.cmp-coll-list > li', (l) => l.length)}`);
    const txt = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane *')].filter((e) => !e.children.length).map((e) => e.textContent));
    check(`F ${w} 通常の文のメモがそのまま出る`, txt.includes(PLAIN)); check(`F ${w} 攻撃の文字列も文字として出る`, txt.includes(ALL));
    await page.click('[data-coll="mine"]').catch(() => {}); await page.waitForTimeout(500);
    await safe(page, `F ${w} 自分の訳文の取り込み`);
    await page.goto(base + '/prep/JHN/1/1-5#m=text');
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(500);
    await openLookup(page);   /* 結果の画面の中の「保存した探し方」（#918） */
    const li = DT + '.cmp-lk-item';
    await openFold(page, 'pins');
    const items = await page.waitForSelector(li, { timeout: 10000 }).then(() => page.$$eval(li, (l) => l.map((e) => e.textContent)), () => []);
    check(`F ${w} 保存した探し方の名前が文字として出る`, items.some((t) => t.includes(P.img)), `${items.length}件`);
    await safe(page, `F ${w} 調べる（保存した探し方）`);
    await page.goto(base + '/prep/home'); await page.waitForTimeout(2500);
    await page.evaluate(() => { const i = document.getElementById('dsh-past-q'); if (i) { i.value = 'script'; i.dispatchEvent(new Event('input')); } });
    await page.waitForTimeout(300);
    await safe(page, `F ${w} ダッシュボード（過去の記録の検索・表示名）`, `見つかった行 ${await page.$$eval('#dsh-past li', (l) => l.length).catch(() => 0)}`);
    await page.goto(base + '/account'); await page.waitForTimeout(1500);
    await safe(page, `F ${w} /account`);
    await ctx.close();
  }));
}

/* ── G ── */
async function partG(browser, base) {
  const UID = USER.id;
  const files = {};
  const rows = [['ok', '通常の冊子'], ['bad', '余計な要素のある冊子']].map(([k, l], i) => ({ id: k, user_id: UID, created_at: `2026-12-0${i + 1}T00:00:00Z`, target_label: l, target_url: '/pdf', pages: 1, pdf_path: `${UID}/${k}.html` }));
  const cors = { 'access-control-allow-origin': '*' };
  const start = async (ua) => {
    const o = await open(browser, { signedIn: true, ua });
    await o.ctx.route(new RegExp(`^${SB.replace(/\./g, '\\.')}/(rest/v1/pdf_history|storage/v1/object/)`), (r) => {
      const u = new URL(r.request().url());
      if (r.request().method() !== 'GET') return r.fallback();
      if (/pdf_history/.test(u.pathname)) return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(rows) });
      return r.fulfill({ status: 200, contentType: 'text/plain', headers: cors, body: files[decodeURIComponent(u.pathname).split('/').pop()] || '' });
    });
    await o.ctx.addInitScript(() => { window.print = () => {}; });
    return o;
  };
  /* 実物の冊子を1つ作り、それを「保存した冊子」の中身に使う（表の余計な要素は P のもの） */
  {
    const { ctx, page } = await start();
    await page.goto(`${base}/pdf?url=${enc('ローマ 1:1')}`);
    await page.waitForFunction(() => !document.getElementById('pdf-result').hidden, null, { timeout: 60000 });
    files['ok.html'] = await page.$eval('#pdf-preview', (f) => f.srcdoc);
    /* 語の冊子・検索の冊子（語ページへのリンクを含む）も、落とすものが無く、そのまま返る */
    for (const [l, u] of [['語の冊子', `${base}/ja/word/G4819/`], ['検索の冊子', `${base}/ja/search/${enc(LEMMA)}`]]) {
      await page.goto(`${base}/pdf?url=${enc(u)}`);
      await page.waitForFunction(() => !document.getElementById('pdf-result').hidden, null, { timeout: 90000 });
      const r = await page.$eval('#pdf-preview', (f) => ({ same: window.PdfPageSplit.cleanSaved(f.srcdoc) === f.srcdoc, a: f.contentDocument.querySelectorAll('a[href]').length, n: f.srcdoc.length }));
      check(`G ${l}：落とすものが無く、そのまま返る`, r.same && r.n > 5000, `${r.n}字・リンク ${r.a}`);
    }
    await ctx.close();
  }
  files['bad.html'] = files['ok.html'].replace('</style>', () => P.style + '<style></style>').replace(/<body[^>]*>/, (m) => m + `<p id="kept">残る文</p><a id="lnk" href="${P.url}">x</a><svg><a href="${P.url}"><text>x</text></a></svg>` + P.img + P.script + `<iframe srcdoc="${P.script.replace(/"/g, '&quot;')}"></iframe>`);
  const FF = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
  await Promise.all([['枠で印刷', undefined], ['別ウィンドウで印刷', FF]].map(async ([w, ua]) => {
    for (const k of ['bad', 'ok']) {
      const { ctx, page } = await start(ua);
      await page.goto(`${base}/pdf`);
      await page.waitForSelector('#pdf-saved-list [data-saved="open"]', { timeout: 20000 });
      const pop = ua ? ctx.waitForEvent('page', { timeout: 20000 }) : null;
      await page.locator('#pdf-saved-list li', { hasText: rows.find((r) => r.id === k).target_label }).locator('[data-saved="open"]').click();
      await page.waitForFunction(() => window.__pdfReprint, null, { timeout: 20000 });
      const at = pop ? await pop : page;
      if (pop) await at.waitForFunction(() => document.readyState === 'complete' && document.querySelector('h1'), null, { timeout: 20000 }).catch(() => {});
      await at.waitForTimeout(1200);
      const got = await at.evaluate((inWin) => {
        const d = inWin ? document : [...document.querySelectorAll('iframe')].map((f) => f.contentDocument).find((x) => x && x.querySelector('h1'));
        const q = (s) => d.querySelectorAll(s).length;
        return { xss: window.__xss || 0, bad: q('[data-xp][onerror],iframe,svg,a[href^="javascript"]'), kept: (d.getElementById('kept') || {}).textContent || '', h1: d.querySelector('h1') ? d.querySelector('h1').textContent : '' };
      }, !!pop);
      if (k === 'bad') {
        check(`G ${w}：余計な要素は動かない・残らない`, got.xss === 0 && got.bad === 0 && page.dialogs === 0, `実行 ${got.xss}・残り ${got.bad}`);
        check(`G ${w}：冊子の文は残る`, got.kept === '残る文' && !!got.h1, got.h1.slice(0, 40));
        /* iOS の別ウィンドウ用の部品（閉じる案内・自動で印刷）は、落とした後の HTML にも従来どおり足せる */
        if (!pop) check('G iOS：落とした後の HTML にも閉じる案内が足せる', await page.evaluate(() => { const S = window.PdfPageSplit, h = window.__pdfReprint.html; const x = S.withCloseNote(S.forIOSPrint(h), true); return x !== h && x.includes('class="pdf-close"'); }));
      } else {
        check(`G ${w}：通常の冊子は保存したままの HTML`, (await page.evaluate(() => window.__pdfReprint.html)) === files['ok.html'] && !!got.h1);
      }
      await ctx.close();
    }
  }));
}

/* ── H ── */
async function partH(browser, base) {
  const at = '2026-12-08T00:00:00.000Z';
  const row = (id, kind, o) => Object.assign({ id, user_id: USER.id, kind, book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: at, updated_at: at }, o);
  const XML = ']]></w:t></w:r></w:p><w:p data-xp="1"/>&#x3c;';
  const list = [row('m1', 'memo', { body: ALL }), row('m2', 'memo', { body: PLAIN }), row('m3', 'memo', { body: XML }), row('t1', 'translation', { body: ALL }), row('b1', 'memo', { book: 'X' + P.attr, body: 'あ' }),
    row('x1', 'xref', { citation: ALL }), row('p1', 'parallel', { citation: ALL }), row('s1', 'search', { citation: ALL }), row('w1', 'word_card', { lemma: ALL, strong: 'G1' + P.attr, citation: ALL }), row('g1', 'passage', {})];
  const { ctx, page } = await open(browser, { signedIn: true, rows: { user: Object.assign({}, USER, { email: `a${P.attr}../x@example.com` }) } });
  await ctx.route(new RegExp(`^${SB.replace(/\./g, '\\.')}/rest/v1/(?!rpc/|subscriptions)`), (r) => (r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(/collected_items/.test(r.request().url()) ? list : []) }) : r.fallback()));
  await page.goto(base + '/account');
  await page.waitForSelector('#acct-export', { state: 'visible', timeout: 20000 });
  const got = {};
  for (const [k, id, name] of [['txt', '#acct-export-txt', /^moreskosh-notes-\d{8}\.txt$/], ['docx', '#acct-export-docx', /^moreskosh-notes-\d{8}\.docx$/], ['json', '#acct-export', /^moreskosh-account-\d{8}\.json$/]]) {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click(id)]);
    got[k] = require('fs').readFileSync(await d.path());
    check(`H 書き出し（${k}）：ファイル名は決まった形だけ`, name.test(d.suggestedFilename()), d.suggestedFilename());
  }
  const lines = [...ALL.split('\n'), ...PLAIN.split('\n'), XML];
  const txt = got.txt.toString('utf8').split('\r\n');
  check('H テキスト：入れた文が1行ずつそのまま出る', lines.every((l) => txt.includes(l)));
  const bodies = JSON.parse(got.json.toString('utf8')).collected.map((r) => r.body);
  check('H JSON：読み戻すと入れた値と同じ', JSON.stringify(bodies) === JSON.stringify(list.map((r) => r.body)));
  /* .docx は無圧縮なので、本体の XML をそのまま切り出せる */
  const raw = got.docx.toString('utf8');
  const xml = raw.slice(raw.indexOf('<w:document '), raw.indexOf('</w:document>') + 13);
  const dx = await page.evaluate((x) => {
    const d = new DOMParser().parseFromString(x, 'application/xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const all = [...d.getElementsByTagName('*')];
    return { err: d.getElementsByTagName('parsererror').length, other: all.filter((e) => e.namespaceURI !== W || e.hasAttribute('data-xp')).length, ps: [...d.getElementsByTagNameNS(W, 'p')].map((p) => p.textContent) };
  }, xml);
  check('H Word：XML が壊れず、入力から要素が増えない', dx.err === 0 && dx.other === 0, `${dx.err}/${dx.other}`);
  check('H Word：入れた文が段落としてそのまま出る', lines.every((l) => dx.ps.includes(l)));
  await safe(page, 'H /account（書き出しの後）');

  await page.goto(base + '/prep/ROM/1/1-5');
  await page.waitForFunction(() => window.CompareCopy && window.__compare, null, { timeout: 40000 });
  const cp = await page.evaluate(({ items, all, plain, attr }) => {
    /* #935：コピーは「この箇所の書き出し」の一覧から組み立てる。命題・手元の訳・記録・語義の名前のすべてに同じ文を入れる */
    const CC = window.CompareCopy;
    const listed = CC.itemsOf({ lib: { CD: window.CompareData, CL: window.CompareLinks, CV: window.CompareViewed }, ref: { book: 'ROM', ch: 1, from: 1, to: 200 }, records: items.map((r) => Object.assign({}, r, { book: 'ROM', chapter: 1, verse: 1, verse_end: null })), viewed: [], senseLabel: () => all, linkLabel: (c) => c });
    const doc = CC.build({ place: { label: all, url: location.origin + '/prep/ROM/1' + attr }, proposition: all, verses: [1, 2], trs: [{ id: 'mine:x', name: all, mine: true, verses: { 1: all, 2: plain } }], items: listed });
    const d = new DOMParser().parseFromString(doc.html, 'text/html');
    const tags = [...new Set([...d.body.querySelectorAll('*')].map((e) => e.localName))];
    return { tags, attrs: [...d.body.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.name)).filter((n) => n !== 'href').length,
      out: [...d.querySelectorAll('a')].filter((a) => !a.href.startsWith(location.origin + '/')&& !a.href.startsWith('https://')).length, text: d.body.textContent.includes(all), md: doc.markdown.includes(all) && doc.text.includes(all) };
  }, { items: list.filter((r) => r.id !== 'b1'), all: ALL, plain: PLAIN, attr: P.attr });
  check('H コピー（書式つき）：決まった要素だけ・余計な属性なし・リンクは http(s) だけ', cp.tags.every((t) => /^(h[1-4]|p|strong|br|a|ul|li)$/.test(t)) && cp.attrs === 0 && cp.out === 0, `${cp.tags.join(',')}・属性 ${cp.attrs}・リンク ${cp.out}`);
  check('H コピー：入れた文がそのまま出る（書式つき・プレーン・Markdown）', cp.text && cp.md);
  await ctx.close();

  const r = await open(browser, { local: {} });
  await r.page.goto(base + '/ROM/1');
  await r.page.waitForFunction(() => document.querySelector('.verse-block, .verse-pair-left'), null, { timeout: 40000 });
  const urls = await r.page.evaluate((vals) => vals.map((v) => { const u = ShareURLService.generate({ book: v, chapter: v, verse: v, mode: 'single', transA: v }); return { same: u.origin === location.origin, seg: u.pathname.split('/').length, raw: /[<>"\\]/.test(u.href), q: u.search + u.hash }; }), [...Object.values(P), '//evil.example', '/\\evil.example', '../..?a#b']);
  check('H 共有リンク：どの値でも同じサイトの3区切りの URL で、記号は符号化される', urls.every((u) => u.same && u.seg === 4 && !u.raw && !u.q), JSON.stringify(urls.filter((u) => !(u.same && u.seg === 4 && !u.raw && !u.q))));
  await r.ctx.close();
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const only = process.argv[2];
  for (const [k, f] of Object.entries({ A: partA, B: partB, C: partC, D: partD, E: partE, F: partF, G: partG, H: partH })) {
    if (only && !only.includes(k)) continue;
    try { await f(browser, base); } catch (e) { check(`${k} 例外なし`, false, String(e.message).slice(0, 400)); }
  }
  await browser.close(); srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nすべて PASS');
  process.exit(fail ? 1 : 0);
})();
