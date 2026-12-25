#!/usr/bin/env node
/*
 * lexicon-lite.json の語数（count）と項目の有無を、新約原文（public/bible_data/nt）に合わせる。
 *
 *   node scripts/build-lexicon-lite.cjs          … 書き換える
 *   node scripts/build-lexicon-lite.cjs --check  … 書き換えず、差があれば終了コード 1
 *
 * 全体を一から作る生成器ではない（元の生成手順はリポジトリに残っていない）。
 * 既存の lexicon-lite.json を入力にして、次の 6 つだけを行う。
 *   1. 全項目の count を、原文の同じ lemmaId の語数にする
 *   2. 原文に在って項目が無い語を足す（headword・strong・gloss・count のみ。
 *      headword は原文の lemma、gloss は最初の出現の english）
 *   3. 原文に 1 語も無い項目を外す
 *   4. 番号の行が別の語の項目（assets/data/lexicon/dict-other-word.json、#825）の gloss_ja・abbottSmith を
 *      外す。同じ見出し語の行があれば、その行の説明（TSV の description_ja）に置き換える
 *   5. 同じ番号の行が2つある項目（同じファイルの duplicates、#824）の abbottSmith を、使う行の説明にする。
 *      gloss_ja は、その説明の【語義】の最初の区切り（検索ツールの _asJaMeaning と同じ）にする。
 *      【語義】が無い・ギリシャ語が混じるときは gloss_ja を変えない
 *   6. 見出し語が、原文でその番号を使うどの語とも違う項目（#837）の headword を、原文の語（いちばん多いもの）にする
 * 4 では、2つの番号の行が入れ替わっているとき（1622・1623）の gloss_ja を付け替え先の説明から取り、split の番号
 * （行の見出しの語も原文にある）では、その語の説明を byLemma に入れる（#837）。
 * TSV の説明そのものを直した番号（2096）は、直した説明を写す（#837）。見出し語を直した番号（5233、#844）と、
 * TSV の【語義】に混ざったハングルを除いた番号（474、#848）は、gloss_ja も写す。
 * 同じ番号の別の語（一覧の words、#844）は、その語の gloss・gloss_ja・abbottSmith を byLemma に入れる。
 * gloss・gloss_ja・abbottSmith など、既存の項目のほかの欄は変えない。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const { abbottLines } = require('./lib/abbott-rows.cjs');
require('../public/app/state/nt-corrections.js');   /* 新約原文の語の訂正表（globalThis.NtCorrections）。見出し語の訂正（#844）を含む */
const PUB = path.resolve(__dirname, '../public');
const NT = path.join(PUB, 'bible_data/nt');
const LITE = path.join(PUB, 'assets/data/lexicon/lexicon-lite.json');
const check = process.argv.includes('--check');

const tokens = new Map(); /* lemmaId → { n, first } */
for (const book of fs.readdirSync(NT, { withFileTypes: true })) {
  if (!book.isDirectory()) continue;
  for (const f of fs.readdirSync(path.join(NT, book.name))) {
    if (!/^\d+\.json$/.test(f)) continue;
    for (const t of NtCorrections.apply(JSON.parse(fs.readFileSync(path.join(NT, book.name, f), 'utf8')))) {
      const e = tokens.get(t.lemmaId) || { n: 0, first: t, lemmas: new Map() };
      e.n++;
      e.lemmas.set(t.lemma, (e.lemmas.get(t.lemma) || 0) + 1);
      if (Number(t.globalIdx) < Number(e.first.globalIdx)) e.first = t;
      tokens.set(t.lemmaId, e);
    }
  }
}

const before = fs.readFileSync(LITE, 'utf8');
const lite = JSON.parse(before);
const changed = [], added = [], removed = [], renamed = [];
/* 見出しの比較：アクセント・気息・語末の σ とかっこの中は見ない */
const bare = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]|\(.*?\)/g, '').toLowerCase().replace(/ς/g, 'σ').trim();

for (const [id, entry] of Object.entries(lite)) {
  const t = tokens.get(id);
  if (!t) { removed.push(`${id} ${entry.headword}（count ${entry.count}）`); delete lite[id]; continue; }
  if (entry.count !== t.n) { changed.push(`${id} ${entry.headword} ${entry.count}→${t.n}`); entry.count = t.n; }
  if (![...t.lemmas.keys()].some((l) => bare(l) === bare(entry.headword))) {
    const lemma = [...t.lemmas].sort((a, b) => b[1] - a[1])[0][0];
    renamed.push(`${id} ${entry.headword}→${lemma}`);
    entry.headword = lemma;
  }
}
for (const [id, { n, first }] of tokens) {
  if (lite[id]) continue;
  lite[id] = { lemmaId: id, headword: first.lemma, strong: first.strong, language: 'grc', gloss: first.english, count: n };
  added.push(`${id} ${first.lemma} ${n}（${first.english}）`);
}

