#!/usr/bin/env node
/**
 * verify-pdf-quota.cjs — /pdf の「1日3ページ」と続き方式（キュー #466）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers を再現した静的配信で動かし、ヘッドレス Chromium で /pdf を操作する。確かめること：
 *   1. 画面の説明文が凍結文案どおり（ページ側・上限到達時）。有料化の選択肢の語がない
 *   2. ページ数の測定（ブラウザ内の印刷レイアウトの再現）が、Chromium の実際の印刷（PDF）のページ数と一致する
 *   3. 1回の印刷は枠の残りページまで（印刷して3以下）。生成（プレビュー）は無制限（#474）。枠を使い切った日は、印刷を押すと上限の文言だけを出す
 *   4. 翌日（保存した日付を過去にする）に同じ入力を作ると続きから作れる。最後まで作ると続きが消え、次は最初から
 *   5. 分割した冊子の本文の塊を並べると、一括生成の本文の塊と同じ（欠け・重なりがない）
 *   6. 分割した冊子の実際の印刷ページ数の合計が、一括生成の印刷ページ数と一致する（区切りが一括生成のページの切れ目のとき）
 *   7. 続きの冊子は表紙を持たず、最後の冊子だけが出典欄を持つ。途中の冊子の柱には出典の要約と「全体の何ページか」が入る
 *
 * 実行：node tests/browser/verify-pdf-quota.cjs [--out <dir>] [--only <ケース名,…>] [--search]
 *   既定は 箇所（ROM 1）・単語（G3056）。--search で検索（G3056：1見出し語の全語義と用例で、1項目が複数ページになる）も確かめる（数分かかる）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serve, printPages } = require('./lib/pdf-static-server.cjs');

const args = process.argv.slice(2);
const OUT = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-quota-'));
fs.mkdirSync(OUT, { recursive: true });
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;

const CASES = [
  /* #482：文ごとの本文ブロック（1段組・節ごとの塊）と項目（2段組）が交互に並ぶ箇所中心形のページ数の測定＝実印刷 */
  { name: 'range-ROM1-1', input: 'moreskosh.com/ROM/1/1', label: '箇所 ROM 1:1（本文ブロック1節）' },
  { name: 'range-MAT11-28', input: 'moreskosh.com/MAT/11/28', label: '箇所 MAT 11:28（本文ブロック1節、対応のない語を含む）' },
  { name: 'range-ROM1', input: 'moreskosh.com/ROM/1', label: '箇所 ROM 1（文ごとの本文ブロックと項目の繰り返し。見出し語ごとに1項目、1項目は段に収まる）' },
  { name: 'word-G3056', input: 'moreskosh.com/ja/word/G3056/', label: '単語 G3056（1項目の全語義と代表例）' },
  /* #468 の複数選択（日本語の単語の候補を複数選んで1冊）が、#466 の制限・続き方式を通ること。続きは同じ語をもう一度選んで作る */
  { name: 'multi-愛する', input: '愛する', multi: ['φιλέω', 'ἀγαπάω', 'ἀγαπητός'], label: '複数選択（愛する → φιλέω・ἀγαπάω・ἀγαπητός の3語を1冊）' },
  { name: 'multi-愛-27', input: '愛', multi: 27, label: '複数選択（愛 → 候補の27語すべてを1冊。3ページを超えて続き方式で分かれる）' },
];
if (args.includes('--search') || (ONLY && ONLY.includes('search-G3056'))) {
  CASES.push({ name: 'search-G3056', input: 'moreskosh.com/ja/search/G3056', label: '検索 G3056（1項目に用例が多く、項目が複数ページにまたがる）' });
}

let fail = 0;
const ok = (cond, label, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) fail++; };

const FROZEN_NOTE = '必要な分だけを取り出して使う形にしています。印刷は1日3ページまでです。';
const FROZEN_LIMIT = '今日の分（3ページ）はここまでです。残りは明日、続きから印刷できます。'; // 文A（#477）

/* HTML 文字列から、本文の塊（pdf-quota.js の LEAF_SEL）の文字列の並びと、表紙・出典欄の有無を取り出す */
async function inspect(page, html, leafSel) {
  return page.evaluate(({ html, leafSel }) => {
    const d = new DOMParser().parseFromString(html, 'text/html');
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    return {
      leaves: [...d.querySelectorAll(leafSel)].map((e) => norm(e.textContent)),
      /* #482：本文ブロック（section.tx）も main の中。#483：明示的なページ組では main が枠ごとに分かれるので、枠の中から表紙・使い方・出典欄を除いた文字 */
      mainText: d.querySelector('body > .pg')
        ? norm([...d.querySelectorAll('body > .pg')].map((f) => { const c = f.cloneNode(true); c.querySelectorAll('header.cv, .howto, footer.cr').forEach((e) => e.remove()); return c.textContent; }).join(' '))
        : norm((d.querySelector('main') || { textContent: '' }).textContent),
      frames: d.querySelectorAll('body > .pg').length,
      header: !!d.querySelector('header.cv'), footer: !!d.querySelector('footer.cr'),
      css: [...d.querySelectorAll('style')].map((s) => s.textContent).join('\n'),
    };
  }, { html, leafSel });
}


