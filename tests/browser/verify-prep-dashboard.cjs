#!/usr/bin/env node
/**
 * verify-prep-dashboard.cjs — FishGate のダッシュボード再設計（キュー #671：Google ドキュメント型の3段）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（ログイン中）で確かめる。
 *   D1. 3段構成：上部バー（FishGate／箇所入力／アカウントのアイコン）・灰色の帯（テーマ3枚・語3枚）・白地（最近の備え）。
 *       見出しに「ダッシュボード」の文字が無い。左レール・メニューが無い。緑（BibleGreen）の色が無い
 *   D2. 箇所入力：「ルカ 1:1–2」等が箇所URLへ移る。読めない入力は書と章の選択をその場に出し（書が読めたら選んだ状態）、そこから開ける
 *   D3. 語カード：日本語＋ギリシャ語を出し、開いた先のワークスペースでその語が選ばれている（PC は語義タブ、スマホは語の面）
 *   D4. 普段の面：続きから（端末の最後の箇所）が先頭。記録・自分の訳文のある箇所を最近触った順に最大5件。訳文は「自分の訳文あり」の印。
 *       最近見た箇所（viewed_items）は読まない・出さない
 *   D5. 初めての面（続きも記録も無い）：見出し「今日は、どこを開きますか。」と1行。一覧は出さない。崩れない
 *   D6. スマホ幅：入力欄はボトムナビのすぐ上に固定（#698）、カードは横スクロール、下部ナビ（ホーム／本文／語／記録）。はみ出しなし
 *   D7. 記録の読み込みに失敗しても、続きからと失敗の1行を出して崩れない
 *   D8. 最近の備えの行形（#699）：小さい灰色の見出し・2行の行（箇所名／灰色の要約）・区切り線なし・「続きから」は文字で添える・日付の独立欄なし
 *   D9. ご利用の状態と利用規約・プライバシーポリシーはアカウントメニューの中。使える状態では一覧の下に何も出ず、使えない状態では案内とボタンが残る
 *
 * 実行：node tests/browser/verify-prep-dashboard.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const SP = { width: 390, height: 844 };
const day = (n) => new Date(Date.now() - n * 86400e3).toISOString();
/* 記録（アカウント）：7章分。最近触った順は ROM.8 > JHN.3 > MAT.5 > LUK.1 > EPH.2 > ACT.2 > REV.1 */
const ITEMS = [
  { id: 'a', kind: 'word_card', book: 'LUK', chapter: 1, verse: 1, verse_end: null, updated_at: day(4) },
  { id: 'b', kind: 'memo', book: 'LUK', chapter: 1, verse: 3, verse_end: 4, body: 'x', updated_at: day(5) },
  { id: 'c', kind: 'memo', book: 'ROM', chapter: 8, verse: 28, verse_end: null, body: 'x', updated_at: day(0) },
  { id: 'd', kind: 'translation', book: 'JHN', chapter: 3, verse: 16, verse_end: null, body: 'x', updated_at: day(1) },
  { id: 'e', kind: 'word_card', book: 'MAT', chapter: 5, verse: 3, verse_end: null, updated_at: day(2) },
  { id: 'f', kind: 'word_card', book: 'EPH', chapter: 2, verse: 8, verse_end: null, updated_at: day(6) },
  { id: 'g', kind: 'memo', book: 'ACT', chapter: 2, verse: 1, verse_end: null, body: 'x', updated_at: day(7) },
  { id: 'p1', kind: 'parallel', book: 'LUK', chapter: 1, verse: 2, verse_end: null, citation: 'MAT.5.3', updated_at: day(9) },   /* #709：並行箇所・相互参照・検索も件数に数える */
  { id: 'x1', kind: 'xref', book: 'LUK', chapter: 1, verse: 2, verse_end: null, citation: 'ROM.8.28', updated_at: day(9) },
  { id: 's1', kind: 'search', book: 'LUK', chapter: 1, verse: 2, verse_end: null, body: 'x', updated_at: day(9) },
  { id: 'h', kind: 'memo', book: 'REV', chapter: 1, verse: 1, verse_end: null, body: 'x', updated_at: day(8) },
];

