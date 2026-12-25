#!/usr/bin/env node
/**
 * verify-reading-keys.cjs — 読書モードの本文のキーボード操作・大見出し・下部バー・名前（キュー #833）
 *
 *   K  語と節：Tab で入り、←→・Home・End で語、↑↓ で節。Enter／Space で開く。Esc で閉じて元へ戻る。ヨハネ3章の全部の語と節に届く
 *   H  大見出し（h1）が読書モード・検索・ワークスペースに1つずつあり、画面には見えない
 *   B  下部バー：幅 320〜390px で箇所の名前が切れず、読み方の名前が先に縮む
 *   N  言語ボタンの名前に今の言語が入る。色の名前が各言語で出る。節番号の押せる幅が 24px 以上
 *
 * 実行：node tests/browser/verify-reading-keys.cjs（SHOTS=<dir> でスクリーンショットを保存）
 * 読み上げソフトでの読まれ方は、この検査では確かめられない。
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { serve, openPage, settle } = require('./lib/screen-env.cjs');

let fail = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SHOTS = process.env.SHOTS || '';
const shot = (page, n) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, n + '.png') }) : null);

/* いまフォーカスのある所。語は「語:文字」、節は「節:番号」 */
const cur = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const k = a.getAttribute('data-reading-key');
  const u = a.closest('.verse-block');
  return { kind: k, v: u && u.dataset.vnum, t: k === 'word' ? a.textContent : '', id: a.id, cls: a.className, inPeek: !!a.closest('#word-peek'), inPanel: !!a.closest('#bottom-depth-panel, #mobile-verse-view') };
});
const press = async (page, ...keys) => { for (const k of keys) await page.keyboard.press(k); };
const open = async (page, base, url) => { await page.goto(base + url); await page.waitForSelector('#bible-text-area [data-reading-key]', { timeout: 60000 }); await settle(page, 200); };
const enter = async (page) => { await page.keyboard.press('Enter'); await page.waitForTimeout(350); };
const panelOpen = (page) => page.evaluate(() => document.getElementById('bottom-depth-panel').classList.contains('open') || document.getElementById('mobile-verse-view').classList.contains('open'));
async function tabIn(page) {
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); if ((await cur(page)).kind) return true; }
  return false;
}
/* キーを押し続けて、届いた要素の数を数える（止まったら終わり） */
const walk = (page, key, sel) => page.evaluate(({ key, sel }) => {
  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const a = document.activeElement;
    if (a.closest('.chapter-block') && a.closest('.chapter-block').dataset.chapter !== '3') break;
    if (seen.has(a)) break;
    seen.add(a);
    a.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
  const scope = document.querySelector('.chapter-block[data-chapter="3"]') || document.getElementById('bible-text-area');
  const all = [...scope.querySelectorAll(sel)];
  return { reached: all.filter((x) => seen.has(x)).length, all: all.length };
}, { key, sel });

