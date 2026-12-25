#!/usr/bin/env node
"use strict";
/*
 * build-syntax-patterns.cjs — 構文パターンの分布（/prep/compare の面「構文パターンの分布」、キュー #551）
 *
 * 入力（読むだけ・書き換えない）:
 *   - public/bible_data/nt/** /*.json          NT 全260章のトークン
 *   - public/assets/data/syntax-registry.json  候補層のルールとラベル
 *   - public/core/syntax-analyzer.js           候補層のエンジン（本番の StudyPanel と同じもの）
 *   - public/assets/js/morph-decoder.js        decodeMorph / entryPosCode（本番と同じ正準実装）
 *   - public/app/ui/app-shell.js               cleanText（本番と同じ関数をソースから取り出して使う）
 *
 * 出力:
 *   - public/assets/data/igsd/syntax-patterns.json
 *     {
 *       meta:  { …件数・規則の説明…, candLabels: { "<候補 id>": { ja, en, es, sv } } },
 *       words: { "<Strong>": {
 *         lemma, total,                     … total＝その Strong の NT 内の用例数（品詞を問わない全トークン数）
 *         ── 確定層（bible_data の値を数えるだけ） ──
 *         comp?:  { n, subj, top: [["<署名>", 件数], …] }   動詞（class=verb）で frame のある用例。上位10
 *         tense?, voice?, mood?: { "<値>": 件数 }            動詞
 *         case?:  { "<格>": 件数 }                           名詞・形容詞・分詞
 *         prep?:  { n, top: [["<前置詞の見出し語>|<格>", 件数], …] }  名詞・形容詞。上位10
 *         role?:  { n, d: { "<役割>": 件数 } }               role のある用例だけを母数にする
 *         ppSentN?, ppSent?: [["<前置詞の見出し語>", "<格>", 件数], …]   動詞。その動詞を含む文の数と、その文に出る前置詞句。上位8、件数3未満は落とす
 *         ── 候補層（SyntaxAnalyzer の候補を数える） ──
 *         cand?:  { n, top: [["<候補 id>", 件数], …] }       上位15、件数2未満は落とす
 *       } }
 *     }
 *   キーの並びは Strong 番号順。日時は書かない（再現性）。
 *
 * 確定層の規則（仕様 #551）:
 *   - 補語パターン：frame（"A0:<id> A1:<id> A2:<id>"）の項のうち A0（主語）を除いた項を、A1・A2（・AA2）の順に形で署名する。
 *     frame の id は項の主要語（head）を指す。項の形はその主要語と、その直前（冠詞を挟んでよい）の前置詞で決める：
 *       主要語が前置詞                → "pp:<前置詞の見出し語>+<その後ろで最初に格を持つ語の格>"
 *       主要語の直前（冠詞を飛ばす）が前置詞 → "pp:<前置詞の見出し語>+<主要語の格>"
 *       主要語が動詞：不定詞 → "inf"、分詞 → "ptc"、それ以外 → "cl"（節）
 *       それ以外：格があればその格（"nominative" 等）、なければ "other"
 *       id が n00000000000（明示されない項）なら "zero"。id が「;」で並ぶ（等位）ときは最初の id を使う。
 *     補語の項が1つもない frame は署名 "none"。署名は項の形を "|" でつないだもの。
 *     subj＝A0 が明示された（n00000000000 でない）用例の数。n＝frame のある用例の数（割合の母数）。
 *   - 形態の分布：動詞の tense・voice・mood の件数。
 *   - 格の分布：名詞・形容詞と、動詞のうち分詞の用例の case の件数（主格・属格・与格・対格・呼格）。
 *   - 前置詞支配：名詞・形容詞の用例のうち、直前（冠詞を挟んでよい）が前置詞のもの。前置詞の見出し語＋その語の格ごと。
 *     n＝名詞・形容詞の用例の数（割合の母数）。
 *   - 役割の分布：role のある用例だけを母数にし（n）、役割ごとの件数（d）。カバー率は n / total。
 *   - 文に出る前置詞句（#551 追記、本人決定）：対象の動詞（class=verb）を含む文の中の「前置詞＋支配される名詞の格」の組を数える。
 *     文の区切りは語別の共起分布（build-igsd-cooccurrence.cjs）と同じ：after が . ·（U+00B7）;（U+037E・U+003B）で文が終わり、
 *     書の切れ目でも区切る。同じ文に同じ組が何度出ても1回。前置詞の支配先の格は、直後が冠詞ならその冠詞の格、
 *     冠詞が無ければ直後の語の格で決める（仕様の「冠詞は飛ばす」と、ふつうの句では同じ結果になる。違いが出るのは
 *     冠詞付き不定詞 εἰς τὸ εἶναι・ἐν τῷ τὴν χεῖρα ἐκτείνειν だけで、そこでは冠詞が支配された格を表す）。格が無ければ数えない。ppSentN＝その動詞を含む文の数（同じ文に2回出ても1文）。
 *     これはその語の補語とは限らない（同じ文に出ているだけ）。画面にもその注記を添える。
 *   語義の選択・補完・推論はしない。数えるだけ。
 *
 * 候補層の規則（仕様 #551）:
 *   - 本番の StudyPanel（app/ui/study-panel.js の _buildSyntaxLabelHTML）と同じ呼び方・同じ表示基準：
 *     節ごとに bible_data の節トークンをそのまま渡し analyze({ target, tokens, targetIdx })。
 *     候補は confidence >= 0.60 かつ status !== 'stub' かつ display_exempt でなく label_ja を持つもの。
 *     1つの用例の中では label_ja が同じ候補を1つにまとめる（StudyPanel の重複排除と同じ）。1用例が複数の候補に数えられてよい。
 *   - StudyPanel の統語ラベルは SyntaxAnalyzer だけを使う（phrase / clause analyzer はこの表示に関わらない）ので、ここでも同じ。
 *   - n＝その Strong で解析した用例の数（＝total）。
 *
 * 使い方:
 *   node scripts/build-syntax-patterns.cjs [--bible-data-dir D] [--out F]
 *   node scripts/build-syntax-patterns.cjs --check      生成し直した結果が出力ファイルと一致するか（書き込まない）
 *   node scripts/build-syntax-patterns.cjs --selftest
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

const REPO_ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(REPO_ROOT, "public");
require(path.join(REPO_ROOT, 'public/app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const DEFAULTS = {
  bibleDataDir: path.join(PUBLIC, "bible_data/nt"),
  registry: path.join(PUBLIC, "assets/data/syntax-registry.json"),
  out: path.join(PUBLIC, "assets/data/igsd/syntax-patterns.json"),
};
const ZERO_ID = "n00000000000";
const NOMINAL = new Set(["noun", "adj"]);
const CASES = ["nominative", "genitive", "dative", "accusative", "vocative"];
const SLOT_ORDER = ["A1", "A2", "AA2"];
const TOP_COMP = 10;
const TOP_PREP = 10;
const TOP_CAND = 15;
const TOP_PPSENT = 8;
const MIN_PPSENT = 3;
const SENTENCE_END = new Set([".", "\u00B7", "\u0387", ";", "\u037E"]);
const MIN_CAND = 2;
const CONF_MEDIUM = 0.60;   /* study-panel.js の CONF_MEDIUM と同じ */

