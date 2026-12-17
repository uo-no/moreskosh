#!/usr/bin/env node
/**
 * verify-prep-collected-entry.cjs — FishGate 右ペインのタブ固定と「自分の訳文」への入口（キュー #661）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し（lib/pdf-static-server.cjs）、Supabase への通信は Playwright で
 * 横取りして模擬する（実プロジェクトには接続しない。verify-prep-collected.cjs と同じ模擬の collected_items）。
 *
 * 受け入れ条件との対応：
 *   T1. PC：右の面のタブは、語の選択状態にかかわらず［集めたもの｜語義｜分布］の3つ。語を押した直後も残り、「集めたもの」へ1操作で戻れる
 *   T2. 箇所バーの「集めたもの（件数）」は、右の面のタブと同じ場所・同じ状態に着く。件数はタブとバーで同じ
 *   T3. 「加える」に「自分のメモ」「自分の訳文」の2つの入口。保存の前（入口の直下）に凍結文言（#692 から3行）がそのまま読める。
 *       メモの欄のプレースホルダ・説明に「訳」を含めない（保存先の取り違えを招かない）
 *   T4. 「自分の訳文」の入口は既存の自分の訳文（この端末の localStorage compare_texts_v2。#708 から入力のポップアップ）へつなぐだけ：
 *       そこで訳文を取り込んでも collected_items への書き込みは1件も増えず、送った要求に訳文の文字列が無い。
 *       コード上も、集めたものへ訳文（kind＝translation）を書く経路が無い（静的検査）
 *   T5. 既存のメモ・語カード・自分の訳文（以前の保存。kind＝translation）・端末の自分の訳文がそのまま表示される
 *   T6. スマホ幅（390px）：下部ナビは壊れず、語を選んだ後でも「集めたもの」へ1操作で戻れる。自分の訳文の入口に届く
 *   あわせて：ページのエラー・CSP の拒否なし
 *
 * 実行：node tests/browser/verify-prep-collected-entry.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');
const { STORAGE_KEY, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const REF = 'ROM.1.1-7';
const SHOTS = process.env.SHOTS || '';
/* 凍結文言。#692 で3行目（ハイライト）を本人決定の文で追加（既存2行は変えない） */
const FROZEN = ['自分の訳文：この端末だけに保存します。アカウントには上げません。', '語カード・メモ：アカウントに保存します。', 'ハイライト：アカウントに保存します。未登録の間はこの端末に保存し、ログイン時に取り込みます。'];
const MINE_OLD = '端末の訳文OLD661';
const MINE_NEW = '端末へ取り込む訳文NEW661';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 既存の集めたもの（以前の保存）：語カード・メモ・自分の訳文（#613 より前に保存できた kind＝translation） */
const SEED = () => [
  { id: 's1', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: 'δοῦλος', strong: 'G1401', sense_no: '1', citation: null, body: null, created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z' },
  { id: 's2', kind: 'memo', book: 'ROM', chapter: 1, verse: 1, verse_end: 3, lemma: null, strong: null, sense_no: null, citation: null, body: '既存のメモ661', created_at: '2026-12-01T00:00:01.000Z', updated_at: '2026-12-01T00:00:01.000Z' },
  { id: 's3', kind: 'translation', book: 'ROM', chapter: 1, verse: 2, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: '以前に保存した訳文661', created_at: '2026-12-01T00:00:02.000Z', updated_at: '2026-12-01T00:00:02.000Z' },
];

function mockSupabase(ctx, db) {
  db.log = db.log || [];
  let seq = 100;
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
    if (p === '/rest/v1/rpc/is_student' || p === '/rest/v1/rpc/is_monitor') return json(200, false);
    if (p === '/rest/v1/subscriptions') return json(200, ACTIVE_SUB());
    if (p === '/rest/v1/user_settings') return json(406, { code: 'PGRST116', message: 'no rows' });
    if (p === '/rest/v1/viewed_items') return json(201, []);
    if (p === '/rest/v1/collected_items') {
      const eq = (k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
      const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      if (req.method() === 'GET') {
        const b = eq('book'), c = eq('chapter');
        return json(200, db.rows.filter((r) => (b == null || r.book === b) && (c == null || String(r.chapter) === c)));
      }
      if (req.method() === 'POST') {
        const now = new Date(Date.UTC(2026, 11, 11, 0, 0, ++seq)).toISOString();
        const row = Object.assign({ id: 'c' + seq, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, body);
        db.rows.push(row);
        return json(201, single ? row : [row]);
      }
      return json(405, { message: 'not used here' });
    }
    return json(404, { message: 'not mocked: ' + p });
  });
}

async function newPage(browser, db, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  await mockSupabase(ctx, db);
  await ctx.addInitScript(({ key, s, mine }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, s);
    const now = String(Date.now());
    localStorage.setItem('acct_last_used_v1', now);
    localStorage.setItem('acct_last_touch_v1', now);
    localStorage.setItem('compare_texts_v2', mine);
  }, { key: STORAGE_KEY, s: sessionJson(), mine: JSON.stringify({ 'ROM.1': { entries: [{ label: '貼った訳', verses: { 1: MINE_OLD } }], set: ['貼った訳'] } }) });
  const page = await ctx.newPage();
  page.errors = []; page.csp = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to connect/.test(t)) page.csp.push(t); });
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}
const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(350), () => false);
const collWrites = (db) => db.log.filter((r) => r.path === '/rest/v1/collected_items' && r.method !== 'GET');
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const INSP = '.cmp-pane[data-insp="1"]';
const tabsOf = (page) => page.$$eval(`${INSP} .cmp-itab`, (bs) => bs.map((b) => b.dataset.itab + (b.classList.contains('on') ? '*' : '')).join('|')).catch(() => '');
const state = (page) => page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), insp: Object.assign({}, window.__compare.config.insp), layout: window.__compare.config.layout, chip: document.querySelector('#cmp-bar .cmp-coll-chip').getAttribute('aria-pressed') }));
const tokOf = (page, verse) => page.evaluate((v) => { const t = window.__compare.state.range.find((x) => Number(x.verse) === v); return t ? { vid: t.verseId, tid: String(Number(t.tokenId)) } : null; }, verse);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* ───── T4（静的）：集めたものへ訳文を書く経路がコードに無い ───── */
  {
    const src = fs.readFileSync(path.join(ROOT, 'public/app/compare/compare-page.js'), 'utf8');
    const noteRows = [...src.matchAll(/CD\.noteRow\(\s*([^,]+),/g)].map((m) => m[1].trim());
    const textsSaveAcct = /collected\.(add|update)\([^)]*(textsLoad|mineChapter|TEXTS_KEY)/.test(src);
    check('T4 静的：集めたものへの保存（CD.noteRow）は種類 memo だけ・端末の訳文を集めたものへ渡す呼び出しが無い', noteRows.length >= 1 && noteRows.every((k) => k === "'memo'") && !textsSaveAcct, JSON.stringify(noteRows));
  }

  /* ───── PC ───── */
  {
    const db = { rows: SEED() };
    const { ctx, page } = await newPage(browser, db, { width: 1400, height: 900 });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('#cmp-bar .cmp-coll-n'), null, { timeout: 10000 }).catch(() => {});
    const t0 = await tabsOf(page);
    const nums = await page.evaluate(() => ({ chip: Number((document.querySelector('#cmp-bar .cmp-coll-n') || {}).textContent || 0), tab: Number((document.querySelector('.cmp-itab[data-itab="collected"] .cmp-itab-n') || {}).textContent || 0) }));
    check('T1 初期表示：右の面のタブは［記録｜語義｜分布｜相互参照］（#685）（語義が押下状態）', t0 === 'collected|dict*|dist|xref', t0);
    check('T2 件数は箇所バーと「集めたもの」タブで同じ（3件）', nums.chip === 3 && nums.tab === 3, JSON.stringify(nums));

    /* 集めたもの → 本文の語を押す（語義へ移る）→ タブは残り、1操作で集めたものへ */
    await page.click(`${INSP} .cmp-itab[data-itab="collected"]`); await settle(page);
    const tok = await tokOf(page, 2);
    await page.click(`.cmp-pane[data-idx="0"] .cmp-gk [data-token-id="${tok.tid}"]`); await settle(page);
    const t1 = await tabsOf(page);
    check('T1 語を押すと語義タブへ移るが、「集めたもの」タブは残る', t1 === 'collected|dict*|dist|xref' && (await state(page)).units === 'text,dict', t1);
    await shot(page, 'pc-word-selected-tabs');
    await page.click(`${INSP} .cmp-itab[data-itab="collected"]`); await settle(page);
    const s1 = await state(page);
    check('T1 語を選んだ状態から「集めたもの」タブ1回で集めたものに戻れる（語の選択は保たれる）', s1.units === 'text,collected' && (await tabsOf(page)) === 'collected*|dict|dist|xref' && await page.evaluate((v) => window.__compare.state.selVid === v, tok.vid), JSON.stringify(s1));
    /* 分布タブでも残る */
    await page.click(`${INSP} .cmp-itab[data-itab="dist"]`); await settle(page);
    check('T1 分布タブでも「集めたもの」タブは残る', (await tabsOf(page)) === 'collected|dict|dist*|xref');

    /* T2：箇所バーのショートカットはタブと同じ状態に着く */
    await page.click('#cmp-bar .cmp-coll-chip'); await settle(page);
    const viaChip = await state(page);
    await page.click(`${INSP} .cmp-itab[data-itab="dict"]`); await settle(page);
    await page.click(`${INSP} .cmp-itab[data-itab="collected"]`); await settle(page);
    const viaTab = await state(page);
    check('T2 箇所バーの「集めたもの」とタブの「集めたもの」は同じ状態（面・インスペクタのタブ・バーの押下状態）', JSON.stringify(viaChip) === JSON.stringify(viaTab) && viaTab.units === 'text,collected' && viaTab.chip === 'true', JSON.stringify({ viaChip, viaTab }));

    /* T5：既存のものがそのまま出る */
    const lane = `${INSP} .cmp-body`;
    const txt = await page.textContent(lane);
    check('T5 既存の語カード・メモ・以前に保存した自分の訳文がそのまま表示される', txt.includes('δοῦλος') && txt.includes('既存のメモ661') && txt.includes('以前に保存した訳文661'), txt.slice(0, 160));

    /* T3：「加える」の2つの入口と凍結文言 */
    const form = await page.evaluate((sel) => {
      const f = document.querySelector(`${sel} .cmp-coll-form`);
      const kinds = [...f.querySelectorAll('.cmp-coll-kb')].map((b) => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''));
      const dest = [...f.querySelectorAll('.cmp-coll-dest .cmp-mine-note')].filter((p) => p.offsetParent).map((p) => p.textContent);
      const save = f.querySelector('[data-coll="save"]');
      const destEl = f.querySelector('.cmp-coll-dest');
      const before = destEl && save ? !!(destEl.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING) : false;
      const ta = f.querySelector('.cmp-coll-sub[data-kind="memo"] .cmp-coll-in');
      return { kinds, dest, before, ph: ta.placeholder, label: ta.getAttribute('aria-label'), formText: f.querySelector('.cmp-coll-sub[data-kind="memo"]').textContent };
    }, INSP);
    check('T3 「加える」に［自分のメモ｜自分の訳文］の2つの入口（初めは自分のメモ）', form.kinds.join('|') === '自分のメモ*|自分の訳文', form.kinds.join('|'));
    check('T3 入口の直下（保存ボタンより前）に凍結文言3行（#692 でハイライトの行を追加）がそのまま出る', JSON.stringify(form.dest) === JSON.stringify(FROZEN) && form.before, JSON.stringify(form));
    check('T3 メモの欄のプレースホルダ・説明に「訳」を含めない', !/訳/.test(form.ph) && !/訳/.test(form.label) && !/訳/.test(form.formText), JSON.stringify({ ph: form.ph, label: form.label }));
    await page.fill(`${lane} .cmp-coll-sub[data-kind="memo"] .cmp-coll-in`, '書きかけ661');
    await shot(page, 'pc-add-memo');

    /* 自分の訳文の入口 */
    await page.click(`${lane} .cmp-coll-kb[data-kind="translation"]`);
    const tr = await page.evaluate((sel) => {
      const f = document.querySelector(`${sel} .cmp-coll-form`);
      return { memoHidden: f.querySelector('.cmp-coll-sub[data-kind="memo"]').hidden, trShown: !f.querySelector('.cmp-coll-sub[data-kind="translation"]').hidden, btn: (f.querySelector('[data-coll="mine"]') || {}).textContent, pressed: f.querySelector('.cmp-coll-kb[data-kind="translation"]').getAttribute('aria-pressed'), dest: [...f.querySelectorAll('.cmp-coll-dest .cmp-mine-note')].filter((p) => p.offsetParent).map((p) => p.textContent) };
    }, INSP);
    check('T3 「自分の訳文」を選ぶと、訳文の画面への入口が出て、凍結文言3行はそのまま読める', tr.memoHidden && tr.trShown && tr.pressed === 'true' && tr.btn === '自分の訳文の画面を開く' && JSON.stringify(tr.dest) === JSON.stringify(FROZEN), JSON.stringify(tr));
    await shot(page, 'pc-add-translation');
    await page.click(`${lane} .cmp-coll-kb[data-kind="memo"]`);
    check('T3 入口を切り替えても、書きかけのメモは消えない', (await page.inputValue(`${lane} .cmp-coll-sub[data-kind="memo"] .cmp-coll-in`)) === '書きかけ661');
    await page.click(`${lane} .cmp-coll-kb[data-kind="translation"]`);

    /* T4：自分の訳文レーンで取り込む → 端末だけに入り、アカウントへは何も送らない */
    const w0 = collWrites(db).length;
    await page.click(`${lane} [data-coll="mine"]`); await settle(page);
    const mineOpen = await page.evaluate(() => { const p = document.querySelector('.cmp-pane[data-idx="0"]'); const pop = document.querySelector('#cmp-mpop:not([hidden])'); return { view: p.dataset.view || null, pop: !!pop, set: pop ? [...pop.querySelectorAll('.cmp-mine-set li')].map((li) => li.dataset.label + ':' + li.querySelector('.cmp-mine-st').textContent) : [] }; });
    check('T4 （#708）「自分の訳文の画面を開く」で既存の自分の訳文（端末保存）の入力のポップアップが開き、端末の訳文がそのまま数えられる（本文の面はそのまま）', mineOpen.view === null && mineOpen.pop && JSON.stringify(mineOpen.set) === '["貼った訳:取り込み済み（1節）"]', JSON.stringify(mineOpen));
    await shot(page, 'pc-mine-lane');
    const P0 = '#cmp-mpop';
    await page.fill(`${P0} .cmp-mine-label`, '入口から661');
    await page.fill(`${P0} .cmp-mine-ed .cmp-mine-in`, `3 ${MINE_NEW}`);
    await page.click(`${P0} [data-mine="import"]`);
    await page.waitForTimeout(600);
    const stored = await page.evaluate(() => localStorage.getItem('compare_texts_v2') || '');
    const sent = db.log.map((r) => r.raw + ' ' + r.search).join('\n');
    check('T4 取り込んだ訳文はこの端末（compare_texts_v2）に入る', stored.includes(MINE_NEW) && stored.includes('入口から661'), stored.slice(0, 200));
    check('T4 その間、集めたもの（アカウント）への書き込みは0件・どの要求にも訳文の文字列が無い', collWrites(db).length === w0 && !sent.includes(MINE_NEW) && !sent.includes(MINE_OLD), `writes=${collWrites(db).length - w0}`);
    /* メモは従来どおりアカウントへ */
    await page.click(`${INSP} .cmp-coll-kb[data-kind="memo"]`);
    await page.click(`${INSP} [data-coll="save"]`);
    await page.waitForFunction((sel) => /メモを保存しました/.test(document.querySelector(sel).textContent), lane, { timeout: 5000 }).catch(() => {});
    const posts = collWrites(db).filter((r) => r.method === 'POST').map((r) => r.body);
    check('T4 「自分のメモ」は従来どおりアカウントへ（kind＝memo の1件だけ）', posts.length === 1 && posts[0].kind === 'memo' && posts[0].body === '書きかけ661', JSON.stringify(posts));
    check('T PC：ページのエラー・CSP の拒否なし', page.errors.length === 0 && page.csp.length === 0, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }

  /* ───── T6：スマホ幅 ───── */
  {
    const db = { rows: SEED() };
    const { ctx, page } = await newPage(browser, db, { width: 390, height: 844 });
    await page.goto(`${base}${placeUrl(REF)}`);
    await settle(page);
    const nav0 = await page.$$eval('#cmp-mnav [data-pnav]', (bs) => bs.map((b) => b.dataset.pnav).join('|')).catch(() => '');
    check('T6 スマホ：下部ナビはそのまま（読む／記録。#719 で「語」は外し、語の詳細はカードから開く）', /text\|collected/.test(nav0) && !/word/.test(nav0), nav0);
    const tok = await tokOf(page, 2);
    await page.click(`.cmp-pane .cmp-gk [data-token-id="${tok.tid}"]`); await settle(page);
    await page.waitForFunction(() => { const w = document.getElementById('cmp-wcard'); return w && !w.hidden; }, null, { timeout: 15000 });
    await page.click('#cmp-wcard [data-wc="sense"]'); await settle(page);   /* #719：語のカードの「語義を見る」で語の詳細へ */
    const w = await page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), sel: window.__compare.state.selVid, tabs: [...document.querySelectorAll('.cmp-pane .cmp-itab')].map((b) => b.dataset.itab).join('|') }));
    check('T6 スマホ：語を選んで語の詳細へ（#719。面の見出しは［語義｜分布］のまま）', w.units === 'dict' && w.sel === tok.vid && w.tabs === 'dict|dist', JSON.stringify(w));
    await shot(page, 'sp-word');
    await page.click('.cmp-pane [data-act="wd-back"]'); await settle(page);   /* #719：語の詳細では下部ナビを出さない。「← 本文」で戻ってから */
    await page.click('#cmp-mnav [data-pnav="collected"]'); await settle(page);
    const c = await page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), on: (document.querySelector('#cmp-mnav .pnav-i.on') || {}).dataset?.pnav, kinds: [...document.querySelectorAll('.cmp-coll-kb')].map((b) => b.textContent).join('|'), dest: [...document.querySelectorAll('.cmp-coll-dest .cmp-mine-note')].map((p) => p.textContent) }));
    check('T6 スマホ：語を選んだ後でも（本文に戻って）下部ナビ1回で「集めたもの」へ。入口2つと凍結文言3行がある', c.units === 'collected' && c.on === 'collected' && c.kinds === '自分のメモ|自分の訳文' && JSON.stringify(c.dest) === JSON.stringify(FROZEN), JSON.stringify(c));
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check('T6 スマホ：横にはみ出さない', !over);
    await page.click('.cmp-coll-kb[data-kind="translation"]');
    await page.$eval('.cmp-coll-form', (f) => f.scrollIntoView({ block: 'center' }));
    await shot(page, 'sp-add-translation');
    await page.click('[data-coll="mine"]'); await settle(page);
    const m = await page.evaluate(() => { const pop = document.querySelector('#cmp-mpop:not([hidden])'); const r = pop && pop.querySelector('.cmp-mpop-dlg').getBoundingClientRect(); return { pop: !!pop, full: !!r && r.width >= window.innerWidth - 1 && r.height >= window.innerHeight - 1, old: !!pop && pop.textContent.includes('貼った訳'), units: window.__compare.visibleUnits().join() }; });
    check('T6 （#708）スマホ：「自分の訳文の画面を開く」で入力のポップアップが全画面シートで開き、端末の訳文（貼った訳）の管理に届く。下の面は変えない', m.pop && m.full && m.old && m.units === 'collected', JSON.stringify(m));
    await shot(page, 'sp-mine-lane');
    check('T6 スマホ：集めたもの（アカウント）への書き込みなし・ページのエラー・CSP の拒否なし', collWrites(db).length === 0 && page.errors.length === 0 && page.csp.length === 0, page.errors.concat(page.csp).join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
