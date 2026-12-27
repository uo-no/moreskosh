#!/usr/bin/env node
/**
 * verify-prep-dict-search.cjs — FishGate スマホ幅の、検索タブを辞書タブへ統合した形（キュー #903）のブラウザ検証
 *
 *   T1. パネルのタブは 比較・関連・辞書 の3つだけ（新約・旧約とも。閉じた帯も同じ並び）
 *   T2. 語を選んでいない辞書：上部の入口と節の語の塊が見え、「この語の用例を調べる」は無い
 *   T3. 語を開くと「この語の用例を調べる」が1つ。押すと既定の条件で結果が出る
 *   T4. 結果は件数と行が先。条件は1行の要約で、開くとチップ。緩める階段と検索式は行の下
 *   T5. 条件を変えられ、入っている・外れている・候補・足す が形で分かれる
 *   T6. プレビューから記録と前／次の結果へ進める。結果へ戻ると進んだ先の行が見える
 *   T7. 「← 戻る」で辞書タブ。開いていた語と、その見えていた高さが同じ
 *   T8. 保存した探し方・最近は見出しに畳まれ、操作は「…」の中。保存・名前・並べ替え・消す（取り消す）
 *   T9. 条件を組み立てる・語を探す欄から結果まで進め、戻ると辞書タブ
 *   T10. 本文で別の語を押すと、結果を出していてもその語の塊。「さきほどの結果を開く」で結果へ
 *   T11. 旧約の辞書は使える入口だけ
 *   T12. PC も同じ統合（#901）：タブは3つ、上部の入口は1組、結果・組み立ては辞書の中身と入れ替わり、「← 戻る」と本文の語で語の行へ。旧約は入口だけ
 *
 * 実行：node tests/browser/verify-prep-dict-search.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const db = { rows: opt.rows || [], saved: [], fail: false, n: 0 };
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const u = new URL(req.url()), p = u.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/saved_lookups') {   /* 書いたものを覚えて返す（空を返すと「ほかの端末で消された」扱いになる） */
      if (req.method() === 'POST') { const b = JSON.parse(req.postData() || '[]'); for (const r of Array.isArray(b) ? b : [b]) { db.saved = db.saved.filter((x) => x.id !== r.id); db.saved.push(Object.assign({ created_at: new Date().toISOString() }, r)); } return route.fulfill(json(201, [])); }
      if (req.method() === 'DELETE') { const m = decodeURIComponent(u.searchParams.get('id') || ''); db.saved = db.saved.filter((x) => !m.includes(x.id)); return route.fulfill(json(200, [])); }
      return route.fulfill(json(200, db.saved));
    }
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'POST') {
        if (db.fail) return route.fulfill(json(500, { message: 'x' }));
        const b = JSON.parse(req.postData() || '{}');
        const now = new Date().toISOString();
        const row = Object.assign({ id: 'c' + (++db.n), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
        db.rows.push(row);
        return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
      }
      if (req.method() === 'DELETE') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); db.rows = db.rows.filter((r) => r.id !== id); return route.fulfill(json(200, [])); }
      const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
      return route.fulfill(json(200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter')))));
    }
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
  if (!opt.raw) await ready(page);
  return { ctx, page, db };
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(700);
}
const settle = async (page) => { await page.waitForTimeout(250); await page.waitForFunction(() => !document.querySelector('#cmp-pn .cmp-loading'), null, { timeout: 15000 }); await page.waitForTimeout(250); };
const LK = '#cmp-lookup ', DT = '#cmp-pn .cmp-dt ';
const tab = async (page, id) => { await page.click(`#cmp-pn [data-pn="${id}"]`); await settle(page); };
const rowsReady = (page) => page.waitForFunction(() => { const a = [...document.querySelectorAll('#cmp-lookup .cmp-lk-r .cmp-lk-gk')].slice(0, 3); return a.length && a.every((x) => x.textContent); }, null, { timeout: 40000 });
const peekReady = (page) => page.waitForFunction(() => { const a = [...document.querySelectorAll('#cmp-lookup .cmp-lk-pv .cmp-lk-gk')]; return a.length && a.every((x) => x.textContent); }, null, { timeout: 20000 });
const n = (page, sel) => page.locator(sel).count();
const vis = (page, sel) => page.locator(sel + ':visible').count();
const tabsOf = (page) => page.$$eval('#cmp-pn .cmp-pn-band [data-pn]', (a) => a.map((x) => x.textContent.trim()).join('|'));
const overX = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('#cmp-pn .cmp-body, #cmp-lookup')].filter((x) => x.offsetParent).map((x) => x.scrollWidth - x.clientWidth)));
const openTop = (page) => page.evaluate(() => { const c = document.querySelector('#cmp-pn .cmp-card.is-open'), b = c && c.closest('.cmp-body'); return c ? [c.dataset.vid, Math.round(c.querySelector('.cmp-card-h').getBoundingClientRect().top - b.getBoundingClientRect().top)] : null; });
/* パネルの中で、下部ナビの手前までに全部が見えているか */
const inView = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(), nav = document.querySelector('#cmp-mnav').getBoundingClientRect().top; const c = document.querySelector('#cmp-pn-c').getBoundingClientRect(); return r.height > 0 && r.top >= c.top - 1 && r.bottom <= nav + 1; }, sel);