/* ---- 本番と同じ部品を Node で読む（public/ は package.json の type:module の下なので CJS として包んで実行） ---- */
function requireCjs(file) {
  const code = fs.readFileSync(file, "utf8");
  const mod = { exports: {} };
  vm.runInThisContext(`(function(module,exports,require){\n${code}\n})`, { filename: file })(mod, mod.exports, require);
  return mod.exports;
}
let _engine = null;
function loadEngine(registryFile) {
  if (_engine) return _engine;
  const md = requireCjs(path.join(PUBLIC, "assets/js/morph-decoder.js"));
  global.decodeMorph = md.decodeMorph;
  global.entryPosCode = md.entryPosCode;
  const shell = fs.readFileSync(path.join(PUBLIC, "app/ui/app-shell.js"), "utf8");
  const m = shell.match(/function cleanText\(e\) \{[\s\S]*?\n\}/);
  if (!m) throw new Error("app-shell.js の cleanText が見つからない");
  global.cleanText = vm.runInThisContext("(" + m[0] + ")");
  const { SyntaxAnalyzer } = requireCjs(path.join(PUBLIC, "core/syntax-analyzer.js"));
  const registry = JSON.parse(fs.readFileSync(registryFile, "utf8"));
  _engine = { sa: new SyntaxAnalyzer(registry), registry };
  return _engine;
}

