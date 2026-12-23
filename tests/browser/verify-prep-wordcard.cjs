#!/usr/bin/env node
/**
 * verify-prep-wordcard.cjs — FishGate スマホ：語タップの下部カード＋下部ナビの「検索」＋Greekn 導線の整理（キュー #713）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-greekn.cjs と同じ模擬）。
 *
 * 受け入れ条件との対応（スマホ幅 390×844）：
 *   W1. 本文の語（ヨハネ1:1 の λόγος）を押すと下部カードが出る。表層形・見出し語・箇所・この箇所での意味・操作3つ（語義を見る／調べる／＋ 記録する。#739 で「Greeknで検索」から替えた）。
 *       カードは下部ナビの直上で、押した語を覆わない（語はカードより上に見えている）
 *   W2. 「語義を見る」→ 語の面（語義）に移り、選んだ語のカードが開いている。語のカードは閉じる
 *   W3. 下部ナビで本文へ戻っても、語のカードは出し直さない（選択の枠は残る）
 *   W4. カードの「＋ 記録する」→ 語カードが記録され（kind＝word_card）、知らせ（取り消す付き）と下部ナビ「記録」の件数が更新され、
 *       カードは開いたまま「記録済み」になる。知らせはカードに重ならない
 *   W5. 別の語を押すとその語のカードに替わる。節番号を押すとカードは閉じて節の選択に移る
 *   W6. 「×」で閉じると語の選択も外れる（節の選択は残る）
 *   W7. 下部ナビで面を移る（記録）とカードは閉じる。訳文の箱を押してもカードは出ない
 *   W8. 下部ナビは3項目（#738：ホーム／読む／記録する）。上部バーに虫眼鏡が無い。読むの中に［本文｜調べる］
 *   K.  #738：［本文｜調べる］を切り替えても、箇所・選択中の節と語・材料・スクロールの位置が保たれる。記録する面では切り替えを出さない
 *   W9. 「調べる」側の検索ボタン（語を選んでいない）→「Greeknを開いています…」が出て、/ja/search?fg=… へ。戻る帯が出て、元の箇所へ戻れる
 *   W10. カードの「調べる」→ 探し方の一覧の「この語を Greekn で検索」（#739 で導線を移した）→ /ja/search/λόγος?fg=…&fgw=1.5。検索結果で「ワークスペースで開く」が実線の主操作、
 *        「読書モードで開く」は控えめ、凡例1行（記録先・七十人訳）が読める。下部帯「FishGateから検索中」が切れない。戻ると λόγος が選ばれている
 *   W11. 初回の案内・記録の空状態の文が実挙動に合う文になっている
 *   W12. PC 幅（1366）：語を押すと右の面の語義が開き、カードは出ない。PC の検索の入口は「調べる」側（#738）
 *   W13. Greekn へ直接来た（fg なし）ときは、ヒットの見た目（「本文で読む」・凡例なし）を変えない
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-wordcard.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  let seq = 100;
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, body });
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
    if (p === '/auth/v1/user') return json(200, JSON.parse(sessionJson()).user);
    if (p === '/rest/v1/collected_items') {
      const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c)));
      }
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 17, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      if (req.method() === 'DELETE') { const id = eq('id'); db.rows = db.rows.filter((r) => r.id !== id); return json(204, null); }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}
async function newPage(browser, db, vp, opts) {
  const o = opts || {};
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: !!o.touch, isMobile: !!o.touch, serviceWorkers: o.noSw ? 'block' : 'allow' });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    const now = String(Date.now());
    localStorage.setItem('acct_last_used_v1', now);
    localStorage.setItem('acct_last_touch_v1', now);
  }, { key: STORAGE_KEY, s: sessionJson() });
  if (!o.keepHints) await ctx.addInitScript(() => { try { localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); } catch (_) { /* noop */ } });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800), () => false);
