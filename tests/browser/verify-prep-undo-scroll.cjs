#!/usr/bin/env node
/**
 * verify-prep-undo-scroll.cjs — FishGate 面の開閉で本文の位置と選択節を保ち、取り消しを1つの形にそろえる（キュー #664）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。模擬の表の作り方は verify-prep-collected.cjs と同じ）。
 *
 * 確かめること：
 *   S1. 16節を選んで見ている状態で右の面を閉じても、16節が本文の面の中にある（先頭へ戻らない）
 *   S2. 「取り消す」で面・選択節（16節）・本文の位置が戻る
 *   S3. ＋で足し直しでも 16節を失わない。面を足した後に「面を閉じました」の知らせが残らない
 *   S4. 分割幅の変更（区切りのドラッグ）でも 16節が面の中にある
 *   S5. 節を選んでいないときは、操作の前に面の上端に見えていた節を保つ
 *   L1. 閉じる操作はラベルで区別できる：列＝右端のアイコン（aria-label「この列を閉じる（比較・関連・辞書）」。#944・#955）、語の情報＝「×」
 *   U1. 「集める」の直後に「取り消す」付きの知らせ。取り消すと、いま加えた行だけを消し、ボタンは「集める」に戻る
 *   U2. 語カードの「外す」：確認なしで画面から消え、「取り消す」で同じ行（id・内容）が元の位置に戻る。サーバーへは何も送らない
 *   U3. メモの「削除」：確認ダイアログなしで画面から消え（無反応にならない）、「取り消す」で対象範囲・並び順ごと戻る。
 *       取り消さなければ、知らせが消えた時点でサーバーから消え、開き直しても戻らない
 *   U4. 取り消しを待っている削除は、箇所を移ったときに確定する。新しい知らせが出ると古い知らせは消える
 *   E.  画面のエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-undo-scroll.cjs  （SHOTS=<dir> で操作の前後のスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SHOTS = process.env.SHOTS || '';
const CONF = JSON.stringify({ uiv: 901, rv: 666, layout: '2h', panes: ['read', 'insp'], insp: { tab: 'dict', dist: 'author' } });

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  db.rows = db.rows || [];
  let seq = 100;
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, search: u.search, body });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/viewed_items') return json(201, null);
    if (p === '/rest/v1/collected_items') {
      const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c)));
      }
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 12, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      if (req.method() === 'DELETE') { db.rows = db.rows.filter((x) => x.id !== eq('id')); return route.fulfill({ status: 204, headers: cors }); }
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, { login = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  if (db) await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s, conf, login }) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem('compare_config_v1', conf);
    localStorage.setItem('prep_hint_flow_done_v1', '1');
    if (login) {
      localStorage.setItem(key, s);
      const now = String(Date.now());
      localStorage.setItem('acct_last_used_v1', now);
      localStorage.setItem('acct_last_touch_v1', now);
    }
  }, { key: STORAGE_KEY, s: sessionJson(), conf: CONF, login });
  const page = await ctx.newPage();
  page.errors = []; page.csp = []; page.dialogs = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  page.on('dialog', (d) => { page.dialogs.push(d.message()); d.dismiss(); });   /* 確認ダイアログが出たら「キャンセル」（#664 では出ないこと） */
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(400), () => false);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };

