#!/usr/bin/env node
/**
 * verify-prep-solo.cjs — FishGate の「用例を調べる」「もう少し見る」を新しいタブで開いた先が、中身だけのページであること（キュー #927）
 *
 *   T1. 390・1440：入口から開いた新しいタブに、箇所の帯・本文・左右の面・パネル・下部ナビ・「← 戻る」「×」が無く、中身だけが出る
 *   T2. 元のタブの表示（DOM・URL・保存した構成）は変わらない
 *   T3. 再読み込みしても同じページ。Esc・左右キー・幅の変更・記録のポップアップでも崩れない
 *   T4. 用例の節を本文で開くと、ふつうの画面になる。「← 戻る」で、変えた条件のまま中身だけのページに戻る（本文側で再読み込みしても戻れる）
 *   T6. 見せ方（#928）：先頭は語 → 語義 → 箇所。説明・枠・同じ数の繰り返しが無い。候補は件数だけの一覧
 *   T7. 強弱（#929）：最初の用例（0件なら「緩める」）がスクロール前に見える。一緒に出る語の意味が切れない。0件の著者と意味の分類の補助は弱い。茶色と丸い枠は決めた所だけ
 *   T5. 範囲に無い語・#t だけの URL は、ふつうの画面で開く
 *
 * 実行：node tests/browser/verify-prep-solo.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { openTab, pcTab, stepOf, answer, askRun, change, drop } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const READY = { use: '#cmp-lookup .cmp-lk-r .cmp-lk-gk:not(:empty)', word: '.cmp-pane[data-unit="word"] .cmp-use' };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(500);
  };
  const ready = async (tab, kind) => { await tab.waitForSelector(READY[kind], { timeout: 90000 }); await tab.waitForTimeout(500); };
  /* #946：用例の新しいタブは、最初の質問から。この箇所での読みで答えて、結果にする */
  const ask1 = async (tab) => { await tab.waitForSelector('#cmp-lookup [data-lk="run-ask"]', { timeout: 90000 }); await tab.waitForTimeout(500); };
  const toRows = async (tab) => { await answer(tab, 'sense', 'here'); await answer(tab, 'rel', 'here'); await answer(tab, 'scope', 'here'); await askRun(tab); await ready(tab, 'use'); };
  /* いま画面に見えているもの */
  const look = (tab) => tab.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((x) => x.checkVisibility() && x.getClientRects().length && x.getBoundingClientRect().height > 0).length;
    const main = vis('.cmp-main > *'), look = document.querySelector('#cmp-lookup');
    return {
      solo: !!window.__compare.state.solo, chrome: vis('.cmp-bar > *, .cmp-mnav > *, .cmp-side, .cmp-pn, .cmp-gutter, .cmp-hint, .cmp-dockl, .cmp-itab, .cmp-memofab'),
      panes: [...document.querySelectorAll('.cmp-pane')].filter((x) => x.checkVisibility()).map((x) => x.dataset.unit).join(), main,
      back: vis('[data-solo-back]'), close: vis('[data-word="close"], [data-lk="home"]'), use: look.checkVisibility(), entries: vis('[data-lk="run-token"], [data-word="open"]'),
      over: document.documentElement.scrollWidth > innerWidth, hash: location.hash, title: document.title,
      text: ((document.querySelector('.cmp-word-t') || document.querySelector('.cmp-lk-say') || {}).textContent || '').trim(),
    };
  });
  const only = (z, kind) => z.solo && z.back === 1 && !z.chrome && !z.close && !z.entries && !z.over && !!z.text && (kind === 'use' ? z.use && !z.panes && !z.main : !z.use && z.panes === 'word' && z.main === 1);
  /* 端末の保存（探し方の「最近」と、最後に開いた箇所・時刻は、これまでどおり更新されるので除く） */
  const stored = (page) => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => !/lookup|last|place/i.test(k)).sort().map((k) => [k, localStorage.getItem(k)])));

  for (const [w, h] of [[390, 844], [1440, 900]].filter(([x]) => !process.env.SOLO_W || String(x) === process.env.SOLO_W)) {   /* SOLO_W=390 / 1440：幅ごとに分けて同時に走らせるとき */
    const mobile = w <= 760, at = `${w}px`;
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 }, mobile ? { isMobile: true, hasTouch: true } : {}));
    const page = await ctx.newPage();
    const errors = [];
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    await page.goto(base + '/prep/mat/25-1');
    await settle(page);
    if (mobile) await openTab(page, 'dict'); else await pcTab(page, 'dict');
    await page.waitForSelector('.cmp-cards .cmp-card');
    const i = await page.$$eval('.cmp-cards .cmp-card-gk', (xs) => xs.findIndex((x) => /^βασιλεία/.test(x.textContent.normalize('NFC'))));
    await page.locator('.cmp-cards .cmp-card-h').nth(i).click();
    await page.waitForSelector('.cmp-card.is-open .cmp-sense');
    await page.waitForTimeout(500);
    const orig = () => page.evaluate(() => document.querySelector('#cmp-root').innerHTML + location.href);
    const before = await orig();

    for (const kind of ['use', 'word']) {
      const store0 = await stored(page);
      const [tab] = await Promise.all([ctx.waitForEvent('page'), page.click(`.cmp-card.is-open a[target="_blank"][href$="open=${kind}"]`)]);
      await tab.setViewportSize({ width: w, height: h });
      if (kind === 'use') {
        await ask1(tab);
        const q = await look(tab);
        check(`T1 ${at}：用例のタブは、最初の質問も中身だけ`, only(q, 'use') && await stepOf(tab) === 'word', q);
        if (SHOTS) await tab.screenshot({ path: path.join(SHOTS, `solo-ask-${w}.png`) });
        await toRows(tab);
      }
      await ready(tab, kind);
      const z = await look(tab), nm = kind === 'use' ? '用例の結果' : '語の詳細';
      check(`T1 ${at}：${nm}は中身だけ（帯・本文・面・パネル・下部ナビ・閉じるが無い。「← ワークスペースへ」が1つ）`, only(z, kind), z);
      check(`T1 ${at}：${nm}のタブの名前に語と箇所`, /βασιλεία/.test(z.title.normalize('NFC')) && /25:1/.test(z.title), z.title);
      if (SHOTS) await tab.screenshot({ path: path.join(SHOTS, `solo-${kind}-${w}.png`) });
      const now = await orig(), d = [...now].findIndex((x, j) => x !== before[j]);
      check(`T2 ${at}：元のタブの表示は変わらない（${nm}）`, now === before, { was: before.slice(Math.max(0, d - 80), d + 80), now: now.slice(Math.max(0, d - 80), d + 80) });
      const store1 = await stored(tab);
      check(`T2 ${at}：開いただけでは保存した構成は変わらない（${nm}）`, store1 === store0 && store0.length > 2, { store0, store1 });

      await tab.reload(); if (kind === 'use') { await ask1(tab); await toRows(tab); } await ready(tab, kind);
      check(`T3 ${at}：再読み込みしても同じ（${nm}）`, only(await look(tab), kind), await look(tab));
      const text = (await look(tab)).text;
      for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowRight', 'Escape']) await tab.keyboard.press(k);
      await tab.waitForTimeout(300);
      const k = await look(tab);
      check(`T3 ${at}：左右キー・Esc で語も形も変わらない（${nm}）`, only(k, kind) && k.text === text, k);
      await tab.setViewportSize({ width: mobile ? 900 : 700, height: h }); await tab.waitForTimeout(600); await ready(tab, kind);
      const k2 = await look(tab);
      await tab.setViewportSize({ width: w, height: h }); await tab.waitForTimeout(600); await ready(tab, kind);
      check(`T3 ${at}：幅が替わっても中身だけ（${nm}）`, only(k2, kind) && only(await look(tab), kind), k2);

      if (kind === 'use') {
        await tab.locator('#cmp-lookup [data-lk="rec"]:not([disabled])').first().click();
        await tab.waitForSelector('#cmp-memo textarea', { state: 'visible', timeout: 10000 });
        check(`T3 ${at}：「＋ 記録する」のポップアップが開き、閉じても中身だけ`, only(await look(tab), kind));
        if (mobile) await tab.click('#cmp-memo button[data-memo="close"]'); else await tab.keyboard.press('Escape');
        await tab.waitForSelector('#cmp-memo', { state: 'hidden' });
        /* 範囲を替えてから、節を本文で開いて戻る */
        const count = () => tab.$eval('#cmp-lookup .cmp-lk-count', (x) => x.textContent);
        const c0 = await count();
        await change(tab, 'scope', 'nt');
        await ready(tab, kind);
        const c1 = await count();
        const go = async () => {
          if (mobile) { await tab.locator('#cmp-lookup [data-lk="peek"]').nth(1).click(); await tab.click('#cmp-lookup [data-lk="read"]'); }
          else await tab.locator('#cmp-lookup [data-lk="open"]').nth(1).click();
          await tab.waitForFunction(() => !window.__compare.state.solo && document.querySelector('.cmp-pane[data-unit="read"] .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
          await tab.waitForTimeout(500);
        };
        await go();
        const o = await look(tab);
        check(`T4 ${at}：節を開くと、ふつうの画面（本文と箇所の帯）になる`, !o.solo && o.chrome > 0 && /read/.test(o.panes) && !/open=/.test(o.hash), o);
        const back = async () => { await tab.locator('[data-act="link-back"]:visible').first().click(); await tab.waitForFunction(() => !!window.__compare.state.solo); await tab.waitForTimeout(500); };
        await back();
        if (mobile && await tab.locator('#cmp-lookup [data-lk="peek-off"]').count()) await tab.click('#cmp-lookup [data-lk="peek-off"]');
        await ready(tab, kind);
        const b = await look(tab), c2 = await count();
        check(`T4 ${at}：「← 戻る」で、変えた条件のまま中身だけのページへ`, only(b, kind) && c1 !== c0 && c2 === c1 && /open=use$/.test(b.hash), { b, c0, c1, c2 });
        await go();
        await tab.reload();
        await settle(tab);
        await back();
        await ready(tab, kind);
        check(`T4 ${at}：本文側で再読み込みした後も戻れる`, only(await look(tab), kind), await look(tab));
      }
      await tab.close();
    }

    /* ───── T6（#928）：φρόνιμος（マタイ 25:2、語義が1つ）と μωρός（候補が複数） ───── */
    {
      const p = await ctx.newPage();
      const open = async (k, kind) => { await p.goto('about:blank'); await p.goto(`${base}/prep/mat/25-2#t=${k}&open=${kind}`); if (kind === 'use') { await ask1(p); await toRows(p); } await ready(p, kind); await p.waitForTimeout(300); };
      const head = () => p.evaluate(() => {
        const s = document.querySelector('.cmp-root .cmp-subj'), y = (q) => Math.round(s.querySelector(q).getBoundingClientRect().top), c = document.querySelector('#cmp-lookup .cmp-lk-count');
        const rgb = (e) => getComputedStyle(e).color.match(/\d+/g).slice(0, 3).map(Number);
        return { gk: s.querySelector('.cmp-word-t').textContent.normalize('NFC'), sense: [...s.querySelectorAll('.cmp-subj-s')].filter((x) => !x.hidden).map((x) => x.textContent).join(), cands: s.querySelectorAll('.cmp-badge.is-cand').length, place: s.querySelector('.cmp-subj-p').textContent,
          order: y('.cmp-word-t') < y('.cmp-subj-p') && y('.cmp-word-t') < 80 && (!c || y('.cmp-subj-p') < c.getBoundingClientRect().top),
          brown: [...document.querySelectorAll('.is-solo :is(h2, h3)')].filter((e) => e.checkVisibility()).map(rgb).filter(([r, , b]) => r - b > 30).length };
      });
      await open('2.9', 'use');
      const h1 = await head();
      check(`T6 ${at}：用例は、件数より先に 語 → 語義 → 箇所`, h1.gk === 'φρόνιμος' && h1.sense === '思慮深い・賢明な' && h1.place === 'マタイの福音書 25:2' && h1.order && !h1.brown, h1);
      const u = await p.evaluate(() => {
        const L = document.querySelector('#cmp-lookup'), say = L.querySelector('.cmp-lk-say'), lad = L.querySelector('.cmp-lk-ladder'), st = [...lad.querySelectorAll('.cmp-lk-step')];
        const framed = [...L.querySelectorAll('.app-btn')].filter((b) => b.checkVisibility() && parseFloat(getComputedStyle(b).borderTopWidth) > 0).map((b) => b.dataset.lk || b.type);
        const help = [...L.querySelectorAll('.cmp-lk-fx .cmp-lk-note')].map((x) => !!x.closest('.cmp-lk-fxh') && !x.closest('.cmp-lk-fxh').open);
        return { cut: say.scrollWidth > say.clientWidth + 1, text: L.innerText, border: getComputedStyle(lad).borderTopWidth, card: lad.matches('.app-card'), steps: st.map((b) => b.textContent), arrows: st.every((b) => b.querySelector('.cmp-go svg')), wide: st.every((b) => b.offsetWidth > L.querySelector('.cmp-lookup-in').clientWidth * 0.8 && b.offsetHeight >= 40), framed, help };
      });
      check(`T6 ${at}：条件の要約が切れない。「緩める」の説明・記録の説明が無い`, !u.cut && !/上から順に重ねて|の記録に入ります/.test(u.text), u);
      check(`T6 ${at}：「緩める」は枠が無く、行全体が押せて、件数の右に矢印`, !u.card && u.border === '0px' && u.steps.length === 5 && u.arrows && u.wide, u);
      check(`T6 ${at}：枠のあるボタンは「探し方を保存」と、行ごとの「＋ 記録する」だけ（検索式を閉じているとき。#961）。書き方は畳んである`, [...new Set(u.framed)].join() === 'pin,rec' && u.help.length === 1 && u.help[0], u);
      await p.click('#cmp-lookup .cmp-lk-fx > summary');
      const fx = await p.$$eval('#cmp-lookup [data-lk-fxform] button', (bs) => bs.map((b) => [b.textContent, b.matches('.app-btn--primary')]));
      check(`T6 ${at}：主要ボタンは「式を反映する」だけ`, JSON.stringify(fx) === JSON.stringify([['式を反映する', true], ['元に戻す', false], ['式をコピー', false]]), fx);
      await drop(p, 'sense'); await ready(p, 'use');
      check(`T6 ${at}：語義の条件を外すと、見出しの語義も消える（絞っていないものを出さない）`, (await head()).sense === '', await head());
      await drop(p, 'word'); await ready(p, 'use');
      const nw = await head();
      check(`T6 ${at}：語の条件を外すと、条件の文が見出しになる`, /を探します。$/.test(nw.gk) && !/φρόνιμος/.test(nw.gk), nw);

      await open('2.9', 'word');
      const h2 = await head();
      check(`T6 ${at}：語の詳細も 語 → 語義 → 箇所`, h2.gk === 'φρόνιμος' && h2.sense === '思慮深い・賢明な' && h2.place === 'マタイの福音書 25:2' && h2.order && !h2.brown, h2);
      const d = await p.evaluate(() => {
        const W = document.querySelector('.cmp-pane[data-unit="word"]'), q = (s) => [...W.querySelectorAll(s)];
        return { text: W.innerText, uses: (W.innerText.match(/この語(義)?の用例/g) || []).length, authors: q('[data-use="author"] .cmp-adist-r').map((r) => r.querySelector('.cmp-adist-n').textContent), zero: (W.querySelector('.cmp-adist-zero') || {}).textContent, cur: q('[data-use="author"] [aria-current]').map((x) => x.dataset.author).length,
          candBars: q('.cmp-syn-cand .cmp-adist-bar').length, cand: q('.cmp-cand-l > li').length, note: q('.cmp-syn-note').map((x) => x.textContent).join(), credit: q('.cmp-dom-credit').length,
          path: parseFloat(getComputedStyle(W.querySelector('.cmp-dom-path')).fontSize), same: parseFloat(getComputedStyle(W.querySelector('.cmp-dom-list')).fontSize), num: parseFloat(getComputedStyle(W.querySelector('.cmp-dom-num')).fontSize) };
      });
      check(`T6 ${at}：用例の総数は1回だけ。0件の説明が無い`, d.uses === 1 && !/前置詞支配/.test(d.text) && !/判定した用例/.test(d.text), d);
      check(`T6 ${at}：著者は用例のある人だけ棒、無い人は1行`, d.authors.join() === '7,2,5' && /^マルコ・.*ユダ0$/.test(d.zero) && d.cur === 1, d);
      check(`T6 ${at}：構文候補は件数だけの一覧で、「確定した用法ではありません」を残す`, !d.candBars && d.cand === 4 && /確定した用法ではありません/.test(d.note) && d.credit === 1, d);
      check(`T6 ${at}：意味の分類は、分類の階層 ＞ 同じ分類の語義 ＞ 語義番号`, d.path > d.same && d.same > d.num, d);
      await open('2.6', 'word');
      const h3 = await head();
      check(`T6 ${at}：語義の候補が複数なら、全部を「候補」と付けて並べる（1つに決めない）`, h3.gk === 'μωρός' && h3.cands === 3, h3);

      /* ───── T7（#929） ───── */
      /* 茶色（文字・地・枠・影・線画）と丸い枠の洗い出し。残してよいもの以外を返す */
      const stray = () => p.evaluate(() => {
        const rgba = (c) => { const m = c.match(/[\d.]+/g).map(Number), k = /^color\(/.test(c) ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] === undefined ? 1 : m[3]]; };
        const brown = (c) => { const [r, , b, a] = rgba(c); return (r - b) * a > 30; }, seen = (c) => rgba(c)[3] > 0;
        const out = [];
        for (const e of document.querySelectorAll('.cmp-root *')) {
          if (!e.checkVisibility() || !e.getClientRects().length) continue;
          const s = getComputedStyle(e), h = e.getBoundingClientRect().height, nm = `${e.tagName}.${e.getAttribute('class')}`;
          const sides = ['Top', 'Bottom', 'Left', 'Right'].filter((k) => parseFloat(s[`border${k}Width`]));
          const text = e.tagName === 'svg' || [...e.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim());
          if (((text && brown(s.color)) || brown(s.backgroundColor) || sides.some((k) => brown(s[`border${k}Color`]))) && !e.matches('.cmp-lk-hit, [data-use="author"] .is-cur .cmp-adist-bar > span, .app-btn--primary')) out.push('茶 ' + nm);
          if (h >= 20 && parseFloat(s.borderTopLeftRadius) >= h / 2 - 1 && (sides.some((k) => seen(s[`border${k}Color`])) || seen(s.backgroundColor)) && !e.matches('.cmp-lk-subj > [data-lk="pin"], [data-lk="rec"], [data-solo-back], .app-btn--primary, .cmp-lk-chip.on')) out.push('丸 ' + nm);
        }
        return [...new Set(out)];
      });
      /* 見えている高さ：iPhone の Safari は上下の帯のぶん低い（390×664） */
      const fold = mobile ? 664 : h;
      await p.setViewportSize({ width: w, height: fold });
      for (const [k, nm] of [['2.9', 'φρόνιμος'], ['2.6', 'μωρός（語義の候補が3つ）']]) {
        await open(k, 'use');
        const f = await p.evaluate(() => {
          const L = document.querySelector('#cmp-lookup'), r = L.querySelector('.cmp-lk-r'), y = (e) => Math.round(e.getBoundingClientRect().bottom), say = L.querySelector('.cmp-lk-say');
          return { top: L.scrollTop, ref: y(r.querySelector('.cmp-lk-ref')), gk: y(r.querySelector('.cmp-lk-gk')), ja: y(r.querySelector('.cmp-lk-ja')), cond: L.querySelector('.cmp-lk-cond').open, cut: say.scrollWidth > say.clientWidth + 1 || say.scrollHeight > say.clientHeight + 1 };
        });
        check(`T7 ${at}：${nm}は、開いた直後に最初の用例（箇所・本文・訳）が画面の上半分に見える`, !f.top && !f.cond && !f.cut && f.ref < f.gk && f.gk < f.ja && f.ja <= fold / 2, f);
      }
      await open('2.9', 'use');
      const s1 = await stray();
      await p.click('#cmp-lookup .cmp-lk-cond > summary'); await p.click('#cmp-lookup .cmp-lk-fx > summary'); await p.waitForTimeout(300);
      const s2 = await stray();
      const chips = await p.$$eval('#cmp-lookup .cmp-lk-chip', (xs) => [xs.filter((x) => x.matches('.on')).length, xs.filter((x) => !x.matches('.on')).length]);
      check(`T7 ${at}：用例の結果で、茶色は当たった語と主要ボタンだけ、丸い枠は保存・主要ボタン・選んでいる条件だけ`, !s1.length && !s2.length && chips[0] > 0 && !chips[1], { s1, s2, chips });
      const text0 = await p.inputValue('#cmp-lookup [data-lk-fxt]');
      await p.fill('#cmp-lookup [data-lk-fxt]', 'case = genitive AND ' + text0);
      await p.click('#cmp-lookup [data-lk-fxform] [type="submit"]');
      await p.waitForSelector('#cmp-lookup [data-lk-none]');
      if (await p.$eval('#cmp-lookup .cmp-lk-cond', (x) => x.open)) await p.click('#cmp-lookup .cmp-lk-cond > summary');
      await p.evaluate(() => { document.querySelector('#cmp-lookup').scrollTop = 0; });
      const zr = await p.evaluate(() => ({ count: document.querySelector('#cmp-lookup .cmp-lk-count').textContent, last: Math.round([...document.querySelectorAll('#cmp-lookup .cmp-lk-step')].pop().getBoundingClientRect().bottom) }));
      check(`T7 ${at}：0件のときは「緩める」の階段が全部スクロール前に見える`, zr.count === '0節' && zr.last <= fold, zr);

      for (const [k, nm] of [['2.9', 'φρόνιμος'], ['2.6', 'μωρός']]) {
        await open(k, 'word');
        const g = await p.evaluate(() => {
          const W = document.querySelector('.cmp-pane[data-unit="word"]'), q = (s) => [...W.querySelectorAll(s)], cs = (e) => getComputedStyle(e), fs = (e) => parseFloat(cs(e).fontSize), box = (e) => e.getBoundingClientRect();
          const cooc = q('.cmp-cdist > li').map((li) => { const [a, b, c] = ['.cmp-gk-l', '.cmp-cdist-s', '.cmp-adist-n'].map((s) => li.querySelector(s)); return { t: b.textContent, cut: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1 || cs(b).overflow !== 'visible' || cs(b).whiteSpace === 'nowrap', row: box(a).right <= box(b).left && box(b).right <= box(c).left && Math.abs(box(a).top - box(c).top) < 8, size: fs(b) >= fs(c), inside: box(c).right <= innerWidth }; });
          const z = W.querySelector('.cmp-adist-zero'), row = W.querySelector('[data-use="author"] .cmp-adist-l'), last = z.previousElementSibling;
          const leaf = W.querySelector('.cmp-dom-path > :last-child'), rest = q('[data-use="domains"] .cmp-acard :is(span, div, li)').filter((e) => !e.matches('.cmp-dom-path, .cmp-dom-path > :last-child') && e.textContent.trim());
          return { over: document.documentElement.scrollWidth > innerWidth, cooc, zero: { bar: !!z.querySelector('.cmp-adist-bar'), small: fs(z) < fs(row), pale: cs(z).color !== cs(row).color, after: box(z).top >= box(last).bottom, col: Math.abs(box(z.querySelector('.cmp-adist-n')).right - box(last.querySelector('.cmp-adist-n')).right) <= 1 },
            dom: { leaf: leaf.textContent, size: fs(leaf), bold: Number(cs(leaf).fontWeight), up: fs(W.querySelector('.cmp-dom-path > :first-child')), max: Math.max(...rest.map(fs)), dark: rest.filter((e) => cs(e).color === cs(leaf).color && ![...e.children].length).length } };
        });
        check(`T7 ${at}：${nm}の「一緒に出る語」は、語・意味・件数が横に並び、意味が切れない`, !g.over && g.cooc.length >= 2 && g.cooc.every((x) => x.t && !x.cut && x.row && x.size && x.inside), g.cooc);
        check(`T7 ${at}：${nm}の0件の著者は、棒の下に小さく薄く、件数の列に0`, !g.zero.bar && g.zero.small && g.zero.pale && g.zero.after && g.zero.col, g.zero);
        check(`T7 ${at}：${nm}の意味の分類は、今の分類だけが大きく太い`, g.dom.size > g.dom.max && g.dom.bold >= 600 && g.dom.up < g.dom.size && (k !== '2.9' || !g.dom.dark), g.dom);
        const s3 = await stray();
        check(`T7 ${at}：${nm}の語の詳細で、茶色はこの書の著者だけ、丸い枠は無い`, !s3.length, s3);
      }
      await p.close();
    }

    const p2 = await ctx.newPage();
    await p2.goto(base + '/prep/mat/25-1#t=9.1&open=word'); await settle(p2);
    const n1 = await look(p2);
    await p2.goto('about:blank'); await p2.goto(base + '/prep/mat/25-1#t=1.3'); await settle(p2);
    const n2 = await look(p2);
    check(`T5 ${at}：範囲に無い語・#t だけの URL は、ふつうの画面`, [n1, n2].every((n) => !n.solo && n.chrome > 0 && /read/.test(n.panes)), [n1, n2]);
    check(`${at}：スクリプトの失敗なし`, !errors.length, errors);
    await ctx.close();
  }
  await browser.close(); srv.close();
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
