#!/usr/bin/env node
/**
 * build-divided-page.cjs — #639 判断が分かれる箇所の一覧ページ
 *
 * public/assets/data/igsd/divided.json（生成元 scripts/build-igsd-divided.cjs）から、静的な一覧ページ
 * public/ntsdb-divided-page.html を生成する。公開 URL は /ntsdb-divided（public/_redirects で中継）。
 * 日本語のみ（/about-ntsdb と reason が日本語のみのため）。
 *
 * 方針（L-0）：データの読み取りのみ。候補・理由は divided.json の文言をそのまま転記し、
 * どの候補が正しいかは決めない。決定的（時刻・乱数なし）。
 * 実行: node scripts/build-divided-page.cjs [--check]（--check は書き込まず、差分があれば exit 1）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'ntsdb-divided-page.html');
const ORIGIN = 'https://moreskosh.com';
const CHECK = process.argv.includes('--check');

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nfc = (s) => String(s).normalize('NFC');
const stop = (m) => { console.error('STOP: ' + m); process.exit(2); };

const divided = readJson('assets/data/igsd/divided.json');
const books = readJson('books.json').NT;
const bookByKey = new Map(books.map((b) => [b.key, b]));
const bookOrder = new Map(books.map((b, i) => [b.key, i]));
const igsdStrongs = new Set(readJson('assets/data/igsd/index.json').map((e) => e.strong));

const entries = divided.entries.slice().sort((a, b) => {
  const na = Number(a.strong.slice(1)), nb = Number(b.strong.slice(1));
  return na - nb || Number(a.sense) - Number(b.sense);
});
const nEntries = entries.length;
const nTokens = entries.reduce((n, e) => n + e.tokens.length, 0);
if (nEntries !== divided._meta.entries || nTokens !== divided._meta.tokens) stop(`件数が _meta と食い違う（${nEntries}/${nTokens} ≠ ${divided._meta.entries}/${divided._meta.tokens}）`);

const refJa = (r) => { // "HEB 2:7" → ヘブル 2:7
  const [k, cv] = r.split(' ');
  const b = bookByKey.get(k);
  if (!b) stop('不明な書：' + r);
  return `${b.name} ${cv}`;
};
const refUrl = (r) => { const [k, cv] = r.split(' '); const [c, v] = cv.split(':'); return `/ja/${k}/${c}/${v}`; };
const senseLabel = (strong, sid) => {
  const l = readJson(`assets/data/igsd/lemmas/${strong}.json`).senses.find((s) => String(s.id) === String(sid));
  if (!l) stop(`${strong} 語義${sid} が lemma に無い`);
  return l.label;
};

const items = entries.map((e) => {
  if (!igsdStrongs.has(e.strong)) stop(`${e.strong} の語ページが無い`);
  if (!e.reason || !e.reason.ja) stop(`${e.strong} 語義${e.sense} に理由が無い`);
  const lemma = nfc(e.lemma);
  const refs = e.refs.slice().sort((a, b) => {
    const [ka, ca] = a.split(' '), [kb, cb] = b.split(' ');
    const [c1, v1] = ca.split(':').map(Number), [c2, v2] = cb.split(':').map(Number);
    return bookOrder.get(ka) - bookOrder.get(kb) || c1 - c2 || v1 - v2;
  });
  let cand;
  if (e.kind === 'reading') {
    cand = `<p class="sp-cands">${e.readings.map((r) => esc(r.ja)).join('　／　')}</p>`;
  } else {
    cand = `<p class="sp-cands">語義${esc(e.sense)}「${esc(senseLabel(e.strong, e.sense))}」　／　語義${esc(e.rivalSense)}「${esc(senseLabel(e.strong, e.rivalSense))}」</p>`;
  }
  const id = `${e.strong}-${e.sense}`;
  return `<li id="${id}">
<h3><a href="/ja/word/${e.strong}/"><span class="sp-greek" lang="grc">${esc(lemma)}</span></a> <span class="sp-id">${e.strong}</span>　語義${esc(e.sense)}「${esc(e.label)}」</h3>
<p class="sp-ref">対象箇所（${e.tokens.length}件）：${refs.map((r) => `<a href="${refUrl(r)}">${esc(refJa(r))}</a>`).join('、')}</p>
<p class="sp-note">${e.kind === 'reading' ? `競合する候補（読み${e.axis ? `。分かれる観点：${esc(e.axis)}` : ''}）` : '競合する候補（語義）'}</p>
${cand}
<p class="sp-note sp-reason">理由：${esc(e.reason.ja)}</p>
<p><a href="/ja/word/${e.strong}/">${esc(lemma)} の語のページを見る</a></p>
</li>`;
});

const title = '判断が分かれる箇所の一覧｜NTSDB';
const desc = `NTSDB で候補を一つに決め切れなかった${nEntries}項目・${nTokens}件について、競合する候補とその理由を一覧にしたページです。`;
const html = `<!doctype html>
<!-- 生成物（scripts/build-divided-page.cjs。データ：assets/data/igsd/divided.json）。直接編集しない。 -->
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${ORIGIN}/ntsdb-divided">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}/ntsdb-divided">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/static-pages.css">
</head>
<body>
<header class="sp-top"><a href="/about-ntsdb">NTSDB の作り方</a></header>
<main class="sp-main">
<h1>判断が分かれる箇所の一覧</h1>
<p class="sp-note">全${nEntries}項目・${nTokens}件。候補を一つに決め切れなかった箇所について、競合する候補と、その理由を示します。どの候補が正しいかは、ここでは決めていません。説明は <a href="/about-ntsdb#ab-s4">NTSDB の作り方 §4</a> にあります。</p>
<ol class="sp-ex">
${items.join('\n')}
</ol>
</main>
</body>
</html>
`;

const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
const changed = cur !== html;
if (changed && !CHECK) fs.writeFileSync(OUT, html);
console.log(JSON.stringify({ entries: nEntries, tokens: nTokens, out: path.relative(ROOT, OUT), changed, check: CHECK }));
if (CHECK && changed) process.exit(1);
