#!/usr/bin/env node
/**
 * verify-prep-entry-four.cjs — FishGate PC：「用例を調べる」「もう少し見る」の開き方（キュー #930 の追加）のブラウザ検証
 *
 *   E1. 1440・1280・1024：どちらの入口も、本体は4つ目の面・右端の ↗ は新しいタブ・本体の Ctrl/Cmd クリックも新しいタブ（中身だけのページ）。元のタブは変わらない
 *   E2. 4つ目の面は1つだけ。もう一方の入口・別の語から開き直すと中身が替わる。「×」と Esc で閉じ、押した入口へフォーカスが戻る
 *   E3. 1440 未満は開くと左の面を畳み、閉じると元の開閉（開いていた・畳んでいた・手で開いた）に戻る。1440 以上は出したまま
 *   E4. 比較の列モード：左は畳まれたまま。4つ目の面を開閉しても変わらない
 *   E5. 用例の行を開いても用例は残り、「← 戻る」で元の箇所。右の面を閉じると一緒に閉じ、「取り消す」で戻る
 *   E6. スマホ幅：入口は今までどおり、ボタン全体が新しいタブ（↗ を分けない）
 *
 * 実行：node tests/browser/verify-prep-entry-four.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { inAsk, answer, change, askRun } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const CARD = '.cmp-card.is-open ';
const FOUR = { use: '.cmp-pane[data-four][data-unit="lookup"]', word: '.cmp-pane[data-four][data-unit="word"]' };
const NAME = { use: '用例を調べる', word: 'もう少し見る' };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(400);
  };
  async function open(w, h, url) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h } }, w <= 760 ? { isMobile: true, hasTouch: true } : {}));
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const vidOf = (page, lemma) => page.evaluate((l) => window.__compare.state.range.find((x) => x.lemma.normalize('NFC') === l).verseId, lemma.normalize('NFC'));
  const press = async (page, vid) => {
    const tid = await page.evaluate((v) => String(Number(window.__compare.state.byVid.get(v).tokenId)), vid);
    await page.locator(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${tid}"]`).first().click();
    await page.waitForSelector(`.cmp-card.is-open[data-vid="${vid}"]`);
    await settle(page);
  };
  const st = (page) => page.evaluate(() => {
    const s = document.querySelector('.cmp-side'), f = [...document.querySelectorAll('.cmp-pane[data-four]')], t = document.querySelector('.cmp-pane[data-four] .cmp-word-t');
    return { rail: s ? s.classList.contains('is-rail') : null, sideW: s ? Math.round(s.getBoundingClientRect().width) : 0, n: f.length, unit: f.map((x) => x.dataset.unit).join(), title: t ? t.textContent.trim() : '', insp: (document.querySelector('.cmp-pane[data-insp]') || { dataset: {} }).dataset.unit,
      over: document.documentElement.scrollWidth > innerWidth || f.some((x) => x.scrollWidth > x.clientWidth + 1 || [...x.querySelectorAll('.cmp-body, .cmp-lookup')].some((y) => y.scrollWidth > y.clientWidth + 1)),
      closed: window.__compare.config.sideClosed };
  });
  const enter = async (page, k) => {
    await page.click(`${CARD}[data-entry="${k}"]`);
    /* #946：用例は、条件の質問から。この箇所での読みで答えて結果にする（もう調べた語なら、結果がそのまま出る） */
    if (k === 'use') { await page.waitForTimeout(600); await page.waitForSelector('#cmp-lookup :is([data-lk="run-ask"], .cmp-lk-r)', { timeout: 60000 }); if (await inAsk(page)) { await answer(page, 'sense', 'here'); await answer(page, 'rel', 'here'); await answer(page, 'scope', 'here'); await askRun(page); } }
    await page.waitForSelector(FOUR[k] + (k === 'use' ? ' .cmp-lk-r' : ' .cmp-use'), { timeout: 60000 });
    await settle(page);
  };
  const shut = async (page) => { await page.click('.cmp-pane[data-four] [data-word="close"]'); await settle(page); };
  const newTab = async (ctx, act) => { const [p] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), act()]); await p.waitForLoadState(); await p.waitForSelector('.cmp-root.is-solo', { timeout: 40000 }); const u = new URL(p.url()); await p.close(); return u.pathname + u.hash; };

  for (const [w, h] of [[1440, 900], [1280, 800], [1024, 768]]) {
    const { ctx, page } = await open(w, h, '/prep/mat/25-13-15');
    const at = `${w}px`, wide = w >= 1440;
    const a = await vidOf(page, 'ἄνθρωπος'), b = await vidOf(page, 'γρηγορέω');
    await press(page, a);
    const e = await page.evaluate((C) => [...document.querySelectorAll(C + '.cmp-card-a > *')].map((x) => { const l = [...x.querySelectorAll('a')], r = l.map((y) => y.getBoundingClientRect()); return { t: l.map((y) => y.textContent.trim()).join('|'), tab: l.map((y) => y.target).join('|'), name: l[1] && l[1].getAttribute('aria-label'), gap: r[1] && r[1].left >= r[0].right - 0.5 }; }), CARD);
    check(`E1 ${at}：入口は2つのまま。本体と右端の ↗ が分かれ、押す範囲が重ならない`, e.length === 2 && e[0].t === '用例を調べる|↗' && e[1].t === 'もう少し見る|↗' && e.every((x) => x.tab === '|_blank' && x.gap) && e[0].name === '用例を調べる（新しいタブで開く）', e);
    const s0 = await st(page);
    check(`E3 ${at}：開く前の左の面は今までどおり`, s0.rail === (w < 1200), s0);
    await shot(page, `e-${w}-0`);
    for (const k of ['use', 'word']) {
      const url = page.url();
      const u1 = await newTab(ctx, () => page.click(`${CARD}[data-entry-tab="${k}"]`));
      const u2 = await newTab(ctx, () => page.click(`${CARD}[data-entry="${k}"]`, { modifiers: ['ControlOrMeta'] }));
      const s = await st(page);
      check(`E1 ${at} ${NAME[k]}：↗ と Cmd/Ctrl クリックは、中身だけのページを新しいタブで開く。元のタブは変わらない`, u1 === u2 && u1.endsWith(`&open=${k}`) && s.n === 0 && s.rail === s0.rail && page.url() === url, { u1, u2, s });
      await enter(page, k);
      const s1 = await st(page);
      check(`E1 ${at} ${NAME[k]}：本体は4つ目の面で開く。右は辞書のまま、URL は変わらず、横にはみ出さない`, s1.n === 1 && s1.unit === (k === 'use' ? 'lookup' : 'word') && s1.insp === 'dict' && !s1.over && page.url() === url && ctx.pages().length === 1 && s1.title === (k === 'use' ? '用例' : '語の詳細'), s1);
      check(`E3 ${at} ${NAME[k]}：左の面は${wide ? '出したまま' : '畳む'}`, s1.rail === !wide, s1);
      await shot(page, `e-${w}-${k}`);
      await shut(page);
      const s2 = await st(page), f = await page.evaluate(() => document.activeElement.dataset.entry);
      check(`E3 ${at} ${NAME[k]}：閉じると左の面が元に戻る（保存した開閉は変えない）。フォーカスは押した入口へ`, s2.n === 0 && s2.rail === s0.rail && s2.sideW === s0.sideW && s2.closed === s0.closed && f === k, { s0, s2, f });
    }
    /* 差し替え */
    await enter(page, 'use'); await enter(page, 'word');
    let s = await st(page);
    check(`E2 ${at}：用例 → もう少し見る で、同じ面の中身が替わる`, s.n === 1 && s.unit === 'word', s);
    await enter(page, 'use'); s = await st(page);
    check(`E2 ${at}：もう少し見る → 用例 でも、面は1つ`, s.n === 1 && s.unit === 'lookup', s);
    await press(page, b); s = await st(page);
    check(`E2 ${at}：別の語を選んだだけでは、用例は残る（辞書だけがその語になる）`, s.unit === 'lookup' && /ἄνθρωπος/.test((await page.textContent('#cmp-lookup')).normalize('NFC')), s);
    await enter(page, 'use');
    await page.waitForFunction(() => /γρηγορέω/.test(document.querySelector('#cmp-lookup').textContent.normalize('NFC')), null, { timeout: 20000 }).catch(() => {});
    s = await st(page);
    check(`E2 ${at}：別の語から開き直すと、その語の用例に替わる`, s.n === 1 && s.title === '用例' && /γρηγορέω/.test((await page.textContent('#cmp-lookup')).normalize('NFC')), s);
    await page.locator('#cmp-lookup').focus().catch(() => {});
    await change(page, 'scope', 'nt'); await settle(page);
    await page.keyboard.press('Escape'); await settle(page);
    s = await st(page);
    check(`E2 ${at}：Esc で閉じる`, s.n === 0 && s.rail === s0.rail, s);
    if (!wide) {   /* 手で替えた左の面も、元に戻る */
      await page.click('.cmp-side [data-side-act="toggle"]'); await settle(page);
      const h0 = await st(page);
      await enter(page, 'word'); const h1 = await st(page);
      await enter(page, 'use');
      await shut(page); const h2 = await st(page);
      check(`E3 ${at}：左の面を手で${h0.rail ? '畳んで' : '開いて'}いたときも、開くと畳まれ、閉じると元に戻る`, h0.rail !== s0.rail && h1.rail && h2.rail === h0.rail && h2.closed === h0.closed, { h0, h1, h2 });
      await page.click('.cmp-side [data-side-act="toggle"]'); await settle(page);
    }
    if (w !== 1024) {   /* 列モード */
      await page.click('.cmp-itab[data-itab="cmp"]');
      await page.click('.cmp-pane[data-insp] input[name="cmp-tl"][value="columns"]'); await settle(page);
      await page.keyboard.press('Escape');
      const c0 = await st(page);
      await page.click('.cmp-itab[data-itab="dict"]'); await settle(page);
      await enter(page, 'use');
      await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page);
      const c1 = await st(page);
      await shot(page, `e-${w}-cols`);
      await shut(page); const c2 = await st(page);
      check(`E4 ${at}：比較の列モードは左が畳まれたまま。4つ目の面の開閉でも変わらない`, c0.rail && c1.rail && c1.n === 1 && !c1.over && c2.rail && c2.n === 0, { c0, c1, c2 });
    }
    check(`${at}：スクリプトの失敗なし`, !page.errors.length, page.errors);
    await ctx.close();
  }

  {
    const { ctx, page } = await open(1280, 800, '/prep/mat/25-14');
    const a = await vidOf(page, 'ἄνθρωπος');
    await press(page, a); await enter(page, 'use');
    await change(page, 'scope', 'nt');
    await page.waitForFunction(() => document.querySelectorAll('#cmp-lookup [data-lk="open"]').length > 1, null, { timeout: 60000 }); await settle(page);
    await page.locator('#cmp-lookup [data-lk="open"]').nth(1).click();
    await page.waitForSelector('.cmp-linkback'); await settle(page);
    let s = await st(page);
    check('E5 用例の行を開くと本文が移り、用例は4つ目の面に残る', s.unit === 'lookup' && s.n === 1 && s.rail && !page.url().endsWith('/25-14'), s);
    await page.locator('.cmp-linkback').first().click(); await settle(page);
    s = await st(page);
    check('E5 「← 戻る」で元の箇所と語。用例は残る', new URL(page.url()).pathname === '/prep/mat/25-14' && s.unit === 'lookup' && await page.evaluate(() => window.__compare.state.selVid) === a, s);
    await page.click('.cmp-pane[data-insp] [data-act="close"]'); await settle(page);
    s = await st(page);
    check('E5 右の面を閉じると一緒に閉じ、左の面が戻る', s.n === 0 && !s.rail, s);
    await page.click('.cmp-toast-b'); await settle(page);
    s = await st(page);
    check('E5 「取り消す」で用例ごと戻る', s.unit === 'lookup' && await page.locator('#cmp-lookup .cmp-lk-r').count() > 1, s);
    await page.setViewportSize({ width: 1500, height: 900 }); await settle(page);
    const big = await st(page);
    await page.setViewportSize({ width: 1280, height: 800 }); await settle(page);
    const small = await st(page);
    check('E3 幅を 1440 以上に広げると左の面が出て、狭めると畳まれる', !big.rail && small.rail && small.unit === 'lookup', { big, small });
    /* 箇所を選んで移ると閉じる */
    await page.goto(base + '/prep/rom/8-1'); await settle(page);
    s = await st(page);
    check('E5 開き直しでは4つ目の面は出ない', s.n === 0 && !s.rail, s);
    check('E5 スクリプトの失敗なし', !page.errors.length, page.errors);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(390, 844, '/prep/mat/25-14');
    await press(page, await vidOf(page, 'ἄνθρωπος'));
    const m = await page.evaluate((C) => [...document.querySelectorAll(C + '.cmp-card-a > *')].map((x) => `${x.tagName}|${x.target}|${x.textContent.trim()}`), CARD);
    check('E6 390px：入口は今までどおり（ボタン全体が新しいタブ）', m.join() === 'A|_blank|用例を調べる↗,A|_blank|もう少し見る↗' && !(await page.locator('[data-entry], [data-entry-tab]').count()), m);
    await ctx.close();
  }
  await browser.close(); srv.close();
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
