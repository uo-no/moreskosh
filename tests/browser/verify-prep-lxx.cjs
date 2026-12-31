#!/usr/bin/env node
/**
 * verify-prep-lxx.cjs — 作業台の旧約の材料「七十人訳（LXX）」（キュー #757）のブラウザ検証
 *
 * 並べ方そのもの（39書・全章、対応なしの件数＝空欄の件数）は scripts/lxx-swete/verify-display.cjs が見る。ここでは画面を見る。
 *   A. 代表の章（番号のずれ・題字・並び替え・付加・対応なし・印刷版の書き取り・補完）で、読む面と1節ずつの面の行が、対応表と本文データのとおり
 *   B. 案内・出典・補完の印・情報ページ（伝道者の書とダニエル12章に底本の例外が出ない。#931）
 *   C. 遅延読み込み（開いた章だけ。外しているときと新約では取得しない）と、比べるものの出し入れ・保存
 *   D. 取得に失敗したとき（面の中に出て、ほかの行は使える。欠けを「対応なし」と見せない）
 *   E. ヘブライ語・口語訳・自分の訳文と同じ節のブロックに並ぶ（申命記12:32〜13章のずれ）
 *   F. スマホ幅
 * 実行：node tests/browser/verify-prep-lxx.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { bodyNow, bodyChoices } = require('./lib/body-tab.cjs');
const { openTab } = require('./lib/prep-mobile-nav.cjs');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };
const J = (f) => JSON.parse(fs.readFileSync(path.join(PUB, f), 'utf8'));
const LXX = (b, c) => J(`assets/data/lxx-swete/${b}/${c}.json`);
const vm = J('assets/data/lxx-swete/versemap.json');
const text = (v) => v.w.map((w) => (w[5] || '') + w[0] + (w[1] || '')).join(' ');
/* 対応表を、画面の部品を使わずに展開する */
const expand = (s) => { const m = /^(\w+):(\d+)(?:-(\d+))?([a-z]?)$/.exec(s); const o = []; for (let i = +m[2]; i <= +(m[3] || m[2]); i++) o.push(`${m[1]}:${i}${m[4]}`); return o; };
const mapOf = (b) => { const t = {}; for (const [a, z] of vm.lxx[b]) { const y = expand(z); expand(a).forEach((k, i) => (t[k] = t[k] || []).push(y[i])); } return t; };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(250));
  async function open(url, opts) {
    const o = opts || {};
    const ctx = await browser.newContext(o.phone ? { viewport: PHONE, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: PC, deviceScaleFactor: SHOTS ? 2 : 1 });
    if (o.store) await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) == null) localStorage.setItem(k, JSON.stringify(v)); }, o.store);
    await signInContext(ctx);
    /* 赤版：owner のときだけ、自分の行と申命記のデータを返す（verify-prep-red-deu と同じ形） */
    await ctx.route(SB + '/**', (route) => {
      const u = route.request().url(); const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() !== 'GET' || !o.owner) return route.fallback();
      if (/\/rest\/v1\/red_edition_access(\?|$)/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: '[{"user_id":"owner"}]' });
      const m = /\/storage\/v1\/object\/red-edition\/DEU\/(\d+\.json)/.exec(u);
      if (m) return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: fs.readFileSync(path.join(ROOT, 'hebrew', 'dist', 'DEU', m[1]), 'utf8') });
      return route.fallback();
    });
    if (o.route) await o.route(ctx);
    const page = await ctx.newPage();
    page.errors = []; page.lxx = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('request', (r) => { const m = /\/assets\/data\/lxx-swete\/(.+)$/.exec(r.url()); if (m) page.lxx.push(m[1]); });
    await page.goto(base + url); await settle(page);
    return { ctx, page };
  }
  const READ = { compare_ot_read_v1: 'lxx:swete' };
  const toCmp = async (page) => { if (await page.$('#cmp-pn')) await openTab(page, 'cmp'); else await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page); };   /* スマホ幅はパネルの「比較」（#775） */
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  /* 画面の行：節ごとの { v, main: [{ s, id, t, n }], before: [...], after: [...] } */
  const CMP = '.cmp-pane[data-unit="otcmp"]';   /* #901：PC は中央の本文と右の「比較」が同時に出る */
  const rows = (page, q = '.cmp-pane[data-idx="0"]') => page.$$eval(q + ' .cmp-verse[data-v]', (secs) => secs.map((s) => {
    const cell = s.querySelector('.cmp-lxx-row');
    const kids = [...cell.parentElement.children];
    const at = kids.indexOf(cell);
    const one = (x) => ({ k: x.dataset.lxx, id: x.dataset.lxxId || '', t: (x.querySelector('.cmp-lxx-t') || {}).textContent || '', n: (x.querySelector('.cmp-lxx-n') || {}).textContent || '', sup: !!x.querySelector('.cmp-lxx-sup'), all: x.textContent });
    const xs = kids.filter((x) => x.classList.contains('cmp-lxx-x'));
    return { v: Number(s.dataset.v), main: [...cell.querySelectorAll('[data-lxx]')].map(one), before: xs.filter((x) => kids.indexOf(x) < at).map(one), after: xs.filter((x) => kids.indexOf(x) > at).map(one) };
  }));
  const compact = (rs) => JSON.stringify(rs);

  /* ── A. 代表の章：読む面と1節ずつの面 ── */
  const CH = [['GEN', 37], ['DEU', 6], ['DEU', 13], ['DEU', 14], ['DEU', 25], ['EXO', 20], ['EXO', 24], ['EXO', 36], ['NUM', 17], ['1KI', 7], ['1KI', 14], ['PSA', 3], ['PSA', 10], ['PSA', 23], ['PSA', 51], ['PSA', 116], ['PSA', 119], ['PSA', 150],
    ['PRO', 31], ['ECC', 1], ['ECC', 5], ['ECC', 6], ['ECC', 7], ['ECC', 8], ['ECC', 9], ['ISA', 15], ['ISA', 52], ['JER', 10], ['JER', 25], ['JER', 31], ['JER', 33], ['EST', 1], ['EST', 3], ['EST', 4], ['EST', 10], ['DAN', 3], ['DAN', 12], ['MAL', 4], ['LAM', 1]];
  const one = async ([b, c]) => {
    const { ctx, page } = await open(`/prep/${b.toLowerCase()}/${c}`, { store: READ });
    const read = await rows(page);
    await toCmp(page);
    const cmp = await rows(page, CMP);
    const to = mapOf(b); const verses = Object.keys(J(`assets/data/compare-ruler/JA1955/${b}.json`).chapters[String(c)]).map(Number).filter((n) => n > 0);
    const files = {}; const get = (id) => { const [f, v] = id.split(':'); files[f] = files[f] || LXX(b, f); return files[f].verses.find((x) => x.v === v); };
    const bad = []; const shown = new Set(); let none = 0;
    if (read.length !== verses.length) bad.push(`節数 ${read.length}/${verses.length}`);
    for (const r of read) {
      const want = to[`${c}:${r.v}`] || [];
      if (!want.length) { none++; if (r.main.length !== 1 || r.main[0].k !== 'none' || !/対応する節がありません/.test(r.main[0].all)) bad.push(`空欄でない ${r.v}`); continue; }
      if (r.main.length !== want.length) { bad.push(`行数 ${r.v}`); continue; }
      want.forEach((id, i) => {
        const m = r.main[i];
        if (shown.has(id)) { if (m.k !== 'ref' || !m.all.includes(id)) bad.push(`重複の案内 ${r.v}`); return; }
        shown.add(id);
        if (m.k !== 'text' || m.id !== id || m.t !== text(get(id))) bad.push(`本文 ${r.v}←${id}`);
        if (id !== `${c}:${r.v}` && m.n !== `［七十人訳 ${id}］`) bad.push(`番号 ${r.v}←${id} ${m.n}`);
        if (m.sup !== (get(id).base === 'glaux')) bad.push(`補完の印 ${r.v}`);
      });
    }
    for (const r of read) for (const x of [...r.before, ...r.after]) { const y = get(x.id); if (!y || x.t !== text(y)) bad.push(`付加の本文 ${x.id}`); }
    if (compact(read) !== compact(cmp)) bad.push('読む面と1節ずつの面の行が違う');
    if (page.errors.length) bad.push(page.errors.join('|'));
    const ex = read.flatMap((r) => [...r.before, ...r.after]);
    check(`A ${b} ${c}：両方の面の行が対応表と本文のとおり`, !bad.length, bad.slice(0, 4).join('、') || `${verses.length}節・空欄${none}・題字など${ex.filter((x) => x.k !== 'only').length}・七十人訳だけ${ex.filter((x) => x.k === 'only').length}`);
    await ctx.close();
    return { b, c, read };
  };
  const got = {};
  const queue = CH.slice();
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) { const x = queue.shift(); got[x.join(' ')] = await one(x); } }));
  const R = (k, v) => got[k].read.find((r) => r.v === v);
  check('A 詩篇3篇・51篇：題字が1節の本文の前にある（番号つきの題字は1節分と2節分）', R('PSA 3', 1).before.map((x) => x.k + x.id).join() === 'title3:1' && R('PSA 3', 1).main[0].id === '3:2' && R('PSA 51', 1).before.map((x) => x.id).join() === '50:1,50:2' && R('PSA 51', 1).main[0].id === '50:3');
  check('A 詩篇23篇ほか：番号の無い題字（節0）も本文の前に出る（116:10 は七十人訳115篇の始まり）', R('PSA 116', 10).before.some((x) => x.k === 'title' && x.n === '［七十人訳 115篇］'));
  check('A 詩篇151篇は150篇の最後の節の後に「七十人訳だけにある部分」として出る', R('PSA 150', 6).after.length === LXX('PSA', '151').verses.length && R('PSA 150', 6).after.filter((x) => x.k === 'only').every((x) => /七十人訳だけにある部分/.test(x.all)));
  check('A エステル記：冒頭の付加は1:1の前、3章の付加は3:13の後', R('EST 1', 1).before.length === LXX('EST', 'prologue').verses.length && R('EST 3', 13).after.length === 7);
  check('A ダニエル3章：付加の歌は3:23の後、3:24は七十人訳3:91', R('DAN 3', 23).after.length > 60 && R('DAN 3', 24).main[0].id === '3:91');
  check('A エレミヤ31:31は七十人訳38:31。33:14–26は空欄', R('JER 31', 31).main[0].id === '38:31' && [14, 20, 26].every((v) => R('JER 33', v).main[0].k === 'none'));
  check('A 出エジプト24:13–18は、12節の行に入っている旨を出す', [13, 18].every((v) => R('EXO 24', v).main[0].k === 'ref' && /12節の行の 24:12/.test(R('EXO 24', v).main[0].all)));

  /* ── B. 案内・出典・底本 ── */
  {
    const T = await (async () => { const { ctx, page } = await open('/prep/gen/1-1-3', { store: READ }); const t = await page.evaluate(() => window.CompareLxx.TEXT);
      const see = await page.evaluate(() => ({ g: document.querySelector('.cmp-lxx-guide').textContent, c: document.querySelector('.cmp-lxx-credit').textContent, tail: (() => { const b = document.querySelector('.cmp-lxx-guide').closest('.cmp-body'), g = b.querySelectorAll('.cmp-lxx-guide'), t = [...b.querySelectorAll('.cmp-lxx-t')].pop(), n = g[0].nextElementSibling; return g.length === 1 && !!(t.compareDocumentPosition(g[0]) & 4) && !!n && n.matches('.cmp-lxx-credit'); })(), tab: document.querySelector('.cmp-bt.on [data-act="bt"]').dataset.k, base: !!document.querySelector('.cmp-lxx-base'), href: document.querySelector('.cmp-lxx-credit a').getAttribute('href') }));
      check('B 創世記：本文の終わりに、案内と出典の短い形・リンクが続けて1つずつ（#954）。プルダウンは七十人訳', see.tail && see.g === t.guide && see.c.startsWith(t.credit) && see.href === '/about-lxx' && see.tab === 'lxx:swete' && !see.base && /Swete版/.test(see.g), JSON.stringify(see));
      await shot(page, 'pc-gen-1-read'); await ctx.close(); return t; })();
    const e = await open('/prep/ecc/1-1-5', { store: READ });
    const plain = (page) => page.evaluate(() => ({ g: document.querySelector('.cmp-lxx-guide').textContent, c: document.querySelector('.cmp-lxx-credit').textContent, extra: document.querySelectorAll('.cmp-lxx-base, .cmp-lxx-sup').length }));
    const same = (x) => x.g === T.guide && x.c.startsWith(T.credit) && !x.c.includes(T.creditSupplied) && !x.extra;
    const ee = await plain(e.page);
    check('B 伝道者の書：案内と出典はほかの書と同じ。底本の例外も補完の印も出ない', same(ee), JSON.stringify(ee));
    await shot(e.page, 'pc-ecc-1-read');
    await toCmp(e.page);
    check('B 伝道者の書：1節ずつの行の札もほかの書と同じ「七十人訳（Swete版）」', (await e.page.$$eval('.cmp-lxx-row .cmp-tr-tag', (x) => x.length > 0 && x.every((y) => y.textContent === '七十人訳（Swete版）'))) && !(await e.page.$('.cmp-lxx-base')));
    await e.ctx.close();
    const d = await open('/prep/dan/12-4-6', { store: READ });
    const dd = await plain(d.page);
    check('B ダニエル12:4–6：印刷版の本文になり、補完の印も補った本文の出典も出ない', same(dd) && (await d.page.$$eval('.cmp-pane[data-idx="0"] .cmp-lxx-v', (x) => x.length)) === 3, JSON.stringify(dd));
    for (const [url, want, name] of [['exo/20-1-2', 'true,false', 'pc-exo-20-read'], ['num/17-1-2', 'true,false', ''], ['num/19-1-2', 'true,false', ''], ['psa/119-27-36', 'false,true,true,true,true,true,true,true,true,false', 'pc-psa-119-read']]) {
      const s = await open('/prep/' + url, { store: READ });
      const got = await s.page.$$eval('.cmp-pane[data-idx="0"] .cmp-lxx-v', (x) => x.map((y) => !!y.querySelector('.cmp-lxx-sup')).join());
      check(`B ${url}：補った節だけに「GLAUxで補完」。出典に補った本文の行が足される`, got === want && (await s.page.$eval('.cmp-lxx-credit', (x) => x.textContent)).includes(T.creditSupplied), got);
      if (name) await shot(s.page, name);
      await s.ctx.close();
    }
    await shot(d.page, 'pc-dan-12-read'); 
    await d.page.goto(base + '/about-lxx');
    const info = await d.page.evaluate(() => ({ t: document.body.innerText, links: [...document.querySelectorAll('a')].map((a) => a.href) }));
    check('B 情報ページ：底本・電子化・注釈（自動解析）・変更・生成データのライセンスとリンク', ['Swete', 'First1KGreek', 'GLAUx', '自動解析', '加えた変更', '生成したデータのライセンス', '出エジプト記20:1、民数記17:1・19:1、詩篇118:28–35', '伝道者の書（全体）とダニエル書12:5–13は、この電子化に本文がないため、Swete版の印刷本から書き取りました'].every((w) => info.t.includes(w)) && !/底本が違います[\s\S]*(伝道者の書|ダニエル書)[\s\S]*本文の電子化/.test(info.t) && info.links.some((l) => /by-sa\/4\.0/.test(l)) && info.links.some((l) => /by-sa\/3\.0/.test(l)));
    await shot(d.page, 'pc-about-lxx');
    await d.ctx.close();
  }

  /* ── C. 遅延読み込みと出し入れ ── */
  {
    const nt = await open('/prep/luk/1-1-2');
    check('C 新約では取得しない', nt.page.lxx.length === 0); await nt.ctx.close();
    const { ctx, page } = await open('/prep/gen/1-1-3', { store: { compare_config_v1: { layout: '2h', panes: ['read', 'insp'], uiv: 901, rv: 666, insp: { tab: 'xref' } } } });
    check('C 旧約を開いただけ（口語訳を読む・右は「比較」以外）では取得しない。既定の「読む」は口語訳のまま', page.lxx.length === 0 && (await bodyNow(page)) === 'tr:JA1955');
    await toCmp(page);
    check('C 1節ずつを開くと、対応表とその章だけを取得する', page.lxx.slice().sort().join() === 'GEN/1.json,versemap.json', page.lxx.join());
    const tags = () => page.$$eval('.cmp-verse[data-v="1"] .cmp-tr-tag', (x) => x.map((y) => y.textContent).join());
    check('C 行の順は口語訳・文語訳・七十人訳（Swete版）', (await tags()) === '口語訳,文語訳,七十人訳（Swete版）', await tags());
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane .cmp-itab[data-itab="cmp"]'); await shot(page, 'pc-gen-1-menu');
    await page.click('input[name="cmp-otmat"][value="lxx:swete"]'); await settle(page);
    check('C 外すと行・案内・出典が消える', !(await page.$('.cmp-lxx-row, .cmp-lxx-guide, .cmp-lxx-credit')));
    page.lxx.length = 0; await page.reload(); await settle(page); await toCmp(page);
    check('C 外した選択は端末に残り、外している間は取得しない', !(await page.$('.cmp-lxx-row')) && page.lxx.length === 0);
    for (const k of ['tr:JA1955', 'tr:BUN']) { if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane .cmp-itab[data-itab="cmp"]'); if (k === 'tr:JA1955') { await page.click('input[name="cmp-otmat"][value="lxx:swete"]'); await settle(page); if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane .cmp-itab[data-itab="cmp"]'); } await page.click(`input[name="cmp-otmat"][value="${k}"]`); await settle(page); }
    check('C 七十人訳だけにもできる（札なし）', (await page.$$(CMP + ' .cmp-ot-tr')).length === 0 && (await page.$$(CMP + ' .cmp-lxx-row')).length === 3 && (await tags()) === '');
    await ctx.close();
  }

  /* ── D. 失敗 ── */
  for (const [label, re] of [['章のデータ', /lxx-swete\/PSA\/151\.json/], ['対応表', /lxx-swete\/versemap\.json/]]) {
    const { ctx, page } = await open('/prep/psa/150', { store: READ, route: (c) => c.route(re, (r) => r.fulfill({ status: 500, body: '' })) });
    const t = await page.textContent('.cmp-pane .cmp-body');
    check(`D ${label}を読めないとき：読む面に失敗の文。材料は選び直せる`, /七十人訳を読み込めませんでした/.test(t) && !(await page.$('.cmp-pane[data-idx="0"] .cmp-lxx-row')) && (await bodyChoices(page)).some((o) => o[0] === 'tr:JA1955'));
    await toCmp(page);
    const s = await page.evaluate(() => ({ ja: [...document.querySelectorAll('.cmp-ot-tr[data-code="JA1955"]')].filter((x) => x.textContent.length > 8).length, lx: [...document.querySelectorAll('.cmp-pane[data-unit="otcmp"] .cmp-lxx-row')].map((x) => x.textContent), none: document.querySelectorAll('[data-lxx="none"]').length, t: document.querySelector('.cmp-pane[data-unit="otcmp"] .cmp-body').textContent }));
    check(`D ${label}を読めないとき：1節ずつでは口語訳などはそのまま出て、七十人訳の行は「読み込めませんでした」（対応なしとは出さない）`, s.ja === 6 && s.lx.length === 6 && s.lx.every((x) => /読み込めませんでした/.test(x)) && s.none === 0 && /ほかの行はそのまま使えます/.test(s.t) && !page.errors.length);
    if (label === '章のデータ') await shot(page, 'pc-psa-150-fail');
    await ctx.close();
  }

  /* ── E. ヘブライ語・口語訳・自分の訳文と並ぶ ── */
  {
    const ja = J('translations/JA1955/DEU/13.json').verses;
    const { ctx, page } = await open('/prep/deu/13-1-5', { owner: true, store: { compare_texts_v2: { 'DEU.13': { 試し訳: { label: '試し訳', verses: { 1: '試しの1節', 2: '試しの2節' }, updated: 1 } } } } });
    await toCmp(page);
    const b = await page.$eval(CMP + ' .cmp-verse[data-v="1"]', (s) => ({ order: [...s.querySelectorAll('.cmp-tr-tag')].map((x) => x.textContent), heb: (s.querySelector('.red-vh') || {}).textContent, ja: s.querySelector('[data-code="JA1955"]').textContent, lx: s.querySelector('.cmp-lxx-t').textContent }));
    check('E 申命記13:1：ヘブライ語（13:2）・口語訳・文語訳・七十人訳が同じブロックに並ぶ', b.order.slice(0, 4).join() === 'ヘブライ語,口語訳,文語訳,七十人訳（Swete版）' && /13:2/.test(b.heb) && b.ja.includes(ja['1']) && b.lx === text(LXX('DEU', 13).verses.find((v) => v.v === '1')), JSON.stringify(b).slice(0, 200));
    await page.click('.cmp-vh[data-v="3"]');
    check('E 節の番号を押すと、七十人訳の行も選んだ節になる（節単位の記録は従来の仕組み）', await page.$eval(CMP + ' .cmp-lxx-row[data-v="3"]', (x) => x.classList.contains('cmp-vsel')));
    await shot(page, 'pc-deu-13-compare'); await ctx.close();
    const p = await open('/prep/psa/51-1-4'); await toCmp(p.page); await shot(p.page, 'pc-psa-51-compare'); await p.ctx.close();
    const q = await open('/prep/est/3-12-15'); await toCmp(q.page); await shot(q.page, 'pc-est-3-compare'); await q.ctx.close();
    const x = await open('/prep/jer/33-12-16'); await toCmp(x.page); await shot(x.page, 'pc-jer-33-compare'); await x.ctx.close();
  }

  /* ── F. スマホ幅 ── */
  {
    const { ctx, page } = await open('/prep/psa/51-1-4', { phone: true });
    await page.click('.cmp-pane .cmp-mat-b'); await page.waitForTimeout(300);
    check('F スマホ：読むもののシートに七十人訳がある', !!(await page.$('input[name="cmp-otread"][value="lxx:swete"]')));
    await shot(page, 'phone-psa-51-sheet');
    await page.click('input[name="cmp-otread"][value="lxx:swete"]'); await settle(page);
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('F スマホ：読む面に案内・題字・本文・出典が出て、横にはみ出さない', (await rows(page))[0].before.length === 2 && !!(await page.$('.cmp-lxx-guide')) && !!(await page.$('.cmp-lxx-credit')) && (await over()) <= 0);
    await shot(page, 'phone-psa-51-read');
    await toCmp(page);
    const pg = await page.$$eval('.cmp-page[data-v]', (s) => s.map((x) => x.querySelectorAll('.cmp-lxx-row').length).join());
    check('F スマホ：1節ずつは各節の頁に七十人訳の行、案内と出典は終わりに1つ（#954）', pg === '1,1,1,1' && (await page.$$('#cmp-pn .cmp-lxx-guide')).length === 1 && !!(await page.$('.cmp-lxx-credit')) && (await over()) <= 0, pg);
    await shot(page, 'phone-psa-51-compare');
    check('F スマホ：エラーなし', !page.errors.length, page.errors.join('|'));
    await ctx.close();
    const e = await open('/prep/ecc/1-1-3', { phone: true, store: READ }); await shot(e.page, 'phone-ecc-1-read'); await e.ctx.close();
  }

  await browser.close(); srv.close();
  const ng = results.filter((r) => !r.ok);
  console.log(`\n${results.length - ng.length}/${results.length} PASS`);
  process.exit(ng.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