/* 本文の面の中での、節の位置（面の上端からの px）と、面の中に見えているか */
const verseInfo = (page, v) => page.evaluate((v) => {
  const body = document.querySelector('.cmp-pane[data-unit="read"] .cmp-body');
  const el = body && body.querySelector(`.cmp-verse[data-v="${v}"]`);
  if (!el) return null;
  const br = body.getBoundingClientRect(), r = el.getBoundingClientRect();
  return { off: Math.round(r.top - br.top), inView: r.top >= br.top - 1 && r.top < br.bottom - 20, scrollTop: Math.round(body.scrollTop), sel: window.__compare.state.selVerse, made: window.__compare.state.selMade };
}, v);
const layoutInfo = (page) => page.evaluate(() => ({ layout: window.__compare.config.layout, units: window.__compare.visibleUnits().join(), toast: (document.querySelector('#cmp-toast .cmp-toast-t') || {}).textContent || null, toastKind: (document.querySelector('#cmp-toast') || {}).dataset ? document.querySelector('#cmp-toast') && document.querySelector('#cmp-toast').dataset.kind : null }));
const dels = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'DELETE');
const collItems = (page) => page.$$eval('.cmp-pane[data-unit="collected"] .cmp-coll-i', (l) => l.map((li) => li.dataset.id + ':' + li.textContent.replace(/\s+/g, ' ').slice(0, 30)));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── S1〜S4・L1：16節を選んで、面を閉じる・取り消す・面を足す・幅を変える ───── */
  {
    const db = { rows: [] };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}/prep/rom/1`);
    await settle(page);
    /* 16節を本文の面の中ほどまで送ってから選ぶ */
    await page.evaluate(() => {
      const body = document.querySelector('.cmp-pane[data-unit="read"] .cmp-body');
      const el = body.querySelector('.cmp-verse[data-v="16"]');
      body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 200;
    });
    await page.click('.cmp-pane[data-unit="read"] .cmp-vh[data-v="16"]');
    await page.waitForTimeout(300);
    const b0 = await verseInfo(page, 16);
    await shot(page, '664-1-before-close.png');

    /* L1：閉じる操作のラベル */
    const xl = await page.$eval('.cmp-pane[data-insp="1"] [data-act="col-x"]', (b) => ({ text: b.textContent.trim(), label: b.getAttribute('aria-label') })).catch(() => null);
    const tok = await page.$('.cmp-pane[data-unit="read"] .cmp-verse[data-v="16"] [data-token-id]');
    if (tok) await tok.click();
    await page.waitForFunction(() => { return !!document.querySelector('.cmp-card.is-open .cmp-card-x'); }, null, { timeout: 10000 }).catch(() => {});
    const wl = await page.$eval('.cmp-card.is-open .cmp-card-x', (b) => b.getAttribute('aria-label')).catch(() => '');
    check('L1 閉じる操作はラベルで区別できる：列＝右端のアイコン（aria-label「この列を閉じる（比較・関連・辞書）」。#944・#955）、語の情報＝「×」（aria-label「…の情報を閉じる」。#924）', xl && xl.text === '' && xl.label === 'この列を閉じる（比較・関連・辞書）' && /^\S+の情報を閉じる$/.test(wl), JSON.stringify({ xl, wl }));
    await page.click('.cmp-card.is-open .cmp-card-x');
    await page.waitForTimeout(300);
    const b1 = await verseInfo(page, 16);

    await page.click('.cmp-pane[data-insp="1"] [data-act="col-x"]');
    await settle(page);
    const a1 = await verseInfo(page, 16);
    const L1 = await layoutInfo(page);
    await shot(page, '664-2-after-close.png');
    check('S1 16節を選んで面を閉じても、16節が本文の面の中にある（先頭へ戻らない）',
      L1.layout === '1' && b0 && b0.inView && a1 && a1.inView && a1.scrollTop > 0 && a1.sel === 16 && Math.abs(a1.off - b1.off) <= 4, JSON.stringify({ b0, b1, a1, L1 }));
    check('S1 閉じた直後の知らせは結果を書き、「取り消す」を持つ', L1.toast === '「比較・関連・辞書」の列を閉じました。' && (await page.$eval('#cmp-toast .cmp-toast-b', (b) => b.textContent).catch(() => '')) === '取り消す', JSON.stringify(L1));

    /* 閉じた後で本文を少し送ってから取り消す（取り消しは閉じる前の位置へ戻す） */
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-unit="read"] .cmp-body').scrollTop += 600; });
    await page.click('#cmp-toast .cmp-toast-b');
    await settle(page);
    const a2 = await verseInfo(page, 16);
    const L2 = await layoutInfo(page);
    await shot(page, '664-3-after-undo.png');
    check('S2 「取り消す」で面・選択節（16節）・本文の位置が戻り、知らせは消える',
      L2.layout === '2h' && /read/.test(L2.units) && L2.toast === null && a2 && a2.inView && a2.sel === 16 && a2.made && Math.abs(a2.off - b1.off) <= 4, JSON.stringify({ b1, a2, L2 }));

    /* S3：閉じてから＋で足し直し */
    await page.click('.cmp-pane[data-insp="1"] [data-act="col-x"]');
    await settle(page);
    await page.evaluate(() => window.__compare.addCol(window.__compare.config.insp.tab));
    await settle(page);
    const a3 = await verseInfo(page, 16);
    const L3 = await layoutInfo(page);
    check('S3 ＋で足し直しでも 16節を失わず、「面を閉じました」の知らせが残らない', L3.layout === '2h' && L3.toast === null && a3 && a3.inView && a3.sel === 16, JSON.stringify({ a3, L3 }));

    /* S4：区切りのドラッグ（幅を狭める・広げる） */
    const g = await page.$('.cmp-gutter.is-v');
    const gb = g ? await g.boundingBox() : null;
    let a4 = null, a5 = null;
    if (gb) {
      const x = gb.x + gb.width / 2, y = gb.y + 200;
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x - 300, y, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(200);
      a4 = await verseInfo(page, 16);
      await page.mouse.move(x - 300, y); await page.mouse.down();
      await page.mouse.move(x + 150, y, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(200);
      a5 = await verseInfo(page, 16);
    }
    await shot(page, '664-4-after-drag.png');
    check('S4 分割幅を変えても 16節が本文の面の中にある（狭めても・広げても）', a4 && a4.inView && a5 && a5.inView && Math.abs(a4.off - a3.off) <= 4 && Math.abs(a5.off - a3.off) <= 4, JSON.stringify({ a3, a4, a5 }));
    check('S1〜S4 画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── S5：節を選んでいないときは、見えていた節を保つ ───── */
  {
    const { ctx, page } = await newPage(browser, { rows: [] });
    await page.goto(`${base}/prep/rom/1`);
    await settle(page);
    await page.evaluate(() => {
      const body = document.querySelector('.cmp-pane[data-unit="read"] .cmp-body');
      const el = body.querySelector('.cmp-verse[data-v="22"]');
      body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top;
    });
    const b = await verseInfo(page, 22);
    await page.click('.cmp-pane[data-insp="1"] [data-act="col-x"]');
    await settle(page);
    const a = await verseInfo(page, 22);
    check('S5 節を選んでいないときは、面の上端に見えていた節（22節）を保つ', b && !b.made && a && a.inView && Math.abs(a.off - b.off) <= 4, JSON.stringify({ b, a }));
    await ctx.close();
  }

  /* ───── U1〜U4：集める・外す・削除の「取り消す」 ───── */
  {
    const db = { rows: [
      { id: 'k1', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: 'δοῦλος', strong: 'G1401', sense_no: '1', citation: null, body: null, created_at: '2026-12-08T00:00:00Z' },
      { id: 'k2', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: 'ἀπόστολος', strong: 'G652', sense_no: null, citation: null, body: null, created_at: '2026-12-08T00:00:01Z' },
      { id: 'm1', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, verse_end: null, body: '一つ目のメモ', created_at: '2026-12-08T00:00:02Z' },
      { id: 'm2', kind: 'memo', book: 'ROM', chapter: 1, verse: 2, verse_end: 4, body: '二つ目のメモ（2–4節）', created_at: '2026-12-08T00:00:03Z' },
      { id: 'm3', kind: 'memo', book: 'ROM', chapter: 1, verse: 5, verse_end: null, body: '三つ目のメモ', created_at: '2026-12-08T00:00:04Z' },
    ] };
    const { ctx, page } = await newPage(browser, db);
    await page.goto(`${base}/prep/rom/1-1-7`);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card'), null, { timeout: 15000 }).catch(() => {});

    /* U1：集める → 取り消す */
    const vid = await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card'); return b ? b.dataset.vid : null; });
    if (vid) {
      await page.evaluate((v) => window.__compare.selectToken(v), vid);
      await page.waitForTimeout(300);
      await page.click('.cmp-pn-rec [data-pnrec="memo"]:not([disabled])');   /* #901：右の面の見出し。#947：語のメモ */
      await page.fill('#cmp-memo textarea', '語の気づき');
      await page.click('#cmp-memo [data-memo="save"]');   /* #876 */
    }
    await page.waitForFunction(() => /語のメモを保存しました/.test((document.querySelector('#cmp-toast') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const n0 = db.rows.length;
    const t1 = await page.$eval('#cmp-toast', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
    await page.click('#cmp-toast .cmp-toast-b').catch(() => {});
    await page.waitForFunction(() => /取り消しました/.test((document.querySelector('#cmp-toast') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const btnAfter = vid ? await page.$eval('.cmp-pn-rec [data-pnrec]', (b) => ({ t: b.textContent, d: b.disabled })).catch(() => null) : null;
    check('U1 語のメモを保存した直後の知らせから取り消すと、加えた行だけが消える（#947：ボタンは「メモ」のまま）',
      n0 === 6 && /語のメモを保存しました.*取り消す/.test(t1) && db.rows.length === 5 && dels(db).length === 1 && /^c\d+/.test(new URL('http://x' + dels(db)[0].search).searchParams.get('id').slice(3)) && btnAfter && btnAfter.t === 'メモ' && !btnAfter.d,
      JSON.stringify({ n0, t1, rows: db.rows.length, dels: dels(db).map((d) => d.search), btnAfter }));

    /* 集めたものを右の面に出す */
    await openRecord(page);
    await page.waitForFunction(() => document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-i').length === 5, null, { timeout: 10000 }).catch(() => {});
    const order0 = await collItems(page);

    /* U2：語カードを外す → 取り消す */
    const d0 = dels(db).length;
    await page.click('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="k1"] [data-coll="del"]');
    await page.waitForTimeout(300);
    const gone = !(await page.$('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="k1"]'));
    const t2 = await layoutInfo(page);
    await shot(page, '664-5-after-remove-card.png');
    await page.click('#cmp-toast .cmp-toast-b');
    await page.waitForTimeout(400);
    const order1 = await collItems(page);
    check('U2 語カードの「外す」：確認なしで画面から消え、「取り消す」で同じ行が元の位置に戻る（サーバーへは送らない）',
      gone && /語カード（δοῦλος）を外しました/.test(t2.toast || '') && JSON.stringify(order1) === JSON.stringify(order0) && dels(db).length === d0 && db.rows.some((r) => r.id === 'k1') && !page.dialogs.length,
      JSON.stringify({ gone, t2, order0, order1, dialogs: page.dialogs }));

    /* U3：メモ（2–4節）を削除 → 取り消す（対象範囲・並び順ごと戻る） */
    await page.click('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="m2"] [data-coll="del"]');
    await page.waitForTimeout(300);
    const goneM = !(await page.$('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="m2"]'));
    const t3 = await layoutInfo(page);
    await page.click('#cmp-toast .cmp-toast-b');
    await page.waitForTimeout(400);
    const order2 = await collItems(page);
    const m2text = await page.$eval('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="m2"] .cmp-coll-v', (e) => e.textContent).catch(() => '');
    check('U3 メモの「削除」：確認ダイアログなしで画面から消え（無反応にならない）、「取り消す」で対象範囲・並び順ごと戻る',
      goneM && /メモ（.*2.*4.*）を削除しました/.test(t3.toast || '') && JSON.stringify(order2) === JSON.stringify(order0) && /2.*4/.test(m2text) && dels(db).length === d0 && !page.dialogs.length,
      JSON.stringify({ goneM, t3, order2, m2text, dialogs: page.dialogs }));

    /* U3：取り消さなければ、知らせが消えた時点でサーバーから消え、開き直しても戻らない */
    await page.click('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="m3"] [data-coll="del"]');
    await page.waitForTimeout(300);
    const before = dels(db).length;
    await page.waitForFunction(() => !document.querySelector('#cmp-toast'), null, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(500);
    const committed = dels(db).length === before + 1 && !db.rows.some((r) => r.id === 'm3');
    await page.reload();
    await settle(page);
    await openRecord(page);   /* #901：開き直すと右は前のタブ。記録は左の面から */
    await page.waitForFunction(() => document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-i').length >= 4, null, { timeout: 10000 }).catch(() => {});
    const afterReload = await collItems(page);
    check('U3 取り消さなければ知らせが消えた時点でサーバーから削除され、開き直しても戻らない',
      before === d0 && committed && afterReload.length === 4 && !afterReload.some((x) => x.startsWith('m3:')), JSON.stringify({ before, d0, committed, afterReload }));

    /* U4：新しい知らせが出ると古い知らせは消え、古い削除は確定する。取り消しを待っている削除は箇所を移ると確定する */
    await page.click('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="m1"] [data-coll="del"]');
    await page.waitForTimeout(300);
    await page.click('.cmp-pane[data-unit="collected"] .cmp-coll-i[data-id="k2"] [data-coll="del"]');
    await page.waitForTimeout(600);
    const toasts = await page.$$eval('#cmp-toast', (l) => l.map((e) => e.textContent));
    const m1gone = !db.rows.some((r) => r.id === 'm1') && db.rows.some((r) => r.id === 'k2');
    await pickPlace(page, { ch: 2 });   /* 画面の中で別の章へ移る */
    await settle(page);
    await page.waitForTimeout(600);
    const k2gone = !db.rows.some((r) => r.id === 'k2');
    const toastAfterNav = await page.$('#cmp-toast');
    check('U4 新しい知らせが出ると古い知らせは消え（画面に1つだけ）、古い削除は確定する。箇所を移ると保留中の削除も確定し、知らせは消える',
      toasts.length === 1 && /ἀπόστολος/.test(toasts[0]) && m1gone && k2gone && !toastAfterNav, JSON.stringify({ toasts, m1gone, k2gone, rows: db.rows.map((r) => r.id) }));
    check('U1〜U4 画面のエラー・CSP の拒否なし・確認ダイアログなし', !page.errors.length && !page.csp.length && !page.dialogs.length, page.errors.concat(page.csp, page.dialogs).join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} PASS${failed ? `（FAIL ${failed}）` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
