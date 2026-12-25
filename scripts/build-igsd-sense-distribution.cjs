#!/usr/bin/env node
"use strict";
/*
 * build-igsd-sense-distribution.cjs — NTSDB 語義の集計層（書物別・著者別の用例数）
 *
 * 入力（いずれも読むだけ・書き換えない）:
 *   - public/assets/data/igsd/index.json      見出し語ごとの語義と用例数（照合の基準）
 *   - public/assets/data/igsd/sense-map.json  verseId -> "<Strong>:<senseId>"（全割り当て）
 *   - public/bible_data/nt/** /*.json          verseId -> 書物（トークンの book）の解決に使う
 *   - scripts/igsd-author-map.json            著者 -> 書物 の対応表（伝統的な帰属。手で直す正本）
 *
 * 出力（書物別は scripts/data/igsd/、著者別は public/assets/data/igsd/。--out-dir を渡すと両方そこへ）:
 *   - sense-by-book.json    語義 × 書物（NT 27書）の用例数
 *   - sense-by-author.json  語義 × 著者 の用例数（著者は igsd-author-map.json の定義どおり）
 *   どちらも { meta, lemmas: { "<Strong>": { lemma, senses: { "<senseId>": { "<group>": n } } } } }。
 *   0 件の組は書かない（疎）。用例 0 の語義は空オブジェクトで残す。見出し語の並びは index.json の順、
 *   group の並びは meta.groups の順。meta.reconciliation に照合結果を持つ。日時は書かない（再現性）。
 *
 * 照合（1件でも不一致なら出力を書かず終了コード 1。不一致は件数と該当語を全件表示し、丸めない）:
 *   R1 総数    : sense-map の割り当て数 = index の total 合計 = 書物別集計の合計 = 著者別集計の合計
 *   R2 見出し語: 見出し語ごとに 集計の合計 = index の total、語義ごとに 集計 = index の count
 *   R3 解決    : 全割り当ての verseId が bible_data で書物に解決でき、その書物が著者対応表にある
 *   対応表検証 : bible_data の全書物が著者対応表にちょうど1回ずつ現れる
 *
 * 語義の選択・補完・推論はしない。sense-map に書かれた割り当てを数えるだけ。
 *
 * 複数割り振り（NTSDB 0.5.0）：sense-map の値 "<Strong>:<id1>|<id2>" は候補の集合。按分で数える
 * （1件を候補数で割って各語義に配る）。内部は分母 420（候補数 2〜7 の最小公倍数）の整数で数えて
 * 照合し、出力は小数点以下4桁に丸めた値（単一のみの組は従来どおり整数）。
 *
 * 使い方:
 *   node scripts/build-igsd-sense-distribution.cjs [--index F] [--sense-map F] [--bible-data-dir D]
 *                                                  [--author-map F] [--out-dir D] [--expect-total N]
 *   node scripts/build-igsd-sense-distribution.cjs --selftest
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULTS = {
  index: path.join(REPO_ROOT, "public/assets/data/igsd/index.json"),
  senseMap: path.join(REPO_ROOT, "public/assets/data/igsd/sense-map.json"),
  bibleDataDir: path.join(REPO_ROOT, "public/bible_data/nt"),
  authorMap: path.join(REPO_ROOT, "scripts/igsd-author-map.json"),
  outDir: path.join(REPO_ROOT, "public/assets/data/igsd"),
  bookOutDir: path.join(REPO_ROOT, "scripts/data/igsd"), // 書物別は画面が読まないので配信しない（キュー #805）
  expectTotal: null,
};
const OUT_BOOK = "sense-by-book.json";
const OUT_AUTHOR = "sense-by-author.json";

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

// verseId -> book と、書物の並び（各書物の最小 globalIdx 順）
function loadBooks(bibleDataDir) {
  const bookByVerse = new Map();
  const firstIdx = new Map();
  for (const f of listJsonFiles(bibleDataDir)) {
    const toks = JSON.parse(fs.readFileSync(f, "utf8"));
    if (!Array.isArray(toks)) continue;
    for (const t of toks) {
      if (!t || !t.verseId || !t.book) continue;
      bookByVerse.set(t.verseId, t.book);
      const gi = Number(t.globalIdx);
      if (!firstIdx.has(t.book) || gi < firstIdx.get(t.book)) firstIdx.set(t.book, gi);
    }
  }
  const books = [...firstIdx.keys()].sort((a, b) => firstIdx.get(a) - firstIdx.get(b));
  return { bookByVerse, books };
}

function validateAuthorMap(authorMap, books) {
  const errors = [];
  const authorByBook = new Map();
  const ids = new Set();
  if (!authorMap || !Array.isArray(authorMap.authors)) {
    return { errors: ["著者対応表に authors 配列がありません"], authorByBook };
  }
  for (const a of authorMap.authors) {
    if (!a || !a.id || !Array.isArray(a.books)) {
      errors.push(`著者対応表の項目が不正です: ${JSON.stringify(a)}`);
      continue;
    }
    if (ids.has(a.id)) errors.push(`著者 id が重複しています: ${a.id}`);
    ids.add(a.id);
    for (const b of a.books) {
      if (authorByBook.has(b)) errors.push(`書物 ${b} が複数の著者に属しています: ${authorByBook.get(b)}, ${a.id}`);
      else authorByBook.set(b, a.id);
    }
  }
  const bookSet = new Set(books);
  for (const b of books) if (!authorByBook.has(b)) errors.push(`書物 ${b} が著者対応表にありません`);
  for (const b of authorByBook.keys()) if (!bookSet.has(b)) errors.push(`著者対応表の書物 ${b} が bible_data にありません`);
  return { errors, authorByBook };
}

function build(opts) {
  const index = JSON.parse(fs.readFileSync(opts.index, "utf8"));
  const senseMap = JSON.parse(fs.readFileSync(opts.senseMap, "utf8"));
  const authorMap = JSON.parse(fs.readFileSync(opts.authorMap, "utf8"));
  const { bookByVerse, books } = loadBooks(opts.bibleDataDir);
  const am = validateAuthorMap(authorMap, books);

  const mismatches = { mapping: am.errors, unresolved: [], unknownSense: [], lemma: [], sense: [], total: [] };

  // 集計の器を index から作る（index の順・語義の順を保つ）
  const byBook = new Map(); // strong -> Map(senseId -> Map(book -> n))
  const byAuthor = new Map();
  const indexByStrong = new Map();
  for (const e of index) {
    indexByStrong.set(e.strong, e);
    const sb = new Map();
    const sa = new Map();
    for (const s of e.senses) {
      sb.set(String(s.id), new Map());
      sa.set(String(s.id), new Map());
    }
    byBook.set(e.strong, sb);
    byAuthor.set(e.strong, sa);
  }
  // 分母 DEN の整数で数える（単一 1 件 = DEN、k 候補の1件 = DEN/k ずつ）
  const DEN = 420;
  const inc = (m, k, w) => m.set(k, (m.get(k) || 0) + w);

  const entries = Object.entries(senseMap);
  let countedBook = 0;
  let countedAuthor = 0;
  for (const [verseId, val] of entries) {
    const i = String(val).indexOf(":");
    const strong = i < 0 ? String(val) : String(val).slice(0, i);
    const senseIds = i < 0 ? [""] : String(val).slice(i + 1).split("|");
    const book = bookByVerse.get(verseId);
    const author = book ? am.authorByBook.get(book) : undefined;
    if (!book || !author) {
      mismatches.unresolved.push({ verseId, value: val, book: book || null });
      continue;
    }
    const sb = byBook.get(strong);
    if (!sb || senseIds.some((x) => !sb.has(x)) || DEN % senseIds.length !== 0) {
      mismatches.unknownSense.push({ verseId, value: val });
      continue;
    }
    for (const senseId of senseIds) {
      inc(sb.get(senseId), book, DEN / senseIds.length);
      inc(byAuthor.get(strong).get(senseId), author, DEN / senseIds.length);
    }
    countedBook++;
    countedAuthor++;
  }

  // R2 見出し語・語義ごとの照合
  const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  let indexTotal = 0;
  for (const e of index) {
    indexTotal += e.total;
    let lemmaSum = 0;
    for (const s of e.senses) {
      const sid = String(s.id);
      const nb = sum(byBook.get(e.strong).get(sid));
      const na = sum(byAuthor.get(e.strong).get(sid));
      lemmaSum += nb;
      // index の count は小数点以下4桁の丸め。分母 DEN の整数に戻して厳密に照合する
      if (nb !== Math.round(s.count * DEN) || na !== Math.round(s.count * DEN)) {
        mismatches.sense.push({ strong: e.strong, lemma: e.lemma, sense: sid, index: s.count, byBook: nb / DEN, byAuthor: na / DEN });
      }
    }
    if (lemmaSum !== e.total * DEN) {
      mismatches.lemma.push({ strong: e.strong, lemma: e.lemma, index: e.total, aggregated: lemmaSum });
    }
  }

  // R1 総数
  const totals = {
    senseMapAssignments: entries.length,
    indexTotal,
    byBookTotal: countedBook,
    byAuthorTotal: countedAuthor,
  };
  const vals = Object.values(totals);
  if (!vals.every((v) => v === vals[0])) mismatches.total.push(totals);
  if (opts.expectTotal != null && entries.length !== opts.expectTotal) {
    mismatches.total.push({ expected: opts.expectTotal, senseMapAssignments: entries.length });
  }

  const reconciliation = {
    totals,
    lemmasChecked: index.length,
    sensesChecked: index.reduce((a, e) => a + e.senses.length, 0),
    mismatchCounts: Object.fromEntries(Object.entries(mismatches).map(([k, v]) => [k, v.length])),
    ok: Object.values(mismatches).every((v) => v.length === 0),
  };

  const toObj = (perStrong, order) => {
    const lemmas = {};
    for (const e of index) {
      const senses = {};
      for (const s of e.senses) {
        const m = perStrong.get(e.strong).get(String(s.id));
        const o = {};
        for (const g of order) if (m.get(g)) o[g] = Math.round((m.get(g) / DEN) * 10000) / 10000;
        senses[String(s.id)] = o;
      }
      lemmas[e.strong] = { lemma: e.lemma, senses };
    }
    return lemmas;
  };

  const authorOrder = (authorMap.authors || []).map((a) => a.id);
  const common = {
    source: ["public/assets/data/igsd/index.json", "public/assets/data/igsd/sense-map.json"],
    generatedBy: "scripts/build-igsd-sense-distribution.cjs",
    note: "sense-map.json の割り当てを数えた用例数。複数割り振り（候補の集合）は按分（1件を候補数で割って各語義に配る）で、小数になり得る。0 件の組は省略。語義の選択・補完はしていない。",
  };
  const outBook = {
    meta: { ...common, unit: "book", groups: books, reconciliation },
    lemmas: toObj(byBook, books),
  };
  const outAuthor = {
    meta: {
      ...common,
      unit: "author",
      attribution: "伝統的な帰属。ただしヘブル書は著者不詳（scripts/igsd-author-map.json）",
      groups: (authorMap.authors || []).map((a) => ({ id: a.id, label: a.label, label_en: a.label_en, books: a.books })),
      reconciliation,
    },
    lemmas: toObj(byAuthor, authorOrder),
  };
  return { outBook, outAuthor, reconciliation, mismatches, books };
}

function printReport(r) {
  const t = r.reconciliation.totals;
  console.log("== 照合レポート ==");
  console.log(`R1 総数: sense-map ${t.senseMapAssignments} / index total 合計 ${t.indexTotal} / 書物別合計 ${t.byBookTotal} / 著者別合計 ${t.byAuthorTotal}`);
  console.log(`R2 見出し語 ${r.reconciliation.lemmasChecked} 語・語義 ${r.reconciliation.sensesChecked} 件を index と照合`);
  console.log(`書物 ${r.books.length} 書: ${r.books.join(" ")}`);
  for (const [k, v] of Object.entries(r.mismatches)) {
    console.log(`不一致 ${k}: ${v.length} 件`);
    for (const x of v) console.log("  " + (typeof x === "string" ? x : JSON.stringify(x)));
  }
  console.log(r.reconciliation.ok ? "RESULT: 一致" : "RESULT: 不一致あり（出力は書きません）");
}

function writeOut(outDir, bookOutDir, r) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(bookOutDir, { recursive: true });
  fs.writeFileSync(path.join(bookOutDir, OUT_BOOK), JSON.stringify(r.outBook) + "\n");
  fs.writeFileSync(path.join(outDir, OUT_AUTHOR), JSON.stringify(r.outAuthor) + "\n");
}

function run(opts) {
  const r = build(opts);
  printReport(r);
  if (!r.reconciliation.ok) return 1;
  writeOut(opts.outDir, opts.bookOutDir || opts.outDir, r);
  console.log(`OK: ${r.reconciliation.totals.senseMapAssignments} assignments -> ${OUT_BOOK}, ${OUT_AUTHOR}`);
  return 0;
}

// ---- selftest ------------------------------------------------------------
function selftest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "igsd-dist-selftest-"));
  let fails = 0;
  const check = (name, cond) => {
    console.log(`${cond ? "PASS" : "FAIL"}: ${name}`);
    if (!cond) fails++;
  };
  const w = (p, o) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(o));
  };
  try {
    const bd = path.join(tmp, "nt");
    w(path.join(bd, "AAA/1.json"), [
      { verseId: "v1", book: "AAA", globalIdx: "0" },
      { verseId: "v2", book: "AAA", globalIdx: "1" },
    ]);
    w(path.join(bd, "BBB/1.json"), [
      { verseId: "v3", book: "BBB", globalIdx: "2" },
      { verseId: "v4", book: "BBB", globalIdx: "3" },
    ]);
    w(path.join(bd, "CCC/1.json"), [{ verseId: "v5", book: "CCC", globalIdx: "4" }]);
    const index = [
      { strong: "G1", lemma: "α", senses: [{ id: "1", count: 2 }, { id: "2", count: 1 }, { id: "3", count: 0 }], total: 3 },
      { strong: "G2", lemma: "β", senses: [{ id: "1", count: 2 }], total: 2 },
    ];
    const sm = { v1: "G1:1", v3: "G1:1", v2: "G1:2", v4: "G2:1", v5: "G2:1" };
    const amap = { authors: [{ id: "x", books: ["AAA", "CCC"] }, { id: "y", books: ["BBB"] }] };
    const base = {
      index: path.join(tmp, "index.json"),
      senseMap: path.join(tmp, "sense-map.json"),
      bibleDataDir: bd,
      authorMap: path.join(tmp, "author.json"),
      outDir: path.join(tmp, "out"),
      expectTotal: 5,
    };
    w(base.index, index);
    w(base.senseMap, sm);
    w(base.authorMap, amap);

    const r = build(base);
    check("正常系: 照合一致", r.reconciliation.ok);
    check("書物の並びは globalIdx 順", r.books.join() === "AAA,BBB,CCC");
    check("書物別: G1 語義1 = AAA1, BBB1", JSON.stringify(r.outBook.lemmas.G1.senses["1"]) === '{"AAA":1,"BBB":1}');
    check("著者別: G2 語義1 = x1, y1", JSON.stringify(r.outAuthor.lemmas.G2.senses["1"]) === '{"x":1,"y":1}');
    check("用例 0 の語義は空オブジェクト", JSON.stringify(r.outBook.lemmas.G1.senses["3"]) === "{}");
    check("総数 5 で一致", Object.values(r.reconciliation.totals).every((v) => v === 5));
    check("書き込み", run(base) === 0 && fs.existsSync(path.join(base.outDir, OUT_BOOK)));

    // 異常系: index の count が合わない
    w(base.index, [{ ...index[0], senses: [{ id: "1", count: 3 }, index[0].senses[1], index[0].senses[2]], total: 4 }, index[1]]);
    const r2 = build(base);
    check("異常系: 語義 count 不一致を検出", r2.mismatches.sense.length === 1 && r2.mismatches.sense[0].strong === "G1");
    check("異常系: 見出し語 total 不一致を検出", r2.mismatches.lemma.length === 1);
    check("異常系: 総数不一致を検出", r2.mismatches.total.length === 1);
    const out2 = path.join(tmp, "out2");
    check("異常系: 出力を書かない", run({ ...base, outDir: out2 }) === 1 && !fs.existsSync(out2));
    w(base.index, index);

    // 異常系: 未知の語義・解決できない verseId
    w(base.senseMap, { ...sm, v9: "G1:1", v5: "G2:9" });
    const r3 = build(base);
    check("異常系: 解決できない verseId を検出", r3.mismatches.unresolved.length === 1);
    check("異常系: 未知の語義を検出", r3.mismatches.unknownSense.length === 1);
    w(base.senseMap, sm);

    // 異常系: 著者対応表の漏れ・重複
    w(base.authorMap, { authors: [{ id: "x", books: ["AAA", "BBB"] }, { id: "y", books: ["BBB"] }] });
    const r4 = build(base);
    check("対応表: 漏れ（CCC）と重複（BBB）を検出", r4.mismatches.mapping.length === 2);

    // 期待総数との不一致
    w(base.authorMap, amap);
    check("期待総数との不一致を検出", build({ ...base, expectTotal: 6 }).mismatches.total.length === 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(fails ? `SELFTEST: ${fails} FAIL` : "SELFTEST: ALL PASS");
  return fails ? 1 : 0;
}

function main(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--selftest") return selftest();
    else if (a === "--index") opts.index = argv[++i];
    else if (a === "--sense-map") opts.senseMap = argv[++i];
    else if (a === "--bible-data-dir") opts.bibleDataDir = argv[++i];
    else if (a === "--author-map") opts.authorMap = argv[++i];
    else if (a === "--out-dir") opts.outDir = opts.bookOutDir = argv[++i];
    else if (a === "--expect-total") opts.expectTotal = Number(argv[++i]);
    else {
      console.error("unknown argument:", a);
      return 2;
    }
  }
  return run(opts);
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { build };
