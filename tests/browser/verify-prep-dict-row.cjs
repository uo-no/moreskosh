#!/usr/bin/env node
/**
 * verify-prep-dict-row.cjs — FishGate PC：辞書の語の並びをスマホと同じ塊の流れにし、語の情報をその行の下に開く（キュー #930 の追加）のブラウザ検証
 *
 *   I1. 1440・1280・1024・900：語の並びは塊の流れ（枠なし・折り返し）。出すもの（ギリシャ語・日本語訳）と文字の大きさ・太さ・色は 390px のスマホ幅と同じ
 *   R1. 語を押すと、その語のある行の下に面の幅いっぱいに開く。同じ行の語は動かず、次の行からは開いた分だけ押し下がる。面の下端に固定したカードは出ない
 *   R2. 中身は今までどおり（語義・見出し語と語形・2つの入口・×）
 *   R3. 本文の語を押すと、離れた行でも送って見せ、その行の下に開く。比較・関連のタブにいても辞書で開く
 *   R4. 別の語を押すと開く場所が移る（1つだけ）。辞書で押した語は、その場から動かない
 *   R5. 同じ語をもう一度（辞書・本文のどちらでも）押すか × で閉じ、並びが元に戻る
 *   R6. スマホ幅は今までどおり、並びに重ねて出す
 *   R7. 面の幅が変わっても、開いた情報はその語のある行の下
 *
 * 実行：node tests/browser/verify-prep-dict-row.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { pcTab, openTab } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const D = '.cmp-pane[data-unit="dict"] ';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(400);
  };
  /* 語の並びと、開いた情報の置き場所（x・y は並びの中の位置、seen は面の上端から） */
  const look = (page) => page.evaluate((D) => {
    const body = document.querySelector(D + '.cmp-body'), v = body.getBoundingClientRect(), list = body.querySelector('.cmp-cards'), cards = [...list.children];
    const rows = cards.map((c) => { const h = c.querySelector('.cmp-card-h').getBoundingClientRect(); return { vid: c.dataset.vid, x: h.left - v.left, y: h.top - v.top + body.scrollTop, seen: h.top - v.top, end: h.bottom - v.top + body.scrollTop }; });
    const boxes = [...body.querySelectorAll('.cmp-card-b')].filter((b) => b.getClientRects().length), b = boxes[0], r = b && b.getBoundingClientRect();
    const i = b ? cards.indexOf(b.closest('.cmp-card')) : -1, top = r && r.top - v.top + body.scrollTop, end = r && r.bottom - v.top + body.scrollTop, me = rows[i];
    return { n: boxes.length, i, rows, pos: b && getComputedStyle(b).position, boxH: r && r.height,
      /* 上の行と同じ行はすべて情報より上、後の行はすべて下。語と情報の間に別の行が無い */
      under: !!me && rows.every((x) => (x.y <= me.y + 2 ? x.end <= top + 1 : x.y >= end - 1)) && top - Math.max(...rows.filter((x) => Math.abs(x.y - me.y) < 3).map((x) => x.end)) < 20,
      wide: !!r && r.width >= list.clientWidth - 1, inView: !!me && me.seen >= -1 && r.bottom <= v.bottom + 1, over: body.scrollWidth > body.clientWidth + 1, scroll: body.scrollTop,
      text: b && { sense: !!b.querySelector('.cmp-sense-l, .cmp-fb-g'), form: !!b.querySelector('.cmp-card-m'), acts: b.querySelectorAll('[data-entry]').length, x: !!b.querySelector('.cmp-card-x') } };
  }, D);
  /* 塊の見た目と、出しているもの */
  const form = (page) => page.evaluate((D) => {
    const cs = [...document.querySelector(D + '.cmp-cards').children], g = (e, k) => k.map((x) => getComputedStyle(e)[x]).join(' ');
    const c = cs[1], gk = c.querySelector('.cmp-card-gk'), ja = c.querySelector('.cmp-card-ja'), list = getComputedStyle(c.parentElement);
    return { words: cs.map((x) => x.querySelector('.cmp-card-h').innerText.replace(/\s+/g, ' ').trim()), list: [list.flexDirection, list.flexWrap, list.columnGap, list.rowGap].join(),
      card: g(c, ['borderTopWidth', 'backgroundColor', 'boxShadow']), gk: g(gk, ['fontSize', 'color', 'fontWeight', 'lineHeight']), ja: ja && g(ja, ['fontSize', 'color', 'fontWeight', 'lineHeight']) };
  }, D);
  const verse5 = async (page) => { await page.evaluate(() => window.__compare.selectVerse(5)); await settle(page); };
  const spc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), sp = await spc.newPage();
  await sp.goto(base + '/prep/rom/1-1-7'); await settle(sp); await openTab(sp, 'dict'); await settle(sp); await verse5(sp);
  const spForm = await form(sp);
  const center = async (page, vid) => {
    const tid = await page.evaluate((v) => String(Number(window.__compare.state.byVid.get(v).tokenId)), vid);
    await page.locator(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${tid}"]`).first().click(); await settle(page);
  };
  for (const [w, h] of [[1440, 900], [1280, 800], [1024, 768], [900, 700]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } }), page = await ctx.newPage(), errors = [], at = `${w}px`;
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/prep/rom/1-1-7'); await settle(page);
    await pcTab(page, 'dict'); await settle(page);
    await verse5(page);
    const row = (i) => page.locator(D + '.cmp-cards').first().locator('.cmp-card-h').nth(i);
    const s0 = await look(page), f = await form(page);
    check(`I1 ${at}：語の並びはスマホと同じ（枠なしの塊の流れ・出すもの・文字）`, JSON.stringify(f) === JSON.stringify(spForm) && new Set(s0.rows.map((x) => Math.round(x.y))).size < s0.rows.length / 2, { f, spForm });
    await row(2).click(); await settle(page);
    const s1 = await look(page);
    check(`R1 ${at}：その語のある行の下に、面の幅で開く。固定のカードは無い`, s0.n === 0 && s1.n === 1 && s1.i === 2 && s1.pos === 'relative' && s1.under && s1.wide && !s1.over && s1.boxH > 60, s1);
    const y2 = s0.rows[2].y, d = s1.rows.filter((x, k) => s0.rows[k].y > y2 + 2).map((x) => x.y - s0.rows.find((o) => o.vid === x.vid).y);
    check(`R1 ${at}：同じ行までの語は動かず、次の行からは開いた分だけ押し下がる`, s1.rows.every((x, k) => Math.abs(x.x - s0.rows[k].x) < 1 && (s0.rows[k].y > y2 + 2 || Math.abs(x.y - s0.rows[k].y) < 1)) && d.length > 0 && d.every((x) => x >= s1.boxH && x < s1.boxH + 20 && Math.abs(x - d[0]) < 1), { d, h: s1.boxH });
    check(`R2 ${at}：中身は語義・語形・2つの入口・×`, s1.text.sense && s1.text.form && s1.text.acts === 2 && s1.text.x, s1.text);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `r-${w}.png`) });
    /* 下の行へ：上の情報が閉じても、押した行はその場 */
    const LASTROW = s0.rows.length - 2;
    const y6 = (await look(page)).rows[LASTROW].seen;
    await row(LASTROW).click(); await settle(page);
    const s2 = await look(page);
    check(`R4 ${at}：別の語を押すと、開く場所が移る（1つだけ）。行と情報が見えている`, s2.n === 1 && s2.i === LASTROW && s2.under && s2.inView, s2);
    check(`R4 ${at}：押した行は下へ動かない（上の情報が閉じた分は送り直す。送れる範囲で）`, s2.rows[LASTROW].seen <= y6 + 1 && (Math.abs(s2.rows[LASTROW].seen - y6) < 2 || s2.scroll < 1 || s2.inView), { y6, now: s2.rows[LASTROW].seen });
    await row(LASTROW).click(); await settle(page);
    const s3 = await look(page);
    check(`R5 ${at}：同じ行をもう一度押すと閉じ、並びが元に戻る`, s3.n === 0 && s3.rows.every((r, i) => Math.abs(r.y - s0.rows[i].y) < 1), s3.n);
    /* 本文の語 */
    const last = s0.rows[s0.rows.length - 1].vid;
    await page.$eval(D + '.cmp-body', (b) => { b.scrollTop = 0; });
    await center(page, last);
    const s4 = await look(page);
    check(`R3 ${at}：本文で節の最後の語を押すと、その行まで送って行の下に開く`, s4.n === 1 && s4.rows[s4.i].vid === last && s4.under && s4.inView, s4);
    await center(page, last);
    check(`R5 ${at}：本文の同じ語をもう一度押すと閉じる`, (await look(page)).n === 0);
    for (const t of ['cmp', 'xref']) {
      await pcTab(page, t); await settle(page); await center(page, s0.rows[1].vid);
      const s5 = await look(page).catch(() => null);
      check(`R3 ${at}：${t === 'cmp' ? '比較' : '関連'}のタブにいても、本文の語で辞書のその行が開く`, s5 && s5.n === 1 && s5.rows[s5.i].vid === s0.rows[1].vid && s5.under && s5.inView, s5);
      await page.click(D + '.cmp-card.is-open .cmp-card-x'); await settle(page);
    }
    const s6 = await look(page);
    check(`R5 ${at}：× で閉じる`, s6.n === 0);
    /* 4つ目の面を開いても、行の下のまま */
    await row(3).click(); await settle(page);
    await page.click(D + '.cmp-card.is-open [data-entry="word"]'); await page.waitForSelector('.cmp-pane[data-col="look"] .cmp-use'); await settle(page);
    const s7 = await look(page);
    check(`R1 ${at}：4つ目の面を開いても、情報は行の下のまま`, s7.n === 1 && s7.i === 3 && s7.under && !s7.over, s7);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `r-${w}-four.png`) });
    if (w > 900) { await page.setViewportSize({ width: w - 90, height: h }); await page.waitForTimeout(700); const s8 = await look(page); check(`R7 ${at}：幅を変えても、情報はその語のある行の下`, s8.n === 1 && s8.i === 3 && s8.under && s8.wide && !s8.over, s8); }
    check(`${at}：スクリプトの失敗なし`, !errors.length, errors);
    await ctx.close();
  }
  {
    const a = await look(sp); await sp.locator(D + '.cmp-card-h').nth(2).click(); await settle(sp); const b = await look(sp);
    check('R6 390px：今までどおり並びに重ねて出し、並びは動かない', b.n === 1 && b.pos === 'absolute' && b.rows.every((x, k) => Math.abs(x.y - a.rows[k].y) < 1), b.pos);
    await spc.close();
  }
  await browser.close(); srv.close();
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
