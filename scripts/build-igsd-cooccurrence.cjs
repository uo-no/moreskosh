#!/usr/bin/env node
"use strict";
/*
 * build-igsd-cooccurrence.cjs — 語別の共起分布（/prep/compare の面「語別の共起分布」、キュー #549）
 *
 * 入力（読むだけ・書き換えない）:
 *   - public/bible_data/nt/** /*.json   NT 全260章のトークン
 *
 * 出力:
 *   - public/assets/data/igsd/cooccurrence.json
 *     { "<Strong>": { lemma, total, pairs: [["<相手 Strong>", 件数], ...] }, ... }
 *       total  … その Strong の NT 内の用例数（対象品詞のトークン数）
 *       pairs  … 同じ文に出た相手と、その文の数。件数の多い順（同数は Strong 番号順）に最大 30 件、3 件未満は落とす
 *       lemma  … 画面で相手の見出し語を出すため（その Strong で最も多い bible_data の lemma。同数は先に出たもの）
 *     相手が1件も残らない Strong は書かない。キーの並びは Strong 番号順。日時は書かない（再現性）。
 *
 * 数え方（決定済み仕様、2026-12-05）:
 *   - 単位は「文」。トークンの after が . ·（U+00B7）;（U+037E ギリシャ語の疑問符。U+003B も同じ扱い）のとき、そこで文が終わる。
 *     この句読点は SBL 系テキストの編集句読点であり、文の区切りはその近似である。
 *     節・章をまたぐ文はそのまま1単位（書をまたぐことはない＝書の切れ目では必ず区切る）。
 *   - 対象は class が noun / verb / adj のトークンだけ（内容語）。冠詞・接続詞・前置詞・代名詞・副詞などは対象にも相手にも入れない。
 *   - 同じ文に両方の Strong が出たら、その組に +1（同じ文で何度出ても1回）。Strong は bible_data の strong をそのまま使う（別名の統合はしない）。
 *   語義の選択・補完・推論はしない。数えるだけ。
 *
 * 使い方:
 *   node scripts/build-igsd-cooccurrence.cjs [--bible-data-dir D] [--out F]
 *   node scripts/build-igsd-cooccurrence.cjs --check      生成し直した結果が出力ファイルと一致するか（書き込まない）
 *   node scripts/build-igsd-cooccurrence.cjs --selftest
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULTS = {
  bibleDataDir: path.join(REPO_ROOT, "public/bible_data/nt"),
  out: path.join(REPO_ROOT, "public/assets/data/igsd/cooccurrence.json"),
};
const CONTENT_CLASSES = new Set(["noun", "verb", "adj"]);
const SENTENCE_END = new Set([".", "·", "·", ";", ";"]);
const MIN_COUNT = 3;
const MAX_PAIRS = 30;

function listJsonFiles(dir) {
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".json")) out.push(p);
    }
  })(dir);
  return out.sort();
}

function strongOrder(a, b) {
  const na = Number(String(a).replace(/^G/, "").replace(/[^0-9].*$/, ""));
  const nb = Number(String(b).replace(/^G/, "").replace(/[^0-9].*$/, ""));
  if (na !== nb) return (Number.isNaN(na) ? Infinity : na) - (Number.isNaN(nb) ? Infinity : nb);
  return a < b ? -1 : a > b ? 1 : 0;
}

function loadTokens(bibleDataDir) {
  const toks = [];
  for (const f of listJsonFiles(bibleDataDir)) {
    const arr = JSON.parse(fs.readFileSync(f, "utf8"));
    if (Array.isArray(arr)) for (const t of arr) toks.push(t);
  }
  toks.sort((a, b) => Number(a.globalIdx) - Number(b.globalIdx));
  return toks;
}

function build(tokens) {
  const total = new Map();              // strong -> 用例数
  const lemmaCount = new Map();         // strong -> Map(lemma -> n)
  const pairs = new Map();              // strong -> Map(相手 -> 文の数)
  let sent = new Set();
  let sentences = 0;
  let book = null;
  const flush = () => {
    if (sent.size) {
      const arr = [...sent];
      for (const a of arr) {
        let m = pairs.get(a);
        if (!m) pairs.set(a, (m = new Map()));
        for (const b of arr) if (a !== b) m.set(b, (m.get(b) || 0) + 1);
      }
    }
    if (sent.size || book !== null) sentences++;
    sent = new Set();
  };
  for (const t of tokens) {
    if (!t) continue;
    if (book !== null && t.book !== book) flush();
    book = t.book;
    const s = t.strong;
    if (s && CONTENT_CLASSES.has(t.class)) {
      total.set(s, (total.get(s) || 0) + 1);
      let lm = lemmaCount.get(s);
      if (!lm) lemmaCount.set(s, (lm = new Map()));
      lm.set(t.lemma || "", (lm.get(t.lemma || "") || 0) + 1);
      sent.add(s);
    }
    if (SENTENCE_END.has(t.after)) flush();
  }
  flush();

  const out = {};
  for (const s of [...pairs.keys()].sort(strongOrder)) {
    const list = [...pairs.get(s)]
      .filter(([, n]) => n >= MIN_COUNT)
      .sort((x, y) => y[1] - x[1] || strongOrder(x[0], y[0]))
      .slice(0, MAX_PAIRS);
    if (!list.length) continue;
    let lemma = "", best = -1;
    for (const [l, n] of lemmaCount.get(s)) if (n > best) { lemma = l; best = n; }
    out[s] = { lemma, total: total.get(s), pairs: list };
  }
  return { out, stats: { sentences, strongs: Object.keys(out).length, contentStrongs: total.size } };
}

function serialize(out) { return JSON.stringify(out) + "\n"; }

function run(opts) {
  const { out, stats } = build(loadTokens(opts.bibleDataDir));
  const text = serialize(out);
  if (opts.check) {
    const cur = fs.existsSync(opts.out) ? fs.readFileSync(opts.out, "utf8") : null;
    const ok = cur === text;
    console.log(`${ok ? "PASS" : "FAIL"}: ${path.relative(REPO_ROOT, opts.out)} は生成し直した結果と${ok ? "一致" : "不一致"}（収録 ${stats.strongs}）`);
    return ok ? 0 : 1;
  }
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, text);
  console.log(`OK: 文 ${stats.sentences}・対象 Strong ${stats.contentStrongs}・収録 ${stats.strongs} -> ${path.relative(REPO_ROOT, opts.out)}（${Buffer.byteLength(text)} bytes）`);
  return 0;
}

// ---- selftest ------------------------------------------------------------
function selftest() {
  let fails = 0;
  const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}: ${name}`); if (!cond) fails++; };
  let gi = 0;
  const T = (book, strong, cls, after, lemma) => ({ book, strong, class: cls, after: after || "", lemma: lemma || strong, globalIdx: String(gi++) });
  const toks = [];
  // 文1〜3：G1 と G2 が同じ文に3回（文1では G1 が2回出ても1回と数える）。冠詞（det）は対象にも相手にも入れない
  toks.push(T("AAA", "G1", "noun"), T("AAA", "G1", "noun"), T("AAA", "G2", "verb"), T("AAA", "G3588", "det", "."));
  toks.push(T("AAA", "G1", "noun"), T("AAA", "G2", "verb", "·"));
  toks.push(T("AAA", "G1", "noun"), T("AAA", "G2", "verb", ";"));
  // 文4：G1 と G3 は2回だけ（3未満なので落ちる）
  toks.push(T("AAA", "G1", "noun"), T("AAA", "G3", "adj", "."));
  toks.push(T("AAA", "G1", "noun"), T("AAA", "G3", "adj", ","), T("AAA", "G4", "pron", "."));
  // 書の切れ目は文の切れ目（AAA の終わりに句読点がなくても BBB とつながらない）
  toks.push(T("AAA", "G5", "noun"));
  toks.push(T("BBB", "G6", "noun", "."));
  const { out } = build(toks);
  check("同じ文で複数回出ても1回（G1–G2 = 3）", JSON.stringify(out.G1 && out.G1.pairs) === '[["G2",3]]');
  check("対称（G2–G1 = 3）", JSON.stringify(out.G2 && out.G2.pairs) === '[["G1",3]]');
  check("total は対象トークン数（G1 = 6）", out.G1 && out.G1.total === 6);
  check("3件未満は落ち、相手が残らない語は書かない（G3）", !out.G3);
  check("機能語は入れない（G3588・G4）", !out.G3588 && !out.G4 && !JSON.stringify(out).includes("G3588"));
  check("書をまたがない（G5・G6）", !out.G5 && !out.G6);
  const many = [];
  for (let i = 0; i < 4; i++) { for (let k = 10; k < 50; k++) many.push(T("CCC", "G" + k, "noun")); many[many.length - 1].after = "."; }
  const r2 = build(many).out;
  check("相手は最大30件", r2.G10 && r2.G10.pairs.length === MAX_PAIRS);
  check("同数は Strong 番号順", r2.G10 && r2.G10.pairs[0][0] === "G11" && r2.G10.pairs[29][0] === "G40");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "igsd-cooc-selftest-"));
  try {
    const bd = path.join(tmp, "nt");
    fs.mkdirSync(path.join(bd, "AAA"), { recursive: true });
    fs.writeFileSync(path.join(bd, "AAA/1.json"), JSON.stringify(toks.filter((t) => t.book === "AAA")));
    const outF = path.join(tmp, "cooc.json");
    check("書き込み", run({ bibleDataDir: bd, out: outF }) === 0 && fs.existsSync(outF));
    check("--check 一致", run({ bibleDataDir: bd, out: outF, check: true }) === 0);
    fs.writeFileSync(outF, "{}\n");
    check("--check 不一致を検出", run({ bibleDataDir: bd, out: outF, check: true }) === 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(fails ? `SELFTEST: ${fails} FAIL` : "SELFTEST: ALL PASS");
  return fails ? 1 : 0;
}

function main(argv) {
  const opts = { ...DEFAULTS, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--selftest") return selftest();
    else if (a === "--check") opts.check = true;
    else if (a === "--bible-data-dir") opts.bibleDataDir = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else { console.error("unknown argument:", a); return 2; }
  }
  return run(opts);
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { build, CONTENT_CLASSES, SENTENCE_END, MIN_COUNT, MAX_PAIRS };
