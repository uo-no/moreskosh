#!/usr/bin/env node
'use strict';
// 赤版・語義目録と BDB の照合（キュー #982）：判定の原稿から、画面に「照合済み」と出す語義の一覧と件数を作る
//
//   node hebrew/tools/build-bdb-check.cjs                       # catalog/bdb/checked.json・stats.json を書く
//   node hebrew/tools/build-bdb-check.cjs --check               # 書かずに、置いてあるファイルとの一致だけ確かめる
//   node hebrew/tools/build-bdb-check.cjs --check --bdb <HebrewLexicon>   # BDB の項目 id が素材にあることも確かめる
//
// 入力：catalog/OT-*.json（語義目録）、catalog/bdb/source/checks.tsv（1語義1行の判定）・missing.tsv・bdb-only.tsv
// 出力：catalog/bdb/checked.json { "見出しの番号": [照合できた語義の番号] }、stats.json（件数）
//
// 「照合済み」は、語義の区分が BDB の説明と合うことを確かめたという意味で、用例への割り当てや語義の確定ではない。
// 判定の無い語義・照合したあとで文の変わった語義があると止まる（古い判定のまま「照合済み」を出さない）。
// BDB は 1906年版（パブリックドメイン）。電子データは OpenScriptures HebrewLexicon（CC BY 4.0）。骨格のデータで、BDB の全文ではない。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CAT = path.join(__dirname, '..', 'catalog'), DIR = path.join(CAT, 'bdb');
const args = process.argv.slice(2), CHECK = args.includes('--check');
const bdbDir = args.includes('--bdb') ? args[args.indexOf('--bdb') + 1] : null;
const BANDS = ['OT-100', 'OT-20-99', 'OT-5-19', 'OT-1-4'];
const errors = [];
const rowsOf = (f) => fs.readFileSync(path.join(DIR, 'source', f), 'utf8').split('\n').filter((l) => l && !l.startsWith('//')).map((l) => l.split('\t'));
const print = (s) => crypto.createHash('sha1').update(`${s.label}|${s.definition}`).digest('hex').slice(0, 8);

const senses = new Map(), entries = new Map();
for (const b of BANDS) for (const e of JSON.parse(fs.readFileSync(path.join(CAT, `${b}.json`), 'utf8')).entries) {
  entries.set(e.no, { band: b, senses: e.senses });
  for (const s of e.senses) senses.set(`${e.no}:${s.n}`, { s, band: b });
}
const ids = bdbDir ? new Set([...fs.readFileSync(path.join(bdbDir, 'BrownDriverBriggs.xml'), 'utf8').matchAll(/<entry\b[^>]*?\bid="([^"]+)"/g)].map((m) => m[1])) : null;

const checked = {}, seen = new Set(), stats = { senses: {}, method: {}, reasons: {}, byBand: {} };
const add = (o, k) => { o[k] = (o[k] || 0) + 1; };
for (const [no, n, verdict, how, bdb, fp, , note] of rowsOf('checks.tsv')) {
  const k = `${no}:${n}`, t = senses.get(k);
  if (!t) { errors.push(`目録に無い語義の判定: ${k}`); continue; }
  if (seen.has(k)) errors.push(`判定が重複: ${k}`);
  seen.add(k);
  if (!['一致', '不一致', '項目なし'].includes(verdict)) errors.push(`判定の値が不明: ${k} ${verdict}`);
  if (fp !== print(t.s)) errors.push(`照合したあとで文が変わった語義: ${k}「${t.s.label}」`);
  if (verdict === '一致' && (!bdb || !['機', '読'].includes(how))) errors.push(`根拠の無い「一致」: ${k}`);
  if (verdict === '不一致' && !note) errors.push(`理由の無い「不一致」: ${k}`);
  if (ids) for (const i of bdb.split('+').filter(Boolean)) if (!ids.has(i)) errors.push(`BDB に無い項目: ${k} ${i}`);
  add(stats.senses, verdict);
  const o = stats.byBand[t.band] || (stats.byBand[t.band] = {});
  add(o, verdict);
  if (verdict === '一致') { add(stats.method, how); (checked[no] || (checked[no] = [])).push(Number(n)); } else add(stats.reasons, note ? note.split('：')[0] : '項目なし');
}
for (const k of senses.keys()) if (!seen.has(k)) errors.push(`判定の無い語義: ${k}`);
stats.entries = { すべて照合済み: 0, 一部だけ: 0, 照合済みなし: 0 };
for (const [no, e] of entries) { const c = (checked[no] || []).length; stats.entries[c === e.senses.length ? 'すべて照合済み' : c ? '一部だけ' : '照合済みなし']++; }
stats.missing = {};
for (const r of rowsOf('missing.tsv')) { if (!entries.has(Number(r[0])) || r.length !== 4) errors.push(`missing.tsv の行が正しくない: ${r.join(' ')}`); add(stats.missing, r[1]); }
const only = rowsOf('bdb-only.tsv');
stats.bdbOnly = { entries: only.length, definitions: only.reduce((a, r) => a + Number(r[4]), 0) };

if (errors.length) { errors.slice(0, 40).forEach((e) => console.log(`FAIL  ${e}`)); console.log(`FAIL  ${errors.length} 件`); process.exit(1); }
const out = {
  'checked.json': `{\n${Object.keys(checked).map(Number).sort((a, b) => a - b).map((no) => `"${no}":${JSON.stringify(checked[no].sort((a, b) => a - b))}`).join(',\n')}\n}\n`,
  'stats.json': `${JSON.stringify(stats, null, 1)}\n`,
};
let diff = 0;
for (const [f, text] of Object.entries(out)) {
  const p = path.join(DIR, f);
  if (!CHECK) fs.writeFileSync(p, text);
  else if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text) { diff++; console.log(`DIFF  ${f}`); }
}
console.log(`${CHECK ? (diff ? 'FAIL' : 'PASS') : '書いた'}  語義 ${seen.size}：${JSON.stringify(stats.senses)}${ids ? '／BDB の項目 id を確認' : ''}`);
process.exit(diff ? 1 : 0);
