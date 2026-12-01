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

  const GUIDE_FORMS = '直接入力：ギリシャ語の単語1語（例 λόγος・φιλῶν）、Strong 番号（例 G3056・3056）。受け付ける URL：箇所（例 moreskosh.com/ROM/1・moreskosh.com/ROM/1/1）、単語（例 moreskosh.com/ja/word/G3056/）、検索（例 moreskosh.com/ja/search/羊飼い・moreskosh.com/ja/search/G4412）。';
  const fail = (code, reason, guide) => ({ ok: false, code, reason, guide: guide || '' });

  function safeDecode(s) { try { return decodeURIComponent(s); } catch (_) { return s; } }

  /* ───────── URL の解釈 ───────── */
  function interpret(input, ctx) {
    const raw = String(input || '').trim();
    if (!raw) return fail('empty', 'URL・単語・Strong 番号が入力されていません。', GUIDE_FORMS);
    const direct = classifyDirect(raw);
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
  const GUIDE_DIRECT = '直接入力できるのは、ギリシャ語の単語1語（見出し語形・活用形）と Strong 番号（G3056・3056）だけです。関係・構文・除外・形態などの条件は、検索画面で検索してその URL を貼ってください。';

  /* URL でない入力を、単語・番号として読む。URL らしいもの（/ や . を含む）は null（URL として解釈を続ける） */
  function classifyDirect(raw) {
    const t = raw.normalize('NFC').trim();
    const m = /^[Gg]?(\d{1,5})([a-zA-Z]?)$/.exec(t);
    if (m) return { ok: true, kind: 'direct-strong', input: t, num: String(Number(m[1])), strong: 'G' + Number(m[1]) + m[2].toLowerCase() };
    if (RE_GREEK_WORD.test(t)) return { ok: true, kind: 'direct-greek', input: t, word: t, norm: normalizeGreek(t) };
    if (/[\/.]/.test(t) && !/\s/.test(t)) return null;
    if (RE_GREEK.test(t) && /\s/.test(t)) return fail('direct-multi', '直接入力は単語1語だけです（2語以上の関係・フレーズの検索は URL から）。', GUIDE_DIRECT);
    return fail('direct-other', `「${t}」は単語（ギリシャ語）・Strong 番号・URL のいずれとしても読み取れませんでした。`, GUIDE_DIRECT);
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

  return { interpret, hitsFromSearch, titleOf, DISPLAY_HOST, resolveDirect, afterFormLookup, normalizeGreek };
});
