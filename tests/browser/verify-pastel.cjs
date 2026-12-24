#!/usr/bin/env node
/**
 * verify-pastel.cjs — PasteL（/pastel、キュー #829）のブラウザ検証。本番の _redirects・_headers を再現して配信する。
 *   A. /pastel が開く。当たりの多い箇所・ルカ2章・申命記3章（空振り）・ヨセフスのある箇所で、表示の順と分け方を確かめる
 *   B. 全カードに「未確認の下訳」。確認済みと名乗らない。コピーにも状態が残る
 *   C. 未ログインは何も残さない（端末の保存・URL・送信）。ログイン中だけ保存の表示
 *   D. 幅390で横にはみ出さない。下線リンクが無い。画面のエラーなし
 * 実行：node tests/browser/verify-pastel.cjs（SHOTS=<dir> で画像を保存）
 */
'use strict';
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');
const { signInContext } = require('./lib/account-session.cjs');
/* public/ の .js は package.json の type: module のため require できないので、読み込んで評価する */
const PI = (() => { const m = { exports: {} }; new Function('module', fs.readFileSync(path.join(PUB, 'app/pastel/pastel-index.js'), 'utf8'))(m); return m.exports; })();

let ng = 0;
const check = (name, ok, detail) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const ix = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/pastel/index.json'), 'utf8'));
/* ヨセフスと教父の両方がある章を、索引から1つ選ぶ */
const both = () => {
  for (const [b, cs] of Object.entries(ix.verses)) for (const c of Object.keys(cs)) { const r = PI.select(ix, b, c); if (r.fathers.length && r.background.length) return [b, c]; }
  return null;
};

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [], sent = [];
  async function open(opts, login) {
    const ctx = await browser.newContext(opts);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    if (login) await signInContext(ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', (r) => sent.push(`${r.method()} ${r.url()} ${r.postData() || ''}`));
    await page.goto(base + '/pastel', { waitUntil: 'load' });
    return { ctx, page };
  }
  const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true }); };
  const PASTED = '貼った本文の目印_ZZ9\n二行目';
  async function ask(page, place) {
    if (await page.locator('#pl-again').isVisible()) await page.click('#pl-again');
    await page.fill('#pl-input', PASTED);
    await page.fill('#pl-place', place);
    await page.click('#pl-go');
    await page.waitForSelector('#pl-result:not([hidden])');
  }
  const ids = (page, sel) => page.$$eval(sel + ' li[data-id]', (l) => l.map((x) => x.dataset.id));

  const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
  check('/pastel が開く', (await page.title()) === 'PasteL｜Paste Lines');
  check('未ログインは保存の表示を出さない', !(await page.locator('#pl-saved').isVisible()));
  await shot(page, 'desktop-form');

  await page.fill('#pl-place', 'どこか');
  await page.click('#pl-go');
  check('読めない箇所は、書き方の例を出して進まない', (await page.textContent('#pl-msg')).includes('例') && !(await page.locator('#pl-result').isVisible()));

  const jos = both();
  const loadBooks = () => new Function(fs.readFileSync(path.join(PUB, 'app/state/book-data.js'), 'utf8') + ';return SB_BOOKS;')();
  const books = loadBooks(); const nameOf = (k) => books.nt.concat(books.ot).find((x) => x.key === k).name;
  const cases = [['イザヤ書 53章', 'ISA', '53'], ['ルカ 2章', 'LUK', '2'], ['創世記 1章', 'GEN', '1'], [`${nameOf(jos[0])} ${jos[1]}章`, jos[0], jos[1]]];
  for (const [place, b, c] of cases) {
    await ask(page, place);
    const want = PI.select(ix, b, c);
    const got = await ids(page, '#pl-fathers'), bg = await ids(page, '#pl-josephus');
    check(`${place}：教父は索引の選び方どおり（5件まで・直接引用→言及・時代順）`, got.join() === want.fathers.map((e) => e.id).join() && got.length <= 5, `${got.length}件`);
    check(`${place}：ヨセフスは背景の段だけ`, bg.join() === want.background.map((e) => e.id).join() && got.every((i) => !i.startsWith('PL-J')), `${bg.length}件`);
    const h3 = await page.$$eval('#pl-fathers h3', (l) => l.map((x) => x.textContent));
    check(`${place}：言及があれば「言及」の二段目`, want.fathers.some((e) => e.grade === 'B') ? h3.join() === '言及' : !h3.length);
    const cards = await page.$$eval('#pl-result li[data-id]', (l) => l.map((x) => x.textContent));
    check(`${place}：全カードに「未確認の下訳」・出典・ライセンス`, cards.length > 0 && cards.every((t) => t.includes('未確認の下訳') && /出典 (GLAUx|First1KGreek)/.test(t) && t.includes('CC BY-SA 4.0')));
    check(`${place}：貼った本文が主役の位置にある`, (await page.textContent('#pl-pasted')) === PASTED);
  }
  check('確認済みと名乗る表示が無い', !/確認済/.test(await page.textContent('body')));
  await page.locator('#pl-result [data-copy]').first().click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('コピーの先頭と末尾に下訳の状態が残る', clip.startsWith('【未確認の下訳】') && clip.split('\n').pop().includes('未確認の下訳') && clip.includes('CC BY-SA 4.0'));
  console.log('---- コピーの例 ----\n' + clip + '\n--------------------');
  await shot(page, 'desktop-result');

  await ask(page, '申命記 3章');
  check('申命記3章（空振り）：当たりが無いことと、別の箇所を貼るボタンだけ', (await page.locator('#pl-none').isVisible()) && (await page.locator('#pl-result li').count()) === 0
    && (await page.locator('#pl-again').isVisible()) && !(await page.locator('#pl-foot').isVisible()) && !/4世紀/.test(await page.textContent('body')));
  await shot(page, 'desktop-empty');

  const stored = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie, location.href]));
  check('未ログインは貼った本文を端末にも URL にも残さない', !stored.includes('ZZ9'), stored);
  check('貼った本文はどこにも送らない', !sent.some((s) => decodeURIComponent(s).includes('ZZ9')));
  await page.click('#pl-again');
  check('「別の箇所を貼る」で空の入力に戻る', (await page.inputValue('#pl-input')) === '' && (await page.locator('#pl-form').isVisible()));
  await ctx.close();

  const li = await open({ viewport: { width: 1280, height: 800 } }, true);
  await li.page.waitForSelector('#pl-saved:not([hidden])', { timeout: 5000 }).catch(() => {});
  check('ログイン中は保存の表示を出す', await li.page.locator('#pl-saved').isVisible());
  await li.ctx.close();

  const m = await open({ ...devices['iPhone 13'], defaultBrowserType: undefined }, true);
  const fits = () => m.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await m.page.waitForSelector('#pl-saved:not([hidden])', { timeout: 5000 }).catch(() => {});
  check('iPhone 幅：貼る面がはみ出さない', await fits());
  await shot(m.page, 'iphone-form');
  await ask(m.page, 'イザヤ書 53章');
  check('iPhone 幅：引用カードがはみ出さない', await fits());
  await shot(m.page, 'iphone-result');
  const under = await m.page.$$eval('a', (l) => l.filter((a) => getComputedStyle(a).textDecorationLine.includes('underline')).length);
  check('下線リンクが無い', under === 0);
  await m.ctx.close();

  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' / '));
  await browser.close();
  srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
