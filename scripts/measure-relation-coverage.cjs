#!/usr/bin/env node
"use strict";
/*
 * measure-relation-coverage.cjs — FishGate 検索拡張の前提の実測（キュー #748）
 *
 * 新約全体で、関係（主語・目的語・補語・属格修飾・前置詞支配など）がどこまで付いているかを数える。
 * 読むだけで、データも画面も変えない。解釈・推定はしない（決まらないものは「特定できない」に入れる）。
 *
 * 入力:
 *   - public/assets/data/sr/<書>/<章>.json   句・節の機能（function）と構造（construction）。Lowfat 由来
 *   - public/bible_data/nt/<書>/<章>.json    語の品詞・格・role・frame・subjref・referent
 *   - core/syntax-analyzer.js ＋ assets/data/syntax-registry.json   属格・与格・分詞の下位分類の候補と確信度
 *
 * 出力:
 *   docs/development/fishgate-relation-coverage-data.md（表。手で直さず、このスクリプトで作り直す）
 *
 * 使い方:
 *   node scripts/measure-relation-coverage.cjs           生成
 *   node scripts/measure-relation-coverage.cjs --check   作り直した結果が一致するか
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const OUT = path.join(ROOT, "docs/development/fishgate-relation-coverage-data.md");
const NT = ["MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"];
const ZERO = "n00000000000";
const CASES = ["nominative", "genitive", "dative", "accusative", "vocative"];
const CASE_JA = { nominative: "主格", genitive: "属格", dative: "与格", accusative: "対格", vocative: "呼格" };
const FN_JA = { SUBJECT: "主語", OBJECT: "目的語", OBJECT2: "第二目的語", COMPLEMENT: "補語", INDIRECT_OBJECT: "間接目的語", ADVERBIAL: "副詞的", PREDICATE: "述語", COPULA: "コプラ", AUX: "aux（呼びかけなど）", UNRESOLVED: "役割不明" };

function requireCjs(file) {
  const code = fs.readFileSync(file, "utf8");
  const mod = { exports: {} };
  vm.runInThisContext(`(function(module,exports,require){\n${code}\n})`, { filename: file })(mod, mod.exports, require);
  return mod.exports;
}
function loadAnalyzer() {
  const md = requireCjs(path.join(PUBLIC, "assets/js/morph-decoder.js"));
  global.decodeMorph = md.decodeMorph;
  global.entryPosCode = md.entryPosCode;
  const m = fs.readFileSync(path.join(PUBLIC, "app/ui/app-shell.js"), "utf8").match(/function cleanText\(e\) \{[\s\S]*?\n\}/);
  if (!m) throw new Error("cleanText が見つからない");
  global.cleanText = vm.runInThisContext("(" + m[0] + ")");
  const { SyntaxAnalyzer } = requireCjs(path.join(PUBLIC, "core/syntax-analyzer.js"));
  return new SyntaxAnalyzer(JSON.parse(fs.readFileSync(path.join(PUBLIC, "assets/data/syntax-registry.json"), "utf8")));
}
function quiet(fn) {
  const keep = {};
  for (const k of ["log", "warn", "info", "debug"]) { keep[k] = console[k]; console[k] = () => {}; }
  try { return fn(); } catch (_) { return null; } finally { Object.assign(console, keep); }
}

/* ---- 集計の器 ---- */
const bag = () => new Map();
const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const get = (m, k) => m.get(k) || 0;
const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : "—");
const num = (n) => n.toLocaleString("en-US");
function table(head, rows) {
  return [`| ${head.join(" | ")} |`, `| ${head.map((_, i) => (i ? "---:" : "---")).join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
}
const sorted = (m) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

/* ---- 読み込み ---- */
function chapters(dir, book) {
  return fs.readdirSync(path.join(dir, book)).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, book, f), "utf8")));
}
const tok = new Map();            /* id → bible_data の語 */
const verses = [];                /* 節ごとの語の列（解析器に渡す） */
const roots = [];
for (const b of NT) {
  for (const ch of chapters(path.join(PUBLIC, "bible_data/nt"), b)) {
    let cur = null, v = null;
    for (const t of ch) {
      tok.set(t.verseId, t);
      if (t.verse !== v) { v = t.verse; cur = []; verses.push(cur); }
      cur.push(t);
    }
  }
  for (const ch of chapters(path.join(PUBLIC, "assets/data/sr"), b)) for (const s of ch.sentences) roots.push(s.root);
}

/* ---- SR の木 ---- */
const parent = new Map();         /* node → 親 */
const tokenNode = new Map();      /* 語 id → node */
const nodes = [];
(function () {
  const stack = roots.slice().reverse();
  while (stack.length) {
    const n = stack.pop();
    nodes.push(n);
    if (n.type === "token") tokenNode.set(n.id, n);
    for (const c of (n.children || []).slice().reverse()) { parent.set(c, n); stack.push(c); }
  }
})();
const canon = (n) => (n.construction && n.construction.canonical) || "";
const rule = (n) => (n.construction && n.construction.sourceRule) || "";
const fnOf = (n) => (n.function && n.function.canonical) || "";
const clsOf = (n) => (n.type === "token" ? (tok.get(n.id) || {}).class || "" : "");
const isLink = (n) => n.type === "token" && (clsOf(n) === "conj" || clsOf(n) === "ptcl");

/* 句の主要語にあたる子（複数＝並列）。決め方はこのスクリプト独自の定義で、文書に書く */
function headChildren(n) {
  const kids = n.children || [];
  const core = kids.filter((c) => !isLink(c) && clsOf(c) !== "det");
  let pool = core.length ? core : kids;
  /* 冠詞が前置詞句・副詞を名詞化している句（τοῖς περὶ τὸν τόπον）は、冠詞が主要語 */
  const det = kids.filter((c) => clsOf(c) === "det");
  if (det.length && core.length && core.every((c) => c.type === "phrase.pp" || c.type === "phrase.advp" || c.type === "phrase.adv" || clsOf(c) === "adv")) pool = det.slice(0, 1);
  const r = rule(n), c = canon(n);
  if (n.type === "group" || r === "NpaNp" || r === "aNpaNp" || /^Conj|^2Pp|^PpPp|^aPp|^2Ppa/.test(r)) return pool;
  if (c === "PREP_PHRASE") {
    if (r === "PrepNp") return pool.filter((k) => clsOf(k) !== "prep").slice(0, 1);
    return pool.slice(-1);
  }
  if (r === "ofNPNP" || r === "Demo-NP" || r === "AdjpNp") return pool.slice(-1);
  if (c === "GENITIVE_MOD" || c === "APPOSITION" || r === "NP-Demo" || r === "NpAdjp" || r === "NPDetAdj" || r === "NpPp") return pool.slice(0, 1);
  const nominal = pool.filter((k) => k.type === "phrase.np" || ["noun", "pron"].includes(clsOf(k)));
  return (nominal.length ? nominal : pool).slice(0, 1);
}
/* ノードの主要語の集合。節はそれ自体を1つの項（節）として扱う */
const headMemo = new Map();
function heads(n) {
  if (n.type === "token") return [n];
  if (n.type === "clause") return [n];
  if (!headMemo.has(n)) headMemo.set(n, headChildren(n).flatMap(heads));
  return headMemo.get(n);
}
/* 項の形 */
function argKind(n) {
  if (n.type === "phrase.pp") return "前置詞句";
  const h = heads(n)[0] || n;
  if (h.type === "clause") return "節";
  const t = tok.get(h.id) || {};
  if (t.class === "verb") return t.mood === "infinitive" ? "不定詞" : t.mood === "participle" ? "分詞" : "節";
  if (t.class === "prep") return "前置詞句";
  if (["noun", "pron", "adj", "det", "num"].includes(t.class)) return "名詞類";
  return "その他";
}

/* 語がどの関係に入っているか：主要語である限り親へ上がり、最初に決まる関係を返す */
function attachment(node) {
  let n = node;
  for (;;) {
    if (fnOf(n)) return { kind: "clause", fn: fnOf(n), at: n };
    const p = parent.get(n);
    if (!p) return { kind: "none", why: "文の最上位まで関係なし" };
    if (p.type === "clause") {
      if (n.type === "clause" || n.type === "group") { n = p; continue; }
      return { kind: "none", why: "節の直下だが役割の印なし" };
    }
    const isHead = headChildren(p).includes(n);
    const c = canon(p);
    if (c === "PREP_PHRASE" && rule(p) === "PrepNp" && clsOf(n) !== "prep") return { kind: "prep", at: p };
    if (!isHead) {
      if (c === "GENITIVE_MOD") return { kind: "genmod", at: p };
      if (c === "APPOSITION") return { kind: "appos", at: p };
      if (c === "ADJ_MOD") return { kind: "adjmod", at: p };
      if (c === "DEMO_MOD") return { kind: "demomod", at: p };
      if (c === "ADV_MOD") return { kind: "advmod", at: p };
      if (["All-NP", "NP-all", "QuanNP"].includes(rule(p))) return { kind: "quant", at: p };
      return { kind: "other", why: c || "構造の種類が未分類" };
    }
    n = p;
  }
}

/* ================= 1. 節の項（主語・目的語・補語） ================= */
const FINITE = new Set(["indicative", "subjunctive", "imperative", "optative"]);
const verbForm = (t) => (FINITE.has(t.mood) ? "定形" : t.mood === "participle" ? "分詞" : t.mood === "infinitive" ? "不定詞" : "その他");
function predicateClause(node) {
  /* 述語・コプラの印を持つノード（語自身か、その語を主要語とする句）の親の節 */
  let n = node;
  for (;;) {
    const f = fnOf(n);
    const p = parent.get(n);
    if (f === "PREDICATE" || f === "COPULA") return p ? { clause: p, self: n, fn: f } : null;
    if (f || !p || !headChildren(p).includes(n)) return null;
    n = p;
  }
}
const V = bag();   /* `${形}|${項目}` */
const argKinds = bag();   /* `${fn}|${kind}` */
const argToken = bag();   /* `${fn}|語|句` */
let verbsAll = 0;
function frameArgs(f) {
  const o = {};
  for (const part of String(f || "").trim().split(/\s+/)) {
    const k = part.indexOf(":");
    if (k > 0) o[part.slice(0, k)] = part.slice(k + 1);
  }
  return o;
}
const real = (s) => !!s && s.split(/[;\s]+/).some((x) => x && x !== ZERO);
for (const [id, t] of tok) {
  if (t.class !== "verb") continue;
  verbsAll++;
  const form = verbForm(t);
  inc(V, `${form}|n`);
  const node = tokenNode.get(id);
  const pc = node && predicateClause(node);
  const sib = new Set();
  if (pc) {
    inc(V, `${form}|pred`);
    if (pc.fn === "COPULA") inc(V, `${form}|copula`);
    for (const c of pc.clause.children) if (c !== pc.self && fnOf(c)) sib.add(fnOf(c));
    for (const f of sib) inc(V, `${form}|${f}`);
    if (pc.fn === "COPULA" && sib.has("COMPLEMENT")) inc(V, `${form}|copulaP`);
    if (sib.has("OBJECT") || sib.has("INDIRECT_OBJECT")) inc(V, `${form}|anyO`);
  }
  const fr = frameArgs(t.frame);
  if (t.frame) inc(V, `${form}|frame`);
  if ("A0" in fr) inc(V, `${form}|a0slot`);
  if (real(fr.A0)) inc(V, `${form}|a0`);
  if (real(fr.A1)) inc(V, `${form}|a1`);
  if (real(fr.A2)) inc(V, `${form}|a2`);
  if (t.subjref) inc(V, `${form}|subjref`);
  if (sib.has("SUBJECT") || t.subjref || real(fr.A0)) inc(V, `${form}|subjAny`);
}
for (const n of nodes) {
  const f = fnOf(n);
  if (!["SUBJECT", "OBJECT", "OBJECT2", "COMPLEMENT", "INDIRECT_OBJECT", "ADVERBIAL"].includes(f)) continue;
  inc(argKinds, `${f}|${argKind(n)}`);
  inc(argToken, `${f}|${n.type === "token" ? "語" : "句・節"}`);
}

/* ================= 2. 格を持つ語がどの関係に入っているか ================= */
const W = bag();  /* `${cls}|${case}|${bucket}` */
const bucketOf = (a) => (a.kind === "clause" ? `節の役割:${a.fn}` : a.kind === "prep" ? "前置詞の支配" : a.kind === "genmod" ? "属格修飾" : a.kind === "appos" ? "同格" : a.kind === "adjmod" ? "形容詞の修飾" : a.kind === "demomod" ? "指示詞の修飾" : a.kind === "advmod" ? "副詞の修飾" : a.kind === "quant" ? "数量の語（πᾶς など）の修飾" : a.kind === "other" ? "上記以外の構造" : "特定できない");
for (const [id, t] of tok) {
  if (!["noun", "pron", "adj"].includes(t.class) || !CASES.includes(t.case)) continue;
  const node = tokenNode.get(id);
  const b = node ? bucketOf(attachment(node)) : "SR に語が無い";
  inc(W, `${t.class}|${t.case}|${b}`);
  inc(W, `${t.class}|${t.case}|n`);
}

/* ================= 3. 属格修飾 ================= */
const G = bag();
function genitiveHead(node) {
  const a = attachment(node);
  if (a.kind !== "genmod") return null;
  const hs = headChildren(a.at).flatMap(heads).filter((h) => h.type === "token");
  return hs.length === 1 ? (tok.get(hs[0].id) || null) : hs.length ? "multi" : "clause";
}
for (const [id, t] of tok) {
  if (t.case !== "genitive" || !["noun", "pron"].includes(t.class)) continue;
  const node = tokenNode.get(id);
  if (!node) continue;
  if (attachment(node).kind === "prep") continue;
  inc(G, "n");
  const h = genitiveHead(node);
  if (h === null) continue;
  inc(G, "genmod");
  inc(G, h === "multi" ? "head:複数（並列）" : h === "clause" ? "head:語でない（節など）" : `head:${h.class}`);
}

/* ================= 4. 前置詞の支配 ================= */
const P = bag();
const tokOrder = [...tok.values()];
const tokPos = new Map(tokOrder.map((t, i) => [t.verseId, i]));
const PL = new Map();  /* 前置詞 → 格の bag */
for (const [id, t] of tok) {
  if (t.class !== "prep") continue;
  inc(P, "n");
  const node = tokenNode.get(id);
  const p = node && parent.get(node);
  if (!p || canon(p) !== "PREP_PHRASE") { inc(P, "句になっていない"); continue; }
  const objs = p.children.filter((c) => c !== node && !isLink(c)).flatMap(heads);
  if (!objs.length) { inc(P, "目的語が無い"); continue; }
  const cases = new Set(objs.map((h) => {
    if (h.type !== "token") return "";
    let c = (tok.get(h.id) || {}).case || "";
    /* 主要語に格が無ければ、同じ句の冠詞の格 */
    if (!c) for (let x = parent.get(h); x && x !== p && !c; x = parent.get(x)) {
      const art = x.children.find((k) => clsOf(k) === "det");
      if (art) c = tok.get(art.id).case || "";
    }
    return c;
  }));
  let c = cases.size === 1 ? [...cases][0] : cases.size > 1 ? "mixed" : "";
  /* 目的語が節（冠詞＋不定詞など）のときは、前置詞の直後の冠詞の格 */
  if (!c && objs.every((h) => h.type === "clause")) {
    const next = tokOrder[tokPos.get(id) + 1];
    if (next && next.class === "det") c = next.case || "";
  }
  let key = "格まで特定";
  if (c === "mixed") key = "格が割れる";
  else if (!c) key = objs.every((h) => h.type === "clause") ? "目的語が節（格なし）" : objs.every((h) => h.type === "token" && !(tok.get(h.id) || {}).case) ? "目的語に格がない（副詞・数詞など）" : "格が決まらない";
  inc(P, key);
  if (c && c !== "mixed") {
    if (!PL.has(t.lemma)) PL.set(t.lemma, bag());
    inc(PL.get(t.lemma), c);
  }
}

/* ================= 5. 形容詞の修飾先 ================= */
const A = bag();
for (const [id, t] of tok) {
  if (t.class !== "adj") continue;
  inc(A, "n");
  const node = tokenNode.get(id);
  if (!node) { inc(A, "SR に語が無い"); continue; }
  /* 直近の ADJ_MOD を上に探し、その主要語が名詞・代名詞なら修飾先あり */
  let n = node, found = "";
  while (!found) {
    const p = parent.get(n);
    if (!p || p.type === "clause" || fnOf(n)) break;
    if (canon(p) === "ADJ_MOD") {
      const hs = headChildren(p);
      if (!hs.includes(n)) {
        const hw = hs.flatMap(heads);
        found = hw.some((h) => h.type === "token" && ["noun", "pron"].includes((tok.get(h.id) || {}).class)) ? "名詞・代名詞を修飾" : "修飾の相手が名詞でない";
      }
    }
    n = p;
  }
  if (!found) {
    const a = attachment(node);
    if (a.kind === "clause") found = a.fn === "COMPLEMENT" ? "補語" : "形容詞自身が節の役割を持つ";
    else found = bucketOf(a);
  }
  inc(A, found);
}

/* ================= 6. 接続詞・小辞 ================= */
const C = bag();
for (const [id, t] of tok) {
  if (t.class !== "conj" && t.class !== "ptcl") continue;
  inc(C, `${t.class}|n`);
  const node = tokenNode.get(id);
  const p = node && parent.get(node);
  let k = "SR に語が無い";
  if (p) {
    const clauses = p.children.filter((c) => c !== node && (c.type === "clause" || (c.type === "group" && c.children.some((g) => g.type === "clause"))));
    const c = canon(p);
    if (c === "SUBORDINATE_CLAUSE") k = "従属節を導く";
    else if (c === "CONJOINED_CLAUSE") k = "節と節をつなぐ";
    else if (p.type === "group") k = clauses.length ? "節と節をつなぐ" : "語・句の並列";
    else if (p.type === "clause") k = clauses.length ? "節に付き、ほかの節を含む" : "節の中（つなぐ相手は構造に無い）";
    else k = "句の中";
  }
  inc(C, `${t.class}|${k}`);
}

/* ================= 7. その他の関係（代名詞の照応・同格など） ================= */
const R = bag();
for (const [, t] of tok) {
  if (t.class !== "pron") continue;
  const ty = t.type || "（型なし）";
  inc(R, `${ty}|n`);
  if (real(t.referent)) inc(R, `${ty}|ref`);
  if (String(t.referent || "").split(/\s+/).filter(Boolean).length > 1) inc(R, `${ty}|multi`);
}
const consCount = bag();
for (const n of nodes) if (canon(n)) inc(consCount, canon(n));

/* ================= 8. 確信度 ================= */
const statusF = bag(), statusC = bag();
for (const n of nodes) {
  if (n.function) inc(statusF, n.function.status);
  if (n.construction) inc(statusC, n.construction.status);
}
const sa = loadAnalyzer();
const CONF = bag();   /* `${対象}|${区分}` */
const CTOP = new Map();
for (const words of verses) {
  words.forEach((t, i) => {
    const target = t.class === "verb" && t.mood === "participle" ? "分詞" : ["noun", "pron"].includes(t.class) && t.case === "genitive" ? "属格" : ["noun", "pron"].includes(t.class) && t.case === "dative" ? "与格" : "";
    if (!target) return;
    inc(CONF, `${target}|n`);
    const out = quiet(() => sa.analyze({ target: t, tokens: words, targetIdx: i }));
    const all = ((out && out.candidates) || []).filter((c) => c.status !== "stub" && !c.display_exempt && c.label_ja).sort((a, b) => b.confidence - a.confidence);
    if (!all.length) { inc(CONF, `${target}|候補なし`); return; }
    const top = all[0].confidence;
    inc(CONF, `${target}|${top >= 0.75 ? "0.75以上" : top >= 0.60 ? "0.60〜0.74" : "0.60未満"}`);
    const shown = all.filter((c) => c.confidence >= 0.60);
    if (!shown.length) return;
    const labels = new Set(shown.map((c) => c.label_ja));
    inc(CONF, `${target}|${labels.size === 1 ? "表示候補1件" : "表示候補2件以上"}`);
    if (labels.size > 1 && shown[1] && shown[0].confidence - shown[1].confidence < 0.10) inc(CONF, `${target}|上位2件の差が0.10未満`);
    if (!CTOP.has(target)) CTOP.set(target, bag());
    inc(CTOP.get(target), shown[0].label_ja);
  });
}

/* ================= 9. 代表例：πιστεύω の補語の形（#750 の受け入れ条件の形） ================= */
const EX = bag();
const argsOfClause = (id) => {
  const node = tokenNode.get(id);
  const pc = node && predicateClause(node);
  return pc ? pc.clause.children.filter((c) => c !== pc.self) : [];
};
for (const [id, t] of tok) {
  if (t.lemma !== "πιστεύω" || t.class !== "verb") continue;
  inc(EX, "n");
  const hit = new Set();
  for (const c of argsOfClause(id)) {
    const f = fnOf(c);
    if (c.type === "phrase.pp") {
      const prep = c.children.find((k) => clsOf(k) === "prep");
      const lemma = prep && tok.get(prep.id).lemma;
      if (["εἰς", "ἐν", "ἐπί"].includes(lemma)) hit.add(`前置詞句 ${lemma}（役割：${FN_JA[f] || "なし"}）`);
      continue;
    }
    if (!["OBJECT", "INDIRECT_OBJECT", "OBJECT2"].includes(f)) continue;
    const h = heads(c)[0];
    if (h.type === "clause") hit.add(`節が${FN_JA[f]}`);
    else hit.add(`${CASE_JA[(tok.get(h.id) || {}).case] || "格なし"}が${FN_JA[f]}`);
  }
  if (!hit.size) hit.add("上のどれも無い");
  for (const k of hit) inc(EX, k);
  if (t.frame) inc(EX, "frame あり");
  const fr = frameArgs(t.frame);
  if (real(fr.A1) || real(fr.A2)) inc(EX, "frame の A1・A2 が語を指す");
}

/* ================= 出力 ================= */
const out = [];
const H = (s) => out.push("", `## ${s}`, "");
out.push("# 関係データの実測（生成物）", "",
  "`node scripts/measure-relation-coverage.cjs` が作る。手で直さない。読み方と提案は `fishgate-relation-coverage.md`。",
  "", `対象：新約27書、語 ${num(tok.size)}（うち動詞 ${num(verbsAll)}）、SR の文 ${num(roots.length)}。`);

H("1. 節の項（分母＝動詞の語。形ごと）");
const forms = ["定形", "分詞", "不定詞"];
const vr = (key, label) => [label, ...forms.map((f) => `${num(get(V, `${f}|${key}`))}（${pct(get(V, `${f}|${key}`), get(V, `${f}|n`))}）`)];
out.push(table(["項目", ...forms], [
  ["動詞の語（分母）", ...forms.map((f) => num(get(V, `${f}|n`)))],
  vr("pred", "述語・コプラの印がある（節の中心）"),
  vr("SUBJECT", "同じ節に主語の印"),
  vr("OBJECT", "同じ節に目的語の印"),
  vr("INDIRECT_OBJECT", "同じ節に間接目的語の印"),
  vr("anyO", "目的語か間接目的語"),
  vr("OBJECT2", "同じ節に第二目的語の印"),
  vr("COMPLEMENT", "同じ節に補語の印"),
  vr("ADVERBIAL", "同じ節に副詞的の印"),
  vr("frame", "frame（述語と項）がある"),
  vr("a0slot", "frame に A0 の枠がある"),
  vr("a0", "frame の A0 が語を指す"),
  vr("a1", "frame の A1 が語を指す"),
  vr("a2", "frame の A2 が語を指す"),
  vr("subjref", "subjref（主語の指す語）がある"),
  vr("subjAny", "主語が分かる（主語の印／subjref／A0 のどれか）"),
]));
out.push("", `コプラの印がある定形の動詞 ${num(get(V, "定形|copula"))} のうち、同じ節に補語の印があるもの ${num(get(V, "定形|copulaP"))}（${pct(get(V, "定形|copulaP"), get(V, "定形|copula"))}）。`);

H("2. 節の項の形（分母＝その役割の印が付いた項の数）");
const fns = ["SUBJECT", "OBJECT", "INDIRECT_OBJECT", "OBJECT2", "COMPLEMENT", "ADVERBIAL"];
const kinds = ["名詞類", "節", "不定詞", "分詞", "前置詞句", "その他"];
out.push(table(["役割", "項の数", ...kinds, "印が語に直接ある"], fns.map((f) => {
  const n = kinds.reduce((s, k) => s + get(argKinds, `${f}|${k}`), 0);
  return [FN_JA[f], num(n), ...kinds.map((k) => pct(get(argKinds, `${f}|${k}`), n)), `${num(get(argToken, `${f}|語`))}（${pct(get(argToken, `${f}|語`), n)}）`];
})));
out.push("", "「印が語に直接ある」以外は句・節に付いた印で、語の索引（現行の「調べる」の `role` 条件）からは引けない。");

H("3. 格を持つ語が入っている関係（分母＝その品詞・格の語。合計100%）");
const buckets = ["節の役割:SUBJECT", "節の役割:OBJECT", "節の役割:INDIRECT_OBJECT", "節の役割:OBJECT2", "節の役割:COMPLEMENT", "節の役割:ADVERBIAL", "節の役割:PREDICATE", "節の役割:COPULA", "節の役割:AUX", "節の役割:UNRESOLVED", "前置詞の支配", "属格修飾", "同格", "形容詞の修飾", "指示詞の修飾", "副詞の修飾", "数量の語（πᾶς など）の修飾", "上記以外の構造", "特定できない", "SR に語が無い"];
const bl = (b) => (b.startsWith("節の役割:") ? FN_JA[b.slice(5)] : b);
for (const cls of ["noun", "pron", "adj"]) {
  out.push("", `### ${{ noun: "名詞", pron: "代名詞", adj: "形容詞" }[cls]}`, "");
  const used = buckets.filter((b) => CASES.some((c) => get(W, `${cls}|${c}|${b}`)));
  out.push(table(["関係", ...CASES.map((c) => CASE_JA[c])], [
    ["語の数", ...CASES.map((c) => num(get(W, `${cls}|${c}|n`)))],
    ...used.map((b) => [bl(b), ...CASES.map((c) => `${num(get(W, `${cls}|${c}|${b}`))}（${pct(get(W, `${cls}|${c}|${b}`), get(W, `${cls}|${c}|n`))}）`)]),
  ]));
}

H("4. 属格修飾（分母＝前置詞に支配されていない属格の名詞・代名詞）");
out.push(table(["区分", "語数", "割合"], [
  ["分母", num(get(G, "n")), "100%"],
  ["属格修飾（どの語にかかるか構造で付いている）", num(get(G, "genmod")), pct(get(G, "genmod"), get(G, "n"))],
  ...sorted(G).filter(([k]) => k.startsWith("head:")).map(([k, v]) => [`　うちかかる先：${k.slice(5)}`, num(v), pct(v, get(G, "genmod"))]),
]));

H("5. 前置詞の支配（分母＝前置詞の語）");
out.push(table(["区分", "語数", "割合"], [["分母", num(get(P, "n")), "100%"], ...["格まで特定", "格が割れる", "目的語が節（格なし）", "目的語に格がない（副詞・数詞など）", "格が決まらない", "目的語が無い", "句になっていない"].map((k) => [k, num(get(P, k)), pct(get(P, k), get(P, "n"))])]));
out.push("", "よく出る前置詞（格まで特定できた用例）。", "");
out.push(table(["前置詞", "用例", "属格", "与格", "対格", "主格など"], [...PL].map(([l, m]) => [l, [...m.values()].reduce((a, b) => a + b, 0), m]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 20).map(([l, n, m]) => [l, num(n), num(get(m, "genitive")), num(get(m, "dative")), num(get(m, "accusative")), num(get(m, "nominative") + get(m, "vocative"))])));

H("6. 形容詞の修飾先（分母＝形容詞の語）");
out.push(table(["区分", "語数", "割合"], [["分母", num(get(A, "n")), "100%"], ...sorted(A).filter(([k]) => k !== "n").map(([k, v]) => [k, num(v), pct(v, get(A, "n"))])]));

H("7. 接続詞・小辞（分母＝その品詞の語）");
for (const cls of ["conj", "ptcl"]) {
  out.push("", `### ${cls === "conj" ? "接続詞" : "小辞"}`, "");
  out.push(table(["区分", "語数", "割合"], [["分母", num(get(C, `${cls}|n`)), "100%"], ...sorted(C).filter(([k]) => k.startsWith(`${cls}|`) && !k.endsWith("|n")).map(([k, v]) => [k.split("|")[1], num(v), pct(v, get(C, `${cls}|n`))])]));
}

H("8. 代名詞の照応（referent。分母＝その型の代名詞の語）");
out.push(table(["代名詞の型", "語数", "referent あり", "割合", "うち指す先が2語以上"], [...R].filter(([k]) => k.endsWith("|n")).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
  const ty = k.split("|")[0];
  return [ty, num(n), num(get(R, `${ty}|ref`)), pct(get(R, `${ty}|ref`), n), num(get(R, `${ty}|multi`))];
})));

