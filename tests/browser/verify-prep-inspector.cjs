#!/usr/bin/env node
/**
 * verify-prep-inspector.cjs — 作業台（旧 /prep/compare）の右面をタブ式インスペクタにする（キュー #615・UIUX-2）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（PC 幅・ログイン中）で確かめる。
 * 番号は #615 の受け入れ条件に対応する。
 *   AC1. 初期表示が 左=本文／右=インスペクタ（語タブ） で開く。保存済みの旧構成（ジャンルで組んだ面・壊れた値）でも初回は標準レイアウトで、エラーなく開く
 *   AC2. 4分布すべてに、タブ→チップの2クリック以内で到達できる（チップの現在値が常に見える）
 *   AC3. 「集めたもの」ボタンで面が置き換わらず、タブが開く。閉じれば本文作業に戻れる
 *   AC4. ROM 1:1–7 で従来見られた全情報（辞書10語・各分布・集めたもの空状態文言・本文の読み方4種）が新しい構造でも到達可能
 *   あわせて：ジャンルのセレクトがどこにも無い・ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-inspector.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const DISTS = { author: '著者ごと', cooc: '一緒に出る語', syntax: '役割ごと', domains: '意味の分類' };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());

  async function open(url, storage) {
    const ctx = await browser.newContext({ viewport: PC });
    if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__seeded')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, storage);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(250));
  const layoutOf = (page) => page.evaluate(() => ({
    units: window.__compare.visibleUnits().join(),
    insp: window.__compare.inspector(),
    panes: [...document.querySelectorAll('.cmp-pane')].map((p) => ({ idx: p.dataset.idx, unit: p.dataset.unit, insp: p.dataset.insp === '1', left: Math.round(p.getBoundingClientRect().left) })),
    tabs: [...document.querySelectorAll('.cmp-pane[data-insp="1"] .cmp-itab')].map((b) => b.textContent.replace(/\d+$/, '') + (b.classList.contains('on') ? '*' : '')).join('|'),
    genre: document.querySelectorAll('.cmp-genre').length,
  }));
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

  /* ───── AC1：初期表示 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-7');
    const L = await layoutOf(page);
    const [a, b] = L.panes;
    check('AC1 初期表示：左=本文（面0）／右=インスペクタ（面1・語タブ）', L.panes.length === 2 && a.unit === 'text' && !a.insp && b.insp && b.unit === 'dict' && b.left > a.left && L.insp.tab === 'dict', JSON.stringify(L));
    check('AC1 インスペクタのタブは［記録｜語義｜用例｜関連箇所］（#685）で、語義タブが押下状態（#661：集めたものタブを固定・辞書のタブ名は「語義」）', L.tabs === '記録|語義*|用例|関連箇所', L.tabs);
    check('AC1 ジャンルのセレクトがどこにも無い', L.genre === 0);
    check('AC1 左の先頭の本文面には閉じるボタンが無い（固定）', !(await page.$('.cmp-pane[data-idx="0"] .cmp-x, .cmp-pane[data-idx="0"] .cmp-panel-b')));
    await shot(page, 'ac1-initial');
    check('AC1 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  /* 保存済みの旧構成（ジャンルで組んだ面）・壊れた値でも、初回は標準レイアウトで開く。見せ方の設定（文字サイズ）は残す */
  for (const [name, conf] of [
    ['旧3面（本文・辞書・底本）', { layout: '3h', panes: ['text', 'dict', 'na28'], font: 2 }],
    ['旧4面（分布・集めたものが左）', { layout: '4', panes: ['author', 'collected', 'cooc', 'text'], font: 2 }],
    ['壊れた値', { layout: 'zzz', panes: 'x', insp: 7, font: 2, mats: 3 }],
  ]) {
    const { ctx, page } = await open('/prep/rom/1-1-7', { compare_config_v1: JSON.stringify(conf) });
    const L = await layoutOf(page);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')));
    check(`AC1 保存済みの${name}：初回は標準レイアウト（左=本文／右=インスペクタの語タブ）で開く`, L.units === 'text,dict' && L.panes[1].insp && saved.layout === '2h' && saved.panes.join() === 'text,insp' && saved.uiv === 615, JSON.stringify(L) + ' saved=' + JSON.stringify({ layout: saved.layout, panes: saved.panes }));
    check(`AC1 保存済みの${name}：文字サイズの設定は残る・エラーなし`, saved.font === 2 && page.errors.length === 0, page.errors.join(' / '));
    /* 2回目以降は、利用者が組んだ構成のまま開く（毎回は戻さない） */
    await page.evaluate(() => window.__compare.setLayout('L2R1')); await settle(page);   /* #617 で配置ボタン（data-layout）は撤去済み。検証用の窓口で替える（#647 で修正） */
    await page.reload(); await settle(page);
    const L2 = await layoutOf(page);
    check(`AC1 保存済みの${name}：標準に戻すのは初回だけ（配置を替えて開き直すとその配置）`, L2.panes.length === 3 && L2.panes.filter((p) => p.insp).length === 1 && L2.panes.filter((p) => !p.insp).every((p) => ['read', 'text'].includes(p.unit)), JSON.stringify(L2.panes));
    await ctx.close();
  }

  /* ───── AC2・AC4：4分布にタブ→チップの2クリック以内／ROM 1:1–7 の情報 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-7');
    const P = '.cmp-pane[data-insp="1"]';
    const textPane = await page.$('.cmp-pane[data-idx="0"]');
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-idx="0"]').__keep = 1; });
    /* 辞書（語タブ）：ROM 1:1 の10語 */
    const n1 = await page.$$eval(`${P} .cmp-card`, (cs) => cs.filter((c) => { const t = c.querySelector('.cmp-card-h'); return t; }).length);
    const v1 = await page.evaluate(() => window.__compare.state.range.filter((t) => Number(t.verse) === 1).length);
    check('AC4 語タブ：ROM 1:1 の辞書カードが10語（範囲の1節の語数と一致）', n1 === 10 && v1 === 10, `cards=${n1} tokens=${v1}`);
    for (const [id, label] of Object.entries(DISTS)) {
      /* 毎回、語タブから始めて数える */
      await page.click(`${P} .cmp-itab[data-itab="dict"]`); await settle(page);
      let clicks = 0;
      await page.click(`${P} .cmp-itab[data-itab="dist"]`); clicks++; await settle(page);
      if ((await layoutOf(page)).insp.unit !== id) { await page.click(`${P} .cmp-ichip[data-idist="${id}"]`); clicks++; await settle(page); }
      const r = await page.evaluate((sel) => {
        const p = document.querySelector(sel);
        return { unit: p.dataset.unit, on: [...p.querySelectorAll('.cmp-ichip.on')].map((b) => b.textContent).join(), txt: p.querySelector('.cmp-body').textContent.trim().length, fail: !!p.querySelector('.cmp-fail') };
      }, P);
      check(`AC2 分布「${label}」：タブ→チップの${clicks}クリックで到達し、チップの現在値が見える`, clicks <= 2 && r.unit === id && r.on === label, JSON.stringify(r));
      check(`AC4 分布「${label}」：内容が出る（読み込み失敗なし）`, r.txt > 20 && !r.fail, JSON.stringify(r));
      if (id === 'syntax') await shot(page, 'ac2-dist-syntax');
    }
    check('AC2 分布タブ・チップの切り替えで左の本文面は置き換わらない', await page.evaluate(() => document.querySelector('.cmp-pane[data-idx="0"]').__keep === 1));
    /* 本文の読み方（#666：左の面のタブ［○○を読む｜1節ずつ比較して読む］と、「○○を読む」のプルダウンで文の構造・語の役割）も到達可能。本文の違いは本文の下の注釈 */
    const segs = await page.$$eval('.cmp-pane[data-idx="0"] .cmp-rtab', (bs) => bs.map((b) => b.dataset.rtab).join());
    await page.click('.cmp-pane[data-idx="0"] .cmp-rtab[data-rtab="read"]'); await settle(page);
    const ropts = await page.$$eval('.cmp-pane[data-idx="0"] .cmp-read-sel option', (os) => os.map((o) => o.value));
    const note = await page.$$eval('.cmp-pane[data-idx="0"] .cmp-na28-note', (xs) => xs.length);
    await page.click('.cmp-pane[data-idx="0"] .cmp-rtab[data-rtab="text"]'); await settle(page);
    check('AC4 本文の読み方（読む・比較のタブ、プルダウンに文の構造・語の役割、本文の違いは注釈）が左の面から選べる（#666）', segs === 'read,text' && ropts.includes('da') && ropts.includes('role') && note === 1, JSON.stringify({ segs, ropts, note }));
    /* 語を押すと語タブ以外のときも選択が分布に連動する（従来どおり） */
    await page.click(`${P} .cmp-ichip[data-idist="author"]`).catch(() => {}); await settle(page);
    await page.click(`${P} .cmp-itab[data-itab="dist"]`).catch(() => {});
    const vid = await page.evaluate(() => window.__compare.state.range.find((t) => Number(t.verse) === 2).verseId);
    await page.evaluate((v) => window.__compare.selectToken(v), vid); await settle(page);
    check('AC4 分布タブを出したまま語を選ぶと、分布がその節に替わる', await page.$eval(`${P} .cmp-body`, (b) => b.dataset.v === '2'));
    void textPane;
    check('AC2/AC4 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── AC3：「集めたもの」ボタン ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-7');
    await page.waitForFunction(() => document.querySelector('.cmp-itab[data-itab="collected"]'), null, { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-idx="0"]').__keep = 1; });
    await openRecord(page); await settle(page);
    let L = await layoutOf(page);
    const kept = await page.evaluate(() => document.querySelector('.cmp-pane[data-idx="0"]').__keep === 1);
    check('AC3 「記録」タブ：面は置き換わらず（左の本文面はそのまま・面の数も同じ）、インスペクタの「集めたもの」タブが開く（#771：ヘッダーの「記録」ボタンは無い）', kept && L.units === 'text,collected' && L.panes.length === 2 && L.tabs === '記録*|語義|用例|関連箇所' && !(await page.$('#cmp-bar .cmp-coll-chip')), JSON.stringify(L));
    const empty = await page.$eval('.cmp-pane[data-insp="1"] .cmp-body', (b) => b.textContent);
    check('AC4 集めたもの：空状態の文言が出る', empty.includes('記録はまだありません'), empty.slice(0, 80));
    await shot(page, 'ac3-collected-tab');
    /* #661：「集めたもの」はタブ1つ＋箇所バーのショートカット1つ（件数 0 のときは件数を出さない） */
    const badge = await page.evaluate(() => ({ headerBtn: !!document.querySelector('#cmp-bar .cmp-coll-chip'), tabs: document.querySelectorAll('.cmp-itab[data-itab="collected"]').length, shownN: [...document.querySelectorAll('.cmp-itab-n')].filter((b) => !b.hidden).length }));
    check('AC3 「集めたもの」タブは1つ・ヘッダーに記録のボタンは無い（#771）（0件では件数を出さない）', !badge.headerBtn && badge.tabs === 1 && badge.shownN === 0, JSON.stringify(badge));
    /* 閉じれば本文作業に戻れる：インスペクタの × → 本文だけ。もう一度ボタンでタブが開く */
    await page.click('.cmp-pane[data-insp="1"] .cmp-panel-b'); await settle(page);
    L = await layoutOf(page);
    const wide = await page.evaluate(() => { const p = document.querySelector('.cmp-pane[data-idx="0"]'); return p.getBoundingClientRect().width / document.getElementById('cmp-main').getBoundingClientRect().width; });
    check('AC3 インスペクタを閉じると本文だけの面に戻る（本文作業が続けられる）', L.units === 'text' && L.insp.idx === -1 && wide > 0.95, JSON.stringify(L) + ' w=' + wide.toFixed(2));
    const vid = await page.evaluate(() => window.__compare.state.range[3].verseId);
    await page.evaluate((v) => window.__compare.selectToken(v), vid); await settle(page);
    check('AC3 本文だけの状態でも語を選べる（エラーなし）', (await page.$$('.cmp-pane[data-idx="0"] .cmp-sel')).length > 0 && page.errors.length === 0, page.errors.join(' / '));
    await openRecord(page); await settle(page);
    L = await layoutOf(page);
    check('AC3 閉じたあとで「集めたもの」ボタン：右にインスペクタが戻り「集めたもの」を出す', L.units === 'text,collected' && L.panes[1].insp, JSON.stringify(L));
    await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(page);
    L = await layoutOf(page);
    check('AC3 語義タブへ戻せる（記録タブの選択も外れる）', L.units === 'text,dict' && L.tabs === '記録|語義*|用例|関連箇所' && await page.$eval('.cmp-itab[data-itab="collected"]', (b) => b.getAttribute('aria-selected')) === 'false', JSON.stringify(L));
    check('AC3 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
