#!/usr/bin/env node
/**
 * verify-pdf-page.cjs — /pdf（キュー #438）のブラウザ検証と計測
 *
 * public/ を静的サーバーで配信し（本番の _redirects の書き換えと _headers のヘッダー〈CSP・X-Frame-Options〉を再現）、
 * ヘッドレス Chromium で /pdf?url=… を開いて冊子を作らせる。確かめること：
 *   1. 冊子の HTML（プレビューの iframe の srcdoc）が、Node の組版部品（scripts/build-booklet.cjs --print-view）と同じ
 *      （範囲：ROM 1:1・ROM 1、検索：羊飼い・G4412 はサンプルの hits.json から組んだもの）。生成日は比較のため置き換える
 *   2. 印刷する HTML（#483 以降は明示的なページ組）を Chromium で印刷した PDF のページ数（段組の HTML の印刷も同じページ数か。
 *      ページ組は枠の数＝測定のページ数＝印刷ページ数で、段組の要素を使わず、段の帯は箇所・検索だけ）。#482 後の値は（#482 の本文ブロック・代表例の口語訳を足した後の実測：
 *      ROM 1:1＝2、MAT 11:28＝2、ROM 1＝40（文ごとの本文ブロック＋項目の繰り返し。#619 で候補の箇所が各候補の語義に載り 41）、羊飼い＝1、G4412＝3、λόγος＝2、κατά＝2）。
 *      ローカルの Noto 書体を使わない場合（自前配信の書体だけ）のページ数も測る
 *   3. 受け付けない URL で、理由と案内が出る
 *   4. 検索画面を開いても UI 言語（localStorage の app_lang）が変わらない
 *   5. 生成時間・取得ファイル数・転送量（未圧縮の文字数）
 *   7. 代表例（#445）：単語・直接入力・検索の冊子は全文の語義ごとに代表例が1つ（語義ブロックの数＝代表例の数）、箇所の冊子には付かない
 *   6. 直接入力（#440：ギリシャ語の単語・Strong 番号、#444：文字で打った箇所・日本語の単語）の冊子が、URL・Node の組版部品と同じ／理由が出る
 *
 * 実行：node tests/browser/verify-pdf-page.cjs [--out <dir>]（PDF・HTML・計測 JSON を書く。既定は一時ディレクトリ）
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const args = process.argv.slice(2);
/* --net <Mbps>,<遅延ms>：本番に近い条件での計測（サーバーが gzip で返し、Chromium の回線を絞る） */
const NET = args.includes('--net') ? args[args.indexOf('--net') + 1].split(',').map(Number) : null;
const zlib = require('zlib');
const OUT = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-page-'));
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.tsv': 'text/tab-separated-values; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/* ───────── 本番の _headers / _redirects の再現（このテストに要る範囲：パスのワイルドカード、! による削除） ───────── */
function parseHeaders() {
  const rules = [];
  let cur = null;
  for (const line of fs.readFileSync(path.join(PUB, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), set: [], del: [] }; rules.push(cur); continue; }
    const t = line.trim();
    if (t.startsWith('!')) cur.del.push(t.slice(1).trim().toLowerCase());
    else { const i = t.indexOf(':'); cur.set.push([t.slice(0, i).trim(), t.slice(i + 1).trim()]); }
  }
  return rules;
}
const HEADER_RULES = parseHeaders();
/* * は任意の文字列（splat）、:名前 は1つのパスの区切り（placeholder。Cloudflare Pages の _redirects と同じ。#643） */
const matchPath = (pat, p) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+') + '$').test(p);
function headersFor(p) {
  const h = new Map();
  for (const r of HEADER_RULES) {
    if (!matchPath(r.path, p)) continue;
    for (const d of r.del) h.delete(d);
    for (const [k, v] of r.set) h.set(k.toLowerCase(), [k, v]);
  }
  return [...h.values()];
}
/* 本番（Cloudflare Pages）の配信の再現（このテストに要る範囲）
   1. 実在するファイルへのリクエストはそのまま返す。ただし .html の実ファイル名で来たものは、拡張子なしの URL へ 308 で正規化する
      （/pdf-page.html → /pdf-page、/index.html → /）。
   2. それ以外（/pdf のような拡張子なしの URL を含む）は _redirects の規則を上から順に当てる（最初に当たったものだけ）。
      本番では末尾の「/* /index.html 200」が /pdf の .html 補完より先に効く（#438 の本番確認、#1079）。
   3. 書き換え先（200）が拡張子なしなら <名前>.html を返す（/search → /search-tool、/pdf → /pdf-page）。
      書き換え先が .html の実ファイル名なら、1 と同じ正規化の 308 が書き換えの結果として返る（/pdf → /pdf.html → 308 /pdf → … のループ。
      本番で観測、#1079 で予告した失敗パターン）。例外：catch-all の /index.html は本番で 200 で配信されている（アプリの全 URL）ので、
      再現でもそのまま返す〈本番の挙動から推定。INFERRED〉。 */
