#!/usr/bin/env node
/**
 * verify-prep-place-sheet.cjs — FishGate 箇所選択シートの統一（キュー #725）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 * 箇所シートの基本の操作（書・章・節の範囲・開く・前後・閉じる）は verify-prep-skeleton K3。ここではそれ以外の受け入れ条件：
 *   P1. スマホ（390×844）：旧約の書も同じシートで選べる（「旧約（手元の訳だけ）」の見出しの下。節の一覧も出る）。
 *       章全体を開いているときは節を選ばない形（「○章を開く」）で開く
 *   P2. スマホ：本文の文字の大きさは「…」のメニューにあり（小・中・大）、選ぶと本文に効く。材料のシートには無い
 *   P3. スマホ：材料の一覧に休眠の訳（Karl XII・RVR1909）は出ない。ただし保存済みの構成で選んでいるものは、外せるように一覧に残る
 *   P4. スマホ：材料のシートを開いている間、下部ナビ・丸ボタンはシートに重ならない（隠れる）
 *   P5. PC（1280×900）：従来どおり（箇所はバーのドロップダウン、3列のシートは無い、文字サイズはメニューの「表示」）。
 *       材料の一覧は #726 で休眠の訳を外した3訳
 *   P6. スマホ（390・360・320）：章と節は5列・正方形の格子（#808）。詩篇150章・119篇176節・オバデヤ書を選んで移れる
 *   P7. スマホ（390・320）：#890。今の箇所はタブ行の1か所だけ（見出しは「箇所」、残した箇所に出ない。保存は残る）、
 *       前／次の範囲は箇所シートに無く、本文の末尾の1か所
 *   あわせて：ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-place-sheet.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openTab } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s, store }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); localStorage.setItem('prep_hint_rednote_done_v1', '1');
      for (const [k, v] of Object.entries(store || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), store: opt.store || null });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(800);
  return { ctx, page };
}
/* 材料のシートを開く（読む＝ピルの材料ボタン。1節ずつ＝ピルの「比べるもの」） */
async function openMats(page) {
  await page.locator('.cmp-pill-h .cmp-tmenu-b:visible').first().click();
  await page.waitForTimeout(300);
}
const matValues = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-pane .cmp-tmenu:not([hidden]) input[name="cmp-mat"], .cmp-pane .cmp-tmenu:not([hidden]) input[name="cmp-read"]')].map((x) => x.value));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    /* ───── P1：旧約の書 ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/ROM/8/1-4');
      await page.click('#cmp-pn [data-act="place"]');
      await page.waitForTimeout(300);
      await page.click('#cmp-pk-steps [data-v="book"]');
      const g = await page.evaluate(() => { const c = document.getElementById('cmp-pk-book'); const h = c.querySelector('.cmp-pk-g'); const after = h ? [...c.querySelectorAll('.cmp-pk-g ~ .cmp-pk-i')].map((e) => e.dataset.v) : []; return { head: h ? h.textContent : '', first: after[0], deu: after.includes('DEU'), nt: [...c.querySelectorAll('.cmp-pk-i')].indexOf(c.querySelector('[data-v="DEU"]')) > [...c.querySelectorAll('.cmp-pk-i')].indexOf(c.querySelector('[data-v="REV"]')) }; });
      check('P1 書の列：新約の後に「旧約（手元の訳だけ）」の見出しと旧約の書', g.head === '旧約（手元の訳だけ）' && g.first === 'GEN' && g.deu && g.nt, JSON.stringify(g));
      await page.locator('#cmp-pk-book [data-v="DEU"]').scrollIntoViewIfNeeded();
      await page.click('#cmp-pk-book [data-v="DEU"]');
      await page.waitForTimeout(300);
      await page.click('#cmp-pk-ch [data-v="6"]');
      await page.waitForFunction(() => document.querySelectorAll('#cmp-pk-v .cmp-pk-i').length > 5, null, { timeout: 15000 }).catch(() => {});
      const vs = await page.evaluate(() => [...document.querySelectorAll('#cmp-pk-v .cmp-pk-i')].map((e) => e.dataset.v));
      check('P1 旧約の章を選ぶと節の一覧が出る（申命記 6章）', vs[0] === '1' && vs.length >= 20, `${vs.length} 節`);
      await page.click('#cmp-pk-v [data-v="4"]');
      await page.click('#cmp-pk-v [data-v="9"]');
      await shot(page, 'sp-place-ot');
      await page.click('#cmp-place [data-act="pk-go"]');
      await page.waitForFunction(() => window.__compare.state.ref.book === 'DEU', null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(800);
      const st = await page.evaluate(() => ({ ref: window.__compare.state.ref, path: location.pathname, open: !document.getElementById('cmp-place').hidden }));
      check('P1 旧約の範囲へ移れる（申命記 6:4–9）', st.ref.book === 'DEU' && st.ref.ch === 6 && st.ref.from === 4 && st.ref.to === 9 && st.path === '/prep/DEU/6/4-9' && !st.open, JSON.stringify(st));
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── P2〜P4：スマホの「…」と材料のシート ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/JHN/1/1-5');
      await page.click('#cmp-dockl [data-act="settings"]');
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => { const r = document.querySelector('#cmp-settings .cmp-mfs'); return { has: !!r, label: r ? r.querySelector('b').textContent : '', opts: r ? [...r.querySelectorAll('label')].map((l) => l.textContent.trim()) : [], checked: r ? (r.querySelector('input:checked') || {}).value : null, h: r ? Math.min(...[...r.querySelectorAll('label span')].map((e) => e.getBoundingClientRect().height)) : 0 }; });
      check('P2 「…」のメニューに本文の文字の大きさ（小・中・大、押せる高さ 44px 以上）', m.has && m.label === '本文の文字の大きさ' && m.opts.join() === '小,中,大' && m.checked === '1' && m.h >= 44, JSON.stringify(m));
      await shot(page, 'sp-menu-font');
      await page.click('#cmp-settings .cmp-mfs label:nth-child(3)');
      await page.waitForTimeout(300);
      const f = await page.evaluate(() => ({ cls: document.getElementById('cmp-root').classList.contains('cmp-fs-2'), saved: JSON.parse(localStorage.getItem('compare_config_v1')).font }));
      check('P2 「大」を選ぶと本文に効き、構成に保存される', f.cls && f.saved === 2, JSON.stringify(f));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await openMats(page);
      const ms = await page.evaluate(() => ({ fs: document.querySelectorAll('.cmp-pane .cmp-tmenu input[name="cmp-fs"]').length, open: !!document.querySelector('.cmp-pane .cmp-tmenu:not([hidden])') }));
      check('P2 材料のシートには文字の大きさが無い', ms.open && ms.fs === 0, JSON.stringify(ms));
      const vals = await matValues(page);
      check('P3 材料の一覧に休眠の訳（Karl XII・RVR1909）は出ない', vals.length > 0 && !vals.some((v) => /KARLXII|RVR/.test(v)) && vals.includes('tr:WEB'), vals.join());
      const nav = await page.evaluate(() => {
        const p = document.querySelector('.cmp-pane .cmp-tmenu:not([hidden])').getBoundingClientRect();
        const pts = [[60, p.bottom - 20], [200, p.bottom - 20], [340, p.bottom - 20]];
        return { nav: getComputedStyle(document.getElementById('cmp-mnav')).visibility, dock: getComputedStyle(document.getElementById('cmp-dockl')).visibility, bottom: Math.round(p.bottom), h: innerHeight, hits: pts.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('.cmp-tmenu')); }) };
      });
      check('P4 材料のシートの間は下部ナビ・丸ボタンが隠れ、シートの下端まで見える', nav.nav === 'hidden' && nav.dock === 'hidden' && nav.bottom === nav.h && nav.hits.every(Boolean), JSON.stringify(nav));
      await shot(page, 'sp-mats');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => getComputedStyle(document.getElementById('cmp-mnav')).visibility);
      check('P4 シートを閉じると下部ナビが戻る', after === 'visible', after);
      errors.push(...page.errors);
      await ctx.close();
    }
    /* P3：保存済みの構成で休眠の訳を選んでいるとき（比較）＝外せるように一覧に残る */
    {
      const { ctx, page } = await open(browser, base + '/prep/JHN/1/1-5');
      await page.evaluate(() => { const k = 'compare_config_v1'; const c = JSON.parse(localStorage.getItem(k) || 'null') || JSON.parse(JSON.stringify(window.__compare.config)); c.mats = ['greek', 'tr:JA1955', 'tr:RVR1909']; c.m = Object.assign({}, c.m, { lane: 'text' }); localStorage.setItem(k, JSON.stringify(c)); });
      await page.reload();
      await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
      await page.waitForTimeout(800);
      await openTab(page, 'cmp');   /* #775：1節ずつの比較はパネルの「比較」 */
      await page.waitForTimeout(500);
      await page.locator('#cmp-pn .cmp-mat-b').click();
      await page.waitForTimeout(300);
      const vals = await matValues(page);
      check('P3 選んでいる休眠の訳（RVR1909）は一覧に残り（外せる）、選んでいない Karl XII は出ない', vals.includes('tr:RVR1909') && !vals.includes('tr:KARLXII1873'), vals.join());
      await page.click('.cmp-pane .cmp-tmenu:not([hidden]) [data-act="mats-all-tr"]');
      await page.waitForTimeout(400);
      const mats = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).mats);
      check('P3 「全ての訳文を選ぶ」は休眠の Karl XII を足さない', !mats.includes('tr:KARLXII1873') && mats.includes('tr:BUN') && mats.includes('tr:WEB'), mats.join());
      errors.push(...page.errors);
      await ctx.close();
    }

    /* P1：章全体を開いているときは、節を選ばない形で開く（51節すべてを選んだ形にしない） */
    {
      const { ctx, page } = await open(browser, base + '/prep/JHN/1');
      await page.click('#cmp-pn [data-act="place"]');
      await page.waitForTimeout(300);
      const w = await page.evaluate(() => ({ go: document.querySelector('#cmp-place [data-act="pk-go"]').textContent, on: document.querySelectorAll('#cmp-pk-v .cmp-pk-i.on').length, n: document.querySelectorAll('#cmp-pk-v .cmp-pk-i').length }));
      check('P1 章全体を開いているときは「ヨハネ 1章を開く」（節は選ばない形。節の一覧は出る）', w.go === 'ヨハネ 1章を開く' && w.on === 0 && w.n === 51, JSON.stringify(w));
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── P6：#808 章と節は5列・正方形の格子（390・360・320px） ───── */
    {
      const measure = (page, id) => page.evaluate((id) => {
        const c = document.getElementById(id);
        const els = [...c.querySelectorAll('.cmp-pk-i')];
        const rs = els.map((e) => e.getBoundingClientRect());
        return { n: els.length, cols: new Set(rs.map((r) => Math.round(r.left))).size, w: Math.round(rs[0].width * 10) / 10,
          square: rs.every((r) => Math.abs(r.width - r.height) < 1), cut: els.filter((e) => e.scrollWidth > e.clientWidth).length,
          over: c.scrollWidth - c.clientWidth, on: els.filter((e) => e.classList.contains('on')).map((e) => e.dataset.v).join() };
      }, id);
      const last = async (page, id, v) => {   /* 面をスクロールして最後の数字を押せる位置に出す */
        const b = page.locator(`#${id} [data-v="${v}"]`);
        await b.scrollIntoViewIfNeeded();
        await b.click();
      };
      for (const width of [390, 360, 320]) {
        const { ctx, page } = await open(browser, base + '/prep/JHN/1', { vp: { width, height: 700 } });
        const openSheet = async () => { await page.click('#cmp-pn [data-act="place"]'); await page.waitForTimeout(300); };
        const pick = async (book, ch, v) => {
          await openSheet();
          await page.click('#cmp-pk-steps [data-v="book"]');
          await last(page, 'cmp-pk-book', book);
          await page.waitForFunction(() => !!document.querySelector('#cmp-pk-v .cmp-pk-i'), null, { timeout: 15000 });
          await last(page, 'cmp-pk-ch', ch);
          await page.waitForFunction((v) => !!document.querySelector(`#cmp-pk-v [data-v="${v}"]`), v, { timeout: 15000 });
        };
        const go = async (book) => {
          await page.click('#cmp-place [data-act="pk-go"]');
          await page.waitForFunction((b) => window.__compare.state.ref.book === b, book, { timeout: 20000 }).catch(() => {});
          await page.waitForTimeout(800);
          return page.evaluate(() => window.__compare.state.ref);
        };
        await pick('PSA', 150, 6);
        await page.click('#cmp-pk-steps [data-v="ch"]');
        const ch = await measure(page, 'cmp-pk-ch');
        check(`P6 ${width}px：詩篇の章は150マス・5列・正方形で数字が切れない`, ch.n === 150 && ch.cols === 5 && ch.square && !ch.cut && ch.over <= 0 && ch.on === '150', JSON.stringify(ch));
        await shot(page, `sp-grid-ch-${width}`);
        await page.click('#cmp-pk-steps [data-v="v"]');
        await last(page, 'cmp-pk-v', 6);
        let ref = await go('PSA');
        check(`P6 ${width}px：詩篇150章6節へ移る`, ref.book === 'PSA' && ref.ch === 150 && ref.from === 6 && ref.to === 6, JSON.stringify(ref));
        await openSheet();
        const cur = await measure(page, 'cmp-pk-ch');
        const seen = await page.evaluate(() => { const c = document.getElementById('cmp-pk-ch').getBoundingClientRect(); const r = document.querySelector('#cmp-pk-ch .on').getBoundingClientRect(); return r.top >= c.top - 1 && r.bottom <= c.bottom + 1; });
        check(`P6 ${width}px：開き直すと今の章（150）に色が付き、見える位置にある`, cur.on === '150' && seen, JSON.stringify(cur));
        await page.click('#cmp-place .cmp-sheet-h [data-act="place-close"]');
        await pick('PSA', 119, 176);
        const vs = await measure(page, 'cmp-pk-v');
        check(`P6 ${width}px：詩篇119篇の節は176マス・章と同じ大きさ`, vs.n === 176 && vs.cols === 5 && vs.square && !vs.cut && vs.w === ch.w, JSON.stringify(vs));
        await shot(page, `sp-grid-v-${width}`);
        await last(page, 'cmp-pk-v', 176);
        ref = await go('PSA');
        check(`P6 ${width}px：詩篇119篇176節へ移る`, ref.book === 'PSA' && ref.ch === 119 && ref.from === 176 && ref.to === 176, JSON.stringify(ref));
        await openSheet();
        await page.click('#cmp-pk-steps [data-v="book"]');
        await last(page, 'cmp-pk-book', 'OBA');
        await page.waitForFunction(() => !!document.querySelector('#cmp-pk-v .cmp-pk-i'), null, { timeout: 15000 });
        const one = await measure(page, 'cmp-pk-ch');
        check(`P6 ${width}px：1章の書（オバデヤ書）もマスの大きさは同じ`, one.n === 1 && one.square && one.w === ch.w, JSON.stringify(one));
        await last(page, 'cmp-pk-ch', 1);
        await page.waitForFunction(() => !!document.querySelector('#cmp-pk-v [data-v="3"]'), null, { timeout: 15000 });
        await last(page, 'cmp-pk-v', 3);
        ref = await go('OBA');
        check(`P6 ${width}px：オバデヤ書 1:3 へ移る`, ref.book === 'OBA' && ref.ch === 1 && ref.from === 3 && ref.to === 3, JSON.stringify(ref));
        errors.push(...page.errors);
        await ctx.close();
      }
    }

    /* ───── P5：PC も同じ箇所シート（#941） ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/ROM/3/21-26', { vp: PC });
      const pc = await page.evaluate(() => ({
        old: ['cmp-book', 'cmp-ch', 'cmp-vf', 'cmp-vt'].filter((id) => document.getElementById(id)).length,
        label: (document.querySelector('#cmp-bar .cmp-barplace') || {}).textContent, hidden: document.getElementById('cmp-place').hidden,
        chips: !!document.querySelector('#cmp-place #cmp-chips'), dock: getComputedStyle(document.getElementById('cmp-dockl')).display,
        side: (() => { const r = document.querySelector('.cmp-side').getBoundingClientRect(), b = document.getElementById('cmp-bar').getBoundingClientRect(); return { top: r.top, h: r.height, vh: innerHeight, barLeft: b.left, w: r.width }; })(),
        brand: document.querySelector('.cmp-side-h').firstElementChild.textContent,
      }));
      check('P5 PC：箇所はヘッダーの箇所名1つ（旧プルダウンなし。「残した箇所」はスマホだけ）', pc.old === 0 && pc.label === 'ローマ人への手紙 3:21–26' && pc.hidden && !pc.chips && pc.dock === 'none', JSON.stringify(pc));
      check('P5 PC：左の面は全高、FishGate は面の一番上、ヘッダーは面の右側だけ（#941）', pc.side.top === 0 && pc.side.h === pc.side.vh && pc.side.barLeft === pc.side.w && pc.brand === 'FishGate', JSON.stringify(pc));
      await pickPlace(page, { ch: 5 });
      await page.waitForFunction(() => window.__compare.state.ref.ch === 5, null, { timeout: 15000 }).catch(() => {});
      check('P5 PC：シートで章を移れる', await page.evaluate(() => window.__compare.state.ref.ch === 5 && location.pathname === '/prep/ROM/5' && document.getElementById('cmp-place').hidden));
      await page.click('#cmp-bar .cmp-barplace');
      await page.keyboard.press('Escape');
      check('P5 PC：Esc で閉じ、焦点は箇所名に戻る', await page.evaluate(() => document.getElementById('cmp-place').hidden && document.activeElement.classList.contains('cmp-barplace')));
      const trs = await page.evaluate(() => { const m = document.querySelector('.cmp-pane .cmp-tmenu'); return m ? [...m.querySelectorAll('input[name="cmp-mat"]')].map((x) => x.value).filter((v) => v.startsWith('tr:')) : []; });
      /* #726：PC の材料の一覧からも休眠の訳（Karl XII・RVR1909）を外した（スマホと同じ扱い） */
      check('P5 PC：材料の一覧は休眠の訳を除く3訳（#726）', trs.join() === 'tr:JA1955,tr:BUN,tr:WEB', trs.join());
      await page.click('[data-act="view"]');
      await page.waitForTimeout(300);
      const fsN = await page.evaluate(() => ({ menu: document.querySelectorAll('#cmp-view input[name="cmp-fs"]').length, mfs: document.querySelectorAll('.cmp-mfs').length }));
      check('P5 PC：文字の大きさは本文の「表示」（#771）', fsN.menu === 3 && fsN.mfs === 0, JSON.stringify(fsN));
      await shot(page, 'pc-bar');
      errors.push(...page.errors);
      await ctx.close();
    }
    /* ───── P7：#890 箇所の表示の重なりと、前後の範囲の置き場所 ───── */
    for (const vp of [SP, { width: 320, height: 568 }]) {
      const w = vp.width;
      const { ctx, page } = await open(browser, base + '/prep/MAT/25', { vp, store: { prep_place_chips_v1: ['/prep/MAT/25', '/prep/JHN/1'] } });
      await page.click('#cmp-pn [data-act="place"]');
      await page.waitForTimeout(300);
      const d = await page.evaluate(() => {
        const s = document.querySelector('#cmp-place');
        const vis = [...s.querySelectorAll('*')].filter((e) => e.getClientRects().length && !e.closest('.cmp-pk-col, .cmp-pk-go'));
        const txt = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
        const all = vis.map(txt).filter(Boolean);
        return { head: document.querySelector('#cmp-place .cmp-sheet-h').textContent.trim(),
          tabs: [...s.querySelectorAll('.cmp-pk-step')].map((e) => e.textContent).join('／'),
          names: [...s.querySelectorAll('.cmp-pk-step')].map((e) => e.getAttribute('aria-label')).join('|'),
          chips: [...s.querySelectorAll('.cmp-chip-b')].map((e) => e.dataset.path).join(),
          dup: { book: all.filter((t) => t.includes('マタイ')).length, ch: all.filter((t) => /25/.test(t)).length },
          nav: s.querySelectorAll('[data-act="prev"], [data-act="next"], .cmp-sheet-nav').length,
          stored: localStorage.getItem('prep_place_chips_v1') };
      });
      check(`P7 ${w}px：見出しは「箇所」だけ、タブは「マタイ／25章／全体」で、今の箇所はタブ行の1か所だけ`, d.head === '箇所' && d.tabs === 'マタイ／25章／全体' && d.dup.book === 1 && d.dup.ch === 1, JSON.stringify(d));
      check(`P7 ${w}px：タブの読み上げ名は意味が分かる`, d.names === '書の選択：マタイ|章の選択：25章|節の選択：全体', d.names);
      check(`P7 ${w}px：今の箇所は残した箇所に出ない。保存データには残る`, d.chips === '/prep/JHN/1' && d.stored === '["/prep/MAT/25","/prep/JHN/1"]', JSON.stringify(d));
      check(`P7 ${w}px：箇所シートに前／次の範囲は無い`, d.nav === 0, String(d.nav));
      await shot(page, `sp-890-sheet-${w}`);
      await page.keyboard.press('Escape');
      const r = await page.evaluate(() => {
        const n = [...document.querySelectorAll('.cmp-range')];
        const inBody = n.length === 1 && n[0].parentElement.matches('#cmp-main > .cmp-pane > .cmp-body') && n[0] === n[0].parentElement.lastElementChild;
        if (n[0]) n[0].parentElement.scrollTop = 1e9;   /* 本文を末尾まで送る（下の帯の分の余白がある） */
        const hit = (b) => { const q = b.getBoundingClientRect(); const h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!h && b.contains(h) && q.left >= 0 && q.right <= innerWidth; };
        return { inBody, text: n[0] ? [...n[0].querySelectorAll('button')].map((b) => b.textContent.trim()) : [], hit: n[0] ? [...n[0].querySelectorAll('button')].map(hit) : [],
          mobileNav: [...document.querySelectorAll('[data-act="prev"], [data-act="next"]')].length };
      });
      check(`P7 ${w}px：前後の範囲の入口は本文の末尾の1か所だけ。行き先が出て、押せる（下の帯に隠れない）`, r.inBody && r.mobileNav === 2 && r.hit.every(Boolean) && /^前の範囲24章の終わり$/.test(r.text[0]) && /^次の範囲26:1–/.test(r.text[1]), JSON.stringify(r));
      await shot(page, `sp-890-range-${w}`);
      await page.click('.cmp-range [data-act="next"]');
      await page.waitForFunction(() => window.__compare.state.ref.ch === 26 && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(500);
      const after = await page.evaluate(() => ({ ch: window.__compare.state.ref.ch, top: document.querySelector('#cmp-main > .cmp-pane > .cmp-body').scrollTop, n: document.querySelectorAll('.cmp-range').length }));
      check(`P7 ${w}px：本文の末尾から次の範囲へ移り、本文は先頭から`, after.ch === 26 && after.top === 0 && after.n === 1, JSON.stringify(after));
      errors.push(...page.errors);
      await ctx.close();
    }
    /* 残した箇所が今の箇所だけ：空の枠を残さない */
    {
      const { ctx, page } = await open(browser, base + '/prep/MAT/25', { store: { prep_place_chips_v1: ['/prep/MAT/25'] } });
      await page.click('#cmp-pn [data-act="place"]');
      await page.waitForTimeout(300);
      const d = await page.evaluate(() => { const e = document.querySelector('#cmp-chips'); return { h: e.getBoundingClientRect().height, html: e.textContent, stored: localStorage.getItem('prep_place_chips_v1') }; });
      check('P7 残した箇所が今の箇所だけ：「残した箇所」の枠ごと出さない（保存は残る）', d.h === 0 && d.html === '' && d.stored === '["/prep/MAT/25"]', JSON.stringify(d));
      errors.push(...page.errors);
      await ctx.close();
    }
    check('ページのエラーなし', errors.length === 0, errors.join(' / '));
  } finally {
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
