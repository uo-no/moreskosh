#!/usr/bin/env node
/**
 * verify-prep-stage2.cjs — FishGate スマホUIUX 段階2（キュー #723）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *  A. 下部ピル配置（スマホ幅 390×844）
 *   A1. 上部バーが無い：本文の面は画面の上端から始まる（.cmp-bar の高さ 0）
 *   A2. 読む：ナビの上にピル［箇所▾｜材料▾｜本文／1節ずつ］（#724：「読む／比較」→「本文／1節ずつ」）。ピルは半透明＋ぼかし。ナビの下には何もない
 *   A3. ナビの行：左に丸い「…」、右にナビのピル（ホーム／読む／記録する。#738）。戻る先が無いとき戻るボタンは出ない。
 *       戻る先があるとき（検索から開いた）だけ「…」の左に戻るボタンが出る。「…」は戻るに変わらない
 *   A4. 「…」の中身：書き出す・取り込む・本文の文字の大きさ（#725）・アカウント（状態・学生の申告・ログアウト）・使い方・FishGateについて（規約・プライバシー）
 *   A5. 本文の最後の行がピル・ナビに隠れない（最後までスクロールしたとき、最後の節の下端がピルの上端より上）
 *   A6. 語のカード：出ている間は箇所ピルを隠し、カードがその位置に出る（ナビの上）
 *   A7. 箇所ピルは「読む」の画面だけ（記録の面には出ない）
 *  B. 比較のページ送り（スマホ幅）
 *   B1. 1画面1節（材料は縦に重ねる）。ピルに位置（1/N）と前後のボタン。材料ボタンは出さない
 *   B2. 前後のボタン・横スワイプ（横スクロール）で節が移り、位置と選択中の節が追従する
 *   B3. 長い節は、そのページの中で縦にスクロールする（ページが縦スクロールを持つ）
 *   B4. 読む⇄比較で、選んだ節・選んだ語・箇所が保たれる
 *  C. プリセットと完成画面
 *   C1. 各問の下に効果の1行「選ぶと、最初の画面に○○が置かれます」（選択に追従）
 *   C2. 対応表（5通り）→ 構成の mats（最大3）・開く面（m.lane）・右の面の最初のタブ（insp.tab）
 *   C3. Q1 で選ばなかった言語は置かない。ギリシャ語なし → 語義チップ・語を起点にする調べ方を出さない
 *   C4. 完成画面：見出し・ヨハネ 1:1 の見本（比較の人＝縦に重ねた材料／読むの人＝本文の書き出し）・λόγος の選択と語義1行・
 *       置いたものだけのチップ・調べ方の名前・注記・「登録して開く」と下の1行・「答えを変える」（回答を保って Q1 へ）・値段を出さない
 *   C5. 登録の後：「登録して開く」から登録して戻ると、トライアルを始めてホームを通さずワークスペース（/prep/jhn/1）へ。続きの箇所があればそこへ
 *   C6. ワークスペース：持ち込んだ訳の列は取り込む前は空欄の場所として出る。取り込みの案内は1回だけ
 *   C7. PC：右の面の最初のタブ（tool → 分布）。語を選ぶ前は最初の節の語が対象
 *   C8. 旧回答（look）の完了済み回答でも完成画面が壊れない
 *
 * 実行：node tests/browser/verify-prep-stage2.cjs  （SHOTS=<dir> でスクリーンショットを保存）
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
const shot = async (page, name, full) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

/* 契約中のアカウント（作業台を開ける）。state.trial を渡すとトライアル未開始の応答にする */
async function acctContext(browser, opt = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: SP, serviceWorkers: 'block' }, opt.mobile === false ? { viewport: PC } : { hasTouch: true, isMobile: true }));
  const st = opt.trial || null;
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, st ? [] : ACTIVE_SUB()));
    if (st && p === '/rest/v1/rpc/is_trial') return route.fulfill(json(200, !!st.active));
    if (st && p === '/rest/v1/trial_grants') return route.fulfill(json(200, st.row ? [st.row] : []));
    if (st && p === '/rest/v1/rpc/start_trial') {
      st.starts = (st.starts || 0) + 1;
      st.row = { started_at: new Date().toISOString(), expires_on: '2099-01-14' }; st.active = true;
      return route.fulfill(json(200, [{ expires_on: st.row.expires_on, started: true }]));
    }
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s, init }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      for (const [k, v] of Object.entries(init || {})) localStorage.setItem(k, v);
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), init: Object.assign({ prep_hint_flow_done_v1: '1', prep_hint_mine_done_v1: '1', prep_place_chips_v1: '[]' }, opt.init || {}) });   /* #727：箇所チップは出さない状態で測る（チップの列は verify-prep-place-chips） */
  return ctx;
}
async function guestContext(browser, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || SP, serviceWorkers: 'block' });
  await ctx.route(SB + '/**', (route) => route.fulfill(json(404, { message: 'not mocked' })));
  return ctx;
}
async function openWs(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(700);
}
const rectOf = (page, sel) => page.evaluate((s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length && getComputedStyle(x).display !== 'none'); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height }; }, sel);
const visible = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((x) => x.getClientRects().length && getComputedStyle(x).display !== 'none' && getComputedStyle(x).visibility !== 'hidden'), sel);
const sel = (page) => page.evaluate(() => ({ v: window.__compare.state.selVerse, vid: window.__compare.state.selVid, ref: JSON.stringify(window.__compare.state.ref) }));

