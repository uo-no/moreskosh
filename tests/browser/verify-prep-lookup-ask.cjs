#!/usr/bin/env node
/**
 * verify-prep-lookup-ask.cjs — FishGate「用例を調べる」：条件を1問ずつ答える画面（#946）
 *
 *   A1. 何も答えなくても、途中でも、最後まででも「この条件で検索」が押せて、件数は bible_data からの数え直しと一致する
 *   A2. どの質問でも、ボタンは画面の下に見えていて、件数はボタンに出る。横にはみ出さない。進み具合が出て、前に戻れる
 *   A3. すべて「問わない」なら、範囲のすべての節。最近・保存には入らない
 *   A4. 選んだ条件は結果で見えて外せる。件数が追いかけ、質問に戻っても外れている
 *   A5. 出せない質問は飛ばす（語を問わない→語義、動詞でない→節の肯定・否定）。品詞に合わなくなった条件は、知らせて外す
 *   A6. 答えた条件が検索式になり、その式を貼っても同じ結果。保存した探し方は、答えの入った形で質問に戻る
 *   A7. 同じ条件を変える旧い操作（オン・オフのチップ、範囲・並べ方のボタン、値の欄、組み立ての画面）が残っていない
 *
 *   B1. 始まりの条件は「この語」と「この箇所での語義」（#949）。語義の質問で選ばれていて、外せる・替えられる。結果の × でも外せて、件数が広がる
 *   B2. 語義の記載がない語は、語だけで始まる
 *
 * 390×844・320×568・1280×900 の3幅を同時に見る。
 * 実行：node tests/browser/verify-prep-lookup-ask.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { sameTabEntries, openLookup, openCond, openFold, openAsk, inAsk, stepOf, askReady, askStep, answer, askRun, drop, lkClick, DT } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '', LK = '#cmp-lookup ';
let fail = 0;
const check = (n, ok, d) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d !== undefined ? '  — ' + (typeof d === 'string' ? d : JSON.stringify(d)) : ''}`); };
const nfc = (s) => String(s || '').normalize('NFC');
/* 数え直しの元（bible_data） */
const ROOT = path.join(__dirname, '../../public/bible_data/nt'), toks = [];
for (const b of fs.readdirSync(ROOT)) { if (!fs.statSync(path.join(ROOT, b)).isDirectory()) continue; for (let c = 1; fs.existsSync(path.join(ROOT, b, c + '.json')); c++) toks.push(...JSON.parse(fs.readFileSync(path.join(ROOT, b, c + '.json'), 'utf8'))); }
const verses = (fn) => new Set(toks.filter(fn).map((t) => t.verseId.slice(0, 9))).size;
const num = (s) => Number((String(s).replace(/,/g, '').match(/(\d+)節/) || [])[1]);
/* #949：語義の割り当て（候補が複数の語は、どれかが当たれば数える） */
const SM = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/assets/data/igsd/sense-map.json'), 'utf8'));
const senseOf = (vid) => { const m = String(SM[vid] || '').match(/^(.+):([^:]+)$/); return m ? { strong: m[1], ids: m[2].split('|') } : null; };

const AGA = nfc('ἀγαπάω'), KOS = nfc('κόσμος');