async function mobile(browser, base, vp) {
  const W = vp.width + '：', ok = (name, c, d) => check(W + name, c, d);
  const { ctx, page, db } = await open(browser, `${base}/prep/jhn/1-1-18`, { vp });
  /* T1 */
  ok('T1 閉じた帯は 比較・関連・辞書', await tabsOf(page) === '比較|関連|辞書', await tabsOf(page));
  await tab(page, 'dict');
  ok('T1 開いたパネルも同じ並びで、「検索」は無い', await tabsOf(page) === '比較|関連|辞書' && !(await n(page, '[data-pn="lookup"]')));
  /* T2 */
  await page.waitForSelector('#cmp-pn .cmp-inter .cmp-card');
  ok('T2 語の未選択：語を探す欄・「条件を組み立てる」・語の塊が見える', await inView(page, DT + '[data-lk-find]') && await inView(page, DT + '[data-lk="build"]') && await inView(page, '#cmp-pn .cmp-inter .cmp-card'));
  ok('T2 語の未選択では「この語の用例を調べる」が見えない', await vis(page, '#cmp-pn [data-lk="run-token"]') === 0);
  ok('T2 保存・最近が無ければ見出しも出さない', await n(page, DT + '[data-lk="fold"]') === 0);
  ok('T2 「条件を組み立てる」は小さな行ボタン', await page.$eval(DT + '[data-lk="build"]', (b) => b.offsetWidth < 160));
  ok('T2 横はみ出しなし', await overX(page) <= 0, String(await overX(page)));
  await shot(page, vp.width + '-01-dict-none');
  /* T3 */
  const vid = await page.evaluate(() => window.__compare.state.range.find((t) => t.lemma === 'ζωή').verseId);
  await page.evaluate((v) => window.__compare.selectToken(v), vid); await settle(page);
  await page.waitForSelector('#cmp-pn .cmp-card.is-open .cmp-card-b');
  ok('T3 開いた語の中に「この語の用例を調べる」が1つ', await vis(page, '#cmp-pn [data-lk="run-token"]') === 1 && (await page.locator('#cmp-pn [data-lk="run-token"]:visible').innerText()).trim() === 'この語の用例を調べる');
  await page.waitForTimeout(600);
  await page.$eval('#cmp-pn .cmp-pane .cmp-body', (b) => { b.scrollTop += 30; });
  await page.locator('#cmp-pn [data-lk="run-token"]:visible').scrollIntoViewIfNeeded();   /* 狭い画面では押すまでに送る。控えるのは押す直前の位置 */
  const t0 = await openTop(page), sel0 = await page.evaluate(() => window.__compare.state.selVid);
  await shot(page, vp.width + '-02-dict-open');
  await page.locator('#cmp-pn [data-lk="run-token"]:visible').click();
  await rowsReady(page);
  ok('T3 押すと既定の条件で結果が出る', /節/.test(await page.innerText(LK + '.cmp-lk-count')) && await n(page, LK + '.cmp-lk-r') > 0 && !!(await page.$('#cmp-pn [data-pn="dict"].on')), await page.innerText(LK + '.cmp-lk-count'));
  /* T4 */
  const order = await page.evaluate(() => { const y = (s) => { const e = document.querySelector('#cmp-lookup ' + s); return e ? Math.round(e.getBoundingClientRect().top) : null; }; return { count: y('.cmp-lk-count'), cond: y('.cmp-lk-cond'), rows: y('.cmp-lk-rows'), ladder: y('.cmp-lk-ladder'), fx: y('.cmp-lk-fx') }; });
  ok('T4 件数 → 条件（1行）→ 結果の行 → 緩める → 検索式', order.count < order.cond && order.cond < order.rows && order.rows < order.ladder && order.ladder < order.fx, JSON.stringify(order));
  const cond = await page.evaluate(() => { const d = document.querySelector('#cmp-lookup .cmp-lk-cond'), s = d.querySelector('.cmp-lk-say'); return { open: d.open, h: d.offsetHeight, say: s.textContent, chips: [...d.querySelectorAll('.cmp-lk-chip')].filter((x) => x.checkVisibility()).length }; });
  ok('T4 条件の文は1行で、チップは畳まれている', !cond.open && cond.h <= 48 && cond.say.length > 5 && cond.chips === 0, JSON.stringify(cond));
  ok('T4 最初の結果の行がスクロールなしで見える', await inView(page, LK + '.cmp-lk-r .cmp-lk-rh'));
  ok('T4 横はみ出しなし', await overX(page) <= 0);
  await shot(page, vp.width + '-03-result');
  /* T5 */
  await page.click(LK + '.cmp-lk-cond > summary'); await page.waitForTimeout(200);
  await shot(page, vp.width + '-04-cond');
  const style = () => page.evaluate(() => { const g = (s) => { const e = document.querySelector('#cmp-lookup .cmp-lk-cond ' + s); if (!e) return null; const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopStyle, c.borderTopLeftRadius, c.borderLeftWidth].join(' '); }; return { on: g('.cmp-lk-chip.on'), off: g('.cmp-lk-chip:not(.on):not(.is-none):not(.is-relcand)'), cand: g('.cmp-lk-chip.is-relcand'), add: g('.cmp-lk-chip.is-none') }; });
  const c0 = await page.innerText(LK + '.cmp-lk-count');
  await page.click(LK + '[data-lk="scope"][data-c="nt"]');
  await page.waitForFunction((c) => document.querySelector('#cmp-lookup .cmp-lk-count').innerText !== c, c0, { timeout: 20000 });
  ok('T5 範囲を変えると件数が変わり、条件は開いたまま', await page.$eval(LK + '.cmp-lk-cond', (d) => d.open), `${c0} → ${await page.innerText(LK + '.cmp-lk-count')}`);
  const tg = page.locator(LK + '.cmp-lk-cond .cmp-lk-chip.on [data-lk="toggle"]').last(), tc = await tg.getAttribute('data-c');
  await tg.click(); await page.waitForTimeout(500);
  const sty = await style(), kinds = Object.values(sty).filter(Boolean);
  ok('T5 入っている・外れている・（候補）・足す が形で分かれる', sty.on && sty.off && new Set(kinds).size === kinds.length, JSON.stringify(sty));
  ok('T5 条件を変える ▾ がある', await vis(page, LK + '.cmp-lk-cond .cmp-lk-e') > 0);
  ok('T5 開いた条件の横はみ出しなし', await overX(page) <= 0);
  await page.click(`${LK}.cmp-lk-cond [data-lk="toggle"][data-c="${tc}"]`); await page.waitForTimeout(500);
  await page.click(LK + '.cmp-lk-cond > summary'); await rowsReady(page);
  /* T6 */
  await page.click(`${LK}.cmp-lk-r[data-k="1"] [data-lk="peek"]`); await peekReady(page); await page.waitForTimeout(300);
  ok('T6 プレビューに 記録・前・次・この箇所を読む', await n(page, LK + '[data-lk="rec"]') === 1 && await inView(page, LK + '[data-lk="rec"]') && await inView(page, LK + '[data-lk="peek-prev"]') && await inView(page, LK + '[data-lk="peek-next"]') && await inView(page, LK + '[data-lk="read"]') && await overX(page) <= 0);
  await shot(page, vp.width + '-05-peek');
  const ref = () => page.innerText(LK + '.cmp-lk-rh .cmp-lk-ref');
  const r1 = await ref(), rows0 = db.rows.length;
  await page.click(LK + '[data-lk="rec"]'); await page.waitForSelector('#cmp-memo:not([hidden])'); await page.click('#cmp-memo [data-memo="save"]');
  await page.waitForFunction(() => /記録済み|メモ/.test((document.querySelector('#cmp-lookup [data-lk="rec"]') || {}).innerText || ''), null, { timeout: 10000 }).catch(() => {});
  ok('T6 プレビューから記録できる（プレビューのまま）', db.rows.length === rows0 + 1 && db.rows[rows0].kind === 'search' && await ref() === r1 && /記録済み/.test(await page.innerText(LK + '[data-lk="rec"]')), await page.innerText(LK + '[data-lk="rec"]'));
  await page.click(LK + '[data-lk="peek-next"]'); await peekReady(page);
  const r2 = await ref();
  ok('T6 戻らずに次の結果へ', r2 !== r1 && /^3\//.test((await page.innerText(LK + '.cmp-lk-pg > span')).trim()), `${r1} → ${r2}`);
  await page.click(LK + '[data-lk="peek-prev"]'); await peekReady(page);
  ok('T6 前の結果へ', await ref() === r1);
  await page.click(LK + '[data-lk="peek-prev"]'); await peekReady(page);
  ok('T6 先頭では「前」を押せない', await page.isDisabled(LK + '[data-lk="peek-prev"]'));
  for (let k = 0; k < 9; k++) await page.click(LK + '[data-lk="peek-next"]');
  await peekReady(page); const r9 = await ref();
  await page.click(LK + '[data-lk="peek-off"]'); await rowsReady(page); await page.waitForTimeout(900);
  ok('T6 結果へ戻ると、進んだ先の行が見える', await inView(page, LK + '.cmp-lk-r[data-k="9"] .cmp-lk-rh') && await page.innerText(LK + '.cmp-lk-r[data-k="9"] .cmp-lk-ref') === r9, r9);
  ok('T6 結果の行の「＋ 記録する」も残る', await n(page, LK + '.cmp-lk-r [data-lk="rec"]') >= 10);
  /* T8（保存） */
  await page.click(LK + '[data-lk="pin"]'); await page.waitForTimeout(400);
  ok('T8 保存の知らせに「検索」と書かない', !/検索/.test(await page.innerText('#cmp-toast')) && /辞書/.test(await page.innerText('#cmp-toast')), await page.innerText('#cmp-toast'));
  /* T7 */
  await page.click(LK + '[data-lk="home"]'); await settle(page); await page.waitForTimeout(400);
  await shot(page, vp.width + '-05b-back');
  const t1 = await openTop(page);
  ok('T7 「← 戻る」で辞書タブに戻り、開いていた語と位置が同じ', !!t1 && t1[0] === t0[0] && Math.abs(t1[1] - t0[1]) <= 2 && await page.evaluate(() => window.__compare.state.selVid) === sel0 && !!(await page.$('#cmp-pn [data-pn="dict"].on')), JSON.stringify([t0, t1]));
  /* T8 */
  const top = () => page.$eval('#cmp-pn .cmp-pane .cmp-body', (b) => { b.scrollTop = 0; });
  await top();
  ok('T8 見出しに畳まれ、項目は出ていない', await n(page, DT + '[data-lk="fold"][aria-expanded="false"]') === await n(page, DT + '[data-lk="fold"]') && await n(page, DT + '[data-lk="run-item"]') === 0 && /保存した探し方/.test(await page.innerText(DT + '[data-c="pins"]')));
  await page.click(DT + '[data-c="pins"]');
  ok('T8 開くと項目。消す・保存をやめる は出ていない', await n(page, DT + '[data-lk="run-item"]') === 1 && await n(page, DT + ':is([data-lk="del"], [data-lk="pin"], [data-lk="rename"], [data-lk="up"])') === 0);
  await page.click(DT + '[data-lk="more-item"]');
  ok('T8 「…」の中に操作がそろう', await n(page, DT + '.cmp-dt-ops [data-lk="del"]') === 1 && await n(page, DT + '.cmp-dt-ops [data-lk="pin"]') === 1 && await n(page, DT + '.cmp-dt-ops [data-lk="rename"]') === 1 && await overX(page) <= 0);
  await shot(page, vp.width + '-06-saved');
  await page.click(DT + '[data-lk="rename"]'); await page.fill(DT + '[data-lk-name] input', 'いのち'); await page.press(DT + '[data-lk-name] input', 'Enter'); await page.waitForTimeout(200);
  ok('T8 名前を付けられる', /いのち/.test(await page.innerText(DT + '[data-lk="run-item"]')));
  if (!(await n(page, DT + '.cmp-dt-ops'))) await page.click(DT + '[data-lk="more-item"]');
  await page.click(DT + '[data-lk="del"]'); await page.waitForTimeout(200);
  const gone = await n(page, DT + '[data-c="pins"]') === 0;
  await page.click('#cmp-toast .cmp-toast-b'); await page.waitForTimeout(300);
  ok('T8 消しても取り消せる', gone && await n(page, DT + '[data-c="pins"]') === 1);
  /* T9 */
  await page.click(DT + '[data-lk="build"]'); await page.waitForSelector(LK + '[data-lk="run-build"]');
  ok('T9 組み立ての画面は辞書タブの中', !!(await page.$('#cmp-pn [data-pn="dict"].on')) && await vis(page, '#cmp-pn .cmp-inter') === 0);
  await shot(page, vp.width + '-07-build');
  await page.click(LK + '[data-lk="home"]'); await settle(page); await top();
  await page.fill(DT + '[data-lk-find] input', 'λόγος'); await page.press(DT + '[data-lk-find] input', 'Enter');
  await page.waitForSelector(DT + '[data-lk="run-sugg"]', { timeout: 20000 });
  await shot(page, vp.width + '-08-find');
  await page.locator(DT + '[data-lk="run-sugg"]').first().click(); await rowsReady(page);
  ok('T9 語を探す欄から結果へ', /λόγος/.test((await page.innerText(LK + '.cmp-lk-say')).normalize('NFC')), await page.innerText(LK + '.cmp-lk-say'));
  await tab(page, 'dict');   /* 閉じる */
  await tab(page, 'dict');
  ok('T9 閉じて開き直しても結果のまま', await vis(page, LK + '.cmp-lk-r') > 0);
  /* T10 */
  const other = await page.evaluate(() => { const w = [...document.querySelectorAll('#cmp-main > .cmp-pane .cmp-body [data-token-id]')].filter((x) => { const r = x.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight * 0.3 && r.width > 8; })[0]; w.setAttribute('data-test-w', '1'); return window.__compare.state.byTid.get(String(Number(w.dataset.tokenId))).verseId; });
  await page.click('[data-test-w]'); await settle(page);
  const o1 = await openTop(page);
  ok('T10 本文で語を押すと、その語の塊', !!o1 && o1[0] === other && await vis(page, LK + '.cmp-lk-r') === 0, JSON.stringify([o1, other]));
  await top(); await page.click(DT + '[data-lk="results"]'); await rowsReady(page);
  ok('T10 「さきほどの結果を開く」で結果へ', /λόγος/.test((await page.innerText(LK + '.cmp-lk-say')).normalize('NFC')));
  ok('画面のエラーなし', !page.errors.length, page.errors.join(' / '));
  await ctx.close();
}

