#!/usr/bin/env node
/**
 * verify-prep-history.cjs — FishGate の「背景と証言」の解釈史（キュー #986）のブラウザ検証。Supabase は模擬（表の行は検証用の仮本文。実本文はリポジトリに無い）。
 * 実行：node tests/browser/verify-prep-history.cjs（SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage } = require('./lib/prep-export-mock.cjs');
const { SB } = require('./lib/account-session.cjs');

const ROOT = path.join(__dirname, '../..');
const BODY = { title: '検証用の見出し', note: '検証用の注記です。編集・未確認。', question: '問い：検証用の問いです。',
  items: ['検証用の項目1。出典：検証用 https://example.com/a', '検証用の項目2。出典：検証用 https://example.com/b',
    ...Array.from({ length: 10 }, (_, i) => `検証用の項目${i + 3}。`)] };
const SHOTS = process.env.SHOTS || '';
const HELP = '初代教会に近い時代の人たちが、この箇所をどう読んだかを見るための参考です。結論を示すものではありません。抜粋は未確認の下訳です。';
const HELP_HISTORY = '解釈史は、時代と伝統による広がりを見て、注解書で確かめるための地図です。編集・未確認の要約で、出典を付けています。';
const T = { timeout: 30000 };
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined || ok ? '' : '  — ' + JSON.stringify(detail)}`); };

/* 公開ファイル（public/）に本文が無いこと */
const needles = [BODY.title, BODY.note, BODY.question, ...BODY.items].map((s) => s.slice(0, 24));
const leaks = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|mjs|json|html|txt|md|css|xml)$/.test(e.name)) { const s = fs.readFileSync(p, 'utf8'); if (needles.some((n) => s.includes(n))) leaks.push(p); }
  }
})(path.join(ROOT, 'public'));
check('public/ のどのファイルにも解釈史の本文が無い', !leaks.length, leaks.slice(0, 5));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  /* mode：'ok'（資格あり）｜'rls'（行が返らない）｜'notable'（SQL の実行前） */
  const open = async (opt, mode, place) => {
    const page = await newPage(browser, newDb(), opt);
    page.asked = 0; page.keys = new Set();
    await page.route(SB + '/rest/v1/fishgate_history*', (route) => {
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
      page.asked++; page.keys.add((new URL(route.request().url()).searchParams.get('key') || '').replace(/^eq\./, ''));
      return route.fulfill({ status: mode === 'notable' ? 404 : 200, contentType: 'application/json', headers: h, body: JSON.stringify(mode === 'ok' ? [{ body: BODY }] : mode === 'rls' ? [] : { code: 'PGRST205' }) });
    });
    await page.goto(`${base}/prep/${place}`);
    await page.click(opt.mobile ? '.cmp-pn-b[data-pn="xref"]' : '.cmp-itab[data-itab="xref"]', T);
    await page.waitForSelector('.cmp-pane[data-unit="xref"] .cmp-relsw [data-side="bg"]', T);
    return page;
  };
  const state = (page) => page.evaluate(() => {
    const p = [...document.querySelectorAll('.cmp-pane[data-unit="xref"]')].find((x) => x.offsetParent);
    const bg = p.querySelector('[data-side="bg"]');
    return { label: bg.textContent, off: bg.disabled, hist: p.querySelectorAll('[data-history]').length,
      tabs: document.querySelectorAll('.cmp-itab[data-itab], .cmp-pn-b').length, sides: p.querySelectorAll('.cmp-relsw-b').length,
      buttons: p.querySelectorAll('.cmp-body button:not([data-wit="help"])').length, helps: p.querySelectorAll('[data-wit="help"]').length,
      helpAt: [...p.querySelectorAll('[data-wit="help"]')].map((x) => x.closest('[data-lane]').dataset.lane), items: p.querySelectorAll('.cmp-wit [data-wit="open"]').length,
      links: [...p.querySelectorAll('[data-history] a')].map((a) => a.href), lane: (p.querySelector('[data-lane="later"] h3') || {}).textContent,
      over: p.querySelector('.cmp-body').scrollWidth - p.querySelector('.cmp-body').clientWidth };
  });

  for (const [label, opt] of [['PC', { viewport: { width: 1400, height: 900 } }], ['スマホ', { viewport: { width: 390, height: 844 }, mobile: true }]]) {
    const n = (s) => `${label}：${s}`;
    for (const place of ['MAT/16', 'MAT/16/13-20', 'MAT/16/18']) {
      const page = await open(opt, 'ok', place);
      const off = await open(opt, 'rls', place);
      await page.waitForTimeout(800); await off.waitForTimeout(800);
      const a = await state(page), b = await state(off);
      check(n(`${place}：解釈史が「後代の読み」に1つ`), a.hist === 1 && !a.off && /^後代の読み（\d+件）$/.test(a.lane), a);
      check(n(`${place}：タブ・切り替え・ボタンの数は増えない・抜粋はそのまま`), a.tabs === b.tabs && a.sides === b.sides && a.buttons === b.buttons && a.items === b.items, { a, b });
      check(n(`${place}：行が返らなければ出ない`), b.hist === 0, b);
      await page.click('.cmp-pane[data-unit="xref"] [data-side="bg"] >> visible=true', T);
      const text = await page.locator('[data-history] >> visible=true').innerText();
      const flat = text.replace(/\s+/g, '');
      const lost = [BODY.title, BODY.note, BODY.question, ...BODY.items].filter((s) => !flat.includes(s.replace(/\s+/g, '')));
      check(n(`${place}：表示文案が一字一句そのまま・「編集・未確認」`), !lost.length && flat.includes('編集・未確認'), lost);
      const c = await state(page);
      const help = async (pg) => {
        const btn = pg.locator('.cmp-pane[data-unit="xref"] [data-wit="help"] >> visible=true'), text = pg.locator('.cmp-pane[data-unit="xref"] .cmp-wit-help >> visible=true');
        const before = await text.count();
        await btn.click(T); const open = await text.innerText();
        await btn.click(T);
        return { before, open, after: await text.count() };
      };
      check(n(`${place}：「？」は「後代の読み」の見出し脇に1つだけ`), c.helps === 1 && c.helpAt.join() === 'later', c);
      const h = await help(page);
      check(n(`${place}：解釈史がある箇所の説明文は基本文＋解釈史の文（開閉できる）`), h.before === 0 && h.after === 0 && h.open === HELP + HELP_HISTORY, h);
      check(n(`${place}：画面の文面に「本棚」が無い`), !flat.includes('本棚') && !h.open.includes('本棚'));
      if (b.helps) {   /* 抜粋のある範囲 */
        await off.click('.cmp-pane[data-unit="xref"] [data-side="bg"] >> visible=true', T);
        const o = await help(off);
        check(n(`${place}：解釈史が出ないときは基本文だけ`), o.open === HELP, o);
      }
      check(n(`${place}：出典リンク2件・横にはみ出さない`), c.links.length === 2 && c.over <= 0, c);
      check(n(`${place}：ページのエラーなし`), !page.errors.length && !off.errors.length, page.errors.concat(off.errors));
      if (SHOTS && place === 'MAT/16/18') {
        await page.locator('.cmp-pane[data-unit="xref"] [data-wit="help"] >> visible=true').click(T);
        await page.screenshot({ path: path.join(SHOTS, `${label}.png`) });
      }
      await page.context().close(); await off.context().close();
    }
    /* #994：ほかの箇所は、箇所と重なる範囲でだけ出て、そのキーの行だけを取りに行く（旧約を含む） */
    for (const [place, key] of [['GEN/1', 'GEN.1.1'], ['GEN/1/1-5', 'GEN.1.1'], ['ISA/52', 'ISA.52.13'], ['ISA/52/13-15', 'ISA.52.13'], ['MAT/26', 'MAT.26.26'],
      ['MAT/26/26-28', 'MAT.26.26'], ['JHN/1', 'JHN.1.1'], ['JHN/1/1-14', 'JHN.1.1'], ['ROM/3', 'ROM.3.21'], ['ROM/3/21-28', 'ROM.3.21'],
      /* 先頭の節を含まない範囲と、箇所の両端の1節 */
      ['GEN/2', 'GEN.1.1'], ['GEN/1/26-28', 'GEN.1.1'], ['GEN/2/3', 'GEN.1.1'], ['ISA/53', 'ISA.52.13'], ['ISA/53/12', 'ISA.52.13'], ['MAT/26/27-28', 'MAT.26.26'],
      ['MAT/26/28-30', 'MAT.26.26'], ['JHN/1/14', 'JHN.1.1'], ['ROM/3/28-31', 'ROM.3.21']]) {
      const page = await open(opt, 'ok', place);
      await page.waitForTimeout(800);
      await page.click('.cmp-pane[data-unit="xref"] [data-side="bg"] >> visible=true', T);
      const a = await state(page);
      const off = await open(opt, 'rls', place);   /* 解釈史の無いときと比べて、件数はどちらも1だけ増える */
      await off.waitForTimeout(800);
      const b = await state(off), num = (s) => Number((/\d+/.exec(s || '') || [0])[0]);
      await off.context().close();
      check(n(`${place}：切り替えと見出しの件数は1だけ増える`), num(a.label) === num(b.label) + 1 && num(a.lane) === num(b.lane) + 1, { a, b });
      check(n(`${place}：解釈史が「後代の読み」に1つ・${key} だけを取りに行く`), a.hist === 1 && a.helps === 1 && a.helpAt.join() === 'later' && page.keys.size === 1 && page.keys.has(key), { a, keys: [...page.keys] });
      check(n(`${place}：横にはみ出さない・ページのエラーなし`), a.over <= 0 && !page.errors.length, { over: a.over, errors: page.errors });
      await page.context().close();
    }
    for (const place of ['MAT/16/13-17', 'MAT/16/19-20', 'MAT/18', 'MRK/16', 'GEN/2/4-25', 'GEN/3', 'ISA/52/1-12', 'ISA/54', 'MAT/26/1-25', 'MAT/26/29-30', 'JHN/1/15-18', 'JHN/2', 'ROM/3/1-20', 'ROM/3/29-31', 'ROM/4']) {
      const page = await open(opt, 'ok', place);
      await page.waitForTimeout(800);
      const a = await state(page);
      check(n(`${place}：出ない・取りに行かない`), a.hist === 0 && page.asked === 0, { a, asked: page.asked });
      await page.context().close();
    }
    const p = await open(opt, 'notable', 'MAT/16');
    await p.waitForTimeout(800);
    const s = await state(p);
    check(n('SQL の実行前：何も増えず、抜粋は出る'), s.hist === 0 && s.items > 0 && !p.errors.length, s);
    await p.context().close();

    /* 未ログイン */
    const ctx = await browser.newContext(opt.mobile ? { viewport: opt.viewport, isMobile: true, hasTouch: true } : { viewport: opt.viewport });
    let asked = 0;
    await ctx.route(SB + '/**', (r) => { if (r.request().url().includes('fishgate_history')) asked++; return r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }); });
    const q = await ctx.newPage();
    await q.goto(`${base}/prep/MAT/16`);
    await q.waitForTimeout(3000);
    check(n('未ログイン：出ない・取りに行かない'), asked === 0 && !(await q.$('[data-history]')));
    await ctx.close();
  }
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nすべて PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
