#!/usr/bin/env node
/**
 * verify-prep-collected.cjs — 枠1「集めたもの」（キュー #589）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない）。模擬の collected_items は、RLS の後の「自分の行」だけを持つ表として振る舞う
 * （select の book・chapter の絞り込み、insert・update・delete）。
 *
 * 確かめること（完了条件：集める → 保存する → 同じ箇所を開き直す → 戻ってくる、本文が保存データに含まれない）：
 *   A. 箇所バーに「集めたもの」。開くと章ごとに1回だけ自分の一覧を読む（book・chapter で絞る）
 *   B. 辞書のカードの「集める」で語カードを保存する。送る中身はポインタ（種類・書・章・節・見出し語・Strong・語義番号・引用ポインタ）だけ
 *   C. 「集めたもの」の面に語カードが出る（語義の名前は辞書から引いたもの）。メモと手元の訳を節の範囲つきで保存できる
 *   D. 開き直す（再読み込み）と、箇所バーの件数と面に、集めたものが戻ってくる
 *   E. 保存した中身に聖書の本文が無い：送った全要求に、その範囲のギリシャ語本文（語形）・訳文（口語訳・WEB）・語義の定義の文が無い。
 *      「手元の訳」レーン（端末内）に貼った本文も送らない（移行しない）
 *   F. 別の章では出ない・範囲の外の節は件数に入れない。戻ると出る
 *   G. 書き直し（update）・削除（delete）・外す
 *   H. 読み込みに失敗したときは、その旨と「読み込み直す」を出す（他の面は止めない）
 *   I. モバイル幅（390px）：箇所バーには足さず（余白が無い）、集めたものがあるときだけ下に1行の知らせ。下部ナビは2項目のまま。
 *      面が横にはみ出さない。画面のエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-collected.cjs  （SHOTS=<dir> で画面のスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { openCollected } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const REF = 'ROM.1.1-7';
const SHOTS = process.env.SHOTS || '';
const POINTER_KEYS = ['kind', 'book', 'chapter', 'verse', 'lemma', 'strong', 'sense_no', 'citation', 'place_from', 'place_to'];   /* place_*（#953）＝作ったときに開いていた範囲 */
const MINE_MARK = '端末内だけの貼り付け本文MARK589';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 模擬の表（RLS の後の自分の行） */
function mockSupabase(ctx, db) {
  db.log = db.log || [];
  db.rows = db.rows || [];
  let seq = db.rows.length;
  return ctx.route(SB + '/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch (_) { body = req.postData(); }
    db.log.push({ method: req.method(), path: u.pathname, search: u.search, raw: req.postData() || '', body });
    const cors = { 'access-control-allow-origin': '*' };
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: Object.assign({ 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, cors) });
    const p = u.pathname;
    if (p === '/rest/v1/rpc/touch_last_active') return json(200, null);
    /* /prep を使える条件の確認（#594）：サブスクが有効な利用者として答える（lib/account-session.cjs の ACTIVE_SUB） */
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/collected_items') {
      if (db.fail) return json(500, { message: 'down' });
      const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c)));
      }
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 8, 0, 0, seq)).toISOString();
        const row = Object.assign({ id: 'c' + (++seq), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        if (['parallel', 'xref', 'passage'].includes(row.kind) && row.body != null) return json(400, { message: 'collected_items_shape' });   /* DB の check 制約と同じ */
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      if (req.method() === 'PATCH') {
        const r = db.rows.find((x) => x.id === eq('id'));
        if (!r) return json(406, { code: 'PGRST116' });
        Object.assign(r, body, { updated_at: '2026-12-08T09:00:00.000Z' });
        return json(200, single ? r : [r]);
      }
      if (req.method() === 'DELETE') { db.rows = db.rows.filter((x) => x.id !== eq('id')); return route.fulfill({ status: 204, headers: cors }); }
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, { vp, extra } = {}) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1400, height: 900 } });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s, ex }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    const now = String(Date.now());
    localStorage.setItem('acct_last_used_v1', now);
    localStorage.setItem('acct_last_touch_v1', now);
    for (const [k, v] of Object.entries(ex || {})) localStorage.setItem(k, v);
  }, { key: STORAGE_KEY, s: sessionJson(), ex: extra || null });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(300), () => false);