/* エンジンのデバッグ出力（console.log）を黙らせて analyze する。例外は候補なし（静寂） */
function analyzeQuiet(sa, input) {
  const log = console.log, warn = console.warn, info = console.info, debug = console.debug;
  console.log = console.warn = console.info = console.debug = () => {};
  try { return sa.analyze(input); } catch (_) { return null; } finally {
    console.log = log; console.warn = warn; console.info = info; console.debug = debug;
  }
}

/* StudyPanel と同じ表示基準で、1用例の候補 id（label_ja で重複排除、confidence 降順の先勝ち） */
function displayCandidates(output) {
  if (!output || !Array.isArray(output.candidates)) return [];
  const list = output.candidates
    .filter((c) => c.confidence >= CONF_MEDIUM && c.status !== "stub" && !c.display_exempt && c.label_ja)
    .sort((a, b) => b.confidence - a.confidence);
  const seen = new Set();
  const ids = [];
  for (const c of list) { if (seen.has(c.label_ja)) continue; seen.add(c.label_ja); ids.push(c.id); }
  return ids;
}

/* ---- 入力 ---- */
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
function loadChapters(bibleDataDir) {
  const chapters = [];
  for (const f of listJsonFiles(bibleDataDir)) {
    const arr = NtCorrections.apply(JSON.parse(fs.readFileSync(f, "utf8")));
    if (Array.isArray(arr) && arr.length) chapters.push(arr);
  }
  return chapters;
}

function strongOrder(a, b) {
  const na = Number(String(a).replace(/^G/, "").replace(/[^0-9].*$/, ""));
  const nb = Number(String(b).replace(/^G/, "").replace(/[^0-9].*$/, ""));
  if (na !== nb) return (Number.isNaN(na) ? Infinity : na) - (Number.isNaN(nb) ? Infinity : nb);
  return a < b ? -1 : a > b ? 1 : 0;
}
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const topList = (o, k, min = 1) => Object.entries(o)
  .filter(([, n]) => n >= min)
  .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
  .slice(0, k);

/* ---- 確定層：項の形 ---- */
/* 位置 i の語の直前（冠詞 det を飛ばす）が前置詞ならその前置詞のトークン */
function governingPrep(chapter, i) {
  for (let j = i - 1; j >= 0; j--) {
    const t = chapter[j];
    if (!t || t.book !== chapter[i].book) return null;
    if (t.class === "det") continue;
    return t.class === "prep" ? t : null;
  }
  return null;
}
/* 文に出る前置詞句：位置 i の前置詞が支配する格。
   直後が冠詞ならその冠詞の格（ふつうの句では名詞と一致し、冠詞付き不定詞 εἰς τὸ εἶναι・ἐν τῷ τὴν χεῖρα ἐκτείνειν では
   冠詞だけが支配された格を表す）。冠詞が無ければ直後の語の格。格が無ければ null（数えない） */
function sentPrepCase(chapter, i) {
  const t = chapter[i];
  const g = chapter[i + 1];
  if (!g || g.book !== t.book) return null;
  return CASES.includes(g.case) ? g.case : null;
}
function argForm(id, pos) {
  const first = String(id || "").split(";")[0];
  if (!first || first === ZERO_ID) return "zero";
  const at = pos.get(first);
  if (!at) return "zero";
  const { chapter, i } = at;
  const h = chapter[i];
  if (h.class === "prep") {
    let cs = "";
    for (let j = i + 1; j < chapter.length; j++) if (chapter[j].case) { cs = chapter[j].case; break; }
    return `pp:${h.lemma}+${cs || "?"}`;
  }
  const pr = governingPrep(chapter, i);
  if (pr) return `pp:${pr.lemma}+${h.case || "?"}`;
  if (h.class === "verb") return h.mood === "infinitive" ? "inf" : h.mood === "participle" ? "ptc" : "cl";
  return h.case || "other";
}
function parseFrame(frame) {
  const out = [];
  for (const part of String(frame || "").trim().split(/\s+/)) {
    const k = part.indexOf(":");
    if (k <= 0) continue;
    out.push({ slot: part.slice(0, k), id: part.slice(k + 1) });
  }
  return out;
}
function frameSignature(frame, pos) {
  const args = parseFrame(frame);
  const subj = args.some((a) => a.slot === "A0" && String(a.id).split(";")[0] !== ZERO_ID && String(a.id) !== "");
  const comps = args
    .map((a, k) => Object.assign({ k }, a))
    .filter((a) => a.slot !== "A0")
    .sort((x, y) => {
      const sx = SLOT_ORDER.indexOf(x.slot), sy = SLOT_ORDER.indexOf(y.slot);
      return ((sx < 0 ? 99 : sx) - (sy < 0 ? 99 : sy)) || x.k - y.k;
    });
  const sig = comps.length ? comps.map((a) => argForm(a.id, pos)).join("|") : "none";
  return { sig, subj };
}

