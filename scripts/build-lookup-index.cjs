#!/usr/bin/env node
"use strict";
/*
 * build-lookup-index.cjs — FishGate の「調べる」（キュー #739）が使う、新約の語の軽い索引
 *
 * 入力（読むだけ・書き換えない）:
 *   - public/bible_data/nt/<書>/<章>.json   NT 全260章のトークン
 *   - scripts/igsd-author-map.json          著者 → 書（著者別の語義分布と同じ対応表）
 *
 * 出力（public/assets/data/lookup/）:
 *   - nt.json  { meta, lemmas:[見出し語（NFC）], forms:[[品詞,格,数,性,人称,時制,態,法]], roles:[役割],
 *               books:[{ key, ch:[[節,語数, 節,語数, …], …], l:[見出し語の番号…], f:[形の番号…], r:"役割の番号（1字1語）" }] }
 *               語の verseId は 書・章・節・節の中の位置から決まる（生成時に全件で確かめる）ので持たない。
 *   - text/<書>.json  { "<章>": { "<節>": "本文（語を空白1つで区切り、句読点は語に付けたまま）" } }  結果の行に出す分だけを書ごとに取る
 *
 * 値はすべて bible_data のまま（役割の無い語は無いまま。推定・補完はしない）。語義は持たない（画面が sense-map.json を引く）。
 *
 * 使い方:
 *   node scripts/build-lookup-index.cjs           生成
 *   node scripts/build-lookup-index.cjs --check   生成し直した結果が出力と一致するか（書き込まない）
 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
require(path.join(ROOT, 'public/app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const SRC = path.join(ROOT, "public/bible_data/nt");
const OUT = path.join(ROOT, "public/assets/data/lookup");
const FORM = ["class", "case", "number", "gender", "person", "tense", "voice", "mood"];
const NT = ["MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"];

function build() {
  const pool = () => { const m = new Map(), list = []; return { list, id: (k, v) => { if (!m.has(k)) { m.set(k, list.length); list.push(v === undefined ? k : v); } return m.get(k); } }; };
  const lemmas = pool(), forms = pool(), roles = pool();
  roles.id("");
  const files = {};
  const books = NT.map((key, bi) => {
    const dir = path.join(SRC, key);
    const n = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).length;
    const bk = { key, ch: [], l: [], f: [], r: "" };
    const text = {};
    for (let c = 1; c <= n; c++) {
      const toks = NtCorrections.apply(JSON.parse(fs.readFileSync(path.join(dir, `${c}.json`), "utf8")));
      const vs = [];
      text[c] = {};
      let last = 0;
      for (const t of toks) {
        const v = Number(t.verse);
        if (v !== last) {
          if (v < last) throw new Error(`節の順が戻る: ${t.ref}`);
          vs.push(v, 0); last = v; text[c][v] = "";
        }
        const i = ++vs[vs.length - 1];
        const vid = `n${40 + bi}${String(c).padStart(3, "0")}${String(v).padStart(3, "0")}${String(i).padStart(3, "0")}`;
        if (vid !== t.verseId) throw new Error(`verseId が並びと合わない: ${t.verseId} ≠ ${vid}`);
        if (/\s/.test(t.text + (t.after || "").trim())) throw new Error(`語に空白がある: ${t.ref}`);
        bk.l.push(lemmas.id(String(t.lemma).normalize("NFC")));
        const f = FORM.map((k) => t[k] || "");
        bk.f.push(forms.id(f.join("|"), f));
        bk.r += roles.id(t.role || "").toString(36);
        text[c][v] += (i > 1 ? " " : "") + t.text + (t.after || "").trim();
      }
      bk.ch.push(vs);
    }
    files[`text/${key}.json`] = JSON.stringify(text);
    return bk;
  });
  if (roles.list.length > 36) throw new Error("役割の種類が36を超えた");
  const authors = JSON.parse(fs.readFileSync(path.join(__dirname, "igsd-author-map.json"), "utf8")).authors.map((a) => ({ id: a.id, label: a.label, books: a.books }));
  const meta = {
    generatedBy: "scripts/build-lookup-index.cjs", source: "public/bible_data/nt", form: FORM,
    tokens: books.reduce((s, b) => s + b.l.length, 0),
    attribution: "SBLGNT (© Faithlife / Logos Bible Software, CC BY 4.0); MACULA Greek Linguistic Datasets (© Biblica, Inc., CC BY 4.0)",
    authors,
  };
  files["nt.json"] = JSON.stringify({ meta, lemmas: lemmas.list, forms: forms.list, roles: roles.list, books });
  return files;
}

const files = build();
if (process.argv.includes("--check")) {
  const bad = Object.keys(files).filter((f) => { try { return fs.readFileSync(path.join(OUT, f), "utf8") !== files[f]; } catch (_) { return true; } });
  console.log(bad.length ? `FAIL 出力と一致しない: ${bad.join(", ")}` : `PASS lookup ${Object.keys(files).length} ファイルが再生成と一致`);
  process.exit(bad.length ? 1 : 0);
}
fs.mkdirSync(path.join(OUT, "text"), { recursive: true });
for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(OUT, f), s);
console.log(`lookup: ${Object.keys(files).length} ファイル、nt.json ${(files["nt.json"].length / 1e6).toFixed(2)} MB`);
