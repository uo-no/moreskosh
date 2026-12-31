#!/usr/bin/env node
/**
 * verify-prep-import-review.cjs — FishGate 取り込み確認の整理（キュー #697）のブラウザ検証（作業台の「自分の訳文」の取り込み）
 * #708 以降、入力は「入れる／直す」で開く入力のポップアップの中で行う（研究画面の面は表示だけ）。
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   A. 旧約のアプリコピー：申命記6:1–25 の新改訳アプリ型コピーを貼ると、訳名欄に「新改訳2017」、要約に箇所と節数、取り込まない行2行。
 *      主ボタンは「確認して取り込む」1つ。確認画面は要約だけで「このまま保存」（修正ボタンは出ない）。保存後は申命記6章に25節が並ぶ。
 *   B. ESV アプリ型の旧約コピー（Deuteronomy 6:4-6）も箇所と訳名が読める。
 *   C. 訳名を手で入れた後は、貼っても自動の訳名で上書きしない（要約もその訳名で出る）。
 *   D. 貼り方の説明は折りたたみ「貼り方」の中（文面は残る）。端末内保存の注意文は貼り付け画面に1回、確認画面では繰り返さない。
 *   E. スマホ幅：節数が合わない貼り付け（24個のかたまり）は1節ずつの確認で始まり、初期表示に修正ボタンが並ばない。
 *      「直す」で5つの操作が出て、節の欠け・合節・1節の割れ・2節の混入・余分な行の5つの崩れをそれぞれ直せる。進捗と節番号は割り振りに追随する。
 *      カーソルが無いときの「ここで分ける」は現行の案内文。一覧表示に切り替えられ、保存ボタンはスクロール位置によらず見える。保存の中身を確かめる。
 *   F. PC 幅：合わない貼り付けは一覧で始まり、行ごとの「直す」で開く。保存ボタンはスクロール位置によらず見える。
 *   貼った本文はどこへも送らない（外部への取得なし）。pageerror なし。
 * 本文は形の確認用の試し文（訳文は収めない）。
 *
 * 実行：node tests/browser/verify-prep-import-review.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, COLLECTED_READ, HIGHLIGHTS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');

const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
/* #708：入力（貼り付け・確認・修正）は入力のポップアップの中。研究画面の面（LANE）は表示だけ */
const MINE = '#cmp-mpop';
const LANE = '.cmp-pane[data-view="mine"]';
const MARK = '試し文';
const vt = (v) => `試し文の${v}節。`;
const DEU_OK = '"' + Array.from({ length: 25 }, (_, i) => vt(i + 1)).join('\n') + '"\n申命記 6章1～25節\n聖書 新改訳2017©2017新日本聖書刊行会';
/* 崩れの5つ：3節の欠け・7–8節の合節・10節の割れ・14節と15節の混入・20節の後の余分な行（24個のかたまり） */
const BROKEN = [];
for (let v = 1; v <= 25; v++) {
  if (v === 3 || v === 8 || v === 15) continue;
  if (v === 7) { BROKEN.push(vt(7) + vt(8)); continue; }
  if (v === 10) { BROKEN.push('試し文の10節の前半、', '試し文の10節の後半。'); continue; }
  if (v === 14) { BROKEN.push(vt(14) + vt(15)); continue; }
  BROKEN.push(vt(v));
  if (v === 20) BROKEN.push('余分な行の試し文');
}
const DEU_BROKEN = '"' + BROKEN.join('\n') + '"\n申命記 6章1～25節\n聖書 新改訳2017©2017新日本聖書刊行会';
/* #926：参考に出る口語訳（アプリ収録の 1955年版） */
const KG = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/translations/JA1955/DEU/6.json'), 'utf8')).verses;
/* かたまりの下の参考の中身（節番号と本文）と、手元の訳との見た目の違い */
const refOf = (pg, sel) => pg.evaluate((s) => {
  const box = document.querySelector(s);
  const el = box && box.querySelector('.cmp-mine-ref');
  if (!el) return null;
  const mine = box.querySelector('.cmp-mine-rv-x, .cmp-mine-rv-t');
  const a = getComputedStyle(el);
  const b = getComputedStyle(mine);
  return {
    t: (el.querySelector('.cmp-mine-ref-t') || {}).textContent || '',
    v: [...el.querySelectorAll('.cmp-mine-ref-v')].map((p) => [p.querySelector('.cmp-mine-ref-n').textContent, p.textContent.slice(p.querySelector('.cmp-mine-ref-n').textContent.length)]),
    seen: el.getClientRects().length > 0,
    apart: a.backgroundColor !== b.backgroundColor && a.color !== b.color,
  };
}, sel);
const isRef = (r, ...vs) => !!r && r.seen && r.apart && r.t === '参考：口語訳' && JSON.stringify(r.v) === JSON.stringify(vs.map((v) => [String(v), KG[String(v)]]));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const errors = [];
  const external = [];
  const carried = [];
  const watch = (pg) => {
    pg.on('pageerror', (e) => errors.push(e.message));
    pg.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(base) && !COLLECTED_READ.test(u) && !HIGHLIGHTS_READ.test(u) && !VIEWED_WRITE.test(u) && !PLACES.test(u) && !ACCESS_CHECK.test(u) && !/\/rest\/v1\/(red_edition_access|rpc\/has_red_edition_access)/.test(u)) external.push(u);
      let d = u; try { d = decodeURIComponent(u); } catch (_) { /* そのまま */ }
      if ((r.postData() || '').includes(MARK) || d.includes(MARK)) carried.push(u);
    });
    pg.on('dialog', (d) => d.accept());
  };
  const settle = (pg) => pg.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => pg.waitForTimeout(300));
  const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name), fullPage: false }); };
  async function openPaste(pg, ref) {
    await pg.goto(`${base}${placeUrl(ref)}`);
    await settle(pg);
    /* 入口は本文の節の後（PC）か、翻訳を選ぶシートの中（スマホ）の「手元の訳を持ち込む」（#919・#901） */
    await pg.evaluate(() => {
      if (!document.querySelector('[data-mine="pop"], [data-act="mats-import"]')) document.querySelector('.cmp-pane [data-act="mats-open"]').click();   /* #966：PC のシートは「翻訳を追加」で開く */
      (document.querySelector('[data-mine="pop"]') || document.querySelector('[data-act="mats-import"]')).click();
    });
    await pg.waitForSelector(`${MINE} textarea.cmp-mine-in`, { timeout: 10000 });
  }
  const store = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('compare_texts_v2') || '{}'));
  const mode = (pg) => pg.$eval(`${MINE} .cmp-mine-rv`, (r) => r.dataset.mode);
  const fixBtns = (pg) => pg.$$eval(`${MINE} .cmp-mine-fixops button`, (bs) => bs.map((b) => b.textContent));

  /* ───── PC 幅 ───── */
  const pc = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await pc.newPage();
  watch(page);
  await page.goto(base + '/prep/deu/6');
  await page.evaluate(() => localStorage.removeItem('compare_texts_v2'));
  await openPaste(page, 'DEU.6');

  /* D：貼り方の説明は折りたたみ */
  const ed = await page.evaluate((M) => {
    const d = document.querySelector(`${M} .cmp-mine-how`);
    return { closed: d && !d.open, inside: d ? d.textContent : '', guide: [...document.querySelectorAll(`${M} .cmp-mine-ed > .cmp-mine-guide`)].map((p) => p.textContent), notes: document.querySelectorAll(`${M} .cmp-mine-ed .cmp-mine-note`).length };
  }, MINE);
  check('D 貼り方の説明は1行の案内＋折りたたみ「貼り方」（2段落の文面は中に残る）', ed.closed && ed.guide.length === 1 && ed.inside.includes('1節＝1行で、行の先頭に節番号') && ed.inside.includes('bible.com の共有（末尾に URL）'), JSON.stringify(ed).slice(0, 200));
  check('D 端末内保存の注意文は貼り付け画面に1回', ed.notes === 1, String(ed.notes));

  /* A：申命記6:1–25 の新改訳アプリ型 */
  await page.fill(`${MINE} textarea.cmp-mine-in`, DEU_OK);
  const pa = await page.evaluate((M) => ({
    label: document.querySelector(`${M} .cmp-mine-label`).value,
    sum: document.querySelector(`${M} .cmp-mine-sum`).textContent,
    btns: [...document.querySelectorAll(`${M} .cmp-mine-ed .cmp-mine-act button`)].filter((b) => !b.hidden).map((b) => b.textContent),
  }), MINE);
  check('A 訳名欄に「新改訳2017」が入る', pa.label === '新改訳2017', pa.label);
  check('A 要約：「新改訳2017・申命記6:1–25・25節として読み取りました。取り込まない行2行。」', pa.sum === '新改訳2017・申命記6:1–25・25節として読み取りました。取り込まない行2行。', pa.sum);
  check('A 主ボタンは「確認して取り込む」1つ', JSON.stringify(pa.btns) === '["確認して取り込む"]', JSON.stringify(pa.btns));
  await shot(page, '1-paste-summary-pc.png');
  await page.click(`${MINE} [data-mine="import"]`);
  await page.waitForSelector(`${MINE} .cmp-mine-rv`);
  const ra = await page.evaluate((M) => ({
    mode: document.querySelector(`${M} .cmp-mine-rv`).dataset.mode,
    sum: document.querySelector(`${M} .cmp-mine-rv-sum`).textContent,
    drop: [...document.querySelectorAll(`${M} .cmp-mine-drop li`)].map((l) => l.textContent),
    dropBeforeActions: (() => { const d = document.querySelector(`${M} .cmp-mine-drop`); const a = document.querySelector(`${M} .cmp-mine-rv-main`); return !!(d && a && (d.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)); })(),
    start: !!document.querySelector(`${M} .cmp-mine-start`),
    main: [...document.querySelectorAll(`${M} .cmp-mine-rv-main button`)].map((b) => b.textContent),
    ops: document.querySelectorAll(`${M} [data-mine^="rv-gap"], ${M} [data-mine="rv-drop"]`).length,
    notes: document.querySelectorAll(`${M} .cmp-mine-rv .cmp-mine-note`).length,
  }), MINE);
  check('A 確認画面：要約だけ（訳名・箇所 申命記 6章 1–25節・節数・保存先）', ra.mode === 'sum' && ra.sum.includes('申命記 6章 1–25節') && ra.sum.includes('25節の範囲に、かたまり25個') && ra.sum.includes('この端末のブラウザだけ') && ra.sum.includes('25節が範囲とぴったり'), ra.sum);
  check('A 取り込まない行（参照行と権利の一文）は要約の直下の折りたたみ', JSON.stringify(ra.drop) === JSON.stringify(['申命記 6章1～25節', '聖書 新改訳2017©2017新日本聖書刊行会']) && ra.dropBeforeActions, JSON.stringify(ra.drop));
  check('A 箇所が読めたので開始節の入力は出さない', !ra.start);
  check('A 主ボタン「このまま保存」・副ボタン（確かめる）。修正ボタンは出ない', ra.main[0] === 'このまま保存' && ra.main.includes('一覧で確かめる') && ra.ops === 0, JSON.stringify(ra.main));
  check('D 確認画面では端末内保存の注意文を繰り返さない', ra.notes === 0, String(ra.notes));
  await shot(page, '2-review-summary-pc.png');
  await page.click(`${MINE} [data-mine="rv-save"]`);
  await page.waitForTimeout(300);
  const st = await store(page);
  const e = st['DEU.6'] && st['DEU.6'].entries.find((x) => x.label === '新改訳2017');
  check('A 保存：申命記6章に「新改訳2017」として25節（権利の一文は保存しない）', e && Object.keys(e.verses).length === 25 && e.verses['1'] === vt(1) && e.verses['25'] === vt(25) && !JSON.stringify(st).includes('刊行会'), e ? Object.keys(e.verses).length : 'none');
  const lane = await page.$$eval(`.cmp-mine-t[data-v]`, (xs) => xs.map((x) => [x.dataset.v, x.textContent]));
  check('A 保存後：25節がその訳として並ぶ', lane.length === 25 && lane[5][0] === '6' && lane[5][1].endsWith(vt(6)), JSON.stringify(lane.slice(0, 2)));

  /* B：ESV アプリ型の旧約 */
  /* 保存の後もポップアップは開いたまま、続けて別の訳を貼れる（貼り付け欄は空） */
  await page.fill(`${MINE} textarea.cmp-mine-in`, 'Deuteronomy 6:4-6\nThe Greatest Commandment\n[4] Verse four 試し文. [5] Verse five 試し文.\n[6] Verse six 試し文.\nESV');
  const pb = await page.evaluate((M) => ({ label: document.querySelector(`${M} .cmp-mine-label`).value, sum: document.querySelector(`${M} .cmp-mine-sum`).textContent }), MINE);
  check('B ESV アプリ型の旧約：訳名 ESV・箇所 申命記6:4–6・3節', pb.label === 'ESV' && pb.sum === 'ESV・申命記6:4–6・3節として読み取りました。取り込まない行3行。', JSON.stringify(pb));

  /* C：訳名を手で入れた後は上書きしない */
  await page.fill(`${MINE} textarea.cmp-mine-in`, '');
  await page.fill(`${MINE} .cmp-mine-label`, '私の訳名');
  await page.fill(`${MINE} textarea.cmp-mine-in`, DEU_OK);
  const pc2 = await page.evaluate((M) => ({ label: document.querySelector(`${M} .cmp-mine-label`).value, sum: document.querySelector(`${M} .cmp-mine-sum`).textContent }), MINE);
  check('C 手で入れた訳名は自動判定で上書きされない（要約もその訳名）', pc2.label === '私の訳名' && pc2.sum.startsWith('私の訳名・申命記6:1–25'), JSON.stringify(pc2));

  /* F：PC 幅の一覧（合わない貼り付け） */
  await page.fill(`${MINE} textarea.cmp-mine-in`, DEU_BROKEN);
  await page.click(`${MINE} [data-mine="import"]`);
  await page.waitForSelector(`${MINE} .cmp-mine-rv`);
  const f0 = await page.evaluate((M) => ({
    mode: document.querySelector(`${M} .cmp-mine-rv`).dataset.mode,
    fit: document.querySelector(`${M} .cmp-mine-fit`).textContent,
    rows: document.querySelectorAll(`${M} .cmp-mine-rows li`).length,
    fixes: document.querySelectorAll(`${M} .cmp-mine-rows [data-mine="rv-fix"]`).length,
    ops: document.querySelectorAll(`${M} .cmp-mine-fixops`).length,
    tas: document.querySelectorAll(`${M} .cmp-mine-rv-t`).length,
  }), MINE);
  check('F PC：合わないときは一覧で始まり「範囲は25節、かたまりは24個です」', f0.mode === 'list' && f0.fit.startsWith('範囲は25節、かたまりは24個です。') && f0.rows === 24, JSON.stringify(f0));
  check('F PC：行ごとに「直す」だけ（5つの操作・書き換え欄は閉じている）', f0.fixes === 24 && f0.ops === 0 && f0.tas === 0, JSON.stringify(f0));
  const r0 = await refOf(page, `${MINE} .cmp-mine-rows li[data-i="0"]`);
  const nref = await page.$$eval(`${MINE} .cmp-mine-rows .cmp-mine-ref`, (xs) => xs.length);
  check('G PC 一覧：行ごとに同じ節の口語訳が参考として並び、手元の訳と見分けられる', isRef(r0, 1) && nref === 24, JSON.stringify([nref, r0]).slice(0, 200));
  await page.click(`${MINE} .cmp-mine-rows li[data-i="2"] [data-mine="rv-fix"]`);
  await page.waitForTimeout(100);
  const f1 = await fixBtns(page);
  check('F PC：「直す」で5つの操作が出る', JSON.stringify(f1) === JSON.stringify(['前に1節空ける', '次の節も含める', '次とつなぐ', 'ここで分ける', '除く']), JSON.stringify(f1));
  const barVis = async (pg) => pg.evaluate((M) => {
    const b = document.querySelector(`${M} .cmp-mine-rv-bar`);
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, hit: !!(hit && b.contains(hit)) };
  }, MINE);
  await page.$eval(`${MINE} .cmp-mine-rows li[data-i="0"]`, (li) => li.scrollIntoView({ block: 'start' }));
  const bv1 = await barVis(page);
  await page.$eval(`${MINE} .cmp-mine-rows li[data-i="12"]`, (li) => li.scrollIntoView({ block: 'center' }));
  const bv2 = await barVis(page);
  check('F PC：保存ボタンはスクロール位置によらず見える（一覧の先頭・中ほど）', bv1.hit && bv2.hit && bv1.bottom <= bv1.vh && bv2.bottom <= bv2.vh, JSON.stringify([bv1, bv2]));
  await shot(page, '6-list-pc.png');
  await page.click(`${MINE} [data-mine="rv-back"]`);
  await page.waitForTimeout(150);
  await pc.close();

  /* ───── スマホ幅 ───── */
  const mc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  const mp = await mc.newPage();
  watch(mp);
  await mp.goto(base + '/prep/deu/6');
  await mp.evaluate(() => localStorage.removeItem('compare_texts_v2'));
  await openPaste(mp, 'DEU.6');
  await mp.fill(`${MINE} textarea.cmp-mine-in`, DEU_OK);
  await shot(mp, '1-paste-summary-mobile.png');
  await mp.fill(`${MINE} textarea.cmp-mine-in`, DEU_BROKEN);
  const ms = await mp.$eval(`${MINE} .cmp-mine-sum`, (p) => p.textContent);
  check('E 要約：合わないときは「範囲は25節、かたまりは24個です」', ms === '新改訳2017・申命記6:1–25を読み取りました。範囲は25節、かたまりは24個です。取り込まない行2行。', ms);
  await mp.click(`${MINE} [data-mine="import"]`);
  await mp.waitForSelector(`${MINE} .cmp-mine-rv`);
  const step = () => mp.evaluate((M) => {
    const s = document.querySelector(`${M} .cmp-mine-step`);
    if (!s) return null;
    return {
      i: Number(s.dataset.i), p: s.querySelector('.cmp-mine-step-p').textContent, v: s.querySelector('.cmp-mine-rv-v').textContent,
      text: (s.querySelector('textarea') || {}).value ?? (s.querySelector('.cmp-mine-rv-x') || {}).textContent,
      ta: !!s.querySelector('textarea'), ops: s.querySelectorAll('.cmp-mine-fixops button').length,
      btns: [...s.querySelectorAll('.cmp-mine-step-nav button')].map((b) => b.textContent),
    };
  }, MINE);
  const s0 = await step();
  check('E スマホ：1節ずつの確認で始まる（1/24・1節・本文は表示だけ・修正ボタンは並ばない）', (await mode(mp)) === 'step' && s0.p === '1/24' && s0.v === '1節' && s0.text === vt(1) && !s0.ta && s0.ops === 0 && JSON.stringify(s0.btns) === JSON.stringify(['← 前へ', '直す', '合っている、次へ']), JSON.stringify(s0));
  const ov = await mp.evaluate(() => document.documentElement.scrollWidth);
  check('E スマホ：横にはみ出さない', ov <= 391, String(ov));
  await shot(mp, '3-step-mobile.png');
  await mp.waitForSelector(`${MINE} .cmp-mine-step .cmp-mine-ref-v`);
  const m1 = await refOf(mp, `${MINE} .cmp-mine-step`);
  check('G スマホ 1節ずつ：同じ節の口語訳が参考として見え、手元の訳と見分けられる', isRef(m1, 1), JSON.stringify(m1).slice(0, 200));
  const next = async () => { await mp.click(`${MINE} [data-mine="rv-next"]`); await mp.waitForTimeout(60); };
  const fix = async () => { await mp.click(`${MINE} .cmp-mine-step [data-mine="rv-fix"]`); await mp.waitForTimeout(80); };
  const op = async (act) => { const s = await step(); await mp.click(`${MINE} .cmp-mine-step [data-mine="${act}"][data-i="${s.i}"]`); await mp.waitForTimeout(80); };
  const goTo = async (i) => { for (let k = 0; k < 40; k++) { const s = await step(); if (s.i === i) return s; await next(); } return step(); };
  await next();
  await mp.click(`${MINE} [data-mine="rv-prev"]`); await mp.waitForTimeout(60);
  const back0 = await step();
  check('E スマホ：前に戻れる', back0.i === 0 && back0.p === '1/24', JSON.stringify(back0));
  /* 1. 節の欠け（3節）：3つ目のかたまり（4節の本文）で「前に1節空ける」 */
  const s2 = await goTo(2);
  await fix();
  const s2f = await step();
  check('E 「直す」で本文が書き換えられる欄になり、5つの操作が出る', s2f.ta && s2f.ops === 5 && JSON.stringify(await fixBtns(mp)) === JSON.stringify(['前に1節空ける', '次の節も含める', '次とつなぐ', 'ここで分ける', '除く']), JSON.stringify(s2f));
  await shot(mp, '4-fix-open-mobile.png');
  check('G 「直す」を開いても参考は残る（書き換え欄には入らない）', isRef(await refOf(mp, `${MINE} .cmp-mine-step`), 3) && s2f.text === vt(4), s2f.text);
  await op('rv-gap+');
  const s2g = await step();
  check('G 割り振りを直すと参考の節も追随する（3節→4節）', isRef(await refOf(mp, `${MINE} .cmp-mine-step`), 4));
  check('E 1. 節の欠け：「前に1節空ける」で 4節（前の1節は空ける）。同じかたまりに留まる', s2.v === '3節' && s2g.i === 2 && s2g.p === '3/24' && s2g.v === '4節（前の1節は空ける）' && s2g.text === vt(4), JSON.stringify(s2g));
  const s2c = await step();
  check('E 「直す」を開いたままなら条件つきの「空きを詰める」も出る', (await fixBtns(mp)).includes('空きを詰める') && s2c.ops === 6, JSON.stringify(await fixBtns(mp)));
  /* 2. 合節（7–8節） */
  const s5 = await goTo(5);
  await fix();
  await op('rv-n+');
  const s5g = await step();
  check('E 2. 合節：「次の節も含める」で 7–8節。続く節番号も送られる', s5.v === '7節' && s5g.v === '7–8節' && s5g.text === vt(7) + vt(8) && (await fixBtns(mp)).includes('含めるのを1節減らす'), JSON.stringify(s5g));
  check('G 合節は2節分の参考が並ぶ（7・8節）', isRef(await refOf(mp, `${MINE} .cmp-mine-step`), 7, 8));
  await next();
  const s6 = await step();
  check('E 合節の後の節番号が追随する（9節）', s6.v === '9節' && s6.text === vt(9), JSON.stringify(s6));
  /* 3. 1節の割れ（10節） */
  const s7 = await goTo(7);
  await fix();
  await op('rv-join');
  const s7j = await step();
  /* 「次とつなぐ」は #575 のまま、つないだかたまりが次のかたまりの節も占める（10–11節）。1節に戻すのは「含めるのを1節減らす」 */
  await op('rv-n-');
  const s7g = await step();
  check('E 3. 1節の割れ：「次とつなぐ」（10–11節）→「含めるのを1節減らす」で 10節が1つに。進捗は 8/23', s7.v === '10節' && s7j.v === '10–11節' && s7g.v === '10節' && s7g.p === '8/23' && s7g.text === '試し文の10節の前半、\n試し文の10節の後半。', JSON.stringify([s7j.v, s7g]));
  /* 4. 2節の混入（14節と15節）：カーソルが無いときは現行の案内文 → カーソルを置いて「ここで分ける」 */
  const s11 = await goTo(11);
  await fix();
  await mp.$eval(`${MINE} .cmp-mine-step textarea`, (ta) => { ta.focus(); ta.setSelectionRange(0, 0); });
  await op('rv-split');
  const nocur = await mp.$eval(`${MINE} .cmp-mine-rv > .cmp-mine-msg`, (p) => p.textContent);
  check('E 「ここで分ける」：カーソルが無いときは現行の案内文（直すは開いたまま）', nocur === '分ける位置に、本文の中のカーソルを置いてから押してください。' && (await step()).ta, nocur);
  await mp.$eval(`${MINE} .cmp-mine-step textarea`, (ta) => { const at = ta.value.indexOf('。') + 1; ta.focus(); ta.setSelectionRange(at, at); });
  await op('rv-split');
  const s11g = await step();
  check('E 4. 2節の混入：カーソルの位置で「ここで分ける」→ 14節と15節。進捗は 12/24', s11.v === '14節' && s11g.v === '14節' && s11g.text === vt(14) && s11g.p === '12/24', JSON.stringify(s11g));
  await next();
  const s12 = await step();
  check('E 分けた後半は 15節', s12.v === '15節' && s12.text === vt(15), JSON.stringify(s12));
  /* 5. 余分な行（20節の後） */
  const s18 = await goTo(18);
  await fix();
  await op('rv-drop');
  const s18g = await step();
  check('E 5. 余分な行：「除く」で次のかたまり（21節）に留まる。進捗は 19/23', s18.text === '余分な行の試し文' && s18.v === '21節' && s18g.i === 18 && s18g.v === '21節' && s18g.text === vt(21) && s18g.p === '19/23' && !s18g.ta, JSON.stringify(s18g));
  const last = await goTo(22);
  check('E 最後の節：「合っている、保存へ」', last.v === '25節' && last.btns[2] === '合っている、保存へ', JSON.stringify(last));
  /* 一覧表示への切り替え・保存ボタンの固定 */
  await mp.click(`${MINE} .cmp-mine-rv-sub [data-mine="rv-mode-list"]`);
  await mp.waitForTimeout(100);
  const lv = await mp.evaluate((M) => ({ mode: document.querySelector(`${M} .cmp-mine-rv`).dataset.mode, rows: [...document.querySelectorAll(`${M} .cmp-mine-rows li .cmp-mine-rv-v`)].map((x) => x.textContent), ops: document.querySelectorAll(`${M} .cmp-mine-fixops`).length }), MINE);
  check('E 一覧表示に切り替えられる（5ボタン常時表示ではなく行ごとの「直す」）', lv.mode === 'list' && lv.rows.length === 23 && lv.rows[2] === '4節（前の1節は空ける）' && lv.rows[5] === '7–8節' && lv.rows[22] === '25節' && lv.ops === 0, JSON.stringify(lv));
  await mp.$eval(`${MINE} .cmp-mine-rows li[data-i="0"]`, (li) => li.scrollIntoView({ block: 'start' }));
  const mb1 = await barVis(mp);
  await mp.$eval(`${MINE} .cmp-mine-rows li[data-i="11"]`, (li) => li.scrollIntoView({ block: 'center' }));
  const mb2 = await barVis(mp);
  await shot(mp, '5-list-mobile.png');
  check('E スマホ：一覧でも保存ボタンはスクロール位置によらず見える（下部ナビに隠れない）', mb1.hit && mb2.hit, JSON.stringify([mb1, mb2]));
  await mp.click(`${MINE} .cmp-mine-rv-bar [data-mine="rv-mode-step"]`);
  await mp.waitForTimeout(80);
  check('E 一覧から1節ずつに戻れる', (await mode(mp)) === 'step');
  await goTo(22);
  await next();
  const sumEnd = await mp.evaluate((M) => ({ mode: document.querySelector(`${M} .cmp-mine-rv`).dataset.mode, main: [...document.querySelectorAll(`${M} .cmp-mine-rv-main button`)].map((b) => b.textContent) }), MINE);
  check('E 最後の節の次は要約と保存', sumEnd.mode === 'sum' && sumEnd.main[0] === 'この割り振りで保存', JSON.stringify(sumEnd));
  await mp.click(`${MINE} [data-mine="rv-save"]`);
  await mp.waitForTimeout(300);
  const ms2 = await store(mp);
  const me = ms2['DEU.6'] && ms2['DEU.6'].entries.find((x) => x.label === '新改訳2017');
  const want = {};
  for (let v = 1; v <= 25; v++) if (v !== 3 && v !== 8) want[v] = v === 7 ? vt(7) + vt(8) : v === 10 ? '試し文の10節の前半、\n試し文の10節の後半。' : vt(v);
  check('E 保存：欠けた3節は無し・7–8節は合節（spans）・10節は1つ・14節と15節は別・余分な行は無い', me && JSON.stringify(me.verses) === JSON.stringify(want) && JSON.stringify(me.spans) === '{"7":8}', me ? JSON.stringify(me.spans) : 'none');
  check('G 保存されるのは手元の訳だけ（参考の口語訳は端末のどこにも入らない）', await mp.evaluate((ks) => Object.keys(localStorage).every((k) => ks.every((t) => !String(localStorage.getItem(k)).includes(t))), [KG['1'], KG['4'], KG['25']]) && me.label === '新改訳2017' && ms2['DEU.6'].entries.length === 1);
  await mc.close();

  check('貼った本文を運ぶ取得が無い', carried.length === 0, carried.join(' '));
  check('外部への取得が無い', external.length === 0, external.slice(0, 5).join(' '));
  check('pageerror なし', errors.length === 0, errors.join(' / '));
  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} PASS / ${failed.length} FAIL`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