H("9. 構造の種類ごとの件数（SR の節・句。分母なし＝件数のみ）");
out.push(table(["構造の種類", "件数"], sorted(consCount).map(([k, v]) => [k, num(v)])));

H("10. 確信度");
out.push("### 10-1. SR の印の状態（確率ではない。作れたか／作れなかったか）", "");
out.push(table(["対象", "CONFIRMED", "UNRESOLVED"], [["役割（function）の印", num(get(statusF, "CONFIRMED")), num(get(statusF, "UNRESOLVED"))], ["構造（construction）の印", num(get(statusC, "CONFIRMED")), num(get(statusC, "UNRESOLVED"))]]));
out.push("", "### 10-2. 下位分類の候補の確信度（SyntaxAnalyzer。規則の点数であって確率ではない）", "");
const T3 = ["属格", "与格", "分詞"];
out.push(table(["第1候補の確信度", ...T3], ["n", "0.75以上", "0.60〜0.74", "0.60未満", "候補なし", "表示候補1件", "表示候補2件以上", "上位2件の差が0.10未満"].map((k) => [k === "n" ? "対象の語（分母）" : k, ...T3.map((t) => (k === "n" ? num(get(CONF, `${t}|n`)) : `${num(get(CONF, `${t}|${k}`))}（${pct(get(CONF, `${t}|${k}`), get(CONF, `${t}|n`))}）`))])));
out.push("", "「表示候補」は StudyPanel と同じ基準（確信度0.60以上・stub でない）。第1候補の内訳（上位8）。", "");
for (const t of T3) {
  const m = CTOP.get(t) || bag();
  out.push(`- ${t}：${sorted(m).slice(0, 8).map(([k, v]) => `${k} ${num(v)}`).join("、")}`);
}

H("11. 代表例：πιστεύω の節にある補語の形（分母＝πιστεύω の語。1用例が複数に数えられる）");
out.push(table(["形（同じ節の直下）", "用例", "割合"], [["分母", num(get(EX, "n")), "100%"], ...sorted(EX).filter(([k]) => k !== "n").map(([k, v]) => [k, num(v), pct(v, get(EX, "n"))])]));

const text = out.join("\n") + "\n";
if (process.argv.includes("--check")) {
  const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, "utf8") === text;
  console.log(`${ok ? "PASS" : "FAIL"}: ${path.relative(ROOT, OUT)} は作り直した結果と${ok ? "一致" : "不一致"}`);
  process.exit(ok ? 0 : 1);
}
fs.writeFileSync(OUT, text);
console.log(`OK: ${path.relative(ROOT, OUT)}`);
