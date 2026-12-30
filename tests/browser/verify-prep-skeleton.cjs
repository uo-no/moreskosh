#!/usr/bin/env node
/**
 * verify-prep-skeleton.cjs — FishGate スマホ UI/UX 段階1：骨格（キュー #719）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-wordcard.cjs・verify-prep-red-deu.cjs と同じ模擬）。
 *
 * 受け入れ条件との対応（スマホ幅 390×844。PC は 1366×900）：
 *   K1. 下部ナビは3項目（ホーム／読む／記録する。#738）。現在地（読む）は aria-current・塗りのアイコン・カプセルの背景。
 *       画面下に浮くピル（左右と下に余白、半透明＋ぼかし、角丸）。文字が切れず、横にあふれない。記録の件数は残る
 *   K2. 上部バーは1段（高さ 48px 以下）：左＝箇所名「ヨハネ 1:1–5 ▾」、右＝書き出す（文字ボタン）・円形のアバター（頭文字）。
 *       #723：上部バーは外した。箇所名はナビの上のピル、書き出す・アバターはナビの行の丸い「…」のメニューの中（期待値を直した）。
 *       FishGate のロゴ・「ホーム」は無い。アバターを押すとメニュー（表示・アカウント）が開く。
 *       プロフィール画像があれば画像、読めなければ頭文字
 *   K3. 箇所シート（#725：書｜章｜節の3列スクロール）：書・章・節を押しても移らずシートは開いたまま、節は始め→終わりの2回で範囲、
 *       「○○を開く」で移って閉じる。1節だけ・節を選ばない（章全体）でも開ける。前後の範囲で閉じる。Esc・背景で閉じる。下部ナビに隠れない
 *   K4. 材料の1行：［材料名 ▾］［読む｜比較］。材料名を押すとシート。「読む」は現行の選択肢（原文3・翻訳・取り込んだ訳・取り込みの入口）がすべて選べ、
 *       選ぶと材料名が替わる。「比較」は比較する翻訳（チェック）を選べ、選んでもシートは開いたまま、材料名が追随する。語の役割で読むの入口がある
 *   K5. 語のカード：意味（大きく）→ 表層形・見出し語・箇所 → 操作3つ（語義を見る／調べる／記録する。#739 で「Greeknで検索」から替えた）の順
 *   K6. 語の詳細：「語義を見る」で全画面（上部バー・下部ナビ・カードが無い）、上部に「← 戻る」、選んだ語の語義が開いている。
 *       「← 戻る」で元のタブ・本文の位置・語の選択に戻り、語のカードが出る
 *   K7. 語を選んでいないときに語の詳細が開く経路は無い（保存済みの構成が語の面でも・#m=word でも本文が開く）
 *   K8. 説明文は初回のみ：順路の案内は初回に出て、開き直すと出ない（閉じなくても）
 *   K9. 旧約（申命記・赤版）：骨格が成立（3項目・1段のバー・材料の1行）。「記録」は押せて記録の面が開く（#720）。ヘブライ語の注記は初回のみ。
 *       比較（ヘブライ語の行）でも横にあふれない
 *   K10. 本文の表示領域（390×844、ヨハネ 1:1–51）：面の本体の高さと、下部ナビより上に見える高さが、変更前（682px）より広い
 *        （#726：本体＋節の材料の置き場所の見える部分で測る。並行箇所・相互参照は従来は本体の中に続いていたため）
 *   K11. スマホ画面のアイコンはすべて同じセット（svg.fg-ico）
 *   K12. PC 幅は従来の上部バー（FishGate・書の select・検索）と材料の操作のまま。スマホの部品（箇所ボタン・材料のボタン・シート）は無い
 *   K13. ダッシュボード（ホーム）も同じ3項目のピル。右上は円形のアバター、入力欄の虫眼鏡も共通のアイコン
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-skeleton.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { openTab, closeTab, openCollected } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'hebrew', 'dist', 'DEU');
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const MOB = { width: 390, height: 844 };
const PC = { width: 1366, height: 900 };
const BEFORE_BODY = 682;   /* 変更前（main 1df02d51）の実測：面の本体の高さ＝下部ナビより上に見える高さ（ヨハネ 1:1–51、390×844） */
/* 1×1 の灰色の PNG（プロフィール画像の代わり） */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function mock(ctx, db, opts) {
  const o = opts || {};
  let seq = 100;
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (/^\/rest\/v1\/rpc\/is_(student|monitor|trial)$/.test(p)) return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/trial_grants') return json(200, []);
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/highlights') return json(200, []);
    if (p === '/rest/v1/red_edition_access') return json(200, o.red ? [{ user_id: 'owner' }] : []);
    if (p === '/rest/v1/rpc/has_red_edition_access') return json(200, !!o.red);
    const m = /^\/storage\/v1\/object\/red-edition\/DEU\/(\d+)\.json$/.exec(p);
    if (m) return o.red ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: fs.readFileSync(path.join(DIST, m[1] + '.json'), 'utf8') }) : json(400, { error: 'not_found' });
    if (p === '/auth/v1/user') return json(200, JSON.parse(sessionJson()).user);
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'GET') return json(200, db.rows);
      if (req.method() === 'POST') {
        const row = Object.assign({ id: 'c' + (++seq), verse_end: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, body);
        db.rows.push(row);
        return json(201, [row]);
      }
      return json(204, null);
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}
async function newPage(browser, vp, opts) {
  const o = opts || {};
  const db = { rows: o.rows || [] };
  const mobile = vp.width <= 760;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block' });
  await mock(ctx, db, o);
  if (o.avatar) await ctx.route('https://lh3.googleusercontent.com/**', (route) => (o.avatar === 'ok' ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG }) : route.fulfill({ status: 404, body: '' })));
  /* セッション。アバターの検証では user_metadata に表示名・画像を入れる */
  const sess = JSON.parse(sessionJson());
  if (o.avatar) sess.user.user_metadata = { full_name: 'Paul Reader', avatar_url: 'https://lh3.googleusercontent.com/a/test-avatar' };
  await ctx.addInitScript(({ key, s, keepHints, store }) => {
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
      if (!keepHints) { localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); localStorage.setItem('prep_hint_rednote_done_v1', '1'); }
      for (const [k, v] of Object.entries(store || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
  }, { key: STORAGE_KEY, s: JSON.stringify(sess), keepHints: !!o.keepHints, store: o.store || null });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/.test(t)) page.csp.push(t); });
  return { ctx, page, db };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800), () => false);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const LOGOS = 'n43001001005';   /* ヨハネ1:1 の λόγος */
