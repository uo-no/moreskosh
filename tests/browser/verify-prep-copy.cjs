#!/usr/bin/env node
/**
 * verify-prep-copy.cjs — FishGate の書式つきコピー・Markdown コピー（キュー #686・#689。#935 で「書き出す」→この箇所の一覧へ移した）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し、Supabase は横取りして模擬する（lib/prep-export-mock.cjs）。
 * 項目の選び方・4つの形の一致・命題は verify-prep-place-export.cjs。ここはコピーのしかたと、自分の訳の印を見る。
 *
 *   A. コピーのボタンは「書き出す」の中だけ（記録の一覧には無い）。記録も翻訳も選ばれていなければ押せない
 *   C. 書式つき：text/html と text/plain の両方。箇所名と語からのリンク。色・フォント・class・style の指定なし
 *   D. Markdown：text/plain だけ。「## [箇所名](URL)」・[表示](URL)
 *   F. コピーの操作で通信が起きない（手元の訳を選んでいても、何も送らない）
 *   G. リンク先が実際に開ける
 *   H. クリップボードが使えないときは、成功と言わず、選んでコピーできる文を出す
 *   K. 本物のクリップボード（Chromium）でも、書いた形のまま読み戻せる
 *   M. 取り込みの管理画面の各訳名に「自分の訳として書き出す」の印。compare_own_labels_v1 にだけ保存し、通信しない。印のある訳がはじめから選ばれる
 *   P. 未ログインでは出ない
 *   Q. スマホ幅：管理画面の印が横にはみ出さない
 *   J. 画面のエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-copy.cjs
 */
