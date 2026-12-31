#!/usr/bin/env node
/**
 * verify-prep-design-954.cjs — FishGate の見た目の整え（キュー #954）で変えた所
 *   A. ヘッダー右端：メモと書き出すはアイコンだけ（名前は aria-label）。書き出すは新しいタブ。入口は PC・スマホとも1つ
 *   B. 書き出しの画面：書きかけの命題が元の画面から渡る。書き出しで保存した命題が元の画面に出る。記録を開く・前の形のリンク
 *   C. アウトラインごとの選択：まとめて選ぶ・外す、一部だけの印、2つに入っている節、設定していない節（#962）、保存の形
 *   D. 注記は本文の終わりに1つ
 *   E. 左の面を閉じると、ホームへの入口は出ない（開けば1つ）
 *   F. スマホ：下に重なる帯・ナビは透けない
 *   G. 「比較」を押したとき、比較より前に別の中身・別の面を出さない
 * 実行: NODE_PATH=$(npm root -g) node tests/browser/verify-prep-design-954.cjs
 */
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage, newWorks } = require('./lib/prep-export-mock.cjs');
const { SB } = require('./lib/account-session.cjs');
const { openExport, closeExport } = require('./lib/export-tab.cjs');

let fail = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + String(JSON.stringify(detail)).slice(0, 700) : ''}`); };
const T = { timeout: 25000 };
const MOBILE = { viewport: { width: 390, height: 844 }, mobile: true };
const ID = 'aaaaaaaaaa', JHN = '/prep/jhn/3-16-18', DEU = '/prep/deu/2-24-37';
const HINT = { prep_hint_flow_done_v1: '1', prep_hint_mine_done_v1: '1' };
const rec = (id, o) => Object.assign({ id, kind: 'memo', book: 'JHN', chapter: 3, verse_end: null, place_from: 16, place_to: 18, workspace_id: ID, created_at: `2026-12-01T00:00:0${id.slice(1)}Z` }, o);
const OUTLINE = [{ t: '神の愛', v: ['JHN.3.16', 'JHN.3.17'] }, { t: '御子', v: ['JHN.3.17'] }, { t: '節の無い点', v: [] }];
const DBW = () => newDb({ works: newWorks([{ id: ID, places: [JHN], proposition: '前の命題', outline: OUTLINE, opened: 0 }]),
  records: [rec('r1', { verse: 16, body: '十六のメモ' }), rec('r2', { verse: 17, body: '十七のメモ' }), rec('r3', { verse: 18, body: '十八のメモ' })] });

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const ready = async (page) => { await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await page.waitForTimeout(500); };
  const go = async (page, url) => { await page.goto(base + url); await ready(page); };
  const listed = (tab) => tab.waitForSelector('#cmp-pex [data-pex-foot]', T);
  const PAGE = (db, o) => newPage(browser, db, Object.assign({ storage: HINT }, o));

  const flow = async (mob) => {
    const n = (s) => `${mob ? 'スマホ幅' : 'PC'}：${s}`;
    const db = DBW(), page = await PAGE(db, mob ? MOBILE : {});
    await go(page, `${JHN}?ws=${ID}`);
    const A = await page.evaluate(() => {
      const see = (s) => [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length);
      const one = (x) => ({ tag: x.tagName, name: x.getAttribute('aria-label'), text: x.textContent.trim(), svg: x.querySelectorAll('svg').length, target: x.target || '', href: x.getAttribute('href') || '' });
      return { exp: see('[data-act="export"], [data-pnav="export"]').map(one), memo: see('#cmp-bar [data-pnrec="memo"]').map(one), home: see('a[href="/prep/home"]').length };
    });
    check(n('A 「書き出す」の入口は1つ。新しいタブで、この箇所の書き出しの画面へ'), A.exp.length === 1 && A.exp[0].tag === 'A' && A.exp[0].target === '_blank' && new RegExp(`^/prep/JHN/3/16-18\\?ws=${ID}#open=export`).test(A.exp[0].href), A.exp);
    if (!mob) check('PC：A メモと書き出すはアイコンだけ。名前は「メモ」「書き出す」', A.exp[0].svg === 1 && !A.exp[0].text && A.exp[0].name === '書き出す' && A.memo.length === 1 && A.memo[0].svg === 1 && !A.memo[0].text && /^メモ/.test(A.memo[0].name), A);
    check(n('A ホームへの入口は1つ'), A.home === 1, A.home);

    /* B：書きかけのまま書き出す */
    const box = mob ? '#cmp-prop' : '#cmp-bar';
    if (mob) { await page.click('#cmp-pn [data-prop="open"]', T); await page.waitForTimeout(400); } else await page.click('#cmp-bar [data-prop="in"]', T);
    await page.fill(`${box} [data-prop="in"]`, '書きかけの命題');
    if (mob) await page.click('#cmp-prop button[data-prop="close"]', T); else await page.keyboard.press('Escape');
    let tab = await openExport(page); await listed(tab);
    check(n('B 新しいタブに一覧が出て、元の画面には重ならない'), !(await page.$('#cmp-export')) && !!(await page.$('.cmp-pane .cmp-body')) && /書き出す/.test(await tab.title()));
    check(n('B 書きかけの命題が、書き出しの画面に入っている'), await tab.inputValue('#cmp-pex [data-prop="in"]') === '書きかけの命題', await tab.inputValue('#cmp-pex [data-prop="in"]'));
    const over = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(n('B 書き出しの画面は横にはみ出さない'), over <= 0, over);

    /* C：アウトラインごと */
    const G = () => tab.evaluate(() => [...document.querySelectorAll('#cmp-pex [data-pex-g]')].map((s) => { const c = s.querySelector('[data-pex-ol]'); return [s.querySelector('.cmp-pex-gt').textContent, !c ? '-' : c.indeterminate ? '一部' : c.checked ? '入' : '切', (s.querySelector('.cmp-pex-gn') || {}).textContent || ''].join(' '); }));
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    let g = await G();
    check(n('C アウトラインごとに1つのチェック。節の無い点には置かず、設定していない節は終わりに1つ'), eq(g, ['1. 神の愛 入 2件', '2. 御子 入 1件', '3. 節の無い点 - ', 'アウトラインに設定していない節 入 1件']), g);
    const foot = await tab.textContent('#cmp-pex .cmp-pex-n');
    check(n('C 2つに入っている節があっても、下の件数は重ねて数えない（#962）'), /項目 3件/.test(foot), foot);
    check(n('C 節ごとの一覧は畳んである'), await tab.$$eval('#cmp-pex .cmp-pex-gd', (l) => l.length === 3 && l.every((x) => !x.open)));
    const ol = (i) => `#cmp-pex [data-pex-ol="${i}"]`;
    await tab.uncheck(ol(1), T); g = await G();
    check(n('C 1つ外すと中の記録が外れ、同じ節の入っている別のアウトラインは「一部」になる'), eq(g.slice(0, 2), ['1. 神の愛 一部 1件', '2. 御子 切 0件']), g);
    await tab.waitForTimeout(900);
    const ch = () => JSON.stringify([...db.works.places.values()][0].choice);
    check(n('C 保存の形は前と同じ（節ごとに外した項目だけ）'), /"off":\["rec:r2"\]/.test(ch()) && !/"on"/.test(ch()), ch());
    const file = async () => { const [d] = await Promise.all([tab.waitForEvent('download', T), tab.click('#cmp-pex [data-pex="txt"]', T)]); return fs.readFileSync(await d.path(), 'utf8'); };
    const txt = await file();
    check(n('C 書き出しに、外したアウトラインの記録は入らない'), txt.includes('十六のメモ') && !txt.includes('十七のメモ') && txt.includes('十八のメモ') && txt.includes('書きかけの命題'));
    await tab.click(ol(0), T); g = await G();
    check(n('C 「一部」を押すと全部入る'), eq(g.slice(0, 2), ['1. 神の愛 入 2件', '2. 御子 入 1件']), g);
    await tab.click('#cmp-pex [data-pex-g="0"] .cmp-pex-gd > summary', T);
    await tab.locator('#cmp-pex [data-pex-g="0"] [data-pex-item="rec:r1"]').uncheck(T); g = await G();
    check(n('C 中の1件を外すと、見出しが「一部」になる（開いたまま）'), g[0] === '1. 神の愛 一部 1件' && await tab.$eval('#cmp-pex [data-pex-g="0"] .cmp-pex-gd', (x) => x.open), g);

    /* B：書き出しの側で保存 → 元の画面 */
    await tab.fill('#cmp-pex [data-prop="in"]', '書き出しで直した命題'); await tab.click('#cmp-pex [data-prop="save"]', T); await tab.waitForTimeout(1200);
    const back = await page.evaluate((m) => { const e = document.querySelector(m ? '#cmp-pn .cmp-pn-prop' : '#cmp-bar [data-prop="in"]'); return m ? e.textContent : e.value; }, mob);
    check(n('B 書き出しの画面で保存した命題が、元の画面にも出る'), back === '書き出しで直した命題' && db.works.rows.get(ID).proposition === back, back);
    await closeExport(tab);
    if (mob) {
      tab = await openExport(page); await listed(tab);
      await tab.click('#cmp-export [data-exp="coll"]', T);
      await tab.waitForSelector('.cmp-pane[data-unit="collected"] .cmp-coll-i', { timeout: 40000 });
      check(n('B 「記録を開く」で、同じタブが記録の面になる'), !(await tab.$('#cmp-export')) && !/open=export/.test(tab.url()), tab.url());
      await tab.close();
    }
    await page.goto('about:blank'); await page.goto(`${base}${JHN}?ws=${ID}#m=export`); await listed(page);
    check(n('B 前の形のリンク（#m=export）でも書き出しの画面が開く'), !!(await page.$('#cmp-export')));
    page.errors = page.errors.filter((m) => !/Access is denied for this document/.test(m));
    check(n('A–C 画面のエラーなし'), !page.errors.length, page.errors);
    await page.context().close();
  };

  /* D */
  const notes = async () => {
    const page = await PAGE(newDb()), json = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body });
    await page.context().route(SB + '/**', (r) => {   /* ヘブライ語本文は、見られる人の模擬で出す */
      const u = r.request().url(), m = /object\/red-edition\/DEU\/(\d+\.json)/.exec(u);
      if (r.request().method() === 'OPTIONS') return r.fallback();
      if (/red_edition_access(\?|$)/.test(u)) return json(r, '[{"user_id":"owner"}]');
      return m ? json(r, fs.readFileSync(path.join(__dirname, '../../hebrew/dist/DEU', m[1]), 'utf8')) : r.fallback();
    });
    await go(page, '/prep/deu/6-4-9'); await page.waitForFunction(() => document.querySelectorAll('.cmp-pane .red-src').length === 2 && document.querySelector('.cmp-lxx-credit'), null, T).catch(() => {});
    const l = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane .cmp-body')].map((b) => {
      const c = [...b.querySelectorAll('.red-w, .cmp-lxx-t, .cmp-ot-tr')].pop(), k = [...b.querySelectorAll('.red-note, .red-src, .cmp-lxx-guide, .cmp-lxx-credit')];
      return { k: k.map((x) => x.classList[x.classList.length - 1]).join(), after: k.every((x) => c.compareDocumentPosition(x) & 4), btn: k.some((x) => x.querySelector('button')) };
    }));
    check('D ヘブライ語の注記と七十人訳の案内は、本文の終わりに出典と並んで1つずつ。開くボタンは無い', l.length === 2 && l[0].k === 'red-note,red-src' && l[1].k === 'red-note,red-src,cmp-lxx-guide,cmp-lxx-credit' && l.every((x) => x.after && !x.btn), l);
    await page.context().close();
  };

  /* E */
  const side = async () => {
    const page = await PAGE(newDb());
    await go(page, JHN);
    const home = () => page.evaluate(() => [...document.querySelectorAll('a[href="/prep/home"]')].filter((x) => x.getClientRects().length).map((x) => x.textContent.trim()));
    const open = await home();
    await page.click('.cmp-side [data-side-act="toggle"], .cmp-side [aria-label*="閉じる"]', T); await page.waitForTimeout(400);
    const shut = await home();
    check('E 開いているときは「FishGate」1つ、閉じるとホームのアイコンは出ない', open.join() === 'FishGate' && !shut.length, [open, shut]);
    await page.context().close();
  };

  /* F */
  const glass = async () => {
    const page = await PAGE(newDb(), MOBILE);
    await go(page, '/prep/jhn/3');
    await page.evaluate(() => { const b = document.querySelector('#cmp-main > .cmp-pane .cmp-body'); b.scrollTop = 300; scrollTo(0, 300); }); await page.waitForTimeout(400);
    const a = await page.evaluate(() => { const al = (c) => { const m = c.match(/[\d.]+/g); return m.length > 3 ? Number(m[3]) : 1; }; const v = (s, p) => { const c = getComputedStyle(document.querySelector(s), p); return al(c.backgroundColor) * Number(c.opacity || 1); }; return { pill: v('#cmp-pn', '::before'), nav: v('#cmp-mnav .pnav, #cmp-mnav') }; });
    const gap = await page.evaluate(() => { const p = document.querySelector('#cmp-pn').getBoundingClientRect(), y = p.bottom + 4; const bands = [...document.querySelectorAll('#cmp-root, #cmp-root *')].flatMap((e) => ['::before', '::after'].map((q) => getComputedStyle(e, q))).filter((c) => c.content !== 'none' && c.position === 'fixed' && c.bottom === '0px'); return { y, n: bands.length, h: Math.max(0, ...bands.map((c) => parseFloat(c.height))), H: innerHeight }; });
    check('F 箇所の帯は透けない。帯とナビの間も地の色で塞ぐ', a.pill === 1 && gap.n >= 1 && gap.H - gap.h <= gap.y, [a, gap]);
    await page.context().close();
  };

  /* G：押した後の画面を1コマずつ見る */
  const flash = async (mob) => {
    const page = await PAGE(newDb(), mob ? MOBILE : {});
    await go(page, JHN);
    if (!mob) { await page.click('.cmp-itab[data-itab="xref"]', T); await page.waitForTimeout(900); }
    await page.evaluate((m) => {
      window.__f = []; const t0 = performance.now();
      const shown = (x) => { for (let e = x; e; e = e.parentElement) if (getComputedStyle(e).visibility === 'hidden' || Number(getComputedStyle(e).opacity) === 0) return false; return x.getClientRects().length > 0; };
      const tick = () => {
        const root = document.querySelector(m ? '#cmp-pn.is-open' : '.cmp-pane[data-insp]');
        if (root) {
          const b = root.querySelector('.cmp-body'), menu = root.querySelector('.cmp-tmenu');
          window.__f.push({ load: /読み込み中/.test(b ? b.textContent : '') && shown(b.querySelector('.cmp-loading') || b), sheet: !!menu && !menu.hidden && shown(menu), sel: [...root.querySelectorAll('.cmp-pane-h .cmp-mat-b, .cmp-mat-b')].filter(shown).map((x) => x.textContent.trim()).join('/'), pager: !!root.querySelector('.cmp-pgbar, .cmp-pager, [data-act^="pg"]') });
        }
        if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, mob);
    await page.click(mob ? '#cmp-pn [data-pn="cmp"]' : '.cmp-itab[data-itab="cmp"]', T);
    await page.waitForTimeout(3000);
    const f = await page.evaluate(() => window.__f);
    const sels = [...new Set(f.map((x) => x.sel))].filter(Boolean);
    check(`G ${mob ? 'スマホ幅' : 'PC'}：比較の前に「比較する翻訳」の面が開かず、見出しも途中で替わらない`, f.length > 3 && !f.some((x) => x.sheet) && sels.length <= 1, { n: f.length, sheet: f.filter((x) => x.sheet).length, sels });
    if (!mob) {
      await page.click('.cmp-pane[data-insp] [data-act="mats-open"]', T); await page.waitForTimeout(400);
      check('G PC：「翻訳を追加」を押すと「比較する翻訳」が開く（#966）', await page.evaluate(() => { const m = document.querySelector('.cmp-pane[data-insp] .cmp-tmenu'); return !!m && !m.hidden; }));
    }
    await page.context().close();
  };

  const jobs = [() => flow(false), () => flow(true), notes, side, glass, () => flash(false), () => flash(true)];
  const run = async (j) => { try { await j(); } catch (e) { check('途中で止まった', false, e.message.split('\n').slice(0, 4)); } };
  const q = jobs.slice(); await Promise.all([0, 1].map(async () => { while (q.length) await run(q.shift()); }));
  await browser.close(); srv.close();
  console.log(`\n${total - fail}/${total} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
