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
  /* 証人のカードに出す抜粋（著者ごとに先頭の1件）は、下の一覧に繰り返さない（#872） */
  const aboveOf = (r) => { const m = new Map(); for (const e of r.fathers.concat(r.background)) if (!m.has(e.author_en)) m.set(e.author_en, e.id); return new Set(m.values()); };
  const below = (r, l) => (l || r.fathers).map((e) => e.id).filter((i) => !aboveOf(r).has(i));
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
  check('E 引用は特定した箇所のもの', (await ids(page, '#pl-fathers')).join() === below(PI.select(ix, 'LUK', 2, 1, 7)).join());
  await page.click('#pl-fix');
  check('E 「箇所を直す」で、今の箇所が入った箇所入力が開く', (await vis(page, '#pl-place')) && (await page.inputValue('#pl-place')) === 'ルカ 2:1–7' && (await page.getAttribute('#pl-fix', 'aria-expanded')) === 'true');
  await page.fill('#pl-place', 'どこか'); await page.click('#pl-place-go');
  check('E 読めない箇所は、書き方の例を出して進まない', (await page.textContent('#pl-place-msg')).includes('例') && (await page.textContent('#pl-ref')) === 'ルカ 2:1–7');
  await page.fill('#pl-place', 'イザヤ 53章'); await page.click('#pl-place-go'); await settle(page);
  await page.waitForFunction(() => document.getElementById('pl-ref').textContent.startsWith('イザヤ'));
  check('E 直すと引用が切り替わり、貼った文は残り、箇所入力はしまう（書名の短い形「イザヤ 53章」）', (await ids(page, '#pl-fathers')).join() === below(PI.select(ix, 'ISA', 53)).join()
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
    const above = aboveOf(want), rest = (l) => below(want, l);
    check(`${place}：教父は索引の選び方から、証人のカードの分を除いた残り（直接引用→言及・時代順）`, got.join() === rest(want.fathers).join() && want.fathers.length <= 5, `${got.length}件`);
    check(`${place}：ヨセフスは背景の段だけ`, bg.join() === rest(want.background).join() && got.every((i) => !i.startsWith('PL-J')), `${bg.length}件`);
    const h3 = await page.$$eval('#pl-fathers h3', (l) => l.map((x) => x.textContent));
    check(`${place}：残りに言及があれば「言及」の二段目`, want.fathers.some((e) => e.grade === 'B' && !above.has(e.id)) ? h3.join() === '言及' : !h3.length);
    const cards = await page.$$eval('#pl-result [data-id]', (l) => l.map((x) => x.textContent));
    check(`${place}：全カードに「未確認の下訳」・出典・ライセンス`, cards.length > 0 && cards.every((t) => t.includes('未確認の下訳') && t.includes('時代の目安') && /出典 (GLAUx|First1KGreek)/.test(t) && t.includes('CC BY-SA 4.0')));
    check(`${place}：貼った本文が主役の位置にある（末尾の箇所行は表示から除く、#873）`, (await page.textContent('#pl-pasted')) === PASTED);
  }
  /* #873：入口の案内は1行。章まるごとを貼っても冒頭の数行で、証人がすぐ見える */
  check('入口に短い案内が1行ある', (await page.textContent('#pl-hint')) === '聖書の数節を貼ると、その箇所を引用した昔の証人が並びます' && (await page.locator('#pl-form button').count()) === 1);
  {
    const p = await open({ ...devices['iPhone 13'], defaultBrowserType: undefined });
    const long = Array.from({ length: 40 }, (_, i) => `${i + 1} だれが我々の聞いたことを信じたか。主の腕はだれに現れたか。`).join('\n');
    const body = long + '\n\nイザヤ書 53章1〜12節\nイザヤ書 53章1〜12節 聖書 新改訳2017©2017新日本聖書刊行会';
    await p.page.fill('#pl-input', body); await p.page.click('#pl-go'); await p.page.waitForSelector('#pl-voice [data-face]');
    const at = () => p.page.evaluate(() => ({ h: document.getElementById('pl-pasted').getBoundingClientRect().height, voice: document.querySelector('#pl-voice').getBoundingClientRect().top, view: innerHeight }));
    const a = await at();
    check('章まるごとでも、本文は冒頭の数行で、証人が最初の画面に入る', (await p.page.isVisible('#pl-more')) && (await p.page.textContent('#pl-more')) === '全文を見る' && a.h < 200 && a.voice < a.view, JSON.stringify(a));
    check('表示からは末尾の箇所行・©行を除き、欄の中の本文は変えない', (await p.page.textContent('#pl-pasted')) === long && (await p.page.inputValue('#pl-input')) === body && (await p.page.isVisible('#pl-ref')));
    await shot(p.page, 'iphone-folded');
    await p.page.click('#pl-more');
    check('「全文を見る」で開き、「閉じる」で戻る', (await at()).h > 800 && (await p.page.textContent('#pl-more')) === '閉じる' && (await p.page.getAttribute('#pl-more', 'aria-expanded')) === 'true');
    await p.page.click('#pl-more');
    check('閉じると冒頭だけに戻る', (await at()).h < 200);
    check('iPhone 幅の貼る面にキャラの絵が無い', (await p.page.locator('main svg').count()) === 0 && (await p.page.locator('.pl-dot').count()) > 0);
    /* 全文を読む → 抜粋の上と下の「閉じる」 */
    const q = p.page.locator('#pl-voice .pl-said');
    const before = await q.locator('.pl-quote').textContent();
    for (const n of [0, 1]) {
      await q.locator('[data-full]').click();
      const order = await q.evaluate((c) => [...c.querySelectorAll('.pl-quote, [data-close]')].map((x) => (x.matches('[data-close]') ? 'close' : 'quote')).join());
      check(`全文を開くと、抜粋の上と下に「閉じる」（${n ? '下' : '上'}で閉じる）`, order === 'close,quote,close' && !(await q.locator('[data-full]').isVisible()));
      await shot(p.page, 'iphone-full');
      await q.locator('[data-close]').nth(n).click();
      check('閉じると引用部分だけに戻る', (await q.locator('.pl-quote').textContent()) === before && (await q.locator('[data-close]').count()) === 0 && (await q.locator('[data-full]').isVisible()));
    }
    await p.ctx.close();
  }
  /* #872：1つの抜粋は画面に1回だけ。全文を開いても増えない */
  for (const [place, b, c, from, to] of [['イザヤ書 53:1-12', 'ISA', 53, 1, 12], ['ヨハネ 1:1-14', 'JHN', 1, 1, 14]]) {
    await page.reload({ waitUntil: 'load' });
    await ask(page, place);
    const want = PI.select(ix, b, c, from, to), key = place.startsWith('イザヤ') ? 'Clement of Rome' : 'Irenaeus of Lyons';
    const e = want.fathers.find((x) => x.author_en === key), ja = JSON.parse(fs.readFileSync(path.join(PUB, `assets/data/pastel/${e.file}.json`), 'utf8')).ja[e.id];
    await page.locator(`#pl-voice [data-face="${key}"]`).click();
    const head = ja.slice(0, 20), times = () => page.evaluate((h) => document.getElementById('pl-result').textContent.split(h).length - 1, head);
    const shownIds = await page.$$eval('#pl-result [data-id]', (l) => l.map((x) => x.dataset.id));
    await page.locator('#pl-voice [data-full]').click();
    check(`${place}：${key} の抜粋は1か所だけ。「全文を読む」はその場で開く`, shownIds.filter((i) => i === e.id).length === 1 && (await page.textContent('#pl-voice .pl-said .pl-quote')) === ja && (await times()) === 1);
    check(`${place}：初めての出会いは紹介だけ（引用文なし）`, (await page.locator('#pl-meet .pl-scene').count()) > 0 && (await page.locator('#pl-meet .pl-quote, #pl-meet svg').count()) === 0);
    /* 時代の表示は、著者ごとに1通り */
    const eras = await page.evaluate(() => [...document.querySelectorAll('#pl-meet .pl-scene')].map((x) => [x.querySelector('.pl-who').textContent, x.querySelector('.pl-src').textContent]));
    const all = want.fathers.concat(want.background);
    check(`${place}：時代の表示がカード間で一致する`, eras.every(([who, era]) => era === `時代の目安 ${all.find((x) => x.author_ja === who).era}`), JSON.stringify(eras));
    if (key === 'Irenaeus of Lyons') check('ヨハネ 1:1-14：範囲の重なる抜粋（1.18と1.18–1.19）は長い方に畳む', want.fathers.filter((x) => x.author_en === key).map((x) => x.id).join() === 'PL-T2-0012' && !shownIds.includes('PL-T2-0011'));
    await shot(page, 'once-' + b);
  }
  check('確認済みと名乗る表示が無い', !/確認済/.test(await page.textContent('body')));
  await page.locator('#pl-result [data-copy]').first().click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('コピーの先頭と末尾に下訳の状態が残る', clip.startsWith('【未確認の下訳】') && clip.split('\n').pop().includes('未確認の下訳') && clip.includes('CC BY-SA 4.0'));
  console.log('---- コピーの例 ----\n' + clip + '\n--------------------');
  await shot(page, 'desktop-result');

  await ask(page, '申命記 3章');
  check('申命記3章（空振り）：当たりが無いことと、別の箇所を貼るボタンだけ', (await page.locator('#pl-none').isVisible()) && (await page.locator('#pl-result li, #pl-result [data-id]').count()) === 0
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
  check('同上：引用は見られ、保存の知らせと「記録する」は出ない', (await li.page.locator('#pl-result [data-id]').count()) > 0 && !(await li.page.locator('#pl-save').isVisible()) && !(await li.page.locator('[data-rec]:visible').count()));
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
