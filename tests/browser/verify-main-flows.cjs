#!/usr/bin/env node
/**
 * verify-main-flows.cjs — 主要動線の受け入れテスト（キュー #782）。利用者と同じ操作（入力して開く・押す・戻る）で通す。
 *
 *   A. 箇所を開く → 語を押す → メモを書く → 書き出す（テキストと「全部の控え」）
 *   B. 検索 → 「本文で読む」で箇所へ → 戻る
 *   C. 比較の節送り（スマホ幅：1節ずつのページ送り／PC 幅：箇所シートで範囲を替える。前／次のボタンは #954 で外した）
 *
 * それぞれスマホ幅と PC 幅で確かめる。本番には接続しない（lib/screen-env.cjs の模擬とテストデータだけ）。
 * 実行：npm run test:flows
 */
'use strict';
const pickPlace = require('./lib/pick-place.cjs');
const { openExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const { chromium } = require('playwright');
const { serve, openPage, settle, ROWS } = require('./lib/screen-env.cjs');
const { openTab } = require('./lib/prep-mobile-nav.cjs');

let fail = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const T = { timeout: 30000 };

const workspaceReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 60000 });
const download = async (page, selector) => {
  const [dl] = await Promise.all([page.waitForEvent('download', T), page.click(selector, T)]);
  return fs.readFileSync(await dl.path(), 'utf8');
};

/* A. 箇所を開く → 語を押す → メモを書く → 書き出す */
async function recordAndExport(browser, base, vp) {
  let { ctx, page, db } = await openPage(browser, base, vp, { login: true });
  const n = (s) => `A ${vp} ${s}`;
  try {
    await page.goto(base + '/prep/home');
    await page.fill('#dsh-q', 'ヨハネ 3:16', T);
    await page.press('#dsh-q', 'Enter');
    await page.waitForURL(/\/prep\/JHN\/3\/16/, T);
    await workspaceReady(page); await settle(page);
    check(n('ホームで箇所を入力すると、その箇所が開く'), await page.evaluate(() => window.__compare.state.ref.from === 16), page.url().replace(base, ''));

    /* 本文の「ἠγάπησεν」を押す */
    await page.locator('#cmp-main > .cmp-pane [data-token-id]', { hasText: 'ἠγάπησεν' }).first().click(T);
    await settle(page);
    const before = db.rows.length;
    /* #947：メモは PC＝右の面の「メモ」（語を選んでいれば語のメモ）、スマホ＝下端の「この語にメモ」（どちらも語のメモ）。語は見たもの（#934）に自動で残る */
    if (vp === 'sp') await page.click('.cmp-memofab', T);
    else await page.locator('.cmp-bar .cmp-pn-rec [data-pnrec="memo"]').click(T);   /* #901：右の面の見出し */
    await page.fill('#cmp-memo textarea', 'この語の気づき', T);
    await page.click('#cmp-memo [data-memo="save"]', T);
    await settle(page);
    const saved = db.rows[before];
    const want = 'word_card';
    check(n('語を押してメモを書くと、メモが1件できる'), db.rows.length === before + 1 && saved.kind === want && saved.body === 'この語の気づき' && saved.book === 'JHN' && saved.verse === 16 && saved.lemma === 'ἀγαπάω', JSON.stringify(saved && [saved.kind, saved.lemma, saved.book, saved.chapter, saved.verse]));

    page = await openExport(page);   /* #954：新しいタブ */
    /* #935：書き出しは「この箇所」から始まる。いま記録した語とメモが一覧に入っている */
    await page.waitForSelector('#cmp-pex [data-pex="txt"]:not([disabled])', T);
    const here = await download(page, '#cmp-pex [data-pex="txt"]');
    check(n('この箇所の書き出しに、翻訳・自分のメモ・いま書いたメモ（語も）が入る'), here.includes('この語の気づき') && /^\uFEFF?ヨハネの福音書 3:16/.test(here) && here.includes('口語訳') && here.includes(ROWS[0].body) && here.includes('ἀγαπάω'), `${here.length} 字`);
    await page.click('#cmp-export [data-exp-tab="all"]', T);
    await page.waitForSelector('#cmp-export [data-exp="txt"]:not([disabled])', T);
    const txt = await download(page, '#cmp-export [data-exp="txt"]');
    check(n('テキストで書き出すと、自分のメモが入る'), txt.includes('ヨハネの福音書 3:16') && txt.includes(ROWS[0].body), `${txt.length} 字`);

    await page.click('#cmp-export .cmp-exp-all', T);
    await page.waitForURL(/\/account/, T);
    const data = JSON.parse(await download(page, '[data-export="json"] >> visible=true'));
    check(n('「全部の控え」に、いま書いたメモが入る'), data.collected.some((r) => r.kind === want && r.body === 'この語の気づき' && r.book === 'JHN'), `${data.collected.length} 件`);
    check(n('ページのエラーなし'), page.errors.length === 0, page.errors.join(' | '));
  } finally { await ctx.close(); }
}

