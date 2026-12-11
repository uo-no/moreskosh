// moreskosh ギリシャ語並列パネル（拡張 v2）— 書の一覧と、ページの URL → 聖書箇所の解析
// 書名表と URL 解析は旧 extension/content.js（v1）の parsePageUrl を流用し、moreskosh 自身の URL を足した。
// 新約のみ（データは moreskosh の bible_data/nt）。DOM・chrome API に触れないので node でも読める。
(function (root) {
  "use strict";
  const BOOK_ORDER = [
    "MAT", "MRK", "LUK", "JHN", "ACT", "ROM", "1CO", "2CO", "GAL", "EPH", "PHP", "COL", "1TH",
    "2TH", "1TI", "2TI", "TIT", "PHM", "HEB", "JAS", "1PE", "2PE", "1JN", "2JN", "3JN", "JUD", "REV"
  ];

  const BOOK_NAME_JA = {
    "MAT": "マタイによる福音書", "MRK": "マルコによる福音書", "LUK": "ルカによる福音書", "JHN": "ヨハネによる福音書",
    "ACT": "使徒言行録", "ROM": "ローマの信徒への手紙", "1CO": "コリントの信徒への手紙一", "2CO": "コリントの信徒への手紙二",
    "GAL": "ガラテヤの信徒への手紙", "EPH": "エフェソの信徒への手紙", "PHP": "フィリピの信徒への手紙", "COL": "コロサイの信徒への手紙",
    "1TH": "テサロニケの信徒への手紙一", "2TH": "テサロニケの信徒への手紙二", "1TI": "テモテへの手紙一", "2TI": "テモテへの手紙二",
    "TIT": "テトスへの手紙", "PHM": "フィレモンへの手紙", "HEB": "ヘブライ人への手紙", "JAS": "ヤコブの手紙",
    "1PE": "ペトロの手紙一", "2PE": "ペトロの手紙二", "1JN": "ヨハネの手紙一", "2JN": "ヨハネの手紙二",
    "3JN": "ヨハネの手紙三", "JUD": "ユダの手紙", "REV": "ヨハネの黙示録"
  };

  const BOOK_SHORT_JA = {
    "MAT": "マタイ", "MRK": "マルコ", "LUK": "ルカ", "JHN": "ヨハネ", "ACT": "使徒", "ROM": "ローマ",
    "1CO": "1コリント", "2CO": "2コリント", "GAL": "ガラテヤ", "EPH": "エフェソ", "PHP": "フィリピ", "COL": "コロサイ",
    "1TH": "1テサロニケ", "2TH": "2テサロニケ", "1TI": "1テモテ", "2TI": "2テモテ", "TIT": "テトス", "PHM": "フィレモン",
    "HEB": "ヘブライ", "JAS": "ヤコブ", "1PE": "1ペトロ", "2PE": "2ペトロ", "1JN": "1ヨハネ", "2JN": "2ヨハネ",
    "3JN": "3ヨハネ", "JUD": "ユダ", "REV": "黙示録"
  };

  // 各書の章数（moreskosh の public/bible_data/nt の章ファイル数。2026-12-07 に数えた事実の表）
  const CHAPTERS = {"MAT": 28, "MRK": 16, "LUK": 24, "JHN": 21, "ACT": 28, "ROM": 16, "1CO": 16, "2CO": 13, "GAL": 6, "EPH": 6, "PHP": 4, "COL": 4, "1TH": 5, "2TH": 3, "1TI": 6, "2TI": 4, "TIT": 3, "PHM": 1, "HEB": 13, "JAS": 5, "1PE": 5, "2PE": 3, "1JN": 5, "2JN": 1, "3JN": 1, "JUD": 1, "REV": 22 };

  // ── URL → 聖書箇所（v1 の popup.js 由来の解析をそのまま流用） ──
  // URL → 聖書箇所の解析（popup.js から移植）
  // ══════════════════════════════════════════════════════════════════
  const BOOK_PATTERNS = [
    { patterns: ["1 corinthians", "1co", "1コリント", "コリント1", "コリントの信徒への手紙一"], code: "1CO" },
    { patterns: ["2 corinthians", "2co", "2コリント", "コリント2", "コリントの信徒への手紙二"], code: "2CO" },
    { patterns: ["1 thessalonians", "1th", "1テサロニケ", "テサロニケの信徒への手紙一"], code: "1TH" },
    { patterns: ["2 thessalonians", "2th", "2テサロニケ", "テサロニケの信徒への手紙二"], code: "2TH" },
    { patterns: ["1 timothy", "1ti", "1テモテ", "テモテへの手紙一"], code: "1TI" },
    { patterns: ["2 timothy", "2ti", "2テモテ", "テモテへの手紙二"], code: "2TI" },
    { patterns: ["1 peter", "1pe", "1ペテロ", "1ペトロ", "ペトロの手紙一"], code: "1PE" },
    { patterns: ["2 peter", "2pe", "2ペテロ", "2ペトロ", "ペトロの手紙二"], code: "2PE" },
    { patterns: ["1 john", "1jn", "1ヨハネ", "ヨハネの手紙一"], code: "1JN" },
    { patterns: ["2 john", "2jn", "2ヨハネ", "ヨハネの手紙二"], code: "2JN" },
    { patterns: ["3 john", "3jn", "3ヨハネ", "ヨハネの手紙三"], code: "3JN" },
    { patterns: ["matthew", "mat", "マタイ"], code: "MAT" },
    { patterns: ["mark", "mrk", "マルコ"], code: "MRK" },
    { patterns: ["luke", "luk", "ルカ"], code: "LUK" },
    { patterns: ["john", "jhn", "ヨハネ"], code: "JHN" },
    { patterns: ["acts", "act", "使徒"], code: "ACT" },
    { patterns: ["romans", "rom", "ローマ"], code: "ROM" },
    { patterns: ["galatians", "gal", "ガラテヤ"], code: "GAL" },
    { patterns: ["ephesians", "eph", "エフェソ", "エフェサ"], code: "EPH" },
    { patterns: ["philippians", "php", "フィリピ", "ピリピ"], code: "PHP" },
    { patterns: ["colossians", "col", "コロサイ"], code: "COL" },
    { patterns: ["titus", "tit", "テトス"], code: "TIT" },
    { patterns: ["philemon", "phm", "フィレモン"], code: "PHM" },
    { patterns: ["hebrews", "heb", "ヘブライ", "ヘブル"], code: "HEB" },
    { patterns: ["james", "jas", "ヤコブ"], code: "JAS" },
    { patterns: ["jude", "jud", "ユダ"], code: "JUD" },
    { patterns: ["revelation", "rev", "黙示録"], code: "REV" }
  ];

  const BOOK_CODE_ALIAS = {
    "MAR": "MRK", "JOH": "JHN", "PHI": "PHP", "JAM": "JAS",
    "1JO": "1JN", "2JO": "2JN", "3JO": "3JN"
  };

  function safeDecode(str) {
    try { return decodeURIComponent(str); } catch (e) { return str; }
  }

  function toNum(v) {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? 1 : n;
  }

  function makeRef(code, chapter, verse) {
    let c = String(code || "").toUpperCase();
    c = BOOK_CODE_ALIAS[c] || c;
    if (!BOOK_NAME_JA[c]) return null;
    return { book: c, chapter: toNum(chapter), verse: verse ? toNum(verse) : 1 };
  }

  function findBookInText(text) {
    const lower = text.toLowerCase();
    let best = null;
    for (const item of BOOK_PATTERNS) {
      for (const pat of item.patterns) {
        const escaped = pat.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
        const m = new RegExp(`(^|[^a-z0-9])${escaped}(?![a-z0-9])`, "i").exec(lower);
        if (m && (!best || m.index < best.index)) {
          best = { code: item.code, index: m.index, end: m.index + m[0].length };
        }
      }
    }
    return best;
  }

  function parseReferenceText(text) {
    const b = findBookInText(text);
    if (!b) return null;
    const rest = text.slice(b.end);
    const m = rest.match(/^[^\d]{0,12}(\d+)(?:\s*[:：.章\/_-]\s*(\d+))?/);
    return makeRef(b.code, m ? m[1] : "1", m && m[2] ? m[2] : "1");
  }
  // moreskosh：/{BOOK}/{CH}[/{VERSE}]…（先頭に言語 /ja・/en・/es が付くこともある）、
  // /prep の作業台の箇所URL（#643）/prep/{書名コード小文字}/{章}[-{節}[-…]]（範囲の始めの章・節を箇所とする）
  function parseMoreskosh(u) {
    const pm = safeDecode(u.pathname).match(/^\/prep\/([0-9a-z]{3})\/(\d+)(?:-(\d+))?(?:-\d+){0,2}\/?$/i);
    if (pm) return makeRef(pm[1], pm[2], pm[3]);
    const segs = safeDecode(u.pathname).split("/").filter(Boolean);
    if (segs.length && /^(ja|en|es)$/i.test(segs[0])) segs.shift();
    if (segs.length < 2 || !/^\d+$/.test(segs[1])) return null;
    return makeRef(segs[0], segs[1], segs[2] && /^\d+$/.test(segs[2]) ? segs[2] : null);
  }

  function parsePageUrl(urlStr) {
    let u;
    try { u = new URL(urlStr); } catch (e) { return null; }
    const host = u.hostname.toLowerCase();
    const path = safeDecode(u.pathname);

    // YouVersion: /bible/1819/JHN.3.16.JA1955
    if (host === "bible.com" || host.endsWith(".bible.com")) {
      const m = path.match(/\/bible\/\d+\/([0-9a-z]{3})\.(\d+)(?:\.(\d+))?/i);
      return m ? makeRef(m[1], m[2], m[3]) : null;
    }
    // ともに聴く聖書(PRS): /ja/bible/jhn.3.jdb
    if (host === "prs.app" || host.endsWith(".prs.app")) {
      const m = path.match(/\/bible\/([0-9a-z]{3})\.(\d+)(?:\.(\d+))?(?:\.[a-z0-9]+)?/i);
      return m ? makeRef(m[1], m[2], m[3]) : null;
    }
    // BibleGateway: /passage/?search=John+3%3A16
    if (host === "biblegateway.com" || host.endsWith(".biblegateway.com")) {
      const search = u.searchParams.get("search");
      if (!search) return null;
      return parseReferenceText(search.split(";")[0]);
    }
    if (host === "moreskosh.com" || host === "moreskosh.pages.dev") return parseMoreskosh(u);
    return null;
  }

  // 閲覧中のサイトが開いている「訳」の識別（URL だけから読む。本文は読まない）。メモの「訳の組」に使う
  //   bible.com: /bible/1819/JHN.3 → "yv:1819"／PRS: /bible/jhn.3.jdb → "prs:jdb"／BibleGateway: ?version=JLB → "bg:JLB"／それ以外 "-"
  function pageVersion(urlStr) {
    let u;
    try { u = new URL(urlStr); } catch (e) { return "-"; }
    const host = u.hostname.toLowerCase();
    const path = safeDecode(u.pathname);
    if (host === "bible.com" || host.endsWith(".bible.com")) { const m = path.match(/\/bible\/(\d+)\//); return m ? `yv:${m[1]}` : "-"; }
    if (host === "prs.app" || host.endsWith(".prs.app")) { const m = path.match(/\/bible\/[0-9a-z]{3}\.\d+(?:\.\d+)?\.([a-z0-9]+)/i); return m ? `prs:${m[1].toLowerCase()}` : "-"; }
    if (host === "biblegateway.com" || host.endsWith(".biblegateway.com")) { const v = u.searchParams.get("version"); return v ? `bg:${v.split(";")[0].toUpperCase().replace(/[^A-Z0-9_-]/g, "")}` : "-"; }
    return "-";
  }

  // BibleGateway の検索語に使う英語の書名（?search=Luke+2 の形）
  const BG_EN = {
    MAT: "Matthew", MRK: "Mark", LUK: "Luke", JHN: "John", ACT: "Acts", ROM: "Romans", "1CO": "1 Corinthians", "2CO": "2 Corinthians",
    GAL: "Galatians", EPH: "Ephesians", PHP: "Philippians", COL: "Colossians", "1TH": "1 Thessalonians", "2TH": "2 Thessalonians",
    "1TI": "1 Timothy", "2TI": "2 Timothy", TIT: "Titus", PHM: "Philemon", HEB: "Hebrews", JAS: "James", "1PE": "1 Peter", "2PE": "2 Peter",
    "1JN": "1 John", "2JN": "2 John", "3JN": "3 John", JUD: "Jude", REV: "Revelation"
  };

  // 「タブを揃える」用：開いているサイトの URL を、そのサイト自身の形のまま、箇所だけ差し替えた URL にする。訳（版）・その他の指定はそのまま。
  // 作れない形（対応サイトでも箇所を持たないページ）や対応外のサイトは null＝触れない。URL の組み立てだけで、ページは読まない
  //   bible.com：/bible/<版ID>/<BOOK>.<章>.<節>.<版名> ＋ /bible/compare/<BOOK>.<章>.<節>（節まで）
  //   PRS：/bible/<book>.<章>.<版>（章単位）／BibleGateway：/passage/?search=<英語書名>+<章>&version=…（章単位）
  function buildPageUrl(urlStr, ref) {
    let u;
    try { u = new URL(urlStr); } catch (e) { return null; }
    if (!ref || !CHAPTERS[ref.book] || !(ref.chapter >= 1 && ref.chapter <= CHAPTERS[ref.book])) return null;
    const verse = Math.max(1, Number(ref.verse) || 1);
    const host = u.hostname.toLowerCase();
    const path = safeDecode(u.pathname);
    u.hash = "";
    if (host === "bible.com" || host.endsWith(".bible.com")) {
      let m = path.match(/^(.*\/bible\/compare\/)[0-9A-Za-z]{3}\.\d+\.\d+$/);
      if (m) { u.pathname = `${m[1]}${ref.book}.${ref.chapter}.${verse}`; return u.href; }
      m = path.match(/^(.*\/bible\/\d+\/)[0-9A-Za-z]{3}\.\d+(?:\.\d+)?(\.[^/]*)?$/);
      if (!m) return null;
      u.pathname = `${m[1]}${ref.book}.${ref.chapter}.${verse}${m[2] || ""}`;
      return u.href;
    }
    if (host === "prs.app" || host.endsWith(".prs.app")) {
      const m = path.match(/^(.*\/bible\/)[0-9a-z]{3}\.\d+(?:\.\d+)?(\.[^/]*)?$/i);
      if (!m) return null;
      u.pathname = `${m[1]}${ref.book.toLowerCase()}.${ref.chapter}${m[2] || ""}`;
      return u.href;
    }
    if (host === "biblegateway.com" || host.endsWith(".biblegateway.com")) {
      if (!/^\/passage\/?$/.test(path) || !u.searchParams.get("search")) return null;
      u.searchParams.set("search", `${BG_EN[ref.book]} ${ref.chapter}`);
      return u.href;
    }
    return null;
  }

  const api = { buildPageUrl, pageVersion, BOOK_ORDER, BOOK_NAME_JA, BOOK_SHORT_JA, CHAPTERS, parsePageUrl, makeRef };
  root.GVA2Ref = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
