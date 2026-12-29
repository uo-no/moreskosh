#!/usr/bin/env node
/**
 * verify-prep-dashboard.cjs — FishGate のホーム（キュー #671。#738 で「続きから」を主役に組み替え）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（ログイン中）で確かめる。
 *   D1. 1カラム：FishGate とアカウント → 続きから → 以前のワークスペース → 過去の記録を探す → 別の箇所を開く → ご利用の状態1行（#950）。
 *       見出しに「ダッシュボード」の文字が無い。左レール・メニュー・語のカードが無い。有彩色が無い
 *   D2. 箇所入力：「ルカ 1:1–2」等が箇所URLへ移る。読めない入力は書き方の例つきの知らせをその場に出して留まる
 *   D3. 続きからカード：箇所名・記録の内訳・手元の訳の置き場所・最後に触れた日。カードを押すとワークスペースが開く
 *   D4. 以前のワークスペース：続きからの範囲は重ねず、最近触った順に全部。最近見た箇所（viewed_items）は読まない
 *   D14（#950）. 開いた箇所の履歴（prep_place_history）の行も同じ一覧に出て、続きから・記録の章の行と二重にならない。PC は長い一覧でも箇所の入力が画面の下に残る
 *   D5. 初めての面（続きも記録も無い）：箇所の入力が主役、下に「テーマから開く」。以前のワークスペース・過去の記録を探すは出さない
 *   D6（#840）. スマホ幅：続きから→履歴→過去の記録を探す。下部ナビ・「読む」「書き出す」なし。箇所の入力は画面下に固定した1つだけ。はみ出しなし、末尾が枠に隠れない
 *   D12（#840）. 履歴は件数で切らず最後まで見られ、行でワークスペースが開く。学生の申告の行は入力の下（あるときだけ）。キーボードの上に入力が残る。幅をまたいでも崩れない
 *   D7. 記録の読み込みに失敗しても、続きからと失敗の文を出して崩れない
 *   D8. 過去の記録を探す：箇所と中身で探し、その箇所の記録の面を開く
 *   D9. ご利用の状態は最下部の1行。使えない状態だけ「アカウント設定を開く」。利用規約・プライバシーポリシーはアカウントメニュー
 *   D10（#768）. 備えの棚のカード、状態の1行、記録0件では出さない（#770）、入口は入力欄と「開く」だけ（#773）、季節のカードの期間
 *   D11（#770）. 下線リンクが無い。アカウントメニューは行全体が押せる項目で、保存先の選択は無い
 *
 * 実行：node tests/browser/verify-prep-dashboard.cjs  （SHOTS=<dir> でスクリーンショットを保存。DSF=2 で高精細）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, SB, STORAGE_KEY, sessionJson } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const SP = { width: 390, height: 844 };
const day = (n) => new Date(Date.now() - n * 86400e3).toISOString();
require('../../public/app/prep/dashboard-picks.js');   /* package.json が module なので、globalThis.PrepPicks に入る */
const PICKS = globalThis.PrepPicks;
const seasonNames = (d = new Date()) => { const md = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return PICKS.themes.filter((t) => !t.show || (md >= t.show[0] && md <= t.show[1])).map((t) => t.name).join(); };
/* 記録（アカウント）：7章分。最近触った順は ROM.8 > JHN.3 > MAT.5 > LUK.1 > EPH.2 > ACT.2 > REV.1 */
const ITEMS = [
  { id: 'a', kind: 'word_card', book: 'LUK', chapter: 1, verse: 1, verse_end: null, lemma: 'πίστις', strong: 'G4102', updated_at: day(4) },
  { id: 'b', kind: 'memo', book: 'LUK', chapter: 1, verse: 3, verse_end: 4, body: '種まきの構造', updated_at: day(5) },
  { id: 'c', kind: 'memo', book: 'ROM', chapter: 8, verse: 28, verse_end: null, body: 'x', updated_at: day(0) },
  { id: 'd', kind: 'translation', book: 'JHN', chapter: 3, verse: 16, verse_end: null, body: 'x', updated_at: day(1) },
  { id: 'e', kind: 'word_card', book: 'MAT', chapter: 5, verse: 3, verse_end: null, updated_at: day(2) },
  { id: 'f', kind: 'word_card', book: 'EPH', chapter: 2, verse: 8, verse_end: null, updated_at: day(6) },
  { id: 'g', kind: 'memo', book: 'ACT', chapter: 2, verse: 1, verse_end: null, body: 'x', updated_at: day(7) },
  { id: 'p1', kind: 'parallel', book: 'LUK', chapter: 1, verse: 2, verse_end: null, citation: 'MAT.5.3', updated_at: day(9) },   /* #709：並行箇所・相互参照・検索も件数に数える */
  { id: 'x1', kind: 'xref', book: 'LUK', chapter: 1, verse: 2, verse_end: null, citation: 'ROM.8.28', updated_at: day(9) },
  { id: 's1', kind: 'search', book: 'LUK', chapter: 1, verse: 2, verse_end: null, body: 'x', updated_at: day(9) },
  { id: 's2', kind: 'search', book: 'LUK', chapter: 1, verse: 3, verse_end: null, body: '調べる「語」', updated_at: day(9) },   /* #741 */
  { id: 'h', kind: 'memo', book: 'REV', chapter: 1, verse: 1, verse_end: null, body: 'x', updated_at: day(8) },
];

