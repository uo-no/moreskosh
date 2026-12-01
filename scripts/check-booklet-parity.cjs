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
for (const [range, id] of [['ROM 1:1', 'rom-1-1'], ['ROM 1', 'rom-1']]) {
  run('build-ngsd-pdf-sample.cjs', ['--range', range, '--out', path.join(TMP, 's-' + id), '--date', DATE, '--no-pdf']);
  run('build-booklet.cjs', ['--range', range, '--out', path.join(TMP, 'b-' + id), '--date', DATE]);
  ok(sameAsSample(path.join(TMP, 's-' + id + '.html'), path.join(TMP, 'b-' + id + '.html')), `範囲 ${range}：サンプル生成器と組版部品の HTML がバイト単位で同一（出典欄の GLAUx の1行を除く。その行は1回ある）`);
  const bh = fs.readFileSync(path.join(TMP, 'b-' + id + '.html'), 'utf8');
  ok(!/class="ex"|\.ex \{/.test(bh), `範囲 ${range}：代表例（#445）は付かない（代表例の行・CSS なし）`);
}
const normGen = (h) => h.replace(/<dt>生成日<\/dt><dd>\d{4}-\d{2}-\d{2}<\/dd>/, '<dt>生成日</dt><dd>DATE</dd>');

/* 2. 検索モード */
const html = fs.readFileSync(path.join(PUB, 'search-tool.html'), 'utf8');
const morphJp = {};
for (const [axis, name] of [['pos', 'POS'], ['case', 'CASE'], ['num', 'NUM'], ['gen', 'GEN'], ['tense', 'TENSE'], ['voice', 'VOICE'], ['mood', 'MOOD']]) {
  const m = new RegExp(`const MORPH_${name} = \\[([\\s\\S]*?)\\];`).exec(html);
  morphJp[axis] = {};
  for (const x of (m ? m[1] : '').matchAll(/code:'([^']+)',jp:'([^']+)'/g)) morphJp[axis][x[1]] = x[2];
}
const igsdIndex = readJson(path.join(PUB, 'assets/data/igsd/index.json'));
const senseMap = readJson(path.join(PUB, 'assets/data/igsd/sense-map-gi.json'));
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
  ok(nSense === nEx, `${s.id}：全文の語義 ${nSense}・代表例 ${nEx}（#445：全文の語義ごとに1つ）`);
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

console.log(fail ? `\nCHECK: FAIL（${fail} 件）` : '\nCHECK: PASS');
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
