#!/usr/bin/env node
/**
 * verify-prep-mobile-panel.cjs — FishGate スマホ幅の下部ナビ3項目・切り替えの帯・パネル（キュー #775）のブラウザ検証
 *
 *   P1. 390px 幅：下部ナビは［ホーム｜読む｜書き出す］。帯［比較｜関連｜辞書］がナビの上に常にあり、本文が土台（read）
 *   P2. 帯を押すと画面の6割のパネルが上がり、帯はその上端に移る。本文は消えず、位置も動かない。タブを替えても本文の要素は同じ
 *   P3. 各タブの中身：関連＝関連箇所、比較＝1節ずつのページ送り、辞書＝語の塊（#899。調べる入口は開いた語の中だけ。#918）
 *   P4. 高さ：ドラッグで変わる・ほぼ全画面まで・下へ払うと閉じる・低い位置で離すと閉じる・つまみのタップとキーボード
 *   P5. 閉じると帯が元の位置に戻り、本文は元の読み位置のまま（本文を動かしていれば動かした位置のまま）
 *   P6. 本文の語を押すとパネルの「辞書」が開き、閉じても選択が残る（#776。細目は verify-prep-mobile-handoff.cjs）
 *   P7. 書き出す：書き出しの画面（#954：新しいタブ）が開き「記録を開く」から記録の面へ。「読む」で本文へ戻る。#m=export・#m=collected・#m=word
 *   P8. 重複の入口が無い：上の［本文｜調べる］・［本文｜1節ずつ］・関連箇所の置き場所・「…」の書き出す・全画面の語の詳細
 *   P9. 旧約：帯は2項目（辞書のデータが無い。#918）、比較のタブで開く
 *   P11. 閉じている帯の左端に箇所（#775 追加指示）：1行に収まり、長い書名は省略・タブの文字は切れない（390〜320px）。押すと箇所シート。
 *        開くと帯は3タブだけ。本文の上の行・ほかの場所に箇所シートの入口は無い
 *   P10. PC（1280×900）は変わらない（帯・パネルなし）。幅を行き来しても調べるの面が壊れない
 *   あわせて：横にはみ出さない・ページのエラーなし
 *
 * 実行：node tests/browser/verify-prep-mobile-panel.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const { exportHere, recordHere } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { lkClick, askStep } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/collected_items' && req.method() === 'POST') {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (_) { /* noop */ }
      const now = new Date().toISOString();
      const row = Object.assign({ id: 'c' + Date.now(), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
      return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
    }
    return route.fulfill(json(200, /prep_workspaces/.test(route.request().url()) ? null : []));
  });
  await ctx.addInitScript(({ key, s, store }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); localStorage.setItem('prep_hint_rednote_done_v1', '1');
      for (const [k, v] of Object.entries(store || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), store: opt.store || null });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  await ready(page);
  return { ctx, page };
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body, #cmp-export [data-pex-foot]') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(1000);
}
const info = (page) => page.evaluate(() => {
  const R = (el) => { if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; };
  const pn = document.querySelector('#cmp-pn');
  const base = document.querySelector('#cmp-main > .cmp-pane');
  const vis = (s) => [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length).length;
  return {
    H: innerHeight, open: !!pn && pn.classList.contains('is-open'), pn: R(pn), band: R(pn && pn.querySelector('.cmp-pn-band')), nav: R(document.querySelector('#cmp-mnav')),
    tabs: pn ? [...pn.querySelectorAll('.cmp-pn-b')].map((b) => b.textContent) : [], on: pn ? [...pn.querySelectorAll('.cmp-pn-b.on')].map((b) => b.dataset.pn).join() : '',
    base: base && base.dataset.unit, scroll: base ? Math.round(base.querySelector('.cmp-body').scrollTop) : null, baseBody: R(base && base.querySelector('.cmp-body')),
    unit: pn && pn.querySelector('.cmp-pane') ? pn.querySelector('.cmp-pane').dataset.unit : null, text: pn ? (pn.querySelector('.cmp-pn-c').innerText || '').slice(0, 400) : '',
    same: !!window.__baseEl && window.__baseEl === (base && base.querySelector('.cmp-body')) && window.__firstVerse === base.querySelector('[data-v]'),
    look: vis('#cmp-lookup'), overX: document.documentElement.scrollWidth - innerWidth,
    navs: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((x) => x.textContent), cur: ((document.querySelector('#cmp-mnav [aria-current]') || {}).dataset || {}).pnav,
  };
});
const tab = async (page, id) => { await page.click(`#cmp-pn [data-pn="${id}"]`); await page.waitForTimeout(700); };
/* つまみを dy だけドラッグ。ms＝動かす時間（短いと「払う」） */
async function drag(page, dy, ms) {
  const b = await page.locator('.cmp-pn-grip').boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2, n = 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= n; i++) { await page.mouse.move(x, y + (dy * i) / n); if (ms) await page.waitForTimeout(ms / n); }
  if (ms) await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(250);
}
const near = (a, b, d) => Math.abs(a - b) <= (d == null ? 4 : d);

