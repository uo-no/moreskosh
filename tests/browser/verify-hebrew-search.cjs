#!/usr/bin/env node
/**
 * verify-hebrew-search.cjs — 検索ツール（/search）の「旧約（ヘブライ語）」（キュー #990）の検証
 *
 *   A. 索引：BibleRed の章のデータを別の数え方で数え、語義・同定ごとの用例の数、未決定の数、用例の位置と形が一致する。英語グロスが無い
 *   B. 探す：ヘブライ文字（母音あり・なし、接頭辞の付いた形）、Strong 番号、日本語の語義、固有名詞。語義・形・書の絞り込み、未決定
 *   C. 渡し：結果 → BibleRed の同じ箇所で語の詳細が開く → 戻ると同じ検索。詩篇の表題
 *   D. 切り替え：新約 ↔ 旧約、文字の種類による自動の切り替え、URL を開き直す、英語の画面には出さない
 *   E. 失敗：当たらない語、2語、索引を読めないときの案内と再読み込み
 *   F. 新約の検索：切り替えを足しても結果が出る。旧約で開いたときは新約の索引を読まない
 *   B〜F は PC とスマホの幅で、横にはみ出さないことも見る。
 * 索引は一時フォルダに作る（public/search-index は旧約については使わない）。BibleRed のデータは lib/red-dist.cjs。実プロジェクトには接続しない。
 * 実行：node tests/browser/verify-hebrew-search.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { BOOKS, chapter, object } = require('./lib/red-dist.cjs');
const { buildIndex, pointed } = require('../../scripts/build-hebrew-search-index.cjs');
const SHOTS = process.env.SHOTS || '';
let ng = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };

function checkIndex(dir) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const L = read('lexicon.json');
  const want = new Map(), words = [];
  let undecided = 0, covered = 0;
  for (const b of Object.keys(BOOKS)) for (let c = 1, d; (d = chapter(b, c)); c++) for (const v of d.verses) for (const w of v.words) {
    words.push([b, c, v.v, w]);
    for (const m of w.m) {
      if (m.ex && !m.nm && !m.nc && !m.nu) continue;
      covered++;
      const k = m.se || m.nm;
      if (k) want.set(k, (want.get(k) || 0) + 1); else undecided++;
    }
  }
  const got = new Map();   /* 同じ人の名が、2つの見出し（つづりの違い）に分かれることがあるので足し合わせる */
  for (const e of L.entries) for (const x of e.se) if (x[4]) got.set(x[0], (got.get(x[0]) || 0) + x[4]);
  const diff = [...new Set([...want.keys(), ...got.keys()])].filter((k) => want.get(k) !== got.get(k));
  check(`A 語義・同定 ${want.size} 件の用例の数が、章のデータと一致`, want.size > 5000 && !diff.length, diff.slice(0, 5));
  check(`A 未決定 ${undecided} 件・合計 ${covered} 件が一致`, L.entries.reduce((a, e) => a + (e.u || 0), 0) === undecided && L.entries.reduce((a, e) => a + e.n, 0) === covered);
  check(`A 語の総数 ${words.length} が一致`, L.books.reduce((a, b) => a + b[2], 0) === words.length);
  const bad = [];
  for (let s = 0; s < L.shards; s++) for (const [i, r] of Object.entries(read(`hits/${s}.json`))) {
    const e = L.entries[i];
    for (let j = 0, g = 0; j < r.h.length; j += 4) {
      g += r.h[j];
      const k = r.h[j + 1] < 0 ? '' : e.se[r.h[j + 1]][0], ms = words[g][3].m;
      if (!ms.some((m) => (m.se || m.nm || '') === k && pointed(m.t) === r.f[r.h[j + 2]])) bad.push([e.k, g]);
    }
  }
  check('A 全用例の位置・語義・形が、章のデータの同じ語と一致', !bad.length, bad.slice(0, 5));
  const off = [];
  for (const [b, first] of L.books) {
    let g = first;
    for (const v of read(`text/${b}.json`).verses) v[4].split('/').forEach((_, k) => {
      const id = Array.isArray(v[3]) ? v[3][k] : v[3].slice(0, 9) + String(Number(v[3].slice(9)) + k).padStart(3, '0'), w = words[g++];
      if (w[0] !== b || w[1] !== v[0] || w[2] !== v[1] || w[3].id !== id) off.push([b, v[0], v[1], id]);
    });
  }
  check('A 本文の全語の id と章・節が一致', !off.length, off.slice(0, 5));
  const keys = new Set(L.entries.flatMap(Object.keys));
  check('A 見出しに決めた項目だけがある（英語グロスを入れていない）', [...keys].every((k) => ['k', 'l', 's', 'p', 'st', 'a', 'nm', 'r', 'n', 'u', 'se'].includes(k)), [...keys]);
  return L;
}