async function tapWord(page, vid) {
  const tid = await page.evaluate((v) => String(Number(window.__compare.state.byVid.get(v).tokenId)), vid);
  const el = await page.evaluateHandle((t) => [...document.querySelectorAll(`.cmp-pane [data-token-id="${t}"]`)].find((x) => x.offsetParent), tid);
  await el.asElement().click();
  await page.waitForTimeout(150);
}
const dictReady = (page) => page.waitForSelector('#cmp-pn .cmp-card.is-open', { timeout: 15000 }).then(() => page.waitForTimeout(400), () => {});   /* #776：語を押すとパネルの「辞書」 */
const navItems = (page, sel) => page.$$eval(`${sel || '#cmp-mnav'} .pnav-i`, (els) => els.map((e) => ({ id: e.dataset.pnav, l: e.querySelector('.pnav-l').textContent.trim(), cur: e.getAttribute('aria-current') === 'page', fill: !!e.querySelector('svg.fg-ico-f'), off: e.classList.contains('is-off'), n: (e.querySelector('.pnav-n') || {}).textContent || '' })));
const navShape = (page, sel) => page.evaluate((s) => {
  const n = document.querySelector(s || '#cmp-mnav');
  const r = n.getBoundingClientRect();
  const cs = getComputedStyle(n);
  const on = n.querySelector('.pnav-i.on');
  return {
    pos: cs.position, left: Math.round(r.left), right: Math.round(window.innerWidth - r.right), bottom: Math.round(window.innerHeight - r.bottom), h: Math.round(r.height),
    radius: parseFloat(cs.borderTopLeftRadius), blur: /blur/.test(cs.backdropFilter || cs.webkitBackdropFilter || ''), bg: cs.backgroundColor, shadow: cs.boxShadow !== 'none',
    onBg: on ? getComputedStyle(on).backgroundColor : '', overflow: [...n.querySelectorAll('.pnav-l')].some((e) => e.scrollWidth > e.clientWidth + 1) || document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
}, sel);
/* #723：スマホの上部バーは外した（高さ 0）。箇所名はナビの上のピル、書き出す・アカウント（円形のアバター）はナビの行の丸い「…」の中 */
const barInfo = (page) => page.evaluate(() => {
  const bar = document.getElementById('cmp-bar');
  const vis = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden';
  const av = document.querySelector('#cmp-macct .cmp-avatar');
  const avs = av ? getComputedStyle(av) : null;
  return {
    h: Math.round(bar.getBoundingClientRect().height), place: (document.querySelector('#cmp-pn .cmp-place-t') || {}).textContent || '',
    brand: !!bar.querySelector('.cmp-brand'), exp: (document.querySelector('#cmp-settings [data-act="m-export"] b') || {}).textContent || '',
    more: vis(document.querySelector('#cmp-dockl [data-act="settings"]')),
    av: av ? { w: Math.round(parseFloat(avs.width)), h: Math.round(parseFloat(avs.height)), radius: avs.borderTopLeftRadius, text: av.textContent.trim(), img: (av.querySelector('img') || {}).src || '', imgOk: !!av.querySelector('img') && av.querySelector('img').naturalWidth > 0 } : null,
    ctrls: [...bar.querySelectorAll('button, a, select')].filter(vis).length,
    bookVisible: vis(document.getElementById('cmp-book')),
  };
});
/* 本文の面の広さ（#775：節の材料の置き場所はなくなり、面の全部が本文） */
const bodyBox = (page) => page.evaluate(() => {
  const body = document.querySelector('.cmp-pane .cmp-body').getBoundingClientRect();
  const nav = document.querySelector('#cmp-mnav .pnav-i') ? document.getElementById('cmp-mnav').getBoundingClientRect() : null;
  return { top: Math.round(body.top), h: Math.round(body.height), visible: Math.round((nav ? Math.min(nav.top, body.bottom) : body.bottom) - body.top) };
});

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(await chromium.launch());
  const allErrors = [];

  /* ───── #820・#890：箇所シートの「開く」と、本文の末尾の前／次の範囲は画面内（行き先を省略しない） ───── */
  for (const width of [390, 360, 320]) {
    const { ctx, page } = await newPage(browser, { width, height: 740 });
    await page.goto(base + '/prep/ROM/8/1-4');
    await wsReady(page);
    const nav = await page.evaluate(() => [...document.querySelectorAll('#cmp-main .cmp-range .cmp-sbtn')].map((e) => {
      e.scrollIntoView({ block: 'nearest' });
      const q = e.getBoundingClientRect(); const t = e.querySelector('.cmp-sheet-sub');
      return { l: Math.round(q.left), r: Math.round(q.right), cut: !!t && t.scrollWidth > t.clientWidth + 1 };
    }));
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(200);
    const go = await page.evaluate(() => [...document.querySelectorAll('#cmp-place [data-act="pk-go"]')].map((e) => {
      const q = e.getBoundingClientRect(); const t = e.querySelector('.cmp-sheet-sub');
      return { l: Math.round(q.left), r: Math.round(q.right), cut: !!t && t.scrollWidth > t.clientWidth + 1 };
    }));
    const r = nav.concat(go);
    check(`#820 ${width}px：「開く」と前／次の範囲が画面内（ローマ 8:1–4）`, r.length === 3 && r.every((x) => x.l >= 0 && x.r <= width && !x.cut), JSON.stringify(r));
    await ctx.close();
  }

  /* ───── K1・K2・K10・K11：新約の骨格 ───── */
  {
    const { ctx, page } = await newPage(browser, MOB);
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    const nav = await navItems(page);
    check('K1 下部ナビは3項目（#775：ホーム／読む／書き出す）', nav.map((x) => x.l).join() === 'ホーム,読む,書き出す', nav.map((x) => x.l).join());
    const cur = nav.find((x) => x.cur);
    check('K1 現在地は「読む」：aria-current・塗りのアイコン（ほかは線画）', cur && cur.id === 'text' && cur.fill && nav.filter((x) => x.fill).length === 1, JSON.stringify(nav));
    const shape = await navShape(page);
    check('K1 画面下に浮くピル（固定・左右と下に余白・角丸・半透明＋ぼかし・影）', shape.pos === 'fixed' && shape.left >= 8 && shape.right >= 8 && shape.bottom >= 8 && shape.radius >= shape.h / 2 - 1 && shape.blur && /rgba\(255, 255, 255, 0\.\d+\)/.test(shape.bg) && shape.shadow, JSON.stringify(shape));
    check('K1 選択中はカプセルの背景（非選択は背景なし）', shape.onBg && shape.onBg !== 'rgba(0, 0, 0, 0)', shape.onBg);
    check('K1 3項目の文字が切れず、横にあふれない', !shape.overflow);
    const bi = await barInfo(page);
    check('K2 上部バーは無い（#723：高さ 0・操作なし。本文は画面の上端から）', bi.h === 0 && bi.ctrls === 0, JSON.stringify(bi));
    check('K2 箇所名「ヨハネ 1:1–5」は帯の左端（#775 追加。書・章・節の select は出ていない）', bi.place === 'ヨハネ 1:1–5' && !bi.bookVisible, bi.place);
    check('K2 FishGate のロゴ・「ホーム」は無い', !bi.brand);
    check('K2 円形のアバター（頭文字）は、ナビの行の丸い「…」のメニューの中（#723）。書き出すは下部ナビへ移したのでメニューには無い（#775）', bi.more && !bi.exp && bi.av && bi.av.w === bi.av.h && bi.av.radius === '50%' && bi.av.text === 'R', JSON.stringify(bi));
    await page.click('#cmp-dockl [data-act="settings"]');
    await page.waitForTimeout(200);
    await page.click('#cmp-settings [data-act="m-acct"]');
    await page.waitForTimeout(200);
    const menu = await page.evaluate(() => { const m = document.getElementById('cmp-settings'); return { open: !m.hidden, acct: !!m.querySelector('#cmp-macct:not([hidden]) [data-acct-link]'), av: !!m.querySelector('#cmp-macct:not([hidden]) .cmp-avatar') }; });
    check('K2 「…」を押すとメニューが開き、アカウントの中にアバターとアカウントのメニュー（#723）', menu.open && menu.acct && menu.av, JSON.stringify(menu));
    await shot(page, 'm-2-menu');
    await page.keyboard.press('Escape');
    const icons = await page.evaluate(() => [...document.querySelectorAll('#cmp-dockl svg, #cmp-mnav svg, #cmp-pn .cmp-pn-band svg, .cmp-pane-h svg')].filter((s) => s.getBoundingClientRect().width > 0).map((s) => s.getAttribute('class') || ''));
    check('K11 ナビの行（#723：「…」）・下部ナビ・帯・面の見出しのアイコンはすべて同じセット（svg.fg-ico）', icons.length >= 6 && icons.every((c) => /\bfg-ico\b/.test(c)), icons.join(' / '));
    await shot(page, 'm-0-read');
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }
  /* K10：本文の表示領域（ヨハネ 1:1–51）。#880：箇所チップの帯は無い */
  {
    const { ctx, page } = await newPage(browser, MOB, { store: { prep_place_chips_v1: [] } });
    await page.goto(base + '/prep/JHN/1/1-51');
    await wsReady(page);
    const b = await bodyBox(page);
    const rowH = await page.evaluate(() => Math.round(document.querySelector('.cmp-pill-h').getBoundingClientRect().height));   /* #775：材料の1行（画面下のピルから本文の上へ移した）も除いて比べる */
    check(`K10 本文の面の本体が広がった（変更前 ${BEFORE_BODY}px。言語のタブの行 ${rowH}px を除いて比べる）`, b.h + rowH > BEFORE_BODY, `本体 ${b.h}px＋行 ${rowH}px（+${b.h + rowH - BEFORE_BODY}）`);
    check(`K10 下部ナビより上に見える本文の高さも広がった（変更前 ${BEFORE_BODY}px。行を除いて比べる）`, b.visible + rowH > BEFORE_BODY, `見える高さ ${b.visible}px＋行 ${rowH}px（+${b.visible + rowH - BEFORE_BODY}）、本体の上端 ${b.top}px`);
    console.log(`INFO  K10 実測（390×844、ヨハネ 1:1–51）：本体 ${b.h}px／下部ナビより上 ${b.visible}px／本体の上端 ${b.top}px`);
    const end = await page.evaluate(async () => {
      /* #723：比較は1節ずつのページ送り（ページごとに縦スクロール）。ページのときは、今のページを測る */
      const b0 = document.querySelector('.cmp-pane .cmp-body');
      const body = b0.classList.contains('cmp-paged') ? [...b0.querySelectorAll('.cmp-page')].find((p) => { const r = p.getBoundingClientRect(); return r.left >= -1 && r.left < innerWidth / 2; }) : b0;
      body.scrollTop = body.scrollHeight;
      await new Promise((r) => setTimeout(r, 200));
      /* 末尾までスクロールしたとき、内容が届く下端＝本体の下端−下の余白。これが下部ナビの上端より上なら、最後の節はナビに隠れない */
      const bb = body.getBoundingClientRect();
      const contentEnd = Math.round(bb.bottom - parseFloat(getComputedStyle(body).paddingBottom));
      const pill = document.querySelector('#cmp-pn');   /* #775：ナビの上にあるのは切り替えの帯 */
      return { contentEnd, bodyBottom: Math.round(bb.bottom), navTop: Math.round(pill ? pill.getBoundingClientRect().top : document.getElementById('cmp-mnav').getBoundingClientRect().top) };
    });
    check('K10 本文の末尾までスクロールすると、最後の節は下部ナビ（#775：とその上の帯）の上に見える（隠れない）', end.contentEnd <= end.navTop, JSON.stringify(end));
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }
  /* K2：プロフィール画像（読めるとき・読めないとき） */
  for (const mode of ['ok', 'fail']) {
    const { ctx, page } = await newPage(browser, MOB, { avatar: mode });
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    await page.waitForTimeout(300);
    const bi = await barInfo(page);
    if (mode === 'ok') check('K2 プロフィール画像があれば円形のアバターに画像', bi.av && /lh3\.googleusercontent\.com/.test(bi.av.img) && bi.av.imgOk, JSON.stringify(bi.av));
    else check('K2 プロフィール画像が読めなければ名前の頭文字', bi.av && !bi.av.img && bi.av.text === 'P', JSON.stringify(bi.av));
    if (mode === 'ok') await shot(page, 'm-2-avatar');
    allErrors.push(...page.errors, ...page.csp.filter((t) => !/lh3/.test(t)));
    if (page.csp.some((t) => /lh3/.test(t))) check('K2 プロフィール画像が CSP で拒まれない', false, page.csp.join(' | '));
    await ctx.close();
  }

  /* #951：PC（ホームは右上、ワークスペースは #944 から「設定」の中のアカウントの行）と、スマホのメニューの「アカウント」の行もアバター */
  {
    const faceOf = (page, sel) => page.evaluate((q) => {
      const b = document.querySelector(q); if (!b) return null;
      const r = b.getBoundingClientRect(); const img = b.querySelector('img');
      return { w: Math.round(r.width), h: Math.round(r.height), av: b.classList.contains('fg-av') || b.classList.contains('cmp-avatar-row'), text: b.textContent.trim(), img: !!img && img.naturalWidth > 0, icon: (b.querySelector('svg') || { getAttribute: () => '' }).getAttribute('class') || '' };
    }, sel);
    for (const [where, url, sel] of [['ワークスペース', '/prep/JHN/1/1-5', '#cmp-view .cmp-avatar'], ['ホーム', '/prep/home', '#dsh-menu-b']]) {
      for (const mode of ['ok', 'fail']) {
        const { ctx, page } = await newPage(browser, PC, { avatar: mode });
        await page.goto(base + url);
        if (where === 'ホーム') await page.waitForSelector('#dsh-acct:not([hidden])', { timeout: 30000 }); else await wsReady(page);
        if (where !== 'ホーム') await page.click('.cmp-side [data-act="view"]');
        await page.waitForTimeout(600);
        const f = await faceOf(page, sel), size = where === 'ホーム' ? 32 : 24;
        check(`#951 PC ${where}：アカウントの入口が${mode === 'ok' ? 'プロフィール画像' : '名前の頭文字（画像が読めない）'}`, f && f.av && f.w === size && f.h === size && (mode === 'ok' ? f.img : f.text === 'P' && !f.img), JSON.stringify(f));
        await shot(page, `pc-avatar-${where === 'ホーム' ? 'home' : 'ws'}-${mode}`);
        allErrors.push(...page.errors, ...page.csp.filter((t) => !/lh3/.test(t)));
        await ctx.close();
      }
    }
    const { ctx, page } = await newPage(browser, MOB, { avatar: 'ok' });
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    await page.click('#cmp-dockl [data-act="settings"]');
    await page.waitForTimeout(500);
    const row = await faceOf(page, '#cmp-settings [data-act="m-acct"] > .cmp-avatar-row');
    check('#951 スマホ：メニューの「アカウント」の行のアイコンがプロフィール画像', row && row.img && row.w === 22 && row.h === 22, JSON.stringify(row));
    await shot(page, 'm-avatar-menu');
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K3：箇所シート ───── */
  {
    const { ctx, page } = await newPage(browser, MOB);
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(200);
    const sh = await page.evaluate(() => {
      const s = document.getElementById('cmp-place');
      const vis = (id) => { const e = document.getElementById(id) || document.querySelector(id); return !!e && e.offsetParent !== null; };
      return { open: !s.hidden, book: vis('cmp-pk-book'), ch: vis('cmp-pk-ch'), v: vis('cmp-pk-v'), steps: [...document.querySelectorAll('#cmp-pk-steps .cmp-pk-step')].map((e) => e.textContent).join('|'), go: vis('#cmp-place [data-act="pk-go"]'), nav: document.querySelectorAll('#cmp-place [data-act="prev"], #cmp-place [data-act="next"]').length, body: document.querySelectorAll('#cmp-main .cmp-range .cmp-nav').length, sel: !!document.getElementById('cmp-book'), exp: document.querySelector('[data-act="place"]').getAttribute('aria-expanded') };
    });
    check('K3 箇所名を押すと箇所シート（［書｜章｜節］で切り替え、開くと章の面・開く。前／次の範囲は本文の末尾。ドロップダウンは無い）', sh.open && !sh.book && sh.ch && !sh.v && sh.steps === 'ヨハネ|1章|1–5節' && sh.go && sh.nav === 0 && sh.body === 2 && !sh.sel && sh.exp === 'true', JSON.stringify(sh));
    /* 格子の寸法（項目 44px 以上・文字 14.4px 以上、5列・正方形）と、シートが下部ナビに隠れないこと */
    const dim = await page.evaluate(() => {
      const items = [...document.querySelectorAll('#cmp-place .cmp-pk-i')].filter((e) => e.getClientRects().length);
      const c = document.getElementById('cmp-pk-ch'); const cells = items.filter((e) => c.contains(e)).map((e) => e.getBoundingClientRect());
      const grid = { cols: new Set(cells.map((r) => Math.round(r.left))).size, square: cells.every((r) => Math.abs(r.width - r.height) < 1), scroll: getComputedStyle(c).overflowY };
      const go = document.querySelector('#cmp-place [data-act="pk-go"]').getBoundingClientRect();
      const hitGo = document.elementFromPoint(go.left + go.width / 2, go.top + go.height / 2);
      return { minH: Math.min(...items.map((e) => e.getBoundingClientRect().height)), fs: Math.min(...items.map((e) => parseFloat(getComputedStyle(e).fontSize))), grid,
        go: !!(hitGo && hitGo.closest('[data-act="pk-go"]')), goB: Math.round(go.bottom), h: innerHeight,
        nav: getComputedStyle(document.getElementById('cmp-mnav')).visibility, goTxt: document.querySelector('#cmp-place [data-act="pk-go"]').textContent };
    });
    check('K3 章は5列・正方形の格子で縦にスクロール。項目 44px 以上・文字 14.4px 以上', dim.minH >= 44 && dim.fs >= 14.4 && dim.grid.cols === 5 && dim.grid.square && dim.grid.scroll === 'auto', JSON.stringify(dim));
    check('K3 シートは下部ナビに隠れない（開くが押せる位置にあり、画面内。ナビはシートの間は隠れる）', dim.go && dim.goB <= dim.h && dim.nav === 'hidden', JSON.stringify(dim));
    check('K3 開いたときは今の箇所が選ばれている（ヨハネ 1:1–5 を開く）', dim.goTxt === 'ヨハネ 1:1–5 を開く', dim.goTxt);
    const pk = (page) => page.evaluate(() => ({ path: location.pathname, open: !document.getElementById('cmp-place').hidden, place: document.querySelector('.cmp-place-t').textContent, go: document.querySelector('#cmp-place [data-act="pk-go"]').textContent,
      on: { book: [...document.querySelectorAll('#cmp-pk-book .cmp-pk-i.on')].map((e) => e.dataset.v).join(), ch: [...document.querySelectorAll('#cmp-pk-ch .cmp-pk-i.on')].map((e) => e.dataset.v).join(), v: [...document.querySelectorAll('#cmp-pk-v .cmp-pk-i.on')].map((e) => e.dataset.v).join() }, nCh: document.querySelectorAll('#cmp-pk-ch .cmp-pk-i').length }));
    await page.click('#cmp-pk-steps [data-v="book"]');
    await page.click('#cmp-pk-book [data-v="ROM"]');
    await page.waitForTimeout(600);
    let st = await pk(page);
    check('K3 書を押すと章の格子が替わるだけ（まだ移らない・シートは開いたまま・節は章全体）', st.path === '/prep/JHN/1/1-5' && st.open && st.on.book === 'ROM' && st.on.ch === '1' && st.nCh === 16 && st.on.v === '' && st.go === 'ローマ 1章を開く', JSON.stringify(st));
    await page.click('#cmp-pk-ch [data-v="3"]');
    await page.waitForFunction(() => document.querySelectorAll('#cmp-pk-v .cmp-pk-i').length > 20, null, { timeout: 10000 }).catch(() => {});
    await page.click('#cmp-pk-v [data-v="21"]');
    st = await pk(page);
    check('K3 節を1回押すと1節（ローマ 3:21）', st.path === '/prep/JHN/1/1-5' && st.open && st.on.ch === '3' && st.on.v === '21' && st.go === 'ローマ 3:21 を開く', JSON.stringify(st));
    await page.click('#cmp-pk-v [data-v="26"]');
    st = await pk(page);
    check('K3 続けて別の節を押すと範囲（ローマ 3:21–26）', st.on.v === '21,22,23,24,25,26' && st.go === 'ローマ 3:21–26 を開く' && st.open, JSON.stringify(st));
    await page.click('#cmp-place [data-act="pk-go"]');
    await wsReady(page);
    st = await pk(page);
    check('K3 「開く」でその範囲へ移り、シートは閉じる（ローマ 3:21–26）', st.path === '/prep/ROM/3/21-26' && st.place === 'ローマ 3:21–26' && !st.open, JSON.stringify(st));
    /* 1節だけ（範囲の後に押すと新しい1節から） */
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(200);
    await page.click('#cmp-pk-steps [data-v="v"]');
    await page.click('#cmp-pk-v [data-v="23"]');
    st = await pk(page);
    check('K3 範囲ができた後に節を押すと、新しい1節から（ローマ 3:23）', st.on.v === '23' && st.go === 'ローマ 3:23 を開く', JSON.stringify(st));
    await page.click('#cmp-place [data-act="pk-go"]');
    await wsReady(page);
    st = await page.evaluate(() => ({ ref: window.__compare.state.ref, open: !document.getElementById('cmp-place').hidden, place: document.querySelector('.cmp-place-t').textContent }));
    check('K3 1節だけでも開ける（ローマ 3:23）', st.ref.book === 'ROM' && st.ref.ch === 3 && st.ref.from === 23 && st.ref.to === 23 && !st.open && st.place === 'ローマ 3:23', JSON.stringify(st));
    /* 節を選ばない＝章全体 */
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(200);
    await page.click('#cmp-pk-ch [data-v="2"]');
    await page.waitForTimeout(300);
    await page.click('#cmp-place [data-act="pk-go"]');
    await wsReady(page);
    st = await page.evaluate(() => ({ ref: window.__compare.state.ref, path: location.pathname, last: window.__compare.state.chapterVerses.slice(-1)[0] }));
    check('K3 節を選ばずに開くと章全体（ローマ 2章）', st.ref.ch === 2 && st.ref.from === 1 && st.ref.to === st.last && st.path === '/prep/ROM/2', JSON.stringify(st));
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(200);
    await page.click('#cmp-pk-ch [data-v="3"]');
    await page.waitForTimeout(300);
    await page.click('#cmp-pk-v [data-v="21"]');
    await page.click('#cmp-pk-v [data-v="26"]');
    await page.click('#cmp-place [data-act="pk-go"]');
    await wsReady(page);
    await page.click('#cmp-main .cmp-range [data-act="next"]');
    await wsReady(page);
    st = await page.evaluate(() => ({ path: location.pathname, open: !document.getElementById('cmp-place').hidden }));
    check('K3 本文の末尾の「次の範囲」で移る', st.path !== '/prep/ROM/3/21-26' && /^\/prep\/ROM\//.test(st.path) && !st.open, JSON.stringify(st));
    await page.click('#cmp-main .cmp-range [data-act="prev"]');
    await wsReady(page);
    st = await page.evaluate(() => ({ path: location.pathname, open: !document.getElementById('cmp-place').hidden }));
    check('K3 本文の末尾の「前の範囲」でも移る', st.path !== '/prep/ROM/3/26-31' && /^\/prep\/ROM\/3\//.test(st.path) && !st.open, JSON.stringify(st));
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check('K3 Esc でシートを閉じる', await page.evaluate(() => document.getElementById('cmp-place').hidden));
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(150);
    await page.mouse.click(195, 60);   /* 背景（シートの上の暗い所） */
    await page.waitForTimeout(150);
    check('K3 背景を押すとシートを閉じる（本文の語は選ばれない）', await page.evaluate(() => document.getElementById('cmp-place').hidden && !window.__compare.state.selVid));
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K4：材料の1行 ───── */
  {
    const { ctx, page } = await newPage(browser, MOB, { store: { compare_texts_v2: { 'JHN.1': { set: ['新改訳2017'], entries: [{ label: '新改訳2017', verses: { 1: '初めにことばがあった。', 2: 'この方は、初めに神とともにおられた。' } }] } } } });
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    const head = await page.evaluate(() => {
      const h = document.querySelector('.cmp-pane-h');
      return { mat: (h.querySelector('.cmp-mat-b') || { getAttribute: () => '' }).getAttribute('aria-label') || '', seg: [...h.querySelectorAll('.cmp-seg .cmp-rtab')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('|'), h: Math.round(h.getBoundingClientRect().height), sel: !!h.querySelector('select') };
    });
    check('K4 本文の直上は1行：［言語のタブ｜＋］（「＋」の名前は「読むもの…」。#876。select は出さない。#775：［本文｜1節ずつ］は帯の「比較」へ）', /^読むもの/.test(head.mat) && head.seg === '' && head.h <= 53 && !head.sel, JSON.stringify(head));
    await page.click('.cmp-mat-b');
    await page.waitForTimeout(200);
    const rs = await page.evaluate(() => {
      const m = document.querySelector('.cmp-pane-h .cmp-tmenu');
      return { open: !m.hidden, radios: [...m.querySelectorAll('input[name="cmp-read"]')].map((x) => x.value), mgr: !!m.querySelector('[data-act="mine-mgr"]'), role: !!m.querySelector('[data-act="role-open"]'), bottom: Math.round(window.innerHeight - m.getBoundingClientRect().bottom) };
    });
    /* #725：スマホの材料の一覧には、公開側で休眠している訳（Karl XII・RVR1909）を出さない */
    const trs = await page.evaluate(() => window.CompareData.TRANSLATIONS.map((t) => 'tr:' + t.code).filter((k) => !['tr:KARLXII1873', 'tr:RVR1909'].includes(k)));
    const want = ['greek', 'wo', 'da', ...trs, 'mine:新改訳2017'];
    check('K4 「読む」の材料シート：現行の選択肢（原文3・各翻訳・取り込んだ訳）がすべて選べ、取り込みの入口は無い（#771：記録タブだけ）', rs.open && want.every((k) => rs.radios.includes(k)) && rs.radios.length === want.length && !rs.mgr && rs.bottom === 0, JSON.stringify(rs));
    const rk = await page.evaluate(() => !!window._roleReadingAvailableFor('JHN', 1));
    check('K4 「語の役割で読む」の入口は、公開されている章ではシートの中にある（無い章では出さない。PC と同じ）', rs.role === rk, `公開=${rk} 入口=${rs.role}`);
    await shot(page, 'm-4-mat-read-sheet');
    await page.click('input[name="cmp-read"][value="tr:JA1955"]');
    await wsReady(page);
    let mat = await page.evaluate(() => ({ name: document.querySelector('.cmp-ltab.is-cur .cmp-ltab-n').textContent.trim(), read: window.__compare.readNow(), open: !document.querySelector('.cmp-pane-h .cmp-tmenu').hidden }));
    check('K4 選ぶと今のタブ（#869）が替わり、シートは閉じる（口語訳）', mat.read === 'tr:JA1955' && /口語訳/.test(mat.name) && !mat.open, JSON.stringify(mat));
    await page.click('.cmp-mat-b');
    await page.click('input[name="cmp-read"][value="mine:新改訳2017"]');
    await wsReady(page);
    mat = await page.evaluate(() => ({ name: document.querySelector('.cmp-ltab.is-cur .cmp-ltab-n').textContent.trim(), read: window.__compare.readNow() }));
    check('K4 取り込んだ訳も選べる（新改訳2017）', mat.read === 'mine:新改訳2017' && mat.name === '新改訳2017', JSON.stringify(mat));
    /* 比較 */
    await openTab(page, 'cmp');
    await wsReady(page);
    /* #723：比較は1節ずつのページ送り。#775：「比較する翻訳（n）」はパネルの「比較」の見出しから材料シートを開く。各ページの見出しには出さない */
    const matsOpen = () => page.click('#cmp-pn .cmp-pane-h .cmp-mat-b');
    const matsLabel = () => page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-pane-h .cmp-mat-b'); const t = b && b.querySelector('.cmp-mat-c'); return t && getComputedStyle(b).display !== 'none' ? t.textContent.trim() : ''; });
    check('K4 比較：パネルの見出しに「比較する翻訳（n）」、ページの見出しには出さない（#775）', /^比較する翻訳（\d+）$/.test(await matsLabel()) && await page.evaluate(() => document.querySelectorAll('.cmp-page-h [data-act="mats-open"], .cmp-page-mats').length === 0));
    await matsOpen();
    await page.waitForTimeout(200);
    const cs = await page.evaluate(() => {
      const m = document.querySelector('#cmp-pn .cmp-pane-h .cmp-tmenu');
      return { open: !m.hidden, boxes: [...m.querySelectorAll('input[name="cmp-mat"]')].map((x) => x.value), all: !!m.querySelector('[data-act="mats-all-tr"]'), mgr: !!m.querySelector('[data-act="mine-mgr"]') };
    });
    check('K4 「比較」の材料シート：比較する翻訳（ギリシャ語・語順・文の構造・各翻訳・取り込んだ訳）と「訳文をすべて選ぶ」', cs.open && ['greek', 'wo', 'da', ...trs, 'mine:新改訳2017'].every((k) => cs.boxes.includes(k)) && cs.all && !cs.mgr, JSON.stringify(cs));
    check('K4 スマホの材料の一覧に休眠の訳（Karl XII・RVR1909）は出ない（#725）', !rs.radios.some((k) => /KARLXII|RVR/.test(k)) && !cs.boxes.some((k) => /KARLXII|RVR/.test(k)), JSON.stringify({ r: rs.radios, c: cs.boxes }));
    await shot(page, 'm-4-mat-compare-sheet');
    const before = await page.evaluate(() => window.__compare.orderedMats().length);
    await page.click('input[name="cmp-mat"][value="wo"]');
    await page.waitForTimeout(500);
    mat = await page.evaluate(() => ({ open: !document.querySelector('#cmp-pn .cmp-pane-h .cmp-tmenu').hidden, mats: window.__compare.orderedMats() }));
    const lab = await matsLabel();
    check('K4 比べるものを選んでもシートは開いたまま、ページの見出しの数が追随する（「比較する翻訳（n）」）', mat.open && mat.mats.includes('wo') && lab === `比較する翻訳（${before + 1}）`, JSON.stringify({ before, after: mat, lab }));
    await page.click('#cmp-pn .cmp-pane-h .cmp-sheet-h [data-act="sheet-close"]');
    await page.waitForTimeout(150);
    check('K4 シートの「×」で閉じる', await page.evaluate(() => document.querySelector('#cmp-pn .cmp-pane-h .cmp-tmenu').hidden));
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K5・K6・K7：語のカードと語の詳細 ───── */
  {
    const { ctx, page } = await newPage(browser, MOB);
    await page.goto(base + '/prep/JHN/1/1-51');
    await wsReady(page);
    await openTab(page, 'cmp'); await wsReady(page);
    /* 4節を面の上端まで送ってから、4節の最初の語を押す（戻ったときの本文の位置の確認のため） */
    /* #723：スマホの比較は1節ずつのページ送り。4節のページへ送る（節は見出しの「1:4」） */
    for (let i = 0; i < 3; i++) { await page.click('.cmp-pill-h [data-act="pg-next"]'); await page.waitForTimeout(250); }
    await page.waitForTimeout(400);
    const v4 = await page.evaluate(() => window.__compare.state.range.find((t) => Number(t.verse) === 4).verseId);
    await page.waitForTimeout(200);
    const pg0 = await page.evaluate(() => (document.querySelector('.cmp-pill-h .cmp-pg-n') || {}).textContent || '');
    await tapWord(page, v4);
    await dictReady(page);
    const order = await page.evaluate(() => {
      const w = document.querySelector('#cmp-pn .cmp-card.is-open');
      const y = (q) => { const e = w.querySelector(q); return e ? Math.round(e.getBoundingClientRect().top) : null; };
      return { gk: y('.cmp-card-gk'), sense: y('.cmp-sense, .cmp-fb'), acts: y('.cmp-card-a'), rec: w.querySelectorAll('.cmp-coll-add').length, top: document.querySelectorAll('#cmp-pn [data-pnrec]').length, fab: [...document.querySelectorAll('.cmp-memofab')].map((b) => b.textContent).join('|') };
    });
    check('K5 辞書のカード：表層形 → この箇所での意味 → 操作の順（#776：語のカードは無くなった）', order.gk < order.sense && order.sense < order.acts, JSON.stringify(order));
    check('K5（#947） パネルに記録の入口は無く、メモの入口は下端の「この語にメモ」1つ', order.rec === 0 && order.top === 0 && order.fab === 'この語にメモ', JSON.stringify(order));
    await shot(page, 'm-5-read-card');
    const pre = await page.evaluate((pg) => ({ unit: window.__compare.visibleUnits()[0], top: document.querySelector('#cmp-main > .cmp-pane .cmp-body').scrollTop, pg, sel: window.__compare.state.selVid }), pg0);
    const wd = await page.evaluate(() => {
      const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none';
      const open = document.querySelector('#cmp-pn .cmp-card.is-open');
      return { base: window.__compare.visibleUnits()[0], unit: (document.querySelector('#cmp-pn .cmp-pane') || { dataset: {} }).dataset.unit, on: (document.querySelector('#cmp-pn .cmp-pn-b.on') || { dataset: {} }).dataset.pn, nav: vis(document.getElementById('cmp-mnav')), open: open ? open.dataset.vid : '', tabs: [...document.querySelectorAll('.cmp-itab')].map((b) => b.textContent.trim()).join('|') };
    });
    check('K6 語を押すとパネルの「辞書」が開く（#775：全画面の詳細はやめた。本文と下部ナビは見えたまま）', wd.base === 'read' && wd.unit === 'dict' && wd.on === 'dict' && wd.nav, JSON.stringify(wd));
    check('K6 選んだ語（4節の最初の語）の語義が開いている。タブは無い（#899）', wd.open === pre.sel && wd.tabs === '', JSON.stringify(wd));
    await shot(page, 'm-6-word-detail');
    const dist = await page.evaluate(() => ({ unit: document.querySelector('#cmp-pn .cmp-pane').dataset.unit, on: document.querySelector('#cmp-pn .cmp-pn-b.on').dataset.pn, use: document.querySelectorAll('#cmp-pn .cmp-use, #cmp-pn .cmp-gc').length, more: document.querySelectorAll('#cmp-pn .cmp-card.is-open [data-word="open"]').length }));
    check('K6 用例の4つは辞書の中に出さず、「もう少し見る」1つから開く（#899→#922）', dist.on === 'dict' && dist.unit === 'dict' && dist.use === 0 && dist.more === 1, JSON.stringify(dist));
    await closeTab(page);
    await wsReady(page);
    await page.waitForTimeout(400);
    const post = await page.evaluate(() => ({ unit: window.__compare.visibleUnits()[0], top: document.querySelector('#cmp-main > .cmp-pane .cmp-body').scrollTop, sel: window.__compare.state.selVid }));
    check('K6 パネルを閉じると本文・語の選択・本文の位置は元のまま', post.unit === pre.unit && post.sel === pre.sel && post.top === pre.top, JSON.stringify({ pre, post }));
    await openTab(page, 'cmp'); await wsReady(page);
    const pgBack = await page.evaluate(() => (document.querySelector('#cmp-pn .cmp-pg-n') || {}).textContent || '');
    check('K6 比較を開き直すと同じ節のページ（1:4）', pre.pg === '1:4' && pgBack === pre.pg, `${pre.pg} → ${pgBack}`);
    await closeTab(page);
    /* K7：語を選んでいないとき */
    await page.evaluate(() => window.__compare.selectVerse(4));
    await page.waitForTimeout(200);
    await page.evaluate(() => { const k = 'compare_config_v1'; const c = JSON.parse(localStorage.getItem(k) || '{}'); c.m = Object.assign({}, c.m, { lane: 'dict' }); localStorage.setItem(k, JSON.stringify(c)); });
    await page.reload();
    await wsReady(page);
    const k7a = await page.evaluate(() => ({ unit: window.__compare.visibleUnits()[0], wd: document.getElementById('cmp-root').classList.contains('has-pn') }));
    check('K7 保存済みの構成が語の面でも、開き直すと本文（語の詳細は開かない）', k7a.unit === 'read' && !k7a.wd, JSON.stringify(k7a));
    await page.goto(base + '/prep/JHN/1/1-5#m=word');
    await wsReady(page);
    const k7b = await page.evaluate(() => ({ unit: window.__compare.visibleUnits()[0], wd: document.getElementById('cmp-root').classList.contains('has-pn') }));
    check('K7 古いリンクの #m=word でも本文（語の詳細は開かない）', k7b.unit === 'read' && !k7b.wd, JSON.stringify(k7b));
    /* 記録の面 */
    await openCollected(page);
    await wsReady(page);
    const rec = await page.evaluate(() => ({ unit: window.__compare.visibleUnits()[0], cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset.pnav }));
    check('K1 「書き出す」の「記録を開く」で記録の面、現在地は書き出す（#775）', rec.unit === 'collected' && rec.cur === 'export', JSON.stringify(rec));
    await shot(page, 'm-7-record');
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K8：説明文は初回のみ ───── */
  {
    const { ctx, page } = await newPage(browser, MOB, { keepHints: true });
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    const first = await page.evaluate(() => { const h = document.getElementById('cmp-hint'); return !h.hidden && h.dataset.kind; });
    check('K8 初回は順路の案内が出る', first === 'flow', String(first));
    await shot(page, 'm-8-first-hint');
    await page.reload();
    await wsReady(page);
    const second = await page.evaluate(() => { const h = document.getElementById('cmp-hint'); return h.hidden ? '' : h.dataset.kind + ':' + h.textContent.trim(); });
    check('K8 開き直すと案内は出ない（閉じなくても。#771：取り込みの案内の帯も無い）', second === '', second);
    await page.reload();
    await wsReady(page);
    const third = await page.evaluate(() => { const h = document.getElementById('cmp-hint'); return h.hidden ? '' : h.dataset.kind; });
    check('K8 3回目にも何も出ない', third === '', third);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K9：旧約（申命記・赤版） ───── */
  {
    const { ctx, page } = await newPage(browser, MOB, { red: true, keepHints: true });
    await page.evaluate(() => 0).catch(() => {});
    await page.goto(base + '/prep/DEU/6/4-9');
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('.red-w'), null, { timeout: 20000 }).catch(() => {});
    const nav = await navItems(page);
    check('K9 旧約でも下部ナビは3項目、押せないものは無い（#720：記録も押せる）', nav.map((x) => x.l).join() === 'ホーム,読む,書き出す' && nav.every((x) => !x.off), JSON.stringify(nav));
    const bi = await barInfo(page);
    check('K9 旧約でも上部バーは無く（#723）、箇所名は帯の左端（申命記 6:4–9。#775 追加）', bi.h === 0 && bi.ctrls === 0 && bi.place === '申命記 6:4–9', JSON.stringify(bi));
    const head = await page.evaluate(() => { const h = document.querySelector('.cmp-pane-h'); return { mat: (h.querySelector('.cmp-ltab.is-cur .cmp-ltab-n') || {}).textContent || '', seg: [...h.querySelectorAll('.cmp-seg .cmp-rtab')].map((b) => b.textContent).join('|') }; });
    check('K9 旧約の見出しも1行（言語のタブ。いまはヘブライ語。#869）', /ヘブライ語/.test(head.mat) && head.seg === '', JSON.stringify(head));
    const note1 = await page.evaluate(() => !!document.querySelector('.red-note'));
    check('K9 ヘブライ語の注記（節番号の決まり）は初回は出る', note1);
    await shot(page, 'm-9-ot-heb');
    await openCollected(page);   /* #720：旧約でも記録の面が開く（#716・#718 の理由の知らせは外した） */
    await page.waitForTimeout(300);
    const toast = await page.evaluate(() => ({ t: (document.querySelector('.cmp-toast') || {}).textContent || '', panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join() }));
    check('K9 旧約でも「記録を開く」で記録の面が開く・理由の知らせは出ない（#720）', toast.panes === 'collected' && !/まだ使えません/.test(toast.t), JSON.stringify(toast));
    await page.click('#cmp-mnav [data-pnav="text"]', { force: true });   /* 以降の材料シートの確認のため、読むへ戻る */
    await page.waitForTimeout(300);
    await page.click('.cmp-mat-b');
    await page.waitForTimeout(200);
    const radios = await page.$$eval('.cmp-pane-h .cmp-tmenu input[name="cmp-otread"]', (xs) => xs.map((x) => x.value));
    check('K9 旧約の「読む」の材料シート：ヘブライ語・自分の訳文', radios.includes('heb') && radios.includes('mine'), radios.join());
    await page.keyboard.press('Escape');
    await openTab(page, 'cmp');
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('.cmp-heb-row .red-w'), null, { timeout: 20000 }).catch(() => {});
    const ov = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth > document.documentElement.clientWidth, head: (() => { const h = document.querySelector('#cmp-pn .cmp-pane-h'); return h.scrollWidth > h.clientWidth + 1; })(), mat: (document.querySelector('.cmp-mat-b') || {}).textContent || '' }));
    check('K9 ヘブライ語の比較の面でも横にあふれない', !ov.doc && !ov.head, JSON.stringify(ov));
    await shot(page, 'm-9-ot-compare');
    await page.reload();
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('.red-w'), null, { timeout: 20000 }).catch(() => {});
    const note2 = await page.evaluate(() => !!document.querySelector('.red-note'));
    check('K9 開き直すとヘブライ語の注記は出ない（初回のみ）', !note2);
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K12：PC 幅は従来どおり ───── */
  {
    const { ctx, page } = await newPage(browser, PC);
    await page.goto(base + '/prep/JHN/1/1-5');
    await wsReady(page);
    const pc = await page.evaluate(() => ({
      brand: !!document.querySelector('.cmp-side .cmp-brand'), book: !!document.querySelector('#cmp-bar .cmp-bar-place .cmp-barplace') && !document.querySelector('#cmp-bar select'), search: document.querySelectorAll('#cmp-bar .cmp-look-b').length === 0 && !document.querySelector('#cmp-bar [data-act="search"]'),
      exp: !!document.querySelector('#cmp-bar .cmp-btn-primary[data-act="export"]'), placeB: !!document.querySelector('.cmp-place-b'), matB: !!document.querySelector('.cmp-mat-b'), sheet: !!document.querySelector('.cmp-sheet:not([hidden])'),
      rtab: [...document.querySelectorAll('.cmp-pane[data-insp] .cmp-itab')].map((b) => b.textContent.trim()).join('|'), nav: document.getElementById('cmp-mnav').innerHTML === '', wd: document.getElementById('cmp-root').classList.contains('is-wd'),
    }));
    check('K12 PC 幅は上部バー（箇所名1つ・黒い書き出す）と左の面の FishGate（#941）と、右の面のタブ［比較｜関連｜辞書］（#901）。スマホの部品は無い', pc.brand && pc.book && pc.search && pc.exp && !pc.placeB && !pc.matB && !pc.sheet && pc.rtab === '比較|関連|辞書' && pc.nav && !pc.wd, JSON.stringify(pc));
    await tapWord(page, LOGOS);
    await page.waitForTimeout(600);
    const pcw = await page.evaluate(() => ({ insp: window.__compare.inspector(), card: !!document.getElementById('cmp-pn') }));
    check('K12 PC 幅で語を押すと右の面の語義（カード・詳細は出ない）', pcw.insp.tab === 'dict' && pcw.insp.idx >= 0 && !pcw.card, JSON.stringify(pcw));
    await shot(page, 'pc-0-unchanged');
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  /* ───── K13：ダッシュボード（ホーム） ───── */
  {
    const { ctx, page } = await newPage(browser, MOB, { store: { prep_last_place_v1: '/prep/JHN/1/1-5' } });
    await page.goto(base + '/prep/home');
    await page.waitForFunction(() => document.querySelector('#dsh-cont'), null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(800);
    const find = await page.evaluate(() => { const r = document.getElementById('dsh-find').getBoundingClientRect(); const k = document.getElementById('dsh-dock'); return { nav: document.querySelectorAll('.pnav').length, pos: getComputedStyle(k).position, bottom: Math.round(innerHeight - k.getBoundingClientRect().bottom), inside: k.contains(document.getElementById('dsh-find')) && r.bottom <= innerHeight }; });
    check('K13 ホームに下部ナビは無く、箇所の入力が画面下に固定（#840）', find.nav === 0 && find.pos === 'fixed' && find.bottom === 0 && find.inside, JSON.stringify(find));
    const dav = await page.evaluate(() => {
      const b = document.getElementById('dsh-menu-b'); const r = b.getBoundingClientRect();
      const ico = document.querySelector('#dsh-find svg');
      return { w: Math.round(r.width), h: Math.round(r.height), radius: getComputedStyle(b).borderTopLeftRadius, text: b.textContent.trim(), bg: getComputedStyle(b).backgroundColor, findIco: ico ? ico.getAttribute('class') : '' };
    });
    check('K13 ダッシュボードも右上は円形のアバター（頭文字）、入力欄の虫眼鏡は共通のアイコン（K2・K11 と同じ）', dav.w === 32 && dav.h === 32 && dav.radius === '50%' && dav.text === 'R' && /\bfg-ico\b/.test(dav.findIco), JSON.stringify(dav));
    await shot(page, 'm-10-home');
    allErrors.push(...page.errors, ...page.csp);
    await ctx.close();
  }

  check('ページのエラー・CSP の拒否なし', allErrors.length === 0, allErrors.slice(0, 5).join(' | '));
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
