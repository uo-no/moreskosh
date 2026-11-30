#!/usr/bin/env node
"use strict";
/*
 * build-igsd-alias.cjs — IGSD 別名 Strong → 正規 Strong 対応表の生成（#430）
 *
 * 入力: public/assets/data/igsd/index.json（検索ツール _igsdLoadIndex が語のページの有無の判定に使うのと同じデータ）
 *       final の見出し語が持つ strongs 配列のうち、代表 strong と異なる番号が「別名」。
 * 除外: 自前の igsd/lemmas/G{n}.json を持つ番号（収録語として直接判定できるため、表に入れない）。
 * 出力: public/assets/data/igsd/strong-alias.json  { aliases: { "G2076": "G2258", ... } }
 *
 * 使い方: node scripts/build-igsd-alias.cjs          （生成）
 *         node scripts/build-igsd-alias.cjs --check  （差分があれば終了コード1）
 */
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'public', 'assets', 'data', 'igsd');
const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const aliases = {};
for (const e of index) {
  if (!e || e.status !== 'final') continue;
  for (const s of e.strongs || []) {
    if (s === e.strong) continue;
    if (fs.existsSync(path.join(dir, 'lemmas', s + '.json'))) continue;
    if (Object.prototype.hasOwnProperty.call(aliases, s) && aliases[s] !== e.strong) {
      console.error('conflict:', s, aliases[s], e.strong); process.exit(1);
    }
    aliases[s] = e.strong;
  }
}
const num = k => parseInt(k.slice(1), 10) || 0;
const sorted = {};
Object.keys(aliases).sort((a, b) => num(a) - num(b) || (a < b ? -1 : 1)).forEach(k => { sorted[k] = aliases[k]; });
const out = JSON.stringify({ _comment: 'igsd/index.json の strongs から機械導出（scripts/build-igsd-alias.cjs）。直接編集しない。', aliases: sorted }, null, 1) + '\n';
const target = path.join(dir, 'strong-alias.json');
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (cur !== out) { console.error('strong-alias.json is stale'); process.exit(1); }
  console.log('strong-alias.json up to date (' + Object.keys(sorted).length + ')');
} else {
  fs.writeFileSync(target, out);
  console.log('wrote strong-alias.json: ' + Object.keys(sorted).length + ' aliases');
}
