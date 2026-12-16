#!/usr/bin/env node
/**
 * verify-prep-red-deu.cjs — 赤版・申命記の基盤表示（キュー #693、段階2、本人のアカウント限定）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 * Supabase は Playwright で横取りする（実プロジェクトには接続しない）：
 *   - 判定（#696 から）：まず GET /rest/v1/red_edition_access（RLS で自分の行だけ）。本人＝自分の行1件、ほかのアカウント＝0件。
 *     表を読めなかったときだけ POST /rest/v1/rpc/has_red_edition_access：本人＝true、ほかのアカウント＝false。
 *   - データ GET /storage/v1/object/red-edition/DEU/<章>.json：本人には hebrew/dist/DEU/<章>.json を返し、ほかは 400（本番の RLS で拒まれた形）。
 *     本番で拒まれること自体は DB 検証（supabase/tests/red_edition_test.sql）が確かめる。ここでは「画面が取りに行かない・入口が出ない」を確かめる。
 *
 *   A. 入口と取得：本人だけにタブ［ヘブライ語｜自分の訳文］が出て、データを取りに行く。ほかのアカウント・判定できない（未実行＝404）・未ログインでは、
 *      タブもデータの取得も無い（従来の「自分の訳文」だけの面）。公開 URL（/hebrew/…・/assets/…）に申命記のデータは無い。
 *   B. 章を読む：本文の範囲だけが右から左（画面は左から右のまま）。語チップは wordId ごとに1つ、本文の語数と一致。吸収された冠詞はチップにならない。
 *   C. 確認箇所：1章・3:1・5章・6章（6:4 の語の切れ目）・日本語訳 12:32〜13章（節番号のずれ）・32章。
 *   D. 語の詳細：本文の形・lemma・Strong 番号（H…）・形態・語幹（動詞）・形態素の内訳・「未割り当て」。英語グロスは出ない。
 *   E. 読めなかったとき：ヘブライ語のタブに失敗の文、自分の訳文のタブは使える。
 *   F. スマホ幅：同じタブと本文、詳細が画面内に出る。下部ナビは増えない。
 *   G. #696 の再発防止：本番で起きた「表はあるのに関数が API から見えない（PGRST202）」状態でも、本人には本文が出る。
 *      表を読めないときは関数で判定する。どちらでも判定できないときは何も出さない（印の有無が分からないため）。
 *
 * 実行：node tests/browser/verify-prep-red-deu.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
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

  /* who：'owner'（本人）｜'other'（ほかのアカウント）｜'undeployed'（表も判定の関数も無い）｜'signedout'。storage：'ok'｜'fail'
     judge（#696。本人・ほかのアカウントでの判定の経路の状態）：'ok'（表を読める。既定）｜'rpcHidden'（表は読めるが関数が API から見えない＝本番 2026-12-16 の状態）
       ｜'tableFail'（表を読めず、関数は答える）｜'bothFail'（表も関数も答えない） */
  async function open(url, who, opts) {
    const o = opts || {};
    const ctx = await browser.newContext({ viewport: o.viewport || PC });
    const log = { rpc: 0, tbl: 0, obj: [] };
    const judge = o.judge || 'ok';
    if (who !== 'signedout') await signInContext(ctx);
    else await ctx.route(SB + '/**', (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await ctx.route(SB + '/**', (route) => {
      const req = route.request();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (req.method() === 'OPTIONS') return route.fallback();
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
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: who === 'owner' ? 'true' : 'false' });
      }
      const m = OBJ.exec(req.url().split('?')[0]);
      if (m && req.method() === 'GET') {
        log.obj.push(m[1]);
        const auth = req.headers().authorization || '';
        if (who !== 'owner' || o.storage === 'fail' || !/^Bearer test-access-token$/.test(auth)) return route.fulfill({ status: o.storage === 'fail' ? 500 : 400, contentType: 'application/json', headers: cors, body: JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }) });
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
    else await settle(page);
    return { ctx, page, log };
  }
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(300));
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const tabs = (page) => page.$$eval('[data-otlane]', (bs) => bs.map((b) => ({ id: b.dataset.otlane, on: b.classList.contains('on'), text: b.textContent })));
  /* 画面の本文：節ごとの { v, he, chips: [{ id, text }] } */
  const shown = (page) => page.$$eval('.red-v', (ps) => ps.map((p) => ({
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
    check('A1 本人：旧約の面にタブ［ヘブライ語｜自分の訳文］が出て、ヘブライ語が選ばれている', t.length === 2 && t[0].id === 'heb' && t[0].on && t[1].id === 'mine' && !t[1].on, JSON.stringify(t));
    check('A1 本人：判定（印の表）を1回読み、日本語訳の章のデータ（DEU/6.json）だけを取りに行く', log.tbl === 1 && log.rpc === 0 && JSON.stringify(log.obj) === '["DEU/6.json"]', JSON.stringify(log));
    check('A1 本人：ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await shot(page, 'pc-deu-6');
    await ctx.close();
  }
  for (const who of ['other', 'undeployed']) {
    const { ctx, page, log } = await open('/prep/deu/6', who);
    const t = await tabs(page);
    const head = await page.$eval('.cmp-pane .cmp-pane-h', (h) => h.textContent);
    const heb = await page.$$('.red-text, .red-w');
    check(`A2 ${who === 'other' ? 'ほかのアカウント' : '表も判定の関数も無い（未実行）'}：タブも本文も出ず、従来の「自分の訳文」だけの面`, t.length === 0 && heb.length === 0 && /自分の訳文/.test(head) && /このレーンだけ/.test(head), head);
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
    check('A4 本人でも、新約の箇所は従来どおり（タブ・ヘブライ語は出ない）', t.length === 0 && !(await page.$('.red-text')));
    await ctx.close();
    const g = await open('/prep/gen/1', 'owner');
    check('A4 本人でも、申命記以外の旧約は従来どおり（判定もデータの取得もしない）', (await tabs(g.page)).length === 0 && g.log.rpc === 0 && g.log.tbl === 0 && g.log.obj.length === 0, JSON.stringify(g.log));
    await g.ctx.close();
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
      check('D 6:4 אֱלֹהֵ֖ינוּ：lemma・Strong 番号（H 付き）・形態・未割り当てが出る', d.dl.lemma === 'אֱלֹהִים' && d.dl['Strong 番号'] === 'H0430' && /^Ncmpc/.test(d.dl['形態']) && /名詞/.test(d.dl['形態']) && d.dl['語義'] === '未割り当て', JSON.stringify(d.dl));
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
      await page.click('[data-otlane="mine"]');
      await settle(page);
      const mineHead = await tabs(page);
      const mineBody = await page.$eval('.cmp-pane .cmp-body', (b) => b.textContent);
      check('A6 タブ「自分の訳文」で従来の自分の訳文の面に切り替わる（ヘブライ語の本文は出ない）', mineHead[1].on && !(await page.$('.red-text')) && mineBody.length > 0, mineBody.slice(0, 60));
      await page.click('[data-otlane="heb"]');
      await settle(page);
      check('A6 タブ「ヘブライ語」に戻すと本文が出て、開いていた語の詳細も戻る', !!(await page.$('.red-text')) && !!(await page.$('.red-detail')));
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
      check('C 3:1：1節だけの範囲で開き、先頭の語の詳細が出る', got.length === 1 && got[0].v === 1 && d.dl['語義'] === '未割り当て' && d.rows.length >= 1, `${got[0].chips.length}語`);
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
      check('C 32章：詩文の章も同じ形で開き、詳細が出る（未割り当て）', got.length === 52 && d.dl['語義'] === '未割り当て', `${got.length}節`);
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
    await page.click('[data-otlane="mine"]');
    await settle(page);
    const mb = await page.$eval('.cmp-pane .cmp-body', (b) => b.textContent);
    check('E 取得に失敗しても、自分の訳文のタブは使える', /申命記 6:1–25 の訳文を貼ってください/.test(mb), mb.slice(0, 40));
    await ctx.close();
  }

  /* ───── F. スマホ幅 ───── */
  {
    const { ctx, page } = await open('/prep/deu/6-1-9', 'owner', { viewport: PHONE });
    const t = await tabs(page);
    const nav = await page.$$eval('#cmp-mnav [data-pnav]', (xs) => xs.map((x) => x.textContent.trim()).filter(Boolean));
    const got = await shown(page);
    check('F スマホ幅：タブ［ヘブライ語｜自分の訳文］と本文（6:1–9）が出る', t.length === 2 && t[0].on && got.length === 9 && sameText(page, got, expected(6, 1, 9)), `${got.length}節`);
    check('F スマホ幅：下部ナビは4項目のまま', nav.length === 4, nav.join(' / '));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('F スマホ幅：横にはみ出さない', over <= 0, `${over}px`);
    await shot(page, 'phone-deu-6');
    const d = await detailOf(page, got[3].chips[3].id);
    check('F スマホ幅：語を押すと詳細が画面内に出る（形態素の内訳・未割り当て）', d.inView && d.rows.length === 2 && d.dl['語義'] === '未割り当て', JSON.stringify({ inView: d.inView }));
    await shot(page, 'phone-deu-6-4-detail');
    check('F スマホ幅：ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── G. #696 の再発防止：判定の経路 ───── */
  {
    /* 本番 2026-12-16 の状態：表 red_edition_access に本人の行はあるが、関数 has_red_edition_access が API から見えない（PGRST202） */
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { judge: 'rpcHidden' });
    const t = await tabs(page);
    const got = await shown(page);
    check('G1 関数が API から見えない（本番の状態）でも、本人にはタブと申命記 6 章の本文（語チップ）が出る', t.length === 2 && t[0].on && sameText(page, got, expected(6, 1, Infinity)) && JSON.stringify(log.obj) === '["DEU/6.json"]', `節 ${got.length}、${JSON.stringify(log)}`);
    const d = await detailOf(page, got[3].chips[0].id);
    check('G1 語を押すと語形情報と「未割り当て」が出る', d.dl['Strong 番号'] === 'H8085' && d.dl['語義'] === '未割り当て' && d.rows.length >= 1, JSON.stringify(d.dl));
    check('G1 ページのエラーが無い', page.errors.length === 0, page.errors.join(' / '));
    await shot(page, 'pc-deu-6-rpc-hidden');
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'other', { judge: 'rpcHidden' });
    check('G2 同じ状態で、ほかのアカウント（表に自分の行が無い）にはタブも本文も出ず、データも取りに行かない', (await tabs(page)).length === 0 && !(await page.$('.red-w')) && log.obj.length === 0, JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { judge: 'tableFail' });
    check('G3 表を読めないときは関数で判定し、本人には本文が出る', (await tabs(page)).length === 2 && !!(await page.$('.red-w')) && log.tbl === 1 && log.rpc === 1, JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'other', { judge: 'tableFail' });
    check('G3 表を読めず関数が false のアカウントには何も出ない', (await tabs(page)).length === 0 && !(await page.$('.red-w')) && log.obj.length === 0, JSON.stringify(log));
    await ctx.close();
  }
  {
    const { ctx, page, log } = await open('/prep/deu/6', 'owner', { judge: 'bothFail' });
    const head = await page.$eval('.cmp-pane .cmp-pane-h', (h) => h.textContent);
    check('G4 表も関数も答えないとき（印の有無が分からない）は、入口もデータの取得も無く、従来の自分の訳文の面のまま', (await tabs(page)).length === 0 && log.obj.length === 0 && /自分の訳文/.test(head), JSON.stringify(log));
    await ctx.close();
  }
  /* 新約は本人でも判定を呼ばない（判定の経路を変えても、新約の面に問い合わせが増えない） */
  {
    const { ctx, page, log } = await open('/prep/luk/1-1-2', 'owner');
    const nt = await page.$$('.cmp-pane');
    check('G5 新約（ルカ 1:1–2）：本人でも判定・データ取得は無く、面は従来どおり', log.tbl === 0 && log.rpc === 0 && log.obj.length === 0 && nt.length >= 1 && (await tabs(page)).length === 0, JSON.stringify(log));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(fail ? `\nFAIL ${fail}/${results.length}` : `\nALL PASS (${results.length})`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
