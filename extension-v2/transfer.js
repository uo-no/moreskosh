// moreskosh ギリシャ語並列パネル（拡張 v2）— 訳文の書き出し・読み込みと、/prep への受け渡しの形（#565）
// DOM・chrome API に触れない（node でも読める）。保存・ダウンロード・ページとのやりとりは content.js／bridge.js が行う。
//
// 書き出しの形（JSON ファイル）：
//   { "format": "moreskosh-texts", "version": 1, "exported": "<ISO 日時>", "scope": "chapter"|"all",
//     "texts": { "LUK.2": { "entries": [{ "label": 訳名, "verses": { "節": 本文 } }], "set": [訳名…] } } }
//   texts の中は gva2_texts（#564）と /prep の compare_texts_v2 と同じ形。
// 読み込みは形を厳しく確かめ、一つでも合わなければ何も取り込まない（部分的に取り込まない）。
(function (root) {
  "use strict";
  const R = root.GVA2Ref;
  const FORMAT = "moreskosh-texts";
  const VERSION = 1;
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const LABEL_MAX = 60;

  // 章のキー "LUK.2"：新約の書と、その書にある章だけ
  function validKey(k) {
    const m = /^([1-3]?[A-Z]{2,3})\.([1-9]\d{0,2})$/.exec(String(k));
    return !!m && !!R.CHAPTERS[m[1]] && Number(m[2]) <= R.CHAPTERS[m[1]];
  }

  /* 書き出し：key を渡せばその章だけ、null なら全部。本文の無い章は入れない（gva2_texts を正規化して書く） */
  function exportData(all, key, now) {
    const texts = {};
    const keys = key ? [key] : Object.keys(isObj(all) ? all : {}).sort();
    for (const k of keys) {
      if (!validKey(k)) continue;
      const ch = root.GVA2Import.chapterOf(all, k);
      const entries = ch.entries.filter((e) => Object.keys(e.verses).length);
      if (entries.length || ch.set.length) texts[k] = { entries, set: ch.set };
    }
    return { format: FORMAT, version: VERSION, exported: (now || new Date()).toISOString(), scope: key ? "chapter" : "all", texts };
  }
  const exportFileName = (key, now) => {
    const d = (now || new Date()).toISOString().slice(0, 10);
    return key ? `moreskosh-texts-${key}-${d}.json` : `moreskosh-texts-all-${d}.json`;
  };

  /* 読み込みの検査。戻り値 { ok: true, texts, chapters, labels } か { ok: false, error }。
     形が違えば理由を返し、何も取り込まない */
  function parseImport(text) {
    const bad = (why) => ({ ok: false, error: `形式が違うため取り込みませんでした（${why}）。` });
    let d;
    try { d = JSON.parse(String(text == null ? "" : text)); } catch (e) { return bad("JSON として読めません"); }
    if (!isObj(d)) return bad("中身がオブジェクトではありません");
    if (d.format !== FORMAT) return bad(`format が "${FORMAT}" ではありません`);
    if (d.version !== VERSION) return bad(`version が ${VERSION} ではありません`);
    if (!isObj(d.texts)) return bad("texts がありません");
    const texts = {};
    let labels = 0;
    for (const [k, c] of Object.entries(d.texts)) {
      if (!validKey(k)) return bad(`箇所のキー「${k}」が新約の書・章ではありません`);
      if (!isObj(c) || !Array.isArray(c.entries) || !Array.isArray(c.set)) return bad(`${k} の entries／set の形が違います`);
      const seen = new Set();
      const entries = [];
      for (const e of c.entries) {
        if (!isObj(e) || typeof e.label !== "string" || !e.label.trim() || e.label.length > LABEL_MAX || !isObj(e.verses)) return bad(`${k} の訳の形が違います`);
        if (seen.has(e.label)) return bad(`${k} に同じ訳名「${e.label}」が二つあります`);
        seen.add(e.label);
        const verses = {};
        for (const [v, t] of Object.entries(e.verses)) {
          if (!/^[1-9]\d{0,2}$/.test(v) || typeof t !== "string") return bad(`${k}「${e.label}」の節の形が違います`);
          if (t !== "") verses[v] = t;
        }
        entries.push({ label: e.label, verses });
        labels++;
      }
      const set = [];
      for (const l of c.set) {
        if (typeof l !== "string" || !l.trim() || l.length > LABEL_MAX) return bad(`${k} の比較セットの形が違います`);
        if (!set.includes(l)) set.push(l);
      }
      texts[k] = { entries, set };
    }
    if (!Object.keys(texts).length) return bad("取り込む箇所がありません");
    return { ok: true, texts, chapters: Object.keys(texts).length, labels };
  }

  const sameVerses = (a, b) => {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => b[k] === a[k]);
  };
  /* 重なりの一覧：同じ章に同じ訳名があり、本文が違うもの（中身が同じなら重なりとしない） */
  function conflictsOf(all, texts) {
    const out = [];
    for (const [k, c] of Object.entries(texts)) {
      const cur = root.GVA2Import.chapterOf(all, k);
      for (const e0 of c.entries) {
        const e = { ...e0, label: root.GVA2Import.shortVersionName(e0.label) };
        const have = cur.entries.find((x) => x.label === e.label);
        if (have && Object.keys(have.verses).length && Object.keys(e.verses).length && !sameVerses(have.verses, e.verses)) out.push({ key: k, label: e.label });
      }
    }
    return out;
  }
  // 別名：「訳名（読み込み）」、使われていれば「訳名（読み込み2）」…
  function altLabel(ch, label, suffix) {
    const used = new Set([...ch.entries.map((e) => e.label), ...ch.set]);
    for (let i = 1; ; i++) {
      const tail = `（${suffix}${i === 1 ? "" : i}）`;
      const name = label.slice(0, LABEL_MAX - tail.length) + tail;
      if (!used.has(name)) return name;
    }
  }
  /* 取り込み。mode＝"overwrite"（重なる訳は、読み込んだ節で上書き。他の節は残す）／"rename"（重なる訳は別名で加える）。
     重ならない訳は加える（同じ訳名で本文が無い・同じなら、そのまま合わせる）。比較セットは、今の順を保ち、無い訳名を末尾に加える。
     戻り値 { next, added, overwritten, renamed: [{key, from, to}] } */
  function applyImport(all, texts, mode, suffix) {
    let next = isObj(all) ? { ...all } : {};
    let added = 0, overwritten = 0;
    const renamed = [];
    for (const [k, c] of Object.entries(texts)) {
      const ch = root.GVA2Import.chapterOf(next, k);
      const map = new Map(); // 読み込んだ訳名 → 入れた訳名
      for (const e0 of c.entries) {
        const e = { ...e0, label: root.GVA2Import.shortVersionName(e0.label) };
        let have = ch.entries.find((x) => x.label === e.label);
        const conflict = have && Object.keys(have.verses).length && Object.keys(e.verses).length && !sameVerses(have.verses, e.verses);
        let label = e.label;
        if (conflict && mode === "rename") {
          label = altLabel(ch, e.label, suffix || "読み込み");
          renamed.push({ key: k, from: e.label, to: label });
          have = null;
        } else if (conflict) overwritten++;
        else if (!have) added++;
        if (!have) { have = { label, verses: {} }; ch.entries.push(have); }
        for (const [v, t] of Object.entries(e.verses)) have.verses[v] = t;
        map.set(e.label, label);
      }
      for (const l of c.set) {
        const sl = root.GVA2Import.shortVersionName(l);
        const name = map.get(sl) || sl;
        if (!ch.set.includes(name)) ch.set.push(name);
      }
      next = root.GVA2Import.putChapter(next, k, ch);
    }
    return { next, added, overwritten, renamed };
  }

  /* ── /prep への受け渡し（bridge.js が使う） ──
     章の保存分（訳）と、その章の観察メモ（#568）。メモのキーは "LUK.2.7|gloss|yv:1819"（節＋表示方法＋訳の組） */
  const MEMO_MODE_JA = { gloss: "対応表示", greek: "ギリシャ語のみ" };
  function bridgePayload(all, memos, book, chapter) {
    const key = `${book}.${chapter}`;
    if (!validKey(key)) return null;
    const ch = root.GVA2Import.chapterOf(all, key);
    const prefix = `${key}.`;
    const list = [];
    for (const [k, text] of Object.entries(isObj(memos) ? memos : {})) {
      if (typeof text !== "string" || !text || !k.startsWith(prefix)) continue;
      const [ref, mode, pair] = k.split("|");
      const v = Number(ref.slice(prefix.length));
      if (!Number.isInteger(v) || v < 1) continue;
      list.push({ v, mode: mode || "", pair: pair || "", text });
    }
    list.sort((a, b) => a.v - b.v || a.mode.localeCompare(b.mode) || a.pair.localeCompare(b.pair));
    return { key, entries: ch.entries.filter((e) => Object.keys(e.verses).length), set: ch.set, memos: list };
  }

  /* 受け渡しに応じてよいページか：moreskosh.com・moreskosh.pages.dev（とそのプレビュー *.moreskosh.pages.dev）の https で、パスが /prep 以下だけ */
  function bridgeAllowed(origin, pathname) {
    let u;
    try { u = new URL(origin); } catch (e) { return false; }
    if (u.protocol !== "https:" || u.port) return false;
    const h = u.hostname;
    const hostOk = h === "moreskosh.com" || h === "moreskosh.pages.dev" || /^[a-z0-9-]+\.moreskosh\.pages\.dev$/.test(h);
    return hostOk && /^\/prep(?:\/|$)/.test(String(pathname || ""));
  }

  const api = { FORMAT, VERSION, validKey, exportData, exportFileName, parseImport, conflictsOf, applyImport, bridgePayload, bridgeAllowed, MEMO_MODE_JA };
  root.GVA2Transfer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