/* #484：iOS（WebKit）の印刷でページがどう切られるかのモデル（WebKit の PrintContext::begin・computePageRects、
   FrameView::forceLayoutForPagination による。INFERRED：iOS 実機ではない）。
     レイアウトの幅＝印刷可能幅 W（pt を px として）× 1.25。文書の幅 D＝max(その幅, 文書の実際の幅)。ページの高さ＝floor(D × H / W)。
     強制改ページ（.pg の break-after）で枠ごとに新しいページに入る。枠の上端から中身の下端（要素の箱・文字）までがページの高さ以下なら、1枠＝1枚。
   紙：印刷可能域の W×H（pt）。@page の余白が効く場合と、効かず iOS・プリンタの余白になる場合の両方を見る。
   #485：A4 前提（レターは対象外。'letter' は記録のみ）。'old' は従来（#483 まで）の CSS のままの記録 */
const IOS_PAPERS = [
  ['A4 全面（@page margin 0 が効く）', 595.28, 841.89],
  ['A4・@page 余白 16/14mm が効く（従来の CSS）', 595.28 - 2 * 39.685, 841.89 - 2 * 45.354, 'old'],
  ['A4・余白 18pt', 595.28 - 36, 841.89 - 36],
  ['A4・左右 12pt 上下 36pt', 595.28 - 24, 841.89 - 72],
  ['レター 全面（対象外）', 612, 792, 'letter'],
  ['レター・余白 18pt（対象外）', 612 - 36, 792 - 36, 'letter'],
];
const PX_MM = 25.4 / 96, PT_MM = 25.4 / 72;
async function iosModel(browser, html, base, W) {
  const ctx = await browser.newContext({ viewport: { width: Math.floor(W * 1.25), height: 1000 } });
  const page = await ctx.newPage();
  await page.route(base + '/__ios__', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto(base + '/__ios__', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: 'print' });
  const r = await page.evaluate(() => {
    const frames = [...document.querySelectorAll('body > .pg')];
    const rg = document.createRange();
    return {
      docW: Math.max(document.documentElement.scrollWidth, document.documentElement.getBoundingClientRect().width),
      frames: frames.map((f) => {
        const t = f.getBoundingClientRect();
        let mb = t.height;
        /* 断片の窓（.sp：overflow: hidden）の外に出ている中身は印刷に出ない。窓の下端で切って数える（#586） */
        const clip = (el, b) => { const w = el.closest && el.closest('.sp'); return w && f.contains(w) ? Math.min(b, w.getBoundingClientRect().bottom) : b; };
        for (const e of f.querySelectorAll('*')) for (const x of e.getClientRects()) mb = Math.max(mb, clip(e, x.bottom) - t.top);
        const tw = document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let n;
        while ((n = tw.nextNode())) { rg.selectNodeContents(n); for (const x of rg.getClientRects()) mb = Math.max(mb, clip(n.parentElement, x.bottom) - t.top); }
        /* 枠の中の帯の位置（枠の内側＝絶対位置の基準からの距離） */
        const inner = { top: t.top + f.clientTop, left: t.left + f.clientLeft };
        const bands = [...f.children].map((c) => { const b = c.getBoundingClientRect(); return [Math.round((b.left - inner.left) * 64), Math.round((b.top - inner.top) * 64), Math.round(b.width * 64)]; });
        /* 枠の位置（文書の左端・枠の上端から）：透明の罫の幅＝紙の余白（文書の幅を紙の幅に縮める前の値） */
        return { extent: mb, bands, left: t.left + window.scrollX + f.clientLeft, top: f.clientTop, frameW: f.clientWidth, frameH: f.clientHeight };
      }),
    };
  });
  await ctx.close();
  return r;
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { window.print = () => {}; }); // 印刷ダイアログは開かない（#474：印刷の操作を押した時点の判断だけを見る）
  const page = await ctx.newPage();
  const csp = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text()); });
  const tool = await browser.newContext();
  const insp = await tool.newPage(); // 文字列の解析用（DOM が使えるだけの空ページ）
  await insp.goto('about:blank');
  require(path.join(__dirname, '..', '..', 'public', 'app', 'pdf', 'pdf-quota.js')); // package.json が type: module なので ESM として読まれ、globalThis に載る
  const leafSel = globalThis.PdfQuota.LEAF_SEL;

  const yesterday = () => page.evaluate(() => { // 「翌日」にする：今日の使用量の日付を過去にする
    const u = JSON.parse(localStorage.getItem('pdf_quota_v1') || 'null');
    if (u) { u.date = '2000-01-01'; localStorage.setItem('pdf_quota_v1', JSON.stringify(u)); }
  });
  async function gen(input, c) {
    await page.evaluate(() => { window.__pdfMetrics = null; });
    await page.fill('#pdf-url', input);
    await page.click('#pdf-go');
    if (c && c.multi) { // 候補ボタンを押して選び、「選んだ N 語をプレビュー」で生成に進む（#468）
      await page.waitForFunction(() => !document.getElementById('pdf-choices').hidden || !document.getElementById('pdf-limit').hidden || !document.getElementById('pdf-error').hidden, null, { timeout: 60000 });
      if (await page.evaluate(() => !document.getElementById('pdf-choices').hidden)) {
        if (typeof c.multi === 'number') { for (let i = 0; i < c.multi; i++) await page.locator('#pdf-choices-list button').nth(i).click(); }
        else for (const lemma of c.multi) await page.locator('#pdf-choices-list button', { hasText: lemma }).first().click();
        await page.locator('#pdf-choices-bar button.pdf-btn:not(.sub)').click();
      }
    }
    await page.waitForFunction(() => window.__pdfMetrics || !document.getElementById('pdf-error').hidden, null, { timeout: 280000 });
    await page.waitForFunction(() => !document.getElementById('pdf-go').disabled, null, { timeout: 60000 });
    /* #474：生成（プレビュー）は無制限。制限は印刷の操作で判断される。印刷を押して、その判断（window.__pdfPrint）を取る */
    const preview = await page.evaluate(() => ({ metrics: window.__pdfMetrics, limitAtPreview: !document.getElementById('pdf-limit').hidden, previewHtml: window.__pdfMetrics ? document.getElementById('pdf-preview').srcdoc : null }));
    if (!preview.metrics) return { m: null, limitShown: false, errorShown: true, bulk: window.__pdfBulk() };
    await page.evaluate(() => { window.__pdfPrint = null; });
    await page.click('#pdf-print');
    return page.evaluate((pv) => {
      const pr = window.__pdfPrint;
      return {
        m: Object.assign({}, pv.metrics, { chunk: pr }), preview: pv, limitShown: !document.getElementById('pdf-limit').hidden, errorShown: !document.getElementById('pdf-error').hidden,
        html: pr ? pr.html : null, bulk: window.__pdfBulk(), summary: document.getElementById('pdf-summary').textContent,
      };
    }, preview);
  }

  /* ── 1. 説明文（凍結文案）と、有料化の選択肢が無いこと ── */
  await page.goto(base + '/pdf');
  const text0 = await page.evaluate(() => document.body.innerText);
  ok(text0.includes(FROZEN_NOTE), '1. ページ側の説明文が凍結文案どおり');
  const text0m = await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('#pdf-buy, #pdf-buy-hint, #pdf-pricing-link, #pdf-balance, #pdf-credit-msg, #pdf-plan').forEach((e) => e.remove()); return c.textContent; });
  ok(!/有料|購入|プラン|課金|アップグレード|サブスク|登録|ライブラリ/.test(text0m.replace(/Passage Dictionary File/g, '')), '1. 有料化・登録・ライブラリの語がない（#635 の購入欄・案内を除くページ）');
  const limitText = await page.evaluate(() => ({ hidden: document.getElementById('pdf-limit').hidden, label: document.getElementById('pdf-quota-label').textContent.trim() }));
  ok(limitText.hidden && limitText.label === '今日の印刷分 あと3ページ', '1. 開いた時点では打ち切りの文は出ず、バーのラベルは残量3ページ（#477）');

  for (const c of CASES) {
    if (ONLY && !ONLY.includes(c.name)) continue;
    console.log(`\n── ${c.name}：${c.label}`);
    await page.goto(base + '/pdf');
    await page.evaluate(() => { localStorage.clear(); });

    /* 一括生成の印刷ページ数（実測）と、ブラウザ内の測定の一致。最初の生成（今日の1回目）の一括 HTML を取る */
    const chunks = [];
    let day = 0, bulkHtml = null, bulkPagesEmu = null;
    for (let guard = 0; guard < 60; guard++) {
      const g = await gen(c.input, c);
      if (g.errorShown) { ok(false, `${c.name}：生成でエラー`, await page.evaluate(() => document.getElementById('pdf-error-why').textContent)); break; }
      if (!g.m.chunk) { // 今日の枠は使い切り：翌日にして続ける
        if (!chunks.length) { ok(false, `${c.name}：最初の生成で上限が出た`); break; }
        await yesterday(); day++;
        continue;
      }
      ok(g.preview.previewHtml === g.bulk && !g.preview.limitAtPreview, '#474：プレビューは一括生成の全体（制限なし）');
      if (!bulkHtml) { bulkHtml = g.bulk; bulkPagesEmu = g.m.bulkPages; }
      chunks.push({ day, m: g.m, html: g.html, summary: g.summary, limitShown: g.limitShown });
      if (g.m.chunk.final) break;
      if (g.limitShown) { await yesterday(); day++; }
    }
    if (!chunks.length) continue;

    const bulkPdf = await printPages(browser, bulkHtml, base, path.join(OUT, `${c.name}-bulk.pdf`));
    ok(bulkPdf.pages === bulkPagesEmu, `2. 測定したページ数＝実際の印刷ページ数（一括生成）`, `測定 ${bulkPagesEmu} / 印刷 ${bulkPdf.pages}`);

    /* 3・4. 1回の生成は残りの枠まで。続きは別の日に */
    const realPages = [];
    for (let i = 0; i < chunks.length; i++) {
      const k = chunks[i];
      const pdf = await printPages(browser, k.html, base, path.join(OUT, `${c.name}-part${i + 1}.pdf`));
      realPages.push(pdf.pages);
      k.real = pdf.pages;
    }
    console.log(`     一括 ${bulkPdf.pages} ページ → 分割 ${chunks.length} 回：` + chunks.map((k, i) => `[日${k.day + 1}：全体 ${k.m.chunk.from}〜${k.m.chunk.to}、印刷 ${realPages[i]}ページ${k.m.chunk.clean ? '' : '・区切りがページをまたぐ'}]`).join(' '));
    const perDay = {};
    for (const k of chunks) perDay[k.day] = (perDay[k.day] || 0) + k.real;
    /* 仕様（pdf-quota.js の tail）：1日3ページ。例外は最後の冊子だけで、本文は枠内に収まり出典欄だけが次のページに回るとき、
       印（overrun）つきで最大1ページ（＝4ページ）まで。印のない超過・最後以外の超過・2ページ以上の超過は許さない（#586） */
    const overDay = (d) => chunks.filter((k) => k.day === Number(d));
    const dayLimit = (d) => (overDay(d).every((k, i, a) => !k.m.chunk.overrun || (k.m.chunk.final && i === a.length - 1 && k.m.chunk.pages === 3 + 1)) && overDay(d).some((k) => k.m.chunk.overrun) ? 4 : 3);
    ok(Object.entries(perDay).every(([d, n]) => n <= dayLimit(d)), '3. 1日に作った冊子の印刷ページ数が3以下（最後の冊子の出典欄だけ、印つきで最大4ページ）', JSON.stringify(perDay));
    if (bulkPdf.pages > 3) {
      ok(chunks.length > 1, '3. 3ページを超える冊子は複数回に分かれる');
      ok(chunks[0].m.chunk.pages === Math.min(3, chunks[0].m.chunk.to) || chunks[0].real >= 1, '3. 最初の冊子は枠の残りまで作る', `${chunks[0].real}ページ`);
    }
    const days = Object.keys(perDay).length;
    ok(chunks.every((k, i) => i === 0 || k.m.chunk.resumed), '4. 2回目以降は続きから（前回の終わりの次の塊から）始まる');
    ok(chunks[chunks.length - 1].m.chunk.final, '4. 最後まで作れる');
    console.log(`     ${days} 日で完了`);

    /* 4. 最後まで作ったあとの同じ入力は、最初から */
    await yesterday();
    const again = await gen(c.input, c);
    ok(again.m && again.m.chunk && again.m.chunk.from === 1 && !again.m.chunk.resumed, '4. 最後まで作ったあとは、同じ入力が最初から作り直しになる（続きが消えている）');

    /* 5. 塊の並びの一致 */
    const bulkI = await inspect(insp, bulkHtml, leafSel);
    const parts = [];
    for (const k of chunks) parts.push(await inspect(insp, k.html, leafSel));
    const joined = parts.flatMap((p) => p.leaves);
    ok(joined.length === bulkI.leaves.length && joined.every((t, i) => t === bulkI.leaves[i]), '5. 分割した冊子の本文の塊を並べると一括生成と同じ（欠け・重なりなし）', `${joined.length}/${bulkI.leaves.length}`);
    const leafTextSum = bulkI.leaves.join(' ').replace(/\s/g, '').length;
    ok(leafTextSum === bulkI.mainText.replace(/\s/g, '').length, '5. 塊の文字が本文の文字をすべて覆っている（塊の取りこぼしがない）', `${leafTextSum}/${bulkI.mainText.replace(/\s/g, '').length}`);

    if (c.multi) {
      const nums = await insp.evaluate((html) => {
        const d = new DOMParser().parseFromString(html, 'text/html');
        return [...d.querySelectorAll('.hw .meta')].map((m) => Number((/G(\d+)/.exec(m.textContent) || [])[1]));
      }, bulkHtml);
      ok(nums.length === (typeof c.multi === 'number' ? c.multi : c.multi.length) && nums.every((n, i) => i === 0 || n > nums[i - 1]), '#468：選んだ語が Strong 番号順に並んだ1冊（一括生成）', nums.map((n) => 'G' + n).join(' → '));
      ok(chunks[0].m.kind === 'word', '#468：複数選択の冊子は単語中心形で作られる');
    }

    /* 6. 実際の印刷ページ数の合計 */
    const sum = realPages.reduce((a, b) => a + b, 0);
    const allClean = chunks.every((k) => k.m.chunk.clean !== false);
    ok(sum === bulkPdf.pages, `6. 分割した冊子の印刷ページ数の合計＝一括生成の印刷ページ数`, `${realPages.join('+')} = ${sum} / 一括 ${bulkPdf.pages}${allClean ? '' : '（区切りがページをまたぐ箇所あり）'}`);

    /* 7. 表紙・出典欄・柱 */
    ok(parts[0].header && parts.slice(1).every((p) => !p.header), '7. 表紙は最初の冊子だけ');
    ok(parts.slice(0, -1).every((p) => !p.footer) && parts[parts.length - 1].footer, '7. 出典欄は最後の冊子だけ');
    if (parts.length > 1) {
      ok(parts.slice(0, -1).every((p) => /GLAUx/.test(p.css) && /全体 [\d〜]+ \/ \d+ページ/.test(p.css)), '7. 途中の冊子の柱に出典の要約と「全体の何ページか」がある');
    }
  }

  /* ── 3. 枠を使い切った日：データを取得せず、上限の文言だけ ── */
  console.log('\n── 上限到達');
  await page.goto(base + '/pdf');
  await page.evaluate(() => { localStorage.clear(); });
  const g1 = await gen('moreskosh.com/ROM/1');
  ok(g1.m && g1.m.chunk && g1.m.chunk.pages <= 3 && g1.m.chunk.pages >= 1, '上限：最初の印刷は枠の範囲内', `全体 ${g1.m.chunk.from}〜${g1.m.chunk.to}`);
  ok(g1.limitShown && (await page.evaluate(() => document.getElementById('pdf-limit').textContent.trim())) === FROZEN_LIMIT, '上限：枠を使い切ったとき、凍結文案が表示される');
  const used = await page.evaluate(() => JSON.parse(localStorage.getItem('pdf_quota_v1')).used);
  ok(used >= 3, '上限：今日の使用量が3ページ以上になっている', `${used}`);
  let fetched = 0;
  page.on('request', (r) => { if (/bible_data|igsd|booklet/.test(r.url())) fetched++; });
  const g2 = await gen('moreskosh.com/ROM/2');
  ok(g2.m && !g2.m.chunk && g2.limitShown && g2.preview.previewHtml === g2.bulk, '上限：枠が尽きた日も、別の入力のプレビューは制限なしで出る。印刷を押すと印刷せず上限の文言だけを出す', `取得 ${fetched}`);
  ok((await page.evaluate(() => document.getElementById('pdf-limit').textContent.trim())) === '今日の印刷分（3ページ）は終わりました。この冊子の印刷は明日できます。', '上限：この冊子が未印刷で残量0のときは文B（#477）');
  ok(await page.evaluate(() => document.getElementById('pdf-quota-label').textContent.trim()) === '今日の印刷分は終わりました' && (await page.evaluate(() => document.querySelectorAll('#pdf-meter i.on').length)) === 3, '上限：バーは3マス埋まり、ラベルは残量0の文（#477）');
  const pv = await page.evaluate(() => !document.getElementById('pdf-result').hidden);
  ok(pv, '上限：プレビューは出ている（制限は印刷時のみ）');
  /* #635：有料化の欄（購入・残高・購入の案内）は意図して足した。それ以外の面（印刷・打ち切りの文・説明）には有料化の語を出さない */
  const textL = await page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('#pdf-buy, #pdf-buy-hint, #pdf-pricing-link, #pdf-balance, #pdf-credit-msg, #pdf-plan').forEach((e) => e.remove()); return c.textContent; });
  ok(!/有料|購入|プラン|課金|アップグレード|サブスク|登録|ライブラリ/.test(textL.replace(/Passage Dictionary File/g, '')), '上限：有料化の選択肢が出ていない');
  ok(csp.length === 0, 'CSP のエラーなし', csp[0] || '');

  /* ── 8. 試用モード（#480）：?trial=family2026 で上限なし。一括印刷・上限を消費しない・続き位置を触らない ── */
  if (!ONLY || ONLY.includes('trial')) {
    console.log('\n── 試用モード');
    const t2 = await browser.newContext();
    await t2.addInitScript(() => { window.print = () => {}; });
    const tp = await t2.newPage();
    const run = async (url, input) => {
      await tp.goto(base + url);
      if (input) {
        await tp.fill('#pdf-url', input);
        await tp.click('#pdf-go');
        await tp.waitForFunction(() => window.__pdfMetrics || !document.getElementById('pdf-error').hidden, null, { timeout: 280000 });
        await tp.waitForFunction(() => !document.getElementById('pdf-go').disabled, null, { timeout: 60000 });
        await tp.evaluate(() => { window.__pdfPrint = null; });
        await tp.click('#pdf-print');
      }
      return tp.evaluate(() => ({
        label: document.getElementById('pdf-quota-label').textContent.trim(), meterHidden: document.getElementById('pdf-meter').offsetParent === null,
        limitShown: !document.getElementById('pdf-limit').hidden, pr: window.__pdfPrint && { trial: window.__pdfPrint.trial, whole: window.__pdfPrint.whole, from: window.__pdfPrint.from, to: window.__pdfPrint.to, pages: window.__pdfPrint.pages },
        bulkPages: window.__pdfMetrics && window.__pdfMetrics.bulkPages, htmlSame: !!window.__pdfPrint && window.__pdfPrint.html === window.__pdfBulk(),
        used: localStorage.getItem('pdf_quota_v1'), prog: localStorage.getItem('pdf_progress_v1'), trial: localStorage.getItem('pdf_trial_v1'),
      }));
    };
    const TL = '試用中（上限なし）';
    let r = await run('/pdf?trial=family2026', 'moreskosh.com/ROM/1');
    ok(r.trial === '"1"' || r.trial === '1', '8. 試用リンクで pdf_trial_v1 が保存される', JSON.stringify(r.trial));
    ok(r.label === TL && r.meterHidden, '8. バーは出さず、ラベルは「試用中（上限なし）」だけ');
    ok(r.pr && r.pr.trial && r.pr.whole && r.pr.from === 1 && r.pr.to === r.bulkPages && r.bulkPages > 3 && r.htmlSame, '8. ローマ1章を分割せず全体で印刷する', `${r.bulkPages}ページ`);
    ok(!r.limitShown, '8. 上限の文言が出ない');
    ok(r.used === null && r.prog === null, '8. pdf_quota_v1・pdf_progress_v1 は増えない・作られない', `${r.used} / ${r.prog}`);
    /* 使い切り（used=3）・続き位置ありの保存状態でも、パラメータなしで開き直しても試用のまま */
    await tp.evaluate(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); localStorage.setItem('pdf_quota_v1', JSON.stringify({ date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, used: 3 })); localStorage.setItem('pdf_progress_v1', JSON.stringify({ keep: { leaf: 5, page: 2, sig: 'x', ts: 1 } })); });
    const before = await tp.evaluate(() => [localStorage.getItem('pdf_quota_v1'), localStorage.getItem('pdf_progress_v1')]);
    r = await run('/pdf', 'moreskosh.com/ROM/1');
    ok(r.label === TL && r.meterHidden, '8. パラメータなしで開き直しても試用のまま');
    ok(r.pr && r.pr.whole && r.pr.to === r.bulkPages && !r.limitShown, '8. 使い切り（used=3）でも全体を印刷でき、上限文言が出ない');
    ok(r.used === before[0] && r.prog === before[1], '8. 使い切りの記録・続き位置は読まれも書かれも消されもしない');
    /* 通常（トークンなし・違う値）は従来どおり */
    const t3 = await browser.newContext();
    const np = await t3.newPage();
    for (const u of ['/pdf', '/pdf?trial=wrong']) {
      await np.goto(base + u);
      const x = await np.evaluate(() => ({ label: document.getElementById('pdf-quota-label').textContent.trim(), meter: document.getElementById('pdf-meter').offsetParent !== null, trial: localStorage.getItem('pdf_trial_v1') }));
      ok(x.label === '今日の印刷分 あと3ページ' && x.meter && x.trial === null, `8. ${u} は従来どおり（試用にならない・保存もしない）`);
    }
    await t3.close(); await t2.close();
  }

  /* ── 9. iOS の段組（#481）：-webkit- 接頭辞の併記で Chromium の組版が変わらないこと、iOS では別ウィンドウ印刷の経路を使うこと ── */
  if (!ONLY || ONLY.includes('ios')) {
    console.log('\n── iOS の段組・印刷経路');
    const gctx = await browser.newContext();
    await gctx.addInitScript(() => { window.print = () => {}; });
    const gp = await gctx.newPage();
    await gp.goto(base + '/pdf');
    for (const [input, pages] of [['moreskosh.com/ROM/1/1', 2], ['moreskosh.com/ROM/1', 40]]) { // #482 後の実測（#584：39→40。現在の実測）
      await gp.fill('#pdf-url', input);
      await gp.click('#pdf-go');
      await gp.waitForFunction(() => window.__pdfMetrics || !document.getElementById('pdf-error').hidden, null, { timeout: 280000 });
      await gp.waitForFunction(() => !document.getElementById('pdf-go').disabled, null, { timeout: 60000 });
      const bulk = await gp.evaluate(() => window.__pdfBulk());
      const pdf = await printPages(browser, bulk, base, path.join(OUT, `ios-${pages}.pdf`));
      ok(pdf.pages === pages, `9. Chromium：${input} は ${pages} ページ`, `${pdf.pages}`);
      /* #484・#485：iOS の印刷用ドキュメント（forIOSPrint、A4 前提）。WebKit のページの切り方のモデルで、A4 のどの印刷可能域でも1枠＝1枚。枠の中の帯の位置は変わらない */
      const iosHtml = await gp.evaluate((h) => window.PdfPageSplit.forIOSPrint(h), bulk);
      ok(iosHtml !== bulk && /@page \{ size: A4; margin: 0; \}/.test(iosHtml) && /width: 210mm !important/.test(iosHtml) && /border-width: 16mm 0 0 14mm/.test(iosHtml) && (iosHtml.match(/<div class="pg"/g) || []).length === pages, `10. iOS 向け：${input} の印刷用ドキュメントに @page margin 0・文書の幅 210mm・枠の上 16mm／左 14mm・枠 ${pages}`);
      ok(await gp.evaluate((h) => window.PdfPageSplit.forIOSPrint(h) === h, '<!doctype html><html><head></head><body><main></main></body></html>'), '10. iOS 向け：段組の HTML（フォールバック）には何も足さない');
      /* #485：別ウィンドウ印刷の文書（印刷後にタブを閉じる案内付き）。モデル・Chromium の印刷はこの文書で見る（案内は印刷に出ない） */
      const winHtml = await gp.evaluate((h) => window.PdfPageSplit.withCloseNote(window.PdfPageSplit.forIOSPrint(h)), bulk);
      for (const [plabel, W, H, which] of IOS_PAPERS) {
        if (which === 'old' || which === 'letter') {
          /* 記録のみ：従来の CSS（@page の余白 16/14mm が効く場合）＝実機の症状の再現／レター（#485 で対象外） */
          const m = await iosModel(browser, which === 'old' ? bulk : winHtml, base, W);
          const pageH = Math.floor(m.docW * H / W);
          const over = m.frames.filter((f) => f.extent > pageH).length;
          console.log(`INFO  10. ${which === 'old' ? '従来の HTML' : 'iOS 向け（A4 前提）'}・${plabel}：ページの高さ ${pageH}px、枠の中身の下端の最大 ${Math.max(...m.frames.map((f) => f.extent)).toFixed(2)}px、こぼれる枠 ${over}/${m.frames.length}（モデルの印刷ページ数 ${pages + over}）`);
          continue;
        }
        const m = await iosModel(browser, winHtml, base, W);
        const pageH = Math.floor(m.docW * H / W);
        const worst = Math.max(...m.frames.map((f) => f.extent));
        const spill = Math.max(...m.frames.map((f) => f.extent - f.top - f.frameH));
        ok(m.frames.length === pages && worst <= pageH, `10. iOS モデル・${plabel}：${input} の枠 ${pages} が、枠の下のはみ出しも含めてそれぞれ1枚に収まる`, `文書の幅 ${m.docW.toFixed(1)}px・ページの高さ ${pageH}px・中身の下端の最大 ${worst.toFixed(2)}px（枠の下のはみ出し ${spill.toFixed(2)}px）・余裕 ${(pageH - worst).toFixed(2)}px`);
        if (W === 595.28) {
          /* A4 全面：文書の幅＝紙の幅で縮尺 100%。刷り上がりの余白＝上 16mm・左右 14mm（設計どおり） */
          const scale = (W * PT_MM) / (m.docW * PX_MM);
          const f0 = m.frames[0];
          const mm = { scale, top: f0.top * PX_MM * scale, left: f0.left * PX_MM * scale, right: (m.docW - f0.left - f0.frameW) * PX_MM * scale, w: f0.frameW * PX_MM * scale, h: f0.frameH * PX_MM * scale };
          /* 罫（border）の幅は描画で整数 px に丸められる（16mm＝60.47px→60px、14mm＝52.91px→52px）。右の余白はその残り（210mm−左−枠の幅）なので丸めの分だけ広がる。0.3mm 以内を設計どおりとみなす */
          const near = (a, b) => Math.abs(a - b) <= 0.3;
          ok(Math.abs(scale - 1) < 1e-3 && near(mm.top, 16) && near(mm.left, 14) && near(mm.right, 14) && near(mm.w, 182) && near(mm.h, 265), `10. iOS モデル・A4 全面：${input} の縮尺 100%・刷り上がりの余白 上 16mm／左右 14mm・枠 182×265mm`, Object.entries(mm).map(([k, v]) => `${k} ${v.toFixed(3)}`).join('・'));
          const base0 = await iosModel(browser, bulk, base, W);
          ok(JSON.stringify(base0.frames.map((f) => f.bands)) === JSON.stringify(m.frames.map((f) => f.bands)), `10. iOS 向け：${input} の枠の中の帯の位置・幅は従来と同じ（1/64px 単位）`);
        }
      }
      if (pages === 2) {
        /* #485：タブを閉じる案内。画面表示では見え（一文と閉じるボタン）、印刷では出ない。ボタンと afterprint で window.close() を呼ぶ */
        const cctx = await browser.newContext({ viewport: { width: 744, height: 1000 } });
        const cp = await cctx.newPage();
        await cp.route(base + '/__ioswin__', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: winHtml }));
        await cp.goto(base + '/__ioswin__', { waitUntil: 'load' });
        const note = await cp.evaluate(() => {
          window.__closed = 0; window.close = () => { window.__closed++; };
          const n = document.querySelector('body > .pdf-close');
          const btn = n && n.querySelector('button');
          const r = { first: document.body.firstElementChild === n, text: n ? n.textContent : '', screen: n ? getComputedStyle(n).display : '', visible: n ? n.getBoundingClientRect().height > 0 : false, lastIsPg: document.body.lastElementChild.matches('.pg') };
          if (btn) btn.click();
          r.afterClick = window.__closed;
          window.dispatchEvent(new Event('afterprint'));
          r.afterPrint = window.__closed;
          return r;
        });
        await cp.emulateMedia({ media: 'print' });
        const printDisp = await cp.evaluate(() => getComputedStyle(document.querySelector('body > .pdf-close')).display);
        ok(note.first && note.lastIsPg && /印刷が終わったら、このタブを閉じてください/.test(note.text) && /閉じる/.test(note.text) && note.screen !== 'none' && note.visible && printDisp === 'none', '10. iOS 別ウィンドウ：画面表示にだけ「印刷が終わったら、このタブを閉じてください」と閉じるボタン（印刷では非表示・body の先頭・最後の子は枠のまま）', JSON.stringify(Object.assign({ printDisp }, note, { text: undefined })));
        ok(note.afterClick === 1 && note.afterPrint === 2, '10. iOS 別ウィンドウ：閉じるボタンと afterprint で window.close() を呼ぶ', `ボタン後 ${note.afterClick}・afterprint 後 ${note.afterPrint}`);
        await cctx.close();
        ok(await gp.evaluate(() => { const h = '<!doctype html><html><head></head><body><main></main></body></html>'; const o = window.PdfPageSplit.withCloseNote(h); return o !== h && /<body><div class="pdf-close"/.test(o); }), '10. iOS 別ウィンドウ：段組の HTML（フォールバック）にも閉じる案内を付ける');
      }
      const iosPdf = await printPages(browser, winHtml, base, path.join(OUT, `ios-doc-${pages}.pdf`));
      ok(iosPdf.pages === pages, `10. iOS 向けの印刷用ドキュメント（閉じる案内付き）を Chromium で印刷しても ${pages} ページ（参考：別エンジンでも枠＝紙）`, `${iosPdf.pages}`);
      if (pages === 2) {
        /* #483：印刷・プレビューは明示的なページ組。CSS の段組を使わず、1ページ目に左右2段の帯（.bd.col）がある */
        const sh = await gp.evaluate(() => {
          const d = document.getElementById('pdf-preview').contentDocument;
          const f = d.querySelector('body > .pg');
          const cols = f ? [...f.querySelectorAll(':scope > .bd.col')].map((b) => Math.round(b.getBoundingClientRect().left - f.getBoundingClientRect().left)) : [];
          return { frames: d.querySelectorAll('body > .pg').length, multicol: [...d.querySelectorAll('body *')].filter((e) => parseInt(getComputedStyle(e).columnCount, 10) > 1).length, cols, paged: window.__pdfMetrics.paged };
        });
        ok(sh.paged && sh.frames === 2 && sh.multicol === 0 && sh.cols.length >= 2 && new Set(sh.cols).size === 2 && Math.max(...sh.cols) > 300, '9. ローマ1:1 は明示的なページ組（枠2・段組の要素なし・1ページ目に左右2段の帯）', JSON.stringify(sh));
        const css = bulk.match(/\.ents \{[^}]*\}/)[0];
        ok(/-webkit-column-count: 2/.test(css) && /-webkit-column-gap: 7mm/.test(css) && /-webkit-column-rule/.test(css), '9. 冊子 CSS に -webkit- 接頭辞の段組が併記されている');
      }
    }
    await gctx.close();
    /* 経路：iPhone UA と iPad（Macintosh＋タッチ）は window.open の別ウィンドウ、それ以外（Chrome・Mac）は iframe の印刷 */
    const uas = [
      ['iPhone', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0', hasTouch: true }, true],
      ['iPad（Macintosh＋タッチ）', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', hasTouch: true, touch: 5 }, true],
      ['Mac（タッチなし）', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15' }, false],
      ['Chromium', {}, false],
    ];
    for (const [label, opt, expectWin] of uas) {
      const c = await browser.newContext(Object.assign({}, opt, { touch: undefined }));
      if (opt.touch) await c.addInitScript((n) => { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => n }); }, opt.touch); // 実機の iPad は 5
      await c.addInitScript(() => { window.__opened = 0; window.__ifPrint = 0; window.open = () => { window.__opened++; return null; }; window.print = () => { window.__ifPrint++; }; });
      const pg = await c.newPage();
      await pg.goto(base + '/pdf');
      await pg.fill('#pdf-url', 'moreskosh.com/ROM/1/1');
      await pg.click('#pdf-go');
      await pg.waitForFunction(() => window.__pdfMetrics, null, { timeout: 280000 });
      await pg.waitForFunction(() => !document.getElementById('pdf-go').disabled, null, { timeout: 60000 });
      await pg.evaluate(() => { document.getElementById('pdf-preview').contentWindow.print = () => { window.__ifPrint++; }; });
      await pg.click('#pdf-print');
      const n = await pg.evaluate(() => ({ opened: window.__opened, ifPrint: window.__ifPrint }));
      ok(expectWin ? n.opened === 1 : n.opened === 0 && n.ifPrint === 1, `9. ${label}：${expectWin ? '別ウィンドウ印刷（window.open）' : '従来の iframe 印刷'}`, JSON.stringify(n));
      await c.close();
    }
    /* #485：実際に開いた別ウィンドウの文書。iPhone は iOS 向け（A4・閉じる案内付き）、Firefox は従来の HTML のまま（案内なし） */
    const wins = [
      ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0', true],
      ['Firefox', 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0', false],
    ];
    for (const [label, userAgent, expectNote] of wins) {
      const c = await browser.newContext({ userAgent });
      await c.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
      const pg = await c.newPage();
      await pg.goto(base + '/pdf');
      await pg.fill('#pdf-url', 'moreskosh.com/ROM/1/1');
      await pg.click('#pdf-go');
      await pg.waitForFunction(() => window.__pdfMetrics, null, { timeout: 280000 });
      await pg.waitForFunction(() => !document.getElementById('pdf-go').disabled, null, { timeout: 60000 });
      await pg.evaluate(() => {
        window.__win = null;
        const open0 = window.open.bind(window);
        window.open = (...a) => { const w = open0(...a); if (w) w.print = () => {}; window.__win = w; return w; };
      });
      await pg.click('#pdf-print');
      await pg.waitForFunction(() => window.__win && window.__win.document.querySelector('body > .pg'), null, { timeout: 30000 });
      const r = await pg.evaluate(() => {
        const d = window.__win.document;
        return { note: !!d.querySelector('body > .pdf-close'), a4: [...d.querySelectorAll('style')].some((st) => /width: 210mm !important/.test(st.textContent)), frames: d.querySelectorAll('body > .pg').length };
      });
      ok(r.frames === 2 && r.note === expectNote && r.a4 === expectNote, `9. ${label}：別ウィンドウの文書は${expectNote ? ' iOS 向け（A4・閉じる案内付き）' : '従来の HTML のまま（閉じる案内なし）'}`, JSON.stringify(r));
      await c.close();
    }
  }

  await browser.close();
  srv.close();
  console.log(fail ? `\nVERIFY: FAIL (${fail})` : '\nVERIFY: PASS');
  console.log('PDF・HTML の出力先：' + OUT);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
