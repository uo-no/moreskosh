#!/usr/bin/env node
/**
 * verify-prep-red-deu.cjs — 赤版・申命記の基盤表示（キュー #693、段階2。#980 で本人のアカウント限定から FishGate の利用者全員に）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 * Supabase は Playwright で横取りする（実プロジェクトには接続しない）：
 *   - 判定（#980 から）：まず POST /rest/v1/rpc/has_red_edition_access（DB の RLS と同じ関数）。本人・FishGate の利用者（member）＝true、
 *     ほかのアカウント（other。#980 の SQL の実行前・戻した後の、印の無いアカウント）＝false。
 *     関数が答えなかったときだけ GET /rest/v1/red_edition_access（RLS で自分の行だけ）：本人＝自分の行1件、ほか＝0件。
 *   - データ GET /storage/v1/object/red-edition/DEU/<章>.json：本人には hebrew/dist/DEU/<章>.json を返し、ほかは 400（本番の RLS で拒まれた形）。
 *     本番で拒まれること自体は DB 検証（supabase/tests/red_edition_test.sql）が確かめる。ここでは「画面が取りに行かない・入口が出ない」を確かめる。
 *
 *   A. 入口と取得：本人だけにタブ［ヘブライ語を読む｜1節ずつ比較して読む］（#705）が出て、データを取りに行く。ほかのアカウント・判定できない（未実行＝404）・未ログインでは、
 *      タブもデータの取得も無い（従来の「自分の訳文」だけの面）。公開 URL（/hebrew/…・/assets/…）に申命記のデータは無い。
 *   B. 章を読む：本文の範囲だけが右から左（画面は左から右のまま）。語チップは wordId ごとに1つ、本文の語数と一致。吸収された冠詞はチップにならない。
 *   C. 確認箇所：1章・3:1・5章・6章（6:4 の語の切れ目）・日本語訳 12:32〜13章（節番号のずれ）・32章。
 *   D. 語の詳細：本文の形・lemma・Strong 番号（H…）・形態・語幹（動詞）・形態素の内訳・語義の下書き（#975）。英語グロスは出ない。
 *   E. 読めなかったとき：ヘブライ語のタブに失敗の文、自分の訳文のタブは使える。
 *   F. スマホ幅：同じタブと本文、詳細が画面内に出る。下部ナビは増えない。
 *   G. #696 の再発防止：本番で起きた「表はあるのに関数が API から見えない（PGRST202）」状態でも、本人には本文が出る。
 *      関数が答えないときは印の表で判定する（#980 で順を入れ替えた）。どちらでも判定できないときは何も出さない（印の有無が分からないため）。
 *   H. #701「1節ずつ比較して読む」：タブ［○○を読む｜1節ずつ比較して読む］（#705 で自分の訳文は「読む」のプルダウンへ）。ヘブライ語と取り込んだ訳（端末内 compare_texts_v2 に置く）が
 *      節ごとに同じブロックに並ぶ。日本語訳 12:32〜13章（ヘブライ語の番号がずれる節）でも、同じ節が同じブロックに並ぶ。語を押すと詳細。
 *      比べるもの（チェック）でヘブライ語・訳を出し入れでき、最低1つは残る。既定はヘブライ語を出す。取得に失敗してもほかの行は出る。PC 幅とスマホ幅。
 *
 * 実行：node tests/browser/verify-prep-red-deu.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { pickBody, bodyNow, bodyChoices } = require('./lib/body-tab.cjs');
const { openTab, openCollected } = require('./lib/prep-mobile-nav.cjs');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'hebrew', 'dist', 'DEU');
const SRC = path.join(ROOT, 'hebrew', 'data', 'DEU');
const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };
const RPC = /\/rest\/v1\/rpc\/has_red_edition_access$/;
const TBL = /\/rest\/v1\/red_edition_access(\?|$)/;
const OBJ = /\/storage\/v1\/object\/red-edition\/(.+)$/;
const dist = (ch) => JSON.parse(fs.readFileSync(path.join(DIST, `${ch}.json`), 'utf8'));
/* 素材側（#684 の変換データ）の英語グロス。画面に出ていないことの照合にだけ使う */
const srcTokens = new Map();
for (let c = 1; c <= 34; c++) for (const t of JSON.parse(fs.readFileSync(path.join(SRC, `${c}.json`), 'utf8'))) srcTokens.set(t.tokenId, t);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();

  /* who：'owner'（本人。印あり）｜'member'（#980：印の無い FishGate の利用者。SQL の実行後）｜'noplan'（ログイン済みで利用資格なし）｜'other'（印の無い FishGate の利用者。SQL の実行前・戻した後）｜'undeployed'（表も判定の関数も無い）｜'signedout'。storage：'ok'｜'fail'
     judge（#696。本人・ほかのアカウントでの判定の経路の状態）：'ok'（表を読める。既定）｜'rpcHidden'（表は読めるが関数が API から見えない＝本番 2026-12-16 の状態）
       ｜'tableFail'（表を読めず、関数は答える）｜'bothFail'（表も関数も答えない） */
  async function open(url, who, opts) {
    const o = opts || {};
    const ctx = await browser.newContext({ viewport: o.viewport || PC });
    const log = { rpc: 0, tbl: 0, obj: [] };
    const judge = o.judge || 'ok';
    const canRead = who === 'owner' || who === 'member';
    /* #701：取り込んだ訳・比べるものの選択を端末内に置いておく（最初の読み込みのときだけ。開き直しでは消さない） */
    if (o.store) await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) == null) localStorage.setItem(k, JSON.stringify(v)); }, o.store);
    if (o.route) await o.route(ctx);   /* #730：内蔵の訳（口語訳）のデータを差し替える試験用 */
    if (who !== 'signedout') await signInContext(ctx);
    else await ctx.route(SB + '/**', (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await ctx.route(SB + '/**', (route) => {
      const req = route.request();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return route.fallback();
      if (who === 'noplan' && /\/rest\/v1\/subscriptions\?/.test(req.url())) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '[]' });
      if (TBL.test(req.url()) && req.method() === 'GET') {
        log.tbl++;
        if (who === 'undeployed' || judge === 'tableFail' || judge === 'bothFail') return route.fulfill({ status: 404, contentType: 'application/json', headers: cors, body: JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.red_edition_access' in the schema cache" }) });
        const auth = req.headers().authorization || '';
        const mine = who === 'owner' && /^Bearer test-access-token$/.test(auth);
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: mine ? JSON.stringify([{ user_id: 'owner' }]) : '[]' });
      }
      if (RPC.test(req.url())) {
        log.rpc++;
        if (who === 'undeployed' || judge === 'rpcHidden' || judge === 'bothFail') return route.fulfill({ status: 404, contentType: 'application/json', headers: cors, body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.has_red_edition_access without parameters in the schema cache' }) });
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: canRead ? 'true' : 'false' });
      }
      const m = OBJ.exec(req.url().split('?')[0]);
      if (m && req.method() === 'GET') {
        log.obj.push(m[1]);
        const auth = req.headers().authorization || '';
        if (!canRead || o.storage === 'fail' || !/^Bearer test-access-token$/.test(auth)) return route.fulfill({ status: o.storage === 'fail' ? 500 : 400, contentType: 'application/json', headers: cors, body: JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }) });
        const f = path.join(DIST, path.basename(m[1]));
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: fs.readFileSync(f, 'utf8') });
      }
      return route.fallback();
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    if (who === 'signedout') await page.waitForSelector('[data-gate-login]', { timeout: 20000 });
    else if (who === 'noplan') await page.waitForSelector('#cmp-gate-h', { timeout: 20000 });
    else await settle(page);
    return { ctx, page, log };
  }
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(300));
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  /* #901：中央の本文のプルダウンで選んでいるもの（旧約の面のタブは無い。1節ずつは右の「比較」） */
  const tabs = (page) => page.$$eval('.cmp-pane[data-idx="0"] .cmp-bt.on [data-act="bt"]', (bs) => bs.map((b) => b.dataset.k));
  /* 画面の本文：節ごとの { v, he, chips: [{ id, text }] } */
  const shown = (page) => page.$$eval('.cmp-pane[data-idx="0"] .red-v', (ps) => ps.map((p) => ({
    v: Number(p.dataset.v), he: (p.querySelector('.red-vh') || {}).textContent || '',
    chips: [...p.querySelectorAll('.red-w')].map((b) => ({ id: b.dataset.redW, text: b.textContent })),
  })));
  /* データから期待する本文（文字のある語だけ） */
  function expected(ch, from, to) {
    return dist(ch).verses.filter((v) => v.v >= from && v.v <= to).map((v) => ({
      v: v.v, hc: v.hc, hv: v.hv,
      chips: v.words.map((w) => ({ id: w.id, text: w.m.filter((m) => !m.e).map((m) => m.t).join('') })).filter((w) => w.text),
    }));
  }
  function sameText(page, got, want) {
    return got.length === want.length && got.every((g, i) => g.v === want[i].v && JSON.stringify(g.chips) === JSON.stringify(want[i].chips));
  }
  async function detailOf(page, wid) {
    await page.click(`.red-w[data-red-w="${wid}"]`);
    await page.waitForSelector('.red-detail');
    return page.$eval('.red-detail', (d) => ({
      text: d.innerText,
      word: d.querySelector('.red-d-w').textContent,
      dl: Object.fromEntries([...d.querySelectorAll('.red-d-dl dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent])),
      rows: [...d.querySelectorAll('.red-d-ms tbody tr')].map((tr) => ({ id: tr.dataset.redM, role: tr.dataset.role, cells: [...tr.cells].map((c) => c.textContent) })),
      inView: (() => { const r = d.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight && r.height > 40; })(),
    }));
  }
  /* #975：語義の欄に、割り当て済み（下書き）・未決定・対象外のどれかが出ている（「未割り当て」は語義の無い古いデータだけ） */
  const senseShown = (d) => /照合済み|下書き|^未決定|^対象外（/.test(d.dl['語義'] || '');
  /* 英語グロス（素材の english・gloss）が詳細に出ていないか。3文字以上の英単語として現れたら出ているとみなす */
  function englishLeak(detailText, wordMorphIds) {
    const hits = [];
    for (const id of wordMorphIds) {
      const t = srcTokens.get(id);
      for (const g of [t && t.english, t && t.gloss]) {
        for (const w of String(g || '').split(/[^A-Za-z]+/).filter((x) => x.length >= 3)) {
          if (new RegExp(`\\b${w}\\b`, 'i').test(detailText.replace(/\bStrong\b|\blemma\b/g, ''))) hits.push(w);
        }
      }
    }
    return hits;
  }

  /* ───── A. 入口と取得 ───── */
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'owner');
    const t = await tabs(page);
    check('A1 本人：中央の本文はヘブライ語、右に「比較」の面が同時に出る（#901）', t.join() === 'heb' && !!(await page.$('.cmp-pane[data-unit="otcmp"]')), JSON.stringify(t));
    check('A1 本人：判定（DB の関数）を1回聞き、日本語訳の章のデータ（DEU/6.json）だけを取りに行く', log.rpc === 1 && log.tbl === 0 && JSON.stringify(log.obj) === '["DEU/6.json"]', JSON.stringify(log));
    check('A1 本人：ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await shot(page, 'pc-deu-6');
    await ctx.close();
  }
  {
    /* #980：本人でない（印の無い）FishGate の利用者にも、本人と同じ面が出る */
    const { ctx, page, log } = await open('/prep/deu/6', 'member');
    const got = await shown(page);
    check('A1b 印の無い FishGate の利用者：本人と同じくヘブライ語の本文と「比較」の面が出る', (await tabs(page)).join() === 'heb' && sameText(page, got, expected(6, 1, Infinity)) && !!(await page.$('.cmp-pane[data-unit="otcmp"]')), `節 ${got.length}`);
    check('A1b 印の無い FishGate の利用者：判定は関数だけ（印の表は読まない）、データはその章だけ', log.rpc === 1 && log.tbl === 0 && JSON.stringify(log.obj) === '["DEU/6.json"]', JSON.stringify(log));
    const d = await detailOf(page, got[3].chips[0].id);
    check('A1b 印の無い FishGate の利用者：語義は「照合済み」（#982）と添えて出て、当てはめは下書きだという注意書きもある', /^聞く 照合済み/.test(d.dl['語義']) && /「照合済み」は、語義の分け方を辞書（BDB）と照らし合わせたものです。この箇所への当てはめと、そのほかの語義は下書きで、誤りを含みます。/.test(d.text), d.dl['語義']);
    check('A1b ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await shot(page, 'pc-deu-6-member');
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'noplan');
    const gate = await page.$eval('main', (m) => m.textContent);
    check('A2b ログイン済みで利用資格なし：ご利用プランの案内だけで、判定もデータの取得も無い', /ご利用プランが必要です/.test(gate) && log.rpc === 0 && log.tbl === 0 && log.obj.length === 0 && !(await page.$('.red-w')), JSON.stringify(log));
    await ctx.close();
  }
  for (const who of ['other', 'undeployed']) {
    const { ctx, page, log } = await open('/prep/deu/6', who);
    const t = await tabs(page);
    const head = await page.$eval('.cmp-pane .cmp-pane-h', (h) => h.textContent);
    const heb = await page.$$('.red-text, .red-w');
    /* #730：口語訳を材料に足したので、ヘブライ語の無いアカウントにもタブ［自分の訳文を読む｜1節ずつ比較して読む］が出る。ヘブライ語の本文・語チップは従来どおり出ない（既定の読む面は従来どおり自分の訳文） */
    check(`A2 ${who === 'other' ? 'ほかのアカウント' : '表も判定の関数も無い（未実行）'}：ヘブライ語の本文は出ず、中央は口語訳（既定は口語訳。#730 追加指示）`, t.join() === 'tr:JA1955' && heb.length === 0 && /口語訳/.test(head), head);
    check(`A2 ${who === 'other' ? 'ほかのアカウント' : '判定の関数が無い'}：データを取りに行かない`, log.obj.length === 0, JSON.stringify(log));
    if (who === 'other') await shot(page, 'pc-deu-6-other-account');
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'signedout');
    const gate = await page.$eval('main', (m) => m.textContent);
    check('A3 未ログイン：ログインの案内だけで、判定もデータの取得も無い', /ログインが必要です/.test(gate) && log.rpc === 0 && log.tbl === 0 && log.obj.length === 0 && !(await page.$('.red-w')), JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/luk/1-1-4', 'owner');
    const t = await tabs(page);
    check('A4 本人でも、新約の箇所は従来どおり（ヘブライ語は出ず、本文タブは原語だけ。#966）', t.join() === 'greek' && !(await page.$('.red-text')));
    await ctx.close();
    /* 申命記以外の旧約は #975 で本人に開いた。verify-prep-red-ot.cjs が確かめる */
  }
  {
    /* 公開 URL に申命記のデータが無い（hebrew/ は public/ の外。配信用ファイルのコピーも無い） */
    const statuses = [];
    for (const u of ['/hebrew/data/DEU/6.json', '/hebrew/dist/DEU/6.json', '/assets/data/hebrew/DEU/6.json', '/red-edition/DEU/6.json']) {
      const r = await fetch(base + u);
      const body = await r.text();
      statuses.push(`${u} ${r.status} ${(r.headers.get('content-type') || '').split(';')[0]}`);
      if (r.status === 200 && /o05006004/.test(body)) statuses.push('LEAK');
    }
    const leak = [];
    const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (/\.(json|js)$/.test(n.name) && fs.statSync(p).size > 1000) { const s = fs.readFileSync(p, 'utf8'); if (/"o050\d{8}\d?"/.test(s) || /o05006004001/.test(s)) leak.push(path.relative(ROOT, p)); } } };
    walk(path.join(ROOT, 'public'));
    check('A5 公開の配信（public/）に申命記のデータが無い：URL は本文の JSON を返さず、public/ のどのファイルにもトークン識別子が無い', !statuses.includes('LEAK') && leak.length === 0, statuses.join(', ') + (leak.length ? ' / ' + leak.join(' ') : ''));
  }

  /* ───── B・C・D. 確認箇所 ───── */
  const places = [
    { url: '/prep/deu/1', ch: 1, from: 1, to: 46, name: '1章（導入の説教・固有名詞）' },
    { url: '/prep/deu/3-1-1', ch: 3, from: 1, to: 1, name: '3:1' },
    { url: '/prep/deu/5', ch: 5, from: 1, to: 33, name: '5章（十戒）' },
    { url: '/prep/deu/6', ch: 6, from: 1, to: 25, name: '6章（シェマー）' },
    { url: '/prep/deu/12-32-32', ch: 12, from: 32, to: 32, name: '日本語訳 12:32（ヘブライ語 13:1）' },
    { url: '/prep/deu/13', ch: 13, from: 1, to: 18, name: '日本語訳 13章（ヘブライ語 13:2–19）' },
    { url: '/prep/deu/32', ch: 32, from: 1, to: 52, name: '32章（モーセの歌）' },
  ];
  for (const P of places) {
    const { ctx, page } = await open(P.url, 'owner');
    const got = await shown(page);
    const want = expected(P.ch, P.from, P.to);
    const dirs = await page.evaluate(() => ({ text: document.querySelector('.red-text').getAttribute('dir'), textCss: getComputedStyle(document.querySelector('.red-text')).direction, html: getComputedStyle(document.documentElement).direction, head: getComputedStyle(document.querySelector('.cmp-pane-h')).direction, lang: document.querySelector('.red-text').getAttribute('lang') }));
    check(`B ${P.name}：本文の範囲だけが右から左（画面・面の見出しは左から右）`, dirs.text === 'rtl' && dirs.textCss === 'rtl' && dirs.html === 'ltr' && dirs.head === 'ltr' && dirs.lang === 'hbo', JSON.stringify(dirs));
    const nWords = want.reduce((a, v) => a + v.chips.length, 0);
    const ids = got.flatMap((v) => v.chips.map((c) => c.id));
    check(`B ${P.name}：節（日本語訳の番号）と語チップがデータと一致（語単位・wordId ごとに1つ）`, sameText(page, got, want) && new Set(ids).size === ids.length, `節 ${got.length}/${want.length}、語 ${ids.length}/${nWords}`);
    const shiftedOk = got.every((g, i) => (want[i].hc ? g.he === `［ヘブライ語 ${want[i].hc}:${want[i].hv}］` : g.he === ''));
    check(`B ${P.name}：ヘブライ語の番号が違う節にだけ［ヘブライ語 章:節］が付く`, shiftedOk, got.filter((g) => g.he).map((g) => `${g.v}${g.he}`).slice(0, 4).join(' ') || '（ずれる節なし）');

    if (P.ch === 6) {
      const v4 = got.find((v) => v.v === 4);
      const raw = dist(6).verses.find((v) => v.v === 4);
      const noSpace = raw.words.filter((w) => !w.m[w.m.length - 1].a).map((w) => w.id);
      const firstTwo = v4.chips.slice(0, 2).map((c) => c.text).join(' | ');
      /* 文字の比較は素材の文字列（結合記号の並びも素材のまま）で行う */
      const t01 = raw.words.slice(0, 2).map((w) => w.m.map((m) => m.t).join(''));
      check('C 6:4：素材で空白の無い語の切れ目（שמע｜ישראל）でも、語が別のチップに分かれる', v4.chips.length === 6 && noSpace.includes(v4.chips[0].id) && v4.chips[0].id !== v4.chips[1].id && v4.chips[0].text === t01[0] && v4.chips[1].text === t01[1], `${firstTwo}（素材で語の後ろに空白が無い語：${noSpace.length}）`);
      const d = await detailOf(page, v4.chips[3].id);   /* אֱלֹהֵ֖ינוּ：本体＋代名詞接尾辞 */
      check('C/D 6:4 אֱלֹהֵ֖ינוּ：1つのチップ。詳細で形態素（本体＋接尾辞）に開く', d.word === 'אֱלֹהֵ֖ינוּ' && d.rows.length === 2 && d.rows[0].role === 'main' && d.rows[1].role === 'suffix' && d.rows[1].cells[0] === '接尾辞', JSON.stringify(d.rows.map((r) => [r.role, r.cells[1], r.cells[3]])));
      check('D 6:4 אֱלֹהֵ֖ינוּ：lemma・Strong 番号（H 付き）・形態・語義の下書き（#975）が出る', d.dl.lemma === 'אֱלֹהִים' && d.dl['Strong 番号'] === 'H0430' && /^Ncmpc/.test(d.dl['形態']) && /名詞/.test(d.dl['形態']) && /^神 照合済み/.test(d.dl['語義']), JSON.stringify(d.dl));
      const leak = englishLeak(d.text, dist(6).verses.find((v) => v.v === 4).words[3].m.map((m) => m.id));
      check('D 6:4 אֱלֹהֵ֖ינוּ：英語グロス（素材の english・gloss）が出ていない', leak.length === 0, leak.join(' ') || 'なし');
      const d0 = await detailOf(page, v4.chips[0].id);   /* שְׁמַ֖ע：動詞 */
      check('D 6:4 שְׁמַ֖ע：動詞は語幹（カル）が出る。英語グロスは出ない', d0.dl['語幹'] === 'カル' && /動詞/.test(d0.dl['形態']) && d0.dl['Strong 番号'] === 'H8085' && englishLeak(d0.text, [v4.chips[0].id + '1']).length === 0, JSON.stringify(d0.dl));
      await shot(page, 'pc-deu-6-4-detail');
      /* 詳細を閉じる */
      await page.click('[data-red="close"]');
      await page.waitForTimeout(100);
      check('D 詳細の「×」で閉じ、選択の印も消える', !(await page.$('.red-detail')) && !(await page.$('.red-w.on')));
      /* 吸収された冠詞：チップにならず、詳細の形態素には出る */
      const all = dist(6).verses.flatMap((v) => v.words);
      const wEl = all.find((w) => w.m.some((m) => m.e));
      const dEl = await detailOf(page, wEl.id);
      const elRow = dEl.rows.find((r) => r.role === 'elided');
      const chipText = await page.$eval(`.red-w[data-red-w="${wEl.id}"]`, (b) => b.textContent);
      check('B/D 吸収された冠詞：独立したチップにならず、詳細の形態素の内訳に「文字なし」で出る', chipText === wEl.m.filter((m) => !m.e).map((m) => m.t).join('') && elRow && /前置詞に吸収された冠詞/.test(elRow.cells[1]) && elRow.cells[0] === '接頭辞' && /^Td/.test(elRow.cells[4]), `${chipText} / ${elRow ? elRow.cells.join(',') : 'なし'}`);
      /* タブの切り替え：自分の訳文 → ヘブライ語（選んだ語は保つ） */
      await pickBody(page, 'mine');
      await settle(page);
      const mineHead = await tabs(page);
      const mineBody = await page.$eval('.cmp-pane .cmp-body', (b) => b.textContent);
      check('A6 プルダウンで「自分の訳文」を選ぶと従来の自分の訳文の面に切り替わり、中央にヘブライ語の本文は出ない', mineHead.join() === 'mine' && !(await page.$('.cmp-pane[data-idx="0"] .red-text')) && mineBody.length > 0, mineBody.slice(0, 60));
      await pickBody(page, 'heb');
      await settle(page);
      check('A6 プルダウンを「ヘブライ語」に戻すと本文が出て、開いていた語の詳細も戻る', !!(await page.$('.cmp-pane[data-idx="0"] .red-text')) && !!(await page.$('.red-detail')));
    }
    if (P.ch === 12) {
      const d = await detailOf(page, got[0].chips[0].id);
      check('C 日本語訳 12:32：ヘブライ語 13:1 の本文（אֵת…）が 12:32 として出て、詳細にも両方の番号', got.length === 1 && got[0].v === 32 && got[0].he === '［ヘブライ語 13:1］' && got[0].chips[0].text === 'אֵ֣ת' && /12:32/.test(d.text) && /ヘブライ語 13:1/.test(d.text), `${got[0].v} ${got[0].he} ${got[0].chips.slice(0, 3).map((c) => c.text).join(' ')}`);
      await shot(page, 'pc-deu-12-32');
    }
    if (P.ch === 13) {
      check('C 日本語訳 13章：13:1＝ヘブライ語 13:2、13:18＝ヘブライ語 13:19（全18節がずれて表示される）', got.length === 18 && got[0].he === '［ヘブライ語 13:2］' && got[17].he === '［ヘブライ語 13:19］' && got.every((g) => g.he), `${got[0].v}${got[0].he} … ${got[17].v}${got[17].he}`);
    }
    if (P.ch === 3) {
      const d = await detailOf(page, got[0].chips[0].id);
      check('C 3:1：1節だけの範囲で開き、先頭の語の詳細が出る', got.length === 1 && got[0].v === 1 && senseShown(d) && d.rows.length >= 1, `${got[0].chips.length}語`);
    }
    if (P.ch === 1) {
      /* 固有名詞（複合名を含む）：Strong 番号が無い語は「（番号なし）」 */
      const all = dist(1).verses.flatMap((v) => v.words);
      const noS = all.find((w) => w.m.some((m) => !m.e && !m.s && /^Np/.test(m.mo || '')));
      if (noS) {
        const d = await detailOf(page, noS.id);
        check('D 1章 複合固有名詞の一部（Strong 番号が無い語）：「（番号なし）」と出て、埋めない', d.dl['Strong 番号'] === '（番号なし）' && /固有名詞/.test(d.dl['形態']), `${d.word} ${d.dl.lemma}`);
      } else check('D 1章 複合固有名詞の一部（Strong 番号が無い語）', false, '該当なし');
      await shot(page, 'pc-deu-1');
    }
    if (P.ch === 5) await shot(page, 'pc-deu-5');
    if (P.ch === 32) {
      const d = await detailOf(page, got[0].chips[0].id);
      check('C 32章：詩文の章も同じ形で開き、詳細が出る', got.length === 52 && senseShown(d), `${got.length}節`);
      await shot(page, 'pc-deu-32');
    }
    check(`B ${P.name}：ページのエラーが無い`, page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* 全章：画面に出すデータの形（英語グロスの欄が無い・語の数がデータと一致）を、配信ファイル全体で確かめる */
  {
    let eng = 0; let words = 0; let srcWords = new Set();
    for (let c = 1; c <= 34; c++) {
      const s = fs.readFileSync(path.join(DIST, `${c}.json`), 'utf8');
      if (/"(english|gloss|sdbh|sensenumber|greek)"/.test(s)) eng++;
      for (const v of JSON.parse(s).verses) words += v.words.length;
    }
    for (const t of srcTokens.values()) srcWords.add(t.wordId);
    check('D 配信ファイル（34章）に英語グロス・意味領域・LXX 対応の欄が無く、語の数は変換データと一致', eng === 0 && words === srcWords.size, `語 ${words}/${srcWords.size}`);
  }

  /* ───── E. 読めなかったとき ───── */
  {
    const { ctx, page } = await open('/prep/deu/6', 'owner', { storage: 'fail' });
    const body = await page.$eval('.cmp-pane .cmp-body', (b) => b.textContent);
    check('E 取得に失敗：ヘブライ語のタブに失敗の文が出る（成功したことにしない）', /ヘブライ語本文を読み込めませんでした/.test(body) && !(await page.$('.red-w')), body.slice(0, 50));
    check('E 取得に失敗：どの段で止まったか（データを取得できなかった）が文に添えられる', /（データを取得できませんでした）/.test(body), body.slice(0, 60));
    await pickBody(page, 'mine');
    await settle(page);
    const mb = await page.$eval('.cmp-pane .cmp-body', (b) => b.textContent);
    check('E 取得に失敗しても、自分の訳文のタブは使える（#708：表示の面に「手元の訳を持ち込む」）', /申命記 6:1–25の訳はまだありません。/.test(mb) && !!(await page.$('.cmp-pane [data-mine="pop"]')), mb.slice(0, 40));
    await ctx.close();
  }

  /* ───── F. スマホ幅 ───── */
  {
    const { ctx, page } = await open('/prep/deu/6-1-9', 'owner', { viewport: PHONE });
    const nav = await page.$$eval('#cmp-mnav [data-pnav]', (xs) => xs.map((x) => x.textContent.trim()).filter(Boolean));
    const got = await shown(page);
    check('F スマホ幅：ヘブライ語の本文（6:1–9）が土台に出る（#775：1節ずつは帯の「比較」）', got.length === 9 && sameText(page, got, expected(6, 1, 9)), `${got.length}節`);
    check('F スマホ幅：下部ナビは3項目（#775：ホーム／読む／書き出す）', nav.length === 3, nav.join(' / '));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('F スマホ幅：横にはみ出さない', over <= 0, `${over}px`);
    await shot(page, 'phone-deu-6');
    const d = await detailOf(page, got[3].chips[3].id);
    check('F スマホ幅：語を押すと詳細が画面内に出る（形態素の内訳・語義の下書き）', d.inView && d.rows.length === 2 && /^神 照合済み/.test(d.dl['語義']), JSON.stringify({ inView: d.inView }));
    await shot(page, 'phone-deu-6-4-detail');
    /* #718：ヘブライ語レーン表示でも、押せない「語」「記録」を押すと理由が1行で出る（何度押しても1行・面は変わらない） */
    await page.click('.cmp-heb-row .red-d-x, [data-red="close"]').catch(() => {});
    const hebPanes = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join());
    const offs = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#cmp-mnav .pnav-i.is-off')].map((b) => [b.dataset.pnav, { title: b.title, cursor: getComputedStyle(b).cursor }])));
    const seen = [];
    /* #720：旧約でも記録は押せる（理由の知らせは外した）。記録の面→読む→記録の面と往復する */
    for (const id of ['collected', 'text']) {
      if (id === 'collected') await openCollected(page); else await page.click(`#cmp-mnav [data-pnav="${id}"]`, { force: true }); await page.waitForTimeout(250);
      seen.push(await page.evaluate(() => ({ n: document.querySelectorAll('#cmp-toast').length, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join() })));
    }
    const tt = await page.evaluate(() => ({ n: document.querySelectorAll('#cmp-toast').length, cur: (document.querySelector('#cmp-mnav [aria-current="page"]') || {}).dataset?.pnav, panes: [...document.querySelectorAll('.cmp-pane')].map((p) => p.dataset.unit).join() }));
    check('F #720 ヘブライ語レーンでも記録は押せる（記録の1面→読むでヘブライ語の面へ戻る・理由の知らせは出ない。#718 の無効化は外した）', hebPanes !== 'mine' && Object.keys(offs).length === 0 && seen[0].panes === 'collected' && seen.every((x) => x.n === 0) && tt.cur === 'text' && tt.panes === hebPanes.split(',')[0]   /* #954：書き出しは新しいタブなので、開いていた辞書のパネルは元のタブに残る */, JSON.stringify({ hebPanes, offs, seen, tt }));
    check('F ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── G. #696 の再発防止：判定の経路 ───── */
  {
    /* 本番 2026-12-16 の状態：表 red_edition_access に本人の行はあるが、関数 has_red_edition_access が API から見えない（PGRST202） */
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { judge: 'rpcHidden' });
    const t = await tabs(page);
    const got = await shown(page);
    check('G1 関数が API から見えない（本番の状態）でも、本人には申命記 6 章の本文（語チップ）が出る', t.join() === 'heb' && sameText(page, got, expected(6, 1, Infinity)) && JSON.stringify(log.obj) === '["DEU/6.json"]', `節 ${got.length}、${JSON.stringify(log)}`);
    const d = await detailOf(page, got[3].chips[0].id);
    check('G1 語を押すと語形情報と語義の下書きが出る', d.dl['Strong 番号'] === 'H8085' && /^聞く 照合済み/.test(d.dl['語義']) && d.rows.length >= 1, JSON.stringify(d.dl));
    check('G1 ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await shot(page, 'pc-deu-6-rpc-hidden');
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'other', { judge: 'rpcHidden' });
    check('G2 同じ状態で、ほかのアカウント（表に自分の行が無い）にはヘブライ語の本文が出ず、データも取りに行かない', !(await page.$('.red-text, .red-w')) && log.obj.length === 0, JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { judge: 'tableFail' });
    check('G3 表を読めなくても、関数で判定できるので本文が出る（表は読みに行かない）', (await tabs(page)).join() === 'heb' && !!(await page.$('.red-w')) && log.tbl === 0 && log.rpc === 1, JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'other', { judge: 'tableFail' });
    check('G3 表を読めず関数が false のアカウントにはヘブライ語が出ない', !(await page.$('.red-text, .red-w')) && log.obj.length === 0, JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { judge: 'bothFail' });
    check('G4 表も関数も答えないとき（印の有無が分からない）は、ヘブライ語の入口もデータの取得も無く、従来の自分の訳文の面のまま', !(await page.$('.red-text, .red-w')) && log.obj.length === 0 && (await bodyChoices(page)).some((o) => o[0] === 'mine'), JSON.stringify(log));
    await ctx.close();
  }
  /* ───── H. #701 1節ずつ比較して読む ───── */
  /* 取り込んだ訳（端末内）。申命記 6章：2訳。日本語訳 12:30–32・13:1–3：1訳（節番号は日本語訳の番号） */
  const KO = '新改訳2017';
  const MY = '自分の訳文';
  const vtext = (lab, ch, v) => `${lab}の${ch}:${v}`;
  const mk = (lab, ch, vs) => ({ label: lab, verses: Object.fromEntries(vs.map((v) => [String(v), vtext(lab, ch, v)])) });
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const STORE = {
    compare_texts_v2: {
      'DEU.6': { entries: [mk(KO, 6, range(1, 25)), mk(MY, 6, range(1, 9))], set: [KO, MY] },
      'DEU.12': { entries: [mk(KO, 12, [30, 31, 32])], set: [KO] },
      'DEU.13': { entries: [mk(KO, 13, [1, 2, 3])], set: [KO] },
    },
  };
  /* 比較の面：節ブロックごとの { v, heb: { he, chips } | null, hebMiss, rows: [{ label, text }] } */
  const cmpShown = (page) => page.$$eval('.cmp-pane[data-unit="otcmp"] .cmp-verse[data-v]', (ss) => ss.map((s) => {
    const hr = s.querySelector('.cmp-heb-row');
    return {
      v: Number(s.dataset.v),
      heb: hr && hr.querySelector('.red-v') ? { he: (hr.querySelector('.red-vh') || {}).textContent || '', chips: [...hr.querySelectorAll('.red-w')].map((b) => ({ id: b.dataset.redW, text: b.textContent })), dir: hr.querySelector('.red-text').getAttribute('dir') } : null,
      hebMiss: hr && !hr.querySelector('.red-v') ? hr.textContent : '',
      rows: [...s.querySelectorAll('.cmp-mine-t')].map((r) => ({ label: r.dataset.label, text: (r.lastChild || {}).textContent || '' })),
      tags: [...s.querySelectorAll('.cmp-tr-tag')].map((t) => t.textContent),
    };
  }));
  const toCmp = async (page) => { if (await page.$('#cmp-pn')) await openTab(page, 'cmp'); else await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page); };   /* スマホ幅はパネルの「比較」（#775） */
  /* 節ブロックのヘブライ語がデータのその節（日本語訳の番号）と一致し、［ヘブライ語 章:節］がずれる節にだけ付く */
  const hebMatches = (got, ch) => got.every((g) => {
    const w = expected(ch, g.v, g.v)[0];
    return w && g.heb && JSON.stringify(g.heb.chips) === JSON.stringify(w.chips) && g.heb.he === (w.hc ? `［ヘブライ語 ${w.hc}:${w.hv}］` : '') && g.heb.dir === 'rtl';
  });
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { store: STORE });
    await toCmp(page);
    const t = await tabs(page);
    const got = await cmpShown(page);
    check('H1 右の「比較」に1節ずつの面が出る（中央はヘブライ語のまま。データの取り直しは無い）', t.join() === 'heb' && got.length === 25 && JSON.stringify(log.obj) === '["DEU/6.json"]', `${got.length}節 ${JSON.stringify(log.obj)}`);
    check('H1 既定でヘブライ語の行が出て、全25節のヘブライ語がその節のデータ（語チップ）と一致する（右から左）', got.every((g) => g.heb) && hebMatches(got, 6));
    check('H1 取り込んだ訳（比較セットの順：新改訳2017・自分の訳文）が、同じ節のブロックに並ぶ', got.every((g) => g.rows.length === 2 && g.rows[0].label === KO && g.rows[0].text === vtext(KO, 6, g.v) && g.rows[1].label === MY && (g.v <= 9 ? g.rows[1].text === vtext(MY, 6, g.v) : /未入力/.test(g.rows[1].text))), JSON.stringify(got[9].rows));
    check('H1 行の札：ヘブライ語・口語訳（#730・内蔵）・訳名', got.every((g) => JSON.stringify(g.tags) === JSON.stringify(['ヘブライ語', '口語訳', '文語訳', '七十人訳（Swete版）', KO, MY])), JSON.stringify(got[0].tags));
    const menuBtn = await page.$eval('.cmp-pane[data-unit="otcmp"] .cmp-tmenu', (m) => '比較する翻訳（' + m.querySelectorAll('input[name="cmp-mat"]:checked, input[name="cmp-otmat"]:checked').length + '）');
    check('H1 見出しに「比較する翻訳（6）」のメニュー（ヘブライ語・口語訳・文語訳・七十人訳（#757）・取り込んだ2訳）', /比較する翻訳（6）/.test(menuBtn), menuBtn);
    const note = await page.$eval('.cmp-pane[data-unit="otcmp"] .red-note', (p) => { const b = p.closest('.cmp-body'), t = [...b.querySelectorAll('.cmp-heb-row')].pop(); return b.querySelectorAll('.red-note').length === 1 && (t.compareDocumentPosition(p) & 4) && p.nextElementSibling && p.nextElementSibling.matches('.red-src') ? p.textContent : ''; });
    check('H1 本文の終わりに節番号の決まりの1行と出典（#954）', /節番号は日本語訳（口語訳）の番号です/.test(note) && !!(await page.$('.cmp-pane[data-unit="otcmp"] .red-src')));
    await shot(page, 'pc-deu-6-compare');
    /* 語の詳細（6:4 の4語目 אֱלֹהֵ֖ינוּ） */
    const v4 = got.find((g) => g.v === 4);
    const d = await detailOf(page, v4.heb.chips[3].id);
    const after = await page.evaluate(() => ({ tab: document.querySelector('.cmp-itab.on[data-itab]').dataset.itab, at: [...document.querySelectorAll('.red-detail')].map((x) => x.closest('.cmp-pane').dataset.unit).join(), line: [...document.querySelectorAll('.red-nodict')].map((x) => x.textContent).join() }));
    check('H2 比較の面で語を押すと、「辞書」の位置に詳細（形態素の内訳・lemma・Strong・語義の下書き）が出る', d.word === 'אֱלֹהֵ֖ינוּ' && d.rows.length === 2 && d.dl['Strong 番号'] === 'H0430' && /^神 照合済み/.test(d.dl['語義']) && d.inView, JSON.stringify(d));
    check('H2 詳細は辞書の面に1つだけ。辞書の欄は、照合済みの意味と、ほかは下書きであることの1行（#975・#982）', after.tab === 'dict' && after.at === 'dict' && /^「照合済み」は、語義の分け方を.*下書きで、誤りを含みます。$/.test(after.line), JSON.stringify(after));
    check('H2 英語グロスが出ていない', englishLeak(d.text, dist(6).verses.find((v) => v.v === 4).words[3].m.map((m) => m.id)).length === 0);
    await shot(page, 'pc-deu-6-compare-detail');
    await page.click('[data-red="close"]');
    await page.waitForTimeout(100);
    check('H2 「×」で詳細を閉じ、印も消える', !(await page.$('.red-detail')) && !(await page.$('.red-w.on')));
    await page.click('.cmp-itab[data-itab="cmp"]');
    await settle(page);
    if (await page.$('.cmp-tmenu:not([hidden])')) await page.keyboard.press('Escape');
    /* 比べるもの：ヘブライ語を外す → 訳だけ。開き直しても選択が残る。戻す */
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="otcmp"] .cmp-itab[data-itab="cmp"]');
    const boxes = await page.$$eval('input[name="cmp-otmat"]', (xs) => xs.map((x) => ({ v: x.value, c: x.checked })));
    check('H3 比べるもの：ヘブライ語・口語訳（#730・内蔵）と、この章に取り込んだ訳（新改訳2017・自分の訳文）のチェック。既定はすべて入っている', JSON.stringify(boxes) === JSON.stringify([{ v: 'heb', c: true }, { v: 'tr:JA1955', c: true }, { v: 'tr:BUN', c: true }, { v: 'lxx:swete', c: true }, { v: 'mine:' + KO, c: true }, { v: 'mine:' + MY, c: true }]), JSON.stringify(boxes));
    await shot(page, 'pc-deu-6-compare-menu');
    await page.click('input[name="cmp-otmat"][value="heb"]');
    await settle(page);
    let g2 = await cmpShown(page);
    check('H3 ヘブライ語を外すと、ヘブライ語の行が消え、訳の行は残る（メニューは開いたまま）', g2.length === 25 && g2.every((g) => !g.heb && !g.hebMiss && g.rows.length === 2) && !(await page.$('.cmp-pane[data-unit="otcmp"] .red-note')) && !(await page.$eval('.cmp-pane[data-unit="otcmp"] .cmp-tmenu', (m) => m.hidden)));
    await page.click(`input[name="cmp-otmat"][value="mine:${MY}"]`);
    await settle(page);
    await page.click('input[name="cmp-otmat"][value="tr:JA1955"]');   /* #730：内蔵の口語訳・文語訳も外す */
    await settle(page);
    await page.click('input[name="cmp-otmat"][value="tr:BUN"]');
    await page.click('input[name="cmp-otmat"][value="lxx:swete"]');   /* #757 */
    await settle(page);
    await page.click(`input[name="cmp-otmat"][value="mine:${KO}"]`);
    await settle(page);
    const last = await page.$$eval('input[name="cmp-otmat"]', (xs) => xs.map((x) => x.checked));
    g2 = await cmpShown(page);
    check('H3 すべては外せない（最後の1つは残る）。1つだけのときは札を付けない', JSON.stringify(last) === '[false,false,false,false,true,false]' && g2.every((g) => g.rows.length === 1 && g.rows[0].label === KO && g.tags.length === 0), JSON.stringify(last));
    await page.reload();
    await settle(page);
    await toCmp(page);
    g2 = await cmpShown(page);
    check('H3 選択は端末に残る（開き直しても 新改訳2017 だけ）', g2.every((g) => !g.heb && g.rows.length === 1 && g.rows[0].label === KO));
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="otcmp"] .cmp-itab[data-itab="cmp"]');
    await page.click('input[name="cmp-otmat"][value="heb"]');
    await settle(page);
    await page.click(`input[name="cmp-otmat"][value="mine:${MY}"]`);
    await settle(page);
    g2 = await cmpShown(page);
    check('H3 戻すと、ヘブライ語と2訳が並ぶ（口語訳・文語訳は外したまま）', g2.every((g) => g.heb && g.rows.length === 2) && hebMatches(g2, 6));
    /* 章を読む「ヘブライ語」のタブは従来どおり */
    const rd = await shown(page);
    check('H4 中央の「ヘブライ語」（章をまとめて読む）は従来どおり使える', sameText(page, rd, expected(6, 1, 25)) && !(await page.$('.cmp-pane[data-idx="0"] .cmp-heb-row')));
    await pickBody(page, 'mine');
    await settle(page);
    check('H4 プルダウン「自分の訳文」は自分の訳文の面（#708：表示と「手元の訳を持ち込む」。取り込み・管理は入力のポップアップ）', !!(await page.$('.cmp-pane[data-unit="mine"] [data-mine="pop"]')) && !(await page.$('.cmp-pane[data-unit="mine"] .cmp-mine-set, .cmp-pane[data-unit="mine"] textarea')) && !(await page.$('.cmp-pane[data-idx="0"] .red-w')));
    check('H ページのエラーが無い（6章）', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  {
    /* 節番号のずれ：日本語訳 12:32＝ヘブライ語 13:1、日本語訳 13:n＝ヘブライ語 13:n+1 */
    const { ctx, page } = await open('/prep/deu/12-28-32', 'owner', { store: STORE });
    await toCmp(page);
    const got = await cmpShown(page);
    const b32 = got.find((g) => g.v === 32);
    check('H5 日本語訳 12:28–32：ヘブライ語がその節のデータと一致し、12:32 のブロックにヘブライ語 13:1（אֵ֣ת…）と訳の 12:32 が並ぶ', got.length === 5 && hebMatches(got, 12) && b32.heb.he === '［ヘブライ語 13:1］' && b32.heb.chips[0].text === 'אֵ֣ת' && b32.rows[0].text === vtext(KO, 12, 32), `${b32.heb.he} ${b32.rows[0].text}`);
    check('H5 12:28–31 はずれない（［ヘブライ語 …］が付かない）', got.filter((g) => g.v < 32).every((g) => g.heb.he === ''));
    await shot(page, 'pc-deu-12-32-compare');
    await ctx.close();
    const o13 = await open('/prep/deu/13', 'owner', { store: STORE });
    await toCmp(o13.page);
    const g13 = await cmpShown(o13.page);
    check('H5 日本語訳 13章：18節すべてで、ブロックのヘブライ語が［ヘブライ語 13:n+1］の本文と一致し、訳の 13:1–3 が同じブロックに並ぶ', g13.length === 18 && hebMatches(g13, 13) && g13.every((g) => g.heb.he === `［ヘブライ語 13:${g.v + 1}］`) && [1, 2, 3].every((v) => g13[v - 1].rows[0].text === vtext(KO, 13, v)) && /未入力/.test(g13[3].rows[0].text), `${g13[0].heb.he} ${g13[0].rows[0].text}`);
    /* 13:1（＝ヘブライ語 13:2）の語の詳細に両方の番号 */
    const d = await detailOf(o13.page, g13[0].heb.chips[0].id);
    check('H5 日本語訳 13:1 の語の詳細に、日本語訳とヘブライ語の両方の番号（13:1［ヘブライ語 13:2］）', /13:1/.test(d.text) && /ヘブライ語 13:2/.test(d.text));
    await shot(o13.page, 'pc-deu-13-compare');
    check('H5 ページのエラーが無い（12・13章）', page.errors.length === 0 && o13.page.errors.length === 0, o13.page.errors.join(' / '));
    await o13.ctx.close();
  }
  {
    /* 取り込んだ訳が無い章：ヘブライ語だけが並び、取り込みへの1行 */
    const { ctx, page } = await open('/prep/deu/5-1-5', 'owner', { store: STORE });
    await toCmp(page);
    const got = await cmpShown(page);
    /* #959：本文の末尾の案内と持ち込みのボタン（#919）は、新約と同じく無くした。入口は「比較する翻訳」のシートの中 */
    const none = await page.$$eval('.cmp-pane[data-unit="otcmp"] .cmp-body [data-mine="pop"]', (x) => x.length);
    check('H6 取り込んだ訳が無い章：ヘブライ語と口語訳（#730）が節ごとに並び（札つき）、本文に持ち込みのボタンは無い（#959）', got.length === 5 && hebMatches(got, 5) && got.every((g) => !g.rows.length && JSON.stringify(g.tags) === JSON.stringify(['ヘブライ語', '口語訳', '文語訳', '七十人訳（Swete版）'])) && none === 0, String(none));
    const sz = await page.$eval('.cmp-pane[data-unit="otcmp"] .cmp-body', (b) => {
      const px = (s) => [...b.querySelectorAll(s)].map((e) => parseFloat(getComputedStyle(e).fontSize));
      return { body: [...new Set([...px('.cmp-ot-tr'), ...px('.cmp-heb-row .red-text'), ...px('.cmp-lxx-t')])], guide: px('.cmp-lxx-guide')[0] };
    });
    check('H6 （#919）本文（ヘブライ語・訳・七十人訳）は同じ大きさ。説明はそれより小さい', sz.body.length === 1 && sz.guide < sz.body[0], JSON.stringify(sz));
    if (!(await page.locator('.cmp-pane[data-unit="otcmp"] .cmp-tmenu:not([hidden])').count())) await page.click('[data-itab="cmp"]');
    await page.click('.cmp-tmenu:not([hidden]) [data-act="mats-import"]');
    await page.waitForTimeout(200);
    check('H6 （#708・#959）シートの「手元の訳を持ち込む」で入力のポップアップが開き、その箇所の訳文を貼れる（比較の面はそのまま）', !!(await page.$('.cmp-pane[data-unit="otcmp"]')) && /申命記 5:1–5 の訳文を貼ってください/.test(await page.$eval('#cmp-mpop:not([hidden]) .cmp-mpop-b', (b) => b.textContent)));
    await ctx.close();
  }
  {
    /* 取得に失敗：比較の面のヘブライ語の行に失敗を出し、訳の行は使える */
    const { ctx, page } = await open('/prep/deu/6', 'owner', { store: STORE, storage: 'fail' });
    await toCmp(page);
    const got = await cmpShown(page);
    const body = await page.$eval('.cmp-pane[data-unit="otcmp"] .cmp-body', (b) => b.textContent);
    check('H7 取得に失敗：比較の面の先頭に失敗の文（止まった段つき）、各節のヘブライ語の行は「読み込めませんでした」で、成功したことにしない', /ヘブライ語本文を読み込めませんでした（データを取得できませんでした）/.test(body) && got.every((g) => !g.heb && /読み込めませんでした/.test(g.hebMiss)) && !(await page.$('.red-w')), body.slice(0, 80));
    check('H7 取得に失敗しても、取り込んだ訳の行は節ごとに並ぶ', got.length === 25 && got.every((g) => g.rows.length === 2 && g.rows[0].text === vtext(KO, 6, g.v)));
    await shot(page, 'pc-deu-6-compare-fail');
    await ctx.close();
  }
  {
    /* スマホ幅 */
    const { ctx, page } = await open('/prep/deu/6-1-9', 'owner', { store: STORE, viewport: PHONE });
    await toCmp(page);
    const got = await cmpShown(page);
    const nav = await page.$$eval('#cmp-mnav [data-pnav]', (xs) => xs.map((x) => x.textContent.trim()).filter(Boolean));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const headOver = await page.$eval('#cmp-pn .cmp-pane .cmp-pane-h', (h) => h.scrollWidth - h.clientWidth);
    check('H8 スマホ幅：比較の面にヘブライ語と2訳が節ごとに並ぶ（6:1–9）', got.length === 9 && hebMatches(got, 6) && got.every((g) => g.rows.length === 2), `${got.length}節`);
    check('H8 スマホ幅：横にはみ出さない（見出しのタブとメニューも）。下部ナビは3項目（#775）', over <= 0 && headOver <= 0 && nav.length === 3, `${over}px / 見出し ${headOver}px / ${nav.join(' / ')}`);
    await shot(page, 'phone-deu-6-compare');
    const d = await detailOf(page, got[3].heb.chips[3].id);
    check('H8 スマホ幅：比較の面で語を押すと、詳細が画面内に出る', d.inView && d.rows.length === 2 && /^神 照合済み/.test(d.dl['語義']), JSON.stringify({ inView: d.inView }));
    await shot(page, 'phone-deu-6-compare-detail');
    await page.click('[data-red="close"]');
    await openTab(page, 'cmp');
    await settle(page);
    /* #723：スマホの比較は1節ずつのページ送り。#724：比べるものはピルの比較側の「比べるもの（n）」から開く（各ページの見出しには出さない） */
    await page.click('.cmp-pane[data-unit="otcmp"] .cmp-pill-h .cmp-mat-b');
    await page.waitForTimeout(300);
    const mOver = await page.$eval('.cmp-pane[data-unit="otcmp"] .cmp-tmenu', (m) => { const r = m.getBoundingClientRect(); return { l: r.left, r: r.right, w: window.innerWidth, hidden: m.hidden }; });
    check('H8 スマホ幅：比べるもののメニューが画面内に開く', !mOver.hidden && mOver.l >= 0 && mOver.r <= mOver.w, JSON.stringify(mOver));
    await shot(page, 'phone-deu-6-compare-menu');
    check('H8 スマホ幅：ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  for (const who of ['other', 'signedout']) {
    /* 印の無いアカウント・未ログイン：比較のタブも入口も出ない */
    const { ctx, page } = await open('/prep/deu/6', who, { store: STORE });
    const ids = await tabs(page);
    /* #730：口語訳を材料に足したので、ヘブライ語の無いアカウントにもタブ［読む｜1節ずつ］は出る（既定の面は自分の訳文のまま）。ヘブライ語の行・語チップは出ない */
    check(`H9 ${who === 'other' ? 'ほかのアカウント' : '未ログイン'}：ヘブライ語の行・語チップは出ない`, JSON.stringify(ids) === (who === 'other' ? '["tr:JA1955"]' : '[]') && !(await page.$('.cmp-heb-row, .red-w')), JSON.stringify(ids));
    await ctx.close();
  }
  /* ───── I. #705 旧約のタブをギリシャ語側の形に揃える：［○○を読む｜1節ずつ比較して読む］ ───── */
  {
    const { ctx, page } = await open('/prep/deu/6', 'owner', { store: STORE });
    const sel = async () => ({ v: await bodyNow(page), opts: (await bodyChoices(page)).map((o) => o.join('=')) });
    const s0 = await sel();
    const t0 = await tabs(page);
    check('I1 申命記6章：読むものの既定はヘブライ語。選択肢はヘブライ語・口語訳（#730）・手元の訳・この章の訳（訳名ごと）', t0.join() === 'heb' && s0.v === 'heb' && JSON.stringify(s0.opts) === JSON.stringify(['heb=ヘブライ語', 'tr:JA1955=口語訳', 'tr:BUN=文語訳', 'lxx:swete=七十人訳（LXX）', 'mine=手元の訳（すべて）', `mine:${KO}=${KO}`, `mine:${MY}=${MY}`]), JSON.stringify(s0));
    await pickBody(page, 'mine:' + KO);
    await settle(page);
    const t1 = await tabs(page);
    const runs = await page.$$eval('.cmp-pane[data-idx="0"] .cmp-body .cmp-verse[data-v] .cmp-mine-t', (xs) => xs.map((x) => x.textContent.trim()));
    check('I2 取り込んだ訳（新改訳2017）を選ぶと、範囲まるごと（25節）その訳が出る。ヘブライ語の本文は出ない', t1.join() === 'mine:' + KO && runs.length === 25 && runs[0].includes(vtext(KO, 6, 1)) && runs[24].includes(vtext(KO, 6, 25)) && !(await page.$('.cmp-pane[data-idx="0"] .red-text')), `${t1.join()} ${runs.length}`);
    const saved = await page.evaluate(() => ({ ot: localStorage.getItem('compare_ot_read_v1'), cfg: Object.keys(localStorage).filter((k) => /^compare_(config|cfg)/.test(k)).map((k) => localStorage.getItem(k)).join('') }));
    check('I3 選択は端末内 compare_ot_read_v1 だけに残り、新約の選択・材料・スマホのタブには混ざらない（本文タブの一覧 rt は列構成に含める。#966）', saved.ot === JSON.stringify('mine:' + KO) && !/compare_ot_read/.test(saved.cfg) && ((c) => !/新改訳2017/.test(JSON.stringify([c.read, c.mats, c.tabs])))(JSON.parse(saved.cfg || '{}')), JSON.stringify(saved).slice(0, 120));
    await toCmp(page);
    const t2 = await tabs(page);
    const g2 = await cmpShown(page);
    check('I4 右の「比較」は #701 のまま：ヘブライ語と2訳が並び、中央で読むものの選択に左右されない', t2.join() === 'mine:' + KO && g2.length === 25 && g2.every((g) => g.heb && g.rows.length === 2) && hebMatches(g2, 6));
    await page.reload();
    await settle(page);
    check('I6 開き直しても端末内の選択が残る（新改訳2017を読む）', (await sel()).v === 'mine:' + KO);
    await pickBody(page, 'heb');
    await settle(page);
    check('I7 ヘブライ語に戻すと全25節のヘブライ語が出る', (await tabs(page)).join() === 'heb' && sameText(page, await shown(page), expected(6, 1, 25)));
    check('I ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await shot(page, 'pc-deu-6-read-tab');
    await ctx.close();
  }
  {
    /* 選んだ訳名が無い章へ移ったら、保存した選択は変えずにヘブライ語を出す */
    const { ctx, page } = await open('/prep/deu/5-1-5', 'owner', { store: Object.assign({}, STORE, { compare_ot_read_v1: 'mine:' + KO }) });
    const t = await tabs(page);
    check('I8 選んだ訳が取り込まれていない章ではヘブライ語を読むに落ち、空の面にならない', t.join() === 'heb' && !!(await page.$('.cmp-pane[data-idx="0"] .red-text')));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/deu/6-1-9', 'owner', { store: STORE, viewport: PHONE });
    /* #719：スマホの読むものはプルダウンでなく材料シート（[材料名 ▾] を押すと下から開く。選択肢はラジオ） */
    await page.click('.cmp-pane .cmp-mat-b');
    await page.click(`.cmp-pane input[name="cmp-otread"][value="mine:${KO}"]`);
    await settle(page);
    check('I9 スマホ幅：材料シートで取り込んだ訳を選ぶと、その訳を読む（シートは閉じる）', (await page.$eval('.cmp-pane .cmp-ltab.is-cur .cmp-ltab-n', (b) => b.textContent.trim())) === KO && (await page.$$eval('.cmp-pane .cmp-sheet-p', (xs) => xs.every((x) => x.hidden))), await page.$eval('.cmp-pane .cmp-ltab.is-cur .cmp-ltab-n', (b) => b.textContent.trim()));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const headOver = await page.$eval('.cmp-pane .cmp-pane-h', (h) => h.scrollWidth - h.clientWidth);
    const nav = await page.$$eval('#cmp-mnav [data-pnav]', (xs) => xs.map((x) => x.textContent.trim()).filter(Boolean));
    check('I9 スマホ幅：見出しの［箇所｜材料 ▾］が横にはみ出さず、下部ナビは3項目（#775）', over <= 0 && headOver <= 0 && nav.length === 3 && (await tabs(page)).length === 0, `${over}px / ${headOver}px / ${nav.length}`);
    await shot(page, 'phone-deu-6-read-tab');
    await ctx.close();
  }
  /* ───────── #730：旧約の材料に口語訳（内蔵。申命記1:1–9） ───────── */
  const JA = (ch) => JSON.parse(fs.readFileSync(path.join(PUB, 'translations', 'JA1955', 'DEU', `${ch}.json`), 'utf8')).verses;
  const trRows = (page, unit, code = 'JA1955') => page.$$eval(`.cmp-pane[data-unit="${unit}"] .cmp-verse[data-v]`, (ss, code) => ss.map((s) => ({ v: Number(s.dataset.v), t: [...s.querySelectorAll('.cmp-ot-tr[data-code="' + code + '"]')].map((r) => (r.lastChild || {}).textContent || '') })), code);
  {
    /* 本人（ヘブライ語あり）：1節ずつでヘブライ語と口語訳が並ぶ */
    const { ctx, page, log } = await open('/prep/deu/1-1-9', 'owner');
    await toCmp(page);
    const ja = JA(1);
    const got = await cmpShown(page);
    const rows = await trRows(page, 'otcmp');
    check('J1 申命記1:1–9 本人：1節ずつで、ヘブライ語の行と口語訳の行が同じ節ブロックに並ぶ（9節）', got.length === 9 && got.every((g) => g.heb) && rows.length === 9 && rows.every((r) => r.t.length === 1 && r.t[0] === ja[String(r.v)]), JSON.stringify(rows[0]));
    check('J1 行の札はヘブライ語・口語訳・文語訳。比べるものは（4）（#757 で七十人訳を足した）。赤版のデータは DEU/1.json だけ', got.every((g) => JSON.stringify(g.tags) === '["ヘブライ語","口語訳","文語訳","七十人訳（Swete版）"]') && /比較する翻訳（4）/.test(await page.$eval('.cmp-pane[data-unit="otcmp"] .cmp-tmenu', (m) => '比較する翻訳（' + m.querySelectorAll('input[name="cmp-mat"]:checked, input[name="cmp-otmat"]:checked').length + '）')) && JSON.stringify(log.obj) === '["DEU/1.json"]', JSON.stringify(log.obj));
    await shot(page, 'pc-deu-1-compare-ja1955');
    /* 比べるもの：口語訳を外すとヘブライ語だけ、戻すと並ぶ。選択は端末に残る */
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="otcmp"] .cmp-itab[data-itab="cmp"]');
    await page.click('input[name="cmp-otmat"][value="tr:JA1955"]');
    await settle(page);
    let r2 = await trRows(page, 'otcmp');
    check('J2 比べるもので口語訳を外すと口語訳の行が消え、ヘブライ語だけが残る（札なし）', r2.every((r) => r.t.length === 0) && (await cmpShown(page)).every((g) => g.heb && JSON.stringify(g.tags) === '["ヘブライ語","文語訳","七十人訳（Swete版）"]'));
    await page.reload(); await settle(page); await toCmp(page);
    r2 = await trRows(page, 'otcmp');
    check('J2 外した選択は端末に残る（開き直しても口語訳は出ない）', r2.every((r) => r.t.length === 0));
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="otcmp"] .cmp-itab[data-itab="cmp"]');
    await page.click('input[name="cmp-otmat"][value="tr:JA1955"]');
    await settle(page);
    r2 = await trRows(page, 'otcmp');
    check('J2 戻すと口語訳がまた並ぶ', r2.every((r) => r.t.length === 1));
    /* 読む：口語訳を選ぶ */
    await pickBody(page, 'tr:JA1955');
    await settle(page);
    const tt = await tabs(page);
    const rd = await trRows(page, 'otread');
    check('J3 本文：選択肢から口語訳を選ぶと、中央に9節が口語訳のとおり出る（ヘブライ語の語チップは出ない）', tt.join() === 'tr:JA1955' && rd.length === 9 && rd.every((r) => r.t.length === 1 && r.t[0] === ja[String(r.v)]) && !(await page.$('.cmp-pane[data-idx="0"] .red-w')), tt.join());
    await shot(page, 'pc-deu-1-read-ja1955');
    await page.reload(); await settle(page);
    check('J3 読むものの選択は端末に残る（開き直しても口語訳を読む）', (await tabs(page)).join() === 'tr:JA1955');
    check('J3 ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  {
    /* ヘブライ語の無いアカウント：口語訳は通常の材料として選べる。ヘブライ語は出ず、データも取りに行かない */
    const { ctx, page, log } = await open('/prep/deu/1-1-9', 'other');
    const opts = (await bodyChoices(page)).map((o) => o[0]);
    check('J4 ほかのアカウント：読むものの選択肢にヘブライ語は無く、口語訳・文語訳・自分の訳文がある（既定は口語訳。#730 追加指示）', JSON.stringify(opts) === JSON.stringify(['tr:JA1955', 'tr:BUN', 'lxx:swete', 'mine']) && (await tabs(page)).join() === 'tr:JA1955' && (await bodyNow(page)) === 'tr:JA1955', JSON.stringify(opts));
    await pickBody(page, 'tr:JA1955'); await settle(page);
    const ja = JA(1);
    const rd = await trRows(page, 'otread');
    check('J4 口語訳を選ぶと9節が口語訳のとおり出る', rd.length === 9 && rd.every((r) => r.t[0] === ja[String(r.v)]));
    await toCmp(page);
    const rows = await trRows(page, 'otcmp');
    const boxes = await (async () => { if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-unit="otcmp"] .cmp-itab[data-itab="cmp"]'); return page.$$eval('input[name="cmp-otmat"]', (xs) => xs.map((x) => x.value + ':' + x.checked)); })();
    check('J4 1節ずつ：口語訳の行が出て、比べるものにヘブライ語の箱は無い。ヘブライ語のデータは取りに行かない', rows.length === 9 && rows.every((r) => r.t.length === 1) && (await trRows(page, 'otcmp', 'BUN')).every((r) => r.t.length === 1) && JSON.stringify(boxes) === '["tr:JA1955:true","tr:BUN:true","lxx:swete:true"]' && log.obj.length === 0 && !(await page.$('.red-w, .cmp-heb-row')), JSON.stringify(boxes));
    await shot(page, 'pc-deu-1-compare-other-account');
    await ctx.close();
  }
  {
    /* 口語訳の節が無いとき：空白で落とさず、無い旨を出す */
    const { ctx, page } = await open('/prep/deu/1-1-9', 'owner', { route: (c) => c.route('**/translations/JA1955/DEU/1.json', (route) => { const j = JSON.parse(fs.readFileSync(path.join(PUB, 'translations', 'JA1955', 'DEU', '1.json'), 'utf8')); delete j.verses['5']; route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j) }); }) });
    await toCmp(page);
    const rows = await page.$$eval('.cmp-pane[data-unit="otcmp"] .cmp-verse[data-v="5"] .cmp-ot-tr[data-code="JA1955"]', (xs) => xs.map((x) => x.textContent));
    check('J5 口語訳に5節が無いとき：その節のブロックに「この節の口語訳の本文はありません」が出る（空白で落とさない）', rows.length === 1 && /この節の口語訳の本文はありません/.test(rows[0]), JSON.stringify(rows));
    await ctx.close();
  }
  {
    /* 口語訳を持たない旧約の取得に失敗しても、ほかの材料は使える（口語訳の読み込みに失敗：選択肢に出さない＝静寂） */
    const { ctx, page } = await open('/prep/deu/1-1-9', 'owner', { route: (c) => c.route('**/translations/JA1955/DEU/1.json', (route) => route.fulfill({ status: 404, body: 'x' })) });
    await toCmp(page);
    const got = await cmpShown(page);
    check('J6 口語訳を読み込めなかったとき：ヘブライ語は従来どおり並び、口語訳の行は出ない（面は壊れない）', got.length === 9 && got.every((g) => g.heb && JSON.stringify(g.tags) === '["ヘブライ語","文語訳","七十人訳（Swete版）"]') && (await trRows(page, 'otcmp')).every((r) => r.t.length === 0) && page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  {
    /* スマホ幅：材料シートで口語訳を選ぶ */
    const { ctx, page } = await open('/prep/deu/1-1-9', 'owner', { viewport: PHONE });
    await page.click('.cmp-pane .cmp-mat-b');
    const vals = await page.$$eval('.cmp-pane input[name="cmp-otread"]', (xs) => xs.map((x) => x.value));
    check('J7 スマホ幅：材料シート（読むもの）にヘブライ語・口語訳・自分の訳文がある', JSON.stringify(vals) === JSON.stringify(['heb', 'tr:JA1955', 'tr:BUN', 'lxx:swete', 'mine']), JSON.stringify(vals));
    await page.click('.cmp-pane input[name="cmp-otread"][value="tr:JA1955"]');
    await settle(page);
    const ja = JA(1);
    const rd = await page.$$eval('.cmp-pane[data-unit="otread"] .cmp-run-v', (ss) => ss.map((s) => { const c = s.cloneNode(true); c.querySelectorAll('.cmp-vh-in').forEach((x) => x.remove()); return { v: Number(s.querySelector('.cmp-vh-in').dataset.v), t: [c.textContent.trim()] }; }));   /* #959：スマホ幅は新約と同じ続けて読む段落 */
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('J7 スマホ幅：口語訳を選ぶと今のタブは「口語訳」、9節が口語訳のとおり出て、横にはみ出さない', (await page.$eval('.cmp-pane .cmp-ltab.is-cur .cmp-ltab-n', (b) => b.textContent.trim())) === '口語訳' && rd.length === 9 && rd.every((r) => r.t[0] === ja[String(r.v)]) && over <= 0, `${over}px`);
    await shot(page, 'phone-deu-1-read-ja1955');
    await openTab(page, 'cmp'); await settle(page);
    await shot(page, 'phone-deu-1-compare-ja1955');
    const pg = await page.$$eval('.cmp-pane[data-unit="otcmp"] .cmp-ot-tr', (xs) => xs.length);
    check('J7 スマホ幅：1節ずつにも口語訳・文語訳の行が出る（9節×2）', pg === 18, String(pg));
    await ctx.close();
  }
  {
    /* 文語訳（BUN。#730 追加指示）：読む・既定・保存済みの選択の尊重 */
    const bun = JSON.parse(fs.readFileSync(path.join(PUB, 'translations', 'BUN', 'DEU', '1.json'), 'utf8')).verses;
    const a = await open('/prep/deu/1-1-9', 'other');
    await pickBody(a.page, 'tr:BUN'); await settle(a.page);
    const rd = await trRows(a.page, 'otread', 'BUN');
    check('J8 文語訳を選ぶと、中央に9節が translations/BUN/DEU/1.json のとおり出る', (await tabs(a.page)).join() === 'tr:BUN' && rd.length === 9 && rd.every((r) => r.t[0] === bun[String(r.v)]));
    await a.ctx.close();
    const b = await open('/prep/deu/1-1-9', 'other', { store: { compare_ot_read_v1: 'mine' } });
    check('J8 ヘブライ語の無いアカウントでも、保存済みの選択（自分の訳文）は尊重され、既定の口語訳に上書きされない', (await tabs(b.page)).join() === 'mine');
    await b.ctx.close();
    const c = await open('/prep/deu/1-1-9', 'owner', { store: { compare_ot_read_v1: 'tr:BUN' } });
    check('J8 赤版のアカウントでも、保存済みの選択（文語訳）は尊重される。選択が無ければヘブライ語（J3・I1）', (await tabs(c.page)).join() === 'tr:BUN');
    await c.ctx.close();
  }
  /* 新約は本人でも判定を呼ばない（判定の経路を変えても、新約の面に問い合わせが増えない） */
  {
    const { ctx, page, log } = await open('/prep/luk/1-1-2', 'owner');
    const nt = await page.$$('.cmp-pane');
    check('G5 新約（ルカ 1:1–2）：本人でも判定・データ取得は無く、面は従来どおり', log.tbl === 0 && log.rpc === 0 && log.obj.length === 0 && nt.length >= 1 && (await tabs(page)).join() === 'greek', JSON.stringify(log));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(fail ? `\nFAIL ${fail}/${results.length}` : `\nALL PASS (${results.length})`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