const REC = '.cmp-pane[data-insp="1"] .cmp-pn-rec [data-pnrec]';   /* #901・#947：右の面の見出しの「メモ」1か所 */
const collReads = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method === 'GET');
const collWrites = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method !== 'GET');
const chipCount = (page) => page.$eval('.cmp-side [data-side-act="rec"] .cmp-side-c', (b) => Number(b.textContent.replace(/\D/g, '') || 0)).catch(() => -1);   /* #901：件数は左の面「この箇所の備え」 */
const toDict = async (page) => { await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(page); };

/* 本文の照合用：範囲のギリシャ語の語形・訳文・語義の定義（どれも保存データに入ってはならない） */
function scriptureSamples() {
  const toks = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt/ROM/1.json'), 'utf8')).filter((t) => Number(t.verse) <= 7);
  const forms = [...new Set(toks.map((t) => t.text).filter((x) => x && x.length >= 4))];
  const trs = [];
  for (const code of ['JA1955', 'WEB']) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, `public/translations/${code}/ROM/1.json`), 'utf8'));
    for (let v = 1; v <= 7; v++) if (d.verses && d.verses[String(v)]) trs.push(String(d.verses[String(v)]).slice(0, 12));
  }
  return { forms, trs };
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const db = { rows: [] };
  const { forms, trs } = scriptureSamples();

  /* ───── A〜E：集める → 保存 → 開き直す → 戻ってくる ───── */
  {
    const { ctx, page } = await newPage(browser, db, { extra: { compare_texts_v2: JSON.stringify({ 'ROM.1': { entries: [{ label: '貼った訳', verses: { 1: MINE_MARK } }], set: ['貼った訳'] } }) } });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('.cmp-side [data-side-act="rec"]'), null, { timeout: 10000 }).catch(() => {});
    const reads = collReads(db);
    check('A 左の面に「記録」（#901）、開くと章ごとに1回だけ自分の一覧を読む（book・chapter で絞る）',
      (await page.$('.cmp-side [data-side-act="rec"]')) && reads.length === 1 && /book=eq\.ROM/.test(reads[0].search) && /chapter=eq\.1/.test(reads[0].search), reads.map((r) => r.search).join(' '));

    /* 語義の割り当て済みの語（1節）を選んで「集める」 */
    await toDict(page);
    const vid = await page.evaluate(() => { const c = [...document.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-card.is-sense')][0]; return c ? c.dataset.vid : null; });
    await page.evaluate((v) => window.__compare.selectToken(v), vid);
    await page.waitForTimeout(300);
    const card = await page.evaluate((v) => {
      const el = document.querySelector(`.cmp-card[data-vid="${CSS.escape(v)}"]`);
      return el ? { lemma: el.querySelector('.cmp-card-m .cmp-gk-l').textContent, sense: (el.querySelector('.cmp-sense .cmp-badge') || {}).textContent, label: (el.querySelector('.cmp-sense-l') || {}).textContent, def: (el.querySelector('.cmp-sense-d') || {}).textContent, text: el.querySelector('.cmp-card-gk').textContent } : null;
    }, vid);
    await page.click(`${REC}:not([disabled])`);
    await page.fill('#cmp-memo textarea', '語への気づき');   /* #947：語のメモ（空では保存できない） */
    await page.click('#cmp-memo [data-memo="save"]');
    await page.waitForFunction(() => !document.querySelector('.cmp-memo:not([hidden])'), null, { timeout: 5000 }).catch(() => {});
    const post = collWrites(db).find((r) => r.method === 'POST');
    const keys = post && post.body ? Object.keys(post.body).sort() : [];
    check('B 「集める」で語カードを保存。送る中身はポインタと自分のメモだけ（種類・書・章・節・見出し語・Strong・語義番号・引用ポインタ）',
      !!post && keys.every((k) => k === 'body' || POINTER_KEYS.includes(k)) && post.body.kind === 'word_card' && post.body.book === 'ROM' && post.body.chapter === 1 && post.body.lemma === card.lemma
        && /^G\d+/.test(post.body.strong) && card.sense === '語義 ' + post.body.sense_no && post.body.citation === null && post.body.body === '語への気づき',
      post ? JSON.stringify(post.body) : 'POST なし');
    check('B 保存した後もボタンは「メモ」、左の面の件数が 1', (await page.textContent(REC).catch(() => '')) === 'メモ' && (await chipCount(page)) === 1, JSON.stringify([await page.textContent(REC).catch(() => ''), await chipCount(page), await page.evaluate(() => (document.querySelector('.cmp-memo') || {}).textContent)]));

    /* 「集めたもの」の面を出す（箇所バーのボタン）。2面のときは1面足して辞書の面を残す */
    await openRecord(page);
    await settle(page);
    const lane = '.cmp-pane[data-unit="collected"] .cmp-body';
    const units = await page.evaluate(() => window.__compare.visibleUnits().join());
    /* #615：面を足さず・置き換えず、右のインスペクタの「集めたもの」タブを開く（左の本文面は残る） */
    check('C 箇所バーの「集めたもの」でインスペクタの「集めたもの」タブを開く（本文の面は残す・面は増えない）', units === 'read,collected' && (await page.$$('.cmp-pane')).length === 2, units);
    const shown = await page.$eval(`${lane} .cmp-coll-i.is-card`, (li) => li.textContent).catch(() => '');
    check('C 「集めたもの」の面に語カード（見出し語・Strong・語義番号・辞書から引いた語義の名前）',
      shown.includes(card.lemma) && shown.includes(post.body.strong) && shown.includes(card.sense) && shown.includes(card.label), shown);
    check('C 「手元の訳」レーンを移行しない旨の断り・本文を保存しない旨の注記がある（#771：保存先は保存ボタンの横の1行）',
      await page.$eval(lane, (b) => b.textContent.includes('アカウントに保存（手元の訳はこの端末だけ）') && !b.textContent.includes('保存先の設定にかかわらず') && !b.textContent.includes('これまでどおりこの端末だけに置き') && /聖書の本文や訳文は保存しません/.test(b.textContent)).catch(() => false));

    /* メモ（1–3節）と手元の訳（2節） */
    await page.click(`${lane} .cmp-coll-widen summary`);   /* #662：節の欄は「対象の節を手で変える」の中 */
    await page.selectOption(`${lane} .cmp-coll-f`, '1');
    await page.selectOption(`${lane} .cmp-coll-t`, '3');
    await page.fill(`${lane} .cmp-coll-form .cmp-coll-in`, '  呼ばれた使徒：召しの順序を見る。\n二行目のメモ  ');
    await page.click(`${lane} [data-coll="save"]`);
    await page.waitForFunction((l) => /メモを保存しました/.test(document.querySelector(l).textContent), lane, { timeout: 5000 }).catch(() => {});
    const posts = collWrites(db).filter((r) => r.method === 'POST').map((r) => r.body);
    const memo = posts.find((b) => b.kind === 'memo');
    const tr = posts.find((b) => b.kind === 'translation');
    check('C 手元の訳はアカウントへ送られない（#613。#661：訳文の入口は端末保存のレーンへつなぐだけで、この欄から訳文の種類では保存しない）', !(await page.$(`${lane} .cmp-coll-kind option[value="translation"]`)) && !tr);
    check('C メモを節の範囲つきで保存（前後の空白だけ落とし、中身は変えない）',
      memo && memo.verse === 1 && memo.verse_end === 3 && memo.body === '呼ばれた使徒：召しの順序を見る。\n二行目のメモ' && memo.book === 'ROM' && memo.chapter === 1, JSON.stringify(memo));
    check('C 本文が空なら保存しない', await (async () => {
      const n = collWrites(db).length;
      await page.fill(`${lane} .cmp-coll-form .cmp-coll-in`, '   ');
      await page.click(`${lane} [data-coll="save"]`);
      await page.waitForTimeout(300);
      return collWrites(db).length === n && /本文を書いてから保存してください/.test(await page.textContent(lane));
    })());
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'collected-pc.png') }); }

    /* 開き直す */
    const before = collReads(db).length;
    await page.reload();
    await settle(page);
    await openRecord(page);   /* #901：開き直すと右は前のタブで開く。記録の一覧は左の面から */
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="collected"] .cmp-coll-i'), null, { timeout: 10000 }).catch(() => {});
    const back = await page.$$eval(`${lane} .cmp-coll-i`, (lis) => lis.map((li) => li.textContent));
    check('D 開き直すと、集めたもの（語カード・メモ）が面に戻ってくる',
      collReads(db).length === before + 1 && back.length === 2 && back.some((t) => t.includes(card.lemma)) && back.some((t) => t.includes('召しの順序')), back.join(' / '));
    /* #615：辞書は語タブ。#661：右の面に「集めたもの」タブ（件数つき）があり、箇所バーと同じ件数 */
    const tabN = await page.$$eval('.cmp-pane[data-unit="collected"] .cmp-coll-i', (l) => l.length);
    await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(page);
    check('D 左の面の件数が 2（記録の一覧も 2件）、右の見出しは「メモ」',
      (await chipCount(page)) === 2 && tabN === 2 && await page.evaluate((v) => { window.__compare.selectToken(v); return true; }, vid) && (await page.waitForTimeout(300), await page.$eval(REC, (b) => b.textContent === 'メモ').catch(() => false)));

    await openRecord(page); await settle(page);   /* 以下は右の面の「集めたもの」で見る（#661：箇所バーのショートカットからも同じタブに着く） */

    /* E：本文が保存データに無い */
    const sent = collWrites(db).map((r) => r.raw).join('\n') + '\n' + db.log.map((r) => r.search).join('\n');
    const leakForms = forms.filter((f) => sent.includes(f) && f !== card.lemma);
    const leakTrs = trs.filter((t) => sent.includes(t));
    check('E 送った要求に範囲のギリシャ語本文（語形）・訳文（口語訳・WEB）が無い', !leakForms.length && !leakTrs.length, `語形=${leakForms.join(',')} 訳=${leakTrs.join(',')}`);
    check('E 語義の定義の文・カードの語形（本文の語）も保存していない', (!card.def || !sent.includes(card.def)) && (card.text === card.lemma || !sent.includes(card.text)), card.text);
    check('E 保存した語カードの body は自分のメモだけ', db.rows.filter((r) => r.kind === 'word_card').every((r) => r.body === '語への気づき'));
    check('E 「手元の訳」レーン（端末内）に貼った本文は送らない（移行しない）', !db.log.some((r) => (r.raw || '').includes(MINE_MARK) || r.search.includes(encodeURIComponent(MINE_MARK))));

    /* F：範囲の外・別の章 */
    await pickPlace(page, { from: 5, to: 7 });
    await settle(page);
    const n5 = await chipCount(page);
    const lane5 = await page.$$eval(`${lane} .cmp-coll-i`, (l) => l.length).catch(() => -1);
    check('F 範囲の外（5–7節）では件数に入れず面にも出さない（同じ章なので読み直さない）', n5 === 0 && lane5 === 0 && /ほかの箇所の記録：2件/.test(await page.textContent(lane)) && collReads(db).length === before + 1, `件数=${n5} 面=${lane5}`);
    await pickPlace(page, { ch: 2 });
    await settle(page);
    await page.waitForTimeout(400);
    const n2 = await chipCount(page);
    check('F 別の章（ローマ2章）では出ない（その章の一覧を読む）', n2 === 0 && collReads(db).some((r) => /chapter=eq\.2/.test(r.search)));
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await openRecord(page);
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="collected"] .cmp-coll-i'), null, { timeout: 10000 }).catch(() => {});
    check('F 元の箇所に戻ると出る', (await chipCount(page)) === 2);

    /* G：書き直し・削除・外す */
    const memoLi = `${lane} .cmp-coll-i.is-note:has-text("召しの順序")`;
    await page.click(`${memoLi} [data-coll="edit"]`);
    await page.fill(`${lane} .cmp-coll-ed .cmp-coll-in`, '書き直したメモ');
    await page.click(`${lane} [data-coll="update"]`);
    await page.waitForFunction((l) => /書き直しを保存しました/.test(document.querySelector(l).textContent), lane, { timeout: 5000 }).catch(() => {});
    const patch = collWrites(db).find((r) => r.method === 'PATCH');
    check('G 書き直しは本文（body）だけを送り、面に反映', patch && JSON.stringify(Object.keys(patch.body)) === '["body"]' && patch.body.body === '書き直したメモ' && (await page.textContent(lane)).includes('書き直したメモ'), patch ? JSON.stringify(patch.body) : '');
    await page.click(`${lane} .cmp-coll-i.is-note:has-text("書き直したメモ") [data-coll="del"]`);
    await page.waitForFunction((l) => /削除しました/.test(document.querySelector(l).textContent), lane, { timeout: 5000 }).catch(() => {});
    await page.click(`${lane} .cmp-coll-i.is-card [data-coll="del"]`);
    await page.waitForFunction((l) => /語カードを外しました/.test(document.querySelector(l).textContent), lane, { timeout: 5000 }).catch(() => {});
    /* #664：削除・外すは「取り消す」の知らせが消えたとき（次の知らせが出たとき・時間切れ）にサーバーへ送る */
    await page.waitForFunction(() => !document.querySelector('#cmp-toast'), null, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(500);
    check('G 削除・外すで表から消え、件数が 0 に', db.rows.length === 0 && (await chipCount(page)) === 0 && collWrites(db).filter((r) => r.method === 'DELETE').length === 2);
    check('A〜G 画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── H：読み込みに失敗 ───── */
  {
    const dbf = { rows: [], fail: true };
    const { ctx, page } = await newPage(browser, dbf, { extra: { compare_config_v1: JSON.stringify({ uiv: 615, layout: '2h', panes: ['text', 'insp'], insp: { tab: 'collected' } }) } });
    /* #901：前の版で「記録」のタブを開いたまま終えた設定からは、右の面は「比較」で始まる。記録は左の面から開く */
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page); await page.click('.cmp-side [data-side-act="rec"]');
    await page.waitForFunction(() => /読み込めませんでした/.test((document.querySelector('.cmp-pane[data-unit="collected"] .cmp-body') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
    const t = await page.textContent('.cmp-pane[data-unit="collected"] .cmp-body').catch(() => '');
    const textOk = await page.$$eval('.cmp-pane[data-unit="read"] .cmp-verse', (l) => l.length).catch(() => 0);
    check('H 読み込みに失敗したらその旨と「読み込み直す」を出し、本文の面は出る', /読み込めませんでした/.test(t) && (await page.$('[data-coll="reload"]')) && textOk === 7, t);
    dbf.fail = false;
    dbf.rows.push({ id: 'x1', kind: 'memo', book: 'ROM', chapter: 1, verse: 4, verse_end: null, body: '回復後のメモ', created_at: '2026-12-08T00:00:00Z' });
    await page.click('[data-coll="reload"]');
    await page.waitForFunction(() => /回復後のメモ/.test((document.querySelector('.cmp-pane[data-unit="collected"] .cmp-body') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    check('H 「読み込み直す」で読み直せる', (await page.textContent('.cmp-pane[data-unit="collected"] .cmp-body')).includes('回復後のメモ') && (await chipCount(page)) === 1);
    check('H 画面のエラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
  }

  /* ───── I：モバイル幅 ───── */
  {
    const dbm = { rows: [
      { id: 'm1', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: 'δοῦλος', strong: 'G1401', sense_no: '1', citation: null, body: null, created_at: '2026-12-08T00:00:00Z' },
      { id: 'm2', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, verse_end: 7, body: 'とても長いメモ'.repeat(40), created_at: '2026-12-08T00:00:01Z' },
    ] };
    const { ctx, page } = await newPage(browser, dbm, { vp: { width: 390, height: 844 } });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('#cmp-mnav [data-pnav="export"] .pnav-n'), null, { timeout: 10000 }).catch(() => {});
    const note = await page.evaluate(() => ({ chip: !!document.querySelector('#cmp-bar .cmp-coll-chip'), note: !!document.querySelector('#cmp-coll-note'), badge: (document.querySelector('#cmp-mnav [data-pnav="export"] .pnav-n') || {}).textContent || '', nav: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()).join(), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    check('I モバイル：箇所バーには足さず、下部ナビ（#775：ホーム・読む・書き出す）の「書き出す」に件数 2 を添える（知らせの行は無い）・はみ出しなし',
      !note.chip && !note.note && note.badge === '2' && note.nav === 'ホーム,読む,書き出す' && note.sw <= note.cw, JSON.stringify(note));
    await openCollected(page);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="collected"] .cmp-coll-i'), null, { timeout: 10000 }).catch(() => {});
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, n: document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-i').length, label: (document.querySelector('.cmp-pane[data-unit="collected"] .cmp-sense-l') || {}).textContent || '' }));
    const navOn = await page.$eval('#cmp-mnav .pnav-i.on', (e) => e.dataset.pnav);
    check('I 「書き出す」の「記録を開く」で「集めたもの」の面が（#775）1面で出て（現在地の印が移る）、横にはみ出さない', m.n === 2 && m.sw <= m.cw && !!m.label && navOn === 'export' && (await page.$$('.cmp-pane')).length === 1, JSON.stringify(m));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'collected-mobile.png') });
    check('I 画面のエラー・CSP の拒否なし', !page.errors.length && !page.csp.length, page.errors.concat(page.csp).join(' | '));
    await ctx.close();
  }

  /* ───── J（#638）：候補の集合の語カードは候補の語義すべてを「候補」として出す。旧い保存（sense_no が null）もそのまま表示 ───── */
  {
    const dbj = { rows: [
      { id: 'j1', kind: 'word_card', book: 'HEB', chapter: 6, verse: 17, verse_end: null, lemma: 'βούλομαι', strong: 'G1014', sense_no: '1|2', citation: null, body: null, created_at: '2026-12-10T00:00:00Z' },
      { id: 'j2', kind: 'word_card', book: 'HEB', chapter: 6, verse: 17, verse_end: null, lemma: 'θεός', strong: 'G2316', sense_no: '1', citation: null, body: null, created_at: '2026-12-10T00:00:01Z' },
      { id: 'j3', kind: 'word_card', book: 'HEB', chapter: 6, verse: 17, verse_end: null, lemma: 'βούλομαι', strong: 'G1014', sense_no: null, citation: null, body: null, created_at: '2026-12-10T00:00:02Z' },
    ] };
    const { ctx, page } = await newPage(browser, dbj);
    await page.goto(`${base}/prep/heb/6-17`);
    await settle(page);
    await openRecord(page).catch(() => {});
    await page.waitForFunction(() => document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-i').length >= 3, null, { timeout: 15000 }).catch(() => {});
    const r = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-i.is-card')].map((li) => ({ id: li.dataset.id, badges: [...li.querySelectorAll('.cmp-badge')].map((b) => b.textContent + (b.classList.contains('is-cand') ? '*' : '')) })));
    const by = (id) => (r.find((x) => x.id === id) || {}).badges || [];
    check('J 候補の語カード：語義1・語義2が両方「（候補）」として出る', by('j1').includes('語義 1（候補）*') && by('j1').includes('語義 2（候補）*'), JSON.stringify(r));
    check('J 単一の語カードは従来どおり（候補の印なし）', by('j2').includes('語義 1') && !by('j2').some((x) => /候補/.test(x)), JSON.stringify(r));
    check('J sense_no が null の旧い保存は語義のバッジなしでそのまま出る', by('j3').length === 1 && by('j3')[0] === 'G1014', JSON.stringify(r));
    check('J 画面のエラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} PASS${failed ? `（FAIL ${failed}）` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