async function keys(browser, base, vp) {
  const { ctx, page } = await openPage(browser, base, vp);
  const n = (s) => `K ${vp} ${s}`;
  try {
    await open(page, base, '/JHN/3');
    check(n('止まり場は1つ'), await page.locator('#main-reading-area [data-reading-key][tabindex="0"]').count() === 1);
    check(n('Tab だけで本文の最初の語に届く'), await tabIn(page) && (await cur(page)).kind === 'word' && (await cur(page)).v === '1', JSON.stringify(await cur(page)));
    const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + ' ' + s.outlineWidth; });
    check(n('フォーカスの輪郭が見える'), ring === 'solid 2px', ring);
    const w0 = await cur(page);
    await press(page, 'ArrowRight'); const w1 = await cur(page);
    await press(page, 'ArrowLeft'); const w2 = await cur(page);
    check(n('←→ で前後の語へ'), w1.kind === 'word' && w1.t !== w0.t && w2.t === w0.t, [w0.t, w1.t, w2.t].join(' > '));
    await press(page, 'End', 'ArrowRight'); const w3 = await cur(page);
    await press(page, 'ArrowLeft'); const w4 = await cur(page);
    check(n('End の次の → は次の節の最初の語、← で戻る'), w3.v === '2' && w4.v === '1', `${w3.v}→${w4.v}`);
    await press(page, 'ArrowUp'); const v1 = await cur(page);
    await press(page, 'ArrowDown'); const v2 = await cur(page);
    await press(page, 'ArrowUp'); const v3 = await cur(page);
    check(n('↑↓ で節へ（語からの ↑ は今の節）'), [v1, v2, v3].every((x) => x.kind === 'verse') && [v1.v, v2.v, v3.v].join() === '1,2,1', [v1.v, v2.v, v3.v].join());

    /* 語：吹き出し */
    await press(page, 'Home'); const word = await cur(page);
    await enter(page); const p = await cur(page);
    check(n('Enter で語の吹き出しが開き、フォーカスが中へ移る'), p.inPeek, p.cls);
    await shot(page, `peek-${vp}`);
    await press(page, 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab');
    check(n('Tab は吹き出しの中で回る'), (await cur(page)).inPeek);
    await press(page, 'Escape'); const back = await cur(page);
    check(n('Esc で閉じて元の語へ戻る'), back.kind === 'word' && back.t === word.t && back.v === word.v && await page.locator('#word-peek').count() === 0, back.t);
    await page.keyboard.press('Space'); await page.waitForTimeout(350);
    check(n('Space でも開く'), (await cur(page)).inPeek);
    await page.focus('.word-peek-more'); await enter(page);
    check(n('「詳しく見る」でパネルへ進み、フォーカスも移る'), (await cur(page)).inPanel && await panelOpen(page), JSON.stringify(await cur(page)));
    await press(page, 'Escape'); await page.waitForTimeout(400);
    const b2 = await cur(page);
    check(n('パネルを Esc で閉じて元の語へ戻る'), !(await panelOpen(page)) && b2.kind === 'word' && b2.t === word.t, b2.t);
    await enter(page); await page.focus('#word-peek .word-peek-close'); await enter(page);
    check(n('吹き出しの × でも元の語へ戻る'), (await cur(page)).kind === 'word');
    await enter(page); await page.focus('.word-peek-hl'); await enter(page);
    const pick = await page.evaluate(() => !!document.activeElement.closest('#hl-color-picker'));
    await press(page, 'Escape');
    check(n('「ハイライト」の色の選択へ移り、Esc で元の語へ戻る'), pick && (await cur(page)).kind === 'word' && !(await page.evaluate(() => document.getElementById('hl-color-picker').classList.contains('hl-open'))));

    /* 節：3:16 は節番号が読書ヒントのボタン */
    await page.evaluate(() => { while (document.activeElement.closest('.verse-block').dataset.vnum !== '16') document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    const at16 = await cur(page);
    await shot(page, `verse-${vp}`);
    await enter(page); const pv = await cur(page);
    check(n('3:16（ヒントのある節）も Enter で節のパネルが開き、フォーカスが移る'), at16.kind === 'verse' && pv.inPanel && await panelOpen(page) && await page.locator('.reading-hint-popover').count() === 0, new URL(page.url()).pathname);
    await press(page, 'Escape'); await page.waitForTimeout(400);
    const bv = await cur(page);
    check(n('節のパネルを Esc で閉じて元の節へ戻る'), !(await panelOpen(page)) && bv.kind === 'verse' && bv.v === '16', bv.v);
    check(n('節の輪郭が画面の中にあり、下部バーに隠れない'), await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); const p = document.getElementById('mobile-pill').getBoundingClientRect(); return r.top >= 0 && r.bottom <= (p.height ? p.top : innerHeight); }));

    /* マウス・指：従来どおり */
    /* 吹き出しはスクロールで閉じる作りなので、先に語を画面へ出し、動きが済んでから押す */
    const seg3 = page.locator('#bible-text-area .ja-seg').nth(3);
    await seg3.scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    await seg3.click(); await page.waitForTimeout(200);
    const m = await cur(page);
    check(n('押して開いたときはフォーカスを動かさない'), !m.inPeek && !m.kind && await page.locator('#word-peek').count() === 1, JSON.stringify([m, await page.locator('#word-peek').count()]));
    await press(page, 'Escape');
    await page.evaluate(() => document.querySelector('#bible-text-area .verse-block').click()); await page.waitForTimeout(300);
    await press(page, 'Escape');
    check(n('押して開いた節のパネルは Esc で閉じない（従来どおり）'), await panelOpen(page));
    check(n('ページのエラーなし'), page.errors.length === 0, page.errors.join(' | '));
  } finally { await ctx.close(); }
}

