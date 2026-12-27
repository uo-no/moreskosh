#!/usr/bin/env node
/**
 * verify-pdf-clarity.cjs — /pdf の Clarity イベント pdf_print（キュー #900）のブラウザ検証
 *
 * public/ を静的配信し、https://moreskosh.com/ への要求をその配信へ回して本番ドメインとして開く（外へは何も出さない）。
 * Clarity のタグは空のスクリプトに差し替えるので、呼び出しは window.clarity.q に積まれたまま残る。確かめること：
 *   1. 「印刷・PDF に保存」1回につき、pdf_print が1回と、ページ数の区分（1-3／4+）だけが送られる
 *   2. 語・箇所の内容や利用者の情報が、送る値に含まれない
 *   3. 本番ドメイン以外（127.0.0.1・プレビューのドメイン）では、タグの読み込みもイベントもない（#838）
 *
 * 実行：node tests/browser/verify-pdf-clarity.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

let fail = 0;
const ok = (cond, label, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) fail++; };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* origin を開き、input の冊子を作る。printed は window.print の代わりに数える */
  async function open(origin, input) {
    const ctx = await browser.newContext();
    const tags = [];
    await ctx.addInitScript(() => { window.print = () => {}; });
    await ctx.route(/.*/, async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname.endsWith('clarity.ms')) { tags.push(u.href); return route.fulfill({ contentType: 'text/javascript', body: '' }); }
      if (u.origin === origin) {
        const res = await route.fetch({ url: base + u.pathname + u.search });
        return route.fulfill({ response: res });
      }
      if (u.hostname === '127.0.0.1') return route.continue();
      return route.abort();
    });
    const page = await ctx.newPage();
    await page.goto(`${origin}/pdf?url=${encodeURIComponent(input)}`, { waitUntil: 'load' });
    await page.locator('#pdf-result').waitFor({ state: 'visible', timeout: 90000 });
    return { ctx, page, tags };
  }
  const calls = (page) => page.evaluate(() => (window.clarity ? (window.clarity.q || []).map((a) => Array.from(a)) : null));
  const click = (page) => page.locator('#pdf-print').click();
  const expected = (cat) => [['set', 'pdf_print_pages', cat], ['event', 'pdf_print']];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  for (const c of [
    { input: 'moreskosh.com/MAT/11/28', cat: '1-3' },
    { input: 'moreskosh.com/ROM/1', cat: '4+' },
  ]) {
    const { ctx, page, tags } = await open('https://moreskosh.com', c.input);
    ok(tags.length === 1, `本番ドメイン ${c.input}：Clarity のタグを読み込む`);
    ok(same(await calls(page), []), `${c.input}：冊子を作っただけでは何も送らない`);
    await click(page);
    const first = await calls(page);
    ok(same(first, expected(c.cat)), `${c.input}：1回押すと pdf_print が1回、区分 ${c.cat} だけ`, JSON.stringify(first));
    await click(page); // 2回目も、押した回数として数える（4ページ以上の冊子は枠を使い切って止まるが、数える）
    const second = await calls(page);
    ok(same(second, [...expected(c.cat), ...expected(c.cat)]), `${c.input}：もう1回押すと同じ2件が1組だけ増える（語・箇所・利用者情報なし）`, JSON.stringify(second));
    await ctx.close();
  }

  for (const origin of [base, 'https://preview.moreskosh.pages.dev']) {
    const { ctx, page, tags } = await open(origin, 'moreskosh.com/MAT/11/28');
    await click(page);
    ok(tags.length === 0 && (await calls(page)) === null, `${new URL(origin).hostname}：タグもイベントもない（#838）`);
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `${fail} FAIL` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
