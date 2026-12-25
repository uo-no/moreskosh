'use strict';
/*
 * abbott-rows.cjs — abbott-smith.tsv で同じ番号の行が2つ以上あるとき、どの行を使うかを決める（キュー #824）
 *
 * 決めた行は public/assets/data/lexicon/dict-other-word.json の duplicates に置く（番号 → row＝使う行の見出し、
 * hidden＝使わない行の見出し）。検索ツール（search-tool.js の _loadAbbott）も同じ一覧を読む。
 * 一覧に無い重複、一覧と TSV の食い違いは止める（「後の行が勝つ」で本来の説明が隠れるのを防ぐ）。
 */
const fs = require('fs');
const path = require('path');

const LIST = path.join(__dirname, '..', '..', 'public', 'assets', 'data', 'lexicon', 'dict-other-word.json');

/* TSV の文字列 → 使わない行を除いた行の文字列の配列（見出し行を含む。順番は元のまま） */
function abbottLines(text) {
  const duplicates = JSON.parse(fs.readFileSync(LIST, 'utf8')).duplicates;
  const lines = text.split(/\r?\n/);
  const lemmas = new Map();
  const key = (line) => line.split('\t').slice(0, 2).map((x) => (x || '').trim().normalize('NFC'));
  for (const line of lines) {
    const [n, lemma] = key(line);
    if (n) lemmas.set(n, [...(lemmas.get(n) || []), lemma]);
  }
  const bad = [];
  for (const [n, found] of lemmas) {
    const d = duplicates[n];
    if (found.length < 2 ? d : !d || [d.row, d.hidden].sort().join('\t') !== [...found].sort().join('\t')) bad.push(`${n}（${found.join('・')}）`);
  }
  for (const n of Object.keys(duplicates)) if (!lemmas.has(n)) bad.push(`${n}（行なし）`);
  if (bad.length) throw new Error(`abbott-smith.tsv の番号の重複が dict-other-word.json の duplicates と合わない：${bad.join(' / ')}`);
  return lines.filter((line) => {
    const [n, lemma] = key(line);
    return !duplicates[n] || lemma === duplicates[n].row;
  });
}

module.exports = { abbottLines };
