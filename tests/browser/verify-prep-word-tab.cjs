#!/usr/bin/env node
/**
 * verify-prep-word-tab.cjs — 作業台（旧 /prep/compare）の単語クリックで語タブを自動表示し、閉じ方を明示する（キュー #616・UIUX-3）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（PC 幅・ログイン中）で確かめる。
 * 番号は #616 の受け入れ条件に対応する。
 *   AC1. ROM 1:1 の Παῦλος をクリック → 語タブで該当行が画面内に見え、展開している（分布・集めたものタブ・インスペクタを閉じた状態からも）。
 *        節の後ろの語（θεοῦ）でも該当行まで送られる。開いた直後に枠が一瞬点滅する
 *   AC2. 中央の構造面（文の構造で読む）の日本語の語をクリックしても同じ連動が起きる
 *   AC3. 語の情報（スクロールしない。#924 で上部の帯の代わり）の「×」で閉じられ、本文の選択枠も消える
 *   AC4. 訳文の箱をクリックしても選択が消える等の副作用がない（見た目もクリック不可）
 *   仕様3. 「1節を選ぶ」数字ボタンは押下状態が見え、辞書の見出しの節が連動する
 *
 * 実行：node tests/browser/verify-prep-word-tab.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { signInBrowser } = require('./lib/account-session.cjs');
const { openRecord } = require('./lib/open-mine.cjs');   /* #771：記録の入口は右の欄のタブ（スマホは下部ナビ） */
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const INSP = '.cmp-pane[data-insp="1"]';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(sameTabEntries(await chromium.launch()));

  async function open(url, conf, viewport = PC) {
    const ctx = await browser.newContext({ viewport });
    if (conf) await ctx.addInitScript((c) => { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem('compare_config_v1', c); sessionStorage.setItem('__seeded', '1'); } }, JSON.stringify(Object.assign({ uiv: 615 }, conf)));
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(350));
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  /* 語タブで、その語の行が展開して面の見える範囲にあるか */
  const cardState = (page, vid) => page.evaluate(([sel, v]) => {
    const p = document.querySelector(sel);
    if (!p) return { insp: false };
    const body = p.querySelector('.cmp-body');
    const card = body.querySelector(`.cmp-card[data-vid="${CSS.escape(v)}"]`);
    const br = body.getBoundingClientRect();
    const cr = card ? card.querySelector('.cmp-card-h').getBoundingClientRect() : null;   /* 開いた語の li は display:contents（#930） */
    return {
      insp: true, unit: p.dataset.unit, tab: (p.querySelector('.cmp-itab.on') || {}).dataset?.itab,
      open: !!card && card.classList.contains('is-open'),
      inView: !!cr && cr.top >= br.top - 1 && cr.top < br.bottom - 20,
      flash: !!card && card.classList.contains('cmp-flash'),
      bar: [...p.querySelectorAll('.cmp-card-x')].filter((b) => b.getClientRects().length).length,
    };
  }, [INSP, vid]);
  const tokOf = (page, verse, lemma) => page.evaluate(([v, l]) => {
    const t = window.__compare.state.range.find((x) => Number(x.verse) === v && (!l || x.lemma === l));
    return t ? { vid: t.verseId, tid: String(Number(t.tokenId)), text: t.text } : null;
  }, [verse, lemma]);

  /* ───── AC1 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-7', { layout: '2h', panes: ['text', 'insp'], insp: { tab: 'dist', dist: 'syntax' } });
    const paul = await tokOf(page, 1, 'Παῦλος');
    await page.click(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${paul.tid}"]`);
    await page.waitForTimeout(150);
    const fl = await cardState(page, paul.vid);
    await settle(page);
    const a = await cardState(page, paul.vid);
    check('AC1 ROM 1:1 Παῦλος：分布タブ表示中でも語タブに切り替わり、該当行が画面内で展開している', a.unit === 'dict' && a.tab === 'dict' && a.open && a.inView, JSON.stringify(a));
    const morph = await page.$eval('.cmp-card.is-open .cmp-card-m', (dl) => [...dl.querySelectorAll('dt')].filter((x) => x.textContent === '語形').map((x) => x.nextElementSibling.textContent).join());
    check('#760 新約の語の形態も項目は「／」で区切る', /^名詞／主格／男性／単数$/.test(morph), morph);
    check('AC1 開いた直後に枠が一瞬点滅する（点滅は1秒以内に消える）', fl.flash || a.flash, JSON.stringify({ fl: fl.flash, a: a.flash }));
    await page.waitForTimeout(1100);
    check('AC1 点滅は残らない', !(await cardState(page, paul.vid)).flash);
    await shot(page, 'ac1-paulos');
    /* 集めたものタブからも */
    await openRecord(page); await settle(page);   /* #647：「集めたもの」の入口は箇所バー */
    const v3 = await tokOf(page, 3);
    await page.click(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${v3.tid}"]`); await settle(page);
    const c = await cardState(page, v3.vid);
    check('AC1 集めたものタブ表示中でも語タブに切り替わり、別の節（1:3）の該当行が展開する', c.tab === 'dict' && c.open && c.inView, JSON.stringify(c));
    /* インスペクタを閉じた状態からも */
    await page.click(`${INSP} [data-act="col-x"]`); await settle(page);
    await page.click(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${paul.tid}"]`); await settle(page);
    const d = await cardState(page, paul.vid);
    check('AC1 インスペクタを閉じていても、語を押すと右に語タブが出て該当行が展開する', d.insp && d.tab === 'dict' && d.open && d.inView, JSON.stringify(d));
    check('AC1 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/rom/1-1-7', null, { width: 1400, height: 480 });
    const paul = await tokOf(page, 1, 'Παῦλος');
    /* 該当行まで送られる：語タブを一番下までスクロールしておき、節の先頭の語（Παῦλος）を押し直すと上へ戻って見える。
       続けて節の最後の語（θεοῦ）を押すと、その行まで送られる。#922 で辞書が短くなり 900px では全部見えるので、低い画面で開いて確かめる */
    const theou = await page.evaluate(() => { const r = window.__compare.state.range.filter((x) => Number(x.verse) === 1); const t = r[r.length - 1]; return { vid: t.verseId, tid: String(Number(t.tokenId)) }; });
    await page.setViewportSize({ width: PC.width, height: 340 }); await page.waitForTimeout(300);   /* #930 で並びがさらに短くなった */
    await page.click(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${theou.tid}"]`); await settle(page);
    const b = await cardState(page, theou.vid);
    const ov = await page.$eval(`${INSP} .cmp-body`, (x) => ({ over: x.scrollHeight > x.clientHeight + 50, top: x.scrollTop }));
    check('AC1 節の最後の語（θεοῦ）：該当行まで送られて展開している', b.open && b.inView && ov.over, JSON.stringify(b) + ' ' + JSON.stringify(ov));
    await page.$eval(`${INSP} .cmp-body`, (x) => { x.scrollTop = x.scrollHeight; });
    await page.click(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${paul.tid}"]`); await settle(page);
    const b2 = await cardState(page, paul.vid);
    check('AC1 語タブを下までスクロールした後でも、押した語（Παῦλος）の行まで戻って展開している', b2.open && b2.inView, JSON.stringify(b2));
    await ctx.close();
  }

  /* ───── AC2：中央の構造面（文の構造で読む）の日本語の語 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-7', { uiv: 901, rv: 666, layout: '2h', panes: ['read', 'insp'], read: 'da', insp: { tab: 'dist', dist: 'author' } });
    const da = '.cmp-pane[data-idx="0"]';
    const unit = await page.$eval(da, (p) => p.dataset.read || p.dataset.unit);   /* #666：旧単位 da は「文の構造を読む」（data-read="da"）に読み替わる */
    /* 構造面の日本語の語（ギリシャ語の語形ではなく日本語の読みを持つ語の要素）。1:1 以外の節の語を選ぶ */
    const pick = await page.evaluate((sel) => {
      const els = [...document.querySelectorAll(`${sel} [data-token-id]`)].filter((el) => /[぀-ヿ一-鿿]/.test(el.textContent) && !/[Ͱ-Ͽἀ-῿]/.test(el.textContent));
      const st = window.__compare.state;
      const el = els.find((e) => { const t = st.byTid.get(String(Number(e.dataset.tokenId))); return t && Number(t.verse) === 2; }) || els[0];
      if (!el) return null;
      el.setAttribute('data-pick', '1');
      const t = st.byTid.get(String(Number(el.dataset.tokenId)));
      return { vid: t.verseId, text: el.textContent.trim(), verse: t.verse };
    }, da);
    check('AC2 中央の面は文の構造で読む', unit === 'da' && !!pick, JSON.stringify({ unit, pick }));
    if (pick) {
      await page.click(`${da} [data-pick="1"]`); await settle(page);
      const a = await cardState(page, pick.vid);
      const frame = await page.evaluate((v) => document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-sel').length, pick.vid);
      check(`AC2 構造面の日本語の語「${pick.text}」（${pick.verse}節）→ 語タブで該当行が画面内で展開し、構造面に選択枠`, a.tab === 'dict' && a.open && a.inView && frame >= 1, JSON.stringify(a) + ' 枠=' + frame);
      await shot(page, 'ac2-da-word');
    }
    check('AC2 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── AC3・AC4・仕様3 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-7');
    const t = await tokOf(page, 2);
    check('AC3 何も選んでいないときは語の情報を出さない', (await cardState(page, t.vid)).bar === 0);
    await page.click(`.cmp-pane[data-idx="0"] .cmp-body [data-token-id="${t.tid}"]`); await settle(page);
    const a = await cardState(page, t.vid);
    check('AC3 開いた語の見出しはカード1枚だけにあり、閉じる「×」は1つ（#924：上部の帯は無い）', a.open && a.inView && a.bar === 1 && await page.locator('.cmp-wsel').count() === 0, JSON.stringify(a));
    /* 語の情報はスクロールしない：語タブの本文を下まで送っても見えている */
    await page.$eval(`${INSP} .cmp-body`, (b) => { b.scrollTop = b.scrollHeight; });
    const vis = await page.evaluate((sel) => { const p = document.querySelector(sel); const bar = p.querySelector('.cmp-card.is-open .cmp-card-x').getBoundingClientRect(); const pr = p.getBoundingClientRect(); return bar.top >= pr.top && bar.bottom <= pr.bottom && bar.height > 0; }, INSP);
    check('AC3 「×」は、語タブをスクロールしても見えている', vis);
    /* AC4：訳文の箱をクリックしても選択は変わらない（#901：1節ずつの訳文は右の「比較」） */
    await page.click(`${INSP} .cmp-itab[data-itab="cmp"]`); await settle(page);
    const before = await page.evaluate(() => ({ vid: window.__compare.state.selVid, v: window.__compare.state.selVerse, n: document.querySelectorAll('.cmp-sel').length }));
    const cur = await page.$eval('.cmp-pane[data-unit="text"] .cmp-tr[data-v="5"]', (el) => getComputedStyle(el).cursor);
    await page.click('.cmp-pane[data-unit="text"] .cmp-tr[data-v="5"] > .cmp-tr-tag'); await settle(page);   /* #925：箱の中央は対応する語句に当たることがあるので、行の名前を押す */
    const after = await page.evaluate(() => ({ vid: window.__compare.state.selVid, v: window.__compare.state.selVerse, n: document.querySelectorAll('.cmp-sel').length }));
    check('AC4 訳文の箱（1:5）をクリックしても選択・選択枠・節は変わらない', JSON.stringify(before) === JSON.stringify(after) && after.vid === t.vid, JSON.stringify({ before, after }));
    check('AC4 訳文の箱はクリック不可の見た目（カーソルが指にならない）', cur !== 'pointer', cur);
    await shot(page, 'ac3-bar');
    await page.click(`${INSP} .cmp-itab[data-itab="dict"]`); await settle(page);
    /* AC3：× */
    await page.click(`${INSP} .cmp-card.is-open .cmp-card-x`); await settle(page);
    const c = await page.evaluate(() => ({ vid: window.__compare.state.selVid, sel: document.querySelectorAll('#cmp-main .cmp-sel').length, open: document.querySelectorAll('.cmp-card.is-open').length, bar: ![...document.querySelectorAll('.cmp-card-b')].some((b) => b.getClientRects().length) }));
    check('AC3 「×」で閉じる：選択が外れ、本文側の枠・語の情報が消える', c.vid === null && c.sel === 0 && c.open === 0 && c.bar, JSON.stringify(c));
    /* 仕様3：「1節を選ぶ」数字ボタン */
    await page.click('.cmp-pane[data-idx="0"] .cmp-vh[data-v="4"]'); await settle(page);
    const v = await page.evaluate(() => ({
      pressed: [...document.querySelectorAll('.cmp-pane[data-idx="0"] .cmp-vh[aria-pressed="true"]')].map((b) => b.dataset.v).join(),
      shadow: getComputedStyle(document.querySelector('.cmp-pane[data-idx="0"] .cmp-vh[data-v="4"]')).boxShadow,
      words: (document.querySelector('.cmp-pane[data-insp="1"] .cmp-cards').getAttribute('aria-label') || '') + [...document.querySelectorAll('.cmp-pane[data-insp="1"] .cmp-card')].every((c) => c.dataset.vid.slice(6, 9) === '004'),
    }));
    check('仕様3 「1節を選ぶ」（4）：押下状態が見え（その節だけ aria-pressed。#941：番号に枠は付けず、節の薄い背景で分かる）、辞書の語が 4節 の語に替わる（#918：節の表示は出さない）', v.pressed === '4' && v.shadow === 'none' && v.words === '4節の語true', JSON.stringify(v));
    check('AC3/AC4 ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
