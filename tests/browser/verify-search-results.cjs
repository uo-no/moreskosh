#!/usr/bin/env node
/**
 * verify-search-results.cjs — Greekn の検索結果画面の見出しと節カード（キュー #842）のブラウザ検証
 *
 *   R1. 見出しは「語 → 意味 → 件数」の段。「78件・77節」は画面に1か所だけ（ἀγαπητός・ἀγαπάω、スマホ幅・PC幅）
 *   R2. 節の操作（本文で読む／ワークスペースで開く／＋ 記録する）は節カード右上の「…」の中だけ
 *   R3. 語のページの入口は見出し語1つ（「語義で整理済み」のボタンは無い）。語でも番号（G27）でも開く。キー操作でも開く
 *   R4. スマホ幅の「文法で絞り込む」はタブの行にあり、開いた面が前に出て操作できる（右下の丸いボタンは無い）
 *   R5. 「…」はキー操作（Enter・矢印・Esc）で使え、外を押すと閉じる。一番下のカードでも項目が画面で押せる
 *   あわせて：横にはみ出さない・ページのエラーなし
 *
 * 実行：node tests/browser/verify-search-results.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve, openPage } = require('./lib/screen-env.cjs');

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const T = { timeout: 90000 };

async function openWord(page, base, q) {
  await page.goto(base + '/ja/search/' + encodeURIComponent(q));
  await page.waitForSelector('.hit-card .hit-more-btn', T);
  await page.waitForSelector('#result-query-label.has-word-page', T);
  await page.waitForSelector('.hit-menu .fg-rec', { state: 'attached', timeout: 90000 });
}
const menuShown = (page) => page.$$eval('.hit-menu', (ms) => ms.filter((m) => m.getClientRects().length > 0).length);

async function run(browser, base, vp) {
  const { ctx, page } = await openPage(browser, base, vp);
  const n = (s) => `${vp} ${s}`;
  try {
    for (const [word, total] of [['ἀγαπάω', null], ['ἀγαπητός', '78件・77節']]) {
      await openWord(page, base, word);
      const h = await page.evaluate(() => {
        const box = (e) => { const r = e.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom) }; };
        const vis = (e) => e.getClientRects().length > 0;
        const label = document.getElementById('result-query-label');
        const lines = [...document.querySelectorAll('#result-count .result-count-line')];
        const totals = [...document.querySelectorAll('.result-count-total')].filter(vis);
        const t = totals[0] ? totals[0].textContent : '';
        return {
          text: label.textContent, lemma: box(label.querySelector('.rq-lemma')), gloss: box(label.querySelector('.rq-gloss')),
          lines: lines.map((l) => Object.assign(box(l), { text: l.textContent })), t,
          copies: t ? document.body.innerText.split(t).length - 1 : 0,
          verseCounts: (document.body.innerText.match(/\d+\s*節(?!を)/g) || []).length,
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      check(n(`R1 ${word}：語 → 意味 → 件数の順に段になる`), h.lemma.b <= h.gloss.t + 2 && h.lines.length === 2 && h.gloss.b <= h.lines[0].t + 2 && h.lines[0].b <= h.lines[1].t + 2, JSON.stringify(h));
      check(n(`R1 ${word}：合計（件・節）は1か所だけ`), /^\d+件・\d+節$/.test(h.t) && (!total || h.t === total) && h.copies === 1, `${h.t} ×${h.copies}`);
      check(n(`R1 ${word}：番号は件数の行、横にはみ出さない`), /^G\d+・/.test(h.lines[0].text) && h.over <= 0, `${h.lines[0].text} over=${h.over}`);
    }

    const ops = await page.evaluate(() => {
      const sel = '.hit-open-btn-lg, .fg-open, .fg-rec';
      const card = document.querySelector('.hit-card');
      return {
        outside: [...document.querySelectorAll('.hit-card')].flatMap((c) => [...c.querySelectorAll(sel)]).filter((e) => !e.closest('.hit-menu')).length,
        shown: [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0).length,
        items: [...card.querySelectorAll('.hit-menu .app-menu-item')].map((e) => e.textContent.trim()),
        round: !!document.getElementById('morph-filter-fab'), badge: /語義で整理済み/.test(document.body.innerText),
      };
    });
    check(n('R2 節の操作は「…」の中の3つだけ（外に無く、閉じている間は見えない）'), ops.outside === 0 && ops.shown === 0 && ops.items.join('/') === '本文で読む/ワークスペースで開く/＋ 記録する', JSON.stringify(ops));

    /* 「…」の操作 */
    const btn = page.locator('.hit-more-btn').first();
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    const f = await page.evaluate(() => ({ t: document.activeElement.textContent.trim(), inMenu: !!document.activeElement.closest('.hit-menu') }));
    check(n('R5 Enter で開き、矢印で項目を移れる'), await menuShown(page) === 1 && f.inMenu, JSON.stringify(f));
    await page.keyboard.press('Escape');
    check(n('R5 Esc で閉じ、「…」に戻る'), await menuShown(page) === 0 && await btn.evaluate((b) => b === document.activeElement));
    await btn.click();
    await page.mouse.click(5, 300);
    check(n('R5 外を押すと閉じる'), await menuShown(page) === 0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    await page.locator('.hit-more-btn:visible').last().click();
    const last = await page.evaluate(() => {
      const m = [...document.querySelectorAll('.hit-menu')].filter((e) => e.getClientRects().length > 0).pop();
      return [...m.querySelectorAll('.app-menu-item')].map((e) => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!at && (at === e || e.contains(at)); });
    });
    check(n('R5 一番下のカードでも、項目が隠れずに押せる'), last.length > 0 && last.every(Boolean), JSON.stringify(last));
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.scrollTo(0, 0));

    /* 文法で絞り込む */
    check(n('R4 右下の丸いボタンは無い'), !ops.round);
    if (vp === 'sp') {
      await page.locator('#morph-tab-btn').click(T);
      const s = await page.evaluate(() => {
        const head = document.querySelector('.search-filters .morph-sheet-head'); const r = head.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + 40, r.top + r.height / 2);
        return { h: r.height, front: !!at && head.contains(at) };
      });
      check(n('R4 タブの行の「文法で絞り込む」で開いた面が前に出る（見出しつき）'), s.h > 0 && s.front, JSON.stringify(s));
      await page.locator('.search-filters .morph-sheet-head button').click(T);
      check(n('R4 ×で閉じる'), await page.evaluate(() => !document.body.classList.contains('morph-filter-open') && document.querySelector('.search-filters .morph-sheet-head').getClientRects().length === 0));
    } else {
      check(n('R4 PC幅は検索窓の中のボタン（タブの行には出さない）'), await page.locator('#morph-box-btn').isVisible() && !(await page.locator('#morph-tab-btn').isVisible()));
    }

    /* 語のページの入口 */
    check(n('R3 「語義で整理済み」のボタンは無い'), !ops.badge);
    await page.locator('#result-query-label').focus();
    await page.keyboard.press('Enter');
    check(n('R3 見出し語（キー操作）で語のページが開く'), await page.waitForSelector('#igsd-page .igsd-head', { timeout: 20000 }).then(() => true, () => false));
    await openWord(page, base, 'G27');
    await page.locator('#result-query-label').click(T);
    check(n('R3 番号（G27）で検索しても、見出しから語のページが開く'), await page.waitForSelector('#igsd-page .igsd-head', { timeout: 20000 }).then(() => true, () => false));
    check(n('ページのエラーなし'), page.errors.length === 0, page.errors.join(' | '));
  } finally { await ctx.close(); }
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try { await Promise.all([run(browser, base, 'sp'), run(browser, base, 'pc')]); } finally { await browser.close(); srv.close(); }
  console.log(fail ? `\nFAIL ${fail} 件` : '\nすべて PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