/* ---- 集計 ---- */
function build(chapters, { engine = null } = {}) {
  const pos = new Map();              /* verseId → { chapter, i } */
  for (const ch of chapters) ch.forEach((t, i) => { if (t && t.verseId) pos.set(t.verseId, { chapter: ch, i }); });
  const W = new Map();
  const get = (s) => {
    let w = W.get(s);
    if (!w) W.set(s, (w = { lemmas: new Map(), total: 0, compN: 0, subj: 0, comp: {}, tense: {}, voice: {}, mood: {}, case: {}, nomN: 0, prepN: 0, prep: {}, roleN: 0, role: {}, cand: {}, ppSentN: 0, ppSent: {} }));
    return w;
  };
  let candTokens = 0;
  /* 文に出る前置詞句：文ごとに「含まれる動詞の Strong」と「前置詞＋格の組」を集め、文の終わりで足し込む */
  const sent = { verbs: new Set(), pps: new Set(), book: null };
  const flushSent = () => {
    for (const s of sent.verbs) {
      const w = get(s);
      w.ppSentN++;
      for (const k of sent.pps) inc(w.ppSent, k);
    }
    sent.verbs = new Set(); sent.pps = new Set();
  };
  /* 文は章をまたぐので、本文の順（globalIdx）に章を並べ直して流す（ファイル名順だと 1, 10, 11, … の順になる） */
  const inOrder = chapters.slice().sort((x, y) => Number(x[0].globalIdx) - Number(y[0].globalIdx));
  for (const ch of inOrder) {
    ch.forEach((t, i) => {
      if (!t) return;
      if (sent.book !== null && t.book !== sent.book) flushSent();
      sent.book = t.book;
      if (t.class === "verb" && t.strong) sent.verbs.add(t.strong);
      if (t.class === "prep") {
        const cs = sentPrepCase(ch, i);
        if (cs) sent.pps.add(`${t.lemma}|${cs}`);
      }
      if (SENTENCE_END.has(t.after)) flushSent();
    });
  }
  flushSent();
  for (const ch of chapters) {
    const byVerse = new Map();
    for (const t of ch) { const v = Number(t.verse); if (!byVerse.has(v)) byVerse.set(v, []); byVerse.get(v).push(t); }
    ch.forEach((t, i) => {
      if (!t || !t.strong) return;
      const w = get(t.strong);
      w.total++;
      w.lemmas.set(t.lemma || "", (w.lemmas.get(t.lemma || "") || 0) + 1);
      if (t.class === "verb") {
        if (t.frame) {
          const { sig, subj } = frameSignature(t.frame, pos);
          w.compN++;
          if (subj) w.subj++;
          inc(w.comp, sig);
        }
        if (t.tense) inc(w.tense, t.tense);
        if (t.voice) inc(w.voice, t.voice);
        if (t.mood) inc(w.mood, t.mood);
        if (t.mood === "participle" && CASES.includes(t.case)) inc(w.case, t.case);
      }
      if (NOMINAL.has(t.class)) {
        if (CASES.includes(t.case)) inc(w.case, t.case);
        w.nomN++;
        const pr = governingPrep(ch, i);
        if (pr) { w.prepN++; inc(w.prep, `${pr.lemma}|${t.case || "?"}`); }
      }
      if (t.role) { w.roleN++; inc(w.role, t.role); }
    });
    if (engine) {
      for (const words of byVerse.values()) {
        words.forEach((t, i) => {
          if (!t.strong) return;
          candTokens++;
          const ids = displayCandidates(analyzeQuiet(engine.sa, { target: t, tokens: words, targetIdx: i }));
          const w = get(t.strong);
          for (const id of ids) inc(w.cand, id);
        });
      }
    }
  }

  const words = {};
  const usedCand = new Set();
  for (const s of [...W.keys()].sort(strongOrder)) {
    const w = W.get(s);
    let lemma = "", best = -1;
    for (const [l, n] of w.lemmas) if (n > best) { lemma = l; best = n; }
    const o = { lemma, total: w.total };
    if (w.compN) o.comp = { n: w.compN, subj: w.subj, top: topList(w.comp, TOP_COMP) };
    for (const k of ["tense", "voice", "mood", "case"]) if (Object.keys(w[k]).length) o[k] = sortObj(w[k]);
    if (w.nomN) o.prep = { n: w.nomN, top: topList(w.prep, TOP_PREP) };
    if (w.roleN) o.role = { n: w.roleN, d: sortObj(w.role) };
    if (w.ppSentN) {
      o.ppSentN = w.ppSentN;
      o.ppSent = topList(w.ppSent, TOP_PPSENT, MIN_PPSENT).map(([k, n]) => { const [p, c] = k.split("|"); return [p, c, n]; });
    }
    if (engine) {
      const top = topList(w.cand, TOP_CAND, MIN_CAND);
      if (top.length) { o.cand = { n: w.total, top }; for (const [id] of top) usedCand.add(id); }
    }
    words[s] = o;
  }
  const candLabels = {};
  if (engine) {
    const byId = registryTypes(engine.registry);
    for (const id of [...usedCand].sort()) {
      const t = byId.get(id) || {};
      candLabels[id] = { ja: t.label_ja || id, en: t.label_en || "", es: t.label_es || "", sv: t.label_sv || "" };
    }
  }
  const meta = {
    source: "bible_data/nt（確定層）＋ core/syntax-analyzer.js と syntax-registry.json（候補層）",
    rules: "scripts/build-syntax-patterns.cjs の冒頭のコメント（キュー #551）",
    registryVersion: engine && engine.registry.meta ? (engine.registry.meta.version || "") : "",
    strongs: Object.keys(words).length,
    tokens: [...W.values()].reduce((a, w) => a + w.total, 0),
    candTokens,
    candRule: "confidence >= 0.60・status !== 'stub'・display_exempt でない・label_ja あり。1用例の中で label_ja が同じ候補は1つ（StudyPanel と同じ）",
    candLabels,
  };
  return { meta, words };
}
function sortObj(o) {
  return Object.fromEntries(Object.entries(o).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)));
}
function registryTypes(registry) {
  const m = new Map();
  for (const c of Object.values((registry && registry.categories) || {})) {
    for (const g of c.subcategories || []) for (const t of g.types || []) if (t && t.id) m.set(t.id, t);
  }
  return m;
}