function parseRedirects() {
  return fs.readFileSync(path.join(PUB, '_redirects'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [from, to, code] = l.split(/\s+/); return { from, to, code }; });
}
const REDIRECTS = parseRedirects();
const isFile = (rel) => { const f = path.join(PUB, rel); return f.startsWith(PUB) && fs.existsSync(f) && fs.statSync(f).isFile(); };
const stripHtml = (rel) => (rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel.replace(/\.html$/, ''));
/* → { file } で 200、{ location } で 308、{} で 404 */
function resolvePath(p) {
  if (isFile(p)) return p.endsWith('.html') ? { location: stripHtml(p) } : { file: p };
  for (const r of REDIRECTS) {
    if (!matchPath(r.from, p)) continue;
    const t = r.to;
    if (t.endsWith('.html')) {
      if (t === '/index.html' && isFile(t)) return { file: t };
      return { location: stripHtml(t) };
    }
    if (isFile(t)) return { file: t };
    if (isFile(t + '.html')) return { file: t + '.html' };
    return {};
  }
  return {};
}
function serve() {
  const srv = http.createServer((req, res) => {
    const reqPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const rv = resolvePath(reqPath);
    if (rv.location) { const q = new URL(req.url, 'http://x').search; res.writeHead(308, { Location: rv.location + q }); res.end(); return; }
    if (!rv.file) { res.writeHead(404); res.end(); return; }
    const f = path.join(PUB, rv.file);
    const hs = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
    for (const [k, v] of headersFor(reqPath)) hs[k] = v;
    if (NET && /gzip/.test(req.headers['accept-encoding'] || '') && /\.(json|js|css|html|tsv)$/.test(f)) {
      hs['Content-Encoding'] = 'gzip';
      res.writeHead(200, hs);
      res.end(zlib.gzipSync(fs.readFileSync(f), { level: 6 }));
      return;
    }
    res.writeHead(200, hs);
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

let fail = 0;
const results = [];
const ok = (cond, label, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) fail++; results.push({ pass: !!cond, label, ...(extra || {}) }); };
/* #445：代表例の数。ex：true なら全文の語義（<span class="sn">）ごとに1つ、false なら0。
   NTSDB 0.5.0（#619）：代表例は確定した用例（単一の割り当て）だけから選ぶので、確定した用例が新約に無い語義（候補としてだけ
   現れる語義）には代表例が無い。全文の語義ごとに「確定した用例がある ⇔ 代表例が1つ」を確かめる（check-booklet-parity と同じ） */
const SENSE_MAP_VALUES = Object.values(JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/igsd/sense-map-gi.json'), 'utf8')));
const SETTLED = new Set(SENSE_MAP_VALUES.filter((v) => !String(v).includes('|')));
/* #637：候補（複数割り振り「G…:1|2」）として現れる語義。確定した用例が無くこれにだけ入る語義には「候補として現れる箇所」が1つ付く */
const CANDIDATE = new Set();
for (const v of SENSE_MAP_VALUES) { const [st, ids] = String(v).split(':'); if (ids && ids.includes('|')) for (const id of ids.split('|')) CANDIDATE.add(`${st}:${id}`); }
const exCount = (html) => {
  const c = { sn: (html.match(/<span class="sn">/g) || []).length, ex: (html.match(/<p class="ex">/g) || []).length, settled: 0, mismatch: [] };
  for (const ent of html.split('<div class="hw">').slice(1)) {
    const st = (/<span class="meta">(G\d+[a-z]?)/.exec(ent) || [])[1];
    for (const blk of ent.split('<div class="cs">').slice(1)) {
      const sid = (/<span class="sn">([^<]+)<\/span>/.exec(blk) || [])[1];
      if (!sid) continue;
      const settled = SETTLED.has(`${st}:${sid}`);
      const candOnly = !settled && CANDIDATE.has(`${st}:${sid}`);
      if (settled || candOnly) c.settled++;
      const label = (/<p class="ex"><span class="k">([^<]+)<\/span>/.exec(blk) || [])[1];
      const n = (blk.match(/<p class="ex">/g) || []).length;
      if (n !== (settled || candOnly ? 1 : 0) || (settled && label !== '代表例') || (candOnly && label !== '候補として現れる箇所')) c.mismatch.push(`${st}:${sid}`);
    }
  }
  return c;
};
const exOk = (html, want) => { const c = exCount(html); return want ? c.sn > 0 && c.ex === c.settled && !c.mismatch.length : c.ex === 0 && !/\.ex \{/.test(html); };
const exLabel = (html, want) => { const c = exCount(html); return want ? `代表例：全文の語義 ${c.sn}（例のある語義 ${c.settled}）・代表例 ${c.ex}${c.mismatch.length ? '（不一致：' + c.mismatch.slice(0, 5).join(', ') + '）' : ''}` : `代表例なし（${c.ex}）`; };
const normDate = (s) => s.replace(/<dt>生成日<\/dt><dd>\d{4}-\d{2}-\d{2}<\/dd>/, '<dt>生成日</dt><dd>DATE</dd>');

/* #483：明示的なページ組の形を印刷メディアで調べる（枠の数・段組の要素の数・段の帯の数・枠の下端を越える帯の数） */
async function pagedShape(browser, html) {
  const pg = await browser.newPage();
  await pg.setContent(html);
  await pg.emulateMedia({ media: 'print' });
  try { await pg.evaluate(() => document.fonts.ready); } catch (_) { /* noop */ }
  const r = await pg.evaluate(() => {
    const frames = [...document.querySelectorAll('body > .pg')];
    let overflow = 0;
    for (const f of frames) {
      const fb = f.getBoundingClientRect().bottom;
      /* 文字が枠の下端を越える帯（項目の下の空きや罫線が本文領域の下端に掛かるのは段組の印刷でも同じなので数えない。
         段・ページをまたぐ塊の窓〈.sp〉で隠れた文字も数えない） */
      for (const b of f.querySelectorAll(':scope > .bd')) {
        const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        let over = false;
        for (let n = tw.nextNode(); n && !over; n = tw.nextNode()) {
          if (!n.textContent.trim()) continue;
          const sp = n.parentElement.closest('.sp');
          const clip = sp ? sp.getBoundingClientRect() : null;
          const rg = document.createRange(); rg.selectNodeContents(n);
          for (const r of rg.getClientRects()) {
            if (clip && (r.bottom <= clip.top + 0.5 || r.top >= clip.bottom - 0.5)) continue;
            if (r.bottom > fb + 1) { over = true; break; }
          }
        }
        if (over) overflow++;
      }
    }
    return {
      frames: frames.length,
      multicol: [...document.querySelectorAll('body *')].filter((e) => parseInt(getComputedStyle(e).columnCount, 10) > 1).length,
      cols: document.querySelectorAll('.pg > .bd.col').length, overflow,
    };
  });
  await pg.close();
  return r;
}

/* 同じ HTML を Chromium で印刷してページ数を数える（ブラウザの「印刷 → PDF に保存」と同じ印刷経路：CSS の @page と柱） */
async function printPages(browser, html, base, file, { noLocalFonts = false } = {}) {
  let h = html;
  if (noLocalFonts) {
    /* ローカルに Noto が無い環境の再現：local() と和文書体の名前を存在しない名前にし、自前配信の書体（url()）だけで組ませる */
    h = h.replace(/local\("[^"]*"\),\s*/g, '').replace(/src: local\("[^"]*"\)(?:, local\("[^"]*"\))*;/g, 'src: local("__none__");')
      .replace(/"Noto Serif CJK JP", "Noto Serif JP"/g, '"__noCJK__", "Noto Serif JP"');
  }
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route(base + '/__booklet__', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: h }));
  await page.goto(base + '/__booklet__', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: 'print' });
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + ' ' + f.weight + ' ' + f.style));
  await page.pdf({ path: file, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await ctx.close();
  const buf = fs.readFileSync(file);
  return { pages: (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, kb: Math.round(buf.length / 1024), fonts: [...new Set(fonts.map((x) => x.split(' ')[0]))] };
}

function nodeBooklet(argv, id) {
  const out = path.join(OUT, 'node-' + id);
  execFileSync('node', [path.join(ROOT, 'scripts/build-booklet.cjs'), ...argv, '--out', out, '--date', '2026-11-28', '--print-view'], { cwd: ROOT });
  /* Node 版の書体の URL は file://…/public/ なので、ブラウザ版（/）にそろえて比べる */
  return fs.readFileSync(out + '.html', 'utf8').split('file://' + PUB + '/').join('/');
}

async function runPdf(browser, base, url, { expectError = false, timeout = 240000, choose = null } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  if (NET) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: NET[1], downloadThroughput: NET[0] * 1e6 / 8, uploadThroughput: NET[0] * 1e6 / 8 });
  }
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused|X-Frame-Options/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  await page.goto(base + '/');
  await page.evaluate(() => { try { localStorage.setItem('app_lang', 'en'); } catch (_) { /* noop */ } });
  const t0 = Date.now();
  await page.goto(base + '/pdf?url=' + encodeURIComponent(url), { waitUntil: 'load' });
  if ((await page.title()) !== 'Make PDF（Passage Dictionary File）') throw new Error(`/pdf がMake PDF のページを返さない（タイトル「${await page.title()}」）`);
  const settled = () => !!window.__pdfMetrics || !document.getElementById('pdf-error').hidden || !document.getElementById('pdf-choices').hidden;
  await page.waitForFunction(settled, null, { timeout, polling: 250 });
  /* #440：活用形の候補ボタン。choose があれば、その見出し語のボタンを押して生成まで待つ */
  const choices = await page.evaluate(() => (document.getElementById('pdf-choices').hidden ? null : {
    why: document.getElementById('pdf-choices-why').textContent,
    buttons: [...document.querySelectorAll('#pdf-choices-list button')].map((b) => ({ lemma: b.firstChild.textContent, label: b.textContent })),
  }));
  if (choices && choose) {
    await page.locator('#pdf-choices-list button', { hasText: choose }).first().click();
    /* #468：日本語の単語の候補は複数選べる形（押すと選択／解除）。1語だけ選んで「選んだ 1 語をプレビュー」を押すと、従来の単語 URL と同じ冊子 */
    if (await page.evaluate(() => !document.getElementById('pdf-choices-bar').hidden)) await page.locator('#pdf-choices-bar button.pdf-btn:not(.sub)').click();
    await page.waitForFunction(() => !!window.__pdfMetrics || !document.getElementById('pdf-error').hidden, null, { timeout, polling: 250 });
  }
  const wall = Date.now() - t0;
  const r = await page.evaluate(() => ({
    metrics: window.__pdfMetrics,
    error: document.getElementById('pdf-error').hidden ? null : { why: document.getElementById('pdf-error-why').textContent, guide: document.getElementById('pdf-error-guide').textContent },
    /* 組版の照合には組版部品の出力（段組の HTML、window.__pdfFlow）を使う。#483：印刷・プレビューは明示的なページ組（window.__pdfBulk） */
    html: (window.__pdfFlow && window.__pdfFlow()) || '',
    paged: (window.__pdfBulk && window.__pdfBulk()) || '',
    summary: document.getElementById('pdf-summary').textContent,
    lang: (() => { try { return localStorage.getItem('app_lang'); } catch (_) { return 'n/a'; } })(),
    printEnabled: !document.getElementById('pdf-print').disabled && !document.getElementById('pdf-result').hidden,
    iframes: document.querySelectorAll('iframe').length,
  }));
  await ctx.close();
  return { ...r, wall, errs, choices };
}

(async () => {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const metrics = [];

  /* 0：/pdf と /pdf/ が /pdf のページ（タイトル「Make PDF（Passage Dictionary File）」）を返し、URL が /pdf のまま（リダイレクトのループや index.html にならない）。
     回帰：#438 本番で index.html が返った不具合（_redirects の順序）、#1079 後に本番で 308 のループになった不具合（書き換え先が .html） */
  for (const u of ['/pdf', '/pdf/', '/pdf?url=x']) {
    const pg = await browser.newPage();
    let t = '', finalPath = '', err = '';
    try {
      await pg.goto(base + u, { waitUntil: 'domcontentloaded' });
      t = await pg.title();
      finalPath = new URL(pg.url()).pathname;
    } catch (e) { err = String(e.message || e).split('\n')[0]; }
    ok(!err && t === 'Make PDF（Passage Dictionary File）' && finalPath === u.replace(/\?.*$/, ''), `${u} のタイトルが「Make PDF（Passage Dictionary File）」で URL がそのまま（${err || t + '・' + finalPath}）`);
    await pg.close();
  }
  /* 実ファイル名での直接アクセスは拡張子なしへ正規化される（本番と同じ）ことの確認：再現サーバー自体の検査 */
  {
    const r = await fetch(base + '/pdf-page.html', { redirect: 'manual' });
    ok(r.status === 308 && r.headers.get('location') === '/pdf-page', `再現サーバー：/pdf-page.html は 308 → /pdf-page（${r.status} ${r.headers.get('location')}）`);
  }

  /* 1・2・5：冊子の一致・ページ数・計測 */
  const CASES = [
    /* #482：箇所中心形の冒頭に本文ブロック、代表例に口語訳を足した後の実測（ブラウザの冊子 HTML を Chromium で印刷） */
    { id: 'rom-1-1', url: 'moreskosh.com/ROM/1/1', node: ['--range', 'ROM 1:1'], pages: 2, ex: false },
    { id: 'mat-11-28', url: 'moreskosh.com/MAT/11/28', node: ['--range', 'MAT 11:28'], pages: 2, ex: false },
    { id: 'rom-1', url: 'https://moreskosh.com/ja/ROM/1', node: ['--range', 'ROM 1'], pages: 41, ex: false }  /* #619：候補の箇所を各候補の語義に載せるので 40→41 */,
    { id: 'p1b-japanese-rev', url: 'https://moreskosh.com/ja/search/羊飼い', node: ['--hits', path.join(ROOT, 'docs/samples/ngsd-pdf/patterns/p1b-japanese-rev.hits.json')], pages: 1, ex: true },
    { id: 'p5b-strong-multi', url: 'https://moreskosh.com/ja/search/G4412', node: ['--hits', path.join(ROOT, 'docs/samples/ngsd-pdf/patterns/p5b-strong-multi.hits.json')], pages: 3, ex: true },
    /* #445：代表例（#482 で口語訳つき）。λόγος 全7語義＝2 ページ、κατά 全14語義＝2 ページ */
    { id: 'word-g3056', url: 'https://moreskosh.com/ja/word/G3056/', node: ['--word', 'G3056'], pages: 2, ex: true, kind: 'word' },
    { id: 'word-g2596', url: 'https://moreskosh.com/ja/word/G2596/', node: ['--word', 'G2596'], pages: 2, ex: true, kind: 'word' },
  ];
  /* 計測のため、検索は2回目（検索画面の本文がキャッシュされた状態ではなく、毎回新しいコンテキスト＝初回相当）で測る */
  for (const c of CASES) {
    const r = await runPdf(browser, base, c.url);
    if (r.error) { ok(false, `${c.id}：冊子ができない（${r.error.why}）`); continue; }
    fs.writeFileSync(path.join(OUT, 'browser-' + c.id + '.html'), r.html);
    const want = nodeBooklet(c.node, c.id);
    ok(normDate(r.html) === normDate(want), `${c.id}：ブラウザの冊子 HTML が Node の組版部品（印刷用ビュー）と同一（生成日を除く）`);
    ok(exOk(r.html, c.ex), `${c.id}：${exLabel(r.html, c.ex)}`);
    ok(!r.errs.length, `${c.id}：CSP・埋め込みのエラーなし${r.errs.length ? '（' + r.errs.join(' / ') + '）' : ''}`);
    ok(r.lang === 'en', `${c.id}：UI 言語（app_lang）が変わらない（${r.lang}）`);
    ok(r.printEnabled && r.iframes === 1, `${c.id}：印刷ボタンが使え、検索用の隠し iframe は残らない（iframe ${r.iframes}）`);
    /* #483：印刷するのは明示的なページ組（p1）。段組の HTML（#482 までの印刷）も印刷して総ページ数を比べる（p3）。
       自前配信の書体だけの確認（p2）は段組の HTML で行う（ページ組はその閲覧環境の書体で実測して作るので、書体を差し替えた印刷は意味がない） */
    const p1 = await printPages(browser, r.paged, base, path.join(OUT, c.id + '.pdf'));
    const p2 = await printPages(browser, r.html, base, path.join(OUT, c.id + '.webfonts.pdf'), { noLocalFonts: true });
    const p3 = await printPages(browser, r.html, base, path.join(OUT, c.id + '.flow.pdf'));
    fs.writeFileSync(path.join(OUT, 'browser-' + c.id + '.paged.html'), r.paged);
    if (c.pages != null) {
      ok(p1.pages === c.pages, `${c.id}：印刷 ${p1.pages} ページ（明示的なページ組。期待 ${c.pages}）`);
      ok(p3.pages === c.pages, `${c.id}：段組の HTML（#482 の印刷）も ${p3.pages} ページ（期待 ${c.pages}）`);
      ok(p2.pages === c.pages, `${c.id}：ローカルの Noto なし（自前配信の書体のみ）でも ${p2.pages} ページ（期待 ${c.pages}）`);
    } else console.log(`INFO  ${c.id}：印刷 ${p1.pages} ページ（自前配信の書体のみ ${p2.pages}）`);
    /* #483：明示的なページ組の形。枠（.pg）の数＝測定のページ数＝印刷ページ数。どの要素も段組（column-count > 1）を使わない。
       段の帯（.bd.col）は箇所・検索の冊子にあり、単語の冊子（1段組）には無い */
    const pg = await pagedShape(browser, r.paged);
    ok(r.metrics.paged === true && pg.frames === r.metrics.bulkPages && pg.frames === p1.pages && pg.multicol === 0 && (c.kind === 'word' ? pg.cols === 0 : pg.cols > 0) && pg.overflow === 0,
      `${c.id}：#483 明示的なページ組（枠 ${pg.frames}・測定 ${r.metrics.bulkPages}・印刷 ${p1.pages}、段組の要素 ${pg.multicol}、段の帯 ${pg.cols}、文字が枠を越える帯 ${pg.overflow}）${r.metrics.pagedWhy ? '（' + r.metrics.pagedWhy + '）' : ''}`);
    metrics.push({ id: c.id, url: c.url, wallMs: r.wall, ...r.metrics, pages: p1.pages, pagesWebfontsOnly: p2.pages, pdfKB: p1.kb, fontsWebOnly: p2.fonts });
  }


  /* #440：直接入力（単語・Strong 番号） */
  const wordWant = normDate(nodeBooklet(['--word', 'G3056'], 'direct-g3056'));
  for (const x of ['λόγος', 'G3056', '3056']) {
    const r = await runPdf(browser, base, x);
    ok(!r.error && normDate(r.html) === wordWant, `直接入力「${x}」：単語 URL（G3056）と同じ冊子${r.error ? '（' + r.error.why + '）' : ''}`);
    ok(exOk(r.html, true), `直接入力「${x}」：${exLabel(r.html, true)}`);
    ok(r.lang === 'en' && !r.errs.length, `直接入力「${x}」：UI 言語が変わらず、CSP のエラーなし`);
    metrics.push({ id: 'direct-' + x, url: x, wallMs: r.wall, ...(r.metrics || {}) });
  }
  {
    const r0 = await runPdf(browser, base, 'φιλῶν');
    const lem = r0.choices ? r0.choices.buttons.map((b) => b.lemma) : [];
    ok(!!r0.choices && lem.includes('φιλέω') && lem.includes('φίλος') && !r0.html && !r0.error, `直接入力「φιλῶν」：画面内に候補ボタン（${r0.choices ? r0.choices.buttons.map((b) => b.label).join('／') : 'なし'}）`);
    const r = await runPdf(browser, base, 'φιλῶν', { choose: 'φιλέω' });
    const want = normDate(nodeBooklet(['--word', 'G5368'], 'direct-g5368'));
    ok(!r.error && normDate(r.html) === want, `直接入力「φιλῶν」→ 候補「φιλέω」を押すと、そのまま φιλέω（G5368）の冊子ができる${r.error ? '（' + r.error.why + '）' : ''}`);
    metrics.push({ id: 'direct-φιλῶν→φιλέω', url: 'φιλῶν', wallMs: r.wall, ...(r.metrics || {}) });
  }
  {
    const want = normDate(nodeBooklet(['--hits', path.join(ROOT, 'docs/samples/ngsd-pdf/patterns/p5b-strong-multi.hits.json')], 'direct-g4412'));
    for (const x of ['G4412', '4412']) {
      const r = await runPdf(browser, base, x);
      ok(!r.error && normDate(r.html) === want, `直接入力「${x}」：箇所扱いの形（検索 URL の G4412 と同じ冊子。3 見出し語・該当語義のみ全文）${r.error ? '（' + r.error.why + '）' : ''}`);
      ok(exOk(r.html, true), `直接入力「${x}」：${exLabel(r.html, true)}`);
      metrics.push({ id: 'direct-' + x, url: x, wallMs: r.wall, ...(r.metrics || {}) });
    }
  }
  {
    /* #440 追加指示：候補が1つに定まる活用形は、形の URL（/ja/search/κλητοί）と同じ冊子（冒頭の「κλητοί は κλητός の形です」と入力形の太字） */
    const want = normDate(nodeBooklet(['--hits', path.join(ROOT, 'docs/samples/ngsd-pdf/patterns/p3-inflected.hits.json')], 'direct-klhtoi'));
    const r = await runPdf(browser, base, 'κλητοί');
    ok(!r.error && normDate(r.html) === want, `直接入力「κλητοί」：形の URL（moreskosh.com/ja/search/κλητοί）と同じ冊子${r.error ? '（' + r.error.why + '）' : ''}`);
    ok(exOk(r.html, true), `直接入力「κλητοί」：${exLabel(r.html, true)}`);
    ok(/<p class="fline"><span class="gk" lang="grc">κλητοί<\/span> は <span class="gk" lang="grc">κλητός<\/span> の形です<\/p>/.test(r.html) && /<b>κλητο[ίὶ]<\/b>/.test(r.html), '直接入力「κλητοί」：冒頭に「κλητοί は κλητός の形です」、入力した形（本文では κλητοὶ）が太字');
    metrics.push({ id: 'direct-κλητοί', url: 'κλητοί', wallMs: r.wall, ...(r.metrics || {}) });
  }
  for (const x of [
    { url: 'Παῦλος', re: /NTSDB に項目がない/, label: 'NTSDB に項目のない語（Παῦλος）' },
    { url: 'G3972', re: /NTSDB に項目がない/, label: 'NTSDB に項目のない番号（G3972）' },
    { url: 'G99999', re: /新約に出てこない/, label: '新約に無い番号' },
    { url: 'love', re: /読み取れません/, label: 'ラテン文字の語（英語のグロスは受け付けない）' },
    { url: 'πίστις ἐλπίς', re: /単語1語だけ/, label: '2語の直接入力' },
  ]) {
    const r = await runPdf(browser, base, x.url);
    ok(!!r.error && x.re.test(r.error.why) && !!r.error.guide && !r.html, `直接入力で受け付けないもの：${x.label} → 「${r.error ? r.error.why : '（冊子ができた）'}」`);
  }

  /* #444：文字で打った箇所。箇所 URL と同じ冊子（Node の --range と同一） */
  {
    const want11 = normDate(nodeBooklet(['--range', 'ROM 1:1'], 'ref-rom-1-1'));
    for (const x of ['ローマ 1:1', 'ローマ書 1章1節', 'ROM 1:1', 'ローマ 一章一節', 'ローマ人への手紙 1:1']) {
      const r = await runPdf(browser, base, x);
      ok(!r.error && normDate(r.html) === want11, `箇所の直接入力「${x}」：箇所 URL（moreskosh.com/ROM/1/1）と同じ冊子${r.error ? '（' + r.error.why + '）' : ''}`);
      ok(r.lang === 'en' && !r.errs.length, `箇所の直接入力「${x}」：UI 言語が変わらず、CSP のエラーなし`);
      ok(exOk(r.html, false), `箇所の直接入力「${x}」：${exLabel(r.html, false)}`);
      metrics.push({ id: 'ref-' + x, url: x, wallMs: r.wall, ...(r.metrics || {}) });
    }
    const want1 = normDate(nodeBooklet(['--range', 'ROM 1'], 'ref-rom-1'));
    for (const x of ['ローマ 1', 'ローマ 一章']) {
      const r = await runPdf(browser, base, x);
      ok(!r.error && normDate(r.html) === want1, `箇所の直接入力「${x}」（章のみ）：箇所 URL（moreskosh.com/ROM/1）と同じ冊子${r.error ? '（' + r.error.why + '）' : ''}`);
    }
    const want15 = normDate(nodeBooklet(['--range', 'ROM 1:1-5'], 'ref-rom-1-1-5'));
    for (const x of ['ローマ 1:1-5', 'ローマ 1章1〜5節']) {
      const r = await runPdf(browser, base, x);
      ok(!r.error && normDate(r.html) === want15 && /ローマ 1:1–5/.test(r.summary), `箇所の直接入力「${x}」（節範囲）：Node の --range "ROM 1:1-5" と同じ冊子（${r.error ? r.error.why : r.summary}）`);
    }
  }
  for (const x of [
    { url: '創世記 1:1', re: /七十人訳（LXX）の箇所/, label: '旧約（漢字の書名）→ LXX の理由' },
    { url: '詩篇 23', re: /七十人訳（LXX）の箇所/, label: '旧約（詩篇）→ LXX の理由' },
    { url: 'ほげ 1:1', re: /書名（ほげ）を読み取れませんでした/, label: '解釈できない書名' },
    { url: 'ローマ 1:1-2:3', re: /章をまたぐ範囲/, label: '章をまたぐ範囲' },
    { url: 'ローマ 17', re: /17 章はありません/, label: '無い章' },
    { url: 'ローマ 1:40', re: /40 節はありません（32 節まで）/, label: '無い節' },
    { url: 'ローマ', re: /逆引き辞書の見出しにも/, label: '書名だけ（章なし）', guide: /章を付けてください/ },
    { url: 'ほげほげ', re: /逆引き辞書の見出しにも、NTSDB の語義ラベルにもありませんでした/, label: '日本語の単語：候補0件' },
    { url: 'ROM', re: /読み取れませんでした/, label: '英字略号だけ（既存の規則のまま）' },
  ]) {
    const r = await runPdf(browser, base, x.url);
    ok(!!r.error && x.re.test(r.error.why) && (!x.guide || x.guide.test(r.error.guide)) && !r.html, `直接入力で受け付けないもの（#444）：${x.label}「${x.url}」→ 「${r.error ? r.error.why : '（冊子ができた）'}」／案内「${r.error ? r.error.guide : ''}」`);
  }

  /* #444：日本語の単語。候補1語は単語 URL と同じ冊子、複数は候補ボタン */
  for (const x of [{ q: '羊飼い', strong: 'G4166' }, { q: '詩篇', strong: 'G5568' }]) {
    const want = normDate(nodeBooklet(['--word', x.strong], 'ja-' + x.strong));
    const r = await runPdf(browser, base, x.q);
    ok(!r.error && !r.choices && normDate(r.html) === want, `日本語の単語「${x.q}」：候補1語 → 単語 URL（${x.strong}）と同じ冊子${r.error ? '（' + r.error.why + '）' : ''}`);
    ok(exOk(r.html, true), `日本語の単語「${x.q}」：${exLabel(r.html, true)}`);
    metrics.push({ id: 'ja-' + x.q, url: x.q, wallMs: r.wall, ...(r.metrics || {}) });
  }
  {
    /* #462：語義ラベルの部分一致も候補に入れる。完全一致（逆引き・ラベル）が先、部分一致が後 */
    const r0 = await runPdf(browser, base, '愛する');
    const lem = r0.choices ? r0.choices.buttons.map((b) => b.lemma) : [];
    ok(!!r0.choices && lem.slice(0, 3).join(',') === 'ἀγαπάω,ἀγαπητός,φιλέω' && lem.length === 10 && !r0.html && !r0.error, `日本語の単語「愛する」：完全一致3語が先頭、部分一致を含め10語の候補ボタン（${lem.length}語：${lem.join('・')}）`);
    const rA = await runPdf(browser, base, '愛');
    const lemA = rA.choices ? rA.choices.buttons.map((b) => b.lemma) : [];
    ok(!!rA.choices && lemA.length === 27 && !rA.html && !rA.error, `日本語の単語「愛」：ラベル完全一致＋部分一致で27語の候補ボタン（${lemA.length}語）`);
    const rW = await runPdf(browser, base, '言葉');
    ok(!!rW.choices && rW.choices.buttons[0].lemma === 'λόγος' && rW.choices.buttons.length === 22 && !rW.error, `日本語の単語「言葉」：完全一致 λόγος が先頭、部分一致を含め22語の候補（${rW.choices ? rW.choices.buttons.length : 0}語）`);
    const rG = await runPdf(browser, base, '愛', { choose: 'ἀγάπη' });
    ok(!rG.error && normDate(rG.html) === normDate(nodeBooklet(['--word', 'G26'], 'ja-g26')), `日本語の単語「愛」→ 候補「ἀγάπη」（G26）を押すと単語 URL と同じ冊子${rG.error ? '（' + rG.error.why + '）' : ''}`);
    const r = await runPdf(browser, base, '愛する', { choose: 'φιλέω' });
    const want = normDate(nodeBooklet(['--word', 'G5368'], 'ja-g5368'));
    ok(!r.error && normDate(r.html) === want, `日本語の単語「愛する」→ 候補「φιλέω」を押すと、φιλέω（G5368）の単語 URL と同じ冊子${r.error ? '（' + r.error.why + '）' : ''}`);
    metrics.push({ id: 'ja-愛する→φιλέω', url: '愛する', wallMs: r.wall, ...(r.metrics || {}) });
  }

  /* 3：受け付けない URL */
  const REJECT = [
    { url: 'https://moreskosh.com/ja/search/φιλῶν', code: /複数の見出し語/, label: '活用形の候補が複数（φιλῶν）' },
    { url: 'https://moreskosh.com/GEN/1', code: /LXX/, label: 'LXX の箇所（創世記1章）' },
    { url: 'https://example.com/ja/search/λόγος', code: /以外の URL/, label: '別のサイトの URL' },
    { url: 'https://moreskosh.com/ja/search?tense=A', code: /語を指定しない形態検索/, label: '語なしの形態検索' },
    { url: 'https://moreskosh.com/ja/search/G2532', code: /上限/, label: '上限超え（G2532 καί）' },
    { url: 'https://moreskosh.com/ja/word/G3972/', code: /NTSDB に項目がない/, label: 'NTSDB に項目のない語の単語 URL（Παῦλος）' },
    { url: 'https://moreskosh.com/ROM', code: /章までです/, label: '書全体の URL' },
    { url: 'https://moreskosh.com/ja/search/love', code: /ラテン文字/, label: '英語のグロス検索' },
  ];
  for (const x of REJECT) {
    const r = await runPdf(browser, base, x.url);
    ok(!!r.error && x.code.test(r.error.why) && !!r.error.guide && !r.html, `受け付けない URL：${x.label} → 「${r.error ? r.error.why : '（冊子ができた）'}」／案内「${r.error ? r.error.guide : ''}」`);
  }

  await browser.close();
  srv.close();
  fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify({ metrics, results }, null, 1));
  console.log('\n計測（ms・未圧縮の文字数）');
  for (const m of metrics) console.log(`${m.id}: 全体 ${Math.round(m.totalMs)}（検索 ${Math.round(m.searchMs)}・取得 ${Math.round(m.fetchMs)}・組版 ${Math.round(m.buildMs)}・表示 ${Math.round(m.renderMs)}）／取得 ${m.files} ファイル・${(m.bytes / 1e6).toFixed(2)} M 文字${m.chapters ? `・本文 ${m.chapters} 章` : ''}${m.exChapters ? `・代表例の章 ${m.exChapters}` : ''}／見出し語 ${m.headwords}／${m.pages} ページ・PDF ${m.pdfKB} KB`);
  console.log(`\n出力：${OUT}`);
  console.log(fail ? `\nVERIFY: FAIL（${fail} 件）` : '\nVERIFY: PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
