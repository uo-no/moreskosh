#!/usr/bin/env node
/**
 * verify-prep-greekn.cjs — FishGate Phase A A3：Greekn 連動（キュー #695）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-links.cjs と同じ模擬の collected_items）。
 *
 * 受け入れ条件との対応：
 *   G1. ワークスペースでヨハネ1:1 を開き λόγος を選んだ状態で、ワークスペースに Greekn の入口が無い（#918）。箇所と語つきの URL（/ja/search/λόγος?fg=/prep/JHN/1/1&fgw=1.5）で開くと、
 *       λόγος の検索結果が開き、画面の下に「← ヨハネの福音書 1:1へ戻る」が出ている
 *   G2. 検索結果のヒット（ヨハネ1:14）の「ワークスペースで開く」（#713 で「比較で開く」から改名）→ ワークスペースで /prep/JHN/1/14 を開き、λόγος（1:14 の3語目）を選び、
 *       箇所バーに「← 検索結果に戻る」と「← ヨハネの福音書 1:1へ戻る」（A1 と同じ置き場所）
 *   G3. 「← 検索結果に戻る」で検索結果へ戻り、別のヒット（ヨハネ2:22）も比較で開ける。箇所バーの「← 戻る」で元の箇所へ戻ると、
 *       ヨハネ1:1・λόγος の選択・記録タブ（右の面のタブ）が遷移前どおり。Greekn の「← 戻る」からも同じ
 *   G4. ブラウザの「戻る」：元の箇所 → 検索結果 → 比較表示 → 検索結果 → 元の箇所 と戻っても、どの画面も壊れない
 *   G5. ヒットの「＋ 記録する」：kind＝search・起点 JHN 1:1・行き先 JHN 1:14・要約「検索「λόγος」」。「記録済み・メモを足す」になり、もう一度押しても
 *       二重にならない。開き直しても印が付く。ワークスペースの記録タブ（ヨハネ1:1）の「記録した箇所」に「検索から」と要約つきで出る
 *   G6. 語のページ（λόγος）の「＋ 記録する」：既存の語カードと同じ形（kind＝word_card・JHN 1:1・λόγος・G3056・語義番号なし）。
 *       二重にならない。記録タブの「語カード」に出る
 *   G7. Greekn へ直接来た（fg なし）：ボタンは「ワークスペースで開く」で、押すと単独で開く（箇所バーは「← 検索結果に戻る」だけ）。
 *       戻る帯は出ない。未ログインでは Supabase へ一度も通信しない。検索・語のページはそのまま使える
 *   G8. 未ログインで「＋ 記録する」→ 1行の案内（ログイン・登録。戻り先＝この検索結果＋押したヒット）。ログインして戻ると、
 *       押したヒット（ヨハネ1:14）が画面の下に示され、そのまま記録できる。語のページで押した場合は語のページを開き直す
 *   G9. ログイン済みでもご利用プランが無ければ、案内は「ご利用プランを見る」（記録はしない）
 *   G10. 書き出し・コピー：記録した分が既存の形（起点 → 行き先）で出る（Markdown のコピーで確かめる）
 *   G11. 七十人訳のヒット・英語の画面には出さない
 *   G12. スマホ幅（390px）：ワークスペースの下部ナビは5項目（#713 で検索を足した）。検索の入口は下部ナビ（上部バーの虫眼鏡は無い）。検索結果のボタンで横にはみ出さない。
 *        戻る帯は常に見える
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-greekn.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const { openExport, closeExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { openLookup } = require('./lib/prep-mobile-nav.cjs');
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
    db.log.push({ method: req.method(), path: u.pathname, body, url: req.url() });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (/^\/rest\/v1\/rpc\/is_(student|monitor|trial)$/.test(p)) return json(200, false);
    if (p === '/rest/v1/subscriptions') return db.noPlan ? json(200, []) : json(200, ACTIVE_SUB());   /* maybeSingle は配列で受ける（無ければ []） */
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
        const now = new Date(Date.UTC(2026, 11, 16, 0, 0, ++seq)).toISOString();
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
  const ctx = await browser.newContext(Object.assign({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1 }, o.ctx || {}));
  await mockSupabase(ctx, db);
  if (o.signedIn !== false) {
    await ctx.addInitScript(({ key, s }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
    }, { key: STORAGE_KEY, s: sessionJson() });
  }
  /* 初回の案内（#660）は閉じた状態にする（箇所バーの位置を固定するため） */
  await ctx.addInitScript(() => { try { localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); } catch (_) { /* noop */ } });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const wsReady = (page) => page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }).then(() => page.waitForTimeout(800), () => false);
