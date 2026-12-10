#!/usr/bin/env node
"use strict";
/*
 * build-igsd-index.cjs — IGSD 索引ビルド
 *
 * public/assets/data/igsd/lemmas/*.json（1 ファイル = 1 見出し語、正本データ）を集約し、
 *   - index.json    : 見出し語ごとの要約（strong, strongs, lemma, status, senses[{id,label,label_en?,label_es?,label_sv?,count}], total）
 *   - sense-map.json: verseId -> "<Strong>:<senseId>" の全対応（<Strong> は見出し語の strong）。
 *     複数割り振り（multi_assignments、NTSDB 0.5.0）のトークンは "<Strong>:<id1>|<id2>|…" の1値
 *     （語義 id は数値昇順、区切りは "|"）。値は候補の集合であって、どれか1つに決めたものではない
 *   - sense-map-gi.json: globalIdx（文字列キー）-> "<Strong>:<senseId>"。sense-map.json と同じ対応を、
 *     検索ツール（事前生成インデックス経由でトークンに verseId が無い）が引けるよう globalIdx で
 *     持ち直したもの。globalIdx は bible_data の各トークンの globalIdx（NT の書物・章・語順の通し番号。
 *     scripts/build-search-index.js の globalIdx と同じ並び）から解決する
 * を生成する。生成物の仕様は Phase 1 設計 §2 に従う。
 *
 * 見出し語と Strong 番号:
 *   ファイル名は見出し語の代表 Strong（例 G3004.json）。1 ファイルが複数の Strong 番号を
 *   束ねる場合は strongs 配列を持つ（例 λέγω: G3004・G2036・G2046）。strongs が無い
 *   ファイルは strong 単独として扱う。index.json の strongs は常に配列で出力する。
 *
 * lemma ファイルの割り当て（NTSDB 0.5.0）:
 *   - assignments       : 単一決定 {verseId: senseId}
 *   - multi_assignments : 複数割り振り {verseId: {senses: [senseId…], by, …}}（候補の集合）
 *   両者は重ならない。被覆・実在チェックは両方に行う。
 *   index.json の語義別 count は按分：複数トークン1件を候補数で割って各語義に配る（小数になり得る。
 *   小数点以下4桁に最大剰余法で丸めて出力し、丸めた値の合計も total と一致させる）。語内の count 合計は
 *   トークン総数（total）と一致する（内部では分母 420＝候補数 2〜7 の最小公倍数の整数で数えて厳密に検査する）。
 *
 * ビルド時検証:
 *   - multi_assignments の senses が2件未満・重複・整数でない、または assignments と同じ verseId を持つ → エラー
 *   - assignments の verseId が bible_data に実在しない → エラー（終了コード非0、出力は書かない）
 *   - assignments の senseId がその lemma の senses に無い → エラー
 *   - 同じ verseId が複数の lemma に割り当てられている → エラー
 *   - status が final なのに、被覆すべきトークン（bible_data 上で strong が strongs のいずれかに
 *     一致し、かつ lemma が見出し語ファイルの lemma と一致するもの）を assignments が覆っていない
 *     → 警告し、index.json では draft に落とす。lemma の一致はアクセント・大文字を無視して判定する
 *     （NFD 分解→結合文字の除去→小文字化）。Strong 番号が同じでも別の語（別 lemma）のトークンは
 *     被覆の対象にしない
 *
 * 使い方:
 *   node scripts/build-igsd-index.cjs [--lemmas-dir DIR] [--bible-data-dir DIR] [--out-dir DIR]
 *   node scripts/build-igsd-index.cjs --selftest
 */
const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULTS = {
  lemmasDir: path.join(REPO_ROOT, "public/assets/data/igsd/lemmas"),
  bibleDataDir: path.join(REPO_ROOT, "public/bible_data/nt"),
  outDir: path.join(REPO_ROOT, "public/assets/data/igsd"),
};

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

