#!/usr/bin/env node
"use strict";
/*
 * build-lookup-relations.cjs — FishGate「調べる」の関係の条件（キュー #750）が使う、語と語の関係の索引
 *
 * 入力（読むだけ・書き換えない）：public/bible_data/nt と public/assets/data/sr（たどり方は lib/sr-relations.cjs。実測 #748 と共通）
 * 出力：public/assets/data/lookup/rel/<書>.json（nt.json は変えない。関係を使うまで取得しない）
 *   どの列も [中心の語の位置（直前の行からの差）, …] を平らに並べたもの。位置は書の中の語の通し番号（nt.json の l と同じ並び）、
 *   相手は「中心からの差」。0 は相手が語でない（節など）。格の番号は CASE（0＝格なし）。
 *   ch    [章ごとの語数]                      位置から章と章の中の番号を出すため
 *   subj  [中心の動詞, 主語]                  同じ節に主語の印がある
 *   note  [中心の動詞, 出どころ, 指す語]       定形で、同じ節に主語の印が無く、注記が語を指す。出どころ 0＝注記が1通り、1＝subjref、2＝frame の A0（1 と 2 は両者が違うときだけ）
 *   obj   [中心の動詞, 相手, 格]              目的語・間接目的語・第二目的語（区別しない。格で分ける）
 *   comp  [中心の動詞, 補語, 格]
 *   pp    [中心の動詞, 前置詞, 支配する語, 格]  同じ節の前置詞句
 *   gen   [かかる先, 属格の語]
 *   mod   [形容詞, 修飾する名詞]
 *   gov   [前置詞, 支配する語, 格]
 *   ref   [代名詞, 指す語]
 *   as    [語, 役割]                          動詞の語が無い節の主語 1・目的語 2・補語 3（動詞のある節は subj・obj・comp の裏返しで分かる）
 *   sub / join [接続詞]                       従属節を導く／節と節をつなぐ
 *   u     [語]                                構造から関係が決まらない語（「この関係がない」にも数えない）
 * 出力（#751）：public/assets/data/lookup/neg.json（節の否定。27書で1ファイル。画面が章データを先にキャッシュから読むので、rel/ の形は変えずに分けた）
 *   { 書: { n: [否定の語が付く節の中心の動詞], u: [どちらとも決めない動詞] } }。位置は rel/ と同じ（直前からの差）。どちらにも無く rel/ の u にも無い動詞が、否定の語の無い節。決め方は lib/sr-relations.cjs の clausePolarity
 *
 * 値は注記のまま。推定・補完はしない。
 *
 * 使い方：
 *   node scripts/build-lookup-relations.cjs           生成
 *   node scripts/build-lookup-relations.cjs --check   生成し直した結果が出力と一致するか（書き込まない）
 *   node scripts/build-lookup-relations.cjs --neg-list  節の否定を付けた動詞の一覧（書き込まない）
 *   node scripts/build-lookup-relations.cjs --stats   subjref と frame の A0 の食い違いなどの件数を出す（書き込まない）
 */
const fs = require("fs");
const path = require("path");
const S = require("./lib/sr-relations.cjs");
const { NT, ZERO, tok, parent, tokenNode, canon, rule, fnOf, clsOf, isLink, headChildren, heads, attachment, verbForm, predicateClause, frameArgs, clausePolarity } = S;
const OUT = path.resolve(__dirname, "../public/assets/data/lookup/rel");
const NEG_OUT = path.resolve(OUT, "../neg.json");
/* frame の A0 を使わない語（#827）。注記が指す語が行為者でないと、MACULA の原本と本文で確かめたものだけ */
const A0_SKIP = new Map([
  ["n42019015022", "LUK 19:15 γνοῖ：A0 が τί（知る内容の疑問詞）を指す。知る人は subjref の ἄνθρωπος（LUK 19:12）"],
]);
const CASE = ["", "nominative", "genitive", "dative", "accusative", "vocative", "clause", "infinitive"];
const COLS = ["subj", "note", "obj", "comp", "pp", "gen", "mod", "gov", "ref", "as", "sub", "join", "u"];
const AS = { SUBJECT: 1, OBJECT: 2, INDIRECT_OBJECT: 2, OBJECT2: 2, COMPLEMENT: 3 };