async function open(browser, vp, { last = null, items = [], fail = false, local = null, sub = null } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: Number(process.env.DSF) || 1 });   /* DSF=2 で人に見せるスクリーンショット */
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
  await ctx.addInitScript(({ last, local }) => {
    try {
      if (sessionStorage.getItem('__dsh_init')) return;
      sessionStorage.setItem('__dsh_init', '1');
      if (last) localStorage.setItem('prep_last_place_v1', last); else localStorage.removeItem('prep_last_place_v1');
      if (local) localStorage.setItem('compare_texts_v2', JSON.stringify(local)); else localStorage.removeItem('compare_texts_v2');
    } catch (_) { /* 静寂 */ }
  }, { last, local });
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
    /* ───── 普段の面（PC） ───── */
    {
      const local = { 'GAL.5': { entries: [{ label: '自分の訳文', verses: { 1: '試し' } }] } };
      const { ctx, page, reads } = await open(browser, PC, { last: '/prep/luk/1-1-4', items: ITEMS, local });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await shot(page, 'dashboard-pc-regular.png');
      const d = await page.evaluate(() => {
        const txt = (s) => Array.from(document.querySelectorAll(s)).map((e) => e.textContent.trim());
        const cs = getComputedStyle(document.querySelector('.dsh-band'));
        const rows = Array.from(document.querySelectorAll('#dsh-recent .dsh-item')).map((a) => ({ href: a.getAttribute('href'), p: a.querySelector('.dsh-item-p').textContent, m: (a.querySelector('.dsh-item-m') || {}).textContent || '', kids: a.children.length }));
        const colors = [];
        for (const el of document.querySelectorAll('body *')) { const s = getComputedStyle(el); colors.push(s.color, s.backgroundColor, s.borderTopColor); }
        const green = colors.filter((c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return m && (Math.abs(m[1] - m[2]) > 12 || Math.abs(m[2] - m[3]) > 12); });
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        return {
          h1: document.querySelector('h1').textContent.trim(), title: document.title, dash: /ダッシュボード/.test(document.body.innerText),
          order: [r('.dsh-top').top < r('.dsh-band').top, r('.dsh-band').top < r('#dsh-recent').top],
          find: { c: Math.round(r('#dsh-q').left + r('#dsh-q').width / 2), mid: Math.round(innerWidth / 2), left: r('.dsh-brand').right < r('#dsh-q').left, right: r('#dsh-acct').left > r('#dsh-q').right, ph: document.getElementById('dsh-q').placeholder },
          band: cs.backgroundColor, page: getComputedStyle(document.body).backgroundColor,
          themes: txt('#dsh-themes .dsh-card-n'), words: txt('#dsh-words .dsh-card-n'), wordsGrc: txt('#dsh-words [lang="grc"]'), places: txt('.dsh-card-p'),
          wordHref: Array.from(document.querySelectorAll('#dsh-words a')).map((a) => a.getAttribute('href')),
          rows, hero: !document.getElementById('dsh-hero').hidden, viewedSec: !!document.getElementById('dsh-viewed'),
          plan: document.getElementById('dsh-plan').textContent, planInMenu: !!document.querySelector('#dsh-menu #dsh-plan'), warnHidden: document.getElementById('dsh-plan-warn').hidden, mainLast: document.querySelector('#dsh-main').lastElementChild.id,
          rail: document.querySelectorAll('aside, [role="navigation"]:not(#dsh-nav)').length, green: green.slice(0, 3), btn: getComputedStyle(document.querySelector('#dsh-find .dsh-btn')).borderRadius,
        };
      });
      check('D1 3段（上部バー→灰色の帯→白地の一覧）。h1 は FishGate だけで「ダッシュボード」の文字が無い', d.order.every(Boolean) && d.h1 === 'FishGate' && !d.dash && d.title === 'FishGate' && d.band !== d.page, JSON.stringify({ h1: d.h1, title: d.title, dash: d.dash, band: d.band, page: d.page }));
      check('D1 入力欄は上部バーの中央（FishGate の右・アイコンの左）。入力例は箇所だけ', Math.abs(d.find.c - d.find.mid) < 40 && d.find.left && d.find.right && /例：ルカ 1:1–2/.test(d.find.ph) && !/質問|検索|語/.test(d.find.ph), JSON.stringify(d.find));
      check('D1 左レール・メニューが無い。緑などの有彩色が無い。主ボタンは黒ピル', d.rail === 0 && !d.green.length && parseFloat(d.btn) > 100, JSON.stringify({ rail: d.rail, green: d.green, btn: d.btn }));
      check('D1 テーマ3枚（イースター・ローマ書・山上の説教）、語3枚（日本語＋ギリシャ語）', d.themes.join() === 'イースター,ローマ書,山上の説教' && d.words.join() === '信仰πίστις,愛ἀγάπη,恵みχάρις' && d.wordsGrc.join() === 'πίστις,ἀγάπη,χάρις'
        && d.places.join('|') === 'ルカ 24:1–12|ローマ 1:1–7 から|マタイ 5:3–12|ヘブル 11:1 から|1ヨハネ 4:7–12 から|エペソ 1:3–14 から', JSON.stringify(d.themes.concat(d.words, d.places)));
      check('D3 語カードの行き先は代表箇所＋#w=Strong', d.wordHref.join() === '/prep/heb/11-1#w=G4102,/prep/1jn/4-7-12#w=G26,/prep/eph/1-3-14#w=G5485', d.wordHref.join());
      const hrefs = d.rows.map((x) => x.href);
      check('D4 先頭は「続きから」（同じ章の記録があればその行に印。開く先は最後の範囲）', d.rows[0] && d.rows[0].href === '/prep/luk/1-1-4' && /続きから/.test(d.rows[0].p) && /ルカ 1:1–4/.test(d.rows[0].p) && /^語カード 1・メモ 1・並行箇所 1・相互参照 1・検索から 1・\d+月\d+日$/.test(d.rows[0].m), JSON.stringify(d.rows[0]));
      check('D4 記録のある箇所は最近触った順に最大5件（続きからを含めて先頭＋4件）', JSON.stringify(hrefs) === JSON.stringify(['/prep/luk/1-1-4', '/prep/rom/8-28', '/prep/jhn/3-16', '/prep/mat/5-3', '/prep/eph/2-8']), JSON.stringify(hrefs));
      check('D4 訳文は別の欄にせず2行目の要約に「自分の訳文あり」（アカウントの訳文）', /^自分の訳文あり・\d+月\d+日$/.test(d.rows[2].m) && !/自分の訳文あり/.test(d.rows[1].m) && !/自分の訳文あり/.test(d.rows[2].p), d.rows.map((x) => x.m).join(' | '));
      check('D4 最近見た箇所（viewed_items）は読まず、欄も無い', reads.viewed === 0 && !d.viewedSec && reads.collected === 1, JSON.stringify(reads));
      check('D9 ご利用の状態の1行（現行の判定・言い方）はアカウントメニューの中。使える状態では一覧の下に何も出ない', /ご利用中です/.test(d.plan) && d.planInMenu && d.warnHidden && d.mainLast === 'dsh-plan-warn' && !d.hero, JSON.stringify({ plan: d.plan, inMenu: d.planInMenu, warnHidden: d.warnHidden }));
      check('D1 ページのエラーなし', page.errors.length === 0, page.errors.join(' | '));
      /* D8：行形 */
      const f8 = await page.evaluate(() => {
        const cs = (e) => getComputedStyle(e);
        const h = cs(document.getElementById('dsh-recent-h'));
        const li = document.querySelector('#dsh-recent .dsh-list li');
        const item = document.querySelector('#dsh-recent .dsh-item');
        const t = cs(item.querySelector('.dsh-item-t'));
        const c = document.querySelector('#dsh-recent .dsh-item-c');
        const lis = Array.from(document.querySelectorAll('#dsh-recent .dsh-list li'));
        const gap = lis[1].getBoundingClientRect().top - lis[0].getBoundingClientRect().bottom;
        return { hSize: h.fontSize, hW: h.fontWeight, hColor: h.color, lib: cs(li).borderBottomWidth, tDeco: t.textDecorationLine, tW: t.fontWeight, cText: c && c.textContent, cColor: c && cs(c).color, cBg: c && cs(c).backgroundColor,
          marks: document.querySelectorAll('.dsh-mark').length, when: document.querySelectorAll('.dsh-item-w').length, conts: document.querySelectorAll('.dsh-item-c').length, kids: Array.from(document.querySelectorAll('#dsh-recent .dsh-item')).every((a) => a.children.length === 2),
          mColor: cs(item.querySelector('.dsh-item-m')).color, gap: Math.round(gap), over: document.documentElement.scrollWidth - innerWidth };
      });
      check('D8 見出し「最近の備え」は小さい灰色の通常の太さ', f8.hW === '400' && parseFloat(f8.hSize) <= 14 && f8.hColor !== 'rgb(26, 26, 26)', JSON.stringify({ hSize: f8.hSize, hW: f8.hW, hColor: f8.hColor }));
      check('D8 行は2行（箇所名／灰色の要約）。箇所名は太字・下線なし。区切り線なし。日付の独立欄・札・黒ピルなし', f8.kids && f8.tDeco === 'none' && Number(f8.tW) >= 600 && f8.lib === '0px' && f8.marks === 0 && f8.when === 0 && f8.mColor !== 'rgb(26, 26, 26)', JSON.stringify(f8));
      check('D8 「続きから」は先頭の1行だけ、箇所名の横の小さい灰色の文字（黒ピルでない）。行の間隔は広め', f8.conts === 1 && f8.cText === '続きから' && f8.cBg === 'rgba(0, 0, 0, 0)' && f8.cColor !== 'rgb(255, 255, 255)' && f8.gap >= 0, JSON.stringify({ n: f8.conts, c: f8.cColor, bg: f8.cBg, gap: f8.gap }));
      check('D8 PC：横スクロールなし', f8.over <= 0, String(f8.over));
      /* D9：メニューを開くと既存項目＋ご利用の状態1行＋規約リンク */
      await page.click('#dsh-menu-b');
      await shot(page, 'dashboard-pc-menu.png');
      const mn = await page.evaluate(() => ({ open: !document.getElementById('dsh-menu').hidden, plan: document.querySelector('#dsh-menu #dsh-plan').textContent, links: Array.from(document.querySelectorAll('#dsh-menu .dsh-menu-links a')).map((a) => a.textContent + '=' + a.getAttribute('href')), badge: document.querySelector('#dsh-menu [data-account-badge]').textContent.trim().length > 0, acct: !!document.querySelector('#dsh-menu a[href^="/account"]') }));
      check('D9 アカウントメニューにご利用の状態1行と利用規約・プライバシーポリシー。既存項目（ログイン状態・アカウント設定）も残る', mn.open && /ご利用中です/.test(mn.plan) && mn.links.join() === '利用規約=/terms,プライバシーポリシー=/privacy' && mn.badge && mn.acct, JSON.stringify(mn));
      await page.click('#dsh-menu-b');

      /* D2：箇所入力 */
      await page.fill('#dsh-q', 'ルカ1章1–2節');
      await Promise.all([page.waitForURL(/\/prep\/luk\/1-1-2$/, { timeout: 15000 }), page.press('#dsh-q', 'Enter')]);
      check('D2 「ルカ1章1–2節」で /prep/luk/1-1-2 が開く', /\/prep\/luk\/1-1-2$/.test(page.url()), page.url());
      await ctx.close();
    }
    /* D2：読めない入力 → 書と章の選択 */
    {
      const { ctx, page } = await open(browser, PC, { last: '/prep/rom/8', items: [] });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await page.fill('#dsh-q', 'ルカ 99');
      await page.press('#dsh-q', 'Enter');
      await page.waitForSelector('#dsh-pick:not([hidden])', { timeout: 5000 });
      await shot(page, 'dashboard-pc-fallback.png');
      const p = await page.evaluate(() => ({ msg: document.getElementById('dsh-pick-msg').textContent, book: document.getElementById('dsh-book').value, url: location.pathname, focus: document.activeElement && document.activeElement.id }));
      check('D2 読めない入力（ルカ 99）は止めず、書と章の選択をその場に出す（書はルカを選んだ状態）', p.url === '/prep/dashboard' && /読み取れませんでした/.test(p.msg) && p.book === 'LUK' && p.focus === 'dsh-book', JSON.stringify(p));
      await page.fill('#dsh-ch', '2');
      await Promise.all([page.waitForURL(/\/prep\/luk\/2$/, { timeout: 15000 }), page.click('#dsh-open button[type="submit"]')]);
      check('D2 補助の書・章から開ける（/prep/luk/2）', /\/prep\/luk\/2$/.test(page.url()), page.url());
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await page.fill('#dsh-q', '');
      await page.press('#dsh-q', 'Enter');
      check('D2 空のまま「開く」でも書と章の選択が出る', await page.isVisible('#dsh-pick'), '');
      await ctx.close();
    }
    /* D3：語カード → ワークスペースで語を選んだ状態 */
    for (const [name, vp] of [['PC', PC], ['スマホ', SP]]) {
      const { ctx, page } = await open(browser, vp, { last: null, items: [] });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await Promise.all([page.waitForURL(/\/prep\/1jn\/4-7-12/, { timeout: 15000 }), page.click('#dsh-words a[href*="G26"]')]);
      await page.waitForFunction(() => window.__compare && window.__compare.state && window.__compare.state.selVid, null, { timeout: 30000 }).catch(() => null);
      const w = await page.evaluate(() => {
        const S = window.__compare && window.__compare.state;
        const t = S && S.selVid && S.byVid.get(S.selVid);
        return { vid: S && S.selVid, strong: t && t.strong, verse: t && t.verse, units: window.__compare && window.__compare.visibleUnits().join(), url: location.pathname + location.hash };
      });
      if (name === 'スマホ') await shot(page, 'workspace-sp-from-word-card.png'); else await shot(page, 'workspace-pc-from-word-card.png');
      check(`D3 ${name}：愛 ἀγάπη のカードで 1ヨハネ 4:7–12 が開き、G26 の最初の出現（4:7）が選ばれている（${name === 'PC' ? '語義タブ' : '語の面'}）`,
        w.strong === 'G26' && Number(w.verse) === 7 && (name === 'PC' ? /dict/.test(w.units) : w.units === 'dict') && w.url === '/prep/1jn/4-7-12', JSON.stringify(w));
      check(`D3 ${name}：ページのエラーなし`, page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* D5：初めての面（PC・スマホ） */
    for (const [name, vp] of [['PC', PC], ['スマホ', SP]]) {
      const { ctx, page } = await open(browser, vp, { last: null, items: [] });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await shot(page, `dashboard-${name === 'PC' ? 'pc' : 'sp'}-first.png`);
      const f = await page.evaluate(() => ({ hero: !document.getElementById('dsh-hero').hidden, h: document.querySelector('#dsh-hero h2').textContent, p: document.querySelector('#dsh-hero p').textContent, list: !document.getElementById('dsh-recent-sec').hidden, first: document.getElementById('dsh-band').classList.contains('is-first'), over: document.documentElement.scrollWidth - innerWidth, nav: Array.from(document.querySelectorAll('#dsh-nav .pnav-l')).map((e) => e.textContent), off: Array.from(document.querySelectorAll('#dsh-nav .is-off')).map((e) => e.dataset.pnav).join() }));
      check(`D5 ${name}：初めての面は見出し「今日は、どこを開きますか。」と1行。一覧は出さず、帯が主役`, f.hero && f.h === '今日は、どこを開きますか。' && f.p === '説教の箇所を入れると、ワークスペースが開きます。' && !f.list && f.first, JSON.stringify(f));
      check(`D5 ${name}：はみ出しなし・エラーなし`, f.over <= 0 && page.errors.length === 0, `over=${f.over} ${page.errors.join(' | ')}`);
      if (name === 'スマホ') check('D6 スマホ：下部ナビは［ホーム｜本文｜語｜記録｜検索］（#713）、続きが無いので本文・語・記録は押せない印', f.nav.join() === 'ホーム,本文,語,記録,検索' && f.off === 'text,word,collected', JSON.stringify(f));
      await ctx.close();
    }
    /* D6：スマホの普段の面 */
    {
      const { ctx, page } = await open(browser, SP, { last: '/prep/rom/8', items: ITEMS });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await shot(page, 'dashboard-sp-regular.png');
      const m = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const cards = document.getElementById('dsh-themes');
        return { below: Math.abs(r('#dsh-find').bottom - r('#dsh-nav').top) <= 1 && getComputedStyle(document.getElementById('dsh-find')).position === 'fixed', wide: r('#dsh-q').width > innerWidth * 0.6, scroll: cards.scrollWidth > cards.clientWidth, ox: getComputedStyle(cards).overflowX,
          over: document.documentElement.scrollWidth - innerWidth, nav: Array.from(document.querySelectorAll('#dsh-nav .pnav-l')).map((e) => e.textContent), navHref: Array.from(document.querySelectorAll('#dsh-nav a')).map((a) => a.getAttribute('href')),
          firstRow: document.querySelector('#dsh-recent .dsh-item').getAttribute('href'), recentTop: Math.round(r('#dsh-recent-h').top) };
      });
      check('D6 スマホ：入力欄はボトムナビのすぐ上に固定（全幅）、カードは横スクロール、はみ出しなし', m.below && m.wide && m.scroll && m.ox === 'auto' && m.over <= 0, JSON.stringify(m));
      check('D6 スマホ：下部ナビは［ホーム｜本文｜語｜記録｜検索］（#713）、本文・語・記録は最後の箇所へ、検索は Greekn', m.nav.join() === 'ホーム,本文,語,記録,検索' && m.navHref.join() === '/prep/dashboard,/prep/rom/8#m=text,/prep/rom/8#m=word,/prep/rom/8#m=collected,/ja/search', JSON.stringify(m));
      check('D6 スマホ：「続きから」（ローマ 8章、記録あり）が一覧の先頭で、1画面目に入る', m.firstRow === '/prep/rom/8' && m.recentTop < 844, JSON.stringify(m));
      check('D6 スマホ：エラーなし', page.errors.length === 0, page.errors.join(' | '));
      /* #698：スクロール後も同じ位置／末尾で最後の行・ご利用の状態・フッターが入力欄に隠れない／横スクロールなし */
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      await shot(page, 'dashboard-sp-end.png');
      const e = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { fb: Math.round(r('#dsh-find').bottom), nt: Math.round(r('#dsh-nav').top), foot: Math.round(r('#dsh-recent').bottom), ft: Math.round(r('#dsh-find').top), over: document.documentElement.scrollWidth - innerWidth }; });
      check('D6 スマホ：スクロール末尾でも入力欄は位置を保ち、最後の行は入力欄の上に出る。横スクロールなし', Math.abs(e.fb - e.nt) <= 1 && e.foot <= e.ft && e.over <= 0, JSON.stringify(e));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.fill('#dsh-q', 'ルカ 99');
      await shot(page, 'dashboard-sp-typing.png');
      await page.click('#dsh-find .dsh-btn');
      await page.waitForSelector('#dsh-pick:not([hidden])');
      await shot(page, 'dashboard-sp-pick.png');
      const k = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { pb: Math.round(r('#dsh-pick').bottom), ft: Math.round(r('#dsh-find').top), pos: getComputedStyle(document.getElementById('dsh-pick')).position }; });
      check('D6 スマホ：読めない入力では書・章の選択が入力欄のすぐ上（固定）に出る。閉じると消える', Math.abs(k.pb - k.ft) <= 1 && k.pos === 'fixed' && (await (async () => { await page.click('#dsh-pick-x'); return !(await page.isVisible('#dsh-pick')); })()), JSON.stringify(k));
      await ctx.close();
    }
    /* #702：キーボード相当（visualViewport の高さが縮んだ状態）ではボトムナビを隠し、入力欄はキーボードのすぐ上。戻すと元どおり */
    {
      const { ctx, page } = await open(browser, SP, { last: '/prep/rom/8', items: ITEMS });
      await page.addInitScript(() => {
        const t = new EventTarget();
        const vv = { height: innerHeight, offsetTop: 0, addEventListener: (...a) => t.addEventListener(...a), removeEventListener: (...a) => t.removeEventListener(...a) };
        Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
        window.__kb = (h) => { vv.height = innerHeight - h; t.dispatchEvent(new Event('resize')); };
      });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      const st = () => page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const nav = document.getElementById('dsh-nav'); return { navVis: getComputedStyle(nav).visibility, navHref: Array.from(nav.querySelectorAll('a')).length, fb: Math.round(r('#dsh-find').bottom), nt: Math.round(r('#dsh-nav').top), vh: innerHeight, over: document.documentElement.scrollWidth - innerWidth }; });
      const a = await st();
      await page.evaluate(() => window.__kb(300));
      await page.waitForTimeout(100);
      const b = await st();
      await shot(page, 'dashboard-sp-keyboard.png');
      await page.evaluate(() => window.__kb(0));
      await page.waitForTimeout(100);
      const c = await st();
      check('#702 キーボードなし：ナビ表示、入力欄はナビ直上', a.navVis === 'visible' && Math.abs(a.fb - a.nt) <= 1 && a.over <= 0, JSON.stringify(a));
      check('#702 キーボード相当：ナビは見えず、入力欄はキーボードのすぐ上。ナビの部品は残る', b.navVis === 'hidden' && b.navHref === a.navHref && Math.abs(b.fb - (b.vh - 300)) <= 1 && b.over <= 0, JSON.stringify(b));
      check('#702 戻すとナビが再び見え、入力欄はナビ直上に戻る', c.navVis === 'visible' && c.fb === a.fb && Math.abs(c.fb - c.nt) <= 1, JSON.stringify(c));
      check('#702 エラーなし', page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* D9：使えない状態（ご利用プラン終了）→ 一覧の下に案内とボタン。スマホ */
    {
      const sub = { status: 'canceled', plan: 'monthly', current_period_end: new Date(Date.now() - 86400e3).toISOString(), cancel_at_period_end: false, updated_at: '2026-12-09T00:00:00Z' };
      const { ctx, page } = await open(browser, SP, { last: '/prep/rom/8', items: ITEMS, sub });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      await shot(page, 'dashboard-sp-unusable.png');
      const u = await page.evaluate(() => { const w = document.getElementById('dsh-plan-warn'); const r = w.getBoundingClientRect(); const f = document.getElementById('dsh-find').getBoundingClientRect(); return { shown: !w.hidden, note: document.getElementById('dsh-plan-note').textContent, btn: document.getElementById('dsh-plan-go').textContent.trim(), href: document.getElementById('dsh-plan-go').getAttribute('href'), menuPlan: document.getElementById('dsh-plan').textContent, over: document.documentElement.scrollWidth - innerWidth, below: r.top > document.getElementById('dsh-recent').getBoundingClientRect().bottom }; });
      check('D9 使えない状態では、一覧の下に現行の案内文と「アカウント設定を開く」ボタンが残る（メニュー内の1行と同じ文）', u.shown && /終了しています/.test(u.note) && u.note === u.menuPlan && u.btn === 'アカウント設定を開く' && u.href === '/account' && u.below && u.over <= 0, JSON.stringify(u));
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const e = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { btn: Math.round(r('#dsh-plan-go').bottom), ft: Math.round(r('#dsh-find').top) }; });
      check('D9 スマホ：使えない状態でも末尾の案内ボタンが固定入力欄に隠れない', e.btn <= e.ft, JSON.stringify(e));
      await page.click('#dsh-menu-b');
      await shot(page, 'dashboard-sp-menu.png');
      const mm = await page.evaluate(() => { const m = document.getElementById('dsh-menu').getBoundingClientRect(); return { l: Math.round(m.left), r: Math.round(m.right), w: innerWidth, over: document.documentElement.scrollWidth - innerWidth }; });
      check('D9 スマホ：アカウントメニューは画面内に収まり、横スクロールなし', mm.l >= 0 && mm.r <= mm.w && mm.over <= 0, JSON.stringify(mm));
      check('D9 スマホ：エラーなし', page.errors.length === 0, page.errors.join(' | '));
      await ctx.close();
    }
    /* D7：記録の読み込みに失敗 */
    {
      const { ctx, page } = await open(browser, PC, { last: '/prep/mat/5-3-12', fail: true });
      await page.goto(base + '/prep/dashboard');
      await waitReady(page);
      const e = await page.evaluate(() => ({ rows: Array.from(document.querySelectorAll('#dsh-recent .dsh-item')).map((a) => a.getAttribute('href')), msg: document.getElementById('dsh-recent').textContent, hero: !document.getElementById('dsh-hero').hidden }));
      check('D7 記録が読めないときも、続きからと失敗の1行を出し、初めての面にしない', e.rows.join() === '/prep/mat/5-3-12' && /読み込めませんでした/.test(e.msg) && !e.hero && page.errors.length === 0, JSON.stringify(e));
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