/* 読み方ごとに、キーボードで届く語と節を全部数える */
async function reach(browser, base, [label, url, wordSel, verseSel]) {
  const { ctx, page } = await openPage(browser, base, 'pc');
  try {
    await open(page, base, url);
    const start = () => page.evaluate(() => document.querySelector('[data-reading-key]').focus());
    await start(); const w = await walk(page, 'ArrowRight', wordSel);
    await page.evaluate(() => { for (let i = 0; i < 80; i++) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); });
    const v = await walk(page, 'ArrowDown', verseSel);
    check(`K ヨハネ3章「${label}」の語と節の全部に届く`, w.all > 100 && w.reached === w.all && v.all > 20 && v.reached === v.all, `語 ${w.reached}/${w.all}・節 ${v.reached}/${v.all}`);
    await page.evaluate(() => document.querySelector('[data-reading-key]').focus());
    await press(page, 'Home'); await enter(page);
    const peek = (await cur(page)).inPeek; await press(page, 'Escape'); await press(page, 'ArrowUp'); await enter(page);
    check(`K 「${label}」で語と節が Enter で開く`, peek && await panelOpen(page));
    if (label === '本文') {
      const h = await page.evaluate(async () => { await _loadAndAppendChapter(AppState.location.book, 4); await new Promise((r) => setTimeout(r, 300)); return { h2: [...document.querySelectorAll('.chapter-block > h2')].map((x) => x.textContent), stops: document.querySelectorAll('[data-reading-key]').length, over: document.documentElement.scrollHeight - innerHeight }; });
      check('K・H 続きの章を足しても止まり場は1つ。章ごとに見えない見出しがあり、ページは伸びない', h.stops === 1 && h.h2.join() === 'ヨハネ 3章,ヨハネ 4章' && h.over <= 0, JSON.stringify(h));
    }
    check(`K 「${label}」ページのエラーなし`, page.errors.length === 0, page.errors.join(' | '));
  } finally { await ctx.close(); }
}

async function compareMode(browser, base) {
  const { ctx, page } = await openPage(browser, base, 'pc');
  try {
    await page.goto(base + '/JHN/3?mode=compare&transA=JA1955&transB=WORD_ORDER');
    await page.waitForSelector('.verse-pair-right .wlv-chip', { timeout: 60000 }); await settle(page, 300);
    const s = await page.evaluate(() => [...document.querySelectorAll('[data-reading-key]')].map((x) => (x.closest('.verse-pair-right') ? 'right' : 'left')));
    check('K 比較表示は左右の列に1つずつ止まり場がある', s.sort().join() === 'left,right', s.join());
    await page.evaluate(() => document.querySelector('.verse-pair-right [data-reading-key]').focus());
    await press(page, 'ArrowDown'); const d = await page.evaluate(() => [!!document.activeElement.closest('.verse-pair-right'), document.activeElement.closest('.verse-block').dataset.vnum]);
    check('K 比較表示の右の列の中で動く', d[0] && d[1] === '2', d.join());
  } finally { await ctx.close(); }
}

const VISUALLY_HIDDEN = (sel) => { const h = [...document.querySelectorAll('h1')].filter((x) => !x.hidden); const r = h[0] && h[0].getBoundingClientRect(); return { n: h.length, t: h[0] && h[0].textContent, w: r && r.width, ht: r && r.height }; };
async function headings(browser, base) {
  await Promise.all([['読書モード', '/JHN/3', false, 'ヨハネ 3章', '#bible-text-area .verse-block'], ['検索', '/ja/search', false, '検索ツール', 'html.s-booted'], ['ワークスペース', '/prep/jhn/3-16', true, 'ヨハネの福音書 3:16', '.cmp-pane .cmp-body [data-token-id]'], ['ワークスペース（未ログイン）', '/prep/jhn/3-16', false, 'ログインが必要です', '.cmp-gate']].map(async ([label, url, login, text, ready]) => {
    const { ctx, page } = await openPage(browser, base, 'pc', { login });
    try {
      await page.goto(base + url); await page.waitForSelector(ready, { timeout: 60000 }); await settle(page, 200);
      const h = await page.evaluate(VISUALLY_HIDDEN);
      check(`H ${label}の大見出しは1つ「${text}」`, h.n === 1 && h.t === text && (label.includes('未ログイン') || (h.w <= 1 && h.ht <= 1)), JSON.stringify(h));
      if (label === 'ワークスペース') {
        await page.goto(base + '/prep/jhn/3-1-16'); await page.waitForSelector(ready, { timeout: 60000 }); await settle(page, 200);
        for (const vp of ['pc', 'sp']) {
          /* 文中に入る番号（スマホ幅）は行の途中なので、章の頭だけでなく全部測る */
          const o = vp === 'pc' ? { ctx: null, page } : await openPage(browser, base, 'sp', { login });
          if (vp === 'sp') { await o.page.goto(base + '/prep/jhn/3-1-16'); await o.page.waitForSelector('.cmp-body [data-token-id]', { timeout: 60000 }); await settle(o.page, 200); }
          const hit = await o.page.evaluate(HIT, '.cmp-vh');
          check(`N ワークスペース（${vp}）の節番号の押せる幅が 24px 以上`, hit.length > 0 && hit.every((x) => x >= 24), hit.join());
          if (o.ctx) await o.ctx.close();
        }
      }
    } finally { await ctx.close(); }
  }));
}
/* 実際に押せる幅：要素の中央の高さで左右に走査する */
const HIT = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).slice(0, 16).map((e) => {
  e.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = e.getBoundingClientRect(), y = r.top + r.height / 2; let n = 0;
  for (let x = r.left - 20; x < r.right + 20; x += 0.5) { const t = document.elementFromPoint(x, y); if (t && (t === e || e.contains(t))) n += 0.5; }
  return n;
});

