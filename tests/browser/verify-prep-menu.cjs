#!/usr/bin/env node
/**
 * verify-prep-menu.cjs — FishGate 作業台の整理（キュー #647：メニューの重複解消＋分割初期値50:50＋見出し・タイトル）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（ログイン中）で確かめる。
 *   M1. 上部に常に出るのは、FishGate（ホーム）・箇所指定・集めたもの（件数）・書き出す・アイコンのメニューだけ（PC）。
 *       スマホは FishGate・箇所指定・書き出す・アイコン（集めたものは下部ナビ）。#660 で FishGate と書き出すを足した
 *   M2. 畳んだ操作（画面の並び・表示・ログイン状態・保存先・アカウント設定）がアイコンのメニューからすべて届く。Esc で閉じる。
 *       ホームは #660 から上部左の「FishGate」（メニューには重ねない）
 *   M3. 箇所名は画面の題（箇所指定）の1か所だけ：前／次のボタン・案内・右の面の見出し・集めたものの面に書名が出ない
 *   M4. 右の面のタブは［語義｜分布］。「集めたもの」の入口は箇所バーだけ
 *   M5. 訳文の操作（出し方・並べるもの・自分の訳文の取り込み）は「訳文」のメニュー1か所。ボタンに今の出し方が出る
 *   M6. 案内の行は閉じたら再表示しない。閉じる操作は面と同じ「×」（#660 から最初の案内は順路の案内。その後に自分の訳文の案内）
 *   M7. 分割の初期値は50:50。#646 までの既定値（0.55:0.45）が保存されていても50:50で開く。ドラッグで決めた比率はそのまま
 *   M8. ダッシュボード：アカウントは右上のアイコン1つ（メニューにアカウント設定）。ご利用中なら「ご利用の状態」の欄にボタンを重ねない
 *
 * 実行：node tests/browser/verify-prep-menu.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const SP = { width: 390, height: 844 };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());

  async function open(url, vp, storage) {
    const ctx = await browser.newContext({ viewport: vp });
    if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__seeded')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, storage);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    await page.goto(base + url);
    return { ctx, page };
  }
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(400));
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  /* 見えている要素（隠れたメニューの中は除く）の文字・操作 */
  const barVisible = (page) => page.evaluate(() => {
    const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
    const tools = [...document.querySelectorAll('#cmp-bar .cmp-bar-tools > *')].filter(vis).map((e) => e.dataset.act || e.className);
    const ctrls = [...document.querySelectorAll('#cmp-bar select, #cmp-bar button, #cmp-bar a')].filter(vis).map((e) => e.id || e.dataset.act || e.className);
    return { tools, ctrls };
  });
  /* 書名（ルカ）が見えている文字のうち、箇所指定のセレクト以外に出ている所 */
  const placeRepeats = (page) => page.evaluate(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest('select, script, style, #cmp-chips, #cmp-h1, #cmp-place') || !/ルカ/.test(n.textContent)) continue;   /* #727：箇所チップの列（残した箇所の一覧）は箇所名の重複に数えない。#833：画面に見えない大見出しも数えない */
      if (!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)) continue;
      out.push(el.className || el.tagName);
    }
    return out;
  });
  const cols = (page) => page.evaluate(() => (document.querySelector('#cmp-main').style.gridTemplateColumns.match(/[\d.]+fr/g) || []).join(' '));

  /* ───── PC：作業台 ───── */
  {
    const { ctx, page } = await open('/prep/luk/1-1-2', PC);
    await settle(page);
    await page.waitForFunction(() => document.querySelector('.cmp-side [data-side-act="rec"]'), null, { timeout: 10000 }).catch(() => {});
    const b = await barVisible(page);
    check('M1 PC：上部の右に常に出るのは「書き出す」とアイコンのメニューだけ（#660）', b.tools.join() === 'export,settings', JSON.stringify(b.tools));
    check('M1 PC：上部の操作は 箇所指定（前／箇所名／次）・中心命題（#942）・書き出す・メニューだけ（配置・表示・保存先・アカウントの常時表示なし）',
      b.ctrls.map((c) => (/^cmp-propb /.test(c) ? 'prop' : c)).join() === 'prev,place,next,prop,export,settings' && await page.locator('#cmp-bar select').count() === 0, JSON.stringify(b.ctrls));
    const rep = (await placeRepeats(page)).filter((c) => !/^SPAN$/.test(c));
    check('M3 PC：書名は箇所指定（箇所名のボタン）の1か所だけ（前／次・案内・右の面の見出しに出ない）', rep.length === 0, JSON.stringify(rep));
    const nav = await page.$$eval('#cmp-bar .cmp-nav', (bs) => bs.map((x) => ({ t: x.textContent.trim(), title: x.title })));
    check('M3 前／次のボタンは記号だけで、行き先は吹き出し（名前）にある', nav.length === 2 && nav[0].t === '‹' && nav[1].t === '›' && /前の範囲/.test(nav[0].title) && /次の範囲（ルカの福音書 1:3/.test(nav[1].title), JSON.stringify(nav));
    await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(page);
    check('M3 辞書の面は語の並びだけ（節の表示・見出しは無い。#918）', await page.$$eval('.cmp-pane[data-insp="1"] :is(.cmp-dict-ref, .cmp-dict-h, .cmp-dt)', (a) => a.length) === 0);
    const tabs = await page.$$eval('.cmp-pane[data-insp="1"] .cmp-itab', (bs) => bs.map((x) => x.textContent.trim() + (x.classList.contains('on') ? '*' : '')).join('|'));
    check('M4 右の面のタブは［比較｜関連｜辞書］（#901）', tabs === '比較|関連|辞書*', tabs);
    const segs = await page.$$eval('.cmp-pane[data-idx="0"] [role="tab"]', (bs) => bs.length);
    check('M4 中央の本文にはタブが無い（#901：比較は右の面。読むものはプルダウン）', segs === 0 && await page.$eval('.cmp-pane[data-idx="0"] .cmp-read-sel', (e) => e.value) === 'greek', String(segs));
    /* M2：アイコンのメニュー */
    await page.click('#cmp-bar [data-act="settings"]');
    await page.waitForTimeout(300);
    await shot(page, 'pc-menu');
    const m = await page.evaluate(() => {
      const p = document.querySelector('#cmp-settings');
      return {
        open: !p.hidden,
        home: (p.querySelector('.cmp-dash-link') || {}).getAttribute ? p.querySelector('.cmp-dash-link').getAttribute('href') : null,
        preset: [...document.querySelectorAll('#cmp-view #cmp-preset option')].map((o) => o.textContent),
        names: [...new Set([...document.querySelectorAll('#cmp-view input')].map((x) => x.name))].join(),
        inMenu: p.querySelectorAll('input, select, fieldset').length,
        acct: [...p.querySelectorAll('.cmp-ami')].map((x) => x.textContent).join('|'),
        target: p.querySelectorAll('select').length,
        acctHref: (p.querySelector('[data-acct-link]') || { getAttribute: () => '' }).getAttribute('href'),
        legends: [...document.querySelectorAll('#cmp-view legend')].map((l) => l.textContent),
      };
    });
    check('M2 ホーム（ダッシュボード）は左の面の一番上の FishGate にあり、メニューには重ねない（#660・#941）', m.open && m.home === null && await page.getAttribute('.cmp-side .cmp-brand', 'href') === '/prep/home', JSON.stringify(m));
    check('M2 本文の「表示」に画面の並びは無い（#901：3面で固定。左右の面は開閉のボタン）', m.preset.length === 0 && !m.legends.includes('画面の並び'), JSON.stringify(m.preset));
    check('M2 本文の「表示」は文字の大きさだけ（訳文の並べ方は「比較する翻訳」の中。#901。辞書に出す語は無い。#918）', m.names === 'cmp-fs' && m.legends.length === 1 && m.legends[0] === '文字の大きさ', m.legends.join());
    check('M2 人型のアイコンのメニューはアカウントの項目だけ（保存先・表示の設定なし。#771）', /アカウント設定reader@example\.com/.test(m.acct) && m.acct.split('|').length === 3 && m.inMenu === 0 && m.target === 0 && m.acctHref === '/account?return=' + encodeURIComponent('/prep/luk/1-1-2'), JSON.stringify({ acct: m.acct, inMenu: m.inMenu, href: m.acctHref }));
    await page.click('[data-act="view"]');
    check('M2 「表示」を開くとアカウントのメニューは閉じる', await page.evaluate(() => document.querySelector('#cmp-settings').hidden && !document.querySelector('#cmp-view').hidden));
    await shot(page, 'pc-view');
    await page.keyboard.press('Escape');
    await page.click('.cmp-pane[data-insp="1"] .cmp-panel-b'); await settle(page);
    check('M2 右の面を閉じると本文だけ', (await page.evaluate(() => window.__compare.visibleUnits().join())) === 'read');
    await page.click('[data-act="add-pane"]'); await settle(page);
    await page.click('#cmp-bar [data-act="settings"]');
    await page.keyboard.press('Escape');
    check('M2 Esc でメニューが閉じる', await page.$eval('#cmp-settings', (e) => e.hidden));
    await page.click('[data-act="view"]');
    await page.keyboard.press('Escape');
    check('M2 Esc で「表示」が閉じ、ボタンへ戻る', await page.evaluate(() => document.querySelector('#cmp-view').hidden && document.activeElement.dataset.act === 'view'));
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="cmp"]'); await settle(page);
    /* M5：比べるもののメニュー（#666：訳文の出し方の切り替えは外し、「訳文をすべて選ぶ」を置いた） */
    const tb = await page.$eval('.cmp-pane[data-unit="text"] .cmp-tmenu', (m) => '比較する翻訳（' + m.querySelectorAll('input[name="cmp-mat"]:checked, input[name="cmp-otmat"]:checked').length + '）');
    const visDens = await page.$$eval('.cmp-dens-b, [data-dens]', (bs) => bs.length);
    check('M5 比較のシートで選んでいるのは3つ（#941：開くボタンは無く、「比較」のタブから開く）。訳文の出し方の切り替えは無い（#666）', tb === '比較する翻訳（3）' && visDens === 0, JSON.stringify({ tb, visDens }));
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="text"] .cmp-itab[data-itab="cmp"]');
    const tm = await page.evaluate(() => { const m = document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu'); return { open: !m.hidden, dens: m.querySelectorAll('.cmp-dens-b, [data-dens]').length, all: m.querySelectorAll('[data-act="mats-all-tr"]').length, mats: m.querySelectorAll('input[name="cmp-mat"]').length, mgr: m.querySelectorAll('[data-act="mine-mgr"]').length }; });
    check('M5 比べるもののメニューに「訳文をすべて選ぶ」・比較する翻訳（出し方の切り替えも、取り込みの入口も無い。#771）', tm.open && tm.dens === 0 && tm.all === 1 && tm.mats >= 6 && tm.mgr === 0, JSON.stringify(tm));
    await page.click('.cmp-pane[data-unit="text"] .cmp-tmenu [data-act="mats-all-tr"]'); await settle(page);
    const tb2 = await page.$eval('.cmp-pane[data-unit="text"] .cmp-tmenu', (m) => '比較する翻訳（' + m.querySelectorAll('input[name="cmp-mat"]:checked, input[name="cmp-otmat"]:checked').length + '）');
    const trs = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr', (a) => a.length);
    /* #726：休眠の訳（Karl XII・RVR1909）は PC の一覧にも出さず、「訳文をすべて選ぶ」でも足さない（3訳＋原語＝4） */
    check('M5 「訳文をすべて選ぶ」で選んでいる数と本文も替わる', tb2 === '比較する翻訳（4）' && trs === 3, JSON.stringify({ tb2, trs }));
    for (const c of ['BUN']) { await page.uncheck(`.cmp-pane[data-unit="text"] .cmp-tmenu input[name="cmp-mat"][value="tr:${c}"]`); await settle(page); }
    await page.keyboard.press('Escape');
    /* M4：記録は右の欄のタブから（#771） */
    await openRecord(page); await settle(page);
    const co = await page.evaluate(() => ({ units: window.__compare.visibleUnits().join(), title: (document.querySelector('.cmp-pane[data-insp="1"] .cmp-itab.on') || {}).textContent, pressed: (document.querySelector('.cmp-itab[data-itab="collected"]') || { getAttribute: () => null }).getAttribute('aria-selected'), lead: (document.querySelector('.cmp-pane[data-insp="1"] .cmp-body') || {}).textContent }));
    check('M4 左の面の「記録」で右の欄に一覧が出て、タブはどれも選択状態にならない（#901）', co.units === 'read,collected' && co.title === undefined, JSON.stringify(co));
    check('M3 集めたものの面でも書名を繰り返さない', !!co.lead && !/ルカ/.test(co.lead), co.lead);
    /* M6：案内 */
    const h1 = await page.evaluate(() => ({ shown: !document.getElementById('cmp-hint').hidden, x: (document.querySelector('#cmp-hint .cmp-hint-x') || {}).textContent, cls: (document.querySelector('#cmp-hint .cmp-hint-x') || {}).className }));
    check('M6 案内の閉じる操作は面と同じ「×」', h1.shown && h1.x === '×' && /cmp-x/.test(h1.cls), JSON.stringify(h1));
    await page.click('#cmp-hint [data-hint="close"]');
    await page.reload(); await settle(page);
    /* #771：順路の案内を閉じると、もう何も出ない（取り込みの案内の帯は撤去） */
    const h2 = await page.evaluate(() => ({ shown: !document.getElementById('cmp-hint').hidden, t: document.getElementById('cmp-hint').textContent }));
    check('M6 順路の案内を閉じた後は、取り込みの案内も出ない', !h2.shown, JSON.stringify(h2));
    await page.reload(); await settle(page);
    check('M6 閉じた案内は開き直しても再表示しない', await page.evaluate(() => document.getElementById('cmp-hint').hidden && localStorage.getItem('prep_hint_flow_done_v1') === '1'));
    check('M1〜M6 PC：ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── M7：分割の初期値 ───── */
  {
    const { ctx, page } = await open('/prep/luk/1-1-2', PC);
    await settle(page);
    check('M7 初期は50:50', (await cols(page)) === '0.5fr 0.5fr', await cols(page));
    await ctx.close();
    const base647 = { uiv: 615, layout: '2h', panes: ['text', 'insp'], mats: ['greek', 'tr:JA1955', 'tr:WEB'] };
    const o = await open('/prep/luk/1-1-2', PC, { compare_config_v1: JSON.stringify(Object.assign({}, base647, { sizes: { '2h': { cols: [0.55, 0.45] } } })) });
    await settle(o.page);
    const saved = await o.page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).sizes);
    check('M7 #646 までの既定値（0.55:0.45）が保存されていても50:50で開き、端末の構成から旧既定値を外す', (await cols(o.page)) === '0.5fr 0.5fr' && !saved['2h'], JSON.stringify({ cols: await cols(o.page), saved }));
    await o.ctx.close();
    const d = await open('/prep/luk/1-1-2', PC, { compare_config_v1: JSON.stringify(Object.assign({}, base647, { sizes: { '2h': { cols: [0.62, 0.38] } } })) });
    await settle(d.page);
    check('M7 ドラッグで決めた比率（0.62:0.38）はそのまま', (await cols(d.page)) === '0.62fr 0.38fr', await cols(d.page));
    await d.ctx.close();
  }

  /* ───── スマホ：作業台 ───── */
  {
    const { ctx, page } = await open('/prep/luk/1-1-2', SP);
    await settle(page);
    const b = await barVisible(page);
    /* #723：スマホの上部バーは外した。箇所名はナビの上のピル、書き出す・アカウントはナビの行の丸い「…」の中へ */
    const dock = await page.evaluate(() => { const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden'; return { more: [...document.querySelectorAll('#cmp-dockl [data-act="settings"]')].filter(vis).length, place: [...document.querySelectorAll('#cmp-pn [data-act="place"]')].filter(vis).length }; });
    check('M1 スマホ：上部バーに操作は無く（#723）、箇所名はナビの上のピル、メニューはナビの行の丸い「…」1つ', b.tools.length === 0 && b.ctrls.length === 0 && dock.more === 1 && dock.place === 1, JSON.stringify({ b, dock }));
    await page.click('#cmp-dockl [data-act="settings"]');
    await page.waitForTimeout(300);
    await shot(page, 'sp-menu');
    const m = await page.evaluate(() => { const p = document.querySelector('#cmp-settings'); return { home: p.querySelectorAll('.cmp-dash-link').length, preset: p.querySelectorAll('#cmp-preset').length, items: [...p.querySelectorAll('.cmp-mlist > .cmp-mi .cmp-mi-t b')].map((x) => x.textContent).join(), acct: !!p.querySelector('#cmp-macct [data-acct-link]') && !p.querySelector('select') && !/保存先/.test(p.textContent), fs: p.querySelectorAll('.cmp-mlist > .cmp-mfs input[name="cmp-fs"]').length === 3, fsMat: document.querySelectorAll('.cmp-pane .cmp-tmenu input[name="cmp-fs"]').length }; });
    check('M2 スマホ：メニューは「…」の3項目と本文の文字の大きさ（#723。#775：書き出すは下部ナビへ移した。#725：文字の大きさは材料シートから「…」へ移した。#727：先頭に箇所チップの項目。#728：最初の1回の自動保存は撤廃したので、まだ残していない箇所では「この箇所を残す」。ホームは下部ナビにあるので重ねない・画面の並びは PC だけ）。アカウントの中にアカウント設定（保存先の選択と取り込みの入口は無い。#771）', m.home === 0 && m.preset === 0 && m.items === '本文の文字の大きさ,アカウント,使い方,FishGateについて' && m.acct && m.fs && m.fsMat === 0, JSON.stringify(m));
    const r = await page.evaluate(() => { const m = document.querySelector('#cmp-settings').getBoundingClientRect(); return { l: m.left, r: m.right, w: innerWidth }; });
    check('M2 スマホ：メニューが画面からはみ出さない', r.l >= 0 && r.r <= r.w, JSON.stringify(r));
    const rep = await placeRepeats(page);
    check('M3 スマホ：書名は箇所名（帯の左端、押すと箇所シート）の1か所だけ', rep.length === 1 && /^cmp-place-n/.test(rep[0]), JSON.stringify(rep));
    check('スマホ：ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── M8：ダッシュボード ───── */
  for (const [nm, vp] of [['PC', PC], ['スマホ', SP]]) {
    const { ctx, page } = await open('/prep/home', vp);
    await page.waitForFunction(() => !document.getElementById('dsh-in').hidden && !/確かめています/.test(document.getElementById('dsh-plan').textContent), null, { timeout: 20000 }).catch(() => {});
    const before = await page.evaluate(() => ({
      icon: !!document.querySelector('#dsh-acct:not([hidden]) #dsh-menu-b'),
      menuHidden: document.getElementById('dsh-menu').hidden,
      oldLink: !!document.getElementById('dsh-account'),
      planGo: !document.getElementById('dsh-plan-go').hidden,
      plan: document.getElementById('dsh-plan').textContent,
    }));
    check(`M8 ダッシュボード（${nm}）：右上はアカウントのアイコン1つ（文字のリンクを重ねない）`, before.icon && before.menuHidden && !before.oldLink, JSON.stringify(before));
    check(`M8 ダッシュボード（${nm}）：ご利用中なら「ご利用の状態」の欄にアカウント設定のボタンを重ねない`, /ご利用中/.test(before.plan) && !before.planGo, JSON.stringify(before));
    await page.click('#dsh-menu-b');
    const m = await page.evaluate(() => ({ open: !document.getElementById('dsh-menu').hidden, t: document.getElementById('dsh-menu').textContent, href: (document.querySelector('#dsh-mi-account') || { getAttribute: () => '' }).getAttribute('href') }));
    check(`M8 ダッシュボード（${nm}）：アイコンのメニューにログイン中のメールとアカウント設定`, m.open && /reader@example\.com/.test(m.t) && /アカウント設定/.test(m.t) && m.href === '/account?return=' + encodeURIComponent('/prep/home'), JSON.stringify(m));
    await shot(page, `dash-${nm}`);
    await page.keyboard.press('Escape');
    /* 検証用の模擬サーバーは「最近見た箇所」の取得（viewed_items の GET）に応じない（404。#647 の前から）。その読み込み失敗は除き、画面のエラーだけを見る */
    const errs = page.errors.filter((e) => !/Failed to load resource/.test(e));
    check(`M8 ダッシュボード（${nm}）：Esc で閉じる・エラーなし`, (await page.$eval('#dsh-menu', (e) => e.hidden)) && errs.length === 0, errs.join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} PASS`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
