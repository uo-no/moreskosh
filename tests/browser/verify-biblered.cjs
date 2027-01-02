#!/usr/bin/env node
/**
 * verify-biblered.cjs — BibleRed の公開画面（/biblered）と、BibleGreen の箇所選択からの行き来（キュー #988）の検証
 *
 * /api/biblered/* は public/_worker.js をそのまま通し、Supabase の応答だけを模擬する（実プロジェクトには接続しない）。中身は配置するファイルと同じ（lib/red-dist.cjs）。
 *   A. 未ログイン：39書それぞれ1章が読め、Supabase への通信が無い
 *   B. 行き来：PC のサイドメニュー・スマホの箇所選択の旧約 → BibleRed の同じ箇所。戻る・進む。新約 → BibleGreen
 *   C. BibleRed の中の章の移動と戻る・進む、節の選択、範囲外、失敗と再読み込み、案内文が出ないこと
 *   D. 色：見出し・ボタン・選択中が赤で、コントラストが足りる。黄色が無い
 *   E. 語の詳細（照合済み・下書き・候補の印）。PC・スマホ幅で横にはみ出さない。未ログイン・ログイン済みで同じ
 *   F. 英語の画面には旧約の選択を出さない（これまでどおり）
 *   H. 文の構造（#989）：節番号・語から木が出る。選んだ語の印と道筋。申命記・詩篇、深い木、表題・離れた語の断り、木の無い古いデータ。PC・スマホ幅
 *   I. ケティヴ／ケレと母音記号の切替（#991）：印・詳細・結び付いていない違い、オン・オフが端末に残る、kq の無い古いデータ。PC・スマホ幅
 *   J. 骨格が BibleGreen と同じ（#1001）：PC は上の帯の高さ・線、スマホは下部バーの位置・高さ、案内の一文の出し分け、消したもの。320〜1400px
 *   G. 七十人訳との相互の渡し（#995）：同じ箇所（番号の読み替え）、戻る、題、横にはみ出さない。PC・スマホ幅、未ログイン
 * 実行：node tests/browser/verify-biblered.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInContext } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { BOOKS, chapter, object } = require('./lib/red-dist.cjs');
const SHOTS = process.env.SHOTS || '';
const PC = { width: 1400, height: 900 }, PHONE = { width: 390, height: 844 };
let ng = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hue = ([r, g, b]) => { const M = Math.max(r, g, b), m = Math.min(r, g, b); if (M - m < 12) return null; const h = M === r ? ((g - b) / (M - m)) % 6 : M === g ? (b - r) / (M - m) + 2 : (r - g) / (M - m) + 4; return (h * 60 + 360) % 360; };

(async () => {
  const worker = (await import('../../public/_worker.js')).default;
  const realFetch = globalThis.fetch;
  let down = false;
  globalThis.fetch = async (u, i) => {
    const m = /\/storage\/v1\/object\/red-edition\/(.+)$/.exec(String(u));
    if (!m) return realFetch(u, i);
    if (down) return new Response('', { status: 500 });
    const t = object(m[1]);
    return t ? new Response(t) : new Response('{"error":"not_found"}', { status: 400 });
  };
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  async function open(viewport, { login, lang } = {}) {
    const ctx = await browser.newContext({ viewport, hasTouch: viewport === PHONE, isMobile: viewport === PHONE, serviceWorkers: 'block', locale: 'ja-JP' });
    if (login) await signInContext(ctx);
    const errors = [], outside = [];
    await ctx.route('**/api/biblered/**', async (route) => {
      const q = route.request();
      const r = await worker.fetch(new Request(q.url(), { method: q.method() }), { SUPABASE_SERVICE_ROLE_KEY: 'k', ASSETS: {} }, { waitUntil() {} });
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    if (lang) await ctx.addInitScript((l) => { try { localStorage.setItem('ui_lang', l); } catch (_) {} }, lang);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (q) => { if (!q.url().startsWith(base) && !/^(data|blob):/.test(q.url())) outside.push(q.url()); });
    return { ctx, page, errors, outside };
  }
  const at = (page) => new URL(page.url()).pathname;
  const ready = (page, h) => page.waitForFunction((x) => document.querySelector('#br-h1')?.textContent === x && document.querySelector('.red-w'), h);
  const green = async (page, p) => { await page.goto(base + p); await page.waitForFunction(() => document.querySelector('#bible-text-area')?.innerText.length > 200 && !document.body.classList.contains('app-first-load')); };
  const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, name + '.png') }) : null);
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  /* A */
  {
    const { ctx, page, errors, outside } = await open(PC);
    const bad = [];
    for (const b of Object.keys(BOOKS)) {
      const c = BOOKS[b];
      await page.goto(`${base}/biblered/${b}/${c}`);
      await page.waitForSelector('.red-w').catch(() => {});
      const words = await page.locator('.red-w').count();
      const want = chapter(b, c).verses.reduce((s, v) => s + v.words.filter((w) => w.m.some((m) => !m.e && m.t)).length, 0);
      if (words !== want) bad.push([b, c, words, want]);
    }
    check('A 未ログインで39書（各書の最後の章）の全部の語が出る', !bad.length, bad);
    check('A 外（Supabase を含む）への通信が無い・エラーが無い', !outside.length && !errors.length, [outside.slice(0, 3), errors]);
    check('A 検索エンジンに出さない指定がある（#993 の後に外す）', await page.locator('meta[name="robots"][content="noindex"]').count() === 1);
    await ctx.close();
  }
  /* B PC（未ログイン・ログイン済み） */
  for (const login of [false, true]) {
    const who = login ? 'ログイン済み' : '未ログイン';
    const { ctx, page, errors } = await open(PC, { login });
    await green(page, '/ROM/8');
    if (!await page.locator('#sb-ot-row').isVisible()) await page.evaluate(() => _openSidebar());
    await page.locator('#sb-ot-row').click();
    if (!login) await shot(page, 'green-pc-ot');
    await page.locator('#sb-book-list .sb-row', { hasText: '申命記' }).click();
    await page.locator('#sb-ch-grid .sb-ch-btn', { hasText: /^6$/ }).click();
    await ready(page, '申命記 6章');
    check(`B PC・${who}：旧約の申命記6章 → /biblered/DEU/6`, at(page) === '/biblered/DEU/6', at(page));
    check(`B PC・${who}：初回の案内は出ない・記録もしない`, await page.locator('#br-intro').count() === 0 && await page.evaluate(() => localStorage.getItem('biblered_intro_seen')) === null);
    await page.goBack(); await page.waitForFunction(() => document.querySelector('#bible-text-area')?.innerText.length > 200);
    check(`B PC・${who}：戻る1回で元の箇所（ローマ8章）`, at(page) === '/ROM/8', at(page));
    await page.goForward(); await ready(page, '申命記 6章');
    check(`B PC・${who}：進むで BibleRed に戻る`, at(page) === '/biblered/DEU/6');
    await page.locator('#br-place').click();
    await page.locator('#br-pick [data-section="nt"]').click();
    await page.locator('#br-pick [data-col="book"] button', { hasText: 'ヨハネ' }).first().click();
    await page.locator('#br-pick [data-col="ch"] [data-v="3"]').click();
    await page.locator('#br-pick-go').click();
    await page.waitForURL('**/JHN/3');
    check(`B PC・${who}：新約のヨハネ3章 → BibleGreen`, at(page) === '/JHN/3', at(page));
    await page.goBack(); await ready(page, '申命記 6章');
    check(`B PC・${who}：新約から戻ると申命記6章・選択は閉じている`, at(page) === '/biblered/DEU/6' && !await page.locator('#br-pick').isVisible());
    check(`B PC・${who}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  }
  /* B スマホ：節まで */
  {
    const { ctx, page, errors } = await open(PHONE);
    await green(page, '/MAT/5');
    const openPick = () => page.evaluate(() => _openMobileBookPicker());
    await openPick();
    await page.locator('#mbp-section [data-section="ot"]').click();
    await page.locator('#mbp-col-book button', { hasText: '詩篇' }).click();
    await page.locator('#mbp-col-ch button', { hasText: /^51$/ }).click();
    await page.waitForFunction(() => document.querySelectorAll('#mbp-col-verse button').length > 0);
    check('B スマホ：詩篇51篇の節の列は口語訳の番号（19節まで）', await page.locator('#mbp-col-verse button').count() === 19, await page.locator('#mbp-col-verse button').count());
    await shot(page, 'green-phone-picker');
    await page.locator('#mbp-col-verse button', { hasText: /^10$/ }).click();
    await ready(page, '詩篇 51章');
    check('B スマホ：節まで引き継ぐ（/biblered/PSA/51/10、10節が選択中で見えている）', at(page) === '/biblered/PSA/51/10' && await page.evaluate(() => { const e = document.querySelector('.red-v.is-sel'), r = e && e.getBoundingClientRect(); return !!e && e.dataset.v === '10' && r.top < innerHeight && r.bottom > 0; }), at(page));
    await page.goBack(); await page.waitForFunction(() => document.querySelector('#bible-text-area')?.innerText.length > 200);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#bible-text-area')).opacity === '1').catch(() => {});   /* 本文のフェードイン */
    check('B スマホ：戻る1回で元の箇所（マタイ5章）、選択は閉じていて本文が見える', at(page) === '/MAT/5' && await page.evaluate(() => !document.querySelector('#mobile-book-picker').classList.contains('mbp-open') && getComputedStyle(document.querySelector('#bible-text-area')).opacity !== '0'), at(page));
    await openPick();
    await page.locator('#mbp-section [data-section="ot"]').click();
    await page.locator('#mbp-open-chapter').click();
    await ready(page, '創世記 1章');
    check('B スマホ：「1章を開く」→ /biblered/GEN/1', at(page) === '/biblered/GEN/1');
    await page.goBack(); await page.waitForFunction(() => document.querySelector('#bible-text-area')?.innerText.length > 200);
    check('B スマホ：章で開いたときも戻る1回', at(page) === '/MAT/5', at(page));
    await openPick();
    await page.locator('#mbp-section [data-section="ot"]').click();
    await page.locator('#mbp-section [data-section="nt"]').click();
    await page.locator('#mbp-col-ch button', { hasText: /^6$/ }).click();
    await page.locator('#mbp-open-chapter').click();
    await page.waitForURL('**/MAT/6');
    check('B スマホ：新約の選択はこれまでどおり BibleGreen の中で移る', at(page) === '/MAT/6');
    check('B スマホ：エラーが無い', !errors.length, errors);
    await ctx.close();
  }
  /* C */
  {
    const { ctx, page, errors } = await open(PC);
    await page.goto(base + '/biblered/GEN/1'); await ready(page, '創世記 1章');
    check('C 最初の章では前の章が押せない', await page.locator('#br-prev').isDisabled());
    await page.locator('#br-next').click(); await ready(page, '創世記 2章');
    await page.locator('.red-vj[data-v="4"]').click();
    check('C 節の選択は URL に入り、履歴は積まない', at(page) === '/biblered/GEN/2/4');
    await page.goBack(); await ready(page, '創世記 1章');
    check('C 戻るで1章', at(page) === '/biblered/GEN/1');
    await page.goForward(); await ready(page, '創世記 2章');
    check('C 進むで2章4節', at(page) === '/biblered/GEN/2/4' && await page.locator('.red-v.is-sel').getAttribute('data-v') === '4');
    await page.goto(base + '/biblered/GEN/99'); await page.waitForSelector('.br-msg');
    check('C 無い章', /ありません/.test(await page.locator('#br-text').innerText()));
    await page.goto(base + '/biblered/GEN/1/99'); await ready(page, '創世記 1章');
    check('C 無い節は章を開く', at(page) === '/biblered/GEN/1');
    await page.goto(base + '/biblered'); await ready(page, '創世記 1章');
    check('C 箇所なしは創世記1章', at(page) === '/biblered/GEN/1');
    await page.goto(base + '/biblered/ROM/1/5'); await page.waitForURL('**/ROM/1/5');
    check('C 新約の箇所は BibleGreen へ', at(page) === '/ROM/1/5');
    down = true;
    await page.goto(base + '/biblered/RUT/1'); await page.waitForSelector('[data-br="retry"]');
    down = false;
    await page.locator('[data-br="retry"]').click(); await ready(page, 'ルツ記 1章');
    check('C 失敗の文と、もう一度読み込む', true);
    check('C エラーが無い', !errors.length, errors);
    await ctx.close();
  }
  /* D・E */
  const seen = {};
  for (const [name, vp] of [['pc', PC], ['phone', PHONE]]) for (const login of [false, true]) {
    const tag = `${name}・${login ? 'ログイン済み' : '未ログイン'}`;
    const { ctx, page, errors } = await open(vp, { login });
    await page.goto(base + '/biblered/DEU/6'); await ready(page, '申命記 6章');
    if (!login) await shot(page, `biblered-${name}-deu6`);
    check(`E ${tag}：申命記6章の語の並びがデータと一致`, await page.evaluate(() => [...document.querySelectorAll('.red-w')].map((w) => w.dataset.redW).join()) === chapter('DEU', 6).verses.flatMap((v) => v.words.filter((w) => w.m.some((m) => !m.e && m.t)).map((w) => w.id)).join());
    const d = chapter('DEU', 6), words = d.verses.flatMap((v) => v.words);
    const main = (w) => [...w.m].reverse().find((m) => !m.e && !/^S/.test(m.mo || ''));
    for (const [label, f] of [['照合済み', (m) => m.se && d.senses[m.se][2] === 1], ['下書き', (m) => m.se && d.senses[m.se][2] !== 1], ['候補', (m) => m.un && m.uc]]) {
      const w = words.find((x) => main(x) && f(main(x)));
      if (!w) { check(`E ${tag}：${label} の語がある`, false); continue; }
      await page.locator(`.red-w[data-red-w="${w.id}"]`).evaluate((e) => window.scrollBy({ top: e.getBoundingClientRect().top - 200, behavior: 'instant' }));   /* スマホ：上の帯と下の詳細の間に出す（#989 で詳細が長くなった） */
      await page.locator(`.red-w[data-red-w="${w.id}"]`).click();
      const dd = page.locator('#br-side .red-d-dl dd').first();
      check(`E ${tag}：「${label}」の印`, (await dd.locator('.red-tag').first().innerText()) === label);
      check(`E ${tag}：選んだ語が詳細に隠れない`, await page.evaluate(() => { const r = document.querySelector('.red-w.on').getBoundingClientRect(), s = document.querySelector('#br-side'), t = s.getBoundingClientRect(); return getComputedStyle(s).position !== 'fixed' || r.bottom <= t.top + 1; }));
    }
    seen[tag] = await page.locator('#br-side').innerText();
    if (!login) await shot(page, `biblered-${name}-word`);
    const c = await page.evaluate(() => {
      const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const bg = (e) => { for (; e; e = e.parentElement) { const b = rgb(getComputedStyle(e).backgroundColor); if (b.length === 3 || b[3] === 1) return b.slice(0, 3); } return [255, 255, 255]; };
      const pair = (s) => { const e = document.querySelector(s); return [rgb(getComputedStyle(e).color).slice(0, 3), bg(e)]; };
      document.querySelector('#br-place').click();
      const text = { 箇所のボタン: pair('#br-place'), 製品名: pair('.br-brand'), 詳細の語: pair('.red-d-w'), 選択中の書: pair('#br-pick .app-menu-item.current'), 主ボタン: pair('#br-pick-go') };
      const sel = pair('.red-w.on');
      const all = new Set();
      for (const e of document.querySelectorAll('body, body *')) { const k = getComputedStyle(e); for (const p of ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor']) { const v = rgb(k[p]); if (v.length === 3 || v[3] > 0) all.add(v.slice(0, 3).join()); } }
      return { text, sel, all: [...all] };
    });
    for (const [k, [f, b]] of Object.entries(c.text)) check(`D ${tag}：${k} は赤系で 4.5:1 以上（${contrast(f, b).toFixed(2)}）`, contrast(f, b) >= 4.5 && [f, b].some((x) => { const h = hue(x); return h !== null && h < 30; }), [f, b]);
    check(`D ${tag}：選択中の語は赤の地で 4.5:1 以上`, contrast(...c.sel) >= 4.5 && hue(c.sel[1]) < 30, c.sel);
    /* 黄・黄土・緑のはっきりした色（彩りのある 35〜170 度）が無いこと。灰色に近い中立色は除く */
    const other = c.all.map((x) => x.split(',').map(Number)).filter((x) => { const h = hue(x); return h !== null && Math.max(...x) - Math.min(...x) > 24 && h >= 35 && h <= 170; });
    check(`D ${tag}：黄色・緑が混ざらない`, !other.length, other);
    { const g = await page.evaluate(() => { const r = document.querySelector('#br-pick').getBoundingClientRect(); return [r.left, innerWidth - r.right, r.top, innerHeight - r.bottom].map(Math.round); });
      check(`E ${name}${login ? '・ログイン済み' : ''}：箇所の選択は左右の中央（スマホは下端）`, Math.abs(g[0] - g[1]) <= 1 && (name === 'phone' ? g[3] === 0 : Math.abs(g[2] - g[3]) <= 1), g); }
    if (!login) await shot(page, `biblered-${name}-picker`);
    await page.keyboard.press('Escape');
    check(`E ${tag}：Esc は箇所の選択だけを閉じる`, !await page.locator('#br-pick').isVisible() && await page.locator('.red-detail').count() === 1);
    await page.locator('#br-side [data-red="close"]').click();
    check(`E ${tag}：詳細を閉じると語に戻る`, await page.evaluate(() => document.activeElement.matches('.red-w') && !document.querySelector('.red-w.on')));
    for (const p of ['DEU/12', 'PSA/119']) {
      await page.goto(`${base}/biblered/${p}`); await page.waitForSelector('.red-w');
      await page.locator('.red-w').nth(3).click();
      check(`E ${tag}：${p} が横にはみ出さない`, await wide(page) <= 0, await wide(page));
    }
    check(`E ${tag}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  }
  check('E 未ログインとログイン済みで詳細が同じ', seen['pc・未ログイン'] === seen['pc・ログイン済み'] && seen['phone・未ログイン'] === seen['phone・ログイン済み']);
  /* F */
  {
    const { ctx, page } = await open(PHONE);
    await page.goto(base + '/en/ROM/1');
    await page.waitForFunction(() => document.querySelector('#bible-text-area')?.innerText.length > 200 && window.I18N && I18N.lang === 'en');
    await page.evaluate(() => _openMobileBookPicker());
    check('F 英語の画面：旧約の選択を出さない', !await page.locator('#mbp-section').isVisible() && await page.evaluate(() => document.querySelector('#sb-ot-row').style.display === 'none'));
    await ctx.close();
  }
  /* G */
  for (const [name, vp] of [['pc', PC], ['phone', PHONE]]) {
    const { ctx, page, errors, outside } = await open(vp);
    const lxx = name === 'pc' ? '#br-lxx' : '#br-lxx-m';   /* スマホは「読み方」の中（#1001） */
    const href = (sel) => page.waitForFunction((x) => document.querySelector(x)?.getAttribute('href'), sel).then((h) => h.jsonValue());
    const verse1 = () => page.evaluate(() => document.querySelector('#bible-text-area .verse-block')?.innerText || '');
    const opened = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#bible-text-area')?.innerText || ''), re.source);
    /* Red → 七十人訳 → 戻る */
    await page.goto(base + '/biblered/PSA/23'); await ready(page, '詩篇 23章');
    check(`G ${name}：詩篇23篇の「七十人訳で見る」は七十人訳の22篇`, await href(lxx) === '/PSA/22/GR', await href(lxx));
    check(`G ${name}：BibleRed が横にはみ出さない`, await wide(page) <= 0);
    await shot(page, `bridge-${name}-red`);
    if (name === 'phone') { await page.locator('#br-mode').click(); await shot(page, 'biblered-phone-modes'); }
    await page.locator(lxx).click();
    await opened(/ποιμαίνει/);
    check(`G ${name}：同じ詩（主は牧者）がギリシャ語で開く`, at(page) === '/PSA/22/GR' && /ψαλμὸς/.test(await verse1()), [at(page), await verse1()]);
    check(`G ${name}：題で七十人訳と分かる（見出し・タブ）`, (await page.locator(name === 'pc' ? '#global-breadcrumb' : '#ot-bridge-title').innerText()).includes('（七十人訳）') && (await page.title()) === '詩篇 22章（七十人訳）｜BibleGreen', await page.title());
    check(`G ${name}：「ヘブライ語はBibleRed」は詩篇23篇へ`, await href('#ot-bridge-red') === '/biblered/PSA/23', await href('#ot-bridge-red'));
    const spot = (sel) => page.waitForFunction((x) => { const a = document.querySelector(x), r = a.getBoundingClientRect(), hit = r.width && a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); return hit && [Math.round(r.right), Math.round(r.top + r.height / 2), Math.round(r.height)]; }, sel, { timeout: 8000 }).then((h) => h.jsonValue(), () => null);
    const gs = await spot('#ot-bridge-red');
    check(`G ${name}：渡しはヘッダーの中の右端に見えている`, !!gs && await page.evaluate(() => { const a = document.querySelector('#ot-bridge-red'), h = document.querySelector('.app-header').getBoundingClientRect(), r = a.getBoundingClientRect(); return !!a.closest('.app-header') && r.bottom <= h.bottom && h.height <= 56 && [...a.parentElement.querySelectorAll('*')].every((e) => a.contains(e) || !e.getClientRects().length || e.getBoundingClientRect().right <= r.left + 1 || e.contains(a) || getComputedStyle(e).display === 'contents'); }), gs);
    await page.goBack(); await ready(page, '詩篇 23章');
    if (name === 'pc') {
      const rs = await spot('#br-lxx');
      check(`G ${name}：Red と Green で渡しの位置がそろっている`, !!rs && !!gs && Math.abs(rs[0] - gs[0]) <= 1 && Math.abs(rs[1] - gs[1]) <= 2, { red: rs, green: gs });
    } else check(`G ${name}：戻ったとき「読み方」は閉じている`, !await page.locator('#br-modes').isVisible());
    await page.goForward(); await opened(/ποιμαίνει/);
    check(`G ${name}：BibleGreen が横にはみ出さない`, await wide(page) <= 0);
    await shot(page, `bridge-${name}-green-gr`);
    await page.goBack(); await ready(page, '詩篇 23章');
    check(`G ${name}：戻る1回で BibleRed の詩篇23篇`, at(page) === '/biblered/PSA/23', at(page));
    /* 七十人訳 → Red → 戻る */
    await green(page, '/PSA/22/GR');
    await href('#ot-bridge-red'); await page.locator('#ot-bridge-red').click(); await ready(page, '詩篇 23章');
    check(`G ${name}：七十人訳の22篇 → BibleRed の23篇`, at(page) === '/biblered/PSA/23', at(page));
    await page.goBack(); await opened(/ποιμαίνει/);
    check(`G ${name}：戻る1回で七十人訳の22篇`, at(page) === '/PSA/22/GR', at(page));
    /* 節 */
    await page.goto(base + '/biblered/PSA/51/3'); await ready(page, '詩篇 51章');
    check(`G ${name}：節を選んでいれば節も渡す（51:3 → 50:5）`, await href(lxx) === '/PSA/50/5/GR', await href(lxx));
    await page.goto(base + '/biblered/PSA/10'); await ready(page, '詩篇 10章');
    check(`G ${name}：章の途中に当たるときは節まで渡す（詩篇10篇 → 9:22）`, await href(lxx) === '/PSA/9/22/GR', await href(lxx));
    /* 旧約の URL（日本語訳の表示）は番号を読み替えない */
    await green(page, '/GEN/1');
    check(`G ${name}：/GEN/1 の題と渡し`, (await page.title()) === '創世記 1章（七十人訳）｜BibleGreen' && await href('#ot-bridge-red') === '/biblered/GEN/1', await page.title());
    await green(page, '/PSA/23');
    check(`G ${name}：日本語訳の表示の詩篇23篇は23篇のまま渡す`, await href('#ot-bridge-red') === '/biblered/PSA/23', await href('#ot-bridge-red'));
    await shot(page, `bridge-${name}-green-ja`);
    await green(page, '/ROM/8');
    check(`G ${name}：新約には出ない`, !await page.locator('#ot-bridge').isVisible() && !/七十人訳/.test(await page.title()));
    await green(page, '/en/GEN/1').catch(() => {});
    check(`G ${name}：英語の画面には出ない`, !await page.locator('#ot-bridge').isVisible() && !/七十人訳/.test(await page.title()), await page.title());
    check(`G ${name}：エラーが無い・外への通信が無い`, !errors.length && !outside.length, [errors, outside.slice(0, 3)]);
    await ctx.close();
  }
  /* H */
  for (const [name, vp] of [['pc', PC], ['phone', PHONE]]) {
    const { ctx, page, errors } = await open(vp);
    const side = page.locator('#br-side');
    const verse = async (v) => { await page.locator(`.red-vj[data-v="${v}"]`).click(); await page.waitForTimeout(600); };
    const fits = () => page.evaluate(() => { const s = document.querySelector('#br-side').getBoundingClientRect(); return [...document.querySelectorAll('.red-tf,.red-tp,.red-tl')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= s.left && r.right <= s.right + 1; }) && document.documentElement.scrollWidth <= innerWidth; });
    const seenAbove = (sel) => page.evaluate((q) => { const s = document.querySelector('#br-side'), t = s.getBoundingClientRect().top, r = document.querySelector(q).getBoundingClientRect(); return r.top >= 50 && (getComputedStyle(s).position !== 'fixed' || r.bottom <= t + 1); }, sel);
    const ids = (b, c, v) => chapter(b, c).verses.find((x) => x.v === v).words.flatMap((w) => w.m.map((m) => m.id)).sort().join();
    const shown = () => side.locator('[data-red-tm]').evaluateAll((a) => a.map((e) => e.dataset.redTm).sort().join());
    for (const [b, c, v, h] of [['DEU', 6, 4, '申命記 6章'], ['DEU', 17, 12, '申命記 17章'], ['DEU', 11, 6, '申命記 11章'], ['DEU', 8, 2, '申命記 8章'], ['PSA', 1, 1, '詩篇 1章'], ['PSA', 51, 1, '詩篇 51章'], ['PSA', 119, 176, '詩篇 119章']]) {
      await page.goto(`${base}/biblered/${b}/${c}`); await ready(page, h);
      await verse(v);
      check(`H ${name}：${b} ${c}:${v} の節番号 → 節の全部の形態素が木に1回ずつ`, await shown() === ids(b, c, v));
      check(`H ${name}：${b} ${c}:${v} の木が面からはみ出さない・節番号が隠れない`, await fits() && await seenAbove(`.red-vj[data-v="${v}"]`));
    }
    await shot(page, `syntax-${name}-psa119`);
    await page.goto(base + '/biblered/DEU/6'); await ready(page, '申命記 6章');
    await verse(4);
    check(`H ${name}：URL は節のまま・右から左`, at(page) === '/biblered/DEU/6/4' && await side.locator('.red-tree').getAttribute('dir') === 'rtl');
    await shot(page, `syntax-${name}-deu6-4`);
    await page.keyboard.press('Escape');
    check(`H ${name}：Esc で木を閉じ、節の選択と焦点は残る`, await side.locator('.red-tree').count() === 0 && at(page) === '/biblered/DEU/6/4' && await page.evaluate(() => document.activeElement.matches('.red-vj[data-v="4"]')));
    const w = chapter('DEU', 6).verses.find((x) => x.v === 5).words[4];   /* בְּכָל */
    await page.locator(`.red-w[data-red-w="${w.id}"]`).click(); await page.waitForTimeout(600);
    check(`H ${name}：語を押すと、その語の形態素だけに印が付く`, (await side.locator('.red-tw.on').evaluateAll((a) => a.map((e) => e.dataset.redTm).join())) === w.m.map((m) => m.id).join());
    check(`H ${name}：「文の中の位置」`, (await side.locator('[data-red-place]').innerText()) === '文 › 前置詞句 › 前置詞句 › 名詞句', await side.locator('[data-red-place]').innerText());
    check(`H ${name}：道筋の線は選んだ語を含むまとまりだけ`, await side.locator('.red-tn').evaluateAll((a) => a.every((e) => !e.querySelector('ul,.red-tr') || e.classList.contains('is-path') === !!e.querySelector('.red-tw.on'))));
    check(`H ${name}：分かれた語に、内訳の表と同じ役割が付く`, (await side.locator('.red-tw.on .red-tp').allInnerTexts()).join() === '接頭辞,本体');
    await side.locator('.red-tree').evaluate((e) => e.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await shot(page, `syntax-${name}-deu6-5-word`);
    await page.goto(base + '/biblered/PSA/23'); await ready(page, '詩篇 23章'); await verse(1);
    check(`H ${name}：表題と1節が同じ節のときは、節全体の図だと断る`, /23:1 全体のもの/.test(await side.innerText()));
    await shot(page, `syntax-${name}-psa23`);
    await page.goto(base + '/biblered/GEN/1'); await ready(page, '創世記 1章'); await verse(4);
    check(`H ${name}：離れた語がまとまる節では、語順と違うと断る`, /語順と違います/.test(await side.innerText()));
    await page.goto(base + '/biblered/ISA/64'); await ready(page, 'イザヤ書 64章'); await verse(1);
    check(`H ${name}：別の章に分かれる節（イザヤ64:1）も木が欠けない`, await side.locator('[data-red-tm]').count() > ids('ISA', 64, 1).split(',').length && await fits());
    await page.goto(base + '/biblered/DEU/6/4'); await ready(page, '申命記 6章');
    check(`H ${name}：節つきの URL を開いた直後（PC は木、スマホは本文を隠さない）`, await side.locator('.red-tree').count() === (name === 'pc' ? 1 : 0));
    /* 置き直す前の、木の無いデータ */
    await ctx.route('**/api/biblered/RUT/1.json', (r) => { const { trees, ...d } = JSON.parse(object('RUT/1.json')); delete d.source.syntax; return r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) }); });
    await page.goto(base + '/biblered/RUT/1'); await ready(page, 'ルツ記 1章'); await verse(1);
    check(`H ${name}：木の無い古いデータでは節の選択だけ`, at(page) === '/biblered/RUT/1/1' && !/文の構造/.test(await page.locator('body').innerText()));
    await page.locator('.red-w').nth(3).click();
    check(`H ${name}：木の無い古いデータでは、語の詳細はこれまでどおり`, await side.locator('.red-d-ms').count() === 1 && await side.locator('.red-tree,[data-red-place]').count() === 0);
    check(`H ${name}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  }
  /* I */
  const MARKS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/;
  for (const [name, vp] of [['pc', PC], ['phone', PHONE]]) {
    const { ctx, page, errors } = await open(vp);
    const side = page.locator('#br-side'), text = () => page.locator('.red-w').allInnerTexts();
    const word = (b, c, v, is) => chapter(b, c).verses.find((x) => x.v === v).words.find((w) => w.kq && w.kq[0] === is);
    const tap = async (id) => { const e = page.locator(`.red-w[data-red-w="${id}"]`); await e.evaluate((x) => window.scrollBy({ top: x.getBoundingClientRect().top - 200, behavior: 'instant' })); await e.click(); };
    for (const [b, c, v, is, mark, h, want] of [
      ['RUT', 3, 3, 'q', 'ケレ', 'ルツ記 3章', [/שמלתך/, /本文に出しているのは、ケレ/]],
      ['RUT', 3, 5, 'a', 'ケレ', 'ルツ記 3章', [/תאמרי/, /書かれていない語を読み足します/]],
      ['GEN', 9, 21, 'k', 'ケティヴ', '創世記 9章', [/אהלה/, /本文に出しているのは、ケティヴ/]],
      ['2SA', 13, 33, 'k', 'ケティヴ', 'サムエル記下 13章', [/אם/, /なし（書かれているが、読まない語）/]],
      ['ISA', 52, 5, 'b', 'ケティヴ・ケレ', 'イザヤ書 52章', [/子音字が同じ/, /綴りだけの違い/]],
    ]) {
      await page.goto(`${base}/biblered/${b}/${c}`); await page.waitForSelector('.red-w');
      const w = word(b, c, v, is);
      check(`I ${name}：${b} ${c}:${v} の語の直後に「${mark}」`, await page.locator(`.red-w[data-red-w="${w.id}"] + .red-kq`).innerText() === mark);
      check(`I ${name}：${b} ${c} の印の数がデータと一致`, await page.locator('.red-kq').count() === chapter(b, c).verses.flatMap((x) => x.words).filter((x) => x.kq).length);
      await tap(w.id);
      const t = await side.locator('.red-d-kq, .red-d-kq + .red-t-note').allInnerTexts().then((x) => x.join('\n'));
      check(`I ${name}：${b} ${c}:${v} の詳細に2つの形と、本文に出ている方`, want.every((r) => r.test(t)) && t.includes(w.kq[2]), t);
      check(`I ${name}：${b} ${c}:${v} ケティヴは子音字だけ`, !MARKS.test(await side.locator('.red-d-kq dd').first().innerText()));
      check(`I ${name}：${b} ${c} 横にはみ出さない`, await wide(page) <= 0);
      if (b === 'RUT' && is === 'q') await shot(page, `kq-${name}-rut3`);
    }
    await tap(chapter('ISA', 52).verses[0].words[0].id);
    check(`I ${name}：違いの無い語の詳細には出ない`, await side.locator('.red-d-kq').count() === 0);
    /* 語に結び付いていない違い */
    await page.goto(`${base}/biblered/RUT/3`); await page.waitForSelector('.red-w');
    const loose = await page.locator('[data-red-kq-loose]').allInnerTexts();
    check(`I ${name}：結び付いていない違いは節の番号つきで終わりに出るだけ（ルツ3:12）`, loose.length === 1 && /^12節：ケティヴ אם／ケレ なし/.test(loose[0]) && await page.locator('.red-v[data-v="12"] .red-kq').count() === 0, loose);
    /* 母音記号 */
    const btn = page.locator('#br-points'), before = await text(), ids = () => page.locator('.red-w').evaluateAll((a) => a.map((e) => e.dataset.redW).join());
    const idsBefore = await ids(), kq = word('RUT', 3, 3, 'q');
    const modes = () => page.locator('#br-mode').click(), toggle = async () => { await modes(); await btn.click(); await page.locator('#br-modes-x').click(); };   /* #1001：切り替えは「読み方」の中 */
    await modes();
    check(`I ${name}：はじめは記号つき・オン`, MARKS.test(before.join('')) && await btn.getAttribute('aria-pressed') === 'true' && /オン/.test(await btn.textContent()));
    check(`I ${name}：切り替えが押しやすく、画面の中にある`, await btn.evaluate((e) => { const r = e.getBoundingClientRect(); return r.height >= 24 && r.left >= 0 && r.right <= innerWidth; }));
    await page.keyboard.press('Escape'); await toggle(); await tap(kq.id);
    const after = await text();
    check(`I ${name}：オフで全部の語が子音字だけ。語の数・並び・選択・詳細はそのまま`, !MARKS.test(after.join('')) && after.every((t) => /^[\u05D0-\u05EA]+$/.test(t)) && await ids() === idsBefore && await page.locator('.red-w.on').getAttribute('data-red-w') === kq.id && MARKS.test(await side.locator('.red-d-w').innerText()));
    check(`I ${name}：オフでもケレの印は残る・はみ出さない`, await page.locator('.red-kq').count() > 0 && await wide(page) <= 0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await shot(page, `points-off-${name}-rut3`);
    await page.reload(); await page.waitForSelector('.red-w');
    check(`I ${name}：開き直してもオフのまま（端末に残る）`, !MARKS.test((await text()).join('')) && await btn.getAttribute('aria-pressed') === 'false' && /オフ/.test(await btn.textContent()));
    await page.locator('#br-next').click(); await ready(page, 'ルツ記 4章');
    check(`I ${name}：章を移ってもオフのまま`, !MARKS.test((await text()).join('')));
    await toggle();
    check(`I ${name}：オンに戻すと記号が戻る`, MARKS.test((await text()).join('')));
    await page.goto(`${base}/biblered/RUT/3`); await page.waitForSelector('.red-w');
    check(`I ${name}：オンに戻した本文は元と同じ`, (await text()).join() === before.join());
    /* 置き直す前の、kq の無いデータ */
    await ctx.route('**/api/biblered/RUT/2.json', (r) => { const d = JSON.parse(object('RUT/2.json')); delete d.source.kq; for (const v of d.verses) { delete v.kq; for (const w of v.words) delete w.kq; } return r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) }); });
    await page.goto(`${base}/biblered/RUT/2`); await page.waitForSelector('.red-w');
    await page.locator('.red-w').nth(2).click();
    check(`I ${name}：kq の無い古いデータでは印も説明も出ず、ほかは動く`, await page.locator('.red-kq, .red-d-kq, [data-red-kq-loose]').count() === 0 && !/ケティヴ/.test(await page.locator('body').innerText()) && await side.locator('.red-d-ms').count() === 1);
    check(`I ${name}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  }
  /* J */
  for (const [name, vp] of [['pc', PC], ['901', { width: 901, height: 900 }], ['820', { width: 820, height: 1000 }], ['phone', PHONE], ['320', { width: 320, height: 640 }]]) {
    const { ctx, page, errors } = await open(vp), small = vp.width <= 760;
    const box = (sel) => page.evaluate((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), k = getComputedStyle(e); return { l: Math.round(r.left), r: Math.round(innerWidth - r.right), b: Math.round(innerHeight - r.bottom), h: Math.round(r.height), line: k.borderBottomWidth, radius: k.borderTopLeftRadius }; }, sel);
    const notes = (list) => page.evaluate((a) => a.map((q) => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }), list);
    const where = small ? ['#mobile-pill', '.br-nav'] : ['.app-header', '.br-bar'];
    await green(page, '/GEN/1');
    const g = await box(where[0]), gn = await notes(['.guide-entry-note', '.first10s-tap-note']);
    await page.goto(base + '/biblered/1SA/30'); await ready(page, 'サムエル記 第一 30章').catch(() => page.waitForSelector('.red-w'));
    const r = await box(where[1]), rn = await notes(['.br-note', '.br-tap']);
    check(`J ${name}：${small ? '下部バー' : '上の帯'}の位置・高さ・線が BibleGreen と同じ`, JSON.stringify(g) === JSON.stringify(r), { green: g, red: r });
    /* 901〜1200px の旧約では、BibleGreen はヘッダーが折れるので一文を省く（#995）。BibleRed は収まるので出す */
    check(`J ${name}：案内の一文は1か所だけ、BibleGreen と同じ場所`, rn.filter(Boolean).length === 1 && (name === '901' ? rn[0] : rn.join() === gn.join()), { gn, rn });
    check(`J ${name}：見出しは読み上げだけ・オレンジの横線が無い`, await page.evaluate(() => { const h = document.querySelector('#br-h1').getBoundingClientRect(); return h.width <= 1 && h.height <= 1 && [...document.querySelectorAll('body, body *')].every((e) => { const k = getComputedStyle(e); return !['Top', 'Bottom'].some((p) => parseFloat(k[`border${p}Width`]) >= 1 && k[`border${p}Color`] === 'rgb(235, 97, 0)'); }); }));
    check(`J ${name}：箇所・前後の章・読み方が画面の中にあり、高さ44px以上・重ならない`, await page.evaluate(() => { const a = ['br-prev', 'br-place', 'br-next', 'br-mode'].map((i) => document.getElementById(i).getBoundingClientRect()); return a.every((x, i) => x.height >= 44 && x.width >= 44 && x.left >= 0 && x.right <= innerWidth && (!i || x.left >= a[i - 1].right - 1)); }));
    check(`J ${name}：横にはみ出さない`, await wide(page) <= 0, await wide(page));
    await page.locator('#br-mode').click();
    check(`J ${name}：読み方に母音記号。七十人訳への渡しは画面に1つだけ`, await page.locator('#br-points').isVisible() && (await notes(['#br-lxx', '#br-lxx-m'])).join() === (small ? 'false,true' : 'true,false'));
    check(`J ${name}：読み方のシートは中身の高さだけ${small ? '・下端に付く' : ''}`, await page.evaluate((s) => { const r = document.querySelector('#br-modes').getBoundingClientRect(); return r.height < 240 && (!s || Math.abs(innerHeight - r.bottom) <= 1); }, small));
    await shot(page, `skeleton-${name}-modes`);
    await page.keyboard.press('Escape');
    check(`J ${name}：Esc で閉じて、読み方のボタンに戻る`, !await page.locator('#br-modes').isVisible() && await page.evaluate(() => document.activeElement.id === 'br-mode'));
    if (small) {
      await page.evaluate(() => window.scrollTo({ top: 1e6, behavior: 'instant' }));
      check(`J ${name}：最後の行が下部バーに隠れない`, await page.evaluate(() => document.querySelector('#br-text').lastElementChild.getBoundingClientRect().bottom <= document.querySelector('.br-nav').getBoundingClientRect().top));
      await page.locator('.red-w').last().click();
      check(`J ${name}：詳細を開いている間は下部バーを隠す`, !await page.locator('.br-nav').isVisible());
      await page.locator('#br-side [data-red="close"]').click();
      check(`J ${name}：詳細を閉じると下部バーが戻る`, await page.locator('.br-nav').isVisible());
    }
    await shot(page, `skeleton-${name}`);
    check(`J ${name}：エラーが無い`, !errors.length, errors);
    await ctx.close();
  }
  await browser.close(); srv.close();
  console.log(ng ? `\n${ng}/${n} FAIL` : `\nALL PASS（${n}）`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
