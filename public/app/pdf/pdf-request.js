/**
 * pdf-request.js — /pdf の入力（Greekn の URL）の解釈と、検索のヒット集合から冊子の入力を作る部分（キュー #438）
 *
 * DOM・window に依存しない（Node の照合スクリプトからも使う）。
 *
 * interpret(input, ctx) → { ok:true, kind:'range'|'word'|'search', … } | { ok:false, code, reason, guide }
 *   箇所 URL：/{BOOK}/{章}[/{節}[/{語}]][/{表示}]（言語の前置き /ja/ 等は可）と旧形式 ?book=&ch=&verse=。新約のみ・章まで。
 *   単語 URL：/{言語}/word/G{番号}/。単語中心形（全語義を全文。用例と形は載せない）。
 *   検索 URL：/{言語}/search/…（Greekn）。ヒット集合は検索画面そのものから取る（app/pdf/search-extract.js）。
 *   解釈規則は #418／#419 の決定（docs/samples/ngsd-pdf/patterns/README.md）。
 *
 * 直接入力（キュー #440）：URL のほかに、ギリシャ語の単語1語（見出し語形・活用形）と Strong 番号（G3056／3056）を受け付ける。
 *   interpret は { ok:true, kind:'direct-strong'|'direct-greek', … } を返し、resolveDirect が見出し語を決める（下記）。
 *   細かい条件（関係・構文・NOT・形態など）は URL からのみ（直接入力は単語と番号だけ）。
 *
 * 直接入力（キュー #444）：文字で打った聖書箇所と、日本語の単語も受け付ける。どちらも、既存の解釈（Strong 番号・ギリシャ語・URL）の
 *   どれにも当てはまらない入力だけを読む（既存の優先順位は変えない）。
 *   箇所：書名＋章［節［〜節］］。書名は books.json の key（英字略号 ROM）・name（ローマ・創世記・詩篇）と、ctx.bookNames
 *     （画面の書名データ app/state/book-data.js の正式名・略称）。末尾の「書」は1つ外して引ける（ローマ書）。
 *     章節は「1:1」「1:1-5」「1章1節」「1章1〜5節」「一章一節」、章のみ「1」「1章」（「章」の代わりに「篇」も可）。箇所 URL と同じ { kind:'range' } にする（節範囲は verse2）。
 *     書名が読めない・旧約（LXX）・章をまたぐ範囲などは推測せず理由を返す。
 *   日本語の単語：{ kind:'direct-ja' }。resolveJapanese が逆引き辞書（reverse-ja.json）の見出しの完全一致（別名・語幹の合流を含む。
 *     前方一致はしない）を主に、NTSDB の全見出し語の語義ラベル（index.json）の完全一致を補完として、見出し語の候補を返す。
 *
 * hitsFromSearch(r, ctx) → { ok:true, hits, tokensNT, headwords } | { ok:false, … }
 *   r は search-extract.js の取り出し結果。scripts/build-pattern-samples.cjs（#419）の組み立てと同じ規則で、
 *   冊子の hits（title・url・note・allSenses・notes・formLine・boldGis・revSenses・revCount・pairWords・gis）を作る。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PdfRequest = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DISPLAY_HOST = 'moreskosh.com';
  const KNOWN_HOSTS = ['moreskosh.com', 'www.moreskosh.com', 'moreskosh.pages.dev'];
  const loose = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const normForm = (s) => loose(s).replace(/ς/g, 'σ');
  const escH = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const gk = (x) => `<span class="gk" lang="grc">${escH(x)}</span>`;
  const pct = (c) => Math.round(Number(c) * 100);
  const num = (n) => Number(n).toLocaleString('en-US');
  const RE_JA = /[぀-ヿ㐀-鿿豈-﫿]/;
  const RE_GREEK = /[Ͱ-Ͽἀ-῿]/;
  const RE_STRONG = /^G?\d+[a-z]?$/i;

  const GUIDE_FORMS = '直接入力：箇所（例 ローマ 1:1・ローマ書 1章1節・ROM 1）、日本語の単語（例 羊飼い）、ギリシャ語の単語1語（例 λόγος・φιλῶν）、Strong 番号（例 G3056・3056）。受け付ける URL：箇所（例 moreskosh.com/ROM/1・moreskosh.com/ROM/1/1）、単語（例 moreskosh.com/ja/word/G3056/）、検索（例 moreskosh.com/ja/search/羊飼い・moreskosh.com/ja/search/G4412）。';
  const fail = (code, reason, guide) => ({ ok: false, code, reason, guide: guide || '' });

  function safeDecode(s) { try { return decodeURIComponent(s); } catch (_) { return s; } }

  /* ───────── URL の解釈 ───────── */
  function interpret(input, ctx) {
    const raw = String(input || '').trim();
    if (!raw) return fail('empty', 'URL・箇所・単語・Strong 番号が入力されていません。', GUIDE_FORMS);
    const direct = classifyDirect(raw, ctx);
    if (direct) return direct;
    let u;
    try {
      u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw.replace(/^\/+/, ''));
    } catch (_) {
      return fail('parse', 'URL として読み取れませんでした。', GUIDE_FORMS);
    }
    const host = u.hostname.toLowerCase();
    const okHost = KNOWN_HOSTS.includes(host) || /\.moreskosh\.pages\.dev$/.test(host) || (ctx && ctx.originHost && host === String(ctx.originHost).toLowerCase());
    if (!okHost) return fail('host', `moreskosh.com（Greekn）以外の URL です（${host}）。`, GUIDE_FORMS);

    let segs = u.pathname.split('/').filter(Boolean).map(safeDecode);
    let lang = null;
    if (segs.length && /^(ja|en|es|sv)$/.test(segs[0])) { lang = segs[0]; segs = segs.slice(1); }
    const params = u.searchParams;
    const ntKeys = new Map(((ctx && ctx.ntBooks) || []).map((b) => [b.key, b]));
    const otKeys = new Set(((ctx && ctx.otBooks) || []).map((b) => b.key));

    /* 検索 URL */
    if (segs[0] === 'search' || segs[0] === 'search-tool') {
      const query = segs.slice(1).join('/').trim();
      const isSyn = params.has('syntax_id');
      if (!query && !isSyn) {
        const morphKeys = ['pos', 'tense', 'mood', 'voice', 'case', 'number', 'gender'].filter((k) => params.has(k));
        if (morphKeys.length) return fail('morph-only', '語を指定しない形態検索の URL です。検索画面にも語なしの形態検索は無いので、冊子にできません。', '語（見出し語・Strong 番号など）を入れて検索し、その URL を貼ってください（例 moreskosh.com/ja/search/καλέω?tense=A）。');
        return fail('search-empty', '検索語の無い検索 URL です。', '検索画面で検索してから、アドレス欄の URL を貼ってください。');
      }
      if (query && /[A-Za-z]/.test(query.replace(/\bG\d+[a-z]?\b/gi, '')) && !RE_STRONG.test(query)) {
        return fail('latin', '英語などラテン文字の語の検索 URL には対応していません（冊子は日本語版で、グロスの検索は言語ごとに結果が変わるため）。', 'ギリシャ語・Strong 番号・日本語の検索 URL を使ってください。');
      }
      /* 検索画面は /ja/search… で開く（冊子は日本語。言語の前置きが無い URL も日本語として開く） */
      const framePath = '/ja/search' + (query ? '/' + encodeURIComponent(query) : '') + (u.search || '');
      const shownPath = (lang ? '/' + lang : '') + '/search' + (query ? '/' + query : '') + safeDecode(u.search || '');
      return { ok: true, kind: 'search', query, isSyn, framePath, shownPath, lang };
    }

    /* 単語 URL */
    if (segs[0] === 'word') {
      const s = (segs[1] || '').toUpperCase().replace(/^G(\d+)([A-Z]?)$/, (m, d, x) => 'G' + d + x.toLowerCase());
      if (!/^G\d+[a-z]?$/.test(s)) return fail('word', '単語 URL の番号が読み取れませんでした。', '語ページのアドレス（例 moreskosh.com/ja/word/G3056/）を貼ってください。');
      return { ok: true, kind: 'word', strong: s };
    }

    /* 箇所 URL（パス形式・旧クエリ形式） */
    let book = null, ch = null, verse = null;
    if (segs.length >= 2 && /^\d+$/.test(segs[1]) && /^[1-4]?[A-Za-z]{2,3}$/.test(segs[0])) {
      book = segs[0].toUpperCase(); ch = Number(segs[1]);
      if (segs.length >= 3 && /^\d+$/.test(segs[2])) verse = Number(segs[2]);
    } else if (params.get('book')) {
      book = String(params.get('book')).toUpperCase();
      ch = /^\d+$/.test(params.get('ch') || '') ? Number(params.get('ch')) : null;
      verse = /^\d+$/.test(params.get('verse') || '') ? Number(params.get('verse')) : null;
      if (ch == null) return fail('range', '箇所 URL の章が読み取れませんでした。', '冊子は1章まで、または1節です。章を含む URL を貼ってください（例 moreskosh.com/ROM/1）。');
    } else if (segs.length === 1 && (ntKeys.has(segs[0].toUpperCase()) || otKeys.has(segs[0].toUpperCase()))) {
      return fail('range', '書全体の URL です。冊子の1回の生成は章までです。', '章を指定した URL を貼ってください（例 moreskosh.com/ROM/1）。');
    }
    if (book) {
      if (otKeys.has(book) && !ntKeys.has(book)) return fail('lxx', '七十人訳（LXX）の箇所です。冊子は新約のみで、LXX は含めません。', '新約の箇所の URL を貼ってください。');
      const b = ntKeys.get(book);
      if (!b) return fail('book', `書名（${book}）が読み取れませんでした。`, GUIDE_FORMS);
      if (!(ch >= 1 && ch <= b.chapters)) return fail('chapter', `${b.name}に ${ch} 章はありません（${b.chapters} 章まで）。`, '');
      return { ok: true, kind: 'range', book, ch, verse };
    }
    return fail('unknown', 'この URL からは冊子を作れません（箇所・単語・検索のいずれの URL でもありません）。', GUIDE_FORMS);
  }

  /* ───────── 直接入力（#440） ───────── */
  /* 検索画面（search-tool.html）の normalizeGreek と同じ正規化。direct-index.json の lemmas のキーと同じ */
  const normalizeGreek = (str) => (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[⸀⸁⸂⸃⌈⌉.,;:·]/g, '').replace(/ς/g, 'σ').toLowerCase().trim();
  const RE_GREEK_WORD = /^[\u0370-\u03ff\u1f00-\u1fff\u0300-\u036f’'ʼ᾽]+$/;
  const GUIDE_DIRECT = '直接入力できるのは、箇所（例 ローマ 1:1・ROM 1）、日本語の単語（例 羊飼い）、ギリシャ語の単語1語（見出し語形・活用形）、Strong 番号（G3056・3056）です。関係・構文・除外・形態などの条件は、検索画面で検索してその URL を貼ってください。';

  /* URL でない入力を、単語・番号・箇所として読む。URL らしいもの（/ や . を含む）は null（URL として解釈を続ける）。
     順序：Strong 番号 → ギリシャ語1語 → URL → （ここから #444）箇所 → 日本語の単語 → 受け付けない理由 */
  function classifyDirect(raw, ctx) {
    const t = raw.normalize('NFC').trim();
    const m = /^[Gg]?(\d{1,5})([a-zA-Z]?)$/.exec(t);
    if (m) return { ok: true, kind: 'direct-strong', input: t, num: String(Number(m[1])), strong: 'G' + Number(m[1]) + m[2].toLowerCase() };
    if (RE_GREEK_WORD.test(t)) return { ok: true, kind: 'direct-greek', input: t, word: t, norm: normalizeGreek(t) };
    if (/[\/.]/.test(t) && !/\s/.test(t)) return null;
    if (RE_GREEK.test(t) && /\s/.test(t)) return fail('direct-multi', '直接入力は単語1語だけです（2語以上の関係・フレーズの検索は URL から）。', GUIDE_DIRECT);
    if (!RE_GREEK.test(t)) {
      const ref = parseRef(t, ctx);
      if (ref) return ref;
      if (RE_JA.test(t)) return { ok: true, kind: 'direct-ja', input: t, word: t.replace(/\s+/g, ' '), book: bookOf(t, ctx) };
    }
    return fail('direct-other', `「${t}」は箇所・日本語の単語・ギリシャ語の単語・Strong 番号・URL のいずれとしても読み取れませんでした。`, GUIDE_DIRECT);
  }

  /* ───────── 文字で打った箇所（#444） ───────── */
  /* 書名の照合キー：互換正規化（全角→半角、Ⅰ→I）、空白を除く、英字は小文字 */
  const bookNorm = (s) => String(s).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const bookIndexCache = new WeakMap();
  /* 書名 → 書の key。同じ名が2つ以上の書に当たるもの（データ上は無い）は引かない */
  function bookIndex(ctx) {
    if (!ctx) return new Map();
    if (bookIndexCache.has(ctx)) return bookIndexCache.get(ctx);
    const names = new Map();
    const add = (name, key) => { if (!name) return; const k = bookNorm(name); if (!names.has(k)) names.set(k, new Set()); names.get(k).add(key); };
    for (const b of [...(ctx.ntBooks || []), ...(ctx.otBooks || [])]) { add(b.key, b.key); add(b.name, b.key); }
    for (const b of ctx.bookNames || []) for (const n of b.names || []) add(n, b.key);
    const idx = new Map();
    for (const [k, keys] of names) if (keys.size === 1) idx.set(k, [...keys][0]);
    bookIndexCache.set(ctx, idx);
    return idx;
  }
  /* 入力全体が書名か（章なし）。{ key, nt } | null */
  function bookOf(t, ctx) {
    const idx = bookIndex(ctx), k = bookNorm(t);
    const key = idx.get(k) || (k.endsWith('書') ? idx.get(k.slice(0, -1)) : null);
    return key ? { key, nt: ((ctx && ctx.ntBooks) || []).some((b) => b.key === key) } : null;
  }
  /* 漢数字（一〜九・十・百・〇）。「十二」「百五十」の形と、「一五〇」の位取りの形 */
  const KANJI_DIGIT = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  function kanjiNum(s) {
    if (/^\d+$/.test(s)) return Number(s);
    if (/[十百]/.test(s)) {
      const m = /^(?:([一二三四五六七八九]?)百)?(?:([一二三四五六七八九]?)十)?([一二三四五六七八九]?)$/.exec(s);
      if (!m) return null;
      const d = (x, dflt) => (x ? KANJI_DIGIT[x] : dflt);
      return (s.includes('百') ? d(m[1], 1) * 100 : 0) + (s.includes('十') ? d(m[2], 1) * 10 : 0) + d(m[3], 0);
    }
    let n = 0;
    for (const c of s) { if (!(c in KANJI_DIGIT)) return null; n = n * 10 + KANJI_DIGIT[c]; }
    return n;
  }
  const NUM = '(\\d+|[〇零一二三四五六七八九十百]+)';
  const DASH = '[-~〜‐‑–—―]';
  /* 章節の部分（書名の後ろ。空白は除いてある）→ { ch, v1, v2, ch2? } | null */
  const SPEC_RES = [
    [new RegExp(`^(\\d+)$`), (m) => ({ ch: m[1] })],
    [new RegExp(`^${NUM}[章篇]$`), (m) => ({ ch: m[1] })],
    [new RegExp(`^${NUM}:${NUM}$`), (m) => ({ ch: m[1], v1: m[2] })],
    [new RegExp(`^${NUM}:${NUM}${DASH}${NUM}$`), (m) => ({ ch: m[1], v1: m[2], v2: m[3] })],
    [new RegExp(`^${NUM}:${NUM}${DASH}${NUM}:${NUM}$`), (m) => ({ ch: m[1], v1: m[2], ch2: m[3], v2: m[4] })],
    [new RegExp(`^${NUM}[章篇]${NUM}節$`), (m) => ({ ch: m[1], v1: m[2] })],
    [new RegExp(`^${NUM}[章篇]${NUM}節?${DASH}${NUM}節$`), (m) => ({ ch: m[1], v1: m[2], v2: m[3] })],
    [new RegExp(`^${NUM}[章篇]${NUM}節${DASH}${NUM}[章篇]${NUM}節$`), (m) => ({ ch: m[1], v1: m[2], ch2: m[3], v2: m[4] })],
    [new RegExp(`^(\\d+)${DASH}(\\d+)$`), (m) => ({ ch: m[1], ch2: m[2] })],
    [new RegExp(`^${NUM}[章篇]?${DASH}${NUM}[章篇]$`), (m) => ({ ch: m[1], ch2: m[2] })],
  ];
  function parseSpec(s) {
    for (const [re, f] of SPEC_RES) {
      const m = re.exec(s);
      if (!m) continue;
      const o = f(m), r = {};
      for (const k of Object.keys(o)) { r[k] = kanjiNum(o[k]); if (r[k] == null) return null; }
      return r;
    }
    return null;
  }
  const GUIDE_REF = '箇所は「書名 章:節」の形で入れてください（例 ローマ 1:1・ローマ書 1章1節・ローマ 1・ROM 1:1-5）。新約のみ、1章までです。';
  /* 書名＋章節。書名の後ろが章節として読めるものだけ。読めなければ null（日本語の単語などとして続ける） */
  function parseRef(t, ctx) {
    const idx = bookIndex(ctx);
    const s = bookNorm(t);
    const shown = String(t).normalize('NFKC').replace(/\s+/g, '');
    const found = new Map();
    let bookOnlyHit = null;
    for (const [name, key] of idx) {
      for (const nm of [name, name + '書']) {
        if (!s.startsWith(nm) || s.length === nm.length) continue;
        const spec = parseSpec(s.slice(nm.length));
        if (spec) found.set(key + ' ' + JSON.stringify(spec), { key, spec });
        else if (/^[0-9〇零一二三四五六七八九十百章篇節:]/.test(s.slice(nm.length))) bookOnlyHit = bookOnlyHit || key;
      }
    }
    if (found.size > 1) return fail('ref-ambiguous', `「${t}」は書名と章節の切れ目が一つに決まりません。`, GUIDE_REF);
    if (!found.size) {
      if (bookOnlyHit) return fail('ref-format', `「${t}」の章・節を読み取れませんでした。`, GUIDE_REF);
      /* 書名の部分が書名データに無いが、後ろが章節の形のもの（例「ほげ 1:1」「Romans 1」）：推測で書を当てず、理由を返す */
      for (let i = 1; i < s.length; i++) {
        const head = s.slice(0, i);
        if (/[0-9〇零一二三四五六七八九十百]$/.test(head) || !/[^0-9〇零一二三四五六七八九十百:\-~〜‐‑–—―章篇節]/.test(head)) continue;
        if (parseSpec(s.slice(i))) return fail('book', `書名（${shown.length === s.length ? shown.slice(0, i) : head}）を読み取れませんでした。`, GUIDE_REF);
      }
      return null;
    }
    const { key, spec } = [...found.values()][0];
    const nt = ((ctx && ctx.ntBooks) || []).find((b) => b.key === key);
    if (!nt) return fail('lxx', '七十人訳（LXX）の箇所です。冊子は新約のみで、LXX は含めません。', '新約の箇所を入れてください（例 ローマ 1:1）。');
    if (spec.ch2 != null && spec.ch2 !== spec.ch) return fail('range', '章をまたぐ範囲です。冊子の1回の生成は章までです。', '1つの章の中の範囲を入れてください（例 ローマ 1:1-5・ローマ 1）。');
    const ch = spec.ch;
    if (!(ch >= 1 && ch <= nt.chapters)) return fail('chapter', `${nt.name}に ${ch} 章はありません（${nt.chapters} 章まで）。`, '');
    let v1 = spec.v1 != null ? spec.v1 : null, v2 = spec.v2 != null ? spec.v2 : v1;
    if (v1 != null && v1 < 1) return fail('verse', `${nt.name} ${ch}章に ${v1} 節はありません。`, '');
    if (v1 != null && v2 < v1) return fail('range', `節の範囲（${v1}〜${v2}）の順が逆です。`, '始めの節から終わりの節の順に入れてください（例 ローマ 1:1-5）。');
    return { ok: true, kind: 'range', book: key, ch, verse: v1, verse2: v2, text: true };
  }

  /* 見出し語の割り当て先の集合（direct-index.json の値。null＝NTSDB の割り当てなし）から、冊子の形を決める
     - NTSDB の見出し語が1つだけ（割り当てなしのトークンも無い）→ 単語中心形（単語 URL と同じ冊子）
     - NTSDB の見出し語が無い → 理由と案内（単語 URL で未収録語を受けたときと同じ扱い）
     - それ以外（複数の見出し語にまたがる、または一部に割り当てなし）→ 検索 URL と同じ（検索から：該当語義のみ全文。G4412 型） */
  function decideHeads(heads, label, searchQuery) {
    const real = (heads || []).filter(Boolean);
    if (!heads || !heads.length) return null;
    if (!real.length) {
      return fail('direct-not-ntsdb', `${label} は NTSDB に項目がない語です（固有名詞・冠詞・代名詞など）。単語の冊子は NTSDB の語義を全文で載せる形なので、作れません。`, `検索の URL（例 moreskosh.com/ja/search/${searchQuery}）なら、用例と、固有名詞は同定を載せた冊子を作れます。`);
    }
    if (real.length === 1 && real.length === heads.length) return { ok: true, action: 'word', strong: real[0] };
    return { ok: true, action: 'search', query: searchQuery };
  }

  /* 直接入力の解決。index は direct-index.json。
     戻り値：{ action:'word', strong } | { action:'search', query, framePath, shownPath }（検索画面で引く）| 失敗 */
  function resolveDirect(req, index) {
    const toSearch = (q) => ({ ok: true, action: 'search', query: q, framePath: '/ja/search/' + encodeURIComponent(q), shownPath: '/ja/search/' + q, kind: 'search', isSyn: false, direct: true });
    if (req.kind === 'direct-strong') {
      const heads = index.strongs[req.num];
      if (!heads) return fail('direct-no-strong', `${req.strong} は新約に出てこない Strong 番号です。`, '番号を確かめてください（例 G3056）。');
      const d = decideHeads(heads, 'G' + req.num, 'G' + req.num);
      return d.ok && d.action === 'search' ? toSearch('G' + req.num) : d;
    }
    if (req.kind === 'direct-greek') {
      const heads = index.lemmas[req.norm];
      if (heads) {
        const d = decideHeads(heads, req.word, req.word);
        return d.ok && d.action === 'search' ? toSearch(req.word) : d;
      }
      /* 新約の見出し語形でない：活用形として検索画面で引く（候補は検索画面の候補提示と同じもの） */
      return Object.assign(toSearch(req.word), { formLookup: true });
    }
    return fail('direct', '直接入力として読み取れませんでした。', GUIDE_DIRECT);
  }

  /* 日本語の単語（#444）。rev は reverse-ja.json、igsdIndex は igsd/index.json。
     ① 逆引き辞書の見出しの完全一致（検索画面の逆引きタブ _revMatch の①〜②と同じ：aliases・見出し・stemAliases。④の前方一致はしない）
     ② 補完：NTSDB の全見出し語の語義ラベルの完全一致（NFC・前後の空白のみ正規化。語義の選択はしない）
     ③ 補完（#462）：語義ラベルの部分一致。①②の後ろに並べる。照合はラベルだけで、定義文は見ない
     戻り値：{ action:'word', strong, via }（1語）| { choices:[{strong, lemma, via}] }（複数）| 失敗 */
  function resolveJapanese(req, rev, igsdIndex) {
    const q = String(req.word || '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const byStrong = new Map();
    for (const e of igsdIndex) { byStrong.set(e.strong, e); for (const s of e.strongs || []) if (!byStrong.has(s)) byStrong.set(s, e); }
    const out = new Map();
    const push = (strong, via) => { const e = byStrong.get(strong); if (!e) return; if (!out.has(e.strong)) out.set(e.strong, { strong: e.strong, lemma: e.lemma, via: [] }); const o = out.get(e.strong); if (!o.via.includes(via)) o.via.push(via); };
    const hw = (rev && rev.headwords) || {};
    const heads = [];
    let k = q;
    if (rev && rev.aliases && Object.prototype.hasOwnProperty.call(rev.aliases, k) && Object.prototype.hasOwnProperty.call(hw, rev.aliases[k])) k = rev.aliases[k];
    if (Object.prototype.hasOwnProperty.call(hw, k)) heads.push(k);
    if (rev && rev.stemAliases && Object.prototype.hasOwnProperty.call(rev.stemAliases, k)) for (const h of rev.stemAliases[k]) if (Object.prototype.hasOwnProperty.call(hw, h) && !heads.includes(h)) heads.push(h);
    for (const h of heads) for (const p of hw[h]) push(p.strong, 'rev');
    for (const e of igsdIndex) for (const s of e.senses || []) if (String(s.label).normalize('NFC').trim() === q) push(e.strong, 'label');
    /* ③ 語義ラベルの部分一致（#462）。完全一致（①②）の後ろに、見出し語の並び（index 順）で補う。定義文は見ない */
    /* 入力が書名そのもの（章なし）で完全一致が無いときは部分一致を使わない（「ローマ」→「章を付けてください」の従来の案内を保つ） */
    if (out.size || !req.book) for (const e of igsdIndex) for (const s of e.senses || []) if (String(s.label).normalize('NFC').includes(q)) push(e.strong, 'label-part');
    const list = [...out.values()];
    if (!list.length) {
      /* 入力が書名そのもの（章なし）のときは、その旨を案内する（旧約の書名は LXX の理由） */
      if (req.book && !req.book.nt) return fail('lxx', '七十人訳（LXX）の書名です。冊子は新約のみで、LXX は含めません。', '新約の箇所を入れてください（例 ローマ 1:1）。');
      const guide = req.book ? `書名だけでは箇所になりません。章を付けてください（例 ${q} 1）。冊子は1章までです。` : `検索の URL（例 moreskosh.com/ja/search/${q}）なら、本文のグロスの部分一致で引いた冊子を作れます。`;
      return fail('ja-not-found', `「${q}」は逆引き辞書の見出しにも、NTSDB の語義ラベルにもありませんでした。`, guide);
    }
    if (list.length === 1) return { ok: true, action: 'word', strong: list[0].strong, via: list[0].via };
    return { ok: true, choices: list, word: q };
  }

  /* 活用形として引いた検索の結果（search-extract.js）から次の手を決める（#440）
     { choices:[{lemma,n}] }（候補が複数：画面内のボタンで選ばせる）| { lemma }（1つに解決：その見出し語で resolveDirect をやり直す）| 失敗 */
  function afterFormLookup(r, req) {
    if (r.kind === 'search' && r.formChoices) {
      const cands = (r.formCands || []).filter((c) => c && c.lemma);
      if (cands.length) return { ok: true, choices: cands, form: r.query || req.word };
    }
    if (r.formResolve && r.formResolve.lemma) return { ok: true, lemma: r.formResolve.lemma };
    if (r.lxxCount && !(r.nt || []).length) return fail('lxx-only', `「${req.word}」は七十人訳（LXX）にだけ出る語・形です。冊子は新約のみで、LXX は含めません。`, '新約に出る単語を入れてください。');
    return fail('direct-not-found', `「${req.word}」は新約の見出し語・活用形として見つかりませんでした。`, 'つづり（アクセント・気息記号を含む）を確かめるか、検索画面で検索してその URL を貼ってください。');
  }

  /* ───────── 検索のヒット集合 → 冊子の入力（#419 の決定。scripts/build-pattern-samples.cjs と同じ組み立て） ───────── */
  function titleOf(r, req) {
    if (r.kind === 'syntax') return `構文タイプ：${r.syn.label}`;
    let q = r.query || req.query;
    if (r.morph && r.morph.length) q += ' ＋ ' + r.morph.map((m) => `${({ pos: '品詞', case: '格', num: '数', gen: '性', tense: '時制', voice: '態', mood: '法' })[m.axis] || m.axis}${m.neg ? '≠' : '＝'}${m.values.map((v) => v.jp).join('・')}`).join('、');
    if (r.excl && r.excl.length) q += r.excl.map((e) => ' − ' + e.word).join('');
    return q;
  }

  function hitsFromSearch(r, req, ctx) {
    const igsdIndex = ctx.igsdIndex, senseMap = ctx.senseMap;
    if (r.kind === 'search' && r.formChoices) {
      const c = (r.formCands || []).map((x) => x.lemma).filter(Boolean);
      return fail('form-choices', `「${r.query}」は複数の見出し語${c.length ? `（${c.join('・')}）` : ''}の活用形です。どの語として作るかが URL からは決まらないので、冊子にできません。`, '検索画面で候補の見出し語を選んで検索し直し、その URL を貼ってください。');
    }
    const q = r.kind === 'syntax' ? '' : (r.query || req.query || '');
    const japanese = r.kind === 'search' && RE_JA.test(q);
    const words = q.trim().split(/\s+/).filter(Boolean);
    const quoted = /^".*"$/.test(q.trim());
    const allSenses = r.kind === 'search' && !japanese && !quoted && words.length === 1 && !(r.morph && r.morph.length) && !(r.excl && r.excl.length) && !r.rel && (RE_GREEK.test(q) || RE_STRONG.test(q.trim()));

    let gis = r.nt.map((h) => h.gi);
    const notes = [];
    const extra = {};
    let rev = [];
    if (japanese) {
      for (const e of igsdIndex) for (const s of e.senses) if (String(s.label).includes(q)) rev.push(`${e.strong}:${s.id}`);
      const revHeads = new Set(rev.map((x) => x.split(':')[0]));
      const gHeads = new Set(r.nt.map((h) => { const s = senseMap[String(h.gi)]; return s ? s.split(':')[0] : 'X:' + loose(h.lemma); }));
      const gOnly = [...gHeads].filter((k) => !revHeads.has(k)).length;
      extra.revSenses = rev;
      extra.revCount = { senses: rev.length, headwords: revHeads.size };
      notes.push(`日本語の検索語は、①語義ラベルへの照合（NTSDB の全 ${igsdIndex.length.toLocaleString('en-US')} 見出し語の語義ラベルに「${escH(q)}」を含む語義）と、②本文のグロスの部分一致、の両方で引いています。①で当たった語義（${rev.length} 語義・${revHeads.size} 見出し語）を全文で先に載せ、②のグロス部分一致でのみ当たった見出し語（${gOnly} 見出し語）は後ろに補完して、当たった語義を全文にしています。`);
      if (!r.nt.length) notes.push(`本文のグロス部分一致は 0 件です。語義ラベルへの照合で当たった見出し語の項目だけを載せています。本文のヒット（用例）ではないので、用例の行はありません。`);
    }
    if (r.formResolve) {
      const f = r.formResolve;
      extra.formLine = `${gk(f.form)} は ${gk(f.lemma)} の形です`;
      extra.boldGis = r.nt.filter((h) => normForm(h.text) === normForm(f.form)).map((h) => h.gi);
      notes.push(`用例の中で、入力した形（${gk(f.form)}）そのものを太字にしています。見出し語の他の形のヒットは点線の下線で示します。`);
    }
    if (r.rel) {
      const w2 = r.rel.w2Gis.filter((g) => !gis.includes(g));
      gis = [...new Set([...gis, ...r.rel.w2Gis])].sort((a, b) => a - b);
      extra.partnerGis = r.rel.w2Gis;
      extra.pairWords = [r.rel.word1, r.rel.word2];
      notes.push(`語2（${gk(r.rel.word2)}）は近接相手として当たった箇所です：語1（${gk(r.rel.word1)}）のヒットの前後 ${r.rel.dist} 語の窓（節・書をまたぐ）に入っていた語2 のトークンを、語2 のヒットとして項目に立てています（うち、連続フレーズ以外の近接でだけ当たったもの ${w2.length} 語）。連続フレーズの両トークンはどちらもヒットです。`);
      notes.push(`用例の印：太字＝その項目の語、点線の下線＝相手の語（語1の項目では語2、語2の項目では語1）。`);
    }
    if (r.syn) {
      notes.push(`構文タイプ（${escH(r.syn.label)}）は構文解析器の推定です：各トークンの第1候補がこのタイプで、確信度 ${pct(r.syn.confMin)}% 以上のものを載せています。確信度・書物の絞り込みは URL に含まれないため、既定の条件（確信度 ${pct(r.syn.confMin)}% 以上・全書物）で作りました。`);
    }
    if (r.excl && r.excl.length) {
      const e = r.excl[0];
      notes.push(`除外は表面形の完全一致・節単位です：${gk(e.lemma)} を含む節のうち、${gk(e.word)} という表面形そのもの（アクセント込み）を含む節を除いています。`);
    }
    if (!gis.length && !rev.length) {
      if (r.lxxCount) return fail('lxx-only', `ヒットは LXX（七十人訳）の ${num(r.lxxCount)} 語だけで、新約にはありません。冊子は新約のみで、LXX は含めません。`, '新約に当たる検索の URL を貼ってください。');
      return fail('no-hits', 'この検索は新約にヒットがありません。', '検索画面でヒットがあることを確かめてから、その URL を貼ってください。');
    }
    const limit = ctx.maxTokens;
    if (limit && gis.length > limit) {
      return fail('too-many', `ヒットが新約 ${num(gis.length)} 語で、1回の生成の上限（章まで：新約でいちばん長い章 ${ctx.maxChapterRef || ''} の ${num(limit)} 語）を超えています。`, '形態の絞り込み（?tense= など）や2語の関係検索で絞った URL を貼ってください。');
    }
    const heads = new Set(gis.map((g) => { const h = r.nt.find((x) => x.gi === g); const s = senseMap[String(g)]; return s ? s.split(':')[0] : 'X:' + loose(h ? h.lemma : ''); }));
    for (const x of rev) heads.add(x.split(':')[0]);
    if (r.rel) for (const g of r.rel.w2Gis) { const s = senseMap[String(g)]; if (s) heads.add(s.split(':')[0]); }
    const note = r.lxxCount ? `LXX のヒット ${r.lxxCount.toLocaleString('en-US')} 語は除く` : '';
    const urlShown = DISPLAY_HOST + safeDecode(r.kind === 'search' ? (r.finalUrl || req.shownPath) : req.shownPath);
    const hits = { title: `「${titleOf(r, req)}」の検索から`, url: urlShown, note, allSenses: allSenses, ...extra, notes, gis };
    return { ok: true, hits, tokensNT: gis.length, headwords: heads.size };
  }

  return { interpret, hitsFromSearch, titleOf, DISPLAY_HOST, resolveDirect, resolveJapanese, afterFormLookup, normalizeGreek, parseRef };
});
