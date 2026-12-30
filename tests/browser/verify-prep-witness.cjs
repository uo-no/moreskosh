#!/usr/bin/env node
/**
 * verify-prep-witness.cjs — FishGate の「関連」の「背景と証言」（キュー #948）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers（CSP）を再現して配信し、Supabase は横取りして模擬する（lib/prep-export-mock.cjs。実プロジェクトには接続しない）。
 *   PC・スマホ幅：切り替えの3つ目・2つの見出し・節順→時代順・下訳の表示・「もっと見る」・全文（PC は「用例」の列（#944）、スマホはパネル）・
 *   戻っても箇所と選択が同じ・↗ と Cmd/Ctrl クリックの単独ページ・記録（書き出しに入る・記録済み）・PasteL で記録した抜粋と重ねない・材料の無い箇所・新しいタブが増えない
 *
 * 実行：node tests/browser/verify-prep-witness.cjs（SHOTS=<dir> で画面のスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage } = require('./lib/prep-export-mock.cjs');
require('../../public/app/pastel/pastel-index.js');
require('../../public/app/pastel/pastel-collection.js');
const index = require('../../public/assets/data/pastel/index.json');

const SHOTS = process.env.SHOTS || '';
const T = { timeout: 30000 };
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined || ok ? '' : '  — ' + JSON.stringify(detail)}`); };

/* 画面と同じ部品で、出るはずの並びを作る（マタイ11章） */
const P = globalThis.PastelIndex;
const want = ['josephus', 'fathers'].map((lane) => P.fold(P.find(index, 'MAT', 11).filter((e) => e.lane === lane))
  .sort((a, b) => Math.min(...a.verses) - Math.min(...b.verses) || a.order - b.order || (a.id < b.id ? -1 : 1)).map((e) => e.id));

