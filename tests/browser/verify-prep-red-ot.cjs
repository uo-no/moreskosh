#!/usr/bin/env node
/**
 * verify-prep-red-ot.cjs — 赤版・旧約39書の表示と、語義・グロスの下書き（キュー #975。#980 で本人のアカウント限定から FishGate の利用者全員に）の検証
 *
 * Supabase は Playwright で横取りする（実プロジェクトには接続しない）。配信データは hebrew/tools/build-delivery.cjs の build() でその場で作る。
 * 申命記の細かい表示は verify-prep-red-deu.cjs。
 *
 *   A. データ（39書・929章の全部。ブラウザなし）：章の数が画面の一覧（book-data.js）・account.js と一致。どの形態素にも語義の状態が1つだけあり、
 *      指す語義・注が同じ章のファイルにある。英語グロスなどの欄が無い。語は変換データと一致。詳細の描画（red-reader.js）に英字の値・undefined が出ない。
 *   B. 39書すべて：本人で開くと、その章のデータだけを取りに行き、ヘブライ語の本文がデータと一致し、語の詳細が出る。
 *   C. 語義の状態：割り当て済み（ラベル・定義・「照合済み」か「下書き」の印。#982）、用例の未決定・見出しごとの未決定（理由）、対象外（区分）。グロスの欄＝語義のラベル。
 *   I. 同定（#981）：固有名詞・民族名の詳細に「同定」の欄（決定・候補・未決定）。古い配信データ・固有名詞でない語には出ない。PC とスマホ幅。
 *   D. 節番号：詩篇の表題、口語訳が次の節にまとめている節、ヘブライ語の2節が1節に当たる箇所。読む面と比較の面。
 *   E. 見える範囲：判定が false のアカウント（#980 の SQL の実行前・戻した後）・未ログインでは、ヘブライ語が出ず、データを取りに行かない。
 *      印の無い FishGate の利用者（#980 の SQL の実行後）には、下書き・候補の印も含めて本人と同じ表示が出る。
 *   F. 語義の入っていない古い配信データ（配置の前）でも、これまでの表示のまま動く。データが無い書は失敗の文。
 *   H. 未決定の候補（#979）：ラベル・定義がデータと一致し、決定済みの見た目を使わない。多いときは畳む。PC・スマホ幅。候補の無いデータでも動く。
 *   G. スマホ幅：本文と詳細が横にはみ出さない。
 *
 * 実行：node tests/browser/verify-prep-red-ot.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { BOOKS, chapter, object } = require('./lib/red-dist.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || '';
const PC = { width: 1400, height: 900 }, PHONE = { width: 390, height: 844 };
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

/* ───── A. 全データ ───── */
function dataChecks() {
  const appBooks = Object.fromEntries([...read('public', 'app', 'state', 'book-data.js').matchAll(/\{key:'([0-9A-Z]{3})',\s*name:'[^']+',\s*ch:(\d+)\}/g)].map((m) => [m[1], Number(m[2])]));
  const acct = Object.fromEntries([.../RED_BOOKS = Object\.freeze\(\{([\s\S]*?)\}\)/.exec(read('public', 'assets', 'js', 'account.js'))[1].matchAll(/'?([0-9A-Z]{3})'?: (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  const keys = Object.keys(BOOKS);
  check('A 39書の章の数が、画面の書の一覧・account.js・配信データの生成器で一致', keys.length === 39 && Object.keys(acct).length === 39 && keys.every((b) => BOOKS[b] === appBooks[b] && BOOKS[b] === acct[b]));

  const win = {};
  new Function('window', read('public', 'app', 'red', 'red-reader.js'))(win);
  const RR = win.RedReader;
  const n = { ch: 0, words: 0, morph: 0, se: 0, un: 0, ue: 0, ex: 0, cand: 0, nm: 0, nc: 0, nu: 0, ok: 0, draft: 0, ueCand: 0, nx: 0 };
  const checked = JSON.parse(read('hebrew', 'catalog', 'bdb', 'checked.json')), marks = [];   /* #982 */
  const bad = [], latin = new Map(), srcWords = new Set(), outWords = new Set();
  for (const b of keys) {
    for (let c = 1; c <= BOOKS[b]; c++) {
      const d = chapter(b, c);
      n.ch++;
      if (/"(english|gloss|sdbh|sensenumber|greek|lexdomain)"/.test(JSON.stringify(d))) bad.push(`${b}/${c} 欄`);
      for (const v of d.verses) for (const w of v.words) {
        n.words++; outWords.add(w.id);
        for (const m of w.m) {
          n.morph++;
          const st = ['se', 'un', 'ue', 'ex'].filter((k) => m[k]);
          if (st.length !== 1) { bad.push(m.id); continue; }
          n[st[0]]++;
          if (m.un ? !(Array.isArray(m.uc) && m.uc.length && new Set(m.uc).size === m.uc.length && m.uc.every((k) => d.senses[k] && d.senses[k][0]) && /^[cea1]$/.test(m.ub) && (m.ub === '1') === (m.uc.length === 1))
            /* #983：見出しごとの未決定の候補。目録に無い読みは定義が空で、ub は持たない */
            : m.ue ? m.ub || (m.uc && !(m.uc.length && new Set(m.uc).size === m.uc.length && m.uc.every((k) => d.senses[k] && d.senses[k][0] && (d.senses[k][1] || /^r\d+$/.test(k))))) : (m.uc || m.ub)) bad.push(`${m.id} 候補`);
          if (m.un) n.cand += m.uc ? 1 : 0;
          const isName = m.ex === 'Np' || m.ex === 'Ng';   /* #981：同定は固有名詞・民族名だけに、決定・候補・未決定のどれか1つ */
          if (m.ue && (m.uc || m.nc)) n.ueCand++;
          if (m.ex === 'Nx') n.nx++;
          const named = (k) => d.names && d.names[k] && d.names[k][0] && d.names[k][3];
          if (m.ex === 'Nx') { if (!named(m.nm) || m.nc || m.nu) bad.push(`${m.id} 固有名の一部`); }   /* #983 */
          else if (m.ue && m.nc) { if (m.nm || !/^[KN]$/.test(m.nu) || !m.nc.length || !m.nc.every(named)) bad.push(`${m.id} 名の候補`); }
          else if (isName ? !!m.nm === !!m.nu || (m.nc && !(m.nu && m.nc.length > 1)) || [m.nm, ...(m.nc || [])].some((k) => k && !(d.names[k] && d.names[k][0] && d.names[k][3])) : m.nm || m.nc || m.nu) bad.push(`${m.id} 同定`);
          if (isName) n[m.nm ? 'nm' : m.nc ? 'nc' : 'nu']++;
          if ((m.se && !(d.senses[m.se] && d.senses[m.se][0] && d.senses[m.se][1])) || (m.ue && !d.notes[m.ue])) bad.push(m.id);
        }
        const html = RR.detailHtml(d, w.id), main = [...w.m].reverse().find((m) => !m.e && !/^S/.test(m.mo || ''));
        for (const m of w.m) if (m.se) {   /* 印は、照合の記録にある語義だけに付く */
          const [no, s] = m.se.split(':'), is = (checked[no] || []).includes(Number(s));
          n[is ? 'ok' : 'draft']++;
          if ((d.senses[m.se][2] === 1) !== is || (is ? d.senses[m.se].length !== 3 : d.senses[m.se].length !== 2)) marks.push(m.id);
        }
        if (main && main.se) { const tag = (/<dd data-red-state="assigned">.*?<span class="red-tag">([^<]*)<\/span>/.exec(html) || [])[1]; if (tag !== (d.senses[main.se][2] === 1 ? '照合済み' : '下書き')) marks.push(`${w.id} ${tag}`); }
        if (/確認済み/.test(html)) marks.push(`${w.id} 確認済み`);
        const text = html.replace(/<code>[^<]*<\/code>/g, '').replace(/<[^>]+>/g, ' ');
        if (/undefined|null|NaN/.test(text)) bad.push(`${w.id} 描画`);
        for (const x of text.replace(/\bH\d+[a-z]?\b/g, '').match(/[A-Za-z]{3,}/g) || []) if (!['lemma', 'Strong', 'BDB'].includes(x))   /* BDB は照合の注（#982） */
           latin.set(x, (latin.get(x) || 0) + 1);
      }
    }
    for (const f of fs.readdirSync(path.join(ROOT, 'hebrew', 'data', b))) if (/^\d+\.json$/.test(f)) for (const t of JSON.parse(read('hebrew', 'data', b, f))) srcWords.add(t.wordId);
  }
  check('A 929章：どの形態素にも語義の状態がちょうど1つあり、語義・注が同じファイルにある。英語グロス・意味領域・LXX 対応の欄は無い', n.ch === 929 && !bad.length, JSON.stringify(n) + (bad.length ? ' ' + bad.slice(0, 5) : ''));
  check('A 929章：「照合済み」と「下書き」の印が、BDB との照合の記録（checked.json）と一致し、「確認済み」とは出ない（#982）', !marks.length && n.ok > 0 && n.draft > 0 && n.ok + n.draft === n.se, `照合済み ${n.ok}・下書き ${n.draft} ${marks.slice(0, 5)}`);
  check('A 固有名詞・民族名の全用例に、同定の決定・候補・未決定のどれか1つがある（欠け・重複なし）', n.nm + n.nc + n.nu === JSON.parse(read('hebrew', 'names', 'stats.json')).tokens, `決定 ${n.nm}・候補 ${n.nc}・未決定 ${n.nu}`);
  {
    const s = Object.values(JSON.parse(read('hebrew', 'entry-undecided', 'data.json')).rows), k = (x) => s.filter((r) => r[1] === x).length;
    check('A 見出しごと未決定だった446件のすべてに、決定・候補・同定・対象外・未決定のどれかがある（#983）', s.length === 446 && k('S') + k('X') + k('I') + k('K') + k('U') === 446 && n.ue === k('K') + k('U') && n.ueCand === k('K') && n.nx === k('I'), `決定 ${k('S')}・候補 ${k('K')}・同定 ${k('I')}・対象外 ${k('X')}・未決定のまま ${k('U')}`);
  }
  check('A 929章：語が変換データと過不足なく一致（重複なし）', outWords.size === n.words && srcWords.size === n.words && [...srcWords].every((x) => outWords.has(x)), `${n.words}語`);
  check('A 全語の詳細に、英単語（英語グロス・日本語名の無い形態の値）が出ない', !latin.size, [...latin].slice(0, 8).join(' ') || 'なし');
}

(async () => {
  dataChecks();
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

  /* who：'owner'｜'member'（印は無いが判定が true＝#980）｜'other'（判定が false）｜'signedout'。data：配信データの差し替え（name → 文字列 | null） */
  async function open(url, who, o = {}) {
    const ctx = await browser.newContext({ viewport: o.viewport || PC });
    const log = { judge: 0, obj: [] }, canRead = who === 'owner' || who === 'member';
    if (o.store) await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, JSON.stringify(v)); }, o.store);
    if (who !== 'signedout') await signInContext(ctx);
    else await ctx.route(SB + '/**', (r) => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await ctx.route(SB + '/**', (route) => {
      const u = route.request().url(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fallback();
      const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers, body });
      if (/\/rpc\/has_red_edition_access$/.test(u)) { log.judge++; return json(200, String(canRead)); }
      if (/\/red_edition_access(\?|$)/.test(u)) { log.judge++; return json(200, who === 'owner' ? '[{"user_id":"owner"}]' : '[]'); }
      const m = /\/storage\/v1\/object\/red-edition\/([^?]+)/.exec(u);
      if (!m) return route.fallback();
      log.obj.push(m[1]);
      const body = canRead ? (o.data || object)(m[1]) : null;
      return body ? json(200, body) : json(400, '{"statusCode":"404","error":"not_found"}');
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    if (who === 'signedout') await page.waitForSelector('[data-gate-login]', { timeout: 30000 });
    else { await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }); await page.waitForTimeout(300); }
    return { ctx, page, log };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const READ = '.cmp-pane[data-idx="0"] ';
  const chips = (page) => page.$$eval(READ + '.red-w', (bs) => bs.map((b) => b.dataset.redW + b.textContent).join('\n'));
  const wantChips = (d, from = 0) => d.verses.filter((v) => v.v >= from).flatMap((v) => v.words).map((w) => [w.id, w.m.filter((m) => !m.e).map((m) => m.t).join('')]).filter((x) => x[1]).map((x) => x.join('')).join('\n');
  async function detail(page, id) {
    await page.click(`${READ}.red-w[data-red-w="${id}"]`);
    await page.waitForFunction((w) => document.querySelector(`.red-w.on[data-red-w="${w}"]`) && document.querySelector('.red-detail'), id);
    return page.$eval('.red-detail', (d) => {
      const dd = d.querySelector('[data-red-state]');
      return { state: dd.dataset.redState, sense: dd.innerText, at: d.querySelector('.red-d-at').textContent, draft: !!d.querySelector('[data-red-draft]'), nodict: d.querySelector('.red-nodict').textContent,
        gloss: [...d.querySelectorAll('[data-red-gloss]')].map((x) => [x.dataset.redGloss, x.textContent]), over: d.scrollWidth - d.clientWidth };
    });
  }
  const findWord = (d, f) => { for (const v of d.verses) for (const w of v.words) { const main = [...w.m].reverse().find((m) => !m.e && !/^S/.test(m.mo || '')); if (main && f(main, w)) return { w, main, v }; } return null; };

  const tasks = [];
  /* ───── B. 39書 ───── 章は各書の真ん中 */
  for (const b of Object.keys(BOOKS)) tasks.push(async () => {
    const c = Math.ceil(BOOKS[b] / 2), d = chapter(b, c);
    const { ctx, page, log } = await open(`/prep/${b}/${c}`, 'owner');
    const got = await chips(page), hit = findWord(d, (m) => m.se);
    const x = await detail(page, hit.w.id);
    check(`B ${b} ${c}章：取得はその章だけ・本文がデータと一致・語義の下書きが出る・エラー無し`,
      log.obj.join() === `${b}/${c}.json` && got === wantChips(d) && x.state === 'assigned' && x.sense.startsWith(d.senses[hit.main.se][0]) && x.draft && !page.errors.length,
      `${got.split('\n').length}語 ${x.sense.split('\n')[0]} ${page.errors.join(' / ')}`);
    await ctx.close();
  });
  /* ───── C. 語義の状態 ───── */
  tasks.push(async () => {
    const d = chapter('GEN', 1);
    const { ctx, page } = await open('/prep/GEN/1', 'owner');
    await shot(page, 'pc-gen-1');
    const check1 = async (page, ch, d, label, f, ok) => {
      const hit = findWord(d, f);
      const at = `C 創世記${ch}章 ${label}`;
      if (!hit) { check(at, false, '該当の語が無い'); return; }
      const x = await detail(page, hit.w.id);
      check(at, ok(x, hit.main), x.sense.replace(/\n/g, '／'));
      check(`${at}：グロスの欄は形態素ごとに、語義のラベル・未決定・対象外`, x.gloss.length === hit.w.m.length && x.gloss.every(([st, t], i) => { const m = hit.w.m[i]; return m.se ? st === 'assigned' && t === d.senses[m.se][0] + (d.senses[m.se][2] ? '' : '（下書き）') : m.ex ? st === 'excluded' && /^対象外/.test(t) : st === 'undecided' && (m.uc ? /^未決定候補/.test(t) && m.uc.every((k) => t.includes(d.senses[k][0])) : t === '未決定'); }), JSON.stringify(x.gloss));
      await shot(page, `pc-gen-${ch}-${x.state}`);
    };
    await check1(page, 1, d, '照合済み：ラベル・定義・「照合済み」の印と、その意味の注', (m) => m.se && d.senses[m.se][2], (x, m) => x.state === 'assigned' && x.sense.includes(d.senses[m.se][0]) && x.sense.includes('照合済み') && !x.sense.includes('下書き') && x.sense.includes(d.senses[m.se][1]) && /^「照合済み」は、語義の分け方を辞書（BDB）と照らし合わせたものです。この箇所への当てはめ.*下書きで、誤りを含みます。$/.test(x.nodict));
    check('C 出典に BDB（電子データの作成者とライセンス）が出る（#982）', /語義の照合：.*Brown-Driver-Briggs.*Open Scriptures.*CC BY 4\.0/.test(await page.$eval('.red-src', (e) => e.textContent)));
    {
      const noMark = (name) => { const o = JSON.parse(object(name)); for (const s of Object.values(o.senses)) s.length = 2; delete o.source.lexicon; return JSON.stringify(o); };
      const o = await open('/prep/GEN/1', 'member', { data: noMark }), y = await detail(o.page, findWord(d, (m) => m.se && d.senses[m.se][2]).w.id);
      check('C 照合の印の入っていない古い配信データ：すべて「下書き」で、これまでの注意書き', /下書き/.test(y.sense) && !/照合済み/.test(y.sense) && /^語義とグロスは下書きです。/.test(y.nodict) && !o.page.errors.length, y.sense.replace(/\n/g, '／'));
      await o.ctx.close();
    }
    await check1(page, 1, d, '用例の未決定：「未決定」と理由', (m) => m.un, (x) => x.state === 'undecided' && /^未決定\n.{8,}/.test(x.sense));
    const g4 = await open('/prep/GEN/4', 'owner');   /* 1章には固有名詞が無い */
    const d4 = chapter('GEN', 4);
    await check1(g4.page, 4, d4, '照合できていない語義：ラベル・定義・「下書き」の印', (m) => m.se && !d4.senses[m.se][2], (x, m) => x.state === 'assigned' && x.sense.includes(d4.senses[m.se][0]) && x.sense.includes('下書き') && !x.sense.includes('照合済み') && x.sense.includes(d4.senses[m.se][1]));
    await check1(g4.page, 4, chapter('GEN', 4), '対象外：固有名詞', (m) => m.ex === 'Np', (x) => x.state === 'excluded' && /^対象外（固有名詞）/.test(x.sense));
    await g4.ctx.close();
    await ctx.close();
  });
  tasks.push(async () => {
    const d = chapter('DAN', 2), e = [...Array(12)].map((_, i) => i + 1).concat([]).map((c) => ['DAN', c]).concat([...Array(34)].map((_, i) => ['JOB', i + 1]));
    const at = e.map(([b, c]) => ({ b, c, hit: findWord(chapter(b, c), (m) => m.ue) })).find((x) => x.hit);
    const { ctx, page } = await open(`/prep/${at.b}/${at.c}`, 'owner');
    const x = await detail(page, at.hit.w.id), note = chapter(at.b, at.c).notes[at.hit.main.ue];
    check(`C 見出しごとの未決定（${at.b} ${at.c}章）：「未決定」と、目録の注`, x.state === 'undecided' && x.sense.includes(note[1]), x.sense.replace(/\n/g, '／'));
    await ctx.close();
    const a = await open('/prep/DAN/2', 'owner');
    const v = findWord(d, (m) => m.se && m.st === 'peal');
    const y = await detail(a.page, v.w.id);
    check('C アラム語（ダニエル書2章）：語義と、語幹の日本語名（ペアル）が出る', y.state === 'assigned' && /ペアル/.test(await a.page.$eval('.red-detail', (s) => s.textContent)), y.sense.replace(/\n/g, '／'));
    await a.ctx.close();
  });
  /* ───── H. 未決定の候補（#979） ───── */
  for (const [dev, viewport] of [['pc', PC], ['phone', PHONE]]) tasks.push(async () => {
    const find = (f) => { for (const b of ['DEU', 'GEN', 'PSA', 'JOB']) for (let c = 1; c <= BOOKS[b]; c++) { const d = chapter(b, c), hit = findWord(d, f); if (hit) return { b, c, d, hit }; } return null; };
    const pre = (f) => { for (let c = 1; c <= 50; c++) { const d = chapter('GEN', c); for (const v of d.verses) for (const w of v.words) { const m = w.m[0]; if (w.m.length > 1 && f(m)) return { b: 'GEN', c, d, hit: { w, main: m, v } }; } } return null; };
    const cases = [['合った条件', find((m) => m.ub === 'c'), 1], ['絞った候補', find((m) => m.ub === 'e' && m.uc.length >= 3), 1], ['全語義', find((m) => m.ub === 'a' && m.uc.length >= 2), 1], ['候補が一つ', find((m) => m.ub === '1'), 1], ['接頭辞の全語義（畳む）', pre((m) => m.ub === 'a' && m.uc.length > 4), 0]];
    for (const [label, x, isMain] of cases) {
      const at = `H ${dev} ${label}`;
      if (!x) { check(at, false, '該当の語が無い'); continue; }
      const { ctx, page } = await open(`/prep/${x.b}/${x.c}`, 'owner', { viewport });
      await detail(page, x.hit.w.id);
      const want = x.hit.main.uc.map((k) => x.d.senses[k]);
      const got = await page.$eval('.red-detail', (el) => {
        const cs = (n) => n && getComputedStyle(n), dd = el.querySelector('[data-red-state]');
        return { text: dd.innerText, cands: [...dd.querySelectorAll('.red-cand')].map((li) => [li.querySelector('.red-tag').textContent, li.querySelector('.red-cand-l').textContent, li.querySelector('.red-def').textContent]), decided: dd.querySelectorAll('.red-sense').length,
          dashed: [...dd.querySelectorAll('.red-cand')].every((li) => cs(li).borderTopStyle === 'dashed' && cs(li.querySelector('.red-cand-l')).fontWeight === '400'), folds: [...el.querySelectorAll('.red-cand-d')].map((f) => [f.open, f.querySelectorAll('li').length]),
          over: el.scrollWidth - el.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
      });
      if (isMain) check(`${at}（${x.b} ${x.c}章）：候補のラベルと定義がデータと一致し、「決まった語義ではありません」と言い、決定済みの見た目（太字）を使わない`,
        got.cands.length === want.length && got.cands.every((c, i) => c[0] === '候補' && c[1] === want[i][0] && c[2] === want[i][1]) && !got.decided && got.dashed && /決まった語義では/.test(got.text), got.cands.map((c) => c[1]).join('／'));
      else {
        check(`${at}（${x.b} ${x.c}章）：グロスの欄で閉じていて、開くと全部出る`, got.folds.length >= 1 && got.folds[0][0] === false && got.folds[0][1] === want.length, JSON.stringify(got.folds));
        await page.click('.red-cand-d summary');
      }
      const w = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelector('.red-detail').scrollWidth - document.querySelector('.red-detail').clientWidth]);
      check(`${at}：横にはみ出さない・エラー無し`, w[0] <= 0 && w[1] <= 0 && !page.errors.length, JSON.stringify(w));
      if (SHOTS) { await page.$eval('.red-detail', (e) => e.scrollIntoView({ block: 'start' })); await shot(page, `cand-${dev}-${cases.findIndex((c) => c[0] === label)}`); }
      await ctx.close();
    }
  });
  tasks.push(async () => {   /* 画面だけ先に新しくなったとき（候補の無い #975 のデータ） */
    const old = (name) => { const d = JSON.parse(object(name)); for (const v of d.verses) for (const w of v.words) for (const m of w.m) { delete m.uc; delete m.ub; } return JSON.stringify(d); };
    const { ctx, page } = await open('/prep/GEN/1', 'owner', { data: old });
    const x = await detail(page, findWord(chapter('GEN', 1), (m) => m.un).w.id);
    check('H 候補の無いデータ（配置の前）：これまでどおり「未決定」と理由だけ', x.state === 'undecided' && /^未決定\n.{8,}/.test(x.sense) && !/候補/.test(x.sense) && x.gloss.filter((g) => g[0] === 'undecided').every((g) => g[1] === '未決定') && !page.errors.length, x.sense.replace(/\n/g, '／'));
    await ctx.close();
  });
  /* ───── D. 節番号 ───── */
  const heads = (page, sel) => page.$$eval(sel, (ps) => ps.map((p) => ({ v: p.dataset.v, no: (p.querySelector('.red-vn') || {}).textContent || '', btn: !!p.querySelector('.red-vj') })));
  tasks.push(async () => {
    const { ctx, page } = await open('/prep/PSA/51', 'owner');
    const h = await heads(page, READ + '.red-v'), n = chapter('PSA', 51).verses.length;
    check('D 詩篇51篇：1節の前に表題（ヘブライ語 51:1–2。番号は押せない）、1節＝ヘブライ語 51:3', h.length === n && h[0].no === '表題［ヘブライ語 51:1–2］' && !h[0].btn && h[1].no === '1［ヘブライ語 51:3］' && h[1].btn, JSON.stringify(h.slice(0, 2)));
    const c = await page.$$eval('.cmp-pane[data-unit="otcmp"] .cmp-heb-row', (rs) => rs.map((r) => [r.dataset.v, r.querySelectorAll('.red-v').length]));   /* 語を押すと右の面が辞書に替わるので、その前に見る */
    const x = await detail(page, chapter('PSA', 51).verses[0].words[0].id);
    check('D 詩篇51篇：表題の語の詳細の箇所は「51 表題」', /^51 表題/.test(x.at), x.at);
    check('D 詩篇51篇：比較の面では、1節の行の先頭に表題が入る', c.length > 1 && (c[0][0] === '1' && c[0][1] === 2 && c.slice(1).every((r) => r[1] === 1)), JSON.stringify(c.slice(0, 3)));
    await shot(page, 'pc-psa-51');
    await ctx.close();
    const p = await open('/prep/PSA/51/3-5', 'owner');
    check('D 詩篇51:3–5：途中から開いたときは表題を出さない', (await heads(p.page, READ + '.red-v')).map((x2) => x2.v).join() === '3,4,5');
    await p.ctx.close();
  });
  tasks.push(async () => {
    const { ctx, page } = await open('/prep/NUM/15', 'owner');
    const h = (await heads(page, READ + '.red-v')).find((x) => x.v === '4');
    const c = await page.$$eval('.cmp-pane[data-unit="otcmp"] .cmp-heb-row', (rs) => rs.map((r) => [r.dataset.v, [...r.querySelectorAll('.red-v')].map((x) => x.dataset.v).join()]));
    check('D 民数記15:4（口語訳は5節にまとめている）：読む面に番号つきで出る（押せない）', h && h.no === '4' && !h.btn, JSON.stringify(h));
    const all = c.flatMap((r) => r[1].split(','));
    check('D 民数記15章：比較の面でも4節のヘブライ語が失われず、5節の行に入る', c.length && (c.find((r) => r[0] === '5') || [])[1] === '4,5' && all.length === chapter('NUM', 15).verses.length, JSON.stringify(c.slice(2, 6)));
    await ctx.close();
    const k = await open('/prep/NUM/26/1-4', 'owner');
    check('D 民数記26:1：ヘブライ語の2節（章またぎ）に当たる節は範囲で示す', (await heads(k.page, READ + '.red-v'))[0].no === '1［ヘブライ語 25:19–26:1］');
    await k.ctx.close();
  });
  /* ───── E. 本人以外 ───── */
  tasks.push(async () => {
    for (const u of ['/prep/GEN/1', '/prep/PSA/51', '/prep/MAL/4']) {
      const { ctx, page, log } = await open(u, 'other');
      check(`E ほかのアカウント ${u}：ヘブライ語・選択肢・データの取得が無く、本文は口語訳`, !(await page.$('.red-text, .red-w')) && !log.obj.length && !/ヘブライ語を|"heb"/.test(await page.$eval('.cmp-pane .cmp-pane-h', (x) => x.innerHTML)) && !!(await page.$(READ + '.cmp-ot-tr, ' + READ + '[data-code="JA1955"]')), JSON.stringify(log));
      await ctx.close();
    }
    const { ctx, page, log } = await open('/prep/GEN/1', 'signedout');
    check('E 未ログイン /prep/GEN/1：ログインの案内だけ。判定もデータの取得も無い', !log.judge && !log.obj.length && !(await page.$('.red-w')), JSON.stringify(log));
    await ctx.close();
  });
  tasks.push(async () => {
    for (const viewport of [PC, PHONE]) {
      const at = viewport === PC ? 'PC' : 'スマホ幅', d = chapter('GEN', 1);
      const { ctx, page, log } = await open('/prep/GEN/1', 'member', { viewport });
      check(`E ${at} 印の無い FishGate の利用者：本文がデータと一致し、その章だけを取りに行く`, (await chips(page)) === wantChips(d) && log.obj.join() === 'GEN/1.json' && log.judge === 1, JSON.stringify(log));
      const a = findWord(d, (m) => m.se), x = await detail(page, a.w.id);
      check(`E ${at} 印の無い FishGate の利用者：決定済みの語義に「照合済み」か「下書き」と注意書きが付き、「候補」は付かない`, x.state === 'assigned' && x.draft && x.sense.includes(d.senses[a.main.se][2] ? '照合済み' : '下書き') && !/候補/.test(x.sense), x.sense.replace(/\n/g, '／'));
      await shot(page, `${viewport === PC ? 'pc' : 'phone'}-member-gen-1-assigned`);
      if (viewport === PHONE) { await ctx.close(); continue; }
      const u = findWord(d, (m) => m.uc), y = await detail(page, u.w.id);
      const look = await page.$eval('.red-detail', (e) => ({ cand: e.querySelectorAll('dd[data-red-state] .red-cand .red-tag.is-cand').length, decided: e.querySelectorAll('dd[data-red-state] .red-sense').length }));
      check(`E ${at} 印の無い FishGate の利用者：未決定の語は「未決定」と「候補」の印で、決定済みの見た目は使わない`, y.state === 'undecided' && y.draft && look.cand === u.main.uc.length && look.decided === 0, JSON.stringify(look));
      await shot(page, 'pc-member-gen-1-candidates');
      check(`E ${at} 印の無い FishGate の利用者：ページのエラーが無い`, !page.errors.length, page.errors.join(' / '));
      await ctx.close();
    }
  });
  /* ───── I. 固有名詞・民族名の同定（#981） ───── */
  for (const [dev, viewport] of [['pc', PC], ['phone', PHONE]]) tasks.push(async () => {
    const find = (bs, f) => { for (const b of bs) for (let c = 1; c <= BOOKS[b]; c++) { const d = chapter(b, c), hit = findWord(d, f); if (hit) return { b, c, d, hit }; } return null; };
    const cases = [['決まった同定（固有名詞）', find(['GEN'], (m) => m.nm && m.ex === 'Np'), 'named'], ['決まった同定（民族名）', find(['GEN'], (m) => m.nm && m.ex === 'Ng'), 'named'],
      ['候補', find(['NEH'], (m) => m.nc), 'undecided'], ['候補の無い未決定', find(['DEU', 'HOS'], (m) => m.nu && !m.nc), 'undecided']];
    for (const [label, at, want] of cases) {
      const { ctx, page } = await open(`/prep/${at.b}/${at.c}`, 'member', { viewport });
      await detail(page, at.hit.w.id);
      const x = await page.$eval('.red-detail', (d) => { const dd = d.querySelectorAll('[data-red-name]'); return { n: dd.length, state: dd[0] && dd[0].dataset.redName, dt: dd[0] && dd[0].previousElementSibling.textContent, text: dd[0] && dd[0].innerText,
        cands: dd[0] ? dd[0].querySelectorAll('.red-cand .is-cand').length : 0, decided: dd[0] ? dd[0].querySelectorAll('.red-sense').length : 0, sense: d.querySelector('[data-red-state]').dataset.redState, line: d.querySelector('[data-red-draft]').textContent, over: d.scrollWidth - d.clientWidth }; });
      const m = at.hit.main, v = m.nm && at.d.names[m.nm];
      const ok = x.n === 1 && x.state === want && x.dt === '同定' && x.sense === 'excluded' && /固有名詞の同定/.test(x.line) && x.over <= 0 && !page.errors.length
        && (m.nm ? x.text.includes(v[3]) && /下書き/.test(x.text) && x.decided === ((v[1].length || v[2].length) ? 1 : 0) && (v[1].length ? x.text.startsWith(v[1].join('・')) : true) && !x.cands
          : /^未決定/.test(x.text) && x.cands === (m.nc || []).length && !x.decided);
      check(`I ${dev} ${at.b} ${at.c}章 ${label}：「同定」の欄が1つだけ出て、下書き・候補・未決定が見分けられる`, ok, x.text && x.text.replace(/\n/g, '／').slice(0, 160));
      await page.$eval('.red-detail', (d) => d.scrollIntoView({ block: 'start' }));
      await shot(page, `${dev}-name-${cases.findIndex((c) => c[0] === label) + 1}-${at.b.toLowerCase()}-${at.c}`);
      await ctx.close();
    }
    if (dev === 'phone') return;
    const d = chapter('GEN', 1), plain = await open('/prep/GEN/1', 'member');
    await detail(plain.page, findWord(d, (m) => m.se).w.id);
    check('I 固有名詞でない語には「同定」の欄が出ない', !(await plain.page.$('[data-red-name]')));
    await plain.ctx.close();
    const noNames = (name) => { const o = JSON.parse(object(name)); delete o.names; delete o.source.names; for (const v of o.verses) for (const w of v.words) for (const m of w.m) for (const k of ['nm', 'nc', 'nu']) delete m[k]; return JSON.stringify(o); };
    const old = await open('/prep/GEN/4', 'member', { data: noNames }), y = await detail(old.page, findWord(chapter('GEN', 4), (m) => m.nm).w.id);
    check('I 同定の入っていない古い配信データ：欄を出さず、これまでの「対象外（固有名詞）」のまま', !(await old.page.$('[data-red-name]')) && /^対象外（固有名詞）/.test(y.sense) && /^語義とグロスは下書きです。/.test(y.nodict) && !old.page.errors.length, y.nodict);
    await old.ctx.close();
  });
  /* ───── J. 見出しごと未決定だった語（#983） ───── */
  for (const [dev, viewport] of [['pc', PC], ['phone', PHONE]]) tasks.push(async () => {
    const find = (bs, f) => { for (const b of bs) for (let c = 1; c <= BOOKS[b]; c++) { const d = chapter(b, c), hit = findWord(d, f); if (hit) return { b, c, d, hit }; } return null; };
    const look = (page) => page.$eval('.red-detail', (d) => { const s = d.querySelector('[data-red-state]'), i = d.querySelectorAll('[data-red-name]'); return { state: s.dataset.redState, sense: s.innerText, cands: [...s.querySelectorAll('.red-cand-l')].map((e) => e.textContent), decided: s.querySelectorAll('.red-sense').length,
      names: i.length, name: i[0] ? i[0].innerText : '', nameState: i[0] ? i[0].dataset.redName : '', nameCands: i[0] ? i[0].querySelectorAll('.red-cand .is-cand').length : 0, over: d.scrollWidth - d.clientWidth, gloss: d.querySelector('.red-d-ms').innerText }; });
    const cases = [['読みの分かれの候補', find(['JOB', 'PSA'], (m) => m.ue && m.uc && !m.nc && m.uc.some((k) => /^r/.test(k)))], ['語義と名の候補', find(['ZEP', 'JER'], (m) => m.ue && m.nc)], ['固有名の一部', find(['GEN'], (m) => m.ex === 'Nx')]];
    for (const [label, at] of cases) {
      const { ctx, page } = await open(`/prep/${at.b}/${at.c}`, 'member', { viewport });
      await detail(page, at.hit.w.id);
      const x = await look(page), m = at.hit.main;
      const ok = x.over <= 0 && !page.errors.length && (m.ue
        ? x.state === 'undecided' && !x.decided && x.sense.includes(at.d.notes[m.ue][1]) && x.cands.join() === (m.uc || []).map((k) => at.d.senses[k][0]).join() && x.names === (m.nc ? 1 : 0) && x.nameCands === (m.nc || []).length
        : x.state === 'excluded' && /^対象外（固有名の一部）/.test(x.sense) && x.names === 1 && x.nameState === 'named' && x.name.includes(at.d.names[m.nm][3]) && /下書き/.test(x.name));
      check(`J ${dev} ${at.b} ${at.c}章 ${label}：候補・同定・理由が出て、決まったものに見えない`, ok, `${x.sense}／${x.name}`.replace(/\n/g, '／').slice(0, 220));
      await page.$eval('.red-detail', (d) => d.scrollIntoView({ block: 'start' }));
      await shot(page, `${dev}-entry-${cases.findIndex((c) => c[0] === label) + 1}-${at.b.toLowerCase()}-${at.c}`);
      await ctx.close();
    }
    const d = chapter('ECC', 5), w = d.verses.flatMap((v) => v.words).find((y) => y.m.some((m, i) => m.ue && i < y.m.length - 1)), { ctx, page } = await open('/prep/ECC/5', 'member', { viewport });
    await detail(page, w.id);
    const x = await look(page);
    check(`J ${dev} ECC 5章 語の本体でない形態素：内訳の表に候補と理由が出る`, w.m.filter((m) => m.ue).every((m) => x.gloss.includes(d.notes[m.ue][1]) || x.sense.includes(d.notes[m.ue][1])) && x.over <= 0 && !page.errors.length);
    await ctx.close();
    if (dev === 'phone') return;
    const at = cases[0][1], old = await open(`/prep/${at.b}/${at.c}`, 'member', { data: (name) => { const o = JSON.parse(object(name)); for (const v of o.verses) for (const q of v.words) for (const m of q.m) if (m.ue) { delete m.uc; delete m.nc; delete m.nu; } return JSON.stringify(o); } });
    await detail(old.page, at.hit.w.id);
    const y = await look(old.page);
    check('J 候補の入っていない古い配信データ：これまでどおり「未決定」と理由・注', y.state === 'undecided' && !y.cands.length && !y.names && y.sense.includes(at.d.notes[at.hit.main.ue][1]) && !old.page.errors.length, y.sense.replace(/\n/g, '／'));
    await old.ctx.close();
  });
  /* ───── F. 配置の前後 ───── */
  tasks.push(async () => {
    const old = (name) => { const d = JSON.parse(object(name)); delete d.draft; delete d.senses; delete d.notes; for (const v of d.verses) { delete v.hs; for (const w of v.words) for (const m of w.m) for (const k of ['se', 'un', 'ue', 'ex']) delete m[k]; } return JSON.stringify(d); };
    const { ctx, page } = await open('/prep/DEU/6', 'owner', { data: old });
    const x = await detail(page, chapter('DEU', 6).verses[3].words[3].id);
    check('F 語義の無い古い申命記のデータ：これまでの表示（「旧約の語義はまだありません」「未割り当て」）のまま', x.state === 'unassigned' && x.nodict === '旧約の語義はまだありません' && !x.gloss.length && !page.errors.length, JSON.stringify(x));
    await ctx.close();
    const g = await open('/prep/GEN/1', 'owner', { data: () => null });
    check('F データがまだ無い書：失敗の文を出し、画面は壊れない', /ヘブライ語本文を読み込めませんでした/.test(await g.page.$eval('main', (m) => m.textContent)) && !g.page.errors.length);
    await g.ctx.close();
  });
  /* ───── G. スマホ幅 ───── */
  tasks.push(async () => {
    for (const [b, c] of [['GEN', 1], ['PSA', 51], ['DAN', 2]]) {
      const { ctx, page } = await open(`/prep/${b}/${c}`, 'owner', { viewport: PHONE });
      const wide = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const same = (await chips(page)) === wantChips(chapter(b, c)), w0 = await wide();
      await shot(page, `phone-${b.toLowerCase()}-${c}`);
      const x = await detail(page, findWord(chapter(b, c), (m, w) => m.se && w.m.length >= 3).w.id);
      check(`G スマホ幅 ${b} ${c}：本文がデータと一致し、本文・詳細とも横にはみ出さない`, same && w0 <= 0 && (await wide()) <= 0 && x.over <= 0, JSON.stringify({ w0, over: x.over }));
      await shot(page, `phone-${b.toLowerCase()}-${c}-detail`);
      await ctx.close();
    }
  });

  let next = 0;
  await Promise.all(Array.from({ length: 5 }, async () => { while (next < tasks.length) { const i = next++; try { await tasks[i](); } catch (e) { check(`実行の途中で止まった（${i}）`, false, e.message.split('\n')[0]); } } }));
  await browser.close();
  srv.close();
  const bad = results.filter((x) => !x).length;
  console.log(bad ? `\nFAIL ${bad}/${results.length}` : `\nALL PASS（${results.length} 項目）`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