/* 関係の候補が2つ以上ある語（1:12 の ἔδωκεν）で、候補の形も分かれる */
async function chips(browser, base) {
  const { ctx, page } = await open(browser, `${base}/prep/jhn/1-12`);
  const vid = await page.evaluate(() => window.__compare.state.range.find((t) => t.lemma === 'δίδωμι').verseId);
  await tab(page, 'dict'); await page.evaluate((v) => window.__compare.selectToken(v), vid); await settle(page);
  await page.locator('#cmp-pn [data-lk="run-token"]:visible').click(); await rowsReady(page);
  await page.click(LK + '.cmp-lk-cond > summary'); await page.waitForTimeout(200);
  const k = await page.evaluate(() => { const q = (s) => document.querySelector('#cmp-lookup .cmp-lk-cond ' + s); const g = (s) => { const c = q(s) && getComputedStyle(q(s)); return c && [c.backgroundColor, c.borderTopStyle, c.borderTopLeftRadius].join(' '); }; return { on: g('.cmp-lk-chip.on'), off: g('.cmp-lk-chip:not(.on):not(.is-none):not(.is-relcand)'), cand: g('.cmp-lk-chip.is-relcand'), add: g('.cmp-lk-chip.is-none') }; });
  check('T5 関係の候補と「足す」も、入っている・外れている条件と形で分かれる', !!k.on && !!k.cand && new Set(Object.values(k).filter(Boolean)).size === Object.values(k).filter(Boolean).length, JSON.stringify(k));
  await shot(page, '390-09-chips');
  await ctx.close();
}