const searchReady = (page) => page.waitForSelector('.hit-card .hit-footer', { timeout: 120000 }).then(() => page.waitForTimeout(800), () => false);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const dec = (u) => { try { return decodeURIComponent(u); } catch (_) { return u; } };
const LOGOS = 'n43001001005';   /* ヨハネ1:1 の5語目 λόγος（節.語順 1.5） */
const THEOS = 'n43001001012';   /* ヨハネ1:1 の12語目 θεόν */
/* 本文の面のその語（表示されているもの）を押す */
async function tapWord(page, vid) {
  const tid = await page.evaluate((v) => String(Number(window.__compare.state.byVid.get(v).tokenId)), vid);
  const el = await page.evaluateHandle((t) => [...document.querySelectorAll(`.cmp-pane [data-token-id="${t}"]`)].find((x) => x.offsetParent), tid);
  await el.asElement().click();
  await page.waitForTimeout(150);
}
const wcReady = (page) => page.waitForFunction(() => { const w = document.getElementById('cmp-wcard'); return w && !w.hidden && !/読み込み中/.test(w.textContent); }, null, { timeout: 15000 }).catch(() => {});
const wcState = (page) => page.evaluate(() => {
  const w = document.getElementById('cmp-wcard');
  const s = window.__compare.state;
  const vis = !!w && !w.hidden && getComputedStyle(w).display !== 'none';
  const r = vis ? w.getBoundingClientRect() : null;
  const nav = document.getElementById('cmp-mnav').getBoundingClientRect();
  return {
    vis, sel: s.selVid, verse: s.selVerse, units: window.__compare.visibleUnits().join(),
    gk: vis ? (w.querySelector('.cmp-wc-gk') || {}).textContent : '', lemma: vis ? (w.querySelector('.cmp-wc-l') || {}).textContent : '',
    ref: vis ? (w.querySelector('.cmp-wc-ref') || {}).textContent : '', sense: vis ? (w.querySelector('.cmp-wc-s') || {}).textContent : '',
    acts: vis ? [...w.querySelectorAll('.cmp-wc-a button')].map((b) => b.textContent.trim()) : [],
    primary: vis ? ((w.querySelector('.cmp-wc-a .cmp-btn-primary') || {}).textContent || '') : '',
    top: r ? Math.round(r.top) : null, bottom: r ? Math.round(r.bottom) : null, navTop: Math.round(nav.top),
  };
});
/* 押した語が本文の面の見える範囲（カードより上）にあるか */
const wordVisible = (page, vid) => page.evaluate((v) => {
  const t = window.__compare.state.byVid.get(v);
  const el = [...document.querySelectorAll(`.cmp-pane [data-token-id="${Number(t.tokenId)}"]`)].find((x) => x.offsetParent);
  const body = el && el.closest('.cmp-body');
  if (!el || !body) return { ok: false };
  const r = el.getBoundingClientRect(), b = body.getBoundingClientRect(), w = document.getElementById('cmp-wcard').getBoundingClientRect();
  return { ok: r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && r.bottom <= w.top, wordBottom: Math.round(r.bottom), cardTop: Math.round(w.top) };
}, vid);
const navItems = (page) => page.$$eval('#cmp-mnav .pnav-i', (els) => els.map((e) => ({ id: e.dataset.pnav, l: e.querySelector('.pnav-l').textContent.trim(), n: (e.querySelector('.pnav-n') || {}).textContent || '' })));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const MOB = { width: 390, height: 844 };

  /* ───── スマホ：語のカード ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true });
    await page.goto(base + '/prep/jhn/1-1-5');
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav .pnav-i'), null, { timeout: 10000 }).catch(() => {});

    const nav = await navItems(page);
    const barSearch = await page.$$eval('#cmp-bar [data-act="search"]', (b) => b.length);
    check('W8 下部ナビは3項目（#738：ホーム・読む・記録する）。上部バーに虫眼鏡が無い', nav.map((x) => x.l).join() === 'ホーム,読む,記録する' && barSearch === 0, JSON.stringify({ nav: nav.map((x) => x.l), barSearch }));
    const seg = await page.$$eval('#cmp-look:not([hidden]) .cmp-look-b', (bs) => bs.map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join());
    check('W8 読むの中の切り替えは［本文｜調べる］で、本文が選ばれている', seg === '本文*,調べる', seg);
    const navOver = await page.evaluate(() => [...document.querySelectorAll('#cmp-mnav .pnav-l')].some((e) => e.scrollWidth > e.clientWidth + 1) || document.documentElement.scrollWidth > document.documentElement.clientWidth);
    check('W8 3項目の文字が切れず、横にあふれない', !navOver);
    await shot(page, 'm-0-nav5');

    /* W1 */
    await tapWord(page, LOGOS);
    await wcReady(page);
    const w1 = await wcState(page);
    check('W1 語を押すと下部カード：表層形・見出し語・箇所', w1.vis && w1.gk === 'λόγος' && w1.lemma === 'λόγος' && /ヨハネの福音書 1:1/.test(w1.ref), JSON.stringify(w1));
    check('W1 この箇所での意味（語の面のカードと同じ出し分け）が読める', w1.vis && w1.sense.length > 4 && !/読み込み中/.test(w1.sense), w1.sense);
    check('W1 操作4つ（語義を見る＝主操作／調べる／メモ／＋ 記録する。#740 で「メモ」を追加。#719 で「＋」は共通のアイコンになり、文字は「記録する」）', w1.acts.join('|') === '語義を見る|この条件で調べる|メモ|記録する' && w1.primary === '語義を見る', w1.acts.join('|'));
    /* #723：カードは箇所ピルの位置（ナビの上、間 8px）に出る */
    check('W1 カードは下部ナビの直上（覆い隠すポップアップではない。#723：ピルの位置＝ナビとの間 8px）', w1.vis && w1.navTop - w1.bottom >= 0 && w1.navTop - w1.bottom <= 12, `card ${w1.top}–${w1.bottom} / nav ${w1.navTop}`);
    const dictSense = await page.evaluate(async (v) => {
      /* 語の面のカードと同じデータか（語義ラベル） */
      const s = window.__compare.state; const t = s.byVid.get(v);
      const sm = await fetch('/assets/data/igsd/sense-map.json').then((r) => r.json());
      return { t: t.lemma, sv: sm[v] || null };
    }, LOGOS);
    check('W1 意味は sense-map の割り当てに沿う（割り当てがあれば「語義 N」、無ければ割り当てなし）', dictSense.sv ? /語義|候補/.test(w1.sense) : /この用例の語義はまだ決まっていません|割り当てなし|固有名詞/.test(w1.sense), JSON.stringify(dictSense));
    let vis = await wordVisible(page, LOGOS);
    check('W1 押した語はカードに隠れていない', vis.ok, JSON.stringify(vis));
    await shot(page, 'm-1-wordcard');

    /* 本文の面の下端に見えている語を押しても、カードの分だけ本文を送って語が見える（5節の語を面の下端に置いてから押す） */
    await page.click('#cmp-wcard [data-wc="close"]');
    await page.waitForTimeout(200);
    const lowVid = await page.evaluate(() => window.__compare.state.range.filter((t) => Number(t.verse) === 5)[2].verseId);
    await page.evaluate((v) => {
      const t = window.__compare.state.byVid.get(v);
      const el = [...document.querySelectorAll(`.cmp-pane [data-token-id="${Number(t.tokenId)}"]`)].find((x) => x.offsetParent);
      const b = el.closest('.cmp-body');
      b.scrollTop += el.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom + 2;
    }, lowVid);
    await page.waitForTimeout(200);
    await tapWord(page, lowVid);
    await wcReady(page);
    vis = await wordVisible(page, lowVid);
    check('W1 面の下端の語を押しても、カードの分だけ本文を送って語が見える', vis.ok, JSON.stringify(vis));
    await shot(page, 'm-1b-lowword');

    /* W5：別の語・節番号 */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await tapWord(page, THEOS);
    await wcReady(page);
    const w5 = await wcState(page);
    check('W5 別の語を押すとその語のカードに替わる', w5.vis && w5.sel === THEOS && w5.lemma === 'θεός', JSON.stringify({ sel: w5.sel, lemma: w5.lemma }));
    await page.evaluate(() => { const b = document.querySelector('.cmp-pane .cmp-body'); b.scrollTop = 0; });
    const vh = await page.$('.cmp-pane .cmp-vh[data-v="2"]');
    if (vh) { await vh.click(); await page.waitForTimeout(200); }
    const w5b = await wcState(page);
    check('W5 節番号を押すとカードは閉じて節の選択に移る', !!vh && !w5b.vis && w5b.sel === null && w5b.verse === 2, JSON.stringify(w5b));

    /* W6：× */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.click('#cmp-wcard [data-wc="close"]');
    await page.waitForTimeout(200);
    const w6 = await wcState(page);
    const selMark = await page.$$eval('.cmp-pane .cmp-sel[data-token-id]', (e) => e.length);
    check('W6 ×で閉じると語の選択も外れる（節の選択は残る）', !w6.vis && w6.sel === null && w6.verse === 1 && selMark === 0, JSON.stringify({ w6, selMark }));

    /* W4：＋ 記録する */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.waitForFunction(() => { const b = document.querySelector('#cmp-wcard [data-coll="card"]'); return b && !b.disabled; }, null, { timeout: 10000 }).catch(() => {});
    await page.click('#cmp-wcard [data-coll="card"]');
    await page.waitForFunction(() => document.getElementById('cmp-toast'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(300);
    const post = db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    const w4 = await page.evaluate(() => {
      const t = document.getElementById('cmp-toast');
      const w = document.getElementById('cmp-wcard');
      const b = w.querySelector('.cmp-coll-add');
      return {
        toast: t ? t.textContent : '', undo: !!(t && t.querySelector('.cmp-toast-b')), toastBottom: t ? Math.round(t.getBoundingClientRect().bottom) : null,
        cardTop: Math.round(w.getBoundingClientRect().top), open: !w.hidden, btn: b ? b.textContent : '', dis: b ? b.disabled : null,
        badge: (document.querySelector('#cmp-mnav [data-pnav="collected"] .pnav-n') || {}).textContent || '',
      };
    });
    check('W4 カードから語カードを記録（kind＝word_card・JHN 1:1・λόγος）', post.length === 1 && post[0].kind === 'word_card' && post[0].book === 'JHN' && post[0].chapter === 1 && post[0].verse === 1 && post[0].lemma === 'λόγος', JSON.stringify(post));
    check('W4 知らせ（取り消す付き）・下部ナビ「記録」の件数・カードは開いたまま「記録済み」', /語カード（λόγος）を記録しました/.test(w4.toast) && w4.undo && w4.badge === '1' && w4.open && w4.btn === '記録済み' && w4.dis === true, JSON.stringify(w4));
    check('W4 知らせはカードに重ならない（カードの上に出る）', w4.toastBottom != null && w4.toastBottom <= w4.cardTop, JSON.stringify({ toastBottom: w4.toastBottom, cardTop: w4.cardTop }));
    await shot(page, 'm-2-recorded');
    /* 取り消すと、カードの「＋ 記録する」と件数が戻る */
    await page.click('#cmp-toast .cmp-toast-b');
    await page.waitForTimeout(600);
    const undo = await page.evaluate(() => ({ btn: (document.querySelector('#cmp-wcard .cmp-coll-add') || {}).textContent, badge: (document.querySelector('#cmp-mnav [data-pnav="collected"] .pnav-n') || {}).textContent || '' }));
    check('W4 取り消すとカードは「＋ 記録する」に戻り、件数も戻る（#719：「＋」はアイコン。文字は「記録する」）', undo.btn === '記録する' && undo.badge === '' && db.rows.length === 0, JSON.stringify(undo));

    /* W2：語義を見る */
    await page.click('#cmp-wcard [data-wc="sense"]');
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    const w2 = await page.evaluate((v) => {
      const c = document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open');
      const body = document.querySelector('.cmp-pane[data-unit="dict"] .cmp-body');
      const r = c && c.getBoundingClientRect(), b = body && body.getBoundingClientRect();
      return { units: window.__compare.visibleUnits().join(), vid: c && c.dataset.vid, inView: !!(r && b && r.top >= b.top - 1 && r.top < b.bottom), card: !document.getElementById('cmp-wcard').hidden, wd: document.querySelector('.cmp-root').classList.contains('is-wd'), back: !!document.querySelector('.cmp-pane [data-act="wd-back"]') };
    }, LOGOS);
    check('W2 「語義を見る」→ 語の詳細（#719：全画面・上に「← 戻る」）で選んだ語のカードが開いて見える。下部カードは閉じる', w2.units === 'dict' && w2.vid === LOGOS && w2.inView && !w2.card && w2.wd && w2.back, JSON.stringify(w2));
    await shot(page, 'm-3-sense');

    /* W3：#719 で語の詳細は全画面になり、戻り方は上の「← 戻る」だけ（下部ナビは出さない）。戻ると元の所（同じ語の選択とカード）に戻る。
     * #713 の「本文に戻ってもカードは出し直さない」は、下部ナビの「語」から本文へ戻る経路のための決まりで、その経路は無くなった */
    await page.click('.cmp-pane [data-act="wd-back"]');
    await wsReady(page);
    await wcReady(page);
    const w3 = await wcState(page);
    const sel3 = await page.$$eval('.cmp-pane .cmp-sel[data-token-id]', (e) => e.length);
    check('W3 「← 戻る」で戻ると同じ語が選ばれ、カードも元のまま（#719）', w3.vis && w3.sel === LOGOS && sel3 > 0, JSON.stringify({ w3, sel3 }));
    await page.click('#cmp-wcard [data-wc="close"]').catch(() => {});

    /* W7：面を移ると閉じる・訳文の箱では出ない */
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.click('#cmp-mnav [data-pnav="collected"]');
    await page.waitForTimeout(500);
    const w7 = await wcState(page);
    check('W7 下部ナビで面を移るとカードは閉じる', !w7.vis && w7.units === 'collected', JSON.stringify(w7));
    await page.click('#cmp-mnav [data-pnav="text"]');
    await wsReady(page);
    const tr = await page.$('.cmp-pane .cmp-tr[data-v]');
    if (tr) { await tr.click({ position: { x: 4, y: 4 } }).catch(() => {}); await page.waitForTimeout(200); }
    const w7b = await wcState(page);
    check('W7 訳文の箱を押してもカードは出ない', !w7b.vis, JSON.stringify({ tr: !!tr, vis: w7b.vis }));

    check('スマホ：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, JSON.stringify({ e: page.errors, c: page.csp }));
    await ctx.close();
  }

  /* ───── #738：読むの中の［本文｜調べる］ ───── */
  for (const [w, vp, touch] of [['390', MOB, true], ['375', { width: 375, height: 667 }, true], ['PC', { width: 1366, height: 800 }, false]]) {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, vp, { touch });
    await page.goto(base + '/prep/jhn/1-1-5');
    await wsReady(page);
    await tapWord(page, LOGOS);
    if (touch) await wcReady(page);
    const st = () => page.evaluate(() => {
      const s = window.__compare.state;
      const body = [...document.querySelectorAll('.cmp-pane .cmp-body')].find((b) => b.scrollHeight > b.clientHeight + 40) || document.querySelector('.cmp-pane .cmp-body');
      const panel = document.getElementById('cmp-lookup'), wc = document.getElementById('cmp-wcard'), pill = document.querySelector('.cmp-pill-h');
      const vis = (e) => !!e && !e.hidden && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0;
      return { url: location.pathname, sel: s.selVid, verse: s.selVerse, mats: window.__compare.orderedMats().join(), units: window.__compare.visibleUnits().join(), top: body ? body.scrollTop : -1,
        panel: vis(panel), text: vis(panel) ? panel.textContent : '', main: vis(document.getElementById('cmp-main')), wc: vis(wc), pill: vis(pill),
        over: document.documentElement.scrollWidth - innerWidth };
    });
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cmp-pane .cmp-body')].find((x) => x.scrollHeight > x.clientHeight + 40); if (b) b.scrollTop = 30; });
    await page.waitForTimeout(150);
    const a = await st();
    await shot(page, `k-${w}-read`);
    await page.locator('.cmp-look-b[data-look="lookup"]:visible').click();
    await page.waitForTimeout(150);
    const b = await st();
    await shot(page, `k-${w}-lookup`);
    check(`K ${w}：「調べる」で本文の位置に調べる面が出る（箇所と選択中の語を示し、検索への入口がある）。語のカードと箇所のピルは引っ込む。横にあふれない`,
      b.panel && !b.main && !b.wc && !b.pill && /ヨハネの福音書 1:1–5/.test(b.text) && /λόγος（1節）/.test(b.text) && /この語を Greekn で検索/.test(b.text) && b.over <= 0, JSON.stringify(b));
    if (touch) {
      await page.click('#cmp-mnav [data-pnav="collected"]'); await page.waitForTimeout(300);
      const c = await page.evaluate(() => ({ row: !document.getElementById('cmp-look').hidden, panel: !document.getElementById('cmp-lookup').hidden, units: window.__compare.visibleUnits().join() }));
      check(`K ${w}：記録する面では切り替えも調べる面も出さない`, !c.row && !c.panel && c.units === 'collected', JSON.stringify(c));
      await page.click('#cmp-mnav [data-pnav="text"]'); await page.waitForTimeout(500);
      const d = await st();
      check(`K ${w}：読むへ戻ると「調べる」の状態のまま`, d.panel && d.url === a.url, JSON.stringify(d));
    }
    await page.locator('.cmp-look-b[data-look="read"]:visible').click();
    await page.waitForTimeout(200);
    const e = await st();
    check(`K ${w}：「本文」へ戻ると、箇所・材料・面が同じ`, !e.panel && e.main && e.url === a.url && e.mats === a.mats && e.units === a.units, JSON.stringify({ a, e }));
    if (!touch) check(`K ${w}：選択中の節と語・スクロールの位置が同じ（PC）`, e.sel === a.sel && e.verse === a.verse && e.top === a.top, JSON.stringify({ a, e }));
    else {
      await page.locator('.cmp-look-b[data-look="lookup"]:visible').click(); await page.locator('.cmp-look-b[data-look="read"]:visible').click(); await page.waitForTimeout(200);
      await tapWord(page, LOGOS); await wcReady(page);
      const f0 = await st();
      await page.locator('.cmp-look-b[data-look="lookup"]:visible').click(); await page.locator('.cmp-look-b[data-look="read"]:visible').click(); await page.waitForTimeout(200);
      const f1 = await st();
      check(`K ${w}：往復しても選択中の節と語・語のカード・スクロールの位置が同じ`, f0.sel === LOGOS && f1.sel === f0.sel && f1.verse === f0.verse && f1.wc && f1.top === f0.top, JSON.stringify({ f0, f1 }));
    }
    check(`K ${w}：ページのエラーなし`, page.errors.length === 0, JSON.stringify(page.errors));
    await ctx.close();
  }

  /* ───── スマホ：検索（調べる側・カード）と Greekn 側 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true, noSw: true });
    await page.goto(base + '/prep/jhn/1-1');
    await wsReady(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav .pnav-i'), null, { timeout: 10000 }).catch(() => {});

    /* W9：語を選んでいない。押した直後（同じクリックの処理の直後）の表示を sessionStorage に控えて、移った先で読む */
    await page.click('#cmp-look [data-look="lookup"]');
    await page.evaluate(() => document.getElementById('cmp-lookup').addEventListener('click', () => {
      const l = document.getElementById('pnav-busy');
      sessionStorage.setItem('__busy', JSON.stringify({ line: l ? l.textContent : '', vis: !!l && !l.hidden, btn: (document.querySelector('#cmp-lookup [data-act="search"]') || {}).textContent }));
    }));
    const isSearch = (u) => /^\/(ja\/)?search(\/|$)/.test(new URL(u).pathname);
    await page.route(isSearch, async (route) => { await new Promise((r) => setTimeout(r, 1200)); try { await route.continue(); } catch (_) { /* noop */ } });
    const navP = page.waitForNavigation({ timeout: 120000 });
    await shot(page, 'm-4-lookup-noword');
    await page.click('#cmp-lookup [data-act="search"]');
    await navP;
    const busy = JSON.parse(await page.evaluate(() => sessionStorage.getItem('__busy') || '{}'));
    check('W9 「調べる」側の検索ボタンを押した直後に「Greeknを開いています…」（画面の1行＋ボタンの文字）', busy.vis && busy.line === 'Greeknを開いています…' && busy.btn === '開いています…', JSON.stringify(busy));
    await page.unroute(isSearch);
    const u9 = dec(page.url());
    check('W9 語を選んでいないときは空の検索（/ja/search?fg=/prep/jhn/1-1）', /\/search\?fg=\/prep\/jhn\/1-1$/.test(u9) || /\/search\?fg=%2Fprep/.test(page.url()), u9);
    await page.waitForSelector('#fg-return', { timeout: 60000 }).catch(() => {});
    const rb = await page.evaluate(() => { const n = document.querySelector('#fg-return .fg-return-n'); const a = document.querySelector('#fg-return .fg-return-a'); return { n: n ? n.textContent : '', cut: n ? n.scrollWidth > n.clientWidth + 1 : true, a: a ? a.textContent : '' }; });
    check('W9 戻る帯：戻るボタン（箇所名つき）と短い添え書き「FishGateから検索中」が切れない', /ヨハネの福音書 1:1へ戻る/.test(rb.a) && rb.n === 'FishGateから検索中' && !rb.cut, JSON.stringify(rb));
    await Promise.all([page.waitForNavigation(), page.click('#fg-return .fg-return-a')]);
    await wsReady(page);
    check('W9 元の箇所へ戻れる', /\/prep\/jhn\/1-1$/.test(new URL(page.url()).pathname), page.url());

    /* W10：カードの「調べる」から Greekn へ（#739） */
    await page.waitForFunction(() => document.querySelector('#cmp-mnav .pnav-i'), null, { timeout: 10000 }).catch(() => {});
    await tapWord(page, LOGOS);
    await wcReady(page);
    await page.click('#cmp-wcard [data-wc="lookup"]');
    await page.click('#cmp-lookup [data-lk="home"]');
    await Promise.all([page.waitForNavigation({ timeout: 120000 }), page.click('#cmp-lookup [data-act="search"]')]);
    const u10 = dec(page.url());
    check('W10 「調べる」側の「この語を Greekn で検索」→ /ja/search/λόγος?fg=/prep/jhn/1-1&fgw=1.5', /\/search\/λόγος\?fg=\/prep\/jhn\/1-1&fgw=1\.5$/.test(u10), u10);
    await searchReady(page);
    const g = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.hit-card')].find((c) => c.querySelector('.fg-open'));
      const open = card && card.querySelector('.fg-open'), rec = card && card.querySelector('.fg-rec'), read = card && card.querySelector('.hit-open-btn-lg');
      const cs = (e) => (e ? getComputedStyle(e) : null);
      const lg = document.getElementById('fg-legend');
      const lgr = lg && lg.getBoundingClientRect(), list = document.getElementById('hits-list').getBoundingClientRect();
      return {
        open: open && open.textContent, openBorder: cs(open) && cs(open).borderTopStyle, openWeight: cs(open) && Number(cs(open).fontWeight),
        rec: rec && rec.textContent, recBorder: cs(rec) && cs(rec).borderTopStyle,
        read: read && read.textContent, readBorder: cs(read) && cs(read).borderTopColor, readWeight: cs(read) && Number(cs(read).fontWeight),
        legend: lg ? lg.textContent : '', legendAbove: !!(lgr && lgr.bottom <= list.top + 1), over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    check('W10 「ワークスペースで開く」が実線の主操作。「＋ 記録する」は破線のまま', g.open === 'ワークスペースで開く' && g.openBorder === 'solid' && g.openWeight >= 600 && g.rec === '＋ 記録する' && g.recBorder === 'dashed', JSON.stringify(g));
    check('W10 「読書モードで開く」は読書モードと分かる名前で、主操作より控えめ（枠なし・太字でない）', g.read === '読書モードで開く' && /rgba\(0, 0, 0, 0\)|transparent/.test(g.readBorder) && g.readWeight < 600, JSON.stringify({ read: g.read, b: g.readBorder, w: g.readWeight }));
    check('W10 凡例1行：記録先（ヨハネの福音書 1:1の記録）と七十人訳の扱いが読める。結果の先頭', /ヨハネの福音書 1:1の記録に入ります/.test(g.legend) && /七十人訳（LXX）のヒットにはFishGateのボタンは出ません/.test(g.legend) && g.legendAbove, g.legend);
    check('W10 横にはみ出さない', g.over <= 0, `over=${g.over}`);
    await shot(page, 'm-5-results');
    /* 凡例は閉じられ、閉じたら出さない */
    await page.click('#fg-legend .fg-guide-x');
    await page.reload();
    await searchReady(page);
    check('W10 凡例は閉じられ、閉じた後は出さない', !(await page.$('#fg-legend')));
    await Promise.all([page.waitForNavigation(), page.click('#fg-return .fg-return-a')]);
    await wsReady(page);
    const back = await page.evaluate(() => window.__compare.state.selVid);
    check('W10 戻ると λόγος が選ばれている（カードは出し直さない）', back === LOGOS && (await wcState(page)).vis === false, String(back));
    check('スマホ検索：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, JSON.stringify({ e: page.errors, c: page.csp }));
    await ctx.close();
  }

  /* ───── W11：案内の文 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true, keepHints: true });
    await page.goto(base + '/prep/jhn/1-1');
    await wsReady(page);
    const hint = await page.evaluate(() => (document.querySelector('#cmp-hint .cmp-hint-t') || {}).textContent || '');
    check('W11 初回の案内は実挙動に合う文（語を押すと、意味と次の操作が出ます）', hint === '語を押すと、意味と次の操作が出ます。気になるものは記録して、最後に書き出せます。', hint);
    await page.click('#cmp-mnav [data-pnav="collected"]');
    await page.waitForTimeout(800);
    const empty = await page.evaluate(() => (document.querySelector('.cmp-pane[data-unit="collected"] .cmp-coll-lead') || {}).textContent || '');
    check('W11 記録の空状態は1行だけ（#771：手順の説明は出さない）', empty.trim() === '記録はまだありません。', empty);
    await shot(page, 'm-6-empty');
    await ctx.close();
  }

  /* ───── W12：PC 幅は変えない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + '/prep/jhn/1-1');
    await wsReady(page);
    await tapWord(page, LOGOS);
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open'), null, { timeout: 15000 }).catch(() => {});
    const pc = await page.evaluate(() => ({ wc: getComputedStyle(document.getElementById('cmp-wcard')).display, hidden: document.getElementById('cmp-wcard').hidden, open: (document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open') || {}).dataset?.vid, search: document.querySelectorAll('#cmp-bar [data-act="search"]').length, seg: [...document.querySelectorAll('#cmp-bar .cmp-look-b')].map((b) => b.textContent).join(), nav: getComputedStyle(document.getElementById('cmp-mnav')).display }));
    check('W12 PC：語を押すと右の面の語義が開き、カードは出ない。上部バーは検索ボタンでなく［本文｜調べる］（#738）', pc.open === LOGOS && pc.hidden && pc.wc === 'none' && pc.search === 0 && pc.seg === '本文,調べる' && pc.nav === 'none', JSON.stringify(pc));
    await shot(page, 'pc-1-unchanged');
    /* 幅がスマホへ変わってもカードは勝手に出ない／スマホで出していたカードは PC 幅で閉じる */
    await page.setViewportSize(MOB);
    await page.waitForTimeout(800);
    await tapWord(page, LOGOS);
    await wcReady(page);
    const m = await wcState(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.waitForTimeout(800);
    const p2 = await wcState(page);
    check('W12 スマホ幅で出したカードは、PC 幅に変わると閉じる', m.vis && !p2.vis, JSON.stringify({ m: m.vis, p: p2.vis }));
    check('PC：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, JSON.stringify({ e: page.errors, c: page.csp }));
    await ctx.close();
  }

  /* ───── W13：Greekn へ直接来たとき（fg なし）は見た目を変えない ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true });
    await page.goto(base + '/ja/search/λόγος');
    await searchReady(page);
    const d = await page.evaluate(() => {
      const card = [...document.querySelectorAll('.hit-card')].find((c) => c.querySelector('.fg-open'));
      const open = card && card.querySelector('.fg-open');
      return { open: open && open.textContent, main: !!(open && open.classList.contains('is-main')), read: (card && card.querySelector('.hit-open-btn-lg') || {}).textContent, legend: !!document.getElementById('fg-legend'), ret: !!document.getElementById('fg-return') };
    });
    check('W13 直接来たとき：「ワークスペースで開く」（控えめのまま）・「本文で読む」・凡例なし・戻る帯なし', d.open === 'ワークスペースで開く' && !d.main && d.read === '本文で読む' && !d.legend && !d.ret, JSON.stringify(d));
    check('W13 ページのエラーなし', page.errors.length === 0, JSON.stringify(page.errors));
    await ctx.close();
  }

  /* ───── ホーム：下部ナビも同じ3項目 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, MOB, { touch: true });
    await page.goto(base + '/prep/dashboard');
    await page.waitForFunction(() => document.querySelector('#dsh-nav .pnav-i'), null, { timeout: 30000 }).catch(() => {});
    const dn = await page.$$eval('#dsh-nav .pnav-i', (els) => els.map((e) => ({ l: e.querySelector('.pnav-l').textContent, href: e.getAttribute('href') })));
    check('ホームの下部ナビも3項目（#738）。検索の項目は無い', dn.map((x) => x.l).join() === 'ホーム,読む,記録する' && !dn.some((x) => /search/.test(x.href || '')), JSON.stringify(dn));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