async function flow(browser, base, w, h) {
  const ok = (n, c, d) => check(`[${w}] ${n}`, c, d), mob = w < 760;
  const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' }, mob ? { isMobile: true, hasTouch: true } : {}));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `ask-${n}-${w}.png`) }); } };
  const say = async () => nfc(await page.textContent(LK + '[data-lk-say]'));
  const result = async () => num(await page.textContent(LK + '.cmp-lk-count'));
  const chips = async () => { await openCond(page); return page.$$eval(LK + '.cmp-lk-chips .cmp-lk-chip', (a) => a.map((x) => x.dataset.chip).join()); };
  /* ボタンに出る件数（実測が入るまで待つ） */
  const onBtn = async () => { await page.waitForFunction(() => /節/.test(document.querySelector('#cmp-lookup [data-ask-n]').textContent), null, { timeout: 60000 }); await page.waitForTimeout(250); return num(await page.textContent(LK + '[data-ask-n]')); };
  const wordAt = async (lemma) => { const v = await page.evaluate((l) => window.__compare.state.range.find((t) => t.lemma.normalize('NFC') === l).verseId, lemma); await page.evaluate((x) => window.__compare.selectToken(x), v); await page.waitForSelector(`.cmp-card.is-open[data-vid="${v}"]`); await page.waitForTimeout(400); };
  const foot = () => page.evaluate(() => {
    const b = document.querySelector('#cmp-lookup [data-lk="run-ask"]').getBoundingClientRect(), nav = document.querySelector('#cmp-mnav'), n = nav && nav.getClientRects().length ? nav.getBoundingClientRect().top : innerHeight, L = document.querySelector('#cmp-lookup');
    return { seen: b.top >= 0 && b.bottom <= n + 1 && b.height >= 40, over: L.scrollWidth > L.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1 };
  });
  try {
    await page.goto(base + '/prep/jhn/3-16-18');
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await openLookup(page); await wordAt(AGA); await openAsk(page); await askReady(page);

    /* B1 始まりの条件は、この語と、この箇所での語義（#949） */
    const here = senseOf(await page.evaluate((l) => window.__compare.state.range.find((t) => t.lemma.normalize('NFC') === l).verseId, AGA));
    const inSense = (t) => { const x = senseOf(t.verseId); return nfc(t.lemma) === AGA && !!x && x.strong === here.strong && x.ids.some((i) => here.ids.includes(i)); };
    const all = verses((t) => nfc(t.lemma) === AGA), narrowed = verses(inSense), b0 = await onBtn();
    ok('B1 開いた直後の件数は、この箇所の語義で絞った数', b0 === narrowed && narrowed < all && new RegExp(`語義 ${here.ids.join('か')}`).test(await say()), [b0, narrowed, all, await say()]);
    await askStep(page, 'sense');
    const checked = () => page.$$eval(LK + '[data-ask="sense"]:checked', (a) => a.map((x) => x.value));
    ok('B1 語義の質問で、この箇所の語義が選ばれている', (await checked()).join() === here.ids.join(), await checked());
    await shot('00-sense-here');
    const other = (await page.$$eval(LK + '[data-ask="sense"]', (a) => a.map((x) => x.value))).find((v) => v && !here.ids.includes(v));
    await answer(page, 'sense', [other]);
    ok('B1 別の語義に替えられる', (await checked()).join() === other && await say() !== '', await checked());
    await answer(page, 'sense', []);
    ok('B1 外すと、件数が広がる', await onBtn() === all && (await checked()).join() === '', await onBtn());
    await askStep(page, 'word'); await page.click(LK + '[data-lk="ask-clear"]'); await askReady(page);
    await askRun(page);
    ok('B1 結果にも語義のチップが出る', await chips() === 'word,sense,scope,show' && await result() === narrowed, [await chips(), await result()]);
    await drop(page, 'sense'); await page.waitForTimeout(300);
    ok('B1 結果の × で語義を外すと、件数が広がる', await result() === all && await chips() === 'word,scope,show', [await result(), await chips()]);
    await askStep(page, 'sense');
    ok('B1 外した語義は、質問に戻っても外れている', (await checked()).join() === '', await checked());

    /* A1 何も答えずに検索（語義は外した状態から） */
    await askStep(page, 'word');
    ok('A1 語の質問は「この語」・新約全体', await stepOf(page) === 'word' && await page.isChecked(LK + '[data-ask="word"][value="this"]') && await say() === `新約全体から、「${AGA}」を含む節を探します。`, await say());
    const b1 = await onBtn();
    await shot('01-word');
    await askRun(page);
    ok('A1 答えなくても検索でき、件数はボタン・結果・数え直しで同じ', b1 === all && await result() === all, [b1, await result(), all]);
    ok('A7 結果に旧い操作が無い', await page.locator(LK + ':is([data-lk="toggle"], [data-lk="scope"], [data-lk="show"], [data-lk="edit"], [data-lk="build"], [data-lk="run-build"], [data-lk-edit])').count() === 0);

    /* A2 9問を順に通る */
    await askStep(page, 'word');
    const seen = [], bad = [];
    for (let i = 0; i < 9; i++) {
      seen.push(await stepOf(page));
      const f = await foot(), p = await page.getAttribute(LK + '[role="progressbar"]', 'aria-valuetext');
      if (!f.seen || f.over || p !== `9問中${i + 1}問目`) bad.push([seen[i], f, p]);
      if (await page.evaluate(() => document.activeElement.id) !== 'cmp-ask-h') bad.push([seen[i], '見出しに焦点が無い']);
      await shot(`02-${i + 1}-${seen[i]}`);
      if (i < 8) { await page.click(LK + '[data-lk="ask-next"]'); await askReady(page); }
    }
    ok('A2 質問は 語→語義→形→役割・関係→肯定否定→意味→本文の違い→範囲→並べ方', seen.join() === 'word,sense,form,rel,pol,dom,na28,scope,show', seen.join());
    ok('A2 どの質問でも、検索のボタンが見え、横にはみ出さず、進み具合と焦点が合う', !bad.length, bad);
    ok('A2 最後の質問に「次」は無い', await page.locator(LK + '[data-lk="ask-next"]').count() === 0);
    ok('A2 答えていない質問は「すべて／問わない」のまま', await say() === `新約全体から、「${AGA}」を含む節を探します。`, await say());

    /* A1 途中で検索 → A2 前に戻って答え直す */
    await answer(page, 'form', { tense: 'aorist' });
    const aor = (t) => nfc(t.lemma) === AGA && t.tense === 'aorist', b2 = await onBtn();
    await askRun(page);
    ok('A1 途中（形まで）で検索できる', b2 === verses(aor) && await result() === b2, [b2, await result(), verses(aor)]);
    await answer(page, 'form', { tense: 'present' });
    await answer(page, 'scope', 'book'); await answer(page, 'show', 'dist');
    const pre = (t) => nfc(t.lemma) === AGA && t.tense === 'present' && t.book === 'JHN';
    await askRun(page);
    ok('A1 前に戻って答え直し、最後まで答えて検索できる', await result() === verses(pre), [await result(), verses(pre)]);

    /* A4 結果で外す */
    ok('A4 結果に、選んだ条件・範囲・並べ方が出る', await chips() === 'word,form,scope,show', await chips());
    await shot('03-result-chips');
    await drop(page, 'show'); await page.waitForSelector(LK + '.cmp-lk-r');
    await drop(page, 'scope'); await page.waitForTimeout(300);
    ok('A4 範囲を外すと新約全体', await result() === verses((t) => nfc(t.lemma) === AGA && t.tense === 'present') && /^新約全体/.test(await say()), await say());
    await drop(page, 'form'); await page.waitForTimeout(300);
    ok('A4 形を外すと、件数が追いかける', await result() === all, await result());
    await askStep(page, 'form');
    ok('A4 外した条件は、質問に戻っても「問わない」', (await page.$$eval(LK + '.cmp-ask-sel select', (a) => a.map((x) => x.value).join(''))) === '');
    await askStep(page, 'scope'); ok('A4 範囲も新約全体に戻っている', await page.isChecked(LK + '[data-ask="scope"][value="nt"]'));

    /* A5 品詞に合わなくなった条件 */
    await answer(page, 'pol', 'neg'); await answer(page, 'rel', '相手の語');
    await answer(page, 'word', { find: KOS }); await page.click(LK + '[data-lk="pick-word"]'); await page.waitForTimeout(400);
    ok('A5 名詞に替えると、動詞の条件は知らせて外れる', /使えない条件を外しました：.*節の肯定・否定.*関係/.test(await page.innerText('#cmp-toast')) && await say() === `新約全体から、「${KOS}」を含む節を探します。`, [await page.innerText('#cmp-toast'), await say()]);
    ok('A5 名詞では、節の肯定・否定の質問を飛ばす', /1 \/ 8/.test(await page.innerText(LK + '[data-ask-prog]')) && await askStep(page, 'pol').then(() => false, () => true));

    /* A3 すべて問わない */
    await page.click(LK + '[data-lk="ask-off"]'); await openFold(page, 'hist');
    const hist0 = await page.locator(DT + '[data-lk="run-item"]').count();
    await askStep(page, 'word'); await page.click(LK + '[data-lk="ask-clear"]'); await page.waitForTimeout(200);
    await answer(page, 'word', 'any');
    ok('A5 語を問わないと、語義の質問を飛ばす', /1 \/ 8/.test(await page.innerText(LK + '[data-ask-prog]')) && await askStep(page, 'sense').then(() => false, () => true));
    const b3 = await onBtn(), nt = verses(() => true);
    await askRun(page);
    ok('A3 すべて「問わない」なら、新約のすべての節', b3 === nt && await result() === nt && await say() === '新約全体の、すべての節を探します。', [b3, await result(), nt, await say()]);
    await openFold(page, 'hist');
    ok('A3 条件の無い探し方は、最近に入らず、保存のボタンも出ない', await page.locator(DT + '[data-lk="run-item"]').count() === hist0 && await page.locator(LK + '.cmp-lk-subj [data-lk="pin"], ' + LK + '[data-lk="pin"]:not(.cmp-dt *)').count() === 0, [hist0, await page.locator(DT + '[data-lk="run-item"]').count()]);
    await shot('04-none');

    /* A6 検索式と保存（語義は始まりの条件に入ったまま） */
    await askStep(page, 'word'); await page.click(LK + '[data-lk="ask-clear"]'); await page.waitForTimeout(200);
    await answer(page, 'rel', '相手の語'); await answer(page, 'pol', 'aff'); await answer(page, 'scope', 'author'); await askRun(page);
    const n6 = await result(), fx = await page.$eval(LK + '[data-lk-fxt]', (e) => e.value), said = await say();
    ok('A6 答えた条件が検索式になる', /object\(/.test(fx) && /clause = affirmative/.test(fx) && /\nIN /.test(fx), fx);
    await lkClick(page, '[data-lk="pin"]');
    await answer(page, 'word', 'any'); await askRun(page);
    await page.click(LK + '.cmp-lk-fx summary'); await page.fill(LK + '[data-lk-fxt]', fx); await page.click(LK + '[data-lk-fxform] [type="submit"]'); await page.waitForTimeout(900);
    ok('A6 その式を反映しても同じ結果', await result() === n6 && await say() === said, [n6, await result(), await say()]);
    await drop(page, 'rel').catch(() => {}); await drop(page, 'pol').catch(() => {}); await page.waitForTimeout(200);
    await openFold(page, 'pins'); await page.locator(DT + '[data-lk="run-item"]').first().click(); await page.waitForTimeout(500);
    ok('A6 保存した探し方が開ける', await result() === n6, [n6, await result()]);
    await askStep(page, 'pol'); const pol = await page.isChecked(LK + '[data-ask="pol"][value="aff"]');
    await askStep(page, 'rel');
    ok('A6 質問に戻ると、保存した答えが入っている', pol && await page.locator(LK + '[data-lk="rel-cand"][aria-pressed="true"]').count() === 1);
    ok('A7 質問の画面に入口が重ならない（検索のボタンは1つ）', await inAsk(page) && await page.locator(LK + '[data-lk="run-ask"]').count() === 1);
    /* B2 語義の記載がない語 */
    const AUT = nfc('αὐτός');
    await page.goto(base + '/prep/jhn/3-16-18');
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await openLookup(page); await wordAt(AUT); await openAsk(page); await askReady(page);
    const b4 = await onBtn();
    ok('B2 語義の記載がない語は、語だけで始まる', b4 === verses((t) => nfc(t.lemma) === AUT) && await say() === `新約全体から、「${AUT}」を含む節を探します。`, [b4, await say()]);
    ok('ページのエラーなし', !errors.length, errors);
  } catch (e) { ok('流れの途中で止まった', false, String(e.stack || e).slice(0, 700)); await shot('error'); }
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(signInBrowser(await chromium.launch()));
  await Promise.all([flow(browser, base, 390, 844), flow(browser, base, 320, 568), flow(browser, base, 1280, 900)]);
  await browser.close(); srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
