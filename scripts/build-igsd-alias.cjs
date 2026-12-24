#!/usr/bin/env node
"use strict";
/*
 * build-igsd-alias.cjs — IGSD 別名 Strong → 正規 Strong 対応表の生成（#430）
 *
 * 入力: public/assets/data/igsd/index.json（検索ツール _igsdLoadIndex が語のページの有無の判定に使うのと同じデータ）
 *       final の見出し語が持つ strongs 配列のうち、代表 strong と異なる番号が「別名」。
 * 除外: 自前の igsd/lemmas/G{n}.json を持つ番号（収録語として直接判定できるため、表に入れない）。
 * 出力: public/assets/data/igsd/strong-alias.json  { aliases: { "G2076": "G2258", ... }, tokens, tokenLemmas }
 *
 * tokens・tokenLemmas（#822）: 原文の語の番号と、割り当て先の見出しの番号が違う語の対応。
 *   番号だけでは見出しが決まらない（G1904 は ἐπέρχομαι＝G1904 と ἐπεισέρχομαι＝G1904a の2語）ため、
 *   語（verseId）と、番号＋lemma の2通りで引けるようにする。
 *   対象は lemma ファイルに token_strongs（原文側の番号）を明記した見出しだけ。
 *     tokens:      { "n42021035003": "G1904a", ... }           読書画面（タップした語から見出しへ）
 *     tokenLemmas: { "G1904": { "ἐπεισέρχομαι": "G1904a" } }   検索（番号＋lemma から見出しへ）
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
/* 原文の番号と見出しの番号が違う語（token_strongs を持つ見出しの割り当てから導く） */
const ntDir = path.join(__dirname, '..', 'public', 'bible_data', 'nt');
const headingOf = new Map();   // verseId → 見出し
const declared = [];           // token_strongs を持つ見出し
for (const f of fs.readdirSync(path.join(dir, 'lemmas')).filter(x => x.endsWith('.json')).sort()) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, 'lemmas', f), 'utf8'));
  for (const v of [...Object.keys(d.assignments || {}), ...Object.keys(d.multi_assignments || {})]) headingOf.set(v, d.strong);
  if (d.token_strongs) declared.push(d);
}
const tokens = {}, pairs = new Map();
const own = new Map(declared.map(d => [d.strong, new Set(d.strongs || [d.strong])]));
const allowed = new Map(declared.map(d => [d.strong, new Set(d.token_strongs)]));
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const perPair = new Map();     // 番号＋lemma → 割り当て先の見出し（1つに決まることの確認用）
for (const book of fs.readdirSync(ntDir)) {
  const bd = path.join(ntDir, book);
  if (!fs.statSync(bd).isDirectory()) continue;
  for (const f of fs.readdirSync(bd).filter(x => x.endsWith('.json'))) {
    const arr = JSON.parse(fs.readFileSync(path.join(bd, f), 'utf8'));
    if (!Array.isArray(arr)) continue;
    for (const t of arr) {
      const h = headingOf.get(t.verseId);
      if (!h) continue;
      const k = t.strong + ' ' + norm(t.lemma);
      if (!perPair.has(k)) perPair.set(k, new Set());
      perPair.get(k).add(h);
      if (!allowed.has(h) || own.get(h).has(t.strong)) continue;
      if (!allowed.get(h).has(t.strong)) { console.error('token_strongs に無い番号:', h, t.verseId, t.strong); process.exit(1); }
      tokens[t.verseId] = h;
      pairs.set(k, [t.strong, t.lemma, h]);
    }
  }
}
for (const [k, [s, l, h]] of pairs) {
  if (perPair.get(k).size !== 1) { console.error('番号＋lemma で見出しが決まらない:', s, l, [...perPair.get(k)].join(',')); process.exit(1); }
}
for (const d of declared) for (const s of d.token_strongs) {
  if (![...pairs.values()].some(p => p[0] === s && p[2] === d.strong)) { console.error('token_strongs の番号の語が割り当てに無い:', d.strong, s); process.exit(1); }
}
const num = k => parseInt(k.slice(1), 10) || 0;
const sorted = {};
Object.keys(aliases).sort((a, b) => num(a) - num(b) || (a < b ? -1 : 1)).forEach(k => { sorted[k] = aliases[k]; });
const sortedTokens = {}, tokenLemmas = {};
Object.keys(tokens).sort().forEach(v => { sortedTokens[v] = tokens[v]; });
[...pairs.values()].sort((a, b) => num(a[0]) - num(b[0]) || (a[1] < b[1] ? -1 : 1)).forEach(([s, l, h]) => { (tokenLemmas[s] = tokenLemmas[s] || {})[l] = h; });
const out = JSON.stringify({ _comment: 'igsd/index.json の strongs と lemmas/*.json の token_strongs から機械導出（scripts/build-igsd-alias.cjs）。直接編集しない。', aliases: sorted, tokens: sortedTokens, tokenLemmas }, null, 1) + '\n';
const target = path.join(dir, 'strong-alias.json');
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (cur !== out) { console.error('strong-alias.json is stale'); process.exit(1); }
  console.log('strong-alias.json up to date (' + Object.keys(sorted).length + '・語 ' + Object.keys(tokens).length + ')');
} else {
  fs.writeFileSync(target, out);
  console.log('wrote strong-alias.json: ' + Object.keys(sorted).length + ' aliases, ' + Object.keys(tokens).length + ' tokens');
}
