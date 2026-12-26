#!/usr/bin/env node
/**
 * verify-prep-place-chips.cjs — FishGate 箇所チップ（キュー #727・#728）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   C1. スマホ（390×844）：最初に開いた箇所は、押さなくてもチップになる（#869）。
 *       列は画面の上端、今の箇所のチップは濃い（aria-current）、右端にアバター、本文は列の下から始まる
 *   C2. 別の箇所へ移っても自動では増えない（履歴にしない）。現在地のチップは無くなる。
 *       「…」のメニューの「この箇所を残す」で足すと、そのチップが現在地になり、項目は「残した箇所から外す」に替わる
 *   C3. チップを押すとその箇所へ移る（URL・下部のピルの箇所名・記録の対象が追随）。現在地のチップが替わる
 *   C4. ×で外す。全部外すと列は出ない（本文は画面の上端から）。読み込み直しても自動では足さない。端末に残る
 *   C5. 章またぎ・旧約の箇所もチップにでき、押すとその箇所が開く
 *   C6. アバターを押すと「…」のメニューのアカウントが開いた形で出る
 *   C7. 横に溢れる数のチップは横スクロール（スクロールバーなし・列の高さは変わらない）。今の箇所のチップが見える位置にある
 *   C8. PC（1280×900）：列は出ない・端末にも足さない（従来どおりの上部バー）
 *   あわせて：ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-place-chips.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openCollected } = require('./lib/prep-mobile-nav.cjs');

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
const KEY = 'prep_place_chips_v1';
const chipState = (page) => page.evaluate((key) => {
  const el = document.getElementById('cmp-chips');
  const r = (x) => { const b = x.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom) }; };
  const vis = !!el && !el.hidden && getComputedStyle(el).display !== 'none';
  const chips = vis ? [...el.querySelectorAll('.cmp-chip')].map((c) => ({ label: c.querySelector('.cmp-chip-b').textContent, path: c.querySelector('.cmp-chip-b').dataset.path, cur: c.classList.contains('is-cur') && c.querySelector('.cmp-chip-b').getAttribute('aria-current') === 'location' })) : [];
  const av = vis ? el.querySelector('.cmp-chips-av') : null;
  const list = vis ? el.querySelector('.cmp-chips-l') : null;
  const main = document.getElementById('cmp-main');
  let stored = null; try { stored = JSON.parse(localStorage.getItem(key)); } catch (_) { stored = 'bad'; }
  return {
    vis, chips, stored,
    row: vis ? r(el) : null, av: av ? r(av) : null, list: list ? r(list) : null,
    listScroll: list ? { sw: list.scrollWidth, cw: list.clientWidth, sl: list.scrollLeft, bar: list.offsetHeight - list.clientHeight } : null,
    mainTop: Math.round(main.getBoundingClientRect().top),
    ref: (() => { const s = window.__compare.state.ref; return `${s.book} ${s.ch}:${s.from}-${s.to}`; })(),
    path: location.pathname,
    pill: (document.querySelector('#cmp-pn .cmp-place-t') || {}).textContent || '',
    menuKeep: !!document.querySelector('#cmp-settings [data-act="m-keep"]'),   /* #801：「…」には残す項目を置かない */
    addBtn: (document.querySelector('#cmp-chips .cmp-chip-keep') || {}).textContent || '',
  };
}, KEY);
async function waitRef(page, want) {
  await page.waitForFunction((w) => { const s = window.__compare.state.ref; return `${s.book} ${s.ch}:${s.from}` === w && !document.querySelector('.cmp-loading'); }, want, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(600);
}
async function openMenu(page) { await page.click('.cmp-more-b'); await page.waitForTimeout(300); }

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    /* ───── C1〜C4：現在地チップ・＋で残す・切り替え・×で外す（#728） ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/rom/3-21-26');
      let s = await chipState(page);
      check('C1 最初に開いた箇所は残した箇所に入り、今のチップになる。「＋ この箇所を残す」は出ない（#869）', s.vis && s.chips.length === 1 && s.chips[0].cur && s.addBtn === '' && JSON.stringify(s.stored) === '["/prep/rom/3-21-26"]' && /ローマ/.test(s.pill), JSON.stringify({ chips: s.chips, add: s.addBtn, stored: s.stored, pill: s.pill }));
      await page.click('#cmp-chips .cmp-chip-x'); await page.waitForTimeout(300);
      s = await chipState(page);
      check('C1 ×で外すと「＋ この箇所を残す」が左端に出る', s.chips.length === 0 && s.addBtn === '＋ この箇所を残す' && JSON.stringify(s.stored) === '[]', JSON.stringify({ chips: s.chips, stored: s.stored }));
      check('C1 見出し「箇所」がボタンの左にある・ボタンは押せる高さ（40px 以上）', await page.evaluate(() => {
        const h = document.querySelector('#cmp-chips .cmp-chips-h'); const c = document.querySelector('.cmp-chip-keep');
        return !!h && h.textContent === '箇所' && h.getBoundingClientRect().right <= c.getBoundingClientRect().left && c.getBoundingClientRect().height >= 40;
      }));
      check('C1 列は画面の上端、アバターは同じ行の右端', s.row && s.row.t === 0 && s.av && s.av.r > s.list.r && Math.abs((s.av.t + s.av.b) / 2 - (s.list.t + s.list.b) / 2) <= 2 && s.av.r >= 390 - 16, JSON.stringify({ row: s.row, av: s.av, list: s.list }));
      /* #775：「本文／調べる」の行はなくした（切り替えの帯へ）。本文の面は列のすぐ下から */
      check('C1 本文の面は列のすぐ下から始まる（列の高さは 52px 以下）', s.mainTop === s.row.b && s.row.b - s.row.t <= 52, JSON.stringify({ mainTop: s.mainTop, row: s.row }));
      check('C1 アバターの押せる広さ（40×40px 以上）', await page.evaluate(() => { const a = document.querySelector('.cmp-chips-av').getBoundingClientRect(); return a.width >= 40 && a.height >= 40; }));
      await shot(page, 'sp-first');

      /* C2：現在地は範囲変更に追随する。残すのは＋だけ */
      await page.click('#cmp-pn [data-act="place"]');
      await page.waitForTimeout(300);
      await page.click('#cmp-pk-steps [data-v="book"]');
      await page.click('#cmp-pk-book .cmp-pk-i[data-v="JHN"]');
      await page.waitForTimeout(500);
      await page.click('#cmp-place [data-act="pk-go"]');
      await waitRef(page, 'JHN 1:1');
      s = await chipState(page);
      check('C2 範囲を変えても今の箇所のチップは出ず、「＋ この箇所を残す」のまま（自動では保存しない）', s.chips.length === 0 && s.addBtn === '＋ この箇所を残す' && JSON.stringify(s.stored) === '[]' && /ヨハネ/.test(s.pill), JSON.stringify({ chips: s.chips, add: s.addBtn, pill: s.pill }));
      await page.click('.cmp-chip-keep');
      await page.waitForTimeout(500);
      s = await chipState(page);
      check('C2 ボタンで残すと保存され、残した箇所のチップ（現在地・×つき）として並び、ボタンは消える', s.chips.length === 1 && s.chips[0].cur && JSON.stringify(s.stored) === '["/prep/jhn/1"]' && s.addBtn === '' && await page.evaluate(() => !!document.querySelector('.cmp-chip.is-cur .cmp-chip-x[data-act="chip-x"]')), JSON.stringify({ chips: s.chips, stored: s.stored, add: s.addBtn }));
      await openMenu(page);
      s = await chipState(page);
      check('C2 「…」のメニューに「この箇所を残す」「残した箇所から外す」の項目は無い', s.menuKeep === false);
      await page.click('#cmp-settings .cmp-sheet-h [data-act="settings-close"]');
      await page.waitForTimeout(300);
      /* 残した後に範囲を変える：残したチップと現在地チップが2つ並ぶ。現在地が左、残したチップは変わらない */
      await page.click('#cmp-pn [data-act="place"]');
      await page.waitForTimeout(300);
      await page.click('#cmp-pk-steps [data-v="book"]');
      await page.click('#cmp-pk-book .cmp-pk-i[data-v="ROM"]');
      await page.waitForTimeout(500);
      await page.click('#cmp-place [data-act="pk-go"]');
      await waitRef(page, 'ROM 1:1');
      s = await chipState(page);
      check('C2 残した後に範囲を変えると、残したチップ（現在地ではない）だけが並び、左端に新しい箇所の「＋ この箇所を残す」が出る', s.chips.length === 1 && !s.chips[0].cur && s.chips[0].path === '/prep/jhn/1' && s.addBtn === '＋ この箇所を残す' && JSON.stringify(s.stored) === '["/prep/jhn/1"]', JSON.stringify({ chips: s.chips, add: s.addBtn }));
      await shot(page, 'sp-kept');

      /* C3：残したチップで切り替え（現在地チップが替わる） */
      await page.click('.cmp-chip-b[data-path="/prep/jhn/1"]');
      await waitRef(page, 'JHN 1:1');
      s = await chipState(page);
      check('C3 残したチップを押すとその箇所へ移る（URL・ピル）。現在地＝残した箇所なので、チップは現在地として1つ・ボタンは無い', s.ref === 'JHN 1:1-51' && s.path === '/prep/jhn/1' && s.chips.length === 1 && s.chips[0].cur && s.addBtn === '', JSON.stringify({ ref: s.ref, path: s.path, chips: s.chips }));
      /* 記録の面でも同じ行が出て、チップで移れる */
      await openCollected(page).catch(() => {});
      await page.waitForTimeout(800);
      const coll = await page.evaluate(() => ({ unit: (document.querySelector('.cmp-pane') || {}).dataset ? document.querySelector('.cmp-pane').dataset.unit : '', chips: !document.getElementById('cmp-chips').hidden }));
      if (coll.unit === 'collected') {
        check('C3 記録の面でも同じ行（見出し「箇所」＋残した箇所のチップ）が出る', coll.chips && await page.evaluate(() => !!document.querySelector('#cmp-chips .cmp-chips-h') && !!document.querySelector('.cmp-chip.is-cur')));
        await shot(page, 'sp-collected');
      } else check('C3 記録の面でも同じ行が出る', false, '記録の面を開けなかった：' + coll.unit);

      /* C4：×で外す。現在地チップは残る（＋に戻る） */
      await page.click('.cmp-chip-x[data-path="/prep/jhn/1"]');
      await page.waitForTimeout(400);
      s = await chipState(page);
      check('C4 現在地の×で外す：端末から消え、チップは無くなり、「＋ この箇所を残す」に戻る', s.chips.length === 0 && JSON.stringify(s.stored) === '[]' && s.ref === 'JHN 1:1-51' && s.addBtn === '＋ この箇所を残す', JSON.stringify({ chips: s.chips, stored: s.stored, add: s.addBtn }));
      check('C4 残した箇所が無くてもボタンがあるので列は出る', s.vis && s.row.b - s.row.t <= 52 && s.mainTop === s.row.b);
      await page.click('.cmp-chip-keep');
      await page.waitForTimeout(400);
      s = await chipState(page);
      check('C4 もう一度「＋ この箇所を残す」で残せる（チップは「×」に）', JSON.stringify(s.stored) === '["/prep/jhn/1"]' && s.chips.length === 1 && s.addBtn === '', JSON.stringify(s.stored));
      await page.reload();
      await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
      await page.waitForTimeout(600);
      s = await chipState(page);
      check('C4 読み込み直した後も残した箇所が残る', s.chips.length === 1 && s.chips[0].path === '/prep/jhn/1' && JSON.stringify(s.stored) === '["/prep/jhn/1"]', JSON.stringify(s.stored));
      await page.click('.cmp-chip-x[data-path="/prep/jhn/1"]');
      await page.waitForTimeout(400);
      s = await chipState(page);
      check('C4 読み込み直した後でも×で外せる', JSON.stringify(s.stored) === '[]' && s.chips.length === 0, JSON.stringify(s.stored));
      await shot(page, 'sp-none');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── C5〜C7：章またぎ・旧約・アバター・横スクロール ───── */
    {
      const many = ['/prep/luk/1-1-2-3', '/prep/deu/6-4-9', '/prep/rom/8-1-4', '/prep/jhn/1', '/prep/1co/13-4-7', '/prep/mat/5-1-12', '/prep/php/2-5-11', '/prep/heb/11-1-6'];
      const { ctx, page } = await open(browser, base + '/prep/heb/11-1-6', { store: { [KEY]: many } });
      let s = await chipState(page);
      check('C5 端末の一覧から並ぶ（章またぎ・旧約の名前）', s.chips.map((c) => c.label).slice(0, 3).join('|') === 'ルカ 1:1–2:3|申命 6:4–9|ローマ 8:1–4' && s.chips.length === many.length, s.chips.map((c) => c.label).join('|'));
      check('C7 横に溢れる分は横スクロール（スクロールバーなし・列の高さは変わらない）', s.listScroll.sw > s.listScroll.cw && s.listScroll.bar === 0 && s.row.b - s.row.t <= 52, JSON.stringify(s.listScroll));
      check('C7 今の箇所（ヘブル）は残した箇所の中で現在地として示され、ボタンは出ない', s.chips.filter((c) => c.cur).map((c) => c.path).join() === '/prep/heb/11-1-6' && s.addBtn === '');
      await shot(page, 'sp-many');
      await page.evaluate(() => { document.querySelector('.cmp-chips-l').scrollLeft = 0; });
      await page.click('.cmp-chip-b[data-path="/prep/luk/1-1-2-3"]');
      await waitRef(page, 'LUK 1:1');
      s = await chipState(page);
      const span = await page.evaluate(() => !!window.__compare.state.span || !!document.querySelector('#cmp-span:not([hidden])'));
      check('C5 章またぎのチップ：その範囲が開く（URL は章またぎの形、チップが現在地）', s.path === '/prep/luk/1-1-2-3' && span && s.chips.filter((c) => c.cur).map((c) => c.path).join() === '/prep/luk/1-1-2-3', JSON.stringify({ path: s.path, span }));
      await page.click('.cmp-chip-b[data-path="/prep/deu/6-4-9"]');
      await waitRef(page, 'DEU 6:4');
      s = await chipState(page);
      check('C5 旧約のチップ：申命記 6:4–9 が開く', s.path === '/prep/deu/6-4-9' && s.ref === 'DEU 6:4-9' && s.chips.filter((c) => c.cur).map((c) => c.path).join() === '/prep/deu/6-4-9' && s.chips.length === many.length, JSON.stringify({ path: s.path, ref: s.ref }));
      await shot(page, 'sp-ot');
      await page.click('.cmp-chips-av');
      await page.waitForTimeout(400);
      const acc = await page.evaluate(() => ({ open: !document.getElementById('cmp-settings').hidden, acct: !document.getElementById('cmp-macct').hidden, img: !!document.querySelector('.cmp-chips-av .fg-av') }));
      check('C6 アバターを押すと「…」のメニューのアカウントが開いた形で出る', acc.open && acc.acct && acc.img, JSON.stringify(acc));
      await shot(page, 'sp-avatar');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── C8：PC ───── */
    {
      const { ctx, page } = await open(browser, base + '/prep/rom/3-21-26', { vp: PC });
      const pc = await page.evaluate((key) => ({ disp: getComputedStyle(document.getElementById('cmp-chips')).display, stored: localStorage.getItem(key), bar: !!document.querySelector('#cmp-bar #cmp-book'), keep: !!document.querySelector('[data-act="m-keep"]') }), KEY);
      check('C8 PC：列は出ない・端末にも足さない・上部バーは従来どおり', pc.disp === 'none' && pc.stored === null && pc.bar && !pc.keep, JSON.stringify(pc));
      await shot(page, 'pc');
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
