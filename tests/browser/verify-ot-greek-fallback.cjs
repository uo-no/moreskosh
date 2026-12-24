#!/usr/bin/env node
/**
 * verify-ot-greek-fallback.cjs — 訳の無い言語の旧約は「ギリシャ語で読む」で開く（キュー #836）。
 * 本番には接続しない（lib/screen-env.cjs の模擬とテストデータだけ）。実行：node tests/browser/verify-ot-greek-fallback.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve, openPage, settle } = require('./lib/screen-env.cjs');

let fail = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const state = (page) => page.evaluate(() => ({
  path: location.pathname,
  trans: _transA,
  text: document.getElementById('bible-text-area').textContent.replace(/\s+/g, ' ').trim(),
}));
const greek = (s) => s.trans === 'GREEK_TEXT' && /[\u0370-\u03ff\u1f00-\u1fff]{3}/.test(s.text) && !s.text.includes('データが見つかりません');
const show = (s) => `${s.path} ${s.trans} ${s.text.slice(0, 40)}`;
const go = async (page, book, ch) => { await page.evaluate(([b, c]) => _navTo(b, c), [book, ch]); await settle(page); };

async function run(browser, base, vp) {
  const { ctx, page } = await openPage(browser, base, vp);
  const open = async (p) => { await page.goto(base + p); await settle(page, 1200); return state(page); };
  const n = (s) => `${vp} ${s}`;
  try {
    for (const [p, path] of [['/en/GEN/1', '/GEN/1'], ['/sv/GEN/1', '/GEN/1'], ['/en/PSA/22', '/PSA/22'], ['/en/GEN/1/3', '/GEN/1/3'], ['/en/GEN/1/WEB', '/GEN/1']]) {
      const s = await open(p);
      check(n(`${p} はギリシャ語で開き、URL に /GR が付かない`), greek(s) && s.path === path, show(s));
    }
    await open('/en/GEN/1');
    await go(page, 'GEN', 2);
    let s = await state(page);
    check(n('章送りで次の章もギリシャ語'), greek(s) && s.path === '/GEN/2', show(s));
    await go(page, 'ROM', 1);
    s = await state(page);
    check(n('新約へ移ると WEB に戻る'), s.trans === 'WEB' && s.path === '/ROM/1' && /Paul/.test(s.text), show(s));
    await page.goBack(); await settle(page);
    s = await state(page);
    check(n('戻るで旧約へ戻るとギリシャ語'), greek(s) && s.path === '/GEN/2', show(s));
    await page.evaluate(() => _sbSelectMode('WEB')); await settle(page);
    s = await state(page);
    check(n('旧約で WEB を選んでもエラーにならずギリシャ語'), greek(s), show(s));
    await open('/en/GEN/1/GR');
    await go(page, 'ROM', 1);
    s = await state(page);
    check(n('自分で選んだギリシャ語表示は新約でも保つ'), s.trans === 'GREEK_TEXT' && s.path === '/ROM/1/GR', show(s));
    s = await open('/ja/GEN/1');
    check(n('日本語の旧約は口語訳のまま'), s.trans === 'JA1955' && s.path === '/GEN/1' && s.text.includes('はじめに神は'), show(s));
    s = await open('/en/ROM/1');
    check(n('英語の新約は WEB のまま'), s.trans === 'WEB' && /Paul/.test(s.text), show(s));
    if (vp === 'sp') {
      await open('/en/GEN/1');
      await page.locator('.verse-num, .v-num, .verse-number').first().click();
      await settle(page);
      const v = await page.evaluate(() => ({ head: document.querySelectorAll('.mvv-inline-translation').length, words: document.querySelector('#mobile-inspector-area')?.textContent || '' }));
      check(n('旧約の節を開くと、空の訳名の見出しが出ない'), v.head === 0 && v.words.includes('ἀρχῇ'), `見出し ${v.head}`);
    }
    check(n('ページのエラーが無い'), page.errors.length === 0, page.errors.join(' / '));
  } finally { await ctx.close(); }
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try { for (const vp of ['sp', 'pc']) await run(browser, base, vp); }
  finally { await browser.close(); srv.close(); }
  console.log(`\n${total - fail}/${total} PASS`);
  process.exit(fail ? 1 : 0);
})();
