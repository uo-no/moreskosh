#!/usr/bin/env node
/**
 * verify-prep-place-export.cjs — 中心命題と、この箇所の書き出し一覧（キュー #935）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し、Supabase は横取りして模擬する（lib/prep-export-mock.cjs。実プロジェクトには接続しない）。
 *
 *   P. 申命記3:1–5（PC・スマホ幅）：命題を入れて保存する。#942：記録の一覧に欄は無く、箇所名の横の1か所（PC は欄が広がり、スマホはシート）で全文を書き直せる。範囲を変えると替わる。一覧で一部を外し、テキストと Word が同じ選択・節の順になる。
 *      4つの形で同じ項目。横にはみ出さない。スマホ幅は、盤が出ている間（見えている高さを縮めて模擬）も入力欄と「保存する」が隠れない
 *   R. ローマ1:16–17・10:5：実際に押した語と本文の違いだけに初期チェック。見ていないものを入れる・見たものを外す・開き直しで残る・
 *      後で見ても戻らない・新しい記録は入る・初期状態に戻す（取り消せる）
 *   T. 翻訳：はじめは1つ。複数で名前と出典。印の無い手元の訳は選ばない。手元の訳の本文はサーバーへ送らない
 *   K. 範囲を変えると、その範囲の命題と選択に替わる（別の範囲のものを使わない）。空の命題は書き出しに節を出さない
 *   D. 「記録を全部消す」で命題と選択も消え、消す前の JSON には入っている
 *   N. SQL の実行前（表が無い）・通信の失敗でも、既存の記録と書き出しが使える。読めないときに上書きしない
 *   X. 利用者の文を画面で HTML として扱わない
 *   E. 入口は「書き出す」1か所。記録の一覧にコピーのボタンは無い。すべての箇所の書き出しと、全部の控えへの行はその中にある
 *
 * 実行：node tests/browser/verify-prep-place-export.cjs（SHOTS=<dir> で画面のスクリーンショットを保存）
 */
'use strict';
const { openExport, closeExport } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage } = require('./lib/prep-export-mock.cjs');
const pickPlace = require('./lib/pick-place.cjs');