async function answer(page, { langs, imp, side }) {
  await page.waitForSelector('#st-q1:not([hidden])');
  for (const v of ['ja', 'en', 'grc']) await page.locator(`input[name=lang][value=${v}]`).setChecked(langs.includes(v));
  const e1 = (await page.textContent('#st-q1-eff')).trim();
  await page.click('#st-next');
  await page.locator(`input[name=imp][value=${imp}]`).check();
  const e2 = (await page.textContent('#st-q2-eff')).trim();
  await page.click('#st-next');
  await page.locator(`input[name=side][value=${side}]`).check();
  const e3 = (await page.textContent('#st-q3-eff')).trim();
  await page.click('#st-next');
  await page.waitForSelector('#st-done:not([hidden])');
  await page.waitForSelector('#st-sample:not([hidden])', { timeout: 20000 }).catch(() => {});
  return { e1, e2, e3 };
}
const cfgOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1') || 'null'));
const texts = (page, s) => page.$$eval(s, (l) => l.map((x) => x.textContent.trim()));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    /* ───────── A・B：スマホ幅の作業台 ───────── */
    {
      const ctx = await acctContext(browser);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await openWs(page, base + '/prep/jhn/1-1-7');
      /* 読むで始める */
      if (!(await page.evaluate(() => window.__compare.visibleUnits()[0] === 'read'))) { await page.click('.cmp-pill-h .cmp-rtab[data-rtab="read"]'); await page.waitForTimeout(800); }
      const bar = await page.evaluate(() => document.querySelector('.cmp-bar').getBoundingClientRect().height);
      const pane = await rectOf(page, '.cmp-pane');
      /* #728：箇所チップの行（現在地チップ）は常に出る＝面はその行（49px 程度）の下から始まる。行の中身は verify-prep-place-chips */
      const rowH = await page.evaluate(() => { const r = document.getElementById('cmp-chips'); return r && !r.hidden ? Math.round(r.getBoundingClientRect().height) : 0; });
      const lookH = await page.evaluate(() => Math.round(document.getElementById('cmp-look').getBoundingClientRect().height));   /* #738：「本文／調べる」の行 */
      check('A1 上部バーが無い（バーの高さ 0・面が箇所チップの行と「本文／調べる」の行の下から）', bar === 0 && rowH > 0 && rowH <= 52 && lookH > 0 && lookH <= 52 && pane && Math.abs(pane.top - rowH - lookH) < 2, `bar=${bar} row=${rowH} look=${lookH} paneTop=${pane && pane.top}`);
      const pill = await rectOf(page, '.cmp-pane-h.cmp-pill-h');
      const nav = await rectOf(page, '#cmp-mnav');
      const pillParts = await page.evaluate(() => { const h = document.querySelector('.cmp-pane-h.cmp-pill-h'); return { place: !!h.querySelector('.cmp-place-b'), mat: !!(h.querySelector('.cmp-mat-b') && !h.querySelector('.cmp-mat-b').hidden), seg: [...h.querySelectorAll('.cmp-rtab')].map((x) => x.textContent.trim()) }; });
      check('A2 読む：ナビの上にピル［箇所｜材料｜本文／1節ずつ］', pill && nav && pill.bottom <= nav.top + 1 && pillParts.place && pillParts.mat && pillParts.seg.join('/') === '本文/1節ずつ', JSON.stringify({ pill, nav, pillParts }));
      /* #724：ピル高 52px・中身のタップ領域 44px・文字 14.4px（44/36/12 から拡大。BibleGreen 下部ピルと同寸） */
      const dims = await page.evaluate(() => { const h = document.querySelector('.cmp-pane-h.cmp-pill-h'); const r = (e) => e.getBoundingClientRect(); const parts = [h.querySelector('.cmp-place-b'), h.querySelector('.cmp-mat-b'), ...h.querySelectorAll('.cmp-rtab')].filter((e) => e && e.getClientRects().length); return { h: Math.round(r(h).height), minTap: Math.min(...[h.querySelector('.cmp-place-b'), h.querySelector('.cmp-mat-b'), h.querySelector('.cmp-rtabs')].filter((e) => e && e.getClientRects().length).map((e) => Math.round(r(e).height))), fs: [...new Set(parts.map((e) => getComputedStyle(e).fontSize))] }; });
      check('A2 ピル寸法（高さ52・タップ領域44以上・文字14.4px）', dims.h === 52 && dims.minTap >= 44 && dims.fs.length === 1 && dims.fs[0] === '14.4px', JSON.stringify(dims));
      const look = await page.evaluate(() => { const el = document.querySelector('.cmp-pane-h.cmp-pill-h'); const b = getComputedStyle(el, '::before'); const cs = { backgroundColor: b.backgroundColor, backdropFilter: b.backdropFilter, webkitBackdropFilter: b.webkitBackdropFilter, position: getComputedStyle(el).position }; const m = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor); const a = m ? (m[1].split(',')[3] === undefined ? 1 : Number(m[1].split(',')[3])) : 1; return { blur: cs.backdropFilter || cs.webkitBackdropFilter || '', a, pos: cs.position }; });
      check('A2 ピルは半透明＋ぼかし（固定。見た目は ::before に持つ）', /blur/.test(look.blur) && look.a < 1 && look.pos === 'fixed', JSON.stringify(look));
      const below = await page.evaluate(() => { const n = document.querySelector('#cmp-mnav').getBoundingClientRect(); const els = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.height > 0 && r.width > 0 && cs.visibility !== 'hidden' && r.top >= n.bottom - 0.5 && r.top < innerHeight && (cs.position === 'fixed' || cs.position === 'sticky'); }); return els.map((e) => e.className || e.tagName); });
      check('A2 ナビの下には何もない', below.length === 0, JSON.stringify(below));
      const dock = await rectOf(page, '#cmp-dockl');
      const more = await rectOf(page, '#cmp-dockl .cmp-more-b');
      const noBack = !(await visible(page, '#cmp-dockl .cmp-linkback'));
      const navLabels = await texts(page, '#cmp-mnav a, #cmp-mnav button');
      check('A3 ナビの行：左に丸い「…」、右にナビのピル（ホーム／読む／記録する。#738）。戻る先が無いので戻るは出ない',
        dock && more && nav && more.right <= nav.left + 1 && Math.abs(more.bottom - nav.bottom) < 6 && noBack && ['ホーム', '読む', '記録する'].every((x) => navLabels.some((t) => t.includes(x))) && navLabels.filter((t) => /検索/.test(t)).length === 0,
        JSON.stringify({ more, nav, noBack, navLabels }));
      await shot(page, 'sp-read');
      /* A4：「…」 */
      await page.click('#cmp-dockl .cmp-more-b');
      await page.waitForTimeout(300);
      const items = await texts(page, '#cmp-settings .cmp-mlist > .cmp-mi .cmp-mi-t b');
      /* #725：本文の文字の大きさを材料シートから「…」へ移したの1行。#771：取り込むは記録のタブだけ */
      /* #727：先頭に「この箇所を残す」（箇所チップ） */
      const want = ['この箇所を残す', '書き出す', '本文の文字の大きさ', 'アカウント', '使い方', 'FishGateについて'];
      check('A4 「…」の中身（この箇所を残す（#727）・書き出す・本文の文字の大きさ（#725）・アカウント・使い方・FishGateについて）', want.every((w, i) => (items[i] || '').includes(w)) && items.length === 6, JSON.stringify(items));
      await page.click('#cmp-settings [data-act="m-acct"]');
      await page.waitForTimeout(300);
      const acct = await page.evaluate(() => { const s = document.querySelector('#cmp-macct'); return { open: s && !s.hidden, student: !!s.querySelector('a[href="/account/student"]'), logout: !!s.querySelector('[data-act="m-logout"]'), status: (s.querySelector('[data-acct-status]') || {}).textContent || '' }; });
      check('A4 アカウント：契約の状態・学生の申告・ログアウト', acct.open && acct.student && acct.logout && acct.status.trim().length > 0, JSON.stringify(acct));
      await page.click('#cmp-settings [data-act="m-about"]');
      await page.waitForTimeout(200);
      const about = await page.evaluate(() => { const s = document.querySelector('#cmp-mabout'); return s && !s.hidden && !!s.querySelector('a[href="/terms"]') && !!s.querySelector('a[href="/privacy"]'); });
      const howto = await page.evaluate(() => !!document.querySelector('#cmp-settings a[href="/prep#faq"]'));
      check('A4 FishGateについて（規約・プライバシー）・使い方', about && howto);
      await shot(page, 'sp-menu');
      await page.click('#cmp-settings .cmp-ibtn[data-act="settings-close"]');
      await page.waitForTimeout(300);
      /* B：比較 */
      await page.click('.cmp-pill-h .cmp-rtab[data-rtab="text"]');
      await page.waitForTimeout(1200);
      const pg = await page.evaluate(() => { const b = document.querySelector('.cmp-body.cmp-paged'); if (!b) return null; const pages = [...b.querySelectorAll(':scope > .cmp-page[data-v]')]; const h = document.querySelector('.cmp-pane-h.cmp-pill-h'); const mb = h && h.querySelector('.cmp-mat-b'); return { n: pages.length, perPage: pages.map((p) => p.querySelectorAll('.cmp-verse[data-v]').length), w: pages[0] && Math.round(pages[0].getBoundingClientRect().width), bw: Math.round(b.clientWidth), label: (h.querySelector('.cmp-pg-n') || {}).textContent, mat: !!(mb && getComputedStyle(mb).display !== 'none'), matShort: ((mb && mb.querySelector('.cmp-mat-s') && getComputedStyle(mb.querySelector('.cmp-mat-s')).display !== 'none') ? (mb.querySelector('.cmp-mat-s .cmp-vh-only') || {}).textContent : ''), pageMats: document.querySelectorAll('.cmp-page-mats, .cmp-page-h [data-act="mats-open"]').length, oy: pages[0] && getComputedStyle(pages[0]).overflowY }; });
      check('B1 比較：1画面1節・位置（1/7）・ピルの比較側に「表示するもの（n）」（#724：各頁の見出しの右上から下のピルへ）', pg && pg.n === 7 && pg.w === pg.bw && pg.label === '1/7' && pg.mat && /^表示するもの（\d+）$/.test(pg.matShort) && pg.pageMats === 0, JSON.stringify(pg));
      check('B3 長い節はページの中で縦にスクロール（overflow-y）', pg && /auto|scroll/.test(pg.oy), pg && pg.oy);
      await shot(page, 'sp-compare');
      await page.click('.cmp-pill-h [data-act="pg-next"]');
      await page.waitForTimeout(900);
      const s2 = await sel(page);
      const l2 = await page.textContent('.cmp-pill-h .cmp-pg-n');
      check('B2 次へ：2/7・選択中の節が2', l2 === '2/7' && s2.v === 2, `${l2} v=${s2.v}`);
      await page.evaluate(() => { const b = document.querySelector('.cmp-body.cmp-paged'); b.scrollLeft = b.clientWidth * 3; });
      await page.waitForTimeout(900);
      const s3 = await sel(page);
      const l3 = await page.textContent('.cmp-pill-h .cmp-pg-n');
      check('B2 横スワイプ（横スクロール）：4/7・選択中の節が4', l3 === '4/7' && s3.v === 4, `${l3} v=${s3.v}`);
      await page.click('.cmp-pill-h [data-act="pg-prev"]');
      await page.waitForTimeout(900);
      check('B2 前へ：3/7', (await page.textContent('.cmp-pill-h .cmp-pg-n')) === '3/7' && (await sel(page)).v === 3);
      /* 語を選ぶ → 語のカード（A6） */
      const tid = await page.evaluate(() => String(Number(window.__compare.state.range.find((t) => Number(t.verse) === 3).tokenId)));
      await page.evaluate((t) => [...document.querySelectorAll(`.cmp-pane [data-token-id="${t}"]`)].find((x) => x.getClientRects().length).click(), tid);
      await page.waitForSelector('#cmp-wcard:not([hidden]) .cmp-wc-s', { timeout: 15000 });
      await page.waitForTimeout(500);
      const wc = await rectOf(page, '#cmp-wcard');
      const pillHidden = !(await visible(page, '.cmp-pane-h.cmp-pill-h'));
      const nav2 = await rectOf(page, '#cmp-mnav');
      check('A6 語のカード：箇所ピルを隠し、ナビの上（ピルの位置）に出る', wc && pillHidden && wc.bottom <= nav2.top + 1 && nav2.top - wc.bottom < 24, JSON.stringify({ wc, nav2, pillHidden }));
      await shot(page, 'sp-wordcard');
      const before = await sel(page);
      /* B4：読むへ → 比較へ */
      await page.click('#cmp-wcard [data-wc="close"]').catch(() => {});
      await page.evaluate((t) => [...document.querySelectorAll(`.cmp-pane [data-token-id="${t}"]`)].find((x) => x.getClientRects().length).click(), tid);
      await page.waitForTimeout(400);
      const before2 = await sel(page);
      await page.evaluate(() => { const c = document.querySelector('#cmp-wcard [data-wc="close"]'); if (c) { /* カードを閉じずに面を移る */ } });
      /* カードの出ている間はピルが隠れるので、窓口から面を移る（ピルのボタンと同じ経路：rtab のクリック） */
      await page.evaluate(() => { const b = document.querySelector('.cmp-pane-h.cmp-pill-h .cmp-rtab[data-rtab="read"]'); b.click(); });
      await page.waitForTimeout(1000);
      const inRead = await sel(page);
      await page.evaluate(() => { const b = document.querySelector('.cmp-pane-h.cmp-pill-h .cmp-rtab[data-rtab="text"]'); b.click(); });
      await page.waitForTimeout(1200);
      const back = await sel(page);
      const lb = await page.textContent('.cmp-pill-h .cmp-pg-n');
      check('B4 読む⇄比較で節・語・箇所が保たれる', before2.vid && inRead.v === before2.v && inRead.vid === before2.vid && inRead.ref === before2.ref && back.v === before2.v && back.vid === before2.vid && lb === `${before2.v}/7`,
        JSON.stringify({ before, before2, inRead, back, lb }));
      /* A7：記録の面にはピルを出さない */
      await page.click('#cmp-wcard [data-wc="close"]').catch(() => {});
      await page.waitForTimeout(300);
      const navRec = page.locator('#cmp-mnav').getByText('記録');
      await navRec.first().click();
      await page.waitForTimeout(1000);
      const recPill = await visible(page, '.cmp-pane-h.cmp-pill-h');
      const recPlace = await visible(page, '.cmp-place-b');
      check('A7 箇所ピルは「読む」の画面だけ（記録では出ない）', !recPill && !recPlace, `pill=${recPill} place=${recPlace}`);
      await ctx.close();
    }
    /* A5：長い章（読む）で最後までスクロールしても、最後の行がピルに隠れない */
    {
      const ctx = await acctContext(browser, { init: { compare_config_v1: JSON.stringify({ layout: '2h', panes: ['read', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'tr:JA1955'], read: 'greek', insp: { tab: 'dict' }, m: { lane: 'read', text: 'read' } }) } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await openWs(page, base + '/prep/jhn/1');
      /* A5：最後の行がピルに隠れない */
      const last = await page.evaluate(async () => {
        const b = [...document.querySelectorAll('.cmp-pane .cmp-body')].find((x) => x.getClientRects().length);
        const sc = (b.scrollHeight > b.clientHeight + 2) ? b : document.scrollingElement;
        sc.scrollTop = sc.scrollHeight; await new Promise((r) => setTimeout(r, 300));
        const kids = [...b.children].filter((x) => x.getClientRects().length);
        const lastEl = kids[kids.length - 1];
        const p = document.querySelector('.cmp-pane-h.cmp-pill-h').getBoundingClientRect();
        return { lastBottom: lastEl ? lastEl.getBoundingClientRect().bottom : null, pillTop: p.top, scrolls: b.scrollHeight > b.clientHeight };
      });
      check('A5 本文の最後の行がピルに隠れない', last.lastBottom != null && last.lastBottom <= last.pillTop + 1, JSON.stringify(last));
      check('A5 （前提）本文の面が縦にスクロールする長さ', last.scrolls);
      await ctx.close();
    }
    /* A3：戻る先があるとき */
    {
      const ctx = await acctContext(browser);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await openWs(page, base + '/prep/jhn/1-14?s=' + encodeURIComponent('/ja/search/λόγος?fg=/prep/jhn/1-1') + '&w=14.3');
      const r = await page.evaluate(() => { const d = document.querySelector('#cmp-dockl'); const k = [...d.children].filter((x) => x.getClientRects().length); return k.map((x) => x.classList.contains('cmp-more-b') ? 'more' : x.classList.contains('cmp-linkback') ? 'back' : '?'); });
      const nav = await rectOf(page, '#cmp-mnav');
      const more = await rectOf(page, '#cmp-dockl .cmp-more-b');
      check('A3 戻る先があるときだけ「…」の左に戻るボタン1つ（「…」は残る）', r.join() === 'back,more' && more.right <= nav.left + 1, JSON.stringify(r));
      await ctx.close();
    }
    /* PC 幅の作業台：読む・比較・語義（スクリーンショット） */
    {
      const ctx = await acctContext(browser, { mobile: false });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await openWs(page, base + '/prep/jhn/1-1-7');
      const dockHidden = await page.evaluate(() => { const d = document.querySelector('#cmp-dockl'); return !d || d.hidden || getComputedStyle(d).display === 'none'; });
      check('PC：丸ボタンの列は出さない（PC の骨格は変えない）', dockHidden);
      await shot(page, 'pc-compare');
      /* PC の語の選択（右の面の語義。PC は語のカードを出さない） */
      await page.evaluate(() => { const t = window.__compare.state.range.find((x) => x.verseId === 'n43001001005'); [...document.querySelectorAll(`.cmp-pane [data-token-id="${Number(t.tokenId)}"]`)].find((x) => x.getClientRects().length).click(); });
      await page.waitForTimeout(1500);
      const pcCard = await visible(page, '#cmp-wcard');
      check('PC：語を選んでも語のカードは出さない（右の面の語義）', !pcCard);
      await shot(page, 'pc-word');
      const rt = page.locator('.cmp-pane .cmp-rtab[data-rtab="read"]').first();
      if (await rt.count()) { await rt.click(); await page.waitForTimeout(1200); }
      await shot(page, 'pc-read');
      await ctx.close();
    }

    /* ───────── C：はじめの3問 ───────── */
    const CASES = [
      { name: 'tool＋取り込む', a: { langs: ['ja', 'grc'], imp: 'yes', side: 'tool' }, mats: ['greek', 'slot:imp', 'tr:JA1955'], lane: 'text', tab: 'dist', ways: ['この語義の用例だけ', '著者別の分布', '同じ構文の用例'] },
      { name: 'tool＋あとで', a: { langs: ['ja', 'grc'], imp: 'later', side: 'tool' }, mats: ['greek', 'slot:imp', 'tr:JA1955'], lane: 'text', tab: 'dist' },
      { name: 'paper＋取り込む', a: { langs: ['ja', 'grc'], imp: 'yes', side: 'paper' }, mats: ['slot:imp', 'greek', 'slot:own'], lane: 'text', tab: 'dict', ways: ['この語義の用例だけ', 'この箇所の相互参照・並行箇所'] },
      { name: 'paper＋あとで', a: { langs: ['ja', 'grc'], imp: 'later', side: 'paper' }, mats: ['tr:JA1955', 'greek', 'slot:own'], lane: 'read', tab: 'dict' },
      { name: 'see＋取り込む', a: { langs: ['ja', 'grc'], imp: 'yes', side: 'see' }, mats: ['slot:imp', 'greek'], lane: 'text', tab: 'dict', ways: ['この語義の用例だけ'] },
      { name: 'see＋あとで', a: { langs: ['ja', 'grc'], imp: 'later', side: 'see' }, mats: ['tr:JA1955', 'greek'], lane: 'read', tab: 'dict' },
      { name: '英語だけ＋see＋あとで', a: { langs: ['en'], imp: 'later', side: 'see' }, mats: ['tr:WEB'], lane: 'read', tab: 'dict', ways: [] },
      { name: '日本語だけ＋paper＋取り込む', a: { langs: ['ja'], imp: 'yes', side: 'paper' }, mats: ['slot:imp', 'slot:own', 'tr:JA1955'], lane: 'text', tab: 'dict', ways: ['この箇所の相互参照・並行箇所'] },
    ];
    for (const c of CASES) {
      const ctx = await guestContext(browser);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/prep/start');
      const eff = await answer(page, c.a);
      const cfg = await cfgOf(page);
      check(`C2 ${c.name}：列・開く面・右の面のタブ`, cfg && JSON.stringify(cfg.mats) === JSON.stringify(c.mats) && cfg.m.lane === c.lane && cfg.insp.tab === c.tab && cfg.matsKeep === true && cfg.mats.length <= 3,
        JSON.stringify(cfg && { mats: cfg.mats, lane: cfg.m.lane, tab: cfg.insp.tab }));
      check(`C1 ${c.name}：各問の下の効果の1行`, [eff.e1, eff.e2, eff.e3].every((t) => /^選ぶと、最初の画面に.+が置かれます/.test(t)), JSON.stringify(eff));
      const grc = c.a.langs.includes('grc');
      const chips = await texts(page, '#st-chips li');
      const ways = await texts(page, '#st-ways-l li');
      const waysShown = await visible(page, '#st-ways');
      if (c.ways) check(`C4 ${c.name}：調べ方の名前`, JSON.stringify(ways) === JSON.stringify(c.ways) && waysShown === c.ways.length > 0, JSON.stringify(ways));
      const sample = await page.evaluate(() => { const s = document.querySelector('#st-sample'); return { shown: s && !s.hidden, mats: s ? s.querySelectorAll('.st-mat').length : 0, read: s ? !!s.querySelector('.st-read') : false, sel: (s && s.querySelector('.st-sel') || {}).textContent || '', wc: (s && s.querySelector('.st-wc') || {}).textContent || '', text: s ? s.textContent : '' }; });
      const shape = c.lane === 'text' ? sample.mats === c.mats.length : sample.read;
      check(`C4 ${c.name}：ヨハネ 1:1 の見本（形・選んだ語）`, sample.shown && shape && (grc ? sample.sel === 'λόγος' && /言（ロゴス・神の言）/.test(sample.wc) : !sample.sel && !sample.wc),
        JSON.stringify(sample));
      if (!grc) check(`C3 ${c.name}：ギリシャ語なし → 原語・語義・分布のチップを出さない`, !chips.some((x) => ['原語', '語義', '分布'].includes(x)) && !(cfg.mats || []).includes('greek'), JSON.stringify(chips));
      if (!c.a.langs.includes('en')) check(`C3 ${c.name}：選ばなかった英語は置かない`, !(cfg.mats || []).includes('tr:WEB'));
      if (c.name === 'tool＋取り込む') {
        check('C4 チップは置いたものだけ（開く面・列・右の面のタブ）', JSON.stringify(chips) === JSON.stringify(['1節ずつの比較', '原語', '持ち込んだ訳', '口語訳', '分布']), JSON.stringify(chips));
        const done = await page.evaluate(() => ({
          h: document.querySelector('#st-done-h').textContent.trim(),
          note: [...document.querySelectorAll('#st-done .st-note')].map((x) => x.textContent.trim()),
          save: document.querySelector('#st-save').textContent.trim(),
          sub: document.querySelector('#st-save-sub').textContent.trim(),
          redo: document.querySelector('#st-redo').textContent.trim(),
          price: /円|¥|\$|月額|税込/.test(document.querySelector('#st-done').textContent),
        }));
        check('C4 見出し・注記・「登録して開く」と下の1行・「答えを変える」・値段なし',
          done.h === 'あなたのワークスペースができました' && done.note.includes('材料や、最初に開く画面は、ワークスペースの中でいつでも変えられます。') && done.save === '登録して開く'
          && done.sub === 'カード登録なし。学生の方は、登録のあと申告だけで無料です' && done.redo === '答えを変える' && !done.price, JSON.stringify(done));
        await shot(page, 'sp-done-compare', true);
        await page.click('#st-redo');
        await page.waitForSelector('#st-q1:not([hidden])');
        const kept = await page.evaluate(() => ({ langs: [...document.querySelectorAll('input[name=lang]:checked')].map((x) => x.value), a: JSON.parse(localStorage.getItem('prep_start_answers_v1')) }));
        check('C4 「答えを変える」：回答を保って Q1 へ', kept.langs.join(',') === 'ja,grc' && kept.a.imp === 'yes' && kept.a.side === 'tool', JSON.stringify(kept));
      }
      if (c.name === 'see＋あとで') await shot(page, 'sp-done-read', true);
      await ctx.close();
    }
    /* PC 幅の完成画面 */
    {
      const ctx = await guestContext(browser, PC);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/prep/start');
      await answer(page, { langs: ['ja', 'grc'], imp: 'yes', side: 'paper' });
      const of = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      check('C4 PC 幅の完成画面がはみ出さない', !of);
      await shot(page, 'pc-done', true);
      await ctx.close();
    }
    /* C8：旧回答（look）の完了済み */
    {
      const ctx = await guestContext(browser);
      await ctx.addInitScript(() => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('prep_start_answers_v1', JSON.stringify({ v: 1, step: 3, langs: ['ja', 'grc'], imp: 'later', look: 'dist', done: true, applied: false })); } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/prep/start');
      await page.waitForSelector('#st-done:not([hidden])');
      await page.waitForTimeout(800);
      const chips = await texts(page, '#st-chips li');
      check('C8 旧回答（look）でも完成画面が出る', chips.length > 0, JSON.stringify(chips));
      await ctx.close();
    }
    /* C5：登録の後 → トライアルを始めてワークスペースへ直接 */
    for (const lp of [null, '/prep/rom/8-28']) {
      const st = { active: false, row: null };
      const init = { prep_start_answers_v1: JSON.stringify({ v: 1, step: 3, langs: ['ja', 'grc'], imp: 'yes', side: 'tool', done: true, applied: true }), prep_start_reg_v1: String(Date.now()),
        compare_config_v1: JSON.stringify({ layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'slot:imp', 'tr:JA1955'], read: 'greek', matsKeep: true, insp: { tab: 'dist', dist: 'author', distPicked: true }, m: { lane: 'text', text: 'text' } }) };
      if (lp) init.prep_last_place_v1 = lp;
      const ctx = await acctContext(browser, { trial: st, init });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/prep/start');
      await page.waitForURL((u) => /\/prep\/(jhn|rom)\//.test(u.pathname), { timeout: 20000 }).catch(() => {});
      const u = new URL(page.url()).pathname;
      check(`C5 登録の後：トライアルを始めてホームを通さず ${lp || '/prep/jhn/1'} へ`, st.starts === 1 && u === (lp || '/prep/jhn/1'), `starts=${st.starts} url=${u}`);
      if (!lp) {
        /* C6：持ち込んだ訳の空欄と取り込みの案内 */
        await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
        await page.waitForTimeout(800);
        const r = await page.evaluate(() => ({ slot: !!document.querySelector('.cmp-slot[data-slot="imp"]'), slotT: (document.querySelector('.cmp-slot[data-slot="imp"]') || {}).textContent || '', hint: (document.querySelector('#cmp-hint') || {}).textContent || '', unit: window.__compare.visibleUnits()[0] }));
        check('C6 取り込む前は「持ち込んだ訳」を空欄の場所として出し、そこに記録の「自分の訳文を取り込む」が読める・案内の帯は無い（比較で開く。#771）', r.slot && /「記録」の「自分の訳文を取り込む」/.test(r.slotT) && !/取り込/.test(r.hint) && r.unit === 'text', JSON.stringify(r));
      }
      await ctx.close();
    }
    /* C7：PC の右の面の最初のタブ */
    {
      const ctx = await acctContext(browser, { mobile: false, init: { compare_config_v1: JSON.stringify({ layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'slot:imp', 'tr:JA1955'], read: 'greek', matsKeep: true, insp: { tab: 'dist', dist: 'author', distPicked: true }, m: { lane: 'text', text: 'text' } }) } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await openWs(page, base + '/prep/jhn/1');
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => { const i = window.__compare.inspector(); const b = document.querySelector('.cmp-body[data-v]'); return { tab: i.tab, dist: i.dist, v: b ? b.dataset.v : null, sel: window.__compare.state.selVid, cards: document.querySelectorAll('.cmp-acard').length }; });
      check('C7 PC：右の面は分布（著者別）で開き、語を選ぶ前は最初の節の語', r.tab === 'dist' && r.dist === 'author' && r.v === '1' && !r.sel && r.cards > 0, JSON.stringify(r));
      await shot(page, 'pc-preset-tool');
      await ctx.close();
    }
  } catch (e) {
    check('例外なく最後まで', false, e && e.stack);
  } finally {
    check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' | '));
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