async function ot(browser, base) {
  const { ctx, page } = await open(browser, `${base}/prep/gen/1-1-5`);
  check('T1 旧約のタブも 比較・関連・辞書', await tabsOf(page) === '比較|関連|辞書', await tabsOf(page));
  await tab(page, 'dict'); await page.waitForSelector(DT + '[data-lk-find]');
  check('T11 旧約：使える入口（欄・組み立て）だけ', await vis(page, DT + '[data-lk="build"]') === 1 && await n(page, '#cmp-pn [data-lk="run-token"]') === 0 && await n(page, '#cmp-pn .cmp-card') === 0 && await n(page, '#cmp-pn .cmp-dict-h') === 0);
  await shot(page, 'ot-01-dict');
  await page.fill(DT + '[data-lk-find] input', 'λόγος'); await page.press(DT + '[data-lk-find] input', 'Enter');
  await page.waitForSelector(DT + '[data-lk="run-sugg"]', { timeout: 20000 });
  await page.locator(DT + '[data-lk="run-sugg"]').first().click(); await rowsReady(page);
  await shot(page, 'ot-02-result');
  await page.click(LK + '[data-lk="home"]'); await settle(page);
  await shot(page, 'ot-03-back');
  check('T11 旧約：結果から戻ると辞書タブ', await vis(page, DT + '[data-lk-find]') === 1 && await vis(page, DT + '[data-lk="fold"][data-c="hist"]') === 1);
  check('T11 画面のエラーなし', !page.errors.length, page.errors.join(' / '));
  await ctx.close();
}