/* 語の位置（書ごとの通し番号） */
const pos = new Map(), bookOf = new Map(), chapters = {};
{
  let bk = "", i = 0;
  for (const [id, t] of tok) { if (t.book !== bk) { bk = t.book; i = 0; } pos.set(id, i++); bookOf.set(id, bk); const c = (chapters[bk] = chapters[bk] || []); c[t.chapter - 1] = (c[t.chapter - 1] || 0) + 1; }
}
const rows = {};
for (const b of NT) { rows[b] = {}; for (const c of COLS) rows[b][c] = []; }
const neg = Object.fromEntries(NT.map((b) => [b, { n: [], u: [] }]));
const seen = new Set();
const stats = {};
const inc = (k) => { stats[k] = (stats[k] || 0) + 1; };
/* 相手の位置（中心からの差）。書をまたぐ指し先は、同じ書の中に語が無いので持てない */
const off = (id, to) => { if (!to) return 0; if (bookOf.get(id) !== bookOf.get(to)) return null; return pos.get(to) - pos.get(id); };
function add(col, id, ...rest) {
  if (rest.includes(null)) { inc(`${col}：書をまたぐ指し先（持たない）`); return; }
  const k = `${col}|${id}|${rest.join()}`;
  if (seen.has(k)) return;
  seen.add(k);
  rows[bookOf.get(id)][col].push([pos.get(id), ...rest]);
}
const ids = (s) => [...new Set(String(s || "").split(/[;\s]+/).filter((x) => x && x !== ZERO && tok.has(x)))];
const T = (n) => tok.get(n.id) || {};
/* 相手の形：語なら格（格の無い不定詞は infinitive）、節なら clause */
function caseOf(h) {
  if (h.type !== "token") return CASE.indexOf("clause");
  const t = T(h);
  return t.case ? CASE.indexOf(t.case) : t.mood === "infinitive" ? CASE.indexOf("infinitive") : t.class === "verb" ? CASE.indexOf("clause") : 0;
}
/* 前置詞の支配する語と格（実測 #748 と同じ決め方：主要語に格が無ければ同じ句の冠詞、節なら直後の冠詞） */
const order = [...tok.keys()], at = new Map(order.map((id, i) => [id, i]));
function govern(prep) {
  const p = parent.get(prep);
  if (!p || canon(p) !== "PREP_PHRASE") return null;
  return p.children.filter((c) => c !== prep && !isLink(c)).flatMap(heads).map((h) => {
    let c = h.type === "token" ? T(h).case || "" : "";
    if (!c) for (let x = parent.get(h); x && x !== p && !c; x = parent.get(x)) { const art = x.children.find((k) => clsOf(k) === "det"); if (art) c = tok.get(art.id).case || ""; }
    if (!c && h.type === "clause") { const next = tok.get(order[at.get(prep.id) + 1]); if (next && next.class === "det") c = next.case || ""; }
    return { id: h.type === "token" ? h.id : "", case: Math.max(0, CASE.indexOf(c)) };
  });
}
/* 節の直下の前置詞句（並列はほどく）の前置詞 */
function preps(n) {
  if (n.type === "phrase.pp") { const own = n.children.filter((k) => clsOf(k) === "prep"); return own.length ? own : n.children.flatMap(preps); }
  return n.type === "group" ? n.children.flatMap(preps) : [];
}

