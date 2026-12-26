#!/usr/bin/env node
/**
 * verify-biblue.cjs — BiBlue（/biblue、キュー #865）のブラウザ検証。本番の _redirects・_headers を再現して配信する。
 *   A 最初の問い／B 本棚と表紙（ホバー・タップ）／C 7ステップを通す／D 再訪・2回目／E 途中から始める／F 数字・はみ出し・送信
 * 実行：node tests/browser/verify-biblue.cjs（SHOTS=<dir> で画像を保存）
 */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const { serve } = require('./lib/pdf-static-server.cjs');
let ng = 0;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  const errors = [], sent = [];
  async function open(opts, hash = '') {
    const ctx = await browser.newContext(opts), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', (r) => { if (!r.url().startsWith(base) || r.method() !== 'GET') sent.push(r.url()); });
    await page.goto(base + '/biblue' + hash, { waitUntil: 'networkidle' });
    return { ctx, page };
  }
  const shot = async (page, name, fullPage = true) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage }); };
  /* 滑らかなスクロールが止まるまで待つ */
  const still = (page) => page.evaluate(async () => { let y = -1, n = 0; while (n < 6) { await new Promise((r) => requestAnimationFrame(r)); n = scrollY === y ? n + 1 : 0; y = scrollY; } });
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const spine = (page, id) => page.locator(`[data-book="${id}"] .bb-spine`);
  /* 画面に出ている文字から、件数・割合・残りの書き方を探す（引用と本文は除く） */
  const counts = (page) => page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('.pl-quote,.pl-text,.pl-row-t,.pl-intro,script').forEach((x) => x.remove()); return (c.textContent.match(/\d+\s*(%|％|件|\/(?!\d+年)|人|個|ステップ|冊|日連続|点|位)|残り|あと\d/g) || []); });

  /* A・B：PC */
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 900 } });
    check('A 最初に1つだけ聞く。選択肢は3つで、ロバがいる', (await page.locator('[data-ask]').count()) === 3 && (await page.locator('[data-guide]').count()) === 1);
    await shot(page, 'pc-ask');
    await page.click('[data-ask="look"]');
    check('A 答えずに本棚へ進める。しおりは無い', (await page.locator('.bb-shelf').count()) === 6 && (await page.locator('.bb-ribbon:visible').count()) === 0);
    check('B 本は22冊。ロバは本棚にいない', (await page.locator('.bb-book').count()) === 22 && (await page.locator('[data-guide]').count()) === 0);
    await spine(page, 'isaiah').hover();
    check('B ホバーで表紙が見える（画面は移らない）', (await page.locator('.bb-cover').count()) === 1 && (await page.textContent('.bb-cover-t')) === 'イザヤ' && !new URL(page.url()).hash);
    await spine(page, 'world').hover();
    await page.locator('.bb-cover [data-open]').hover();
    await page.waitForTimeout(400);
    check('B 背から表紙へマウスを移しても閉じない。開くボタンは1つ', (await page.locator('.bb-cover [data-open]').count()) === 1);
    await shot(page, 'pc-shelf');
    await spine(page, 'world').click();
    check('B 背を押しても開かない', !new URL(page.url()).hash && (await page.locator('.bb-cover').count()) === 1);
    await page.keyboard.press('Escape');
    check('B Esc で閉じる', (await page.locator('.bb-cover').count()) === 0);
    await spine(page, 'world').press('Enter');
    await page.locator('.bb-cover [data-open]').press('Enter');
    await page.waitForSelector('.bb-steps');
    check('B 表紙のボタンでステップの一覧へ（7つ、すべて押せる）', (await page.locator('.bb-steps a[href]').count()) === 7);
    await page.goBack();
    await page.waitForSelector('.bb-case');
    check('B ブラウザの戻るで本棚へ', (await page.locator('.bb-book').count()) === 22);
    for (const w of [320, 768, 1280]) { await page.setViewportSize({ width: w, height: 900 }); check(`F 幅${w}：はみ出さない`, await fits(page)); }
    await ctx.close();
  }

  /* C・D：スマホで7ステップを通す */
  {
    const phone = { ...devices['iPhone 13'] }; delete phone.defaultBrowserType;
    const { ctx, page } = await open(phone);
    await shot(page, 'sp-ask');
    await page.tap('[data-ask="first"]');
    await page.waitForSelector('.bb-cover');
    check('C 創世記から始めると、しおりが付き、表紙が見える', (await page.locator('[data-book="world"] .bb-ribbon').count()) === 1 && (await page.textContent('#bb-at')).includes('全世界的取り扱い'));
    await shot(page, 'sp-shelf-start');
    for (const id of ['north', 'psalms', 'revelation']) {
      await spine(page, id).tap();
      await still(page);
      const b = await page.locator('.bb-cover').boundingBox();
      check(`C タップで表紙（${id}）。画面の中に収まる`, (await page.locator('.bb-cover').count()) === 1 && b.x >= 0 && b.x + b.width <= 390 && b.y >= 0 && b.y + b.height <= page.viewportSize().height && !new URL(page.url()).hash, b);
      if (id !== 'revelation') await shot(page, 'sp-cover-' + id, false);
    }
    check('F 本棚に件数・割合が無い。はみ出さない', !(await counts(page)).length && await fits(page), await counts(page));
    await spine(page, 'world').tap();
    await page.tap('.bb-cover [data-open]');
    await page.waitForSelector('.bb-steps');
    await shot(page, 'sp-list');
    await page.tap('.bb-steps li:first-child a');
    const met = [], donkeys = [];
    for (let i = 0; i < 7; i++) {
      await page.waitForSelector('#bb-done');
      const s = await page.evaluate(() => ({
        ref: document.querySelector('#bb-ref').textContent, first: document.querySelectorAll('#bb-witness .pl-scene').length, said: document.querySelectorAll('#bb-witness .pl-said').length,
        line: document.querySelector('#bb-witness .pl-quote').textContent.replace(/……$/, ''), full: document.querySelector('#bb-quote .pl-quote').textContent, chips: [...document.querySelectorAll('#bb-witness, #bb-quote, #bb-back')].every((x) => x.textContent.includes('未確認の下訳')),
        card: (document.querySelector('#bb-witness .pl-scene') || {}).textContent || '', joseph: document.querySelector('#bb-quote').textContent.includes('ヨセフス『'), donkey: document.querySelectorAll('[data-guide]').length, text: document.querySelector('.bb-passage .pl-text').textContent.length,
      }));
      check(`C ${s.ref}：本文・証人の一行（引用の中の文）・引用の前後・未確認の下訳`, s.text > 80 && s.first + s.said === 1 && s.full.includes(s.line) && s.chips && !s.joseph, s);
      if (s.first) check(`C ${s.ref}：出会いカードに時代・土地・箇所・出典がある`, ['時代', '土地', '出会った箇所 ' + s.ref, '出典', '未確認の下訳'].every((t) => s.card.includes(t)), s.card);
      check(`F ${s.ref}：件数・割合が無い。はみ出さない`, !(await counts(page)).length && await fits(page), await counts(page));
      met.push(s.first); donkeys.push(s.donkey);
      await shot(page, `sp-step-${i + 1}`);
      await page.tap('#bb-done');
      await page.waitForSelector('.bb-met');
      check(`C ${s.ref}：終えると保存の知らせ`, (await page.textContent('#bb-finish')).includes('この端末に保存しました'));
      await still(page);
      const go = await page.locator('.bb-go a').first().boundingBox();
      check(`C ${s.ref}：終えた後のボタンが画面に入る`, go.y >= 0 && go.y + go.height <= page.viewportSize().height, go);
      donkeys.push(await page.locator('#bb-finish [data-guide]').count());
      if (i === 0 || i === 2 || i === 6) await shot(page, `sp-finish-${i + 1}`, false);
      if (i < 6) { const ref = s.ref; await page.tap('#bb-next'); await page.waitForFunction((r) => { const e = document.querySelector('#bb-ref'); return e && e.textContent !== r && document.querySelector('#bb-done'); }, ref); }
    }
    check('C ロバは、最初の出会いとユニット完了だけ', donkeys.join('') === '10000000000001', donkeys.join(''));
    check('C 出会いカードは、初めての証人のときだけ', met.join('') === '1110011', met.join(''));
    await page.tap('#bb-home');
    await page.waitForSelector('.bb-case');
    check('C 終えた本に色が付き、しおりは次の本へ', (await page.locator('.bb-spine.is-done').count()) === 1 && (await page.locator('[data-book="fathers"] .bb-ribbon').count()) === 1);
    await shot(page, 'sp-shelf-done');
    await page.reload({ waitUntil: 'networkidle' });
    check('D 再訪で、色としおりが戻る。もう聞かない', (await page.locator('.bb-spine.is-done').count()) === 1 && (await page.locator('[data-book="fathers"] .bb-ribbon').count()) === 1 && !(await page.locator('[data-ask]').count()));
    await page.goto(base + '/biblue#world/gen-1-1');
    await page.waitForSelector('#bb-done');
    check('D 2回目も同じ形（出会いカード・ロバ・読み終えた）', (await page.locator('#bb-witness .pl-scene').count()) === 1 && (await page.locator('[data-guide]').count()) === 1);
    await page.tap('#bb-done');
    check('D 2回目に終えても、しおりは動かず、完了のロバも出ない', (await page.textContent('#bb-at')).includes('族長時代') && !(await page.locator('#bb-finish [data-guide]').count()));
    await ctx.close();
  }

  /* E：途中から */
  {
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 } });
    await page.click('[data-ask="here"]');
    await spine(page, 'paul').click();
    check('E 本を選ぶときは、表紙のボタンが「ここから始める」', (await page.locator('.bb-cover button').count()) === 1 && (await page.textContent('.bb-cover button')) === 'ここから始める');
    await page.click('[data-start]');
    await page.waitForSelector('[data-book="paul"] .bb-ribbon');
    check('E しおりが付き、前の本は終えた色にならない', (await page.locator('.bb-spine.is-done').count()) === 0);
    await page.reload({ waitUntil: 'networkidle' });
    const b = await spine(page, 'paul').boundingBox();
    check('E 開き直すと、現在地の棚段が画面に入る', b.y >= 0 && b.y + b.height <= 844, b);
    await ctx.close();
  }
  /* 問いに答えずにステップを直接開いても歩ける */
  {
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 } }, '#world/gen-6-13');
    check('E 直接ステップを開ける', (await page.textContent('#bb-ref')) === '創世記 6:13–22' && (await page.locator('#bb-back .pl-scene').count()) === 1);
    await ctx.close();
  }
  check('F 外への通信・書き込みが無い（未ログイン）', !sent.length, sent);
  check('F 画面のエラーが無い', !errors.length, errors);
  await browser.close(); srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})();
