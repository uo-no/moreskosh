#!/usr/bin/env node
/**
 * verify-prep-outline.cjs — FishGate のアウトライン（キュー #960）のブラウザ検証
 *
 * public/ を配信し、Supabase は横取りして模擬する（lib/prep-export-mock.cjs の works。実プロジェクトには接続しない）。
 *   A. PC：命題の欄を押すと、その中にアウトラインが3つ出る。書く・節を選ぶ・加える・消す・戻す・保存・再読み込み。入口は増えない
 *   B. 箇所が2つ以上：箇所ごとの節。書き出し（一覧と Markdown）。外した箇所の節
 *   C. スマホ幅：命題のシートの中。「保存する」はいつも見える。横にはみ出さない
 *   D. SQL の実行前（列が無い）：欄を出さず、命題・書き出しはこれまでどおり。「消す」も動く
 *   F. 文だけのアウトライン（#962）：区画を作らず、節の順のまま
 *   E. 保存できないとき・別のワークスペースへの切り替え・「続きからと履歴を消す」「記録を全部消す」
 * 実行：node tests/browser/verify-prep-outline.cjs（ONLY=pc,exp… で一部だけ。SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const { openExport, closeExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage, newWorks } = require('./lib/prep-export-mock.cjs');

const SHOTS = process.env.SHOTS || '';
const T = { timeout: 25000 };
const MOBILE = { viewport: { width: 390, height: 844 }, mobile: true };
let fail = 0, base = '', browser = null;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900)}`); };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const ready = async (page) => { await page.waitForFunction(() => window.__compare && window.__compare.state.ref && window.__compare.state.shown && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await page.waitForTimeout(700); };
const goto = async (page, url) => { await page.goto(base + url); await ready(page); };
const settle = (page) => page.waitForTimeout(600);
const JHN = '/prep/jhn/3-16-18', DEU = '/prep/deu/2-24-37', ID = 'aaaaaaaaaa';
const J = JSON.stringify;

const BAR = '.cmp-bar-prop', SHEET = '#cmp-prop';
const ui = (page, box) => ({
  row: (i) => `${box} [data-ol-i="${i}"]`,
  texts: () => page.evaluate((b) => [...document.querySelectorAll(`${b} [data-prop="ol-in"]`)].map((x) => x.value), box),
  refs: () => page.evaluate((b) => [...document.querySelectorAll(`${b} [data-prop="ol-v"] > span`)].map((x) => x.textContent), box),
  seen: () => page.evaluate((b) => { const e = document.querySelector(`${b} .cmp-ol`); return !!e && !!e.offsetParent; }, box),
  type: (i, t) => page.fill(`${box} [data-ol-i="${i}"] [data-prop="ol-in"]`, t),
  tap: (i, k) => page.click(`${box} [data-ol-i="${i}"] [data-prop="${k}"]`, T),
  verse: (i, k) => page.click(`${box} [data-ol-i="${i}"] [data-key="${k}"]`, T),
  save: async () => { await page.click(`${box} [data-prop="save"]`, T); await settle(page); },
});
const openExp = async (page) => { const tab = await openExport(page); await tab.waitForSelector('#cmp-pex [data-pex-foot]', T); return tab; };
const md = async (page) => { await page.evaluate(() => { window.__clip = null; }); await page.click('#cmp-pex [data-pex="md"]', T); await page.waitForFunction(() => window.__clip, null, T); return page.evaluate(() => window.__clip.text); };

const PARTS = {
  async pc() {
    const db = newDb({ works: newWorks([{ id: ID, places: [JHN], proposition: '神は世を愛された', opened: 0 }]) });
    const page = await newPage(browser, db), u = ui(page, BAR);
    await goto(page, '/prep/JHN/3/16-18');
    check('A1 閉じているときは、命題の1行だけ。アウトラインの入口は無い', !(await u.seen()) && await page.evaluate(() => ![...document.querySelectorAll('button, a')].some((x) => x.offsetParent && /アウトライン/.test(x.textContent + (x.getAttribute('aria-label') || '')))));
    await shot(page, 'pc-closed');
    await page.click(`${BAR} [data-prop="in"]`, T);
    check('A2 命題の欄を押すと、その中に3つ出る', await u.seen() && (await u.texts()).length === 3 && (await u.refs()).every((x) => x === '節を選ぶ'), await u.texts());
    await u.type(0, '愛の大きさ'); await u.type(1, '与えられた御子');
    check('A3 書いても広がったまま。保存できる', await u.seen() && await page.isEnabled(`${BAR} [data-prop="save"]`));
    await u.tap(0, 'ol-v'); await page.waitForSelector(`${u.row(0)} [data-key]`, T);
    check('A4 節の一覧は、開いている箇所の節だけ', J(await page.evaluate((s) => [...document.querySelectorAll(`${s} [data-key]`)].map((x) => x.dataset.key), u.row(0))) === J(['JHN.3.16', 'JHN.3.17', 'JHN.3.18']));
    await u.verse(0, 'JHN.3.16'); await u.verse(0, 'JHN.3.17');
    check('A5 選んだ節が分かる', (await u.refs())[0] === 'ヨハネ 3:16–17' && await page.getAttribute(`${u.row(0)} [data-key="JHN.3.17"]`, 'aria-pressed') === 'true', await u.refs());
    await shot(page, 'pc-open');
    await u.verse(0, 'JHN.3.17'); await u.tap(0, 'ol-all');
    check('A6 外す・すべて選ぶ', (await u.refs())[0] === 'ヨハネ 3:16–18', await u.refs());
    await page.click(`${BAR} [data-prop="ol-add"]`, T);
    check('A7 加えると4つになり、すぐ書ける', (await u.texts()).length === 4 && await page.evaluate(() => document.activeElement.closest('[data-ol-i]').dataset.olI + document.activeElement.dataset.prop) === '3ol-in');
    await page.keyboard.type('四つ目');
    check('A8 並べ替えのボタンは無い（本人の決定）。行の操作は節と消すだけ', J(await page.evaluate((s) => [...document.querySelectorAll(`${s} button:not([data-key]):not([data-prop="ol-all"])`)].map((x) => x.dataset.prop), u.row(1))) === J(['ol-v', 'ol-del']));
    await u.tap(1, 'ol-del');
    const gone = await u.texts();
    await page.click(`${BAR} [data-prop="ol-undo"]`, T);
    check('A9 消して、戻せる', J(gone) === J(['愛の大きさ', '', '四つ目']) && J(await u.texts()) === J(['愛の大きさ', '与えられた御子', '', '四つ目']) && await u.seen(), [gone, await u.texts()]);
    await u.tap(2, 'ol-del');
    await u.save();
    check('A10 命題と同じ「保存する」で、ワークスペースに残る。命題は変わらない', J(db.works.rows.get(ID).outline) === J([{ t: '愛の大きさ', v: ['JHN.3.16', 'JHN.3.17', 'JHN.3.18'] }, { t: '与えられた御子', v: [] }, { t: '四つ目', v: [] }]) && db.works.rows.get(ID).proposition === '神は世を愛された' && await page.isDisabled(`${BAR} [data-prop="save"]`), db.works.rows.get(ID));
    await page.reload(); await ready(page); await page.click(`${BAR} [data-prop="in"]`, T);
    check('A11 開き直しても残る', J(await u.texts()) === J(['愛の大きさ', '与えられた御子', '四つ目']) && (await u.refs())[0] === 'ヨハネ 3:16–18', await u.texts());
    while ((await u.texts()).length < 10) await page.click(`${BAR} [data-prop="ol-add"]`, T);
    check('A12 5つを超えても加えられ、10で止まる', !(await page.$(`${BAR} [data-prop="ol-add"]`)));
    await page.keyboard.press('Escape');
    check('A13 Esc で閉じ、書きかけは「未保存」', !(await u.seen()) && await page.isVisible(`${BAR} .cmp-propb-d`));
    check('A14 画面のエラー・横のはみ出しは無い', !page.errors.length && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page.errors);
    await page.context().close();
  },
  async exp() {
    const ol = [{ t: '御子を与えた神', v: ['DEU.2.24', 'DEU.2.25', 'JHN.3.16'] }, { t: '', v: [] }, { t: '', v: ['JHN.3.18'] }];
    const db = newDb({ works: newWorks([{ id: ID, places: [JHN, DEU], proposition: '約束を果たす神', outline: ol, opened: 0 }]) });
    const page = await newPage(browser, db), u = ui(page, BAR);
    await goto(page, '/prep/JHN/3/16-18');
    await page.click(`${BAR} [data-prop="in"]`, T); await u.tap(1, 'ol-v'); await page.waitForSelector(`${u.row(1)} [data-key]`, T);
    check('B1 箇所ごとに節が並ぶ', J(await page.evaluate((s) => [...document.querySelectorAll(`${s} .cmp-ol-g p > span`)].map((x) => x.textContent), u.row(1))) === J(['ヨハネ 3:16–18', '申命 2:24–37']) && (await u.refs())[0] === 'ヨハネ 3:16・申命 2:24–25', await u.refs());
    await shot(page, 'pc-places');
    await u.type(1, '保存していない二つ目'); await u.verse(1, 'DEU.2.30');
    await page.keyboard.press('Escape');
    const tab = await openExp(page);
    const heads = (p) => p.evaluate(() => [...document.querySelectorAll('#cmp-pex [data-pex-g]')].map((x) => [x.querySelector('.cmp-pex-gt'), x.querySelector('.cmp-pex-gd > summary, .cmp-pex-gr')].map((y) => (y ? y.textContent : '')).join('')));
    const pre = { n: await tab.evaluate(() => document.querySelectorAll('#cmp-pex .cmp-ol, #cmp-pex [data-prop^="ol-"]').length), l: await heads(tab) };
    check('B2 書き出しの一覧では見せるだけ（書く場所は1つ）', pre.n === 0 && J(pre.l) === J(['1. 御子を与えた神ヨハネ 3:16・申命 2:24–25', '2. 保存していない二つ目申命 2:30', '3. 節：ヨハネ 3:18ヨハネ 3:18', 'アウトラインに設定していない節ヨハネ 3:17・申命 2:26–29・2:31–37']), pre);
    await shot(tab, 'pc-export');
    let t = await md(tab);
    /* #962：画面と、書き出したものを見比べる */
    const order = await tab.evaluate(() => [...document.querySelectorAll('#cmp-pex [data-pex-g]')].flatMap((g) => [g.querySelector('.cmp-pex-gt').textContent, ...[...g.querySelectorAll('.cmp-pex-v h4')].map((x) => x.textContent)]));
    const mdOrder = [...t.slice(t.indexOf('## 1. '), t.indexOf('### 出典')).matchAll(/^###? (.+)$/gm)].map((x) => x[1].replace(/^\[(.+)\]\(.+\)$/, '$1'));
    check('B2b 画面と書き出したもので、区画と節の順が同じ', J(order) === J(mdOrder) && order.length === 4 + 17, [order, mdOrder]);
    const olList = await tab.$$eval('#cmp-pex .cmp-pex-ol li', (l) => l.map((x) => x.textContent));
    check('B2c 命題の下に、アウトラインだけの一覧（範囲つき）', J(olList) === J(['御子を与えた神節：ヨハネ 3:16・申命 2:24–25', '保存していない二つ目節：申命 2:30', '節：ヨハネ 3:18']), olList);
    check('B3 書き出し：命題の次にアウトライン、その後にアウトラインの区画', t.includes('### 命題\n\n約束を果たす神\n\n### アウトライン\n\n1. 御子を与えた神\n   - 節：ヨハネ 3:16・申命 2:24–25\n2. 保存していない二つ目\n   - 節：申命 2:30\n3. 節：ヨハネ 3:18\n\n## 1. 御子を与えた神\n\n節：ヨハネ 3:16・申命 2:24–25\n\n### [ヨハネ 3:16](') && t.split('### 出典').length === 2, t.slice(0, 500));
    await settle(page);
    check('B4 書き出すと、書きかけも保存される', db.works.rows.get(ID).outline[1].t === '保存していない二つ目', db.works.rows.get(ID).outline);
    await closeExport(tab);
    await page.click('.cmp-side [data-side-act="drop"][data-path="/prep/DEU/2/24-37"]', T); await settle(page);
    await page.click(`${BAR} [data-prop="in"]`, T);
    if (!(await page.$(`${u.row(1)} [data-key]`))) await u.tap(1, 'ol-v');
    await page.waitForSelector(`${u.row(1)} [data-key="DEU.2.30"]`, T);
    check('B5 箇所を外しても選んだ節は残り、外した箇所と分かる', (await u.refs())[1] === '申命 2:30' && /外した箇所/.test(await page.textContent(`${u.row(1)} .cmp-ol-vs`)), await page.textContent(`${u.row(1)} .cmp-ol-vs`));
    check('B6 画面のエラーは無い', !page.errors.length, page.errors);
    await page.context().close();
  },
  async sp() {
    const db = newDb({ works: newWorks([{ id: ID, places: [JHN, DEU], opened: 0 }]) });
    const page = await newPage(browser, db, MOBILE), u = ui(page, SHEET);
    await goto(page, '/prep/JHN/3/16-18');
    check('C1 下の帯の入口は1つのまま', await page.evaluate(() => [...document.querySelectorAll('button[data-prop="open"]')].filter((x) => x.offsetParent).length) === 1);
    await page.click('#cmp-pn [data-prop="open"]', T); await settle(page);
    check('C2 命題のシートの中に3つ出る', await u.seen() && (await u.texts()).length === 3);
    await shot(page, 'sp-open');
    await u.type(2, '三つ目'); await u.tap(2, 'ol-v'); await page.waitForSelector(`${u.row(2)} [data-key]`, T);
    await u.verse(2, 'DEU.2.30'); await u.verse(2, 'JHN.3.16');
    const g = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), b = r('#cmp-prop [data-prop="save"]'); return { save: b.bottom <= innerHeight && b.top > 0, w: document.documentElement.scrollWidth <= innerWidth + 1, small: [...document.querySelectorAll('#cmp-prop .cmp-ol button')].filter((x) => { const q = x.getBoundingClientRect(); return q.height < 43.5 || q.width < 43.5; }).length }; });
    check('C3 節を開いても「保存する」が見え、押す所は44px以上、横にはみ出さない', g.save && g.w && g.small === 0, g);
    await shot(page, 'sp-verses');
    /* 盤：見えている高さを縮めて模擬する（iOS は visualViewport だけが縮む） */
    await page.focus(`${u.row(2)} [data-prop="ol-in"]`);
    await page.evaluate(() => { for (const [k, v] of [['height', 430], ['offsetTop', 0]]) Object.defineProperty(window.visualViewport, k, { configurable: true, get: () => v }); window.visualViewport.dispatchEvent(new Event('resize')); });
    await page.waitForTimeout(400);
    const k = await page.evaluate(() => { const r = (e) => { const q = e.getBoundingClientRect(); return [Math.round(q.top), Math.round(q.bottom)]; }; return { ta: r(document.activeElement), sc: r(document.querySelector('#cmp-prop .cmp-prop-sc')), save: r(document.querySelector('#cmp-prop [data-prop="save"]')) }; });
    check('C6 盤が出ていても、書いている欄と「保存する」が見える', k.ta[0] >= k.sc[0] - 1 && k.ta[1] <= k.sc[1] + 1 && k.save[1] <= 430 - 72 && k.save[0] > 0, k);
    await shot(page, 'sp-kb');
    await page.evaluate(() => { delete window.visualViewport.height; delete window.visualViewport.offsetTop; document.activeElement.blur(); window.visualViewport.dispatchEvent(new Event('resize')); });
    await settle(page);
    await u.save();
    check('C4 保存できる', db.works.rows.get(ID).outline[2].v.join() === 'DEU.2.30,JHN.3.16' && (await u.refs())[2] === 'ヨハネ 3:16・申命 2:30', db.works.rows.get(ID).outline);
    await page.click(`${SHEET} .cmp-propx-h [data-prop="close"]`, T);
    const tab = await openExp(page);
    check('C5 書き出しの一覧にも出る。エラーは無い', /三つ目.*ヨハネ 3:16・申命 2:30/.test(await tab.textContent('#cmp-pex .cmp-pex-gs')) && !page.errors.length, page.errors);
    await shot(tab, 'sp-export');
    await page.context().close();
  },
  /* #962：文だけのアウトライン（節の設定なし）は、節の順の一覧のまま */
  async flat() {
    const db = newDb({ works: newWorks([{ id: ID, places: [JHN, DEU], outline: [{ t: '文だけ', v: [] }], opened: 0 }]) });
    const page = await newPage(browser, db);
    await goto(page, '/prep/JHN/3/16-18');
    const tab = await openExp(page), t = await md(tab);
    check('F1 節の設定が無ければ区画を作らない。一覧には出る', !(await tab.$('[data-pex-g]')) && (await tab.$$('#cmp-pex .cmp-pex-part')).length === 2 && await tab.textContent('#cmp-pex .cmp-pex-ol ol') === '文だけ');
    check('F2 書き出しも箇所ごと・節の順のまま', t.includes('1. 文だけ\n\n## [ヨハネの福音書 3:16–18](') && !t.includes('設定していない節') && !page.errors.length, t.slice(0, 300));
    await page.context().close();
  },
  async none() {
    const works = newWorks([{ id: ID, places: [JHN], proposition: '前の命題', opened: 0 }]);
    works.noOutline = true;
    const db = newDb({ works }), page = await newPage(browser, db), u = ui(page, BAR);
    await goto(page, '/prep/JHN/3/16-18');
    await page.click(`${BAR} [data-prop="in"]`, T);
    check('D1 列が無ければ欄を出さない。命題はワークスペースのまま', !(await page.$('.cmp-ol')) && page.url().endsWith('?ws=' + ID) && await page.inputValue(`${BAR} [data-prop="in"]`) === '前の命題', page.url());
    await page.fill(`${BAR} [data-prop="in"]`, '書き直した命題'); await u.save();
    check('D2 命題は保存できる', works.rows.get(ID).proposition === '書き直した命題');
    const tab = await openExp(page);
    const t = await md(tab);
    check('D3 書き出しはこれまでの形', t.includes('書き直した命題') && !t.includes('アウトライン') && !(await tab.$('.cmp-pex-ol, [data-pex-g]')), t.slice(0, 200));
    await page.goto(base + '/account'); await page.click('#acct-rec-delete', T); await page.waitForFunction(() => !/確かめています/.test(document.querySelector('#acct-rec-count').textContent), null, T);
    await page.click('#acct-rec-go', T); await page.waitForTimeout(900);
    check('D4 「記録を全部消す」も動く', works.rows.get(ID).proposition === null && !page.errors.length, [works.rows.get(ID), page.errors]);
    await page.context().close();
  },
  async safe() {
    const db = newDb({ works: newWorks([{ id: ID, places: [JHN], outline: [{ t: '甲の一', v: [] }], opened: 0 }, { id: 'bbbbbbbbbb', places: [DEU], outline: [{ t: '乙の一', v: [] }, { t: '乙の二', v: [] }], opened: 9000 }, { id: 'cccccccccc', places: ['/prep/rom/1-16-17'], opened: 90000 }]) });
    const page = await newPage(browser, db), u = ui(page, BAR);
    await goto(page, '/prep/JHN/3/16-18');
    await page.click(`${BAR} [data-prop="in"]`, T);
    check('E1 1つだけなら「消す」は無い', J(await u.texts()) === J(['甲の一']) && !(await page.$(`${BAR} [data-prop="ol-del"]`)));
    db.fail.works = 'write';
    await page.fill(`${BAR} [data-prop="in"]`, '甲の命題'); await u.type(0, '書き直し'); await u.save();
    check('E2 保存できないときは知らせ、書いた文は残る', /保存できませんでした/.test(await page.textContent(`${BAR} .cmp-prop-msg`)) && J(await u.texts()) === J(['書き直し']) && db.works.rows.get(ID).outline[0].t === '甲の一');
    db.fail = {};
    await page.keyboard.press('Escape');
    await page.click('.cmp-side [data-side-act="work"][data-id="bbbbbbbbbb"]', T); await ready(page);
    await page.click(`${BAR} [data-prop="in"]`, T);
    check('E3 別のワークスペースには、そのアウトライン', J(await u.texts()) === J(['乙の一', '乙の二']), await u.texts());
    await page.keyboard.press('Escape');
    await page.click('.cmp-side [data-side-act="work"][data-id="' + ID + '"]', T); await ready(page);
    await page.click(`${BAR} [data-prop="in"]`, T);
    check('E4 戻ると、書きかけのまま。もう一度保存できる', J(await u.texts()) === J(['書き直し']), await u.texts());
    await u.save();
    check('E5 命題とアウトラインの両方が届く', db.works.rows.get(ID).outline[0].t === '書き直し' && db.works.rows.get(ID).proposition === '甲の命題', db.works.rows.get(ID));
    await page.goto(base + '/account'); await page.click('#acct-clear', T); await page.click('#acct-clear-go', T); await page.waitForFunction(() => !document.querySelector('#acct-clear-msg').hidden, null, T);
    check('E6 「続きからと履歴を消す」：アウトラインだけのワークスペースは消えない', [...db.works.rows.keys()].sort().join() === `${ID},bbbbbbbbbb`, [...db.works.rows.keys()]);
    await page.click('#acct-rec-delete', T); await page.waitForFunction(() => !/確かめています/.test(document.querySelector('#acct-rec-count').textContent), null, T);
    const c = await page.textContent('#acct-rec-count');
    await page.click('#acct-rec-go', T); await page.waitForTimeout(900);
    check('E7 「記録を全部消す」：件数に含み、空にする。ワークスペースは残る', /2件のワークスペースの分/.test(c) && db.works.rows.size === 2 && [...db.works.rows.values()].every((r) => r.outline === null) && !page.errors.length, [c, page.errors]);
    await page.context().close();
  },
};

(async () => {
  const srv = await serve();
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch();
  const names = (process.env.ONLY || Object.keys(PARTS).join()).split(',');
  const run = async () => { for (let k = names.shift(); k; k = names.shift()) { try { await PARTS[k](); } catch (e) { check(`${k}：最後まで動く`, false, String(e.message).slice(0, 600)); } } };
  await Promise.all([run(), run(), run()]);
  await browser.close(); srv.close();
  console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