async function pill(browser, base) {
  const { ctx, page } = await openPage(browser, base, 'sp');
  try {
    await open(page, base, '/1TH/4');
    /* 書名をすべて入れて測る（いちばん長い章番号で） */
    const measure = () => page.evaluate(() => {
      const loc = document.getElementById('mobile-pill-loc-label'), mode = document.getElementById('mobile-pill-mode-label'), bar = document.getElementById('mobile-pill');
      const keep = loc.textContent, cut = []; let modeCut = 0, over = 0, minMode = 999;
      for (const b of SB_BOOKS.nt) {
        loc.textContent = _chapterLabel(b, b.ch);
        if (loc.scrollWidth > loc.clientWidth) cut.push(loc.textContent);
        if (mode.scrollWidth > mode.clientWidth) modeCut++;
        minMode = Math.min(minMode, mode.parentElement.getBoundingClientRect().width);
        if (bar.scrollWidth > bar.clientWidth) over++;
      }
      loc.textContent = keep;
      return { cut, modeCut, over, minMode };
    });
    for (const w of [390, 360, 320]) {
      await page.setViewportSize({ width: w, height: 700 });
      const r = await measure();
      check(`B 幅 ${w}px：新約の全部の書で箇所の名前が切れず、バーからはみ出さない`, r.cut.length === 0 && r.over === 0 && r.minMode >= 44, JSON.stringify(r));
      await shot(page, `pill-${w}`);
    }
    await page.setViewportSize({ width: 360, height: 700 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    const big = await page.evaluate(() => { const f = (id) => { const e = document.getElementById(id); return [e.clientWidth, e.scrollWidth]; }; return { loc: f('mobile-pill-loc-label'), mode: f('mobile-pill-mode-label') }; });
    check('B 幅 360px・文字 150%：第一テサロニケ 4章が切れず、読み方の名前が先に縮む', big.loc[0] >= big.loc[1] && big.mode[0] < big.mode[1], JSON.stringify(big));
  } finally { await ctx.close(); }
}

async function names(browser, base) {
  await Promise.all([['ja', '言語：日本語', '黄,青,緑,赤'], ['en', 'Language: English', 'Yellow,Blue,Green,Red'], ['sv', 'Språk: Svenska', 'Gul,Blå,Grön,Röd']].map(async ([lang, label, colors]) => {
    const { ctx, page } = await openPage(browser, base, 'pc', { storage: { app_lang: lang } });
    try {
      await open(page, base, '/JHN/3');
      if (await page.evaluate(() => I18N.lang) !== lang) await Promise.all([page.waitForNavigation(), page.evaluate((l) => I18N.setLang(l), lang)]);
      await page.waitForFunction((l) => window.I18N && I18N.lang === l && document.querySelector('[data-reading-key]'), lang); await settle(page, 200);
      const r = await page.evaluate(() => ({ b: [...new Set([...document.querySelectorAll('.lang-dd-btn')].map((x) => x.getAttribute('aria-label')))].join('|'), c: [...document.querySelectorAll('.hl-picker-swatch')].map((x) => x.title).join() }));
      check(`N ${lang}：言語ボタンと色の名前`, r.b === label && r.c === colors, JSON.stringify(r));
      if (lang === 'ja') { const hit = await page.evaluate(HIT, '.v-num.verse-anchor'); check('N 読書モードの節番号の押せる幅が 24px 以上', hit.length > 0 && hit.every((x) => x >= 24), hit.join()); }
    } finally { await ctx.close(); }
  }));
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const guard = (p) => p.catch((e) => check('途中で止まらない', false, e.stack.split('\n').slice(0, 3).join(' ')));
  try {
    await Promise.all([keys(browser, base, 'pc'), keys(browser, base, 'sp'), pill(browser, base)].map(guard));
    await Promise.all([
      ['本文', '/JHN/3', '.ja-seg[onclick]', '.verse-block'],
      ['語順で読む', '/JHN/3/WO', '.wlv-chip', '.verse-block'],
      ['ギリシャ語で読む', '/JHN/3/GR', '.wlv-chip', '.verse-block'],
      ['文の構造で読む', '/JHN/3/DA', '.wlv-chip', '.da-sentence'],
    ].map((m) => guard(reach(browser, base, m))));
    await Promise.all([compareMode(browser, base), headings(browser, base), names(browser, base)].map(guard));
  } finally { await browser.close(); srv.close(); }
  console.log(`\n${total - fail}/${total} PASS`);
  process.exit(fail ? 1 : 0);
})();
