/**
 * booklet-builder.js — /pdf の冊子（NTSJA）の組版（キュー #438）
 *
 * 組版サンプル（scripts/build-ngsd-pdf-sample.cjs の日本語・範囲モード／--hits モード、#411〜#419・#434・#435 で確定）を
 * そのまま移した、DOM・window に依存しない組み立て部品。ブラウザ（app/pdf/pdf-page.js）と Node（scripts/build-booklet.cjs）で
 * 同じものを使う。HTML の文字列はサンプル生成器と同じ（scripts/check-booklet-parity.cjs がバイト単位で照合する）。
 *
 * 方針（L-0）：データにある語義・件数・定義文・フレーズ・同定をそのまま載せる。語義を選ばない・補わない・言い換えない。
 *   その箇所の語義は sense-map-gi の割り当てのみ。NTSDB に項目のない語は、見出しと本文由来の事実と、あれば同定だけ（静寂）。
 *   LXX の用例は載せない。lemma の note も載せない。
 *
 * 使い方（2段階。plan が要る語義ファイルを示し、呼び出し側が読み込んでから render する）：
 *   const plan = BookletBuilder.plan(opts, D);       // plan.needLemmas：読み込むべき NTSDB の見出し語（Strong）
 *   const out  = BookletBuilder.render(plan, D);     // out.html：冊子の HTML 文書
 *
 * opts：
 *   mode：'range' | 'hits' | 'word'
 *   range：{ book, ch, v1, v2 }（mode 'range'。v1 が null なら章全体）
 *   hits：{ title, url, note, allSenses, notes[], formLine, boldGis[], revSenses[], revCount, pairWords[], gis[] }（mode 'hits'。サンプルの hits.json と同じ形）
 *   word：{ strong, url }（mode 'word'。単語中心形：全語義を全文、用例と形は載せない）
 *   date：生成日（YYYY-MM-DD）
 *   printView：true なら印刷用ビュー（ブラウザで印刷するための追加 CSS：自前配信の書体、柱〈書名・範囲とページ番号〉）を足す。
 *              false（既定）ならサンプル生成器とバイト単位で同じ HTML。
 *   assetBase：printView の書体の URL の前置き（既定 '/'）
 * D（読み込み済みのデータ）：
 *   books（books.json の NT 配列）、igsdIndex（igsd/index.json）、senseMap（igsd/sense-map-gi.json）、
 *   lemma(strong) → igsd/lemmas/<strong>.json、stats（booklet/nt-stats.json）、properNouns（proper-nouns/identifications.json の entries）、
 *   translit(s) → 翻字、
 *   mode 'range'：chTokens（bible_data/nt/<BOOK>/<ch>.json）
 *   mode 'hits'：tokens（ヒットのある章の bible_data トークンを並べたもの。KWIC の節と globalIdx の引き当てに使う）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BookletBuilder = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LINK_HOST = 'moreskosh.com'; // 語ページへのリンク（https://moreskosh.com/ja/word/G…/）
  const LANG = 'ja';
  /* 出典欄の GLAUx の行（ユーザー決定 2026-12-01。文言は指示どおり） */
  const CREDIT_GLAUX = 'LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく';

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const nfc = (s) => String(s).normalize('NFC');
  const num = (n) => Number(n).toLocaleString('en-US');
  const loose = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const verseKey = (t) => `${t.book} ${t.chapter}:${t.verse}`;

  class BookletError extends Error {
    constructor(message) { super(message); this.name = 'BookletError'; }
  }
  const stop = (msg) => { throw new BookletError(msg); };

  /* ───────── ラベル表（品詞は app/ui/app-shell.js の pos、形態は scripts/build-static-pages.cjs の MORPH.ja と同じ） ───────── */
  const POS = { noun: '名詞', adj: '形容詞', verb: '動詞', prep: '前置詞', conj: '接続詞', det: '限定詞', pron: '代名詞', adv: '副詞', ptcl: '添語', num: '数詞', intj: '間投詞' };
  const MORPH = {
    person: { 1: '1人称', 2: '2人称', 3: '3人称' }, number: { singular: '単数', plural: '複数' },
    gender: { masculine: '男性', feminine: '女性', neuter: '中性' },
    case: { nominative: '主格', genitive: '属格', dative: '与格', accusative: '対格', vocative: '呼格' },
    tense: { present: '現在', imperfect: '未完了過去', future: '未来', aorist: 'アオリスト', perfect: '完了', pluperfect: '過去完了' },
    voice: { active: '能動', middle: '中動', passive: '受動' },
    mood: { indicative: '直説法', subjunctive: '接続法', optative: '希求法', imperative: '命令法', infinitive: '不定詞', participle: '分詞' },
    degree: { comparative: '比較級', superlative: '最上級' },
  };
  const MORPH_ORDER = ['mood', 'tense', 'voice', 'person', 'case', 'gender', 'number', 'degree'];
  const morphLabel = (t) => MORPH_ORDER.map((k) => (t[k] && MORPH[k][t[k]]) || '').filter(Boolean).join('・');

  /* 語義ごとの根拠タグ（#415）。低頻度帯（collation: extended）の語義だけに付ける。想定外の値は推測せず停止する。 */
  function tagText(data, s) {
    if (data.collation !== 'extended') return '';
    const L = s.layers;
    const ok = (v) => v === 'attested' || v === 'none';
    if (!L || !ok(L.lxx) || !ok(L.fathers)) stop(`${data.strong} 語義 ${s.id} の layers が想定外：${JSON.stringify(L)}`);
    const lxx = L.lxx === 'attested', fa = L.fathers === 'attested';
    return lxx && fa ? '新約・LXX・使徒教父' : lxx ? '新約・LXX' : fa ? '新約・使徒教父' : '新約のみ';
  }
  const tagHtml = (data, s) => { const t = tagText(data, s); return t ? ` <span class="tg" data-sense="${esc(data.strong)}:${esc(s.id)}">${esc(t)}</span>` : ''; };

  /* ───────── 計画：範囲・ヒットの語を見出し語に寄せ、収録順を決める ───────── */
  function plan(opts, D) {
    const MODE = opts.mode;
    if (!['range', 'hits', 'word'].includes(MODE)) stop('mode が不正：' + MODE);
    const HITS = MODE === 'hits' ? opts.hits : MODE === 'word' ? { allSenses: true } : null;
    const books = D.books;
    const bookByKey = new Map(books.map((b) => [b.key, b]));
    const igsdByStrong = new Map(D.igsdIndex.map((e) => [e.strong, e]));
    const senseMap = D.senseMap;

    let BOOK = null, CH = null, V1 = null, V2 = null, rangeJa = '';
    let rangeTokens = [];
    const byVerse = new Map();
    if (MODE === 'range') {
      ({ book: BOOK, ch: CH } = opts.range);
      CH = Number(CH);
      V1 = opts.range.v1 != null ? Number(opts.range.v1) : null;
      V2 = opts.range.v2 != null ? Number(opts.range.v2) : V1;
      if (!bookByKey.has(BOOK)) stop('書名が不明: ' + BOOK);
      const BOOK_JA = bookByKey.get(BOOK).name;
      rangeJa = V1 == null ? `${BOOK_JA} ${CH}章` : V1 === V2 ? `${BOOK_JA} ${CH}:${V1}` : `${BOOK_JA} ${CH}:${V1}–${V2}`;
      const inRange = (t) => V1 == null || (Number(t.verse) >= V1 && Number(t.verse) <= V2);
      for (const t of D.chTokens) {
        const vk = verseKey(t);
        if (!byVerse.has(vk)) byVerse.set(vk, []);
        byVerse.get(vk).push(t);
      }
      rangeTokens = D.chTokens.filter(inRange);
    } else if (MODE === 'hits') {
      rangeJa = HITS.title;
      const byGi = new Map();
      for (const t of D.tokens) {
        const vk = verseKey(t);
        if (!byVerse.has(vk)) byVerse.set(vk, []);
        byVerse.get(vk).push(t);
        byGi.set(Number(t.globalIdx), t);
      }
      const miss = [];
      rangeTokens = [...new Set(HITS.gis.map(Number))].sort((a, b) => a - b).map((gi) => { const t = byGi.get(gi); if (!t) miss.push(gi); return t; }).filter(Boolean);
      if (miss.length) stop(`本文データに無い globalIdx ${miss.length} 件：${miss.slice(0, 5).join(', ')}`);
    } else {
      const idx = igsdByStrong.get(opts.word.strong);
      if (!idx) stop('NTSDB に無い見出し語：' + opts.word.strong);
      rangeJa = `${nfc(idx.lemma)}（${idx.strong}）`;
    }

    /* キー：NTSDB の割り当てがあれば割り当て元の見出し語の strong、無ければ lemma（アクセント・大文字を無視）。 */
    const entries = new Map();
    for (const t of rangeTokens) {
      const sm = senseMap[String(t.globalIdx)];
      const key = sm ? sm.split(':')[0] : 'X:' + loose(t.lemma);
      if (!entries.has(key)) entries.set(key, { key, ngsd: !!sm, strong: sm ? key : t.strong, strongsX: new Set(), lemmaIds: new Set(), lemma: sm ? nfc(igsdByStrong.get(key).lemma) : nfc(t.lemma), toks: [] });
      const e = entries.get(key);
      if (!sm) { e.strongsX.add(t.strong); e.lemmaIds.add(t.lemmaId); }
      e.toks.push({ t, sense: sm ? sm.split(':')[1] : null });
    }
    if (MODE === 'word') {
      const s = opts.word.strong;
      entries.set(s, { key: s, ngsd: true, strong: s, strongsX: new Set(), lemmaIds: new Set(), lemma: nfc(igsdByStrong.get(s).lemma), toks: [], posClasses: (D.stats.headwordPos || {})[s] || [] });
    }

    let list = [...entries.values()];
    /* #419：語義ラベルへの照合で当たった語義（revSenses）。ヒットのトークンが無い見出し語も項目に立て、逆引きの見出し語を先に並べる */
    const REV = HITS && Array.isArray(HITS.revSenses) ? HITS.revSenses.map((x) => { const [st, sid] = x.split(':'); return { strong: st, sense: String(sid) }; }) : [];
    if (REV.length) {
      for (const r of REV) {
        if (!igsdByStrong.has(r.strong)) stop(`revSenses の見出し語が NTSDB に無い ${r.strong}`);
        if (!entries.has(r.strong)) entries.set(r.strong, { key: r.strong, ngsd: true, strong: r.strong, strongsX: new Set(), lemmaIds: new Set(), lemma: nfc(igsdByStrong.get(r.strong).lemma), toks: [] });
      }
      const isRev = (e) => REV.some((r) => r.strong === e.strong && e.ngsd);
      const all = [...entries.values()];
      const withToks = all.filter((e) => isRev(e) && e.toks.length);
      const noToks = all.filter((e) => isRev(e) && !e.toks.length).sort((a, b) => Number(a.strong.slice(1).replace(/\D.*/, '')) - Number(b.strong.slice(1).replace(/\D.*/, '')) || (a.strong < b.strong ? -1 : 1));
      list = [...withToks, ...noToks, ...all.filter((e) => !isRev(e))];
    }
    const ALL_SENSES = !!(HITS && HITS.allSenses && list.length === 1 && list[0].ngsd);

    return {
      opts, MODE, HITS, REV, ALL_SENSES, NO_HERE: MODE === 'word',
      BOOK, CH, V1, V2, rangeJa, rangeTokens, byVerse, list, bookByKey, igsdByStrong,
      needLemmas: list.filter((e) => e.ngsd).map((e) => e.strong),
    };
  }

  /* ───────── 組版 ───────── */
  function render(P, D) {
    const { HITS, REV, ALL_SENSES, NO_HERE, MODE, CH, rangeJa, rangeTokens, byVerse, list, bookByKey, igsdByStrong } = P;
    const WORD = MODE === 'word';
    const DATE = P.opts.date;
    const translit = D.translit;
    const warnings = [];
    const omitted = { noNgsd: [], noDef: [] };
    const counts = D.stats.counts;

    const revBy = (strong) => REV.filter((r) => r.strong === strong).map((r) => r.sense).sort((a, b) => Number(a) - Number(b));
    const refLabel = (t) => (HITS && !WORD ? `${bookByKey.get(t.book).name} ${t.chapter}:${t.verse}` : `${CH}:${t.verse}`);
    /* 用例ごとの確信度は印字しない（ユーザー決定 2026-12-01、キュー #435） */
    const confOf = () => '';
    const refJa = (r) => { const x = /^(\S+)\s+(.+)$/.exec(r); const b = x && bookByKey.get(x[1]); return b ? `${b.name} ${x[2]}` : r; };

    /* KWIC（その箇所の用例：節の中の語を前後5語で示す） */
    const tokText = (t) => nfc(t.text) + (t.after || '');
    const BOLD_GIS = HITS && Array.isArray(HITS.boldGis) ? new Set(HITS.boldGis.map(Number)) : null;
    function kwic(t) {
      const vs = byVerse.get(verseKey(t));
      const i = vs.indexOf(t);
      const W = 5;
      const a = Math.max(0, i - W), b = Math.min(vs.length, i + W + 1);
      /* #434：pairWords（関係タブの語1・語2）があるとき、窓の中の相手の語のトークンに点線の下線 */
      const PW = HITS && Array.isArray(HITS.pairWords) && HITS.pairWords.length === 2 ? HITS.pairWords.map(loose) : null;
      const partner = PW ? (loose(t.lemma) === PW[0] ? PW[1] : loose(t.lemma) === PW[1] ? PW[0] : null) : null;
      const tt = (u) => (partner && loose(u.lemma) === partner ? `<span class="hl">${esc(tokText(u))}</span>` : esc(tokText(u)));
      const pre = partner ? vs.slice(a, i).map(tt).join(' ') : vs.slice(a, i).map(tokText).join(' ');
      const post = partner ? vs.slice(i + 1, b).map(tt).join(' ') : vs.slice(i + 1, b).map(tokText).join(' ');
      const hitTag = BOLD_GIS && !BOLD_GIS.has(Number(t.globalIdx)) ? 'span class="hl"' : 'b';
      return `${a > 0 ? '… ' : ''}${partner ? pre : esc(pre)} <${hitTag}>${esc(tokText(t))}</${hitTag.split(' ')[0]}> ${partner ? post : esc(post)}${b < vs.length ? ' …' : ''}`.replace(/\s+/g, ' ').trim();
    }
    const hereLi = (t) => `<li${HITS ? ' class="lg"' : ''}><span class="ref">${esc(refLabel(t))}</span>${confOf(t)} <span class="gk" lang="grc">${kwic(t)}</span></li>`;

    /* 固有名詞の同定（proper-nouns/identifications.json。lemmaId grc:G3972 → G3972）。範囲内のトークンが属する同定・役割のみ */
    const loadDraft = (lemmaId) => {
      const m2 = /^grc:(G\d+[a-z]?)$/.exec(lemmaId || '');
      const d = m2 && D.properNouns ? D.properNouns[m2[1]] : null;
      return d && Array.isArray(d.identifications) ? d : null; // 対象外（status: excluded）は同定なし
    };
    function identHtml(e) {
      const out = [];
      for (const lid of e.lemmaIds) {
        const d = loadDraft(lid);
        if (!d) continue;
        const hit = new Map();
        for (const x of e.toks) {
          if (x.t.lemmaId !== lid) continue;
          const ref = verseKey(x.t);
          const ids = d.identifications.filter((i) => (i.refs || []).includes(ref));
          if (ids.length > 1) warnings.push(`複数の同定に該当 ${lid} ${ref}: ${ids.map((i) => i.id).join('・')}（候補をすべて表示）`);
          for (const i of ids) {
            if (!hit.has(i.id)) hit.set(i.id, { ident: i, roles: new Map() });
            for (const r of (i.roles || [])) if ((r.refs || []).includes(ref)) hit.get(i.id).roles.set(r.id, r);
          }
        }
        for (const { ident, roles } of hit.values()) {
          const p = [`<div class="cs"><p class="cl"><span class="lb">${esc(ident.label_ja)}</span></p>`];
          for (const r of roles.values()) {
            p.push(`<p class="rl"><span class="k">役割</span>${esc(r.label_ja)} <span class="cnt">${num(r.count)}回</span> <span class="refs">（${esc((r.refs || []).map(refJa).join('、'))}）</span></p>`);
          }
          const forms = ((ident.variants || {}).ja || []).map((v) => v.form).filter(Boolean);
          if (forms.length) p.push(`<p class="rl"><span class="k">表記</span>${esc(forms.join('、'))}</p>`);
          p.push('</div>');
          out.push(p.join(''));
        }
      }
      return out.join('\n');
    }

    function entryHtml(e) {
      const pos = [...new Set(WORD ? (e.posClasses || []).map((c) => POS[c] || c) : e.toks.map((x) => POS[x.t.class] || x.t.class))].join('・');
      const tr = translit(e.lemma);
      const h = [];
      if (e.ngsd) {
        const idx = igsdByStrong.get(e.strong);
        const data = D.lemma(e.strong);
        if (!data) stop('語義ファイルが読み込まれていない：' + e.strong);
        const strongs = (idx.strongs || [e.strong]).filter((s) => s !== e.strong);
        h.push(`<div class="hw"><span class="gk lemma" lang="grc">${esc(e.lemma)}</span> <span class="tr">${esc(tr)}</span> <span class="meta">${esc(e.strong)}${strongs.length ? `（${esc(strongs.join('・'))} を含む）` : ''}　<span class="nw">${pos ? esc(pos) + '　' : ''}${`新約 ${num(idx.total)}回`}</span></span></div>`);

        /* 中心の語義：範囲モードは番号順。ヒットはヒット件数の多い順（同数は番号順）。全語義は番号順 */
        const hitN = (sid) => e.toks.filter((x) => x.sense === sid).length;
        const revIds = HITS ? revBy(e.strong) : [];
        const central = ALL_SENSES ? data.senses.map((x) => String(x.id))
          : [...new Set([...revIds, ...[...new Set(e.toks.map((x) => x.sense))].sort((a, b) => (HITS ? hitN(b) - hitN(a) : 0) || Number(a) - Number(b))])];
        for (const sid of central) {
          const s = data.senses.find((x) => String(x.id) === sid);
          const cnt = idx.senses.find((x) => String(x.id) === sid).count;
          if (!s.def) omitted.noDef.push(`${e.strong}:${sid}`);
          const here = NO_HERE ? [] : e.toks.filter((x) => x.sense === sid);
          h.push(`<div class="cs"><p class="cl"><span class="sn">${esc(sid)}</span><span class="lb">${esc(s.label)}</span> <span class="cnt">${`新約 ${num(cnt)}回`}</span>${tagHtml(data, s)}</p>` +
            (s.def ? `<p class="df">${esc(s.def)}</p>` : '') +
            (here.length ? `<ul class="here">${here.map((x) => hereLi(x.t)).join('')}</ul>` : '') + '</div>');
        }
        const others = data.senses.filter((s) => !central.includes(String(s.id)));
        if (others.length) {
          h.push(`<p class="ot"><span class="k">${'他の語義'}</span>${others.map((s) => `<span class="o"><span class="sn2">${esc(s.id)}</span>${esc(s.label)} <span class="cnt">${num(idx.senses.find((x) => String(x.id) === String(s.id)).count)}</span>${tagHtml(data, s)}</span>`).join('')}</p>`);
        }
        if (data.idioms && data.idioms.length) {
          h.push(`<div class="id"><span class="k">${'フレーズ'}</span>${data.idioms.map((i) => `<p><span class="gk" lang="grc">${esc(nfc(i.form))}</span>　${esc(i.gloss)}${i.refs && i.refs.length ? ` <span class="refs">（${esc(i.refs.map(refJa).join('、'))}）</span>` : ''}</p>`).join('')}</div>`);
        }
      } else {
        const sx = [...e.strongsX].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
        omitted.noNgsd.push(`${sx.join('+')} ${e.lemma}`);
        const n = sx.reduce((acc, s) => acc + (counts[s + '|' + loose(e.lemma)] || 0), 0);
        h.push(`<div class="hw"><span class="gk lemma" lang="grc">${esc(e.lemma)}</span> <span class="tr">${esc(tr)}</span> <span class="meta">${esc(sx.join('・'))}　${esc(pos)}　${`新約 ${num(n)}回`}</span></div>`);
        h.push(identHtml(e));
        if (!NO_HERE) h.push(`<ul class="here">${e.toks.map((x) => hereLi(x.t)).join('')}</ul>`);
      }
      // 活用形：この範囲に出た形のみ
      const forms = new Map();
      for (const x of e.toks) { const k = nfc(x.t.text) + '\u0000' + morphLabel(x.t); forms.set(k, (forms.get(k) || 0) + 1); }
      const fl = [...forms.entries()].map(([k, n]) => { const [f, l] = k.split('\u0000'); return { f, l, n }; })
        .sort((a, b) => b.n - a.n || (a.f < b.f ? -1 : a.f > b.f ? 1 : a.l < b.l ? -1 : 1));
      if (!NO_HERE && e.toks.length) h.push(`<p class="fm"><span class="k">${HITS ? 'ヒットした形' : 'この箇所の形'}</span>${fl.map((x) => `<span class="o"><span class="gk" lang="grc">${esc(x.f)}</span>${x.l ? ` ${esc(x.l)}` : ''}${x.n > 1 ? ` <span class="cnt">×${x.n}</span>` : ''}</span>`).join('')}</p>`);
      if (e.ngsd) h.push(`<p class="url">${'全語義・用例'}：<a href="https://${LINK_HOST}/${LANG}/word/${esc(e.strong)}/">${LINK_HOST}/${LANG}/word/${esc(e.strong)}</a></p>`);
      return `<article class="en">${h.join('\n')}</article>`;
    }

    const ngsdN = list.filter((e) => e.ngsd).length;
    const body = list.map(entryHtml).join('\n');

    const CREDITS = [
      '語義：NTSDB（New Testament Sense Database、本プロジェクト作成）。語義の確定は Abbott-Smith と用例分析を基礎とし、判断の分かれる箇所では BDAG を参照して照合した。語義ラベルと定義はすべて本プロジェクトの独自記述で、BDAG の本文は含まない。',
      /* ユーザー決定（2026-12-01、#438 の追加指示）：根拠タグ（新約・LXX／新約・使徒教父 等）の判定の出典。組版サンプルには無い行で、
         「サンプルと同一」より優先する。scripts/check-booklet-parity.cjs はこの行だけを差として照合する */
      CREDIT_GLAUX,
      'ギリシャ語本文・形態：SBLGNT（© SBL / Faithlife、CC BY 4.0）／MACULA Greek（© Biblica, Inc.、CC BY 4.0）に基づく派生データ',
      '書体：Noto Serif CJK JP・Noto Serif（SIL Open Font License 1.1）',
    ];

    /* 単語中心形（単語 URL）の冒頭：NTSSV の単語中心形サンプル（docs/samples/ntssv-pdf/logos-g3056）と同じ構成を日本語で */
    const wordIdx = WORD ? igsdByStrong.get(P.opts.word.strong) : null;
    const headDl = WORD
      ? `<dt>見出し語</dt><dd class="q">${esc(nfc(wordIdx.lemma))}・${esc(wordIdx.strong)}</dd>
<dt>出現</dt><dd>新約 ${num(wordIdx.total)}語</dd>`
      : HITS ? `<dt>検索</dt><dd class="q">${esc(HITS.url)}</dd>
<dt>ヒット</dt><dd>新約 ${num(rangeTokens.length)}語${HITS.note ? `（${esc(HITS.note)}）` : ''}${HITS.revCount ? `　語義ラベル一致 ${num(HITS.revCount.senses)}語義（${num(HITS.revCount.headwords)}見出し語）` : ''}</dd>` : `<dt>範囲</dt><dd>${esc(rangeJa)}（${num(rangeTokens.length)}語）</dd>`;
    const howto1 = WORD
      ? '一つの見出し語なので、その語の<b>全語義を全文で</b>、番号・ラベル・新約での件数・定義とともに載せています。語義の後にフレーズを置いています。本文の用例と形はこの単語中心形には載せていません。項目の下のリンク先（語ページ）にあります。'
      : (HITS ? (ALL_SENSES
        ? '検索が一つの見出し語に解決されるので、その語の全語義を全文で載せ、ヒットした用例をそれぞれの語義の下に置いています。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、語義（番号・ラベル・新約での件数・定義・ヒットした用例）、フレーズ、ヒットした形の順です。'
        : '収録順は検索結果の中での初出順（新約の書・章・節の順）。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、ヒットした用例で使われた語義（ヒットの多い順。番号・ラベル・新約での件数・定義・ヒットした用例）、他の語義の一覧（ラベル・件数）、フレーズ、ヒットした形の順に載せています。' + (HITS.allSenses ? '検索が複数の見出し語にまたがるので、全語義を全文にはせず、ヒットした語義だけを全文、他の語義は1行にしています。' : '') + (REV.length ? '語義ラベルに当たった語義は、ヒットした用例の語義より先に全文で載せています。' : ''))
        : '収録順は範囲内での初出順。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、この箇所で使われた語義（番号・ラベル・新約での件数・定義・この箇所の用例）、他の語義の一覧（ラベル・件数）、フレーズ、この箇所に出た形の順に載せています。') + '固有名詞は語義の代わりに、同定データがあるものは同定（その名前が誰・何を指すか。役割・表記を含む）を載せ、データのないものは見出しと用例のみです。他の語義の定義と用例は、項目の末尾のリンク先（語ページ）にあります。';

    const html0 = `<!doctype html>
<html lang="${LANG}">
<head>
<meta charset="utf-8">
<title>${'NTSJA'} — ${esc(rangeJa)}</title>
<style>
@page { size: A4; margin: 16mm 14mm 16mm 14mm; }
/* ギリシャ文字は和文の中でも Noto Serif で組む（和文書体の単調ギリシャ字形に落ちないように） */
@font-face { font-family: "GkSerif"; src: local("Noto Serif"), local("NotoSerif-Regular"); unicode-range: U+0300-036F, U+0370-03FF, U+1F00-1FFF; font-weight: 400; }
@font-face { font-family: "GkSerif"; src: local("Noto Serif Bold"), local("NotoSerif-Bold"); unicode-range: U+0300-036F, U+0370-03FF, U+1F00-1FFF; font-weight: 700; }
:root { --ink: #1a1a1a; --sub: #555; --rule: #bbb; --accent: #2f5d3a; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: var(--ink); background: #fff; font-family: ${'"GkSerif", "Noto Serif CJK JP", "Noto Serif", serif'}; font-size: 8.6pt; line-height: 1.55; }
.gk { font-family: "Noto Serif", "Noto Serif CJK JP", serif; }${''}
b { font-weight: 700; }
header.cv { border-bottom: 0.6pt solid var(--ink); padding-bottom: 3mm; margin-bottom: 4mm; }
header.cv .series { font-size: 8pt; letter-spacing: 0.2em; color: var(--accent); margin: 0; }
header.cv h1 { font-size: 20pt; font-weight: 700; margin: 1mm 0 2mm; letter-spacing: 0.04em; }
header.cv dl { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 0.5mm 4mm; margin: 0; font-size: 8.2pt; }
header.cv dt { color: var(--sub); }
header.cv dd { margin: 0; }${HITS ? `
header.cv dd.q { font-family: "Noto Serif", "Noto Serif CJK JP", serif; word-break: break-all; }` : ''}
h2 { font-size: 9pt; font-weight: 700; color: var(--accent); margin: 0 0 1.5mm; letter-spacing: 0.1em; }
.howto { font-size: 7.4pt; color: var(--sub); border: 0.4pt solid var(--rule); padding: 1.5mm 2.5mm; margin-bottom: 4mm; }
.howto p { margin: 0; }
main { column-count: 2; column-gap: 7mm; column-rule: 0.3pt solid var(--rule); }
.en { break-inside: avoid-column; margin: 0 0 3.2mm; padding-bottom: 2.4mm; border-bottom: 0.3pt solid #ddd; }
.en p { margin: 0; }
.hw { line-height: 1.35; margin-bottom: 0.6mm; }
.hw .lemma { font-size: 12.5pt; font-weight: 700; }
.hw .tr { font-style: italic; color: var(--sub); font-size: 8.4pt; font-family: "Noto Serif", serif; }
.hw .meta { font-size: 7.6pt; color: var(--sub); }
.hw .meta .nw { white-space: nowrap; }
.cs { margin: 1mm 0 1.2mm; }
.cl .sn { display: inline-block; min-width: 3.6mm; height: 3.6mm; line-height: 3.6mm; text-align: center; font-size: 6.8pt; color: #fff; background: var(--accent); border-radius: 0.8mm; margin-right: 1.2mm; vertical-align: 0.3mm; padding: 0 0.6mm; }
.cl .lb { font-weight: 700; font-size: 9.4pt; }
.cnt { font-size: 7pt; color: var(--sub); }
.df { margin-top: 0.4mm !important; text-align: justify; }
.rl { font-size: 7.8pt; margin-top: 0.6mm !important; }
.rl .refs { color: var(--sub); font-size: 7pt; }
ul.here { list-style: none; margin: 0.6mm 0 0; padding: 0; }
ul.here li { font-size: 8.6pt; line-height: 1.45; padding-left: 7mm; text-indent: -7mm; }
${HITS ? `/* --hits：1項目や1語義が1段に収まらないこと（単一見出し語の全語義、用例の多い語義など）があるので、段をまたげるようにする。
   語義名の直後と、用例1行の途中では改段しない */
.en, .cs { break-inside: auto; }${NO_HERE ? '\n.cs, .id { break-inside: avoid-column; }\nmain { column-count: 1; }' : ''}
.cl, .df { break-after: avoid-column; }
ul.here li { break-inside: avoid-column; }
ul.here li.lg { padding-left: 0; text-indent: 0; }
ul.here li.lg .ref { width: auto; margin-right: 1.4mm; }
.cf { font-size: 6.8pt; color: var(--sub); margin-right: 1.4mm; }
.hl { text-decoration: underline dotted; text-decoration-thickness: 0.3pt; text-underline-offset: 0.5mm; }
header.cv p.fline { margin: 2mm 0 0; font-size: 9.4pt; }
.howto.hn { background: #f6f6f1; }
.howto.hn p + p { margin-top: 1mm; }
` : ''}ul.here .ref { display: inline-block; width: 7mm; text-indent: 0; font-size: 7pt; color: var(--accent); font-family: "Noto Serif CJK JP", serif; }
.k { display: inline-block; font-size: 6.8pt; color: var(--sub); border: 0.3pt solid var(--rule); border-radius: 0.8mm; padding: 0 1mm; margin-right: 1.4mm; line-height: 1.5; }
.ot, .fm { font-size: 7.8pt; margin-top: 0.8mm !important; }
.ot .o, .fm .o { margin-right: 2.4mm; }
.ot .o::after, .fm .o::after { content: ""; }
/* 行末の最後の項目の右マージンが枠の外に出て、横幅（スクロール幅）に数えられるのを防ぐ（縮小印刷の原因になりうる） */
.ot .o:last-child, .fm .o:last-child { margin-right: 0; }
/* 行末がタグ（インラインブロック）で終わる項目の右マージンも枠外に出うる。余白だけなので横方向をクリップして、スクロール幅に数えさせない */
.ot, .fm { overflow-x: clip; }
.sn2 { font-size: 6.8pt; color: var(--accent); margin-right: 0.6mm; }
.id { font-size: 7.8pt; margin-top: 0.8mm; }
.id p { padding-left: 2mm; }
.id .refs { color: var(--sub); font-size: 7pt; }
.url { font-size: 6.6pt; color: var(--sub); margin-top: 0.8mm !important; font-family: "Noto Serif", serif; word-break: break-all; }
.url a { color: var(--accent); text-decoration: underline; text-decoration-thickness: 0.2pt; }
.tg { display: inline-block; font-size: 6.2pt; line-height: 1.4; color: var(--accent); border: 0.3pt solid var(--accent); border-radius: 0.8mm; padding: 0 0.9mm; margin-left: 0.8mm; vertical-align: 0.2mm; white-space: nowrap; }
footer.cr { margin-top: 5mm; border-top: 0.6pt solid var(--ink); padding-top: 2mm; font-size: 7pt; color: #333; break-inside: avoid; }
footer.cr h2 { font-size: 7.6pt; }
footer.cr ul { margin: 0; padding-left: 4mm; }
</style>
</head>
<body>
<header class="cv">
<p class="series">${`NTSJA　${WORD ? '単語中心形' : HITS ? '検索から' : '箇所中心形'}`}</p>
<h1>${esc(rangeJa)}</h1>
<dl>
${headDl}
<dt>収録見出し語</dt><dd>${num(list.length)}（うち NTSDB 収録 ${num(ngsdN)}）</dd>
<dt>生成日</dt><dd>${esc(DATE)}</dd>
<dt>語義</dt><dd>NTSDB（New Testament Sense Database）</dd>
</dl>${HITS && HITS.formLine ? `\n<p class="fline">${HITS.formLine}</p>` : ''}
</header>
${HITS && HITS.notes && HITS.notes.length ? `<div class="howto hn">\n${HITS.notes.map((n) => `<p>${n}</p>`).join('\n')}\n</div>\n` : ''}<div class="howto">
${`<p>${howto1}</p>
<p>語義の右のタグは、その語義の裏づけの範囲です。<b>新約のみ</b>：LXX・使徒教父に用例がなく、新約の用例のみに基づく。<b>新約・LXX</b>：新約の全用例から立て、LXX の用例で裏づけを確認した。<b>新約・使徒教父</b>：同、使徒教父の用例で確認した。<b>新約・LXX・使徒教父</b>：同、LXX と使徒教父の両方で確認した。タグのない語義は、辞書との照合を経て新約の全用例に割り当てたものです。</p>`}
</div>
<main>
${body}
</main>
<footer class="cr">
<h2>${'出典'}</h2>
<ul>
${CREDITS.map((c) => `<li>${esc(c)}</li>`).join('\n')}
</ul>
</footer>
</body>
</html>
`;

    const html = P.opts.printView ? withPrintView(html0, `NTSJA　${rangeJa}`, P.opts.assetBase || '/') : html0;
    return {
      html, title: `NTSJA — ${rangeJa}`, rangeJa,
      stats: { tokens: rangeTokens.length, headwords: list.length, ngsd: ngsdN },
      warnings, omitted,
    };
  }

  /* ───────── 印刷用ビュー（ブラウザの印刷で PDF にするための追加） ─────────
     サンプルは Playwright の page.pdf() で、書体はその環境の Noto Serif CJK JP・Noto Serif、柱（下）は footerTemplate。
     ブラウザの印刷では同じものが無いので、
       (1) 書体：自前配信の Noto Serif JP（assets/fonts/fonts.css）と Noto Serif（assets/fonts/notoserif/、ギリシャ文字・翻字）を
           同じ名前の書体の後ろ（ローカルに無いとき）に足す。ギリシャ文字の GkSerif にも url() を足す。
       (2) 柱：CSS の @page の余白ボックス（左下に「NTSJA　範囲」、右下に「ページ / 総ページ」）。サンプルの footerTemplate と同じ位置・大きさ。
     本文の組版（段組・字の大きさ・余白）は変えない。 */
  function withPrintView(html, footerLeft, base) {
    const F = base + 'assets/fonts/notoserif/';
    const cssStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    const extra = `
/* ── 印刷用ビュー（/pdf、キュー #438）：書体の自前配信と柱。組版は上と同じ ── */
@font-face { font-family: "GkSerif"; src: local("Noto Serif"), local("NotoSerif-Regular"), url("${F}NotoSerif-Regular.woff2") format("woff2"); unicode-range: U+0300-036F, U+0370-03FF, U+1F00-1FFF; font-weight: 400; }
@font-face { font-family: "GkSerif"; src: local("Noto Serif Bold"), local("NotoSerif-Bold"), url("${F}NotoSerif-Bold.woff2") format("woff2"); unicode-range: U+0300-036F, U+0370-03FF, U+1F00-1FFF; font-weight: 700; }
@font-face { font-family: "Noto Serif"; src: local("Noto Serif"), local("NotoSerif-Regular"), url("${F}NotoSerif-Regular.woff2") format("woff2"); font-weight: 400; font-style: normal; }
@font-face { font-family: "Noto Serif"; src: local("Noto Serif Bold"), local("NotoSerif-Bold"), url("${F}NotoSerif-Bold.woff2") format("woff2"); font-weight: 700; font-style: normal; }
@font-face { font-family: "Noto Serif"; src: local("Noto Serif Italic"), local("NotoSerif-Italic"), url("${F}NotoSerif-Italic.woff2") format("woff2"); font-weight: 400; font-style: italic; }
@page {
  @bottom-left { content: ${cssStr(footerLeft)}; font-size: 7pt; color: #666; font-family: "Noto Serif CJK JP", "Noto Serif JP", serif; vertical-align: middle; }
  @bottom-right { content: counter(page) " / " counter(pages); font-size: 7pt; color: #666; font-family: "Noto Serif CJK JP", "Noto Serif JP", serif; vertical-align: middle; }
}
@media screen {
  html { background: #e9e9e4; }
  body { width: 210mm; min-height: 297mm; margin: 6mm auto; padding: 16mm 14mm; box-shadow: 0 0 0 0.3mm #ccc; }
}
`;
    return html
      .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<link rel="stylesheet" href="${base}assets/fonts/fonts.css">`)
      .replace(/"Noto Serif CJK JP"/g, '"Noto Serif CJK JP", "Noto Serif JP"')
      .replace('</style>', extra + '</style>');
  }

  return { plan, render, loose, BookletError, LINK_HOST, POS, withPrintView, CREDIT_GLAUX };
});