for (const [id, t] of tok) {
  const node = tokenNode.get(id);
  if (!node) { add("u", id); continue; }
  if (t.class === "verb") {
    const pc = predicateClause(node), finite = verbForm(t) === "定形";
    if (!pc) { add("u", id); if (finite) inc("定形：節の中心と決まらない"); continue; }
    const pol = clausePolarity(node);
    inc(`節の否定：${{ neg: "否定", aff: "否定の語なし", "": "決めない" }[pol]}（${verbForm(t)}）`);
    if (pol !== "aff") neg[bookOf.get(id)][pol === "neg" ? "n" : "u"].push(pos.get(id));
    if (process.argv.includes("--neg-list") && pol !== "aff") console.log(`${pol || "決めない"}\t${t.ref}\t${t.text}`);
    let subject = false;
    for (const c of pc.clause.children) {
      if (c === pc.self) continue;
      const f = fnOf(c);
      if (f === "SUBJECT") { subject = true; for (const h of heads(c)) add("subj", id, h.type === "token" ? off(id, h.id) : 0); }
      else if (AS[f]) for (const h of heads(c)) add(f === "COMPLEMENT" ? "comp" : "obj", id, h.type === "token" ? off(id, h.id) : 0, c.type === "phrase.pp" ? 0 : caseOf(h));
      for (const p of preps(c)) for (const g of govern(p) || []) add("pp", id, off(id, p.id), g.id ? off(id, g.id) : 0, g.case);
    }
    if (!finite) continue;
    if (subject) { inc("定形：同じ節に主語の印"); continue; }
    const sr = ids(t.subjref), a0 = A0_SKIP.has(id) ? [] : ids(frameArgs(t.frame).A0);
    if (!sr.length && !a0.length) { inc("定形・主語の印なし：注記も無い"); continue; }
    const same = !sr.length || !a0.length || (sr.length === a0.length && sr.every((x) => a0.includes(x)));
    if (same) { inc(`定形・主語の印なし：${!a0.length ? "subjref だけ" : !sr.length ? "A0 だけ" : "subjref と A0 が同じ"}`); for (const x of sr.length ? sr : a0) add("note", id, 0, off(id, x)); continue; }
    const L = (a) => a.map((x) => tok.get(x).lemma).sort().join();
    const kind = L(sr) === L(a0) ? "見出し語は同じ（別の箇所の同じ語）" : sr.some((x) => a0.includes(x)) ? "一部だけ同じ" : "違う語";
    inc(`定形・主語の印なし：subjref と A0 が違う：${kind}`);
    if (process.argv.includes("--stats")) console.log(`  ${kind}  ${t.ref} ${t.text}  subjref＝${sr.map((x) => tok.get(x).lemma).join("・")}  A0＝${a0.map((x) => tok.get(x).lemma).join("・")}`);
    for (const x of sr) add("note", id, 1, off(id, x));
    for (const x of a0) add("note", id, 2, off(id, x));
    continue;
  }
  if (t.class === "prep") {
    const g = govern(node);
    if (!g || !g.length) add("u", id);
    else for (const x of g) add("gov", id, x.id ? off(id, x.id) : 0, x.case);
    continue;
  }
  if (t.class === "conj") {
    const p = parent.get(node);
    if (!p) { add("u", id); continue; }
    const c = canon(p), clauses = p.children.some((k) => k !== node && (k.type === "clause" || (k.type === "group" && k.children.some((g) => g.type === "clause"))));
    if (c === "SUBORDINATE_CLAUSE") add("sub", id);
    else if (c === "CONJOINED_CLAUSE" || (p.type === "group" && clauses)) add("join", id);
    continue;
  }
  if (!["noun", "pron", "adj"].includes(t.class)) continue;
  const a = attachment(node);
  if (a.kind === "none" || a.kind === "other" || (a.kind === "clause" && a.fn === "UNRESOLVED")) add("u", id);
  if (a.kind === "clause" && AS[a.fn]) {
    const cl = parent.get(a.at);
    /* その節に動詞の語が無い（省かれた εἰμί など）ときだけ、語の側に役割を持つ */
    const verb = cl && cl.children.some((c) => (fnOf(c) === "PREDICATE" || fnOf(c) === "COPULA") && heads(c).some((h) => h.type === "token" && T(h).class === "verb"));
    if (!verb) add("as", id, AS[a.fn]);
  }
  if (a.kind === "genmod" && t.case === "genitive" && t.class !== "adj") for (const h of headChildren(a.at).flatMap(heads)) if (h.type === "token") add("gen", h.id, off(h.id, id));
  if (t.class === "adj") {
    let n = node, hs = null;
    while (!hs) {
      const p = parent.get(n);
      if (!p || p.type === "clause" || fnOf(n)) break;
      if ((canon(p) === "ADJ_MOD" || ["All-NP", "NP-all", "QuanNP"].includes(rule(p))) && !headChildren(p).includes(n)) hs = headChildren(p).flatMap(heads).filter((h) => h.type === "token" && ["noun", "pron"].includes(clsOf(h)));
      n = p;
    }
    for (const h of hs || []) add("mod", id, off(id, h.id));
  }
  if (t.class === "pron") for (const x of ids(t.referent)) add("ref", id, off(id, x));
}

const files = {};
for (const b of NT) {
  const o = { ch: chapters[b] };
  for (const c of COLS) {
    let last = 0;
    o[c] = rows[b][c].sort((x, y) => x[0] - y[0]).flatMap(([p, ...r]) => { const d = p - last; last = p; return [d, ...r]; });
    inc(`行数 ${c}`); stats[`行数 ${c}`] += rows[b][c].length - 1;
  }
  files[path.join(OUT, `${b}.json`)] = JSON.stringify(o);
}
const deltas = (a) => a.map((p, i) => p - (i ? a[i - 1] : 0));
files[NEG_OUT] = JSON.stringify(Object.fromEntries(NT.map((b) => [b, { n: deltas(neg[b].n), u: deltas(neg[b].u) }])));
if (process.argv.includes("--neg-list")) process.exit(0);
if (process.argv.includes("--stats")) { for (const k of Object.keys(stats).sort()) console.log(`${k}：${stats[k].toLocaleString("en-US")}`); process.exit(0); }
if (process.argv.includes("--check")) {
  const bad = Object.keys(files).filter((f) => { try { return fs.readFileSync(f, "utf8") !== files[f]; } catch (_) { return true; } });
  console.log(bad.length ? `FAIL 出力と一致しない: ${bad.map((f) => path.basename(f)).join(", ")}` : `PASS lookup/rel・neg.json ${Object.keys(files).length} ファイルが再生成と一致`);
  process.exit(bad.length ? 1 : 0);
}
fs.mkdirSync(OUT, { recursive: true });
for (const [f, s] of Object.entries(files)) fs.writeFileSync(f, s);
console.log(`lookup/rel・neg.json: ${Object.keys(files).length} ファイル、${(Object.values(files).reduce((n, s) => n + s.length, 0) / 1e6).toFixed(2)} MB`);
