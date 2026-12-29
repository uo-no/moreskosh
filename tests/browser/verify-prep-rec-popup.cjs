#!/usr/bin/env node
/**
 * verify-prep-rec-popup.cjs — 「＋ 記録する」はどの入口でもポップアップを通る／本文の下端に白い帯を残さない（キュー #883）のブラウザ検証
 *
 *   M. #947：語・節の「＋ 記録する」（PC の右の面の見出し・スマホのパネルの右上と本文の下端の「記録する」・関連の行）はどこにも出ない。
 *      PC の「メモ」（語を選んでいれば語のメモ、なければ節のメモ）とスマホの「N節にメモ」は、空では保存できない。記録の一覧を出している間、PC の「メモ」は出ない。
 *      外した入口で作られていた記録（語カード・節・並行箇所・相互参照）は、記録の一覧に出続ける。旧約も同じ
 *   T. #947：スマホの開いたパネルのタブ帯［比較｜関連｜辞書］は、帯の幅の等分割
 *   P. 残した入口ごと（調べた結果、ハイライトの節・語、Greekn のヒット・語のページ）に、スマホ幅・PC 幅で
 *      P1 押すとポップアップが出て、対象の名前・メモ欄・「保存」1つ。保存を押すまで書き込みの通信が無い
 *      P2 背景・閉じる・Esc で閉じると何も保存されない（書きかけは残る）
 *      P3 空のまま保存すると、対象だけ（今までと同じ形の1行）
 *      P4 記録済みなら「記録済み・メモを足す」。同じポップアップでメモを足す・直す・消す。対象は二重に記録しない。開き直してもメモは結び付いている
 *      P5 はじめからメモつきで保存できる（語カードは body、ほかは起点の節のメモを別の行に）。「取り消す」で両方消える
 *   F. 失敗：対象が保存できない／メモだけ保存できない（やり直してもメモだけが送られる）
 *   C. 形（#902）：スマホ幅・横向きは画面中央のポップアップ（背景・角丸は #894 の「比較する翻訳」と同じ値）。入力の盤が出た状態でもメモ欄と「保存」が隠れない。PC は下から
 *   W. 白い帯：語を選んでパネルを閉じた後も、本文の面は画面の下端まで届く（ボタンの有無で高さが変わらない）。ボタンの左でも本文が見える。
 *      パネルを開いている間・閉じた後とも、本文の最後の行をボタンの上まで送れる
 *
 * 使い方：node tests/browser/verify-prep-rec-popup.cjs   /  SHOTS=/tmp/shots で写真も出す  /  ONLY=0,3 で場面を選ぶ  /  JOBS=2 で並べる数を変える
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { SHEET, saveSheet } = require('./lib/record-sheet.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 }, PC = { width: 1366, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, vp, hls = []) {
  const db = { rows: [], hls, writes: [], fail: '', n: 0 };
  const ctx = await browser.newContext(Object.assign({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'ja-JP', serviceWorkers: 'block' }, vp === PC ? {} : { hasTouch: true, isMobile: true }));
  await ctx.route((u) => /^https?:/.test(u.protocol) && u.hostname !== '127.0.0.1' && !u.href.startsWith(SB), (r) => r.abort());
  await ctx.route(SB + '/**', (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
    const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || ''), out = (st, row) => route.fulfill(json(st, one ? row : [row]));
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, one ? ACTIVE_SUB() : [ACTIVE_SUB()]));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/highlights') {
      if (m === 'PATCH') { const h = db.hls.find((x) => x.id === q('id')); db.writes.push(['PATCH', 'highlights']); Object.assign(h, req.postDataJSON()); return out(200, h); }
      return route.fulfill(json(200, m === 'GET' ? db.hls : []));
    }
    if (p !== '/rest/v1/collected_items') return route.fulfill(json(200, []));
    if (m === 'GET') return route.fulfill(json(200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter')) && (!q('verse') || String(r.verse) === q('verse')))));
    const b = m === 'DELETE' ? null : req.postDataJSON();
    db.writes.push([m, b]);
    if (db.fail && b && (db.fail === 'all' || db.fail === b.kind)) return route.fulfill(json(500, { message: 'x' }));
    if (m === 'POST') {
      /* DB の形の制約（20261226000000_word_card_memo.sql）のうち、ここで効くもの */
      if (['parallel', 'xref', 'passage'].includes(b.kind) && b.body != null) return route.fulfill(json(400, { code: '23514', message: 'shape' }));
      const row = Object.assign({ id: 'c' + (++db.n), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: new Date().toISOString() }, b);
      db.rows.push(row); return out(201, row);
    }
    if (m === 'PATCH') { const row = db.rows.find((r) => r.id === q('id')); Object.assign(row, b); return out(200, row); }
    db.rows = db.rows.filter((r) => r.id !== q('id'));
    db.hls.forEach((h) => { if (h.promoted_item_id === q('id')) h.promoted_item_id = null; });
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      for (const k of ['prep_hint_flow_done_v1', 'prep_hint_mine_done_v1', 'prep_hint_rednote_done_v1']) localStorage.setItem(k, '1');
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson() });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  return { ctx, page, db };
}
const ready = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800));
const word = (page, v, i) => page.evaluate(([vv, k]) => { const s = window.__compare.state; const t = [...s.byVid.values()].filter((x) => Number(x.verse) === vv && x.lemma)[k]; window.__compare.selectToken(t.verseId); return t.lemma; }, [v, i]);
const tab = async (page, id) => { if (!(await page.$(`#cmp-pn [data-pn="${id}"].on`))) await page.click(`#cmp-pn [data-pn="${id}"]`); await page.waitForTimeout(700); };

