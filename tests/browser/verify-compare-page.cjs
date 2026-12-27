#!/usr/bin/env node
/**
 * verify-compare-page.cjs — 説教ビルダー比較表示 Phase A（作業台。#643 で /prep/compare から箇所URL /prep/{書名コード}/{範囲} へ。キュー #543・#547）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（tests/browser/lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 * 番号は #543 の受け入れ条件（＋改訂2・改訂3）に対応する。
 *   1. /prep/rom/1-1-7 でギリシャ語＋JA1955＋WEB が節単位で揃う（欠け・ずれなし。訳の本文は translations の JSON と一致）
 *   2. 語を押すと辞書のカードが表示位置に来て展開し、語義ラベル・定義が lemma データと一致（実データで4件）
 *   3. 割り当てのない語もカードが空でない（フォールバック）。ROM 1 の全 543 トークンにカード
 *   4. 使徒教父の要素（単位・ナビ・文言）が PC・モバイルのどこにも無い。旧構成（使徒教父入り）の復元でも壊れない（#544）
 *   5. モバイル幅（390px）：#646 から画面分割なし。下部ナビ［ホーム｜本文｜語｜集めたもの］で1面ずつ移り、選択は保持。PC 幅は分割のまま
 *   6. 自由度レベル1：面の表示／非表示・並び替え、訳は最大3、辞書の絞り込み、開き直しで復元、非表示の単位は取得しない
 *   7. 読書モード（/ROM/1）がエラーなく開く。AI 生成テキストの経路が無い（取得先が既存の静的データだけ）
 *   9. 公開側のファイルに旧 /prep/compare への参照が無い（#643 で廃止）
 *   改訂2：全配置へ切り替えられ、田型でギリシャ語・JA1955・WEB・辞書を同時表示。列並びで節の段が列をまたいで揃う
 *   改訂3：語順・構造・役割を面に表示。役割は公開可の箇所（rk-availability.json）でだけ選択肢に出る
 *   #545：底本の違い（SBLGNT／NA28）。566件・affects 61件の一言、MAT 6:25・HEB 2:9・JHN 10:29 の照合、印なしは評価ラベルなし
 *   #729：本文の違いは違いの部分だけ（MAT 6:25 は「（なし）／ἢ τί πίητε」、LUK 22:19–20 は「… τὸ ὑπὲρ ὑμῶν ἐκχυννόμενον／… τὸ ἐκχυννόμενον」で、長い読みは画面に出ない）
 *   #548：著者別の語義分布（辞書の直下の選択肢、ROM＝パウロ、δοῦλος 等の著者別件数が sense-by-author.json と一致）、
 *         タイトル「/prep：…」とホーム画面名「/prep」、ファビコンはこのページだけ build-icon.svg（リーダーは不変）
 *   #549：語別の共起分布（著者別の語義分布の直下の選択肢、表示時だけ取得、ROM 1:1 の各行が cooccurrence.json と一致、
 *         cooccurrence.json の数を bible_data から文単位で独立に数え直して照合、選択連動、保存構成の復元、モバイルの下段）
 *   #550：自分の訳文（貼った本文を節ごとに並べる、範囲外は取り込まない、未入力の表示、節の粒度の連動、localStorage のみで送信なし、
 *         再読み込みで復元、貼り直し・削除、モバイルの下段）
 *   #561：自分の訳文を訳名つきで複数保持（compare_texts_v2、v1 からの移行）、拡張機能のラベルから訳名、比較セット（取り込み状況・並べ替え・外す・加える）、
 *         並列表示（1節＝1ブロックに訳ごとの行を積む、欠けは「（未入力）」、節ブロック単位の連動）、1訳表示への切り替え、訳ごとの貼り直し・削除、モバイルは縦積み
 *   #551：構文パターンの分布（共起の直下の選択肢、表示時だけ取得、生成物が再生成と一致、確定層を bible_data から・候補層をエンジンで
 *         独立に数え直して照合、確定ブロックと候補ブロック（小見出し・注記・輪郭の横棒）が分かれて出る、選択連動、保存構成の復元、モバイルの下段）
 *         追記：動詞の「文に出る前置詞句」（文単位の別実装で数え直し・ポポの試算と一致、補語パターンとは別ブロック・注記つき）
 *   #557：意味領域の分布（構文パターンの分布の直後の選択肢、表示時だけ取得、生成物が再生成と一致・入力2ファイルから独立に照合、
 *         領域パス・LN・同じ領域の語義・同じ語の他の語義がデータと一致、割り当てなしの表示、出典・ライセンス表示、
 *         ポポの照合3件（G100:1・G1325:2・G1184:1）、選択連動、保存構成の復元、モバイルの下段）
 *   #565：拡張機能から受け取る（拡張があるときだけ出す・押したときだけ求める・compare_texts_v2 に入れて並列表示・観察メモを節のブロックに出す・
 *         重なりは本人が選ぶ（上書き／別名／やめる）・応答なし・同じオリジンだけ）。拡張の代わりに同じ約束で返事をする試験用の受け手を使う
 *   #552：オフライン化（/prep/sw.js、scope=/prep/）。SW の登録とキャッシュ名・版、シェルの一覧が画面の読み込みと一致、
 *         sw.js の再検証ヘッダ、オフラインで開き直して本文・辞書・底本の違いまで表示、開いていない箇所は接続が必要な旨、
 *         activate は旧い prep-shell-*／prep-data-* だけを消す、リーダーは SW に制御されない、自分の訳文（localStorage）に影響しない
 *   #603：面の見出しをジャンル（本文・辞書・分布・集めたもの）→ 単位の2段に。本文を1つにまとめ、ギリシャ語・語順・各訳・取り込んだ訳を
 *         「材料」として選ぶ（1つなら単一表示、複数なら節ごとに固定の順で積む）。旧単位（greek・tr:・mine・wo）を含む保存済みの構成の読み替え。
 *         取り込み・管理は本文の面の中（data-view="mine"）。上の各番号の検査も、単位の選び方（setUnit）と管理の開き方（openMgr）をこの形に直した
 *   #708：取り込み・管理（貼る・確認・比較セット・拡張から受け取る）は入力のポップアップ（#cmp-mpop）の中。研究画面は表示だけ
 *         （新約は本文の面の取り込んだ訳の行と「入れる／直す」のボタン1つ）。上の #550・#561・#565・#567・#603・#666 の検査をこの形に直した
 *
 * 実行：node tests/browser/verify-compare-page.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openTab, closeTab, openCollected } = require('./lib/prep-mobile-nav.cjs');
const { signInBrowser, COLLECTED_READ, HIGHLIGHTS_READ, LOOKUPS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK } = require('./lib/account-session.cjs');
const { serve, PUB, ROOT } = require('./lib/pdf-static-server.cjs');
const { placeUrl } = require('./lib/place-url.cjs');
const { openMine } = require('./lib/open-mine.cjs');

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(PUB, rel), 'utf8'));

/* 取得してよい場所（既存の静的データとページの部品だけ）。これ以外への取得は FAIL */
const ALLOWED = [/^\/prep\/[1-3]?[a-z]{2,3}\/[0-9]+(?:-[0-9]+){0,3}\/?$/,  /* 箇所 URL（#643）＝ページ自体 */ /^\/prep\/sw\.js$/, /^\/(assets|core|app|css|bible_data|translations)\//, /^\/favicon\.svg$/, /^\/icons\/build-icon\.svg$/, COLLECTED_READ, HIGHLIGHTS_READ, LOOKUPS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK];  /* HIGHLIGHTS_READ：ハイライト（#692）の読み込み。ACCESS_CHECK：/prep を使える条件の確認（#594）。COLLECTED_READ：集めたもの（#589）の読み込み。lib/account-session.cjs が空で返す */

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  /* /prep はログインが必要（#588）：この検証の context はすべてログイン中で開く（Supabase への通信は起きない） */
  const browser = signInBrowser(await chromium.launch());

  async function open(vp, url, { storage } = {}) {
    const ctx = await browser.newContext({ viewport: vp });
    if (storage) await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
    const page = await ctx.newPage();
    page.errors = []; page.reqs = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    page.on('request', (r) => page.reqs.push(r.url().replace(base, '')));
    await page.goto(base + url);
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(300);
    return { ctx, page };
  }
  const PC = { width: 1400, height: 900 };
  const SP = { width: 390, height: 844 };
  const settle = (page) => page.waitForFunction(() => !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(200));
  /* #647：画面の並び・表示はアイコンのメニュー、訳文の出し方は「訳文」のメニューの中。閉じていれば開く */
  const openMenu = async (page) => { if (await page.$eval('#cmp-view', (e) => e.hidden)) await page.click('[data-act="view"]'); };
  const openTmenu = async (page) => { const q = '.cmp-pane[data-unit="text"] .cmp-tmenu'; if (!(await page.$eval(q, (e) => e.hidden))) return; if (await page.$eval('.cmp-pane[data-unit="text"] .cmp-tmenu-b', (b) => b.hidden || !b.getClientRects().length)) await page.evaluate(() => ((l) => l.find((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1; }) || l[0])([...document.querySelectorAll('.cmp-pane[data-unit="text"] [data-act="mats-open"]')]).click()); else await page.click('.cmp-pane[data-unit="text"] .cmp-tmenu-b'); };   /* #723：スマホの比較はページの見出しの「比べるもの」から */
  /* #615：PC の面はジャンルで組み立てない。本文ジャンルの単位は面の読み方（segmented）で、辞書・分布・集めたものは右のインスペクタの
     タブ［語｜分布｜集めたもの］（分布はチップ）で選ぶ（idx は本文ジャンルの面の番号。インスペクタの単位では無視）。
     モバイルの辞書は語の塊で、タブは持たない（#899） */
  const INSP_TAB = { dict: 'dict', author: 'dist', cooc: 'dist', syntax: 'dist', domains: 'dist', collected: 'collected', xref: 'xref' };
  /* スマホで辞書を開く（選んでいる語、無ければ本文の最初の語を押す → カードの「語義を見る」。#775：パネルの「辞書」） */
  async function openWordDetailM(page) {
    if (await page.$('#cmp-pn [data-pn="dict"].on')) return;
    await closeTab(page);
    if (!(await page.$('#cmp-mnav [data-pnav="text"].on'))) { await page.click('#cmp-mnav [data-pnav="text"]'); await settle(page); }
    const el = await page.evaluateHandle(() => {
      const st = window.__compare.state; const t = st.selVid && st.byVid.get(st.selVid);
      const all = [...document.querySelectorAll('#cmp-main > .cmp-pane .cmp-body [data-token-id]')].filter((x) => x.offsetParent);
      return (t && all.find((x) => x.dataset.tokenId === String(Number(t.tokenId)))) || all[0];
    });
    await el.asElement().click();
    await page.waitForSelector('#cmp-pn .cmp-card.is-open', { timeout: 15000 });   /* #776：本文の語を押すと、パネルの「辞書」がその語で開く */
    await settle(page);
  }
  async function setUnit(page, idx, unit) {
    if (INSP_TAB[unit]) {
      const P = (await page.$('.cmp-pane[data-insp="1"]')) ? '.cmp-pane[data-insp="1"]' : `.cmp-pane[data-idx="${idx}"]`;
      if (await page.$('#cmp-mnav .pnav-i')) {
        /* モバイル（#775）：記録は「書き出す」の「記録を開く」。関連箇所・辞書・比較は切り替えの帯のパネル。記録の面はタブを持たない */
        if (INSP_TAB[unit] === 'collected') {
          if (!(await page.$('#cmp-mnav [data-pnav="export"].on'))) { await openCollected(page); await settle(page); }
          return;
        }
        if (!(await page.$('#cmp-mnav [data-pnav="text"].on'))) { await page.click('#cmp-mnav [data-pnav="text"]'); await settle(page); }
        if (unit === 'xref') { await openTab(page, 'xref'); await settle(page); return; }
        await openWordDetailM(page);
        /* #899：スマホの辞書にタブは無い。用例は、語義のある語を開くとその下に出る */
        if (INSP_TAB[unit] === 'dist') {
          if (!(await page.$('#cmp-pn .cmp-card.is-open.is-sense'))) await page.click('#cmp-pn .cmp-card.is-sense > .cmp-card-h');
          await page.waitForSelector('#cmp-pn .cmp-card.is-open .cmp-use[data-state="shown"]', { timeout: 30000 });
          await settle(page);
        }
        return;
      }
      const Q = (await page.$('.cmp-pane[data-insp="1"]')) ? '.cmp-pane[data-insp="1"]' : (await page.$(`.cmp-pane[data-idx="${idx}"] .cmp-itab`)) ? `.cmp-pane[data-idx="${idx}"]` : '.cmp-pane:has(.cmp-itab)';
      if (!(await page.$(`${Q} .cmp-itab.on[data-itab="${INSP_TAB[unit]}"]`))) { await page.click(`${Q} .cmp-itab[data-itab="${INSP_TAB[unit]}"]`); await settle(page); }
      if (INSP_TAB[unit] === 'dist' && (await page.$eval(Q, (x) => x.dataset.unit)) !== unit) { await page.click(`${Q} .cmp-ichip[data-idist="${unit}"]`); await settle(page); }
      return;
    }
    if (await page.$('#cmp-pn')) {   /* モバイル（#775）：本文は土台、1節ずつは帯の「比較」 */
      if (unit === 'text') { await openTab(page, 'cmp'); await settle(page); return; }
      await closeTab(page);
    }
    const P = `.cmp-pane[data-idx="${idx}"]`;
    /* #666：本文の面はタブ［○○を読む｜1節ずつ比較して読む］。文の構造・語の役割（旧単位 da・role）は「○○を読む」のプルダウンで選ぶ */
    if (unit === 'da') { await setRead(page, idx, unit); return; }
    if (unit === 'role') { await openRoleLayer(page); return; }   /* #683：語の役割は独立レイヤー（#682）でだけ開く */
    if ((await page.$eval(P, (x) => x.dataset.unit)) !== unit) {
      await page.click(`${P} .cmp-rtab[data-rtab="${unit}"]`); await settle(page);
    }
  }
  /* #683：独立レイヤー「語の役割で読む」を開き、図が出るまで待つ */
  async function openRoleLayer(page) {
    await page.click('[data-act="role-open"]');
    await page.waitForFunction(() => document.querySelector('.cmp-pane[data-layer="role"] svg') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(300);
  }
  /* #666：「○○を読む」のタブにして、プルダウンで1つ選ぶ */
  async function setRead(page, idx, value) {
    const P = `.cmp-pane[data-idx="${idx}"]`;
    if (await page.$('#cmp-pn')) await closeTab(page);
    if ((await page.$eval(P, (x) => x.dataset.unit)) !== 'read') { await page.click(`${P} .cmp-rtab[data-rtab="read"]`); await settle(page); }
    const Q = `.cmp-pane[data-unit="read"] .cmp-read-sel`;
    if (!(await page.$(Q))) {
      /* #719：スマホはプルダウンでなく材料シート（[材料名 ▾] を押すと下から開き、ラジオで1つ選ぶ。選ぶとシートは閉じる） */
      if (await page.evaluate(() => window.__compare.readNow()) === value) return;
      await page.click('.cmp-pane[data-unit="read"] .cmp-mat-b');
      await page.click(`.cmp-pane[data-unit="read"] input[name="cmp-read"][value="${value}"]`);
      await settle(page);
      return;
    }
    if ((await page.$eval(Q, (x) => x.value)) !== value) { await page.selectOption(Q, value); await settle(page); }
  }
  /* #666：面に出ている読み方（「○○を読む」なら選んでいるもの da・role・greek・tr:… を、比較なら text を返す） */
  const viewOf = (page) => page.evaluate(() => window.__compare.visibleUnits().map((u) => (u === 'read' ? window.__compare.readNow() : u)));
  /* #615：テストの構成（旧来の panes の書き方）を、インスペクタ版の保存形式に直す。panes の本文ジャンル以外の最初の単位をインスペクタのタブにする */
  function cfgOf(o) {
    const c = Object.assign({}, o, { uiv: 615 });
    if (Array.isArray(o.panes)) {
      const first = o.panes.find((u) => INSP_TAB[u]);
      const texts = o.panes.filter((u) => !INSP_TAB[u]);
      const lay = o.layout || '2h';
      const slot = { '1': -1, '2h': 1, '3h': 2, L2R1: 1, R2L1: 1, '4': 1 }[lay];
      const n = { '1': 1, '2h': 2, '3h': 3, L2R1: 3, R2L1: 3, '4': 4 }[lay] || 2;
      c.panes = Array.from({ length: n }, (_, i) => (i === slot ? 'insp' : texts.shift() || null)).filter(Boolean).concat(texts);   /* 余りは材料の移行（旧 mine 等）のために残す。面の数は画面側でそろう */
      if (first) c.insp = INSP_TAB[first] === 'dist' ? { tab: 'dist', dist: first, distPicked: true } : { tab: first, dist: 'author' };
    }
    return JSON.stringify(c);
  }
  /* 本文の面のメニューを開く（idx を省くと、単位が本文の面） */
  async function openTMenu(page, idx) {
    if (idx == null && await page.$('#cmp-pn')) { await openTab(page, 'cmp'); await settle(page); }   /* #775 */
    const P = idx == null ? '.cmp-pane[data-unit="text"]' : `.cmp-pane[data-idx="${idx}"]`;
    if (!(await page.$eval(`${P} .cmp-tmenu`, (m) => m.hidden))) return;
    /* #723：スマホの比較（1節ずつのページ送り）ではピルの材料ボタンを出さず、各ページの見出しの「比べるもの ▾」から開く */
    if (await page.$eval(`${P} .cmp-tmenu-b`, (b) => b.hidden || !b.getClientRects().length)) await page.evaluate((Q) => ((l) => l.find((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1; }) || l[0])([...document.querySelectorAll(`${Q} [data-act="mats-open"]`)]).click(), P);
    else await page.click(`${P} .cmp-tmenu-b`);
  }
  /* 本文の材料のチェック（本文の面のメニューの下段） */
  async function setMat(page, value, on = true) {
    await openTMenu(page);
    const sel = `.cmp-pane[data-unit="text"] .cmp-tmenu input[name="cmp-mat"][value="${value}"]`;
    if (on) await page.check(sel); else await page.uncheck(sel);
    await settle(page);
  }
  /* 今の箇所で選べる全単位（ジャンルの順に平らに） */
  const allUnits = (page) => page.evaluate(() => window.__compare.genres().flatMap((g) => g.units));
  const genreUnits = (page, gid) => page.evaluate((g) => (window.__compare.genres().find((x) => x.id === g) || { units: [] }).units, gid);
  /* 取り込んだ訳の管理（#708：入力のポップアップで開く）。#771：入口は記録タブの「手元の訳を持ち込む」 */
  const POP = '#cmp-mpop';
  async function openMgr(page) {
    await openMine(page);
    await page.waitForSelector(`${POP}:not([hidden]) .cmp-mpop-b`, { timeout: 10000 });
    await page.waitForTimeout(150);
  }
  /* 入力のポップアップを閉じる（×。未保存の確認は各ページの dialog で受ける） */
  async function closePop(page) {
    if (await page.$(`${POP}:not([hidden])`)) { await page.click(`${POP} [data-mpop="close"]`); await page.waitForTimeout(150); }
  }
  /* 本文の面の取り込んだ訳の行（札を除いた本文。未入力は null） */
  const textMine = (page, sel = '.cmp-mine-t') => page.$$eval(`.cmp-pane[data-unit="text"] ${sel}`, (els) => els.map((el) => [el.dataset.v, el.querySelector('.cmp-missing') ? null : el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length)]));
  /* 札（.cmp-tr-tag）を除いた行の本文 */
  const rowBody = (el) => el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length);

  /* ───── 1 ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const ja = readJson('translations/JA1955/ROM/1.json').verses;
    const web = readJson('translations/WEB/ROM/1.json').verses;
    const rows = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-verse', (els) => els.map((el) => ({
      v: el.dataset.v,
      gk: (el.querySelector('.cmp-gk') || {}).textContent || '',
      ja: (el.querySelector('.cmp-tr[data-code="JA1955"]') || {}).textContent || '',
      web: (el.querySelector('.cmp-tr[data-code="WEB"]') || {}).textContent || '',
    })));
    const vs = rows.map((r) => r.v).join(',');
    const gkOk = rows.every((r) => /[Ͱ-Ͽἀ-῿]/.test(r.gk));
    const trOk = rows.every((r) => r.ja.endsWith(ja[r.v]) && r.web.endsWith(web[r.v]));
    check('1 ROM.1.1-7：節 1〜7 にギリシャ語＋JA1955＋WEB（訳は JSON と一致）', vs === '1,2,3,4,5,6,7' && gkOk && trOk, `節=${vs} ギリシャ語=${gkOk} 訳一致=${trOk}`);
    /* ギリシャ語の語数が bible_data と一致（節のずれなし） */
    const toks = readJson('bible_data/nt/ROM/1.json');
    const perV = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-verse', (els) => els.map((el) => el.querySelectorAll('[data-token-id]').length));
    const want = [1, 2, 3, 4, 5, 6, 7].map((v) => toks.filter((t) => Number(t.verse) === v).length);
    check('1 ギリシャ語の語数が節ごとに bible_data と一致', JSON.stringify(perV) === JSON.stringify(want), `${perV} / ${want}`);

    /* ───── 2：実データ照合 ───── */
    const senseMap = readJson('assets/data/igsd/sense-map.json');
    const cases = ['n45001001005', 'n45001001006', 'n45001006006', 'n45001007008'];
    for (const vid of cases) {
      const tok = toks.find((t) => t.verseId === vid);
      const [strong, sid] = senseMap[vid].split(':');
      const sense = readJson(`assets/data/igsd/lemmas/${strong}.json`).senses.find((s) => String(s.id) === sid);
      await page.click(`.cmp-pane[data-unit="text"] [data-token-id="${Number(tok.tokenId)}"]`);
      await settle(page);
      const r = await page.evaluate((vid) => {
        const body = document.querySelector('.cmp-pane[data-unit="dict"] .cmp-body');
        const card = body.querySelector(`.cmp-card[data-vid="${vid}"]`);
        if (!card) return null;
        const br = body.getBoundingClientRect(), cr = card.getBoundingClientRect();
        return {
          open: card.classList.contains('is-open'),
          others: body.querySelectorAll('.cmp-card.is-open').length,
          inView: cr.top >= br.top - 1 && cr.top < br.bottom,
          label: (card.querySelector('.cmp-sense-l') || {}).textContent,
          def: (card.querySelector('.cmp-sense-d') || {}).textContent,
          hl: document.querySelectorAll(`.cmp-sel[data-token-id]`).length,
          trHl: document.querySelectorAll('.cmp-tr.cmp-vsel').length,
        };
      }, vid);
      const ok = r && r.open && r.others === 1 && r.inView && r.label === sense.label && r.def === sense.def && r.hl >= 1 && r.trHl === 2;
      check(`2 ${tok.book} ${tok.chapter}:${tok.verse} ${tok.text}（${vid}）→ ${strong}:${sid}「${sense.label}」`, ok, r ? `展開=${r.open} 表示位置=${r.inView} ラベル一致=${r.label === sense.label} 定義一致=${r.def === sense.def} 訳の節ハイライト=${r.trHl}` : 'カードなし');
    }
    /* 節見出し → 辞書の差し替え、選択トークンは解除 */
    await page.click('.cmp-pane[data-unit="text"] .cmp-vh[data-v="3"]');
    await settle(page);
    const d3 = await page.$eval('.cmp-pane[data-unit="dict"] .cmp-dict-ref', (el) => el.textContent);
    check('2 節見出しで辞書がその節のカードに替わる', /^3節$/.test(d3), d3);   /* #647：見出しは節番号だけ（箇所名は画面の題の1か所） */

    /* ───── 4 ───── */
    const rest = await page.evaluate(() => ({
      pane: document.querySelectorAll('.cmp-pane[data-unit="fathers"], .cmp-fathers').length,
      opt: [...document.querySelectorAll('.cmp-unit option, .cmp-genre option')].filter((o) => o.value === 'fathers' || /教父/.test(o.textContent)).length,
      text: /教父|データ準備中/.test(document.body.textContent),
    }));
    const bad = page.reqs.filter((u) => !ALLOWED.some((re) => re.test(u)) || /father|apost/i.test(u));
    check('4 使徒教父：PC に面・選択肢・文言が無く、取得もエラーも無い', !rest.pane && !rest.opt && !rest.text && !bad.length && !page.errors.length, `${JSON.stringify(rest)} 取得外=${bad.join(' ')} エラー=${page.errors.join(' | ')}`);
    await ctx.close();
  }

  /* ───── 3：ROM 1 全体のカード ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1');
    const toks = readJson('bible_data/nt/ROM/1.json');
    const verses = [...new Set(toks.map((t) => Number(t.verse)))];
    let total = 0, empty = 0, sense = 0, fb = 0, proper = 0;
    for (const v of verses) {
      await page.evaluate((v) => window.__compare.selectVerse(v), v);
      await settle(page);
      const r = await page.$$eval('.cmp-pane[data-unit="dict"] .cmp-card', (cards) => cards.map((c) => ({
        kind: c.className, sum: (c.querySelector('.cmp-card-sum') || {}).textContent.trim(),
        has: !!c.querySelector('.cmp-sense, .cmp-fb'),
      })));
      total += r.length;
      empty += r.filter((x) => !x.sum || !x.has).length;
      sense += r.filter((x) => /is-sense/.test(x.kind)).length;
      fb += r.filter((x) => /is-plain/.test(x.kind)).length;
      proper += r.filter((x) => /is-proper/.test(x.kind)).length;
    }
    check('3 ROM 1 の全 543 トークンにカード（空のカードなし）', total === 543 && toks.length === 543 && empty === 0, `カード=${total} 空=${empty} 語義=${sense} 固有名詞=${proper} 割り当てなし=${fb}（ヒット率 ${(sense / total * 100).toFixed(1)}%）`);
    /* 固有名詞の同定：ROM 1:1 Παῦλος は proper-nouns の同定のうち ROM 1:1 を refs に含むもの */
    await page.evaluate(() => window.__compare.selectToken('n45001001001'));
    await settle(page);
    const pid = await page.$eval('.cmp-card[data-vid="n45001001001"]', (c) => ({ k: c.className, id: [...c.querySelectorAll('.cmp-fb-id')].map((x) => x.textContent) }));
    const ent = readJson('assets/data/proper-nouns/identifications.json').entries.G3972;
    const want = ent.identifications.filter((x) => x.refs.includes('ROM 1:1')).map((x) => x.label_ja);
    check('3 固有名詞のフォールバック（ROM 1:1 Παῦλος の同定）', /is-proper/.test(pid.k) && JSON.stringify(pid.id) === JSON.stringify(want), pid.id.join(' / '));
    /* 絞り込み：割り当て済みだけ */
    await page.click('.cmp-pane[data-unit="dict"] [data-df="assigned"]');
    await settle(page);
    const onlySense = await page.$$eval('.cmp-pane[data-unit="dict"] .cmp-card', (cs) => cs.length && cs.every((c) => c.classList.contains('is-sense')));
    check('6 辞書の絞り込み「割り当て済みだけ」', onlySense);
    await page.click('.cmp-pane[data-unit="dict"] [data-df="all"]');
    await ctx.close();
  }

  /* ───── 6：構成の保存・復元、非表示の単位は取得しない ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    /* #615：横3並び＝本文ジャンルの2面＋右のインスペクタ。本文ジャンルの面どうしで並び替える（2面目を本文にすると、本文だった1面目と入れ替わる） */
    await page.evaluate(() => window.__compare.setLayout('3h'));   /* #617：旧配置はプリセットに出さない。検証用の窓口で切り替える */
    await settle(page);
    await setUnit(page, 1, 'text');
    const swapped = await page.evaluate(() => window.__compare.visibleUnits());
    check('6 並び替え（同じ単位を2面に置かない：入れ替わる。インスペクタは右のまま）', JSON.stringify(swapped) === JSON.stringify(['read', 'text', 'dict']), swapped.join(','));
    /* 非表示：2面目（本文）を閉じる → 横2分割（左＝残った本文ジャンルの面／右＝インスペクタ）。左の面を本文に戻す */
    await page.click('.cmp-pane[data-idx="1"] [data-act="close"]');
    await settle(page);
    const closed = await page.evaluate(() => [window.__compare.config.layout, window.__compare.visibleUnits()]);
    await setUnit(page, 0, 'text');
    const afterClose = await page.evaluate(() => [window.__compare.config.layout, window.__compare.visibleUnits()]);
    check('6 面を閉じる（非表示）', closed[0] === '2h' && JSON.stringify(closed[1]) === '["read","dict"]' && JSON.stringify(afterClose[1]) === '["text","dict"]', JSON.stringify([closed, afterClose]));
    /* #603：本文の材料（追加仕様：本文の面のメニューの下段）。訳の上限は無く、6件以上で目安の一文が出る */
    await setMat(page, 'tr:BUN');
    const m4 = await page.evaluate(() => ({ dis: document.querySelectorAll('input[name="cmp-mat"]:disabled').length, many: !!document.querySelector('.cmp-tmenu .cmp-mat-many'), rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr')].map((x) => x.dataset.code) }));
    /* #726：休眠の訳（Karl XII・RVR1909）は PC の一覧にも出さなくなったため、6件目以降は語順・文の構造で数える */
    for (const k of ['wo', 'da']) await setMat(page, k);
    const m6 = await page.evaluate(() => ({ open: !document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu').hidden, many: (document.querySelector('.cmp-tmenu:not([hidden]) .cmp-mat-many') || {}).textContent || '', rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr')].map((x) => x.dataset.code) }));
    check('6 材料の訳に上限は無く（4つ目以降も選べる）、6件以上で「並列は5件までが見やすい目安です」', m4.dis === 0 && !m4.many && m4.rows.join() === 'JA1955,BUN,WEB' && m6.open && m6.many === '並列は5件までが見やすい目安です' && m6.rows.join() === 'JA1955,BUN,WEB', JSON.stringify({ m4, m6 }));
    for (const k of ['wo', 'da']) await setMat(page, k, false);
    check('6 5件以下に戻すと目安の一文は消える', !(await page.$('.cmp-tmenu .cmp-mat-many')), '');
    /* #603 追加仕様：「表示」パネルは見せ方だけ（材料のチェックも取り込みの入口も無い） */
    await page.click('[data-act="view"]');
    const sp = await page.evaluate(() => ({ mat: document.querySelectorAll('#cmp-view input[name="cmp-mat"]').length, mgr: document.querySelectorAll('#cmp-view [data-act="mine-mgr"]').length, names: [...new Set([...document.querySelectorAll('#cmp-view input')].map((x) => x.name))].join(), menuOpen: document.querySelectorAll('.cmp-tmenu:not([hidden])').length }));
    check('#603 追加 「表示」パネルは訳文の並べ方・文字の大きさ・語義タブに出す語だけ（材料のチェックなし）。外を押すと面のメニューは閉じる', sp.mat === 0 && sp.mgr === 0 && sp.names === 'cmp-tl,cmp-fs,cmp-df' && sp.menuOpen === 0, JSON.stringify(sp));
    await page.click('input[name="cmp-fs"][value="2"]');
    await page.click('input[name="cmp-df"][value="assigned"]');
    await page.waitForTimeout(300);
    const saved = await page.evaluate(() => localStorage.getItem('compare_config_v1'));
    await page.reload();
    await page.waitForFunction(() => window.__compare && !document.querySelector('.cmp-loading'));
    await page.waitForTimeout(400);
    const restored = await page.evaluate(() => ({ c: window.__compare.config, u: window.__compare.visibleUnits(), fs: document.getElementById('cmp-root').classList.contains('cmp-fs-2') }));
    check('6 開き直しで構成を復元（配置・面・材料・絞り込み・文字サイズ）', restored.c.layout === '2h' && JSON.stringify(restored.u) === '["text","dict"]' && restored.c.mats.join() === 'greek,tr:JA1955,tr:BUN,tr:WEB' && restored.c.dictFilter === 'assigned' && restored.fs, `${JSON.stringify({ layout: restored.c.layout, u: restored.u, mats: restored.c.mats, df: restored.c.dictFilter, fs: restored.fs })}`);
    await ctx.close();
    /* 非表示の単位のデータは取得しない：旧構成の「訳のみ（BUN）」の1面＝本文（材料は文語訳だけ）で開く */
    const only = cfgOf({ layout: '1', panes: ['tr:BUN'], trs: ['JA1955', 'WEB'] });   /* #615：インスペクタ版の1面（本文だけ）として保存済み */
    const r2 = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: only } });
    /* #685：本文の下の「並行箇所」の注釈は、並行する他の書の冒頭（口語訳）を取りに行く。これは見えている注釈のためなので除き、開いている書（ROM）の分だけを数える */
    const got = r2.page.reqs.filter((u) => /\/(translations|assets\/data\/(igsd|proper-nouns|sr))\//.test(u) && !/\/translations\/JA1955\/(?!ROM\/)/.test(u));
    const c2 = await r2.page.evaluate(() => ({ u: window.__compare.visibleUnits(), mats: window.__compare.config.mats, gk: document.querySelectorAll('.cmp-gk').length, tag: document.querySelectorAll('.cmp-tr-tag').length }));
    check('6 非表示の単位は取得しない（旧「訳のみ BUN」→ 本文・材料は文語訳だけ：辞書・他の訳・構文を取得しない）', got.length === 1 && /translations\/BUN\/ROM\/1\.json$/.test(got[0]) && JSON.stringify(c2.u) === '["text"]' && c2.mats.join() === 'tr:BUN' && c2.gk === 0 && c2.tag === 0, got.join(' ') + JSON.stringify(c2));
    await r2.ctx.close();
  }

  /* ───── 4b：旧構成（使徒教父入りの保存データ）でも壊れない（#544） ───── */
  {
    const legacy = JSON.stringify({ layout: '3h', panes: ['text', 'dict', 'fathers'], trs: ['JA1955', 'WEB'], m: { lane: 'fathers', split: true, lower: 'fathers', tr: 'JA1955' } });
    const pc = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: legacy } });
    const a = await pc.page.evaluate(() => ({ u: window.__compare.visibleUnits(), bad: /教父|データ準備中/.test(document.body.textContent) || !!document.querySelector('[data-unit="fathers"], .cmp-fathers'), cards: document.querySelectorAll('.cmp-card').length }));
    /* #615：インスペクタより前の構成は、初回は標準レイアウト（本文＋インスペクタの語タブ）で開く */
    check('4 旧構成（PC：fathers 入り）でも壊れず、教父の面は別の単位に置き換わる（#615：標準レイアウトで開く）', a.u.join() === 'text,dict' && !a.bad && a.cards > 0 && !pc.page.errors.length, JSON.stringify(a) + pc.page.errors.join('|'));
    await pc.ctx.close();
    const sp = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: legacy } });
    const b = await sp.page.evaluate(() => ({ u: window.__compare.visibleUnits(), bad: /教父|データ準備中/.test(document.body.textContent) || !!document.querySelector('[data-unit="fathers"], .cmp-fathers') }));
    check('4 旧構成（モバイル：lane/lower が fathers）でも壊れず、本文の1面に落ちる（#646：分割なし。#775：土台は本文を読む面）', JSON.stringify(b.u) === '["read"]' && !b.bad && !sp.page.errors.length, JSON.stringify(b) + sp.page.errors.join('|'));
    await sp.ctx.close();
  }

  /* ───── 改訂2：配置の全パターン・田型・列並び ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const counts = {};
    for (const lid of ['1', '2h', '3h', 'L2R1', 'R2L1', '4']) {
      await page.evaluate((l) => window.__compare.setLayout(l), lid);
      await settle(page);
      counts[lid] = await page.$$eval('.cmp-pane', (ps) => ps.filter((p) => p.getBoundingClientRect().width > 50 && p.getBoundingClientRect().height > 50).length);
    }
    /* #666：本文の面の単位は2つ（読む・比較）だけなので、本文の面が3つ要る田型は、左が上下2段＋右1面で開く */
    check('改訂2 全配置へ切り替え（1面／横2／横3／左2段＋右／右2段＋左。#666：田型は左2段＋右になる）', JSON.stringify(counts) === JSON.stringify({ '1': 1, '2h': 2, '3h': 3, 'L2R1': 3, 'R2L1': 3, '4': 3 }) && (await page.evaluate(() => window.__compare.config.layout)) === 'L2R1', JSON.stringify(counts));
    /* 左上 比較、右 インスペクタ（辞書）、左下 「文の構造を読む」（#615：インスペクタ以外は本文ジャンル）。#666：本文の違いはどちらの面でも本文の下の注釈 */
    for (const [i, u] of [[0, 'text'], [1, 'dict'], [2, 'da']]) await setUnit(page, i, u);
    const quad = await page.$$eval('.cmp-pane', (ps) => ps.map((p) => { const r = p.getBoundingClientRect(); return { u: p.dataset.read || p.dataset.unit, x: Math.round(r.left), y: Math.round(r.top), n: p.querySelectorAll('.cmp-verse, .cmp-card, .da-sentence, .cmp-acard').length, note: p.querySelectorAll('.cmp-na28-note').length }; }));
    const pos = Object.fromEntries(quad.map((q) => [q.u, q]));
    const quadOk = pos.text && pos.dict && pos.da
      && pos.text.x < pos.dict.x && pos.text.y === pos.dict.y && pos.da.y > pos.text.y
      && quad.every((q) => q.n > 0) && pos.text.note === 1 && pos.da.note === 1 && pos.dict.note === 0;
    check('改訂2 左2段＋右で比較・辞書（インスペクタ）・構造を同時表示し、本文の面2つの下に本文の違いの注釈', quadOk, JSON.stringify(quad));
    await page.click('.cmp-pane[data-unit="text"] .cmp-gk [data-token-id]');
    await settle(page);
    const cross = await page.evaluate(() => ({ jaV: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-tr[data-code="JA1955"].cmp-vsel').length, da: document.querySelectorAll('.cmp-pane[data-read="da"] .cmp-sel').length, card: !!document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open') }));
    check('改訂2 選択連動が面をまたいで働く（左2段＋右）', cross.jaV === 1 && cross.da >= 1 && cross.card, JSON.stringify(cross));
    /* 区切りのドラッグ：比率が変わり保存される */
    const g = await page.$('.cmp-gutter.is-v');
    const gb = await g.boundingBox();
    await page.mouse.move(gb.x + gb.width / 2, gb.y + 20);
    await page.mouse.down();
    await page.mouse.move(gb.x + 200, gb.y + 20, { steps: 5 });
    await page.mouse.up();
    const sz = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).sizes.L2R1);
    check('改訂2 区切りをドラッグで動かし、比率を保存', sz && sz.cols && sz.cols[0] > sz.cols[1], JSON.stringify(sz));
    /* 列並び：本文1面（節番号＋ギリシャ語＋2訳＝4セル）で、各節の段の上端が列をまたいで揃う */
    await openMenu(page); await page.selectOption('#cmp-preset', '1');   /* #771：画面の並びは本文の「表示」の中 */
    await settle(page);
    await setUnit(page, 0, 'text');
    await page.click('[data-act="view"]');
    await page.click('input[name="cmp-tl"][value="columns"]');
    await settle(page);
    const align = await page.$$eval('.cmp-cols .cmp-cell', (cells) => {
      const by = {};
      for (const c of cells) { const v = c.dataset.v; (by[v] = by[v] || []).push(Math.round(c.getBoundingClientRect().top)); }
      return Object.entries(by).map(([v, tops]) => ({ v, n: tops.length, same: tops.every((t) => t === tops[0]) }));
    });
    check('改訂2 列並びで節の段が列をまたいで揃う', align.length === 7 && align.every((a) => a.same && a.n === 4), JSON.stringify(align));
    /* #603：語順を材料に足すと列並びは選べず、段組に寄せて設定パネルにその旨を出す。外すと列並びに戻る */
    await setMat(page, 'wo');
    const woCol = await page.evaluate(() => ({ cols: !!document.querySelector('.cmp-cols'), wo: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse .cmp-wo-row').length, dis: document.querySelector('input[name="cmp-tl"][value="columns"]').disabled, note: (document.querySelector('#cmp-view .cmp-tl-note') || {}).textContent || '', tl: window.__compare.config.textLayout }));
    check('#603 材料に語順を含むと列並びは選べず段組（設定パネルに注記、保存の値は列並びのまま）', !woCol.cols && woCol.wo === 7 && woCol.dis && woCol.note.includes('横に並べられるのは') && woCol.tl === 'columns', JSON.stringify(woCol));
    await setMat(page, 'wo', false);
    check('#603 語順を外すと列並びに戻る', !!(await page.$('.cmp-cols')), '');
    await ctx.close();
  }

  /* ───── 改訂3：読み方モード ───── */
  {
    /* #615：本文ジャンルの2面＋右のインスペクタ（横3並び）。旧単位 wo は本文（比較）の材料に、旧単位 da は「文の構造を読む」に読み替える（#666） */
    const conf = cfgOf({ layout: '3h', panes: ['wo', 'da'] });
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: conf } });
    await page.waitForTimeout(1500);
    const rk = readJson('assets/data/rk-availability.json');
    const r = await page.evaluate(() => ({
      units: window.__compare.visibleUnits(),
      read: window.__compare.readNow(),
      wo: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-wo-row .wlv-chip').length,
      mats: window.__compare.config.mats,
      da: document.querySelectorAll('.cmp-pane[data-read="da"] .da-sentence').length,
      opts: [...document.querySelectorAll('.cmp-pane[data-unit="read"] .cmp-read-sel option')].map((o) => o.value),
    }));
    check('改訂3 語順（旧単位 wo → 比較の材料「語順」）・構造（旧単位 da → 「文の構造を読む」）を面に表示（PC・ROM 1：rk-availability の pc=true）', JSON.stringify(r.units) === '["text","read","dict"]' && r.read === 'da' && r.mats.join() === 'wo' && rk.ROM['1'].pc === true && r.wo === [1, 2, 3, 4, 5, 6, 7].reduce((n, v) => n + readJson('bible_data/nt/ROM/1.json').filter((t) => Number(t.verse) === v).length, 0) && r.da > 0 && !r.opts.includes('role'), JSON.stringify(r));
    await page.click('.cmp-pane[data-unit="text"] .cmp-wo-row [data-token-id]');
    await settle(page);
    const sel0 = await page.evaluate(() => ({ wo: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-sel').length, da: document.querySelectorAll('.cmp-pane[data-read="da"] .cmp-sel').length, sp: document.querySelectorAll('.sp-open, #bottom-depth-panel').length }));
    await openRoleLayer(page);   /* #683：本文側の選択肢は外した。先頭の本文の面を独立レイヤーにする */
    await page.waitForTimeout(800);
    const ro = await page.evaluate(() => ({
      role: document.querySelectorAll('.cmp-pane[data-read="role"] section.sd-sentence:not([hidden]) svg').length,
      roleHidden: document.querySelectorAll('.cmp-pane[data-read="role"] section.sd-sentence[hidden]').length,
      vsel: document.querySelectorAll('.cmp-pane[data-read="role"] .cmp-vsel').length,
      layer: !!document.querySelector('.cmp-pane[data-layer="role"] [data-act="role-back"]'),
    }));
    check('改訂3 独立レイヤー「語の役割で読む」で役割の図を出し、範囲外の文は隠す（#683：本文側の「語の役割を読む」は無い）', ro.role > 0 && ro.roleHidden > 0 && ro.layer, JSON.stringify(ro));
    const sel = Object.assign({}, sel0, { role: ro.vsel });
    check('改訂3 読み方モードの面でも選択連動（語順・構造は語単位、役割は節単位）、StudyPanel は開かない', sel.wo === 1 && sel.da === 1 && sel.role === 1 && sel.sp === 0, JSON.stringify(sel));
    check('改訂3 エラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
    /* モバイル（sp）は rk-availability の sp が全章 false → 選択肢に出さない。保存構成に role があっても空白面にしない */
    const m = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'role', split: false, lower: 'dict', tr: 'JA1955' } }) } });
    const mr = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), read: window.__compare.readNow(), saved: window.__compare.config.read, opts: [...document.querySelectorAll('.cmp-pane .cmp-read-sel option, .cmp-pane input[name="cmp-read"]')].map((o) => o.value), body: document.querySelectorAll('.cmp-pane .cmp-run-gk .gk-word').length }));
    check('改訂3 語の役割は選択肢に出ない（#683。保存した選択が役割でもギリシャ語に置き換わり、空白面にしない）', !mr.opts.includes('role') && mr.opts.includes('da') && mr.u[0] === 'read' && mr.saved === 'greek' && mr.read === 'greek' && mr.body > 0, JSON.stringify(mr));
    await m.ctx.close();
  }

  /* ───── 5：モバイル（#646：画面分割なし、下部ナビ［ホーム｜本文｜語｜集めたもの］で移動） ───── */
  {
    const { ctx, page } = await open(SP, '/prep/rom/1-1-7');
    const nav = await page.evaluate(() => ({ l: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()), ico: document.querySelectorAll('#cmp-mnav .pnav-i svg.pnav-ico').length, home: (document.querySelector('#cmp-mnav a[data-pnav="home"]') || {}).getAttribute?.('href'), cur: [...document.querySelectorAll('#cmp-mnav [aria-current="page"]')].map((b) => b.dataset.pnav) }));
    const spBody = await page.evaluate(() => /教父|データ準備中/.test(document.body.textContent) || !!document.querySelector('[data-unit="fathers"], .cmp-fathers'));
    const noSplit = await page.evaluate(() => ({ split: document.querySelectorAll('[data-act="split"], .cmp-split').length, dash: document.querySelectorAll('#cmp-bar .cmp-dash-link').length, brand: (document.querySelector('#cmp-bar .cmp-brand') || { getAttribute: () => '' }).getAttribute('href'), note: !!document.querySelector('#cmp-coll-note') }));
    check('5 （#646→#719）下部ナビは3項目（#775：ホーム・読む・書き出す）、アイコンと文字の両方、ホームはダッシュボードへ、現在地は読む。教父なし', nav.l.join() === 'ホーム,読む,書き出す' && nav.ico === 3 && nav.home === '/prep/home' && nav.cur.join() === 'text' && !spBody, JSON.stringify(nav));
    check('5 （#646）分割ボタンが無く、集めたものの知らせの行も無い。ホームは下部ナビだけ（#719 で上部左の FishGate は外した。メニューの導線も無い）', noSplit.split === 0 && noSplit.dash === 0 && !noSplit.brand && !noSplit.note, JSON.stringify(noSplit));
    await openTab(page, 'cmp'); await settle(page);   /* #775：1節ずつは帯の「比較」 */
    const trs = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr', (xs) => xs.map((x) => x.dataset.code));
    const mh = await page.evaluate(() => ({ g: !!document.querySelector('.cmp-pane .cmp-genre'), u: !!document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu-b') && !document.querySelector('.cmp-pane[data-unit="text"] .cmp-unit'), mtr: !!document.querySelector('.cmp-mtr') }));
    check('5 モバイルの比較も材料どおり（既定：ギリシャ語＋口語訳＋WEB）。面の見出しは本文のメニュー（#615：ジャンルのセレクトは撤去）', trs.join() === 'JA1955,WEB' && !mh.g && mh.u && !mh.mtr, trs.join() + JSON.stringify(mh));
    await page.click('.cmp-pane[data-unit="text"] [data-token-id="83102"]');
    await settle(page);
    /* #776：語を押すとパネルの「辞書」が開く（本文は土台のまま）。記録は「書き出す」から、「読む」で本文へ戻る */
    const lanes = {};
    const laneState = () => ({ u: window.__compare.visibleUnits().join(), pn: (document.querySelector('#cmp-pn .cmp-pane') || { dataset: {} }).dataset.unit || '', panes: document.querySelectorAll('#cmp-main > .cmp-pane').length, on: (document.querySelector('#cmp-mnav .pnav-i.on .pnav-l') || {}).textContent, tabs: [...document.querySelectorAll('.cmp-pane .cmp-itab')].map((o) => o.dataset.itab).join(), sel: window.__compare.state.selVid, open: !!document.querySelector('.cmp-card.is-open[data-vid="n45001001005"]'), hl: document.querySelectorAll('#cmp-main > .cmp-pane .cmp-sel[data-token-id="83102"]').length });
    lanes['語'] = await page.evaluate(laneState);
    /* #899：用例は、開いた語の下に語義と一緒に出る（タブは無い） */
    await page.waitForSelector('#cmp-pn .cmp-card.is-open .cmp-use[data-state="shown"]', { timeout: 20000 }); await settle(page);
    const di = await page.evaluate(() => ({ use: [...document.querySelectorAll('#cmp-pn .cmp-card.is-open .cmp-use-s')].map((x) => x.dataset.use).join(), tabs: document.querySelectorAll('#cmp-pn .cmp-itab, #cmp-pn .cmp-ichip').length, wd: !!document.querySelector('#cmp-pn [data-pn="dict"].on') }));
    check('5 （#899）用例の4面は「辞書」の開いた語の下に順に出る（タブ・チップは無い）', di.use === 'author,cooc,syntax,domains' && !di.tabs && di.wd, JSON.stringify(di));
    await closeTab(page);
    await openCollected(page); await settle(page);
    lanes['記録'] = await page.evaluate(laneState);
    await page.click('#cmp-mnav [data-pnav="text"]'); await settle(page);
    lanes['読む'] = await page.evaluate(laneState);
    check('5 （#775）「語義を見る」はパネルの「辞書」（本文は土台のまま）、記録は「書き出す」から1面で開き、「読む」で本文へ戻る。選択トークンを保持し、下部ナビの現在地の印が移る', lanes['語'].u === 'read' && lanes['語'].pn === 'dict' && lanes['語'].open && lanes['記録'].u === 'collected' && !lanes['記録'].pn && lanes['読む'].u === 'read' && lanes['読む'].hl === 1 && Object.values(lanes).every((x) => x.panes === 1 && x.sel === 'n45001001005') && lanes['記録'].on === '書き出す' && lanes['読む'].on === '読む', JSON.stringify(lanes));
    check('5 （#899）「辞書」にも記録の面にもタブは無い', !lanes['語'].tabs && !lanes['記録'].tabs, JSON.stringify(lanes));
    /* 保存済みの構成に分割（m.split）が残っていても1面で開く */
    const geo = await page.evaluate(() => { const n = document.querySelector('#cmp-mnav').getBoundingClientRect(); const bs = [...document.querySelectorAll('.cmp-pane .cmp-body')].map((b) => (b.classList.contains('cmp-paged') ? [...b.querySelectorAll('.cmp-page')].find((x) => { const r = x.getBoundingClientRect(); return r.left >= -1 && r.left < innerWidth / 2; }) : b)); const pl = document.querySelector('#cmp-pn'); const top = pl && pl.getClientRects().length ? Math.min(n.top, pl.getBoundingClientRect().top) : n.top; return { coverTop: Math.round(top), navTop: Math.round(n.top), navH: Math.round(n.height), paneBottom: Math.round(Math.max(...bs.map((b) => b.getBoundingClientRect().bottom - parseFloat(getComputedStyle(b).paddingBottom)))), vh: window.innerHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
    check('5 （#646→#719→#723）下部ナビは画面の下に浮くピルで、面の内容の下端（本体の下端−下の余白。#723：比較はページの下端）はナビ（とその上の切り替えの帯。#775）の上端より上（最後まで送れば隠れない）。横にはみ出さない', geo.paneBottom <= geo.coverTop && geo.navTop + geo.navH <= geo.vh && geo.navH >= 56 && geo.sw <= geo.cw, JSON.stringify(geo));
    check('5 エラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
    const sv = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'text', split: true, lower: 'dict', tr: 'JA1955' } }) } });
    const svu = await sv.page.evaluate(() => ({ u: window.__compare.visibleUnits(), panes: document.querySelectorAll('.cmp-pane').length, saved: JSON.parse(localStorage.getItem('compare_config_v1')).m }));
    check('5 （#646）保存済みの構成が分割（m.split＝true）でも1面で開く（構成は書き換えない）', JSON.stringify(svu.u) === '["read"]' && svu.panes === 1 && svu.saved.split === true && !sv.page.errors.length, JSON.stringify(svu));
    await sv.ctx.close();
    /* PC は現行の分割のまま。下部ナビは出さない */
    const pc = await open(PC, '/prep/rom/1-1-7');
    const pcu = await pc.page.evaluate(() => ({ u: window.__compare.visibleUnits(), panes: document.querySelectorAll('.cmp-pane').length, nav: getComputedStyle(document.querySelector('#cmp-mnav')).display, navItems: document.querySelectorAll('#cmp-mnav .pnav-i').length, dash: document.querySelectorAll('#cmp-bar .cmp-brand[href="/prep/home"]').length }));
    check('5 （#646）PC 幅は現行の分割（本文＋インスペクタ）のまま、下部ナビは出さない（ホームは上部左の FishGate。#660）', JSON.stringify(pcu.u) === '["text","dict"]' && pcu.panes === 2 && pcu.nav === 'none' && pcu.navItems === 0 && pcu.dash === 1, JSON.stringify(pcu));
    await pc.ctx.close();
  }

  /* ───── 7：読書モード・言語設定 ───── */
  {
    const ctx = await browser.newContext({ viewport: PC });
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('x')) { localStorage.setItem('app_lang', 'en'); sessionStorage.setItem('x', '1'); } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(base + '/prep/rom/1-1-7');
    await page.waitForFunction(() => window.__compare && !document.querySelector('.cmp-loading'));
    const lang = await page.evaluate(() => [window.I18N && I18N.lang, localStorage.getItem('app_lang')]);
    check('7 比較表示は日本語で動き、利用者の言語設定（app_lang）は変えない', lang[0] === 'ja' && lang[1] === 'en', JSON.stringify(lang));
    await page.goto(base + '/ROM/1');
    await page.waitForSelector('#app .wlv-chip, #app .jp-section, #app .verse-pair-left', { timeout: 20000 });
    await page.waitForTimeout(800);
    check('7 読書モード（/ROM/1）がエラーなく開く', !errs.length, errs.join(' | '));
    await ctx.close();
  }

  /* ───── #545：底本の違い（SBLGNT／NA28） ───── */
  {
    const J = readJson('assets/data/na28-judgments.json');
    const aff = J.items.filter((i) => i.judgment === 'affects');
    check('#545 データ 566件・affects 61件・affects の一言が全件あり・印なしに一言なし', J.items.length === 566 && J.judged === 566 && aff.length === 61 && aff.every((i) => i.note) && J.items.filter((i) => i.judgment === 'no_effect').every((i) => !i.note), `${J.items.length}/${aff.length}`);
    /* #666：本文の違いは面の単位ではなく、どちらのタブでも本文の下の注釈（旧構成の na28 の面は「ギリシャ語を読む」に読み替える） */
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['na28', 'text'] }) } });
    await settle(page);
    const none = await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-unit="read"] .cmp-na28-note'); return { u: window.__compare.visibleUnits(), read: window.__compare.readNow(), t: b ? b.textContent.trim() : null, items: b ? b.querySelectorAll('.cmp-na28-i').length : -1, det: b ? b.querySelectorAll('details').length : -1 }; });
    check('#545 違いのない箇所（ROM 1:1–7）は「本文の違いはありません」の1行だけ（評価・説明文なし。#666：旧 na28 の面は「ギリシャ語を読む」に）', none.items === 0 && none.det === 0 && none.t === '本文の違いはありません' && none.read === 'greek' && none.u.join() === 'read,dict', JSON.stringify(none));
    /* 全章をたどって件数を照合（範囲の絞り込みの関数を、全章×全節で呼ぶ） */
    const tot = await page.evaluate((items) => {
      const CD = window.CompareData; const seen = new Set(); let n = 0, aff = 0;
      for (const it of items) { const k = it.book + ' ' + it.loc.split(':')[0]; if (seen.has(k)) continue; seen.add(k); const [b, c] = k.split(' '); const r = CD.na28ForRange({ items }, { book: b, ch: Number(c), from: 1, to: Infinity }); n += r.length; aff += r.filter((x) => x.judgment === 'affects' && x.note).length; }
      return { n, aff };
    }, J.items);
    check('#545 全566件が章単位の絞り込みで漏れなく読め、affects 61件すべてに一言', tot.n === 566 && tot.aff === 61, JSON.stringify(tot));
    await ctx.close();
    /* 照合例：MAT 6:25 / HEB 2:9 / JHN 10:29 は画面の読み・一言が JSON と一致。印なしは評価ラベルなし */
    for (const [ref, book, ch, v] of [['MAT 6:25', 'MAT', 6, 25], ['HEB 2:9', 'HEB', 2, 9], ['JHN 10:29', 'JHN', 10, 29]]) {
      const c = await open(PC, placeUrl(`${book}.${ch}.${v}`), { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text'] }) } });
      await settle(c.page);
      const got = await c.page.$$eval('.cmp-pane[data-unit="text"] .cmp-na28-note .cmp-na28-i', (xs) => xs.map((x) => ({ sbl: x.querySelectorAll('dd')[0].textContent, na: x.querySelectorAll('dd')[1].textContent, note: x.querySelector('.cmp-na28-n') ? x.querySelector('.cmp-na28-n').textContent : null, type: x.querySelector('.cmp-na28-t').textContent })));
      /* #729：読みは違いの部分だけ。MAT 6:25 は追加（SBLGNT φάγητε／NA28 φάγητε ἢ τί πίητε）なので、無い側「（なし）」と足された語句だけ */
      const SHOWN = { 'MAT 6:25': ['（なし）', 'ἢ τί πίητε'] };
      const exp = J.items.filter((i) => i.ref === ref).map((i) => ({ sbl: SHOWN[ref] ? SHOWN[ref][0] : i.sbl, na: SHOWN[ref] ? SHOWN[ref][1] : i.na28, note: i.note, type: i.diffType }));
      check(`#545 ${ref}：読み（#729：違いの部分だけ）・種別・一言が judgments.json と一致`, got.length === 1 && JSON.stringify(got) === JSON.stringify(exp) && !!got[0].note, JSON.stringify(got));
      check(`#545 ${ref}：エラーなし`, !c.page.errors.length, c.page.errors.join(' | '));
      await c.ctx.close();
    }
    /* 印なし（no_effect）：JHN 10:31 は一言・評価ラベルなしで読みだけ。節連動も働く */
    const n = await open(PC, '/prep/jhn/10-29-31', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text'] }) } });
    await settle(n.page);
    const ne = await n.page.$$eval('.cmp-pane[data-unit="text"] .cmp-na28-note .cmp-na28-i', (xs) => xs.map((x) => ({ v: x.querySelector('.cmp-na28-v').textContent, marked: x.classList.contains('is-marked'), note: !!x.querySelector('.cmp-na28-n'), text: x.textContent })));
    const e31 = J.items.find((i) => i.ref === 'JHN 10:31');
    const tail = ne.find((x) => x.v.endsWith(':31'));
    check('#545 印なし項目は読みの提示のみ（一言・印・評価ラベルなし）', e31.judgment === 'no_effect' && tail && !tail.marked && !tail.note && !/影響|問題|差異なし|同じ意味/.test(tail.text) && ne.length === 2, JSON.stringify(ne.map((x) => [x.v, x.marked, x.note])));
    await n.page.evaluate(() => window.__compare.selectVerse(31)); await settle(n.page);
    const vs = await n.page.$$eval('.cmp-pane[data-unit="text"] .cmp-na28-note .cmp-na28-i.cmp-vsel', (xs) => xs.map((x) => x.querySelector('.cmp-na28-v').textContent));
    check('#545 節の選択に連動して該当項目がハイライト', vs.length === 1 && vs[0] === '10:31', vs.join());
    await n.ctx.close();
    /* 範囲表記の項目（LUK 22:19-20） */
    const l = await open(PC, '/prep/luk/22-20', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text'] }) } });
    await settle(l.page);
    const lv = await l.page.$$eval('.cmp-pane[data-unit="text"] .cmp-na28-note .cmp-na28-v', (xs) => xs.map((x) => x.textContent));
    check('#545 節範囲の項目（LUK 22:19–20）が 22:20 の範囲にも出る', lv.join() === '22:19–20', lv.join());
    /* #729：LUK 22:19-20 は両側とも約30語が同じで、違いは末尾だけ。違いの部分＋前後1語だけを出し、長い読みは画面に出さない */
    const lr = await l.page.$$eval('.cmp-pane[data-unit="text"] .cmp-na28-note .cmp-na28-i dd', (xs) => xs.map((x) => x.textContent));
    const lj = J.items.find((i) => i.ref === 'LUK 22:19-20');
    const lhtml = await l.page.evaluate(() => document.body.innerHTML);
    check('#729 LUK 22:19–20：SBLGNT「… τὸ ὑπὲρ ὑμῶν ἐκχυννόμενον」／NA28「… τὸ ἐκχυννόμενον」だけ（データの長い読みは画面のどこにも出ない）', lr.join(' / ') === '… τὸ ὑπὲρ ὑμῶν ἐκχυννόμενον / … τὸ ἐκχυννόμενον' && !lhtml.includes(lj.na28) && !lhtml.includes(lj.sbl) && !lhtml.includes('διδόμενον τοῦτο ποιεῖτε') && !l.page.errors.length, lr.join(' / '));
    await l.ctx.close();
    /* #666：どちらのタブでも本文の下に「本文の違い（N件）」（#685：その後ろに続くのは並行箇所・相互参照の注釈だけ）。違いのある節だけを節番号つきで出し、折りたためる（既定は開く。タブを替えても閉じたまま） */
    const h = await open(PC, '/prep/mat/6-25-27');
    const t1 = await h.page.evaluate(() => { const d = document.querySelector('.cmp-pane[data-unit="text"] .cmp-na28-note details'); return d ? { s: d.querySelector('summary').textContent, open: d.open, items: [...d.querySelectorAll('.cmp-na28-v')].map((x) => x.textContent).join(), last: [...d.closest('.cmp-body').children].slice([...d.closest('.cmp-body').children].indexOf(d.parentElement) + 1).every((x) => x.matches('.cmp-face-note')) } : null; });
    const exp = J.items.filter((i) => /^MAT 6:2[5-7]$/.test(i.ref)).length;
    await h.page.click('.cmp-pane[data-unit="text"] .cmp-na28-s'); await h.page.waitForTimeout(150);
    await setUnit(h.page, 0, 'read'); await settle(h.page);
    const t2 = await h.page.evaluate(() => { const d = document.querySelector('.cmp-pane[data-unit="read"] .cmp-na28-note details'); return d ? { s: d.querySelector('summary').textContent, open: d.open } : null; });
    check('#666 本文の違い：比較のタブで本文の下に「本文の違い（N件）」・既定で開く・違いのある節だけ節番号つき。「読む」のタブにも出て、閉じた状態を保つ', t1 && exp > 0 && t1.s === `本文の違い（${exp}件）` && t1.open && t1.items.split(',').length === exp && t1.items.split(',').every((v) => /^6:2[5-7]/.test(v)) && t1.last && t2 && t2.s === t1.s && t2.open === false && !h.page.errors.length, JSON.stringify({ t1, t2, exp }) + h.page.errors.join('|'));
    await h.ctx.close();
    const m = await open(SP, '/prep/mat/6-25');
    await settle(m.page);
    await openTab(m.page, 'cmp'); await settle(m.page);
    /* #726：スマホ幅では本文の下でなく、1節ずつの各節の頁（本文の行の下）に「本文の違い」を付ける */
    const mu = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), n: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-page .cmp-vd-box .cmp-na28-n').length, under: document.querySelectorAll('.cmp-pane .cmp-na28-note').length, opts: [...document.querySelectorAll('.cmp-pane-h button, .cmp-pane-h option')].filter((x) => /本文の違い|底本/.test(x.textContent)).length }));
    check('#545 モバイルでも本文の違いが出る（#726：1節ずつの節の頁に。本文の下には出さない。#666：面の単位・タブとしては選ばない）', JSON.stringify(mu.u) === '["read"]' && mu.n === 1 && mu.under === 0 && mu.opts === 0 && !m.page.errors.length, JSON.stringify(mu) + m.page.errors.join('|'));
    await m.ctx.close();
  }

  /* ───── #548：著者プロファイル・タイトル・ファビコン ───── */
  {
    const A = readJson('assets/data/igsd/sense-by-author.json');
    const senseMap = readJson('assets/data/igsd/sense-map.json');
    const toks = readJson('bible_data/nt/ROM/1.json');
    const paul = A.meta.groups.find((g) => g.books.includes('ROM'));
    let total = 0, lemmas = 0;
    for (const L of Object.values(A.lemmas)) { let n = 0; for (const r of Object.values(L.senses)) n += r[paul.id] || 0; total += n; if (n) lemmas++; }
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const opts = await genreUnits(page, 'dist');
    check('#548 （#603）「著者別の語義分布」はジャンル「分布」の先頭', opts[0] === 'author', opts.join(','));
    check('#548 既定の構成では著者データを取得しない', !page.reqs.some((u) => u.includes('sense-by-author')), '');
    const title = await page.title();
    const head = await page.evaluate(() => ({ icon: document.querySelector('link[rel="icon"]').getAttribute('href'), app: document.querySelector('meta[name="apple-mobile-web-app-title"]').content, touch: document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href') }));
    check('#548 タイトル「FishGate：ローマ人への手紙 1:1–7」、ホーム画面名「FishGate」', title === 'FishGate：ローマ人への手紙 1:1–7' && head.app === 'FishGate', `${title} / ${head.app}`);
    check('#548 ファビコンは build-icon.svg（apple-touch-icon は #546 のまま）', head.icon === '/icons/build-icon.svg' && head.touch === '/icons/build-apple-touch-icon.png' && fs.existsSync(path.join(PUB, 'icons/build-icon.svg')), JSON.stringify(head));
    await setUnit(page, 1, 'author');
    check('#548 用例の中の名前「著者ごと」（#771）', (await page.$eval('.cmp-pane[data-insp="1"] .cmp-ichip[data-idist="author"]', (o) => o.textContent)) === '著者ごと', '');
    check('#548 選ぶと取得して表示し、保存構成に入る', page.reqs.some((u) => u.includes('sense-by-author')) && (await page.evaluate(() => window.__compare.config.insp.dist)) === 'author', '');
    const hd = await page.$eval('.cmp-pane[data-unit="author"] .cmp-author-h', (el) => el.textContent);
    const disp = (x) => (x > 0 && x < 1 ? '1未満' : Math.round(x).toLocaleString('ja-JP'));
    const v1 = toks.filter((t) => Number(t.verse) === 1);
    const v1Assigned = v1.filter((t) => senseMap[t.verseId]).length;
    check('#548 （#771）見出しは節と凡例（太字＝この書の著者）の1行だけ。語数・総用例は並べない', hd === '1節太字＝この書の著者（パウロ）' && total > 0 && lemmas > 0, hd);
    /* δοῦλος（ROM 1:1）ほか、節1の全カードの分布を JSON と照合 */
    const cards = await page.$$eval('.cmp-pane[data-unit="author"] .cmp-acard', (cs) => cs.map((c) => ({ vid: c.dataset.vid, rows: [...c.querySelectorAll('.cmp-adist-r')].map((r) => [r.dataset.author, r.querySelector('.cmp-adist-n').textContent, r.classList.contains('is-cur')]) })));
    const bad = [];
    for (const c of cards) {
      const [st, sid] = senseMap[c.vid].split(':');
      const row = A.lemmas[st].senses[sid];
      const exp = A.meta.groups.map((g) => [g.id, disp(row[g.id] || 0), g.id === paul.id]);
      if (JSON.stringify(exp) !== JSON.stringify(c.rows)) bad.push(c.vid);
    }
    const doulos = cards.find((c) => c.vid === v1.find((t) => t.lemma === 'δοῦλος').verseId);
    check('#548 ROM 1:1 の語義の著者別件数が sense-by-author.json と一致（δοῦλος を含む、9著者、パウロを強調）', cards.length === v1Assigned && !bad.length && doulos && doulos.rows.length === 9, `カード=${cards.length} 不一致=${bad.join(',') || 'なし'} δοῦλος=${doulos ? JSON.stringify(doulos.rows.filter((r) => r[1] !== '0')) : 'なし'}`);
    /* 選択連動：別の節の語を押すと著者の面がその節に差し替わり、該当カードが選択状態に */
    const t5 = toks.find((t) => Number(t.verse) === 5 && senseMap[t.verseId]);
    /* #616：本文の語を押すとインスペクタは語タブに移るので、分布の選択連動は選択そのもの（分布のカードの見出し・節番号と同じ経路）で確かめる */
    await page.evaluate((v) => window.__compare.selectToken(v), t5.verseId); await settle(page);
    const s5 = await page.evaluate(() => ({ ref: document.querySelector('.cmp-author-h').textContent, sel: [...document.querySelectorAll('.cmp-acard.cmp-sel')].map((c) => c.dataset.vid) }));
    check('#548 本文の語の選択に連動（節の差し替え・該当カードの選択）', s5.ref.startsWith('5節') && s5.sel.join() === t5.verseId, JSON.stringify(s5));
    check('#548 エラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
    /* 保存構成の復元 */
    const r2 = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'author'] }) } });
    check('#548 保存構成（author 入り）を復元', JSON.stringify(await r2.page.evaluate(() => window.__compare.visibleUnits())) === '["text","author"]' && (await r2.page.$$('.cmp-acard')).length > 0, '');
    await r2.ctx.close();
    /* リーダーのタイトル・ファビコンは不変 */
    const rd = await browser.newContext({ viewport: PC });
    const rp = await rd.newPage();
    await rp.goto(base + '/ROM/1'); await rp.waitForTimeout(1500);
    const rh = await rp.evaluate(() => ({ t: document.title, icon: (document.querySelector('link[rel="icon"]') || {}).href || '' }));
    check('#548 リーダーのタイトル・ファビコンは変わらない', !rh.t.includes('/prep') && !rh.icon.includes('build-icon') && rh.icon.includes('favicon'), JSON.stringify(rh));
    await rd.close();
  }

  /* ───── #549：語別の共起分布 ───── */
  {
    const C = readJson('assets/data/igsd/cooccurrence.json');
    const senseMap = readJson('assets/data/igsd/sense-map.json');
    const index = readJson('assets/data/igsd/index.json');
    const alias = readJson('assets/data/igsd/strong-alias.json').aliases;
    const toks = readJson('bible_data/nt/ROM/1.json');
    const CONTENT = new Set(['noun', 'verb', 'adj']);
    /* 独立の数え直し（生成スクリプトとは別の実装）：NT 全章を globalIdx 順に並べ、after が . · ;（U+037E）で文を区切り、
       書の切れ目でも区切る。同じ文に出た内容語（名詞・動詞・形容詞）の組を文ごとに1回数える */
    const all = [];
    const ntDir = path.join(PUB, 'bible_data/nt');
    for (const b of fs.readdirSync(ntDir)) for (const f of fs.readdirSync(path.join(ntDir, b))) all.push(...JSON.parse(fs.readFileSync(path.join(ntDir, b, f), 'utf8')));
    all.sort((x, y) => Number(x.globalIdx) - Number(y.globalIdx));
    const sentences = [];
    let cur = new Set(), bk = null;
    for (const t of all) {
      if (bk !== null && t.book !== bk) { sentences.push(cur); cur = new Set(); }
      bk = t.book;
      if (t.strong && CONTENT.has(t.class)) cur.add(t.strong);
      if (['.', '·', ';'].includes(t.after)) { sentences.push(cur); cur = new Set(); }
    }
    sentences.push(cur);
    const pairN = (a, b) => sentences.reduce((n, x) => n + (x.has(a) && x.has(b) ? 1 : 0), 0);
    const totalN = (a) => all.filter((t) => t.strong === a && CONTENT.has(t.class)).length;
    const badRe = [];
    for (const st of ['G26', 'G1401', 'G2822', 'G4102', 'G3056']) {
      const e = C[st];
      if (!e || e.total !== totalN(st)) { badRe.push(`${st}:total`); continue; }
      for (const [o, n] of e.pairs.slice(0, 8)) if (pairN(st, o) !== n) badRe.push(`${st}-${o}:${n}≠${pairN(st, o)}`);
    }
    check('#549 cooccurrence.json の総用例と上位8件を bible_data から文単位で独立に数え直して一致（ἀγάπη・δοῦλος・κλητός・πίστις・λόγος）', !badRe.length, badRe.join(',') || `ἀγάπη 総${C.G26.total}：${C.G26.pairs.slice(0, 6).map((p) => C[p[0]].lemma + ' ' + p[1]).join('・')}`);
    check('#549 相手は件数順・最大30件・3件以上で、機能語（冠詞 G3588・接続詞 G2532）を含まない', Object.values(C).every((e) => e.pairs.length <= 30 && e.pairs.every((p, i) => p[1] >= 3 && (i === 0 || e.pairs[i - 1][1] >= p[1]))) && !C.G3588 && !Object.values(C).some((e) => e.pairs.some((p) => p[0] === 'G3588' || p[0] === 'G2532')), `収録 ${Object.keys(C).length}`);

    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const opts = await genreUnits(page, 'dist');
    check('#549 （#603）ジャンル「分布」で「語別の共起分布」が「著者別の語義分布」の直後', opts.indexOf('cooc') === opts.indexOf('author') + 1, opts.join(','));
    check('#549 既定の構成では共起データ・index.json を取得しない', !page.reqs.some((u) => u.includes('cooccurrence') || u.includes('igsd/index.json')), '');
    await setUnit(page, 1, 'cooc');
    check('#549 用例の中の名前「一緒に出る語」（#771）', (await page.$eval('.cmp-pane[data-insp="1"] .cmp-ichip[data-idist="cooc"]', (o) => o.textContent)) === '一緒に出る語', '');
    check('#549 選ぶと取得して表示し、保存構成に入る', page.reqs.some((u) => u.includes('cooccurrence')) && (await page.evaluate(() => window.__compare.config.insp.dist)) === 'cooc', '');
    const hd = await page.$eval('.cmp-pane[data-unit="cooc"] .cmp-cooc-h', (el) => el.textContent);
    const v1 = toks.filter((t) => Number(t.verse) === 1);
    const v1Assigned = v1.filter((t) => senseMap[t.verseId]);
    check('#549 （#771）見出し：節と並べ方だけ（基準の違う語数は出さない）', hd === '1節同じ文に出る語・多い順に8語まで', hd);
    const rows = await page.$$eval('.cmp-pane[data-unit="cooc"] .cmp-ccard', (cs) => cs.map((c) => ({ vid: c.dataset.vid, total: (c.querySelector('.cmp-acard-all') || {}).textContent || '', none: !!c.querySelector('.cmp-cooc-none'), pairs: [...c.querySelectorAll('.cmp-adist-r')].map((r) => [r.dataset.strong, Number(r.querySelector('.cmp-adist-n').textContent.replace(/,/g, '')), r.querySelector('.cmp-gk-l').textContent, (r.querySelector('.cmp-cdist-s') || {}).textContent || '']) })));
    const idxBy = new Map();
    for (const e of index) for (const st of (e.strongs && e.strongs.length ? e.strongs : [e.strong])) if (!idxBy.has(st)) idxBy.set(st, e);
    const bad = [];
    for (const r of rows) {
      const t = v1.find((x) => x.verseId === r.vid);
      const e = C[t.strong];
      if (!CONTENT.has(t.class) || !e) { if (!r.none || r.pairs.length) bad.push(r.vid + ':none'); continue; }
      if (r.total !== `この語の用例 ${e.total.toLocaleString('ja-JP')}`) bad.push(r.vid + ':total');
      const exp = e.pairs.slice(0, 8).map(([o, n]) => { const ie = idxBy.get(o) || idxBy.get(alias[o]); return [o, n, C[o].lemma, ie ? [...new Set(ie.senses.map((x) => x.label))].join('／') : '']; });
      if (JSON.stringify(exp) !== JSON.stringify(r.pairs)) bad.push(r.vid);
    }
    const doulos = rows.find((r) => r.vid === v1.find((t) => t.lemma === 'δοῦλος').verseId);
    check('#549 ROM 1:1 の割り当て済みの語ごとに1行、上位8件の相手・件数・見出し語・語義ラベルが cooccurrence.json／index.json と一致（δοῦλος を含む）', rows.length === v1Assigned.length && !bad.length && doulos && doulos.pairs.length === 8, `行=${rows.length} 不一致=${bad.join(',') || 'なし'} δοῦλος=${doulos ? doulos.pairs.map((p) => p[2] + ' ' + p[1]).join('・') : 'なし'}`);
    const t5 = toks.find((t) => Number(t.verse) === 5 && senseMap[t.verseId]);
    /* #616：本文の語を押すとインスペクタは語タブに移るので、分布の選択連動は選択そのもの（分布のカードの見出し・節番号と同じ経路）で確かめる */
    await page.evaluate((v) => window.__compare.selectToken(v), t5.verseId); await settle(page);
    const s5 = await page.evaluate(() => ({ ref: document.querySelector('.cmp-cooc-h').textContent, sel: [...document.querySelectorAll('.cmp-ccard.cmp-sel')].map((c) => c.dataset.vid) }));
    check('#549 本文の語の選択に連動（節の差し替え・該当行の選択）', s5.ref.includes('5節') && s5.sel.join() === t5.verseId, JSON.stringify(s5));
    check('#549 エラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
    const r2 = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'cooc'] }) } });
    check('#549 保存構成（cooc 入り）を復元', JSON.stringify(await r2.page.evaluate(() => window.__compare.visibleUnits())) === '["text","cooc"]' && (await r2.page.$$('.cmp-ccard')).length > 0 && !r2.page.errors.length, r2.page.errors.join(' | '));
    await r2.ctx.close();
    /* モバイル：下部ナビには足さない（分割の下段では選べる） */
    const m = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'cooc', split: true, lower: 'dict', tr: 'JA1955' } }) } });
    await settle(m.page);
    /* #719：語を選んでいないので、保存構成の面が分布でも本文で開く（語の詳細は語を選んでから「語義を見る」で開く）。分布は語の詳細のタブ→チップ */
    const m0 = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), nav: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()), on: (document.querySelector('#cmp-mnav .pnav-i.on') || {}).dataset?.pnav }));
    await setUnit(m.page, 0, 'cooc');
    const mu = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), wd: !!document.querySelector('#cmp-pn [data-pn="dict"].on'), panes: document.querySelectorAll('#cmp-pn .cmp-pane').length, rows: document.querySelectorAll('#cmp-pn .cmp-use-s[data-use="cooc"] .cmp-ccard').length }));
    check('#549 モバイル（#646→#719）：下部ナビは3項目、語を選ばずに開くと本文。パネルの「辞書」の用例で表示できる（#775。保存構成の分割は使わず、本文が土台）', JSON.stringify(m0.u) === '["read"]' && JSON.stringify(m0.nav) === '["ホーム","読む","書き出す"]' && m0.on === 'text' && JSON.stringify(mu.u) === '["read"]' && mu.wd && mu.panes === 1 && mu.rows > 0 && !m.page.errors.length, JSON.stringify({ m0, mu }) + m.page.errors.join('|'));
    await m.ctx.close();
  }

  /* ───── #550：自分の訳文 ───── */
  {
    const SAMPLE = [
      '1 キリスト・イエスの僕、召された使徒パウロ（試しの訳）',
      '2 この福音は（試しの訳）',
      '  番号のない行は2節の続き',
      '3. 御子に関するもの（試しの訳）',
      '4: 力ある神の子（試しの訳）',
      '5 恵みと使徒の務め（試しの訳）',
      '7 ローマにいる、神に愛された人々へ（試しの訳）',
      '9 範囲外の節（試しの訳）',
      '範囲外の節の続き',
    ].join('\n');
    const MARK = '試しの訳';
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    page.on('dialog', (d) => d.accept());
    const posted = [];
    page.on('request', (r) => { if ((r.postData() || '').includes(MARK) || decodeURIComponent(r.url()).includes(MARK)) posted.push(r.url()); });
    /* #603：単位「自分の訳文」は本文の材料「取り込んだ訳」に移った。#708：取り込み・管理は入力のポップアップで開く */
    const MINE = POP;
    const units = await allUnits(page);
    check('#550 （#603）面の単位に「自分の訳文」は無く、本文の面のメニューに取り込みの入口は無い（#771：入口は記録タブだけ）', !units.includes('mine') && !(await page.$('.cmp-tmenu [data-act="mine-mgr"]')), units.join(','));
    const before = page.reqs.length;
    await openMgr(page);
    const empty = await page.evaluate((M) => {
      const b = document.querySelector(`${M} .cmp-mpop-b`);
      return { view: document.querySelector('.cmp-pane[data-unit="text"]').dataset.view || '', ta: !!b.querySelector('textarea.cmp-mine-in'), note: (b.querySelector('.cmp-mine-note') || {}).textContent || '', verses: b.querySelectorAll('.cmp-verse').length, unit: window.__compare.config.insp.tab };   /* #771：入口は記録タブなので、後ろは記録タブのまま */
    }, MINE);
    check('#550 （#708）空のときは貼り付けの案内と入力欄だけで、端末保存の一文がある（入力のポップアップの中）。本文の面・他の面はそのまま', empty.view === '' && empty.ta && empty.verses === 0 && empty.note.includes('この端末のブラウザにだけ保存') && empty.note.includes('貼った本文も消えます') && empty.unit === 'collected', JSON.stringify(empty));
    check('#550 この画面はデータを取得しない', page.reqs.slice(before).filter((u) => !u.startsWith('/assets/fonts/')).every((u) => !u.startsWith('/assets/') && !u.startsWith('/bible_data/') && !u.startsWith('/translations/')), page.reqs.slice(before).join(' '));
    await page.fill(`${MINE} textarea.cmp-mine-in`, SAMPLE);
    await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
    const got = await page.evaluate((M) => ({
      rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-mine-t')].map((el) => [el.dataset.v, el.querySelector('.cmp-missing') ? null : el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length)]),
      msg: (document.querySelector(`${M} .cmp-mine-msg`) || {}).textContent || '',
      store: localStorage.getItem('compare_texts_v2'),
      mats: window.__compare.config.mats,
    }), MINE);
    const want = [['1', 'キリスト・イエスの僕、召された使徒パウロ（試しの訳）'], ['2', 'この福音は（試しの訳）\n番号のない行は2節の続き'], ['3', '御子に関するもの（試しの訳）'], ['4', '力ある神の子（試しの訳）'], ['5', '恵みと使徒の務め（試しの訳）'], ['6', null], ['7', 'ローマにいる、神に愛された人々へ（試しの訳）']];
    check('#550 （#708：保存するとその場で本文の面に）節ごとに並ぶ（区切り「 」「.」「:」を吸収、番号のない行は直前の節へ、6節は「（未入力）」）', JSON.stringify(got.rows) === JSON.stringify(want), JSON.stringify(got.rows));
    const st = JSON.parse(got.store || '{}');
    check('#550 範囲外の節（9）とその続きは取り込まない', !JSON.stringify(st).includes('範囲外') && got.msg.includes('範囲外の節（9）'), got.msg);
    const missing = await page.$eval('.cmp-pane[data-unit="text"] .cmp-mine-t[data-v="6"]', (el) => el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length));
    check('#550 未入力の節は薄い「（未入力）」だけ', missing === '（未入力）', missing);
    check('#603 取り込んだ訳名は本文の材料に加わる', got.mats.join() === 'greek,tr:JA1955,tr:WEB,mine:手元の訳', got.mats.join());
    /* ポップアップを閉じると、取り込んだ訳の行が節ごとに積まれている（未入力の節は「（未入力）」） */
    await closePop(page); await settle(page);
    const back = await page.evaluate(() => {
      const b = document.querySelector('.cmp-pane[data-unit="text"] .cmp-body');
      const body = (el) => el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length);
      return { view: b.closest('.cmp-pane').dataset.view || '', rows: [...b.querySelectorAll('.cmp-mine-t')].map((el) => [el.dataset.v, el.querySelector('.cmp-missing') ? null : body(el)]), order: [...b.querySelectorAll('.cmp-verse[data-v="1"] .cmp-verse-b > *')].map((el) => el.dataset.code || 'GK'), entry: b.querySelectorAll('[data-mine="pop"]').length };
    });
    check('#603 （#708）閉じると、材料の行が固定の順（ギリシャ語・訳・取り込んだ訳）で節ごとに積まれ、本文の面に取り込みのボタンは無い（#771：入口は記録のタブだけ）', !back.view && JSON.stringify(back.rows) === JSON.stringify(want) && back.order.join() === 'GK,JA1955,WEB,MINE' && back.entry === 0, JSON.stringify(back));
    /* 節の粒度の連動：本文の語を押すと取り込んだ訳の同じ節が目立つ。語の粒度のハイライトは無い */
    const toks = readJson('bible_data/nt/ROM/1.json');
    const t3 = toks.find((t) => Number(t.verse) === 3);
    await page.click(`.cmp-pane[data-unit="text"] [data-token-id="${Number(t3.tokenId)}"]`); await page.waitForTimeout(200);
    const hl = await page.evaluate(() => ({ v: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-mine-t.cmp-vsel')].map((el) => el.dataset.v), sel: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-mine-t .cmp-sel').length }));
    check('#550 連動は節の粒度（3節の語を押すと取り込んだ訳の3節が目立つ。語の粒度のハイライトなし）', hl.v.length === 1 && hl.v[0] === '3' && hl.sel === 0, JSON.stringify(hl));
    /* #616：訳文の箱はクリックしても選択を変えない。節を選ぶのは節番号のボタン */
    await page.click('.cmp-pane[data-unit="text"] .cmp-vh[data-v="5"]'); await page.waitForTimeout(200);
    const hl5 = await page.evaluate(() => ({ v: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-tr.cmp-vsel')].map((el) => el.dataset.v), d: document.querySelector('.cmp-pane[data-unit="dict"] .cmp-dict-ref').textContent }));
    check('#550 節番号（5）を押すと取り込んだ訳の同じ節の行が目立ち、辞書もその節になる（#616：訳文の箱は押しても何もしない）', hl5.v.length === 3 && hl5.v.every((v) => v === '5') && /^5節$/.test(hl5.d), JSON.stringify(hl5));
    check('#550 貼った本文はネットワークに送られない（localStorage のみ）', !posted.length && !!st['ROM.1'] && Object.keys(st['ROM.1'].entries[0].verses).length === 6 && st['ROM.1'].entries[0].label === '手元の訳', posted.join(' '));
    check('#550 エラーなし', !page.errors.length, page.errors.join(' | '));
    /* 再読み込みで復元（材料に入ったまま、本文の面に出る） */
    await page.reload();
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane[data-unit="text"] .cmp-mine-t'), null, { timeout: 20000 });
    const again = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-mine-t', (els) => els.map((el) => [el.dataset.v, el.querySelector('.cmp-missing') ? null : el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length)]));
    check('#550 再読み込みしても貼った本文が復元される', JSON.stringify(again) === JSON.stringify(want), JSON.stringify(again));
    /* 貼り直し（上書き）：本文の面の「入れる／直す」から開き、比較セットの「貼り直す」。範囲内の節だけ置き換わる */
    await openMine(page); await page.waitForSelector(`${MINE}:not([hidden]) .cmp-mine-set`);
    await page.click(`${MINE} .cmp-mine-set li[data-label="手元の訳"] [data-mine="edit"]`);
    const pre = await page.$eval(`${MINE} textarea.cmp-mine-in`, (el) => el.value);
    await page.fill(`${MINE} textarea.cmp-mine-in`, '6 六節だけの貼り直し（試しの訳）');
    await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(400);
    const ow = (await textMine(page)).map((r) => r[1]);
    check('#550 貼り直しは上書き（入力欄には今の本文が入っていて、取り込むと範囲の節が置き換わる）', pre.startsWith('1 キリスト') && JSON.stringify(ow) === JSON.stringify([null, null, null, null, null, '六節だけの貼り直し（試しの訳）', null]), JSON.stringify(ow));
    /* 別の範囲の保存分には触れない：ROM 1:8-9 に貼ってから 1:1-7 を削除 */
    await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('compare_texts_v2')); d['ROM.1'].entries[0].verses['8'] = '八節（試しの訳）'; localStorage.setItem('compare_texts_v2', JSON.stringify(d)); });
    await page.click(`${MINE} .cmp-mine-set li[data-label="手元の訳"] [data-mine="delete"]`); await page.waitForTimeout(200); await page.click(`${MINE} .cmp-mine-set li[data-label="手元の訳"] [data-mine="delete-yes"]`); await page.waitForTimeout(200);
    const del = await page.evaluate((M) => ({ store: JSON.parse(localStorage.getItem('compare_texts_v2') || '{}'), ta: !!document.querySelector(`${M} textarea.cmp-mine-in`) }), MINE);
    check('#550 削除はこの箇所の分だけ（範囲外の8節は残り、画面は貼り付けの案内に戻る）', JSON.stringify(del.store) === JSON.stringify({ 'ROM.1': { entries: [{ label: '手元の訳', verses: { 8: '八節（試しの訳）' } }], set: ['手元の訳'] } }) && del.ta, JSON.stringify(del));
    check('#550 （#603）保存構成の材料に入る', (await page.evaluate(() => window.__compare.config.mats)).includes('mine:手元の訳'), '');
    await ctx.close();
    /* モバイル：旧構成（分割の下段が mine）は本文の材料に読み替わる。下部ナビは増やさない */
    const m = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'text', split: true, lower: 'mine', tr: 'JA1955' } }), compare_mytext_v1: JSON.stringify({ 'ROM.1': { 1: '一節（試しの訳）' } }) } });
    await openTab(m.page, 'cmp'); await settle(m.page);
    const mu = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), mats: window.__compare.config.mats, nav: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()), rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-mine-t')].map((el) => el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length)) }));
    check('#550 （#603）モバイルの旧構成（下段＝自分の訳文）は本文の材料に読み替わり、比較に行が出る。下部ナビは3項目（#719）（#646：1面）', JSON.stringify(mu.u) === '["read"]' && mu.mats.includes('mine:自分の訳文') && JSON.stringify(mu.nav) === '["ホーム","読む","書き出す"]' && mu.rows[0] === '一節（試しの訳）' && mu.rows.length === 7 && !m.page.errors.length, JSON.stringify(mu) + m.page.errors.join('|'));
    await m.ctx.close();
  }

  /* ───── #561：自分の訳文を訳名つきで複数保持・比較セット・並列表示 ───── */
  {
    /* 本文は試しの文字列だけ（実際の訳文は使わない） */
    const A = 'ルカの福音書 2:1–5（新改訳2017／YouVersion）\n1 甲一（試しの訳）\n2 甲二（試しの訳）\n3 甲三（試しの訳）\n4 甲四（試しの訳）\n5 甲五（試しの訳）';
    const B = 'ルカによる福音書 2:1–5（新共同訳／BibleGateway）\n1 乙一（試しの訳）\n2 乙二（試しの訳）\n4 乙四（試しの訳）';
    const MINE = POP;   /* #708：入力・比較セットの管理はポップアップの中。表示は本文の面（TXT） */
    const TXT = '.cmp-pane[data-unit="text"]';
    const { ctx, page } = await open(PC, '/prep/luk/2-1-5');
    page.on('dialog', (d) => d.accept());
    const posted = [];
    page.on('request', (r) => { if ((r.postData() || '').includes('試しの訳') || decodeURIComponent(r.url()).includes('試しの訳')) posted.push(r.url()); });
    await openMgr(page);
    const lab0 = await page.$eval(`${MINE} .cmp-mine-label`, (el) => el.value);
    await page.fill(`${MINE} textarea.cmp-mine-in`, A);
    const lab1 = await page.$eval(`${MINE} .cmp-mine-label`, (el) => el.value);
    check('#561 訳名欄：最初は「手元の訳」、拡張機能のラベル形の1行目を貼ると訳名（新改訳2017）が入る', lab0 === '手元の訳' && lab1 === '新改訳2017', `${lab0} → ${lab1}`);
    await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
    const s1 = await page.evaluate(([M, T]) => ({ msg: document.querySelector(`${M} .cmp-mine-msg`).textContent, labs: [...new Set([...document.querySelectorAll(`${T} .cmp-mine-t`)].map((el) => el.dataset.label))], rows: document.querySelectorAll(`${T} .cmp-mine-t`).length, cols: !!document.querySelector(`${T} .cmp-cols`) }), [MINE, TXT]);
    check('#561 （#708）1訳だけ：本文の面にその訳名の行が5節。ラベル行は本文に入れず、取りこぼしの行としても数えない', JSON.stringify(s1.labs) === '["新改訳2017"]' && s1.rows === 5 && !s1.cols && s1.msg.startsWith('「新改訳2017」として5節') && !s1.msg.includes('より前'), JSON.stringify(s1));
    /* #708：保存の後もポップアップは開いたまま、訳名欄は空で次の訳を貼れる（旧「別の訳を取り込む」） */
    const lab2 = await page.$eval(`${MINE} .cmp-mine-label`, (el) => el.value);
    await page.fill(`${MINE} textarea.cmp-mine-in`, B);
    await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
    await page.waitForTimeout(200);
    const par = await page.evaluate(([M, T]) => {
      const b = document.querySelector(`${T} .cmp-body`);
      const body = (el) => el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length);
      return {
        cols: !!b.querySelector('.cmp-cols'),
        blocks: [...b.querySelectorAll('section.cmp-verse')].map((sec) => [sec.dataset.v, sec.querySelectorAll('.cmp-vh').length, [...sec.querySelectorAll('.cmp-mine-t')].every((el) => el.dataset.v === sec.dataset.v)]),
        heads: [...b.querySelectorAll('.cmp-verse[data-v="1"] .cmp-mine-t .cmp-tr-tag')].map((el) => el.textContent),
        rows: [1, 2, 3, 4, 5].map((v) => [...b.querySelectorAll(`.cmp-mine-t[data-v="${v}"]`)].map((el) => `${el.dataset.label}:${body(el)}`)),
        hsc: b.scrollWidth <= b.clientWidth + 1,
        st: [...document.querySelectorAll(`${M} .cmp-mine-set li`)].map((li) => li.textContent.replace(/(貼り直す|貼る|訳文を削除|削除|↑|セットから外す|外す|記録のコピーに入れる)/g, '').trim()),
        store: JSON.parse(localStorage.getItem('compare_texts_v2')),
      };
    }, [MINE, TXT]);
    const wantRows = [
      ['新改訳2017:甲一（試しの訳）', '新共同訳:乙一（試しの訳）'], ['新改訳2017:甲二（試しの訳）', '新共同訳:乙二（試しの訳）'], ['新改訳2017:甲三（試しの訳）', '新共同訳:（未入力）'],
      ['新改訳2017:甲四（試しの訳）', '新共同訳:乙四（試しの訳）'], ['新改訳2017:甲五（試しの訳）', '新共同訳:（未入力）'],
    ];
    check('#561 2訳目は空の訳名欄から取り込み、比較セットの末尾に入る', lab2 === '' && JSON.stringify(par.store['LUK.2'].set) === '["新改訳2017","新共同訳"]', lab2 + ' ' + JSON.stringify(par.store['LUK.2'].set));
    check('#561 （#708：本文の面）並列表示：1節＝1ブロック（列カラムなし）、その中に訳ごとの行を訳名の札つきで積み、節が揃い、欠けた節（新共同訳の3・5節）は「（未入力）」の行、横にはみ出さない',
      !par.cols && JSON.stringify(par.blocks) === JSON.stringify([1, 2, 3, 4, 5].map((v) => [String(v), 1, true])) && JSON.stringify(par.heads) === '["新改訳2017","新共同訳"]' && JSON.stringify(par.rows) === JSON.stringify(wantRows) && par.hsc, JSON.stringify([par.cols, par.blocks, par.heads, par.rows, par.hsc]));
    check('#561 （#708：ポップアップの比較セット）各訳の取り込み状況（取り込み済み（n節）／まだ）', JSON.stringify(par.st) === JSON.stringify(['新改訳2017取り込み済み（5節）', '新共同訳取り込み済み（3節）']), JSON.stringify(par.st));
    /* 節の連動：同じ節の取り込んだ訳の行が目立つ。#708：ポップアップを閉じてから本文の面で押す */
    await closePop(page);
    await page.click(`${TXT} .cmp-vh[data-v="2"]`); await page.waitForTimeout(200);
    const hl2 = await page.evaluate((T) => ({ m: [...document.querySelectorAll(`${T} .cmp-mine-t.cmp-vsel`)].map((el) => el.dataset.v + el.dataset.label), t: [...document.querySelectorAll(`${T} .cmp-tr.cmp-vsel`)].map((el) => el.dataset.v) }), TXT);
    await page.click(`${TXT} .cmp-mine-t[data-label="新共同訳"][data-v="4"]`); await page.waitForTimeout(200);
    const hl4 = await page.evaluate((T) => [...document.querySelectorAll(`${T} .cmp-mine-t.cmp-vsel`)].map((el) => el.dataset.v + el.dataset.label), TXT);
    check('#561 節番号を押すと節ブロックの全行が目立つ。ブロック内の行を押しても選択は変わらない（#616：訳文の箱はクリック不可）', JSON.stringify(hl2.m) === '["2新改訳2017","2新共同訳"]' && hl2.t.length && hl2.t.every((v) => v === '2') && JSON.stringify(hl4) === '["2新改訳2017","2新共同訳"]', JSON.stringify([hl2, hl4]));
    await openMine(page); await page.waitForSelector(`${MINE}:not([hidden]) .cmp-mine-set`);
    /* 同じ訳名の貼り直しは、その訳の範囲の節だけを置き換える（範囲外の保存分・他の訳はそのまま） */
    await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('compare_texts_v2')); d['LUK.2'].entries[1].verses['8'] = '乙八（試しの訳）'; localStorage.setItem('compare_texts_v2', JSON.stringify(d)); });
    await page.click(`${MINE} .cmp-mine-set li[data-label="新共同訳"] [data-mine="edit"]`);
    const pre = await page.evaluate((M) => ({ lab: document.querySelector(`${M} .cmp-mine-label`).value, ta: document.querySelector(`${M} .cmp-mine-in`).value }), MINE);
    await page.fill(`${MINE} textarea.cmp-mine-in`, '3 乙三（試しの訳）');
    await page.click(`${MINE} [data-mine="import"]`); await page.waitForTimeout(200);
    const rp = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_texts_v2'))['LUK.2'].entries);
    check('#561 貼り直し：入力欄に訳名と今の本文、取り込むと新共同訳の範囲の節だけ置き換わる（範囲外の8節・新改訳2017はそのまま）',
      pre.lab === '新共同訳' && pre.ta.startsWith('1 乙一') && JSON.stringify(rp[1].verses) === JSON.stringify({ 3: '乙三（試しの訳）', 8: '乙八（試しの訳）' }) && Object.keys(rp[0].verses).length === 5, JSON.stringify(rp));
    /* 比較セットの並べ替え・外す・加える・予定の訳名 */
    const heads1 = () => page.$$eval(`${TXT} .cmp-verse[data-v="1"] .cmp-mine-t .cmp-tr-tag`, (els) => els.map((el) => el.textContent));
    await page.click(`${MINE} .cmp-mine-set li[data-label="新共同訳"] [data-mine="up"]`); await page.waitForTimeout(250);
    const headsUp = await heads1();
    await page.click(`${MINE} .cmp-mine-set li[data-label="新共同訳"] [data-mine="unset"]`); await page.waitForTimeout(250);
    const un = await page.evaluate((M) => ({ set: [...document.querySelectorAll(`${M} .cmp-mine-set:not(.cmp-mine-out) li`)].map((li) => li.dataset.label), out: [...document.querySelectorAll(`${M} .cmp-mine-out li`)].map((li) => li.dataset.label) }), MINE);
    const headsUn = await heads1();
    await page.click(`${MINE} .cmp-mine-out li[data-label="新共同訳"] [data-mine="addset"]`); await page.waitForTimeout(150);
    await page.fill(`${MINE} .cmp-mine-addin`, '口語訳');
    await page.click(`${MINE} [data-mine="plan"]`); await page.waitForTimeout(250);
    const pl = await page.evaluate(([M, T]) => ({ heads: [...document.querySelectorAll(`${T} .cmp-verse[data-v="1"] .cmp-mine-t .cmp-tr-tag`)].map((el) => el.textContent), st: (document.querySelector(`${M} .cmp-mine-set li[data-label="口語訳"] .cmp-mine-st`) || {}).textContent, miss: [...document.querySelectorAll(`${T} .cmp-mine-t[data-label="口語訳"]`)].every((el) => el.textContent === '口語訳（未入力）') }), [MINE, TXT]);
    check('#561 （#708）比較セット：前へ（本文の面の節ブロック内の行の順が変わる）・外す（セット外に残り、行は後ろへ）・加える・まだ取り込んでいない訳名は「まだ」で行は「（未入力）」',
      JSON.stringify(headsUp) === '["新共同訳","新改訳2017"]' && JSON.stringify(un.set) === '["新改訳2017"]' && JSON.stringify(un.out) === '["新共同訳"]' && JSON.stringify(headsUn) === '["新改訳2017","新共同訳"]'
      && JSON.stringify(pl.heads) === '["新改訳2017","新共同訳","口語訳"]' && pl.st === 'まだ' && pl.miss, JSON.stringify([headsUp, un, headsUn, pl]));
    /* 削除（#708：表示の切り替え（1訳だけ／比較セットを並べる）は旧約の「自分の訳文」の面に残る。verify-prep-mine-popup で確かめる） */
    await page.click(`${MINE} .cmp-mine-set li[data-label="新共同訳"] [data-mine="delete"]`); await page.waitForTimeout(150); await page.click(`${MINE} .cmp-mine-set li[data-label="新共同訳"] [data-mine="delete-yes"]`); await page.waitForTimeout(200);
    const dl = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_texts_v2'))['LUK.2']);
    check('#561 削除は訳ごと・この箇所の分だけ（新共同訳の範囲外の8節は残り、新改訳2017はそのまま）', JSON.stringify(dl.entries.map((e) => [e.label, Object.keys(e.verses)])) === '[["新改訳2017",["1","2","3","4","5"]],["新共同訳",["8"]]]', JSON.stringify(dl));
    check('#561 貼った本文はネットワークに送られず、エラーなし', !posted.length && !page.errors.length, posted.join(' ') + page.errors.join(' | '));
    await ctx.close();
    /* 旧形式（compare_mytext_v1）の移行：「自分の訳文」として従来通り表示。旧キーは消さない */
    const V1 = JSON.stringify({ 'LUK.2': { 1: '旧一節（試しの訳）', 3: '旧三節（試しの訳）', 9: '旧九節（試しの訳）' }, 'ROM.1': { 2: '別章（試しの訳）' } });
    const mg = await open(PC, '/prep/luk/2-1-5', { storage: { compare_config_v1: cfgOf({ panes: ['text', 'mine'] }), compare_mytext_v1: V1 } });
    await mg.page.waitForSelector('.cmp-pane[data-unit="text"] .cmp-mine-t', { timeout: 10000 });
    const mv = await mg.page.evaluate(() => ({
      units: window.__compare.visibleUnits(), mats: window.__compare.config.mats,
      rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-mine-t')].map((el) => (el.querySelector('.cmp-missing') ? null : el.dataset.label + ':' + el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length))),
      v2: JSON.parse(localStorage.getItem('compare_texts_v2')), v1: localStorage.getItem('compare_mytext_v1'),
    }));
    check('#561 v1 の移行：「自分の訳文」として表示（1・3節、他は「（未入力）」）。旧構成の mine の面は本文の材料に読み替わる（#603）', JSON.stringify(mv.units) === '["text","dict"]' && mv.mats.join() === 'greek,tr:JA1955,tr:WEB,mine:自分の訳文' && JSON.stringify(mv.rows) === JSON.stringify(['自分の訳文:旧一節（試しの訳）', null, '自分の訳文:旧三節（試しの訳）', null, null]), JSON.stringify(mv));
    check('#561 v1 の移行：範囲外の節・他の章も失わずに v2 へ写り、旧キーは残る', JSON.stringify(mv.v2) === JSON.stringify({ 'LUK.2': { entries: [{ label: '自分の訳文', verses: { 1: '旧一節（試しの訳）', 3: '旧三節（試しの訳）', 9: '旧九節（試しの訳）' } }], set: ['自分の訳文'] }, 'ROM.1': { entries: [{ label: '自分の訳文', verses: { 2: '別章（試しの訳）' } }], set: ['自分の訳文'] } }) && mv.v1 === V1 && !mg.page.errors.length, JSON.stringify(mv.v2) + mg.page.errors.join('|'));
    await mg.ctx.close();
    /* モバイル幅：PC と同じく節ブロックの中に行を積む形のまま（横スクロールなし）、連動も効く */
    const V2 = JSON.stringify({ 'LUK.2': { entries: [{ label: '新改訳2017', verses: { 1: '甲一（試しの訳）', 2: '甲二（試しの訳）', 3: '甲三（試しの訳）', 4: '甲四（試しの訳）', 5: '甲五（試しの訳）' } }, { label: '新共同訳', verses: { 1: '乙一（試しの訳）', 2: '乙二（試しの訳）', 4: '乙四（試しの訳）' } }], set: ['新改訳2017', '新共同訳'] } });
    const mb = await open(SP, '/prep/luk/2-1-5', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'text', split: true, lower: 'mine', tr: 'JA1955' } }), compare_texts_v2: V2 } });
    const TX = '.cmp-pane[data-unit="text"]';
    await openTab(mb.page, 'cmp'); await settle(mb.page);
    await mb.page.click('#cmp-main > .cmp-pane .cmp-vh[data-v="3"]'); await mb.page.waitForTimeout(200);
    await openTab(mb.page, 'cmp'); await settle(mb.page);   /* #776：節番号を押すと「関連」に替わるので、「比較」へ戻す */
    const ms = await mb.page.evaluate((M) => {
      const b = document.querySelector(`${M} .cmp-body`);
      return {
        cols: !!b.querySelector('.cmp-cols'), secs: b.querySelectorAll('.cmp-verse').length,
        v3: [...b.querySelectorAll('.cmp-verse[data-v="3"] .cmp-mine-t')].map((el) => el.textContent),
        /* #723：スマホの比較は横にページを送る（面の本体は横スクロールを持つ）。各ページの中は横にはみ出さない */
        hsc: (b.classList.contains('cmp-paged') ? [...b.querySelectorAll('.cmp-page')].every((x) => x.scrollWidth <= x.clientWidth + 1) : b.scrollWidth <= b.clientWidth + 1) && document.documentElement.scrollWidth <= window.innerWidth,
        sel: [...b.querySelectorAll('.cmp-mine-t.cmp-vsel')].map((el) => el.dataset.v),
      };
    }, TX);
    check('#561 モバイル幅：行の積み重ねのまま読める（訳名の札つき、横スクロールなし）、節の連動も効く', !ms.cols && ms.secs === 5 && JSON.stringify(ms.v3) === '["新改訳2017甲三（試しの訳）","新共同訳（未入力）"]' && ms.hsc && JSON.stringify(ms.sel) === '["3","3"]' && !mb.page.errors.length, JSON.stringify(ms) + mb.page.errors.join('|'));
    await mb.ctx.close();
  }

  /* ───── #551：構文パターンの分布 ───── */
  {
    const SP551 = readJson('assets/data/igsd/syntax-patterns.json');
    const W = SP551.words;
    const senseMap = readJson('assets/data/igsd/sense-map.json');
    const toks = readJson('bible_data/nt/ROM/1.json');
    /* 生成物が生成スクリプトの今の出力と一致する（再生成可能） */
    let regen = '';
    try { regen = require('child_process').execFileSync('node', [path.join(ROOT, 'scripts/build-syntax-patterns.cjs'), '--check'], { encoding: 'utf8' }); } catch (e) { regen = String(e.stdout || e.message); }
    check('#551 syntax-patterns.json は生成スクリプトで再生成した結果と一致（--check）', regen.startsWith('PASS'), regen.trim());
    /* 確定層の独立の数え直し（生成スクリプトとは別の実装）：NT 全章を読み、δίδωμι・πιστεύω の補語パターンと主語の明示、
       θεός の格と前置詞支配、δοῦλος の役割を数えて JSON と照合する */
    const chs = [];
    const ntDir = path.join(PUB, 'bible_data/nt');
    for (const b of fs.readdirSync(ntDir).sort()) for (const f of fs.readdirSync(path.join(ntDir, b)).sort()) chs.push(JSON.parse(fs.readFileSync(path.join(ntDir, b, f), 'utf8')));
    const where = new Map();
    chs.forEach((ch, ci) => ch.forEach((t, i) => where.set(t.verseId, [ci, i])));
    const prevPrep = (ch, i) => { let j = i - 1; while (j >= 0 && ch[j].class === 'det') j--; return j >= 0 && ch[j].class === 'prep' ? ch[j] : null; };
    const form = (id) => {
      const x = String(id).split(';')[0];
      const at = where.get(x);
      if (x === 'n00000000000' || !at) return 'zero';
      const ch = chs[at[0]]; const h = ch[at[1]];
      if (h.class === 'prep') { const nx = ch.slice(at[1] + 1).find((t) => t.case); return `pp:${h.lemma}+${nx ? nx.case : '?'}`; }
      const p = prevPrep(ch, at[1]);
      if (p) return `pp:${p.lemma}+${h.case || '?'}`;
      if (h.class === 'verb') return h.mood === 'infinitive' ? 'inf' : h.mood === 'participle' ? 'ptc' : 'cl';
      return h.case || 'other';
    };
    const recount = (strong) => {
      const r = { total: 0, n: 0, subj: 0, sig: {}, cases: {}, nom: 0, prep: {}, roleN: 0, role: {} };
      for (const ch of chs) ch.forEach((t, i) => {
        if (t.strong !== strong) return;
        r.total++;
        if (t.role) { r.roleN++; r.role[t.role] = (r.role[t.role] || 0) + 1; }
        if (t.class === 'verb' && t.frame) {
          const args = t.frame.trim().split(/\s+/).map((p) => p.split(':'));
          r.n++;
          if (args.some(([k, v]) => k === 'A0' && v.split(';')[0] !== 'n00000000000')) r.subj++;
          const order = { A1: 0, A2: 1, AA2: 2 };
          const comps = args.map((a, k) => [a, k]).filter(([a]) => a[0] !== 'A0').sort((x, y) => (order[x[0][0]] - order[y[0][0]]) || x[1] - y[1]);
          const s = comps.length ? comps.map(([a]) => form(a[1])).join('|') : 'none';
          r.sig[s] = (r.sig[s] || 0) + 1;
        }
        if (t.class === 'noun' || t.class === 'adj') {
          r.nom++;
          if (t.case) r.cases[t.case] = (r.cases[t.case] || 0) + 1;
          const p = prevPrep(ch, i);
          if (p) { const k = `${p.lemma}|${t.case || '?'}`; r.prep[k] = (r.prep[k] || 0) + 1; }
        }
      });
      return r;
    };
    const top = (o, k) => Object.entries(o).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, k);
    const bad = [];
    for (const s of ['G1325', 'G4100']) {
      const r = recount(s); const e = W[s];
      if (e.total !== r.total || e.comp.n !== r.n || e.comp.subj !== r.subj || JSON.stringify(e.comp.top) !== JSON.stringify(top(r.sig, 10))) bad.push(s);
    }
    const th = recount('G2316');
    if (JSON.stringify(Object.entries(W.G2316.case).sort()) !== JSON.stringify(Object.entries(th.cases).sort()) || W.G2316.prep.n !== th.nom || JSON.stringify(W.G2316.prep.top) !== JSON.stringify(top(th.prep, 10))) bad.push('G2316');
    const dl = recount('G1401');
    if (W.G1401.role.n !== dl.roleN || JSON.stringify(Object.entries(W.G1401.role.d).sort()) !== JSON.stringify(Object.entries(dl.role).sort())) bad.push('G1401');
    const sigTxt = (s) => W[s].comp.top.slice(0, 4).map(([k, n]) => `${k} ${n}`).join('・');
    check('#551 確定層を bible_data から独立に数え直して一致（δίδωμι・πιστεύω の補語パターンと主語明示、θεός の格と前置詞支配、δοῦλος の役割）', !bad.length,
      `不一致=${bad.join(',') || 'なし'}／δίδωμι ${sigTxt('G1325')}（主語明示 ${W.G1325.comp.subj}/${W.G1325.comp.n}）／πιστεύω ${sigTxt('G4100')}（主語明示 ${W.G4100.comp.subj}/${W.G4100.comp.n}）`);
    /* 候補層の独立の再判定：θεός（属格が多い語）と δοῦλος の全用例を、StudyPanel と同じ呼び方（節トークンをそのまま渡す）で
       エンジンにかけ直し、表示基準（0.60 以上・stub でない・display_exempt でない・label_ja あり・同名は1つ）で数えて照合 */
    {
      const vm = require('vm');
      const rc = (f) => { const mod = { exports: {} }; vm.runInThisContext(`(function(module,exports,require){\n${fs.readFileSync(f, 'utf8')}\n})`, { filename: f })(mod, mod.exports, require); return mod.exports; };
      const md = rc(path.join(PUB, 'assets/js/morph-decoder.js'));
      global.decodeMorph = md.decodeMorph; global.entryPosCode = md.entryPosCode;
      global.cleanText = vm.runInThisContext('(' + fs.readFileSync(path.join(PUB, 'app/ui/app-shell.js'), 'utf8').match(/function cleanText\(e\) \{[\s\S]*?\n\}/)[0] + ')');
      const { SyntaxAnalyzer } = rc(path.join(PUB, 'core/syntax-analyzer.js'));
      const sa = new SyntaxAnalyzer(readJson('assets/data/syntax-registry.json'));
      const candBad = [];
      const quiet = [console.log, console.warn, console.info, console.debug];
      for (const s of ['G2316', 'G1401']) {
        const cnt = {};
        console.log = console.warn = console.info = console.debug = () => {};
        try {
          for (const ch of chs) {
            if (!ch.some((t) => t.strong === s)) continue;
            const byV = new Map();
            for (const t of ch) { const v = Number(t.verse); if (!byV.has(v)) byV.set(v, []); byV.get(v).push(t); }
            for (const ws of byV.values()) ws.forEach((t, i) => {
              if (t.strong !== s) return;
              let o = null; try { o = sa.analyze({ target: t, tokens: ws, targetIdx: i }); } catch (_) { o = null; }
              const seen = new Set();
              for (const c of ((o && o.candidates) || []).filter((c) => c.confidence >= 0.6 && c.status !== 'stub' && !c.display_exempt && c.label_ja).sort((a, b) => b.confidence - a.confidence)) {
                if (seen.has(c.label_ja)) continue; seen.add(c.label_ja); cnt[c.id] = (cnt[c.id] || 0) + 1;
              }
            });
          }
        } finally { [console.log, console.warn, console.info, console.debug] = quiet; }
        const exp = Object.entries(cnt).filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 15);
        if (JSON.stringify(exp) !== JSON.stringify(W[s].cand.top)) candBad.push(s);
      }
      const gen = W.G2316.cand.top.filter(([id]) => id.startsWith('genitive.')).map(([id, n]) => `${SP551.meta.candLabels[id].ja} ${n}`).join('・');
      check('#551 候補層をエンジンで独立に再判定して一致（θεός・δοῦλος、StudyPanel と同じ表示基準）', !candBad.length, `不一致=${candBad.join(',') || 'なし'}／θεός（属格 ${W.G2316.case.genitive}/${W.G2316.total}）の属格候補：${gen}`);
    }
    /* 追記：文に出る前置詞句を別実装で数え直す。章を globalIdx 順に並べ、after が . · ;（U+037E）か書の切れ目で文を区切る。
       その動詞を含む文ごとに「前置詞＋直後の語（冠詞ならその冠詞）の格」の組を1回ずつ数える。ポポの試算値とも照合する */
    {
      const ordered = chs.slice().sort((x, y) => Number(x[0].globalIdx) - Number(y[0].globalIdx));
      const END = new Set(['.', '\u00B7', '\u0387', ';', '\u037E']);
      const sents = []; let cur = [], bk = null;
      for (const ch of ordered) for (const t of ch) { if (bk && t.book !== bk) { sents.push(cur); cur = []; } bk = t.book; cur.push(t); if (END.has(t.after)) { sents.push(cur); cur = []; } }
      sents.push(cur);
      const ppRe = (strong) => {
        let n = 0; const c = {};
        for (const st of sents) {
          if (!st.some((t) => t.class === 'verb' && t.strong === strong)) continue;
          n++;
          const set = new Set();
          st.forEach((t, i) => { const g = st[i + 1]; if (t.class === 'prep' && g && g.case) set.add(`${t.lemma}|${g.case}`); });
          for (const k of set) c[k] = (c[k] || 0) + 1;
        }
        return { n, top: Object.entries(c).filter(([, x]) => x >= 3).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 8).map(([k, x]) => [...k.split('|'), x]) };
      };
      const ppBad = [];
      for (const st of ['G4100', 'G1325', 'G2983']) { const r = ppRe(st); if (r.n !== W[st].ppSentN || JSON.stringify(r.top) !== JSON.stringify(W[st].ppSent)) ppBad.push(st); }
      const get = (st, p, cs) => (W[st].ppSent.find((x) => x[0] === p && x[1] === cs) || [])[2];
      const popo = W.G4100.ppSentN === 224 && get('G4100', 'εἰς', 'accusative') === 80 && get('G4100', 'ἐν', 'dative') === 52 && get('G4100', 'ἐκ', 'genitive') === 24 && get('G4100', 'διά', 'accusative') === 21
        && W.G1325.ppSentN === 383 && get('G1325', 'ἐν', 'dative') === 90 && get('G1325', 'εἰς', 'accusative') === 68 && get('G1325', 'ἐκ', 'genitive') === 55;
      const fmt = (st) => `${W[st].lemma} 文${W[st].ppSentN}：` + W[st].ppSent.slice(0, 4).map((x) => `${x[0]}+${x[1]} ${x[2]}`).join('・');
      check('#551 追記 文に出る前置詞句を bible_data から別実装で数え直して一致し、ポポの試算（πιστεύω 224文：εἰς＋対格 80・ἐν＋与格 52・ἐκ＋属格 24・διά＋対格 21／δίδωμι 383文：ἐν＋与格 90・εἰς＋対格 68・ἐκ＋属格 55）とも一致', !ppBad.length && popo, `不一致=${ppBad.join(',') || 'なし'}／${fmt('G4100')}／${fmt('G1325')}`);
      check('#551 追記 動詞の項目にだけ持ち、上位8件・3件以上', Object.values(W).every((e) => !e.ppSent || (e.ppSent.length <= 8 && e.ppSent.every((x) => x[2] >= 3))) && !W.G2316.ppSent && !!W.G1401 && !W.G1401.ppSent, '');
    }
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const opts = await genreUnits(page, 'dist');
    check('#551 （#603）ジャンル「分布」で「構文パターンの分布」が「語別の共起分布」の直後', opts.indexOf('syntax') === opts.indexOf('cooc') + 1, opts.join(','));
    check('#551 既定の構成では構文データを取得しない', !page.reqs.some((u) => u.includes('syntax-patterns')), '');
    await setUnit(page, 1, 'syntax');
    check('#551 用例の中の名前「役割ごと」（#771）', (await page.$eval('.cmp-pane[data-insp="1"] .cmp-ichip[data-idist="syntax"]', (o) => o.textContent)) === '役割ごと', '');
    check('#551 選ぶと取得して表示し、保存構成に入る', page.reqs.some((u) => u.includes('syntax-patterns')) && (await page.evaluate(() => window.__compare.config.insp.dist)) === 'syntax', '');
    const v1 = toks.filter((t) => Number(t.verse) === 1);
    const v1Assigned = v1.filter((t) => senseMap[t.verseId]);
    const hd = await page.$eval('.cmp-pane[data-unit="syntax"] .cmp-syn-h', (el) => el.textContent);
    check('#551 （#771）見出し：節だけ（基準の違う語数は出さない）', hd === '1節', hd);
    const cards = await page.$$eval('.cmp-pane[data-unit="syntax"] .cmp-scard', (cs) => cs.map((c) => {
      const rowsOf = (el) => (el ? [...el.querySelectorAll('.cmp-adist-r')].map((r) => [r.dataset.key || r.querySelector('.cmp-adist-l').textContent, Number(r.querySelector('.cmp-adist-n').firstChild.textContent.replace(/,/g, ''))]) : null);
      const fixed = c.querySelector('.cmp-syn-fixed');
      const cand = c.querySelector('.cmp-syn-cand');
      return {
        vid: c.dataset.vid, strong: c.dataset.strong,
        fixedText: fixed.textContent, fixedHasCand: !!fixed.querySelector('.cmp-syn-cand, .is-cand'),
        comp: rowsOf(fixed.querySelector('.cmp-syn-comp')), subj: (fixed.querySelector('.cmp-syn-subj') || {}).textContent || '',
        case: rowsOf(fixed.querySelector('.cmp-syn-case')), role: rowsOf(fixed.querySelector('.cmp-syn-role')),
        pp: rowsOf(fixed.querySelector('.cmp-syn-ppsent')), ppNote: (fixed.querySelector('.cmp-syn-ppsent .cmp-syn-ppnote') || {}).textContent || '',
        ppHead: (fixed.querySelector('.cmp-syn-ppsent .cmp-syn-t') || {}).textContent || '',
        ppInComp: !!fixed.querySelector('.cmp-syn-comp .cmp-syn-ppsent, .cmp-syn-ppsent .cmp-syn-comp'), ppInCand: !!(cand && cand.querySelector('.cmp-syn-ppsent')),
        candHead: cand ? cand.querySelector('.cmp-syn-ch').textContent : '', candNote: cand ? cand.querySelector('.cmp-syn-note').textContent : '',
        candIsOutline: cand ? !!cand.querySelector('.cmp-sdist.is-cand') : false, candRows: rowsOf(cand),
        candBarBg: cand && cand.querySelector('.is-cand .cmp-adist-bar > span') ? getComputedStyle(cand.querySelector('.is-cand .cmp-adist-bar > span')).backgroundColor : '',
        fixedBarBg: fixed.querySelector('.cmp-adist-bar > span') ? getComputedStyle(fixed.querySelector('.cmp-adist-bar > span')).backgroundColor : '',
      };
    }));
    check('#551 ROM 1:1 の割り当て済みの語ごとに1枚', cards.length === v1Assigned.length, `枚数=${cards.length}`);
    const sepBad = cards.filter((c) => !c.candHead.startsWith('構文候補') || c.candNote !== 'ルール判定による候補の数です。確定した用法ではありません。' || (c.candRows.length && !c.candIsOutline) || c.fixedHasCand || c.fixedText.includes('構文候補'));
    const withCand = cards.filter((c) => c.candRows.length);
    check('#551 確定ブロックと候補ブロックが分かれて出る（候補は小見出し「構文候補」＋注記＋輪郭だけの横棒、確定ブロックに候補は混ざらない）', !sepBad.length && withCand.length > 0 && withCand.every((c) => c.candBarBg === 'rgba(0, 0, 0, 0)' && (!c.fixedBarBg || c.fixedBarBg !== 'rgba(0, 0, 0, 0)')) && cards.some((c) => c.fixedBarBg && c.fixedBarBg !== 'rgba(0, 0, 0, 0)'), `不備=${sepBad.map((c) => c.vid).join(',') || 'なし'} 候補あり=${withCand.length}/${cards.length} 候補の棒=${withCand[0] && withCand[0].candBarBg} 確定の棒=${withCand[0] && withCand[0].fixedBarBg}`);
    const dataBad = [];
    for (const c of cards) {
      const t = v1.find((x) => x.verseId === c.vid);
      const e = W[t.strong];
      if (JSON.stringify(c.candRows) !== JSON.stringify(e.cand ? e.cand.top : [])) dataBad.push(c.vid + ':cand');
      if (e.role && JSON.stringify(c.role) !== JSON.stringify(Object.entries(e.role.d).sort((x, y) => y[1] - x[1]))) dataBad.push(c.vid + ':role');
      if (t.class === 'verb') {
        if (JSON.stringify(c.comp) !== JSON.stringify(e.comp.top)) dataBad.push(c.vid + ':comp');
        if (!c.subj.includes(`${e.comp.subj.toLocaleString('ja-JP')}／${e.comp.n.toLocaleString('ja-JP')}`)) dataBad.push(c.vid + ':subj');
      } else if (t.class === 'noun' || t.class === 'adj') {
        if (JSON.stringify(c.case) !== JSON.stringify(Object.entries(e.case).sort((x, y) => y[1] - x[1]))) dataBad.push(c.vid + ':case');
      }
    }
    const dCard = cards.find((c) => c.strong === 'G1401');
    const vCard = cards.find((c) => c.strong === 'G873');
    check('#551 各カードの確定・候補の数が syntax-patterns.json と一致（δοῦλος の格、ἀφορίζω の補語パターンと主語明示を含む）', !dataBad.length && dCard && dCard.case && vCard && vCard.comp && vCard.subj,
      `不一致=${dataBad.join(',') || 'なし'}／δοῦλος 格：${dCard ? dCard.case.map((r) => r.join(' ')).join('・') : 'なし'}／ἀφορίζω：${vCard ? vCard.comp.map((r) => r.join(' ')).join('・') + '／' + vCard.subj : 'なし'}`);
    {
      const ppBadUi = [];
      for (const c of cards) {
        const t = v1.find((x) => x.verseId === c.vid);
        const e = W[t.strong];
        if (t.class !== 'verb') { if (c.pp) ppBadUi.push(c.vid + ':非動詞に出ている'); continue; }
        if (!c.pp || JSON.stringify(c.pp) !== JSON.stringify(e.ppSent.map((x) => [`${x[0]}|${x[1]}`, x[2]]))) ppBadUi.push(c.vid + ':rows');
        if (c.ppNote !== '同じ文に出る前置詞句です。その語の補語とは限りません。' || !c.ppHead.startsWith('文に出る前置詞句') || c.ppInComp || c.ppInCand) ppBadUi.push(c.vid + ':block');
      }
      const af = cards.find((c) => c.strong === 'G873');
      check('#551 追記 動詞のカードに「文に出る前置詞句」が補語パターン・構文候補とは別のブロックで、注記つき・データどおりに出る（名詞・形容詞には出ない）', !ppBadUi.length && af && af.pp && af.pp.length === W.G873.ppSent.length,
        `不備=${ppBadUi.join(',') || 'なし'}／ἀφορίζω：${af && af.pp ? af.pp.map((r) => r.join(' ')).join('・') : 'なし'}（${af ? af.ppHead : ''}）`);
    }
    const t5 = toks.find((t) => Number(t.verse) === 5 && senseMap[t.verseId]);
    /* #616：本文の語を押すとインスペクタは語タブに移るので、分布の選択連動は選択そのもの（分布のカードの見出し・節番号と同じ経路）で確かめる */
    await page.evaluate((v) => window.__compare.selectToken(v), t5.verseId); await settle(page);
    const s5 = await page.evaluate(() => ({ ref: document.querySelector('.cmp-syn-h').textContent, sel: [...document.querySelectorAll('.cmp-scard.cmp-sel')].map((c) => c.dataset.vid) }));
    check('#551 本文の語の選択に連動（節の差し替え・該当カードの選択）', s5.ref.includes('5節') && s5.sel.join() === t5.verseId, JSON.stringify(s5));
    check('#551 エラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();
    const r2 = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'syntax'] }) } });
    check('#551 保存構成（syntax 入り）を復元', JSON.stringify(await r2.page.evaluate(() => window.__compare.visibleUnits())) === '["text","syntax"]' && (await r2.page.$$('.cmp-scard')).length > 0 && !r2.page.errors.length, r2.page.errors.join(' | '));
    await r2.ctx.close();
    const m = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'syntax', split: true, lower: 'dict', tr: 'JA1955' } }) } });
    await settle(m.page);
    /* #719：語を選んでいないので、保存構成の面が分布でも本文で開く（語の詳細は語を選んでから「語義を見る」で開く）。分布は語の詳細のタブ→チップ */
    const m0 = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), nav: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()), on: (document.querySelector('#cmp-mnav .pnav-i.on') || {}).dataset?.pnav }));
    await setUnit(m.page, 0, 'syntax');
    const mu = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), wd: !!document.querySelector('#cmp-pn [data-pn="dict"].on'), panes: document.querySelectorAll('#cmp-pn .cmp-pane').length, rows: document.querySelectorAll('#cmp-pn .cmp-use-s[data-use="syntax"] .cmp-scard').length }));
    check('#551 モバイル（#646→#719）：下部ナビは3項目、語を選ばずに開くと本文。パネルの「辞書」の用例で表示できる（#775。保存構成の分割は使わず、本文が土台）', JSON.stringify(m0.u) === '["read"]' && JSON.stringify(m0.nav) === '["ホーム","読む","書き出す"]' && m0.on === 'text' && JSON.stringify(mu.u) === '["read"]' && mu.wd && mu.panes === 1 && mu.rows > 0 && !m.page.errors.length, JSON.stringify({ m0, mu }) + m.page.errors.join('|'));
    await m.ctx.close();
  }

  /* ───── #557：意味領域の分布 ───── */
  {
    const SD = readJson('assets/data/igsd/sense-domains.json');
    const FIN = JSON.parse(fs.readFileSync(path.join(ROOT, 'semantic-domains/sense-domains-final.json'), 'utf8'));
    const LJA = JSON.parse(fs.readFileSync(path.join(ROOT, 'semantic-domains/labels-ja.json'), 'utf8')).labels;
    const index = readJson('assets/data/igsd/index.json');
    const senseMap = readJson('assets/data/igsd/sense-map.json');
    const CREDIT = '意味の分類は UBS Dictionary of the Greek New Testament（© United Bible Societies）に基づきます。この分類データは CC BY-SA 4.0 で提供します。NTSDB の語義への対応付けは本サイトによるものです。';
    /* 生成物が生成スクリプトの今の出力と一致する（再生成可能）＋規則の自己検査 */
    const runScript = (arg) => { try { return require('child_process').execFileSync('node', [path.join(ROOT, 'scripts/build-sense-domains.cjs'), arg], { encoding: 'utf8' }); } catch (e) { return String(e.stdout || e.message); } };
    const regen = runScript('--check');
    check('#557 sense-domains.json は生成スクリプトで再生成した結果と一致（--check）', regen.startsWith('PASS'), regen.trim());
    const st = runScript('--selftest');
    check('#557 生成スクリプトの自己検査（--selftest）', /SELFTEST: ALL PASS/.test(st), st.trim().split('\n').pop());
    /* 生成物を入力2ファイルから独立に照合する（生成スクリプトとは別の実装） */
    const codes = FIN.domains.map((d) => d.code);
    const domOk = Object.keys(SD.domains).length === 738 && codes.length === 738 && codes.every((c) => {
      const e = SD.domains[c]; const d = FIN.domains.find((x) => x.code === c);
      return e && e[0] === d.label_en && e[1] === LJA[c];
    }) && Object.keys(LJA).length === 738;
    check('#557 domains：738コード全件に英語ラベル＋日本語訳（labels-ja.json と一致）', domOk, `${Object.keys(SD.domains).length}件`);
    check('#557 meta は sense-domains-final.json の meta をそのまま引き継ぐ（出典・CC BY-SA 4.0）', JSON.stringify(SD.meta) === JSON.stringify(FIN.meta) && SD.meta.license === 'CC BY-SA 4.0' && /United Bible Societies/.test(SD.meta.source), SD.meta.license);
    const lvl = new Map(FIN.domains.map((d) => [d.code, d.level]));
    const sdBad = [];
    let nIn = 0;
    for (const [id, s] of Object.entries(FIN.senses)) {
      const dom = s.dom_code || ''; const sub = s.sub_code || '';
      const want = lvl.get(dom) !== 1 ? null : (sub && sub !== dom && lvl.get(sub) === 2 && sub.startsWith(dom)) ? sub : dom;
      const got = SD.senses[id];
      if (want === null) { if (got || !SD.build.excluded.includes(id)) sdBad.push(id); continue; }
      nIn++;
      if (!got || got[0] !== want || got[1] !== s.ln) sdBad.push(id);
      if (want === dom && sub && sub !== dom && !SD.build.subDropped.includes(id)) sdBad.push(id);
    }
    check('#557 senses：割り当て6,883件を正本どおりに引き継ぐ（領域コード・LN。正本で上位領域が無い語義は除外、上位領域の下でない小領域は落とす。いずれも build に列挙）',
      !sdBad.length && Object.keys(SD.senses).length === nIn && Object.keys(FIN.senses).length === 6883 && nIn + SD.build.excluded.length === 6883,
      `不一致=${sdBad.slice(0, 5).join(',') || 'なし'}／出力 ${Object.keys(SD.senses).length}・除外 ${SD.build.excluded.length}（${SD.build.excluded.join(' ')}）・小領域を落とした ${SD.build.subDropped.length}（${SD.build.subDropped.join(' ')}）`);
    const ids = Object.keys(SD.senses);
    const key = (id) => { const m = id.match(/^G(\d+)([^:]*):(\d+)$/); return [Number(m[1]), m[2], Number(m[3])]; };
    const ordOk = ids.every((id, i) => { if (!i) return true; const a = key(ids[i - 1]), b = key(id); return a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2]))); });
    check('#557 senses の並びは Strong 番号・語義番号の順、conf・cover は持たない', ordOk && Object.values(SD.senses).every((r) => Array.isArray(r) && r.length === 2), '');
    /* ポポの独立照合の3件（データ側） */
    const p1 = SD.senses['G100:1'], p2 = SD.senses['G1325:2'];
    check('#557 照合：G100:1 → 059006「豊かさ・過剰・節約」LN 59.60／G1325:2（裁定分）→ 013004「起こる」LN 13.142／G1184:1 は割り当てなし',
      p1 && p1[0] === '059006' && p1[1] === '59.60' && SD.domains['059006'][1] === '豊かさ・過剰・節約'
      && p2 && p2[0] === '013004' && p2[1] === '13.142' && SD.domains['013004'][1] === '起こる' && FIN.senses['G1325:2'].conf === 'adjudicated'
      && !SD.senses['G1184:1'] && !FIN.senses['G1184:1'], `${JSON.stringify(p1)} ${JSON.stringify(p2)} ${JSON.stringify(SD.senses['G1184:1'] || null)}`);

    /* 画面：選択肢の位置・遅延取得・保存構成 */
    const { ctx, page } = await open(PC, '/prep/2co/8-20');
    const opts = await genreUnits(page, 'dist');
    check('#557 （#603）ジャンル「分布」で「意味領域の分布」が「構文パターンの分布」の直後', opts.indexOf('domains') === opts.indexOf('syntax') + 1, opts.join(','));
    check('#557 既定の構成では意味領域データを取得しない', !page.reqs.some((u) => u.includes('sense-domains')), '');
    await setUnit(page, 1, 'domains');
    check('#557 用例の中の名前「意味の分類」（#771）', (await page.$eval('.cmp-pane[data-insp="1"] .cmp-ichip[data-idist="domains"]', (o) => o.textContent)) === '意味の分類', '');
    check('#557 選ぶと取得して表示し、保存構成に入る', page.reqs.some((u) => u.includes('sense-domains')) && (await page.evaluate(() => window.__compare.config.insp.dist)) === 'domains', '');
    const imap = new Map();
    for (const e of index) for (const s of (e.strongs && e.strongs.length ? e.strongs : [e.strong])) if (!imap.has(s)) imap.set(s, e);
    const entry = (id) => { const i = id.lastIndexOf(':'); const e = imap.get(id.slice(0, i)); const s = e && e.senses.find((x) => String(x.id) === id.slice(i + 1)); return { lemma: e ? e.lemma : '', num: id.slice(i + 1), label: s ? s.label : '' }; };
    /* 画面のカードを、データから独立に組み立てた期待値と照合する */
    const readCards = () => page.$$eval('.cmp-pane[data-unit="domains"] .cmp-dcard', (cs) => cs.map((c) => ({
      vid: c.dataset.vid, sid: c.dataset.sid,
      top: (c.querySelector('.cmp-dom-top') || {}).textContent || null,
      sub: (c.querySelector('.cmp-dom-sub') || {}).textContent || null,
      ln: (c.innerText.match(/LN\s*\d[\d.]*/) || [null])[0],
      none: (c.querySelector('.cmp-dom-none') || {}).textContent || null,
      total: (c.querySelector('.cmp-dom-same .cmp-syn-tn') || {}).textContent || null,
      dtotal: c.querySelector('.cmp-dom-same .cmp-syn-tn') ? Number(c.querySelector('.cmp-dom-same .cmp-syn-tn').dataset.total) : null,
      same: [...c.querySelectorAll('.cmp-dom-list > li')].map((li) => ({ sid: li.dataset.sid, lemma: li.querySelector('.cmp-gk-l').textContent, num: li.querySelector('.cmp-dom-num').textContent, label: li.querySelector('.cmp-dom-lab').textContent })),
      others: [...c.querySelectorAll('.cmp-dom-o')].map((o) => ({ sid: o.dataset.sid, text: o.textContent })),
      text: c.innerText,
    })));
    const expectCard = (sid) => {
      const r = SD.senses[sid];
      if (!r) return { none: true };
      const code = r[0];
      const all = ids.filter((x) => x !== sid && SD.senses[x][0] === code);
      const st = sid.slice(0, sid.lastIndexOf(':'));
      return {
        top: SD.domains[code.slice(0, 3)][1], sub: code.length > 3 ? SD.domains[code][1] : null, ln: null,   /* #771：分類の番号は画面に出さない */
        total: all.length, same: all.slice(0, 30).map(entry).map((e, i) => Object.assign(e, { sid: all[i] })),
        others: ids.filter((x) => x !== sid && x.slice(0, x.lastIndexOf(':')) === st).map((x) => ({ sid: x, text: `語義 ${x.slice(x.lastIndexOf(':') + 1)}：${SD.domains[SD.senses[x][0]][1]}` })),
      };
    };
    const cardBad = (c) => {
      const e = expectCard(c.sid);
      if (e.none) return c.none === 'この語義の分類はありません。' && !c.top && !c.same.length && c.dtotal === null ? '' : 'none';
      if (c.top !== e.top || c.sub !== e.sub || c.ln !== e.ln) return 'path';
      if (c.dtotal !== e.total || c.total !== `全${e.total.toLocaleString('ja-JP')}件${e.total > 30 ? '・上位30件' : ''}`) return 'total';
      if (JSON.stringify(c.same.map((x) => [x.sid, x.lemma, x.num, x.label])) !== JSON.stringify(e.same.map((x) => [x.sid, x.lemma, `語義 ${x.num}`, x.label]))) return 'same';
      if (JSON.stringify(c.others) !== JSON.stringify(e.others)) return 'others';
      return '';
    };
    const assignedOf = (vs) => readJson(`bible_data/nt/${vs[0]}/${vs[1]}.json`).filter((t) => Number(t.verse) === vs[2] && senseMap[t.verseId]);
    const c1 = await readCards();
    const want1 = assignedOf(['2CO', 8, 20]);
    const bad1 = c1.map((c) => [c.sid, cardBad(c)]).filter((x) => x[1]);
    const g100 = c1.find((c) => c.sid === 'G100:1');
    /* NTSDB 0.5.0：複数割り振り（値 "G…:1|2"）の語は候補の語義ごとに1枚（候補の印つき） */
    const nCardsOf = (toks) => toks.reduce((n, t) => n + String(senseMap[t.verseId]).split(':')[1].split('|').length, 0);
    const nCards1 = nCardsOf(want1);
    check('#557 2CO 8:20：割り当て済みの語ごとに1枚（複数割り振りは候補ごとに1枚）、各カードの分類のパス・同じ分類の語義（総件数・上位30件・Strong／語義番号順・NTSJA ラベル）・同じ語の他の語義がデータと一致',
      c1.length === nCards1 && c1.length > 0 && !bad1.length, `枚数=${c1.length}/${nCards1} 不一致=${bad1.map((x) => x.join(':')).join(',') || 'なし'}`);
    check('#557 照合（画面）：G100:1 ἁδρότης の領域パスが「量 › 豊かさ・過剰・節約」。番号は出さない（#771）', g100 && g100.top === '量' && g100.sub === '豊かさ・過剰・節約' && g100.ln === null && g100.vid === 'n47008020009', g100 ? `${g100.top} › ${g100.sub} ${g100.ln}` : 'カードなし');
    const credit = await page.$$eval('.cmp-pane[data-unit="domains"] .cmp-body > .cmp-dom-credit', (els) => els.map((e) => ({ t: e.textContent, last: e === e.parentElement.lastElementChild })));
    check('#557 レーンの末尾に出典・ライセンスの表示（UBS・© United Bible Societies・CC BY-SA 4.0・対応付けは本サイト）', credit.length === 1 && credit[0].last && credit[0].t.startsWith(CREDIT), credit.map((c) => c.t).join(' | '));
    check('#557 読書面向けの生の値（領域コード・conf・cover）を文字として出さない', c1.every((c) => !/\b0\d{2}(\d{3})?\b|clean|likely|adjudicated/.test(c.text)), '');

    /* 裁定分（G1325:2）：MAT 9:8 の ἔδωκεν。同じ領域の語義が30件を超える */
    const t98 = readJson('bible_data/nt/MAT/9.json').find((t) => t.verseId === 'n40009008011');
    /* 遷移直後は面がまだ無く .cmp-loading も無いので、settle だけでは描画前に読むことがある。カードが出るまで待つ（#603 追加修正で顕在化したタイミング依存） */
    await page.goto(base + '/prep/mat/9-8'); await settle(page); await page.waitForFunction(() => document.querySelectorAll('.cmp-pane[data-unit="domains"] .cmp-dcard').length, null, { timeout: 20000 }).catch(() => {});
    const c2 = await readCards();
    const g1325 = c2.find((c) => c.vid === 'n40009008011');
    check('#557 照合（画面）：G1325:2（裁定分）MAT 9:8 ' + (t98 ? t98.text : '') + ' → 「ある・なる・存在する・起こる › 起こる」、同じ分類の語義は上位30件＋総件数',
      g1325 && g1325.sid === 'G1325:2' && g1325.top === 'ある・なる・存在する・起こる' && g1325.sub === '起こる' && g1325.ln === null && g1325.same.length === 30 && g1325.dtotal > 30 && !cardBad(g1325),
      g1325 ? `${g1325.top} › ${g1325.sub} ${g1325.ln}／${g1325.total}／他の語義 ${g1325.others.length}` : 'カードなし');
    check('#557 MAT 9:8 の全カードがデータと一致', c2.length === nCardsOf(assignedOf(['MAT', 9, 8])) && c2.every((c) => !cardBad(c)), c2.map((c) => [c.sid, cardBad(c)]).filter((x) => x[1]).map((x) => x.join(':')).join(',') || 'なし');

    /* 割り当てなし（G1184:1）：LUK 4:19 の δεκτόν。κυρίου（G2962:1、LN が「12.9{N:001}」）は節番号だけを出す */
    await page.goto(base + '/prep/luk/4-19'); await settle(page); await page.waitForFunction(() => document.querySelectorAll('.cmp-pane[data-unit="domains"] .cmp-dcard').length, null, { timeout: 20000 }).catch(() => {});
    const c3 = await readCards();
    const g1184 = c3.find((c) => c.sid === 'G1184:1');
    check('#557 照合（画面）：G1184:1 δεκτός は「この語義の分類はありません。」の1行だけ', g1184 && g1184.none === 'この語義の分類はありません。' && !g1184.top && !g1184.same.length && g1184.dtotal === null && !cardBad(g1184), g1184 ? g1184.text.replace(/\n/g, ' ') : 'カードなし');
    const kyr = c3.find((c) => c.sid === 'G2962:1');
    check('#557 LN の生マーカー（{N:001}）も番号も出さない（κύριος 語義1。#771）', kyr && kyr.ln === null && !c3.some((c) => /\{N:/.test(c.text)), kyr ? kyr.ln : 'カードなし');
    check('#557 LUK 4:19 の全カードがデータと一致', c3.length === nCardsOf(assignedOf(['LUK', 4, 19])) && c3.every((c) => !cardBad(c)), c3.map((c) => [c.sid, cardBad(c)]).filter((x) => x[1]).map((x) => x.join(':')).join(',') || 'なし');

    /* 追記（2026-12-06、本人決定）：LN 89.107–119 の前置詞8語義は 089020「結びつき」（関係の下）。
       正本（work/semantic-domain-labels-ja 531c9367）で sub_code を 034 → 089020 に修正済み。小領域を落とす語義は無くなる */
    const ASSOC = ['G260:2', 'G1722:3', 'G2596:9', 'G3326:1', 'G3674:1', 'G4314:4', 'G4854:1', 'G4862:1'];
    const in089020 = ids.filter((x) => SD.senses[x][0] === '089020');
    check('#557 追記 8語義（G260:2・G1722:3・G2596:9・G3326:1・G3674:1・G4314:4・G4854:1・G4862:1）が 089020「関係 › 結びつき」（LN 89.107–119）にまとまり、小領域を落とした語義は無い',
      JSON.stringify(in089020) === JSON.stringify(ASSOC) && SD.domains['089020'][1] === '結びつき' && SD.domains['089'][1] === '関係'
      && ASSOC.every((x) => /^89\.(10[7-9]|11\d)$/.test(SD.senses[x][1]) && FIN.senses[x].sub_code === '089020') && !SD.build.subDropped.length && /Correction \(2026-12-06\)/.test(SD.meta.changes),
      `089020=${in089020.join(' ')}／LN=${ASSOC.map((x) => SD.senses[x] && SD.senses[x][1]).join(' ')}／小領域を落とした ${SD.build.subDropped.length}`);
    const assocSeen = [];
    for (const [ref, vid] of [['MAT.1.23-23', 'n40001023019'], ['ROM.6.5-5', 'n45006005003']]) {
      await page.goto(base + placeUrl(ref)); await settle(page); await page.waitForFunction(() => document.querySelectorAll('.cmp-pane[data-unit="domains"] .cmp-dcard').length, null, { timeout: 20000 }).catch(() => {});
      const cs = await readCards();
      const c = cs.find((x) => x.vid === vid);
      if (c) assocSeen.push(c.sid);
      const others7 = ASSOC.filter((x) => c && x !== c.sid);
      check(`#557 追記 画面：${ref} の ${c ? c.sid : vid} は「関係 › 結びつき」（分類の番号は画面に出さない。#771）、同じ領域の語義は他の7件（Strong 番号順）だけ`,
        c && ASSOC.includes(c.sid) && c.top === '関係' && c.sub === '結びつき' && !c.ln && c.dtotal === 7 && c.total === '全7件'
        && JSON.stringify(c.same.map((x) => x.sid)) === JSON.stringify(others7) && !cardBad(c) && cs.every((x) => !cardBad(x)),
        c ? `${c.top} › ${c.sub} ${c.ln}／${c.total}：${c.same.map((x) => `${x.lemma} ${x.num}`).join('、')}` : 'カードなし');
    }

    /* 選択連動：範囲 ROM.1.1-7 で 5節の語を押すと、その節に差し替わり該当カードが選択される */
    await page.goto(base + '/prep/rom/1-1-7'); await settle(page);
    const t5 = readJson('bible_data/nt/ROM/1.json').find((t) => Number(t.verse) === 5 && senseMap[t.verseId]);
    /* #616：本文の語を押すとインスペクタは語タブに移るので、分布の選択連動は選択そのもの（分布のカードの見出し・節番号と同じ経路）で確かめる */
    await page.evaluate((v) => window.__compare.selectToken(v), t5.verseId); await settle(page);
    const s5 = await page.evaluate(() => ({ ref: document.querySelector('.cmp-pane[data-unit="domains"] .cmp-dict-ref').textContent, sel: [...document.querySelectorAll('.cmp-pane[data-unit="domains"] .cmp-dcard.cmp-sel')].map((c) => c.dataset.vid), credit: !!document.querySelector('.cmp-pane[data-unit="domains"] .cmp-dom-credit') }));
    check('#557 本文の語の選択に連動（節の差し替え・該当カードの選択）、差し替え後も出典表示あり', s5.ref.includes('5節') && s5.sel.join() === t5.verseId && s5.credit, JSON.stringify(s5));
    check('#557 エラーなし', !page.errors.length, page.errors.join(' | '));
    await ctx.close();

    /* 読み込みの途中で節を替えても、古い節で上書きしない。lemma の応答を止め、後から頼んだもの（新しい節）を先に返して順序を逆にする。
       SW 越しの取得は route で止められないので、この context では SW を使わない */
    for (const [unit, back] of [['dict', false], ['author', false], ['cooc', false], ['syntax', false], ['domains', false], ['dict', true], ['domains', true]]) {
      const rc = await browser.newContext({ viewport: PC, serviceWorkers: 'block' });
      const insp = unit === 'dict' ? { tab: 'dict', dist: 'author' } : { tab: 'dist', dist: unit, distPicked: true };
      await rc.addInitScript((c) => localStorage.setItem('compare_config_v1', c), cfgOf({ layout: '2h', panes: ['text', 'insp'], insp, uiv: 615, rv: 666 }));
      const p = await rc.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      const held = []; let holding = true;
      await p.route('**/assets/data/igsd/lemmas/*.json', (route) => { if (holding) held.push(route); else route.continue(); });
      await p.goto(base + '/prep/rom/1-1-7');
      for (let i = 0; i < 200 && !held.length; i++) await p.waitForTimeout(50);
      await p.waitForTimeout(300);
      const nOld = held.length;
      await p.evaluate((v) => window.__compare.selectToken(v), t5.verseId);
      await p.waitForTimeout(300);
      const nAll = held.length;
      if (back) await p.evaluate(() => window.__compare.selectVerse(1));
      await p.waitForTimeout(100);
      holding = false;
      while (held.length) { await held.pop().continue(); await p.waitForTimeout(50); }
      await settle(p); await p.waitForTimeout(500);
      const want = back ? '1節' : '5節';
      const got = await p.evaluate((u) => { const q = `.cmp-pane[data-unit="${u}"]`; return { ref: (document.querySelector(`${q} .cmp-body`) || { innerText: '' }).innerText.match(/\d+節/)?.[0] || '', sel: document.querySelectorAll(`${q} .cmp-sel[data-vid]`).length }; }, unit);
      check(`読み込み中に節を替えても古い節で上書きしない（${unit}：1節→5節${back ? '→1節' : ''}）`, nOld > 0 && nAll > nOld && got.ref === want && (back || got.sel > 0) && !errs.length, JSON.stringify({ nOld, nAll, got }) + errs.join('|'));
      await rc.close();
    }

    const r0 = await open(PC, '/prep/2co/8-20', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'domains'] }) } });
    check('#557 保存構成（domains 入り）を復元（#615：分布はインスペクタに1つずつ）', JSON.stringify(await r0.page.evaluate(() => window.__compare.visibleUnits())) === '["text","domains"]' && (await r0.page.$$('.cmp-dcard')).length > 0 && !r0.page.errors.length, r0.page.errors.join(' | '));
    await r0.ctx.close();
    const emptyV = (() => {
      /* 割り当て済みの語が無い節（実データで NT に14節。LUK 3 の系図など）を実データから探す */
      for (const [b, c] of [['LUK', 3]]) {
        const tk = readJson(`bible_data/nt/${b}/${c}.json`);
        const vs = [...new Set(tk.map((t) => Number(t.verse)))];
        const v = vs.find((x) => !tk.some((t) => Number(t.verse) === x && senseMap[t.verseId]));
        if (v) return `${b}.${c}.${v}-${v}`;
      }
      return null;
    })();
    if (emptyV) {
      const r1 = await open(PC, placeUrl(emptyV), { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'domains'] }) } });
      const em = await r1.page.evaluate(() => ({ empty: (document.querySelector('.cmp-pane[data-unit="domains"] .cmp-empty') || {}).textContent, credit: (document.querySelector('.cmp-pane[data-unit="domains"] .cmp-dom-credit') || {}).textContent || '' }));
      check(`#557 割り当て済みの語が無い節（${emptyV}）でも出典表示を出す`, /語義のある語はありません/.test(em.empty || '') && em.credit.startsWith(CREDIT), JSON.stringify(em));
      await r1.ctx.close();
    } else check('#557 割り当て済みの語が無い節でも出典表示を出す', false, '前提ずれ：LUK 3 に割り当て済みの語が無い節が見つからない');

    const m = await open(SP, '/prep/2co/8-20', { storage: { compare_config_v1: JSON.stringify({ m: { lane: 'domains', split: true, lower: 'dict', tr: 'JA1955' } }) } });
    await settle(m.page);
    /* #719：語を選んでいないので、保存構成の面が分布でも本文で開く（語の詳細は語を選んでから「語義を見る」で開く）。分布は語の詳細のタブ→チップ */
    const m0 = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), nav: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()), on: (document.querySelector('#cmp-mnav .pnav-i.on') || {}).dataset?.pnav }));
    await setUnit(m.page, 0, 'domains');
    const mu = await m.page.evaluate(() => ({ u: window.__compare.visibleUnits(), wd: !!document.querySelector('#cmp-pn [data-pn="dict"].on'), panes: document.querySelectorAll('#cmp-pn .cmp-pane').length, rows: document.querySelectorAll('#cmp-pn .cmp-use-s[data-use="domains"] .cmp-dcard').length }));
    check('#557 モバイル（#646→#719）：下部ナビは3項目、語を選ばずに開くと本文。パネルの「辞書」の用例で表示できる（#775。保存構成の分割は使わず、本文が土台）', JSON.stringify(m0.u) === '["read"]' && JSON.stringify(m0.nav) === '["ホーム","読む","書き出す"]' && m0.on === 'text' && JSON.stringify(mu.u) === '["read"]' && mu.wd && mu.panes === 1 && mu.rows > 0 && !m.page.errors.length, JSON.stringify({ m0, mu }) + m.page.errors.join('|'));
    await m.ctx.close();
  }

  /* ───── #552：オフライン化（Service Worker、scope=/prep/） ───── */
  {
    const swSrc = fs.readFileSync(path.join(PUB, 'prep/sw.js'), 'utf8');
    const shellV = Number((swSrc.match(/const SHELL_VERSION = (\d+);/) || [])[1]);
    const dataV = Number((swSrc.match(/const DATA_VERSION = (\d+);/) || [])[1]);
    const wantKeys = [`prep-shell-v${shellV}`, `prep-data-v${dataV}`];
    check('#552 sw.js の版は整数の定数で、キャッシュ名は prep-shell-v{版}・prep-data-v{版}', shellV >= 1 && dataV >= 1 && /SHELL_PREFIX = 'prep-shell-v'/.test(swSrc) && /DATA_PREFIX = 'prep-data-v'/.test(swSrc), wantKeys.join(' / '));
    /* シェルの一覧＝入口＋専用アイコン＋画面が読み込む CSS・JS（同じ並び）＋小さな全体データ。画面に読み込みを足したら sw.js にも足す（足し忘れの検出） */
    const html = fs.readFileSync(path.join(PUB, 'prep-workbench.html'), 'utf8');
    const assets = [...html.matchAll(/<(?:link rel="stylesheet" href|script src)="([^"]+)"/g)].map((m) => m[1]);
    const shellList = [...swSrc.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const wantShell = ['/icons/build-icon.svg', '/icons/build-apple-touch-icon.png', ...assets, '/assets/data/rk-availability.json', '/assets/data/na28-judgments.json'];
    check('#552 シェルの一覧が画面の読み込み（CSS・JS の並び）＋専用アイコン＋rk-availability・na28-judgments と一致', /^\s*ENTRY,/.test(swSrc.match(/const SHELL = \[([\s\S]*?)\];/)[1]) && JSON.stringify(shellList) === JSON.stringify(wantShell) && shellList.every((u) => fs.existsSync(path.join(PUB, u))), `${shellList.length}件 差=${wantShell.filter((u) => !shellList.includes(u)).concat(shellList.filter((u) => !wantShell.includes(u))).join(' ') || 'なし'}`);
    /* 登録は compare-offline.js（作業台 prep-workbench.html からだけ読み込む）の1か所だけ。他の面のファイルに SW の登録が無い */
    const regs = [];
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) { if (!['bible_data', 'translations', 'node_modules', 'data', 'fonts'].includes(f.name)) walk(p); continue; }
        if (/\.(html|js)$/.test(f.name) && /serviceWorker\.register/.test(fs.readFileSync(p, 'utf8'))) regs.push(path.relative(PUB, p));
      }
    };
    walk(PUB);
    const loaders = [];
    for (const f of fs.readdirSync(PUB)) if (f.endsWith('.html') && fs.readFileSync(path.join(PUB, f), 'utf8').includes('compare-offline.js')) loaders.push(f);
    check('#552 SW の登録は compare-offline.js だけで、読み込むのは prep-workbench.html だけ', JSON.stringify(regs) === '["app/compare/compare-offline.js"]' && JSON.stringify(loaders) === '["prep-workbench.html"]' && /register\('\/prep\/sw\.js', \{ scope: '\/prep\/' \}\)/.test(fs.readFileSync(path.join(PUB, 'app/compare/compare-offline.js'), 'utf8')), `登録=${regs.join(' ')} 読み込み=${loaders.join(' ')}`);
    const head = await new Promise((res) => require('http').get(`${base}/prep/sw.js`, (r) => { r.resume(); res(r.headers); }));
    check('#552 sw.js は Cache-Control: no-cache で配信（_headers）', head['cache-control'] === 'no-cache' && /javascript/.test(head['content-type'] || ''), `${head['cache-control']} ${head['content-type']}`);

    /* 旧い版の掃除：先に他の面の画面で旧版・他のキャッシュを作っておき、作業台（箇所URL）で SW を入れる */
    const ctx = await browser.newContext({ viewport: PC });
    const mine = JSON.stringify({ 'MAT.6': { '25': '試しの訳（#552）' } });
    await ctx.addInitScript(() => { if (!localStorage.getItem('compare_config_v1')) localStorage.setItem('compare_config_v1', JSON.stringify({ uiv: 615, layout: '3h', panes: ['text', 'na28', 'insp'] })); });
    const pre = await ctx.newPage();
    await pre.goto(base + '/about-ntsdb');
    await pre.evaluate(async (m) => {
      localStorage.setItem('compare_mytext_v1', m);
      for (const k of ['prep-shell-v0', 'prep-data-v0', 'prep-data-v1', 'other-cache']) await (await caches.open(k)).put('/__marker__', new Response(k));
    }, mine);
    await pre.close();
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + '/prep/mat/6-25-27');
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('.cmp-card').length && document.querySelector('.cmp-na28 li') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(1500);   /* 初回分の引き渡し（prep-cache-urls）を待つ */
    const st = await page.evaluate(async (shellKey) => {
      const reg = await navigator.serviceWorker.getRegistration(location.href);  /* 作業台は <base href="/">（#643）。引数なしは base URL＝/ で解決され scope 外になる */
      const keys = (await caches.keys()).sort();
      const has = async (k, u) => !!(await (await caches.open(k)).match(u));
      return {
        scope: new URL(reg.scope).pathname, script: new URL(reg.active.scriptURL).pathname, keys,
        marker: await has('prep-data-v1', '/__marker__'), other: await has('other-cache', '/__marker__'),
        shellEntry: await has(shellKey, '/prep/rom/1'),  /* 入口のキー（#643 で箇所URLの代表 /prep/rom/1）。版は sw.js の定数から取る */
        chapter: await has('prep-data-v1', '/bible_data/nt/MAT/6.json'), tr: await has('prep-data-v1', '/translations/JA1955/MAT/6.json'),
        sense: await has('prep-data-v1', '/assets/data/igsd/sense-map.json'),
        verses: document.querySelectorAll('.cmp-verse').length, cards: document.querySelectorAll('.cmp-card').length, na28: document.querySelectorAll('.cmp-na28 li').length,
      };
    }, wantKeys[0]);
    check('#552 SW の登録：/prep/sw.js、scope は /prep/、画面を制御', st.scope === '/prep/' && st.script === '/prep/sw.js', `${st.scope} ${st.script}`);
    check(`#552 キャッシュは ${wantKeys.join('・')}（＋他の面のもの）。activate で旧い prep-shell-v0・prep-data-v0 だけを消し、prep-data-v1 の中身と他のキャッシュは残す`,
      JSON.stringify(st.keys) === JSON.stringify(['other-cache', ...wantKeys].sort()) && st.marker && st.other, `${st.keys.join(',')} 残す=${st.marker}/${st.other}`);
    check('#552 シェルが先読みされ、開いた章の本文・訳・辞書データがデータ層に入る（初回の表示分も）', st.shellEntry && st.chapter && st.tr && st.sense, JSON.stringify({ shell: st.shellEntry, chapter: st.chapter, tr: st.tr, sense: st.sense }));

    /* オフライン（機内モード相当）で同じ箇所を開き直す */
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('.cmp-card').length && document.querySelector('.cmp-na28 li'), null, { timeout: 20000 }).catch(() => {});
    const off = await page.evaluate(() => ({
      online: navigator.onLine, verses: document.querySelectorAll('.cmp-verse').length,
      gk: document.querySelectorAll('.cmp-verse .cmp-gk .wlv-chip, .cmp-verse .cmp-gk span').length > 0,
      tr: [...document.querySelectorAll('.cmp-verse .cmp-tr')].filter((e) => !e.querySelector('.cmp-missing')).length,
      cards: document.querySelectorAll('.cmp-card').length, na28: document.querySelectorAll('.cmp-na28 li').length,
      text: document.querySelector('#cmp-main').innerText,
    }));
    check('#552 オフラインで開き直しても同じ箇所が出る（本文・訳・辞書のカード・底本の違いまで、オンライン時と同じ数）',
      off.online === false && off.verses === st.verses && off.verses === 3 && off.gk && off.tr >= 3 && off.cards === st.cards && off.na28 === st.na28 && off.na28 > 0 && !/オフライン/.test(off.text),
      JSON.stringify({ verses: off.verses, tr: off.tr, cards: `${off.cards}/${st.cards}`, na28: `${off.na28}/${st.na28}` }));
    const mineOk = await page.evaluate((m) => localStorage.getItem('compare_mytext_v1') === m, mine);
    check('#552 自分の訳文（localStorage の compare_mytext_v1）は SW の導入・オフラインで変わらない', mineOk);

    /* 開いていない箇所（MAT 7）は接続が必要な旨 */
    await page.goto(base + '/prep/mat/7-1-3');
    await page.waitForFunction(() => /オフライン/.test(document.querySelector('#cmp-main').innerText), null, { timeout: 15000 }).catch(() => {});
    const miss = await page.evaluate(() => document.querySelector('#cmp-main').innerText.trim());
    check('#552 オフラインで開いていない箇所は「接続が必要」の短い表示（白画面・無言にしない）', /オフライン/.test(miss) && /接続してから開いてください/.test(miss), miss);
    /* 開いた章の中で、まだ開いていない面（語別の共起分布）も同じ表示 */
    await page.goto(base + '/prep/mat/6-25-27');
    await page.waitForFunction(() => document.querySelectorAll('.cmp-card').length, null, { timeout: 20000 });
    await page.locator('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dist"]').click().catch(() => {});   /* #615：インスペクタの分布タブ → 共起のチップ */
    await page.waitForTimeout(300);
    await page.locator('.cmp-pane[data-insp="1"] .cmp-ichip[data-idist="cooc"]').click().catch(() => {});
    await page.waitForFunction(() => [...document.querySelectorAll('.cmp-empty')].some((e) => /オフライン/.test(e.textContent)), null, { timeout: 15000 }).catch(() => {});
    const paneMiss = await page.evaluate(() => [...document.querySelectorAll('.cmp-empty')].map((e) => e.textContent).filter((t) => /オフライン/.test(t)).length);
    check('#552 開いていない面（データ未保存）もオフラインなら「接続が必要」の表示', paneMiss >= 1, String(paneMiss));
    check('#552 オフラインの画面でスクリプトの例外なし', !page.errors.length, page.errors.join(' | '));

    /* リーダーは SW に制御されない（同じ端末・オンラインに戻して /ROM/1 を開く） */
    await ctx.setOffline(false);
    const rd = await ctx.newPage();
    await rd.goto(base + '/ROM/1');
    await rd.waitForTimeout(1500);
    const reader = await rd.evaluate(async () => ({ ctrl: !!navigator.serviceWorker.controller, scopes: (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname) }));
    check('#552 リーダー（/ROM/1）は SW に制御されず、登録は /prep/ の1件だけ', !reader.ctrl && JSON.stringify(reader.scopes) === '["/prep/"]', JSON.stringify(reader));
    await ctx.close();
  }

  /* ───── #567：箇所を指定して開いた時の受け取り（#643 から箇所URL） ─────
     #660 から最初の訪問では順路の案内が先に出る（一度に1行）。ここでは順路の案内を閉じた後の端末として開く */
  const FLOW_DONE = { storage: { prep_hint_flow_done_v1: '1' } };
  {
    const { ctx, page } = await open(PC, '/prep/luk/2-3', FLOW_DONE);
    const a = await page.evaluate(() => ({ ref: location.pathname, hint: !document.getElementById('cmp-hint').hidden, txt: document.getElementById('cmp-hint').textContent, units: window.__compare.visibleUnits(), v: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse')].map((e) => e.dataset.v).join(',') }));
    check('567 /prep/luk/2-3：対象の箇所（3節）が初期表示され、取り込みの案内の帯は出ない（#771：入口は記録のタブだけ）', a.v === '3' && !a.hint && !/取り込み/.test(a.txt), JSON.stringify(a));
    check('567 案内に「拡張から」等の出所は書かない（未決のため）', !/拡張/.test(a.txt));
    await openMine(page);
    await settle(page);
    const b = await page.evaluate(() => ({ hint: !document.getElementById('cmp-hint').hidden, units: window.__compare.visibleUnits(), mine: !!document.querySelector('#cmp-mpop:not([hidden]) textarea.cmp-mine-in'), q: location.pathname }));
    check('567 （#708・#771）記録のタブの「手元の訳を持ち込む」で入力のポップアップが開き、本文の面と ref は変わらない', !b.hint && b.units.includes('text') && b.mine && b.q === '/prep/luk/2-3', JSON.stringify(b));
    await ctx.close();
    /* 見つからない箇所は面を出さず案内だけ（#643）：open() の面待ちは使わず、案内の出現を待つ */
    const nctx = await browser.newContext({ viewport: PC });
    const n = { ctx: nctx, page: await nctx.newPage() };
    await n.page.goto(base + '/prep/xyz/1');
    await n.page.waitForSelector('[data-gate-dashboard]', { timeout: 20000 });
    check('567 箇所が読み取れない URL（/prep/xyz/1）では案内を出さない（ダッシュボードへ戻る案内だけ）', await n.page.evaluate(() => document.getElementById('cmp-hint').hidden && !!document.querySelector('[data-gate-dashboard]')), '');
    await n.ctx.close();
    const m = await open(SP, '/prep/luk/2-3', FLOW_DONE);
    await openMine(m.page);
    await settle(m.page);
    check('567 モバイルでも記録のタブから取り込みの画面（入力のポップアップ）を開ける', await m.page.evaluate(() => !!document.querySelector('#cmp-mpop:not([hidden]) textarea.cmp-mine-in')), '');
    await m.ctx.close();
    const c = await open(PC, '/prep/luk/2-3');
    await c.page.click('#cmp-hint [data-hint="close"]');
    check('567 順路の案内は「閉じる」で消え、面は変わらない', await c.page.evaluate(() => document.getElementById('cmp-hint').hidden && !document.querySelector('.cmp-pane[data-view="mine"]') && !document.querySelector('#cmp-mpop:not([hidden])')), '');
    await c.ctx.close();
  }

  /* ───── #565：拡張機能から受け取る（同じ端末の橋渡し）＋観察メモ ─────
     拡張機能の代わりに、拡張（extension-v2/bridge.js）と同じ約束で返事をする試験用の受け手をページに入れる。
     本物の拡張との往復は、拡張側の verify-v2.cjs（橋渡し）と、本人のプレビュー確認で見る */
  {
    const MINE = POP;   /* #708：拡張から受け取る・重なりの確認・知らせはポップアップの中。受け取った訳とメモの表示は本文の面 */
    const PAYLOAD = {
      key: 'LUK.2',
      entries: [{ label: '拡張で取った訳', verses: { 1: '丙一（試しの訳）', 2: '丙二（試しの訳）', 4: '丙四（試しの訳）', 9: '丙九（範囲外・試しの訳）' } }, { label: '新改訳2017', verses: { 1: '甲一（拡張の版・試しの訳）', 3: '甲三（試しの訳）' } }],
      set: ['拡張で取った訳', '新改訳2017'],
      memos: [{ v: 2, mode: 'gloss', pair: 'yv:1819', text: '2節の観察メモ（試し）\n訳の下書き：丙二' }, { v: 2, mode: 'greek', pair: '-', text: 'ギリシャ語で見た2節のメモ（試し）' }, { v: 4, mode: 'gloss', pair: 'prs:sky17', text: '4節のメモ（試し）' }, { v: 9, mode: 'gloss', pair: '-', text: '範囲外のメモ（試し）' }],
    };
    const fakeExt = (cfg) => {
      window.__fx = { reqs: [], pings: 0 };
      const post = (m) => window.postMessage(Object.assign({ source: 'moreskosh-ext', proto: 1 }, m), location.origin);
      window.addEventListener('message', (e) => {
        if (e.source !== window || e.origin !== location.origin) return;
        const d = e.data;
        if (!d || d.source !== 'moreskosh-prep' || d.proto !== 1) return;
        if (d.type === 'ping') { window.__fx.pings++; post({ type: 'hello' }); }
        if (d.type === 'request') {
          window.__fx.reqs.push({ book: d.book, chapter: d.chapter });
          if (cfg.silent) return;
          setTimeout(() => post({ type: 'reply', id: d.id, ok: true, payload: d.book + '.' + d.chapter === cfg.payload.key ? cfg.payload : { key: d.book + '.' + d.chapter, entries: [], set: [], memos: [] } }), 50);
        }
      });
      document.addEventListener('DOMContentLoaded', () => post({ type: 'hello' }));
    };
    const openMine = async (cfg, storage) => {
      const ctx = await browser.newContext({ viewport: PC });
      const init = Object.assign({ compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'mine'] }) }, storage || {});
      await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__init')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); sessionStorage.setItem('__init', '1'); } }, init);
      if (cfg) await ctx.addInitScript(fakeExt, cfg);
      const page = await ctx.newPage();
      page.errors = []; page.posted = [];
      page.on('pageerror', (e) => page.errors.push(e.message));
      page.on('request', (r) => { const s = (r.postData() || '') + decodeURIComponent(r.url()); if (s.includes('試し')) page.posted.push(r.url()); });
      await page.goto(base + '/prep/luk/2-1-5');
      await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane[data-unit="text"] .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
      await page.waitForTimeout(400);
      await openMgr(page);   /* #603：取り込み・管理は本文の面の中（旧構成の mine の面は本文の材料に読み替わる） */
      return { ctx, page };
    };
    const btnShown = (page) => page.evaluate((M) => { const b = document.querySelector(`${M} [data-mine="ext"]`); return !!b && !b.hidden && getComputedStyle(b).display !== 'none'; }, MINE);
    /* 拡張機能が無ければ出さない */
    {
      const { ctx, page } = await openMine(null);
      check('565 拡張機能が無ければ「拡張から受け取る」は出ない（静寂）', !(await btnShown(page)) && !page.errors.length, page.errors.join('|'));
      await ctx.close();
    }
    /* 拡張機能がある：押したときだけ受け取る → compare_texts_v2 に入り、並列表示に出る。メモは節のブロックの中に出る */
    {
      const { ctx, page } = await openMine({ payload: PAYLOAD });
      const shown = await btnShown(page);
      const before = await page.evaluate(() => ({ reqs: window.__fx.reqs.length, store: localStorage.getItem('compare_texts_v2') }));
      check('565 拡張機能があると「拡張から受け取る」が出る。押すまでは保存分を求めない（request なし・何も保存しない）', shown && before.reqs === 0 && before.store == null, JSON.stringify(before));
      await page.click(`${MINE} [data-mine="ext"]`);
      await page.waitForFunction((M) => /拡張機能から2訳とメモ4件を受け取りました/.test((document.querySelector(`${M} .cmp-mine-msg`) || {}).textContent || ''), MINE, { timeout: 5000 });
      await page.waitForTimeout(300);
      const r = await page.evaluate((M) => {
        const b = document.querySelector('.cmp-pane[data-unit="text"] .cmp-body');
        const body = (el) => el.textContent.slice((el.querySelector('.cmp-tr-tag') || { textContent: '' }).textContent.length);
        return {
          reqs: window.__fx.reqs,
          store: JSON.parse(localStorage.getItem('compare_texts_v2')),
          memoStore: JSON.parse(localStorage.getItem('compare_ext_memos_v1')),
          rows: [1, 2, 3, 4, 5].map((v) => [...b.querySelectorAll(`.cmp-verse[data-v="${v}"] .cmp-tr.cmp-mine-t, .cmp-verse[data-v="${v}"] .cmp-tr.cmp-mine-memo`)].map((el) => `${(el.querySelector('.cmp-tr-tag') || {}).textContent}:${body(el)}`)),
          memoTitle: (b.querySelector('.cmp-mine-memo') || {}).title,
          note: (document.querySelector(`${M} .cmp-mine-memonote`) || {}).textContent || '',
        };
      }, MINE);
      check('565 押すと、この章（LUK 2）だけを拡張に求め、受け取った訳を compare_texts_v2 にそのまま入れる（範囲外の節も章の分として保存。比較セットの順も受け取ったまま）',
        JSON.stringify(r.reqs) === '[{"book":"LUK","chapter":2}]' && JSON.stringify(r.store) === JSON.stringify({ 'LUK.2': { entries: PAYLOAD.entries.map((e) => ({ label: e.label, verses: Object.fromEntries(Object.entries(e.verses).map(([k, v]) => [String(k), v])) })), set: PAYLOAD.set } }), JSON.stringify(r.store));
      check('565 観察メモは compare_ext_memos_v1 に章ごとの写しとして置く（受け取った文章のまま）', r.memoStore && r.memoStore['LUK.2'] && JSON.stringify(r.memoStore['LUK.2'].memos) === JSON.stringify(PAYLOAD.memos) && /^\d{4}-\d\d-\d\dT/.test(r.memoStore['LUK.2'].at), JSON.stringify(r.memoStore));
      const want = [
        ['拡張で取った訳:丙一（試しの訳）', '新改訳2017:甲一（拡張の版・試しの訳）'],
        ['拡張で取った訳:丙二（試しの訳）', '新改訳2017:（未入力）', 'メモ:2節の観察メモ（試し）\n訳の下書き：丙二', 'メモ（ギリシャ語のみ）:ギリシャ語で見た2節のメモ（試し）'],
        ['拡張で取った訳:（未入力）', '新改訳2017:甲三（試しの訳）'],
        ['拡張で取った訳:丙四（試しの訳）', '新改訳2017:（未入力）', 'メモ:4節のメモ（試し）'],
        ['拡張で取った訳:（未入力）', '新改訳2017:（未入力）'],
      ];
      check('565 （#708：本文の面）受け取った訳の行が出て、メモはその節のブロックの中、訳の行の下に出る（範囲外の9節のメモは出ない）。メモの写しの注意はポップアップに', JSON.stringify(r.rows) === JSON.stringify(want) && r.memoTitle === '拡張機能のメモ（対応表示・yv:1819）' && /受け取った時点/.test(r.note), JSON.stringify(r.rows));
      /* #616：メモの行も訳文の箱と同じくクリック不可（押しても選択を変えない）。節の連動は節番号のボタンで */
      await closePop(page);
      const TXT = '.cmp-pane[data-unit="text"]';
      const sv0 = await page.evaluate(() => window.__compare.state.selVerse);
      await page.click(`${TXT} .cmp-mine-memo[data-v="4"]`); await page.waitForTimeout(200);
      const sv1 = await page.evaluate(() => window.__compare.state.selVerse);
      await page.click(`${TXT} .cmp-vh[data-v="4"]`); await page.waitForTimeout(200);
      const hl = await page.evaluate((T) => [...document.querySelectorAll(`${T} .cmp-tr.cmp-mine-t.cmp-vsel, ${T} .cmp-tr.cmp-mine-memo.cmp-vsel`)].map((el) => el.dataset.v), TXT);
      check('565 メモの行を押しても選択は変わらず（#616）、節番号を押すとメモを含む節ブロック全体が目立つ（節の連動）', sv1 === sv0 && hl.length === 3 && hl.every((v) => v === '4'), JSON.stringify({ sv0, sv1, hl }));
      await page.reload();
      /* #603：受け取った訳名は本文の材料に入るので、開き直すと本文の面にメモの行が出る */
      await page.waitForFunction(() => document.querySelector('.cmp-pane[data-unit="text"] .cmp-mine-memo'), null, { timeout: 20000 });
      const again = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-mine-memo', (els) => els.map((el) => el.dataset.v));
      check('565 再読み込みしても、受け取った訳とメモがこの端末から復元される（拡張に問い合わせ直さない）', JSON.stringify(again) === '["2","2","4"]' && (await page.evaluate(() => window.__fx.reqs.length)) === 0, JSON.stringify(again));
      check('565 受け取りの確認で通信に訳文・メモが出ない（取得は既存の静的データだけ）・ページのエラーなし', !page.posted.length && !page.errors.length, page.posted.concat(page.errors).join(' | '));
      await page.screenshot({ path: '/tmp/prep-565-received.png' });
      await ctx.close();
    }
    /* 重なり：同じ訳名で本文が違う → 本人が選ぶ（上書き／別名で追加／やめる） */
    {
      const have = { 'LUK.2': { entries: [{ label: '新改訳2017', verses: { 1: '甲一（端末の版・試しの訳）', 5: '甲五（試しの訳）' } }], set: ['新改訳2017'] } };
      const { ctx, page } = await openMine({ payload: PAYLOAD }, { compare_texts_v2: JSON.stringify(have) });
      const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('compare_texts_v2')));
      await page.click(`${MINE} [data-mine="ext"]`);
      await page.waitForFunction((M) => document.querySelector(`${M} .cmp-mine-pend`), MINE, { timeout: 5000 });
      const ask = await page.evaluate((M) => ({ t: document.querySelector(`${M} .cmp-mine-pend`).textContent, memo: localStorage.getItem('compare_ext_memos_v1') }), MINE);
      check('565 既存の訳名と重なる（同じ訳名で本文が違う）ときは、取り込む前に本人に選ばせる（上書き／別名で追加／やめる）。この時点では訳もメモも保存しない',
        /訳名が同じで本文が違うものがあります：「新改訳2017」/.test(ask.t) && /上書きする/.test(ask.t) && /別名で追加する/.test(ask.t) && /やめる/.test(ask.t) && JSON.stringify(await store()) === JSON.stringify(have) && ask.memo == null, ask.t);
      await page.click(`${MINE} [data-mine="ext-cancel"]`); await page.waitForTimeout(150);
      check('565 「やめる」なら何も変えない', JSON.stringify(await store()) === JSON.stringify(have) && !(await page.$(`${MINE} .cmp-mine-pend`)), '');
      await page.click(`${MINE} [data-mine="ext"]`);
      await page.waitForFunction((M) => document.querySelector(`${M} .cmp-mine-pend`), MINE, { timeout: 5000 });
      await page.click(`${MINE} [data-mine="ext-rename"]`); await page.waitForTimeout(200);
      const rn = (await store())['LUK.2'];
      check('565 「別名で追加する」：端末の「新改訳2017」はそのまま、受け取った版は「新改訳2017（拡張）」で加わり、比較セットの末尾に入る',
        JSON.stringify(rn.entries.find((e) => e.label === '新改訳2017').verses) === JSON.stringify(have['LUK.2'].entries[0].verses) && JSON.stringify(rn.entries.find((e) => e.label === '新改訳2017（拡張）').verses) === JSON.stringify({ 1: '甲一（拡張の版・試しの訳）', 3: '甲三（試しの訳）' }) && JSON.stringify(rn.set) === '["新改訳2017","拡張で取った訳","新改訳2017（拡張）"]', JSON.stringify(rn));
      await page.evaluate((h) => localStorage.setItem('compare_texts_v2', JSON.stringify(h)), have);
      await page.click(`${MINE} [data-mine="ext"]`);
      await page.waitForFunction((M) => document.querySelector(`${M} .cmp-mine-pend`), MINE, { timeout: 5000 });
      await page.click(`${MINE} [data-mine="ext-over"]`); await page.waitForTimeout(200);
      const ov = (await store())['LUK.2'];
      check('565 「上書きする」：受け取った節で上書きし、受け取りに無い節（5節）は残す', JSON.stringify(ov.entries.find((e) => e.label === '新改訳2017').verses) === JSON.stringify({ 1: '甲一（拡張の版・試しの訳）', 3: '甲三（試しの訳）', 5: '甲五（試しの訳）' }) && JSON.stringify(ov.set) === '["新改訳2017","拡張で取った訳"]', JSON.stringify(ov));
      check('565 重なりの確認でページのエラーなし', !page.errors.length, page.errors.join('|'));
      await ctx.close();
    }
    /* 応答が無い・中身が無い */
    {
      const { ctx, page } = await openMine({ payload: PAYLOAD, silent: true });
      await page.click(`${MINE} [data-mine="ext"]`);
      await page.waitForFunction((M) => /応答がありませんでした/.test((document.querySelector(`${M} .cmp-mine-msg`) || {}).textContent || ''), MINE, { timeout: 8000 });
      check('565 拡張機能から返事が来なければ、その旨を出して何も保存しない', (await page.evaluate(() => localStorage.getItem('compare_texts_v2'))) == null, '');
      await ctx.close();
      const e2 = await openMine({ payload: { key: 'ROM.1', entries: [], set: [], memos: [] } });
      await e2.page.click(`${MINE} [data-mine="ext"]`);
      await e2.page.waitForFunction((M) => /この章の保存分とメモがありませんでした/.test((document.querySelector(`${M} .cmp-mine-msg`) || {}).textContent || ''), MINE, { timeout: 5000 });
      check('565 拡張機能にこの章の分が無ければ、その旨を出して何も変えない', (await e2.page.evaluate(() => localStorage.getItem('compare_texts_v2'))) == null, '');
      await e2.ctx.close();
    }
    /* 他のオリジン（iframe）からの返事・合図は受け付けない（コード確認＋実行） */
    {
      const src = fs.readFileSync(path.join(PUB, 'app/compare/compare-page.js'), 'utf8');
      const block = src.slice(src.indexOf('拡張機能との橋渡し（#565'), src.indexOf('function minePendingHtml'));
      check('565 橋渡しのコード：受け付けは同じウィンドウ・同じオリジンだけ、送る宛先は location.origin だけ（"*" なし）、通信（fetch 等）なし',
        /e\.source !== window \|\| e\.origin !== location\.origin/.test(block) && (block.match(/window\.postMessage\(/g) || []).length === 2 && (block.match(/location\.origin\);/g) || []).length === 2 && !/postMessage\([^)]*['"]\*['"]/.test(block) && !/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(/.test(block), '');
    }
  }

  /* ───── 9：導線なし ───── */
  {
    const hits = [];
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) { if (!['bible_data', 'translations', 'node_modules'].includes(f.name)) walk(p); continue; }
        if (!/\.(html|js|json|xml|txt|webmanifest)$/.test(f.name)) continue;
        const rel = path.relative(PUB, p);
        if (rel === 'prep-workbench.html' || rel.startsWith('app/compare/') || rel.startsWith('prep' + path.sep)) continue;
        if (fs.readFileSync(p, 'utf8').includes('prep/compare') || fs.readFileSync(p, 'utf8').includes('prep-compare')) hits.push(rel);
      }
    };
    walk(PUB);
    walk(path.join(ROOT, 'words'));
    const redir = fs.readFileSync(path.join(PUB, '_redirects'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => /^\/(prep|build)\//.test(l));
    /* #643：/prep/compare は完全廃止（書き換え・転送とも無し）。/build/compare の転送も消した。規則はダッシュボードと箇所URLの書き換えだけ */
    /* #642：入口ページ /prep/ の書き換えが1行加わる（/prep は正規表現の対象外） */
    /* #668：はじめの3問 /prep/start の書き換えが加わる（ダッシュボードの前） */
    const want = ['/prep/ /prep-page 200', '/prep/start /prep-start 200', '/prep/start/ /prep-start 200', '/prep/home /prep-dashboard 200', '/prep/home/ /prep-dashboard 200', '/prep/dashboard /prep/home 301', '/prep/dashboard/ /prep/home 301', '/prep/:book/:range /prep-workbench 200', '/prep/:book/:range/ /prep-workbench 200'];
    check('9 公開側のファイルに旧 /prep/compare への参照なし。_redirects の /prep/ の規則は入口・はじめの3問・ダッシュボード・箇所URLだけ（#642・#643・#668）', hits.length === 0 && redir.length === want.length && want.every((w, i) => redir[i] === w), `参照=${hits.join(' ') || 'なし'} 規則=${redir.join(' ／ ')}`);
    /* 素のステータスコード（末尾に ! を付けない。! 付きは Cloudflare Pages で無言で無効になる） */
    check('547 /build/compare の転送は残っていない（#643）。規則は素のコード', !redir.some((l) => l.startsWith('/build/')) && redir.every((l) => l.split(/\s+/).length === 3 && /\s\d+$/.test(l)));
    check('547 実ファイルは prep-workbench.html で、旧名 prep-compare.html・build-compare.html は残っていない', fs.existsSync(path.join(PUB, 'prep-workbench.html')) && !fs.existsSync(path.join(PUB, 'prep-compare.html')) && !fs.existsSync(path.join(PUB, 'build-compare.html')));
  }

  /* ───── #603：ジャンル2段の面の見出し・本文の統合（材料）・旧設定の移行 ───── */
  {
    /* 1. PC・モバイルとも、ジャンル → 単位の2段で全単位に辿り着ける（本文の統合で消えた単位は無い） */
    const WANT = { text: ['read', 'text'], dict: ['dict'], dist: ['author', 'cooc', 'syntax', 'domains'], collected: ['collected'], xref: ['xref'] };
    for (const [vp, name, roleOk] of [[PC, 'PC', true], [SP, 'モバイル', false]]) {
      const { ctx, page } = await open(vp, '/prep/rom/1-1-7');
      const gs = await page.evaluate(() => window.__compare.genres());
      const reached = [];
      for (const g of gs) for (const u of g.units) {
        await setUnit(page, 0, u);
        /* #615：本文ジャンルは左の面の読み方（segmented）、辞書・分布・集めたものはインスペクタ（モバイルはその面）のタブ＋分布のチップ。ジャンルのセレクトは無い */
        const h = await page.evaluate((uu) => {
          /* #899：スマホの用例は面ではなく、辞書で開いた語の下の区画 */
          const use = document.querySelector(`#cmp-pn .cmp-card.is-open .cmp-use-s[data-use="${uu}"]`);
          const p = use ? use.closest('.cmp-pane') : [...document.querySelectorAll('.cmp-pane')].find((x) => x.dataset.unit === uu);
          if (!p) return { u: null };
          return { u: use ? uu : p.dataset.unit, genre: document.querySelectorAll('.cmp-genre').length, seg: !!p.querySelector(`.cmp-rtab.on[data-rtab="${uu}"]`), tab: (p.querySelector('.cmp-itab.on') || {}).dataset?.itab || null, chip: (p.querySelector('.cmp-ichip.on') || {}).dataset?.idist || null, nav: (document.querySelector('#cmp-mnav .pnav-i.on') || {}).dataset?.pnav || null, pn: (document.querySelector('#cmp-pn .cmp-pn-b.on') || { dataset: {} }).dataset.pn || '' };
        }, u);
        /* #646：モバイルの集めたものの面はタブを持たず、下部ナビの［集めたもの］が現在地 */
        /* #775：モバイルは、本文＝土台（パネルは閉じている）、1節ずつ＝「比較」、辞書・用例＝「辞書」、関連箇所＝「関連」、記録＝「書き出す」から */
        const PN = { read: '', text: 'cmp', xref: 'xref', collected: '' };
        const ok = h.u === u && h.genre === 0 && (name !== 'モバイル' || h.pn === (u in PN ? PN[u] : 'dict')) && (name === 'モバイル' && (g.id === 'text' || g.id === 'xref' || g.id === 'dict' || g.id === 'dist') ? !h.tab && !h.chip : g.id === 'text' ? h.seg : g.id === 'dist' ? h.tab === 'dist' && h.chip === u : g.id === 'collected' && name === 'モバイル' ? !h.tab && h.nav === 'export' : h.tab === g.id && !h.chip);   /* #661（PC）：集めたものも右の面のタブで開く */
        if (ok) reached.push(u);
      }
      const want = Object.values(WANT).flat().filter((u) => roleOk || u !== 'role');
      const gl = gs.map((g) => `${g.id}:${g.label}`).join(',');
      check(`#603 ${name}：本文の読み方・インスペクタのタブ［集めたもの｜語義｜分布］＋分布のチップ（スマホの辞書は語を開くと語義と用例。#899）で全単位に辿り着ける（#615・#661）`, gl === 'text:本文,dict:辞書,dist:用例,collected:記録,xref:関連箇所' && JSON.stringify(reached) === JSON.stringify(want) && gs.every((g) => JSON.stringify(g.units) === JSON.stringify(WANT[g.id].filter((u) => roleOk || u !== 'role'))), `${gl} 到達=${reached.join(',')}`);
      const gone = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane-h select:not(.cmp-read-sel) option')].map((o) => o.value).filter((v) => v === 'greek' || v === 'mine' || v === 'wo' || v.startsWith('tr:')));
      check(`#603 ${name}：面の選択肢に旧単位（ギリシャ語のみ・訳のみ・自分の訳文・語順で読む）が無い（#666：「○○を読む」のプルダウンの選択肢は除く）`, !gone.length && !page.errors.length, gone.join(',') + page.errors.join('|'));
      await ctx.close();
    }
    /* #615：インスペクタのタブを替えても左の面は変わらず、分布タブに戻ると最後に選んだチップのまま */
    {
      const { ctx, page } = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '3h', panes: ['text', 'da', 'cooc'], mats: ['greek'] }) } });
      await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(page);
      const a = await page.evaluate(() => window.__compare.visibleUnits());
      await page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dist"]'); await settle(page);
      const u = await page.evaluate(() => window.__compare.visibleUnits());
      check('#615 タブを替えても左の面は変わらず、分布タブは最後に選んだチップ（共起）で開く', JSON.stringify(a) === '["text","read","dict"]' && JSON.stringify(u) === '["text","read","cooc"]', JSON.stringify([a, u]));
      await ctx.close();
    }
    /* #614→#666：本文の面はタブ［○○を読む｜1節ずつ比較して読む］（現在値が選択中）。比較のタブは「比べるもの」のメニュー、読むタブはプルダウン。
       前／次の行き先表示・Esc・タブの切り替えの保存 */
    {
      const r = await open(PC, '/prep/rom/1-8-14', { storage: { compare_config_v1: cfgOf({ layout: '3h', panes: ['text', 'da'] })   /* #615：本文ジャンルの2面＋右のインスペクタ */ } });
      const x = await r.page.evaluate(() => {
        const ps = [...document.querySelectorAll('.cmp-pane')];
        return {
          tabs: ps.map((p) => [...p.querySelectorAll('.cmp-rtab')].map((b) => b.textContent.trim() + (b.getAttribute('aria-selected') === 'true' ? '*' : '')).join('|')),
          btn: ps.map((p) => { const b = p.querySelector('.cmp-tmenu-b'); return b ? b.textContent.replace('▾', '').trim() : null; }),
          sel: ps.map((p) => { const b = p.querySelector('.cmp-read-sel'); return b ? b.value : null; }),
          nav: [...document.querySelectorAll('#cmp-bar .cmp-nav')].map((e) => e.title).filter((t) => /（.+）/.test(t)),   /* #647：行き先は吹き出し・読み上げの名前に */
          old: document.querySelectorAll('.cmp-seg-b, .cmp-dens-b, [data-dens], .cmp-tmenu .cmp-tu').length,
        };
      });
      await r.page.click('.cmp-pane[data-idx="1"] .cmp-rtab[data-rtab="text"]'); await settle(r.page);
      /* 読み込み時に初期の保存値を差し直す仕組みがあるため、リロードではなく保存された構成そのもので維持を確かめる */
      const after = await r.page.evaluate(() => window.__compare.visibleUnits().join() + '/' + JSON.parse(localStorage.getItem('compare_config_v1')).panes.join());
      await r.page.click('[data-act="view"]');
      const opened = await r.page.evaluate(() => !document.querySelector('#cmp-view').hidden);
      await r.page.keyboard.press('Escape');
      const closed = await r.page.evaluate(() => document.querySelector('#cmp-view').hidden);
      check('#666 本文の面のタブ［文の構造を読む｜1節ずつ比較して読む］（1つ目の名前は選択に追随・現在値が選択中）、比較は「比較する翻訳」、読むはプルダウン、旧い切り替えなし、前／次に行き先、保存、Esc で「表示」が閉じる',
        x.tabs[0] === '文の構造を読む|1節ずつ比較して読む*' && x.tabs[1] === '文の構造を読む*|1節ずつ比較して読む' && x.tabs[2] === '' && x.btn[0] === '比較する翻訳（3）' && x.btn[1] === null && x.btn[2] === null && x.sel[1] === 'da' && x.sel[0] === null && x.old === 0 && x.nav.length === 2 && after === 'read,text,dict/read,text,insp' && opened && closed && !r.page.errors.length,
        JSON.stringify({ x, after, opened, closed }) + r.page.errors.join('|'));
      await r.ctx.close();
    }
    /* 2. 材料1つ＝単一表示（札なし）／複数＝節ごとに材料の行を固定の順で積む */
    {
      const V2 = JSON.stringify({ 'ROM.1': { entries: [{ label: '乙', verses: { 2: '乙二（試しの訳）' } }, { label: '新改訳2017', verses: { 1: '甲一（試しの訳）', 2: '甲二（試しの訳）' } }], set: ['新改訳2017', '乙'] } });
      const one = async (mats) => {
        const r = await open(PC, '/prep/rom/1-1-3', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'dict'], mats }), compare_texts_v2: V2 } });
        const x = await r.page.evaluate(() => {
          const b = document.querySelector('.cmp-pane[data-unit="text"] .cmp-body');
          return { secs: b.querySelectorAll('.cmp-verse').length, tags: b.querySelectorAll('.cmp-tr-tag').length, v1: [...b.querySelectorAll('.cmp-verse[data-v="1"] .cmp-verse-b > *')].map((el) => (el.classList.contains('cmp-gk') ? 'GK' : el.classList.contains('cmp-wo-row') ? 'WO' : el.dataset.label || el.dataset.code) + ':' + (el.querySelector('.cmp-missing') ? '-' : '+')), entry: !!b.querySelector('[data-mine="pop"]'), chips: b.querySelectorAll('.wlv-chip').length, gk: b.querySelectorAll('.cmp-gk [data-token-id]').length, gkTags: [...b.querySelectorAll('.cmp-gk > .cmp-tr-tag')].map((el) => el.textContent), gkLine: (() => { const g = b.querySelector('.cmp-verse[data-v="1"] .cmp-gk'), t = g && g.querySelector('.cmp-tr-tag'), w = g && g.querySelector('.gk-word'), r = b.querySelector('.cmp-verse[data-v="1"] .cmp-tr .cmp-tr-tag'); if (!t || !w || !r) return null; const tb = t.getBoundingClientRect(), wb = w.getBoundingClientRect(), cs = (e) => getComputedStyle(e); return { same: Math.abs((tb.top + tb.bottom) / 2 - (wb.top + wb.bottom) / 2) < 10, fs: cs(t).fontSize === cs(r).fontSize, col: cs(t).color === cs(r).color, bg: cs(t).backgroundColor === 'rgba(0, 0, 0, 0)', gkBigger: parseFloat(cs(w).fontSize) > parseFloat(cs(t).fontSize) }; })() };
        });
        x.errors = r.page.errors.slice();
        await r.ctx.close();
        return x;
      };
      const g = await one(['greek']);
      const t = await one(['tr:WEB']);
      const w = await one(['wo']);
      const m = await one(['mine:乙']);
      check('#603 材料が1つなら単一表示（札なし）：ギリシャ語だけ／WEB だけ／語順だけ／取り込んだ訳だけ（未入力の節は「（未入力）」）',
        g.secs === 3 && g.tags === 0 && g.v1.join() === 'GK:+' && t.tags === 0 && t.v1.join() === 'WEB:+' && w.tags === 0 && w.v1.join() === 'WO:+' && w.chips > 0 && m.tags === 0 && m.v1.join() === '乙:-' && !m.entry && !g.entry && [g, t, w, m].every((x) => !x.errors.length),
        JSON.stringify({ g, t, w, m }));
      const away = await one(['greek', 'mine:不在の訳']);
      const awayOnly = await one(['mine:不在の訳']);
      check('#603 この章に取り込んでいない訳名は並べない（全節「（未入力）」の行を出さない）。それしか選んでいないときだけは「（未入力）」の行で出す',
        away.v1.join() === 'GK:+' && away.tags === 0 && !away.entry && awayOnly.v1.join() === '不在の訳:-' && awayOnly.secs === 3 && ![away, awayOnly].some((x) => x.errors.length), JSON.stringify({ away, awayOnly }));
      const all = await one(['mine:乙', 'tr:WEB', 'wo', 'mine:新改訳2017', 'greek', 'tr:JA1955']);
      check('#603・#654 複数の材料は1節＝1ブロックに固定の順で積む（ギリシャ語・語順・訳は TRANSLATIONS の順・取り込んだ訳は比較セットの順）。選んだ順には依らない。ギリシャ語の行には訳と同じ札で「SBLGNT」が本文の頭に同じ行で付く（札は訳の札と同じ大きさ・色・箱なし、本文の大きさは札より大きいまま）',
        all.v1.join() === 'GK:+,WO:+,JA1955:+,WEB:+,新改訳2017:+,乙:-' && all.tags === 3 * 6 && all.gkTags.join() === 'SBLGNT,SBLGNT,SBLGNT' && JSON.stringify(all.gkLine) === '{"same":true,"fs":true,"col":true,"bg":true,"gkBigger":true}' && !all.entry && !all.errors.length, JSON.stringify(all));
    }
    /* 3. 旧設定の移行：greek・tr・mine・wo の面を含む構成でも開き、面は text に、材料は面の中身に読み替わる（重なりは FILL_ORDER で解く） */
    {
      const V2 = JSON.stringify({ 'ROM.1': { entries: [{ label: '新改訳2017', verses: { 1: '甲一（試しの訳）' } }], set: ['新改訳2017'] }, 'LUK.2': { entries: [{ label: '乙', verses: { 1: '乙一（試しの訳）' } }], set: [] } });
      const legacy = { layout: '4', panes: ['greek', 'tr:BUN', 'mine', 'wo'], trs: ['JA1955', 'BUN'], sizes: { '4': { cols: [0.6, 0.4] } }, dictFilter: 'assigned', font: 2, m: { lane: 'tr:WEB', split: true, lower: 'greek', tr: 'RVR1909' } };
      const r = await open(PC, '/prep/rom/1-1-3', { storage: { compare_config_v1: JSON.stringify(legacy), compare_texts_v2: V2 } });
      const a = await r.page.evaluate(() => ({ c: window.__compare.config, u: window.__compare.visibleUnits(), saved: JSON.parse(localStorage.getItem('compare_config_v1')), rows: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse').length, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit) }));
      check('#603 旧設定（PC：ギリシャ語のみ・訳のみ・自分の訳文・語順の4面）でも開く（#615：初回は標準レイアウト＝本文＋インスペクタの語タブ）', JSON.stringify(a.u) === '["text","dict"]' && JSON.stringify(a.panes) === JSON.stringify(a.u) && a.rows === 3 && !r.page.errors.length, JSON.stringify(a.u) + r.page.errors.join('|'));
      check('#603 旧設定の材料：greek→ギリシャ語、tr:BUN→文語訳、mine→比較セットの訳名（全章）、wo→語順、モバイルの lane tr:WEB→WEB（並びは固定の順）', JSON.stringify(r.page && (await r.page.evaluate(() => window.__compare.orderedMats()))) === '["greek","wo","tr:BUN","tr:WEB","mine:新改訳2017"]', JSON.stringify(a.c.mats));
      check('#603 旧設定の他の値（区切りの比率・辞書の絞り込み・文字サイズ・モバイルの分割）はそのまま（#615：配置だけは標準の横2分割に戻す）。trs と m.tr は材料から写す（m.tr＝材料の最初の訳）。移行後の構成は端末に書き戻す',
        a.c.layout === '2h' && JSON.stringify(a.saved.panes) === '["text","insp"]' && a.saved.uiv === 615 && a.c.sizes['4'].cols[0] === 0.6 && a.c.dictFilter === 'assigned' && a.c.font === 2 && a.c.m.split === true && a.c.m.lane === 'text' && a.c.m.lower === 'text' && a.c.m.tr === 'BUN' && a.c.trs.join() === 'BUN,WEB' && Array.isArray(a.saved.mats), JSON.stringify(a.saved));
      await r.ctx.close();
      const sp = await open(SP, '/prep/rom/1-1-3', { storage: { compare_config_v1: JSON.stringify(legacy), compare_texts_v2: V2 } });
      await openTab(sp.page, 'cmp'); await settle(sp.page);
      const b = await sp.page.evaluate(() => ({ u: window.__compare.visibleUnits(), rows: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse').length, nav: [...document.querySelectorAll('#cmp-mnav .pnav-l')].map((b) => b.textContent.trim()) }));
      check('#603 旧設定（モバイル：上段 tr:WEB・下段 greek）でも開き、本文が土台・比較に3節が並ぶ（#646：分割なし。下部ナビは #775 の3項目）', JSON.stringify(b.u) === '["read"]' && b.rows === 3 && b.nav.join() === 'ホーム,読む,書き出す' && !sp.page.errors.length, JSON.stringify(b) + sp.page.errors.join('|'));
      await sp.ctx.close();
      /* mine だけの旧構成で、比較セットが空なら取り込み済みの訳名 */
      const V3 = JSON.stringify({ 'LUK.2': { entries: [{ label: '乙', verses: { 1: '乙一（試しの訳）' } }], set: [] } });
      const r3 = await open(PC, '/prep/luk/2-1-3', { storage: { compare_config_v1: cfgOf({ layout: '1', panes: ['mine'] }), compare_texts_v2: V3 } });
      const c3 = await r3.page.evaluate(() => ({ u: window.__compare.visibleUnits(), mats: window.__compare.config.mats, row: (document.querySelector('.cmp-pane[data-unit="text"] .cmp-mine-t[data-v="1"]') || {}).textContent }));
      check('#603 旧設定の mine：比較セットが無ければ取り込み済みの訳名を材料にする', JSON.stringify(c3.u) === '["text"]' && c3.mats.join() === 'mine:乙' && c3.row === '乙一（試しの訳）' && !r3.page.errors.length, JSON.stringify(c3));
      await r3.ctx.close();
      /* 壊れた値の構成（mats に不正な値・空）でも白画面にしない */
      const r4 = await open(PC, '/prep/rom/1-1-3', { storage: { compare_config_v1: JSON.stringify({ panes: ['text', 'nope'], mats: ['tr:XX', 7, 'mine:'] }) } });
      const c4 = await r4.page.evaluate(() => ({ u: window.__compare.visibleUnits(), mats: window.__compare.config.mats, rows: document.querySelectorAll('.cmp-verse').length }));
      check('#603 不正な材料だけの構成は既定の材料（ギリシャ語＋口語訳＋WEB）に戻して開く', c4.mats.join() === 'greek,tr:JA1955,tr:WEB' && c4.rows === 3 && !r4.page.errors.length, JSON.stringify(c4));
      await r4.ctx.close();
    }
    /* 取り込みの入口は記録のタブだけ（#771）。材料に取り込んだ訳を含んでも本文の面には出ない。管理を開いて戻る */
    {
      const V2 = JSON.stringify({ 'ROM.1': { entries: [{ label: '新改訳2017', verses: { 1: '甲一（試しの訳）' } }], set: ['新改訳2017'] } });
      const r = await open(PC, '/prep/rom/1-1-3', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'dict'], mats: ['greek', 'tr:JA1955'] }), compare_texts_v2: V2 } });
      const e0 = await r.page.$('.cmp-pane[data-unit="text"] [data-mine="pop"]');
      await openTMenu(r.page);
      const opt = await r.page.$$eval('.cmp-pane[data-unit="text"] .cmp-tmenu input[name="cmp-mat"]', (xs) => xs.map((x) => x.value));
      await setMat(r.page, 'mine:新改訳2017');
      await r.page.keyboard.press('Escape');   /* メニューを閉じてから本文の面の入口を押す */
      const e1 = await r.page.$('.cmp-pane[data-unit="text"] [data-mine="pop"]');
      await openMine(r.page); await r.page.waitForTimeout(200);
      const mg = await r.page.evaluate(() => ({ view: document.querySelector('.cmp-pane[data-unit="text"]').dataset.view || '', set: !!document.querySelector('#cmp-mpop:not([hidden]) .cmp-mine-set'), dict: !!document.querySelector('.cmp-pane[data-unit="collected"] .cmp-coll-form') }));
      await closePop(r.page); await settle(r.page);
      const bk = await r.page.evaluate(() => ({ view: document.querySelector('.cmp-pane[data-unit="text"]').dataset.view || '', rows: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-mine-t').length }));
      check('#603 （#708）本文の面のメニューの材料に取り込んだ訳名が並び（#666 追記：文の構造も材料。語の役割は #683 で外した）、選んでも本文の面に取り込みのボタンは出ない（#771）。記録のタブから入力のポップアップで管理が開き（本文の面はそのまま）、閉じて戻る',
        !e0 && !e1 && JSON.stringify(opt) === JSON.stringify(['greek', 'wo', 'da', 'tr:JA1955', 'tr:BUN', 'tr:WEB', 'mine:新改訳2017'])   /* #726：休眠の訳は出さない */ && mg.view === '' && mg.set && mg.dict && bk.view === '' && bk.rows === 3 && !r.page.errors.length, JSON.stringify({ opt, mg, bk }) + r.page.errors.join('|'));
      /* 材料は最低1つ：最後の1つは外せない（管理を開くとメニューは閉じるので開き直す） */
      for (const v of ['greek', 'mine:新改訳2017']) await setMat(r.page, v, false).catch(() => {});
      await openTMenu(r.page);
      await r.page.click('.cmp-pane[data-unit="text"] .cmp-tmenu input[name="cmp-mat"][value="tr:JA1955"]'); await settle(r.page);
      const last = await r.page.evaluate(() => ({ mats: window.__compare.config.mats, on: document.querySelector('.cmp-tmenu input[name="cmp-mat"][value="tr:JA1955"]').checked }));
      check('#603 材料は最低1つ（最後の1つは外せない）', last.mats.join() === 'tr:JA1955' && last.on, JSON.stringify(last));
      await r.ctx.close();
    }
    /* #603 追加仕様：本文の面のメニュー（モバイル）。材料の増減→再描画→再読み込みで保持、単位の切替も同じメニュー。Esc で閉じる */
    {
      const m = await open(SP, '/prep/rom/1-1-3');
      await openTMenu(m.page);
      const m0 = await m.page.evaluate(() => { const p = document.querySelector('.cmp-pane[data-unit="text"]'); return { b: p.querySelector('.cmp-tmenu-b').getAttribute('aria-expanded'), units: [...p.querySelectorAll('.cmp-rtab')].map((x) => x.dataset.rtab + (x.classList.contains('on') ? '*' : '')).join(), mats: [...p.querySelectorAll('.cmp-tmenu input[name="cmp-mat"]:checked')].map((x) => x.value).join() }; });
      await setMat(m.page, 'tr:BUN');
      await setMat(m.page, 'greek', false);
      const m1 = await m.page.evaluate(() => ({ open: !document.querySelector('#cmp-pn .cmp-tmenu').hidden, rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr')].map((x) => x.dataset.code).join(), gk: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-gk').length }));
      await m.page.keyboard.press('Escape');
      const esc = await m.page.evaluate(() => document.querySelector('#cmp-pn .cmp-tmenu').hidden && !!document.querySelector('#cmp-pn.is-open'));   /* シートだけ閉じ、パネルは残る（#775） */
      await m.page.reload(); await settle(m.page);
      await openTab(m.page, 'cmp'); await settle(m.page);
      const m2 = await m.page.evaluate(() => ({ mats: window.__compare.config.mats.join(), rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr')].map((x) => x.dataset.code).join(), stored: JSON.parse(localStorage.getItem('compare_config_v1')).mats.join() }));
      check('#603 追加 モバイル：「比較」の「比較する翻訳」で材料を増減でき、即座に再描画され、再読み込みでも保たれる',
        m0.b === 'true' && m0.units === '' && m0.mats === 'greek,tr:JA1955,tr:WEB' && m1.open && m1.rows === 'JA1955,BUN,WEB' && m1.gk === 0 && esc && m2.mats === 'tr:JA1955,tr:BUN,tr:WEB' && m2.stored === m2.mats && m2.rows === 'JA1955,BUN,WEB' && !m.page.errors.length,
        JSON.stringify({ m0, m1, esc, m2 }) + m.page.errors.join('|'));
      await setRead(m.page, 0, 'da');
      const m3 = await m.page.evaluate(() => { const p = document.querySelector('.cmp-pane[data-idx="0"]'); return { u: window.__compare.visibleUnits().join(), b: p.querySelectorAll('.cmp-rtab').length, mb: (p.querySelector('.cmp-ltab.is-cur .cmp-ltab-s') || { textContent: '' }).textContent, mat: p.querySelectorAll('.cmp-tmenu input[name="cmp-mat"]').length, da: p.querySelectorAll('.da-sentence').length }; });
      /* #719→#869：スマホは1行の［言語のタブ］。文の構造は言語ではないので、ギリシャ語のタブに小さく添える */
      check('#666→#719 モバイル：[材料 ▾] のシートで文の構造を選べ（ギリシャ語のタブに「文の構造」が添う（#869）。#775：［本文｜1節ずつ］の切り替えは無い）、比べるものの段は出さない', m3.u === 'read' && m3.b === 0 && m3.mb === '文の構造' && m3.mat === 0 && m3.da > 0 && !m.page.errors.length, JSON.stringify(m3));
      await m.ctx.close();
    }
  }

  /* ───── #617（UIUX-4）：配置は名前付きプリセット、閉じた面の復活導線 ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const info = () => page.evaluate(() => { const s = document.querySelector('#cmp-preset'); return { n: document.querySelectorAll('.cmp-lay').length, opts: [...s.options].map((o) => o.textContent), cur: s.options[s.selectedIndex].textContent, layout: window.__compare.config.layout, u: window.__compare.visibleUnits().join(), toast: !!document.querySelector('#cmp-toast'), add: !!document.querySelector('[data-act="add-pane"]') }; });
    const a = await info();
    check('#617-1 プリセットが名前で選べ、現在値が分かる（既定＝標準）', a.n === 0 && a.opts.join() === '本文と右の欄,本文だけ,本文を2つ並べる' && a.cur === '本文と右の欄' && a.layout === '2h', JSON.stringify(a));
    await openMenu(page); await page.selectOption('#cmp-preset', '2c'); await settle(page);
    const b = await info();
    const bp = await page.$$eval('.cmp-pane', (ps) => ps.map((p) => ({ u: p.dataset.unit, x: Math.round(p.getBoundingClientRect().left) })));
    check('#617-1 比較（2面）：本文ジャンルの2面・インスペクタなし・左から並ぶ', b.cur === '本文を2つ並べる' && b.layout === '2c' && !/dict|author|collected/.test(b.u) && bp.length === 2 && bp[0].x < bp[1].x, JSON.stringify({ b, bp }));
    await openMenu(page); await page.selectOption('#cmp-preset', '1'); await settle(page);
    const c = await info();
    check('#617-1 本文ワイド：本文1面。右の欄を開くアイコンが出る', c.cur === '本文だけ' && c.u === 'text' && c.add, JSON.stringify(c));
    await page.click('[data-act="add-pane"]'); await settle(page);
    const d = await info();
    check('#617-2 右の欄を開くアイコンで戻る（標準）', d.layout === '2h' && d.u.split(',').length === 2 && !d.add, JSON.stringify(d));
    await page.click('.cmp-pane[data-idx="1"] [data-act="close"]'); await settle(page);
    const e = await info();
    check('#617-2 面を閉じた直後に「元に戻す」トーストと、右の欄を開くアイコン', e.toast && e.add && e.layout === '1', JSON.stringify(e));
    await page.click('#cmp-toast .cmp-toast-b'); await settle(page);
    const f = await info();
    check('#617-2 「元に戻す」で閉じる前の面（インスペクタ含む）に戻り、トーストは消える', !f.toast && f.layout === '2h' && f.u === d.u, JSON.stringify(f));
    /* 幅調整ドラッグ（従来どおり） */
    const g = await page.$('.cmp-gutter.is-v'); const gb = await g.boundingBox();
    await page.mouse.move(gb.x + gb.width / 2, gb.y + 20); await page.mouse.down();
    await page.mouse.move(gb.x + 120, gb.y + 20, { steps: 5 }); await page.mouse.up();
    const sz = await page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).sizes['2h']);
    check('#617-3 幅調整ドラッグが従来どおり動き、比率を保存', sz && sz.cols[0] !== 0.5 && Math.abs(sz.cols[0] + sz.cols[1] - 1) < 1e-6, JSON.stringify(sz));
    await page.reload(); await settle(page);
    check('#617 再読み込みで配置を復元・エラーなし', (await info()).layout === '2h' && !page.errors.length, page.errors.join('|'));
    await ctx.close();
    const lg = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '3h', panes: ['text', 'da', 'insp'] }) } });
    const lc = await lg.page.evaluate(() => { const s = document.querySelector('#cmp-preset'); return s.options[s.selectedIndex].textContent; });
    check('#617 旧配置の保存済み構成は壊れず、「以前の並び（…）」として現在値を示す（#647 で言葉を変更）', /^以前の並び/.test(lc) && !lg.page.errors.length, lc);
    await lg.ctx.close();
  }

  /* ───── #666：本文の面の二本立て［○○を読む｜1節ずつ比較して読む］（#618 の密度の切り替えの置き換え） ───── */
  {
    const V2 = JSON.stringify({ 'ROM.1': { entries: [{ label: '新改訳2017', verses: { 1: '甲一（試しの訳）', 2: '甲二（試しの訳）' } }], set: ['新改訳2017'] } });
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7', { storage: { compare_texts_v2: V2 } });
    const toks = readJson('bible_data/nt/ROM/1.json').filter((t) => Number(t.verse) >= 1 && Number(t.verse) <= 7);
    const ja = readJson('translations/JA1955/ROM/1.json');
    const runOf = () => page.evaluate(() => {
      const p = document.querySelector('.cmp-pane[data-unit="read"]');
      const b = p.querySelector('.cmp-body');
      const run = b.querySelector('.cmp-run');
      return {
        tab: p.querySelector('.cmp-rtab[data-rtab="read"]').textContent, sel: p.querySelector('.cmp-read-sel').value,
        runs: b.querySelectorAll('.cmp-run').length, verses: b.querySelectorAll('.cmp-verse').length, vh: b.querySelectorAll('.cmp-run .cmp-vh-in').length,
        gk: b.querySelectorAll('.cmp-run .gk-word[data-token-id]').length, chips: b.querySelectorAll('.cmp-run-wo .wlv-chip').length,
        text: run ? [...run.querySelectorAll('.cmp-run-v')].map((v) => v.textContent.replace(/^\d+/, '').trim()).join('|') : '',
        tags: b.querySelectorAll('.cmp-tr-tag').length, na28: b.querySelectorAll('.cmp-na28-note').length,
      };
    });
    /* 既定は比較のタブ（旧既定の全訳と同じ）。左面に旧い密度の切り替え・「訳文を選ぶ」が無い */
    const d0 = await page.evaluate(() => ({ u: window.__compare.visibleUnits().join(), old: document.querySelectorAll('.cmp-dens-b, [data-dens], .cmp-seg-b').length, olds: [...document.querySelectorAll('.cmp-pane-h button, .cmp-pane-h option')].some((b) => /^(全訳|1訳のみ|訳文を隠す|訳文を選ぶ)$/.test(b.textContent.trim()) || /^訳文（/.test(b.textContent.trim())) }));
    check('#666 既定は「1節ずつ比較して読む」。左面に全訳／1訳のみ／訳文を隠す・「訳文を選ぶ」が無い', d0.u === 'text,dict' && d0.old === 0 && !d0.olds, JSON.stringify(d0));
    await setRead(page, 0, 'greek');
    const g = await runOf();
    check('#666 「SBLGNTを読む」：範囲まるごとを1つの流れで（節ごとの段なし・節番号は文中）、全語を押せる', g.tab === 'SBLGNTを読む' && g.runs === 1 && g.verses === 0 && g.vh === 7 && g.gk === toks.length && g.tags === 0 && g.na28 === 1, JSON.stringify(g));
    await setRead(page, 0, 'wo');
    const w = await runOf();
    check('#666 「語順を読む」：語順チップを範囲まるごと1つの流れで', w.tab === '語順を読む' && w.runs === 1 && w.verses === 0 && w.vh === 7 && w.chips === toks.length, JSON.stringify({ tab: w.tab, runs: w.runs, chips: w.chips, n: toks.length }));
    await setRead(page, 0, 'tr:JA1955');
    const t = await runOf();
    const jaWant = [1, 2, 3, 4, 5, 6, 7].map((v) => ja.verses[String(v)]).join('|');
    check('#666 「口語訳を読む」：訳文を範囲まるごと1つの段落で（本文は translations と一致）', t.tab === '口語訳を読む' && t.runs === 1 && t.verses === 0 && t.vh === 7 && t.text === jaWant, JSON.stringify({ tab: t.tab, runs: t.runs }));
    await setRead(page, 0, 'mine:新改訳2017');
    const mn = await runOf();
    check('#666 「自分の訳文（取り込んだ訳）を読む」：訳名で選べ、範囲を通して出す（未入力の節はその旨）', mn.tab === '新改訳2017を読む' && mn.runs === 1 && /^甲一（試しの訳）\|甲二（試しの訳）\|/.test(mn.text) && mn.vh === 7, JSON.stringify({ tab: mn.tab, text: mn.text.slice(0, 60) }));
    for (const k of ['da']) {
      await setRead(page, 0, k);
      const x = await page.evaluate(() => ({ tab: document.querySelector('.cmp-rtab[data-rtab="read"]').textContent, n: document.querySelectorAll('.cmp-pane[data-unit="read"] .da-sentence, .cmp-pane[data-unit="read"] .cmp-role section.sd-sentence:not([hidden])').length, na28: document.querySelectorAll('.cmp-pane[data-unit="read"] .cmp-na28-note').length }));
      check(`#666 「${k === 'da' ? '文の構造' : '語の役割'}を読む」：範囲を通して出し、下に本文の違いの注釈`, x.tab === (k === 'da' ? '文の構造を読む' : '語の役割を読む') && x.n > 0 && x.na28 === 1, JSON.stringify(x));
    }
    /* #771：プルダウンは読むものだけ。取り込みの管理へは記録タブから届く（読んでいるものは変わらない） */
    check('#771 「○○を読む」のプルダウンに取り込みの入口は無い', (await page.$$eval('.cmp-pane[data-unit="read"] .cmp-read-sel option', (os) => os.map((o) => o.textContent).filter((x) => /取り込む|管理/.test(x)))).length === 0, '');
    await openMine(page);
    await page.waitForSelector('#cmp-mpop:not([hidden]) .cmp-mpop-b', { timeout: 10000 });
    const mg = await page.evaluate(() => ({ read: window.__compare.config.read, mine: !!document.querySelector('#cmp-mpop:not([hidden]) .cmp-mine-in, #cmp-mpop:not([hidden]) .cmp-mine-set') }));
    check('#666 （#708・#771）読んでいるものを変えずに、記録タブから取り込みの管理（貼る・管理。入力のポップアップ）へ届く', mg.read === 'da' && mg.mine, JSON.stringify(mg));
    await closePop(page); await settle(page);
    /* 比較のタブ：「訳文をすべて選ぶ」と、訳文をすべて外すと訳文が出ない */
    await setUnit(page, 0, 'text');
    await openTMenu(page);
    await page.click('.cmp-pane[data-unit="text"] .cmp-tmenu [data-act="mats-all-tr"]'); await settle(page);
    const all = await page.evaluate(() => ({ mats: window.__compare.config.mats.join(), rows: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse[data-v="1"] .cmp-tr')].map((x) => x.dataset.code === 'MINE' ? 'mine:' + x.dataset.label : x.dataset.code).join(), open: !document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu').hidden }));
    check('#666・#893 「訳文をすべて選ぶ」で各翻訳がすべてチェックされ、1節ずつ並ぶ（手元の訳は対象外で、選んでいなければ足さない）', all.rows === 'JA1955,BUN,WEB'   /* #726：休眠の訳は足さない */ && all.open && /^greek,/.test(all.mats) && !/mine:/.test(all.mats), JSON.stringify(all));
    for (const k of ['tr:JA1955', 'tr:BUN', 'tr:WEB', 'mine:新改訳2017']) await setMat(page, k, false);
    const none = await page.evaluate(() => ({ mats: window.__compare.config.mats.join(), tr: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-tr').length, gk: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-gk').length }));
    check('#666 訳文のチェックをすべて外すと訳文は出ない（ギリシャ語だけが1節ずつ）', none.mats === 'greek' && none.tr === 0 && none.gk === 7, JSON.stringify(none));
    check('#666 二本立ての操作でエラーなし', !page.errors.length, page.errors.join('|'));
    await ctx.close();
  }
  /* ───── #666 追記（本人の決定）：文の構造も「1節ずつ比較して読む」の材料。1節ずつ訳文等と並び、語の選択が効く（語の役割は #683 で外した） ───── */
  {
    const { ctx, page } = await open(PC, '/prep/mat/6-25-27');
    await page.waitForFunction(() => window._rkAvail, null, { timeout: 20000 });
    await setMat(page, 'da');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);
    const toks = readJson('bible_data/nt/MAT/6.json').filter((t) => Number(t.verse) >= 25 && Number(t.verse) <= 27);
    const r = await page.evaluate(() => {
      const p = document.querySelector('.cmp-pane[data-unit="text"]');
      return {
        mats: window.__compare.config.mats.join(), om: window.__compare.orderedMats().join(),
        rows: [...p.querySelectorAll('.cmp-verse')].map((sec) => {
          const b = sec.querySelector('.cmp-verse-b');
          const da = [...b.querySelectorAll('.cmp-da-row .wlv-chip[data-token-id]')].map((c) => c.dataset.tokenId);
          return { v: Number(sec.dataset.v), order: [...b.children].map((c) => c.className.split(' ')[0]).join(','), da };
        }),
        role: p.querySelectorAll('.cmp-role-row, .cmp-role-holder').length,
      };
    });
    const byTid = new Map(toks.map((t) => [String(Number(t.tokenId)), Number(t.verse)]));
    const daOk = r.rows.length === 3 && r.rows.every((x) => x.da.length > 0 && x.da.every((tid) => byTid.get(String(Number(tid))) === x.v));
    const orderOk = r.rows.every((x) => /^cmp-gk,cmp-da-row,cmp-tr/.test(x.order));
    check('#666 追記 比較のタブで文の構造をチェックすると、1節ずつギリシャ語・訳文と並ぶ（ギリシャ語→文の構造→訳文の順。語の役割の行・描画用の箱は無い）', orderOk && /da/.test(r.om) && !/role/.test(r.om) && r.role === 0, JSON.stringify(r.rows.map((x) => x.order)));
    check('#666 追記 文の構造の行は、その節の語だけ（節をまたぐ文はその節の部分）', daOk, JSON.stringify(r.rows.map((x) => [x.v, x.da.length])));
    /* 語の選択：文の構造の行の語を押すと、その語が選ばれ語義が開く */
    const tid = r.rows[1].da[2];
    await page.click(`.cmp-pane[data-unit="text"] .cmp-verse[data-v="${r.rows[1].v}"] .cmp-da-row .wlv-chip[data-token-id="${tid}"]`); await settle(page);
    const sel = await page.evaluate(() => { const S = window.__compare.state; const t = S.byVid.get(S.selVid); return { tid: t ? String(Number(t.tokenId)) : null, v: S.selVerse, open: !!document.querySelector('.cmp-card.is-open'), hl: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-sel').length }; });
    check('#666 追記 文の構造の行の語を押すと、その語が選ばれ（本文の各行で強調）、語義が開く', sel.tid === String(Number(tid)) && sel.v === r.rows[1].v && sel.open && sel.hl >= 2, JSON.stringify(sel));
    check('#666 追記 比較のタブの文の構造でエラーなし', !page.errors.length, page.errors.join('|'));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(SP, '/prep/rom/1-1-7');
    await page.waitForFunction(() => window._rkAvail, null, { timeout: 20000 });
    await setMat(page, 'da');
    const m = await page.evaluate(() => ({ hasRole: !!document.querySelector('.cmp-tmenu input[value="role"]') }));
    await setMat(page, 'tr:WEB', false);
    await page.keyboard.press('Escape'); await settle(page);
    const r = await page.evaluate(() => ({
      mats: window.__compare.config.mats.join(),
      da: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-verse')].map((s) => s.querySelectorAll('.cmp-da-row .wlv-chip').length),
      role: document.querySelectorAll('.cmp-role-row').length,
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      wide: [...document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-da-row')].filter((x) => x.scrollWidth > x.clientWidth + 1).length,
    }));
    check('#666 追記 モバイル：文の構造は1節ずつ並び、横にはみ出さない。材料のメニューに語の役割は無い（#683）', !m.hasRole && r.da.length === 7 && r.da.every((n) => n > 0) && r.role === 0 && r.sw <= r.cw && r.wide === 0 && !page.errors.length, JSON.stringify({ m, r }) + page.errors.join('|'));
    await ctx.close();
  }
  {
    /* #683：語の役割を材料に選んであった保存構成は、読み込み時にその指定だけが外れる。ほかの材料は残り、材料を替えても role は戻らない */
    const CFG = JSON.stringify({ rv: 666, mats: ['greek', 'role', 'tr:JA1955'] });
    const { ctx, page } = await open(SP, '/prep/rom/1-1-7', { storage: { compare_config_v1: CFG } });
    await page.waitForFunction(() => window._rkAvail, null, { timeout: 20000 });
    await setMat(page, 'tr:WEB');
    const k = await page.evaluate(() => window.__compare.config.mats.join());
    check('#683 保存構成の語の役割は外れ、ほかの材料（ギリシャ語・口語訳）は残る。材料を替えても role は戻らない', !/role/.test(k) && /greek/.test(k) && /tr:JA1955/.test(k) && /tr:WEB/.test(k), k);
    await ctx.close();
  }
  /* ───── #666：語の選択・タブの切り替えで選択節と本文の位置を保つ（#664 の位置の保持と同じ控え） ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1-1-32');
    const pos = (u) => page.evaluate((uu) => {
      const b = document.querySelector(`.cmp-pane[data-unit="${uu}"] .cmp-body`);
      const el = b.querySelector('.cmp-verse[data-v="20"], .cmp-run-v[data-v="20"]');
      const br = b.getBoundingClientRect(), r = el.getBoundingClientRect();
      return { top: b.scrollTop, off: Math.round(r.top - br.top), seen: r.bottom > br.top && r.top < br.bottom, sel: window.__compare.state.selVerse };
    }, u);
    await page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-unit="text"] .cmp-body'); const el = b.querySelector('.cmp-verse[data-v="20"]'); b.scrollTop += el.getBoundingClientRect().top - b.getBoundingClientRect().top - 80; });
    await page.click('.cmp-pane[data-unit="text"] .cmp-vh[data-v="20"]'); await settle(page);
    const p0 = await pos('text');
    await setUnit(page, 0, 'read'); await settle(page); await page.waitForTimeout(200);
    const p1 = await pos('read');
    await page.click('.cmp-pane[data-unit="read"] .cmp-run-v[data-v="20"] .gk-word[data-token-id]'); await settle(page);
    const w = await page.evaluate(() => ({ vid: window.__compare.state.selVid, card: !!document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open'), hl: document.querySelectorAll('.cmp-pane[data-unit="read"] .gk-word.cmp-sel').length, vs: document.querySelectorAll('.cmp-pane[data-unit="read"] .cmp-run-v.cmp-vsel[data-v="20"]').length }));
    await setUnit(page, 0, 'text'); await settle(page); await page.waitForTimeout(200);
    const p2 = await pos('text');
    const w2 = await page.evaluate(() => ({ vid: window.__compare.state.selVid, card: !!document.querySelector('.cmp-pane[data-unit="dict"] .cmp-card.is-open'), hl: document.querySelectorAll('.cmp-pane[data-unit="text"] .gk-word.cmp-sel').length }));
    check('#666 タブの切り替えで選択節（20節）と本文の位置が保たれる（読む⇄比較）', p0.seen && p0.sel === 20 && p1.seen && p1.sel === 20 && Math.abs(p1.off - p0.off) <= 4 && p2.seen && p2.sel === 20 && p1.top > 0 && p2.top > 0, JSON.stringify({ p0, p1, p2 }));
    check('#666 「読む」のタブでも語を押すと語義が出て、タブを替えても語の選択が残る', w.vid && w.card && w.hl === 1 && w.vs === 1 && w2.vid === w.vid && w2.card && w2.hl === 1, JSON.stringify({ w, w2 }));
    check('#666 位置の保持でエラーなし', !page.errors.length, page.errors.join('|'));
    await ctx.close();
  }
  /* ───── #666：保存済みの設定（面の単位×訳文の密度）の移行。1回だけ行い、材料・取り込んだ訳を失わない ───── */
  {
    const V2 = JSON.stringify({ 'ROM.1': { entries: [{ label: '新改訳2017', verses: { 1: '甲一' } }], set: ['新改訳2017'] } });
    const mats = ['greek', 'tr:WEB', 'tr:BUN', 'mine:新改訳2017'];
    const CASES = [
      ['単位＝文の構造', { panes: ['da', 'insp'], density: 'all' }, 'read', 'da'],
      ['単位＝語の役割（#683：本文側から外れ、ギリシャ語を読む）', { panes: ['role', 'insp'], density: 'all' }, 'read', 'greek'],
      ['単位＝本文×1訳のみ', { panes: ['text', 'insp'], density: 'one' }, 'read', 'tr:BUN'],
      ['単位＝本文×全訳', { panes: ['text', 'insp'], density: 'all' }, 'text', null],
      ['密度＝訳文を隠す', { panes: ['text', 'insp'], density: 'hide' }, 'read', 'greek'],
      ['単位＝本文の違い', { panes: ['na28', 'insp'], density: 'all' }, 'read', 'greek'],
    ];
    for (const [name, c, unit, read] of CASES) {
      const conf = JSON.stringify(Object.assign({ uiv: 615, layout: '2h', insp: { tab: 'dict', dist: 'author' }, mats }, c));
      const ctx = await browser.newContext({ viewport: PC });
      await ctx.addInitScript(([v, t]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('compare_config_v1', v); localStorage.setItem('compare_texts_v2', t); sessionStorage.setItem('seeded', '1'); } }, [conf, V2]);
      const page = await ctx.newPage();
      page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
      await page.goto(base + '/prep/rom/1-1-7');
      await page.waitForFunction(() => window.__compare && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }); await page.waitForTimeout(300);
      const x = await page.evaluate(() => ({ u: window.__compare.visibleUnits()[0], read: window.__compare.readNow(), mats: window.__compare.config.mats.join(), st: JSON.parse(localStorage.getItem('compare_config_v1')), t2: localStorage.getItem('compare_texts_v2') }));
      /* 移行は1回だけ：移行後にタブを替えて開き直しても、旧い値（密度）で読み替え直さない */
      const other = unit === 'read' ? 'text' : 'read';
      await page.click(`.cmp-pane[data-idx="0"] .cmp-rtab[data-rtab="${other}"]`); await settle(page);
      await page.reload(); await page.waitForFunction(() => window.__compare && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
      const y = await page.evaluate(() => window.__compare.visibleUnits()[0]);
      check(`#666 移行：${name} → ${unit === 'read' ? `「○○を読む」で ${read}` : '「1節ずつ比較して読む」'}。材料・取り込んだ訳はそのまま、移行は1回だけ`,
        x.u === unit && (read == null || x.read === read) && x.mats === mats.join() && x.st.rv === 666 && !('density' in x.st) && x.t2 === V2 && y === other && !page.errors.length,
        JSON.stringify({ u: x.u, read: x.read, mats: x.mats, rv: x.st.rv, y }) + page.errors.join('|'));
      await ctx.close();
    }
  }
  /* ───── #618（UIUX-5）：役割図の横切断の解消、面の境界（密度の切り替えは #666 で二本立てに置き換え） ───── */
  {
    /* 役割図：狭い面でも最右端の語まで横スクロールで届き、スクロールバーが常時見える */
    /* 既定のヘッドレスはスクロールバーを隠す（--hide-scrollbars）ので、この検査だけ隠さない起動で、帯が実際に出ることを測る */
    const sbBrowser = signInBrowser(await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }));
    const rctx = await sbBrowser.newContext({ viewport: PC });
    await rctx.addInitScript((v) => localStorage.setItem('compare_config_v1', v), cfgOf({ layout: '2h', panes: ['text', 'dict'], sizes: { '2h': { cols: [0.15, 0.85] } } }));
    const rpage = await rctx.newPage();
    rpage.errors = [];
    rpage.on('pageerror', (e) => rpage.errors.push(e.message));
    await rpage.goto(base + '/prep/rom/1-1-7');
    const rr = { page: rpage, ctx: { close: async () => { await rctx.close(); await sbBrowser.close(); } } };
    await rr.page.waitForSelector('[data-act="role-open"]', { timeout: 20000 });
    await openRoleLayer(rr.page);   /* #683：独立レイヤーで見る */
    await rr.page.waitForSelector('.cmp-role .role-svg', { timeout: 20000 });
    const ro = await rr.page.evaluate(async () => {
      const b = document.querySelector('.cmp-pane[data-read="role"] .cmp-body');
      const svgs = [...b.querySelectorAll('.role-svg')];
      const wide = b.scrollWidth > b.clientWidth + 1;
      const bar = b.offsetHeight - b.clientHeight;   /* 横スクロールの帯の高さ（常時表示なら > 0） */
      b.scrollLeft = b.scrollWidth;
      await new Promise((r) => setTimeout(r, 100));
      const br = b.getBoundingClientRect();
      const right = Math.max(...svgs.map((s) => s.getBoundingClientRect().right));
      return { wide, bar, reach: right <= br.right + 1, sw: b.scrollWidth, cw: b.clientWidth, right: Math.round(right), br: Math.round(br.right) };
    });
    await rr.page.screenshot({ path: (process.env.CMP_SHOT || '/tmp/cmp-618-boundary.png').replace('.png', '-role.png') });
    check('#618-2 役割図：狭い面で横スクロールの帯が常時見え、最右端まで到達できる', ro.wide && ro.bar > 0 && ro.reach && !rr.page.errors.length, JSON.stringify(ro) + rr.page.errors.join('|'));
    await rr.ctx.close();
    /* 面の境界：上下2面（左が上下2段＋右1面）。ヘッダーに緑の帯の背景と上の太い線 */
    const bd = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: 'L2R1', panes: ['text', 'da', 'dict'] }) } });
    const bi = await bd.page.evaluate(() => [...document.querySelectorAll('.cmp-pane')].map((p) => { const h = p.querySelector('.cmp-pane-h'); const cs = getComputedStyle(h); const hb = h.getBoundingClientRect(); return { u: p.dataset.unit, bg: cs.backgroundColor, bgBody: getComputedStyle(p.querySelector('.cmp-body')).backgroundColor, top: cs.borderTopWidth, y: Math.round(hb.top) }; }));
    await bd.page.screenshot({ path: process.env.CMP_SHOT || '/tmp/cmp-618-boundary.png' });
    check('#618-3 面ヘッダーに帯の背景（本体と異なる緑の薄色）と上の線があり、上下の面の境目が判別できる', bi.length === 3 && bi.every((x) => x.bg !== x.bgBody && parseFloat(x.top) >= 3) && bi.filter((x) => x.u !== 'dict').length === 2 && new Set(bi.map((x) => x.y)).size >= 2, JSON.stringify(bi));
    await bd.ctx.close();
  }

  /* ───── #663：分布で選んだ語を先頭に固定し、初期チップ・数値表示・凡例を整える ───── */
  {
    const T = readJson('bible_data/nt/ROM/1.json').filter((t) => Number(t.verse) === 1);
    const senseMap = readJson('assets/data/igsd/sense-map.json');
    const asg = T.filter((t) => senseMap[t.verseId]);
    const a = asg[0], b = asg[asg.length - 1];
    const distTop = (page) => page.evaluate(() => {
      const body = document.querySelector('.cmp-pane[data-insp="1"] .cmp-body');
      const card = body && body.querySelector('.cmp-acard');
      const br = body ? body.getBoundingClientRect() : null, cr = card ? card.getBoundingClientRect() : null;
      const det = body ? body.querySelector('details.cmp-rest') : null;
      return {
        first: card ? card.dataset.vid : null,
        inView: !!(card && cr.top >= br.top - 1 && cr.bottom <= br.bottom + 1),
        chip: (document.querySelector('.cmp-pane[data-insp="1"] .cmp-ichip.on') || {}).dataset?.idist || null,
        rest: det ? { open: det.open, n: det.querySelectorAll('.cmp-acard').length, label: det.querySelector('summary').textContent } : null,
        total: body ? body.querySelectorAll('.cmp-acard').length : 0,
        text: body ? body.textContent : '',
        legend: body ? body.querySelectorAll('.cmp-legend').length : 0,
      };
    });
    const r1 = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'cooc'] }).replace('"distPicked":true', '"distPicked":false') } });
    await r1.page.evaluate((v) => window.__compare.selectToken(v), b.verseId); await settle(r1.page);
    await r1.page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dist"]'); await settle(r1.page);
    let d = await distTop(r1.page);
    check('#663-1 語を選んで分布を開くと、選んだ語のグラフが先頭でスクロールなしに見え、ほかの語は閉じた折りたたみに回る', d.first === b.verseId && d.inView && d.rest && !d.rest.open && d.rest.n === d.total - 1 && /この節のほかの語/.test(d.rest.label), JSON.stringify({ first: d.first, want: b.verseId, inView: d.inView, rest: d.rest }));
    check('#663-2 初期タブはチップの左端（著者）。チップを選んでいない保存値（共起）は持ち越さない', d.chip === 'author', d.chip);
    await r1.page.screenshot({ path: (process.env.CMP_SHOT || '/tmp/cmp-663.png').replace('.png', '-663-dist.png') });
    check('#663-3 利用者向けの数に小数表示（23,502.997 など）が無く、凡例「太字＝この書の著者」は分布全体で1回だけ', !/\d\.\d/.test(d.text) && d.legend === 1 && /太字＝この書の著者（パウロ）/.test(d.text), d.text.slice(0, 120));
    await r1.page.evaluate((v) => window.__compare.selectToken(v), a.verseId); await settle(r1.page);
    d = await distTop(r1.page);
    check('#663-4 別の語を選ぶと、先頭の分布もその語に変わる（開き直しで探し直さない）', d.first === a.verseId && d.inView, JSON.stringify({ first: d.first, want: a.verseId }));
    await r1.page.click('.cmp-pane[data-insp="1"] .cmp-ichip[data-idist="cooc"]'); await settle(r1.page);
    await r1.page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dict"]'); await settle(r1.page);
    await r1.page.click('.cmp-pane[data-insp="1"] .cmp-itab[data-itab="dist"]'); await settle(r1.page);
    d = await distTop(r1.page);
    check('#663-5 チップを切り替えたあと、タブを往復してもその選択（共起）を初期化しない。共起でも選んだ語が先頭', d.chip === 'cooc' && d.first === a.verseId, JSON.stringify({ chip: d.chip, first: d.first }));
    const re = await r1.page.evaluate(() => JSON.parse(localStorage.getItem('compare_config_v1')).insp);
    check('#663-6 チップを選んだ印が保存され、エラーなし', re.dist === 'cooc' && re.distPicked === true && !r1.page.errors.length, JSON.stringify(re) + r1.page.errors.join('|'));
    await r1.ctx.close();
    const r2 = await open(PC, '/prep/rom/1-1-7', { storage: { compare_config_v1: cfgOf({ layout: '2h', panes: ['text', 'cooc'] }) } });
    d = await distTop(r2.page);
    check('#663-7 チップを自分で選んだ保存値（共起）は復元される', d.chip === 'cooc', d.chip);
    await r2.ctx.close();
  }

  /* ───── #621：ウィンドウリサイズで app-shell.js がエラーにならない ───── */
  {
    const { ctx, page } = await open(PC, '/prep/rom/1-1-7');
    const before = page.errors.length;
    for (const [w, h] of [[1000, 800], [700, 800], [390, 800], [1400, 900]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150); }
    const resizeErrs = page.errors.slice(before);
    const shell = await page.evaluate(() => ({ nav: !!document.getElementById('nav-sidebar'), fn: typeof window.closeSidebar }));
    check('#621 ワークスペースでウィンドウをリサイズしてもエラーが出ない（#nav-sidebar は無いページ）', !shell.nav && shell.fn === 'function' && resizeErrs.length === 0, JSON.stringify({ shell, resizeErrs }));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} PASS`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
