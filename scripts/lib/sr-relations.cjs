"use strict";
/*
 * sr-relations.cjs — 新約の本文データ（bible_data）と構造（assets/data/sr）から、語の関係をたどる共通の部品
 *
 * 使うもの：measure-relation-coverage.cjs（実測、#748）、build-lookup-relations.cjs（「調べる」の関係の索引、#750）。
 * 2つで決め方がずれないように、句の主要語・述語の節・関係のたどり方はここだけに置く。読むだけで、解釈・推定はしない。
 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "../..");
require(path.join(ROOT, 'public/app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const PUBLIC = path.join(ROOT, "public");
const NT = ["MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"];
const ZERO = "n00000000000";

/* ---- 読み込み ---- */
function chapters(dir, book) {
  return fs.readdirSync(path.join(dir, book)).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, book, f), "utf8")));
}
const tok = new Map();            /* id → bible_data の語 */
const verses = [];                /* 節ごとの語の列（解析器に渡す） */
const roots = [];
for (const b of NT) {
  for (const ch of chapters(path.join(PUBLIC, "bible_data/nt"), b).map(NtCorrections.apply)) {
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

/* ---- 節の中心の動詞 ---- */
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
function frameArgs(f) {
  const o = {};
  for (const part of String(f || "").trim().split(/\s+/)) {
    const k = part.indexOf(":");
    if (k > 0) o[part.slice(0, k)] = part.slice(k + 1);
  }
  return o;
}

/* ---- 節の否定（#751） ----
   動詞の語が中心の節に、否定の語がかかっているか。'neg'＝かかる／'aff'＝否定の語が無い／''＝決めない／null＝節の中心と決まらない。
   'neg' にするのは、構造の上でその節に直接付くものだけ：
     ・節の直下の否定の副詞（οὐ・μή・οὐκέτι など。οὐ μή のように否定の語だけの句を含む）と、否定の接続詞（οὐδέ・οὔτε など）
     ・節を1つだけ受ける否定（[οὐκ 節 ἀλλά 節] の前の節、[οὔτε 節]）
     ・節の項の中の οὐδείς・μηδείς、οὔτε … οὔτε など
   '' にするもの：疑問の小辞（データで ptcl）、「〜しないように」の接続詞の μή・μήποτε、語句だけを受ける οὐ（οὐκ ἐξ αἱμάτων ἀλλά …、οὐ μόνον。動詞をはさんで οὐκ ἦλθον καταλῦσαι ἀλλὰ … となるものを含む）、答えの οὔ。どちらとも読まず、数えない */
const nfc = (s) => String(s || "").normalize("NFC");
const NEG_ADV = new Set(["οὐ", "μή", "οὐχί", "οὐκέτι", "μηκέτι", "οὔπω", "μήπω", "οὐδέπω", "μηδέπω", "οὐδέποτε", "μηδέποτε", "οὐδαμῶς", "μηδαμῶς", "μήποτε", "οὐδέ", "μηδέ"].map(nfc));
const NEG_CONJ = new Set(["οὐδέ", "μηδέ", "οὔτε", "μήτε"].map(nfc));
const NEG_ADJ = new Set(["οὐδείς", "μηδείς"].map(nfc));
const NEG_OTHER = new Set(["οὔ", "μήτι", "μήγε"].map(nfc));
/* 1つの語：'neg'・''（決めない）・null（否定の語でない） */
function negWord(n) {
  if (n.type !== "token") return null;
  const l = nfc((tok.get(n.id) || {}).lemma), c = clsOf(n);
  if (!NEG_ADV.has(l) && !NEG_CONJ.has(l) && !NEG_ADJ.has(l) && !NEG_OTHER.has(l)) return null;
  return (c === "adv" && NEG_ADV.has(l)) || (c === "conj" && NEG_CONJ.has(l)) || NEG_ADJ.has(l) ? "neg" : "";
}
/* 節の子（句）の中。別の節には入らない */
function negInside(n) {
  const words = [];
  /* 節を並べた群の否定は、その節のもの（下の「節を1つだけ受ける否定」で見る） */
  (function walk(x) { if (x.type === "token") words.push(x); else if (x.type !== "clause" && !(x.type === "group" && x.children.some((c) => c.type === "clause"))) (x.children || []).forEach(walk); })(n);
  const found = words.filter((w) => negWord(w) !== null);
  if (!found.length) return null;
  if (n.type === "phrase.advp" && found.length === words.length) return found.some((w) => negWord(w) === "neg") ? "neg" : "";
  return found.some((w) => clsOf(w) === "adv" || negWord(w) === "") ? "" : "neg";
}
const order = [...tok.keys()], orderAt = new Map(order.map((id, i) => [id, i])), place = (id) => orderAt.get(id);
const isLinkOrNeg = (n) => isLink(n) || negWord(n) !== null;
function clausePolarity(node) {
  const pc = predicateClause(node);
  if (!pc) return null;
  const marks = pc.clause.children.filter((c) => c.type !== "clause").map((c) => (c.type === "token" ? negWord(c) : negInside(c)));
  /* 節の外から節を受ける否定。役割の印を持って別の節に入っている節（οὐ θέλω ἐλθεῖν の不定詞など）は、外の否定を受け取らない */
  let direct = true;
  for (let x = pc.clause, p = parent.get(x); p && !fnOf(x) && (p.type === "clause" || p.type === "group"); x = p, p = parent.get(p), direct = false) {
    if (p.children.some((c) => fnOf(c) === "PREDICATE" || fnOf(c) === "COPULA")) break;
    for (let i = p.children.indexOf(x) - 1; i >= 0 && isLinkOrNeg(p.children[i]); i--) {
      const w = negWord(p.children[i]);
      if (w !== null) marks.push(direct ? w : "");   /* 間に接続詞や並列がはさまる形（οὐχ ὅτι 節、οὐδὲ [節 καὶ 節]）は決めない */
    }
  }
  /* 構造では別の項に付いているが、語順では動詞をまたぐ否定（οὐκ ἦλθον καταλῦσαι ἀλλὰ πληρῶσαι）と、すぐ前の否定の副詞・接続詞は、「否定の語が無い」とも言えない */
  const v = place(node.id), prev = tokenNode.get(order[v - 1]);
  if (prev && ["adv", "conj"].includes(clsOf(prev)) && negWord(prev) === "neg" && (tok.get(prev.id) || {}).book === (tok.get(node.id) || {}).book) marks.push("");
  for (const c of pc.clause.children) if (c.type === "group" && c !== pc.self) {
    const own = c.children.filter((k) => k.type === "token" && negWord(k) === "neg" && place(k.id) < v);
    if (own.length && c.tokenIds.some((id) => place(id) > v)) marks.push("");
  }
  const hit = marks.filter((m) => m !== null);
  return !hit.length ? "aff" : hit.includes("neg") ? "neg" : "";
}
const real = (s) => !!s && s.split(/[;\s]+/).some((x) => x && x !== ZERO);

module.exports = { NT, ZERO, tok, verses, roots, parent, tokenNode, nodes, canon, rule, fnOf, clsOf, isLink, headChildren, heads, argKind, attachment, FINITE, verbForm, predicateClause, frameArgs, real, negWord, clausePolarity };