/* 入口1つを、P1〜P5 の順に通す。btn()：いま画面に出ているその入口のボタン。kind：作る行の種類、memoIn：メモの入る所 */
async function entry(name, { page, db, btn, press, kind, title, verse, tag, toast = '.cmp-toast', undo = true, reopen }) {
  const go = press || (async () => { await page.click(btn); });
  const label = () => page.evaluate((s) => (document.querySelector(s) || {}).textContent || '', btn);
  const start = db.rows.length, isWord = kind === 'word_card';
  const rows = () => db.rows.slice(start);
  await page.waitForFunction((s) => { const b = document.querySelector(s); return b && !b.disabled; }, btn, { timeout: 15000 });
  const w0 = db.writes.length;
  check(`P1 ${name}：ボタンは「＋ 記録する」`, (await label()).trim() === '＋ 記録する', await label());
  await go();
  await page.waitForSelector(SHEET, { timeout: 15000 });
  await page.waitForTimeout(400);
  const s = await page.evaluate((q) => { const e = document.querySelector(q), p = e.querySelector('.cmp-memo-p').getBoundingClientRect(); return { h: e.querySelector('h2').textContent, info: e.querySelector('.cmp-memo-w').textContent, ta: e.querySelectorAll('textarea').length, save: [...e.querySelectorAll('[data-memo="save"]')].map((b) => b.textContent).join(), in: p.top >= 0 && Math.round(p.bottom) <= innerHeight && p.left >= 0 && p.right <= innerWidth, top: document.elementFromPoint(p.left + p.width / 2, p.top + 20).closest('.cmp-memo') === e }; }, SHEET);
  check(`P1 ${name}：対象の情報・メモ欄・「保存」1つ`, title.test(s.h) && /を記録$/.test(s.h) && s.info.trim().length > 3 && s.ta === 1 && s.save === '保存' && s.in && s.top, JSON.stringify(s));
  await shot(page, `${name.replace(/[ :：／]/g, '-')}`);
  await page.click(`${SHEET} .cmp-memo-bg`, { position: { x: 5, y: 5 } });
  await go(); await page.waitForSelector(SHEET);
  await page.fill(`${SHEET} textarea`, '書きかけ');
  await page.click(`${SHEET} .cmp-memo-top [data-memo="close"]`);
  await go(); await page.waitForSelector(SHEET);
  const draft = await page.inputValue(`${SHEET} textarea`);
  await page.focus(`${SHEET} textarea`); await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(`P2 ${name}：背景・閉じる・Esc で閉じ、何も送らない。書きかけは残る`, !(await page.$(SHEET)) && draft === '書きかけ' && db.writes.length === w0, JSON.stringify(db.writes.slice(w0)));
  /* 空で保存 */
  await go(); await saveSheet(page, ''); await page.waitForTimeout(500);
  const r = rows()[0] || {};
  check(`P3 ${name}：空のまま保存すると対象だけ`, rows().length === 1 && r.kind === kind && (kind === 'search' ? !!r.body : r.body == null) && Number(r.verse) === verse, JSON.stringify(rows()));
  /* 記録済み */
  if (reopen) await reopen();
  await page.waitForFunction((q) => /記録済み/.test((document.querySelector(q) || {}).textContent || ''), btn, { timeout: 8000 }).catch(() => {});
  check(`P4 ${name}：「記録済み・メモを足す」`, (await label()).trim() === '記録済み・メモを足す', await label());
  const memo = () => (isWord ? rows()[0].body : (rows().find((x) => x.kind === 'memo') || {}).body);
  await go(); await saveSheet(page, 'あとからのメモ'); await page.waitForTimeout(500);
  const m = rows().find((x) => x.kind === 'memo');
  check(`P4 ${name}：メモを足せる（対象は増えない）`, memo() === 'あとからのメモ' && rows().length === (isWord ? 1 : 2) && (isWord || (Number(m.verse) === verse && m.citation === (rows()[0].strong ? `${tag} ${rows()[0].strong}` : tag))), JSON.stringify(rows()));   /* 「調べる」の用例のメモは「箇所＋Strong」（#921） */
  if (reopen) await reopen();
  check(`P4 ${name}：「記録済み・メモを直す」`, (await label()).trim() === '記録済み・メモを直す', await label());
  await go(); await page.waitForSelector(SHEET);
  const had = await page.inputValue(`${SHEET} textarea`), h2 = await page.textContent(`${SHEET} h2`);
  await saveSheet(page, '直したメモ'); await page.waitForTimeout(500);
  check(`P4 ${name}：いまのメモが入っていて、直せる`, had === 'あとからのメモ' && /のメモ$/.test(h2) && memo() === '直したメモ' && rows().length === (isWord ? 1 : 2), JSON.stringify([had, h2, rows()]));
  await go(); await saveSheet(page, ''); await page.waitForTimeout(500);
  check(`P4 ${name}：空にするとメモだけ消える`, rows().length === 1 && memo() == null, JSON.stringify(rows()));
  if (!undo) return;
  /* はじめからメモつき：記録を消してから開き直す */
  db.rows = db.rows.slice(0, start); db.hls.forEach((h) => { h.promoted_item_id = null; });
  await page.reload(); await ready(page);
  await undo();
  await page.waitForFunction((q) => { const b = document.querySelector(q); return b && !b.disabled && /＋ 記録する/.test(b.textContent); }, btn, { timeout: 15000 });
  await go(); await saveSheet(page, 'はじめからのメモ'); await page.waitForTimeout(500);
  const both = rows().length === (isWord ? 1 : 2) && memo() === 'はじめからのメモ';
  const kept = JSON.stringify(rows());
  const ub = await page.$('[data-pnrec="undo"]') || await page.$(`${toast} button`);
  if (ub) await ub.click();
  await page.waitForTimeout(800);
  check(`P5 ${name}：はじめからメモつきで保存でき、「取り消す」で全部消える`, both && rows().length === 0, `${kept} → ${JSON.stringify(rows())}`);
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(await chromium.launch());
  const errors = [];
  try {
    const jobs = [];   /* 場面。互いに独立（それぞれの context と模擬の DB）なので並べて流す */
    for (const vp of [SP, PC]) {
      const mob = vp === SP, W = mob ? 'スマホ' : 'PC';
      /* #947：外した入口はどこにも出ない（新約・旧約。語を選んだとき・選んでいないとき・関連の行） */
      jobs.push(async () => {
        const gone = (page) => page.evaluate(() => ({
          add: [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.closest('#cmp-lookup, .cmp-coll, [data-unit="collected"]') && /記録する|^記録済み/.test(b.textContent.trim())).map((b) => b.textContent.trim()),
          link: document.querySelectorAll('[data-link="rec"]').length,
          pn: [...document.querySelectorAll('#cmp-pn .cmp-pn-rec button')].length,
          memo: [...document.querySelectorAll('[data-pnrec], .cmp-memofab')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()),
        }));
        for (const [path, ot] of [['/prep/mat/27-57-61', false], ['/prep/psa/23', true]]) {
          const { ctx, page } = await open(browser, base + path, vp);
          await page.waitForFunction(() => window.__compare && window.__compare.state.ref && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await page.waitForTimeout(800);
          const seen = [];
          const look = async (where) => { const g = await gone(page); seen.push([where, g]); };
          await look('開いた直後');
          await page.evaluate((v) => window.__compare.selectVerse(v), ot ? 2 : 61); await page.waitForTimeout(500);
          await look('節');
          if (mob) await tab(page, 'xref'); else await page.click('.cmp-itab[data-itab="xref"]');
          await page.waitForTimeout(1500);
          await look('関連');
          const cards = await page.$$eval('.cmp-link-i', (l) => l.length);
          if (!ot) { await word(page, 61, 0); await page.waitForTimeout(800); if (mob) await tab(page, 'dict'); else await page.click('.cmp-itab[data-itab="dict"]'); await page.waitForTimeout(1500); await look('語'); if (mob) { await page.click('#cmp-pn .cmp-pn-b.on'); await page.waitForTimeout(600); await look('語・パネルを閉じた'); } }
          const bad = seen.filter(([w, g]) => g.add.length || g.link || g.pn || g.memo.length > 1 || (w !== '開いた直後' && g.memo.join() !== (mob ? (w.startsWith('語') ? 'この語にメモ' : `${ot ? 2 : 61}節にメモ`) : 'メモ')));
          check(`M1 ${W}${ot ? '（旧約）' : ''}：「＋ 記録する」が出ず、メモの入口は1つ（関連のカード ${cards} 件）`, !bad.length && cards > 0, JSON.stringify(bad.length ? bad : seen));
          errors.push(...page.errors); await ctx.close();
        }
      });
      /* #947：メモの入口（PC＝右の面の見出し・スマホ＝下端の「この語にメモ」／「N節にメモ」）。空では何も作らない */
      jobs.push(async () => {
        const { ctx, page, db } = await open(browser, `${base}/prep/jhn/1-1-14`, vp);
        await ready(page);
        const btn = mob ? '.cmp-memofab' : '.cmp-pane[data-insp="1"] .cmp-pn-rec [data-pnrec]';
        const openIt = async () => { await page.waitForFunction((q) => { const b = document.querySelector(q); return b && !b.disabled; }, btn, { timeout: 15000 }); await page.click(btn); await page.waitForSelector(SHEET, { timeout: 15000 }); await page.waitForTimeout(300); };
        const empty = async () => { const n = db.writes.length; await page.click(`${SHEET} [data-memo="save"]`); await page.fill(`${SHEET} textarea`, '　\n '); await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(400); const m = await page.textContent(`${SHEET} .cmp-memo-msg`); return /本文を書いてから/.test(m) && db.writes.length === n; };
        await page.evaluate(() => window.__compare.selectVerse(7)); await page.waitForTimeout(400);
        await openIt();
        check(`M2 ${W}：節のメモは空・空白では保存できない`, await empty(), JSON.stringify(db.writes));
        await saveSheet(page, '節のメモ'); await page.waitForTimeout(500);
        const r = db.rows[0] || {};
        check(`M2 ${W}：節のメモは自分のメモ1行だけ（対象の行を作らない）`, db.rows.length === 1 && r.kind === 'memo' && r.body === '節のメモ' && Number(r.verse) === 7 && r.citation == null, JSON.stringify(db.rows));
        await page.click('.cmp-toast button'); await page.waitForTimeout(600);
        check(`M2 ${W}：「取り消す」で消える`, db.rows.length === 0, JSON.stringify(db.rows));
        if (mob) {
          /* 語を選んでいる間のボタンは「この語にメモ」（語のメモ。パネルを開いている間も、閉じた後も） */
          await word(page, 12, 2); await tab(page, 'dict'); await page.waitForTimeout(900);
          const openLab = (await page.textContent('.cmp-memofab')).trim();
          /* #947 追加指示：開いたパネルのタブは、帯の幅いっぱいの等分割（命題の入口がある帯で左に寄らない） */
          const tabs = await page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-pn-band').getBoundingClientRect(), l = [...document.querySelectorAll('#cmp-pn .cmp-pn-b')].map((e) => e.getBoundingClientRect()); return { w: l.map((r) => Math.round(r.width)), left: Math.round(l[0].left - b.left), right: Math.round(b.right - l[l.length - 1].right) }; });
          check(`T ${W}：開いたパネルのタブは帯を三等分する`, tabs.w.length === 3 && Math.max(...tabs.w) - Math.min(...tabs.w) <= 1 && tabs.left <= 5 && tabs.right <= 5, JSON.stringify(tabs));
          const inPn = await page.$$eval('#cmp-pn .cmp-pn-rec button', (l) => l.length);
          await page.click('#cmp-pn .cmp-pn-b.on'); await page.waitForTimeout(600);
          const closedLab = (await page.textContent('.cmp-memofab')).trim();
          check(`M3 ${W}：語を選んでいる間は「この語にメモ」1つ（パネルを開いていても閉じても）`, openLab === 'この語にメモ' && closedLab === 'この語にメモ' && !inPn && await page.locator('.cmp-memofab').count() === 1, JSON.stringify([openLab, closedLab, inPn]));
          await openIt();
          const h = await page.textContent(`${SHEET} h2`), info = await page.textContent(`${SHEET} .cmp-memo-w`);
          check(`M3 ${W}：語のメモのシート。空・空白では保存できない`, /1:12 の語のメモ$/.test(h) && info.length > 3 && await empty(), JSON.stringify([h, info, db.writes]));
          await saveSheet(page, '語のメモ'); await page.waitForTimeout(500);
          const x = db.rows[0] || {};
          check(`M3 ${W}：語のメモは語カード1行の body`, db.rows.length === 1 && x.kind === 'word_card' && x.body === '語のメモ' && Number(x.verse) === 12, JSON.stringify(db.rows));
          await openIt();
          const had = await page.inputValue(`${SHEET} textarea`);
          await saveSheet(page, '直した'); await page.waitForTimeout(500);
          check(`M3 ${W}：開き直すといまのメモが入っていて、直せる（行は増えない）`, had === '語のメモ' && db.rows.length === 1 && db.rows[0].body === '直した', JSON.stringify([had, db.rows]));
          await page.evaluate(() => window.__compare.selectVerse(7)); await page.waitForTimeout(500);
          const verseLab = (await page.textContent('.cmp-memofab')).trim();
          check(`M3 ${W}：節を選び直す（語を選んでいない）と「7節にメモ」`, verseLab === '7節にメモ', verseLab);
        } else {
          const show = async () => { await word(page, 1, 1); await page.waitForTimeout(900); };
          await show();
          await openIt();
          const h = await page.textContent(`${SHEET} h2`), info = await page.textContent(`${SHEET} .cmp-memo-w`);
          check(`M3 ${W}：語を選んでいると語のメモのシート。空では保存できない`, /1:1 の語のメモ$/.test(h) && info.length > 3 && await empty(), JSON.stringify([h, info, db.writes]));
          await saveSheet(page, '語のメモ'); await page.waitForTimeout(500);
          const x = db.rows[0] || {};
          check(`M3 ${W}：語のメモは語カード1行の body`, db.rows.length === 1 && x.kind === 'word_card' && x.body === '語のメモ' && Number(x.verse) === 1, JSON.stringify(db.rows));
          await openIt();
          const had = await page.inputValue(`${SHEET} textarea`);
          await saveSheet(page, '直した'); await page.waitForTimeout(500);
          check(`M3 ${W}：開き直すといまのメモが入っていて、直せる（行は増えない）。ボタンは「メモ」のまま`, had === '語のメモ' && db.rows.length === 1 && db.rows[0].body === '直した' && (await page.textContent(btn)) === 'メモ', JSON.stringify([had, db.rows]));
          await page.click('.cmp-side [data-side-act="rec"]'); await page.waitForTimeout(800);
          const off = await page.evaluate(() => ({ btn: document.querySelectorAll('[data-pnrec]').length, form: [...document.querySelectorAll('.cmp-coll-in')].filter((e) => e.offsetParent).length, back: !!document.querySelector('[data-act="rec-back"]') }));
          check(`M4 ${W}：記録の一覧の間は見出しの「メモ」が出ず、入力欄1つ`, off.btn === 0 && off.form === 1 && off.back, JSON.stringify(off));
          await page.click('[data-act="rec-back"]'); await page.waitForTimeout(600);
          check(`M4 ${W}：一覧を閉じると「メモ」が戻る`, !!(await page.$(btn)));
        }
        errors.push(...page.errors); await ctx.close();
      });
      /* #947：外した入口で作られていた記録は、記録の一覧に出続ける */
      jobs.push(async () => {
        const { ctx, page, db } = await open(browser, `${base}/prep/mat/27-57-61`, vp);
        const row = (id, kind, verse, extra) => Object.assign({ id, kind, book: 'MAT', chapter: 27, verse, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: new Date().toISOString() }, extra);
        db.rows.push(row('o1', 'word_card', 57, { lemma: 'ὀψία', strong: 'G3798', body: '以前の語のメモ' }), row('o2', 'passage', 58), row('o3', 'parallel', 61, { citation: 'MRK 15:47' }), row('o4', 'xref', 60, { citation: 'ISA 53:9' }));
        await page.reload(); await ready(page);
        if (mob) { await page.click('#cmp-mnav [data-pnav="export"]'); await page.waitForTimeout(500); await page.click('#cmp-export [data-exp="coll"]'); } else await page.click('.cmp-side [data-side-act="rec"]');
        await page.waitForSelector('.cmp-coll-i', { timeout: 15000 }); await page.waitForTimeout(800);
        const t = await page.evaluate(() => [...document.querySelectorAll('.cmp-coll-i')].map((e) => e.textContent).join('|'));
        check(`M5 ${W}：以前の語カード・節・並行箇所・相互参照が一覧に出る`, ['ὀψία', '以前の語のメモ', '15:47', '53:9'].every((x) => t.includes(x)) && (await page.$$eval('.cmp-coll-i', (l) => l.length)) >= 4, t);
        errors.push(...page.errors); await ctx.close();
      });
      /* 調べた結果 */
      jobs.push(async () => {
        const { ctx, page, db } = await open(browser, `${base}/prep/jhn/1-1-14`, vp);
        await ready(page);
        const show = async () => {
          await word(page, 4, 1); await page.waitForTimeout(1200);
          if (mob) await tab(page, 'dict'); else await page.click('.cmp-itab[data-itab="dict"]');
          await page.waitForSelector('.cmp-card.is-open [data-lk="run-token"]', { timeout: 15000 });
          await page.evaluate(() => document.querySelector('.cmp-card.is-open [data-lk="run-token"]').click());
          await page.waitForSelector('#cmp-lookup [data-lk="scope"][data-c="book"]', { state: 'attached', timeout: 20000 });
          if (mob) await page.click('#cmp-lookup .cmp-lk-cond > summary');   /* #903：スマホ幅の条件は1行の要約に畳んである */
          await page.click('#cmp-lookup [data-lk="scope"][data-c="book"]');
          await page.waitForSelector('.cmp-lk-r:nth-child(3) [data-lk="rec"]', { timeout: 40000 });
          await page.waitForTimeout(800);
        };
        await show();
        const tag = await page.evaluate(() => { const r = document.querySelector('.cmp-lk-r:nth-child(3) .cmp-lk-ref').textContent; return r.match(/(\d+:\d+)/)[1]; });
        const book = await page.evaluate(() => document.querySelector('.cmp-lk-r:nth-child(3) .cmp-lk-ref').textContent);
        await entry(`${W}：調べた結果`, { page, db, btn: '.cmp-lk-r:nth-child(3) [data-lk="rec"]', kind: 'search', title: new RegExp(tag), verse: 4, tag: /ヨハネの福音書/.test(book) ? `JHN ${tag}` : undefined, undo: show });
        errors.push(...page.errors); await ctx.close();
      });
      /* ハイライト（節・語・別の章） */
      const HL = () => [
        { id: 'h1', book: 'LUK', chapter: 1, verse: 3, token_start: null, token_end: null, color: 'blue', surface: null, promoted_item_id: null },
        { id: 'h2', book: 'LUK', chapter: 1, verse: 1, token_start: 8, token_end: 8, color: 'yellow', surface: 'πεπληροφορημένων', promoted_item_id: null },
        { id: 'h3', book: 'MAT', chapter: 5, verse: 3, token_start: null, token_end: null, color: 'green', surface: null, promoted_item_id: null },
      ];
      for (const [color, kind, verse, tag] of [['blue', 'passage', 3, 'LUK 1:3'], ['yellow', 'word_card', 1, null]]) jobs.push(async () => {
        const { ctx, page, db } = await open(browser, `${base}/prep/luk/1-1-4`, vp, HL());
        await ready(page);
        const show = async () => {
          if (mob) { await page.click('#cmp-mnav [data-pnav="export"]'); await page.waitForTimeout(500); await page.click('#cmp-export [data-exp="coll"]'); } else await page.click('.cmp-side [data-side-act="rec"]');
          await page.waitForSelector('.cmp-hl-here', { timeout: 15000 }); await page.waitForTimeout(500);
        };
        await show();
        await entry(`${W}：ハイライト（${kind === 'passage' ? '節' : '語'}）`, { page, db, btn: `.cmp-hl-here .cmp-hl-i[data-color="${color}"] [data-hl="rec"]`, kind, title: /1:\d/, verse, tag, undo: mob ? async () => { if (!(await page.$('.cmp-hl-here'))) await show(); } : async () => { if (!(await page.$('.cmp-hl-here'))) await show(); } });
        if (color === 'blue') {
          /* 別の章の線：記録済みでも、いまのメモを読んで開く */
          await page.evaluate(() => { document.querySelector('.cmp-hl-d').open = true; });
          const far = '.cmp-hl-all .cmp-hl-i[data-color="green"] [data-hl="rec"]';
          await page.click(far); await saveSheet(page, '別の章のメモ'); await page.waitForTimeout(500);
          const rows = db.rows.filter((r) => r.book === 'MAT');
          const lab = await page.textContent(far);
          await page.click(far); await page.waitForSelector(SHEET);
          const had = await page.inputValue(`${SHEET} textarea`);
          await saveSheet(page); await page.waitForTimeout(300);
          check(`P4 ${W}：別の章のハイライトも記録でき、開き直すといまのメモが入っている`, rows.length === 2 && db.hls[2].promoted_item_id === rows[0].id && lab === '記録済み・メモ' && had === '別の章のメモ' && db.rows.filter((r) => r.book === 'MAT').length === 2, JSON.stringify([rows, lab, had]));
        }
        errors.push(...page.errors); await ctx.close();
      });
      /* Greekn のヒット・語のページ */
      jobs.push(async () => {
        const { ctx, page, db } = await open(browser, `${base}/ja/search/${encodeURIComponent('λόγος')}?fg=${encodeURIComponent('/prep/jhn/1-1')}&fgw=1.5`, vp);
        await page.waitForSelector('.hit-card .fg-rec', { state: 'attached', timeout: 120000 });
        await page.waitForTimeout(1200);
        const cite = await page.$eval('.hit-card .fg-rec', (b) => b.dataset.cite);
        const card = `.hit-card:has(.fg-rec[data-cite="${cite}"])`;
        const press = async () => { if (!(await page.$eval(`${card} .hit-menu`, (m) => m.getClientRects().length > 0))) await page.click(`${card} .hit-more-btn`); await page.click(`${card} .fg-rec`); };
        await entry(`${W}：Greekn のヒット`, { page, db, btn: `${card} .fg-rec`, press, kind: 'search', title: /\d+:\d+/, verse: 1, tag: cite, undo: false });
        db.fail = 'all';
        const n0 = db.rows.length;
        await page.click('#result-query-label.has-word-page');
        await page.waitForSelector('#igsd-page .fg-rec-word', { timeout: 20000 });
        await page.click('#igsd-page .fg-rec-word'); await page.waitForSelector(SHEET);
        await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(500);
        check(`F ${W}：Greekn で保存できないときは、閉じずに知らせる`, /記録できませんでした/.test(await page.textContent(`${SHEET} .cmp-memo-msg`)) && db.rows.length === n0);
        db.fail = '';
        await page.click(`${SHEET} .cmp-memo-top [data-memo="close"]`);
        await entry(`${W}：Greekn の語のページ`, { page, db, btn: '#igsd-page .fg-rec-word', kind: 'word_card', title: /1:1 の語/, verse: 1, undo: false });
        errors.push(...page.errors); await ctx.close();
      });
    }

    /* F：ワークスペースの失敗 */
    jobs.push(async () => {
      const { ctx, page, db } = await open(browser, `${base}/prep/luk/1-1-4`, SP, [{ id: 'h1', book: 'LUK', chapter: 1, verse: 3, token_start: null, token_end: null, color: 'blue', surface: null, promoted_item_id: null }]);
      await ready(page);
      await page.click('#cmp-mnav [data-pnav="export"]'); await page.waitForTimeout(500); await page.click('#cmp-export [data-exp="coll"]');
      const btn = '.cmp-hl-here [data-hl="rec"]';
      await page.waitForFunction((q) => { const b = document.querySelector(q); return b && !b.disabled; }, btn);
      db.fail = 'all';
      await page.click(btn); await page.fill(`${SHEET} textarea`, 'メモ'); await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(500);
      const m1 = await page.textContent(`${SHEET} .cmp-memo-msg`), r1 = db.rows.length;
      db.fail = 'memo';
      await page.click(`${SHEET} [data-memo="save"]`); await page.waitForTimeout(500);
      const m2 = await page.textContent(`${SHEET} .cmp-memo-msg`), r2 = db.rows.map((r) => r.kind).join();
      db.fail = '';
      await saveSheet(page); await page.waitForTimeout(400);
      check('F 対象が保存できない → 何も作らない。メモだけ失敗 → やり直すとメモだけ送る', /保存できませんでした/.test(m1) && r1 === 0 && /記録しました。メモは保存できませんでした/.test(m2) && r2 === 'passage' && db.rows.map((r) => r.kind).join() === 'passage,memo', JSON.stringify([m1, r1, m2, r2, db.rows.map((r) => r.kind)]));
      errors.push(...page.errors); await ctx.close();
    });

    /* C：形（#902） */
    const shape = (page) => page.evaluate((q) => {
      const e = document.querySelector(q), p = e.querySelector('.cmp-memo-p'), bg = e.querySelector('.cmp-memo-bg'), r = p.getBoundingClientRect(), b = bg.getBoundingClientRect(), cs = getComputedStyle(p);
      const at = (x, y) => document.elementFromPoint(x, y);
      return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, radius: cs.borderRadius, shadow: cs.boxShadow, bg: getComputedStyle(bg).backgroundColor,
        full: b.width === innerWidth && b.height === innerHeight, under: at(innerWidth / 2, 3) === bg && at(innerWidth / 2, innerHeight - 3) === bg && at(3, innerHeight / 2) === bg };
    }, SHEET);
    const centered = (s) => s.t > 0 && s.b > 0 && s.l > 0 && s.r > 0 && Math.abs(s.t - s.b) <= 1 && Math.abs(s.l - s.r) <= 1;
    /* 入力の盤：見えている範囲（visualViewport）の高さと上の位置を差し替える */
    const keyboard = (page, height, offsetTop) => page.evaluate(([h, o]) => {
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => h });
      Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, get: () => o });
      window.visualViewport.dispatchEvent(new Event('resize'));
    }, [height, offsetTop]);
    /* メモ欄と「保存」が、見えている範囲の中で実際に触れる位置にある */
    const reach = (page, top, bottom) => page.evaluate(async ([q, tp, bt]) => {
      const e = document.querySelector(q), out = {};
      for (const [k, sel] of [['ta', 'textarea'], ['save', '[data-memo="save"]'], ['x', '.cmp-memo-top [data-memo="close"]']]) {
        const n = e.querySelector(sel);
        if (k !== 'x') n.scrollIntoView({ block: 'nearest' });
        const r = n.getBoundingClientRect();
        out[k] = r.top >= tp - 1 && r.bottom <= bt + 1 && n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }
      return out;
    }, [SHEET, top, bottom]);
    /* #933：アドレス表示が重なる帯（見えている範囲の下端から） */
    const BAR = 64;
    const barGap = (page, bottom) => page.evaluate(([q, bt]) => Math.round(bt - document.querySelector(`${q} [data-memo="save"]`).getBoundingClientRect().bottom), [SHEET, bottom]);
    /* 「N節にメモ」も同じシート（長い書きかけでメモ欄が伸びても同じ） */
    for (const [vp, kb] of [[SP, [480, 0]], [SP, [420, 60]], [{ width: 320, height: 568 }, [300, 0]]]) jobs.push(async () => {
      const name = `N節にメモ ${vp.width}×${vp.height}（盤 ${kb[0]}・${kb[1]}）`;
      const { ctx, page, db } = await open(browser, `${base}/prep/jhn/1`, vp);
      await ready(page);
      await page.evaluate(() => window.__compare.selectVerse(3)); await tab(page, 'xref');
      await page.click('.cmp-memofab'); await page.waitForSelector(SHEET);
      await keyboard(page, ...kb); await page.focus(`${SHEET} textarea`);
      await page.fill(`${SHEET} textarea`, '長いメモ\n'.repeat(12)); await page.waitForTimeout(200);
      const g = await reach(page, kb[1], kb[1] + kb[0]), gap = await barGap(page, kb[1] + kb[0]);
      check(`C7 ${name}：メモ欄・「保存」に届き、「保存」の下に ${BAR}px 以上空く`, g.ta && g.save && g.x && gap >= BAR, JSON.stringify({ g, gap }));
      await shot(page, `memo-kb-${vp.width}-${kb[0]}`);
      await saveSheet(page); await page.waitForTimeout(300);
      check(`C8 ${name}：そのまま保存できる`, db.rows.length === 1 && db.rows[0].kind === 'memo', JSON.stringify(db.rows.map((r) => r.kind)));
      errors.push(...page.errors); await ctx.close();
    });
    for (const [vp, kb] of [[SP, [480, 0]], [SP, [420, 60]], [{ width: 320, height: 568 }, [300, 0]], [{ width: 844, height: 390 }, [200, 0]], [{ width: 667, height: 375 }, [190, 20]]]) jobs.push(async () => {
      const name = `${vp.width}×${vp.height}（盤 ${kb[0]}・${kb[1]}）`;
      const { ctx, page, db } = await open(browser, `${base}/prep/jhn/1-1-14`, vp);
      await ready(page);
      if (vp.width <= 760) await page.evaluate(() => window.__compare.selectVerse(1)); else await word(page, 1, 1);
      await page.waitForTimeout(1200);
      const btn = vp.width <= 760 ? '.cmp-memofab' : '.cmp-pane[data-insp="1"] .cmp-pn-rec [data-pnrec]';
      await page.waitForFunction((s) => { const b = document.querySelector(s); return b && !b.disabled; }, btn, { timeout: 15000 });
      await page.click(btn); await page.waitForSelector(SHEET); await page.waitForTimeout(400);
      const s = await shape(page);
      check(`C1 ${name}：中央のポップアップ。背景は全面を覆う。濃さ・角丸・影は #894 の値`, centered(s) && s.full && s.under && s.radius === '16px' && /0\.32\)$|\/ 0\.32\)$/.test(s.bg) && /0px 8px 32px -8px/.test(s.shadow), JSON.stringify(s));
      await shot(page, `shape-${vp.width}x${vp.height}-${kb[0]}`);
      await keyboard(page, ...kb); await page.focus(`${SHEET} textarea`); await page.waitForTimeout(200);
      const top = kb[1], bottom = kb[1] + kb[0];
      const g = await reach(page, top, bottom);
      const box = await shape(page);
      check(`C2 ${name}：入力の盤が出ても、ポップアップは見えている範囲の中。メモ欄・「保存」・× に届く`, g.ta && g.save && g.x && box.t >= top - 1 && vp.height - box.b <= bottom + 1, JSON.stringify({ g, box }));
      await shot(page, `kb-${vp.width}x${vp.height}-${kb[0]}`);
      if (vp.width < vp.height) {
        const gap = await barGap(page, bottom);
        check(`C5 ${name}：「保存」の下に、Safari のアドレス表示の分（${BAR}px 以上）が空く`, gap >= BAR, String(gap));
        await keyboard(page, vp.height, 0); await page.waitForTimeout(200);
        const back = await shape(page);
        check(`C6 ${name}：盤を閉じると中央に戻る`, centered(back), JSON.stringify(back));
        await keyboard(page, ...kb); await page.waitForTimeout(200);
      }
      await page.fill(`${SHEET} textarea`, '盤を出して保存');
      await saveSheet(page); await page.waitForTimeout(300);
      check(`C3 ${name}：そのまま入力して保存できる`, db.rows.length === 1 && db.rows[0].body === '盤を出して保存', JSON.stringify(db.rows));
      errors.push(...page.errors); await ctx.close();
    });
    jobs.push(async () => {
      const { ctx, page } = await open(browser, `${base}/prep/jhn/1-1-14`, PC);
      await ready(page);
      await word(page, 1, 1); await page.waitForTimeout(1200);
      await page.click('.cmp-pane[data-insp="1"] .cmp-pn-rec [data-pnrec]'); await page.waitForSelector(SHEET); await page.waitForTimeout(300);
      const s = await shape(page);
      check('C4 PC は下からのシートのまま', Math.abs(s.b) <= 1 && Math.abs(s.l - s.r) <= 1 && s.radius === '16px 16px 0px 0px', JSON.stringify(s));
      errors.push(...page.errors); await ctx.close();
    });

    /* W：白い帯 */
    for (const vp of [SP, { width: 360, height: 640 }]) jobs.push(async () => {
      const w = vp.width;
      const { ctx, page } = await open(browser, `${base}/prep/jhn/1`, vp);
      await ready(page);
      const geo = () => page.evaluate(() => {
        const b = document.querySelector('.cmp-main > .cmp-pane > .cmp-body'), r = b.getBoundingClientRect(), f = document.querySelector('.cmp-memofab'), fr = f && f.getBoundingClientRect(), band = document.querySelector('#cmp-pn').getBoundingClientRect();
        const left = fr ? document.elementFromPoint(20, fr.top + fr.height / 2) : null;
        return { bottom: Math.round(r.bottom), h: innerHeight, band: Math.round(band.top), fab: fr && { l: fr.left, t: fr.top, b: fr.bottom }, leftIsBody: !!left && b.contains(left) };
      });
      const endOk = () => page.evaluate(() => {
        const b = document.querySelector('.cmp-main > .cmp-pane > .cmp-body'); b.scrollTop = b.scrollHeight;
        const e = [...b.querySelectorAll('.cmp-w, [data-token-id], [data-seg]')].pop().getBoundingClientRect(), f = document.querySelector('.cmp-memofab'), p = document.querySelector('#cmp-pn').getBoundingClientRect();
        return { e: Math.round(e.bottom), lim: Math.round(f ? f.getBoundingClientRect().top : p.top), top: Math.round(b.getBoundingClientRect().top) };
      });
      const g0 = await geo();
      await word(page, 12, 2); await tab(page, 'dict'); await page.waitForTimeout(700);
      const inPanel = await endOk();
      check(`W ${w}：パネルを開いている間、本文の最後の行までパネルの上に送れる`, inPanel.e <= inPanel.lim && inPanel.e > inPanel.top, JSON.stringify(inPanel));
      await page.evaluate(() => { document.querySelector('.cmp-main > .cmp-pane > .cmp-body').scrollTop = 300; });
      await page.click('#cmp-pn .cmp-pn-b.on'); await page.waitForTimeout(700);
      const g1 = await geo();
      await shot(page, `W-closed-${w}`);
      check(`W ${w}：パネルを閉じた後、ボタンが出ていても本文の面は帯の下まで届く（高さは開く前と同じ）`, !!g1.fab && g1.bottom === g0.bottom && g1.bottom >= g1.band && g1.fab.b <= g1.band, JSON.stringify([g0, g1]));
      check(`W ${w}：ボタンの左は空の帯ではなく本文`, g1.leftIsBody && g1.fab.l > 100, JSON.stringify(g1));
      const closed = await endOk();
      check(`W ${w}：閉じた後も、本文の最後の行までボタンの上に送れる`, closed.e <= closed.lim && closed.e > closed.top, JSON.stringify(closed));
      /* 節だけを選んでパネルを開いているとき（N節にメモ）も同じ */
      await page.evaluate(() => window.__compare.selectVerse(20)); await tab(page, 'xref');
      const g2 = await geo(), e2 = await endOk();
      check(`W ${w}：「N節にメモ」をパネルの上に出しているときも、本文の面は短くならず、最後の行まで送れる`, g2.bottom === g0.bottom && !!g2.fab && g2.fab.b <= g2.band && e2.e <= e2.lim && e2.e > e2.top, JSON.stringify([g2, e2]));
      errors.push(...page.errors); await ctx.close();
    });
    const list = jobs.filter((_, k) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(k)));
    await Promise.all(Array.from({ length: Number(process.env.JOBS) || 4 }, async () => { for (let f; (f = list.shift());) await f().catch((e) => check('検証の途中で例外', false, e.stack)); }));
    check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' / '));
  } catch (e) { check('検証の途中で例外', false, e.stack); } finally { await browser.close(); srv.close(); }
  const bad = results.filter((x) => !x).length;
  console.log(bad ? `\n${bad} FAIL / ${results.length}` : `\nALL PASS（${results.length}）`);
  process.exit(bad ? 1 : 0);
})();
