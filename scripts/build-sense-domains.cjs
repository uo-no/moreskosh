#!/usr/bin/env node
"use strict";
/*
 * build-sense-domains.cjs — 意味領域の分布（/prep/compare の面「意味領域の分布」、キュー #557）のデータ生成
 *
 * 入力（読むだけ・書き換えない。原データの保存場所）:
 *   - semantic-domains/sense-domains-final.json  語義→意味領域の割り当ての正本（裁定完了 2026-12-06）
 *       { meta: { source, license, changes, generated, stats },
 *         domains: [{ code, level, label_en }]（738件）,
 *         senses: { "<語義ID>": { dom_code, dom_en, sub_code, sub_en, ln, conf, cover } }（6,883件） }
 *   - semantic-domains/labels-ja.json            領域ラベルの日本語訳（キュー #556）
 *       { labels: { "<コード>": "<訳>" }, glossary: { … } }
 *
 * 出力:
 *   - public/assets/data/igsd/sense-domains.json
 *     {
 *       meta:    sense-domains-final.json の meta をそのまま（出典・CC BY-SA 4.0・変更内容）,
 *       build:   { script, inputs, senses, excluded: [<語義ID>…], subDropped: [<語義ID>…] },
 *       domains: { "<コード>": ["<英語ラベル>", "<日本語訳>"] }   738コード全件,
 *       senses:  { "<語義ID>": ["<領域コード>", "<Louw-Nida 番号>"] }
 *     }
 *   - senses の領域コードは、その語義のいちばん細かい領域（sub_code。sub_code が空・null・dom_code と同じなら dom_code）。
 *     上位領域はコードの先頭3桁で決まる（小領域のコードは上位領域のコード＋3桁）。
 *   - ln は表示用の参照番号としてだけ持つ（結合キーには使わない）。conf・cover は表示に使わないので落とす。
 *   - 割り当てのない語義（正本の senses に無い179語義）は含めない（画面側で「割り当てなし」として扱う）。
 *   - キーの並びは Strong 番号・語義番号の順。日時は書かない（再現性）。
 *
 * 正本の値の扱い（推測で埋めない。該当は build に列挙する）:
 *   - dom_code が空、または domains に無い語義 → 出す領域が無いので senses に含めない（excluded）。
 *   - sub_code が domains に無い、またはその dom_code の下の小領域でない語義 → 小領域を落とし、上位領域だけを出す（subDropped）。
 *
 * 実行:
 *   node scripts/build-sense-domains.cjs            生成して書き込む
 *   node scripts/build-sense-domains.cjs --check    今の出力と一致するか（書き込まない）
 *   node scripts/build-sense-domains.cjs --selftest 規則の自己検査
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEFAULTS = {
  final: path.join(ROOT, "semantic-domains/sense-domains-final.json"),
  labels: path.join(ROOT, "semantic-domains/labels-ja.json"),
  out: path.join(ROOT, "public/assets/data/igsd/sense-domains.json"),
};

/* 語義ID "G1417+3461:1" → 並び替えの鍵（Strong の数字部・Strong の残り・語義番号） */
function senseKey(id) {
  const m = String(id).match(/^G(\d+)([^:]*):(\d+)$/);
  return m ? [Number(m[1]), m[2], Number(m[3])] : [Infinity, String(id), 0];
}
function compareSenseIds(a, b) {
  const x = senseKey(a), y = senseKey(b);
  return (x[0] - y[0]) || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0) || (x[2] - y[2]);
}

function build(final, labelsDoc) {
  const labels = (labelsDoc && labelsDoc.labels) || {};
  const doms = Array.isArray(final.domains) ? final.domains : [];
  const byCode = new Map(doms.map((d) => [d.code, d]));
  const codes = [...byCode.keys()];
  const missingJa = codes.filter((c) => typeof labels[c] !== "string" || !labels[c]);
  const extraJa = Object.keys(labels).filter((c) => !byCode.has(c));
  if (missingJa.length || extraJa.length) {
    throw new Error(`labels-ja.json のコード集合が domains と一致しません（訳なし ${missingJa.length}：${missingJa.slice(0, 5).join(",")}／余分 ${extraJa.length}：${extraJa.slice(0, 5).join(",")}）`);
  }
  const domains = {};
  for (const c of codes.slice().sort()) domains[c] = [byCode.get(c).label_en, labels[c]];

  const senses = {};
  const excluded = [];
  const subDropped = [];
  for (const id of Object.keys(final.senses || {}).sort(compareSenseIds)) {
    const s = final.senses[id] || {};
    const dom = s.dom_code || "";
    const sub = s.sub_code || "";
    const dEnt = byCode.get(dom);
    if (!dom || !dEnt || Number(dEnt.level) !== 1) { excluded.push(id); continue; }
    let code = dom;
    if (sub && sub !== dom) {
      const sEnt = byCode.get(sub);
      if (sEnt && Number(sEnt.level) === 2 && sub.startsWith(dom)) code = sub;
      else subDropped.push(id);
    }
    senses[id] = [code, String(s.ln || "")];
  }
  return {
    meta: final.meta,
    build: {
      script: "scripts/build-sense-domains.cjs",
      inputs: ["semantic-domains/sense-domains-final.json", "semantic-domains/labels-ja.json"],
      senses: Object.keys(senses).length,
      excluded,
      subDropped,
    },
    domains,
    senses,
  };
}

