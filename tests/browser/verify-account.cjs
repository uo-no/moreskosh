#!/usr/bin/env node
/**
 * verify-account.cjs — アカウント基盤（キュー #580）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない）。CSP が Supabase への接続を止めると横取りまで届かないので、CSP の許可も同時に確かめる。
 *
 * 確かめること：
 *   A. /account の配信・未ログインの画面（Google／メールリンクだけ。パスワード欄が無い）
 *   B. メールリンク：形の誤りは送らない／正しい形で /auth/v1/otp に送る（戻り先付き）。Google：/auth/v1/authorize?provider=google へ
 *   C. ログイン中：アドレスの表示、最終利用日時の記録（RPC touch_last_active を1回）
 *   D. 無活動30日：31日前ならこの端末をログアウトして知らせる／29日前なら続く
 *   E. ログアウト：この端末＝scope=local、全端末＝scope=global
 *   F. 書き出し（#592）：JSON（機械用の控え。枠1・枠2・設定・生成履歴のすべて）と Markdown（箇所ごとに自分のメモと訳文）
 *   G. 退会：確認を1段挟む。Storage の PDF を消してから RPC delete_my_account
 *   H. /pdf：未ログインは「保存先：この端末」とログインの入口、ログイン中は保存先の切り替え（既定は「アカウント」＝#591）。「アカウント」のときだけ印刷で生成履歴と冊子の印刷用 HTML を保存
 *   I. /prep：保存先「アカウント」で構成をアカウントへ上げる（user_settings）／アカウント側が新しければ端末へ反映して1回だけ読み込み直す
 *   J. API の形：枠1 語カード（本文を持たない）・枠2 からワンタップで枠1へ・枠2 の上限200件の定数
 *
 * 実行：node tests/browser/verify-account.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const STORAGE_KEY = 'sb-qtybsbykpkdkpbfvxnwa-auth-token';
const DAY = 24 * 60 * 60 * 1000;
const USER = { id: '11111111-2222-3333-4444-555555555555', aud: 'authenticated', role: 'authenticated', email: 'reader@example.com', app_metadata: { provider: 'google', providers: ['google', 'email'] }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function sessionJson() {
  const now = Math.floor(Date.now() / 1000);
  return JSON.stringify({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: USER });
}

/* Supabase の模擬：要求を記録し、パスごとに応答する。state で表の中身を持つ */
function mockSupabase(ctx, state) {
  const log = [];
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    log.push({ method: req.method(), path: u.pathname, search: u.search, body });
    state.log = log;
    const json = (status, data, headers) => route.fulfill({ status, contentType: 'application/json', headers: Object.assign({ 'access-control-allow-origin': '*' }, headers || {}), body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const p = u.pathname;
    if (p === '/auth/v1/otp') return json(200, {});
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (p === '/auth/v1/user') return json(200, USER);
    if (p === '/auth/v1/authorize') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>authorize</title>' });
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    /* /prep を使える条件の確認（#594）：既定はサブスクが有効な利用者。state.sub＝null で「申し込みなし」、state.isStudentNow で学生 */
    if (p === '/rest/v1/rpc/is_student') return json(200, !!state.isStudentNow);
    if (p === '/rest/v1/rpc/is_monitor') return json(200, false);  /* #665 */
    if (p === '/rest/v1/subscriptions') {
      const sub = state.sub === undefined ? { status: 'active', plan: 'monthly', current_period_end: new Date(Date.now() + 20 * 86400e3).toISOString(), cancel_at_period_end: false, updated_at: '2026-12-09T00:00:00Z' } : state.sub;
      return json(200, sub ? [sub] : []);
    }
    if (p === '/rest/v1/rpc/delete_my_account') return json(200, null);
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'DELETE') {   /* #768：記録を全部消す（user_id＝本人、kind<>translation）。件数は Content-Range で返す */
        const before = state.collected || [];
        state.collected = before.filter((r) => r.kind === 'translation');
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `*/${before.length - state.collected.length}` } });
      }
      if (req.method() === 'POST') return json(201, Object.assign({ id: 'c1', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }, body));
      return json(200, state.collected || []);
    }
    if (p === '/rest/v1/viewed_items' && (req.method() === 'HEAD' || req.method() === 'DELETE')) {   /* #934：件数と「見たものを全部消す」。件数は Content-Range で返す */
      const n = (state.viewed || []).length;
      if (req.method() === 'DELETE') { state.viewed = []; return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `*/${n}` } }); }
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': n ? `0-${n - 1}/${n}` : '*/0' } });
    }
    if (p === '/rest/v1/viewed_items') return json(req.method() === 'POST' ? 201 : 200, req.method() === 'POST' ? null : (state.viewed || []));
    if (p === '/rest/v1/user_settings') {
      if (req.method() === 'POST') { state.remoteSetting = { key: body.key, value: body.value, updated_at: '2026-12-08T01:00:00Z' }; return json(201, { key: body.key, updated_at: state.remoteSetting.updated_at }); }
      const accept = req.headers()['accept'] || '';
      if (/vnd\.pgrst\.object/.test(accept)) return state.remoteSetting ? json(200, state.remoteSetting) : json(406, { code: 'PGRST116', message: 'no rows' });
      return json(200, state.remoteSetting ? [state.remoteSetting] : []);
    }
    if (p.startsWith('/storage/v1/object/pdf-exports/') && req.method() === 'POST') { (state.uploads = state.uploads || []).push(p); return json(200, { Key: p }); }
    if (p === '/rest/v1/student_declarations') {
      const accept = req.headers()['accept'] || '';
      const one = /vnd\.pgrst\.object/.test(accept);
      if (req.method() === 'POST' && state.failStudentSave) return json(500, { code: 'XX000', message: 'mock failure' });
      if (req.method() === 'POST') { state.student = Object.assign({ declared_at: '2026-12-09T00:00:00Z', updated_at: '2026-12-09T00:00:00Z', student_until: '2027-03-31' }, body); return json(201, state.student); }
      if (req.method() === 'PATCH') { state.student = Object.assign(state.student || {}, body, { student_until: body.graduation_ym ? body.graduation_ym.slice(0, 8) + '28' : state.student.student_until }); return json(200, state.student); }
      if (req.method() === 'DELETE') { state.student = null; return json(204, null); }
      if (one) return state.student ? json(200, state.student) : route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'null' });
      return json(200, state.student ? [state.student] : []);
    }
    if (p === '/rest/v1/highlights') return json(200, req.method() === 'GET' ? (state.highlights || []) : []);   /* #692 */
    if (p === '/rest/v1/pdf_history') {
      if (req.method() === 'POST') return json(201, Object.assign({ id: 'h1', created_at: '2026-12-08T00:00:00Z', pdf_path: null }, body));
      return json(200, state.pdfs || []);
    }
    if (p.startsWith('/storage/v1/object/list/pdf-exports')) return json(200, (state.files || []).map((n) => ({ name: n, id: 'f-' + n })));
    if (p === '/storage/v1/object/pdf-exports' && req.method() === 'DELETE') { state.files = []; return json(200, []); }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, base, { session, lastUsed, extra } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  const state = { log: [] };
  await mockSupabase(ctx, state);
  await ctx.addInitScript(({ key, s, lu, ex }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    if (s) localStorage.setItem(key, s);
    if (lu != null) localStorage.setItem('acct_last_used_v1', String(lu));
    for (const [k, v] of Object.entries(ex || {})) localStorage.setItem(k, v);
  }, { key: STORAGE_KEY, s: session ? sessionJson() : null, lu: lastUsed == null ? null : lastUsed, ex: extra || null });
  const page = await ctx.newPage();
  page.errors = [];
  page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page, state };
}
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
const settle = (page, ms) => page.waitForTimeout(ms || 400);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── A・B：未ログイン ───── */
  {
    const { ctx, page, state } = await newPage(browser, base);
    const res = await page.goto(base + '/account?return=' + encodeURIComponent('/pdf?url=ROM 1:1'));
    await settle(page);
    check('A /account が account-page.html を返す（_redirects）', res.status() === 200 && (await page.title()).startsWith('アカウント'));
    check('A 未ログイン：ログインの面が出て、ログイン中の面は出ない', (await visible(page, '#acct-signin')) && !(await visible(page, '#acct-in')));
    check('A ログイン方式は Google とメールリンクだけ（パスワード欄が無い）', (await page.$$('input[type="password"]')).length === 0 && !!(await page.$('#acct-google')) && !!(await page.$('#acct-email')));
    check('A 戻るのリンクは ?return= の同じサイト内のパス', (await page.$eval('#acct-back', (a) => a.getAttribute('href'))) === '/pdf?url=ROM 1:1');
    check('A メール欄は最初は出ない（「メールでログイン」の奥）', !(await visible(page, '#acct-email')) && await visible(page, '#acct-email-open'));
    await page.click('#acct-email-open');
    check('A 押すと同じ画面にメール欄と「リンクを送る」が出る', (await visible(page, '#acct-email')) && (await visible(page, '#acct-email-go')));
    await page.fill('#acct-email', 'not-an-address');
    await page.$eval('#acct-email-form', (f) => f.requestSubmit ? f.dispatchEvent(new Event('submit', { cancelable: true })) : f.submit());
    await settle(page, 200);
    check('B 形の誤ったアドレスは送らない', !state.log.some((r) => r.path === '/auth/v1/otp') && /形が正しくありません/.test(await page.textContent('#acct-msg')));
    await page.fill('#acct-email', 'reader@example.com');
    await page.click('#acct-email-go');
    await settle(page);
    const otp = state.log.find((r) => r.path === '/auth/v1/otp');
    check('B メールリンク：/auth/v1/otp へ送り、新規作成可・戻り先は ?return= の画面', otp && otp.body.email === 'reader@example.com' && otp.body.create_user === true && new URLSearchParams(otp.search).get('redirect_to') === new URL(base + '/pdf?url=ROM 1:1').href, otp ? JSON.stringify(otp.body) + ' ' + decodeURIComponent(otp.search) : 'なし');
    check('B 送信後の案内（15分・1回だけ）', /リンクを送りました.*15分間・1回だけ/.test(await page.textContent('#acct-msg')));
    check('A・B CSP に止められた接続が無い・画面のエラーなし', !page.csp.length && !page.errors.length, page.csp.concat(page.errors).join(' / '));
    const nav = page.waitForRequest((r) => r.url().startsWith(SB + '/auth/v1/authorize'));
    await page.click('#acct-google');
    const ar = new URL((await nav).url());
    check('B Google：/auth/v1/authorize?provider=google、戻り先付き', ar.searchParams.get('provider') === 'google' && ar.searchParams.get('redirect_to') === new URL(base + '/pdf?url=ROM 1:1').href, ar.search);
    await ctx.close();
  }

  /* ───── C・E・F：ログイン中 ───── */
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() - 2 * DAY });
    state.collected = [
      { id: 'c1', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, lemma: 'εὐαγγέλιον', strong: 'G2098', sense_no: '1', citation: 'NTSJA 2026年版 p.12', body: null },
      { id: 'c2', kind: 'memo', book: 'ROM', chapter: 1, verse: 16, verse_end: null, body: '力＝δύναμις。\n2行目のメモ', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' },
      { id: 'c3', kind: 'translation', book: 'ROM', chapter: 1, verse: 16, verse_end: null, body: '私は福音を恥としない。', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' },
      { id: 'c4', kind: 'memo', book: 'GEN', chapter: 1, verse: 1, verse_end: 2, body: '初めに', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' },
    ];
    state.viewed = [{ id: 7, viewed_at: '2026-12-08T02:00:00Z', book: 'ROM', chapter: 1, verse: 16, lemma: 'δύναμις', strong: 'G1411', lane: 'abbott' }];
    state.remoteSetting = { key: 'prep.compare_config', value: { layout: '3h' }, updated_at: '2026-12-08T01:00:00Z' };
    state.pdfs = [{ id: 'h1', created_at: '2026-12-08T00:00:00Z', target_label: 'ローマ 1:1', target_url: '/pdf?url=ROM%201%3A1', pages: 2, pdf_path: null }];
    await page.goto(base + '/account');
    await settle(page, 800);
    check('C ログイン中：アドレスと方式を表示し、ログインの面は出ない', (await visible(page, '#acct-in')) && !(await visible(page, '#acct-signin')) && /reader@example\.com（Google・メールリンク）/.test(await page.textContent('#acct-who')), await page.textContent('#acct-who'));
    const touches = state.log.filter((r) => r.path === '/rest/v1/rpc/touch_last_active').length;
    check('C 最終利用日時をサーバーに1回記録（touch_last_active）し、端末の最終利用日時を今に更新', touches === 1 && Date.now() - Number(await page.evaluate(() => localStorage.getItem('acct_last_used_v1'))) < 60000, `呼び出し ${touches} 回`);
    await page.reload(); await settle(page, 600);
    check('C 同じ日のうちは再記録しない（1日1回まで）', state.log.filter((r) => r.path === '/rest/v1/rpc/touch_last_active').length === 1);

    const dl = page.waitForEvent('download');
    await page.click('#acct-export');
    const file = await (await dl).path();
    const data = JSON.parse(require('fs').readFileSync(file, 'utf8'));
    check('F 書き出し JSON（機械用の控え）：枠1・枠2・設定・生成履歴・ハイライトのすべて（#592・#692）', data.format === 'moreskosh-account-export' && data.version === 3 && data.collected.length === 4 && data.collected[0].lemma === 'εὐαγγέλιον' && data.viewed.length === 1 && data.viewed[0].lemma === 'δύναμις' && data.settings[0].key === 'prep.compare_config' && data.pdf_history[0].target_label === 'ローマ 1:1' && JSON.stringify(Object.keys(data)) === JSON.stringify(['format', 'version', 'exported_at', 'account', 'collected', 'viewed', 'settings', 'pdf_history', 'student_declaration', 'highlights']) && data.student_declaration === null && Array.isArray(data.highlights), Object.keys(data).join(','));
    const dl2 = page.waitForEvent('download');
    await page.click('#acct-export-txt');
    const d2 = await dl2;
    const txt = require('fs').readFileSync(await d2.path(), 'utf8');
    const iGen = txt.indexOf('\r\n創世記 1:1–2\r\n'); const iRom = txt.indexOf('\r\nローマ人への手紙 1:16\r\n');
    check('F テキストで書き出す（.txt・#601）：箇所ごと（書の順）に手元の訳とメモを本文のまま並べる。# などの書き方は使わない。語カード・見たもの・設定・履歴は入れない',
      /^moreskosh-notes-\d{8}\.txt$/.test(d2.suggestedFilename()) && txt.charCodeAt(0) === 0xFEFF && iGen > 0 && iRom > iGen && txt.indexOf('【手元の訳', iRom) > iRom && txt.includes('私は福音を恥としない。') && txt.includes('力＝δύναμις。\r\n2行目のメモ') && !/^#/m.test(txt) && !txt.includes('εὐαγγέλιον') && !txt.includes('G1411') && !txt.includes('prep.compare_config') && !txt.includes('/pdf?url='),
      txt.slice(0, 300).replace(/\r\n/g, '⏎'));
    const dl3 = page.waitForEvent('download');
    await page.click('#acct-export-docx');
    const d3 = await dl3;
    const docx = require('fs').readFileSync(await d3.path());
    const docXml = docx.toString('utf8');  // 無圧縮の ZIP なので document.xml の文字がそのまま読める
    check('F Word で書き出す（.docx・#601）：ZIP の Word 文書で、.txt と同じ箇所・訳文・メモが入る（箇所は見出し1）',
      /^moreskosh-notes-\d{8}\.docx$/.test(d3.suggestedFilename()) && docx[0] === 0x50 && docx[1] === 0x4B && docXml.includes('word/document.xml') && docXml.indexOf('<w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">創世記 1:1–2') > 0 && docXml.indexOf('ローマ人への手紙 1:16') > docXml.indexOf('創世記 1:1–2') && docXml.includes('私は福音を恥としない。') && docXml.includes('2行目のメモ') && !docXml.includes('εὐαγγέλιον'),
      `${d3.suggestedFilename()} ${docx.length}B`);
    const exportText = await page.textContent('#acct-export-h + p');
    check('F2 書き出しの欄は1行の説明＋3つのボタンだけ（説明の箇条書きを置かない。#594）', await page.$eval('#acct-export-h', (h) => { const sec = h.closest('section'); return sec.querySelectorAll('ul:not(#acct-pdfs), li:not(#acct-pdfs li)').length === 0 && sec.querySelectorAll(':scope > p').length === 1 && sec.querySelectorAll('[data-export]').length === 3; }), exportText);
    check('F 書き出しのボタンは用途の名前で3つ（テキスト・Word・全部の控え）。Markdown・JSON の形式名をボタンに出さない（#601）', (await page.textContent('#acct-export-txt')).trim() === 'テキストで書き出す' && (await page.textContent('#acct-export-docx')).trim() === 'Word で書き出す' && (await page.textContent('#acct-export')).trim() === '全部の控えを書き出す' && !(await page.$('#acct-export-md')) && !/Markdown/.test(await page.textContent('main')), exportText);

    await page.click('#acct-out-local'); await settle(page);
    const lo = state.log.filter((r) => r.path === '/auth/v1/logout');
    check('E この端末でログアウト：scope=local、画面はログインの面へ、端末のセッションを消す', lo.length === 1 && /scope=local/.test(lo[0].search) && (await visible(page, '#acct-signin')) && !(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)), lo.map((r) => r.search).join(' '));
    check('C・E・F 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() });
    await page.goto(base + '/account'); await settle(page, 600);
    await page.click('#acct-out-global'); await settle(page);
    const lo = state.log.filter((r) => r.path === '/auth/v1/logout');
    check('E 全端末でログアウト：scope=global', lo.length === 1 && /scope=global/.test(lo[0].search), lo.map((r) => r.search).join(' '));
    await ctx.close();
  }

  /* ───── K：学生の申告（#599）：申告・変更・取り消し ───── */
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() });
    await page.goto(base + '/account');
    await settle(page, 700);
    /* #594：独立した「学生の申告」の欄はやめ、「ご利用プラン」の欄の1行（状態＋申告・変更へのリンク）に畳んだ */
    check('K0 /account：学生の申告は「ご利用プラン」の欄の中の1行（入力欄なし・状態＋「申告する」のリンク）。独立した欄（見出し）は無い（#600・#594）', (await page.$$('#acct-student input')).length === 0 && (await page.$('#acct-billing #acct-student')) !== null && (await page.$$eval('#acct-student a', (a) => a.map((x) => x.getAttribute('href') + '|' + x.textContent.trim()))).join() === '/account/student|申告する' && /無料で使えます/.test(await page.textContent('#acct-student-status')) && !(await page.$$eval('#acct-in h2', (a) => a.some((x) => x.textContent.trim() === '学生の申告'))));
    await page.click('#acct-student-link');
    await settle(page, 900);
    check('K0b 入口から /account/student へ行け、戻り先は /account', new URL(page.url()).pathname === '/account/student' && (await page.getAttribute('#acct-back', 'href')) === '/account');
    check('K1 申告欄がある（3項目だけ）', await visible(page, '#acct-student-form') && (await page.$$eval('#acct-student-form input', (a) => a.length)) === 3);
    check('K2 未申告では取り消しボタンが無い', !(await visible(page, '#acct-st-cancel')));
    await page.fill('#acct-st-school', 'テスト神学校');
    await page.fill('#acct-st-grade', '2年');
    await page.fill('#acct-st-ym', '2027-03');
    await page.click('#acct-st-save');
    await settle(page, 700);
    const post = state.log.find((l) => l.method === 'POST' && l.path === '/rest/v1/student_declarations');
    check('K3 申告：3項目だけを送る（月初の日付）', post && JSON.stringify(Object.keys(post.body).sort()) === JSON.stringify(['grade', 'graduation_ym', 'school']) && post.body.graduation_ym === '2027-03-01', JSON.stringify(post && post.body));
    check('K4 申告後：期限の表示と取り消しボタン', /2027年3月31日まで/.test(await page.textContent('#acct-student-status')) && await visible(page, '#acct-st-cancel'));
    check('K4b 申告成功：完了の表示と「/prep を開く」の導線（#608）', await visible(page, '#acct-st-done') && (await page.getAttribute('#acct-st-prep', 'href')) === '/prep/home' && /申告を受け付けました/.test(await page.textContent('#acct-st-done-text')));
    await page.fill('#acct-st-ym', '2027-02');
    await page.click('#acct-st-save');
    await settle(page, 700);
    check('K5 変更：PATCH で更新される', state.log.some((l) => l.method === 'PATCH' && l.path === '/rest/v1/student_declarations' && l.body.graduation_ym === '2027-02-01'));
    await page.click('#acct-st-cancel');
    await settle(page, 700);
    check('K5b 取り消し後は完了の表示が消える（#608）', !(await visible(page, '#acct-st-done')));
    check('K6 取り消し：DELETE が飛び、欄が空に戻る', state.log.some((l) => l.method === 'DELETE' && l.path === '/rest/v1/student_declarations') && (await page.inputValue('#acct-st-school')) === '' && !(await visible(page, '#acct-st-cancel')));
    /* K6a：保存が失敗したとき（#608）：エラー文が #acct-msg に出る・完了の表示は出ない・失敗表示がビューポート内にある */
    state.failStudentSave = true;
    await page.fill('#acct-st-school', 'テスト神学校');
    await page.fill('#acct-st-grade', '2年');
    await page.fill('#acct-st-ym', '2027-03');
    await page.click('#acct-st-save');
    await settle(page, 700);
    const failBox = await page.$eval('#acct-msg', (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: window.innerHeight }; });
    check('K6a 申告の保存が失敗：エラー文が #acct-msg に出て、完了の表示は出ず、失敗表示が画面内にある（#608）', (await visible(page, '#acct-msg')) && (await page.getAttribute('#acct-msg', 'class')).includes('err') && /うまくいきませんでした/.test(await page.textContent('#acct-msg')) && !(await visible(page, '#acct-st-done')) && failBox.top >= 0 && failBox.bottom <= failBox.h, JSON.stringify(failBox));
    state.failStudentSave = false;
    await page.click('#acct-st-save');
    await settle(page, 700);
    await page.goto(base + '/account');
    await settle(page, 700);
    check('K6b 申告済みなら /account の1行が「申告済み（卒業月の末日まで）」・リンクは「変更・取り消し」（#594）', (await page.textContent('#acct-student-status')).trim() === '申告済み（2027年3月31日まで）' && (await page.textContent('#acct-student-link')).trim() === '変更・取り消し', await page.textContent('#acct-student-status'));
    check('K7 エラー・CSP 違反なし', page.errors.length === 0 && page.csp.length === 0, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── K2：未ログインで /account/student → /account のログイン案内（ログイン後に戻る） ───── */
  {
    const { ctx, page } = await newPage(browser, base);
    await page.goto(base + '/account/student');
    await settle(page, 900);
    const u = new URL(page.url());
    check('K8 未ログイン：/account/student はログインの案内（/account?return=/account/student）へ', u.pathname === '/account' && u.searchParams.get('return') === '/account/student' && await visible(page, '#acct-signin') && !(await visible(page, '#acct-student-form')), page.url());
    await ctx.close();
  }

  /* ───── D：無活動30日 ───── */
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() - 31 * DAY });
    await page.goto(base + '/account'); await settle(page, 800);
    check('D 31日使っていなければ、この端末をログアウトして知らせる（全端末は切らない）', (await visible(page, '#acct-signin')) && /30日間お使いがなかったため/.test(await page.textContent('#acct-msg')) && !(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)) && !state.log.some((r) => r.path === '/auth/v1/logout' && /global/.test(r.search)) && !state.log.some((r) => r.path === '/rest/v1/rpc/touch_last_active'));
    await page.reload(); await settle(page, 400);
    check('D 知らせは一度だけ', !(await visible(page, '#acct-msg')));
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage(browser, base, { session: true, lastUsed: Date.now() - 29 * DAY });
    await page.goto(base + '/account'); await settle(page, 800);
    check('D 29日なら続く（使っている限りは切れない）', await visible(page, '#acct-in'));
    const r = await page.evaluate(() => [Account._isIdleExpired(Date.now(), Date.now() - 30 * 864e5 - 1), Account._isIdleExpired(Date.now(), Date.now() - 30 * 864e5 + 1000), Account._isIdleExpired(Date.now(), NaN)]);
    check('D 境界：30日を超えたら切る／30日以内は切らない／記録が無ければ切らない', JSON.stringify(r) === '[true,false,false]', JSON.stringify(r));
    await ctx.close();
  }

  /* ───── G：退会 ───── */
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() });
    state.files = ['1-a.pdf', '2-b.html'];
    await page.goto(base + '/account'); await settle(page, 600);
    await page.click('#acct-delete'); await settle(page, 200);
    check('G 退会は確認を1段挟む（押しただけでは消さない）', (await visible(page, '#acct-confirm')) && !state.log.some((r) => r.path === '/rest/v1/rpc/delete_my_account'));
    check('G 退会の確認の中に「消す前に書き出せます」と書き出しの3つのボタン（#594）', /消す前に書き出せます/.test(await page.textContent('#acct-confirm')) && (await page.$$eval('#acct-confirm [data-export]', (a) => a.map((b) => b.dataset.export + '|' + b.textContent.trim()))).join() === 'txt|テキストで書き出す,docx|Word で書き出す,json|全部の控えを書き出す');
    {
      const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
      await page.click('#acct-del-export');
      const d = await dl;
      check('G 確認の中の「全部の控えを書き出す」で JSON が落ち、退会はしない', !!d && /^moreskosh-account-\d{8}\.json$/.test(d.suggestedFilename()) && !state.log.some((r) => r.path === '/rest/v1/rpc/delete_my_account') && (await visible(page, '#acct-confirm')), d && d.suggestedFilename());
    }
    await page.click('#acct-delete-cancel');
    check('G 「やめる」で確認を閉じる', !(await visible(page, '#acct-confirm')));
    await page.click('#acct-delete'); await page.click('#acct-delete-go'); await settle(page, 800);
    const iList = state.log.findIndex((r) => r.path.startsWith('/storage/v1/object/list/pdf-exports'));
    const iDel = state.log.findIndex((r) => r.path === '/storage/v1/object/pdf-exports' && r.method === 'DELETE');
    const iRpc = state.log.findIndex((r) => r.path === '/rest/v1/rpc/delete_my_account');
    const del = state.log[iDel];
    check('G Storage の自分のファイル（旧 PDF・保存した冊子の HTML）を消してから RPC delete_my_account', iList >= 0 && iDel > iList && iRpc > iDel && JSON.stringify(del.body.prefixes) === JSON.stringify([`${USER.id}/1-a.pdf`, `${USER.id}/2-b.html`]), `${iList} ${iDel} ${iRpc}`);
    check('G 退会後はログアウト状態・端末の付帯情報も消える', (await visible(page, '#acct-signin')) && /退会しました/.test(await page.textContent('#acct-msg')) && !(await page.evaluate(() => localStorage.getItem('acct_last_used_v1'))));
    await ctx.close();
  }

  /* ───── G2：FishGate の記録を全部消す（#768） ───── */
  for (const [name, sub] of [['利用中', undefined], ['利用が終わった後', null]]) {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() });
    const row = (id, kind) => ({ id, kind, book: 'ROM', chapter: 8, verse: 28, body: 'x', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' });
    state.collected = [row('1', 'memo'), row('2', 'word_card'), row('3', 'translation'), row('4', 'passage')];
    state.sub = sub;
    await page.goto(base + '/account?return=%2Fprep%2Fhome#records'); await settle(page, 800);
    if (name === '利用中') check('G2 /account#records で記録の欄まで送る', await page.evaluate(() => { const r = document.getElementById('records').getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight; }));
    const deletes = () => state.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'DELETE');
    await page.click('#acct-rec-delete'); await settle(page, 600);
    const t = await page.textContent('#acct-rec-confirm');
    check(`G2 ${name}：確認に消える範囲・残るもの・書き出しの促し（押しただけでは消さない）`, /消えるもの/.test(t) && /消えないもの：手元の訳/.test(t) && /書き出す/.test(t) && !deletes().length, t.replace(/\s+/g, ' '));
    if (name === '利用中') {
      check('G2 件数は手元の訳を数えない', /記録を3件、すべて消します/.test(t), t.replace(/\s+/g, ' '));
      await page.click('#acct-rec-cancel');
      check('G2 「やめる」では消さない', !(await visible(page, '#acct-rec-confirm')) && !deletes().length);
      await page.click('#acct-rec-delete'); await settle(page, 400);
      await page.click('#acct-rec-go'); await settle(page, 600);
      const d = deletes();
      check('G2 本人の行・手元の訳以外だけを消し、件数を知らせる。退会はしない', d.length === 1 && JSON.stringify(state.collected.map((r) => r.id)) === '["3"]' && /記録を3件消しました/.test(await page.textContent('#acct-rec-msg'))
        && !state.log.some((r) => r.path === '/rest/v1/rpc/delete_my_account') && !state.log.some((r) => r.method === 'DELETE' && !['/rest/v1/collected_items', '/rest/v1/place_drafts'].includes(r.path)) && (await visible(page, '#acct-in')), JSON.stringify({ d: d.length, left: state.collected }));
    } else {
      check('G2 利用が終わった後は「0件」と言わず、消せないことを伝えてボタンを押せなくする', /ご利用中でないため/.test(t) && await page.isDisabled('#acct-rec-go') && !deletes().length, t.replace(/\s+/g, ' '));
    }
    await ctx.close();
  }

  /* ───── G3：見たもの（閲覧履歴）だけを全部消す（#934） ───── */
  for (const [name, sub] of [['利用中', undefined], ['利用が終わった後', null]]) {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() });
    state.collected = [{ id: '1', kind: 'memo', book: 'ROM', chapter: 8, verse: 28, body: 'x' }];
    state.viewed = Array.from({ length: 250 }, (_, i) => ({ id: i + 1 }));
    state.sub = sub;
    await page.goto(base + '/account#records'); await settle(page, 800);
    const deletes = () => state.log.filter((r) => r.method === 'DELETE');
    await page.click('#acct-seen-delete'); await settle(page, 600);
    const t = (await page.textContent('#acct-seen-confirm')).replace(/\s+/g, ' ');
    check(`G3 ${name}：確認に消えるもの・残るもの・書き出しの促し（押しただけでは消さない）`, /消えるもの：見たもの/.test(t) && /消えないもの：記録/.test(t) && /書き出す/.test(t) && !deletes().length, t);
    if (name === '利用中') {
      check('G3 件数を出す（200件を超えても全部）', /見たものを250件、すべて消します/.test(t), t);
      await page.click('#acct-seen-cancel');
      check('G3 「やめる」では消さない', !(await visible(page, '#acct-seen-confirm')) && !deletes().length);
      await page.click('#acct-seen-delete'); await settle(page, 400);
      await page.click('#acct-seen-go'); await settle(page, 600);
      const d = deletes();
      check('G3 本人の見たものだけを消し、記録は残る。退会はしない', d.length === 1 && d[0].path === '/rest/v1/viewed_items' && d[0].search.includes('user_id=eq.' + USER.id) && !state.viewed.length && state.collected.length === 1 && /見たものを250件消しました/.test(await page.textContent('#acct-seen-msg')) && !state.log.some((r) => /delete_my_account/.test(r.path)), JSON.stringify(d));
      await page.click('#acct-seen-delete'); await settle(page, 400);
      check('G3 消した後にもう一度開くと「ありません」と出て、押せない', /消せる「見たもの」はありません/.test(await page.textContent('#acct-seen-confirm')) && await page.isDisabled('#acct-seen-go') && (await page.textContent('#acct-seen-go')).trim() === '見たものを削除する', await page.textContent('#acct-seen-go'));
    } else {
      check('G3 利用が終わった後は、消せないことを伝えてボタンを押せなくする', /ご利用中でないため/.test(t) && await page.isDisabled('#acct-seen-go') && !deletes().length, t);
    }
    check(`G3 ${name}：画面のエラーなし`, !page.errors.length && !page.csp.length, page.errors.join());
    await ctx.close();
  }

  /* ───── H：/pdf ───── */
  {
    const { ctx, page } = await newPage(browser, base);
    await page.goto(base + '/pdf'); await settle(page, 600);
    const t = (await page.textContent('[data-account-header]')).trim();
    const href = await page.$eval('[data-account-header] a', (a) => a.getAttribute('href'));
    check('H /pdf 未ログイン：ヘッダー右端に「ログイン」ボタン（戻り先付き）。本文側に保存先の行は無い。登録なしでも使える', t === 'ログイン' && href === '/account?return=%2Fpdf' && !(await page.$('[data-account-badge]')) && await visible(page, '#pdf-form'), `${t} ${href}`);
    check('H /pdf 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }
  for (const target of ['device', 'account', 'default']) {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now(), extra: target === 'default' ? {} : { acct_save_target_v1: JSON.stringify({ pdf: target }) } });
    await ctx.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; window.open = () => null; });
    await page.goto(base + '/pdf?url=' + encodeURIComponent('ローマ 1:1'));
    await page.waitForFunction(() => !document.getElementById('pdf-result').hidden, null, { timeout: 60000 });
    await settle(page, 400);
    const sel = (await page.$('[data-acct-target]')) ? 'selector' : 'account';
    await page.click('#pdf-print'); await settle(page, 600);
    const posts = state.log.filter((r) => r.path === '/rest/v1/pdf_history' && r.method === 'POST');
    if (target === 'device') {
      check('H /pdf ログイン中：過去に「この端末」を選んだ値が残っていても、アカウントに保存する（#628）', sel === 'account' && posts.length === 1, `選択=${sel} 記録=${posts.length}`);
    } else if (target === 'default') {
      check('H /pdf ログイン中：保存先はアカウント（セレクトなし。#591・#628）', sel === 'account' && posts.length === 1, `選択=${sel} 記録=${posts.length}`);
      const av = (await page.textContent('[data-acct-avatar]')).trim();
      const rowGone = !(await page.$('.pdf-acct-row')) && !(await page.$('[data-account-badge]'));
      await page.click('[data-acct-avatar]');
      const em = (await page.textContent('[data-acct-email]')).trim();
      const ah = await page.$eval('[data-acct-account]', (a) => a.getAttribute('href'));
      check('H /pdf ログイン中：ヘッダー右端にアバター（頭文字）、メニューにメール・アカウント(/account)・ログアウト。本文側に行なし', av.length === 1 && em.charAt(0).toUpperCase() === av.toUpperCase() && ah.startsWith('/account') && rowGone && !!(await page.$('[data-acct-logout]')), `${av} ${em} ${ah}`);
      await page.click('[data-acct-logout]'); await settle(page, 600);
      check('H /pdf ログアウト：ヘッダーが「ログイン」ボタンに戻る', (await page.textContent('[data-account-header]')).trim() === 'ログイン');
    } else {
      const b = posts[0] && posts[0].body;
      check('H /pdf 保存先「アカウント」：印刷の操作で冊子の印刷用 HTML を Storage へ保存し、生成履歴（冊子の題・/pdf?url=…・ページ数・保存先）を記録', sel === 'account' && posts.length === 1 && b.target_url.startsWith('/pdf?url=') && b.target_label && Number.isInteger(b.pages) && /^11111111-2222-3333-4444-555555555555\/.+\.html$/.test(b.pdf_path || '') && (state.uploads || []).length === 1, JSON.stringify(b));
    }
    await ctx.close();
  }

  /* ───── I：/prep（設定同期） ───── */
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now(), extra: { compare_config_v1: JSON.stringify({ layout: '2v', font: 1 }) } });
    await page.goto(base + '/prep/rom/1-1-3');
    await page.waitForFunction(() => window.__compare && !document.querySelector('.cmp-loading'), null, { timeout: 30000 });
    await settle(page, 600);
    check('I /prep ログイン中：保存先は既定の「この端末」で、画面には保存先の選択を出さない（#771：アカウント設定だけ）', (await page.evaluate(() => window.Account.getSaveTarget('prep'))) === 'device' && !(await page.$('[data-acct-target]')) && !/保存先/.test(await page.textContent('#cmp-bar')));
    check('I /prep 保存先「この端末」のあいだはアカウントへ上げない', !state.log.some((r) => r.path === '/rest/v1/user_settings'));
    /* #771：切り替えの操作はアカウント設定（/account。verify-prep-places が画面で確かめる）。ここでは切り替わった後の作業台の動きを見る */
    await page.evaluate(() => window.Account.setSaveTarget('prep', 'account')); await settle(page, 800);
    const up = state.log.filter((r) => r.path === '/rest/v1/user_settings' && r.method === 'POST');
    check('I /prep 「アカウント」に切り替えると、アカウントに無い構成を端末から上げる（prep.compare_config）', up.length === 1 && up[0].body.key === 'prep.compare_config' && up[0].body.value && typeof up[0].body.value === 'object', up.map((r) => JSON.stringify(r.body).slice(0, 80)).join(' '));
    /* 構成を変える（文字サイズ）と、まとめてアカウントへ上げる */
    const before = state.log.filter((r) => r.path === '/rest/v1/user_settings' && r.method === 'POST').length;
    await page.click('.cmp-side [data-act="view"]');   /* #941：文字の大きさは左の面の下の「設定」 */
    const fontInputs = await page.$$('#cmp-view input[name="cmp-fs"]');
    if (fontInputs.length) { await fontInputs[2].check(); }
    await settle(page, 2200);
    const after = state.log.filter((r) => r.path === '/rest/v1/user_settings' && r.method === 'POST').length;
    check('I /prep 保存先「アカウント」：構成の変更（文字サイズ）をまとめてアカウントへ上げる', fontInputs.length === 3 && after === before + 1 && state.remoteSetting.value.font === 2, `文字サイズの選択肢 ${fontInputs.length}・送信 ${before}→${after}`);
    check('I /prep 画面のエラーなし・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }
  {
    /* 別の端末でアカウント側が新しくなっている：端末へ反映し、1回だけ読み込み直す */
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now(), extra: { acct_save_target_v1: JSON.stringify({ prep: 'account' }), compare_config_v1: JSON.stringify({ layout: '2v', font: 1 }) } });
    state.remoteSetting = { key: 'prep.compare_config', value: { uiv: 901, layout: '1', panes: ['read'], font: 2 }   /* #901：3面の構成（それより前の構成は初回に3面へ読み替える） */, updated_at: '2026-12-08T05:00:00Z' };
    let loads = 0;
    page.on('load', () => { loads++; });
    await page.goto(base + '/prep/rom/1-1-3');
    await page.waitForTimeout(3000);
    await page.waitForFunction(() => window.__compare && !document.querySelector('.cmp-loading'), null, { timeout: 30000 });
    const cfg = await page.evaluate(() => window.__compare.config);
    check('I /prep アカウント側が新しければ端末へ反映して1回だけ読み込み直す（構成がアカウントの値になる）', loads === 2 && cfg.layout === '1' && cfg.font === 2, `読み込み ${loads} 回・layout=${cfg.layout} font=${cfg.font}`);
    await page.reload(); await page.waitForTimeout(2000);
    check('I /prep 反映済みの版では読み込み直さない（ループしない）', loads === 3);
    await ctx.close();
  }

  /* ───── J：API の形 ───── */
  {
    const { ctx, page, state } = await newPage(browser, base, { session: true, lastUsed: Date.now() });
    await page.goto(base + '/account'); await settle(page, 600);
    const r = await page.evaluate(async () => {
      const out = {};
      await Account.collected.add({ kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, lemma: 'εὐαγγέλιον', strong: 'G2098', sense_no: '1', citation: 'NTSJA 2026年版 p.12', text: '本文のコピー' });
      await Account.viewed.promote({ book: 'ROM', chapter: 1, verse: 16, lemma: 'δύναμις', strong: 'G1411', lane: 'dict' });
      try { await Account.viewed.promote({ book: 'ROM', chapter: 1, verse: 16 }); out.noLemma = 'resolved'; } catch (e) { out.noLemma = e.code; }
      out.limit = 'LIMIT' in Account.viewed;
      out.target = Account.getSaveTarget('prep');
      return out;
    });
    const posts = state.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'POST').map((r) => r.body);
    check('J 枠1 語カード：見出し語・Strong・語義番号・引用ポインタだけを送り、本文のコピー（余計な項目）は送らない', posts[0] && posts[0].citation === 'NTSJA 2026年版 p.12' && !('text' in posts[0]) && !('body' in posts[0]), JSON.stringify(posts[0]));
    check('J 枠2 からワンタップで枠1 の語カードへ（レーンは持ち込まない）・語の無い記録は上げない', posts[1] && posts[1].kind === 'word_card' && posts[1].lemma === 'δύναμις' && posts[1].verse === 16 && !('lane' in posts[1]) && r.noLemma === 'no_lemma', JSON.stringify(posts[1]));
    check('J 枠2 に件数の上限は無い（#934）・保存先の既定は「この端末」', r.limit === false && r.target === 'device', JSON.stringify(r));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
