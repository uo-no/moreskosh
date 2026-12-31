#!/usr/bin/env node
/**
 * verify-prep-inspector.cjs — 作業台の右の面（タブ式。キュー #615・UIUX-2。#901 で［比較｜関連｜辞書］）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（PC 幅・ログイン中）で確かめる。
 * 番号は #615 の受け入れ条件に対応する。
 *   AC1. 初期表示が 中央=本文／右=比較 で開く（#901）。保存済みの旧構成（ジャンルで組んだ面・壊れた値）でも初回は標準レイアウトで、エラーなく開く
 *   AC2. 4分布すべてに、「辞書」のタブ→チップの2クリック以内で到達できる（チップの現在値が常に見える）
 *   AC3. 左の面の「記録」で面が置き換わらず、右に一覧が開く。閉じれば本文作業に戻れる
 *   AC4. ROM 1:1–7 で従来見られた全情報（辞書10語・各分布・集めたもの空状態文言・本文の読み方4種）が新しい構造でも到達可能
 *   あわせて：ジャンルのセレクトがどこにも無い・ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-inspector.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { signInBrowser } = require('./lib/account-session.cjs');
const { WD, openWord } = require('./lib/prep-word-detail.cjs');   /* #922 */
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
  const browser = signInBrowser(sameTabEntries(await chromium.launch()));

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
    const { ctx, page } = await open('/prep/ROM/1/1-7');
    const L = await layoutOf(page);
    const [a, b] = L.panes;
    check('AC1 初期表示：中央=本文（面0）／右=比較（面1）', L.panes.length === 2 && a.unit === 'read' && !a.insp && b.insp && b.unit === 'text' && b.left > a.left && L.insp.tab === 'cmp', JSON.stringify(L));
    check('AC1 インスペクタのタブは［比較｜関連｜辞書］（#901）で、比較が押下状態', L.tabs === '比較*|関連|辞書', L.tabs);
    check('AC1 ジャンルのセレクトがどこにも無い', L.genre === 0);
    check('AC1 本文の列は「この列を閉じる」で閉じられる（#966）', (await page.$$('.cmp-pane[data-idx="0"] [data-act="col-x"]:not([hidden])')).length === 1);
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
    const { ctx, page } = await open('/prep/ROM/1/1-7', { compare_config_v1: JSON.stringify(conf) });
    const L = await layoutOf(page);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')));
    check(`AC1 保存済みの${name}：初回は標準レイアウト（中央=本文／右=比較）で開く`, L.units === 'read,text' && L.panes[1].insp && saved.layout === '2h' && saved.panes.join() === 'read,insp' && saved.uiv === 901, JSON.stringify(L) + ' saved=' + JSON.stringify({ layout: saved.layout, panes: saved.panes }));
    check(`AC1 保存済みの${name}：文字サイズの設定は残る・エラーなし`, saved.font === 2 && page.errors.length === 0, page.errors.join(' / '));
    /* 2回目以降は、利用者が組んだ構成のまま開く（毎回は戻さない） */
    await page.evaluate(() => window.__compare.setLayout('1')); await settle(page);
    await page.reload(); await settle(page);
    const L2 = await layoutOf(page);
    check(`AC1 保存済みの${name}：標準に戻すのは初回だけ（右の面を閉じて開き直すと閉じたまま）`, L2.panes.length === 1 && L2.panes[0].unit === 'read', JSON.stringify(L2.panes));
    await ctx.close();
  }

  /* ───── AC2・AC4：用例の4つに「もう少し見る」1回で届く（#922）／ROM 1:1–7 の情報 ───── */
  {
    const { ctx, page } = await open('/prep/ROM/1/1-7');
    const P = '.cmp-pane[data-insp="1"]';
    const textPane = await page.$('.cmp-pane[data-idx="0"]');
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-idx="0"]').__keep = 1; });
    /* 辞書（語タブ）：ROM 1:1 の10語 */
    await page.click(`${P} .cmp-itab[data-itab="dict"]`); await settle(page);
    const n1 = await page.$$eval(`${P} .cmp-card`, (cs) => cs.filter((c) => { const t = c.querySelector('.cmp-card-h'); return t; }).length);
    const v1 = await page.evaluate(() => window.__compare.state.range.filter((t) => Number(t.verse) === 1).length);
    check('AC4 語タブ：ROM 1:1 の辞書カードが10語（範囲の1節の語数と一致）', n1 === 10 && v1 === 10, `cards=${n1} tokens=${v1}`);
    /* #922：開いた語の「もう少し見る」1回で、4つとも隣の面に順に出る */
    await page.click(`${P} .cmp-card.is-sense > .cmp-card-h`); await settle(page);
    await openWord(page);
    for (const [id, label] of Object.entries(DISTS)) {
      const r = await page.evaluate(([w, u]) => { const s = document.querySelector(`${w} .cmp-use-s[data-use="${u}"]`); return s ? { t: s.querySelector('.cmp-use-t').textContent, txt: s.textContent.trim().length, fail: !!s.querySelector('.cmp-fail, :scope > .cmp-empty') } : null; }, [WD, id]);
      check(`AC4 用例「${label}」：「もう少し見る」1回で内容が出る（読み込み失敗なし）`, !!r && r.t === label && r.txt > 20 && !r.fail, JSON.stringify(r));
    }
    await shot(page, 'ac2-word-detail');
    check('AC2 語の詳細を開いても中央の本文面は置き換わらない', await page.evaluate(() => document.querySelector('.cmp-pane[data-idx="0"]').__keep === 1));
    /* 本文の読み方（帯の切り替えで文の構造・語の役割。#966）も到達可能。本文の違いは該当節の印（#901） */
    const ropts = await page.$$eval('.cmp-pane[data-idx="0"] :is([data-act="bt-view"], [data-act="role-open"])', (os) => os.map((o) => o.dataset.k || 'role'));
    check('AC4 本文の読み方（帯に文の構造・語の役割）が中央の面から選べ、比較は右のタブにある', ropts.includes('da') && ropts.includes('role') && !!(await page.$(`${P} .cmp-itab[data-itab="cmp"]`)), JSON.stringify({ ropts }));
    /* 語の詳細を出したまま別の語を選ぶと、辞書も詳細もその語に替わる */
    const vid = await page.evaluate(() => window.__compare.state.range.find((t) => Number(t.verse) === 2).verseId);
    await openWord(page, vid); await settle(page);
    check('AC4 語の詳細を出したまま語を選ぶと、辞書はその節に、詳細はその語に替わる', await page.$$eval(`${P} .cmp-card`, (cs, v) => cs.length > 0 && cs.every((c) => c.dataset.vid.slice(6, 9) === '002') && cs.some((c) => c.dataset.vid === v && c.classList.contains('is-open')), vid) && await page.$eval(`${WD} .cmp-body`, (b) => b.dataset.v) === vid);
    void textPane;
    check('AC2/AC4 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── AC3：「集めたもの」ボタン ───── */
  {
    const { ctx, page } = await open('/prep/ROM/1/1-7');
    await page.waitForFunction(() => document.querySelector('.cmp-side [data-side-act="rec"]'), null, { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-idx="0"]').__keep = 1; });
    await openRecord(page); await settle(page);
    let L = await layoutOf(page);
    const kept = await page.evaluate(() => document.querySelector('.cmp-pane[data-idx="0"]').__keep === 1);
    check('AC3 左の面の「記録」：面は置き換わらず（中央の本文はそのまま・面の数も同じ）、右に記録の一覧が開く（タブは選択なし。#901）', kept && L.units === 'read,collected' && L.panes.length === 2 && L.tabs === '比較|関連|辞書' && !(await page.$('#cmp-bar .cmp-coll-chip')), JSON.stringify(L));
    const empty = await page.$eval('.cmp-pane[data-insp="1"] .cmp-body', (b) => b.textContent);
    check('AC4 集めたもの：空状態の文言が出る', empty.includes('記録はまだありません'), empty.slice(0, 80));
    await shot(page, 'ac3-collected-tab');
    /* #661：「集めたもの」はタブ1つ＋箇所バーのショートカット1つ（件数 0 のときは件数を出さない） */
    const badge = await page.evaluate(() => ({ headerBtn: !!document.querySelector('#cmp-bar .cmp-coll-chip'), tabs: document.querySelectorAll('[data-side-act="rec"]').length, t: document.querySelector('[data-side-act="rec"]').textContent }));
    check('AC3 記録の一覧の入口は左の面の1つ・ヘッダーに記録のボタンは無い（#771）', !badge.headerBtn && badge.tabs === 1, JSON.stringify(badge));
    /* 閉じれば本文作業に戻れる：インスペクタの × → 本文だけ。もう一度ボタンでタブが開く */
    await page.click('.cmp-pane[data-insp="1"] [data-act="col-x"]'); await settle(page);
    L = await layoutOf(page);
    const wide = await page.evaluate(() => { const p = document.querySelector('.cmp-pane[data-idx="0"]'); return p.getBoundingClientRect().width / (document.getElementById('cmp-main').getBoundingClientRect().width - document.querySelector('.cmp-side').getBoundingClientRect().width); });
    check('AC3 インスペクタを閉じると本文だけの面に戻る（本文作業が続けられる）', L.units === 'read' && L.insp.idx === -1 && wide > 0.95, JSON.stringify(L) + ' w=' + wide.toFixed(2));
    const vid = await page.evaluate(() => window.__compare.state.range[3].verseId);
    await page.evaluate((v) => window.__compare.selectToken(v), vid); await settle(page);
    check('AC3 本文だけの状態でも語を選べる（エラーなし）', (await page.$$('.cmp-pane[data-idx="0"] .cmp-sel')).length > 0 && page.errors.length === 0, page.errors.join(' / '));
    await openRecord(page); await settle(page);
    L = await layoutOf(page);
    check('AC3 閉じたあとで左の「記録」：右の面が戻り記録の一覧を出す', L.units === 'read,collected' && L.panes[1].insp, JSON.stringify(L));
    await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(page);
    L = await layoutOf(page);
    check('AC3 辞書のタブへ移れる', L.units === 'read,dict' && L.tabs === '比較|関連|辞書*', JSON.stringify(L));
    check('AC3 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
