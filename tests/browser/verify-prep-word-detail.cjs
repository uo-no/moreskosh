#!/usr/bin/env node
/**
 * verify-prep-word-detail.cjs — FishGate の語の詳細（「もう少し見る」、キュー #922）のブラウザ検証
 *
 *   W1. 390・1440・1280・1024・900：開いた語の中は語義と「用例を調べる」「もう少し見る」だけ（同じ形・どちらもアイコンつき）。6項目は辞書に出ない
 *   W2. 「もう少し見る」で、FishGate の中に6項目（構文の候補・著者ごと・一緒に出る語・役割ごと・構文候補・意味の分類）が出る。URL は変わらない
 *   W3. PC：備え・本文・詳細と並ぶ4つ目の面。横はみ出しなし。別の語を選ぶとその語に替わる。閉じると元の枠と本文の位置に戻る。
 *       右のタブを替えても残る。900（4つを並べられない幅）は右の面の上に重なる
 *   W4. スマホ：辞書と入れ替わる。「← 戻る」で、開いていた語・位置のまま辞書へ。タブの往復でも残る。本文で語を押すと辞書へ
 *   W5. 用例を調べる：条件の組み立て・保存した探し方・最近・結果・プレビュー・戻り先まで /prep の中。Greekn・語ページへの送りが無い
 *   W6. 箇所を移ると閉じ、「← 戻る」で開いていた語の詳細ごと戻る（PC）。語義の割り当てが無い語・旧約でも壊れない
 *   W7. 見出しの節は左に固定で、開いた語はその右。節の場所は語を開いても閉じても動かない
 * 2つの入口は新しいタブのリンク（#923）。ここでは行き先を同じタブで読む（sameTabEntries）。リンクは verify-prep-dict-na28.cjs
 *
 * 実行：node tests/browser/verify-prep-word-detail.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { sameTabEntries, openTab, openFold, openCond, lkClick, runSel } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '  — ' + JSON.stringify(detail) : ''}`); };
const WD = '.cmp-pane[data-unit="word"]';
const OPEN = '.cmp-card.is-open [data-word="open"]';
const SIX = ['構文の候補', '著者ごと', '一緒に出る語', '役割ごと', '構文候補', '意味の分類'];

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(signInBrowser(await chromium.launch()));
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
    await page.waitForTimeout(350);
  };
  async function open(w, h, url) {
    const mobile = w <= 760;
    const ctx = await browser.newContext(Object.assign({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 }, mobile ? { isMobile: true, hasTouch: true } : {}));
    const page = await ctx.newPage();
    page.errors = [];
    page.navs = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) page.navs.push(new URL(f.url()).pathname); });
    ctx.on('page', (p) => page.navs.push('new:' + p.url()));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const vidOf = (page, lemma, verse) => page.evaluate(([l, v]) => { const t = window.__compare.state.range.find((x) => x.lemma.normalize('NFC') === l && (!v || Number(x.verse) === v)); return t && t.verseId; }, [lemma.normalize('NFC'), verse]);
  /* 本文の語を押す（利用者と同じ） */
  const press = async (page, vid) => {
    const tid = await page.evaluate((v) => String(Number(window.__compare.state.byVid.get(v).tokenId)), vid);
    await page.locator(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${tid}"]`).first().click();
    await page.waitForSelector(`.cmp-card.is-open[data-vid="${vid}"]`);
    await settle(page);
  };
  const detail = (page) => page.evaluate((WD) => {
    const p = document.querySelector(WD);
    if (!p) return null;
    const vis = (e) => e.getClientRects().length > 0;
    const heads = [...p.querySelectorAll('.cmp-gc-h, .cmp-use-t, .cmp-syn-ch')].filter(vis).map((x) => x.firstChild.textContent.trim());
    return { heads, title: p.querySelector('.cmp-word-t').textContent.trim(), over: p.scrollWidth > p.clientWidth + 1 || p.querySelector('.cmp-body').scrollWidth > p.querySelector('.cmp-body').clientWidth + 1, links: [...p.querySelectorAll('a')].map((a) => a.getAttribute('href')), v: p.querySelector('.cmp-body').dataset.v };
  }, WD);
  const areas = (page) => page.evaluate(() => [...document.querySelectorAll('#cmp-main > .cmp-side, #cmp-main > .cmp-pane')].map((x) => { const r = x.getBoundingClientRect(); return { u: x.dataset.unit || 'side', l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; }));

  for (const [w, h] of [[390, 844], [1440, 900], [1280, 800], [1024, 768], [900, 700]]) {
    const { ctx, page } = await open(w, h, '/prep/mat/25-13-15');
    const mobile = w <= 760, at = `${w}px`;
    const vid = await vidOf(page, 'ἄνθρωπος', 14);
    await press(page, vid);
    const c = await page.evaluate(() => { const k = document.querySelector('.cmp-card.is-open'); const bs = [...k.querySelectorAll('.cmp-card-a > *')]; return { acts: bs.map((b) => b.textContent.trim()), tag: bs.map((b) => b.tagName + '|' + b.className), ico: bs.map((b) => b.querySelectorAll('svg').length), h: bs.map((b) => Math.round(b.getBoundingClientRect().height)), links: k.querySelectorAll('a').length, sense: !!k.querySelector('.cmp-sense-d'), txt: k.textContent, six: k.querySelectorAll('.cmp-gc, .cmp-use, .cmp-acard').length, chips: document.querySelectorAll('.cmp-ichip').length }; });
    check(`W1 ${at}：語義と2つの入口だけ。同じ形で、どちらもアイコンつき`, c.sense && c.acts.map((x) => x.replace(/\s+/g, '')).join('|') === '用例を調べる↗|もう少し見る↗' && c.tag[0] === c.tag[1] && c.ico.join() === '1,1' && c.h[0] === c.h[1] && c.links === (mobile ? 2 : 4), c);   /* #930：PC は本体と ↗ の2つずつ */
    check(`W1 ${at}：6項目は辞書に出ない`, c.six === 0 && c.chips === 0 && SIX.every((x) => !c.txt.includes(x)), c);
    check(`W1 ${at}：語の詳細への入口は画面に1つ`, await page.locator('[data-word="open"]:visible').count() === 1);
    await shot(page, `w1-${w}`);
    const before = await areas(page), url = page.url();
    const top0 = await page.evaluate(() => { const b = document.querySelector('#cmp-main > .cmp-pane[data-idx="0"] .cmp-body'); return b.scrollTop; });
    const dictTop = await page.$eval('.cmp-pane[data-unit="dict"] .cmp-body', (b) => b.scrollTop);
    await page.click(OPEN);
    await page.waitForSelector(WD + ' .cmp-use'); await settle(page);
    const d = await detail(page);
    check(`W2 ${at}：6項目が見える`, SIX.every((x) => d.heads.includes(x)), d.heads);
    check(`W2 ${at}：見出しは、スマホは語と箇所・PC は面の名前だけ（#941）。URL・画面は変わらず、無料の語ページへの送りは無い`, d.title === (mobile ? 'ἄνθρωπος 25:14' : '語の詳細') && d.v === vid && page.url() === url && !d.links.some((x) => /\/word\/|\/search/.test(x)) && !page.navs.some((x) => x.startsWith('new:')), { d, navs: page.navs });
    check(`W2 ${at}：横にはみ出さない`, !d.over && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), d);
    await shot(page, `w2-${w}`);
    if (mobile) {
      check('W4 辞書と入れ替わる（タブは「辞書」のまま）', await page.locator('.cmp-pane[data-unit="dict"]').count() === 0 && await page.$eval('#cmp-pn .cmp-pn-b.on', (b) => b.dataset.pn) === 'dict');
      await page.$eval(WD + ' .cmp-body', (b) => { b.scrollTop = 300; });
      await openTab(page, 'xref'); await openTab(page, 'dict'); await settle(page);
      check('W4 タブを往復しても、語の詳細と位置が残る', (await detail(page) || {}).v === vid && Math.abs(await page.$eval(WD + ' .cmp-body', (b) => b.scrollTop) - 300) < 3);
      await page.click(WD + ' [data-word="close"]'); await settle(page);
      const back = await page.evaluate(() => ({ open: (document.querySelector('.cmp-card.is-open') || { dataset: {} }).dataset.vid, top: document.querySelector('.cmp-pane[data-unit="dict"] .cmp-body').scrollTop, f: document.activeElement.dataset.pn }));
      check('W4「← 戻る」で、開いていた語と位置のまま辞書へ', back.open === vid && Math.abs(back.top - dictTop) < 3 && back.f === 'dict', { back, dictTop });
      await page.click(OPEN); await page.waitForSelector(WD + ' .cmp-use');
      const other = await vidOf(page, 'γρηγορέω', 13);
      await press(page, other);
      check('W4 本文で別の語を押すと、その語の辞書', await page.locator(WD).count() === 0 && await page.locator(OPEN).count() === 1);
      await page.click(OPEN); await page.waitForSelector(WD + ' .cmp-use');
      check('W4 別の語でも、その語の詳細', (await detail(page)).title.startsWith('γρηγορέω'));
    } else {
      const a = await areas(page), over = w < 1000;
      if (over) check(`W3 ${at}：右の面の上に重なる`, a.length === 4 && a[3].l === a[2].l && a[3].r === a[2].r && await page.$eval('.cmp-pane[data-insp]', (p) => getComputedStyle(p).visibility) === 'hidden', a);
      else check(`W3 ${at}：備え・本文・詳細・語の詳細の4つが重ならずに並ぶ`, a.map((x) => x.u).join() === 'side,read,dict,word' && a.every((x, i) => !i || x.l >= a[i - 1].r) && a.slice(1).every((x) => x.w >= 280), a);
      if (!over) {
        await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page);
        check(`W3 ${at}：右のタブを替えても残る`, (await detail(page) || {}).v === vid);
        const other = await vidOf(page, 'γρηγορέω', 13);
        await press(page, other);
        await page.waitForFunction(([s, v]) => { const b = document.querySelector(s + ' .cmp-body'); return b && b.dataset.v === v; }, [WD, other]);
        check(`W3 ${at}：別の語を選ぶと、その語に替わる`, (await detail(page)).v === other);
        await press(page, vid);
      }
      await page.click(WD + ' [data-word="close"]'); await settle(page);
      const z = await page.evaluate(() => ({ open: (document.querySelector('.cmp-card.is-open') || { dataset: {} }).dataset.vid, f: document.activeElement.dataset.word, top: document.querySelector('#cmp-main > .cmp-pane[data-idx="0"] .cmp-body').scrollTop, vis: getComputedStyle(document.querySelector('.cmp-pane[data-insp]')).visibility }));
      check(`W3 ${at}：閉じると元の枠・語・本文の位置に戻り、押したボタンへフォーカス`, JSON.stringify(await areas(page)) === JSON.stringify(before) && z.open === vid && z.f === 'open' && Math.abs(z.top - top0) < 3 && z.vis === 'visible', { z, top0, before, now: await areas(page) });
      await page.click(OPEN); await page.waitForSelector(WD); await page.keyboard.press('Escape');
      check(`W3 ${at}：Esc でも閉じる`, await page.locator(WD).count() === 0);
      if (w === 1280) {   /* 右の面を閉じると一緒に閉じ、「取り消す」で戻る */
        await page.click(OPEN); await page.waitForSelector(WD + ' .cmp-use');
        await page.click('.cmp-pane[data-insp] [data-act="close"]'); await settle(page);
        const n = await page.locator(WD).count();
        await page.click('.cmp-toast-b'); await settle(page);
        check('W3 右の欄を閉じると一緒に閉じ、「取り消す」で戻る', n === 0 && (await detail(page) || {}).v === vid);
      }
    }
    check(`${at}：スクリプトの失敗なし`, !page.errors.length, page.errors);
    await ctx.close();
  }

  /* ───── W5：検索が FishGate の中で完結する ───── */
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const { ctx, page } = await open(w, h, '/prep/mat/25-14');
    const at = `${w}px`, vid = await vidOf(page, 'ἄνθρωπος');
    await press(page, vid);
    if (w > 760) { await page.click(OPEN); await page.waitForSelector(WD + ' .cmp-use'); }   /* #930：用例を開くと、同じ面の中身が替わる */
    await runSel(page);
    await page.waitForSelector('#cmp-lookup .cmp-lk-r', { timeout: 60000 });
    await openCond(page);
    check(`W5 ${at}：結果・組み立てへの入口が画面の中にある`, await page.locator('#cmp-lookup .cmp-lk-r').count() > 0 && await page.locator('#cmp-lookup [data-lk="build"]').count() === 1);
    if (w > 760) check(`W5 ${at}：用例は語の詳細と入れ替わり、面は4つのまま（#930）`, (await areas(page)).map((x) => x.u).join() === 'side,read,dict,lookup');
    await shot(page, `w5-${w}`);
    check(`W5 ${at}：「最近」が開く`, await openFold(page, 'hist'));
    await lkClick(page, '[data-lk="build"]');
    check(`W5 ${at}：条件の組み立てが開く`, await page.locator('#cmp-lookup [data-lk="run-build"]').isVisible());
    const links = await page.evaluate(() => [...document.querySelectorAll('#cmp-root a[href]')].map((x) => x.getAttribute('href')).filter((x) => /\/search|\/word\//.test(x)));
    check(`W5 ${at}：Greekn・語ページへの送りが無い`, !links.length && !/Greekn/.test(await page.$eval('#cmp-lookup', (x) => x.textContent)), links);
    await page.click('#cmp-lookup [data-lk="build-off"]');
    await lkClick(page, '[data-lk="scope"][data-c="nt"]');   /* この箇所だけだと1節なので、別の節が出る範囲に広げる */
    await page.waitForFunction(() => document.querySelectorAll('#cmp-lookup [data-lk="peek"], #cmp-lookup [data-lk="open"]').length > 1, null, { timeout: 60000 }); await settle(page);
    if (w <= 760) {
      await page.locator('#cmp-lookup [data-lk="peek"]').nth(1).click();
      await page.click('#cmp-lookup [data-lk="read"]');
    } else await page.locator('#cmp-lookup [data-lk="open"]').nth(1).click();
    await page.waitForFunction(() => document.querySelector('.cmp-linkback')); await settle(page);
    check(`W5 ${at}：結果の節も /prep の中で開く`, /^\/prep\//.test(new URL(page.url()).pathname) && page.navs.every((x) => /^\/prep\//.test(x)), page.navs);
    if (w > 760) check(`W5 ${at}：結果の節を開いても、用例は4つ目の面に残る`, (await areas(page)).map((x) => x.u).join() === 'side,read,dict,lookup', await areas(page));
    await page.locator('.cmp-linkback').first().click(); await settle(page);
    const z = await page.evaluate(() => ({ path: location.pathname, sel: window.__compare.state.selVid }));
    check(`W5 ${at}：「← 戻る」で元の箇所と語へ`, z.path === '/prep/mat/25-14' && z.sel === vid, z);
    check(`W5 ${at}：スクリプトの失敗なし`, !page.errors.length, page.errors);
    await ctx.close();
  }

  /* ───── W6：箇所の移動・語義の無い語・旧約 ───── */
  {
    const { ctx, page } = await open(1440, 900, '/prep/mat/3-1-6');
    const vid = await vidOf(page, 'κηρύσσω');
    await press(page, vid); await page.click(OPEN); await page.waitForSelector(WD + ' .cmp-use');
    await page.click('.cmp-itab[data-itab="xref"]'); await settle(page);
    await page.waitForSelector('.cmp-pane[data-insp] [data-link="go"]:visible', { timeout: 20000 }).catch(() => {});
    const go = page.locator('.cmp-pane[data-insp] [data-link="go"]:visible').first();
    if (await go.count()) {
      await go.click(); await page.waitForFunction(() => document.querySelector('.cmp-linkback')); await settle(page);
      check('W6 箇所を移ると閉じる', await page.locator(WD).count() === 0);
      await page.locator('.cmp-linkback').first().click(); await settle(page);
      check('W6 戻ると、開いていた語の詳細ごと戻る', (await detail(page) || {}).v === vid, await detail(page));
    } else check('W6 並行箇所を開くボタンがある', false);
    /* 範囲のすべての語：空の画面・失敗を出さない */
    const vids = await page.evaluate(() => window.__compare.state.range.map((t) => t.verseId));
    const bad = [];
    for (const v of vids) {
      await page.evaluate((x) => window.__compare.selectToken(x), v);
      await page.waitForFunction(([s, x]) => { const b = document.querySelector(s + ' .cmp-body'); return b && b.dataset.v === x; }, [WD, v]).catch(() => bad.push(v));
      const t = await page.$eval(WD + ' .cmp-body', (b) => b.textContent);
      if (!t.trim() || /表示できません/.test(t)) bad.push(v);
    }
    check(`W6 どの語でも中身か断りが出る（${vids.length}語）`, !bad.length, bad);
    check('W6 スクリプトの失敗なし', !page.errors.length, page.errors);
    await ctx.close();
    const o = await open(1440, 900, '/prep/deu/1-1-3');
    check('W6 旧約：入口も面も無い', await o.page.locator('[data-word], ' + WD).count() === 0 && !o.page.errors.length, o.page.errors);
    await o.ctx.close();
  }

  /* ───── W7：見出しの節は左に固定、開いた語はその右 ───── */
  for (const [w, h] of [[390, 844], [320, 640]]) {   /* #941：PC の見出しは節・語を出さない（下で別に確かめる） */
    const { ctx, page } = await open(w, h, '/prep/mat/25-14');
    if (w <= 760) await openTab(page, 'dict'); else await page.click('.cmp-itab[data-itab="dict"]');
    await settle(page);
    /* 節の文字の場所（面の中での左・上）と、語の左端。PC で語の詳細を開くと右の面ごと幅が変わるので、面の左端から測る */
    const at = () => page.evaluate(() => {
      const el = document.querySelector('.cmp-pn-tgt'), r = document.createRange(), n = el.firstChild;
      r.setStart(n, 0); r.setEnd(n, n.data.trimEnd().length);
      const b = r.getBoundingClientRect(), g = el.querySelector('[lang="grc"]');
      return { t: el.textContent.trim(), x: b.left - el.closest('.cmp-pane, .cmp-pn').getBoundingClientRect().left, y: b.top, r: b.right, g: g ? g.getBoundingClientRect().left : null };
    });
    const same = (a, b) => Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.6;
    const none = await at();
    await page.click('.cmp-card.is-sense > .cmp-card-h'); await settle(page);
    const a = await at();
    await page.locator('.cmp-card.is-sense:not(.is-open) > .cmp-card-h').last().click(); await settle(page);
    const b = await at();
    await page.click(OPEN); await page.waitForSelector(WD + ' .cmp-use'); await settle(page);
    const c = await at();
    await page.click(WD + ' [data-word="close"]'); await settle(page);
    await page.click('.cmp-card.is-open > .cmp-card-h'); await settle(page);
    const z = await at();
    check(`W7 ${w}px：開いた語は節の右に出る`, none.t === '25:14' && none.g === null && [a, b, c].every((s) => /^25:14 \S+$/.test(s.t) && s.g >= s.r) && a.t !== b.t, { none, a, b, c });
    check(`W7 ${w}px：節の場所は、語を開く・替える・詳細を見る・閉じるのどれでも動かない`, z.t === '25:14' && [a, b, c, z].every((s) => same(s, none)), { none, a, b, c, z });
    await shot(page, `w7-${w}-closed`); await page.click('.cmp-card.is-sense > .cmp-card-h'); await settle(page); await shot(page, `w7-${w}-open`);
    await ctx.close();
  }

  for (const [w, h] of [[1440, 900], [1024, 768]]) {
    const { ctx, page } = await open(w, h, '/prep/mat/25-14');
    await page.click('.cmp-itab[data-itab="dict"]'); await settle(page);
    await page.click('.cmp-card.is-sense > .cmp-card-h'); await settle(page);
    check(`W7 ${w}px：PC の右の見出しに節・語を出さない（#941）`, (await page.textContent('.cmp-pn-tgt')).trim() === '' && /25:14/.test(await page.getAttribute('.cmp-pn-rec [data-pnrec]', 'aria-label')));
    await ctx.close();
  }

  await browser.close(); srv.close();
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