'use strict';
const { exportHere } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openCollected: openCollectedSp } = require('./lib/prep-mobile-nav.cjs');
const { openRecord } = require('./lib/open-mine.cjs');
const { newDb, newPage } = require('./lib/prep-export-mock.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const T = { timeout: 25000 };
let fail = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) : ''}`); };
const row = (id, o) => Object.assign({ id, book: 'ROM', chapter: 1, verse: 1, created_at: '2026-12-08T00:00:00Z' }, o);
const ROWS = () => [
  row('k1', { kind: 'word_card', lemma: 'εὐαγγέλιον', strong: 'G2098', sense_no: '1' }), row('k2', { kind: 'memo', verse_end: 7, body: '挨拶の構造を見る\n2行目' }),
  row('k3', { kind: 'translation', body: '自分の訳文MARK686' }), row('k4', { kind: 'xref', verse: 3, citation: 'MAT 1:1' }),
];
const LANE = JSON.stringify({ 'ROM.1': { entries: [
  { label: '私訳', verses: { 1: '私訳の1節MARK689', 3: '私訳の合節MARK689', 9: '範囲外の節MARK689' }, spans: { 3: 4 } }, { label: '新改訳2017', verses: { 1: '他の訳の本文MARK689' } }], set: ['新改訳2017', '私訳'] } });
const OWN = '自分の訳として書き出す';

const watch = (page) => { page.csp = []; page.on('console', (m) => { if (/Content Security Policy|Refused to connect/.test(m.text())) page.csp.push(m.text()); }); return page; };
const go = async (page, url) => { await page.goto(url); await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await page.waitForTimeout(400); };
const openExp = async (page) => { await exportHere(page); await page.waitForSelector('#cmp-pex [data-pex-foot]', T); };
const press = async (page, k) => { await page.click(`#cmp-pex [data-pex="${k}"]`, T); await page.waitForTimeout(500); };
const clean = (page) => !page.errors.length && !page.csp.length;

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const U = base + '/prep/ROM/1/1-7';

  const main = async () => {
    const page = watch(await newPage(browser, newDb({ records: ROWS() })));
    await go(page, U); await openExp(page);
    await page.waitForLoadState('networkidle').catch(() => {}); await page.evaluate(() => document.fonts.ready);   /* 一覧の書体の読み込みが終わってから数える */
    const reqs = []; const onReq = (r) => reqs.push(r.url());
    page.on('request', onReq);
    await press(page, 'html'); const h = await page.evaluate(() => window.__clip);
    const said1 = await page.textContent('#cmp-pex .cmp-pex-msg');
    await press(page, 'md'); const md = await page.evaluate(() => window.__clip);
    const said2 = await page.textContent('#cmp-pex .cmp-pex-msg');
    page.off('request', onReq);
    const word = `${base}/ja/word/G2098/`;
    check('C 書式つき（HTML）：箇所名からその箇所へ、語から語ページへのリンク。訳文・メモ・語カード・相互参照', h.html.startsWith(`<h2><a href="${U}">ローマ人への手紙 1:1–7</a></h2>`) && h.html.includes('自分の訳文MARK686') && h.html.includes('挨拶の構造を見る<br>2行目') && h.html.includes(`<a href="${word}">G2098</a>`) && /語義 1「福音」/.test(h.html) && h.html.includes('マタイの福音書 1:1'), h.html);
    check('C 書式つき（HTML）：色・フォント・class・style の指定なし', !/style=|class=|<font|color:/i.test(h.html));
    check('C 書式つき（プレーン）：同じ中身がそのまま読める', h.text.startsWith('ローマ人への手紙 1:1–7\n') && ['自分の訳文MARK686', '挨拶の構造を見る\n2行目', 'εὐαγγέλιον', 'マタイの福音書 1:1', '出典'].every((x) => h.text.includes(x)), h.text.slice(0, 300));
    check('D Markdown：text/plain だけ。「## [箇所名](URL)」・[表示](URL)', !md.html && md.text.startsWith(`## [ローマ人への手紙 1:1–7](${U})\n`) && md.text.includes(`[G2098](${word})`), md.text.slice(0, 200));
    check('E 成功すると、何をしたかを1つ知らせる', said1 === '書式つきでコピーしました。' && said2 === 'Markdownでコピーしました。', [said1, said2]);
    check('F コピーの操作で通信が起きない', !reqs.length, reqs);
    const st = (await page.request.get(U)).status();
    check('G リンク先：箇所 URL は 200、語ページは words/ja/word/G2098/ が実在する', st === 200 && fs.existsSync(path.join(ROOT, 'words/ja/word/G2098/index.html')), String(st));
    /* 何も選んでいない */
    for (const x of await page.$$('#cmp-pex [data-pex-tr]:checked, #cmp-pex [data-pex-item]:checked')) await x.uncheck();
    check('A 何も選んでいなければ、コピーも書き出しも押せない', await page.$$eval('#cmp-pex .cmp-pex-foot button', (l) => l.length === 4 && l.every((b) => b.disabled)));
    await go(page, U + '?r'); await openRecord(page); await page.waitForTimeout(500);
    check('A 記録の一覧にはコピーのボタンが無い', await page.$$eval('.cmp-pane[data-unit="collected"] button', (l) => l.length > 0 && !l.some((b) => /コピー/.test(b.textContent))));
    check('J 画面のエラー・CSP の拒否なし', clean(page), page.errors.concat(page.csp));
    await page.context().close();
  };
  const denied = async () => {
    const page = watch(await newPage(browser, newDb({ records: ROWS() }), { clipboard: 'deny' }));
    await go(page, U); await openExp(page); await press(page, 'md');
    const r = await page.evaluate(() => { const ta = document.querySelector('#cmp-pex .cmp-coll-copyta'); return { t: ta && ta.value, sel: ta && document.activeElement === ta && ta.selectionEnd === ta.value.length, msg: document.querySelector('#cmp-pex [data-pex-foot]').textContent }; });
    check('H 書けないときは成功と言わず、選んだ状態の文を出す', /^## \[ローマ人への手紙 1:1–7\]/.test(r.t || '') && r.sel && /コピーできませんでした/.test(r.msg) && !/コピーしました/.test(r.msg), r);
    await page.context().close();
  };
  const real = async () => {
    const page = await newPage(browser, newDb({ records: ROWS() }), { clipboard: 'ok' });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await go(page, U);
    await page.bringToFront(); await openExp(page);
    await page.evaluate(() => { delete navigator.clipboard; });   /* 模擬をやめて、ブラウザの本物を使う */
    await press(page, 'html');
    const r = await page.evaluate(async () => { const out = {}; for (const it of await navigator.clipboard.read()) for (const t of it.types) out[t] = await (await it.getType(t)).text(); return out; }).catch((e) => ({ err: String(e) }));
    await press(page, 'md');
    const m = await page.evaluate(() => navigator.clipboard.readText()).catch(String);
    check('K 本物のクリップボード：書式つきは2つの形、Markdown は文字で読み戻せる', /<h2><a href=/.test(r['text/html'] || '') && /^ローマ人への手紙 1:1–7\n/.test(r['text/plain'] || '') && /^## \[ローマ人への手紙 1:1–7\]/.test(m), [r, m]);
    await page.context().close();
  };
  const mark = async () => {
    const db = newDb({ records: ROWS() });
    const page = watch(await newPage(browser, db, { storage: { compare_texts_v2: LANE } }));
    await go(page, U); await openRecord(page); await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('[data-coll="mine"]').click());
    await page.waitForSelector('.cmp-mine-ownck', T);
    const boxes = await page.$$eval('.cmp-mine-own', (l) => l.map((x) => [x.textContent.trim(), x.querySelector('input').checked, x.querySelector('input').getAttribute('aria-label')]));
    check(`M 管理画面：各訳名に「${OWN}」の印（最初は無し）と、この端末だけに保存する注記`, boxes.length === 2 && boxes.every((b) => b[0] === OWN && !b[1]) && boxes.some((b) => /「私訳」/.test(b[2])) && /この端末だけ/.test(await page.textContent('.cmp-mine-ownnote')), boxes);
    const n0 = db.log.length;
    await page.check('.cmp-mine-ownck[data-label="私訳"]'); await page.waitForTimeout(400);
    check('M 印は compare_own_labels_v1 にだけ保存し、通信しない', await page.evaluate(() => localStorage.getItem('compare_own_labels_v1')) === '["私訳"]' && db.log.length === n0);
    await page.click('#cmp-mpop [data-mpop="close"]'); await page.waitForTimeout(500);
    await openExp(page); await press(page, 'md');
    const md = (await page.evaluate(() => window.__clip)).text;
    check('M 印のある「私訳」だけがはじめから選ばれ、節ごとに入る（合節は範囲。範囲外の節・印の無い訳は入らない）', md.includes('**私訳**：私訳の1節MARK689') && md.includes('**私訳（3–4節）**：私訳の合節MARK689') && !/範囲外の節MARK689|他の訳の本文MARK689|口語訳/.test(md), md.slice(0, 500));
    check('F 手元の訳の本文はどこへも送らない', !db.log.some((x) => /MARK689/.test(JSON.stringify(x.body))));
    check('J 印：画面のエラー・CSP の拒否なし', clean(page), page.errors.concat(page.csp));
    await page.context().close();
  };
  const out = async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.addInitScript((l) => { localStorage.setItem('compare_texts_v2', l); localStorage.setItem('compare_own_labels_v1', '["私訳"]'); }, LANE);
    await page.goto(U); await page.waitForTimeout(2500);
    check('P 未ログインでは、書き出しの一覧もコピーも出ない', await page.$$eval('#cmp-pex, [data-pex], [data-prop-box]', (l) => l.length) === 0);
    await ctx.close();
  };
  const sp = async () => {
    const page = watch(await newPage(browser, newDb({ records: ROWS() }), { viewport: { width: 390, height: 844 }, mobile: true, storage: { compare_texts_v2: LANE, compare_own_labels_v1: '["私訳"]' } }));
    await go(page, U); await openCollectedSp(page); await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('[data-coll="mine"]').click());
    await page.waitForSelector('.cmp-mine-ownck', T);
    const g = await page.evaluate(() => { const cw = document.documentElement.clientWidth, l = [...document.querySelectorAll('.cmp-mine-own')]; return { n: l.length, on: l.filter((x) => x.querySelector('input').checked).length, over: document.documentElement.scrollWidth > cw || l.some((x) => x.getBoundingClientRect().right > cw + 1) }; });
    check('Q スマホ幅：管理画面の印が出て（保存どおり）、横にはみ出さない', g.n === 2 && g.on === 1 && !g.over, g);
    check('J スマホ幅：画面のエラー・CSP の拒否なし', clean(page), page.errors.concat(page.csp));
    await page.context().close();
  };
  /* 別々の context なので、3つずつ同時に流す（本物のクリップボードは最後に1つで） */
  const jobs = { main, denied, mark, out, sp }, names = Object.keys(jobs);
  const run1 = async (k, f) => { try { await f(); } catch (e) { check(`${k} 途中で止まらない`, false, e.stack); } };
  await Promise.all([0, 1, 2].map(async () => { while (names.length) { const k = names.shift(); await run1(k, jobs[k]); } }));
  await run1('real', real);
  await browser.close(); srv.close();
  console.log(`\n${total - fail}/${total} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
