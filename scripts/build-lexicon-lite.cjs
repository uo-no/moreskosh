#!/usr/bin/env node
/*
 * lexicon-lite.json の語数（count）と項目の有無を、新約原文（public/bible_data/nt）に合わせる。
 *
 *   node scripts/build-lexicon-lite.cjs          … 書き換える
 *   node scripts/build-lexicon-lite.cjs --check  … 書き換えず、差があれば終了コード 1
 *
 * 全体を一から作る生成器ではない（元の生成手順はリポジトリに残っていない）。
 * 既存の lexicon-lite.json を入力にして、次の 3 つだけを行う。
 *   1. 全項目の count を、原文の同じ lemmaId の語数にする
 *   2. 原文に在って項目が無い語を足す（headword・strong・gloss・count のみ。
 *      headword は原文の lemma、gloss は最初の出現の english）
 *   3. 原文に 1 語も無い項目を外す
 * headword・gloss・gloss_ja・abbottSmith など、既存の項目のほかの欄は変えない。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const PUB = path.resolve(__dirname, '../public');
const NT = path.join(PUB, 'bible_data/nt');
const LITE = path.join(PUB, 'assets/data/lexicon/lexicon-lite.json');
const check = process.argv.includes('--check');

const tokens = new Map(); /* lemmaId → { n, first } */
for (const book of fs.readdirSync(NT, { withFileTypes: true })) {
  if (!book.isDirectory()) continue;
  for (const f of fs.readdirSync(path.join(NT, book.name))) {
    if (!/^\d+\.json$/.test(f)) continue;
    for (const t of JSON.parse(fs.readFileSync(path.join(NT, book.name, f), 'utf8'))) {
      const e = tokens.get(t.lemmaId) || { n: 0, first: t };
      e.n++;
      if (Number(t.globalIdx) < Number(e.first.globalIdx)) e.first = t;
      tokens.set(t.lemmaId, e);
    }
  }
}

const before = fs.readFileSync(LITE, 'utf8');
const lite = JSON.parse(before);
const changed = [], added = [], removed = [];

for (const [id, entry] of Object.entries(lite)) {
  const t = tokens.get(id);
  if (!t) { removed.push(`${id} ${entry.headword}（count ${entry.count}）`); delete lite[id]; continue; }
  if (entry.count !== t.n) { changed.push(`${id} ${entry.headword} ${entry.count}→${t.n}`); entry.count = t.n; }
}
for (const [id, { n, first }] of tokens) {
  if (lite[id]) continue;
  lite[id] = { lemmaId: id, headword: first.lemma, strong: first.strong, language: 'grc', gloss: first.english, count: n };
  added.push(`${id} ${first.lemma} ${n}（${first.english}）`);
}

/* キーは文字コード順、改行なしの 1 行（元の書式） */
const after = JSON.stringify(Object.fromEntries(Object.keys(lite).sort().map((k) => [k, lite[k]])));

for (const [name, list] of [['語数の直し', changed], ['追加', added], ['削除', removed]]) {
  console.log(`${name}：${list.length}`);
  for (const x of list) console.log('  ' + x);
}
console.log(`項目数：${Object.keys(lite).length}`);
if (after === before) console.log('差なし');
else if (check) { console.log('差あり（--check のため書き換えない）'); process.exitCode = 1; }
else { fs.writeFileSync(LITE, after); console.log('書き換えた'); }