const serialize = (o) => JSON.stringify(o) + "\n";

function run(opts) {
  const final = JSON.parse(fs.readFileSync(opts.final, "utf8"));
  const labels = JSON.parse(fs.readFileSync(opts.labels, "utf8"));
  const text = serialize(build(final, labels));
  const out = JSON.parse(text);
  const summary = `domains ${Object.keys(out.domains).length}・senses ${out.build.senses}（除外 ${out.build.excluded.length}・小領域を落とした ${out.build.subDropped.length}）`;
  if (opts.check) {
    const cur = fs.existsSync(opts.out) ? fs.readFileSync(opts.out, "utf8") : "";
    if (cur === text) { console.log(`PASS sense-domains.json は再生成と一致（${summary}）`); return 0; }
    console.log(`FAIL sense-domains.json が再生成と一致しません（${summary}）`);
    return 1;
  }
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, text);
  console.log(`wrote ${path.relative(ROOT, opts.out)}（${summary}、${text.length} bytes）`);
  return 0;
}

function selftest() {
  let fails = 0;
  const check = (name, ok) => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); };
  const final = {
    meta: { source: "S", license: "CC BY-SA 4.0" },
    domains: [
      { code: "001", level: 1, label_en: "A" }, { code: "001001", level: 2, label_en: "A1" },
      { code: "002", level: 1, label_en: "B" }, { code: "002001", level: 2, label_en: "B1" },
    ],
    senses: {
      "G10:2": { dom_code: "001", sub_code: "001001", ln: "1.2", conf: "clean", cover: 1 },
      "G9:1": { dom_code: "002", sub_code: "", ln: "2.1", conf: "clean", cover: 1 },
      "G10:1": { dom_code: "002", sub_code: null, ln: "2.3", conf: "likely", cover: 0.5 },
      "G9a:1": { dom_code: "002", sub_code: "001001", ln: "2.4", conf: "clean", cover: 1 },
      "G8:1": { dom_code: "", sub_code: "", ln: "94.1", conf: "clean", cover: 1 },
      "G7:1": { dom_code: "002", sub_code: "001", ln: "2.5", conf: "clean", cover: 1 },
      "G6:1": { dom_code: "001", sub_code: "001", ln: "1.6", conf: "clean", cover: 1 },
    },
  };
  const labels = { labels: { "001": "甲", "001001": "甲一", "002": "乙", "002001": "乙一" } };
  const o = build(final, labels);
  check("meta はそのまま引き継ぐ", JSON.stringify(o.meta) === JSON.stringify(final.meta));
  check("domains は全コード・英語＋日本語", JSON.stringify(o.domains["001001"]) === '["A1","甲一"]' && Object.keys(o.domains).length === 4);
  check("小領域があれば小領域、空・null・上位領域と同じなら上位領域", o.senses["G10:2"][0] === "001001" && o.senses["G9:1"][0] === "002" && o.senses["G10:1"][0] === "002" && o.senses["G6:1"][0] === "001");
  check("ln を持ち、conf・cover は落とす", JSON.stringify(o.senses["G10:2"]) === '["001001","1.2"]');
  check("上位領域が無い語義は含めない", !o.senses["G8:1"] && JSON.stringify(o.build.excluded) === '["G8:1"]');
  check("上位領域の下でない小領域は落とす", o.senses["G9a:1"][0] === "002" && o.senses["G7:1"][0] === "002" && JSON.stringify(o.build.subDropped) === '["G7:1","G9a:1"]');
  check("並びは Strong 番号・語義番号の順", Object.keys(o.senses).join(",") === "G6:1,G7:1,G9:1,G9a:1,G10:1,G10:2");
  let threw = false;
  try { build(final, { labels: { "001": "甲" } }); } catch (_) { threw = true; }
  check("訳のコード集合が domains と違えば止まる", threw);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sense-domains-selftest-"));
  try {
    const f = path.join(tmp, "final.json"), l = path.join(tmp, "labels.json"), outF = path.join(tmp, "out.json");
    fs.writeFileSync(f, JSON.stringify(final)); fs.writeFileSync(l, JSON.stringify(labels));
    const op = { final: f, labels: l, out: outF };
    check("書き込み", run(op) === 0 && fs.existsSync(outF));
    check("--check 一致", run(Object.assign({}, op, { check: true })) === 0);
    fs.writeFileSync(outF, "{}\n");
    check("--check 不一致を検出", run(Object.assign({}, op, { check: true })) === 1);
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
    else if (a === "--out") opts.out = argv[++i];
    else { console.error("unknown argument:", a); return 2; }
  }
  return run(opts);
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { build, compareSenseIds, senseKey };
