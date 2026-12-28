#!/usr/bin/env node
/**
 * verify-prep-mat-order.cjs — FishGate「比較する翻訳」の並べる順と、内蔵の訳の印（キュー #925）
 *
 *   A. 新約（PC）：↑↓で比較の行の順が替わり、開き直しても残る。内蔵の訳の行にだけ印（手元の訳には付かない）。列並びの見出しも同じ
 *   B. 新約（スマホ幅）：シートの中で順を替えると頁の行の順が替わり、開き直しても残る
 *   C. 旧約（PC・スマホ幅）：同じ（口語訳・文語訳に印、手元の訳には無い。外して入れ直しても順は残る）
 * 実行：node tests/browser/verify-prep-mat-order.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openTab } = require('./lib/prep-mobile-nav.cjs');
const { signInContext } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };
const mine = (key) => ({ [key]: { entries: [{ label: '試し訳', verses: { 1: '試しの1節', 2: '試しの2節' }, updated: 1 }], set: ['試し訳'] } });

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const settle = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(600));
  async function open(url, phone, store) {
    const ctx = await browser.newContext(phone ? { viewport: PHONE, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' } : { viewport: PC, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' });
    await ctx.addInitScript((st) => {
      localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1');
      for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) == null) localStorage.setItem(k, JSON.stringify(v));
    }, store);
    await signInContext(ctx);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url); await settle(page);
    return { ctx, page };
  }
  const toCmp = async (page) => { if (await page.$('#cmp-pn')) await openTab(page, 'cmp'); else await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page); };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const openMenu = async (page) => {
    if (!(await page.$('.cmp-tmenu:not([hidden]) .cmp-mats'))) await page.click((await page.$('#cmp-pn')) ? '#cmp-pn .cmp-tmenu-b' : '.cmp-pane[data-insp] .cmp-tmenu-b');
    await page.waitForTimeout(200);
  };
  const menuSel = '.cmp-tmenu:not([hidden])';
  const move = async (page, k, d) => { await page.click(`${menuSel} .cmp-ord button[data-k="${k}"][data-d="${d}"]`); await settle(page); };
  const listed = (page) => page.$$eval(`${menuSel} .cmp-ord li`, (x) => x.map((li) => li.dataset.k));
  const closeMenu = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(200); };
  /* 比較の面の1節目の行の順（data-code。ギリシャ語は GK、手元の訳は訳名） */
  const rows = (page, unit) => page.evaluate((u) => {
    const root = document.querySelector('#cmp-pn') || document.querySelector(`.cmp-pane[data-unit="${u}"][data-insp]`) || document.querySelector(`.cmp-pane[data-unit="${u}"]`);
    const b = root.querySelector('.cmp-verse-b');
    return [...b.querySelectorAll(':scope > :is(.cmp-gk, .cmp-tr, .cmp-heb-row):not(.cmp-lxx-x)')].map((e) => (e.classList.contains('cmp-gk') ? 'GK' : e.dataset.label || e.dataset.code));
  }, unit);
  /* 「内蔵」の印が見えている名前（CSS の ::after） */
  const marked = (page, sel) => page.$$eval(sel, (x) => x.map((e) => [e.textContent.trim(), getComputedStyle(e, '::after').content === '"内蔵"']));
  const markOk = (list, mineName) => list.length > 0 && list.every(([t, m]) => (t === mineName || /ギリシャ語|SBLGNT|ヘブライ語|七十人訳|語順|文の構造/.test(t) ? !m : m));

  /* ── A. 新約 PC ── */
  {
    const { ctx, page } = await open('/prep/mat/5-1-4', false, {
      compare_texts_v2: mine('MAT.5'),
      compare_config_v1: { layout: '2h', panes: ['read', 'insp'], uiv: 901, rv: 666, mats: ['greek', 'tr:JA1955', 'tr:BUN', 'mine:試し訳'], read: 'greek', insp: { tab: 'cmp', dist: 'author' } },
    });
    await toCmp(page);
    const before = await rows(page, 'text');
    check('A はじめの順は従来どおり', before.join() === 'GK,JA1955,BUN,試し訳', before.join());
    check('A 比較の行の名前：内蔵の訳にだけ印', markOk(await marked(page, '.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr-tag'), '試し訳'));
    check('A 名前の列に名前と印が収まる', await page.$$eval('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr-tag[data-builtin]', (x) => x.every((e) => e.scrollWidth <= e.clientWidth)));
    await openMenu(page);
    check('A 一覧：内蔵の訳にだけ印', markOk(await marked(page, `${menuSel} .cmp-mats .cmp-mat-l`), '試し訳'));
    check('A 「並べる順」は比較の順と同じ', (await listed(page)).join() === 'greek,tr:JA1955,tr:BUN,mine:試し訳');
    await move(page, 'mine:試し訳', -1); await move(page, 'mine:試し訳', -1); await move(page, 'mine:試し訳', -1);
    check('A ↑で手元の訳を先頭へ：比較の行が替わる', (await rows(page, 'text')).join() === '試し訳,GK,JA1955,BUN', (await rows(page, 'text')).join());
    check('A 先頭の↑・末尾の↓は押せない', await page.$$eval(`${menuSel} .cmp-ord li`, (x) => x[0].querySelector('[data-d="-1"]').disabled && x[x.length - 1].querySelector('[data-d="1"]').disabled));
    check('A メニューは開いたまま、フォーカスは動かした項目', await page.evaluate(() => !!document.activeElement.closest('.cmp-ord') && document.activeElement.dataset.k === 'mine:試し訳'));
    await move(page, 'greek', 1);
    check('A ↓も効く', (await rows(page, 'text')).join() === '試し訳,JA1955,GK,BUN');
    await shot(page, 'pc-nt-menu');
    await page.click(`${menuSel} input[value="tr:BUN"]`); await settle(page); await openMenu(page);
    await page.click(`${menuSel} input[value="tr:BUN"]`); await settle(page);
    check('A 外して入れ直しても順は残る', (await rows(page, 'text')).join() === '試し訳,JA1955,GK,BUN', (await rows(page, 'text')).join());
    await page.reload(); await settle(page); await toCmp(page);
    check('A 開き直しても順が残る', (await rows(page, 'text')).join() === '試し訳,JA1955,GK,BUN', (await rows(page, 'text')).join());
    await shot(page, 'pc-nt-compare');
    await openMenu(page);
    await page.click(`${menuSel} input[value="mine:試し訳"]`); await settle(page); await openMenu(page);
    await page.click(`${menuSel} input[name="cmp-tl"][value="columns"]`); await settle(page);
    const heads = await marked(page, '.cmp-pane[data-unit="text"] .cmp-col-h:not(:empty)');
    check('A 列並び：順が同じで、内蔵の訳の見出しに印', heads.map((h) => h[0]).join() === '口語訳,SBLGNT,文語訳' && markOk(heads, ''), JSON.stringify(heads));
    check('A エラーなし', !page.errors.length, page.errors.join('|'));
    await ctx.close();
  }

  /* ── B. 新約 スマホ幅 ── */
  {
    const { ctx, page } = await open('/prep/mat/5-1-4', true, {
      compare_texts_v2: mine('MAT.5'),
      compare_config_v1: { layout: '2h', panes: ['read', 'insp'], uiv: 901, rv: 666, mats: ['greek', 'tr:JA1955', 'mine:試し訳'], read: 'greek', insp: { tab: 'cmp', dist: 'author' }, m: { lane: 'text', text: 'text' } },
    });
    await toCmp(page);
    await openMenu(page);
    await shot(page, 'phone-nt-sheet');
    await move(page, 'mine:試し訳', -1);
    check('B ↑↓は指で押せる大きさ（44px）', await page.$$eval(`${menuSel} .cmp-ord button`, (x) => x.every((b) => b.offsetHeight >= 44 && b.offsetWidth >= 44)));
    await closeMenu(page);
    check('B 頁の行の順が替わる', (await rows(page, 'text')).join() === 'GK,試し訳,JA1955', (await rows(page, 'text')).join());
    await page.reload(); await settle(page); await toCmp(page);
    check('B 開き直しても残る', (await rows(page, 'text')).join() === 'GK,試し訳,JA1955', (await rows(page, 'text')).join());
    check('B 行の名前：内蔵の訳にだけ印', markOk(await marked(page, '#cmp-pn .cmp-page:first-child .cmp-tr-tag'), '試し訳'));
    await shot(page, 'phone-nt-compare');
    check('B エラーなし', !page.errors.length, page.errors.join('|'));
    await ctx.close();
  }

  /* ── C. 旧約 ── */
  for (const phone of [false, true]) {
    const n = phone ? 'C スマホ' : 'C PC';
    const { ctx, page } = await open('/prep/psa/23', phone, { compare_texts_v2: mine('PSA.23') });
    await toCmp(page);
    const before = await rows(page, 'otcmp');
    check(`${n}：はじめの順は従来どおり`, before.join() === 'JA1955,BUN,LXX,試し訳', before.join());
    await openMenu(page);
    check(`${n}：一覧は内蔵の訳にだけ印`, markOk(await marked(page, `${menuSel} .cmp-mats .cmp-mat-l`), '試し訳'));
    await move(page, 'mine:試し訳', -1); await move(page, 'mine:試し訳', -1); await move(page, 'tr:BUN', -1); await move(page, 'tr:BUN', -1);
    await shot(page, (phone ? 'phone' : 'pc') + '-ot-menu');
    const want = 'BUN,JA1955,試し訳,LXX';
    check(`${n}：順が替わる`, (await rows(page, 'otcmp')).join() === want, (await rows(page, 'otcmp')).join());
    await page.click(`${menuSel} input[value="tr:JA1955"]`); await settle(page); await openMenu(page);
    await page.click(`${menuSel} input[value="tr:JA1955"]`); await settle(page);
    check(`${n}：外して入れ直しても順は残る`, (await rows(page, 'otcmp')).join() === want, (await rows(page, 'otcmp')).join());
    await page.reload(); await settle(page); await toCmp(page);
    check(`${n}：開き直しても残る`, (await rows(page, 'otcmp')).join() === want, (await rows(page, 'otcmp')).join());
    check(`${n}：行の名前は内蔵の訳にだけ印`, markOk(await marked(page, `${phone ? '#cmp-pn .cmp-page:first-child' : '.cmp-pane[data-unit="otcmp"] .cmp-verse[data-v="1"]'} .cmp-tr-tag`), '試し訳'));
    await shot(page, (phone ? 'phone' : 'pc') + '-ot-compare');
    check(`${n}：エラーなし`, !page.errors.length, page.errors.join('|'));
    await ctx.close();
  }

  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