// lemma の一致判定用：アクセント・大文字を無視する（NFD 分解→結合文字の除去→小文字化）
function normLemma(s) {
  return String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function loadBibleData(bibleDataDir) {
  const verseIds = new Set();
  const gidxByVerse = new Map(); // verseId -> globalIdx（文字列）
  const byStrong = new Map(); // strong -> Array<{ verseId, lemma(正規化済み) }>
  for (const f of listJsonFiles(bibleDataDir)) {
    const toks = JSON.parse(fs.readFileSync(f, "utf8"));
    if (!Array.isArray(toks)) continue;
    for (const t of toks) {
      if (!t || !t.verseId) continue;
      verseIds.add(t.verseId);
      if (t.globalIdx !== undefined && t.globalIdx !== null && t.globalIdx !== "") {
        gidxByVerse.set(t.verseId, String(t.globalIdx));
      }
      if (t.strong) {
        if (!byStrong.has(t.strong)) byStrong.set(t.strong, []);
        byStrong.get(t.strong).push({ verseId: t.verseId, lemma: normLemma(t.lemma) });
      }
    }
  }
  return { verseIds, byStrong, gidxByVerse };
}

// 被覆チェックの明示的な例外（strong -> { verseId: 理由 }）。ここに挙げたトークンは被覆すべき対象から外す。
// 按分の内部分母（候補数 2〜7 の最小公倍数）。候補数がこれを割り切らない場合はエラーにする
const SHARE_DEN = 420;

// 按分件数（分母 SHARE_DEN の整数）を小数点以下4桁に丸める。最大剰余法で、丸めた値の合計（1万分の1単位）が
// 丸める前の合計と厳密に一致するようにする。単一だけの語義は整数のまま
function roundShares(senses, counts) {
  const units = senses.map((s) => {
    const n = (counts[s.id] || 0) * 10000; // 1万分の1単位の SHARE_DEN 倍
    return { s, floor: Math.floor(n / SHARE_DEN), rem: n % SHARE_DEN };
  });
  const want = senses.reduce((a, s) => a + (counts[s.id] || 0), 0) * 10000 / SHARE_DEN; // 整数（total×1万）
  let short = want - units.reduce((a, u) => a + u.floor, 0);
  const order = units.map((u, i) => i).filter((i) => units[i].rem > 0).sort((a, b) => units[b].rem - units[a].rem || a - b);
  for (const i of order) { if (short <= 0) break; units[i].floor++; short--; }
  for (const u of units) u.s.count = u.floor / 10000;
}

// sense-map の値（"G…:1" または "G…:1|2"）。単一は従来どおり
function senseMapValue(strong, senseIds) {
  return `${strong}:${senseIds.join("|")}`;
}

const COVERAGE_EXEMPT = {
  G4450: { n44020004005: "ACT 20:4 の Πύρρου は人名 Πύρρος で、辞書見出し πυρρός（赤い）の対象外" },
};

// 純粋な集約+検証（ファイル出力なし）。{ errors, warnings, index, senseMap } を返す。
function build(lemmasDir, bibleDataDir) {
  const errors = [];
  const warnings = [];
  const { verseIds, byStrong, gidxByVerse } = loadBibleData(bibleDataDir);

  const lemmaFiles = listJsonFiles(lemmasDir).filter((f) =>
    /^G\d+[a-z]?(\+\d+[a-z]?)*\.json$/.test(path.basename(f))
  );
  const seenVerse = new Map(); // verseId -> strong（重複検出）
  const index = [];
  const senseMap = {};
  const senseMapGi = {};
  const seenGidx = new Map(); // globalIdx -> verseId（重複検出）

  for (const f of lemmaFiles) {
    const d = JSON.parse(fs.readFileSync(f, "utf8"));
    const { strong, lemma } = d;
    // strongs が無いファイルは strong 単独として扱う
    const strongs = Array.isArray(d.strongs) && d.strongs.length > 0 ? d.strongs : [strong];
    const senseIds = new Set((d.senses || []).map((s) => s.id));
    const assignments = d.assignments || {};
    const multi = d.multi_assignments && typeof d.multi_assignments === "object" ? d.multi_assignments : {};
    const counts = {}; // senseId -> 分母 SHARE_DEN での按分件数（整数）
    // 単一と複数を1列に並べ、同じ検証を通す（entries: [verseId, [senseId…]]）
    const entries = [];
    for (const [verseId, senseId] of Object.entries(assignments)) entries.push([verseId, [senseId], false]);
    for (const [verseId, m] of Object.entries(multi)) {
      const ss = m && Array.isArray(m.senses) ? m.senses : null;
      if (!ss || ss.length < 2 || new Set(ss).size !== ss.length || ss.some((x) => !/^\d+$/.test(String(x)))) {
        errors.push(`${strong}: multi_assignments の senses が不正（2件以上・重複なし・整数 id）: ${verseId}`);
        continue;
      }
      if (SHARE_DEN % ss.length !== 0) {
        errors.push(`${strong}: multi_assignments の候補数 ${ss.length} は按分の分母 ${SHARE_DEN} を割り切らない: ${verseId}`);
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(assignments, verseId)) {
        errors.push(`${strong}: verseId が assignments と multi_assignments の両方にある: ${verseId}`);
        continue;
      }
      entries.push([verseId, [...ss].map(String).sort((a, b) => Number(a) - Number(b)), true]);
    }
    let total = 0;
    for (const [verseId, sids] of entries) {
      if (!verseIds.has(verseId)) {
        errors.push(`${strong}: assignments の verseId が bible_data に存在しない: ${verseId}`);
        continue;
      }
      const badSid = sids.find((x) => !senseIds.has(x));
      if (badSid !== undefined) {
        errors.push(`${strong}: assignments の senseId が senses に無い: ${verseId} -> ${badSid}`);
        continue;
      }
      if (seenVerse.has(verseId)) {
        errors.push(`${strong}: verseId が ${seenVerse.get(verseId)} と重複して割り当てられている: ${verseId}`);
        continue;
      }
      seenVerse.set(verseId, strong);
      total++;
      for (const x of sids) counts[x] = (counts[x] || 0) + SHARE_DEN / sids.length;
      const value = senseMapValue(strong, sids);
      senseMap[verseId] = value;
      const gi = gidxByVerse.get(verseId);
      if (gi === undefined) {
        errors.push(`${strong}: bible_data のトークンに globalIdx が無い: ${verseId}`);
      } else if (seenGidx.has(gi)) {
        errors.push(`${strong}: globalIdx ${gi} が ${seenGidx.get(gi)} と ${verseId} で重複している`);
      } else {
        seenGidx.set(gi, verseId);
        senseMapGi[gi] = value;
      }
    }

    let status = d.status;
    if (status === "final") {
      const all = new Set();
      const want = normLemma(lemma);
      for (const s of strongs) {
        for (const t of byStrong.get(s) || []) if (t.lemma === want) all.add(t.verseId);
      }
      const exempt = COVERAGE_EXEMPT[strong] || {};
      const missing = [...all].filter((v) => !(v in assignments) && !(v in multi) && !(v in exempt));
      if (missing.length > 0) {
        warnings.push(
          `${strong} (${lemma}): final だが被覆すべきトークンのうち未割り当てが ${missing.length} 件あるため index では draft に落とす`
        );
        status = "draft";
      }
    }

    index.push({
      strong,
      strongs,
      lemma,
      status,
      // collation（低頻度帯の印）は原データにあるものだけそのまま通す
      ...(typeof d.collation === "string" && d.collation !== "" ? { collation: d.collation } : {}),
      senses: (d.senses || []).map((s) => {
        const o = { id: s.id, label: s.label };
        // label_en は任意フィールド。原データにあるものだけそのまま通す（補完・推測はしない）
        if (typeof s.label_en === "string" && s.label_en !== "") o.label_en = s.label_en;
        if (typeof s.label_es === "string" && s.label_es !== "") o.label_es = s.label_es;
        if (typeof s.label_sv === "string" && s.label_sv !== "") o.label_sv = s.label_sv;
        o.count = 0; // 下の roundShares で埋める
        return o;
      }),
      total,
    });
    roundShares(index[index.length - 1].senses, counts);
    // 按分の合計検査：内部の整数件数の合計 ＝ total × 分母（厳密）、丸めた出力の合計 ≒ total
    const last = index[index.length - 1];
    const exact = Object.entries(counts).filter(([k]) => senseIds.has(k)).reduce((a, [, v]) => a + v, 0);
    const rounded = last.senses.reduce((a, s) => a + s.count, 0);
    if (exact !== total * SHARE_DEN || Math.abs(rounded - total) > 1e-6) {
      errors.push(`${strong}: 語義別 count の合計がトークン総数と一致しない: 合計 ${rounded} / total ${total}`);
    }
  }

  index.sort((a, b) => a.strong.localeCompare(b.strong));
  return { errors, warnings, index, senseMap, senseMapGi };
}

function run(opts) {
  const { errors, warnings, index, senseMap, senseMapGi } = build(opts.lemmasDir, opts.bibleDataDir);
  for (const w of warnings) console.warn("WARN:", w);
  if (errors.length > 0) {
    for (const e of errors) console.error("ERROR:", e);
    console.error(`検証エラー ${errors.length} 件のため、出力ファイルは書きませんでした。`);
    return 1;
  }
  fs.mkdirSync(opts.outDir, { recursive: true });
  fs.writeFileSync(path.join(opts.outDir, "index.json"), JSON.stringify(index, null, 2) + "\n");
  fs.writeFileSync(path.join(opts.outDir, "sense-map.json"), JSON.stringify(senseMap, null, 2) + "\n");
  fs.writeFileSync(path.join(opts.outDir, "sense-map-gi.json"), JSON.stringify(senseMapGi, null, 2) + "\n");
  console.log(
    `OK: ${index.length} lemmas, ${Object.keys(senseMap).length} assignments -> index.json, sense-map.json, sense-map-gi.json`
  );
  return 0;
}

function selftest() {
  const fx = path.join(REPO_ROOT, "tests/fixtures/igsd");
  const lemmasDir = path.join(fx, "lemmas");
  const bibleDataDir = path.join(fx, "bible_data/nt");
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "igsd-selftest-"));
  let failures = 0;
  const check = (name, cond) => {
    console.log(`${cond ? "PASS" : "FAIL"}: ${name}`);
    if (!cond) failures++;
  };
  const mutatedLemmas = (fn) => {
    const dir = path.join(tmp, "lemmas");
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(lemmasDir)) {
      const d = JSON.parse(fs.readFileSync(path.join(lemmasDir, f), "utf8"));
      fn(d, f);
      fs.writeFileSync(path.join(dir, f), JSON.stringify(d));
    }
    return dir;
  };

  // 正常系：生成と集計
  {
    const r = build(lemmasDir, bibleDataDir);
    check("正常系：エラーなし", r.errors.length === 0);
    check("正常系：警告なし（final の G9002 は全トークンを覆う）", r.warnings.length === 0);
    const g1 = r.index.find((x) => x.strong === "G9001");
    const g2 = r.index.find((x) => x.strong === "G9002");
    check("正常系：G9001 total=3, count 集計 2/1", g1 && g1.total === 3 && g1.senses[0].count === 2 && g1.senses[1].count === 1);
    check("正常系：G9002 は final のまま", g2 && g2.status === "final" && g2.total === 2);
    check("正常系：sense-map の対応", r.senseMap["n99001001001"] === "G9001:1" && r.senseMap["n99001001005"] === "G9002:1");
    // strongs を持つ見出し語（G9003 は G9003・G9004 の2つの Strong を束ねる）
    const g3 = r.index.find((x) => x.strong === "G9003");
    check("strongs：配列が index に出力される", g3 && JSON.stringify(g3.strongs) === JSON.stringify(["G9003", "G9004"]));
    check("strongs：strongs の無い見出し語は strong 単独の配列になる", JSON.stringify(g1.strongs) === JSON.stringify(["G9001"]));
    check("strongs：全 Strong のトークンを覆えば final のまま、total=3", g3 && g3.status === "final" && g3.total === 3);
    check("lemma 一致：2つ目の Strong の範囲にある別 lemma のトークン（未割当）は被覆の対象にならない", g3 && g3.status === "final" && r.warnings.length === 0);
    check("lemma 一致：アクセント・大文字を無視して一致判定する", normLemma("Λόγος") === normLemma("λογος") && normLemma("ἐν") === normLemma("ΕΝ") && normLemma("γάρ") !== normLemma("δέ"));
    check("strongs：2つ目の Strong のトークンも sense-map に入る（値は見出し語の strong）", r.senseMap["n99002001003"] === "G9003:2");
    // sense-map-gi：globalIdx 結合
    check("label_en：原データにある label_en は index の語義にそのまま通る（key 順は id,label,label_en,label_es,label_sv,count）", g1 && g1.senses[0].label_en === "First function" && JSON.stringify(Object.keys(g1.senses[0])) === JSON.stringify(["id", "label", "label_en", "label_es", "label_sv", "count"]));
    check("label_es：原データにある label_es は index の語義にそのまま通る", g1 && g1.senses[0].label_es === "Primera función");
    check("label_es：原データに無い語義には label_es を補わない（フォールバックは表示側）", g1 && !("label_es" in g1.senses[1]) && !("label_es" in g2.senses[0]));
    check("label_sv：原データにある label_sv は index の語義にそのまま通る", g1 && g1.senses[0].label_sv === "Första funktionen");
    check("label_sv：原データに無い語義には label_sv を補わない（フォールバックは表示側）", g1 && !("label_sv" in g1.senses[1]) && !("label_sv" in g2.senses[0]));
    check("label_en：原データに無い語義には label_en を補わない（フォールバックは表示側）", g1 && !("label_en" in g1.senses[1]) && !("label_en" in g2.senses[0]));
    check("gi：sense-map-gi の件数が sense-map と一致する", Object.keys(r.senseMapGi).length === Object.keys(r.senseMap).length);
    check("gi：既知フィクスチャの対応が入る（globalIdx 0 -> G9001:1、4 -> G9002:1、7 -> G9003:2）", r.senseMapGi["0"] === "G9001:1" && r.senseMapGi["4"] === "G9002:1" && r.senseMapGi["7"] === "G9003:2");
    check("gi：全エントリの値が sense-map と同じ集合", JSON.stringify(Object.values(r.senseMapGi).sort()) === JSON.stringify(Object.values(r.senseMap).sort()));
  }
  // 異常系：存在しない verseId
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9001") d.assignments["n99001009999"] = "1";
    });
    const r = build(dir, bibleDataDir);
    check("異常系：存在しない verseId をエラーにする", r.errors.some((e) => e.includes("n99001009999")));
  }
  // 異常系：存在しない senseId
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9001") d.assignments["n99001001001"] = "9";
    });
    const r = build(dir, bibleDataDir);
    check("異常系：存在しない senseId をエラーにする", r.errors.some((e) => e.includes("senseId")));
  }
  // 異常系：verseId の重複割り当て
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9002") d.assignments["n99001001001"] = "1";
    });
    const r = build(dir, bibleDataDir);
    check("異常系：複数 lemma への重複割り当てをエラーにする", r.errors.some((e) => e.includes("重複")));
  }
  // 警告系：final なのに未割り当てがある
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9002") delete d.assignments["n99001001005"];
    });
    const r = build(dir, bibleDataDir);
    const g2 = r.index.find((x) => x.strong === "G9002");
    check("警告系：未割り当てのある final は警告して draft に落とす", r.warnings.length === 1 && g2.status === "draft");
  }
  // 警告系：strongs の2つ目の Strong のトークンが未割り当て
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9003") delete d.assignments["n99002001003"];
    });
    const r = build(dir, bibleDataDir);
    const g3 = r.index.find((x) => x.strong === "G9003");
    check("警告系：strongs の別 Strong の（同じ lemma の）トークンが未割り当てなら final を draft に落とす", r.warnings.length === 1 && g3.status === "draft");
  }
  // 異常系：strongs を持つ見出し語でも senseId 検証は維持される
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9003") d.assignments["n99002001003"] = "9";
    });
    const r = build(dir, bibleDataDir);
    check("異常系：strongs を持つ見出し語でも存在しない senseId はエラー", r.errors.some((e) => e.includes("G9003") && e.includes("senseId")));
  }
  // 複数割り振り（NTSDB 0.5.0）：G9001 の 3 番目のトークンを候補 {2,1} に、G9002 の1件を {1}（不正）にする
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9001") {
        delete d.assignments["n99001001003"];
        d.multi_assignments = { n99001001003: { senses: ["2", "1"], by: "multi" } };
      }
    });
    const r = build(dir, bibleDataDir);
    const g1 = r.index.find((x) => x.strong === "G9001");
    check("multi：エラーなし", r.errors.length === 0);
    check("multi：sense-map は候補を数値昇順・| 区切りで1値に入れる", r.senseMap["n99001001003"] === "G9001:1|2");
    check("multi：sense-map-gi も同じ値", r.senseMapGi["2"] === "G9001:1|2");
    check("multi：単一トークンは従来どおり", r.senseMap["n99001001001"] === "G9001:1");
    check("multi：count は按分（2.5 / 0.5）、合計は total=3", g1.total === 3 && g1.senses[0].count === 2.5 && g1.senses[1].count === 0.5);
  }
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9002") {
        delete d.assignments["n99001001005"];
        d.multi_assignments = { n99001001005: { senses: ["1", "1"], by: "multi" } };
      }
    });
    const r = build(dir, bibleDataDir);
    check("multi 異常系：候補が2件未満（重複）ならエラー", r.errors.some((e) => e.includes("multi_assignments の senses が不正")));
  }
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9001") d.multi_assignments = { n99001001001: { senses: ["1", "2"], by: "multi" } };
    });
    const r = build(dir, bibleDataDir);
    check("multi 異常系：assignments と重なる verseId はエラー", r.errors.some((e) => e.includes("両方にある")));
  }
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9001") {
        delete d.assignments["n99001001003"];
        d.multi_assignments = { n99001001003: { senses: ["1", "9"], by: "multi" } };
      }
    });
    const r = build(dir, bibleDataDir);
    check("multi 異常系：候補の senseId が senses に無ければエラー", r.errors.some((e) => e.includes("senseId") && e.includes("n99001001003")));
  }
  {
    const dir = mutatedLemmas((d) => {
      if (d.strong === "G9002") {
        delete d.assignments["n99001001005"];
        d.multi_assignments = { n99001001005: { senses: ["1", "2"], by: "multi" } };
        d.senses.push({ id: "2", label: "仮", def: "", note: "" });
      }
    });
    const r = build(dir, bibleDataDir);
    const g2 = r.index.find((x) => x.strong === "G9002");
    check("multi 被覆：final の被覆判定は multi_assignments も数える（final のまま）", r.warnings.length === 0 && g2.status === "final" && g2.total === 2);
  }
  // 出力の書き込みと読み戻し（正常系のみ、tmp へ）
  {
    const outDir = path.join(tmp, "out");
    const code = run({ lemmasDir, bibleDataDir, outDir });
    const idx = JSON.parse(fs.readFileSync(path.join(outDir, "index.json"), "utf8"));
    const gi = JSON.parse(fs.readFileSync(path.join(outDir, "sense-map-gi.json"), "utf8"));
    check("出力：index.json / sense-map.json / sense-map-gi.json を書ける", code === 0 && idx.length === 3 && Array.isArray(idx[0].strongs) && Object.keys(gi).length > 0);
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failures === 0 ? "SELFTEST: ALL PASS" : `SELFTEST: ${failures} FAILURES`);
  return failures === 0 ? 0 : 1;
}

function main(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--selftest") return selftest();
    else if (a === "--lemmas-dir") opts.lemmasDir = argv[++i];
    else if (a === "--bible-data-dir") opts.bibleDataDir = argv[++i];
    else if (a === "--out-dir") opts.outDir = argv[++i];
    else {
      console.error("unknown argument:", a);
      return 2;
    }
  }
  return run(opts);
}

process.exit(main(process.argv));
