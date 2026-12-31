#!/usr/bin/env node
/**
 * verify-prep-tabs.cjs — FishGate の PC の列のタブ（キュー #955）のブラウザ検証
 *
 *   A. 見た目：名前と×が1つのタブ。下線はタブ全体の幅。＋はタブの右・下線の外。「列を閉じる」はタブが2つ以上の列の右端だけ
 *   B. タブを消す（×）と列を閉じる：×はそのタブだけ、「列を閉じる」は列ごと（タブは覚えていて、開き直すと同じ）。どちらも取り消せる
 *   C. ドラッグ：列の移動・タブの並べ替え・タブを独立した列に・タブの列へ戻す。×の上から動かしても閉じない。Esc で中止。わずかな動きは移動にしない
 *   D. キーボード：Alt＋Shift＋←→
 *   E. 残る：再読み込み・ホームから戻る・旧約との行き来の後も、同じタブ・並び・選んだタブ・「語の役割で読む」
 *   F. 同じ中身の列：本文2列（列ごとの読むもの・節の連動・位置）・比較・辞書・用例
 *   G. 旧約の本文2列：ヘブライ語と口語訳（赤版のアカウント。データは hebrew/dist を横取りで返す）
 *   H. スマホ幅には部品が出ず、保存した列があっても従来の画面
 *
 * 実行：node tests/browser/verify-prep-tabs.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { pickBody } = require('./lib/body-tab.cjs');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const NT = '/prep/MAT/3/1-17';
const P = (c) => `.cmp-pane[data-col="${c}"]`;
const WORD = (c, v) => `${P(c)} .cmp-verse[data-v="${v}"] :is(.wlv-chip, .cmp-seg)`;

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body, .cmp-pane .cmp-lookup') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(250);
  };
  async function open(url, { w = 1440, store = {}, mobile, heb } = {}) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: 800 } }, mobile ? { isMobile: true, hasTouch: true } : {}));
    ctx.setDefaultTimeout(8000);
    await signInContext(ctx);
    if (heb) await ctx.route(SB + '/**', (route) => {
      const q = route.request(), u = q.url(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers, body });
      if (q.method() === 'OPTIONS') return route.fallback();
      if (/\/red_edition_access(\?|$)/.test(u)) return json('[{"user_id":"owner"}]');
      const m = /\/red-edition\/DEU\/(\d+)\.json/.exec(u);
      return m ? json(fs.readFileSync(path.resolve(__dirname, '../../hebrew/dist/DEU', `${m[1]}.json`), 'utf8')) : route.fallback();
    });
    await ctx.addInitScript((s) => { if (sessionStorage.getItem('__s')) return; sessionStorage.setItem('__s', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, store);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const conf = (cols, more) => ({ store: { compare_config_v1: Object.assign({ cols }, more) } });
  /* 画面の並び：列ごとに「id:タブ（選択中は*）」 */
  const st = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-main > .cmp-pane')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
    .map((p) => `${p.dataset.col}:${[...p.querySelectorAll('.cmp-ctab')].map((t) => (t.querySelector('.cmp-readtab-v, .cmp-itab, h2, .cmp-readtab') || t).textContent.trim().slice(0, 4) + (t.classList.contains('on') ? '*' : '')).join('|')}`).join(' / '));
  const cols = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-main > .cmp-pane')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((p) => p.dataset.col).join());
  const tabs = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-pane[data-col="insp"] .cmp-itab')].map((b) => b.dataset.itab + (b.classList.contains('on') ? '*' : '')).join('|'));
  const names = (page) => page.evaluate(() => [...document.querySelectorAll('.cmp-pane .cmp-ctab.on')].map((t) => (t.matches('.cmp-bt') ? t.querySelector('[data-act="bt"]').textContent : (/「(.+)」/.exec(t.querySelector('[data-act="tab-x"]').getAttribute('aria-label')) || [])[1])).join());
  const add = async (page, from, id) => { await page.click(`${P(from)} [data-act="col-add"]`); await page.click(`[data-act="col-pick"][data-v="${id}"]`); await settle(page); };
  const undo = async (page) => { await page.click('.cmp-toast button:has-text("取り消す")'); await settle(page); };
  const shot = (page, n) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${n}.png`) }) : null);
  const mid = async (page, sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  /* a をつかんで (x, y) へ。keep：離さない */
  async function drag(page, a, x, y, keep) {
    await page.mouse.move(a.x, a.y); await page.mouse.down();
    await page.mouse.move(a.x + (x > a.x ? 8 : -8), a.y); await page.mouse.move(x, y, { steps: 6 });
    if (!keep) { await page.mouse.up(); await settle(page); }
  }

  async function look() {
    const { ctx, page } = await open(NT);
    const m = await page.evaluate(() => [...document.querySelectorAll('.cmp-main > .cmp-pane')].map((p) => {
      const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
      const on = p.querySelector('.cmp-ctab.on'), x = on.querySelector('[data-act="tab-x"]'), plus = p.querySelector('[data-act="col-add"]'), tabs = [...p.querySelectorAll('.cmp-ctab')], mats = p.querySelector('[data-act="bt-add"]');
      const line = (e) => ['', '::after', '::before'].some((q) => { const s = getComputedStyle(e, q || undefined); return (parseFloat(s.borderBottomWidth) >= 2 && s.borderBottomColor !== 'rgba(0, 0, 0, 0)') || (/inset/.test(s.boxShadow) && s.boxShadow !== 'none'); });
      return { col: p.dataset.col, on: r(on), x: x && r(x), mats: r(mats), plus: r(plus), last: r(tabs[tabs.length - 1]), pane: r(p), line: line(on), inner: [...on.querySelectorAll('*')].some(line), name: plus.getAttribute('aria-label'), svg: !!plus.querySelector('svg') && !plus.textContent.trim(), end: p.querySelectorAll('[data-act="col-x"]').length };
    }));
    check('A：×はタブの中にあり、下線はタブ全体（名前〜×）に1本', m.every((q) => (!q.x || (q.x.l > q.on.l && q.x.r <= q.on.r + 0.5)) && q.line && !q.inner), m);
    check('A：「翻訳を追加」はタブのすぐ右、＋は帯の右端。アイコンだけで読み上げ名は「新しい列」（#966）', m.every((q) => q.mats.l >= q.last.r && q.mats.l - q.last.r <= 24 && q.pane.r - q.plus.r <= 12 && q.svg && /新しい列/.test(q.name)), m);
    check('A：「列を閉じる」は本文の列とタブが2つ以上の列（#966）', m.map((q) => q.end).join() === '1,1', m);
    await shot(page, 'a-default');

    await page.click(`${P('insp')} [data-act="tab-x"][data-tab="xref"]`); await settle(page);
    check('B：×はそのタブだけを消す', await tabs(page) === 'cmp*|dict' && await cols(page) === 'read,insp', await st(page));
    await undo(page);
    check('B：取り消すと同じ並びに戻る', await tabs(page) === 'cmp*|xref|dict', await st(page));
    await page.click(`${P('insp')} [data-act="tab-x"][data-tab="cmp"]`); await settle(page);
    check('B：選んでいるタブを消すと、残ったタブが出る', /\*/.test(await tabs(page)) && !/cmp/.test(await tabs(page)), await st(page));
    await page.click(`${P('insp')} [data-act="col-x"]`); await settle(page);
    check('B：「列を閉じる」は列ごと閉じる', await cols(page) === 'read', await st(page));
    await page.click(WORD('read', 2)); await settle(page);
    check('B：開き直すと、閉じたときのタブのまま（消した「比較」は戻らない）', await cols(page) === 'read,insp' && await tabs(page) === 'xref|dict*', await st(page));
    await page.click(`${P('insp')} [data-act="tab-x"][data-tab="xref"]`); await settle(page);
    check('B：タブが1つになった列に「列を閉じる」は出ない（×と同じになるため）', !(await page.$('.cmp-pane[data-col="insp"] [data-act="col-x"]')) && await tabs(page) === 'dict*');
    await page.click(`${P('insp')} [data-act="tab-x"]`); await settle(page);
    check('B：最後のタブを消すと列も無くなる', await cols(page) === 'read');
    check('B：最後の1列は閉じられない', !(await page.locator('[data-act="tab-x"]').first().isVisible()));
    await ctx.close();
  }

  async function move() {
    const { ctx, page } = await open(NT, conf(['read', 'cmp', 'dict'], { grp: ['cmp', 'xref', 'dict'] }));
    let a = await mid(page, `${P('dict')} .cmp-ctab [data-act="tab-x"]`), z = await mid(page, P('read'));
    await drag(page, a, z.b.x + 20, a.y, true);
    check('C：動かしているあいだ、名前と落とし先が見える', await page.evaluate(() => !!document.querySelector('.cmp-drag-g') && /辞書/.test(document.querySelector('.cmp-drag-g').textContent) && !!document.querySelector('.cmp-drag-l') && document.querySelector('.cmp-drag-l').getClientRects().length > 0));
    await shot(page, 'c-drag');
    await page.keyboard.press('Escape'); await page.mouse.up(); await settle(page);
    check('C：Esc で中止。×の上から始めても閉じない', await cols(page) === 'read,cmp,dict' && !(await page.$('.cmp-drag-g, .cmp-drag-l')), await st(page));
    await drag(page, a, z.b.x + 20, a.y);
    check('C：×の上からつかんでも、列の移動になる', await cols(page) === 'dict,read,cmp', await st(page));
    a = await mid(page, `${P('dict')} .cmp-ctab`); z = await mid(page, P('cmp'));
    await drag(page, a, z.b.x + z.b.width - 10, a.y);
    check('C：右端へ移せる', await cols(page) === 'read,cmp,dict', await st(page));
    a = await mid(page, `${P('dict')} [data-act="tab-x"]`);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 2, a.y); await page.mouse.up(); await settle(page);
    check('C：わずかな動きは移動にせず、押したことになる', await cols(page) === 'read,cmp', await st(page));

    await page.evaluate(() => window.__compare.setLayout(['read', 'insp'])); await settle(page);
    a = await mid(page, `${P('insp')} .cmp-ctab[data-tab="dict"]`); z = await mid(page, `${P('insp')} .cmp-ctab[data-tab="cmp"]`);
    await drag(page, a, z.b.x + 4, a.y);
    check('C：タブの並べ替え', (await tabs(page)).replace('*', '') === 'dict|cmp|xref', await st(page));
    a = await mid(page, `${P('insp')} .cmp-ctab[data-tab="xref"]`); z = await mid(page, P('read'));
    await drag(page, a, z.b.x + 10, z.b.y + 300);
    check('C：タブを列の間へ動かすと、独立した列になる', await cols(page) === 'xref,read,insp' && (await tabs(page)).replace('*', '') === 'dict|cmp', await st(page));
    a = await mid(page, `${P('xref')} .cmp-ctab`); z = await mid(page, `${P('insp')} .cmp-ctab[data-tab="cmp"]`);
    await drag(page, a, z.b.x + z.b.width - 4, z.y);
    check('C：タブの帯の上へ落とすと、タブに戻る', await cols(page) === 'read,insp' && /xref/.test(await tabs(page)), await st(page));
    a = await mid(page, `${P('read')} .cmp-ctab`); z = await mid(page, P('insp'));
    await drag(page, a, z.b.x + z.b.width - 10, a.y);
    check('C：本文の列も動かせる', await cols(page) === 'insp,read', await st(page));

    await page.focus(`${P('read')} .cmp-ctab.on button`);
    await page.keyboard.press('Alt+Shift+ArrowLeft'); await settle(page);
    check('D：Alt＋Shift＋← で列が左へ動き、フォーカスが残る', await cols(page) === 'read,insp' && await page.evaluate(() => !!document.activeElement.closest('.cmp-pane[data-col="read"]')), await st(page));
    const t0 = (await tabs(page)).replace('*', '').split('|');
    await page.focus(`${P('insp')} .cmp-itab[data-itab="${t0[0]}"]`);
    await page.keyboard.press('Alt+Shift+ArrowRight'); await settle(page);
    check('D：タブの列では、タブの並びが動く', (await tabs(page)).replace('*', '') === [t0[1], t0[0], t0[2]].join('|'), await st(page));

    await page.click(`${P('insp')} .cmp-itab[data-itab="xref"]`); await settle(page);
    const s0 = await st(page);
    await page.reload(); await settle(page);
    check('E：再読み込みの後も、タブ・並び・選んだタブが同じ', await st(page) === s0, [s0, await st(page)]);
    await page.goto(base + '/prep/home'); await page.waitForTimeout(600);
    await page.goto(base + '/prep/ROM/1'); await settle(page);
    check('E：ホームから別の箇所を開いても同じ', await st(page) === s0, [s0, await st(page)]);
    await ctx.close();
  }

  async function keep() {
    const { ctx, page } = await open(NT, conf(['look', 'read', 'dict', 'insp'], { grp: ['dict', 'cmp'], insp: { tab: 'dict' } }));
    const s0 = await st(page);
    await page.goto(base + '/prep/GEN/1/1-5'); await settle(page);
    check('E：旧約では用例だけが隠れ、辞書は並びのまま残る。開いただけでは辞書のタブを出さない（#956）', await cols(page) === 'read,dict,insp' && await tabs(page) === 'dict|cmp*', await st(page));
    await add(page, 'read', 'xref');
    await page.click(`${P('xref')} [data-act="tab-x"]`); await settle(page);
    await page.goto(base + '/prep/DEU/6'); await settle(page);
    await page.click(`${P('insp')} [data-itab="cmp"]`);
    await page.keyboard.press('Escape');
    await add(page, 'read', 'xref');
    await page.click(`${P('xref')} [data-side="bg"]`); await page.click(`${P('xref')} [data-wit="open"]`); await settle(page);
    check('E：旧約の「背景と証言」（#948）も、名前と×の1つのタブで出る', (await page.innerText(`${P('look')} .cmp-ctab`)).trim() === '背景と証言' && !!(await page.$(`${P('look')} .cmp-ctab [data-act="tab-x"]`)), await st(page));
    await page.click(`${P('look')} [data-act="tab-x"]`); await settle(page);
    await page.click(`${P('xref')} [data-act="tab-x"]`); await settle(page);
    await page.goto(base + NT); await settle(page);
    check('E：旧約で列を足して消した後も、新約へ戻ると同じ並び', await st(page) === s0, [s0, await st(page)]);
    await page.click(`${P('read')} [data-act="role-open"]`); await settle(page);
    const role = () => page.evaluate(() => ({ layer: !!window.__compare.state.roleLayer, unit: document.querySelector('.cmp-pane[data-col="read"]').dataset.unit }));
    const r0 = await role();
    await page.reload(); await settle(page);
    check('E：「語の役割で読む」を選んだまま戻る', r0.layer && JSON.stringify(await role()) === JSON.stringify(r0), [r0, await role()]);
    await ctx.close();
  }

  async function two() {
    const { ctx, page } = await open(NT);
    await page.evaluate(() => { document.querySelector('.cmp-pane[data-col="read"] .cmp-body').scrollTop = 500; });
    await page.waitForTimeout(200);
    const top = (c) => page.evaluate((s) => { const b = document.querySelector(`${s} .cmp-body`), t = b.getBoundingClientRect().top + 8; return Number([...b.querySelectorAll('.cmp-verse[data-v], .cmp-run-v[data-v]')].find((v) => v.getBoundingClientRect().bottom > t).dataset.v); }, P(c));
    const v0 = await top('read');
    await add(page, 'read', 'read');
    check('F：本文の列をもう1つ足せて、2つ目は違う訳（口語訳）で開く', await cols(page) === 'read,read~2,insp' && (await names(page)).startsWith('SBLGNT,口語訳'), [await st(page), await names(page)]);
    check('F：2つ目は、1つ目で読んでいた節から始まる', v0 > 1 && Math.abs(await top('read~2') - v0) <= 1 && Math.abs(await top('read') - v0) <= 1, [v0, await top('read'), await top('read~2')]);
    check('F：「語の役割で読む」は1つだけ', await page.evaluate(() => document.querySelectorAll('.cmp-pane .cmp-role-open').length === 1));
    await page.click(WORD('read', 14)); await settle(page); await page.waitForTimeout(400);
    const vis = (c, v) => page.evaluate(([s, n]) => { const p = document.querySelector(`${s} .cmp-body`), e = p.querySelector(`:is(.cmp-verse, .red-v)[data-v="${n}"]`), a = p.getBoundingClientRect(), r = e.getBoundingClientRect(); return e.matches('.cmp-vsel') && r.top < a.bottom && r.bottom > a.top; }, [P(c), v]);
    check('F：節を選ぶと、両方の本文で同じ節が見える', await vis('read', 14) && await vis('read~2', 14));
    await pickBody(page, 'tr:BUN', 'read~2'); await settle(page);
    check('F：読むものは列ごとに替わる', (await names(page)).startsWith('SBLGNT,文語訳'), await names(page));
    check('F：替えた後も、選んだ節が見えている', await vis('read~2', 14) && await vis('read', 14));
    await pickBody(page, 'tr:JA1955', 'read'); await settle(page);
    check('F：1つ目を替えても2つ目は替わらない', (await names(page)).startsWith('口語訳,文語訳'), await names(page));
    await shot(page, 'f-two-texts');
    await page.reload(); await settle(page);
    check('F：再読み込みの後も、列ごとの読むものが残る', (await names(page)).startsWith('口語訳,文語訳'), await names(page));
    await page.click(`${P('read')} [data-act="col-x"]`); await settle(page);
    check('F：1つ目を閉じても、2つ目は同じ訳のまま残り、語の役割の入口が移る', await cols(page) === 'read~2,insp' && (await names(page)).startsWith('文語訳') && !!(await page.$(`${P('read~2')} .cmp-role-open`)), await st(page));
    await undo(page);
    await page.click(`${P('read~2')} [data-act="col-x"]`); await settle(page);
    await undo(page);
    check('F：閉じて取り消すと、読むものごと戻る', await cols(page) === 'read,read~2,insp' && (await names(page)).startsWith('口語訳,文語訳'), await names(page));
    await ctx.close();
  }

  async function dup() {
    const { ctx, page } = await open(NT, conf(['read', 'dict'], { grp: [] }));
    await add(page, 'dict', 'dict');
    await page.click(WORD('read', 2)); await settle(page);
    const n = (c) => page.evaluate((s) => { const o = document.querySelector(`${s} .cmp-card.is-open`), l = document.querySelector(`${s} .cmp-cards`); return `${l && l.getAttribute('aria-label')}|${o ? o.textContent.slice(0, 12) : ''}`; }, P(c));
    await page.waitForFunction(() => [...document.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-cards')].every((e) => e.getAttribute('aria-label') === '2節の語' && e.querySelector('.is-open'))).catch(() => {});
    check('F：辞書を2列並べても、どちらも選んだ節・語を出す', await cols(page) === 'read,dict,dict~2' && /^2節の語\|\s*\S/.test(await n('dict')) && await n('dict') === await n('dict~2'), [await n('dict'), await n('dict~2')]);
    await page.click(`${P('dict~2')} [data-act="tab-x"]`); await settle(page);
    check('F：同じ中身の列は、押した方だけが閉じる', await cols(page) === 'read,dict');
    await add(page, 'read', 'cmp'); await add(page, 'cmp', 'cmp');
    check('F：比較も2列にできる', await cols(page) === 'read,cmp,cmp~2,dict' && await page.evaluate(() => ['cmp', 'cmp~2'].every((c) => document.querySelectorAll(`.cmp-pane[data-col="${c}"] .cmp-verse`).length === 17)), await st(page));
    await page.click(`${P('cmp~2')} .cmp-itab[data-itab="cmp"]`); await page.waitForTimeout(200);
    check('F：2つ目の比較からも、比べるもののシートがその列の下に開く', await page.evaluate(() => { const m = [...document.querySelectorAll('.cmp-tmenu')].find((e) => !e.hidden), p = document.querySelector('.cmp-pane[data-col="cmp~2"]'); return !!m && Math.abs(m.getBoundingClientRect().left - p.getBoundingClientRect().left) < 60; }));
    await page.keyboard.press('Escape');
    await ctx.close();
    const u = await open(NT, conf(['read', 'dict', 'look'], { grp: [] })), q = u.page;
    await q.click(WORD('read', 2)); await settle(q);
    await q.click(`${P('dict')} [data-entry="use"]`); await settle(q);
    const head = (c) => q.evaluate((s) => { const e = document.querySelector(`${s} .cmp-lookup`); return e ? e.innerText.replace(/\s+/g, ' ').slice(0, 400) : ''; }, P(c));
    const counted = (c) => q.waitForFunction((s) => /で検索（[\d,]+節）/.test((document.querySelector(`${s} .cmp-lookup`) || {}).innerText || ''), P(c)).catch(() => {});   /* 件数は数え終わってから出る */
    await counted('look');
    const h1 = await head('look');
    await q.click(WORD('read', 8)); await settle(q);
    await add(q, 'look', 'look');
    await counted('look~2');
    const h2 = await head('look~2');
    check('F：用例の2列目は別の語を調べ、1列目の内容は替わらない', h1 && h2 && h1 !== h2 && await head('look') === h1, [h1, h2, await head('look')]);
    await shot(q, 'f-two-look');
    await q.click(`${P('look')} [data-act="tab-x"]`); await settle(q);
    check('F：1列目を閉じても、2列目の用例は残る', await cols(q) === 'read,dict,look~2' && await head('look~2') === h2, await st(q));
    await u.ctx.close();
  }

  async function heb() {
    const { ctx, page } = await open('/prep/DEU/6/1-25', { heb: true, store: { compare_config_v1: { cols: ['read', 'insp'] }, compare_ot_read_v1: 'heb' } });
    await add(page, 'read', 'read');
    check('G：旧約で本文を2つ並べると、ヘブライ語と口語訳', (await names(page)).startsWith('ヘブライ語,口語訳') && await page.locator(`${P('read')} .red-v`).count() === 25 && await page.locator(`${P('read~2')} .cmp-verse`).count() === 25, await names(page));
    const vis = (c, v) => page.evaluate(([s, n]) => { const p = document.querySelector(`${s} .cmp-body`), e = p.querySelector(`:is(.cmp-verse, .red-v)[data-v="${n}"]`), a = p.getBoundingClientRect(), r = e.getBoundingClientRect(); return e.matches('.cmp-vsel') && r.top < a.bottom && r.bottom > a.top; }, [P(c), v]);
    await page.click(`${P('read')} .red-v[data-v="20"] .red-w`); await settle(page); await page.waitForTimeout(400);
    check('G：ヘブライ語の語を押すと、口語訳もその節を見せる', await vis('read~2', 20));
    const det = () => page.evaluate(() => [...document.querySelectorAll('.red-detail')].map((d) => d.closest('.cmp-pane').dataset.col + ':' + d.querySelector('.red-d-w').textContent));
    check('G：語の情報は「辞書」のタブに1つ出る（#956）', await tabs(page) === 'cmp|xref|dict*' && (await det()).length === 1 && (await det())[0].startsWith('insp:'), [await tabs(page), await det()]);
    await shot(page, 'g-heb-ja');
    await add(page, 'insp', 'dict');
    await page.click(`${P('read')} .red-v[data-v="20"] .red-w >> nth=2`); await settle(page);
    const dd = await det();
    check('G：旧約で辞書を2列並べると、どちらも押した語を出す', dd.length === 2 && dd[0].replace('insp:', '') === dd[1].replace('dict:', ''), dd);
    await page.click(`${P('dict')} [data-act="tab-x"]`); await settle(page);
    await page.click(`${P('insp')} .cmp-itab[data-itab="cmp"]`); await settle(page);
    await page.click(`${P('insp')} .cmp-itab[data-itab="dict"]`); await settle(page);
    check('G：旧約で「辞書」のタブを押すと、押した語のまま出る', await tabs(page) === 'cmp|xref|dict*' && (await det()).length === 1, [await tabs(page), await det()]);
    await page.evaluate((s) => { document.querySelector(`${s} .cmp-body`).scrollTop = 0; }, P('read~2')); await page.waitForTimeout(200);
    await page.click(`${P('read~2')} .cmp-verse[data-v="3"] :is(.cmp-vno, .cmp-vnum, .cmp-vh, button)`); await settle(page); await page.waitForTimeout(400);
    check('G：口語訳の節を選ぶと、ヘブライ語もその節を見せる', await vis('read', 3));
    await pickBody(page, 'tr:BUN', 'read'); await settle(page);
    check('G：旧約も列ごとに替わる', (await names(page)).startsWith('文語訳,口語訳'), await names(page));
    await page.goto(base + NT); await settle(page);
    const n1 = await names(page);
    await page.goto(base + '/prep/DEU/6/1-25'); await settle(page);
    check('G：新約と旧約で別々に覚える', n1.startsWith('SBLGNT,口語訳') && (await names(page)).startsWith('文語訳,口語訳'), [n1, await names(page)]);
    await ctx.close();
  }

  async function phone() {
    const c = conf(['read~2', 'read', 'dict~2', 'look~2', 'insp'], { cv: { 'read~2': { nt: 'tr:BUN' } }, role: true });
    const { ctx, page } = await open(NT, Object.assign({ w: 390, mobile: true }, c));
    const s = await page.evaluate(() => ({ parts: document.querySelectorAll('.cmp-ctab, [data-act="tab-x"], [data-act^="col-"], .cmp-gutter').length, panes: document.querySelectorAll('.cmp-main > .cmp-pane').length, over: document.documentElement.scrollWidth - innerWidth, layer: !!window.__compare.state.roleLayer }));
    check('H：スマホ幅では部品が出ず、本文は1つ', !s.parts && s.panes === 1 && s.over <= 0 && !s.layer, s);
    await page.reload(); await settle(page);
    check('H：スマホで開いても、PC の列の保存は残る', await page.evaluate(() => window.__compare.config.cols.join()) === 'read~2,read,dict~2,look~2,insp');
    await ctx.close();
    const n = await open(NT, Object.assign({ w: 800 }, conf(['read', 'insp', 'read~2', 'dict'])));
    const t = await n.page.evaluate(() => [...document.querySelectorAll('.cmp-main > .cmp-pane')].map((p) => { const h = p.querySelector('.cmp-ph, header') || p, a = p.getBoundingClientRect(); return { w: Math.round(a.width), out: [...h.querySelectorAll('.cmp-ctab, [data-act^="col-"]')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > a.right + 1).length }; }));
    check('H：幅の狭い列（280px）でも、タブとボタンが列に収まる', t.every((x) => !x.out && x.w >= 280), t);
    await shot(n.page, 'h-narrow');
    await n.ctx.close();
  }

  const part = (n, f) => f().catch((e) => check(`${n}：最後まで動く`, false, e.message.split('\n').slice(0, 4).join(' ')));
  await Promise.all([part('A・B', look), part('C〜E', move), part('E', keep), part('F', two)]);
  await Promise.all([part('F', dup), part('G', heb), part('H', phone)]);
  check('画面のエラーなし', !errors.length, errors);
  await browser.close();
  srv.close();
  console.log(`\n${results.filter(Boolean).length}/${results.length}`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