async function open(browser, vp, { last = null, lastAt = 0, items = [], fail = false, local = null, sub = null } = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.touch === true, isMobile: vp.touch === true, deviceScaleFactor: Number(process.env.DSF) || 1 });   /* DSF=2 で人に見せるスクリーンショット */
  const reads = { viewed: 0, collected: 0 };
  await ctx.route(SB + '/rest/v1/**', (route) => {
    const u = route.request().url();
    const cors = { 'access-control-allow-origin': '*' };
    if (sub && /\/subscriptions\?/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(sub) });
    if (/\/viewed_items/.test(u)) { reads.viewed++; return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '[]' }); }
    if (/\/collected_items\?/.test(u) && route.request().method() === 'GET') {
      reads.collected++;
      if (fail) return route.fulfill({ status: 500, contentType: 'application/json', headers: cors, body: '{"message":"x"}' });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(items) });
    }
    return route.fallback();
  });
  await ctx.addInitScript(({ last, lastAt, local }) => {
    try {
      if (sessionStorage.getItem('__dsh_init')) return;
      sessionStorage.setItem('__dsh_init', '1');
      if (last) localStorage.setItem('prep_last_place_v1', last); else localStorage.removeItem('prep_last_place_v1');
      if (lastAt) localStorage.setItem('prep_last_place_at_v1', String(lastAt)); else localStorage.removeItem('prep_last_place_at_v1');
      if (local) localStorage.setItem('compare_texts_v2', JSON.stringify(local)); else localStorage.removeItem('compare_texts_v2');
    } catch (_) { /* 静寂 */ }
  }, { last, lastAt, local });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  return { ctx, page, reads };
}
async function waitReady(page) {
  await page.waitForFunction(() => { const r = document.getElementById('dsh-recent'); const p = document.getElementById('dsh-plan'); return r && !r.querySelector('.dsh-loading') && p && !/確かめています/.test(p.textContent); }, null, { timeout: 20000 });
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), fullPage: true }); };

