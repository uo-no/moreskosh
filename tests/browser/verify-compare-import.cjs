#!/usr/bin/env node
/**
 * verify-compare-import.cjs — 持ち込みテキストのレーン（キュー #575）のブラウザ検証（作業台＝旧 /prep/compare の「自分の訳文」の面）
 *
 * public/ を本番の _redirects・_headers の再現で配信し（tests/browser/lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   A：新改訳アプリのコピー（引用符・1節1行・末尾の参照行・権利の一文）→ 確認画面 → 保存。訳名の既定値は権利の一文から。権利の一文は保存しない
 *   B：ESV アプリのコピー（先頭の参照行・見出し・[n]）を別の章を開いたまま貼る → その章に保存し「その箇所を開く」で移れる
 *   C：bible.com の共有（URL で箇所と訳）→ 範囲のかたまりのまま保存（合節の表示）／カーソル位置で境目を置いて2節に分けて保存
 *   #587：C の文字数による割り振り（段階1＝端末内の実測の記録、段階2＝口語訳1955の割合）、確定した割り振りの文字数の記録（数字だけ）
 *   手動：印の無い文 → 開始節の指定・節を空ける・合節・つなぐ・除く → 保存（合節は spans に入る）
 *   #550：節番号つきの行は従来どおり確認画面なしで保存。「確かめてから取り込む」で確認画面にもできる。貼り直しに戻ると貼った文が残る
 *   #595：旧約の箇所（自分の訳文のレーンだけ）、bible.com の共有の旧約を物差し（compare-ruler の節ごとの文字数）で割り振る
 *   保存は端末内だけ（再読み込みで残る・貼った本文を運ぶ取得が無い・外部への取得が無い）。モバイル幅で確認画面が横にはみ出さない
 * 本文は形の確認用の試し文（訳文は収めない）。
 *
 * 実行：node tests/browser/verify-compare-import.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { signInBrowser, COLLECTED_READ, HIGHLIGHTS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');
const fs = require('fs');
const path = require('path');
const RULER = path.join(__dirname, '..', '..', 'public', 'assets', 'data', 'compare-ruler');
const ruler = (code, book) => JSON.parse(fs.readFileSync(path.join(RULER, code, `${book}.json`), 'utf8'));
/* 物差しの文字数に合わせた試し文（節ごとに、n 文字で文末が句点）。境目が物差しどおりに割れるかを確かめる */
const fillJa = (n, i) => ('試し文' + 'あ'.repeat(Math.max(0, n - 5)) + i).slice(0, Math.max(2, n - 1)) + '。';
const fillEn = (n, i) => ('Test' + 'x'.repeat(Math.max(0, n - 6)) + i).slice(0, Math.max(2, n - 1)) + '.';

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const MARK = '試し文';
/* #708：取り込み・管理（貼る・確認・比較セット）は入力のポップアップの中。研究画面の面は表示だけ
   （新約は本文の面の取り込んだ訳の行、旧約は「自分の訳文」の面 data-view="mine"） */
const MINE = '#cmp-mpop';

