#!/usr/bin/env node
/**
 * verify-prep-place-chips.cjs — FishGate 箇所チップ（キュー #727・#728）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   C1. スマホ（390×844）：最初に開いたとき（端末に残した箇所の記録が無い）だけ、開いた箇所が1つチップになる。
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
    pill: (document.querySelector('.cmp-pill-h .cmp-place-t') || {}).textContent || '',
    menuKeep: (document.querySelector('#cmp-settings [data-act="m-keep"] b') || {}).textContent || '',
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
      check('C1 最初に開いたとき、現在地のチップが左端に1つ出る（自動では保存しない）', s.vis && s.chips.length === 1 && s.chips[0].label === 'ローマ 3:21–26' && s.stored === null, JSON.stringify({ chips: s.chips, stored: s.stored }));
      check('C1 見出し「箇所」がチップの左にある・現在地は濃い（aria-current）・残していないので「＋」', await page.evaluate(() => {
        const h = document.querySelector('#cmp-chips .cmp-chips-h'); const c = document.querySelector('.cmp-chip.is-cur');
        return !!h && h.textContent === '箇所' && h.getBoundingClientRect().right <= c.getBoundingClientRect().left && !!c.querySelector('[data-act="chip-add"]') && getComputedStyle(c).backgroundColor !== getComputedStyle(document.getElementById('cmp-chips')).backgroundColor;
      }) && s.chips[0].cur);
      check('C1 列は画面の上端、アバターは同じ行の右端', s.row && s.row.t === 0 && s.av && s.av.r > s.list.r && Math.abs((s.av.t + s.av.b) / 2 - (s.list.t + s.list.b) / 2) <= 2 && s.av.r >= 390 - 16, JSON.stringify({ row: s.row, av: s.av, list: s.list }));
      /* #738：列の下に「本文／調べる」の切り替えの行が1行入る */
      const lk = await page.evaluate(() => { const r = document.getElementById('cmp-look').getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom) }; });
      check('C1 本文は列と「本文／調べる」の行の下から始まる（列の高さは 52px 以下、切り替えの行も 52px 以下）', lk.t === s.row.b && s.mainTop === lk.b && s.row.b - s.row.t <= 52 && lk.b - lk.t <= 52, JSON.stringify({ mainTop: s.mainTop, row: s.row, lk }));
      check('C1 ＋・アバターの押せる広さ（36×40px 以上）', await page.evaluate(() => { const x = document.querySelector('.cmp-chip-x').getBoundingClientRect(); const a = document.querySelector('.cmp-chips-av').getBoundingClientRect(); return x.width >= 36 && x.height >= 40 && a.width >= 40 && a.height >= 40; }));
      await shot(page, 'sp-first');

      /* C2：現在地は範囲変更に追随する。残すのは＋だけ */
      await page.click('.cmp-pane [data-act="place"]');
      await page.waitForTimeout(300);
      await page.click('#cmp-pk-book .cmp-pk-i[data-v="JHN"]');
      await page.waitForTimeout(500);
      await page.click('#cmp-place [data-act="pk-go"]');
      await waitRef(page, 'JHN 1:1');
      s = await chipState(page);
      check('C2 範囲を変えると現在地チップがその場で書き換わる（自動では保存しない）', s.chips.length === 1 && s.chips[0].path === '/prep/jhn/1' && s.chips[0].cur && s.stored === null, JSON.stringify(s.chips));
      await page.click('.cmp-chip-add');
      await page.waitForTimeout(500);
      s = await chipState(page);
      check('C2 ＋で残すと保存され、現在地チップは「×」に替わる（チップは1つのまま）', s.chips.length === 1 && s.chips[0].cur && JSON.stringify(s.stored) === '["/prep/jhn/1"]' && await page.evaluate(() => !!document.querySelector('.cmp-chip.is-cur .cmp-chip-x[data-act="chip-x"]') && !document.querySelector('.cmp-chip-add')), JSON.stringify(s.chips));
      await openMenu(page);
      s = await chipState(page);
      check('C2 「…」の項目は「残した箇所から外す」に替わる', s.menuKeep === '残した箇所から外す', s.menuKeep);
      await page.click('#cmp-settings .cmp-sheet-h [data-act="settings-close"]');
      await page.waitForTimeout(300);
      /* 残した後に範囲を変える：残したチップと現在地チップが2つ並ぶ。現在地が左、残したチップは変わらない */
      await page.click('.cmp-pane [data-act="place"]');
      await page.waitForTimeout(300);
      await page.click('#cmp-pk-book .cmp-pk-i[data-v="ROM"]');
      await page.waitForTimeout(500);
      await page.click('#cmp-place [data-act="pk-go"]');
      await waitRef(page, 'ROM 1:1');
      s = await chipState(page);
      check('C2 残した後に範囲を変えると、現在地チップ（左）と残したチップが2つ並ぶ', s.chips.length === 2 && s.chips[0].cur && s.chips[0].path === '/prep/rom/1' && !s.chips[1].cur && s.chips[1].path === '/prep/jhn/1' && JSON.stringify(s.stored) === '["/prep/jhn/1"]', JSON.stringify(s.chips));
      await shot(page, 'sp-kept');

      /* C3：残したチップで切り替え（現在地チップが替わる） */
      await page.click('.cmp-chip-b[data-path="/prep/jhn/1"]');
      await waitRef(page, 'JHN 1:1');
      s = await chipState(page);
      check('C3 残したチップを押すとその箇所へ移る（URL・ピル）。現在地＝残した箇所なのでチップは1つ', s.ref === 'JHN 1:1-51' && s.path === '/prep/jhn/1' && s.chips.length === 1 && s.chips[0].cur, JSON.stringify({ ref: s.ref, path: s.path, chips: s.chips }));
      /* 記録の面でも同じ行が出て、チップで移れる */
      await page.click('.cmp-mnav [data-nav="collected"], .cmp-mnav a[href*="collected"], .cmp-mnav button:has-text("記録")').catch(() => {});
      await page.waitForTimeout(800);
      const coll = await page.evaluate(() => ({ unit: (document.querySelector('.cmp-pane') || {}).dataset ? document.querySelector('.cmp-pane').dataset.unit : '', chips: !document.getElementById('cmp-chips').hidden }));
      if (coll.unit === 'collected') {
        check('C3 記録の面でも同じ行（見出し「箇所」＋現在地チップ）が出る', coll.chips && await page.evaluate(() => !!document.querySelector('#cmp-chips .cmp-chips-h') && !!document.querySelector('.cmp-chip.is-cur')));
        await shot(page, 'sp-collected');
      } else check('C3 記録の面でも同じ行が出る', false, '記録の面を開けなかった：' + coll.unit);

      /* C4：×で外す。現在地チップは残る（＋に戻る） */
      await page.click('.cmp-chip-x[data-path="/prep/jhn/1"]');
      await page.waitForTimeout(400);
      s = await chipState(page);
      check('C4 現在地の×で外す：端末から消え、現在地チップは「＋」に戻る', s.chips.length === 1 && s.chips[0].cur && JSON.stringify(s.stored) === '[]' && s.ref === 'JHN 1:1-51' && await page.evaluate(() => !!document.querySelector('.cmp-chip-add')), JSON.stringify({ chips: s.chips, stored: s.stored }));
      check('C4 残した箇所が無くても現在地チップがあるので列は出る', s.vis && s.row.b - s.row.t <= 52 && s.mainTop === s.row.b);
      await openMenu(page);
      s = await chipState(page);
      check('C4 現在地を外した後のメニューは「この箇所を残す」', s.menuKeep === 'この箇所を残す', s.menuKeep);
      await page.click('#cmp-settings [data-act="m-keep"]');
      await page.waitForTimeout(400);
      s = await chipState(page);
      check('C4 「…」の「この箇所を残す」でも残せる（チップは「×」に）', JSON.stringify(s.stored) === '["/prep/jhn/1"]' && s.chips.length === 1, JSON.stringify(s.stored));
      await page.reload();
      await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
      await page.waitForTimeout(600);
      s = await chipState(page);
      check('C4 読み込み直した後も残した箇所が残る', s.chips.length === 1 && s.chips[0].path === '/prep/jhn/1' && JSON.stringify(s.stored) === '["/prep/jhn/1"]', JSON.stringify(s.stored));
      await openMenu(page);
      await page.click('#cmp-settings [data-act="m-keep"]');
      await page.waitForTimeout(400);
      s = await chipState(page);
      check('C4 「残した箇所から外す」でも外せる', JSON.stringify(s.stored) === '[]' && s.chips.length === 1, JSON.stringify(s.stored));
      await shot(page, 'sp-none');
      errors.push(...page.errors);
      await ctx.close();
    }

    /* ───── C5〜C7：章またぎ・旧約・アバター・横スクロール ───── */
    {
      const many = ['/prep/luk/1-1-2-3', '/prep/deu/6-4-9', '/prep/rom/8-1-4', '/prep/jhn/1', '/prep/1co/13-4-7', '/prep/mat/5-1-12', '/prep/php/2-5-11', '/prep/heb/11-1-6'];
      const { ctx, page } = await open(browser, base + '/prep/heb/11-1-6', { store: { [KEY]: many } });
      let s = await chipState(page);
      check('C5 端末の一覧から並ぶ（章またぎ・旧約の名前）', s.chips.map((c) => c.label).slice(0, 3).join('|') === 'ヘブル 11:1–6|ルカ 1:1–2:3|申命 6:4–9' && s.chips.length === many.length, s.chips.map((c) => c.label).join('|'));
      check('C7 横に溢れる分は横スクロール（スクロールバーなし・列の高さは変わらない）', s.listScroll.sw > s.listScroll.cw && s.listScroll.bar === 0 && s.row.b - s.row.t <= 52, JSON.stringify(s.listScroll));
      const curVis = await page.evaluate(() => { const l = document.querySelector('.cmp-chips-l').getBoundingClientRect(); const c = document.querySelector('.cmp-chip.is-cur').getBoundingClientRect(); return c.left >= l.left - 1 && c.right <= l.right + 1; });
      check('C7 現在地（ヘブル）のチップは左端に固定で、常に見える', s.chips[0].cur && curVis && s.chips.length === many.length);
      await shot(page, 'sp-many');
      await page.evaluate(() => { document.querySelector('.cmp-chips-l').scrollLeft = 0; });
      await page.click('.cmp-chip-b[data-path="/prep/luk/1-1-2-3"]');
      await waitRef(page, 'LUK 1:1');
      s = await chipState(page);
      const span = await page.evaluate(() => !!window.__compare.state.span || !!document.querySelector('#cmp-span:not([hidden])'));
      check('C5 章またぎのチップ：その範囲が開く（URL は章またぎの形、チップが現在地）', s.path === '/prep/luk/1-1-2-3' && span && s.chips[0].cur, JSON.stringify({ path: s.path, span }));
      await page.click('.cmp-chip-b[data-path="/prep/deu/6-4-9"]');
      await waitRef(page, 'DEU 6:4');
      s = await chipState(page);
      check('C5 旧約のチップ：申命記 6:4–9 が開く', s.path === '/prep/deu/6-4-9' && s.ref === 'DEU 6:4-9' && s.chips[0].cur && s.chips[0].path === '/prep/deu/6-4-9' && s.chips.length === many.length, JSON.stringify({ path: s.path, ref: s.ref }));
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
