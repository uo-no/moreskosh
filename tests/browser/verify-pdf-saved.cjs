#!/usr/bin/env node
/**
 * verify-pdf-saved.cjs — /pdf の保存と再ダウンロード（キュー #591）のブラウザ検証
 *
 * 本番の _redirects・_headers（CSP）を再現して配信し、Supabase（履歴の表・Storage）は Playwright の模擬（メモリ上）で受ける。
 * 確かめること：
 *   1. 登録なし：保存の欄にログインを促す案内が出る（#628）。印刷しても Supabase へ何も送らない（従来どおり・保存しない）
 *   2. ログイン中（既定＝アカウント）：印刷の操作で冊子の印刷用 HTML を Storage へ上げ、履歴を1件残す。無料枠はこの印刷で消費
 *   3. 開き直すと「保存した冊子」に出る。「開いて印刷」で保存した HTML がそのまま取り出され、印刷の経路に渡る
 *   4. 再ダウンロードは無料枠を消費しない・履歴も保存も増やさない（pdf_quota_v1・pdf_progress_v1 不変、書き込み 0 件）
 *   5. 無料枠が尽きた日でも、保存した冊子は開いて印刷できる
 *   6. 削除は Storage と履歴の両方から消す
 *   7. 過去に端末内（device）を選んだ値が残っていても、保存先はアカウントに統一（#628。値は消さない）
 *   8. Storage に上げられなくても、印刷は止まらず履歴は残る（保存した冊子としては出ない）
 *   9. 画面のエラーなし・CSP の拒否なし
 * 実行：node tests/browser/verify-pdf-saved.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { SB, STORAGE_KEY, sessionJson } = require('./lib/account-session.cjs');

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const Q = '/pdf?url=' + encodeURIComponent('ローマ 1:1');

function mock(ctx, st) {
  st.rows = []; st.files = {}; st.log = [];
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname; const m = req.method();
    const cors = { 'access-control-allow-origin': '*' };
    st.log.push(m + ' ' + p);
    const json = (s, d) => route.fulfill({ status: s, contentType: 'application/json', headers: cors, body: JSON.stringify(d) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    if (p === '/rest/v1/collected_items' || p === '/rest/v1/viewed_items') return m === 'GET' ? json(200, []) : route.fulfill({ status: 201, headers: cors });
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/pdf_history') {
      if (m === 'POST') { const b = req.postDataJSON(); const r = Object.assign({ id: 'h' + (st.rows.length + 1), created_at: new Date().toISOString(), pdf_path: null }, b); st.rows.unshift(r); return json(201, r); }
      if (m === 'DELETE') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); st.rows = st.rows.filter((r) => r.id !== id); return route.fulfill({ status: 204, headers: cors }); }
      return json(200, st.rows);
    }
    if (p.startsWith('/storage/v1/object/pdf-exports/')) {
      const name = decodeURIComponent(p.slice('/storage/v1/object/pdf-exports/'.length));
      if (m === 'POST') { if (st.failUpload) return json(500, { message: 'x' }); st.files[name] = req.postDataBuffer().toString('utf8'); return json(200, { Key: name }); }
      if (m === 'GET') return st.files[name] != null ? route.fulfill({ status: 200, contentType: 'text/plain', headers: cors, body: st.files[name] }) : json(404, { message: 'nf' });
    }
    if (p === '/storage/v1/object/pdf-exports' && m === 'DELETE') { for (const n of (req.postDataJSON().prefixes || [])) delete st.files[n]; return json(200, []); }
    return json(404, { message: 'not mocked ' + p });
  });
}

async function newPage(browser, { session = true, target, st }) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await mock(ctx, st);
  await ctx.addInitScript(({ key, s, tg }) => {
    if (s && !localStorage.getItem(key)) { localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); }
    if (tg) localStorage.setItem('acct_save_target_v1', JSON.stringify({ pdf: tg }));
    window.print = () => { window.__printed = (window.__printed || 0) + 1; };
    window.open = () => null;
    window.confirm = () => true;
  }, { key: STORAGE_KEY, s: session ? sessionJson() : null, tg: target || null });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  return { ctx, page };
}
const generate = async (page, base) => { await page.goto(base + Q); await page.waitForFunction(() => !document.getElementById('pdf-result').hidden, null, { timeout: 60000 }); await page.waitForTimeout(300); };
const quota = (page) => page.evaluate(() => localStorage.getItem('pdf_quota_v1'));
const vis = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null).catch(() => false);
const writes = (log) => log.filter((l) => /^(POST|PUT|PATCH|DELETE) \/(rest\/v1\/pdf_history|storage)/.test(l));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  try {
    /* 1. 登録なし */
    {
      const st = {}; const { ctx, page } = await newPage(browser, { session: false, st });
      await generate(page, base);
      const guide = (await vis(page, '#pdf-saved-empty')) && /ログインすると/.test(await page.textContent('#pdf-saved-empty')) && (await page.$$('#pdf-saved-list li')).length === 0;
      await page.click('#pdf-print'); await page.waitForTimeout(500);
      check('1 登録なし：保存の欄にログインで保存できる旨の案内・印刷しても履歴・Storage へ何も送らない・無料枠は従来どおり', guide && writes(st.log).length === 0 && !!(await quota(page)), st.log.join(','));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 2〜6 ログイン中（既定） */
    {
      const st = {}; const { ctx, page } = await newPage(browser, { st });
      await generate(page, base);
      await page.click('#pdf-print'); await page.waitForTimeout(900);
      const used1 = JSON.parse(await quota(page)).used;
      const names = Object.keys(st.files); const printedHtml = names.length ? st.files[names[0]] : '';
      check('2 ログイン中（既定）：印刷で冊子の印刷用 HTML を Storage へ上げ、履歴を1件残す。無料枠はこの印刷で消費',
        names.length === 1 && /^11111111-2222-3333-4444-555555555555\/.+\.html$/.test(names[0]) && /<html/i.test(printedHtml) && st.rows.length === 1 && st.rows[0].pdf_path === names[0] && used1 >= 1, `files=${names.length} rows=${st.rows.length} used=${used1}`);

      await page.reload(); await page.waitForFunction(() => document.querySelectorAll('#pdf-saved-list li').length > 0, null, { timeout: 15000 }).catch(() => {});
      const lab = await page.$eval('#pdf-saved-list li .lab', (e) => e.textContent).catch(() => '');
      check('3a 開き直すと「保存した冊子」に出る（題・ページ数）', (await vis(page, '#pdf-saved')) && /ローマ/.test(lab), lab);

      const logBefore = st.log.length; const qBefore = await quota(page); const progBefore = await page.evaluate(() => localStorage.getItem('pdf_progress_v1'));
      await page.click('#pdf-saved-list [data-saved="open"]'); await page.waitForFunction(() => window.__pdfReprint, null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(500);
      const rp = await page.evaluate(() => window.__pdfReprint && window.__pdfReprint.html);
      check('3b 「開いて印刷」：保存した HTML をそのまま取り出す（上げた内容と一致）', !!rp && rp === printedHtml, `len=${rp && rp.length}/${printedHtml.length}`);
      const newCalls = st.log.slice(logBefore);
      check('4 再ダウンロードは無料枠を消費しない・保存も履歴も増やさない', (await quota(page)) === qBefore && (await page.evaluate(() => localStorage.getItem('pdf_progress_v1'))) === progBefore && writes(newCalls).length === 0 && st.rows.length === 1 && Object.keys(st.files).length === 1, newCalls.join(','));

      /* 5 無料枠が尽きた日 */
      await page.evaluate(() => { const u = JSON.parse(localStorage.getItem('pdf_quota_v1')); u.used = 3; localStorage.setItem('pdf_quota_v1', JSON.stringify(u)); window.__pdfReprint = null; });
      await page.click('#pdf-saved-list [data-saved="open"]'); await page.waitForFunction(() => window.__pdfReprint, null, { timeout: 15000 }).catch(() => {});
      check('5 無料枠が尽きていても、保存した冊子は開いて印刷できる（枠は動かない）', !!(await page.evaluate(() => window.__pdfReprint)) && JSON.parse(await quota(page)).used === 3);

      /* 6 削除 */
      await page.click('#pdf-saved-list [data-saved="delete"]'); await page.waitForTimeout(700);
      check('6 削除：Storage と履歴の両方から消え、欄から外れる', Object.keys(st.files).length === 0 && st.rows.length === 0 && (await page.$$('#pdf-saved-list li')).length === 0);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 7 この端末 */
    {
      const st = {}; const { ctx, page } = await newPage(browser, { target: 'device', st });
      await generate(page, base); await page.click('#pdf-print'); await page.waitForTimeout(600);
      const kept = await page.evaluate(() => localStorage.getItem('acct_save_target_v1'));
      check('7 過去に「この端末」を選んだ値が残っていても、アカウントに保存する（保存先セレクトは無い。値は消さない）', st.rows.length === 1 && Object.keys(st.files).length === 1 && !(await page.$('[data-acct-target]')) && /device/.test(kept || ''), `rows=${st.rows.length} kept=${kept}`);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 8 Storage 失敗 */
    {
      const st = {}; const { ctx, page } = await newPage(browser, { st });
      st.failUpload = true;
      await generate(page, base); await page.click('#pdf-print'); await page.waitForTimeout(900);
      const printed = await page.evaluate(() => window.__printed || 0);
      await page.reload(); await page.waitForTimeout(800);
      check('8 Storage に上げられなくても印刷は止まらず、履歴は残る（保存した冊子としては出ない）', st.rows.length === 1 && !st.rows[0].pdf_path && (await page.$$('#pdf-saved-list li')).length === 0, `rows=${st.rows.length} printed=${printed}`);
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    /* 10 上限50冊：51冊目の保存で最古が Storage と履歴の両方から消える */
    {
      const st = {}; const { ctx, page } = await newPage(browser, { st });
      const uid = '11111111-2222-3333-4444-555555555555';
      for (let i = 1; i <= 50; i++) { const path = `${uid}/seed-${String(i).padStart(2, '0')}.html`; st.files[path] = '<html>' + i + '</html>'; st.rows.push({ id: 's' + i, created_at: new Date(Date.UTC(2026, 0, 1) + (51 - i) * 60000).toISOString(), target_label: 'seed' + i, target_url: '/pdf', pages: 1, pdf_path: path }); }
      /* s1 が最新、s50 が最古（list は新しい順） */
      await generate(page, base); await page.click('#pdf-print'); await page.waitForTimeout(1200);
      const ids = st.rows.map((r) => r.id);
      check('10 上限50冊：51冊目の保存で最古（s50）が Storage と履歴の両方から消え、50冊に収まる',
        st.rows.length === 50 && !ids.includes('s50') && ids.includes('s49') && !st.files[`${uid}/seed-50.html`] && Object.keys(st.files).length === 50, `rows=${st.rows.length} files=${Object.keys(st.files).length}`);
      await page.reload(); await page.waitForFunction(() => document.querySelectorAll('#pdf-saved-list li').length > 0, null, { timeout: 15000 }).catch(() => {});
      check('10b 上限の案内の一文が保存一覧の近くに出る', (await page.$eval('#pdf-saved', (e) => e.textContent)).includes('保存できるのは最新50冊までです。超えると古いものから自動で削除されます。'));
      errs.push(...page.errors, ...page.csp); await ctx.close();
    }
    check('9 画面のエラーなし・CSP の拒否なし', errs.length === 0, errs.join(' / '));
  } finally { await browser.close(); srv.close(); }
  const f = results.filter((x) => !x).length;
  console.log(`\n${results.length - f}/${results.length} PASS`);
  process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
