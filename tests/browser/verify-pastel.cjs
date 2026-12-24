#!/usr/bin/env node
/**
 * verify-pastel.cjs — PasteL（/pastel、キュー #829・#830）のブラウザ検証。本番の _redirects・_headers を再現して配信する。
 *   A. /pastel が開く。当たりの多い箇所・ルカ2章・申命記3章（空振り）・ヨセフスのある箇所で、表示の順と分け方を確かめる
 *   B. 全カードに「未確認の下訳」。確認済みと名乗らない。コピーにも状態が残る
 *   C. 未ログインは何も残さない（端末の保存・URL・送信）。保存の表示は出さない（ログイン中の保存 #831 は verify-pastel-account.cjs）
 *   E. 箇所の特定（#830）：文から特定できたら確認を挟まずに引用へ。特定できない時だけ箇所入力（1つ）を出す。直すと引用が切り替わる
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
  /* 箇所は、貼った文の末尾の行の参照で渡す（特定できない文と箇所入力は E） */
  const PASTED = '貼った本文の目印_ZZ9';
  async function ask(page, place) {
    if (await page.locator('#pl-again').isVisible()) await page.click('#pl-again');
    await page.fill('#pl-input', PASTED + '\n' + place);
    await page.click('#pl-go');
    await page.waitForSelector('#pl-result:not([hidden])');
  }
  const ids = (page, sel) => page.$$eval(sel + ' li[data-id]', (l) => l.map((x) => x.dataset.id));

  const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
  check('/pastel が開く', (await page.title()) === 'PasteL｜Paste Lines');
  check('未ログイン：保存の表示・「記録する」を出さず、入口はログイン1つ', !(await page.locator('#pl-saved').isVisible()) && (await page.textContent('#pl-door')) === 'ログイン');
  await shot(page, 'desktop-form');

  /* E. 箇所の特定 */
  const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/pastel-place-cases.json'), 'utf8')).cases;
  const textOf = (name) => CASES.find((c) => c.name === name).text;
  const vis = (pg, sel) => pg.locator(sel).isVisible();
  const settle = (pg) => pg.waitForFunction(() => !document.getElementById('pl-go').disabled && !document.getElementById('pl-place-go').disabled);
  const paste = async (pg, text) => { if (await vis(pg, '#pl-again')) await pg.click('#pl-again'); await pg.fill('#pl-input', text); await pg.click('#pl-go'); await settle(pg); };
  check('E 貼る面に箇所入力を出さない', !(await vis(page, '#pl-place')) && (await page.locator('#pl-place').count()) === 1);
  await page.click('#pl-go');
  check('E 空のまま押しても進まない', (await vis(page, '#pl-form')) && !(await vis(page, '#pl-place')) && !(await vis(page, '#pl-lead')));
  await paste(page, textOf('ルカ2:1-7'));
  check('E 参照の無い文：確認を挟まずに引用へ進み、箇所を示す', (await page.textContent('#pl-ref')) === 'ルカ 2:1–7' && (await vis(page, '#pl-result')) && !(await vis(page, '#pl-place')), await page.textContent('#pl-ref'));
  check('E 引用は特定した箇所のもの', (await ids(page, '#pl-fathers')).join() === PI.select(ix, 'LUK', 2, 1, 7).fathers.map((e) => e.id).join());
  await page.click('#pl-fix');
  check('E 「箇所を直す」で、今の箇所が入った箇所入力が開く', (await vis(page, '#pl-place')) && (await page.inputValue('#pl-place')) === 'ルカ 2:1–7' && (await page.getAttribute('#pl-fix', 'aria-expanded')) === 'true');
  await page.fill('#pl-place', 'どこか'); await page.click('#pl-place-go');
  check('E 読めない箇所は、書き方の例を出して進まない', (await page.textContent('#pl-place-msg')).includes('例') && (await page.textContent('#pl-ref')) === 'ルカ 2:1–7');
  await page.fill('#pl-place', 'イザヤ 53章'); await page.click('#pl-place-go'); await settle(page);
  await page.waitForFunction(() => document.getElementById('pl-ref').textContent.startsWith('イザヤ'));
  check('E 直すと引用が切り替わり、貼った文は残り、箇所入力はしまう（書名の短い形「イザヤ 53章」）', (await ids(page, '#pl-fathers')).join() === PI.select(ix, 'ISA', 53).fathers.map((e) => e.id).join()
    && (await page.textContent('#pl-pasted')) === textOf('ルカ2:1-7') && !(await vis(page, '#pl-place')));
  for (const [name, hint] of [['昔話', ''], ['定型句（主はモーセに言われた）', ''], ['文の途中の参照だけの文は決めず、入力欄に入れる', 'ヨハネ 3:16']]) {
    await paste(page, textOf(name));
    check(`E 特定できない文（${name}）：箇所入力だけが出る`, (await vis(page, '#pl-place')) && !(await vis(page, '#pl-result')) && !(await vis(page, '#pl-lead')) && !(await vis(page, '#pl-go'))
      && (await page.inputValue('#pl-place')) === hint && (await page.textContent('#pl-place-msg')).includes('特定できません') && (await page.inputValue('#pl-input')) === textOf(name));
    if (!hint) { await page.fill('#pl-place', 'ヨシュア 1章'); await page.click('#pl-place-go'); await settle(page); check(`E 箇所を入れると引用へ進む（${name}）`, (await page.textContent('#pl-ref')) === 'ヨシュア記 1章' && (await page.textContent('#pl-pasted')) === textOf(name)); }
    else { await page.type('#pl-input', '。'); check('E 文を直すと箇所入力をしまい、もう一度文から調べられる', !(await vis(page, '#pl-place')) && (await vis(page, '#pl-go'))); await page.fill('#pl-input', ''); }
  }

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
    check(`${place}：全カードに「未確認の下訳」・出典・ライセンス`, cards.length > 0 && cards.every((t) => t.includes('未確認の下訳') && t.includes('時代の目安') && /出典 (GLAUx|First1KGreek)/.test(t) && t.includes('CC BY-SA 4.0')));
    check(`${place}：貼った本文が主役の位置にある`, (await page.textContent('#pl-pasted')) === PASTED + '\n' + place);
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
  check('未ログイン：「記録する」と保存の知らせが無く、Supabase を読まない', !(await page.locator('[data-rec]:visible').count()) && !(await page.locator('#pl-save').isVisible()) && !sent.some((s) => /supabase/.test(s)));
  check('未ログインは貼った本文を端末にも URL にも残さない', !stored.includes('ZZ9'), stored);
  check('貼った本文はどこにも送らない', !sent.some((s) => decodeURIComponent(s).includes('ZZ9')));
  await page.click('#pl-again');
  check('「別の箇所を貼る」で空の入力に戻る', (await page.inputValue('#pl-input')) === '' && (await page.locator('#pl-form').isVisible()));
  await ctx.close();

  const li = await open({ viewport: { width: 1280, height: 800 } }, true);
  await li.page.waitForFunction(() => window.PastelSave && !window.PastelSave.state.checking);
  check('ログイン中でも、保存先の表がまだ無い（SQL の実行前）うちは、保存の表示も入口も出さない', !(await li.page.locator('#pl-saved').isVisible()) && !(await li.page.locator('#pl-door').isVisible()));
  await ask(li.page, 'イザヤ書 53章');
  check('同上：引用は見られ、保存の知らせと「記録する」は出ない', (await li.page.locator('#pl-result li').count()) > 0 && !(await li.page.locator('#pl-save').isVisible()) && !(await li.page.locator('[data-rec]:visible').count()));
  await li.ctx.close();

  const m = await open({ ...devices['iPhone 13'], defaultBrowserType: undefined }, true);
  const fits = () => m.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  check('iPhone 幅：貼る面がはみ出さない', await fits());
  await shot(m.page, 'iphone-form');
  await paste(m.page, textOf('昔話'));
  check('iPhone 幅：特定できない時の箇所入力がはみ出さない', (await fits()) && (await vis(m.page, '#pl-place')));
  await shot(m.page, 'iphone-place');
  await m.page.fill('#pl-input', textOf('詩篇23:1-6')); await m.page.click('#pl-go'); await settle(m.page);
  check('iPhone 幅：特定した箇所と「箇所を直す」がはみ出さない', (await fits()) && (await m.page.textContent('#pl-ref')) === '詩篇 23:1–6' && (await vis(m.page, '#pl-fix')));
  await m.page.click('#pl-fix');
  check('iPhone 幅：直すときの箇所入力がはみ出さず、画面の中に出る', (await fits()) && await m.page.evaluate(() => { const r = document.getElementById('pl-place-go').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }));
  await shot(m.page, 'iphone-fix');
  await ask(m.page, 'イザヤ書 53章');
  check('iPhone 幅：引用カードがはみ出さない', await fits());
  await shot(m.page, 'iphone-result');
  const under = await m.page.$$eval('a', (l) => l.filter((a) => getComputedStyle(a).textDecorationLine.includes('underline')).length);
  check('下線リンクが無い', under === 0);
  await m.ctx.close();

  const real = errors.filter((e) => !/status of 404/.test(e));   /* 404＝保存先の表が無い状態の模擬 */
  check('画面のエラーなし', !real.length, real.slice(0, 3).join(' / '));
  await browser.close();
  srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
