#!/usr/bin/env node
/**
 * fill-lxx-strong.cjs — 読書モードの七十人訳（public/bible_data/lxx）の strong 欄を作り直す（#789・#832）
 *
 * 使い方:
 *   node scripts/fill-lxx-strong.cjs            # 書ごとの付与率と、変わる語の内訳を表示（読み取りのみ）
 *   node scripts/fill-lxx-strong.cjs --check    # 規則と食い違う語があれば exit 1（読み取りのみ）
 *   node scripts/fill-lxx-strong.cjs --write    # 規則どおりに書き込む（何度実行しても同じ結果）
 *
 * 規則（新約の原文と同じ付け方。本人の決定 2026-12-24、docs/audits/2026-12-24-lxx-strong.md）：
 *   1. 新約の見出し語を決める：対応表 public/bible_data/strong_dict.json にある見出し語はそのまま。
 *      無ければ、承認済みの一覧 scripts/data/lxx-strong/lemmas.json（ἔρχομαι εἰς → εἰσέρχομαι など）で読み替える。どちらにも無ければ空。
 *   2. 新約で番号が1つの語は、その番号。2つ以上の語（ἐγώ・εἰμί など）は、新約の同じ語形の番号。
 *      語形の番号が割れるときは、例外が5%以下（8語以上）なら多い方。
 *   3. 語形で決まらない語は、対応表にある見出し語なら表の番号。一覧で読み替えた見出し語なら空（推測で付けない）。
 * 新約に無い語は空が正しい（Strong 番号は新約の語の番号）。
 * 書き込みは strong の値だけを置き換え、改行コードと末尾はそのまま残す。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { nfc, loadDict, ntNumbers } = require('./lib/lxx-strong.cjs');

const BASE = path.join(__dirname, '..', 'public', 'bible_data');
const LXX = path.join(BASE, 'lxx');
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const chapters = (dir) => fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f));
const dict = loadDict(J(path.join(BASE, 'strong_dict.json')));
const approved = new Map(Object.entries(J(path.join(__dirname, 'data/lxx-strong/lemmas.json')).lemmas).map(([a, b]) => [nfc(a), nfc(b)]));
const NT = path.join(BASE, 'nt');
const { ntNum, numberFor } = ntNumbers(fs.readdirSync(NT).flatMap((b) => chapters(path.join(NT, b)).flatMap((f) => J(path.join(NT, b, f)))));
for (const [a, b] of approved) {
  if (dict.has(a)) throw new Error(`一覧の ${a} は対応表にもある`);
  if (!ntNum.has(b)) throw new Error(`一覧の ${a} → ${b} が新約の見出し語に無い`);
}

function rule(t) {
  const l = nfc(t.lemma);
  if (dict.has(l)) {
    const x = numberFor(l, t.text);
    return x ? { s: x.s, how: '対応表・' + x.how } : { s: dict.get(l), how: ntNum.has(l) ? '対応表・語形で決まらず表の番号' : '対応表・今の新約に無い見出し' };
  }
  if (!approved.has(l)) return { s: '', how: '空：対応表にも一覧にも無い' };
  const x = numberFor(approved.get(l), t.text);
  return x ? { s: x.s, how: '一覧・' + x.how } : { s: '', how: '空：一覧にあるが語形で決まらない' };
}

const write = process.argv.includes('--write');
const check = process.argv.includes('--check');
const bad = [];
const how = new Map();   /* 決め方 → 語数・変わる語数 */
const sum = { n: 0, had: 0, will: 0, diff: 0 };
for (const book of fs.readdirSync(LXX).sort()) {
  const s = { n: 0, had: 0, will: 0, diff: 0 };
  for (const name of chapters(path.join(LXX, book))) {
    const file = path.join(LXX, book, name);
    const src = fs.readFileSync(file, 'utf8');
    const toks = JSON.parse(src);
    const want = toks.map(rule);
    let diff = 0;
    toks.forEach((t, i) => {
      const w = want[i], h = how.get(w.how) || how.set(w.how, { n: 0, diff: 0 }).get(w.how);
      s.n++; h.n++;
      if (t.strong) s.had++;
      if (w.s) s.will++;
      if (t.strong === w.s) return;
      diff++; h.diff++;
      bad.push(`${t.ref} ${t.lemma} ${t.text} strong=${t.strong || '（空）'} 規則=${w.s || '（空）'}`);
    });
    s.diff += diff;
    if (!write || !diff) continue;
    let i = 0;
    const out = src.replace(/("strong": ?")([^"]*)(")/g, (m, a, v, z) => a + want[i++].s + z);
    if (i !== toks.length) throw new Error(`${book}/${name}: strong 欄 ${i} 個、語 ${toks.length} 個`);
    // strong 以外が1つも変わっていないことを確かめてから書く
    const after = JSON.parse(out);
    toks.forEach((t, k) => { t.strong = want[k].s; });
    if (JSON.stringify(after) !== JSON.stringify(toks)) throw new Error(`${book}/${name}: strong 以外が変わる`);
    fs.writeFileSync(file, out);
  }
  for (const k of Object.keys(sum)) sum[k] += s[k];
  const rate = (x) => (100 * x / s.n).toFixed(1).padStart(5);
  console.log(`${book}\t語 ${s.n}\t付与済み ${s.had}（${rate(s.had)}%）\t${write ? '変えた' : '変わる'} ${s.diff}\t→ ${rate(s.will)}%`);
}
console.log(`合計\t語 ${sum.n}\t付与済み ${sum.had}（${(100 * sum.had / sum.n).toFixed(2)}%）\t${write ? '変えた' : '変わる'} ${sum.diff}\t→ ${sum.will}（${(100 * sum.will / sum.n).toFixed(2)}%）`);
console.log('\n決め方\t語\tうち変わる');
for (const [k, v] of [...how].sort((a, b) => b[1].n - a[1].n)) console.log(`${k}\t${v.n}\t${v.diff}`);
if (check) {
  if (bad.length) { console.error(`NG：規則と食い違う語 ${bad.length}\n  ${bad.slice(0, 10).join('\n  ')}`); process.exit(1); }
  console.log('OK：全語が規則と一致');
}
