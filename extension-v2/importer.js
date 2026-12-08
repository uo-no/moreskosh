// moreskosh ギリシャ語並列パネル（拡張 v2）— 訳文の取り込み（#564）
//
// ■ 本人のアカウントでだけ有効になる機能（#564 仕様6・本人決定 2026-12-07／判定方法 B 2026-12-08）
//   background が chrome.identity.getProfileUserInfo で Chrome にログイン中の Google アカウントのアドレスを読み、
//   その SHA-256 が OWNER_HASH と一致したときだけ、取り込みの UI を出す。アドレス自体はコードに書かない・保存しない・送らない。
//
// ■ ページの本文に触れる処理は、このファイルの SITE_EXTRACTORS だけ。呼ばれるのは、本人のアカウントで
//   「この範囲を取り込む」を押したときだけ（content.js の runImport）。読むのは表示中の章の、指定範囲の節だけ。
//   一括収集はしない。サーバー送信・外部取得はしない。保存先は chrome.storage.local（gva2_texts）だけ（同期しない）。
//
// ■ 抽出の振る舞いは #559（私用版 v1）と同じ。下の「v1 から移植」の区間は、ブランチ work/prep-extension-v1 の
//   extension/content.js の該当部分（importSiteOf〜importText）を、そのまま写したもの（書名表は books.js の GVA2Ref を使う）。
//   v1 と同じ結果になることは tests/verify-v2.cjs が、v1 の抽出部を同じ試験用ページで動かして比べて確かめる。
(function (root) {
  "use strict";
  const R = root.GVA2Ref;
  const BOOK_SHORT_JA = R.BOOK_SHORT_JA;
  const BOOK_NAME_JA = R.BOOK_NAME_JA;

  // ── v1 から移植（ここから。work/prep-extension-v1 の extension/content.js、#559） ──
  function importSiteOf(hostname) {
    const hn = String(hostname || "").toLowerCase();
    if (hn === "prs.app" || hn.endsWith(".prs.app")) return "prs";
    if (hn === "bible.com" || hn.endsWith(".bible.com")) return "yv";
    if (hn === "biblegateway.com" || hn.endsWith(".biblegateway.com")) return "bg";
    return null;
  }
  const IMPORT_SITE_NAME = { prs: "ともに聴く聖書 PRS", yv: "YouVersion", bg: "BibleGateway" };

  const normSpace = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const CJK = /[　-ヿ㐀-鿿豈-﫿＀-￯]/;
  // 片（詩の続きの行など）をつなぐ。境目のどちらかが日本語・中国語の文字なら詰め、それ以外（英語など）は空白1つ
  function joinPieces(parts) {
    let out = "";
    for (const p of parts) {
      if (!out) { out = p; continue; }
      out += (CJK.test(out.slice(-1)) || CJK.test(p[0])) ? p : " " + p;
    }
    return out;
  }
  // 節の要素（複数片）から本文を取る。除去する要素は複製の上で消す（ページ自体は書き換えない）
  function piecesOf(nodes, removeSel) {
    return nodes.map((n) => {
      const c = n.cloneNode(true);
      c.querySelectorAll(removeSel).forEach((x) => x.remove());
      return normSpace(c.textContent);
    }).filter(Boolean);
  }
  // 訳名の表示用の整形：先頭の「聖書」と末尾の（略称）を落とす（例「聖書 新改訳2017 (SKY17)」→「新改訳2017」）
  const tidyVersionName = (s) => normSpace(String(s || "").replace(/^\s*聖書\s*/, "").replace(/\s*[（(][^（）()]*[)）]\s*$/, "")) || null;

  /* 訳名の短縮（#585）：表示名は版名だけにする。末尾のサイト名（「- 聖書アプリ」「- Bible App」「| YouVersion」）と、
     その前の「聖書」「Bible」を落とす。例「新共同訳 聖書 - 聖書アプリ」→「新共同訳」、「新共同訳 Bible - Bible App」→「新共同訳」。
     保存済みの訳名にも使うので控えめにする：括弧・先頭の「聖書」など、利用者が付けた名前かもしれない部分には触れない
     （PRS の「聖書 新改訳2017 (SKY17)」の整形は tidyVersionName の担当）。既に短い名前は変えない。落とした結果が空なら元のまま */
  function shortVersionName(s) {
    const orig = normSpace(s);
    if (!orig) return orig;
    let t = orig;
    t = t.replace(/\s*[-–—|｜]\s*(?:聖書アプリ|Bible\s*App|YouVersion|ユーバージョン)\s*$/i, "");
    t = t.replace(/\s+(?:聖書|Bible)\s*$/i, "");
    t = normSpace(t);
    return t || orig;
  }

  // オブジェクトを深さ優先でたどり、指定のキーを両方持つ最初の要素を返す（__NEXT_DATA__ 用）
  function findObjWithKeys(o, keys, depth = 0) {
    if (!o || typeof o !== "object" || depth > 12) return null;
    if (!Array.isArray(o) && keys.every((k) => typeof o[k] === "string")) return o;
    for (const v of Object.values(o)) {
      const r = findObjWithKeys(v, keys, depth + 1);
      if (r) return r;
    }
    return null;
  }

  const SITE_EXTRACTORS = {
    // PRS：div.v[id="LUK.2.1"]、詩の続きは [for="LUK.2.14"]。span.vn（番号）・rt/rp（ふりがな）を除去
    prs: {
      root: () => document.querySelector("#bible-body .--bible-content"),
      nodes: (root, ref, v, ctx) => {
        const id = `${ref.book}.${ref.chapter}.${v}`;
        return [...root.querySelectorAll(`div.v[id="${id}"], [for="${id}"]`)];
      },
      remove: "span.vn, rt, rp",
      version: () => {
        // __NEXT_DATA__ はページを最初に開いた時のデータ。サイト内で章・訳を移ると古くなるので、
        // 訳コード・章が今の URL と一致する時だけ使い、それ以外は本文下の著作権表示から取る
        try {
          const d = JSON.parse(document.getElementById("__NEXT_DATA__").textContent);
          const o = findObjWithKeys(d, ["versionName", "versionCode"]);
          const m = location.pathname.match(/\/bible\/([0-9a-z]{3}\.\d+)\.([a-z0-9]+)/i);
          const chOk = !o || !o.chapterUsfm || !m || String(o.chapterUsfm).toLowerCase() === m[1].toLowerCase();
          if (o && m && o.versionCode.toLowerCase() === m[2].toLowerCase() && chOk) return tidyVersionName(o.versionName);
        } catch (e) { /* 取れなければ次へ */ }
        const p = document.querySelector(".--bible-copyright p");
        const first = p && [...p.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
        return first ? tidyVersionName(first.textContent) : null;
      }
    },
    // YouVersion：span[data-usfm="LUK.2.1"] をすべて（詩の続き・空の span を含む）。class はハッシュ付きなので接尾辞で当てる
    yv: {
      root: (ref) => document.querySelector(`[data-usfm="${ref.book}.${ref.chapter}"]`),
      nodes: (root, ref, v, ctx) => [...root.querySelectorAll(`[data-usfm="${ref.book}.${ref.chapter}.${v}"]`)],
      remove: '[class$="_label"], [class*="_note"]',
      version: () => {
        // URL の訳コードは表示中の訳と一致しないことがあるので使わない。タイトル「ルカによる福音書 2 | 新共同訳 Bible - Bible App」から取る
        const parts = document.title.split("|");
        if (parts.length < 2) return null;
        return shortVersionName(parts[1]) || null;
      }
    },
    // BibleGateway：span.text.<書名>-<章>-<節>。見出し（h1–h6）の中の同じ class は除外。番号・脚注・相互参照・字下げを除去
    bg: {
      root: () => document.querySelector(".passage-text .std-text"),
      nodes: (root, ref, v, ctx) => {
        // 書名の部分（例 Luke）は推測せず、ページにある class から、この章の節を表すものを1種類だけ採る
        if (ctx.prefix === undefined) {
          const found = new Set();
          for (const el of root.querySelectorAll("span.text")) {
            for (const c of el.classList) {
              const m = c.match(/^(.+)-(\d+)-(\d+)$/);
              if (m && Number(m[2]) === ref.chapter) found.add(m[1]);
            }
          }
          ctx.prefix = found.size === 1 ? [...found][0] : null;
        }
        if (!ctx.prefix) return [];
        // class 名はセレクタに組み立てず classList で照合する（BibleGateway の content script の環境では CSS.escape が使えなかった）
        const cls = `${ctx.prefix}-${ref.chapter}-${v}`;
        return [...root.querySelectorAll("span.text")]
          .filter((e) => e.classList.contains(cls))
          .filter((e) => !e.closest("h1, h2, h3, h4, h5, h6") && !(e.parentElement && e.parentElement.closest("span.text")));
      },
      remove: "sup.versenum, span.chapternum, sup.footnote, sup.crossreference, span.indent-1-breaks",
      version: () => {
        const box = document.querySelector('.passage-text [class*="version-"]');
        const m = box && String(box.className).match(/(?:^|\s)version-([A-Za-z0-9-]+)(?:\s|$)/);
        if (m) return m[1];
        const s = document.querySelector(".publisher-info-bottom strong");
        return s ? normSpace(s.textContent) : null;
      }
    }
  };

  // 表示中の章から from〜to の節を読む。戻り値はメモリ上だけで使う
  function extractRange(site, ref, from, to) {
    const ex = SITE_EXTRACTORS[site];
    const res = { site, book: ref.book, chapter: ref.chapter, from, to, verses: [], missing: [], version: null, error: null };
    if (!ex) { res.error = "このサイトは取り込みに対応していません。"; return res; }
    const root = ex.root(ref);
    if (root) {
      const ctx = {};   // 1回の取り込みの中だけで使う控え（BibleGateway の書名部分など）
      for (let v = from; v <= to; v++) {
        const text = joinPieces(piecesOf(ex.nodes(root, ref, v, ctx), ex.remove));
        if (text) res.verses.push({ v, text }); else res.missing.push(v);
      }
    } else {
      for (let v = from; v <= to; v++) res.missing.push(v);
    }
    try { res.version = shortVersionName(ex.version()) || null; } catch (e) { res.version = null; }
    if (!res.verses.length) {
      res.error = "この範囲の節を1つも読み取れませんでした（黙って空のまま送ることはしません）。"
        + "ページが読み込み途中か、サイトの表示の構造が変わった可能性があります。ページを再読み込みしてから、もう一度試してください。";
    }
    return res;
  }

  // 出典ラベル。/prep の貼り付けは「行頭の数字＝節番号」と読むので、ラベルは数字で始めない
  // （「1コリント」のように数字で始まる略称の書は、正式名「コリントの信徒への手紙一」を使う）
  function importLabel(res) {
    let book = BOOK_SHORT_JA[res.book] || res.book;
    if (/^\d/.test(book)) book = BOOK_NAME_JA[res.book] || `書 ${res.book}`;
    const range = res.from === res.to ? `${res.from}` : `${res.from}–${res.to}`;
    return `${book} ${res.chapter}:${range}（${res.version || "訳名不明"}／${IMPORT_SITE_NAME[res.site] || res.site}）`;
  }
  // 1節＝1行、先頭に節番号。取れなかった節は入れない（プレビューで明示する）
  const importText = (res) => [importLabel(res), ...res.verses.map((x) => `${x.v} ${x.text}`)].join("\n");
  // ── v1 から移植（ここまで） ──

  /* 出典ラベル行（1行目）から訳名を読む。/prep（public/app/compare/compare-page.js の mineDetectLabel、#561）と同じ規則。
     「訳名不明」は訳名として読まない */
  function detectLabel(text) {
    const lines = String(text || "").split(/\r?\n/);
    const i = lines.findIndex((l) => l.trim() !== "");
    if (i < 0) return null;
    const m = lines[i].trim().match(/^\S.*\s\d+:\d+(?:[–-]\d+)?（(.*)／([^／]*)）$/);
    if (!m) return null;
    const name = m[1].trim();
    return { name: name && name !== "訳名不明" ? name : "", rest: lines.slice(i + 1).join("\n") };
  }

  /* ── 端末内保存の形（/prep の compare_texts_v2 と同じ考え方） ──
     { "LUK.2": { entries: [{ label: 訳名, verses: { 節: 本文 } }], set: [比較セットの訳名（順序つき）] } }
     壊れた値は捨てる。訳名の重複は先のものを採る（/prep の mineChapterOf と同じ） */
  const TEXTS_KEY = "gva2_texts";
  const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  function versesOnly(o) {
    const r = {};
    if (isObj(o)) for (const [k, t] of Object.entries(o)) if (typeof t === "string" && t !== "") r[k] = t;
    return r;
  }
  /* 読み出し時に、訳名を短い形にそろえる（#585）。保存データは書き換えない（次に書き戻すときに短い形になる）。
     短くした結果が同じ訳名になるものは1つにまとめる（節は先のものを優先し、無い節だけ後のもので補う）。比較セットの順・内容は保つ */
  function chapterOf(all, key) {
    const c = isObj(all) ? all[key] : null;
    const entries = [];
    const byLabel = new Map();
    if (isObj(c) && Array.isArray(c.entries)) {
      for (const e of c.entries) {
        if (!isObj(e) || typeof e.label !== "string" || !e.label) continue;
        const label = shortVersionName(e.label);
        const verses = versesOnly(e.verses);
        const have = byLabel.get(label);
        if (have) { for (const [k, t] of Object.entries(verses)) if (!(k in have.verses)) have.verses[k] = t; continue; }
        const ent = { label, verses };
        byLabel.set(label, ent);
        entries.push(ent);
      }
    }
    const set = [];
    if (isObj(c) && Array.isArray(c.set)) for (const l of c.set) { const n = typeof l === "string" && l ? shortVersionName(l) : ""; if (n && !set.includes(n)) set.push(n); }
    return { entries, set };
  }
  /* 章の分を書き戻す（本文の無い訳は entries から落とす。比較セットだけの予定は残す） */
  function putChapter(all, key, ch) {
    const out = isObj(all) ? { ...all } : {};
    const entries = ch.entries.filter((e) => Object.keys(e.verses).length);
    if (entries.length || ch.set.length) out[key] = { entries, set: ch.set.slice() }; else delete out[key];
    return out;
  }
  /* 取り込んだ結果を、その訳名の分として章に入れる（同じ訳名なら取り込んだ節だけ上書き。他の節・他の訳には触れない）。
     新しい訳名は比較セットの末尾に加える（/prep の mineImport と同じ考え方） */
  function addResult(ch, label, verses) {
    let e = ch.entries.find((x) => x.label === label);
    if (!e) { e = { label, verses: {} }; ch.entries.push(e); }
    for (const x of verses) e.verses[String(x.v)] = x.text;
    if (!ch.set.includes(label)) ch.set.push(label);
    return ch;
  }
  /* 比較セットの操作：up（一つ上へ）／unset（セットから外す。本文は残す）／add（セットに加える。本文が無ければ予定）／
     remove（その訳のこの章の本文を消し、セットからも外す） */
  function setOp(ch, act, label) {
    const i = ch.set.indexOf(label);
    if (act === "up" && i > 0) ch.set.splice(i - 1, 2, ch.set[i], ch.set[i - 1]);
    else if (act === "unset" && i >= 0) ch.set.splice(i, 1);
    else if (act === "add" && label && i < 0) ch.set.push(label);
    else if (act === "remove" && (i >= 0 || ch.entries.some((e) => e.label === label))) { ch.entries = ch.entries.filter((e) => e.label !== label); if (i >= 0) ch.set.splice(i, 1); }
    else return false;
    return true;
  }
  /* 比較表示に積む訳：比較セットの順（予定だけの訳も、全節「（未入力）」の行として出す）。セットが空なら何も積まない
     （セットから外した訳は、本文が残っていても比較には出さない） */
  function rowsFor(ch) {
    const byLabel = new Map(ch.entries.map((e) => [e.label, e]));
    return ch.set.map((l) => ({ label: l, verses: (byLabel.get(l) || { verses: {} }).verses }));
  }
  /* 管理欄の一覧：比較セットの訳（順序どおり）と、セット外で本文のある訳。n＝この章の取り込み済みの節数 */
  function listFor(ch) {
    const byLabel = new Map(ch.entries.map((e) => [e.label, e]));
    const out = ch.set.map((l) => ({ label: l, inSet: true, n: byLabel.has(l) ? Object.keys(byLabel.get(l).verses).length : 0 }));
    for (const e of ch.entries) if (!ch.set.includes(e.label)) out.push({ label: e.label, inSet: false, n: Object.keys(e.verses).length });
    return out;
  }

  /* ── 有効化の判定（background が使う。content script は結果の真偽だけを受け取る） ── */
  const OWNER_HASH = "760ba485068bc1563a810b698b5ca40d4ebf746d517fe281b5e22cabbb436ebb"; // 本人のアドレス（小文字・前後の空白なし）の SHA-256
  async function hashEmail(s) {
    const data = new TextEncoder().encode(String(s || "").trim().toLowerCase());
    const buf = await crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  const isOwnerHash = (h) => h === OWNER_HASH;

  root.GVA2Import = {
    importSiteOf, extractRange, importLabel, importText, IMPORT_SITE_NAME,
    detectLabel, shortVersionName, TEXTS_KEY, chapterOf, putChapter, addResult, setOp, rowsFor, listFor,
    hashEmail, isOwnerHash,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
