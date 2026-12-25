#!/usr/bin/env node
/**
 * check-booklet-parity.cjs — /pdf の冊子（キュー #438）が組版サンプルと同じものを組むかの照合
 *
 * 出典欄の GLAUx の行（ユーザー決定 2026-12-01、#438 の追加指示）はサンプルに無いので、その1行だけを除いて比べる。
 * 1. 範囲モード：ROM 1:1・ROM 1 を、組版サンプル生成器（scripts/build-ngsd-pdf-sample.cjs）と /pdf の組版部品
 *    （public/app/pdf/booklet-builder.js）の両方で同じデータ・同じ生成日から組み、HTML をバイト単位で比べる。
 * 2. 検索モード：docs/samples/ngsd-pdf/patterns/ の 11 パターンについて、
 *    (a) 検索画面からの取り出し結果（harness-raw.json。#419 で検索画面から取り出したもの）を /pdf の組み立て
 *        （public/app/pdf/pdf-request.js の hitsFromSearch）に通し、サンプルの hits.json と一致するか（title・url・注記・ヒット等）
 *    (b) その hits から、サンプル生成器と組版部品の HTML がバイト単位で一致するか
 *    (c) #445：作り直したサンプル（patterns/<id>.html）が、いまのサンプル生成器の出力と同じか（生成日を除く）。
 *        代表例が全文の語義ごとに1つずつ付いているか（語義ブロックの数＝代表例の数）
 *    範囲モード（1）は #445 の代表例を付けない（出力は変わらない）：代表例の行・CSS が無いことも確かめる
 * 3. 印刷用ビュー：組版部品の printView の HTML から追加部分（書体の自前配信・@page の柱）を除くと、通常の HTML と一致するか
 * 4. #482 本文ブロック（範囲モード：ROM 1:1・MAT 11:28・ROM 1・ROM 2・MAT 17）：main が「ギリシャ語の文ごとの本文ブロック＋その文に
 *    初めて出る見出し語の項目」の繰り返しで、単位の境目は文末の句読点。節ごとに、日本語を単位の順に連結すると口語訳の節本文と一致し、
 *    ギリシャ語は全語が本文の順に語順番号つきで1回ずつ載り、対応のある語はアラインメントの区間の下、対応のない語は灰色。
 *    項目の数は収録見出し語の数と同じで、各項目の最初の用例はその単位の本文にある。単語・ヒットの冊子には本文ブロックが無い
 * 5. #482 代表例の口語訳（単語 G3056・G2596 と検索の 11 パターン）：代表例ごとに口語訳が1行あり、太字を外すと口語訳の節本文と一致し、
 *    太字の区間＝ギリシャ語の太字の語にアラインメントで対応する区間
 *
 * 実行：node scripts/check-booklet-parity.cjs   （PASS なら終了コード 0）
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
require(path.join(ROOT, 'public/app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const PAT = path.join(ROOT, 'docs/samples/ngsd-pdf/patterns');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'booklet-parity-'));
const DATE = '2026-11-28';
require(path.join(PUB, 'app/pdf/pdf-request.js'));
const R = globalThis.PdfRequest;
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
require(path.join(PUB, 'app/pdf/booklet-builder.js'));
/* 出典欄の GLAUx の行（ユーザー決定 2026-12-01）はサンプルに無い。組版部品の出力からこの1行だけを除いて照合し、
   その行が出典欄にちょうど1回あることも確かめる */
const GLAUX_LI = '<li>' + globalThis.BookletBuilder.CREDIT_GLAUX + '</li>\n';
function sameAsSample(samplePath, bookletPath) {
  const s = fs.readFileSync(samplePath, 'utf8'), b = fs.readFileSync(bookletPath, 'utf8');
  const n = b.split(GLAUX_LI).length - 1;
  return n === 1 && /<h2>出典<\/h2>\n<ul>\n<li>語義：[^\n]*<\/li>\n<li>LXX・教父の裏づけ判定は GLAUx/.test(b) && b.replace(GLAUX_LI, '') === s;
}

let fail = 0;
const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) fail++; };
const run = (script, a) => execFileSync('node', [path.join(__dirname, script), ...a], { cwd: ROOT }).toString();

