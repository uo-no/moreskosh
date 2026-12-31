#!/usr/bin/env node
/**
 * verify-prep-mats-entry.cjs — FishGate の PC の列の帯の「翻訳を追加」（キュー #966）のブラウザ検証
 *
 *   T1. 本文・比較・関連・辞書・用例のどの列の帯にも「翻訳を追加」（本に＋のアイコン）。帯の右端は＋（aria-label「新しい列」）。複数タブ列は ×、＋ の順
 *   T2. 「翻訳を追加」で「比較する翻訳」のシート。外を押す・Esc・もう一度押すで閉じる。比較タブは切り替えだけ
 *   T3. 比較が出ていないときに翻訳を選ぶと、比較が出る（タブの列は比較のタブへ／タブの列が無ければ比較で開く）。シートは開いたまま
 *   T4. 帯が狭くても「翻訳を追加」と＋・×・タブが重ならない。スマホ幅には出ない
 *
 * 実行：node tests/browser/verify-prep-mats-entry.cjs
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
    const shown = [...h.querySelectorAll('.cmp-ctab, .cmp-role-open, .cmp-mats-add, .cmp-col-x, .cmp-col-add')].filter((e) => e.getClientRects().length);
    const over = [];
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
      const a = box(shown[i]), b = box(shown[j]);
      if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1) over.push(`${shown[i].className}|${shown[j].className}`);
    }
    const add = h.querySelector('.cmp-col-add'), mats = h.querySelector('.cmp-mats-add'), x = h.querySelector('.cmp-col-x');
    const a = box(add), m = box(mats);
    return { col: p.dataset.col, w: Math.round(hr.width), text: mats.getAttribute('aria-label'), icon: !!mats.querySelector('svg') && !mats.textContent.trim(), label: add.getAttribute('aria-label'), right: hr.right - a.r, order: m.r <= a.l + 1 && (!x || (box(x).r <= a.l + 1 && m.r <= box(x).l + 1)), x: !!x, over, clip: h.scrollWidth - h.clientWidth };
  }));
  const good = (s) => s.text === '翻訳を追加' && s.icon && s.label === '新しい列' && s.right >= -1 && s.right <= 12 && s.order && !s.over.length && s.clip <= 1;
  const sheets = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-tmenu')].filter((m) => m.getClientRects().length).map((m) => ({ col: m.closest('.cmp-pane').dataset.col, n: m.querySelectorAll('input[type="checkbox"]').length, imp: !!m.querySelector('[data-act="mats-import"]'), left: m.getBoundingClientRect().left, right: m.getBoundingClientRect().right })));
  const btn = (col) => `.cmp-pane[data-col="${col}"] [data-act="mats-open"]`;
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  for (const w of [1440, 1280, 1024, 800]) {
    const { ctx, page } = await open(w, NT);
    let s = await heads(page);
    check(`T1・T4 ${w}px：本文＋タブの列`, s.length === 2 && s.every(good) && s[1].x, s);
    await layout(page, ['read', 'cmp', 'xref', 'dict']);
    s = await heads(page);
    check(`T1・T4 ${w}px：本文・比較・関連・辞書`, s.length === 4 && s.every(good), s);
    await layout(page, ['read', 'insp', 'look', 'dict']);
    s = await heads(page);
    check(`T1・T4 ${w}px：本文・タブ3つ・用例・辞書`, s.length === 4 && s.every(good) && s[1].x, s);
    await shot(page, `head-${w}`);
    for (const col of ['read', 'dict']) {
      await page.locator(btn(col)).scrollIntoViewIfNeeded();
      await page.click(btn(col));
      const m = await sheets(page);
      check(`T2 ${w}px：${col} の列からシート（画面内）`, m.length === 1 && m[0].col === col && m[0].n > 3 && m[0].imp && m[0].left >= 0 && m[0].right <= w + 1, m);
      await page.keyboard.press('Escape');
    }
    await ctx.close();
  }

  {
    const { ctx, page } = await open(1440, NT);
    await page.click('[data-itab="cmp"]'); await settle(page);
    check('T2：出している比較タブをもう一度押してもシートは開かない', (await sheets(page)).length === 0 && !(await page.$('.cmp-itab[data-itab="cmp"][aria-haspopup]')));
    await page.click('[data-itab="xref"]'); await settle(page);
    await page.click('[data-itab="cmp"]'); await settle(page);
    check('T2：比較タブは切り替えだけ', (await sheets(page)).length === 0 && !!(await page.$('.cmp-pane[data-col="insp"][data-unit="text"]')));
    await page.click(btn('insp'));
    check('T2：翻訳を追加で開き、aria-expanded', (await sheets(page)).length === 1 && (await page.getAttribute(btn('insp'), 'aria-expanded')) === 'true');
    await shot(page, 'sheet-insp');
    await page.click(btn('insp'));
    check('T2：もう一度押すと閉じる', (await sheets(page)).length === 0 && (await page.getAttribute(btn('insp'), 'aria-expanded')) === 'false');
    await page.click(btn('read')); await page.click('.cmp-pane[data-col="read"] .cmp-body', { position: { x: 5, y: 400 } });
    check('T2：外を押すと閉じる', (await sheets(page)).length === 0);
    await page.click(btn('read')); await page.keyboard.press('Escape');
    check('T2：Esc で閉じ、ボタンに戻る', (await sheets(page)).length === 0 && await page.evaluate(() => document.activeElement.dataset.act === 'mats-open'));
    await page.click(btn('read'));
    await page.click('.cmp-tmenu [data-act="mats-import"]');
    check('T2：手元の訳を持ち込む', await page.evaluate(() => !!document.querySelector('[data-mine], .cmp-mpop-on, html.cmp-mpop-on')) && (await sheets(page)).length === 0);
    await page.keyboard.press('Escape');
    await ctx.close();
  }

  const reveal = async (name, cols, col, act, want) => {
    const { ctx, page } = await open(1440, NT);
    if (cols) await layout(page, cols);
    else { await page.click('[data-itab="xref"]'); await settle(page); }
    await page.click(btn(col));
    await act(page);
    await settle(page);
    const s = await page.evaluate(() => ({ cols: [...document.querySelectorAll('.cmp-main > .cmp-pane')].map((p) => `${p.dataset.col}:${p.dataset.unit}`), cmp: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse')].length, web: (window.__compare.config.mats || []).join() }));
    const m = await sheets(page);
    check(name, s.cols.join() === want && s.cmp === 17 && m.length === 1 && m[0].col === col, { s, m });
    await shot(page, `reveal-${col}-${(cols || ['tab']).join('-')}`);
    await ctx.close();
  };
  const pick = (page) => page.locator('.cmp-tmenu input[name="cmp-mat"][value="tr:BUN"]').click();
  await reveal('T3：タブの列が関連 → 比較のタブへ', null, 'read', pick, 'read:read,insp:text');
  await reveal('T3：タブの列（関連）の帯から選んでも比較のタブへ', null, 'insp', pick, 'read:read,insp:text');
  await reveal('T3：比較がどの列にも無い → タブの列を比較で開く', ['read'], 'read', pick, 'read:read,insp:text');
  await reveal('T3：訳文をすべて選ぶ', ['read', 'dict'], 'dict', (p) => p.click('.cmp-tmenu [data-act="mats-all-tr"]'), 'read:read,insp:text,dict:dict');
  await reveal('T3：4列で比較が無い → 列を足す（入れ替えない）', ['read', 'xref', 'dict', 'look'], 'xref', pick, 'read:read,insp:text,xref:xref,dict:dict,look:lookup');

  {
    const { ctx, page } = await open(390, NT, { mobile: true });
    check('T4：スマホ幅には「翻訳を追加」も＋も無い', !(await page.$('.cmp-mats-add, .cmp-col-add')));
    await ctx.close();
  }

  check('ページのエラーなし', !errors.length, errors);
  await browser.close();
  srv.close();
  const ng = results.filter((r) => !r).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
