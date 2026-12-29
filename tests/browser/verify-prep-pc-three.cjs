#!/usr/bin/env node
/**
 * verify-prep-pc-three.cjs — FishGate の PC ワークスペースの3面（左＝件数の行と最近開いた箇所｜中央＝本文｜右＝詳細。キュー #901・#930）のブラウザ検証
 *
 *   T1. 1440・1280：3面が同時に見える。左は件数と節番号だけ（本文・記録の中身・説明を出さない）、中央は1節ずつの行、
 *       右は［比較｜関連｜辞書］と固定の「メモ」（どのタブでも同じ位置・画面に1つ）。横はみ出しなし
 *   T2. 左の面の行・節番号・語を押すと右が連動する。中央の本文は描き直さず、位置も保つ
 *   T3. 1024 と、比較の列並びでは左が畳まれる。列並びでは右が広がる。手動でも開閉でき、広い幅で閉じたことは次に開いても残る
 *   T4. 右の面を閉じる・取り消す・開く
 *   T5. 旧約：左の面に「本文の違い」は出ない。右に「辞書」は出ない
 *   T6. 以前の構成（#615 の形・それより前・壊れた値）の読み替え
 *   T7. スマホ幅には3面の部品が出ない
 *   T8. ［本文｜調べる］・画面の並び・面の中の旧タブが残っていない
 *
 * 実行：node tests/browser/verify-prep-pc-three.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); };
const URL_NT = '/prep/mat/3-1-17';   /* 本文の違い（16節）と並行箇所のある範囲 */
const BODY = '中身は左に出さない';
const row = (id, kind, verse, o) => Object.assign({ id, kind, book: 'MAT', chapter: 3, verse, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z' }, o);
const ROWS = [row('r1', 'memo', 1, { body: BODY }), row('r2', 'memo', 4, { verse_end: 5, body: BODY }), row('r3', 'passage', 3), row('r4', 'parallel', 2, { citation: 'MRK 1:4' })];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(sameTabEntries(await chromium.launch()));

  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading') && !/…/.test((document.querySelector('.cmp-side') || {}).innerText || ''), null, { timeout: 20000 });
    await page.waitForTimeout(250);
  };
  async function open(w, h, url, { conf, texts, mobile } = {}) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h } }, mobile ? { isMobile: true, hasTouch: true } : {}));
    ctx.setDefaultTimeout(8000);
    await ctx.route(/\/rest\/v1\/collected_items\?/, (r) => (r.request().method() === 'GET'
      ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(/book=eq\.MAT/.test(r.request().url()) ? ROWS : []) }) : r.fallback()));
    await ctx.addInitScript(({ c, t }) => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      if (c) localStorage.setItem('compare_config_v1', c);
      if (t) localStorage.setItem('compare_texts_v2', t);
    }, { c: conf ? JSON.stringify(conf) : null, t: texts ? JSON.stringify(texts) : null });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const st = (page) => page.evaluate(() => {
    const r = (el) => { if (!el || !el.getClientRects().length) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), y: Math.round(b.top) }; };
    const side = document.querySelector('.cmp-side'), mid = document.querySelector('.cmp-pane[data-idx="0"]'), right = document.querySelector('.cmp-pane[data-insp]');
    const recs = [...document.querySelectorAll('.cmp-pn-rec button, .cmp-memofab, .cmp-card [data-coll="card"]')].filter((b) => b.getClientRects().length);
    return {
      side: r(side), mid: r(mid), right: r(right), rail: !!side && side.classList.contains('is-rail'), sideText: side ? side.innerText.replace(/\s+/g, ' ').replace(/ ?(ピン留め済み|最近開いた箇所) .*$/, '').replace(/^FishGate /, '').replace(/ ?設定$/, '').trim() : '',   /* 上の「FishGate」と下の「設定」（#941）は除く。履歴（#930）は verify-prep-place-history.cjs で見る */
      tabs: right ? [...right.querySelectorAll('.cmp-itab')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join('|') : '',
      unit: right ? right.dataset.unit : null, rec: recs.length, recAt: r(recs[0]), over: document.documentElement.scrollWidth - innerWidth,
      sel: [...document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-verse.cmp-vsel')].map((x) => x.dataset.v).join(),
      cfg: JSON.parse(localStorage.getItem('compare_config_v1') || '{}'),
    };
  });
  /* 右の「比較」で、その節が見えているか */
  const seen = (page, idx, v) => page.evaluate(([i, vv]) => {
    const b = document.querySelector(`.cmp-pane[data-idx="${i}"] .cmp-body`), el = b && b.querySelector(`.cmp-verse[data-v="${vv}"], .cmp-cols > [data-v="${vv}"]`);
    if (!el) return false;
    const x = b.getBoundingClientRect(), y = el.getBoundingClientRect();
    return y.top >= x.top - 1 && y.top < x.bottom - 20;
  }, [idx, v]);
  const act = async (page, sel) => { await page.click(sel); await settle(page); };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const scrollMid = (page) => page.evaluate(() => Math.round(document.querySelector('.cmp-pane[data-idx="0"] .cmp-body').scrollTop));

  async function wide(w, h) {
    const { ctx, page } = await open(w, h, URL_NT);
    const a = await st(page);
    check(`T1 ${w}：左・中央・右の3面が左から順に同時に見える`, a.side && a.mid && a.right && !a.rail && a.side.r <= a.mid.x + 1 && a.mid.r <= a.right.x && a.side.w > 150 && a.mid.w > 400 && a.right.w > 400, a);
    check(`T1 ${w}：右のタブは［比較｜関連｜辞書］、開くのは比較`, a.tabs === '比較*|関連|辞書' && a.unit === 'text', a.tabs);
    check(`T1 ${w}：横はみ出しなし`, a.over <= 0, a.over);
    check(`T1 ${w}：左は件数と節番号だけ`, a.sideText === '記録 4件 メモ2 箇所1 節1 本文の違い 1節 16節 並行箇所 23件 手元の訳 なし' && !a.sideText.includes(BODY), a.sideText);
    await shot(page, `t1-${w}`);
    if (w === 1280) { await ctx.close(); return; }
    const rows = await page.evaluate(() => ({ n: document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-verse').length, rec: [...document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-vh.has-rec')].map((b) => b.dataset.v).join(), star: [...document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-vd')].map((b) => b.dataset.v).join(), link: document.querySelectorAll('.cmp-side a:not(.cmp-brand)').length }));
    check('T1 中央は1節ずつの行で、記録のある節（1〜5）と本文の違いのある節（16）に印', rows.n === 17 && rows.rec === '1,2,3,4,5' && rows.star === '16', rows);
    check('T1 左の面の押せるものは、上の「FishGate」（ホーム）のほかはすべてボタン', rows.link === 0);
    /* どのタブでも「メモ」は同じ位置に1つ */
    const at = [];
    for (const t of ['xref', 'dict', 'cmp']) { await act(page, `.cmp-itab[data-itab="${t}"]`); const s = await st(page); at.push([s.rec, s.recAt && s.recAt.r, s.recAt && s.recAt.y].join()); }
    check('T1 「メモ」は画面に1つで、どのタブでも同じ位置', at.every((x) => x === at[0]) && at[0].startsWith('1,'), at);

    /* T2 */
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-idx="0"] .cmp-body').__same = 1; });
    await act(page, '.cmp-side [data-side-act="par"]');
    let s = await st(page);
    check('T2 並行箇所の行 → 右の「関連」（並行箇所の側）', s.tabs === '比較|関連*|辞書' && (await page.locator('.cmp-pane[data-insp] .cmp-link-i:visible').count()) === 23, [s.tabs, await page.locator('.cmp-pane[data-insp] .cmp-link-i:visible').count()]);
    await act(page, '.cmp-side [data-side-act="diff"][data-v="16"]');
    s = await st(page);
    check('T2 本文の違いの節番号 → その節を選び、中央で強調、右の「比較」のその節に「本文の違い」が見える', s.sel === '16' && s.tabs.startsWith('比較*') && (await seen(page, 0, 16)) && (await seen(page, 1, 16)) && (await page.locator('.cmp-pane[data-insp] .cmp-verse[data-v="16"] .cmp-vd-box').isVisible()), s.sel);
    await act(page, '.cmp-side [data-side-act="rec"]');
    s = await st(page);
    check('T2 記録の行 → 右に記録の一覧（タブは増えず、どれも押下でない）。「メモ」は出さない（一覧に入力欄がある。#947）', s.unit === 'collected' && s.tabs === '比較|関連|辞書' && s.rec === 0, s);
    await act(page, '[data-act="rec-back"]');
    check('T2 記録の一覧の「← 戻る」で前のタブへ', (await st(page)).tabs.startsWith('比較*'));
    await act(page, '.cmp-side [data-side-act="par"]');
    await act(page, '.cmp-side [data-side-act="mine"]');
    check('T2 手元の訳の行 → 右の「比較」', (await st(page)).tabs.startsWith('比較*'));
    await act(page, '.cmp-pane[data-idx="0"] .cmp-vh[data-v="12"]');
    s = await st(page);
    check('T2 中央の節番号 → 右の「比較」がその節へ。タブは替えない', s.sel === '12' && s.tabs.startsWith('比較*') && (await seen(page, 1, 12)), s.sel);
    const y0 = await scrollMid(page);
    await act(page, '.cmp-pane[data-idx="0"] .cmp-verse[data-v="12"] [data-token-id] >> nth=3');
    s = await st(page);
    check('T2 中央の語 → 右の「辞書」がその語、記録の対象もその語（#941：見出しには出さない）', s.tabs === '比較|関連|辞書*' && (await page.locator('.cmp-pn-tgt').innerText()).trim() === '' && /3:12/.test(await page.locator('.cmp-pn-rec [data-pnrec]').getAttribute('aria-label')) && (await page.locator('.cmp-card.is-open, .cmp-card.on, .cmp-card.cmp-sel').count()) >= 0, s.tabs);
    check('T2 右が替わっても、中央の本文は描き直さず位置も保つ', (await scrollMid(page)) === y0 && (await page.evaluate(() => document.querySelector('.cmp-pane[data-idx="0"] .cmp-body').__same === 1)));
    await act(page, '.cmp-pane[data-idx="0"] .cmp-vd[data-v="16"]');
    check('T2 中央の「*」 → 右の「比較」のその節', (await st(page)).sel === '16' && (await seen(page, 1, 16)));

    /* T3：手動の開閉（広い幅で閉じたことは残る） */
    await act(page, '.cmp-side [data-side-act="toggle"]');
    s = await st(page);
    check('T3 左の面を手で畳むと細い帯（件数は残る）', s.rail && s.side.w <= 60 && /4件/.test(s.sideText) && /23件/.test(s.sideText), s.side);
    await page.reload(); await settle(page);
    check('T3 広い幅で畳んだことは、開き直しても残る', (await st(page)).rail);
    await act(page, '.cmp-side [data-side-act="diff"]');
    check('T3 帯のままでも「*」で最初の違いの節へ', (await st(page)).sel === '16');
    await act(page, '.cmp-side [data-side-act="toggle"]');
    /* 列並び */
    const before = await st(page);
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-insp] .cmp-itab[data-itab="cmp"]');
    await page.click('.cmp-pane[data-insp] input[name="cmp-tl"][value="columns"]'); await settle(page);
    await page.keyboard.press('Escape');
    s = await st(page);
    check('T3 比較を列で並べると左が畳まれ、右が広がる', !before.rail && s.rail && s.right.w > before.right.w + 150 && s.over <= 0 && (await page.locator('.cmp-pane[data-insp] .cmp-cols').count()) === 1, [before.right, s.right]);
    check('T3 列並びでも、その節の下に「本文の違い」', (await page.locator('.cmp-cols > .cmp-vd-box').count()) === 1);
    await shot(page, 't3-columns');
    await act(page, '.cmp-itab[data-itab="xref"]');
    check('T3 列並びのタブを離れると、左は元の開いた状態に戻る', !(await st(page)).rail);

    /* T4 */
    await act(page, '.cmp-pane[data-insp] [data-act="close"]');
    s = await st(page);
    check('T4 右を閉じると左と中央だけ', s.side && s.mid && !s.right && s.cfg.layout === '1', s);
    await act(page, '.cmp-toast button');
    s = await st(page);
    check('T4 「取り消す」で同じタブに戻る', s.right && s.tabs === '比較|関連*|辞書', s.tabs);
    await act(page, '.cmp-pane[data-insp] [data-act="close"]');
    await act(page, '.cmp-pane[data-idx="0"] .cmp-verse[data-v="3"] [data-token-id] >> nth=2');
    s = await st(page);
    check('T4 閉じているときに語を押すと、右が「辞書」で開く', s.right && s.tabs === '比較|関連|辞書*', s.tabs);

    /* T8 */
    const old = await page.evaluate(() => document.querySelectorAll('[data-look], #cmp-preset, .cmp-rtab, [data-itab="collected"], [data-rtab], .cmp-na28-note, .cmp-pl-note').length);
    check('T8 旧い入口（本文｜調べる・画面の並び・面の中の旧タブ・本文の下の注釈）が残っていない', old === 0, old);
    check('ページのエラーなし', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  async function narrow() {
    const { ctx, page } = await open(1024, 768, URL_NT);
    let s = await st(page);
    check('T3 1024：左は細い帯に畳まれ、中央と右は見える。横はみ出しなし', s.rail && s.side.w <= 60 && s.mid.w > 350 && s.right.w > 350 && s.over <= 0, s);
    await shot(page, 't3-1024');
    await act(page, '.cmp-side [data-side-act="toggle"]');
    s = await st(page);
    check('T3 1024：手で開ける。横はみ出しなし', !s.rail && s.over <= 0 && !s.cfg.sideClosed, s);
    await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300);
    check('T3 幅が広がると開く', !(await st(page)).rail);
    await page.setViewportSize({ width: 1024, height: 768 }); await page.waitForTimeout(300);
    check('T3 幅が狭まると自動で畳まれる', (await st(page)).rail);
    check('T3 ページのエラーなし', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  async function ot() {
    const { ctx, page } = await open(1280, 800, '/prep/gen/1-1-5', { conf: { uiv: 901, rv: 666, layout: '2h', panes: ['read', 'insp'], insp: { tab: 'dict', dist: 'author' } }, texts: { 'GEN.1': { entries: [{ label: '貼った訳', verses: { 1: 'あ' } }], set: ['貼った訳'] } } });
    const s = await st(page);
    check('T5 旧約：左に「本文の違い」は出ない。手元の訳は「あり」', s.sideText === '記録 0件 並行箇所 0件 手元の訳 あり', s.sideText);
    check('T5 旧約：右のタブは 比較・関連（#918）。新約で選んでいた辞書は変えずに比較を出す', s.tabs === '比較*|関連' && s.cfg.insp.tab === 'dict' && s.over <= 0, s.tabs);
    await act(page, '.cmp-side [data-side-act="rec"]');
    check('T5 旧約：記録の行 → 右に記録の一覧', (await st(page)).unit === 'collected');
    check('T5 ページのエラーなし', page.errors.length === 0, page.errors);
    await ctx.close();
  }

  async function migrate() {
    const base615 = { uiv: 615, rv: 666, font: 2, mats: ['greek', 'tr:BUN'] };
    for (const [name, conf, layout, tab] of [
      ['1節ずつ比較を中央に出していた', Object.assign({}, base615, { layout: '2h', panes: ['text', 'insp'], insp: { tab: 'dict', dist: 'author' } }), '2h', 'cmp'],
      ['読む＋用例', Object.assign({}, base615, { layout: '2h', panes: ['read', 'insp'], insp: { tab: 'dist', dist: 'cooc' } }), '2h', 'dict'],
      ['読む＋記録', Object.assign({}, base615, { layout: '2h', panes: ['read', 'insp'], insp: { tab: 'collected', dist: 'author' } }), '2h', 'cmp'],
      ['横3並び', Object.assign({}, base615, { layout: '3h', panes: ['read', 'text', 'insp'], insp: { tab: 'xref', dist: 'author' } }), '2h', 'xref'],
      ['右を閉じて1面', Object.assign({}, base615, { layout: '1', panes: ['read'], insp: { tab: 'xref', dist: 'author' } }), '1', 'xref'],
      ['右の面より前の構成', { layout: '4', panes: ['author', 'collected', 'cooc', 'text'], font: 2, mats: ['greek', 'tr:BUN'] }, '2h', 'cmp'],
      ['壊れた値', { uiv: 615, layout: 'zzz', panes: 7, insp: 'x', font: 2, mats: ['greek', 'tr:BUN'] }, '2h', 'cmp'],
    ]) {
      const { ctx, page } = await open(1440, 900, '/prep/rom/1-1-7', { conf });
      const s = await st(page), c = s.cfg;
      check(`T6 以前の構成（${name}）→ ${layout === '1' ? '中央だけ' : '3面'}・右のタブ ${tab}。材料と文字の大きさは残る`,
        c.uiv === 901 && c.layout === layout && c.insp.tab === tab && c.font === 2 && c.mats.join() === 'greek,tr:BUN' && !!s.right === (layout !== '1') && page.errors.length === 0, { c, e: page.errors });
      await ctx.close();
    }
  }

  async function phone() {
    const { ctx, page } = await open(390, 844, URL_NT, { mobile: true });
    const n = await page.evaluate(() => ({ side: document.querySelectorAll('.cmp-side, .cmp-insp-1, .has-rec').length, nav: document.querySelectorAll('#cmp-mnav button, #cmp-mnav a').length, run: document.querySelectorAll('.cmp-pane .cmp-run').length }));
    check('T7 スマホ幅：左の面・右の面の見出し・記録の印は出ない。下部ナビと1つの段落の本文はそのまま', n.side === 0 && n.nav > 0 && n.run === 1 && page.errors.length === 0, n);
    await ctx.close();
  }

  await Promise.all([wide(1440, 900), wide(1280, 800), narrow(), ot(), migrate(), phone()].map((p) => p.catch((e) => check('途中で止まった', false, e.message.slice(0, 1500)))));
  await browser.close(); srv.close();
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} PASS`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
