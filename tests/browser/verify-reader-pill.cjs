#!/usr/bin/env node
/**
 * verify-reader-pill.cjs — BibleGreen スマホ読書モードの下部ピル（キュー #724）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *  A. スマホ幅 390×844（≤760px）
 *   A1. 上部ヘッダーが無い。本文は画面の上端から始まる
 *   A2. 下部に1行のピル［箇所▾｜読み方▾｜⋯］。高さ 52px・中身 44px 以上・文字 14.4px。ホームバー領域（safe-area）を避けた位置
 *   A3. FAB（右下の丸ボタン）は出ない
 *   A4. 箇所ピルを押すと従来の書物｜章｜節の3列シートが開き、書・章を選んで移動できる。シート表示中はピルを隠す
 *   A5. 読み方ピルを押すと読み方シートが開き、選ぶとピルのラベルが追随する
 *   A6. ⋯ メニュー：ハイライト・最近読んだ箇所・使い方ガイド（従来）＋言語・検索（FAB の代わり）
 *   A7. 本文の最後の行がピルに隠れない（下余白がピルの高さ以上）
 *   A8. 語の吹き出しが出ている間はピルを隠す（重ならない）
 *  B. 幅 360×740 でもピルが画面内に収まる
 *  C. 761〜900px（820×1000）と PC（1280×800）：従来どおり（ヘッダーあり・ピルなし。820 は FAB あり）
 *
 * 実行：node tests/browser/verify-reader-pill.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS  ' + name + (detail ? '  — ' + detail : '')); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '  — ' + detail : '')); }
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

async function open(browser, base, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', hasTouch: w < 800 });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(base + '/?book=JHN&ch=1', { waitUntil: 'networkidle' }).catch(() => {});
  await page.waitForSelector('#bible-text-area .verse-block', { timeout: 20000 });
  await page.waitForTimeout(1200);
  return { ctx, page };
}
const rect = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s); if (!e) return null;
  const b = e.getBoundingClientRect(); const cs = getComputedStyle(e);
  return { d: cs.display, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom), fs: cs.fontSize };
}, sel);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    /* ───────── A：スマホ 390×844 ───────── */
    {
      const { ctx, page } = await open(browser, base, 390, 844);
      const header = await rect(page, '.app-header');
      const area = await rect(page, '#main-reading-area');
      check('A1 上部ヘッダーが無く、本文は画面の上端から始まる', header && header.d === 'none' && area && area.y <= 1, JSON.stringify({ header, areaY: area && area.y }));
      const pill = await rect(page, '#mobile-pill');
      const parts = await page.evaluate(() => ['#mobile-pill-loc', '#mobile-pill-mode', '#mobile-pill-more'].map((s) => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { s, h: Math.round(b.height), fs: getComputedStyle(e).fontSize }; }));
      check('A2 下部に1行のピル：高さ 52px・タップ領域 44px 以上', pill && pill.d === 'flex' && pill.h === 52 && parts.every((p) => p.h >= 44), JSON.stringify({ pill, parts }));
      check('A2 文字 14.4px（箇所・読み方）', parts.slice(0, 2).every((p) => p.fs === '14.4px'), JSON.stringify(parts));
      check('A2 画面の下端に寄り、左右に余白（safe-area を避けた位置）', pill && pill.b <= 844 - 8 + 1 && pill.x >= 12 && pill.r <= 390 - 12 + 1, JSON.stringify(pill));
      const labels = await page.evaluate(() => ({ loc: document.getElementById('mobile-pill-loc-label').textContent.trim(), mode: document.getElementById('mobile-pill-mode-label').textContent.trim() }));
      check('A2 ラベル：箇所（ヨハネ／John 1）と今の読み方', /John|ヨハネ/.test(labels.loc) && labels.mode.length > 0, JSON.stringify(labels));
      const fab = await rect(page, '#mobile-fab');
      check('A3 FAB は出ない', fab && fab.d === 'none', JSON.stringify(fab));
      await shot(page, 'reader-390-read');

      /* A7：最後の行がピルに隠れない（読み終わりの余白） */
      const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('main-reading-area')).paddingBottom));
      check('A7 本文の下余白がピルの高さ（52px＋下の余白）以上', pad >= 52 + 8, 'paddingBottom=' + pad);

      /* A4：箇所シート */
      await page.click('#mobile-pill-loc');
      await page.waitForTimeout(500);
      const pk = await page.evaluate(() => ({ open: document.getElementById('mobile-book-picker').classList.contains('mbp-open'), cols: document.querySelectorAll('#mobile-book-picker-content .mbp-col').length, pill: getComputedStyle(document.getElementById('mobile-pill')).display }));
      check('A4 箇所ピル → 書物｜章｜節の3列シート。シート表示中はピルを隠す', pk.open && pk.cols === 3 && pk.pill === 'none', JSON.stringify(pk));
      await shot(page, 'reader-390-picker');
      /* 書を選んで章を選ぶ（ローマ人への手紙 3 章へ） */
      await page.click('#mbp-col-book [data-book="ROM"], #mbp-col-book >> text=/Romans|ローマ/');
      await page.waitForTimeout(300);
      await page.click('#mbp-col-ch >> text=/^3$/');
      await page.waitForTimeout(500);
      const open2 = await page.evaluate(() => ({ pk: document.getElementById('mobile-book-picker').classList.contains('mbp-open'), foot: !document.getElementById('mbp-open-chapter').hidden }));
      if (open2.pk && open2.foot) { await page.click('#mbp-open-chapter'); await page.waitForTimeout(1500); }
      const moved = await page.evaluate(() => ({ book: AppState.location.book && AppState.location.book.key, ch: AppState.location.chapter, label: document.getElementById('mobile-pill-loc-label').textContent.trim(), pill: getComputedStyle(document.getElementById('mobile-pill')).display }));
      check('A4 3列で選んだ箇所へ移動し、ピルのラベルが追随（ピルが戻る）', moved.book === 'ROM' && moved.ch === 3 && /Romans|ローマ/.test(moved.label) && moved.pill === 'flex', JSON.stringify(moved));

      /* A5：読み方シート */
      await page.click('#mobile-pill-mode');
      await page.waitForTimeout(500);
      const md = await page.evaluate(() => ({ open: document.getElementById('mobile-mode-picker').classList.contains('mmp-open'), rows: document.querySelectorAll('#mobile-mode-picker-content .mmp-row').length, pill: getComputedStyle(document.getElementById('mobile-pill')).display }));
      check('A5 読み方ピル → 読み方シート（ピルは隠れる）', md.open && md.rows >= 3 && md.pill === 'none', JSON.stringify(md));
      await page.click('#mobile-mode-picker-content .mmp-row:nth-child(2)');
      await page.waitForTimeout(1500);
      const md2 = await page.evaluate(() => ({ label: document.getElementById('mobile-pill-mode-label').textContent.trim(), a: _transA, pill: getComputedStyle(document.getElementById('mobile-pill')).display }));
      check('A5 読み方を選ぶとピルのラベルが追随する', md2.a === 'WORD_ORDER' && /Word order|語順/i.test(md2.label) && md2.pill === 'flex', JSON.stringify(md2));

      /* A6：⋯ メニュー */
      await page.click('#mobile-pill-more');
      await page.waitForTimeout(300);
      const mm = await page.evaluate(() => {
        const m = document.getElementById('mobile-more-menu'); const vis = (e) => !!e && e.getClientRects().length > 0;
        const r = m.getBoundingClientRect(); const p = document.getElementById('mobile-pill').getBoundingClientRect();
        return { open: m.classList.contains('open'), items: [...m.querySelectorAll('.mobile-more-item')].filter(vis).length, lang: m.querySelectorAll('.mpill-lang-b').length, search: vis([...m.querySelectorAll('.mobile-more-item')].find((b) => /search|検索/i.test(b.textContent))), above: r.bottom <= p.top + 1, expanded: document.getElementById('mobile-pill-more').getAttribute('aria-expanded'), src: vis(document.getElementById('mobile-more-source')) };
      });
      check('A6 ⋯：ハイライト・最近（日本語 UI は使い方ガイドも）＋言語（3つ）・検索がピルの上に開く', mm.open && mm.items >= 4 && mm.lang === 3 && mm.search && mm.above && mm.expanded === 'true' && !mm.src, JSON.stringify(mm));
      await shot(page, 'reader-390-more');
      await page.keyboard.press('Escape');
      await page.evaluate(() => _moreMenuClose());

      /* A8：語の吹き出し */
      await page.evaluate(() => { const c = document.querySelector('#bible-text-area .verse-block .wlv-chip, #bible-text-area .verse-block .ja-seg'); if (c) c.click(); });
      await page.waitForTimeout(800);
      const pk2 = await page.evaluate(() => ({ peek: !!document.getElementById('word-peek'), pill: getComputedStyle(document.getElementById('mobile-pill')).display }));
      check('A8 語の吹き出しが出ている間はピルを隠す（出ていなければ検証対象外）', !pk2.peek || pk2.pill === 'none', JSON.stringify(pk2));
      check('A 実行時エラーなし', page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }

    /* A9：URL Import 経由のセッションでは、ヘッダーの「元の聖書サイトを開く」の代わりに ⋯ メニューへ出す（導線を失わない） */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true });
      await ctx.addInitScript(() => { try { sessionStorage.setItem('app_url_import_source', 'https://example.com/bible'); } catch (_) {} });
      const page = await ctx.newPage();
      await page.goto(base + '/?book=JHN&ch=1', { waitUntil: 'networkidle' }).catch(() => {});
      await page.waitForSelector('#bible-text-area .verse-block', { timeout: 20000 });
      await page.waitForTimeout(800);
      await page.click('#mobile-pill-more');
      await page.waitForTimeout(300);
      const src = await page.evaluate(() => { const b = document.getElementById('mobile-more-source'); return { shown: !b.hidden && b.getClientRects().length > 0, text: b.textContent.trim() }; });
      check('A9 元サイトのセッションでは ⋯ に「元の聖書サイトを開く」が出る', src.shown && src.text.length > 0, JSON.stringify(src));
      await ctx.close();
    }

    /* ───────── B：360×740 ───────── */
    {
      const { ctx, page } = await open(browser, base, 360, 740);
      const pill = await rect(page, '#mobile-pill');
      const parts = await page.evaluate(() => ['#mobile-pill-loc', '#mobile-pill-mode', '#mobile-pill-more'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { s, l: Math.round(b.left), r: Math.round(b.right) }; }));
      check('B 幅360でもピルと3つのボタンが画面内に収まる', pill && pill.r <= 360 && parts.every((p) => p.l >= 0 && p.r <= 360) && parts[0].r <= parts[1].l + 1 && parts[1].r <= parts[2].l + 1, JSON.stringify({ pill, parts }));
      await shot(page, 'reader-360-read');
      await ctx.close();
    }

    /* ───────── C：761〜900px と PC は従来どおり ───────── */
    for (const [w, h, fabOn] of [[820, 1000, true], [1280, 800, false]]) {
      const { ctx, page } = await open(browser, base, w, h);
      const header = await rect(page, '.app-header');
      const pill = await rect(page, '#mobile-pill');
      const fab = await rect(page, '#mobile-fab');
      const area = await rect(page, '#main-reading-area');
      check(`C ${w}px：ヘッダーあり・ピルなし・FAB は${fabOn ? 'あり（従来）' : 'なし'}`, header && header.d !== 'none' && header.h > 40 && pill && pill.d === 'none' && fab && ((fab.d !== 'none') === fabOn), JSON.stringify({ header, pill, fab }));
      check(`C ${w}px：本文はヘッダーの下から始まる`, area && area.y >= 40, JSON.stringify(area));
      await shot(page, 'reader-' + w);
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