const searchReady = (page) => page.waitForSelector('.hit-card .hit-more-btn', { timeout: 120000 }).then(() => page.waitForTimeout(800), () => false);
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const dec = (u) => { try { return decodeURIComponent(u); } catch (_) { return u; } };
const state = (page) => page.evaluate(() => { if (!window.__compare) return {}; const s = window.__compare.state; return { ref: s.ref, sel: s.selVid, back: s.linkBack && s.linkBack.label, search: s.searchBack, tab: window.__compare.config.insp.tab }; });
/* 書の絞り込み（出現分布の「ヨハネ」）で、ヨハネの福音書のヒットだけにする */
async function filterJohn(page) {
  await page.evaluate(() => { const r = [...document.querySelectorAll('#dist-panel .dist-bar-row')].find((x) => /^ヨハネ$/.test(x.querySelector('.dist-bar-name').textContent.trim())); if (r) r.click(); });
  await page.waitForTimeout(800);
}
const cardOf = async (page, re) => {
  const cards = await page.$$('.hit-card');
  for (const c of cards) { const t = await c.$eval('.hit-ref', (e) => e.textContent).catch(() => ''); if (re.test(t)) return c; }
  return null;
};
/* 節の操作は、節カード右上の「…」メニューの中（#842）。閉じていれば開いてから、中の項目を返す */
const inMenu = async (card, sel) => {
  if (!(await card.$eval('.hit-menu', (m) => m.getClientRects().length > 0))) await (await card.$('.hit-more-btn')).click();
  return card.$(sel);
};
const posts = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── PC：ワークスペースから検索を呼び、比較で開き、戻る ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + '/prep/JHN/1/1');
    await wsReady(page);
    /* 記録タブを開いた状態で語を選ぶ（戻ったときにタブが変わっていないことを確かめるため） */
    await page.click('.cmp-side [data-side-act="rec"]').catch(() => {});
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__compare.selectToken('n43001001005'));
    await page.waitForTimeout(400);
    const before = await state(page);
    await shot(page, 'pc-ws-before');
    /* #918：ワークスペースから Greekn へ行くボタンは無い。Greekn 側の受け方（?fg=・?fgw=）は変えていないので、その URL で開いて続ける */
    const greekn = `${base}/ja/search/${encodeURIComponent('λόγος')}?fg=${encodeURIComponent('/prep/JHN/1/1')}&fgw=1.5`;
    await openLookup(page);
    check('G1 ワークスペースに Greekn の入口は無い（#918）', (await page.$$('[data-act="search"]')).length === 0 && !/Greekn/.test(await page.evaluate(() => document.querySelector('.cmp-pane[data-insp]').innerText)));
    await page.goto(greekn);
    await searchReady(page);
    const label = await page.$eval('#result-query-label', (e) => e.textContent).catch(() => '');
    check('G1 λόγος の検索結果が開く', /λόγος/.test(label) && (await page.$$('.hit-card')).length > 0, label);
    const ret = await page.$eval('#fg-return', (e) => e.textContent).catch(() => '');
    check('G1 画面の下に「← ヨハネの福音書 1:1へ戻る」', /←\s*ヨハネの福音書 1:1へ戻る/.test(ret), ret);
    check('G1 検索の URL に戻り先が残る（syncURL の後）', /fg=%2Fprep%2FJHN%2F1%2F1&fgw=1\.5/.test(page.url()), page.url());
    await shot(page, 'pc-search-from-ws');

    await filterJohn(page);
    let c14 = await cardOf(page, /^ヨハネ1章14節$/);
    check('G2 ヒット（ヨハネ1:14）に「ワークスペースで開く」（#713）と「＋ 記録する」', !!c14 && (await c14.$eval('.fg-open', (e) => e.textContent)) === 'ワークスペースで開く' && (await c14.$eval('.fg-rec', (e) => e.textContent)) === '＋ 記録する');
    await shot(page, 'pc-search-hits');

    /* G5：記録 */
    await (await inMenu(c14, '.fg-rec')).click(); await saveSheet(page);
    await page.waitForFunction(() => [...document.querySelectorAll('.fg-rec')].some((b) => b.textContent === '記録済み・メモを足す'), null, { timeout: 15000 }).catch(() => {});
    const p1 = posts(db);
    const r1 = p1[p1.length - 1] || {};
    check('G5 kind＝search・起点 JHN 1:1・行き先 JHN 1:14・要約', p1.length === 1 && r1.kind === 'search' && r1.book === 'JHN' && r1.chapter === 1 && r1.verse === 1 && r1.citation === 'JHN 1:14' && r1.body === '検索「λόγος」' && !('lemma' in r1), JSON.stringify(r1));
    check('G5 保存した後は「記録済み・メモを足す」', (await c14.$eval('.fg-rec', (e) => e.textContent)) === '記録済み・メモを足す');
    const msg = await c14.$eval('.fg-msg', (e) => e.textContent).catch(() => '');
    check('G5 知らせ（ヨハネの福音書 1:1 の記録に入れた）', /ヨハネの福音書 1:14を.*ヨハネの福音書 1:1 の記録に入れました/.test(msg), msg);
    await (await inMenu(c14, '.fg-rec')).click(); await saveSheet(page);
    await page.waitForTimeout(800);
    check('G5 もう一度押しても二重にならない', posts(db).length === 1);
    await shot(page, 'pc-search-recorded');

    /* G2：ワークスペースで開く */
    await Promise.all([page.waitForNavigation(), (await inMenu(c14, '.fg-open')).click()]);
    await wsReady(page);
    const wu = dec(dec(page.url()));
    const s2 = await state(page);
    check('G2 ワークスペースで /prep/JHN/1/14 を開く（検索結果と語を URL に保つ）', /\/prep\/JHN\/1\/14\?s=\/ja\/search\/λόγος\?fg=\/prep\/JHN\/1\/1&fgw=1\.5&w=14\.3$/.test(wu), wu);
    check('G2 ヒットの語（1:14 の λόγος）を選ぶ', s2.sel === 'n43001014003', s2.sel);
    const barTxt = await page.$eval('#cmp-bar .cmp-bar-place', (e) => e.textContent.replace(/\s+/g, ' ')).catch(() => '');
    check('G2 箇所バーに「← 戻る（検索結果）」と「← 戻る（ヨハネの福音書 1:1）」（#771）', /← 戻る（検索結果）/.test(barTxt) && /← 戻る（ヨハネの福音書 1:1）/.test(barTxt), barTxt);
    const hl = await page.$$eval('.cmp-sel', (els) => els.length > 0 && els.some((e) => /λόγος/.test(e.textContent))).catch(() => false);
    check('G2 対象の語が本文で分かる（選択の印）', hl);
    await shot(page, 'pc-ws-compare');
    /* 再読み込みしても同じ（URL に保持） */
    await page.reload();
    await wsReady(page);
    const s2r = await state(page);
    check('G2 再読み込みしても戻り先と語を保つ', s2r.sel === 'n43001014003' && s2r.back === 'ヨハネの福音書 1:1' && !!s2r.search, JSON.stringify(s2r));

    /* G3：検索結果へ戻り、別のヒットを開く */
    await Promise.all([page.waitForNavigation(), page.click('#cmp-bar [data-search-back]')]);
    await searchReady(page);
    check('G3 「← 検索結果に戻る」で検索結果へ（戻り先も保つ）', /\/ja\/search\/λόγος\?fg=\/prep\/JHN\/1\/1&fgw=1\.5$/.test(dec(page.url())) && !!(await page.$('#fg-return')), dec(page.url()));
    await filterJohn(page);
    c14 = await cardOf(page, /^ヨハネ1章14節$/);
    check('G5 開き直しても記録済みの印', !!c14 && await page.waitForFunction((el) => el.querySelector('.fg-rec').textContent === '記録済み・メモを足す', c14, { timeout: 10000 }).then(() => true, () => false));
    const c222 = await cardOf(page, /^ヨハネ2章22節$/);
    await Promise.all([page.waitForNavigation(), (await inMenu(c222, '.fg-open')).click()]);
    await wsReady(page);
    const s3 = await state(page);
    check('G3 別のヒット（ヨハネ2:22）も比較で開ける', s3.ref.ch === 2 && s3.ref.from === 22 && s3.back === 'ヨハネの福音書 1:1', JSON.stringify(s3));
    /* 箇所バーの「← 戻る」で元の箇所へ */
    await page.click('#cmp-bar [data-act="link-back"]');
    await page.waitForTimeout(1500);
    const s4 = await state(page);
    check('G3 元の箇所（ヨハネ1:1）・λόγος の選択が遷移前どおり。右は離れたときの「辞書」のまま（#901）', s4.ref.ch === 1 && s4.ref.from === 1 && s4.ref.to === 1 && s4.sel === before.sel && s4.tab === 'dict' && !s4.back && !s4.search, JSON.stringify(s4));
    check('G3 戻った後の URL は元の箇所のパスだけ', /\/prep\/JHN\/1\/1$/.test(page.url()), page.url());
    /* G5：記録の一覧（左の面から）に出る */
    await page.click('.cmp-side [data-side-act="rec"]');
    await page.waitForTimeout(500);
    const coll = await page.$eval('.cmp-pane[data-insp="1"] .cmp-body', (b) => b.textContent).catch(() => '');
    check('G5 記録タブ（ヨハネ1:1）の「記録した箇所」に「検索から」と要約', /記録した箇所/.test(coll) && /検索から/.test(coll) && /ヨハネの福音書 1:14/.test(coll) && /検索「λόγος」/.test(coll), coll.slice(0, 300));
    await shot(page, 'pc-ws-back-record');

    /* G10：コピー（Markdown）に出る（#935：「書き出す」→この箇所の一覧から） */
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    const tab = await openExport(page);
    await tab.waitForSelector('#cmp-pex [data-pex="md"]:not([disabled])', { timeout: 20000 });
    await tab.click('#cmp-pex [data-pex="md"]');
    await tab.waitForTimeout(600);
    const md = await tab.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    check('G10 Markdown のコピーの1節に「記録した検索の箇所」と行き先「ヨハネの福音書 1:14」', /### 1節[\s\S]*\n- 記録した検索の箇所：.*ヨハネの福音書 1:14/.test(md), md.slice(0, 300));
    await closeExport(tab);

    /* G3：Greekn の「← 戻る」からも元の箇所へ（もう一度検索へ行って、帯から戻る） */
    await openLookup(page);
    await page.goto(greekn);
    await searchReady(page);
    await Promise.all([page.waitForNavigation(), page.click('#fg-return .fg-return-a')]);
    await wsReady(page);
    const s5 = await state(page);
    check('G3 Greekn の「← 戻る」でも元の箇所・語の選択が遷移前どおり。右は離れたときの「辞書」のまま（#901）', s5.ref.ch === 1 && s5.ref.from === 1 && s5.sel === before.sel && s5.tab === 'dict', JSON.stringify(s5));

    /* G4：ブラウザの「戻る」 */
    const hist = [];
    for (let i = 0; i < 4; i++) {
      await page.goBack().catch((e) => hist.push({ err: String(e).slice(0, 80), ok: true }));
      await page.waitForTimeout(500);
      const u = dec(page.url());
      const pn = new URL(page.url()).pathname;
      if (/^\/(ja\/)?search\//.test(pn)) { await searchReady(page); hist.push({ u, ok: (await page.$$('.hit-card')).length > 0 && !!(await page.$('#fg-return')) }); }
      else if (/^\/prep\//.test(pn)) { const rd = await wsReady(page); const st = await state(page); hist.push({ u, ok: !!st.ref, rd: rd !== false, sel: st.sel, back: st.back }); }
      else hist.push({ u, ok: false });
    }
    check('G4 ブラウザの「戻る」を続けても、どの画面も壊れない', hist.every((h) => h.ok), JSON.stringify(hist));
    const wsHits = hist.filter((h) => /\/prep\/JHN\/1\/1$|\/prep\/JHN\/1\/1#/.test(h.u));
    check('G4 「戻る」で元の箇所まで戻れる（語の選択を履歴に書いてから出るボタンは #918 で無くした。選択つきで戻るのは G3 の「← 戻る」）', wsHits.length > 0, JSON.stringify(wsHits));
    check('G1–G5 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── PC：語のページから語カード ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + '/ja/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/JHN/1/1') + '&fgw=1.5');
    await searchReady(page);
    await page.click('#result-query-label.has-word-page');
    await page.waitForSelector('#igsd-page .fg-rec-word', { timeout: 20000 }).catch(() => {});
    const note = await page.$eval('#igsd-page .fg-word-note', (e) => e.textContent).catch(() => '');
    check('G6 語のページに「＋ 記録する」（ヨハネの福音書 1:1 の λόγος を語カードに）', /ヨハネの福音書 1:1 の λόγος\s*を語カードに/.test(note), note);
    await shot(page, 'pc-word-page');
    await page.click('#igsd-page .fg-rec-word'); await saveSheet(page);
    await page.waitForFunction(() => document.querySelector('#igsd-page .fg-rec-word').textContent === '記録済み・メモを足す', null, { timeout: 15000 }).catch(() => {});
    const p = posts(db);
    const w = p[p.length - 1] || {};
    check('G6 既存の語カードと同じ形（word_card・JHN 1:1・λόγος・G3056・語義番号なし）', p.length === 1 && w.kind === 'word_card' && w.book === 'JHN' && w.chapter === 1 && w.verse === 1 && w.lemma === 'λόγος' && w.strong === 'G3056' && w.sense_no == null && w.citation == null && w.body == null, JSON.stringify(w));
    await page.click('#igsd-page .fg-rec-word'); await saveSheet(page);
    await page.waitForTimeout(800);
    check('G6 もう一度押しても二重にならない', posts(db).length === 1);
    /* 語のページの用例（ヒット）にも同じ操作 */
    check('G6 語のページの用例にも「ワークスペースで開く」・「＋ 記録する」', (await page.$$('#igsd-page .hit-card .fg-open')).length > 0);
    /* 別の語（語を選んでいない元の箇所）では出さない */
    await page.goto(base + '/ja/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/JHN/1/1'));
    await searchReady(page);
    await page.click('#result-query-label.has-word-page');
    await page.waitForSelector('#igsd-page .igsd-head', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(500);
    check('G6 元の箇所で語を選んでいないときは語のページに出さない（語カードは箇所の語に結びつくため）', !(await page.$('#igsd-page .fg-rec-word')));
    await page.goto(base + '/prep/JHN/1/1');
    await wsReady(page);
    await page.click('.cmp-side [data-side-act="rec"]').catch(() => {});
    await page.waitForTimeout(800);
    const coll = await page.$eval('.cmp-pane[data-insp="1"] .cmp-body', (b) => b.textContent).catch(() => '');
    check('G6 記録タブの「語カード」に λόγος', /語カード/.test(coll) && /λόγος/.test(coll), coll.slice(0, 200));
    check('G6 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── 直接来た・未ログイン ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 }, { signedIn: false });
    await page.goto(base + '/ja/search/' + encodeURIComponent('λόγος'));
    await searchReady(page);
    check('G7 戻る帯は出ない', !(await page.$('#fg-return')));
    const c0 = (await page.$$('.hit-card'))[0];
    check('G7 ボタンは「ワークスペースで開く」', (await c0.$eval('.fg-open', (e) => e.textContent)) === 'ワークスペースで開く' && /比べる元の箇所はありません/.test(await c0.$eval('.fg-open', (e) => e.title)));
    check('G7 未ログインでは Supabase へ一度も通信しない', db.log.length === 0, db.log.map((x) => x.path).join(','));
    await filterJohn(page);
    const c14 = await cardOf(page, /^ヨハネ1章14節$/);
    await (await inMenu(c14, '.fg-rec')).click();
    await page.waitForTimeout(400);
    const guide = await c14.$eval('.fg-guide', (e) => e.textContent).catch(() => '');
    const gHref = await c14.$eval('.fg-guide a', (a) => a.getAttribute('href')).catch(() => '');
    check('G8 未ログインで押すと1行の案内（ログイン・登録）', /記録するには、FishGate へのログインが必要です/.test(guide), guide);
    check('G8 案内の戻り先＝この検索結果＋押したヒット', /^\/account\?return=/.test(gHref) && /\/ja\/search\/λόγος\?fgrec=JHN\.1\.14$/.test(dec(dec(gHref.replace(/^\/account\?return=/, '')))), dec(gHref));
    check('G8 案内を出しても通信しない・記録しない', db.log.length === 0 && posts(db).length === 0);
    check('G8 案内は1つだけ（押したヒットの下）', (await page.$$('.fg-guide')).length === 1);
    await shot(page, 'pc-guest-guide');
    /* 単独で開く（元の箇所なし） */
    await Promise.all([page.waitForNavigation(), (await inMenu(c14, '.fg-open')).click()]);
    await page.waitForTimeout(1500);
    check('G7 未ログインでワークスペースを開くと、ログインの案内（戻り先は同じ URL）', /ログインが必要です/.test(await page.textContent('body')) && /^\/prep\/JHN\/1\/14\?s=/.test(await page.$eval('[data-gate-login]', (e) => e.dataset.return).catch(() => '')));
    /* ログインして戻る（案内の戻り先へ、セッションを置いて開く） */
    await page.evaluate(({ key, s }) => { localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); }, { key: STORAGE_KEY, s: sessionJson() });
    await page.goto(base + dec(gHref.replace(/^\/account\?return=/, '')));
    await searchReady(page);
    await page.waitForSelector('#fg-pending', { timeout: 15000 }).catch(() => {});
    const pend = await page.$eval('#fg-pending', (e) => e.textContent).catch(() => '');
    check('G8 ログインして戻ると、押したヒット（ヨハネの福音書 1:14）が示される', /押した箇所（ヨハネの福音書 1:14）/.test(pend), pend);
    check('G8 押したヒットの印は URL に残さない（syncURL が外す）', !/fgrec=/.test(page.url()), page.url());
    await shot(page, 'pc-login-return');
    await page.click('#fg-pending .fg-rec'); await saveSheet(page);
    await page.waitForFunction(() => document.querySelector('#fg-pending .fg-rec').textContent === '記録済み・メモを足す', null, { timeout: 15000 }).catch(() => {});
    const r = posts(db).pop() || {};
    check('G8 そのまま記録できる（元の箇所が無いので起点はヒットの節）', r.kind === 'search' && r.book === 'JHN' && r.chapter === 1 && r.verse === 14 && r.citation === 'JHN 1:14', JSON.stringify(r));
    /* 単独で開く：箇所バーは「← 検索結果に戻る」だけ */
    await page.goto(base + '/prep/JHN/1/14?s=' + encodeURIComponent('/ja/search/λόγος') + '&w=14.3');
    await wsReady(page);
    const s = await state(page);
    check('G7 単独で開く：箇所バーは「← 検索結果に戻る」だけ（元の箇所の「← 戻る」は無い）', !!s.search && !s.back && !!(await page.$('#cmp-bar [data-search-back]')) && !(await page.$('#cmp-bar [data-act="link-back"]')), JSON.stringify(s));
    check('G7–G8 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, [...page.errors, ...page.csp].join(' | '));
    await ctx.close();
  }

  /* ───── 語のページで押した（未ログイン）→ ログイン後に語のページを開き直す ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 }, { signedIn: false });
    await page.goto(base + '/ja/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/JHN/1/1') + '&fgw=1.5');
    await searchReady(page);
    await page.click('#result-query-label.has-word-page');
    await page.waitForSelector('#igsd-page .fg-rec-word', { timeout: 20000 }).catch(() => {});
    await page.click('#igsd-page .fg-rec-word');
    await page.waitForTimeout(300);
    const gHref = await page.$eval('#igsd-page .fg-guide a', (a) => a.getAttribute('href')).catch(() => '');
    check('G8 語のページで押すと案内（戻り先に fgrec=word）', /fgrec=word/.test(dec(gHref)), dec(gHref));
    await page.evaluate(({ key, s }) => { localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); }, { key: STORAGE_KEY, s: sessionJson() });
    await page.goto(base + dec(gHref.replace(/^\/account\?return=/, '')));
    await page.waitForSelector('#igsd-page .fg-rec-word', { timeout: 120000 }).catch(() => {});
    check('G8 ログインして戻ると語のページが開き直り、そのまま押せる', !!(await page.$('#igsd-page .fg-word-row.fg-target .fg-rec-word')));
    await ctx.close();
  }

  /* ───── ご利用プランが無い ───── */
  {
    const db = { rows: [], noPlan: true };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 });
    await page.goto(base + '/ja/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/JHN/1/1') + '&fgw=1.5');
    await searchReady(page);
    const c0 = (await page.$$('.hit-card'))[0];
    await (await inMenu(c0, '.fg-rec')).click();
    await page.waitForSelector('.fg-guide', { timeout: 15000 }).catch(() => {});
    const g = await c0.$eval('.fg-guide', (e) => e.textContent).catch(() => '');
    check('G9 ご利用プランが無ければ「ご利用プランを見る」（記録しない）', /ご利用プランで使えます/.test(g) && /ご利用プランを見る/.test(g) && posts(db).length === 0, g);
    await ctx.close();
  }

  /* ───── 七十人訳・英語の画面 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 1366, height: 900 }, { signedIn: false });
    await page.goto(base + '/ja/search/' + encodeURIComponent('λόγος'));
    await searchReady(page);
    const lxx = await page.$$eval('.hit-card[data-corpus="LXX"]', (cs) => ({ n: cs.length, fg: cs.filter((c) => c.querySelector('.fg-open')).length })).catch(() => ({ n: 0, fg: 0 }));
    const nt = await page.$$eval('.hit-card[data-corpus="NT"]', (cs) => ({ n: cs.length, fg: cs.filter((c) => c.querySelector('.fg-open')).length }));
    check('G11 新約のヒットには出る・七十人訳には出さない', nt.n > 0 && nt.fg === nt.n && lxx.fg === 0, JSON.stringify({ nt, lxx }));
    await page.goto(base + '/en/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/JHN/1/1'));
    await searchReady(page);
    check('G11 英語の画面には出さない（ボタン・戻る帯）', (await page.$$('.fg-open')).length === 0 && !(await page.$('#fg-return')));
    await ctx.close();
  }

  /* ───── スマホ幅 ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 }, { ctx: { isMobile: true, hasTouch: true } });
    await page.goto(base + '/prep/JHN/1/1');
    await wsReady(page);
    await page.evaluate(() => window.__compare.selectToken('n43001001005'));
    await page.waitForTimeout(400);
    const nav = await page.$$eval('#cmp-mnav a, #cmp-mnav button', (x) => x.length).catch(() => 0);
    check('G12 下部ナビは3項目（#775：ホーム／読む／書き出す。調べるは辞書タブへ。#903）', nav === 3, String(nav));
    await openLookup(page);
    check('G12 スマホの辞書タブ・下部ナビ・上部バーに Greekn の入口は無い（#871・#903）', !(await page.$('#cmp-pn [data-act="search"]')) && !(await page.$('#cmp-mnav [data-pnav="search"]')) && !(await page.$('#cmp-bar [data-act="search"]')));
    await shot(page, 'mobile-ws');
    /* Greekn は別に開ける。ワークスペースから来た形（?fg=）の URL で、戻る帯を確かめる */
    await page.goto(`${base}/ja/search/${encodeURIComponent('λόγος')}?fg=${encodeURIComponent('/prep/JHN/1/1-5')}&fgw=1.5`);
    await searchReady(page);
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('G12 検索結果のボタンで横にはみ出さない', ov <= 1, String(ov));
    const rb = await page.$eval('#fg-return', (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; }).catch(() => null);
    check('G12 戻る帯は画面の下に見える', rb && rb.bottom <= rb.h + 1 && rb.top > rb.h - 120, JSON.stringify(rb));
    await shot(page, 'mobile-search');
    await page.evaluate(() => window.scrollBy(0, 1500));
    await page.waitForTimeout(300);
    const rb2 = await page.$eval('#fg-return', (e) => e.getBoundingClientRect().bottom <= innerHeight + 1).catch(() => false);
    check('G12 スクロールしても戻る帯は見える', rb2);
    await filterJohn(page);
    const c14 = await cardOf(page, /^ヨハネ1章14節$/);
    await c14.scrollIntoViewIfNeeded();
    await (await inMenu(c14, '.fg-rec')).click(); await saveSheet(page);
    await page.waitForTimeout(800);
    await shot(page, 'mobile-search-recorded');
    await Promise.all([page.waitForNavigation(), (await inMenu(c14, '.fg-open')).click()]);
    await wsReady(page);
    /* #880：戻れるあいだは、ナビの行の左の「…」が戻る（検索結果から開いたときは検索結果へ）に替わる */
    const dock = await page.evaluate(() => { const d = document.querySelector('#cmp-dockl'); const vis = (e) => { if (!e) return false; const q = e.getBoundingClientRect(); return q.width > 0 && q.left >= 0 && q.right <= innerWidth + 1 && q.bottom <= innerHeight + 1; }; const sb = document.querySelector('#cmp-dockl > .cmp-searchback'); return { back: vis(sb) ? sb.getAttribute('aria-label') : '', href: sb ? sb.getAttribute('href') : '', more: !!(d && d.querySelector('.cmp-more-b')), sw: document.documentElement.scrollWidth, w: innerWidth }; });
    check('G12 比較表示：「…」が戻る（検索結果へ）に替わり、画面内に見える（#880）', dock.back === '検索結果に戻る' && /search/.test(dock.href) && !dock.more && dock.sw <= dock.w + 1, JSON.stringify(dock));
    const ov2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('G12 比較表示で横にはみ出さない', ov2 <= 1, String(ov2));
    await shot(page, 'mobile-ws-compare');
    /* 未ログインの案内（スマホ） */
    const g = await newPage(browser, { rows: [] }, { width: 390, height: 844 }, { signedIn: false, ctx: { isMobile: true, hasTouch: true } });
    await g.page.goto(base + '/ja/search/' + encodeURIComponent('λόγος') + '?fg=' + encodeURIComponent('/prep/JHN/1/1') + '&fgw=1.5');
    await searchReady(g.page);
    const gc = (await g.page.$$('.hit-card'))[0];
    await (await inMenu(gc, '.fg-rec')).click();
    await g.page.waitForTimeout(300);
    await gc.scrollIntoViewIfNeeded();
    const ov3 = await g.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('G12 未ログインの案内でも横にはみ出さない', ov3 <= 1 && !!(await gc.$('.fg-guide')), String(ov3));
    await shot(g.page, 'mobile-guest-guide');
    check('G12 ページのエラー・CSP の拒否なし', !page.errors.length && !page.csp.length && !g.page.errors.length && !g.page.csp.length, [...page.errors, ...page.csp, ...g.page.errors, ...g.page.csp].join(' | '));
    await g.ctx.close();
    await ctx.close();
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
