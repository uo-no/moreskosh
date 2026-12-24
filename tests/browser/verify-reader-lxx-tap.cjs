#!/usr/bin/env node
/**
 * verify-reader-lxx-tap.cjs — 読書モードの七十人訳で、タップした語そのものの詳細が開くこと（キュー #818）
 *
 * bible_data/lxx の語には tokenId が無い。app/loaders/data-loaders.js の _withTokenIds が章の読み込み時に補う。
 *  A. データ：全39書・全章で、補った tokenId が重ならず、新約の範囲（0〜137740）にも入らない。新約の語は変えない。元からある値は書き換えない
 *  B. 全39書（1章）「ギリシャ語で読む」：本文の全部の語で、tokenId から引いた語が押した語と一致する。1語は実際に押し、カードの語が一致する
 *  C. 語順で読む・口語訳の節パネル・PC／スマホ：押した語の詳細が開く。「詳しく見る」の先と、戻った後も合う
 *  D. ハイライト：押した語の節・語番号で保存される（0 節にならない）。枝節（1KI 10:22a）でも語が合う
 *  E. 章を続けて読み込んだとき（連続スクロール）と、章を移動したとき
 *  F. 新約（JHN 1）は従来どおり
 *
 * 実行：node tests/browser/verify-reader-lxx-tap.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');

const PUB = path.resolve(__dirname, '..', '..', 'public');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const read = (p) => fs.readFileSync(path.join(PUB, p), 'utf8');

/* ───────── A：データ（ブラウザ不要） ───────── */
const sandbox = {};
vm.createContext(sandbox);
const loaders = read('app/loaders/data-loaders.js');
const fnSrc = /const _LXX_TOKEN_ID_BASE[\s\S]*?\r?\n}\r?\n/.exec(loaders);
vm.runInContext(read('app/state/book-data.js') + '\n' + (fnSrc ? fnSrc[0] : '') + '\nthis.f = typeof _withTokenIds === "function" ? _withTokenIds : null; this.OT = SB_BOOKS.ot.map((b) => b.key);', sandbox);
const BOOKS = fs.readdirSync(path.join(PUB, 'bible_data/lxx')).sort();
function checkData() {
  check('A0 補う関数がある', !!sandbox.f);
  if (!sandbox.f) return;
  const seen = new Set();
  let n = 0, dup = 0, low = 0, notNum = 0;
  for (const b of BOOKS) for (const f of fs.readdirSync(path.join(PUB, 'bible_data/lxx', b))) {
    const toks = sandbox.f(b, f.replace('.json', ''), JSON.parse(read(`bible_data/lxx/${b}/${f}`)));
    for (const t of toks) {
      n++;
      if (seen.has(t.tokenId)) dup++;
      seen.add(t.tokenId);
      if (String(Number(t.tokenId)) !== t.tokenId) notNum++;
      if (Number(t.tokenId) <= 137740) low++;
    }
  }
  check('A1 全39書で tokenId が重ならず、数字の文字列で、新約の範囲に入らない', BOOKS.length === 39 && n > 400000 && !dup && !low && !notNum, `書 ${BOOKS.length}・語 ${n}・重なり ${dup}`);
  check('A2 書の表（SB_BOOKS.ot）に39書がすべてある', BOOKS.every((b) => sandbox.OT.includes(b)));
  const nt = read('bible_data/nt/JHN/1.json');
  check('A3 新約の語は変えない', JSON.stringify(sandbox.f('JHN', '1', JSON.parse(nt))) === JSON.stringify(JSON.parse(nt)));
  check('A4 元からある tokenId は書き換えない・配列以外は素通し', sandbox.f('GEN', '1', [{ tokenId: '7' }])[0].tokenId === '7' && sandbox.f('GEN', '1', null) === null);
}