/* 1. 範囲モード */
for (const [range, id] of [['ROM 1:1', 'rom-1-1'], ['MAT 11:28', 'mat-11-28'], ['ROM 1', 'rom-1']]) {
  run('build-ngsd-pdf-sample.cjs', ['--range', range, '--out', path.join(TMP, 's-' + id), '--date', DATE, '--no-pdf']);
  run('build-booklet.cjs', ['--range', range, '--out', path.join(TMP, 'b-' + id), '--date', DATE]);
  ok(sameAsSample(path.join(TMP, 's-' + id + '.html'), path.join(TMP, 'b-' + id + '.html')), `範囲 ${range}：サンプル生成器と組版部品の HTML がバイト単位で同一（出典欄の GLAUx の1行を除く。その行は1回ある）`);
  const bh = fs.readFileSync(path.join(TMP, 'b-' + id + '.html'), 'utf8');
  ok(!/class="ex"|\.ex \{/.test(bh), `範囲 ${range}：代表例（#445）は付かない（代表例の行・CSS なし）`);
}
const normGen = (h) => h.replace(/<dt>生成日<\/dt><dd>\d{4}-\d{2}-\d{2}<\/dd>/, '<dt>生成日</dt><dd>DATE</dd>');

/* 2. 検索モード */
/* 検索画面の本体スクリプトは #717 で app/search/search-tool.js へ移した（HTML と合わせて読む） */
const html = fs.readFileSync(path.join(PUB, 'search-tool.html'), 'utf8') + '\n' + fs.readFileSync(path.join(PUB, 'app/search/search-tool.js'), 'utf8');
const morphJp = {};
for (const [axis, name] of [['pos', 'POS'], ['case', 'CASE'], ['num', 'NUM'], ['gen', 'GEN'], ['tense', 'TENSE'], ['voice', 'VOICE'], ['mood', 'MOOD']]) {
  const m = new RegExp(`const MORPH_${name} = \\[([\\s\\S]*?)\\];`).exec(html);
  morphJp[axis] = {};
  for (const x of (m ? m[1] : '').matchAll(/code:'([^']+)',jp:'([^']+)'/g)) morphJp[axis][x[1]] = x[2];
}
const igsdIndex = readJson(path.join(PUB, 'assets/data/igsd/index.json'));
const senseMap = readJson(path.join(PUB, 'assets/data/igsd/sense-map-gi.json'));
/* 確定した用例（単一の割り当て。値に「|」の無いもの）のある語義 "G…:id" の集合（#445 の代表例の照合用） */
const settledSenses = new Set(Object.values(senseMap).filter((v) => !String(v).includes('|')));
/* #637：候補（複数割り振り「G…:1|2」）として現れる語義 "G…:id" の集合。確定した用例が無く、これにだけ入る語義には
   「候補として現れる箇所」の例が1つ付く */
const candidateSenses = new Set();
for (const v of Object.values(senseMap)) {
  const [st, ids] = String(v).split(':');
  if (ids && ids.includes('|')) for (const id of ids.split('|')) candidateSenses.add(`${st}:${id}`);
}
const stats = readJson(path.join(PUB, 'assets/data/booklet/nt-stats.json'));
const raw = readJson(path.join(PAT, 'harness-raw.json'));
const summary = readJson(path.join(PAT, 'hits.json'));
const ctx = { igsdIndex, senseMap, maxTokens: stats.maxChapterTokens, maxChapterRef: stats.maxChapterRef, ntBooks: readJson(path.join(PUB, 'books.json')).NT, otBooks: readJson(path.join(PUB, 'books.json')).OT || [] };
for (const s of summary) {
  const r0 = raw.find((x) => 'moreskosh.com' + decodeURIComponent(x.url) === s.url || ('moreskosh.com' + decodeURIComponent(x.finalUrl || '')) === s.url || ('moreskosh.com' + decodeURIComponent(x.url)) === s.url.replace(/\?tab=rel$/, ''));
  if (!r0) { ok(false, `${s.id}：harness-raw に該当が無い`); continue; }
  /* harness の形式 → search-extract.js の形式（形態は軸・否定・表示名） */
  const r = { ...r0 };
  if (r.kind === 'search') {
    r.morph = Object.entries(r0.morphSel || {}).filter(([, v]) => v.length).map(([axis, v]) => ({ axis, neg: !!(r0.morphNeg || {})[axis], values: v.map((c) => ({ code: c, jp: morphJp[axis][c] || c })) }));
  }
  const req = R.interpret('https://moreskosh.com' + r0.url, ctx);
  ok(req.ok && req.kind === 'search', `${s.id}：URL を検索 URL として解釈（${decodeURIComponent(r0.url)}）`);
  const got = R.hitsFromSearch(r, req, ctx);
  const want = readJson(path.join(PAT, s.id + '.hits.json'));
  if (!got.ok) { ok(false, `${s.id}：hitsFromSearch が失敗 ${got.reason}`); continue; }
  delete want.partnerGis; const g2 = { ...got.hits }; delete g2.partnerGis;
  const keys = [...new Set([...Object.keys(want), ...Object.keys(g2)])];
  const diff = keys.filter((k) => JSON.stringify(want[k]) !== JSON.stringify(g2[k]));
  ok(!diff.length, `${s.id}：/pdf の組み立てがサンプルの hits.json と一致${diff.length ? '（不一致：' + diff.join(',') + '）' : ''}`);
  ok(got.tokensNT === s.tokensNT && got.headwords === s.headwords, `${s.id}：新約トークン ${got.tokensNT}（サンプル ${s.tokensNT}）・見出し語 ${got.headwords}（サンプル ${s.headwords}）`);
  const hf = path.join(TMP, s.id + '.hits.json');
  fs.writeFileSync(hf, JSON.stringify(got.hits));
  run('build-ngsd-pdf-sample.cjs', ['--hits', hf, '--out', path.join(TMP, 's-' + s.id), '--date', DATE, '--no-pdf']);
  run('build-booklet.cjs', ['--hits', hf, '--out', path.join(TMP, 'b-' + s.id), '--date', DATE]);
  ok(sameAsSample(path.join(TMP, 's-' + s.id + '.html'), path.join(TMP, 'b-' + s.id + '.html')), `${s.id}：サンプル生成器と組版部品の HTML がバイト単位で同一（出典欄の GLAUx の1行を除く。その行は1回ある）`);
  const sh = fs.readFileSync(path.join(TMP, 's-' + s.id + '.html'), 'utf8');
  const committed = path.join(PAT, s.id + '.html');
  ok(fs.existsSync(committed) && normGen(fs.readFileSync(committed, 'utf8')) === normGen(sh), `${s.id}：作り直したサンプル（patterns/${s.id}.html）がサンプル生成器の出力と同一（生成日を除く）`);
  const nSense = (sh.match(/<span class="sn">/g) || []).length, nEx = (sh.match(/<p class="ex">/g) || []).length;
  /* NTSDB 0.5.0：代表例は確定した用例（単一の割り当て）だけから選ぶ。#637：確定した用例が新約に1つも無く、候補としてだけ
     現れる語義には、候補の用例から1件を「候補として現れる箇所」の見出しで出す（代表例とは言わない）。どちらも無い語義は静寂。
     全文の語義ごとに「確定した用例がある ⇔ 代表例が1つ」「確定が無く候補にある ⇔ 候補として現れる箇所が1つ」を確かめる */
  const exMismatch = [];
  let nSettled = 0;
  for (const ent of sh.split('<div class="hw">').slice(1)) {
    const st = (/<span class="meta">(G\d+[a-z]?)/.exec(ent) || [])[1];
    for (const blk of ent.split('<div class="cs">').slice(1)) {
      const sid = (/<span class="sn">([^<]+)<\/span>/.exec(blk) || [])[1];
      if (!sid) continue;
      const settled = settledSenses.has(`${st}:${sid}`);
      const candOnly = !settled && candidateSenses.has(`${st}:${sid}`);
      if (settled || candOnly) nSettled++;
      const exCount = (blk.match(/<p class="ex">/g) || []).length;
      const label = (/<p class="ex"><span class="k">([^<]+)<\/span>/.exec(blk) || [])[1];
      if (exCount !== (settled || candOnly ? 1 : 0) || (settled && label !== '代表例') || (candOnly && label !== '候補として現れる箇所')) exMismatch.push(`${st}:${sid}`);
    }
  }
  ok(nSettled === nEx && !exMismatch.length, `${s.id}：全文の語義 ${nSense}（例のある語義 ${nSettled}）・代表例 ${nEx}（#445・#637：確定した用例のある語義は代表例、候補としてだけ現れる語義は候補として現れる箇所を、語義ごとに1つ）${exMismatch.length ? '（不一致：' + exMismatch.slice(0, 5).join(', ') + '）' : ''}`);
}

/* 3. 印刷用ビュー：追加部分を除けば通常の HTML と同じ */
run('build-booklet.cjs', ['--range', 'ROM 1', '--out', path.join(TMP, 'pv-rom-1'), '--date', DATE, '--print-view']);
const pv = fs.readFileSync(path.join(TMP, 'pv-rom-1.html'), 'utf8');
const plain = fs.readFileSync(path.join(TMP, 'b-rom-1.html'), 'utf8');
const stripped = pv
  .replace(/\n<link rel="stylesheet" href="[^"]*assets\/fonts\/fonts\.css">/, '')
  .replace(/\n\/\* ── 印刷用ビュー[\s\S]*?(?=<\/style>)/, '')
  .replace(/"Noto Serif CJK JP", "Noto Serif JP"/g, '"Noto Serif CJK JP"');
ok(stripped === plain, '印刷用ビュー：追加部分（書体の自前配信・柱）を除くと通常の HTML と同一');

/* 4. #482 本文ブロック */
const unesc = (x) => x.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const pubJson = (p) => { try { return readJson(path.join(PUB, p)); } catch (_) { return null; } };
for (const [range, id] of [['ROM 1:1', 'rom-1-1'], ['MAT 11:28', 'mat-11-28'], ['ROM 1', 'rom-1'], ['ROM 2', 'rom-2'], ['MAT 17', 'mat-17']]) {
  if (!fs.existsSync(path.join(TMP, 'b-' + id + '.html'))) run('build-booklet.cjs', ['--range', range, '--out', path.join(TMP, 'b-' + id), '--date', DATE]);
  const h = fs.readFileSync(path.join(TMP, 'b-' + id + '.html'), 'utf8');
  const [, book, ch, v1] = /^(\S+) (\d+)(?::(\d+))?$/.exec(range);
  const toks = NtCorrections.apply(readJson(path.join(PUB, `bible_data/nt/${book}/${ch}.json`))).filter((t) => !v1 || t.verse === v1);
  const al = pubJson(`assets/data/alignment/JA1955/${book}/${ch}.json`).verses;
  const ja = pubJson(`translations/JA1955/${book}/${ch}.json`).verses;
  const main = /<main>\n([\s\S]*?)\n<\/main>/.exec(h)[1];
  /* main の中は「本文ブロック（section.tx）→ 項目の段（div.ents、無いこともある）」の繰り返し */
  const parts = [...main.matchAll(/<section class="tx">\n([\s\S]*?)\n<\/section>(?:\n<div class="ents">\n([\s\S]*?)\n<\/div>)?(?:\n|$)/g)];
  ok(parts.map((x) => x[0]).join('') === main + (main.endsWith('\n') ? '' : '') || parts.map((x) => x[0]).join('').replace(/\n$/, '') === main, `本文ブロック ${range}：main の中が「本文ブロック＋その後の項目」の繰り返しだけでできている（${parts.length} 単位）`);
  const bad = [];
  const jaByV = new Map(); // 節 → 単位の順に連結した日本語
  const order = []; // 本文ブロックに出たギリシャ語（節:語順）の順
  const unitToks = []; // 単位ごとのトークン
  let nW = 0, nNa = 0;
  parts.forEach((part, ui) => {
    /* #579：本文エリア。見出し「聖書本文」は最初の単位だけ、全単位が薄緑の箱（.bx）に入る */
    const bx = /^(<div class="ba-h"><h2>聖書本文<\/h2><\/div>\n)?<div class="bx">\n([\s\S]*)\n<\/div>$/.exec(part[1]);
    if (!bx) { bad.push(`単位 ${ui}：本文エリアの箱（.bx）の形が想定外`); return; }
    if (!!bx[1] !== (ui === 0)) bad.push(`単位 ${ui}：見出し「聖書本文」は最初の単位だけに付く`);
    const body = bx[2];
    const rows = [...body.matchAll(/<div class="vs"><span class="vn">(\d+)<\/span>([\s\S]*?)<\/div>/g)];
    if (rows.map((r) => r[0]).join('\n') !== body) bad.push(`単位 ${ui}：本文ブロックの形が想定外`);
    const ut = [];
    for (const r of rows) {
      const v = r[1];
      const gs = [...r[2].matchAll(/<span class="sg"><span class="ja">([^<]*)<\/span>(?:<span class="gw" lang="grc">((?:<span class="w(?: na)?">[^<]*<span class="wn">\d+<\/span>[^<]*<\/span> ?)*)<\/span>)?<\/span>/g)];
      if (gs.map((g) => g[0]).join('') !== r[2]) { bad.push(`${v}：区間の形が想定外`); continue; }
      jaByV.set(v, (jaByV.get(v) || '') + gs.map((g) => unesc(g[1])).join(''));
      const vt = toks.filter((t) => t.verse === v);
      const segs = (al[v] || { segments: [] }).segments;
      gs.forEach((g) => {
        for (const w of (g[2] || '').matchAll(/<span class="w( na)?">([^<]*)<span class="wn">(\d+)<\/span>([^<]*)<\/span>/g)) {
          const k = Number(w[3]); const t = vt[k - 1];
          order.push(`${v}:${k}`); ut.push(t); nW++;
          if (!t || unesc(w[2]) !== t.text.normalize('NFC') || unesc(w[4]) !== (t.after || '')) { bad.push(`${v}:${k} 語形が本文と不一致`); continue; }
          const own = segs.findIndex((x) => (x.tokens || []).includes(k));
          if (own >= 0) { if (w[1] || segs[own].t !== unesc(g[1])) bad.push(`${v}:${k} 対応のある語が対応する区間の下にない`); continue; }
          nNa++;
          if (!w[1]) bad.push(`${v}:${k} 対応のない語が灰色でない`);
        }
      });
    }
    unitToks.push(ut);
    /* 項目：その単位の本文で初めて出る見出し語。項目の最初の用例の節が、この単位の本文ブロックの節にある */
    for (const art of (part[2] || '').split('\n<article').filter(Boolean)) {
      /* 項目の用例のうち最も早い節（語義ごとに並ぶので最初の行とは限らない） */
      const refs = [...art.matchAll(/<span class="ref">\d+:(\d+)<\/span>/g)].map((x) => Number(x[1]));
      const first = refs.length ? String(Math.min(...refs)) : null;
      if (first && !rows.some((r) => r[1] === first)) bad.push(`単位 ${ui}：項目の最初の用例（${first}節）が単位の本文に無い`);
    }
  });
  /* 単位の中では日本語の区間の順に並ぶので、単位ごとに本文の順に並べ直して比べる（単位の並びは本文の順） */
  const keyOf = (t) => `${t.verse}:${t.tokenIndex}`;
  const pos = new Map(toks.map((t, i) => [keyOf(t), i]));
  const sorted = unitToks.flatMap((ut) => ut.filter(Boolean).map(keyOf).sort((a, b) => pos.get(a) - pos.get(b)));
  if (sorted.join(',') !== toks.map(keyOf).join(',') || order.length !== toks.length) bad.push('ギリシャ語が本文の順の単位に1回ずつになっていない（欠け・重複・単位をまたぐ順の乱れ）');
  for (const ut of unitToks) ut.sort((a, b) => pos.get(keyOf(a)) - pos.get(keyOf(b)));
  for (const v of new Set([...toks.map((t) => t.verse), ...Object.keys(ja).filter((x) => !v1 || x === v1)])) if ((jaByV.get(v) || '') !== (ja[v] || '')) bad.push(`${v}：日本語を単位の順に連結すると口語訳と不一致`);
  /* 単位の境目：最後の単位以外は文末の句読点（. ;）で終わる。文の途中では切らない */
  let nGlue = 0;
  unitToks.forEach((ut, i) => {
    if (i === unitToks.length - 1 || !ut.length) return;
    if (!/[.;;]/.test(ut[ut.length - 1].after || '')) bad.push(`単位 ${i}：文末でないところで切れている`);
    nGlue += ut.slice(0, -1).filter((t) => /[.;;]/.test(t.after || '')).length;
  });
  const articles = (main.match(/<article class="en">/g) || []).length;
  const listN = Number(/<dt>収録見出し語<\/dt><dd>(\d+)/.exec(h)[1]);
  if (articles !== listN) bad.push(`項目の数 ${articles} が収録見出し語 ${listN} と違う`);
  ok(!bad.length, `本文ブロック ${range}：${parts.length} 単位（文の区切りで分け、日本語の区間を割らないためにまとめた文の境目 ${nGlue}）。日本語＝口語訳、ギリシャ語 ${nW} 語（うち対応なし ${nNa} 語）が1回ずつ本文の順の単位に、項目 ${articles} はその単位の後${bad.length ? '（' + bad.slice(0, 5).join(' / ') + '）' : ''}`);
}

/* 5. #482 代表例の口語訳 */
const exFiles = [];
let exTotal = 0;
for (const w of ['G3056', 'G2596']) { run('build-booklet.cjs', ['--word', w, '--out', path.join(TMP, 'w-' + w), '--date', DATE]); exFiles.push(['単語 ' + w, path.join(TMP, 'w-' + w + '.html')]); }
for (const s of summary) exFiles.push([s.id, path.join(TMP, 'b-' + s.id + '.html')]);
const books = readJson(path.join(PUB, 'books.json')).NT;
const keyOfName = new Map(books.map((b) => [b.name, b.key]));
for (const [label, f] of exFiles) {
  const h = fs.readFileSync(f, 'utf8');
  ok(!/<section class="tx">/.test(h), `${label}：本文ブロックは付かない（箇所中心形のみ）`);
  const exs = [...h.matchAll(/<p class="ex"><span class="k">(?:代表例|候補として現れる箇所)<\/span><span class="ref">(\S+) (\d+):(\d+)<\/span> <span class="gk" lang="grc">([\s\S]*?)<\/span>(<span class="exja">([\s\S]*?)<\/span>)?<\/p>/g)];
  const bad = [];
  for (const e of exs) {
    const [, bn, c, v, gk, , jaH] = e;
    const book = keyOfName.get(bn);
    const al = pubJson(`assets/data/alignment/JA1955/${book}/${c}.json`);
    const segs = al && al.verses[v] ? al.verses[v].segments : null;
    if (!segs) { if (jaH != null) bad.push(`${bn} ${c}:${v} アラインメントが無いのに口語訳がある`); continue; }
    if (jaH == null) { bad.push(`${bn} ${c}:${v} 口語訳が無い`); continue; }
    const jaT = pubJson(`translations/JA1955/${book}/${c}.json`).verses[v];
    if (unesc(jaH.replace(/<\/?b>/g, '')) !== jaT) bad.push(`${bn} ${c}:${v} 口語訳が節本文と不一致`);
    const boldIdx = new Set(gk.split(' ').map((x, i) => (/^<b>/.test(x) ? i + 1 : 0)).filter(Boolean));
    const want = segs.map((s0) => ((s0.tokens || []).some((k) => boldIdx.has(k)) ? `<b>${s0.t}</b>` : s0.t)).join('');
    if (unesc(jaH) !== want) bad.push(`${bn} ${c}:${v} 日本語の太字が対応する区間と違う`);
  }
  const nEx = (h.match(/<p class="ex">/g) || []).length;
  /* NTSDB 0.5.0：確定した用例のある語義が1つも無いパターン（候補としてだけ当たる語義）では代表例 0 件もあり得る。
     空振りの照合にならないよう、代表例の総数が 0 でないことは全ファイルの合計で確かめる（下） */
  exTotal += nEx;
  ok(exs.length === nEx && !bad.length, `${label}：代表例 ${nEx} 件すべてに口語訳（元の語順）、太字は該当語に対応する区間${bad.length ? '（' + bad.slice(0, 3).join(' / ') + '）' : ''}`);
}

ok(exTotal > 0, `代表例の口語訳：照合した代表例の合計 ${exTotal} 件（0 件でない）`);
console.log(fail ? `\nCHECK: FAIL（${fail} 件）` : '\nCHECK: PASS');
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
