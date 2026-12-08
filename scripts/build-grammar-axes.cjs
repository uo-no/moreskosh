#!/usr/bin/env node
/**
 * build-grammar-axes.cjs — 提示の形（キュー #574）：判断軸テキストと「型→判断ポイント」の対応表を
 * /prep の語の詳細が読むデータファイル（public/assets/data/grammar-axes.json）にする。
 *
 * 入力（一次情報）：
 *   - docs/development/grammar-presentation/axis-texts.md  判断軸テキスト（確定文・正本。2026-12-07 本人確定）
 *       「## <キー>：<見出し>」の下の段落がそのポイントの本文。文面は一字一句そのまま写す（改行も保つ）。
 *   - public/assets/data/syntax-registry.json  対応表の型 id が実在するかの確かめにだけ使う（中身は写さない）
 *
 * 対応表（TYPE_TO_POINT・PREFIX_TO_POINT）は仕様 docs/development/grammar-presentation/spec.md §5 の写し。
 * 表示側の振り分けだけに使う（アナライザの検出・確度には触らない）。
 *   - genitive   ：genitive.subjective・genitive.objective（genitive.plenary は未発火だが軸の文面が充全属格に触れるので含める）
 *   - hina       ：verb.purpose_clause のみ（conjunction.subordinating_purpose は含めない。2026-12-07 本人決定）
 *   - participle ：副詞的分詞 8 型＋属格絶対分詞（形容詞的・実体的・迂言的・命令的などは対象外）
 *   - infinitive ：infinitive.* の全型
 *   - dative     ：dative.* の全型
 *   - tense      ：現在・未完了・命令・完了の 10 型（大完了・未来・アオリスト直説法・接続法・希求法・態は対象外）
 *   所有属格（genitive.possessive）は軸を作らない（2026-12-07 本人決定）。
 *
 * 出力：public/assets/data/grammar-axes.json
 *   { meta, points: [{ key, title, paragraphs: [...] }], types: { "<型 id>": "<キー>" }, prefixes: { "<id 接頭辞>": "<キー>" } }
 *
 * 使い方：
 *   node scripts/build-grammar-axes.cjs             生成して書き込む
 *   node scripts/build-grammar-axes.cjs --check     生成し直した結果が出力ファイルと一致するか（書き込まない）。
 *                                                   あわせて軸テキストが正本と一字一句一致するかを確かめる
 *   node scripts/build-grammar-axes.cjs --selftest  パーサと検査の自己テスト
 */
"use strict";
const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");
const SRC = path.join(REPO_ROOT, "docs/development/grammar-presentation/axis-texts.md");
const REGISTRY = path.join(REPO_ROOT, "public/assets/data/syntax-registry.json");
const OUT = path.join(REPO_ROOT, "public/assets/data/grammar-axes.json");

const POINT_KEYS = ["genitive", "hina", "participle", "infinitive", "dative", "tense"];

const TYPE_TO_POINT = {
  "genitive.subjective": "genitive",
  "genitive.objective": "genitive",
  "genitive.plenary": "genitive",
  "verb.purpose_clause": "hina",
  "participle.genitive_absolute": "participle",
  "participle.adverbial_attendant": "participle",
  "participle.adverbial_manner": "participle",
  "participle.adverbial_purpose_result": "participle",
  "participle.adverbial_conditional": "participle",
  "participle.adverbial_concessive": "participle",
  "participle.adverbial_temporal": "participle",
  "participle.adverbial_causal": "participle",
  "participle.adverbial_means": "participle",
  "verb.historical_present": "tense",
  "verb.imperfect_ingressive": "tense",
  "verb.imperative_customary": "tense",
  "verb.perfect_extensive": "tense",
  "verb.perfect_intensive": "tense",
  "verb.present_progressive": "tense",
  "verb.present_customary": "tense",
  "verb.imperfect_progressive": "tense",
  "verb.imperative_constative": "tense",
  "verb.imperative_ingressive": "tense",
};
const PREFIX_TO_POINT = { "infinitive.": "infinitive", "dative.": "dative" };
/* 対応に入れてはいけない型（仕様で明示的に外したもの）。対応表を書き換えたときの取り違えを止める */
const MUST_NOT_MAP = ["conjunction.subordinating_purpose", "genitive.possessive", "verb.pluperfect_intensive", "verb.pluperfect_extensive"];

/* axis-texts.md → [{ key, title, body }]。body は見出し直後から次の「## 」直前まで（前後の空行は除く） */
function parseAxisMarkdown(md) {
  const lines = String(md).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(/^## ([a-z]+)：(.+)$/);
    if (m) { cur = { key: m[1], title: m[2].trim(), lines: [] }; out.push(cur); continue; }
    if (/^#{1,2} /.test(line)) { cur = null; continue; }
    if (cur) cur.lines.push(line);
  }
  return out.map(({ key, title, lines: ls }) => ({ key, title, body: ls.join("\n").replace(/^\n+|\n+$/g, "") }));
}
/* 本文を段落（空行区切り）に分ける。段落内の改行はそのまま残す */
const toParagraphs = (body) => body.split(/\n{2,}/);
const fromParagraphs = (ps) => ps.join("\n\n");

function registryIds(reg) {
  const ids = new Set();
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    if (typeof o.id === "string" && o.label_ja) ids.add(o.id);
    for (const k of Object.keys(o)) if (k !== "detection") walk(o[k]);
  })(reg.categories);
  return ids;
}