const SHOTS = process.env.SHOTS || '';
let fail = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : ''}`); };
const T = { timeout: 25000 };
const MOBILE = { viewport: { width: 390, height: 844 }, mobile: true };
const PEX = '#cmp-pex';

const ready = async (page) => { await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await page.waitForTimeout(400); };
const goto = async (page, url) => { await page.goto(url); await ready(page); };
/* #954：新しいタブで開く。返したタブを使い、閉じると元の画面に戻る */
const openExp = async (page) => { const tab = await openExport(page); await tab.waitForSelector(`${PEX} [data-pex-foot]`, T); return tab; };
const again = async (tab) => { await tab.reload(); await tab.waitForSelector(`${PEX} [data-pex-foot]`, T); await tab.waitForTimeout(300); };
const closeExp = async (tab) => { await tab.waitForTimeout(400); return closeExport(tab); };
const state = (page) => page.evaluate(() => {
  const q = (s) => [...document.querySelectorAll('#cmp-pex ' + s)];
  return { on: q('[data-pex-item]:checked').map((x) => x.dataset.pexItem), off: q('[data-pex-item]:not(:checked)').map((x) => x.dataset.pexItem),
    trs: q('[data-pex-tr]:checked').map((x) => x.dataset.pexTr), allTrs: q('[data-pex-tr]').map((x) => x.dataset.pexTr), prop: (q('[data-prop="in"]')[0] || {}).value, foot: (q('.cmp-pex-n')[0] || {}).textContent, text: document.querySelector('#cmp-pex').textContent };
});
const item = (id) => `${PEX} [data-pex-item="${id}"]`;
const openRest = async (page, v) => { await page.click(`${PEX} details[data-v="${v}"]:not([open]) > summary`, T); await page.waitForSelector(`${PEX} details[data-v="${v}"] [data-pex-item]`, T); };
const file = async (page, kind) => { const [d] = await Promise.all([page.waitForEvent('download', T), page.click(`${PEX} [data-pex="${kind}"]`, T)]); return { name: d.suggestedFilename(), buf: fs.readFileSync(await d.path()) }; };
const text = async (page) => (await file(page, 'txt')).buf.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
/* .docx（ZIP）の word/document.xml の段落の文字 */
function docxLines(buf) {
  for (let i = 0; i < buf.length && buf.readUInt32LE(i) === 0x04034b50;) {
    const m = buf.readUInt16LE(i + 8), n = buf.readUInt32LE(i + 18), a = buf.readUInt16LE(i + 26), x = buf.readUInt16LE(i + 28), at = i + 30 + a + x;
    if (buf.toString('utf8', i + 30, i + 30 + a) === 'word/document.xml') {
      const xml = (m ? zlib.inflateRawSync(buf.subarray(at, at + n)) : buf.subarray(at, at + n)).toString('utf8');
      return [...xml.matchAll(/<w:p>(.*?)<\/w:p>/gs)].map((p) => p[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    }
    i = at + n;
  }
  return [];
}
const clip = async (page, kind) => { await page.evaluate(() => { window.__clip = null; }); await page.click(`${PEX} [data-pex="${kind}"]`, T); await page.waitForFunction(() => window.__clip, null, T); return page.evaluate(() => window.__clip); };
const inOrder = (s, keys) => { let at = 0; for (const k of keys) { const i = s.indexOf(k, at); if (i < 0) return k; at = i + 1; } return ''; };
const overX = (page) => page.evaluate(() => { const p = document.querySelector('#cmp-export'); return [document.documentElement.scrollWidth - document.documentElement.clientWidth, p.scrollWidth - p.clientWidth]; });
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const setProp = async (page, box, t) => { await page.fill(`${box} [data-prop="in"]`, t, T); await page.click(`${box} [data-prop="save"]`, T); await page.waitForFunction((b) => /保存しました/.test((document.querySelector(`${b} .cmp-prop-msg`) || {}).textContent || ''), box, T); };
const drafts = (db) => [...db.drafts.values()];

const DEU = [
  { id: 'd1', kind: 'memo', book: 'DEU', chapter: 3, verse: 1, verse_end: 5, body: 'オグとの戦い\n主が渡された', created_at: '2026-12-01T00:00:00Z' },
  { id: 'd2', kind: 'memo', book: 'DEU', chapter: 3, verse: 2, body: '恐れるな', created_at: '2026-12-01T00:00:01Z' },
  { id: 'd3', kind: 'passage', book: 'DEU', chapter: 3, verse: 3, created_at: '2026-12-01T00:00:02Z' },
  { id: 'd9', kind: 'memo', book: 'DEU', chapter: 3, verse: 12, body: '範囲外のメモ', created_at: '2026-12-01T00:00:03Z' },
];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* 節ごとに別の模擬と別の context を使うので、同時に流す */
  const deuFlow = async (mob) => {
    const n = (s) => `P ${mob ? 'スマホ幅' : 'PC'}：${s}`;
    const db = newDb({ records: DEU.slice(), viewed: [
      { kind: 'lxx_word', book: 'DEU', chapter: 3, verse: 1, lemma: 'ὁδός', pos: 4, target: '3:1' }, { kind: 'parallel', book: 'DEU', chapter: 3, verse: 1, target: 'NUM 21:33-35' }] });
    let page = await newPage(browser, db, mob ? MOBILE : {});
    await goto(page, base + '/prep/deu/3-1-5');
    if (!mob) {
      /* 本文の七十人訳の語を押し、履歴に入ることから確かめる */
      await page.locator('.cmp-pane [data-lxw]').first().click(T).catch(() => {});
      await page.waitForTimeout(1500);
    }
    const seen = db.viewed.filter((x) => x.kind === 'lxx_word').length;
    page = await openExp(page);
    const s0 = await state(page);
    check(n('先頭に箇所名と空の中心命題。範囲外の記録は無い'), s0.prop === '' && /申命記 3:1–5/.test(await page.textContent('#cmp-export')) && !/範囲外のメモ/.test(s0.text));
    check(n('記録と見たものに初期チェック（七十人訳の語・並行箇所）'), ['rec:d1', 'rec:d2', 'rec:d3', 'lxx:3:1/4', 'parallel:NUM 21:33-35'].every((x) => s0.on.includes(x)) && s0.on.length === 4 + seen, s0.on);
    check(n('見ていないものは節ごとに畳む（チェックは無い）'), s0.off.length === 0 && await page.$$eval(`${PEX} details`, (l) => l.length === 5 && l.every((x) => !x.open)));
    await setProp(page, PEX, '主が敵を渡されたので、\n民は恐れずに進む');
    check(n('命題はこの箇所の行として保存される（選択は送らない）'), drafts(db).length === 1 && drafts(db)[0].proposition === '主が敵を渡されたので、\n民は恐れずに進む' && drafts(db)[0].verse_from === 1 && drafts(db)[0].verse_to === 5 && Object.keys(drafts(db)[0].choice).length === 0, drafts(db));
    /* 外す・入れる */
    await page.uncheck(item('rec:d2'), T);
    await openRest(page, 4);
    const add = await page.$eval(`${PEX} details[data-v="4"] [data-pex-item^="lxx:"]`, (x) => x.dataset.pexItem);
    await page.check(item(add), T);
    await page.waitForTimeout(700);
    check(n('手で変えた分だけが選択として保存され、命題は消えない'), JSON.stringify(drafts(db)[0].choice) === JSON.stringify({ on: [add], off: ['rec:d2'] }) && /主が敵/.test(drafts(db)[0].proposition), drafts(db)[0].choice);
    const s1 = await state(page);
    check(n('件数：翻訳1件・項目の数'), s1.foot === `翻訳 1件・項目 ${s0.on.length}件`, s1.foot);
    check(n('横にはみ出さない'), (await overX(page)).every((x) => x <= 0), await overX(page));
    await shot(page, mob ? 'sp-deu' : 'pc-deu');
    /* 4つの形 */
    const txt = await text(page), dx = await file(page, 'docx'), word = docxLines(dx.buf).join('\n');
    const keys = ['申命記 3:1–5', '中心命題', '主が敵を渡されたので、', '1節', '口語訳：', 'オグとの戦い', '主が渡された', '見出し語 ὁδός', '並行箇所：', '2節', '3節', '記録した節', '4節', '七十人訳の語：', '5節', '出典'];
    check(n('テキスト：箇所名 → 命題 → 節の順に翻訳と項目 → 出典'), inOrder(txt, keys) === '', inOrder(txt, keys) + ' / ' + txt.slice(0, 500));
    check(n('Word：テキストと同じ項目が同じ順（外したものは無い）'), inOrder(word, keys) === '' && ![txt, word].some((s) => /恐れるな/.test(s) || /範囲外/.test(s)) && dx.name.endsWith('.docx'), inOrder(word, keys));
    const norm = (s) => s.split('\n').map((l) => l.replace(/^・|\s+/g, '')).filter((l) => l && !/^http/.test(l)).join('\n');
    const strip = (s) => norm(s).replace(/^■|[【】]/gm, '');
    check(n('Word とテキストの行が、記号を除いて一致する'), strip(txt) === strip(word), [strip(txt).slice(0, 300), strip(word).slice(0, 300)]);
    const h = await clip(page, 'html'), md = (await clip(page, 'md')).text;
    const hs = h.html.replace(/<br>|<\/(p|li|h2|h3)>/g, '\n').replace(/<[^>]+>/g, '');
    check(n('書式つきコピー・Markdown コピーも同じ項目が同じ順'), inOrder(hs, keys) === '' && inOrder(md.replace(/\*\*|[[\]]/g, ''), keys) === '' && ![hs, md, h.text].some((s) => /恐れるな/.test(s)), [inOrder(hs, keys), inOrder(md.replace(/\*\*|[[\]]/g, ''), keys)]);
    check(n('コピーしたことが分かる'), /Markdownでコピーしました/.test(await page.textContent(PEX)));

    if (mob) {
      /* 盤：見えている高さを縮めて模擬する（iOS は visualViewport だけが縮む） */
      await page.evaluate(() => { scrollTo(0, 0); });
      await page.tap(`${PEX} [data-prop="in"]`);
      await page.evaluate(() => { for (const [k, v] of [['height', 430], ['offsetTop', 0]]) Object.defineProperty(window.visualViewport, k, { configurable: true, get: () => v }); window.visualViewport.dispatchEvent(new Event('resize')); });
      await page.waitForTimeout(900);
      const k = await page.evaluate(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; }; const b = document.querySelector('#cmp-pex [data-prop="save"]').getBoundingClientRect(); const e = document.elementFromPoint(b.left + 5, b.top + b.height / 2); return { kb: document.querySelector('#cmp-export').classList.contains('is-kb'), p: r('#cmp-export'), ta: r('#cmp-pex [data-prop="in"]'), save: r('#cmp-pex [data-prop="save"]'), hit: !!(e && e.closest('[data-prop="save"]')), fs: parseFloat(getComputedStyle(document.querySelector('#cmp-pex [data-prop="in"]')).fontSize) }; });
      check(n('盤が出ている間も、入力欄と「保存する」が見えている（アドレス表示の72pxも空ける）'), k.kb && k.ta[0] >= 0 && k.save[1] <= 430 - 72 && k.hit, k);
      check(n('入力欄は16px以上（押しても画面が拡大されない）'), k.fs >= 16, k.fs);
      await shot(page, 'sp-keyboard');
      await page.fill(`${PEX} [data-prop="in"]`, '書き直した命題');
      await page.tap(`${PEX} [data-prop="save"]`);
      await page.waitForFunction(() => /保存しました/.test(document.querySelector('#cmp-pex .cmp-prop-msg').textContent), null, T);
      check(n('盤が出たまま保存できる'), drafts(db)[0].proposition === '書き直した命題');
      await page.evaluate(() => { delete window.visualViewport.height; delete window.visualViewport.offsetTop; document.activeElement.blur(); window.visualViewport.dispatchEvent(new Event('resize')); });
      const tap = await page.$$eval(`${PEX} .cmp-pex-i label, ${PEX} .cmp-pex-trs label, ${PEX} summary`, (l) => Math.min(...l.filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().height)));
      check(n('チェックの行・畳みは44px以上'), tap >= 43.5, tap);
    }
    /* #942：記録の一覧には命題の欄を置かない。入口は箇所名の横の1つ */
    const want = drafts(db)[0].proposition;
    if (mob) { await page.click('#cmp-export [data-exp="coll"]', T); await page.waitForSelector('#cmp-export', { state: 'detached', timeout: 40000 }); await ready(page); } else { page = await closeExp(page); await page.click('.cmp-side [data-side-act="rec"]', T); }
    await page.waitForSelector('.cmp-pane[data-unit="collected"] .cmp-coll-i', T);
    const L = await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-unit="collected"] .cmp-body'); return { prop: b.querySelectorAll('[data-prop-box], textarea[data-prop]').length, copy: b.querySelectorAll('[data-coll^="copy"]').length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    check(n('記録の一覧に命題の欄は無い。横にはみ出さない'), L.prop === 0 && L.over <= 0, L);
    check(`E ${mob ? 'スマホ幅' : 'PC'}：記録の一覧にコピーのボタンは無く、「書き出す」は1か所`, L.copy === 0 && await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((b) => b.getClientRects().length && /^書き出す/.test(b.getAttribute('aria-label') || b.textContent.trim())).length) === 1, await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((b) => b.getClientRects().length && /書き出|コピー/.test(b.textContent)).map((b) => b.outerHTML.slice(0, 160))));
    await shot(page, mob ? 'sp-record' : 'pc-record');
    await page.reload(); await ready(page);
    const ENTRY = mob ? '#cmp-pn .cmp-pn-prop' : '#cmp-bar .cmp-bar-prop textarea', BOX = mob ? '#cmp-prop' : '#cmp-bar .cmp-bar-prop';   /* #944：PC は、いつも出ていてそのまま書ける欄 */
    await page.waitForFunction((s) => { const e = document.querySelector(s); return !!e && !!(e.matches('textarea') ? e.value : e.textContent); }, ENTRY, T);
    const E1 = await page.evaluate((s) => { const b = document.querySelector(s), t = b.querySelector('.cmp-propb-t'), place = document.querySelector(s.startsWith('#cmp-pn') ? '#cmp-pn .cmp-place-b' : '#cmp-bar .cmp-barplace').getBoundingClientRect(), r = b.getBoundingClientRect(); return { text: t ? t.textContent : b.value.replace(/\s+/g, ' '), right: r.left >= place.right - 1, row: Math.abs((r.top + r.height / 2) - (place.top + place.height / 2)) < 8, h: r.height, entries: [...document.querySelectorAll('button[data-prop="open"], .cmp-bar-prop textarea')].filter((x) => x.getClientRects().length).length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }; }, ENTRY);
    check(n('箇所名の右の同じ行に、命題が1行（スマホは2行まで）で出る。入口は1つ'), E1.text === want.replace(/\s+/g, ' ') && E1.right && E1.row && E1.h <= 48 && E1.entries === 1 && E1.over <= 0, E1);
    await shot(page, mob ? 'sp-entry' : 'pc-entry');
    await page.click(ENTRY, T);
    const E2 = await page.evaluate((s) => { const p = document.querySelector(s), ta = p.querySelector('textarea'); return { open: !p.hidden, v: ta.value, all: ta.scrollHeight <= ta.clientHeight + 2, focus: document.activeElement === ta }; }, BOX);
    check(n('押すと全文が見える欄（スマホはシート）が開く'), E2.open && E2.v === want && E2.all && E2.focus === !mob, E2);
    if (mob) {
      await page.tap('#cmp-prop [data-prop="in"]');
      await page.evaluate(() => { Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => 430 }); window.visualViewport.dispatchEvent(new Event('resize')); });
      await page.fill('#cmp-prop [data-prop="in"]', Array(20).fill('長い命題の行').join('\n'));
      await page.waitForTimeout(900);
      const k = await page.evaluate(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), b]; }; const [, , b] = r('#cmp-prop [data-prop="save"]'); const e = document.elementFromPoint(b.left + 5, b.top + b.height / 2); return { kb: document.querySelector('#cmp-prop').classList.contains('is-kb'), ta: r('#cmp-prop textarea').slice(0, 2), save: r('#cmp-prop [data-prop="save"]').slice(0, 2), hit: !!(e && e.closest('[data-prop="save"]')), fs: parseFloat(getComputedStyle(document.querySelector('#cmp-prop textarea')).fontSize) }; });
      check(n('シート：盤が出ていて長文でも、入力欄と「保存する」が見えている'), k.kb && k.ta[0] >= 0 && k.save[1] <= 430 - 72 && k.hit && k.fs >= 16, k);
      await shot(page, 'sp-sheet-keyboard');
      await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')); });
    }
    await setProp(page, BOX, '箇所名の横で直した命題');
    check(n('箇所名の横の欄で書き直せる（選択は変わらない）'), drafts(db)[0].proposition === '箇所名の横で直した命題' && drafts(db)[0].choice.off.join() === 'rec:d2');
    if (mob) await page.click('#cmp-prop button[data-prop="close"]', T); else await page.keyboard.press('Escape');
    check(n('閉じると、入口に保存した命題が出る'), await page.evaluate((s) => { const e = document.querySelector(s), p = document.querySelector('#cmp-prop'); return p ? p.hidden && e.textContent === '箇所名の横で直した命題' : e.value === '箇所名の横で直した命題' && document.activeElement !== e; }, ENTRY));
    /* 範囲を変えると、その範囲の命題（無ければ「命題を書く」） */
    await goto(page, base + '/prep/deu/3-6-8');
    await page.waitForFunction((s) => { const e = document.querySelector(s); return !!e && (e.matches('textarea') ? e.value === '' && e.placeholder === '命題を書く' : e.textContent === '命題を書く'); }, ENTRY, T);
    check(n('範囲を変えると、その範囲の命題に替わる（無ければ「命題を書く」）'), true);
    await goto(page, base + '/prep/deu/3-1-5');
    await page.waitForFunction((s) => { const e = document.querySelector(s); return !!e && (e.matches('textarea') ? e.value : e.textContent) === '箇所名の横で直した命題'; }, ENTRY, T);
    await page.reload(); await ready(page); page = await openExp(page);
    const s2 = await state(page);
    check(n('開き直しても命題と選択が残る（書き出しの先頭にも同じ命題）'), s2.prop === '箇所名の横で直した命題' && !s2.on.includes('rec:d2') && s2.on.includes(add), s2);
    /* すべての箇所・全部の控え */
    await page.click('#cmp-export [data-exp-tab="all"]', T);
    await page.waitForSelector('#cmp-export .cmp-exp-items', T);
    check(`E ${mob ? 'スマホ幅' : 'PC'}：すべての箇所の書き出しと、全部の控えへの行が同じ「書き出す」の中にある`, await page.evaluate(() => /自分のメモ3件/.test(document.querySelector('#cmp-export').textContent) && /全部の控え/.test(document.querySelector('#cmp-export a.cmp-exp-all').textContent)), await page.textContent('#cmp-export'));
    check(n('画面のエラーなし'), !page.errors.length, page.errors);
    await page.context().close();
  };

  /* ───── R・K：ローマ1:16–17 ───── */
  const romFlow = async () => {
    const db = newDb({ records: [{ id: 'r1', kind: 'memo', book: 'ROM', chapter: 1, verse: 16, body: '福音は神の力', created_at: '2026-12-01T00:00:00Z' }] });
    let page = await newPage(browser, db);
    await goto(page, base + '/prep/rom/1-16-17');
    page = await openExp(page);
    check('R 何も見ていなければ、初期チェックは記録だけ', (await state(page)).on.join() === 'rec:r1', (await state(page)).on);
    page = await closeExp(page);
    const word = async (w) => { await page.locator('.cmp-pane [data-token-id]', { hasText: w }).first().click(T); await page.waitForTimeout(1200); };
    await word('δύναμις');
    const w1 = db.viewed.find((x) => x.kind === 'word');
    page = await openExp(page);
    let s = await state(page);
    const id1 = w1 && `word:${w1.verse}:${w1.pos}`;
    check('R 押した語だけに初期チェックが増える', !!w1 && w1.lemma === 'δύναμις' && s.on.slice().sort().join() === ['rec:r1', id1].sort().join(), [w1, s.on]);
    /* 見たものを外し、見ていないものを入れる */
    await page.uncheck(item(id1), T);
    await openRest(page, 17);
    const other = await page.$$eval(`${PEX} details[data-v="17"] [data-pex-item^="word:17:"]`, (l) => l.map((x) => x.dataset.pexItem));
    await page.check(item(other[1]), T);
    check('R 見ていないものの見出しに、選んだ数が出る', /うち1件選択/.test(await page.textContent(`${PEX} details[data-v="17"] summary`)));
    await page.waitForTimeout(600);
    page = await closeExp(page);
    /* 後でもう一度見る */
    await word('πίστεως'); await word('δύναμις');
    page = await openExp(page);
    s = await state(page);
    const w2 = db.viewed.filter((x) => x.lemma === 'πίστις')[0];
    check('R 外した語は、後で見ても戻らない。入れた語は残る。新しく見た語は入る', !s.on.includes(id1) && s.on.includes(other[1]) && !!w2 && s.on.includes(`word:17:${w2.pos}`), s.on);
    db.records.push({ id: 'r2', kind: 'memo', book: 'ROM', chapter: 1, verse: 17, body: '新しいメモ', created_at: '2026-12-02T00:00:00Z' });
    await again(page);
    s = await state(page);
    check('R 再読み込みしても残り、新しい記録は入っている', !s.on.includes(id1) && s.on.includes(other[1]) && s.on.includes('rec:r2'), s.on);
    /* 初期状態に戻す */
    await setProp(page, PEX, '神の義は信仰によって');
    await page.check(`${PEX} [data-pex-tr="tr:BUN"]`, T);
    await page.click(`${PEX} [data-pex="reset"]`, T);
    await page.waitForSelector(`${PEX} [data-pex="undo"]`, T);
    s = await state(page);
    check('R 初期状態に戻すと、手の選択と翻訳だけが戻る（命題と記録は残る）', s.on.includes(id1) && !s.on.includes(other[1]) && s.trs.length === 1 && s.prop === '神の義は信仰によって' && db.records.length === 2, s);
    await page.click(`${PEX} [data-pex="undo"]`, T); await page.waitForTimeout(700);
    s = await state(page);
    check('R 戻したことを取り消せる', !s.on.includes(id1) && s.on.includes(other[1]) && s.trs.length === 2, s);
    await page.click(`${PEX} [data-pex="reset"]`, T); await page.waitForTimeout(700);
    check('R 初期状態は、空の選択として保存される', JSON.stringify(drafts(db)[0].choice) === '{}', drafts(db));
    /* K：範囲を変える（元の画面で） */
    page = await closeExp(page);
    await pickPlace(page, { from: 16, to: 18 });
    await page.waitForFunction(() => /1:16–18/.test(document.title), null, T); await ready(page); page = await openExp(page);
    s = await state(page);
    check('K 範囲を変えると命題は空（別の範囲のものを使わない）。一覧も新しい範囲', s.prop === '' && await page.$(`${PEX} [data-v="18"]`) !== null, s.prop);
    check('K 空の命題は、書き出しに節を出さない', !/中心命題/.test(await text(page)));
    await setProp(page, PEX, '16から18の命題');
    page = await closeExp(page);
    await pickPlace(page, { from: 16, to: 17 });
    await page.waitForFunction(() => /1:16–17/.test(document.title), null, T); await ready(page); page = await openExp(page);
    check('K 元の範囲へ戻すと、元の命題', (await state(page)).prop === '神の義は信仰によって' && drafts(db).length === 2, drafts(db));
    /* 書きかけのまま書き出す */
    await page.fill(`${PEX} [data-prop="in"]`, '書きかけの命題');
    const t = await text(page); await page.waitForTimeout(500);
    check('K 書きかけの命題は、見えているとおりに書き出し、保存もする', t.includes('書きかけの命題') && drafts(db).some((x) => x.proposition === '書きかけの命題'));
    check('R 画面のエラーなし', !page.errors.length, page.errors);
    await page.context().close();
  };
  /* 本文の違い：ローマ1章にはデータが無いので 10:5 で確かめる */
  const variantFlow = async () => {
    const db = newDb();
    let page = await newPage(browser, db);
    await goto(page, base + '/prep/rom/10-5');
    page = await openExp(page); await openRest(page, 5);
    const v0 = await state(page), vid = v0.off.filter((x) => x.startsWith('variant:'));
    check('R ローマ10:5：見ていない本文の違いには、チェックが無い（読みの違いと出典名）', vid.length > 0 && !v0.on.length && /本文の違い SBLGNT：.+／NA28：/.test(v0.text), v0.text.slice(0, 300));
    await page.check(item(vid[0]), T);
    check('R ローマ10:5：選ぶと、読みの違いと出典が書き出しに入る', /本文の違い：SBLGNT：.+／NA28：.+/.test(await text(page)));
    await page.waitForTimeout(600); await page.uncheck(item(vid[0]), T); await page.waitForTimeout(600);
    await page.click(`${PEX} [data-pex="reset"]`, T); await page.waitForTimeout(600);
    db.viewed.push({ kind: 'variant', book: 'ROM', chapter: 10, verse: 5, target: vid[0].slice(8) });
    page = await closeExp(page); page = await openExp(page);
    check('R ローマ10:5：履歴にある本文の違いは、初期チェック', (await state(page)).on.join() === vid[0], (await state(page)).on);
    await page.context().close();
  };

  /* ───── T：翻訳 ───── */
  const trFlow = async () => {
    const LANE = JSON.stringify({ 'ROM.1': { entries: [{ label: '私訳', verses: { 16: '私訳の十六節MARK935' } }, { label: '新改訳2017', verses: { 16: '他の訳MARK935', 17: '他の訳の十七節' } }], set: ['新改訳2017', '私訳'] } });
    const db = newDb();
    let page = await newPage(browser, db, { storage: { compare_texts_v2: LANE } });
    await goto(page, base + '/prep/rom/1-16-17'); page = await openExp(page);
    let s = await state(page);
    check('T はじめは1つ（印の無い手元の訳は、一覧にあるがチェックは無い）', s.trs.length === 1 && s.trs[0].startsWith('tr:') && s.allTrs.includes('mine:私訳') && s.allTrs.includes('mine:新改訳2017'), s);
    await page.check(`${PEX} [data-pex-tr="mine:新改訳2017"]`, T); await page.check(`${PEX} [data-pex-tr="tr:BUN"]`, T); await page.waitForTimeout(800);
    const t = await text(page);
    check('T 複数を選ぶと、節ごとに訳の名前つきで並び、出典が付く', /文語訳：/.test(t) && /新改訳2017：他の訳MARK935/.test(t) && /・文語訳：.+聖書/.test(t) && /・新改訳2017：手元の訳/.test(t), t);
    check('T 書き出しに「聖書本文は含みません」と書かない（実際に入る）', !/聖書本文/.test(await page.textContent('#cmp-export')) && !/聖書本文は/.test(t));
    check('T 手元の訳の本文はサーバーへ送らない（訳の名前だけ）', !db.log.some((x) => /MARK935/.test(JSON.stringify(x.body))) && drafts(db)[0].choice.tr.includes('mine:新改訳2017'));
    await page.evaluate(() => localStorage.setItem('compare_own_labels_v1', '["私訳"]'));
    db.drafts.clear(); await again(page);
    s = await state(page);
    check('T 自分の訳の印があれば、はじめはその1つ。本文の無い節はそう書く', s.trs.join() === 'mine:私訳' && /17節[\s\S]*私訳：（この訳に、この節の本文はありません/.test(await text(page)), s.trs);
    await page.context().close();
  };

  /* ───── N：SQL の実行前・通信の失敗 ───── */
  const noTable = async (mob) => {
    const n = (s) => `N ${mob ? 'スマホ幅' : 'PC'}：${s}`;
    const db = newDb({ records: DEU.slice(), noTable: true });
    let page = await newPage(browser, db, mob ? MOBILE : {});
    await goto(page, base + '/prep/deu/3-1-5'); page = await openExp(page);
    check(n('SQL の実行前：命題の欄を出さず、記録と翻訳の一覧は使える'), !(await page.$('[data-prop="in"]')) && (await state(page)).on.length === 3 && /この画面を開いている間だけ/.test(await page.textContent(PEX)));
    await page.uncheck(item('rec:d2'), T);
    const t = await text(page);
    check(n('SQL の実行前：書き出せる'), /オグとの戦い/.test(t) && !/恐れるな/.test(t));
    await page.click('#cmp-export [data-exp-tab="all"]', T); await page.waitForSelector('#cmp-export .cmp-exp-all', T);
    await page.click('#cmp-export [data-exp-tab="here"]', T); await page.waitForSelector(`${PEX} [data-pex-foot]`, T);   /* #954：書き出しの画面（新しいタブ）を開いている間 */
    check(n('SQL の実行前：選択は画面を開いている間だけ残る。書き込みはしない'), !(await state(page)).on.includes('rec:d2') && !db.log.some((x) => x.path === 'place_drafts' && x.method === 'POST'));
    const j = await page.evaluate(() => window.Account.exportData());
    check(n('SQL の実行前：全部の控えも従来どおり'), j.collected.length === 4 && !('place_drafts' in j), Object.keys(j));
    check(n('SQL の実行前：画面のエラーなし'), !page.errors.length, page.errors);
    await page.context().close();
  };
  const netFail = async () => {
    const db = newDb({ records: DEU.slice(), fail: { drafts: true } });
    db.drafts.set('DEU.3.1.5', { book: 'DEU', chapter: 3, verse_from: 1, verse_to: 5, proposition: '前の命題', choice: { off: ['rec:d1'] } });
    let page = await newPage(browser, db);
    await goto(page, base + '/prep/deu/3-1-5');
    page = await openExport(page); await page.waitForSelector(`${PEX} [data-pex="reload"]`, T);
    check('N 命題と選択を読めないとき：一覧を出さず、書き込まない（前の内容を上書きしない）', !(await page.$('[data-pex-item]')) && !db.log.some((x) => x.path === 'place_drafts' && x.method === 'POST'));
    db.fail = {}; await page.click(`${PEX} [data-pex="reload"]`, T); await page.waitForSelector(`${PEX} [data-pex-foot]`, T);
    check('N 読み込み直すと、前の内容が出る', (await state(page)).prop === '前の命題' && !(await state(page)).on.includes('rec:d1'));
    db.fail = { drafts: true };
    await page.fill(`${PEX} [data-prop="in"]`, '新しい命題'); await page.click(`${PEX} [data-prop="save"]`, T); await page.waitForTimeout(500);
    check('N 保存に失敗したら、そう伝えて文を残す', /保存できませんでした/.test(await page.textContent(`${PEX} .cmp-prop-msg`)) && (await state(page)).prop === '新しい命題');
    await page.uncheck(item('rec:d2'), T); await page.waitForTimeout(900);
    check('N 選択の保存に失敗したら、そう伝える', /選択を保存できませんでした/.test(await page.textContent(`${PEX} [data-pex-foot]`)));
    db.fail = {}; await page.click(`${PEX} [data-prop="save"]`, T); await page.check(item('rec:d2'), T); await page.uncheck(item('rec:d2'), T); await page.waitForTimeout(900);
    check('N つながったら保存できる', drafts(db)[0].proposition === '新しい命題' && drafts(db)[0].choice.off.includes('rec:d2'), drafts(db));
    db.fail = { viewed: true }; page = await closeExp(page); page = await openExp(page);
    check('N 履歴を読めないときは、そう伝えて残りを出す', /見たものの履歴/.test(await page.textContent(PEX)) && (await state(page)).foot.startsWith('翻訳 1件'));
    await page.context().close();
  };

  /* ───── D：記録を全部消す・JSON ───── */
  const removeFlow = async () => {
    const db = newDb({ records: DEU.slice() });
    db.drafts.set('DEU.3.1.5', { book: 'DEU', chapter: 3, verse_from: 1, verse_to: 5, proposition: '消す前の命題', choice: { off: ['rec:d2'] } });
    let page = await newPage(browser, db);
    await page.goto(base + '/account'); await page.waitForFunction(() => window.Account && window.Account.user(), null, T); await page.waitForTimeout(800);
    const j = await page.evaluate(() => window.Account.exportData());
    check('D 消す前の全部の控え（JSON）に命題と選択が入る', j.place_drafts && j.place_drafts[0].proposition === '消す前の命題' && j.place_drafts[0].choice.off[0] === 'rec:d2', j.place_drafts);
    const t = await page.textContent('body');
    check('D 何が消え、何が残るかの説明に、中心命題と書き出しの選択がある', /中心命題・アウトラインと書き出しの選択/.test(t));
    await page.evaluate(() => window.Account.collected.removeAllRecords());
    check('D 記録を全部消すと、命題と選択も消える', db.drafts.size === 0 && !db.records.length);
    await goto(page, base + '/prep/deu/3-1-5'); page = await openExp(page);
    const s = await state(page);
    check('D 消した後に箇所を開くと、命題は空・初期状態', s.prop === '' && !s.on.length && s.trs.length === 1, s);
    await page.context().close();
  };

  /* ───── X：利用者の文を画面で HTML として扱わない ───── */
  const escFlow = async () => {
    const BAD = '<img src=x onerror="window.__xss=1"><b>太字</b>&amp;"';
    const db = newDb({ records: [{ id: 'x"><img src=x onerror=window.__xss=1>', kind: 'memo', book: 'ROM', chapter: 1, verse: 16, body: BAD, created_at: '2026-12-01T00:00:00Z' }] });
    db.drafts.set('ROM.1.16.17', { book: 'ROM', chapter: 1, verse_from: 16, verse_to: 17, proposition: '</textarea>' + BAD, choice: { tr: ['mine:' + BAD] } });
    let page = await newPage(browser, db, { storage: { compare_texts_v2: JSON.stringify({ 'ROM.1': { entries: [{ label: BAD, verses: { 16: BAD } }], set: [BAD] } }) } });
    await goto(page, base + '/prep/rom/1-16-17'); page = await openExp(page);
    const s = await state(page), t = await text(page);
    check('X 命題・メモ・訳の名前と本文は、文字のまま出る（要素にならない）', s.prop === '</textarea>' + BAD && s.text.includes(BAD) && t.includes(BAD) && !(await page.$('#cmp-pex img')) && !(await page.evaluate(() => window.__xss)), s.text.slice(0, 300));
    await page.context().close();
  };

  const flows = { X: escFlow, P1: () => deuFlow(false), P2: () => deuFlow(true), R: romFlow, V: variantFlow, T: trFlow, N1: () => noTable(false), N2: () => noTable(true), N3: netFail, D: removeFlow };
  const names = (process.env.ONLY || Object.keys(flows).join()).split(',');
  /* 3つずつ */
  await Promise.all([0, 1, 2].map(async () => { while (names.length) { const k = names.shift(); try { await flows[k](); } catch (e) { check(`${k} 途中で止まらない`, false, e.stack); } } }));
  await browser.close(); srv.close();
  console.log(`\n${total - fail}/${total} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