(async () => {
  const srv = await serve();
  const base = srv.url || `http://127.0.0.1:${srv.address ? srv.address().port : srv.port}`;
  const browser = sameTabEntries(await chromium.launch());
  const errors = [];
  try {
    {
      const { ctx, page } = await open(browser, `${base}/prep/eph/1-3-14`);
      await page.evaluate(() => { const b = document.querySelector('#cmp-main > .cmp-pane .cmp-body'); b.scrollTop = 120; window.__baseEl = b; window.__firstVerse = b.querySelector('[data-v]'); });
      await page.waitForTimeout(300);
      const a = await info(page);
      await shot(page, '01-closed');
      check('P1 下部ナビは ホーム／読む／書き出す', a.navs.join('|') === 'ホーム|読む|書き出す' && a.cur === 'text', a.navs.join('|') + ' / ' + a.cur);
      check('P1 帯は3項目（#903）・閉じた状態でナビのすぐ上', a.tabs.join('|') === '比較|関連|辞書' && !a.open && a.pn.bottom <= a.nav.top && a.nav.top - a.pn.bottom <= 12, JSON.stringify([a.tabs, a.pn, a.nav]));
      const order = () => page.evaluate(() => [...document.querySelectorAll('#cmp-pn .cmp-pn-band > *')].filter((x) => x.getClientRects().length).sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left).map((x) => x.dataset.act || x.dataset.pn).filter(Boolean).join('|'));   /* #942 の命題の入口は別（verify-prep-place-export） */
      const closedOrder = await order();
      check('#886 閉じた帯は左から 箇所｜比較｜関連｜辞書', closedOrder === 'place|cmp|xref|dict', closedOrder);
      check('P1 土台は本文（read）', a.base === 'read' && a.scroll > 0, `${a.base} ${a.scroll}`);

      await tab(page, 'xref');
      let i = await info(page);
      await shot(page, '02-xref');
      const openOrder = await order();
      check('#886 開いたパネルのタブは左から 比較｜関連｜辞書', openOrder === 'cmp|xref|dict' && i.tabs.join('|') === '比較|関連|辞書', openOrder);
      check('P2 6割の高さで開き、帯が上端に移る', i.open && near(i.pn.h, i.H * 0.6) && i.pn.bottom === i.H && i.band.top - i.pn.top < 56 && i.on === 'xref', JSON.stringify([i.pn, i.band]));
      check('P2 本文は同じ要素・同じ位置で、パネルの上に見えている', i.same && i.scroll === a.scroll && i.pn.top - i.baseBody.top > 150, JSON.stringify([i.same, i.scroll, i.baseBody]));
      check('P3 関連に関連箇所', i.unit === 'xref' && await page.locator('#cmp-pn .cmp-relsw-b').allTextContents().then((x) => /^並行箇所 /.test(x[0]) && /^相互参照 /.test(x[1])), i.unit);
      await tab(page, 'dict');
      i = await info(page);
      await shot(page, '03-dict');
      check('P3 辞書に語の塊（#899。タブは無い）', i.unit === 'dict' && await page.locator('#cmp-pn .cmp-inter .cmp-card').count() > 0 && await page.locator('#cmp-pn .cmp-itab').count() === 0, i.unit);
      await tab(page, 'cmp');
      await page.waitForTimeout(800);
      i = await info(page);
      await shot(page, '04-compare');
      const pg = () => page.locator('#cmp-pn .cmp-pg-n').innerText();
      const p1 = await pg();
      await page.click('#cmp-pn .cmp-pg-b[data-act="pg-next"]'); await page.waitForTimeout(700);
      const p2 = await pg();
      check('P3 比較は1節ずつのページ送り', i.unit === 'text' && p1 !== p2, `${p1} → ${p2}`);
      await tab(page, 'dict'); await askStep(page, 'form'); await page.waitForTimeout(400);
      i = await info(page);
      await shot(page, '05-search');
      check('P3 調べるの画面（条件の質問。#946）は、辞書タブのままパネルの中に', i.on === 'dict' && i.look === 1 && await page.evaluate(() => !!document.querySelector('#cmp-pn #cmp-lookup')), i.text.slice(0, 40));
      await lkClick(page, '[data-lk="home"]'); await page.waitForTimeout(400);
      check('P2 タブを3つ回っても本文は同じ要素のまま見えている', i.same && i.pn.top - i.baseBody.top > 150 && near(i.pn.h, i.H * 0.6), JSON.stringify([i.same, i.scroll]));

      await tab(page, 'xref');
      await drag(page, -120, 200);
      i = await info(page);
      check('P4 ドラッグで高くなる', near(i.pn.h, i.H * 0.6 + 120, 6), String(i.pn.h));
      await drag(page, -210, 200);
      i = await info(page);
      await shot(page, '06-full');
      check('P4 ほぼ全画面まで（それ以上は伸びない）', near(i.pn.h, i.H * 0.94), String(i.pn.h));
      await drag(page, 250, 0);
      i = await info(page);
      check('P4 下へ払うと閉じる', !i.open && near(i.pn.top, a.pn.top), JSON.stringify(i.pn));
      await tab(page, 'xref');
      i = await info(page);
      check('P4 開き直すと6割から', near(i.pn.h, i.H * 0.6), String(i.pn.h));
      await drag(page, 330, 400);
      check('P4 低い位置で離すと閉じる', !(await info(page)).open);
      await tab(page, 'xref');
      await page.locator('.cmp-pn-grip').click(); await page.waitForTimeout(200);
      const full = await info(page);
      await page.locator('.cmp-pn-grip').focus();
      await page.keyboard.press('ArrowDown'); await page.waitForTimeout(100);
      const kd = await info(page);
      check('P4 つまみのタップで最大・矢印キーで下がる', near(full.pn.h, full.H * 0.94) && kd.pn.h < full.pn.h - 40, `${full.pn.h} → ${kd.pn.h}`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      check('P4 Esc で閉じる', !(await info(page)).open);
      await tab(page, 'xref'); await tab(page, 'xref');
      check('P4 開いているタブをもう一度押すと閉じる', !(await info(page)).open);

      /* P5：タブの操作だけなら、開く前と同じ位置（#776：節・語を選んでいるときは、隠れる対象を見える位置へ寄せる。上の比較の頁送りで選ばれた節を外してから見る） */
      await page.evaluate(() => { window.__compare.state.selMade = false; });
      await page.evaluate(() => { document.querySelector('#cmp-main > .cmp-pane .cmp-body').scrollTop = 200; });
      const s0 = (await info(page)).scroll;
      for (const t of ['xref', 'dict', 'cmp']) await tab(page, t);
      await tab(page, 'cmp');
      i = await info(page);
      check('P5 閉じると元の読み位置', !i.open && i.scroll === s0 && i.same, `${s0} → ${i.scroll}`);
      check('横にはみ出さない', i.overX <= 0, String(i.overX));
      /* P5：開いたまま最後の節まで送れる */
      await tab(page, 'xref');
      const last = await page.evaluate(() => { const b = document.querySelector('#cmp-main > .cmp-pane .cmp-body'); b.scrollTop = b.scrollHeight; const vs = [...b.querySelectorAll('[data-v="14"]')]; return { b: vs[vs.length - 1].getBoundingClientRect().bottom, p: document.querySelector('#cmp-pn').getBoundingClientRect().top }; });
      check('P5 パネルを開いたまま最後の節まで読める', last.b <= last.p, JSON.stringify(last));
      await tab(page, 'xref');
      await page.evaluate(() => { document.querySelector('#cmp-main > .cmp-pane .cmp-body').scrollTop = 0; });

      /* #868：どのタブでも、パネルの中のスクロール領域はナビの手前で終わる（中身がナビの下に潜らない） */
      for (const t of ['xref', 'dict', 'cmp', 'build']) {   /* build＝条件を1問ずつ答える画面（#946） */
        await tab(page, t === 'build' ? 'dict' : t);
        if (t === 'build') { await askStep(page, 'form'); await page.waitForTimeout(400); }
        const g = await page.evaluate(() => {
          const all = [...document.querySelectorAll('#cmp-pn .cmp-body:not(.cmp-paged), #cmp-pn .cmp-paged > .cmp-page, #cmp-pn #cmp-lookup')].filter((x) => x.getClientRects().length);
          return { n: all.length, bottom: Math.round(Math.max(...all.map((x) => x.getBoundingClientRect().bottom))), nav: Math.round(document.querySelector('#cmp-mnav').getBoundingClientRect().top) };
        });
        check(`#868 ${t}：スクロール領域はボトムナビの上で終わる`, g.n > 0 && g.bottom <= g.nav, JSON.stringify(g));
        if (t === 'build') { await lkClick(page, '[data-lk="home"]'); await page.waitForTimeout(400); }
        await tab(page, t === 'build' ? 'dict' : t);
      }

      /* P6（#776：語のカードは無くなり、語を押すとそのまま辞書。受け渡しの細目は verify-prep-mobile-handoff.cjs） */
      const word = page.locator('#cmp-main > .cmp-pane [data-token-id]').nth(3);
      await word.click(); await page.waitForTimeout(900);
      i = await info(page);
      await shot(page, '08-word-dict');
      check('P6 語を押すとパネルの辞書が開き、本文は同じ要素のまま', i.open && i.on === 'dict' && i.same && await page.locator('#cmp-pn .cmp-card.is-open').count() === 1, i.on);
      await tab(page, 'dict');
      check('P6 閉じても語は選ばれたまま・帯は見えている', await page.locator('#cmp-main > .cmp-pane [data-token-id].cmp-sel').count() > 0 && !(await info(page)).open);

      /* P8 */
      const dup = await page.evaluate(() => ({ look: [...document.querySelectorAll('[data-look]')].filter((x) => x.getClientRects().length).length, rtab: document.querySelectorAll('.cmp-rtab').length, mz: document.querySelectorAll('.cmp-mz').length, exp: document.querySelectorAll('[data-act="m-export"]').length, wd: document.querySelectorAll('.is-wd, [data-act="wd-back"]').length }));
      check('P8 重複の入口が無い', Object.values(dup).every((n) => n === 0), JSON.stringify(dup));

      /* P7 */
      await exportHere(page);
      await shot(page, '09-export');
      check('P7 書き出しの画面が開く', await page.locator('#cmp-export').isVisible());
      await recordHere(page);
      i = await info(page);
      check('P7 「記録を開く」で記録の面（帯は出さない・現在地は書き出す）', i.base === 'collected' && !i.pn && i.cur === 'export', JSON.stringify([i.base, i.pn, i.cur]));
      await page.click('#cmp-mnav [data-pnav="text"]'); await page.waitForTimeout(900);
      i = await info(page);
      check('P7 「読む」で本文に戻る', i.base === 'read' && !!i.pn && i.cur === 'text', JSON.stringify([i.base, i.cur]));
      /* P10：幅の行き来（条件の質問を開いたまま PC 幅へ。#930：PC では4つ目の面に出る） */
      await tab(page, 'dict'); await askStep(page, 'form'); await page.waitForTimeout(400);
      await page.setViewportSize(PC); await page.waitForTimeout(1200);
      const w = await page.evaluate(() => ({ pn: document.querySelectorAll('#cmp-pn').length, four: !!document.querySelector('.cmp-pane[data-col="look"] #cmp-lookup') }));
      await page.setViewportSize(SP); await page.waitForTimeout(1200);
      i = await info(page);
      check('P10 幅を行き来しても帯と調べるの面が保たれる', w.pn === 0 && w.four && i.tabs.length === 3 && i.base === 'read', JSON.stringify([w, i.tabs, i.on]));
      errors.push(...page.errors);
      await ctx.close();
    }
    /* 指の操作（CDP の touch。マウスの一連とは、慣性・タップの扱いが違う） */
    {
      const { ctx, page } = await open(browser, `${base}/prep/rev/20-4-15`);   /* #924：語の並びが2段になって短くなったので、送れるだけ語のある節で見る */
      const cdp = await ctx.newCDPSession(page);
      const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      const swipe = async (x, y, dy, ms) => { await T('touchStart', x, y); for (let k = 1; k <= 10; k++) { await T('touchMove', x, y + (dy * k) / 10); if (ms) await page.waitForTimeout(ms / 10); } await T('touchEnd'); await page.waitForTimeout(400); };
      const tap = async (id) => { await page.locator(`#cmp-pn [data-pn="${id}"]`).tap(); await page.waitForTimeout(700); };
      await tap('xref');
      let i = await info(page);
      await swipe(250, i.band.top + 25, -150, 300);
      i = await info(page);
      check('P4 指：帯の上からでもドラッグで高くなる（タブは替わらない）', i.open && i.on === 'xref' && i.pn.h > i.H * 0.6 + 120, `${i.pn.h} ${i.on}`);
      await swipe(195, i.pn.top + 10, 300, 0);
      const shut = !(await info(page)).open;
      await tap('dict');
      i = await info(page);
      check('P4 指：下へ払うと閉じ、直後の1回目のタップで開く', shut && i.open && i.on === 'dict', `${shut} ${i.on}`);
      await swipe(195, 700, -200, 200);
      const [st, room] = await page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-body'); return [b.scrollTop, b.scrollHeight - b.clientHeight]; });
      const k = await info(page);
      check('P4 指：中身のスクロールでは高さも本文の位置も変わらない', st > 0 && k.pn.h === i.pn.h && k.scroll === i.scroll, `${st}/${room} ${k.pn.h} ${k.scroll}`);
      await swipe(195, 300, -100, 200);
      i = await info(page);
      check('P2 指：パネルを開いたまま本文をスクロールできる', i.open && i.scroll > 50, String(i.scroll));
      await tap('cmp');
      await page.locator('#cmp-pn .cmp-mat-b').tap(); await page.waitForTimeout(400);
      await shot(page, '11-compare-sheet');
      const sheet = await page.evaluate(() => { const p = document.querySelector('#cmp-pn .cmp-tmenu.cmp-sheet-p'); const r = p.getBoundingClientRect(); const e = document.elementFromPoint(195, r.top + r.height / 2); return { top: r.top, bottom: r.bottom, H: innerHeight, hit: !!e && p.contains(e) }; });
      check('P3 比較の「比較する翻訳」は画面中央のポップアップ・ナビに隠れない（#894）', sheet.top > 0 && sheet.bottom < sheet.H && Math.abs(sheet.top - (sheet.H - sheet.bottom)) <= 1 && sheet.hit, JSON.stringify(sheet));
      await page.evaluate(() => { const x = [...document.querySelectorAll('#cmp-pn .cmp-mats input[name="cmp-mat"], #cmp-pn .cmp-mats input[type="checkbox"]')].find((c) => !c.checked); x.click(); });
      await page.waitForTimeout(800);
      const m = await info(page);
      check('P5 「比較する翻訳」を替えても本文の位置は動かない', m.scroll === i.scroll && m.open, `${i.scroll} → ${m.scroll}`);
      errors.push(...page.errors);
      await ctx.close();
    }
    for (const [h, want] of [['export', (i, x) => x.exp && !i.base], ['collected', (i) => i.base === 'collected'], ['text', (i) => i.base === 'read' && !i.open]]) {
      const { ctx, page } = await open(browser, `${base}/prep/eph/1-3-14#m=${h}`);
      const i = await info(page);
      check(`P7 #m=${h}`, want(i, { exp: await page.locator('#cmp-export').isVisible() }), i.base);
      errors.push(...page.errors);
      await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, `${base}/prep/gen/1-1-5`);
      let i = await info(page);
      check('P9 旧約の帯は新約と同じ3項目（比較｜関連｜辞書。#956）', i.tabs.join('|') === '比較|関連|辞書', i.tabs.join('|'));
      await tab(page, 'xref');
      const otOpen = await info(page);
      check('#886 旧約の開いたパネルも 比較｜関連｜辞書', otOpen.open && otOpen.tabs.join('|') === '比較|関連|辞書', otOpen.tabs.join('|'));
      await tab(page, 'xref');
      const b0 = i.base;
      await tab(page, 'cmp'); await page.waitForTimeout(800);
      i = await info(page);
      await shot(page, '10-ot-compare');
      check('P9 旧約の比較がパネルで開き、本文は土台のまま', i.open && i.unit === 'otcmp' && i.base === b0 && b0 !== 'otcmp', `${b0} / ${i.unit}`);
      errors.push(...page.errors);
      await ctx.close();
    }
    {
      /* P11 */
      const { ctx, page } = await open(browser, `${base}/prep/deu/3-1`);
      const band = () => page.evaluate(() => {
        const vis = (e) => !!e && e.getClientRects().length > 0;
        const kids = [...document.querySelectorAll('#cmp-pn .cmp-pn-band > *')].filter(vis), r = kids.map((k) => k.getBoundingClientRect());
        const pn = document.querySelector('#cmp-pn').getBoundingClientRect(), n = document.querySelector('#cmp-pn .cmp-place-n'), num = document.querySelector('#cmp-pn .cmp-place-r');
        return { first: kids[0].dataset.act || kids[0].dataset.pn, label: document.querySelector('#cmp-pn .cmp-place-t').textContent, w: Math.round(r[0].width), oneLine: new Set(r.map((x) => Math.round(x.top))).size === 1,
          inside: r.every((x) => x.left >= pn.left && x.right <= pn.right + 0.5) && r.every((x, i) => !i || x.left >= r[i - 1].right - 0.5), cut: kids.slice(1).some((k) => k.scrollWidth > k.clientWidth), tabs: kids.filter((k) => k.dataset.pn).length, tapMin: Math.min(...r.slice(1).map((x) => x.width)),
          nameCut: n.scrollWidth > n.clientWidth, nameW: n.clientWidth, em: parseFloat(getComputedStyle(n).fontSize), numCut: (() => { const c = num.cloneNode(true); c.style.cssText = 'position:absolute;visibility:hidden;overflow:visible;'; num.parentElement.appendChild(c); const d = c.getBoundingClientRect().width - num.getBoundingClientRect().width; c.remove(); return d > 0.01; })(),   /* 端数だけ狭くても「…」が出るので、本来の幅と比べる */ over: document.documentElement.scrollWidth - innerWidth, entries: [...document.querySelectorAll('[data-act="place"]')].filter(vis).length, head: document.querySelectorAll('.cmp-pane-h .cmp-place-b').length, mat: vis(document.querySelector('#cmp-main > .cmp-pane .cmp-pill-h .cmp-mat-b')) };
      });
      let b = await band();
      await shot(page, '12-place-deu');
      check('P11 閉じている帯の左端は箇所「申命記 3:1」で、タブと1行に並ぶ', b.first === 'place' && b.label === '申命記 3:1' && !b.nameCut && b.oneLine && b.inside && b.tabs === 3, JSON.stringify(b));
      check('P11 箇所シートの入口は帯の1つだけ・本文の上の行は材料だけ', b.entries === 1 && b.head === 0 && b.mat, JSON.stringify(b));
      await page.click('#cmp-pn [data-act="place"]'); await page.waitForTimeout(400);
      const sh = await page.evaluate(() => ({ open: !document.getElementById('cmp-place').hidden, book: (document.querySelector('#cmp-pk-book .cmp-pk-i.on') || {}).textContent, ch: (document.querySelector('#cmp-pk-ch .cmp-pk-i.on') || {}).textContent, pn: document.querySelector('#cmp-pn').classList.contains('is-open') }));
      await shot(page, '13-place-sheet');
      check('P11 箇所を押すと今の書・章の選択が開く（パネルは開かない）', sh.open && /申命/.test(sh.book) && /3/.test(sh.ch) && !sh.pn, JSON.stringify(sh));
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      check('P11 Esc で閉じ、焦点は箇所に戻る', await page.evaluate(() => document.getElementById('cmp-place').hidden && document.activeElement.dataset.act === 'place'));
      await page.click('#cmp-pn [data-act="place"]'); await page.click('#cmp-pk-ch [data-v="4"]'); await page.waitForTimeout(400); await page.click('#cmp-pk-v [data-v="2"]'); await page.click('#cmp-place [data-act="pk-go"]'); await page.waitForTimeout(1500);
      b = await band();
      check('P11 箇所を移ると帯の箇所も替わる', b.label !== '申命記 3:1' && /^申命記 \d+:\d/.test(b.label), b.label);
      for (const [u, want] of [['1th/4-13-18', '第一テサロニケ 4:13–18'], ['psa/119-105-112', '詩篇 119:105–112'], ['eph/1-3-14', 'エペソ 1:3–14']]) {
        await page.goto(`${base}/prep/${u}`);
        await page.waitForFunction(() => window.__compare && document.querySelector('#cmp-pn .cmp-place-t') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
        for (const w of [390, 375, 360, 320]) {
          await page.setViewportSize({ width: w, height: 844 }); await page.waitForTimeout(500);
          b = await band();
          if (w === 390) await shot(page, `14-place-${u.slice(0, 3)}`);
          check(`P11 ${want}（${w}px）：1行に収まり、タブの文字は切れない。書名は頭の3字（2字の書は全部）が残り、375px 以上では章・節も全部出る。幅は上限（44％）まで・タブは44px以上`, b.label === want && b.oneLine && b.inside && !b.cut && (w < 375 || !b.numCut) && b.nameW >= Math.floor(b.em * Math.min(3, want.split(' ')[0].length)) - 1 && b.w <= w * 0.44 + 1 && b.tapMin >= 43.9 && b.over <= 0, JSON.stringify(b));
        }
        await page.setViewportSize(SP); await page.waitForTimeout(400);
      }
      await tab(page, 'xref');
      b = await band();
      check('P11 開いているときの帯は3タブだけ（箇所は出さない）', b.first === 'cmp' && b.tabs === 3 && b.entries === 0, JSON.stringify(b));
      await tab(page, 'xref');
      b = await band();
      check('P11 閉じると箇所が戻る', b.first === 'place' && b.entries === 1, JSON.stringify(b));
      errors.push(...page.errors);
      await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, `${base}/prep/eph/1-3-14`, { vp: PC });
      const p = await page.evaluate(() => ({ pn: document.querySelectorAll('#cmp-pn').length, look: [...document.querySelectorAll('[data-look]')].filter((x) => x.getClientRects().length).length, exp: document.querySelectorAll('#cmp-bar [data-act="export"]').length, nav: [...document.querySelectorAll('#cmp-mnav')].filter((x) => x.getClientRects().length).length }));
      check('P10 PC は帯なし・書き出すは上のバー（［本文｜調べる］は右の面のタブ「検索」へ。#901）', p.pn === 0 && p.look === 0 && p.exp === 1 && p.nav === 0, JSON.stringify(p));
      errors.push(...page.errors);
      await ctx.close();
    }
    check('ページのエラーなし', errors.length === 0, errors.join(' / '));
  } finally {
    await browser.close();
    if (srv.close) srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
