#!/usr/bin/env node
/**
 * verify-prep-parity.cjs — FishGate：旧約と新約、PC とスマホの表示をそろえる（キュー #959）のブラウザ検証
 *
 *   A. 箇所を開くと、旧約（ヘブライ語あり・なし）も新約も「本文｜比較」。タブを並べ替え、新約で「辞書」を選んでいても、旧約は比較から
 *   B. 「比較する翻訳」のシート：4面とも同じ部品（訳文をすべて選ぶ／外す・一覧・持ち込み1つ）。スマホだけの説明文は無い
 *   C. 旧約の「訳文をすべて外す／選ぶ」：原文は変わらず、最低1つは残る。並びは保つ
 *   D. ヘブライ語の節番号で節を選べる（PC＝節の背景とメモの対象、スマホ＝「関連」）。もう一度押すと外れる
 *   E. スマホの旧約の口語訳は、新約の訳と同じ続けて読む段落。節番号で「関連」
 *   F. スマホの見出しに、選んでいる旧約の語も出る。メモの対象は節のまま
 *   G. 比較の本文の中に持ち込みのボタンは無い（4面とも）。PC の七十人訳の札は切れない
 *
 * 実行：node tests/browser/verify-prep-parity.cjs （SHOTS=<dir> で画面を保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const DIST = path.resolve(__dirname, '..', '..', 'hebrew', 'dist', 'DEU');
const SHOTS = process.env.SHOTS || '';
const NT = '/prep/JHN/3/16-18', HEB = '/prep/DEU/6/4-9', OT = '/prep/GEN/1/1-5';
let bad = 0;
const check = (name, ok, detail) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined && !ok ? '  — ' + JSON.stringify(detail) : ''}`); };

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const settle = (p) => p.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => p.waitForTimeout(400));
  async function open(url, mob, store) {
    const ctx = await browser.newContext({ viewport: mob ? { width: 390, height: 844 } : { width: 1400, height: 900 }, hasTouch: !!mob });
    if (store) await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) == null) localStorage.setItem(k, JSON.stringify(v)); }, store);
    await signInContext(ctx);
    if (url === HEB) {
      await ctx.route(SB + '/**', (r) => {
        const u = r.request().url(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (r.request().method() === 'OPTIONS') return r.fallback();
        if (/red_edition_access(\?|$)/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', headers, body: '[{"user_id":"owner"}]' });
        const m = /object\/red-edition\/DEU\/(\d+\.json)/.exec(u);
        return m ? r.fulfill({ status: 200, contentType: 'application/json', headers, body: fs.readFileSync(path.join(DIST, m[1]), 'utf8') }) : r.fallback();
      });
    }
    const p = await ctx.newPage();
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.message));
    await p.goto(base + url);
    await settle(p);
    return p;
  }
  const units = (p) => p.evaluate(() => window.__compare.visibleUnits());
  const panel = (p, id) => p.click(`.cmp-pn-b[data-pn="${id}"]`).then(() => settle(p));
  const openSheet = async (p, mob) => {
    if (mob) { await panel(p, 'cmp'); await p.click('#cmp-pn .cmp-tmenu-b'); } else { await p.click('[data-itab="cmp"]'); await p.click('.cmp-pane[data-insp] [data-act="mats-open"]'); }
    await p.waitForSelector('.cmp-tmenu:not([hidden])');
  };
  const sheet = (p) => p.evaluate(() => {
    const m = document.querySelector('.cmp-tmenu:not([hidden])');
    return { all: [...m.querySelectorAll('[data-act="mats-all-tr"]')].map((x) => x.textContent.trim()), rows: [...m.querySelectorAll('.cmp-mat-row input')].map((x) => x.value), on: [...m.querySelectorAll('.cmp-mat-row input:checked')].map((x) => x.value), imp: m.querySelectorAll('[data-act="mats-import"]').length, notes: m.querySelectorAll('p.cmp-note').length };
  });
  const shot = (p, n) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, n + '.png') }) : null);
  const run = async (f) => { const ps = await f(); for (const p of ps) { check('ページのエラーが無い ' + p.url().replace(base, ''), !p.errors.length, p.errors); await p.context().close(); } };

  await Promise.all([
    run(async () => {
      const ps = await Promise.all([NT, HEB, OT].map((u) => open(u)));
      check('A PC：3つとも、開くと本文の隣が比較', JSON.stringify(await Promise.all(ps.map(units))) === '[["read","text"],["heb","otcmp"],["otread","otcmp"]]', await Promise.all(ps.map(units)));
      const conf = { cols: ['read', 'insp'], grp: ['xref', 'dict', 'cmp'], insp: { tab: 'dict' }, mats: ['greek'], read: 'greek', rv: 666, uiv: 901 };
      const q = await open(OT, false, { compare_config_v1: conf });
      check('A タブを並べ替え、新約で「辞書」を選んでいても、旧約は比較から', (await units(q)).join() === 'otread,otcmp', await units(q));
      return [...ps, q];
    }),
    ...[false, true].map((mob) => run(async () => {
      const n = mob ? 'スマホ' : 'PC', ps = await Promise.all([NT, HEB, OT].map((u) => open(u, mob)));
      for (const p of ps) {
        const w = `${n} ${p.url().replace(base, '')}`;
        await openSheet(p, mob);
        const s = await sheet(p);
        check(`B ${w}：訳文をすべて選ぶ／外す1つ・持ち込み1つ・説明文なし`, s.all.length === 1 && s.imp === 1 && s.notes === 0 && s.rows.length > 2, s);
        check(`G ${w}：比較の本文に持ち込みのボタンが無い`, (await p.locator('.cmp-pane:is([data-unit="text"], [data-unit="otcmp"]) .cmp-body [data-mine="pop"]').count()) === 0);
      }
      for (const p of ps.slice(1)) {
        const w = `${n} ${p.url().replace(base, '')}`, heb = p === ps[1], press = async () => { await p.click('.cmp-tmenu:not([hidden]) [data-act="mats-all-tr"]'); await settle(p); return sheet(p); };
        const a = await sheet(p), b = await press(), c = await press();
        check(`C ${w}：すべて外す → ${heb ? 'ヘブライ語だけ' : '1つ残る'}、すべて選ぶ → 元の形と並び`, a.all[0] === '訳文をすべて外す' && b.all[0] === '訳文をすべて選ぶ' && b.on.join() === (heb ? 'heb' : 'tr:JA1955') && JSON.stringify(c) === JSON.stringify(a) && b.rows.join() === a.rows.join(), { a, b, c });
      }
      await shot(ps[1], `${mob ? 'sp' : 'pc'}-sheet`);
      if (!mob) {
        const t = await ps[2].$$eval('.cmp-lxx-row > .cmp-tr-tag', (xs) => xs.every((x) => x.scrollWidth <= x.clientWidth && x.getBoundingClientRect().bottom <= x.parentElement.getBoundingClientRect().bottom + 1));
        check('G PC：七十人訳の札は切れず、行からはみ出さない', t);
      }
      return ps;
    })),
    run(async () => {
      const p = await open(HEB), num = (v) => `.red-view .red-vj[data-v="${v}"]`;
      await p.click(num(5)); await settle(p);
      const st = () => p.evaluate(() => ({ bg: [...document.querySelectorAll('.red-view .red-v.cmp-vsel')].map((x) => [x.dataset.v, getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)']), cmp: [...document.querySelectorAll('.cmp-pane[data-unit="otcmp"] .cmp-verse.cmp-vsel')].map((x) => x.dataset.v), memo: document.querySelector('[data-pnrec="memo"]').getAttribute('aria-label') }));
      const a = await st();
      check('D PC：ヘブライ語の節番号で、本文と比較の同じ節が選ばれ、メモの対象がその節になる', JSON.stringify(a.bg) === '[["5",true]]' && a.cmp.join() === '5' && a.memo === 'メモ（6:5）', a);
      await p.click(num(5)); await settle(p);
      check('D PC：もう一度押すと外れる', (await st()).bg.length === 0);
      const m = await open(HEB, true);
      await m.click(num(5)); await settle(m);
      check('D スマホ：「関連」がその節で開き、メモの入口は「5節にメモ」', await m.evaluate(() => document.querySelector('.cmp-pn-b.on').dataset.pn === 'xref' && document.querySelector('.cmp-memofab').textContent.includes('5節にメモ')));
      await m.click('.red-view .red-v[data-v="4"] .red-w >> nth=1'); await settle(m);
      const h = await m.evaluate(() => [document.querySelector('.cmp-pn-tgt').textContent, document.querySelector('.cmp-pn-b.on').dataset.pn, document.querySelector('.cmp-memofab').textContent, document.querySelector('.red-w.on').textContent]);
      check('F スマホ：見出しに節と選んでいる語。メモは節のまま', h[0] === `6:4 ${h[3]}` && h[1] === 'dict' && h[2].includes('4節にメモ'), h);
      return [p, m];
    }),
    run(async () => {
      const conf = { mats: ['greek', 'tr:JA1955'], tabs: ['greek', 'tr:JA1955'], read: 'tr:JA1955', rv: 666, uiv: 901, cols: ['read', 'insp'] };
      const ps = await Promise.all([open(OT, true), open(NT, true, { compare_config_v1: conf })]);
      const f = (p) => p.evaluate(() => { const r = document.querySelector('.cmp-pane[data-idx="0"] .cmp-run-tr'), s = r && getComputedStyle(r); return r && { tag: r.tagName, font: s.fontSize + s.lineHeight + s.fontFamily, vs: r.querySelectorAll('.cmp-run-v > .cmp-nw > .cmp-vh-in').length, rows: document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-verse').length }; });
      const [a, b] = await Promise.all(ps.map(f));
      check('E スマホ：旧約の口語訳は新約と同じ続けて読む段落（字の大きさ・行間・節番号）', a && b && a.vs === 5 && b.vs === 3 && a.rows === 0 && a.tag === b.tag && a.font === b.font, { a, b });
      await ps[0].click('.cmp-vh-in[data-v="2"]'); await settle(ps[0]);
      check('E スマホ：節番号で「関連」がその節で開く', await ps[0].evaluate(() => document.querySelector('.cmp-pn-b.on').dataset.pn === 'xref' && document.querySelector('.cmp-pn-tgt').textContent === '1:2'));
      await shot(ps[0], 'sp-ot-read');
      return ps;
    }),
  ]);
  await browser.close();
  srv.close();
  console.log(bad ? `\nFAIL ${bad}` : '\nALL PASS');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
