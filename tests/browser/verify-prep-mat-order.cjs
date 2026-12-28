#!/usr/bin/env node
/**
 * verify-prep-mat-order.cjs — FishGate「比較する翻訳」の1つの一覧の並び替えと、内蔵の訳の印（キュー #925・#936）
 *
 *   A. 新約（PC）：一覧の三本線のドラッグ（と上下キー）で比較の行の順が替わり、開き直しても残る。内蔵の訳の行にだけ印（手元の訳には付かない）。列並びの見出しも同じ
 *   B. 新約（スマホ幅）：シートの中で指（タッチ）のドラッグで順を替えると頁の行の順が替わり、開き直しても残る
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
  /* 三本線をつかみ、相手の行の上半分（上へ）／下半分（下へ）まで動かして離す。touch＝指（CDP のタッチ） */
  const handle = (k) => `${menuSel} .cmp-mat-row[data-k="${k}"] .cmp-mat-h`;
  const move = async (page, k, to, touch) => {
    const h = page.locator(handle(k));
    await h.scrollIntoViewIfNeeded();
    const a = await h.boundingBox(), r = await page.locator(`${menuSel} .cmp-mat-row[data-k="${to}"]`).boundingBox();
    const x = a.x + a.width / 2, y0 = a.y + a.height / 2;
    const y1 = r.y + r.height / 2 < y0 ? r.y + 3 : r.y + r.height - 3;
    if (touch) {
      const cdp = await page.context().newCDPSession(page);
      const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await t('touchStart', y0);
      for (let i = 1; i <= 8; i++) await t('touchMove', y0 + (y1 - y0) * i / 8);
      await t('touchEnd');
    } else {
      await page.mouse.move(x, y0); await page.mouse.down();
      await page.mouse.move(x, y1, { steps: 8 }); await page.mouse.up();
    }
    await settle(page);
  };
  const listed = (page) => page.$$eval(`${menuSel} .cmp-mat-row`, (x) => x.map((e) => e.dataset.k));
  const shownListed = (page) => page.$$eval(`${menuSel} .cmp-mat-row`, (x) => x.filter((e) => e.querySelector('input').checked).map((e) => e.dataset.k));
  /* 一覧の中の名前に重なりが無い・「並べる順」と↑↓が無い */
  const oneList = (page) => page.evaluate((q) => {
    const m = document.querySelector(q), n = [...m.querySelectorAll('.cmp-mat-row .cmp-mat-l')].map((e) => e.textContent.trim());
    return n.length === new Set(n).size && m.querySelectorAll('.cmp-mat-row').length === m.querySelectorAll('input[type="checkbox"]:not([name="cmp-tl"])').length
      && !m.querySelector('.cmp-ord, [data-act="mats-move"]') && !m.textContent.includes('並べる順');
  }, menuSel);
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
    check('A 一覧は1つ：名前は1回ずつ・「並べる順」と↑↓が無い', await oneList(page));
    check('A 一覧のチェックの並びは比較の順と同じ', (await shownListed(page)).join() === 'greek,tr:JA1955,tr:BUN,mine:試し訳', (await listed(page)).join());
    await move(page, 'mine:試し訳', 'greek');
    check('A ドラッグで手元の訳を先頭へ：比較の行が替わる', (await rows(page, 'text')).join() === '試し訳,GK,JA1955,BUN', (await rows(page, 'text')).join());
    check('A ドラッグの後もメニューは開いたまま', !!(await page.$(`${menuSel} .cmp-mats`)));
    await page.focus(handle('greek'));
    /* 一覧には外れた項目（語順・文の構造）も並ぶので、口語訳の下までは3つ */
    for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowDown'); await settle(page); }
    check('A 上下キーでも動き、フォーカスは動かした行の三本線に残る', await page.evaluate(() => !!document.activeElement.closest('.cmp-mat-row[data-k="greek"]')));
    check('A ↓も効く', (await rows(page, 'text')).join() === '試し訳,JA1955,GK,BUN');
    await shot(page, 'pc-nt-menu');
    const keep = (await listed(page)).join();
    await page.click(handle('tr:BUN')); await page.waitForTimeout(300);
    check('A 三本線を押すだけでは、チェックも順も変わらない', (await listed(page)).join() === keep && (await shownListed(page)).length === 4 && !!(await page.$(`${menuSel} .cmp-mats`)));
    await page.click(`${menuSel} input[value="tr:BUN"]`); await settle(page); await openMenu(page);
    check('A 外しても一覧の位置は変わらない', (await listed(page)).join() === keep, (await listed(page)).join());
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
    check('B 一覧は1つ：名前は1回ずつ・「並べる順」と↑↓が無い', await oneList(page));
    check('B 三本線は指で押せる大きさ（44px）', await page.$$eval(`${menuSel} .cmp-mat-h`, (x) => x.every((b) => b.offsetHeight >= 44 && b.offsetWidth >= 44)));
    await move(page, 'mine:試し訳', 'tr:JA1955', true);
    check('B 指のドラッグの後もシートは開いたまま', !!(await page.$(`${menuSel} .cmp-mats`)));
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
    check(`${n}：一覧は1つ`, await oneList(page));
    await move(page, 'mine:試し訳', 'lxx:swete', phone); await move(page, 'tr:BUN', 'tr:JA1955', phone);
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

  /* ── D. #936 より前の保存（比較に出ていた項目だけの順）がそのまま一覧に出る ── */
  {
    const { ctx, page } = await open('/prep/mat/5-1-4', false, {
      compare_texts_v2: mine('MAT.5'),
      compare_config_v1: { layout: '2h', panes: ['read', 'insp'], uiv: 901, rv: 666, mats: ['greek', 'tr:JA1955', 'mine:試し訳'], order: ['mine:試し訳', 'tr:JA1955', 'greek'], read: 'greek', insp: { tab: 'cmp', dist: 'author' } },
    });
    await toCmp(page); await openMenu(page);
    check('D 保存済みの順：一覧と比較の行に反映', (await shownListed(page)).join() === 'mine:試し訳,tr:JA1955,greek' && (await rows(page, 'text')).join() === '試し訳,JA1955,GK', (await listed(page)).join());
    check('D 開いただけでは保存の中身を変えない', await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).order.join() === 'mine:試し訳,tr:JA1955,greek'));
    await ctx.close();
  }

  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
