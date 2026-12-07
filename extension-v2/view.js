// moreskosh ギリシャ語並列パネル（拡張 v2）— 章データの整形と、比較表示の HTML（DOM・chrome API に触れない純粋な関数）
// 比較表示は 1節＝1ブロック。その中に「ギリシャ語」の行と、訳ごとの行（entries、#564 で保存データから渡す）を積む。
(function (root) {
  "use strict";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* bible_data/nt/<BOOK>/<CH>.json（トークンの配列）から、表示に要るフィールドだけを抜いて節ごとにまとめる。
     bible_data の数値フィールドは文字列なので、verse・tokenIndex は Number() に直してから比べる。
     形が想定と違えば例外を投げる（呼び出し側でエラー表示にする。空のパネルは出さない） */
  const FIELDS = ["text", "after", "lemma", "morph", "japanese", "verse", "tokenIndex"];
  // strong（#571：辞書を引く鍵）は必須にしない。無い語は辞書の展開を出さない
  // 形態の日本語展開（#579）に要る項目。decodeMorph（morph-decoder.js）が読む構造化フィールドをそのまま渡す（無ければ空）
  const MORPH_FIELDS = ["class", "type", "person", "number", "gender", "case", "tense", "voice", "mood"];
  function pickChapter(raw) {
    if (!Array.isArray(raw) || !raw.length) throw new Error("章データが空か、配列ではありません");
    const byVerse = new Map();
    for (const t of raw) {
      if (!t || typeof t !== "object") throw new Error("章データの形が想定と違います");
      for (const f of FIELDS) if (!(f in t)) throw new Error(`章データに ${f} がありません`);
      const v = Number(t.verse), i = Number(t.tokenIndex);
      if (!Number.isFinite(v) || !Number.isFinite(i)) throw new Error("節番号・語順が数値になりません");
      if (!byVerse.has(v)) byVerse.set(v, []);
      byVerse.get(v).push({ text: String(t.text), after: String(t.after || ""), lemma: String(t.lemma || ""), morph: String(t.morph || ""), japanese: String(t.japanese || ""), strong: String(t.strong || ""), verse: v, tokenIndex: i, ...Object.fromEntries(MORPH_FIELDS.map((f) => [f, String(t[f] == null ? "" : t[f])])) });
    }
    const verses = [...byVerse.keys()].sort((a, b) => a - b);
    const out = {};
    for (const v of verses) out[v] = byVerse.get(v).sort((a, b) => a.tokenIndex - b.tokenIndex);
    return { verses, byVerse: out };
  }

  /* ギリシャ語の行：語は1つずつタップできる。after（句読点）は語の直後に付け、語の間は空白 */
  /* gloss＝対応表示：語の下に日本語グロスを小さく添える（インターリニア式）。語のタップは今のまま */
  function greekHtml(tokens, gloss) {
    if (!gloss) return tokens.map((t) => `<span class="w" role="button" tabindex="0" data-v="${t.verse}" data-i="${t.tokenIndex}">${esc(t.text)}</span>${esc(t.after)}`).join(" ");
    return tokens.map((t) => `<span class="iw"><span class="iw-g"><span class="w" role="button" tabindex="0" data-v="${t.verse}" data-i="${t.tokenIndex}">${esc(t.text)}</span>${esc(t.after)}</span><span class="gl">${esc(t.japanese)}</span></span>`).join(" ");
  }

  /* 形態の日本語展開（#579）：値の取り出しは morph-decoder.js（正準実装の複製）の decodeMorph に任せ、ここでは名前を日本語に置き換えるだけ。
     表は /prep（public/app/compare/compare-data.js の POS_JA・MORPH_JA・morphLabelJa）と同じ。
     新約の全トークンで /prep の morphLabelJa(token, decodeMorph(token)) と一致することを tests/verify-v2.cjs で確かめている */
  const POS_JA = { noun: "名詞", adj: "形容詞", verb: "動詞", prep: "前置詞", conj: "接続詞", det: "限定詞", pron: "代名詞", adv: "副詞", ptcl: "添語", num: "数詞", intj: "間投詞" };
  const MORPH_JA = {
    person: { 1: "1人称", 2: "2人称", 3: "3人称" }, number: { singular: "単数", plural: "複数" },
    gender: { masculine: "男性", feminine: "女性", neuter: "中性" },
    case: { nominative: "主格", genitive: "属格", dative: "与格", accusative: "対格", vocative: "呼格" },
    tense: { present: "現在", imperfect: "未完了過去", future: "未来", aorist: "アオリスト", perfect: "完了", pluperfect: "過去完了" },
    voice: { active: "能動", middle: "中動", passive: "受動" },
    mood: { indicative: "直説法", subjunctive: "接続法", optative: "希求法", imperative: "命令法", infinitive: "不定詞", participle: "分詞" },
  };
  const MORPH_ORDER = ["mood", "tense", "voice", "person", "case", "gender", "number"];
  /* decode：decodeMorph（content script では morph-decoder.js が window に置く）。無ければ空（静寂） */
  function morphJa(token, decode) {
    if (!token || typeof decode !== "function") return "";
    const d = decode(token) || {};
    const parts = [POS_JA[token.class] || ""];
    for (const k of MORPH_ORDER) parts.push((d[k] && MORPH_JA[k][d[k]]) || "");
    return parts.filter(Boolean).join("・");
  }

  /* 辞書（#571）：igsd/lemmas/G{n}.json から、日本語の語義（id・label・def）だけを抜く。
     用例ごとの割り当て（assignments）は使わない（この箇所での語義を断定しない）。形が違う・語義が無いものは null（静寂） */
  function pickSenses(d, canon) {
    if (!d || typeof d !== "object" || d.lemmaId !== `grc:G${canon}` || !Array.isArray(d.senses)) return null;
    const senses = d.senses
      .filter((s) => s && typeof s === "object" && (s.label || s.def))
      .map((s) => ({ id: String(s.id || ""), label: String(s.label || ""), def: String(s.def || "") }));
    return senses.length ? { lemma: String(d.lemma || ""), strong: `G${canon}`, senses } : null;
  }
  /* 語義の一覧（辞書の一覧として並べるだけ。どれがこの箇所の語義かは示さない） */
  function sensesHtml(d) {
    if (!d || !d.senses || !d.senses.length) return "";
    const items = d.senses.map((s) => `<li>${s.label ? `<b>${esc(s.label)}</b>` : ""}${s.def ? `<span class="wm-def">${esc(s.def)}</span>` : ""}</li>`).join("");
    return `<div class="wm-h">語義の一覧<span class="wm-note">NTSDB の辞書の一覧です。この箇所での語義は選んでいません</span></div><ol class="wm-list">${items}</ol>`;
  }

  /* 語の詳細（1行）：グロス・レンマ・語形コード。空の値は出さない。
     more：辞書の展開（#571）。undefined＝ボタンも出さない（strong が無い・辞書に無いと分かった語）／false＝閉じている／"loading"／{…}＝語義の一覧 */
  function wordDetailHtml(t, more) {
    const parts = [];
    if (t.japanese) parts.push(`<span class="wd-k">グロス</span>${esc(t.japanese)}`);
    if (t.lemma) parts.push(`<span class="wd-k">レンマ</span><span class="gk">${esc(t.lemma)}</span>`);
    if (t.morphJa) parts.push(`<span class="wd-k">形態</span><span class="wd-mj">${esc(t.morphJa)}</span>`); // #579：日本語の展開（語形コードと併記）
    if (t.morph) parts.push(`<span class="wd-k">語形</span>${esc(t.morph)}`);
    const btn = more === undefined ? "" : `<button type="button" class="wd-more" data-act="wd-more" aria-expanded="${more ? "true" : "false"}">${more ? "閉じる" : "詳しく"}</button>`;
    const body = more === "loading" ? '<div class="wm" aria-busy="true">…</div>' : (more && typeof more === "object" ? `<div class="wm">${sensesHtml(more)}</div>` : "");
    return `<div class="wd" data-v="${t.verse}" data-i="${t.tokenIndex}"><div class="wd-line"><span class="wd-w gk">${esc(t.text)}</span>${parts.join("")}${btn}</div>${body}</div>`;
  }

  /* 比較表示：from 節から章末まで。entries = [{ label, verses: { 節: 本文 } }]（#563 では空。#564 で保存データを渡す） */
  function compareHtml(ch, from, entries, opts) {
    const gloss = !!(opts && opts.gloss);
    const list = Array.isArray(entries) ? entries : [];
    let h = "";
    for (const v of ch.verses) {
      if (v < from) continue;
      h += `<section class="blk" data-v="${v}"><button type="button" class="vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="rows">`;
      h += `<div class="row row-gk" data-v="${v}"><span class="gk">${greekHtml(ch.byVerse[v], gloss)}</span></div>`;
      for (const e of list) {
        const t = e && e.verses ? e.verses[String(v)] : null;
        h += `<div class="row row-tr" data-v="${v}" data-label="${esc(e.label)}"><span class="tag">${esc(e.label)}</span>${t ? esc(t) : '<span class="miss">（未入力）</span>'}</div>`;
      }
      h += "</div></section>";
    }
    return h;
  }

  const api = { esc, pickChapter, greekHtml, wordDetailHtml, compareHtml, pickSenses, sensesHtml, morphJa };
  root.GVA2View = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
