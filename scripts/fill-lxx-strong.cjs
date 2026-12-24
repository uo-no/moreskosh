#!/usr/bin/env node
/**
 * fill-lxx-strong.cjs — 読書モードの七十人訳（public/bible_data/lxx）の strong 欄を見出し語から付ける（#789）
 *
 * 使い方:
 *   node scripts/fill-lxx-strong.cjs            # 書ごとの付与率を表示（読み取りのみ）
 *   node scripts/fill-lxx-strong.cjs --check    # 規則と食い違う語があれば exit 1（読み取りのみ）
 *   node scripts/fill-lxx-strong.cjs --write    # strong が空で、対応表に見出し語がある語に書き込む
 *
 * 規則：strong ＝ public/bible_data/strong_dict.json[見出し語]（完全一致）。表に無い見出し語は空のまま残す。
 *   - 表は新約（MACULA Greek SBLGNT）の見出し語 → Strong 番号（数字だけ）。取り込み（2026-07-01）の時点からある。
 *   - 先に付いていた32書の 10,318 見出し語は、すべてこの表の値（無い語は空）と一致する。
 *   - 表は見出し語1つに番号1つ。新約で複数の番号を持つ語（ἐγώ・εἰμί・οὗτος など）も代表の1つになる。
 *   - アクセントを外した照合や、2語に割れた見出し語（βαίνω ἀνα など）の組み立てはしない（推測で付けない）。
 * すでに値のある語は書き換えない。書き込みは strong の値だけを置き換え、改行コードと末尾はそのまま残す。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = path.join(__dirname, '..', 'public', 'bible_data');
const LXX = path.join(BASE, 'lxx');
const dict = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(BASE, 'strong_dict.json'), 'utf8'))));
const write = process.argv.includes('--write');
const check = process.argv.includes('--check');

const bad = [];
const sum = { n: 0, had: 0, added: 0 };
for (const book of fs.readdirSync(LXX).sort()) {
  const s = { n: 0, had: 0, added: 0 };
  for (const name of fs.readdirSync(path.join(LXX, book)).filter((f) => /^\d+\.json$/.test(f))) {
    const file = path.join(LXX, book, name);
    const src = fs.readFileSync(file, 'utf8');
    const toks = JSON.parse(src);
    const want = toks.map((t) => dict.get(t.lemma) || '');
    let add = 0;
    toks.forEach((t, i) => {
      s.n++;
      if (t.strong) s.had++;
      else if (want[i]) add++;
      if (t.strong !== want[i]) bad.push(`${t.ref} ${t.lemma} strong=${t.strong || '（空）'} 表=${want[i] || '（無し）'}`);
    });
    s.added += add;
    if (!write || !add) continue;
    let i = 0;
    const out = src.replace(/("strong": ?")([^"]*)(")/g, (m, a, v, z) => {
      const w = want[i++];
      return v === '' && w ? a + w + z : m;
    });
    if (i !== toks.length) throw new Error(`${book}/${name}: strong 欄 ${i} 個、語 ${toks.length} 個`);
    // strong 以外が1つも変わっていないことを確かめてから書く
    const after = JSON.parse(out);
    toks.forEach((t, k) => { t.strong = t.strong || want[k]; });
    if (JSON.stringify(after) !== JSON.stringify(toks)) throw new Error(`${book}/${name}: strong 以外が変わる`);
    fs.writeFileSync(file, out);
  }
  for (const k of Object.keys(sum)) sum[k] += s[k];
  const rate = (x) => (100 * x / s.n).toFixed(1).padStart(5);
  console.log(`${book}\t語 ${s.n}\t付与済み ${s.had}（${rate(s.had)}%）\t${write ? '付けた' : '付けられる'} ${s.added}\t→ ${rate(s.had + s.added)}%`);
}
console.log(`合計\t語 ${sum.n}\t付与済み ${sum.had}\t${write ? '付けた' : '付けられる'} ${sum.added}`);
if (check) {
  if (bad.length) { console.error(`NG：対応表と食い違う語 ${bad.length}\n  ${bad.slice(0, 10).join('\n  ')}`); process.exit(1); }
  console.log('OK：全語が対応表と一致');
}