const READY = '#bible-text-area .verse-block';
async function open(browser, base, url, w) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, locale: 'ja-JP', serviceWorkers: 'block', hasTouch: w < 800 });
  await ctx.route((u) => u.hostname !== '127.0.0.1', (r) => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(base + url, { waitUntil: 'load' });
  await page.waitForSelector(READY, { state: 'attached', timeout: 30000 });
  await page.waitForFunction(() => !document.body.classList.contains('app-first-load'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}
const inspect = (page) => page.evaluate(() => { const d = AppState.inspect.data || {}; return { greek: d.greek, lemma: d.lemma, ref: d.ref, strong: d.strong }; });
const peekText = (page) => page.evaluate(() => { const e = document.querySelector('#word-peek'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; });
const data = (b, c) => JSON.parse(read(`bible_data/lxx/${b}/${c}.json`));
const wordsOf = (b, c, v) => data(b, c).filter((t) => t.ref.startsWith(`${b} ${c}:${v}!`));
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

(async () => {
  checkData();
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* B：1書ぶん。本文の全語を _wlvChipClick と同じ引き方（_flowChips の tokenId 一致）で照合し、1語は実際に押す */
  const caseB = async (b) => {
    const { ctx, page } = await open(browser, base, `/${b}/1/GR`, 1280);
    try {
      const all = await page.evaluate(() => {
        let n = 0, bad = 0;
        document.querySelectorAll('#bible-text-area .verse-block').forEach((blk) => {
          blk.querySelectorAll('.wlv-chip').forEach((el) => {
            n++;
            const id = (/_wlvChipClick\(this,'([^']*)'\)/.exec(el.getAttribute('onclick') || '') || [])[1];
            const c = (blk._flowChips || []).find((x) => x.tokenId === id);
            const w = (blk._flowWords || []).find((x) => x.tokenId === id);
            if (!c || !w || c.greek !== el.textContent.trim() || w.ref !== c.ref || String(c.verse) !== blk.dataset.vnum) bad++;
          });
        });
        return { n, bad };
      });
      const chips = page.locator(READY).nth(1).locator('.wlv-chip');
      const i = Math.min(3, (await chips.count()) - 1);
      const want = (await chips.nth(i).innerText()).trim();
      await chips.nth(i).click({ timeout: 8000 });
      await page.waitForSelector('#word-peek', { timeout: 5000 }).catch(() => {});
      const d = await inspect(page), pk = await peekText(page);
      check(`B ${b} 1章：全語の照合と、押した語のカード`, all.n > 0 && all.bad === 0 && d.greek === want && pk.includes(want) && !page.errors.length, `語 ${all.n}・不一致 ${all.bad}・押した語 ${want}・開いた語 ${d.greek}${page.errors[0] ? '・' + page.errors[0] : ''}`);
    } finally { await ctx.close(); }
  };

  const caseC = async (b, c, v, w) => {
    const words = wordsOf(b, c, v), i = 4, tag = `${b} ${c}:${v} ${w}px`;
    for (const mode of ['GR', 'WO']) {
      const { ctx, page } = await open(browser, base, `/${b}/${c}/${mode}`, w);
      try {
        await page.locator(`${READY}[data-vnum="${v}"]`).first().locator('.wlv-chip').nth(i).click({ timeout: 8000 });
        const d = await inspect(page);
        check(`C ${tag} ${mode} 本文の語 → カード`, d.ref === words[i].ref && (await peekText(page)).includes(words[i].text), `${d.ref} ${d.greek}`);
        await page.locator('#word-peek').getByText('詳しく見る').click({ timeout: 8000 });
        await page.waitForTimeout(700);
        const r = await page.evaluate(() => {
          const e = [...document.querySelectorAll('#mobile-inspector-area, #bottom-depth-panel')].find((x) => x.getClientRects().length && x.innerText.trim().length > 5);
          return { v: AppState.selectedVerse && AppState.selectedVerse.vNum, t: e ? e.innerText : '' };
        });
        check(`C ${tag} ${mode} 「詳しく見る」の先も同じ語・同じ節`, String(r.v) === String(v) && (r.t.includes(words[i].lemma) || r.t.includes(words[i].text)), `節 ${r.v}`);
        await shot(page, `${b}${c}-${w}-${mode}-detail`);
        if (w < 800) {
          await page.locator('button:visible, [role=button]:visible, a:visible').filter({ hasText: /^\s*\S?\s*一覧\s*$/ }).first().click({ timeout: 8000 });
          await page.waitForTimeout(500);
          const list = await page.locator('#mobile-inspector-area .wlv-chip').count();
          check(`C ${tag} ${mode} 戻ると、その節の語の一覧`, list === words.length, `語 ${list}／${words.length}`);
        }
        check(`C ${tag} ${mode} 画面のエラーなし`, !page.errors.length, page.errors[0]);
      } finally { await ctx.close(); }
    }
    const { ctx, page } = await open(browser, base, `/${b}/${c}`, w);
    try {
      await page.locator(`${READY}[data-vnum="${v}"] .jp-text`).first().click({ timeout: 8000 });
      const sel = w < 800 ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip';
      await page.waitForSelector(sel, { timeout: 8000 });
      await page.waitForTimeout(400);
      const got = [];
      for (const k of [1, i]) {
        await page.locator(sel).nth(k).click({ timeout: 8000 });
        await page.waitForTimeout(300);
        got.push((await inspect(page)).ref, await page.evaluate(() => document.getElementById('wlv-dd-greek').firstChild.textContent));
      }
      check(`C ${tag} 口語訳の節を開いた画面：押した語がそれぞれ出る`, JSON.stringify(got) === JSON.stringify([words[1].ref, words[1].text, words[i].ref, words[i].text]), got.join(' '));
      await shot(page, `${b}${c}-${w}-JA-panel`);
    } finally { await ctx.close(); }
  };

  const caseD = async () => {
    {
      const { ctx, page } = await open(browser, base, '/GEN/1/GR', 1280);
      const words = wordsOf('GEN', '1', '2');
      const chip = page.locator(`${READY}[data-vnum="2"] .wlv-chip`).nth(4);
      await chip.click({ timeout: 8000 });
      const ref = await chip.evaluate((el) => _hlRefFromEl(el));
      check('D1 ハイライトの保存先が押した語の節・語番号（0 節にならない）', JSON.stringify(ref) === JSON.stringify({ book: 'GEN', chapter: 1, verse: 2, tokenStart: 5 }), JSON.stringify(ref) + ' ' + words[4].ref);
      const r = await page.evaluate(() => {
        _hlStore().addHighlight({ book: 'GEN', chapter: 1, verse: 2, tokenStart: 5, tokenEnd: 5, color: 'yellow', createdAt: 1 });
        _applyHighlights();
        return [...document.querySelectorAll('.wlv-chip.hl-word-yellow')].map((e) => e.textContent.trim());
      }).catch((e) => [e.message]);
      check('D2 保存したハイライトは、その語だけに付く', r.length === 1 && r[0] === words[4].text, r.join(' '));
      await ctx.close();
    }
    const { ctx, page } = await open(browser, base, '/1KI/10/GR', 1280);
    const chip = page.locator(`${READY}[data-vnum="22a"] .wlv-chip`).nth(2);
    await chip.scrollIntoViewIfNeeded();
    await chip.click({ timeout: 8000 });
    const d = await inspect(page);
    check('D3 枝節（1KI 10:22a、xml:id が 22 節と重なる）でも押した語', d.ref === '1KI 10:22a!3', d.ref);
    await ctx.close();
  };

  const caseE = async () => {
    const { ctx, page } = await open(browser, base, '/GEN/1/GR', 1280);
    await page.evaluate(() => { const a = document.getElementById('main-reading-area'); a.scrollTop = a.scrollHeight; window.scrollTo(0, document.body.scrollHeight); });
    const blk = '#bible-text-area .chapter-block[data-chapter="2"] .verse-block[data-vnum="2"] .wlv-chip';
    const added = await page.waitForSelector(blk, { timeout: 10000 }).then(() => true, () => false);
    if (added) {
      await page.locator(blk).nth(3).click({ timeout: 8000 });
      const d = await inspect(page);
      check('E1 続けて読み込んだ次の章でも押した語', d.ref === 'GEN 2:2!4', d.ref);
    } else check('E1 続けて読み込んだ次の章でも押した語', false, '次の章が読み込まれない');
    await ctx.close();
  };

  const caseF = async () => {
    const { ctx, page } = await open(browser, base, '/JHN/1/GR', 1280);
    const chip = page.locator(`${READY}[data-vnum="2"] .wlv-chip`).nth(4);
    await chip.click({ timeout: 8000 });
    const d = await inspect(page);
    check('F 新約（JHN 1:2）は従来どおり', d.ref === 'JHN 1:2!5' && d.strong === 'G4314' && (await chip.getAttribute('data-token-id')) === JSON.parse(read('bible_data/nt/JHN/1.json')).find((t) => t.ref === 'JHN 1:2!5').tokenId, `${d.ref} ${d.greek}`);
    await ctx.close();
  };

  const jobs = [
    ...[['GEN', '1', '2'], ['PSA', '22', '2'], ['ISA', '53', '5']].flatMap((x) => [1280, 390].map((w) => [`C ${x.join(' ')} ${w}`, () => caseC(...x, w)])),
    ['D', caseD], ['E', caseE], ['F', caseF],
    ...BOOKS.map((b) => [`B ${b}`, () => caseB(b)]),
  ];
  const work = async () => { for (let j; (j = jobs.shift());) await j[1]().catch((e) => check(j[0], false, e.message.split('\n')[0])); };
  await Promise.all(Array.from({ length: 5 }, work));
  await browser.close();
  srv.close();
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