/* B. 検索 → 箇所へ移動 → 戻る */
async function searchAndBack(browser, base, vp) {
  const { ctx, page } = await openPage(browser, base, vp);
  const n = (s) => `B ${vp} ${s}`;
  const moreBtn = () => page.locator('.hit-more-btn').first();
  const firstHit = () => page.locator('.hit-open-btn-lg').first();
  try {
    await page.goto(base + '/ja/search');
    await page.waitForFunction(() => document.documentElement.classList.contains('s-booted'), null, { timeout: 90000 });
    await page.fill('#unified-search-input', 'ἀγαπητός', T);
    await page.press('#unified-search-input', 'Enter');
    await moreBtn().waitFor({ timeout: 90000 });
    await settle(page);
    const searchUrl = page.url();
    const hits = await page.locator('.hit-open-btn-lg').count();
    const href = await firstHit().getAttribute('href');
    check(n('語を検索すると、結果と「本文で読む」が出る'), hits > 0 && !!href, `${hits} 件・${href}`);

    await moreBtn().click(T);   /* 節の操作は「…」の中（#842） */
    await firstHit().click(T);
    await page.waitForSelector('.jp-text .ja-seg', { timeout: 60000 });
    await settle(page);
    const ref = await page.evaluate(() => location.pathname);
    check(n('「本文で読む」で、その箇所の本文が開く'), /\/MAT\/3/.test(ref) && await page.locator('.jp-text').first().isVisible(), page.url().replace(base, ''));

    await page.goBack();
    if (vp === 'sp') {   /* スマホ幅は節の画面で開く。1回戻ると章の本文、もう1回で検索結果（画面の階層どおり） */
      await page.waitForURL(/\/MAT\/3$/, T);
      check(n('戻る1回目は、同じ章の本文'), await page.locator('.jp-text').first().isVisible(), page.url().replace(base, ''));
      await page.goBack();
    }
    await moreBtn().waitFor({ timeout: 90000 });
    await settle(page);
    const q = await page.inputValue('#unified-search-input');
    check(n('戻ると、同じ検索の結果に戻る'), q === 'ἀγαπητός' && page.url() === searchUrl && await firstHit().getAttribute('href') === href, `${q}・${page.url().replace(base, '')}`);
    check(n('ページのエラーなし'), page.errors.length === 0, page.errors.join(' | '));
  } finally { await ctx.close(); }
}

/* C. 比較の節送り */
async function compareStep(browser, base, vp) {
  const { ctx, page } = await openPage(browser, base, vp, { login: true });
  const n = (s) => `C ${vp} ${s}`;
  try {
    await page.goto(base + '/prep/JHN/3/16-18');
    await workspaceReady(page); await settle(page);
    if (vp === 'sp') {
      await openTab(page, 'cmp');
      await settle(page);
      const at = () => page.evaluate(() => {
        const pn = document.querySelector('#cmp-pn'), box = pn.querySelector('.cmp-pn-c').getBoundingClientRect();
        const seen = [...pn.querySelectorAll('.cmp-verse[data-v]')].filter((v) => { const r = v.getBoundingClientRect(); const x = r.left + r.width / 2; return r.width && x > box.left && x < box.right; });
        return { label: pn.querySelector('.cmp-pg-n').textContent, v: seen.map((v) => v.dataset.v).join(), prev: !pn.querySelector('[data-act="pg-prev"]').disabled };
      });
      const step = async (act) => { await page.click(`#cmp-pn .cmp-pg-b[data-act="${act}"]`, T); await page.waitForTimeout(900); return at(); };
      const a = await at();
      const b = await step('pg-next');
      const c = await step('pg-next');
      const d = await step('pg-prev');
      check(n('比較は16節から始まり、先頭では戻れない'), a.label === '3:16' && a.v === '16' && !a.prev, JSON.stringify(a));
      check(n('次の節へ2回送ると、17節・18節が出る'), b.label === '3:17' && b.v === '17' && c.label === '3:18' && c.v === '18', JSON.stringify([b, c]));
      check(n('前の節へ戻ると17節'), d.label === '3:17' && d.v === '17', JSON.stringify(d));
    } else {
      const at = () => page.evaluate(() => ({ path: location.pathname, v: [...document.querySelectorAll('#cmp-main > .cmp-pane[data-unit="text"] .cmp-verse[data-v]')].map((x) => x.dataset.v).join() }));
      const step = async (from, to) => { await pickPlace(page, { from, to }); await page.waitForFunction((v) => window.__compare.state.ref.from === v, from, T); await workspaceReady(page); await settle(page); return at(); };
      const a = await at();
      const b = await step(19, 21);
      const c = await step(16, 18);
      check(n('比較に16–18節が並ぶ'), a.v === '16,17,18', JSON.stringify(a));
      check(n('箇所シートで19–21節へ移ると、比較も19–21節'), b.path === '/prep/JHN/3/19-21' && b.v === '19,20,21', JSON.stringify(b));
      check(n('16–18節を開くと元に戻る'), c.path === a.path && c.v === a.v, JSON.stringify(c));
    }
    check(n('ページのエラーなし'), page.errors.length === 0, page.errors.join(' | '));
  } finally { await ctx.close(); }
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const flow of [recordAndExport, searchAndBack, compareStep]) {
      for (const vp of ['sp', 'pc']) {
        try { await flow(browser, base, vp); }
        catch (e) { check(`${flow.name} ${vp} 途中で止まった`, false, e.message.split('\n').slice(0, 4).join(' / ')); }
      }
    }
  } finally { await browser.close(); srv.close(); }
  console.log(`\n${total - fail}/${total} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