async function desktop(browser, base) {
  const { ctx, page } = await open(browser, `${base}/prep/jhn/1-1-18`, { vp: PC });
  const P = '.cmp-pane[data-insp] ', D = P + '.cmp-dt ', idOf = (l) => page.evaluate((x) => window.__compare.state.range.find((t) => t.lemma === x).verseId, l);
  const tabs = () => page.$$eval(P + '.cmp-itab', (a) => a.map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('|'));
  const word = async (l) => { await page.evaluate((v) => window.__compare.selectToken(v, { reveal: true }), await idOf(l)); await page.waitForSelector(P + '.cmp-card.is-open [data-lk="run-token"]'); await page.waitForTimeout(900); };
  await page.click(P + '.cmp-itab[data-itab="dict"]'); await page.waitForSelector(D + '[data-lk="build"]'); await page.waitForTimeout(600);
  check('T12 PC：タブは 比較・関連・辞書。語を探す欄・組み立て・Greekn が辞書の上部に1つずつ。旧い切り替えは無い', await tabs() === '比較|関連|辞書*' && await vis(page, '[data-lk-find]') === 1 && await vis(page, '[data-lk="build"]') === 1 && await vis(page, '[data-act="search"]') === 1 && await n(page, '[data-look], [data-itab="lookup"]') === 0, await tabs());
  check('T12 PC：語を選んでいなければ「この語の用例を調べる」は見えない', await vis(page, '[data-lk="run-token"]') === 0);
  await shot(page, 'pc-01-dict');
  await word('ζωή');
  check('T12 PC：開いた語の中に「この語の用例を調べる」が1つ', await vis(page, '[data-lk="run-token"]') === 1 && (await page.locator(P + '.cmp-card.is-open [data-lk="run-token"]').innerText()).trim() === 'この語の用例を調べる');
  await shot(page, 'pc-02-word');
  await page.click(P + '.cmp-card.is-open [data-lk="run-token"]'); await rowsReady(page);
  check('T12 PC：結果は辞書のタブの中に、語の一覧と入れ替わって出る', await tabs() === '比較|関連|辞書*' && await vis(page, P + LK + '.cmp-lk-r') > 0 && await n(page, P + '.cmp-card, ' + P + '.cmp-dt, ' + P + '.cmp-ichip') === 0);
  await shot(page, 'pc-03-result');
  await page.click(P + '.cmp-itab[data-itab="xref"]'); await page.waitForTimeout(400); await page.click(P + '.cmp-itab[data-itab="dict"]'); await rowsReady(page);
  check('T12 PC：ほかのタブを見て戻っても、結果のまま', await vis(page, LK + '.cmp-lk-r') > 0);
  await page.click(LK + '[data-lk="home"]'); await page.waitForSelector(P + '.cmp-card.is-open'); await page.waitForTimeout(700);
  const back = await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-insp] .cmp-body').getBoundingClientRect(), c = document.querySelector('.cmp-pane[data-insp] .cmp-card.is-open').getBoundingClientRect(); return { on: document.activeElement.dataset.itab, see: c.top >= b.top - 1 && c.top < b.bottom - 40 }; });
  check('T12 PC：「← 戻る」で開いていた語の行が見え、フォーカスは辞書のタブ', back.see && back.on === 'dict' && await vis(page, LK) === 0, JSON.stringify(back));
  await page.click(D + '[data-lk="results"]'); await rowsReady(page);
  await word('φῶς');
  check('T12 PC：結果を出していても、本文の語を押すとその語の行', await vis(page, LK) === 0 && /φῶς/.test((await page.locator(P + '.cmp-card.is-open').innerText()).normalize('NFC')));
  await page.click(D + '[data-lk="build"]'); await page.waitForSelector(LK + '[data-lk="run-build"]');
  check('T12 PC：組み立ても辞書のタブの中', await tabs() === '比較|関連|辞書*');
  await page.click(LK + '[data-lk="home"]'); await page.waitForSelector(D + '[data-lk="fold"][data-c="hist"]');
  await page.click(P + '[data-idist="cooc"]'); await page.waitForTimeout(500);
  check('T12 PC：用例のチップは従来どおり', await page.evaluate(() => document.querySelector('.cmp-pane[data-insp]').dataset.unit) === 'cooc');
  await page.goto(`${base}/prep/gen/1-1-5`); await settle(page);
  check('T12 PC：旧約を開いたときは比較', await tabs() === '比較*|関連|辞書', await tabs());
  await page.click(P + '.cmp-itab[data-itab="dict"]'); await page.waitForSelector(D + '[data-lk-find]'); await page.waitForTimeout(400);
  check('T12 PC：旧約の辞書は使える入口だけ（語の行・見方のチップは無い）', await tabs() === '比較|関連|辞書*' && await n(page, P + '.cmp-card, ' + P + '.cmp-ichip, ' + P + '.cmp-dict-h') === 0);
  await shot(page, 'pc-04-ot');
  await page.fill(D + '[data-lk-find] input', 'λόγος'); await page.press(D + '[data-lk-find] input', 'Enter'); await page.waitForSelector(D + '[data-lk="run-sugg"]', { timeout: 40000 });
  await page.locator(D + '[data-lk="run-sugg"]').first().click(); await rowsReady(page);
  await page.click(LK + '[data-lk="home"]'); await page.waitForSelector(D + '[data-lk-find]');
  check('T12 PC：旧約でも語を探して結果まで進み、戻ると辞書', await tabs() === '比較|関連|辞書*' && await vis(page, LK) === 0);
  check('T12 PC：横はみ出しなし・画面のエラーなし', !page.errors.length && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.errors.join(' / '));
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = srv.url || `http://127.0.0.1:${srv.address ? srv.address().port : srv.port}`;
  const browser = await chromium.launch();
  try {
    for (const w of [390, 320]) await mobile(browser, base, { width: w, height: w === 320 ? 568 : 844 });
    await chips(browser, base);
    await ot(browser, base);
    await desktop(browser, base);
  } finally {
    await browser.close();
    if (srv.close) await srv.close(); else if (srv.server) srv.server.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