function build({ md, registry }) {
  const parsed = parseAxisMarkdown(md);
  const errs = [];
  const keys = parsed.map((p) => p.key);
  if (JSON.stringify(keys) !== JSON.stringify(POINT_KEYS)) errs.push(`判断ポイントのキーが仕様と違う: ${keys.join(",")}`);
  for (const p of parsed) {
    if (!p.body) errs.push(`${p.key} の本文が空`);
    if (fromParagraphs(toParagraphs(p.body)) !== p.body) errs.push(`${p.key} の段落分けで文面が変わる`);
  }
  if (registry) {
    const ids = registryIds(registry);
    for (const id of Object.keys(TYPE_TO_POINT)) if (!ids.has(id)) errs.push(`対応表の型がレジストリに無い: ${id}`);
    for (const pre of Object.keys(PREFIX_TO_POINT)) if (![...ids].some((id) => id.startsWith(pre))) errs.push(`接頭辞に当たる型がレジストリに無い: ${pre}`);
  }
  for (const id of MUST_NOT_MAP) if (pointOf(id) || TYPE_TO_POINT[id]) errs.push(`対応に入れない型が入っている: ${id}`);
  if (errs.length) throw new Error(errs.join("\n"));
  return {
    meta: {
      purpose: "/prep の語の詳細「構文の候補」で出す判断軸（キュー #574）。表示側の振り分けだけに使い、アナライザの検出・確度には触らない。",
      source: "docs/development/grammar-presentation/axis-texts.md（確定文・正本。文面は一字一句そのまま）",
      mapping: "docs/development/grammar-presentation/spec.md §5（型→判断ポイントの対応表）",
      generatedBy: "scripts/build-grammar-axes.cjs",
    },
    points: parsed.map((p) => ({ key: p.key, title: p.title, paragraphs: toParagraphs(p.body) })),
    types: TYPE_TO_POINT,
    prefixes: PREFIX_TO_POINT,
  };
}
function pointOf(id) {
  if (TYPE_TO_POINT[id]) return TYPE_TO_POINT[id];
  for (const [pre, key] of Object.entries(PREFIX_TO_POINT)) if (String(id).startsWith(pre)) return key;
  return null;
}
const serialize = (o) => JSON.stringify(o, null, 2) + "\n";

/* 生成物の各ポイントの本文が正本の本文と一字一句一致するか */
function verbatimErrors(data, md) {
  const src = new Map(parseAxisMarkdown(md).map((p) => [p.key, p]));
  const errs = [];
  for (const p of data.points || []) {
    const s = src.get(p.key);
    if (!s) { errs.push(`${p.key} が正本に無い`); continue; }
    if (s.title !== p.title) errs.push(`${p.key} の見出しが正本と違う`);
    if (fromParagraphs(p.paragraphs) !== s.body) errs.push(`${p.key} の本文が正本と違う`);
  }
  if ((data.points || []).length !== src.size) errs.push("ポイントの数が正本と違う");
  return errs;
}

function run({ check }) {
  const md = fs.readFileSync(SRC, "utf8");
  const registry = JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
  const text = serialize(build({ md, registry }));
  if (check) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
    const vErr = cur ? verbatimErrors(JSON.parse(cur), md) : ["出力ファイルが無い"];
    if (cur === text && !vErr.length) { console.log("PASS: grammar-axes.json は再生成と一致し、軸テキストは正本と一字一句一致"); return 0; }
    console.log("FAIL: " + (cur !== text ? "再生成と不一致 " : "") + vErr.join(" / "));
    return 1;
  }
  fs.writeFileSync(OUT, text);
  console.log(`OK: ${path.relative(REPO_ROOT, OUT)}（${Buffer.byteLength(text)} bytes）`);
  return 0;
}

function selftest() {
  let fail = 0;
  const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) fail++; };
  const md = ["# 題", "", "前書き", ""].concat(POINT_KEYS.flatMap((k, i) => [`## ${k}：見出し${i}`, "", `一段落目${i}。`, `同じ段落の二行目${i}。`, "", `二段落目${i}。`, ""])).join("\n");
  const d = build({ md, registry: null });
  check("6点をキーの順で読む", JSON.stringify(d.points.map((p) => p.key)) === JSON.stringify(POINT_KEYS));
  check("見出しを読む", d.points[0].title === "見出し0");
  check("段落を分け、段落内の改行は残す", d.points[0].paragraphs.length === 2 && d.points[0].paragraphs[0] === "一段落目0。\n同じ段落の二行目0。");
  check("前書きは本文に入らない", !d.points.some((p) => p.paragraphs.join("").includes("前書き")));
  check("正本と一字一句一致の検査（一致）", verbatimErrors(d, md).length === 0);
  const bad = JSON.parse(JSON.stringify(d)); bad.points[2].paragraphs[1] = "二段落目2";
  check("正本と一字一句一致の検査（句点1字の違いを検出）", verbatimErrors(bad, md).length === 1);
  let threw = false; try { build({ md: md.replace("## hina：", "## hinaX："), registry: null }); } catch (_) { threw = true; }
  check("キーが仕様と違えば止める", threw);
  check("接頭辞の振り分け（infinitive.* → infinitive、dative.* → dative）", pointOf("infinitive.purpose") === "infinitive" && pointOf("dative.manner") === "dative");
  check("対応に入れない型は振り分けない", MUST_NOT_MAP.every((id) => pointOf(id) === null));
  check("verb.purpose_clause は hina、conjunction.subordinating_purpose は対象外", pointOf("verb.purpose_clause") === "hina" && pointOf("conjunction.subordinating_purpose") === null);
  console.log(fail ? `FAIL ${fail}` : "PASS selftest");
  return fail ? 1 : 0;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  process.exit(argv.includes("--selftest") ? selftest() : run({ check: argv.includes("--check") }));
}
module.exports = { parseAxisMarkdown, build, pointOf, verbatimErrors };