(async () => {
  const srv = await serve(path.join(__dirname, '..', '..', 'public'));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  try {
    const md = (n) => { const d = new Date(Date.now() - n * 86400e3); return `${d.getMonth() + 1}月${d.getDate()}日`; };
    const read = (page) => page.evaluate(() => {
      const vis = (e) => !!e && !e.hidden && e.getClientRects().length > 0;
      const secs = [...document.querySelectorAll('#dsh-main > *')].filter(vis).map((e) => e.id || e.className);
      const c = document.getElementById('dsh-cont');
      const colors = [];
      for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); colors.push(s.color, s.backgroundColor, s.borderTopColor); }
      return {
        secs, h1: document.querySelector('h1').textContent.trim(), title: document.title, dash: /ダッシュボード/.test(document.body.innerText),
        heads: [...document.querySelectorAll('#dsh-main h2')].filter(vis).map((h) => h.textContent),
        cont: c ? { href: c.getAttribute('href'), t: c.querySelector('.dsh-cont-p').textContent, m: [...c.querySelectorAll('.dsh-cont-m')].map((e) => e.textContent) } : null,
        rows: [...document.querySelectorAll('#dsh-recent .dsh-item')].map((a) => ({ href: a.getAttribute('href'), p: a.querySelector('.dsh-item-p').textContent, m: [...a.querySelectorAll('.dsh-item-m')].map((e) => e.textContent).join('|') })),
        state: vis(document.getElementById('dsh-state')) ? document.getElementById('dsh-state').firstChild.textContent : '', stateLink: (document.querySelector('#dsh-state a') || { getAttribute: () => null }).getAttribute('href'),
        pastInput: vis(document.getElementById('dsh-past-q')),
        hero: vis(document.getElementById('dsh-hero')), themes: [...document.querySelectorAll('#dsh-themes .dsh-card-n')].filter(vis).map((e) => e.textContent),
        words: !!document.getElementById('dsh-words'), past: vis(document.getElementById('dsh-past-sec')),
        plan: document.getElementById('dsh-plan').textContent, planGo: vis(document.getElementById('dsh-plan-go')), planLines: Math.round(document.querySelector('.dsh-plan').getBoundingClientRect().height),
        rail: document.querySelectorAll('aside, [role="navigation"]').length,
        green: colors.filter((c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return m && !['117,70,0', '134,97,15', '203,189,152'].includes(`${m[1]},${m[2]},${m[3]}`) /* #744：黄色版の差し色 */ && (Math.abs(m[1] - m[2]) > 12 || Math.abs(m[2] - m[3]) > 12); }).slice(0, 3),
        nav: document.querySelectorAll('.pnav, .pnav-i').length, rw: [...document.querySelectorAll('a, button')].filter((e) => vis(e) && /読む|書き出/.test(e.textContent)).map((e) => e.textContent),
        inputs: document.querySelectorAll('#dsh-find').length, dock: (() => { const k = document.getElementById('dsh-dock').getBoundingClientRect(); const f = document.getElementById('dsh-find').getBoundingClientRect(); return { h: Math.round(k.height), gap: Math.round(innerHeight - k.bottom), in: f.top >= k.top && f.bottom <= k.bottom && k.height > 0, below: Math.round(k.bottom - f.bottom) }; })(),
        over: document.documentElement.scrollWidth - innerWidth, wMain: Math.round(document.getElementById('dsh-main').getBoundingClientRect().width),
      };
    });
    const ORDER = 'dsh-cont-sec,dsh-recent-sec,dsh-past-sec,dsh-find-sec,dsh-plan-row';
    const ORDER_SP = 'dsh-cont-sec,dsh-recent-sec,dsh-past-sec,dsh-plan-row';   /* #840：入力は画面下の枠 */
    const local = { 'GAL.5': { entries: [{ label: '自分の訳文', verses: { 1: '試し' } }] }, 'LUK.1': { entries: [{ label: '自分の訳文', verses: { 2: '試し' } }] } };

    /* ───── 普段の面（PC・390・375） ───── */
    for (const [name, vp] of [['PC', PC], ['390', SP], ['375', { width: 375, height: 667 }]]) {
      const { ctx, page, reads } = await open(browser, vp, { last: '/prep/LUK/1/1-4', lastAt: Date.now(), items: ITEMS, local });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await shot(page, `home-${name.toLowerCase()}-regular.png`);
      const d = await read(page);
      check(`D1 ${name}：順は 続きから→以前のワークスペース→過去の記録を探す→${name === 'PC' ? '別の箇所を開く→' : ''}ご利用の状態`, d.secs.join() === (name === 'PC' ? ORDER : ORDER_SP) && d.heads.join() === (name === 'PC' ? '以前のワークスペース,過去の記録を探す,別の箇所を開く' : '以前のワークスペース,過去の記録を探す'), JSON.stringify({ secs: d.secs, heads: d.heads }));
      check(`D1 ${name}：h1 は FishGate、「ダッシュボード」の文字なし、1カラム、左レール・語のカード・テーマなし、差し色（琥珀・黄土）以外の有彩色なし、はみ出しなし`, d.h1 === 'FishGate' && d.title === 'FishGate：ホーム' && !d.dash && d.rail === 0 && !d.words && !d.themes.length && !d.hero && !d.green.length && d.over <= 0 && d.wMain <= 672, JSON.stringify(d));
      check(`D3 ${name}：続きからに箇所名・記録の内訳・手元の訳の置き場所・最後に触れた日`, d.cont && d.cont.href === '/prep/LUK/1/1-4' && d.cont.t === 'ルカ 1:1–4'
        && d.cont.m.join('|') === `記録：語カード 1・メモ 1・並行箇所 1・相互参照 1・検索から 1・『調べる』から 1|手元の訳：あり（この端末）|最後に触れた日：${md(0)}`, JSON.stringify(d.cont));
      check(`D4 ${name}：続きからを重ねず、最近触った順に全部`, JSON.stringify(d.rows.map((x) => x.href)) === JSON.stringify(['/prep/ROM/8/28', '/prep/JHN/3/16', '/prep/MAT/5/3', '/prep/EPH/2/8', '/prep/ACT/2/1', '/prep/REV/1/1', '/prep/GAL/5']), JSON.stringify(d.rows));
      if (name !== 'PC') check(`D4 ${name}：履歴の行は 箇所・記録の有無・最後に触れた日（#840）。viewed_items は読まない`, d.rows[0].m === `記録あり・最後に触れた日：${md(0)}` && /^記録なし・最後に触れた日：/.test(d.rows[1].m) && d.rows[6].m === '記録なし' && reads.viewed === 0 && reads.collected === 1, JSON.stringify({ rows: d.rows, reads }));
      else check(`D4 ${name}：行の要約は1行で、訳文のある箇所は「手元の訳あり」と置き場所。viewed_items は読まない`, /^記録なし・手元の訳：あり（アカウント）・最後に触れた日：\d+月\d+日$/.test(d.rows[1].m) && /^記録：メモ 1・最後に触れた日：/.test(d.rows[0].m) && reads.viewed === 0 && reads.collected === 1, JSON.stringify(d.rows));
      check(`D9 ${name}：ご利用の状態は最下部の1行（使える状態ではボタンなし）`, /ご利用中です/.test(d.plan) && !d.planGo && d.planLines < 60, JSON.stringify({ plan: d.plan, h: d.planLines }));
      check(`D6 ${name}：箇所の入力は1つだけ。${name === 'PC' ? '画面下の枠は出さない' : '画面下に固定'}。下部ナビなし`, d.inputs === 1 && d.nav === 0 && (name === 'PC' ? d.dock.h === 0 : d.dock.in && d.dock.gap === 0), JSON.stringify(d.dock));
      if (name !== 'PC') check(`D6 ${name}：「読む」「書き出す」のボタンが無い（#840）`, d.rw.length === 0, JSON.stringify(d.rw));
      check(`D1 ${name}：ページのエラーなし`, page.errors.length === 0, page.errors.join(' | '));
      if (name !== 'PC') {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(150);
        const e = await page.evaluate(() => ({ plan: Math.round(document.querySelector('.dsh-plan').getBoundingClientRect().bottom), nav: Math.round(document.getElementById('dsh-dock').getBoundingClientRect().top) }));
        check(`D6 ${name}：末尾のご利用の状態が画面下の枠に隠れない`, e.plan <= e.nav, JSON.stringify(e));
      }
      await page.click('#dsh-menu-b');
      await shot(page, `home-${name.toLowerCase()}-menu.png`);
      const mn = await page.evaluate(() => { const box = document.getElementById('dsh-menu'); const m = box.getBoundingClientRect(); return { l: m.left, r: m.right, w: innerWidth, mail: document.getElementById('dsh-mail').textContent, select: !!box.querySelector('select'),
        links: Array.from(box.querySelectorAll('a.dsh-mi')).map((a) => a.getAttribute('href')).join(), full: Array.from(box.querySelectorAll('a.dsh-mi')).every((a) => { const r = a.getBoundingClientRect(); return r.height >= 44 && r.width >= m.width - 3; }) }; });
      check(`D9・D11 ${name}：アカウントメニューはメール・アカウント設定・記録の書き出し・利用規約・プライバシーポリシーが行全体で押せる。保存先の選択は無い。画面内に収まる`, mn.links === '/account?return=%2Fprep%2Fhome,/account?return=%2Fprep%2Fhome#records,/terms,/privacy' && mn.mail === 'reader@example.com' && !mn.select && mn.full && mn.l >= 0 && mn.r <= mn.w, JSON.stringify(mn));
      const under = await page.evaluate(() => Array.from(document.querySelectorAll('a, button')).filter((e) => e.getClientRects().length && getComputedStyle(e).textDecorationLine.includes('underline')).map((e) => e.textContent));
      check(`D11 ${name}：下線リンクが無い（開いたメニューを含む）`, under.length === 0, JSON.stringify(under));
      await page.click('#dsh-menu-b');
      await page.evaluate(() => window.scrollTo(0, 0));
      await Promise.all([page.waitForURL(/\/prep\/LUK\/1\/1-4$/, { timeout: 15000 }), page.click('#dsh-cont')]);
      await page.waitForFunction(() => window.__compare && window.__compare.state.ref, null, { timeout: 30000 });
      check(`D3 ${name}：続きからのカードでワークスペースが開く`, /\/prep\/LUK\/1\/1-4$/.test(page.url()), page.url());
      await ctx.close();
    }
    /* D8：過去の記録を探す → その箇所の記録の面 */
    for (const [name, vp] of [['PC', PC], ['390', SP]]) {
      const { ctx, page } = await open(browser, vp, { last: '/prep/ROM/8', items: ITEMS });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      const find = async (q) => { await page.fill('#dsh-past-q', q); return page.$$eval('#dsh-past .dsh-item', (as) => as.map((a) => a.getAttribute('href'))); };
      const byBody = await find('種まき');
      const byWord = await find('πιστις');
      const byPlace = await find('ルカ1章');
      const byCite = await find('ローマ 8:28');
      const none = await find('ぬぬぬ');
      const msg = await page.textContent('#dsh-past');
      check(`D8 ${name}：メモの言葉・語（アクセント無しでも）・箇所・記録した参照先で探せる`, byBody.join() === '/prep/LUK/1/3-4#m=collected' && byWord.join() === '/prep/LUK/1/1#m=collected' && byPlace.length === 6 && byPlace.every((h) => h.startsWith('/prep/LUK/1/')) && byCite.includes('/prep/ROM/8/28#m=collected') && !none.length && /見つかりませんでした/.test(msg), JSON.stringify({ byBody, byWord, byPlace, byCite, none }));
      await find('種まき');
      await shot(page, `home-${name.toLowerCase()}-search.png`);
      await Promise.all([page.waitForURL(/\/prep\/LUK\/1\/3-4/, { timeout: 15000 }), page.click('#dsh-past .dsh-item')]);
      await page.waitForFunction(() => window.__compare && window.__compare.visibleUnits().includes('collected'), null, { timeout: 30000 }).catch(() => null);
      const u = await page.evaluate(() => window.__compare.visibleUnits().join());
      check(`D8 ${name}：開いた先は、その箇所の記録の面`, /collected/.test(u), u);
      check(`D8 ${name}：エラーなし`, page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* 記録だけある（続きが無い）：履歴の先頭を続きからに出す */
    {
      const { ctx, page } = await open(browser, SP, { last: null, items: ITEMS });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      const d = await read(page);
      check('D3 続きが無く記録があるときは、最後に触れた箇所を続きからに出し、テーマは出さない', d.cont && d.cont.href === '/prep/ROM/8/28' && d.rows.length === 6 && d.rows.every((r) => r.href !== '/prep/ROM/8/28') && !d.hero && !d.themes.length, JSON.stringify(d));
      await ctx.close();
    }
    /* 続きだけある（記録が無い）：履歴・過去の記録を探すは出さない */
    {
      const { ctx, page } = await open(browser, SP, { last: '/prep/MAT/5/3-12', items: [] });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await shot(page, 'home-390-no-records.png');
      const d = await read(page);
      check('D5 記録が1件も無ければ、棚も「過去の記録を探す」も状態の1行も出さない', d.secs.join() === 'dsh-cont-sec,dsh-plan-row' && d.dock.in && !d.pastInput && !d.state && !d.past && d.cont.m.join('|') === '記録：まだありません|手元の訳：まだありません' && !d.themes.length, JSON.stringify(d));
      await ctx.close();
    }
    /* D5：初めての面 */
    for (const [name, vp] of [['PC', PC], ['390', SP], ['375', { width: 375, height: 667 }]]) {
      const { ctx, page } = await open(browser, vp, { last: null, items: [] });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await shot(page, `home-${name.toLowerCase()}-first.png`);
      const d = await read(page);
      check(`D5 ${name}：初めての面は箇所の入力が主役、下にテーマ（季節のカードは期間内だけ）。ほかの枠は出さない`, d.hero && d.secs.join() === 'dsh-find-sec,dsh-theme-sec,dsh-plan-row' && d.heads.join() === '今日は、どこを開きますか。,テーマから開く' && d.themes.join() === seasonNames() && !d.cont && !d.past, JSON.stringify(d));
      check(`D5 ${name}：はみ出しなし・エラーなし`, d.over <= 0 && page.errors.length === 0, `over=${d.over} ${page.errors.join(' | ')}`);
      if (name !== 'PC') check(`D6 ${name}：初めての面でも入力は画面下に固定、下部ナビなし`, d.dock.in && d.dock.gap === 0 && d.nav === 0, JSON.stringify(d));
      await ctx.close();
    }
    /* D10：季節のカードは期間内だけ */
    for (const [date, names] of [['2026-12-23T10:00:00', 'ローマ書,山上の説教'], ['2027-03-10T10:00:00', 'イースター,ローマ書,山上の説教']]) {
      const { ctx, page } = await open(browser, SP, { last: null, items: [] });
      /* 時刻を進めるので、ログインの期限と最終利用日時もその日に合わせる */
      await ctx.addInitScript(({ key, s, at }) => { try { localStorage.setItem(key, s); localStorage.setItem('acct_last_used_v1', at); localStorage.setItem('acct_last_touch_v1', at); } catch (_) { /* 静寂 */ } },
        { key: STORAGE_KEY, s: sessionJson(400 * 86400), at: String(new Date(date).getTime()) });
      await page.clock.setFixedTime(new Date(date));
      await page.goto(base + '/prep/home');
      await page.waitForSelector('#dsh-theme-sec:not([hidden]) .dsh-card', { timeout: 20000 });
      const got = await page.$$eval('#dsh-themes .dsh-card-n', (a) => a.map((e) => e.textContent).join());
      check(`D10 季節のカード：${date.slice(0, 10)} は ${names}`, got === names, got);
      await ctx.close();
    }
    /* D10：状態の1行、棚の注記、箇所の入口、検索の範囲の文言と照合の一致 */
    for (const [name, vp] of [['PC', PC], ['390', SP]]) {
      const { ctx, page } = await open(browser, vp, { last: '/prep/ROM/8', items: ITEMS, local: { 'GAL.5': { entries: [{ label: '自分の訳文', verses: { 1: '御霊の実' } }] } } });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      const d = await read(page);
      /* ITEMS 12件のうち、手元の訳（translation）の1件は件数に入れない */
      check(`D10 ${name}：状態の1行は記録の件数（訳文は数えない）。入口は置かない（#801：「最新の記録の面を開く」「書き出し・削除」は外した。書き出しは右上のメニュー）`, d.state === '記録 11件' && d.stateLink === null, JSON.stringify({ s: d.state, l: d.stateLink }));
      const notes = await page.textContent('#dsh-shelf-notes');
      check(`D10 ${name}：棚の下に「記録」と「手元の訳」の違い。別の端末の訳文が無ければ、保存先の注記は出さない`, /「記録」は/.test(notes) && !/別の端末/.test(notes), notes);
      const find = async (q) => { await page.fill('#dsh-past-q', q); return page.$$eval('#dsh-past .dsh-item', (as) => as.length); };
      const got = { book: await find('ローマ'), full: await find('ルカの福音書'), ch: await find('1章'), ownTr: await find('御霊の実'), ownPlace: await find('ガラテヤ 5章'), lemma: await find('πίστις'), body: await find('種まき'), acctTr: await find('ヨハネ 3:16') };
      const none = await page.textContent('#dsh-past');
      check(`D10 ${name}：箇所名・語・メモの言葉で当たり、手元の訳（本文・訳文だけの箇所）は当たらない`, got.book === 1 && got.full === 6 && got.ch === 7 && got.ownTr === 0 && got.ownPlace === 0 && got.lemma === 1 && got.body === 1 && got.acctTr === 0 && /記録のない箇所/.test(none), JSON.stringify(got));
      /* #773：入口は入力欄と「開く」だけで、1行。一覧アイコンも書・章の選択欄も無い */
      const row = await page.evaluate(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(); const q = r('dsh-q'), g = r('dsh-find-go'); const sec = document.getElementById(innerWidth > 760 ? 'dsh-find-sec' : 'dsh-dock'); const mid = (x) => x.top + x.height / 2; return { label: document.getElementById('dsh-find-go').getAttribute('aria-label'), line: Math.abs(mid(q) - mid(g)) <= 1 && g.left >= q.right, buttons: Array.from(sec.querySelectorAll('button')).map((b) => b.textContent).join(), fields: sec.querySelectorAll('input, select').length, msg: document.getElementById('dsh-msg').textContent, over: document.documentElement.scrollWidth - innerWidth }; });
      check(`#773 ${name}：箇所を開く入口は入力欄と「開く」（読み上げ名は「この箇所を開く」）だけ（1行、選択欄なし）`, row.line && row.buttons === '開く' && row.label === 'この箇所を開く' && row.fields === 1 && row.msg === '' && row.over <= 0, JSON.stringify(row));
      const hrefs = await page.$$eval('#dsh-recent .dsh-item', (a) => a.map((x) => x.getAttribute('href')));
      await Promise.all([page.waitForURL((u) => u.pathname === hrefs[0], { timeout: 15000 }), page.click('#dsh-recent .dsh-item')]);
      check(`D10 ${name}：棚のカード・履歴の行からその箇所が開く`, new URL(page.url()).pathname === hrefs[0] && page.errors.length === 0, page.url());
      await ctx.close();
    }
    /* D2：箇所入力 */
    {
      const { ctx, page } = await open(browser, SP, { last: '/prep/ROM/8', items: [] });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await page.fill('#dsh-q', 'ルカ1章1–2節');
      await Promise.all([page.waitForURL(/\/prep\/LUK\/1\/1-2$/, { timeout: 15000 }), page.press('#dsh-q', 'Enter')]);
      check('D2 「ルカ1章1–2節」で /prep/LUK/1/1-2 が開く', /\/prep\/LUK\/1\/1-2$/.test(page.url()), page.url());
      await page.goto(base + '/prep/home');
      await waitReady(page);
      /* #773：章だけ・旧約の書名も、従来どおり開く */
      for (const [input, path] of [['ルカ1章', '/prep/LUK/1'], ['創世記 1:1', '/prep/GEN/1/1']]) {
        await page.goto(base + '/prep/home');
        await waitReady(page);
        await page.fill('#dsh-q', input);
        await Promise.all([page.waitForURL((u) => u.pathname === path, { timeout: 15000 }), page.click('#dsh-find-go')]);
        check(`D2 「${input}」で ${path} が開く`, new URL(page.url()).pathname === path, page.url());
      }
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await page.fill('#dsh-q', 'ルカ 99');
      await page.click('#dsh-find-go');
      await page.waitForFunction(() => document.getElementById('dsh-msg').textContent !== '', null, { timeout: 5000 });
      await shot(page, 'home-390-unreadable.png');
      const p = await page.evaluate(() => ({ msg: document.getElementById('dsh-msg').textContent, url: location.pathname, focus: document.activeElement && document.activeElement.id, over: document.documentElement.scrollWidth - innerWidth }));
      check('D2 読めない入力（ルカ 99）は、例つきの知らせを出してその場に留まる', /\/prep\/home$/.test(p.url) && p.msg === '「ルカ 99」を箇所として読み取れませんでした。例：ルカ 1:1–2、ルカ1章' && p.focus === 'dsh-q' && p.over <= 0, JSON.stringify(p));
      await ctx.close();
    }
    /* D12（#840）：長い履歴・学生の申告・キーボード相当・幅をまたぐ */
    const LONG = ['ROM', 'JHN', 'MAT', 'EPH', 'ACT', 'REV', 'GAL', 'PHP', 'COL', 'HEB', 'JAS', '1PE', '1JN', 'MRK', '1CO'].map((book, i) => ({ id: 'l' + i, kind: 'memo', book, chapter: 1, verse: 1, verse_end: null, body: 'x', updated_at: day(i * 40) }));
    const kbMock = () => {
      const t = new EventTarget();
      const vv = { height: innerHeight, offsetTop: 0, scale: 1, addEventListener: (...a) => t.addEventListener(...a), removeEventListener: (...a) => t.removeEventListener(...a) };
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
      window.__kb = (h, top = 0) => { vv.height = innerHeight - h; vv.offsetTop = top; t.dispatchEvent(new Event('resize')); };
    };
    for (const student of [true, false]) {
      const nm = student ? '学生の申告あり' : '学生の申告なし';
      const { ctx, page } = await open(browser, { ...SP, touch: true }, { last: '/prep/LUK/1/1-4', lastAt: Date.now(), items: LONG, sub: student ? [] : null });
      if (student) await ctx.route(SB + '/rest/v1/rpc/is_student**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'true' }));
      await page.addInitScript(kbMock);
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await shot(page, `home-390-long-${student ? 'student' : 'paid'}.png`);
      const geo = () => page.evaluate(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(); const k = r('dsh-dock'), f = r('dsh-find'), p = r('dsh-plan-row'); return { plan: document.getElementById('dsh-plan').textContent, inDock: document.getElementById('dsh-dock').contains(document.getElementById('dsh-plan-row')), dockBottom: Math.round(k.bottom), dockTop: Math.round(k.top), findTop: Math.round(f.top), findBottom: Math.round(f.bottom), planTop: Math.round(p.top), planH: Math.round(p.height), vh: innerHeight }; });
      const g = await geo();
      if (student) check(`D12 ${nm}：申告の行は入力の下にある`, /^学生の申告で無料です/.test(g.plan) && g.inDock && g.planTop >= g.findBottom && g.dockBottom === g.vh, JSON.stringify(g));
      else check(`D12 ${nm}：枠に行が無く、入力が下端に寄る`, !g.inDock && g.vh - g.findBottom <= 10, JSON.stringify(g));
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      const end = await page.evaluate(() => { const li = [...document.querySelectorAll('#dsh-recent .dsh-item')]; const last = [...document.querySelectorAll('#dsh-main > *')].filter((e) => e.getClientRects().length).pop(); return { n: li.length, lastBottom: Math.round(last.getBoundingClientRect().bottom), dock: Math.round(document.getElementById('dsh-dock').getBoundingClientRect().top) }; });
      check(`D12 ${nm}：履歴は全部（15件）出て、いちばん下まで枠に隠れず見られる`, end.n === 15 && end.lastBottom <= end.dock, JSON.stringify(end));
      /* キーボード相当。300px 隠れ、うち 40px はページが上へずれた状態も見る */
      await page.evaluate(() => { document.getElementById('dsh-q').focus({ preventScroll: true }); window.__kb(300); });
      const k1 = await geo();
      await page.evaluate(() => window.__kb(300, 40)); const k2 = await geo();
      await page.evaluate(() => window.__kb(0)); const k3 = await geo();
      check(`D12 ${nm}：キーボードの表示中は入力がそのすぐ上に残り、閉じると下端へ戻る`, k1.dockBottom === k1.vh - 300 && (student ? k1.planH > 0 && k1.planTop >= k1.dockTop && k1.planTop + k1.planH <= k1.findTop : true) && k1.dockBottom - k1.findBottom <= 10 && k2.dockBottom === k2.vh - 260 && k3.dockBottom === k3.vh && k3.findBottom === g.findBottom, JSON.stringify([k1, k2, k3]));
      /* #882：開閉の途中（ずれの知らせが遅れて来る iOS の順）は枠を見せず、落ち着いたら1か所に出す */
      const see = () => page.evaluate(() => ({ op: getComputedStyle(document.getElementById('dsh-dock')).opacity, n: document.querySelectorAll('#dsh-q').length, bottom: Math.round(document.getElementById('dsh-dock').getBoundingClientRect().bottom), focus: document.activeElement.id, vh: innerHeight }));
      const settled = () => page.waitForFunction(() => getComputedStyle(document.getElementById('dsh-dock')).opacity === '1', null, { timeout: 3000 });
      await page.evaluate(() => document.getElementById('dsh-q').blur()); await settled();
      const t0 = await page.evaluate(() => { const op = () => getComputedStyle(document.getElementById('dsh-dock')).opacity; const o = []; document.getElementById('dsh-q').focus({ preventScroll: true }); o.push(op()); window.__kb(300, 0); o.push(op()); window.__kb(300, 300); o.push(op()); return o; });
      await settled(); const t1 = await see();
      const t2 = await page.evaluate(() => { const op = () => getComputedStyle(document.getElementById('dsh-dock')).opacity; const o = []; document.getElementById('dsh-q').blur(); o.push(op()); window.__kb(0); o.push(op()); return o; });
      await settled(); const t3 = await see();
      check(`D13 ${nm}：開閉の途中は枠を見せず、落ち着くと入力は1つだけ`, t0.join() === '0,0,0' && t1.n === 1 && t1.focus === 'dsh-q' && t1.bottom === t1.vh && t2.join() === '0,0' && t3.n === 1 && t3.bottom === t3.vh, JSON.stringify([t0, t1, t2, t3]));
      /* 知らせが来ないとき（外付けキーボード等）も、枠は戻る */
      await page.evaluate(() => document.getElementById('dsh-q').focus({ preventScroll: true })); await settled();
      /* アドレスの小さな表示の分（iPhone のブラウザだけの --dsh-kb-bar）を空けても、行と入力は重ならない */
      /* 値はページの CSS から読む。#884：入力欄の下の空きは 24px まで（広いと空白に見え、8px の余白だけだとアドレスの表示が重なる） */
      const barToken = (fs.readFileSync(path.join(__dirname, '../../public/prep-dashboard.html'), 'utf8').match(/--dsh-kb-bar: var\((--[\w-]+)\); \} \}/) || [])[1];
      await page.evaluate((t) => { document.documentElement.style.setProperty('--dsh-kb-bar', `var(${t})`); window.__kb(300); }, barToken); await settled();
      const b1 = await geo(); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `home-390-kb-${student ? 'student' : 'paid'}.png`) });
      check(`D13 ${nm}：キーボードの上に帯の分が空き、申告の行は入力の上`, b1.dockBottom === b1.vh - 300 && b1.dockBottom - b1.findBottom > 8 && b1.dockBottom - b1.findBottom <= 24 && (!student || (b1.planTop >= b1.dockTop && b1.planTop + b1.planH <= b1.findTop)), JSON.stringify(b1));
      await page.evaluate(() => { document.documentElement.style.removeProperty('--dsh-kb-bar'); document.getElementById('dsh-q').blur(); window.__kb(0); }); await settled();
      if (!student) {
        /* 幅をまたぐ：PC の並びへ戻り、また枠へ */
        await page.fill('#dsh-q', 'ルカ');
        await page.setViewportSize(PC); await page.waitForTimeout(200);
        const a = await read(page);
        await page.setViewportSize(SP); await page.waitForTimeout(200);
        const b = await read(page);
        check('D12 幅をまたぐと並びが替わり、入力中の文字は残る', a.secs.join() === ORDER && a.rows.length === 15 && a.heads.includes('以前のワークスペース') && b.secs.join() === ORDER_SP && b.rows.length === 15 && b.dock.in && (await page.inputValue('#dsh-q')) === 'ルカ', JSON.stringify({ a: a.secs, b: b.secs }));
      }
      const href = await page.$eval('#dsh-recent li:last-child .dsh-item', (e) => e.getAttribute('href'));
      await Promise.all([page.waitForURL((u) => u.pathname === href, { timeout: 15000 }), page.click('#dsh-recent li:last-child .dsh-item')]);
      check(`D12 ${nm}：いちばん古い行を押すと、そのワークスペースが開く`, new URL(page.url()).pathname === href && page.errors.length === 0, page.url());
      await ctx.close();
    }
    /* D14（#950）：開いた箇所の履歴 */
    for (const [name, vp] of [['PC', PC], ['390', SP]]) {
      const { ctx, page } = await open(browser, vp, { last: '/prep/luk/1-1-4', lastAt: Date.now(), items: ITEMS });
      const HIST = [['/prep/luk/1-1-4', 0], ['/prep/mrk/4-1-9', 0.5], ['/prep/rom/8-18-30', 3]].concat(Array.from({ length: 30 }, (_, i) => [`/prep/psa/${i + 1}`, 50 + i]));
      await ctx.route(SB + '/rest/v1/prep_place_history*', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(HIST.map(([path, n]) => ({ path, opened_at: day(n), pinned_at: null }))) }));
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await page.waitForSelector('#dsh-recent .dsh-item[href="/prep/MRK/4/1-9"]');
      const d = await read(page);
      const h = d.rows.map((r) => r.href);
      check(`D14 ${name}：記録の無い開いた箇所も並び、続きからは重ねず、範囲に入る記録はその行に数える`, h.slice(0, 2).join() === '/prep/ROM/8/18-30,/prep/MRK/4/1-9' && !h.includes('/prep/LUK/1/1-4') && !h.includes('/prep/ROM/8/28') && h.includes('/prep/PSA/30') && /^記録(あり|：)/.test(d.rows[0].m), JSON.stringify(d.rows.slice(0, 4)));
      if (name === 'PC') {
        const s = await page.evaluate(() => { const r = document.getElementById('dsh-find').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight, y: scrollY }; });
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const e = await page.evaluate(() => { const items = document.querySelectorAll('#dsh-recent .dsh-item'); return { last: items[items.length - 1].getBoundingClientRect().bottom, find: document.getElementById('dsh-find').getBoundingClientRect().top }; });
        check('D14 PC：長い一覧でも箇所の入力が画面の下に見え、いちばん下の行も隠れない', s.y === 0 && s.top > 0 && s.bottom <= s.vh && e.last <= e.find, JSON.stringify([s, e]));
      }
      await shot(page, `home-${name.toLowerCase()}-history.png`);
      await ctx.close();
    }
    /* D9：使えない状態（ご利用プラン終了） */
    {
      const sub = { status: 'canceled', plan: 'monthly', current_period_end: new Date(Date.now() - 86400e3).toISOString(), cancel_at_period_end: false, updated_at: '2026-12-09T00:00:00Z' };
      const { ctx, page } = await open(browser, SP, { last: '/prep/ROM/8', items: ITEMS, sub });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      await shot(page, 'home-390-unusable.png');
      const d = await read(page);
      check('D9 使えない状態では、最下部の1行に「アカウント設定を開く」を添える', /終了しています/.test(d.plan) && d.planGo && d.planLines < 70 && (await page.getAttribute('#dsh-plan-go', 'href')) === '/account', JSON.stringify({ plan: d.plan, h: d.planLines }));
      await ctx.close();
    }
    /* D7：記録の読み込みに失敗 */
    {
      const { ctx, page } = await open(browser, PC, { last: '/prep/MAT/5/3-12', fail: true });
      await page.goto(base + '/prep/home');
      await waitReady(page);
      const d = await read(page);
      check('D7 記録が読めないときも、続きからと失敗の文を出し、初めての面にしない', d.cont && d.cont.href === '/prep/MAT/5/3-12' && d.cont.m.some((t) => /読み込めませんでした/.test(t)) && !d.hero && !d.past && page.errors.length === 0, JSON.stringify(d));
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} PASS / ${failed.length} FAIL`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