const SAMPLE_A = '"二節の試し文。\n三節の試し文。"\nコリント人への手紙 第二　5章2～3節\n聖書 新改訳2017©2017新日本聖書刊行会';
const SAMPLE_B = 'Matthew 1:1-3\nThe Genealogy of Jesus Christ\n[1] Verse one 試し文.\n[2] Verse two 試し文, [3] and verse three 試し文.';
const SAMPLE_C1 = '「一節の試し文。二節の試し文。」\n‪ペテロの第一の手紙 2:1-2‬ 口語訳\n\nhttps://bible.com/bible/1820/1pe.2.1-2.口語訳';
const SAMPLE_C2 = '「一節の別の試し文。二節の別の試し文。」\n‪ペトロの手紙一 2:1-2‬ 新共同訳\n\nhttps://bible.com/bible/1819/1pe.2.1-2.新共同訳';
const SAMPLE_PLAIN = '一つ目の段落の試し文。文が二つある。\n二つ目の試し文。\n三つ目の試し文。\n見出しのような余計な行';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  /* /prep はログインが必要（#588）：この検証の context はすべてログイン中で開く（Supabase への通信は起きない） */
  const browser = signInBrowser(await chromium.launch());
  const PC = { width: 1400, height: 900 };

  const ctx = await browser.newContext({ viewport: PC });
  const page = await ctx.newPage();
  const errors = [];
  const carried = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fetched = [];
  page.on('request', (r) => {
    const u = r.url();
    fetched.push(u);
    if (!u.startsWith(base) && !COLLECTED_READ.test(u) && !HIGHLIGHTS_READ.test(u) && !VIEWED_WRITE.test(u) && !PLACES.test(u) && !ACCESS_CHECK.test(u)) external.push(u);  /* 集めたもの（#589）の読み込みは除く（何も送らない GET。貼った本文を運ばないことは carried が別に見る） */
    let d = u; try { d = decodeURIComponent(u); } catch (_) { /* そのまま */ }
    if ((r.postData() || '').includes(MARK) || d.includes(MARK)) carried.push(u);
  });
  page.on('dialog', (d) => d.accept());
  const settle = () => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(250));
  async function openRef(ref) {
    await page.goto(`${base}${placeUrl(ref)}`);
    await settle();
    await ensureOpen(page);
  }
  /* 入力のポップアップを開く（開いていなければ）。面に「入れる／直す」があればそれ、無ければ本文の面のメニューから */
  async function ensureOpen(pg) {
    if (await pg.$(`${MINE}:not([hidden])`)) return;
    const b = await pg.$('.cmp-pane [data-mine="pop"]');
    if (b) await b.click(); else await openMgrMenu(pg);
    await pg.waitForSelector(`${MINE}:not([hidden]) textarea.cmp-mine-in`, { timeout: 10000 });
  }
  /* 別の訳を貼る（旧「別の訳を取り込む」と同じく、訳名欄を空にして自動の訳名を受ける） */
  async function newPaste(pg = page) {
    await ensureOpen(pg);
    await pg.$eval(`${MINE} .cmp-mine-ed .cmp-mine-label`, (el) => { el.value = ''; el.dataset.auto = 'on'; });
  }
  /* #603 追加仕様：取り込み・管理の入口は本文の面のメニュー（材料の段）にある */
  async function openMgrMenu(pg) {
    if (await pg.$eval('.cmp-pane[data-unit="text"] .cmp-tmenu', (m) => m.hidden)) {
      /* #723：スマホの比較（1節ずつのページ送り）ではピルの材料ボタンを出さず、各ページの見出しの「比べるもの ▾」から開く */
      await pg.waitForFunction(() => innerWidth > 760 || document.querySelector('.cmp-pane[data-unit="text"] .cmp-body.cmp-paged'), null, { timeout: 3000 }).catch(() => {});   /* ページ送りは読み込みの直後に組む */
      if (await pg.$eval('.cmp-pane[data-unit="text"] .cmp-tmenu-b', (b) => b.hidden || !b.getClientRects().length)) await pg.evaluate(() => ((l) => l.find((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1; }) || l[0])([...document.querySelectorAll('.cmp-pane[data-unit="text"] [data-act="mats-open"]')]).click());
      else await pg.click('.cmp-pane[data-unit="text"] .cmp-tmenu-b');
    }
    await pg.click('.cmp-pane[data-unit="text"] .cmp-tmenu [data-act="mine-mgr"]');
  }
  const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('compare_texts_v2') || '{}'));
  /* #697：確認画面は要約・1節ずつ・一覧の3つの見せ方。行を読むときは一覧に切り替える（本文は表示だけ、「直す」を開いた行は textarea） */
  const toList = async (pg = page) => { if (!(await pg.$(`${MINE} .cmp-mine-rv[data-mode="list"]`))) { await pg.click(`${MINE} [data-mine="rv-mode-list"]`); await pg.waitForTimeout(80); } };
  const rvRows = async () => { await toList(); return page.$$eval(`${MINE} .cmp-mine-rows li`, (lis) => lis.map((li) => [li.querySelector('.cmp-mine-rv-v').textContent, li.querySelector('textarea') ? li.querySelector('textarea').value : li.querySelector('.cmp-mine-rv-x').textContent])); };
  /* 修正の操作：一覧でその行の「直す」を開いてから押す */
  const openFix = async (i, pg = page) => { await toList(pg); if (!(await pg.$(`${MINE} .cmp-mine-rows li.is-fix[data-i="${i}"]`))) { await pg.click(`${MINE} .cmp-mine-rows li[data-i="${i}"] [data-mine="rv-fix"]`); await pg.waitForTimeout(80); } };
  const rvOp = async (act, i) => { await openFix(i); await page.click(`${MINE} [data-mine="${act}"][data-i="${i}"]`); await page.waitForTimeout(100); };
  const rvFill = async (i, text) => { await openFix(i); await page.fill(`${MINE} .cmp-mine-rv-t[data-i="${i}"]`, text); };
  /* 研究画面の表示（訳名の札は除く） */
  const laneRows = (label) => page.$$eval(`.cmp-pane[data-view="mine"] .cmp-mine-t${label ? `[data-label="${label}"]` : ''}, .cmp-pane[data-unit="text"] .cmp-mine-t${label ? `[data-label="${label}"]` : ''}`,
    (els) => els.map((el) => { const c = el.cloneNode(true); c.querySelectorAll('.cmp-tr-tag').forEach((t) => t.remove()); return [el.dataset.v, c.textContent]; }));
  async function paste(text, { label } = {}) {
    await newPaste();
    await page.fill(`${MINE} textarea.cmp-mine-in`, text);
    if (label != null) await page.fill(`${MINE} .cmp-mine-label`, label);
  }
  const msg = () => page.$eval(`${MINE} .cmp-mine-msg`, (p) => p.textContent);

  /* ───── A ───── */
  await page.goto(base + '/prep/2co/5-1-4');
  await page.evaluate(() => localStorage.removeItem('compare_texts_v2'));
  await openRef('2CO.5.1-4');
  await paste(SAMPLE_A);
  const labA = await page.$eval(`${MINE} .cmp-mine-label`, (el) => el.value);
  check('A 訳名の既定値が権利の一文から入る（新改訳2017）', labA === '新改訳2017', labA);
  await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
  const rvA = await page.evaluate((M) => ({ guide: document.querySelector(`${M} .cmp-mine-rv .cmp-mine-rv-sum`).textContent, drop: [...document.querySelectorAll(`${M} .cmp-mine-drop li`)].map((l) => l.textContent), mode: document.querySelector(`${M} .cmp-mine-rv`).dataset.mode, save: (document.querySelector(`${M} [data-mine="rv-save"]`) || {}).textContent }), MINE);
  check('#697 A 節数が範囲とぴったりなら要約から「このまま保存」（修正ボタンは出ていない）', rvA.mode === 'sum' && rvA.save === 'このまま保存' && !(await page.$(`${MINE} [data-mine="rv-gap+"]`)), JSON.stringify(rvA));
  const rowsA = await rvRows();
  check('A 確認画面：形・保存先（2コリント 5章 2–3節）を出す', rvA.guide.includes('新改訳アプリのコピー') && rvA.guide.includes('コリント人への手紙 第二 5章 2–3節'), rvA.guide);
  check('A 確認画面：1行＝1節で 2節・3節に割り振る', JSON.stringify(rowsA) === JSON.stringify([['2節', '二節の試し文。'], ['3節', '三節の試し文。']]), JSON.stringify(rowsA));
  check('A 確認画面：参照行と権利の一文は「取り込まない行」', rvA.drop.length === 2 && rvA.drop[1].includes('©'), rvA.drop.join(' / '));
  await page.click(`${MINE} [data-mine="rv-save"]`); await page.waitForTimeout(200);
  const laneA = await laneRows();
  check('A 保存後：節ごとに並ぶ（1・4節は未入力）', JSON.stringify(laneA) === JSON.stringify([['1', '（未入力）'], ['2', '二節の試し文。'], ['3', '三節の試し文。'], ['4', '（未入力）']]), JSON.stringify(laneA));
  const alignA = await page.evaluate((M) => {
    const ys = (sel) => [...document.querySelectorAll(sel)].map((s) => s.dataset.v);
    return { text: window.__compare.state.verses.join(), mine: ys(`${M} section.cmp-verse`).join() };
  }, '.cmp-pane[data-unit="text"]');
  check('A 既存レーンと節の並びが揃う', alignA.text === alignA.mine && alignA.mine === '1,2,3,4', JSON.stringify(alignA));
  const stA = await store();
  check('A 端末内に保存（2CO.5・新改訳2017・2/3節）、権利の一文は保存しない', JSON.stringify(stA['2CO.5'].entries[0].verses) === JSON.stringify({ 2: '二節の試し文。', 3: '三節の試し文。' }) && !JSON.stringify(stA).includes('刊行会'), JSON.stringify(stA));

  /* ───── B（別の章を開いたまま） ───── */
  await paste(SAMPLE_B);
  const labB = await page.$eval(`${MINE} .cmp-mine-label`, (el) => el.value);
  await page.fill(`${MINE} .cmp-mine-label`, 'ESV');
  await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
  const rowsB = await rvRows();
  const guideB = await page.$eval(`${MINE} .cmp-mine-rv .cmp-mine-rv-sum`, (p) => p.textContent);
  check('B 確認画面：ESV の形・保存先（マタイ 1章 1–3節）。見出しを除き [n] で3つに割る（同じ段落の [2][3] も）', guideB.includes('ESV アプリのコピー') && guideB.includes('マタイの福音書 1章 1–3節') && JSON.stringify(rowsB.map((r) => r[0])) === '["1節","2節","3節"]' && rowsB[2][1] === 'and verse three 試し文.', `${labB}|${JSON.stringify(rowsB)}`);
  await page.click(`${MINE} [data-mine="rv-save"]`); await page.waitForTimeout(200);
  const mB = await msg();
  const goB = await page.$(`${MINE} [data-mine="goto"]`);
  check('B 今と別の章なら、その旨と「その箇所を開く」', mB.includes('マタイの福音書 1:1–3') && mB.includes('別の箇所') && !!goB, mB);
  const st2 = await store();
  check('B 今の章（2CO.5）の分は変わらない', JSON.stringify(st2['2CO.5']) === JSON.stringify(stA['2CO.5']) && st2['MAT.1'] && st2['MAT.1'].entries[0].label === 'ESV');
  await goB.click(); await settle();
  const laneB = await laneRows();
  const urlB = await page.evaluate(() => location.pathname);
  check('B 「その箇所を開く」で MAT 1:1–3 に移り、3節が並ぶ', urlB === '/prep/mat/1-1-3' && JSON.stringify(laneB.map((r) => r[0])) === '["1","2","3"]' && laneB.every((r) => r[1].includes('試し文')), `${urlB} ${JSON.stringify(laneB)}`);

  /* ───── C：文字数による割り振り（#587）／かたまりのまま／境目を置いて分ける ───── */
  const importRv = async () => { await page.click(`${MINE} [data-mine="import"]`); await page.waitForSelector(`${MINE} .cmp-mine-rv`, { timeout: 10000 }); await page.waitForTimeout(100); };
  const rvGuide = () => page.$eval(`${MINE} .cmp-mine-rv .cmp-mine-rv-sum`, (p) => p.textContent);
  const cc = () => page.evaluate(() => JSON.parse(localStorage.getItem('compare_charcounts_v1') || 'null'));
  await openRef('1PE.2.1-3');
  await paste(SAMPLE_C1);
  const labC = await page.$eval(`${MINE} .cmp-mine-label`, (el) => el.value);
  await importRv();
  const rowsC = await rvRows();
  const gC = await rvGuide();
  check('#587 段階2：記録が無ければ口語訳1955の割合で見当をつけ、文末に合わせて割る（下書き）', labC === '口語訳' && JSON.stringify(rowsC) === JSON.stringify([['1節', '一節の試し文。'], ['2節', '二節の試し文。']]) && gC.includes('口語訳（1955年版）の節の長さの割合') && gC.includes('必ず確かめて'), `${labC} ${JSON.stringify(rowsC)} ${gC}`);
  await rvOp('rv-join', 0);
  const rowsCj = await rvRows();
  check('C 「次とつなぐ」で範囲のかたまり（1–2節）に戻せる', JSON.stringify(rowsCj) === JSON.stringify([['1–2節', '一節の試し文。\n二節の試し文。']]), JSON.stringify(rowsCj));
  await rvFill(0, '一節の試し文。二節の試し文。');
  await page.click(`${MINE} [data-mine="rv-save"]`); await page.waitForTimeout(200);
  const laneC = await laneRows();
  check('C かたまりのまま保存：1節に「1–2節」の札と本文、2節は「1節の本文に含む」', laneC[0][1] === '1–2節一節の試し文。二節の試し文。' && laneC[1][1] === '（1節の本文に含む）' && laneC[2][1] === '（未入力）', JSON.stringify(laneC));
  const stC = await store();
  check('C 合節は spans に入る（{"1":2}）', JSON.stringify(stC['1PE.2'].entries[0].spans) === '{"1":2}', JSON.stringify(stC['1PE.2']));
  const setC = await page.$eval(`${MINE} .cmp-mine-set li`, (li) => li.textContent);
  check('C 比較セットの取り込み状況は合節で覆う節も数える（2節）', setC.includes('取り込み済み（2節）'), setC);
  const cc0 = await cc();
  check('#587 合節のかたまりは文字数を記録しない', !cc0 || !cc0.versions['bible.com:1820'] || !cc0.versions['bible.com:1820'].counts['1PE.2'] || !Object.keys(cc0.versions['bible.com:1820'].counts['1PE.2']).length, JSON.stringify(cc0));
  await paste(SAMPLE_C2);
  await importRv();
  await rvOp('rv-join', 0);
  await rvFill(0, '一節の別の試し文。二節の別の試し文。');
  await page.evaluate((M) => { const ta = document.querySelector(`${M} .cmp-mine-rv-t[data-i="0"]`); const at = ta.value.indexOf('。') + 1; ta.focus(); ta.setSelectionRange(at, at); }, MINE);
  await page.click(`${MINE} [data-mine="rv-split"][data-i="0"]`); await page.waitForTimeout(150);
  const fixKept = await page.$(`${MINE} .cmp-mine-rows li.is-fix[data-i="0"]`);
  check('#697 「ここで分ける」の後も同じ行の「直す」が開いたまま', !!fixKept);
  const rowsC2 = await rvRows();
  check('C 「ここで分ける」で 1節・2節に境目を置ける', JSON.stringify(rowsC2) === JSON.stringify([['1節', '一節の別の試し文。'], ['2節', '二節の別の試し文。']]), JSON.stringify(rowsC2));
  await page.click(`${MINE} [data-mine="rv-save"]`); await page.waitForTimeout(200);
  const par = await page.evaluate((M) => [...document.querySelectorAll(`${M} section.cmp-verse`)].map((s) => [s.dataset.v, [...s.querySelectorAll('.cmp-mine-t')].map((t) => t.textContent)]), '.cmp-pane[data-unit="text"]');
  check('C 2訳を節ごとに並べる（口語訳のかたまり／新共同訳の各節）', JSON.stringify(par.slice(0, 2)) === JSON.stringify([['1', ['口語訳1–2節一節の試し文。二節の試し文。', '新共同訳一節の別の試し文。']], ['2', ['口語訳（1節の本文に含む）', '新共同訳二節の別の試し文。']]]), JSON.stringify(par));
  const cc1 = await cc();
  check('#587 確定した割り振りの文字数を記録（新共同訳 1PE.2 {1:9,2:9}）。数字と訳名だけで本文は無い', JSON.stringify(cc1) === JSON.stringify({ versions: { 'bible.com:1819': { name: '新共同訳', counts: { '1PE.2': { 1: 9, 2: 9 } } } } }), JSON.stringify(cc1));
  /* 段階1：記録のある箇所はその記録で割る。重みの比が口語訳1955と大きく違う文でも、記録に沿って割れる */
  const SAMPLE_C3 = '「一節の長い長い長い長い試し文。二節の文。」\nペトロの手紙一 2:1-2 新共同訳\nhttps://bible.com/bible/1819/1pe.2.1-2.新共同訳';
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('compare_charcounts_v1')); d.versions['bible.com:1819'].counts['1PE.2'] = { 1: 16, 2: 5 }; localStorage.setItem('compare_charcounts_v1', JSON.stringify(d)); });
  await newPaste();
  await page.fill(`${MINE} textarea.cmp-mine-in`, SAMPLE_C3);
  await importRv();
  const c3 = await rvRows(); const g3 = await rvGuide();
  check('#587 段階1：記録があり合計が合えば、記録に沿って割る（確認画面の下書き）', JSON.stringify(c3) === JSON.stringify([['1節', '一節の長い長い長い長い試し文。'], ['2節', '二節の文。']]) && g3.includes('文字数の記録に沿って'), `${JSON.stringify(c3)} ${g3}`);
  await page.click(`${MINE} [data-mine="rv-back"]`); await page.waitForTimeout(100);
  await page.fill(`${MINE} textarea.cmp-mine-in`, SAMPLE_C3.replace('二節の文。', '二節の文。追加の文がここにある。'));
  await importRv();
  const g4 = await rvGuide();
  check('#587 合計が合わない貼り付け（範囲が違う等）では記録で割らない（段階2へ）', !g4.includes('文字数の記録に沿って') && g4.includes('割合'), g4);
  await page.click(`${MINE} [data-mine="rv-back"]`); await page.waitForTimeout(100);
  await page.fill(`${MINE} textarea.cmp-mine-in`, '「あいうえおかきくけこさしすせそたちつてとなにぬねの」\nhttps://bible.com/bible/1819/1pe.2.1-2.新共同訳');
  await importRv();
  const r5 = await rvRows(); const g5 = await rvGuide();
  check('#587 句読点が見当の近くに無ければ割らない（範囲のかたまりのまま）', JSON.stringify(r5.map((r) => r[0])) === '["1–2節"]' && g5.includes('範囲のかたまりのまま保存するか'), `${JSON.stringify(r5)} ${g5}`);
  await page.click(`${MINE} [data-mine="rv-back"]`); await page.waitForTimeout(100);
  await page.click(`${MINE} [data-mine="cancel"]`); await page.waitForTimeout(100);
  await page.click(`${MINE} [data-mpop="cf-ok"]`); await page.waitForTimeout(100);   /* #708：未保存の確認はポップアップの中（消して閉じる） */

  /* ───── 手動（印の無い文） ───── */
  await paste(SAMPLE_PLAIN, { label: '私訳' });
  await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
  const g0 = await page.$eval(`${MINE} .cmp-mine-rv .cmp-mine-rv-sum`, (p) => p.textContent);
  const r0 = await rvRows();
  check('手動：今開いている章の開始節（1）から1行＝1節。段落は割らない', g0.includes('印の無い文') && g0.includes('今開いている章') && JSON.stringify(r0.map((r) => r[0])) === '["1節","2節","3節","4節"]' && r0[0][1] === '一つ目の段落の試し文。文が二つある。', JSON.stringify(r0));
  await page.fill(`${MINE} .cmp-mine-start`, '2'); await page.dispatchEvent(`${MINE} .cmp-mine-start`, 'change'); await page.waitForTimeout(150);
  const r1 = (await rvRows()).map((r) => r[0]);
  await rvOp('rv-gap+', 1);
  const r2 = (await rvRows()).map((r) => r[0]);
  await rvOp('rv-gap-', 1);
  await rvOp('rv-n+', 0);
  const r3 = (await rvRows()).map((r) => r[0]);
  await rvOp('rv-drop', 3);
  await rvOp('rv-join', 1);
  const r4 = await rvRows();
  check('手動：開始節を 2 にすると全体がずれる', JSON.stringify(r1) === '["2節","3節","4節","5節"]', JSON.stringify(r1));
  check('手動：「前に1節空ける」で節の飛びを吸収（3節を空けて 4節から）', JSON.stringify(r2) === '["2節","4節（前の1節は空ける）","5節","6節"]', JSON.stringify(r2));
  check('手動：「次の節も含める」で合節（2–3節）、後ろは順に送る', JSON.stringify(r3) === '["2–3節","4節","5節","6節"]', JSON.stringify(r3));
  check('手動：「除く」「次とつなぐ」', JSON.stringify(r4) === JSON.stringify([['2–3節', '一つ目の段落の試し文。文が二つある。'], ['4–5節', '二つ目の試し文。\n三つ目の試し文。']]), JSON.stringify(r4));
  await page.click(`${MINE} [data-mine="rv-save"]`); await page.waitForTimeout(200);
  const stP = (await store())['1PE.2'].entries.find((e) => e.label === '私訳');
  check('手動：保存（2節・4節に本文、spans {2:3, 4:5}）', stP && JSON.stringify(stP.verses) === JSON.stringify({ 2: '一つ目の段落の試し文。文が二つある。', 4: '二つ目の試し文。\n三つ目の試し文。' }) && JSON.stringify(stP.spans) === '{"2":3,"4":5}', JSON.stringify(stP));

  /* ───── 再読み込みで残る ───── */
  /* #603：取り込んだ訳名は本文の材料に入るので、開き直すと本文の面に節ごとに並ぶ（管理の画面は開き直すと閉じる） */
  await page.reload(); await settle();
  const after = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane[data-unit="text"] section.cmp-verse')].map((s) => [s.dataset.v, [...s.querySelectorAll('.cmp-mine-t')].map((t) => t.textContent)]));
  await openMgrMenu(page); await settle();
  check('再読み込み後も3訳（口語訳・新共同訳・私訳）が節ごとに残る', after.length === 3 && after[2][1].length === 3 && after[2][1][2] === '私訳（2節の本文に含む）' && after[1][1][2].startsWith('私訳2–3節'), JSON.stringify(after));

  /* ───── #550 の形（節番号つきの行） ───── */
  await paste('1 一節の番号つき試し文\n3 三節の番号つき試し文', { label: '番号つき' });
  await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
  const nm = { rv: !!(await page.$(`${MINE} .cmp-mine-rv`)), msg: await msg() };
  check('#550 節番号つきの行は従来どおり確認画面なしで保存', !nm.rv && nm.msg === '「番号つき」として2節を取り込みました。', JSON.stringify(nm));
  /* #697：主ボタンは1つ（「確かめてから取り込む」は無くした）。節番号つきの行は「取り込む」、確認画面を挟む形は「確認して取り込む」 */
  await paste('2 二節の番号つき試し文\n3 三節の番号つき試し文', { label: '番号つき2' });
  const nb = await page.evaluate((M) => ({ btns: [...document.querySelectorAll(`${M} .cmp-mine-ed .cmp-mine-act button`)].filter((b) => !b.hidden).map((b) => b.textContent), sum: document.querySelector(`${M} .cmp-mine-sum`).textContent }), MINE);
  check('#697 節番号つき：主ボタン「取り込む」1つ・要約「番号つき2・節番号つきの行として2節」', JSON.stringify(nb.btns) === JSON.stringify(['取り込む', 'やめる']) && nb.sum === '番号つき2・節番号つきの行として2節を読み取りました。', JSON.stringify(nb));
  const PL2 = '二節の印の無い試し文。\n三節の印の無い試し文。';
  await page.fill(`${MINE} textarea.cmp-mine-in`, PL2);
  const nb2 = await page.$eval(`${MINE} [data-mine="import"]`, (b) => b.textContent);
  check('#697 印の無い文に貼り替えると主ボタンは「確認して取り込む」', nb2 === '確認して取り込む', nb2);
  await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
  await page.click(`${MINE} [data-mine="rv-back"]`); await page.waitForTimeout(150);
  const back = await page.evaluate((M) => ({ ta: (document.querySelector(`${M} textarea.cmp-mine-in`) || {}).value, rv: !!document.querySelector(`${M} .cmp-mine-rv`) }), MINE);
  check('「貼り直しに戻る」で入力欄に貼った文が残る（保存しない）', !back.rv && back.ta === PL2 && !(await store())['1PE.2'].entries.some((e) => e.label === '番号つき2'), JSON.stringify(back));

  /* ───── 削除は合節もいっしょに消す ───── */
  await page.click(`${MINE} [data-mine="cancel"]`); await page.waitForTimeout(150);
  const cf = await page.$eval(`${MINE} .cmp-mpop-cf`, (c) => (c.hidden ? '' : c.textContent));
  await page.click(`${MINE} [data-mpop="cf-ok"]`); await page.waitForTimeout(150);
  check('#708 「やめる」：未保存の貼り付けがあれば確認を出し、「消して閉じる」でポップアップが閉じる', cf.startsWith('貼った内容はまだ保存していません。閉じると消えます。') && !!(await page.$(`${MINE}[hidden]`)), cf);
  await ensureOpen(page);
  await page.click(`${MINE} .cmp-mine-set li[data-label="口語訳"] [data-mine="delete"]`); await page.click(`${MINE} .cmp-mine-set li[data-label="口語訳"] [data-mine="delete-yes"]`); await page.waitForTimeout(200);
  const del = (await store())['1PE.2'];
  check('削除：その訳のこの箇所の分（合節を含む）が消え、他の訳は残る', !del.entries.some((e) => e.label === '口語訳') && del.entries.some((e) => e.label === '私訳'), JSON.stringify(del.entries.map((e) => e.label)));


  /* ───── #595：旧約 ───── */
  {
    const gw = ruler('JA1955', 'GEN').chapters['1'];
    const gT = [1, 2, 3].map((v) => fillJa(gw[v], v));
    const SAMPLE_OT_JA = `「${gT.join('')}」\n‪創世記 1:1-3‬ 新共同訳\n\nhttps://bible.com/bible/1819/gen.1.1-3.新共同訳`;
    /* 新約（1PE）を開いたまま旧約の共有を貼る → 確認画面 → 旧約の章に保存 → その箇所を開く */
    await page.evaluate(() => localStorage.removeItem('compare_charcounts_v1'));
    await newPaste();
    await page.fill(`${MINE} textarea.cmp-mine-in`, SAMPLE_OT_JA);
    fetched.length = 0;
    await importRv();
    const ro = await rvRows(); const go = await rvGuide();
    check('#595 旧約の共有（創世記 1:1-3・新共同訳）：口語訳の旧約の物差しで3節に割った下書きが確認画面に出る',
      JSON.stringify(ro) === JSON.stringify([['1節', gT[0]], ['2節', gT[1]], ['3節', gT[2]]]) && go.includes('口語訳（1955年版）の節の長さの割合') && go.includes('創世記 1章 1–3節'), `${JSON.stringify(ro)} ${go}`);
    check('#595 物差しは compare-ruler の書のファイルだけを取得（JA1955/GEN.json）。旧約の本文・原語データは取得しない',
      fetched.some((u) => u.endsWith('/assets/data/compare-ruler/JA1955/GEN.json')) && !fetched.some((u) => /\/translations\/|\/bible_data\//.test(u)), fetched.filter((u) => !u.includes('/assets/js/')).join(' '));
    await page.click(`${MINE} [data-mine="rv-save"]`); await page.waitForTimeout(200);
    const stO = await store();
    check('#595 旧約の章（GEN.1）に端末内で保存', stO['GEN.1'] && JSON.stringify(stO['GEN.1'].entries[0].verses) === JSON.stringify({ 1: gT[0], 2: gT[1], 3: gT[2] }), JSON.stringify(stO['GEN.1']));
    const ccO = await cc();
    check('#595 記録の対象の訳なら旧約でも文字数を記録（数字だけ）', ccO && JSON.stringify(ccO.versions['bible.com:1819'].counts['GEN.1']) === JSON.stringify({ 1: [...gT[0]].length, 2: [...gT[1]].length, 3: [...gT[2]].length }), JSON.stringify(ccO));
    const goO = await page.$(`${MINE} [data-mine="goto"]`);
    check('#595 別の箇所なので「その箇所を開く」が出る', !!goO);
    await goO.click(); await settle();
    const ui = await page.evaluate(() => ({
      q: location.pathname, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit),
      head: (document.querySelector('.cmp-pane-h') || {}).textContent || '', unitSel: !!document.querySelector('.cmp-unit, .cmp-genre'),
      book: document.querySelector('#cmp-book').value, title: document.title,
    }));
    const laneO = await laneRows();
    check('#595 旧約の箇所を開くと、自分の訳文のレーンだけが出る（面の選択なし）', ui.q === '/prep/gen/1-1-3' && JSON.stringify(ui.panes) === '["mine"]' && !ui.unitSel && ui.head.includes('旧約') && ui.book === 'GEN' && ui.title.includes('創世記 1:1–3'), JSON.stringify(ui));
    check('#595 旧約のレーンに保存した3節が並ぶ', JSON.stringify(laneO) === JSON.stringify([['1', gT[0]], ['2', gT[1]], ['3', gT[2]]]), JSON.stringify(laneO));
    const cfgKept = await page.evaluate(() => window.__compare.config.panes.length);
    check('#595 旧約を開いても保存済みの面の配置は変えない', cfgKept >= 2, String(cfgKept));
    /* 英語の共有（詩篇・NIV）→ WEB 旧約の物差し */
    const pw = ruler('WEB', 'PSA').chapters['23'];
    const pT = [1, 2, 3].map((v) => fillEn(pw[v], v));
    await newPaste();
    await page.fill(`${MINE} textarea.cmp-mine-in`, `"${pT.join(' ')}"\nPsalms 23:1-3 NIV\nhttps://www.bible.com/bible/111/PSA.23.1-3.NIV`);
    fetched.length = 0;
    await importRv();
    const rp = await rvRows(); const gp = await rvGuide();
    check('#595 英語の旧約の共有（詩篇 23:1-3・NIV）：WEB の旧約の物差しで3節に割る', JSON.stringify(rp) === JSON.stringify([['1節', pT[0]], ['2節', pT[1]], ['3節', pT[2]]]) && gp.includes('WEB（World English Bible）の節の長さの割合') && gp.includes('詩篇 23章 1–3節'), `${JSON.stringify(rp)} ${gp}`);
    check('#595 WEB の旧約は節の文字数のデータだけを取得（WEB/PSA.json）', fetched.some((u) => u.endsWith('/assets/data/compare-ruler/WEB/PSA.json')) && !fetched.some((u) => /\/translations\//.test(u)), fetched.join(' '));
    await page.click(`${MINE} [data-mine="rv-back"]`); await page.waitForTimeout(100);
    /* 物差しに節が欠けている箇所（口語訳1955 のデータに詩篇132:3-4 が無い）は割らない */
    await page.fill(`${MINE} textarea.cmp-mine-in`, '「一の試し文。二の試し文。三の試し文。四の試し文。」\nhttps://bible.com/bible/1819/psa.132.2-4.新共同訳');
    await importRv();
    const rq = await rvRows();
    check('#595 物差しの節が欠けていれば割らない（範囲のかたまりのまま）', JSON.stringify(rq.map((r) => r[0])) === '["2–4節"]', JSON.stringify(rq));
    await page.click(`${MINE} [data-mine="rv-back"]`); await page.waitForTimeout(100);
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);   /* #708：入力のポップアップを閉じてから箇所を移る（未保存の確認には「消して閉じる」） */
    if (await page.$(`${MINE} .cmp-mpop-cf:not([hidden])`)) { await page.click(`${MINE} [data-mpop="cf-ok"]`); await page.waitForTimeout(100); }
    /* 書の選択に旧約、章の移動 */
    await page.selectOption('#cmp-ch', '2');
    await page.waitForFunction(() => location.pathname.startsWith('/prep/gen/2'), null, { timeout: 20000 }); await settle();
    const ch2 = await page.evaluate(() => ({ q: location.pathname, n: document.querySelectorAll('#cmp-vt option').length, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join() }));
    check('#595 旧約で章を移れる（GEN 2・25節）', ch2.q === '/prep/gen/2' && ch2.n === 25 && ch2.panes === 'mine', JSON.stringify(ch2));
    await page.click('[data-act="prev"]');
    await page.waitForFunction(() => location.pathname.startsWith('/prep/gen/1-'), null, { timeout: 20000 }); await settle();
    const pv = await page.evaluate(() => location.pathname);
    check('#595 旧約で前の範囲へ（章をまたぐ：GEN 1 の末尾）', pv === '/prep/gen/1-7-31', pv);
    await page.selectOption('#cmp-book', 'ROM');
    await page.waitForFunction(() => location.pathname.startsWith('/prep/rom/1'), null, { timeout: 20000 }); await settle();
    const back = await page.evaluate(() => ({ q: location.pathname, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit) }));
    check('#595 新約に戻すと保存済みの面の配置で開く', back.q === '/prep/rom/1' && back.panes.length >= 2 && back.panes.includes('text'), JSON.stringify(back));
  }

  /* ───── モバイル幅 ───── */
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  await mp.goto(`${base}/prep/2co/5-1-4`);
  await mp.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
  const mine = await mp.evaluate(() => {
    const b = [...document.querySelectorAll('#cmp-mnav button')].find((x) => x.textContent.includes('自分の訳文'));
    if (b) { b.click(); return true; }
    return false;
  });
  let mobileOk = false; let mobileDetail = 'no mine';
  if (!mine) {
    /* #603：取り込みの画面は本文の面のメニューの「訳文を取り込む・管理する」から（#708：入力のポップアップで開く） */
    await openMgrMenu(mp).catch(() => {});
  }
  await mp.waitForTimeout(400);
  if (await mp.$(`${MINE}:not([hidden]) textarea.cmp-mine-in`)) {
    await mp.fill(`${MINE} textarea.cmp-mine-in`, SAMPLE_A);
    await mp.click(`${MINE} [data-mine="import"]`); await mp.waitForTimeout(200);
    const ov = await mp.evaluate((M) => { const r = document.querySelector(`${M} .cmp-mine-rv`); return r ? { w: r.scrollWidth, cw: r.clientWidth, doc: document.documentElement.scrollWidth } : null; }, MINE);
    mobileOk = ov && ov.w <= ov.cw + 1 && ov.doc <= 391; mobileDetail = JSON.stringify(ov);
  }
  check('モバイル幅（390px）：確認画面が横にはみ出さない', mobileOk, mobileDetail);
  await mp.goto(`${base}/prep/psa/23-1-6`);
  await mp.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
  const mo = await mp.evaluate(() => ({ panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join(), on: [...document.querySelectorAll('#cmp-mnav .pnav-i:not(.is-off)')].map((b) => b.dataset.pnav).join(), off: [...document.querySelectorAll('#cmp-mnav .pnav-i.is-off')].map((b) => b.dataset.pnav).join(), cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset?.pnav, doc: document.documentElement.scrollWidth }));
  check('#595 モバイル幅：旧約は自分の訳文のレーンだけ（#720：下部ナビ3項目はすべて押せる・はみ出しなし）', mo.panes === 'mine' && mo.on === 'home,text,collected' && mo.off === '' && mo.cur === 'text' && mo.doc <= 391, JSON.stringify(mo));
  /* #716：旧約で押せない「語」「記録」を押すと、理由を1行で出す（何度押しても1行・状態は壊れない）。新約では出ない */
  await mp.goto(`${base}/prep/deu/6-1-9`);
  await mp.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
  for (const id of ['collected', 'text', 'collected']) { await mp.tap(`#cmp-mnav [data-pnav="${id}"]`, { force: true }); await mp.waitForTimeout(150); }
  const tt = await mp.evaluate(() => ({ n: document.querySelectorAll('#cmp-toast').length, t: (document.querySelector('#cmp-toast .cmp-toast-t') || {}).textContent, cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset?.pnav, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join() }));
  await mp.screenshot({ path: process.env.SHOT_OT || '/tmp/ot-reason.png' });
  check('#720 旧約：記録は押せて記録の面が開く・理由の知らせは出ない（#716 の無効化と知らせは外した）', tt.n === 0 && tt.cur === 'collected' && tt.panes === 'collected', JSON.stringify(tt));
  await mp.goto(`${base}/prep/mat/1-1-5`);
  await mp.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
  const nt = await mp.evaluate(() => ({ off: document.querySelectorAll('#cmp-mnav .is-off').length, toast: document.querySelectorAll('#cmp-toast').length }));
  await mp.tap('#cmp-mnav [data-pnav="collected"]'); await mp.waitForTimeout(300);
  const nt2 = await mp.evaluate(() => ({ toast: document.querySelectorAll('#cmp-toast').length, cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset?.pnav }));
  check('#716 新約：記録は押せて、理由の表示は出ない（#719：「語」は下部ナビに無い）', nt.off === 0 && nt.toast === 0 && nt2.toast === 0 && nt2.cur === 'collected', JSON.stringify([nt, nt2]));
  await m.close();

  check('貼った本文を運ぶ取得が無い（URL・送信本文とも）', carried.length === 0, carried.join(' '));
  check('外部への取得が無い', external.length === 0, external.slice(0, 5).join(' '));
  check('pageerror なし', errors.length === 0, errors.join(' / '));

  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} PASS / ${failed.length} FAIL`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