/* 説明の【語義】の最初の区切り（検索ツールの _asJaMeaning と同じ）。ギリシャ語が混じるときは '' */
function firstSense(desc) {
  const m = /【語義】([^【]*)/.exec(desc || '');
  const ja = m ? m[1].replace(/（[^）]*）/g, '').split(/[；。：]/)[0].trim() : '';
  return /[Ͱ-Ͽἀ-῿]/.test(ja) ? '' : ja;
}

/* 別の語の説明を外す（#825） */
const DATA = path.join(PUB, 'assets/data');
const { entries: other, duplicates, words } = JSON.parse(fs.readFileSync(path.join(DATA, 'lexicon/dict-other-word.json'), 'utf8'));
const tsvJa = new Map(abbottLines(fs.readFileSync(path.join(DATA, 'abbott-smith.tsv'), 'utf8')).slice(1)
  .map((l) => l.split('\t')).map((c) => [(c[0] || '').trim(), (c[4] || '').trim()]));
for (const [n, o] of Object.entries(other)) {
  const entry = lite[`grc:G${n}`];
  if (!entry || entry.headword !== o.headword) continue;
  const src = o.use ? lite[`grc:G${o.use}`] : null;
  const swapped = !!o.use && !!other[o.use] && other[o.use].use === n;   /* 2つの行が互いに入れ替わっている（#837） */
  const next = {
    gloss_ja: swapped ? firstSense(tsvJa.get(o.use)) : src && src.headword === o.headword ? src.gloss_ja : undefined,
    abbottSmith: (o.use && tsvJa.get(o.use)) || undefined,
    byLemma: o.split ? { [o.row]: { abbottSmith: tsvJa.get(n) } } : undefined,
  };
  for (const [key, value] of Object.entries(next)) {
    if (value) entry[key] = value;
    else delete entry[key];
  }
}

/* TSV の日本語の説明そのものを直した番号は、直した説明を写す（#837：2096 Εὕα に εὖγε の説明が入っていた） */
for (const n of ['2096']) if (lite[`grc:G${n}`]) lite[`grc:G${n}`].abbottSmith = tsvJa.get(n);

/* その番号の行の説明と短い意味にする番号。
   5233：見出し語を ὑπερβάλλω → ὑπερβαίνω に直した（#844）。474：ἀντιβάλλω の【語義】に混ざったハングルを除いた（#848） */
for (const n of ['5233', '474']) {
  const entry = lite[`grc:G${n}`];
  entry.abbottSmith = tsvJa.get(n);
  entry.gloss_ja = firstSense(entry.abbottSmith);
}

/* 同じ番号の別の語（#844）：短い英語・日本語と説明を、語ごとに置く */
for (const [n, own] of Object.entries(words)) {
  const entry = lite[`grc:G${n}`];
  for (const [w, o] of Object.entries(own)) {
    const e = { ...((entry.byLemma || {})[w] || {}), gloss: o.gloss };
    if (o.description) { e.abbottSmith = o.description; e.gloss_ja = firstSense(o.description); }
    entry.byLemma = { ...entry.byLemma, [w]: e };
  }
}

/* 番号が重複する項目は、使う行の説明にそろえる（#824） */
for (const n of Object.keys(duplicates)) {
  const entry = lite[`grc:G${n}`];
  if (!entry) continue;
  entry.abbottSmith = tsvJa.get(n);
  const ja = firstSense(entry.abbottSmith);
  if (ja) entry.gloss_ja = ja;
}

/* キーは文字コード順、改行なしの 1 行（元の書式） */
const after = JSON.stringify(Object.fromEntries(Object.keys(lite).sort().map((k) => [k, lite[k]])));

for (const [name, list] of [['語数の直し', changed], ['追加', added], ['削除', removed], ['見出し語の直し', renamed]]) {
  console.log(`${name}：${list.length}`);
  for (const x of list) console.log('  ' + x);
}
console.log(`項目数：${Object.keys(lite).length}`);
if (after === before) console.log('差なし');
else if (check) { console.log('差あり（--check のため書き換えない）'); process.exitCode = 1; }
else { fs.writeFileSync(LITE, after); console.log('書き換えた'); }
