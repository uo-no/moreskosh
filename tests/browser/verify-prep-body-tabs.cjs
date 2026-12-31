#!/usr/bin/env node
/**
 * verify-prep-body-tabs.cjs — FishGate の PC の本文タブと「翻訳を追加」（キュー #966）のブラウザ検証
 *
 *   T1・T7. どの列の帯にも「翻訳を追加」（本に＋のアイコン）。帯の右端は列を追加の＋。狭くても重ならない
 *   T2. 「翻訳を追加」の一覧の開閉
 *   T3. 本文タブ：足す・切り替える・×で消す・二重にしない・再読み込み後も残る。本文のプルダウンは無い
 *   T4. 語順・文の構造・語の役割の切り替え
 *   T5. 比較（比較 ▾）は別の一覧
 *   T6. 宛先（本文の列／主となる本文の列）と列ごとの一覧
 *   T8. 手元の訳を持ち込むと本文タブになる
 *   T9. 旧約　T10. スマホは変わらない
 *
 * 実行：node tests/browser/verify-prep-body-tabs.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const NT = '/prep/MAT/3/1-17';
const SHOTS = process.env.SHOTS || '';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const errors = [];
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body, .cmp-pane .cmp-lookup') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(300);
  };
  async function open(w, url, { mobile } = {}) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: 800 } }, mobile ? { isMobile: true, hasTouch: true } : {}));
    ctx.setDefaultTimeout(8000);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const layout = async (page, cols) => { await page.evaluate((c) => window.__compare.setLayout(c), cols); await settle(page); };
  const heads = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-main > .cmp-pane')].map((p) => {
    const h = p.querySelector('.cmp-pane-h'), hr = h.getBoundingClientRect();
    const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; };
    const shown = [...h.querySelectorAll('.cmp-btabs, .cmp-bt-add, .cmp-bviews, .cmp-insp-h .cmp-ctab, .cmp-col-x, .cmp-col-add')].filter((e) => e.getClientRects().length);
    const over = [];
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
      const a = box(shown[i]), b = box(shown[j]);
      if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1) over.push(`${shown[i].className}|${shown[j].className}`);
    }
    const add = h.querySelector('.cmp-col-add'), mats = h.querySelector('.cmp-bt-add'), x = h.querySelector('.cmp-col-x');
    const a = box(add), m = box(mats);
    return { col: p.dataset.col, w: Math.round(hr.width), text: mats.getAttribute('aria-label'), icon: !!mats.querySelector('svg') && !mats.textContent.trim(), label: add.getAttribute('aria-label'), right: hr.right - a.r, order: m.r <= a.l + 1 && (!x || (box(x).r <= a.l + 1 && m.r <= box(x).l + 1)), x: !!x, over, clip: h.scrollWidth - h.clientWidth };
  }));
  const good = (s) => s.text === '翻訳を追加' && s.icon && s.label === '新しい列' && s.right >= -1 && s.right <= 12 && s.order && !s.over.length && s.clip <= 1;
  const addBtn = (col) => `.cmp-pane[data-col="${col}"] [data-act="bt-add"]`;
  const st = (page) => page.evaluate(() => ({
    cols: [...document.querySelectorAll('.cmp-main > .cmp-pane')].map((p) => `${p.dataset.col}:${p.dataset.unit}`),
    tabs: Object.fromEntries([...document.querySelectorAll('.cmp-rctl[data-col]')].map((r) => [r.dataset.col, [...r.querySelectorAll('.cmp-bt')].map((t) => (t.classList.contains('on') ? '*' : '') + t.querySelector('[data-act="bt"]').dataset.k).join()])),
    x: [...document.querySelectorAll('.cmp-rctl[data-col]')].map((r) => r.querySelectorAll('[data-act="bt-x"]').length),
    mats: (window.__compare.config.mats || []).join(),
    select: document.querySelectorAll('.cmp-rctl select').length,
  }));
  const pick = async (page, col, v) => { await page.click(addBtn(col)); await page.click(`.cmp-addm [data-v="${v}"]`); await settle(page); };
  const tab = async (page, col, k) => { await page.click(`.cmp-pane[data-col="${col}"] [data-act="bt"][data-k="${k}"]`); await settle(page); };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  for (const w of [1440, 1280, 1024, 800]) {
    const { ctx, page } = await open(w, NT);
    let s = await heads(page);
    check(`T1・T7 ${w}px：本文＋タブの列`, s.length === 2 && s.every(good) && s[1].x, s);
    const tops = await page.$$eval('.cmp-main > .cmp-pane > .cmp-body', (a) => a.map((b) => Math.round(b.getBoundingClientRect().top)));
    check(`T1 ${w}px：本文の列と比較の列で、中身の始まる高さが同じ`, tops.length === 2 && tops[0] === tops[1], tops);
    await pick(page, 'read', 'tr:JA1955'); await pick(page, 'read', 'tr:BUN'); await pick(page, 'read', 'tr:WEB');
    await layout(page, ['read', 'cmp', 'xref', 'dict']);
    s = await heads(page);
    check(`T1・T7 ${w}px：タブ4つの本文・比較・関連・辞書`, s.length === 4 && s.every(good), s);
    await layout(page, ['read', 'insp', 'look', 'dict']);
    s = await heads(page);
    check(`T1・T7 ${w}px：本文・タブ3つ・用例・辞書`, s.length === 4 && s.every(good) && s[1].x, s);
    await shot(page, `head-${w}`);
    for (const col of ['read', 'dict']) {
      await page.locator(addBtn(col)).scrollIntoViewIfNeeded();
      await page.click(addBtn(col));
      const m = await page.evaluate(() => { const r = document.querySelector('.cmp-addm').getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, n: document.querySelectorAll('.cmp-addm [data-act="bt-pick"]').length }; });
      check(`T2 ${w}px：${col} の列の一覧は画面内`, m.n > 3 && m.l >= 0 && m.r <= w + 1 && m.b <= 801, m);
      if (col === 'read') await shot(page, `menu-${w}`);
      await page.keyboard.press('Escape');
    }
    await ctx.close();
  }

  {
    const { ctx, page } = await open(1440, NT);
    let s = await st(page);
    const mats = s.mats;
    check('T3：はじめは読んでいるもの1つ（×なし・プルダウンなし）', s.tabs.read === '*greek' && s.x[0] === 0 && !s.select, s);
    await page.click(addBtn('read'));
    check('T2：翻訳を追加の一覧（比較のシートは開かない）', !!(await page.$('.cmp-addm')) && !(await page.$$eval('.cmp-tmenu', (a) => a.some((m) => m.getClientRects().length))) && (await page.getAttribute(addBtn('read'), 'aria-expanded')) === 'true');
    await page.click(addBtn('read'));
    check('T2：もう一度押すと閉じる', !(await page.$('.cmp-addm')));
    await page.click(addBtn('read')); await page.keyboard.press('Escape');
    check('T2：Esc で閉じ、ボタンに戻る', !(await page.$('.cmp-addm')) && await page.evaluate(() => document.activeElement.dataset.act === 'bt-add'));
    await page.click(addBtn('read')); await page.click('.cmp-pane[data-col="read"] .cmp-body', { position: { x: 5, y: 400 } });
    check('T2：外を押すと閉じる', !(await page.$('.cmp-addm')));
    await pick(page, 'read', 'tr:JA1955');
    await pick(page, 'read', 'tr:BUN');
    s = await st(page);
    check('T3：選ぶとタブが増えて切り替わる・比較の材料は同じ', s.tabs.read === 'greek,tr:JA1955,*tr:BUN' && s.mats === mats && s.cols.join() === 'read:read,insp:text', s);
    await pick(page, 'read', 'tr:JA1955');
    s = await st(page);
    check('T3：すでにあるものは二重にせず切り替える', s.tabs.read === 'greek,*tr:JA1955,tr:BUN', s);
    await tab(page, 'read', 'greek');
    s = await st(page);
    check('T3：タブを押すと切り替わる', s.tabs.read === '*greek,tr:JA1955,tr:BUN' && await page.evaluate(() => window.__compare.config.read === 'greek'), s);
    await tab(page, 'read', 'tr:BUN');
    await page.reload(); await settle(page);
    s = await st(page);
    check('T3：再読み込み後も並びと選択が残る', s.tabs.read === 'greek,tr:JA1955,*tr:BUN', s);
    await page.click('.cmp-pane[data-col="read"] [data-act="bt-x"][data-k="tr:JA1955"]'); await settle(page);
    s = await st(page);
    check('T3：選んでいないタブの×はそのタブだけ', s.tabs.read === 'greek,*tr:BUN', s);
    await page.click('.cmp-pane[data-col="read"] [data-act="bt-x"][data-k="tr:BUN"]'); await settle(page);
    s = await st(page);
    check('T3：選んでいるタブの×は隣へ。最後の1つは×なし', s.tabs.read === '*greek' && s.x[0] === 0 && s.cols.join() === 'read:read,insp:text', s);

    /* 語順・文の構造・語の役割 */
    await pick(page, 'read', 'tr:JA1955');
    await page.click('[data-act="bt-view"][data-k="wo"]'); await settle(page);
    s = await st(page);
    const wo = await page.evaluate(() => [window.__compare.config.read, document.querySelector('[data-act="bt-view"][data-k="wo"]').getAttribute('aria-pressed')]);
    check('T4：語順は原語のタブに下線を残して出る', wo[0] === 'wo' && wo[1] === 'true' && s.tabs.read === '*greek,tr:JA1955' || wo[0] === 'wo' && s.tabs.read.includes('*greek'), { s, wo });
    await shot(page, 'wo');
    await page.click('[data-act="bt-view"][data-k="wo"]'); await settle(page);
    check('T4：もう一度押すと原語の本文', await page.evaluate(() => window.__compare.config.read === 'greek'));
    await page.click('[data-act="role-open"]'); await settle(page);
    check('T4：語の役割で読む', !!(await page.$('.cmp-pane[data-layer="role"]')) && !(await page.$('.cmp-bt.on')));
    await page.click('.cmp-pane[data-col="read"] .cmp-layer-back'); await settle(page);
    check('T4：タブを押すと本文に戻る', !(await page.$('.cmp-pane[data-layer="role"]')) && !!(await page.$('.cmp-bt.on [data-k="greek"]')));

    /* 比較は別 */
    await page.click('[data-itab="cmp"]'); await settle(page);
    check('T5：比較のタブは「比較 ▾」で、押すと比較のシート', !!(await page.$('.cmp-itab[data-itab="cmp"][aria-haspopup]')) && await page.$$eval('.cmp-tmenu', (a) => a.some((m) => m.getClientRects().length)));
    const before = (await st(page)).tabs.read;
    await page.locator('.cmp-tmenu input[name="cmp-mat"][value="tr:BUN"]').click(); await settle(page);
    s = await st(page);
    check('T5：比較の材料を変えても本文タブは同じ', s.tabs.read === before && s.mats.includes('tr:BUN'), s);
    await page.keyboard.press('Escape');

    /* 本文でない列からは主となる本文の列へ。列ごとの一覧 */
    await layout(page, ['read', 'read~2', 'dict']);
    await pick(page, 'dict', 'tr:WEB');
    s = await st(page);
    check('T6：辞書の列から選ぶと主となる本文の列へ', s.tabs.read.endsWith('*tr:WEB') && !s.tabs['read~2'].includes('WEB') && s.cols.length === 3, s);
    await pick(page, 'read~2', 'tr:BUN');
    s = await st(page);
    check('T6：2つ目の本文の列の一覧は別', s.tabs['read~2'].endsWith('*tr:BUN') && s.tabs.read.endsWith('*tr:WEB'), s);
    await shot(page, 'two-read');
    await page.click('.cmp-pane[data-col="read~2"] [data-act="col-x"]'); await settle(page);
    s = await st(page);
    check('T6：本文の列は列を閉じる×で閉じる', s.cols.join() === 'read:read,dict:dict', s);
    await layout(page, ['dict', 'xref']);
    await pick(page, 'xref', 'tr:BUN');
    s = await st(page);
    check('T6：本文の列が無ければ開いて足す', s.cols.some((c) => c.startsWith('read:')) && s.tabs.read.includes('*tr:BUN'), s);

    await layout(page, ['cmp', 'xref', 'dict', 'look']);
    await pick(page, 'xref', 'tr:JA1955');
    s = await st(page);
    check('T6：4列で本文の列が無くても開いて足す', s.cols.length === 5 && s.tabs.read.includes('*tr:JA1955'), s);

    /* 手元の訳を持ち込む */
    await layout(page, ['read', 'insp']);
    const m0 = (await st(page)).mats;
    await page.click(addBtn('read')); await page.click('.cmp-addm [data-act="bt-import"]');
    const M = '#cmp-mpop';
    await page.waitForSelector(`${M} textarea.cmp-mine-in`);
    await page.fill(`${M} .cmp-mine-label`, '検査の訳');
    await page.fill(`${M} textarea.cmp-mine-in`, Array.from({ length: 17 }, (_, i) => `[${i + 1}] これは検査のための文です。`).join(' '));
    await page.click(`${M} [data-mine="import"]`);
    await page.waitForTimeout(400);
    if (await page.$(`${M} [data-mine="rv-save"]`)) await page.click(`${M} [data-mine="rv-save"]`);
    await page.waitForTimeout(300);
    check('T8：保存できた', await page.evaluate(() => /検査の訳/.test(localStorage.getItem('compare_texts_v2') || '')), await page.evaluate((m) => document.querySelector(m).innerText.slice(0, 200), M));
    await page.keyboard.press('Escape');
    await settle(page);
    s = await st(page);
    check('T8：持ち込んだ訳は本文タブになって切り替わる・比較の材料は増えない', s.tabs.read.includes('*mine:検査の訳') && s.mats === m0, s);
    await ctx.close();
  }

  {
    const { ctx, page } = await open(1440, '/prep/GEN/1/1-5');
    await page.click(addBtn('read'));
    const keys = await page.$$eval('.cmp-addm [data-act="bt-pick"]', (a) => a.map((b) => b.dataset.v));
    const to = keys.find((k) => k.startsWith('tr:')) === (await st(page)).tabs.read.slice(1) ? 'lxx' : keys.find((k) => k !== (keys[0]));
    await page.keyboard.press('Escape');
    const first = (await st(page)).tabs.read.slice(1);
    const next = keys.find((k) => k !== first && k !== 'mine');
    await pick(page, 'read', next);
    let s = await st(page);
    check('T9：旧約も本文タブが増えて切り替わる', s.tabs.read === `${first},*${next}`, { s, keys, to });
    await page.reload(); await settle(page);
    s = await st(page);
    check('T9：旧約も再読み込み後に残る', s.tabs.read === `${first},*${next}`, s);
    await tab(page, 'read', first);
    s = await st(page);
    check('T9：旧約のタブ切り替え', s.tabs.read === `*${first},${next}`, s);
    await ctx.close();
  }

  {
    const { ctx, page } = await open(390, NT, { mobile: true });
    check('T10：スマホ幅には「翻訳を追加」も＋も本文タブも無い', !(await page.$('.cmp-bt-add, .cmp-col-add, .cmp-bt')));
    await ctx.close();
  }

  check('ページのエラーなし', !errors.length, errors);
  await browser.close();
  srv.close();
  const ng = results.filter((r) => !r).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