function serialize(out) { return JSON.stringify(out) + "\n"; }

function run(opts) {
  const engine = loadEngine(opts.registry);
  const out = build(loadChapters(opts.bibleDataDir), { engine });
  const text = serialize(out);
  if (opts.check) {
    const cur = fs.existsSync(opts.out) ? fs.readFileSync(opts.out, "utf8") : null;
    const ok = cur === text;
    console.log(`${ok ? "PASS" : "FAIL"}: ${path.relative(REPO_ROOT, opts.out)} は生成し直した結果と${ok ? "一致" : "不一致"}（収録 ${out.meta.strongs}）`);
    return ok ? 0 : 1;
  }
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, text);
  console.log(`OK: 用例 ${out.meta.tokens}・候補を判定した用例 ${out.meta.candTokens}・収録 ${out.meta.strongs} -> ${path.relative(REPO_ROOT, opts.out)}（${Buffer.byteLength(text)} bytes）`);
  return 0;
}

// ---- selftest ------------------------------------------------------------
function selftest() {
  let fails = 0;
  const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}: ${name}`); if (!cond) fails++; };
  let k = 0;
  const T = (o) => Object.assign({ book: "AAA", chapter: "1", verse: "1", verseId: "n99001001" + String(++k).padStart(3, "0"), strong: "", lemma: "", class: "", case: "", mood: "", tense: "", voice: "", role: "", frame: "" }, o);
  /* 1節：Δ δίδωμι αὐτῷ τὸν ἄρτον εἰς τὴν χεῖρα */
  const ch = [];
  const subj = T({ strong: "G9001", lemma: "Δ", class: "noun", case: "nominative", role: "s" });
  const verb = T({ strong: "G1325", lemma: "δίδωμι", class: "verb", mood: "indicative", tense: "aorist", voice: "active", role: "v" });
  const io = T({ strong: "G846", lemma: "αὐτός", class: "pron", case: "dative", role: "io" });
  const art = T({ strong: "G3588", lemma: "ὁ", class: "det", case: "accusative" });
  const obj = T({ strong: "G740", lemma: "ἄρτος", class: "noun", case: "accusative", role: "o" });
  const prep = T({ strong: "G1519", lemma: "εἰς", class: "prep" });
  const art2 = T({ strong: "G3588", lemma: "ὁ", class: "det", case: "accusative" });
  const hand = T({ strong: "G5495", lemma: "χείρ", class: "noun", case: "accusative" });
  ch.push(subj, verb, io, art, obj, prep, art2, hand);
  verb.frame = `A0:${subj.verseId} A1:${obj.verseId} A2:${io.verseId}`;
  /* 2用例目：主語が明示されず、補語は前置詞句と不定詞 */
  const verb2 = T({ verse: "2", strong: "G1325", lemma: "δίδωμι", class: "verb", mood: "participle", tense: "present", voice: "active", case: "nominative" });
  const inf = T({ verse: "2", strong: "G2068", lemma: "ἐσθίω", class: "verb", mood: "infinitive" });
  ch.push(verb2, inf);
  verb2.frame = `A0:${ZERO_ID} A2:${hand.verseId} A1:${inf.verseId}`;
  /* 3用例目：補語なし、等位の id */
  const verb3 = T({ verse: "3", strong: "G1325", lemma: "δίδωμι", class: "verb", mood: "indicative", tense: "aorist", voice: "active" });
  verb3.frame = `A0:${subj.verseId};${io.verseId}`;
  ch.push(verb3);
  const { words } = build([ch]);
  const d = words.G1325;
  check("total は全用例（δίδωμι = 3）", d && d.total === 3);
  check("補語パターン：A1・A2 の順に署名（対格|与格）", d && d.comp.top.some(([s, n]) => s === "accusative|dative" && n === 1));
  check("前置詞句（冠詞を挟む）と不定詞（inf|pp:εἰς+accusative）", d && d.comp.top.some(([s]) => s === "inf|pp:εἰς+accusative"));
  check("補語のない frame は none", d && d.comp.top.some(([s]) => s === "none"));
  check("主語明示（A0 が ∅ でない）2／3", d && d.comp.n === 3 && d.comp.subj === 2);
  check("形態の分布（tense）", d && d.tense.aorist === 2 && d.tense.present === 1);
  check("分詞の格", d && d.case && d.case.nominative === 1);
  check("役割は role のある用例だけを母数（n=1）", d && d.role && d.role.n === 1 && d.role.d.v === 1);
  check("前置詞支配：冠詞を挟んでも数える（χείρ：εἰς|accusative）", words.G5495 && words.G5495.prep.n === 1 && words.G5495.prep.top[0][0] === "εἰς|accusative");
  check("前置詞支配：前置詞が無ければ数えない（ἄρτος）", words.G740 && words.G740.prep.n === 1 && words.G740.prep.top.length === 0);
  check("名詞の格", words.G740 && words.G740.case.accusative === 1);
  check("機能語に確定層の名詞欄を付けない（ὁ）", words.G3588 && !words.G3588.prep && !words.G3588.comp);
  check("候補層はエンジン無しなら作らない", !d.cand);
  /* 文に出る前置詞句：s1・s2 は δίδωμι を含む文、s3 は含まない文 */
  {
    const S = (o) => T(Object.assign({ book: "BBB" }, o));
    const s1 = [S({ strong: "G1325", lemma: "δίδωμι", class: "verb" }),
      S({ strong: "G1519", lemma: "εἰς", class: "prep" }), S({ strong: "G3588", lemma: "ὁ", class: "det", case: "accusative" }), S({ strong: "G1", lemma: "α", class: "noun", case: "accusative" }),
      S({ strong: "G1519", lemma: "εἰς", class: "prep" }), S({ strong: "G2", lemma: "β", class: "noun", case: "accusative", after: "." })];
    const s2 = [S({ strong: "G1325", lemma: "δίδωμι", class: "verb" }),
      S({ strong: "G1722", lemma: "ἐν", class: "prep" }), S({ strong: "G3588", lemma: "ὁ", class: "det", case: "dative" }), S({ strong: "G3588", lemma: "ὁ", class: "det", case: "accusative" }), S({ strong: "G3", lemma: "γ", class: "noun", case: "accusative" }), S({ strong: "G4", lemma: "δ", class: "verb", mood: "infinitive", after: "·" })];
    const s3 = [S({ strong: "G1519", lemma: "εἰς", class: "prep" }), S({ strong: "G5", lemma: "ε", class: "noun", case: "accusative", after: "." })];
    const r = build([s1.concat(s2, s3)]).words.G1325;
    check("文に出る前置詞句：動詞を含む文の数（2）", r && r.ppSentN === 2);
    check("3件未満は落とす（1回ずつなので空）", r && JSON.stringify(r.ppSent) === "[]");
    check("同じ文に同じ組が2回出ても1回、動詞を含まない文の組は数えない（3回繰り返すと εἰς＋対格 3・ἐν＋与格 3、文 6）", (() => {
      const big = [];
      for (let x = 0; x < 3; x++) big.push(...s1.map((t) => Object.assign({}, t)), ...s2.map((t) => Object.assign({}, t)));
      const rr = build([big]).words.G1325;
      return JSON.stringify(rr.ppSent) === '[["εἰς","accusative",3],["ἐν","dative",3]]' && rr.ppSentN === 6;
    })());
    check("冠詞付き不定詞（ἐν τῷ τὴν … ）は冠詞の格（与格）で数える", sentPrepCase(s2, 1) === "dative" && sentPrepCase(s1, 1) === "accusative" && sentPrepCase(s1, 4) === "accusative");
  }
  const out = { candidates: [
    { id: "a", label_ja: "甲", confidence: 0.9, status: "active" },
    { id: "a2", label_ja: "甲", confidence: 0.8, status: "active" },
    { id: "b", label_ja: "乙", confidence: 0.59, status: "active" },
    { id: "c", label_ja: "丙", confidence: 0.7, status: "stub" },
    { id: "d", label_ja: "丁", confidence: 0.7, status: "active", display_exempt: true },
    { id: "e", label_ja: "", confidence: 0.7, status: "active" },
    { id: "f", label_ja: "戊", confidence: 0.6, status: "active" },
  ] };
  check("候補の表示基準（0.60 以上・stub でない・除外でない・label_ja あり・同名は1つ）", JSON.stringify(displayCandidates(out)) === '["a","f"]');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "syntax-patterns-selftest-"));
  try {
    const bd = path.join(tmp, "nt");
    fs.mkdirSync(path.join(bd, "AAA"), { recursive: true });
    fs.writeFileSync(path.join(bd, "AAA/1.json"), JSON.stringify(ch));
    const outF = path.join(tmp, "sp.json");
    const o = { bibleDataDir: bd, registry: DEFAULTS.registry, out: outF };
    check("書き込み", run(o) === 0 && fs.existsSync(outF));
    check("--check 一致", run(Object.assign({}, o, { check: true })) === 0);
    fs.writeFileSync(outF, "{}\n");
    check("--check 不一致を検出", run(Object.assign({}, o, { check: true })) === 1);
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
module.exports = { build, sentPrepCase, frameSignature, argForm, displayCandidates, governingPrep, CONF_MEDIUM, TOP_COMP, TOP_PREP, TOP_CAND, MIN_CAND };
