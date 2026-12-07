// moreskosh ギリシャ語並列パネル（拡張 v2）— 章データの整形と、比較表示の HTML（DOM・chrome API に触れない純粋な関数）
// 比較表示は 1節＝1ブロック。その中に「ギリシャ語」の行と、訳ごとの行（entries、#564 で保存データから渡す）を積む。
(function (root) {
  "use strict";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* bible_data/nt/<BOOK>/<CH>.json（トークンの配列）から、表示に要るフィールドだけを抜いて節ごとにまとめる。
     bible_data の数値フィールドは文字列なので、verse・tokenIndex は Number() に直してから比べる。
     形が想定と違えば例外を投げる（呼び出し側でエラー表示にする。空のパネルは出さない） */
  const FIELDS = ["text", "after", "lemma", "morph", "japanese", "verse", "tokenIndex"];
  function pickChapter(raw) {
    if (!Array.isArray(raw) || !raw.length) throw new Error("章データが空か、配列ではありません");
    const byVerse = new Map();
    for (const t of raw) {
      if (!t || typeof t !== "object") throw new Error("章データの形が想定と違います");
      for (const f of FIELDS) if (!(f in t)) throw new Error(`章データに ${f} がありません`);
      const v = Number(t.verse), i = Number(t.tokenIndex);
      if (!Number.isFinite(v) || !Number.isFinite(i)) throw new Error("節番号・語順が数値になりません");
      if (!byVerse.has(v)) byVerse.set(v, []);
      byVerse.get(v).push({ text: String(t.text), after: String(t.after || ""), lemma: String(t.lemma || ""), morph: String(t.morph || ""), japanese: String(t.japanese || ""), verse: v, tokenIndex: i });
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

  /* 語の詳細（1行だけ）：グロス・レンマ・語形コード。空の値は出さない */
  function wordDetailHtml(t) {
    const parts = [];
    if (t.japanese) parts.push(`<span class="wd-k">グロス</span>${esc(t.japanese)}`);
    if (t.lemma) parts.push(`<span class="wd-k">レンマ</span><span class="gk">${esc(t.lemma)}</span>`);
    if (t.morph) parts.push(`<span class="wd-k">語形</span>${esc(t.morph)}`);
    return `<div class="wd" data-v="${t.verse}" data-i="${t.tokenIndex}"><span class="wd-w gk">${esc(t.text)}</span>${parts.join("")}</div>`;
  }

  /* 比較表示：from 節から章末まで。entries = [{ label, verses: { 節: 本文 } }]（#563 では空。#564 で保存データを渡す） */
  function compareHtml(ch, from, entries, opts) {
    const gloss = !!(opts && opts.gloss);
    const list = Array.isArray(entries) ? entries : [];
    let h = "";
    for (const v of ch.verses) {
      if (v < from) continue;
      h += `<section class="blk" data-v="${v}"><button type="button" class="vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="rows">`;
      h += `<div class="row row-gk" data-v="${v}"><span class="tag">ギリシャ語</span><span class="gk">${greekHtml(ch.byVerse[v], gloss)}</span></div>`;
      for (const e of list) {
        const t = e && e.verses ? e.verses[String(v)] : null;
        h += `<div class="row row-tr" data-v="${v}" data-label="${esc(e.label)}"><span class="tag">${esc(e.label)}</span>${t ? esc(t) : '<span class="miss">（未入力）</span>'}</div>`;
      }
      h += "</div></section>";
    }
    return h;
  }

  const api = { esc, pickChapter, greekHtml, wordDetailHtml, compareHtml };
  root.GVA2View = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
