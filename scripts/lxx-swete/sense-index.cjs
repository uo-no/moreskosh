'use strict';
/*
 * 七十人訳の見出し語 → NTSDB の見出し（Strong 番号）の索引（キュー #758）。語義そのものは入れない（画面が NTSDB を読む）。
 *   node scripts/lxx-swete/sense-index.cjs           生成済みの章ファイルから作り直す（NTSDB の見出しが増減したとき。原典の取り寄せは要らない）
 *   node scripts/lxx-swete/sense-index.cjs --check   作り直したものと一致するか
 * 引き方（この順。決まらなければ載せない）：
 *   1. 発音記号つきで同じ見出し  2. 対応表 lemma-map.json（spelling・voice・capital）
 *   3. 照合キー（アクセント・気息を除いた形）が同じ見出しが1つだけ。ただし別の語（distinct）と、大文字で始まる見出し語（名の可能性）は除く
 */
const fs = require('fs');
const path = require('path');
const { lemmaKey } = require('./lib.cjs');
const ROOT = path.join(__dirname, '../..');
const D = path.join(ROOT, 'public/assets/data/lxx-swete');

function senseIndex(verses, map) {
  const igsd = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/igsd/index.json'), 'utf8')).filter((e) => e.senses.length);
  const exact = new Map(), byKey = new Map();
  const add = (m, k, s) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(s)) m.get(k).push(s); };
  for (const e of igsd) {
    add(exact, e.lemma.normalize('NFC'), e.strong);
    add(byKey, lemmaKey(e.lemma), e.strong);
    if (/\(/.test(e.lemma)) add(byKey, lemmaKey(e.lemma.replace(/\(.*\)/, '')), e.strong);   /* εἴκοσι(ν) */
  }
  const manual = { ...map.spelling, ...map.voice, ...map.capital };
  for (const [a, b] of Object.entries(manual)) if (!exact.has(b.normalize('NFC'))) throw new Error(`対応表の相手が NTSDB に無い ${a} → ${b}`);
  const seen = new Map();   /* 見出し語 → [冠詞・代名詞の数, ほかの数] */
  for (const v of verses) for (const w of v.w) for (const l of [].concat(w[3] || [])) { if (!seen.has(l)) seen.set(l, [0, 0]); if (w[4]) seen.get(l)['lp'.includes(w[4][0]) ? 0 : 1]++; }
  const senses = {}, closed = [];
  for (const l of [...seen.keys()].sort()) {
    const [p, o] = seen.get(l); if (p > o) closed.push(l);
    const n = l.normalize('NFC'); const k = byKey.get(lemmaKey(l)) || [];
    const hit = exact.get(n) || (manual[l] && exact.get(manual[l].normalize('NFC'))) || (!map.distinct[l] && !/^\p{Lu}/u.test(l) && k.length === 1 ? k : null);
    if (hit) senses[l] = hit;
  }
  const row = (o) => Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n');
  return `{\n"license":"CC BY-SA 4.0",\n"note":"GLAUx lemma -> NTSDB entries (Strong numbers). No senses here and no sense is assigned to the text. closed: lemmas GLAUx mostly tags as article or pronoun.",\n"closed":${JSON.stringify(closed)},\n"senses":{\n${row(senses)}\n}}\n`;
}
module.exports = { senseIndex };

if (require.main === module) {
  const verses = [];
  for (const b of fs.readdirSync(D, { withFileTypes: true })) if (b.isDirectory()) for (const f of fs.readdirSync(path.join(D, b.name))) verses.push(...JSON.parse(fs.readFileSync(path.join(D, b.name, f), 'utf8')).verses);
  const out = senseIndex(verses, require('./lemma-map.json')), file = path.join(D, 'sense-index.json');
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== out) { console.error('sense-index.json が作り直したものと違う（node scripts/lxx-swete/sense-index.cjs）'); process.exit(1); }
    console.log('OK：見出し語の索引は作り直したものと一致');
  } else fs.writeFileSync(file, out);
}