async function screens(browser, base, dir, L, name, viewport) {
  const phone = name === 'スマホ', T = (s) => `${s}（${name}）`;
  const errors = [], asked = [];
  let broken = false;
  async function context(locale) {
    const ctx = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', locale });
    await ctx.route('**/api/biblered/**', (r) => { const t = object(new URL(r.request().url()).pathname.replace('/api/biblered/', '')); return r.fulfill(t ? { status: 200, contentType: 'application/json', body: t } : { status: 404, body: '{}' }); });
    await ctx.route('**/search-index/hebrew/**', (r) => {
      const f = path.join(dir, new URL(r.request().url()).pathname.replace('/search-index/hebrew/', ''));
      return broken || !fs.existsSync(f) ? r.fulfill({ status: 503, body: '' }) : r.fulfill({ status: 200, contentType: 'application/json', body: fs.readFileSync(f) });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    return page;
  }
  const p = await context('ja-JP');
  const open = async (u, sel) => { await p.goto(base + u); await p.waitForSelector(sel, { timeout: 30000 }); };
  const ask = async (q, sel) => { await p.fill('#unified-search-input', q); await p.press('#unified-search-input', 'Enter'); await p.waitForSelector(sel, { timeout: 30000 }); };
  const param = (k) => new URL(p.url()).searchParams.get(k);
  const text = (sel) => p.locator(sel).first().innerText();
  const count = async () => Number((await text('.heb-hh h3')).replace(/\D/g, ''));
  const settled = (want) => p.waitForFunction((x) => { const h = document.querySelector('.heb-hh h3'); return h && Number(h.textContent.replace(/\D/g, '')) === x; }, want, { timeout: 15000 }).then(() => true, () => false);
  const fits = async (at) => { const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(T(`${at}：横にはみ出さない`), o <= 0, o); };
  const shot = async (id) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `heb-${phone ? 'sp' : 'pc'}-${id}.png`) }); };
  const E = (k) => L.entries.find((e) => e.k === k), ofStrong = (s) => L.entries.find((e) => e.s === s);

  /* D・F：新約から旧約へ */
  await open('/search', '#corpus-switch:not([hidden])');
  check(T('D はじめは新約・七十人訳'), await p.getAttribute('[data-corpus=nt]', 'aria-pressed') === 'true' && !(await p.isVisible('#heb-panel')));
  await shot('nt-lobby');
  await p.click('[data-corpus=ot]');
  await p.waitForSelector('.heb-lobby');
  check(T('D 切り替えると旧約の案内が出て、URL に残る'), param('corpus') === 'ot' && await p.getAttribute('[data-corpus=ot]', 'aria-pressed') === 'true');
  await fits('旧約のはじめ'); await shot('lobby');

  /* B：日本語の語義 → 見出し → 語義の絞り込み */
  await ask('契約', '.heb-row');
  const berit = ofStrong('1285') || L.entries.find((e) => /^H?0*1285$/.test(e.s));
  check(T('B 「契約」で בְּרִית が先頭'), (await text('.heb-row .heb-lemma')) === berit.l, await text('.heb-row .heb-lemma'));
  await fits('見出しの一覧'); await shot('list');
  await p.locator('.heb-row .heb-open').first().click();
  await p.waitForSelector('.heb-hit');
  check(T('B 見出しの用例の数が索引と同じ'), (await count()) === berit.n, [await count(), berit.n]);
  const s0 = berit.se.find((s) => s[4]);
  await p.click(`[data-heb="pick"][data-v="${s0[0]}"]`);
  check(T('B 語義で絞ると、その語義の数になる'), await settled(s0[4]) && param('s') === s0[0], [await count(), s0[4]]);
  check(T('B 絞った用例はすべてその語義'), (await p.locator('.heb-hit-s').allInnerTexts()).every((x) => x.includes(s0[1]) && /照合済み|下書き/.test(x)));
  await p.click('[data-heb="pick"][data-v="u"]');
  check(T('B 未決定も絞れて、未決定と出る'), await settled(berit.u) && (await p.locator('.heb-hit-s').allInnerTexts()).every((x) => x.trim() === '未決定'));
  await p.click('[data-heb="pick"][data-v=""]');
  await settled(berit.n);
  const opt = await p.locator('[data-heb-book] option[value="JER"]').innerText(), inJer = Number(opt.replace(/\D/g, ''));
  await p.selectOption('[data-heb-book]', 'JER');
  check(T('B 書で絞れる'), await settled(inJer) && (await p.locator('.heb-at').allInnerTexts()).every((x) => x.startsWith('エレミヤ')), opt);
  await p.reload(); await p.waitForSelector('.heb-hit');
  check(T('D URL を開き直すと、見出しと書の絞り込みが戻る'), (await count()) === inJer && param('e') === berit.k && param('b') === 'JER');

  /* B：ヘブライ文字 */
  await ask('ברית', '.heb-panel .heb-lemma');
  check(T('B 母音なしの「ברית」で בְּרִית が出る'), (await p.locator('.heb-lemma').allInnerTexts()).includes(berit.l));
  await ask('בְּרִית', '.heb-panel .heb-lemma');
  check(T('B 母音ありの「בְּרִית」でも先頭に出る'), (await text('.heb-lemma')) === berit.l, await text('.heb-lemma'));
  await ask('הארץ', '.heb-hit');
  check(T('B 冠詞の付いた形「הארץ」から אֶרֶץ が出て、その形だけに絞られる'), /אֶרֶץ|אֶ֫רֶץ/.test(await text('.heb-lemma')) && param('f') === '1');
  const formN = await count();
  await p.click('[data-heb="form"][data-v=""]');
  const all = ofStrong('776') || L.entries.find((e) => /^H?0*776$/.test(e.s));
  check(T('B 「すべての形」に広げられる'), await settled(all.n) && formN < all.n, [formN, all.n]);
  const first20 = await p.locator('.heb-hit').count();
  await p.click('[data-heb="more"]');
  await p.waitForFunction(() => document.querySelectorAll('.heb-hit').length > 20);
  check(T('B 20件ずつ増える'), first20 === 20 && (await p.locator('.heb-hit').count()) === 40);

  /* B：固有名詞・番号 */
  await ask('アブラハム', '.heb-panel .heb-lemma');
  check(T('B 固有名詞「アブラハム」が出る'), (await p.locator('.heb-panel').innerText()).includes('固有名詞'));
  await ask('H1285', '.heb-hit');
  check(T('B 「H1285」で בְּרִית'), (await text('.heb-eh .heb-lemma')) === berit.l && (await count()) === berit.n);
  check(T('B 下まで送ってから探し直しても、結果の先頭から見える'), await p.evaluate(() => scrollY) === 0);
  await fits('用例'); await shot('entry');
  await p.waitForSelector('.heb-ja:not(:empty)');
  check(T('B 口語訳が添えられる'), /（口語訳）$/.test(await text('.heb-ja')));

  /* C：BibleRed へ渡して戻る */
  const before = p.url(), place = await text('.heb-at'), mark = await text('.heb-text mark');
  await p.locator('.heb-go').first().click();
  await p.waitForSelector('.red-w.on');
  check(T('C BibleRed の同じ箇所で、その語の詳細が開く'), /^\/biblered\/GEN\/6\/18$/.test(new URL(p.url()).pathname) && place.includes('創世記 6:18') && (await text('.red-w.on')).includes(mark.trim()) && await p.locator('.red-detail').first().isVisible(), [p.url(), place, mark]);
  check(T('C 選んだ語が画面の中に見える'), await p.evaluate(() => { const r = document.querySelector('.red-w.on').getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e && !!e.closest('.red-w.on'); }));
  await fits('BibleRed'); await shot('biblered');
  await p.locator('.red-w:not(.on)').first().evaluate((e) => e.click());
  check(T('C 別の語を選ぶと ?w= が外れる'), !new URL(p.url()).search, p.url());
  await p.goBack(); await p.waitForSelector('.heb-hit');
  check(T('C 戻ると同じ検索'), p.url() === before && (await count()) === berit.n, [before, p.url()]);
  await ask('מזמור', '.heb-hit');
  await p.selectOption('[data-heb-book]', 'PSA').catch(() => {});
  check(T('C 詩篇の表題は「表題」と出て、番号 0 の節を作らない'), (await p.locator('.heb-at').allInnerTexts()).some((x) => /詩篇 \d+ 表題/.test(x)) && (await p.locator('.heb-go').evaluateAll((a) => a.every((x) => !/\/0\?/.test(x.getAttribute('href'))))));

  await ask('סוס', '.heb-hit, .heb-row');
  if (!(await p.locator('.heb-hit').count())) { await p.locator('.heb-open').first().click(); await p.waitForSelector('.heb-hit'); }
  await p.click('[data-heb="form"][data-v="1"]');
  await p.waitForFunction(() => document.querySelector('[data-heb="form"][data-v="1"]')?.getAttribute('aria-pressed') === 'true');
  const marks = (await p.locator('.heb-text mark').allInnerTexts()).map((x) => x.normalize('NFD').replace(/[^\u05D0-\u05EA]/g, ''));
  check(T('B 語の終わりの ס が、段落記号と取り違えられずに強調される'), marks.length > 0 && marks.every((x) => x.includes('סוס')), marks);

  /* E：当たらない・2語・読めない */
  await ask('ギョエテ', '.heb-msg-t');
  await p.waitForFunction(() => /当たる語はありません/.test(document.querySelector('.heb-panel').textContent));
  check(T('E 当たらない語は、そう伝える'), true);
  await ask('神 契約', '.heb-msg-t');
  await p.waitForFunction(() => /1語ずつ/.test(document.querySelector('.heb-msg-t')?.textContent || ''));
  check(T('E 2語は、1語ずつと伝える'), true);
  broken = true;
  await open('/search/H1285?corpus=ot', '[data-heb="retry"]');
  broken = false;
  await p.click('[data-heb="retry"]');
  await p.waitForSelector('.heb-hit');
  check(T('E 読み込みに失敗したら案内を出し、もう一度読み込める'), (await count()) === berit.n);

  /* F：旧約で開いたあいだは新約の索引を読まない → 新約へ切り替えて結果が出る */
  asked.length = 0;
  await open('/search/H1285?corpus=ot', '.heb-hit');
  await p.waitForTimeout(500);
  check(T('F 旧約で開いたときは、新約の索引を読まない'), !asked.some((x) => /^\/search-index\/(?!hebrew\/)/.test(x)), asked.filter((x) => /search-index/.test(x)));
  await p.fill('#unified-search-input', 'ἀγάπη'); await p.press('#unified-search-input', 'Enter');
  await p.waitForFunction(() => document.querySelectorAll('.hit-open-btn-lg').length > 0, null, { timeout: 60000 });
  check(T('D ギリシャ文字を入れると新約へ替わり、結果が出る'), await p.getAttribute('[data-corpus=nt]', 'aria-pressed') === 'true' && !(await p.isVisible('#heb-panel')) && param('corpus') === null && await p.isVisible('#result-header'), p.url());
  await fits('新約の結果'); await shot('nt');
  await p.fill('#unified-search-input', '愛'); await p.press('#unified-search-input', 'Enter');
  await p.waitForFunction(() => location.pathname.includes(encodeURIComponent('愛')) && document.querySelectorAll('.hit-open-btn-lg').length > 0, null, { timeout: 30000 });
  await p.click('[data-corpus=ot]'); await p.waitForSelector('.heb-row');
  check(T('D 日本語の入力は、切り替えるともう一方で探し直す'), param('corpus') === 'ot' && !(await p.isVisible('#result-header')));
  await p.click('[data-corpus=nt]');
  await p.waitForFunction(() => document.querySelectorAll('.hit-open-btn-lg').length > 0 && !document.body.classList.contains('is-heb'), null, { timeout: 30000 });
  check(T('D 新約へ戻ると、新約の結果が出る'), await p.isVisible('#result-header') && param('corpus') === null);
  await p.context().close();

  const en = await context('en-US');
  await en.goto(base + '/search?corpus=ot'); await en.waitForSelector('#unified-search-input'); await en.waitForTimeout(800);
  check(T('D 英語の画面には切り替えを出さない'), !(await en.isVisible('#corpus-switch')) && !(await en.isVisible('#heb-panel')), await en.evaluate(() => window.I18N && I18N.lang));
  await en.context().close();
  check(T('画面のエラーが無い'), !errors.length, errors);
}

(async () => {
  const dir = path.join(os.tmpdir(), 'gnt-jp-verify-hebrew-search');   /* 毎回同じ場所に上書きする（消さなくてよい） */
  buildIndex(dir);
  const L = checkIndex(dir);
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  const runs = await Promise.allSettled([['PC', { width: 1280, height: 900 }], ['スマホ', { width: 390, height: 844 }]].map(([name, v]) => screens(browser, base, dir, L, name, v)));
  for (const r of runs) if (r.status === 'rejected') check('途中で止まらない', false, String(r.reason).slice(0, 600));
  await browser.close();
  srv.close();
  console.log(`\n${n - ng}/${n} PASS`);
  process.exit(ng ? 1 : 0);
})();
