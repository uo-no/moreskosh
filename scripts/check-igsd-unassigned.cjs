#!/usr/bin/env node
/**
 * scripts/check-igsd-unassigned.cjs — 語義割り当て対象範囲の未割り当てトークンの突き合わせ（READ ONLY・キュー #486）
 *
 * bible_data（nt）の全トークンと public/assets/data/igsd/sense-map-gi.json を突き合わせ、
 * 「語義割り当ての対象範囲」のうち割り当てが付いていないトークンを (lemma, strong) ごとに数える。
 *
 * 対象範囲 = 固有名詞（type: proper）を除き、かつ strong（"+" 連結なら構成要素のいずれか）が
 *            index.json の見出し語（strong / strongs）に含まれるトークン。
 *            ＝ 辞書に項目のない機能語は対象外。
 *
 * 使い方: node scripts/check-igsd-unassigned.cjs [--expect N]
 *   --expect N : 未割り当ての総数が N でなければ終了コード 1
 * 何も書かない。bible_data / igsd は読むだけ。
 */
const fs = require("fs");
const path = require("path");
const PUB = path.resolve(__dirname, "..", "public");
const gi = JSON.parse(fs.readFileSync(path.join(PUB, "assets/data/igsd/sense-map-gi.json"), "utf8"));
const idx = JSON.parse(fs.readFileSync(path.join(PUB, "assets/data/igsd/index.json"), "utf8"));
const covered = new Set();
for (const e of idx) { covered.add(e.strong); for (const s of e.strongs || []) covered.add(s); }
const comps = (s) => String(s).split("+").filter(Boolean).map((x) => (/^[GH]/.test(x) ? x : "G" + x));

const ntDir = path.join(PUB, "bible_data/nt");
let total = 0, proper = 0, inScope = 0;
const un = new Map();
for (const b of fs.readdirSync(ntDir).sort()) {
  for (const f of fs.readdirSync(path.join(ntDir, b))) {
    for (const t of JSON.parse(fs.readFileSync(path.join(ntDir, b, f), "utf8"))) {
      total++;
      if (t.type === "proper") { proper++; continue; }
      if (!comps(t.strong).some((c) => covered.has(c))) continue;
      inScope++;
      if (gi[t.globalIdx]) continue;
      const k = `${t.lemma} ${t.strong}`;
      (un.get(k) || un.set(k, []).get(k)).push(t.ref);
    }
  }
}
let n = 0;
console.log(`tokens=${total} proper=${proper} inScope=${inScope} assigned(sense-map-gi keys)=${Object.keys(gi).length}`);
for (const [k, refs] of un) { n += refs.length; console.log(`  ${k}: ${refs.length}  e.g. ${refs.slice(0, 3).join(" | ")}`); }
console.log(`UNASSIGNED=${n}`);
const i = process.argv.indexOf("--expect");
if (i > 0 && Number(process.argv[i + 1]) !== n) { console.error(`FAIL: expected ${process.argv[i + 1]}`); process.exit(1); }