const PC = { viewport: { width: 1400, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, mobile: true };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  for (const [label, opt] of [['PC', PC], ['スマホ', PHONE]]) {
    const n = (s) => `${label}：${s}`;
    const mob = !!opt.mobile;
    const root = mob ? '.cmp-pn-c .cmp-pane[data-unit="xref"]' : '.cmp-pane[data-unit="xref"]';
    const full = mob ? '.cmp-pn-c .cmp-pane[data-unit="witness"]' : '.cmp-pane[data-unit="witness"]';
    const openRel = async (page) => {
      if (mob) await page.click('.cmp-pn-b[data-pn="xref"]', T);
      else await page.click('.cmp-itab[data-itab="xref"]', T);
      await page.waitForSelector(`${root} .cmp-relsw [data-side="bg"]`, T);
    };
    const db = newDb();
    const page = await newPage(browser, db, opt);
    await page.goto(`${base}/prep/MAT/11`);
    await openRel(page);
    const tabs = await page.$$eval(mob ? '.cmp-pn-b' : '.cmp-itab[data-itab]', (l) => l.map((x) => x.textContent.trim()));
    check(n('タブは比較・関連・辞書のまま（新しいタブは無い）'), JSON.stringify(tabs) === '["比較","関連","辞書"]', tabs);
    const sw = await page.$$eval(`${root} .cmp-relsw-b`, (l) => l.map((x) => x.textContent.trim()));
    check(n('切り替えの3つ目が「背景と証言 n件」'), sw.length === 3 && sw[2] === `背景と証言 ${want[0].length + want[1].length}件`, sw);
    await page.click(`${root} [data-side="bg"]`, T);
    const lanes = () => page.$$eval(`${root} .cmp-wit-lane`, (l) => l.filter((x) => x.offsetParent).map((x) => ({ t: x.querySelector('h3').textContent, ids: [...x.querySelectorAll('[data-wit="open"]')].map((b) => b.dataset.id) })));
    let got = await lanes();
    check(n('見出しは「同時代・背景」「後代の読み」に分かれ、混ざらない'), got.length === 2 && got[0].t.startsWith('同時代・背景') && got[1].t.startsWith('後代の読み') && got[0].ids.every((i) => want[0].includes(i)) && got[1].ids.every((i) => want[1].includes(i)), got);
    check(n('各見出しは5件まで畳む・節順→時代順'), JSON.stringify(got[1].ids) === JSON.stringify(want[1].slice(0, 5)) && JSON.stringify(got[0].ids) === JSON.stringify(want[0].slice(0, 5)), got);
    const rows = await page.$$eval(`${root} .cmp-wit-lane .cmp-link-i`, (l) => l.map((x) => x.textContent));
    check(n('各行に出典（著者『作品』）と「未確認の下訳」'), rows.every((t) => /『.+』/.test(t) && t.includes('未確認の下訳') && /節/.test(t)), rows.slice(0, 2));
    const over = await page.evaluate((s) => { const b = document.querySelector(s + ' .cmp-body'); return b.scrollWidth - b.clientWidth; }, root);
    check(n('横にはみ出さない'), over <= 0, over);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-list.png`) });
    await page.click(`${root} [data-wit="more"][data-lane="later"]`, T);
    await page.waitForFunction(([s, k]) => document.querySelectorAll(s + ' .cmp-wit-lane[data-lane="later"] [data-wit="open"]').length === k, [root, want[1].length], T);
    check(n('「もっと見る」で全部出て、側は切り替わらない'), (await lanes())[1].ids.join() === want[1].join());

    /* 節を選んでから全文を開いて戻る */
    const id = want[1][6];
    const verseSel = () => page.evaluate(() => [...document.querySelectorAll('.cmp-vsel, .cmp-sel')].map((x) => x.textContent.slice(0, 20)).join('|'));
    const place = await page.evaluate(() => location.pathname);
    const before = await verseSel();
    await page.click(`${root} [data-wit="open"][data-id="${id}"]`, T);
    await page.waitForSelector(`${full} [data-wit="rec"]:not([disabled])`, T);
    const text = await page.textContent(full);
    check(n(mob ? '全文はパネル（シート）の中に開く' : '全文は「用例」の列に開き、関連の列は残る'), mob ? !(await page.$(root)) : !!(await page.$('.cmp-pane[data-col="look"][data-unit="witness"]')) && !!(await page.$(root)) && (await page.textContent(`${full} .cmp-itab`)) === '背景と証言');
    check(n('全文に出典・区分・下訳の表示と訳文'), text.includes('後代の読み') && text.includes('未確認の下訳') && /出典 /.test(text) && /CC BY-SA 4\.0/.test(text) && (await page.textContent(`${full} .cmp-wit-text`)).length > 20, text.slice(0, 200));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${label}-full.png`) });

    await page.click(`${full} [data-wit="rec"]`, T);
    await page.waitForFunction((s) => document.querySelector(s + ' [data-wit="rec"]').textContent === '記録済み', full, T);
    const rec = db.records.filter((r) => r.kind === 'pastel');
    check(n('記録は PasteL と同じ形の1行（kind＝pastel・抜粋ID・状態つきの訳文）'), rec.length === 1 && rec[0].citation === id && rec[0].book === 'MAT' && rec[0].chapter === 11 && rec[0].verse >= 1 && rec[0].body.startsWith('【未確認の下訳】'), rec);

    await page.click(mob ? `${full} [data-word="close"]` : `${full} [data-act="col-x"]`, T);
    await page.waitForSelector(`${root} [data-wit="open"][data-id="${id}"]`, T);
    check(n('戻ると同じ箇所・同じ側・「もっと見る」のまま・選択も同じ'), (await page.evaluate(() => location.pathname)) === place && (await verseSel()) === before && (await lanes())[1].ids.length === want[1].length);
    check(n('戻ると開いた行に焦点がある'), await page.evaluate((i) => !!document.activeElement && document.activeElement.dataset.id === i, id));

    /* 書き出し（#935）に入る */
    await page.click(mob ? '#cmp-mnav [data-pnav="export"]' : '#cmp-bar [data-act="export"]', T).catch(() => {});
    if (mob && !(await page.$('#cmp-export:not([hidden])'))) { await page.click('.cmp-pn-b[data-pn="xref"]', T); await page.click('#cmp-mnav [data-pnav="export"]', T); }
    await page.waitForSelector('#cmp-pex [data-pex-foot]', T);
    const ex = await page.$$eval('#cmp-pex .cmp-pex-k', (l) => l.map((x) => x.textContent));
    check(n('書き出し一覧に「PasteL の引用」が1件'), ex.filter((t) => t.startsWith('PasteL の引用')).length === 1, ex);
    check(n('ページのエラーなし'), !page.errors.length, page.errors);
    await page.context().close();

    /* 開き方の選択肢：右端の ↗ と Cmd/Ctrl クリック＝新しいタブの単独ページ */
    const db4 = newDb();
    const p4 = await newPage(browser, db4, opt);
    await p4.goto(`${base}/prep/MAT/11`);
    await openRel(p4);
    await p4.click(`${root} [data-side="bg"]`, T);
    const first = want[1][0];
    const item = `${root} [data-wit-item="${first}"]`;
    const links = await p4.$$eval(`${item} a`, (l) => l.map((a) => [a.getAttribute('href'), a.target]));
    check(n('1件に本体と ↗ の2つ。行き先は同じ単独ページ'), links.length === 2 && links[0][0] === links[1][0] && links[1][1] === '_blank' && links[0][0] === `/prep/MAT/11#open=wit&id=${first}`, links);
    const [pop] = await Promise.all([p4.context().waitForEvent('page', T), p4.click(`${item} [data-wit-tab]`, T)]);
    await pop.waitForSelector('.cmp-root.is-solo .cmp-pane[data-unit="witness"] [data-wit="rec"]:not([disabled])', T);
    const solo = await pop.evaluate(() => ({ t: document.querySelector('#cmp-bar, .cmp-bar') && getComputedStyle(document.querySelector('.cmp-bar')).display, panes: document.querySelectorAll('.cmp-pane').length, close: document.querySelectorAll('[data-word="close"]').length, url: location.pathname + location.hash, title: document.title, text: document.querySelector('.cmp-wit-text').textContent.length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    check(n('↗＝新しいタブに全文だけの単独ページ'), solo.panes === 1 && solo.close === 0 && solo.t === 'none' && solo.text > 20 && solo.over <= 0 && solo.url === `/prep/MAT/11#open=wit&id=${first}` && solo.title.startsWith('背景と証言'), solo);
    check(n('元のタブは一覧のまま'), !(await p4.$(full)));
    if (SHOTS) await pop.screenshot({ path: path.join(SHOTS, `${label}-solo.png`) });
    await pop.click('[data-wit="rec"]', T);
    await pop.waitForFunction(() => document.querySelector('[data-wit="rec"]').textContent === '記録済み', null, T);
    check(n('単独ページでも記録できる'), db4.records.length === 1 && db4.records[0].citation === first);
    await pop.reload();
    await pop.waitForSelector('.cmp-pane[data-unit="witness"] .cmp-wit-text', T);
    check(n('単独ページは再読み込みしても同じ'), (await pop.evaluate(() => location.hash)) === `#open=wit&id=${first}` && !!(await pop.$('.cmp-root.is-solo')));
    await pop.close();
    if (!mob) {
      const [pop2] = await Promise.all([p4.context().waitForEvent('page', T), p4.click(`${item} [data-wit="open"]`, { modifiers: ['ControlOrMeta'] })]);
      await pop2.waitForSelector('.cmp-root.is-solo .cmp-wit-text', T);
      check(n('Cmd/Ctrl クリックも新しいタブ'), !(await p4.$(full)));
      await pop2.close();
    }
    check(n('ページのエラーなし（単独ページ）'), !p4.errors.length, p4.errors);
    await p4.context().close();

    /* /pastel で先に記録した抜粋（節が違っても）は「記録済み」 */
    const db2 = newDb({ records: [{ id: 'p1', kind: 'pastel', book: 'MAT', chapter: 11, verse: 30, citation: want[1][0], body: '【未確認の下訳】\n…', created_at: '2026-12-01T00:00:00Z' }] });
    const p2 = await newPage(browser, db2, opt);
    await p2.goto(`${base}/prep/MAT/11`);
    await openRel(p2);
    await p2.click(`${root} [data-side="bg"]`, T);
    await p2.click(`${root} [data-wit="open"][data-id="${want[1][0]}"]`, T);
    await p2.waitForFunction((s) => { const b = document.querySelector(s + ' [data-wit="rec"]'); return b && b.textContent === '記録済み' && b.disabled; }, full, T);
    check(n('PasteL で記録した抜粋は「記録済み」で、重ねて保存しない'), db2.records.length === 1);
    if (!mob) {
      await p2.keyboard.press('Tab');
      await p2.focus(`${full} .cmp-body`);
      await p2.keyboard.press('Escape');
      check(n('Esc では閉じない（列を閉じるのは×。#944）'), !!(await p2.$(full)));
      await p2.click(`${full} [data-act="col-x"]`, T);
      check(n('×で列ごと閉じ、「取り消す」で全文が戻る'), !(await p2.$(full)) && !(await p2.$('.cmp-pane[data-col="look"]')));
      await p2.click('.cmp-toast-b', T);
      await p2.waitForSelector(`${full} .cmp-wit-text`, T);
      await p2.click(`${root} [data-wit="open"][data-id="${want[1][0]}"]`, T);
      await p2.click('.cmp-itab[data-itab="dict"]', T);
      check(n('右のタブを替えても全文の列は残る'), !!(await p2.$(full)));
    }
    await p2.context().close();

    /* #953：記録は範囲ごと。抜粋の節が範囲の手前から始まるときも、範囲の中の節に付く */
    const db5 = newDb();
    const p5 = await newPage(browser, db5, opt);
    await p5.goto(`${base}/prep/MAT/11/13-19`);
    await openRel(p5);
    await p5.click(`${root} [data-side="bg"]`, T);
    await p5.click(`${root} [data-wit="open"][data-id="PL-T1-0063"]`, T);   /* 節 12・14・15 */
    await p5.click(`${full} [data-wit="rec"]:not([disabled])`, T);
    await p5.waitForFunction((s) => document.querySelector(s + ' [data-wit="rec"]').textContent === '記録済み', full, T);
    const r5 = db5.records[0];
    check(n('範囲の中の節に付き、作った範囲（13–19節）が入る'), db5.records.length === 1 && r5.verse === 14 && r5.place_from === 13 && r5.place_to === 19, db5.records);
    await p5.goto(`${base}/prep/MAT/11`);
    await openRel(p5);
    await p5.click(`${root} [data-side="bg"]`, T);
    await p5.click(`${root} [data-wit="open"][data-id="PL-T1-0063"]`, T);
    await p5.waitForSelector(`${full} [data-wit="rec"]:not([disabled])`, T);
    check(n('別の範囲（章全体）では「記録する」のまま'), (await p5.textContent(`${full} [data-wit="rec"]`)) === '記録する');
    await p5.context().close();

    /* 旧約：全文は開ける（PC は、ほかの中身では出ない「用例」の列に） */
    const p6 = await newPage(browser, newDb(), opt);
    await p6.goto(`${base}/prep/DEU/6`);
    await openRel(p6);
    await p6.click(`${root} [data-side="bg"]`, T);
    await p6.click(`${root} [data-wit="open"]`, T);
    await p6.waitForSelector(`${full} .cmp-wit-text`, T);
    check(n('旧約でも全文が開く'), !!(await p6.$(`${full} .cmp-wit-text`)));
    if (!mob) {
      await p6.click(`${full} [data-act="col-x"]`, T);
      check(n('旧約：閉じると「用例」の列は残らない'), !(await p6.$('.cmp-pane[data-col="look"]')) && !!(await p6.$(root)));
    }
    check(n('ページのエラーなし（旧約）'), !p6.errors.length, p6.errors);
    await p6.context().close();

    if (!mob) {
      /* #944：列表示。関連を独立した列にしても、本文を閉じても、背景と証言が見える */
      const p7 = await newPage(browser, newDb(), opt);
      await p7.goto(`${base}/prep/MAT/11`);
      await openRel(p7);
      await p7.click(`${root} [data-side="bg"]`, T);
      await p7.click('.cmp-pane[data-col="insp"] [data-act="col-add"]', T);
      await p7.click('.cmp-colm [data-v="xref"]', T);
      const rel = '.cmp-pane[data-col="xref"]';
      await p7.waitForSelector(`${rel} .cmp-wit-lane [data-wit="open"]`, T);
      check(n('列表示：関連の列に「背景と証言」が見える'), await p7.isVisible(`${rel} .cmp-wit-lane`));
      await p7.click(`${rel} [data-wit="open"]`, T);
      await p7.waitForSelector(`${full} [data-wit="rec"]:not([disabled])`, T);
      const cols = await p7.$$eval('.cmp-pane[data-col]', (l) => l.map((x) => x.dataset.col));
      check(n('列表示：本文・タブ・関連・全文の4列が並び、横にはみ出さない'), cols.length === 4 && cols.includes('look') && cols.includes('xref'), cols);
      if (SHOTS) await p7.screenshot({ path: path.join(SHOTS, `${label}-cols.png`) });
      await p7.click('.cmp-pane[data-col="read"] [data-act="col-x"]', T);
      check(n('列表示：本文を閉じても関連と全文が残る'), await p7.isVisible(`${rel} .cmp-wit-lane`) && await p7.isVisible(`${full} .cmp-wit-text`));
      check(n('ページのエラーなし（列表示）'), !p7.errors.length, p7.errors);
      await p7.context().close();
    }

    /* 材料の無い箇所 */
    const p3 = await newPage(browser, newDb(), opt);
    await p3.goto(`${base}/prep/DEU/3/1-5`);
    await openRel(p3);
    const none = await p3.$eval(`${root} [data-side="bg"]`, (b) => ({ t: b.textContent, d: b.disabled, lanes: b.closest('.cmp-body').querySelectorAll('.cmp-wit-lane').length }));
    check(n('材料の無い箇所は「背景と証言 0件」で押せず、区画も出ない'), none.t === '背景と証言 0件' && none.d && none.lanes === 0, none);
    check(n('ページのエラーなし（材料の無い箇所）'), !p3.errors.length, p3.errors);
    await p3.context().close();
  }
  await browser.close();
  srv.close();
  console.log(fail ? `\n${fail} 件 FAIL` : '\nすべて PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
