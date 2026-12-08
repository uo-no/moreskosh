/*
 * compare-data.js — 説教ビルダー比較表示 Phase A（/prep/compare、キュー #543）のデータ部。
 *
 * DOM・window に依存しない（ブラウザでは window.CompareData、Node では module.exports）。
 * ここに置くのは「箇所の解析」「辞書カードの組み立て」だけ。取得（fetch）と描画は compare-page.js。
 *
 * 辞書カードの規則（凍結仕様 #543）：
 *   - トークン1つ＝カード1枚、本文順。同じ lemma が何度出ても用例ごとに分ける（割り当ては用例ごとに違う）。
 *   - 語義は sense-map（キー＝bible_data の verseId、値＝「G1401:1」＝Strong＋語義 ID）で引き、
 *     ラベルと定義は lemmas/<Strong>.json の senses から引く。新しい照合はしない（引くだけ）。
 *   - 割り当てのない語もカードを空にしない：
 *       ① 固有名詞（class=noun・type=proper）は proper-nouns の同定のうち、その節を refs に含むものだけ＋gloss
 *          （その節を含む同定が無ければ同定は出さない。どの人物かをこちらで決めない＝L-0）
 *       ② それ以外は bible_data の gloss＋形態だけ（淡い扱い）
 */
(function (root) {
  'use strict';

  /* 並べられる訳（既存5訳）。label は画面の見出し、short は列の見出し */
  const TRANSLATIONS = [
    { code: 'JA1955', label: '口語訳', short: '口語訳' },
    { code: 'BUN', label: '文語訳', short: '文語訳' },
    { code: 'WEB', label: 'WEB（英語）', short: 'WEB' },
    { code: 'KARLXII1873', label: 'Karl XII 1873（スウェーデン語）', short: 'Karl XII' },
    { code: 'RVR1909', label: 'RVR1909（スペイン語）', short: 'RVR1909' },
  ];
  const TR_CODES = TRANSLATIONS.map((t) => t.code);
  const MAX_TRANSLATIONS = 3;

  /* 形態の日本語ラベル（PDF 冊子 app/pdf/booklet-builder.js の POS・MORPH、scripts/build-static-pages.cjs の MORPH.ja と同じ表）。
     値の取り出しは morph-decoder.js の decodeMorph（形態デコードの正準）に任せ、ここでは名前を日本語に置き換えるだけ */
  const POS_JA = { noun: '名詞', adj: '形容詞', verb: '動詞', prep: '前置詞', conj: '接続詞', det: '限定詞', pron: '代名詞', adv: '副詞', ptcl: '添語', num: '数詞', intj: '間投詞' };
  const MORPH_JA = {
    person: { 1: '1人称', 2: '2人称', 3: '3人称' }, number: { singular: '単数', plural: '複数' },
    gender: { masculine: '男性', feminine: '女性', neuter: '中性' },
    case: { nominative: '主格', genitive: '属格', dative: '与格', accusative: '対格', vocative: '呼格' },
    tense: { present: '現在', imperfect: '未完了過去', future: '未来', aorist: 'アオリスト', perfect: '完了', pluperfect: '過去完了' },
    voice: { active: '能動', middle: '中動', passive: '受動' },
    mood: { indicative: '直説法', subjunctive: '接続法', optative: '希求法', imperative: '命令法', infinitive: '不定詞', participle: '分詞' },
  };
  const MORPH_ORDER = ['mood', 'tense', 'voice', 'person', 'case', 'gender', 'number'];
  /* token：bible_data トークン、decoded：decodeMorph(token) の結果 */
  function morphLabelJa(token, decoded) {
    const d = decoded || {};
    const parts = [POS_JA[token && token.class] || ''];
    for (const k of MORPH_ORDER) parts.push((d[k] && MORPH_JA[k][d[k]]) || '');
    return parts.filter(Boolean).join('・');
  }

  /* ?ref=ROM.1.1-7 ／ ROM.1.5 ／ ROM.1（章全体）。書名コードは bible_data/nt のディレクトリ名。
     books は books.json の NT 配列（{ key, chapters }）。読めないものは null（静寂）。 */
  function parseRef(s, books) {
    const m = String(s || '').trim().match(/^([1-3]?[A-Z]{2,3})\.(\d+)(?:\.(\d+)(?:-(\d+))?)?$/i);
    if (!m) return null;
    const key = m[1].toUpperCase();
    const book = (books || []).find((b) => b.key === key);
    if (!book) return null;
    const ch = Number(m[2]);
    if (!(ch >= 1 && ch <= Number(book.chapters))) return null;
    const from = m[3] != null ? Number(m[3]) : 1;
    const to = m[4] != null ? Number(m[4]) : (m[3] != null ? from : Infinity);
    if (!(from >= 1) || !(to >= from)) return null;
    return { book: key, ch, from, to };
  }

  function formatRef(r) {
    if (!r) return '';
    if (r.from === r.to) return `${r.book}.${r.ch}.${r.from}`;
    return `${r.book}.${r.ch}.${r.from}-${r.to}`;
  }

  /* 章のトークン（bible_data）から節番号の一覧（数値・昇順）。chapter/verse/tokenIndex は文字列なので数に直す */
  function verseNumbers(tokens) {
    const set = new Set();
    for (const t of tokens || []) set.add(Number(t.verse));
    return [...set].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  }

  /* 範囲を章の実在する節に収める（to=Infinity は章末まで） */
  function clampRange(r, verses) {
    if (!r || !verses || !verses.length) return r;
    const last = verses[verses.length - 1];
    const from = Math.min(Math.max(1, r.from), last);
    const to = Math.min(r.to === Infinity ? last : r.to, last);
    return Object.assign({}, r, { from, to: Math.max(from, to) });
  }

  /* 前後の範囲（同じ長さ）。章をまたぐときは needChapter を返し、呼び出し側が章の節数を確かめてから決める */
  function shiftRange(r, dir, lastVerse, chapters) {
    const len = r.to - r.from + 1;
    if (dir > 0) {
      if (r.to < lastVerse) return Object.assign({}, r, { from: r.to + 1, to: Math.min(r.to + len, lastVerse) });
      if (r.ch < chapters) return Object.assign({}, r, { ch: r.ch + 1, from: 1, to: len });
      return null;
    }
    if (r.from > 1) return Object.assign({}, r, { from: Math.max(1, r.from - len), to: r.from - 1 });
    if (r.ch > 1) return Object.assign({}, r, { ch: r.ch - 1, from: -len, to: -1, fromEnd: true });
    return null;
  }

  /* 「G2822:1」→ { strong:'G2822', id:'1' } */
  function parseSenseValue(v) {
    const m = String(v || '').match(/^(G\d+[a-z]?):(.+)$/);
    return m ? { strong: m[1], id: m[2] } : null;
  }

  /* strong-alias.json（{ alias: canonical } か { aliases: {...} }）で正規の番号へ */
  function canonicalStrong(strong, alias) {
    if (!strong) return '';
    const a = alias && (alias.aliases || alias);
    return (a && typeof a[strong] === 'string') ? a[strong] : strong;
  }

  function isProperNoun(t) {
    return t && t.class === 'noun' && t.type === 'proper';
  }

  /* 節の参照（proper-nouns の refs と同じ形「ROM 1:1」） */
  function verseRefText(t) {
    return `${t.book} ${Number(t.chapter)}:${Number(t.verse)}`;
  }

  /*
   * カードの組み立て。
   *   tokens：1節分の bible_data トークン（本文順）
   *   senseMap：sense-map.json（verseId → 'G…:id'）。null なら割り当てなし扱い
   *   lemmaOf(strong) → lemmas/<strong>.json の中身 か null
   *   properNouns：identifications.json の entries（strong → { identifications:[...] }）か null
   *   alias：strong-alias.json か null
   *   morphTextOf(token) → 形態の日本語ラベル（morphLabelJa）か ''
   * 戻り値：[{ vid, tokenId, text, lemma, strong, morph, morphText, gloss, kind, sense, proper, linkStrong }]
   */
  function buildCards(tokens, { senseMap, lemmaOf, properNouns, alias, morphTextOf } = {}) {
    const out = [];
    for (const t of tokens || []) {
      const card = {
        vid: t.verseId,
        tokenId: String(t.tokenId),
        verse: Number(t.verse),
        text: t.text || '',
        lemma: t.lemma || '',
        strong: t.strong || '',
        morph: t.morph || '',
        morphText: morphTextOf ? (morphTextOf(t) || '') : '',
        gloss: t.gloss || '',
        kind: 'plain',
        sense: null,
        proper: null,
        linkStrong: '',
      };
      const sv = senseMap ? parseSenseValue(senseMap[t.verseId]) : null;
      if (sv) {
        const lem = lemmaOf ? lemmaOf(sv.strong) : null;
        const s = lem && Array.isArray(lem.senses) ? lem.senses.find((x) => String(x.id) === String(sv.id)) : null;
        if (s) {
          card.kind = 'sense';
          card.sense = { strong: sv.strong, id: String(s.id), label: s.label || '', def: s.def || '' };
          card.linkStrong = sv.strong;
        }
      }
      if (card.kind !== 'sense') {
        const cs = canonicalStrong(t.strong, alias);
        if (lemmaOf && lemmaOf(cs)) card.linkStrong = cs;
        if (isProperNoun(t)) {
          card.kind = 'proper';
          const ent = properNouns ? (properNouns[cs] || properNouns[t.strong]) : null;
          const ref = verseRefText(t);
          const ids = ent && Array.isArray(ent.identifications)
            ? ent.identifications.filter((x) => Array.isArray(x.refs) && x.refs.includes(ref)).map((x) => x.label_ja).filter(Boolean)
            : [];
          card.proper = ids;
        }
      }
      out.push(card);
    }
    return out;
  }

  /* そのカード群が必要とする lemma の番号（sense-map の値の Strong と、割り当てのない語の正規 Strong） */
  function lemmaStrongsFor(tokens, senseMap, alias) {
    const set = new Set();
    for (const t of tokens || []) {
      const sv = senseMap ? parseSenseValue(senseMap[t.verseId]) : null;
      if (sv) set.add(sv.strong);
      else if (t.strong) set.add(canonicalStrong(t.strong, alias));
    }
    return [...set];
  }

  /*
   * 底本の違い（#545）：SBLGNT と NA28 の読みの違い。本人が全件判定済みのデータ（na28-judgments.json）を、そのまま並べる。
   *   loc は "6:25"（章:節）か "22:19-20"（章:節-節）。範囲 r（{ book, ch, from, to }）と重なる項目だけを節順に返す。
   *   評価・要約・言い換えはここでも画面でも作らない（読みと本人の一言を、データのまま渡す）。
   */
  function parseNa28Loc(loc) {
    const m = String(loc || '').match(/^(\d+):(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    const from = Number(m[2]);
    return { ch: Number(m[1]), from, to: m[3] != null ? Number(m[3]) : from };
  }
  function na28ForRange(data, r) {
    const items = data && Array.isArray(data.items) ? data.items : [];
    if (!r) return [];
    const out = [];
    for (const it of items) {
      if (it.book !== r.book) continue;
      const l = parseNa28Loc(it.loc);
      if (!l || l.ch !== r.ch || l.to < r.from || l.from > r.to) continue;
      out.push(Object.assign({ verseFrom: l.from, verseTo: l.to }, it));
    }
    return out.sort((a, b) => a.verseFrom - b.verseFrom);
  }

  /*
   * 著者プロファイル（#548）：sense-by-author.json（sense-map の割り当てを著者別に数えた既存データ）を引くだけ。
   * 解釈・評価はしない（数と分布だけを返す）。
   *   authorOfBook(data, book) → meta.groups の1件 か null
   *   authorSummary(data, authorId) → { total（その著者の全件数）, lemmas（その著者が使う見出し語数） }
   *   senseByAuthor(data, strong, senseId) → [{ id, label, count }]（meta.groups の順。0 件の著者も 0 で返す）か null
   */
  function authorOfBook(data, book) {
    const gs = data && data.meta && Array.isArray(data.meta.groups) ? data.meta.groups : [];
    return gs.find((g) => Array.isArray(g.books) && g.books.includes(book)) || null;
  }
  function authorSummary(data, authorId) {
    let total = 0, lemmas = 0;
    const L = (data && data.lemmas) || {};
    for (const k of Object.keys(L)) {
      let n = 0;
      const ss = L[k].senses || {};
      for (const sid of Object.keys(ss)) n += Number(ss[sid][authorId] || 0);
      total += n;
      if (n > 0) lemmas++;
    }
    return { total, lemmas };
  }
  function senseByAuthor(data, strong, senseId) {
    const gs = data && data.meta && Array.isArray(data.meta.groups) ? data.meta.groups : [];
    const ent = data && data.lemmas ? data.lemmas[strong] : null;
    const row = ent && ent.senses ? ent.senses[String(senseId)] : null;
    if (!row) return null;
    return gs.map((g) => ({ id: g.id, label: g.label, count: Number(row[g.id] || 0) }));
  }

  /* 語別の共起分布（#549）。data＝cooccurrence.json（キー＝bible_data の strong そのまま）。
     相手のラベルは igsd/index.json の語義ラベル（表示言語に追随）。語義を1つに選ばず、その見出し語の語義ラベルを全部並べる（L-0）。 */
  const LABEL_FIELD = { ja: 'label', en: 'label_en', es: 'label_es', sv: 'label_sv' };
  function indexByStrong(index) {
    const m = new Map();
    for (const e of Array.isArray(index) ? index : []) {
      for (const s of (Array.isArray(e.strongs) && e.strongs.length ? e.strongs : [e.strong])) if (!m.has(s)) m.set(s, e);
    }
    return m;
  }
  function senseLabelsOf(entry, lang) {
    if (!entry || !Array.isArray(entry.senses)) return [];
    const f = LABEL_FIELD[lang] || 'label';
    const out = [];
    for (const s of entry.senses) { const l = s[f] || s.label || ''; if (l && !out.includes(l)) out.push(l); }
    return out;
  }
  function coocFor(data, strong, { limit = 8, indexMap = null, alias = null, lang = 'ja' } = {}) {
    const ent = data && strong ? data[strong] : null;
    if (!ent) return null;
    const pairs = (ent.pairs || []).slice(0, limit).map(([s, n]) => {
      const ie = indexMap ? (indexMap.get(s) || indexMap.get(canonicalStrong(s, alias))) : null;
      const pe = data[s];
      return { strong: s, count: Number(n), lemma: (pe && pe.lemma) || (ie && ie.lemma) || '', labels: senseLabelsOf(ie, lang) };
    });
    return { lemma: ent.lemma || '', total: Number(ent.total), pairs };
  }

  /* 自分の訳文（#550）：利用者が貼った本文を節ごとに分ける。
     1節＝1行で行頭に節番号（半角数字）。番号の後ろの区切り（空白・「.」・「:」）は吸収する。
     行頭の番号が取れない行は直前の節の続き（改行を保って足す）。範囲（verses）にない節は取り込まない（その続きの行も）。
     最初の番号より前の行は付け先がないので取り込まない。本文の中身には手を入れない（前後の空白だけ落とす）。 */
  function parseMyText(text, verses) {
    const inRange = new Set((verses || []).map(Number));
    const byVerse = {};
    const outOfRange = [];
    let cur = null;        /* 今の行が続く先の節（範囲外なら -1） */
    let orphan = 0;
    for (const raw of String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const m = line.match(/^(\d+)[\s.:]*(.*)$/);
      if (m) {
        const v = Number(m[1]);
        if (inRange.has(v)) {
          cur = v;
          byVerse[v] = byVerse[v] ? byVerse[v] + '\n' + m[2] : m[2];
        } else {
          cur = -1;
          if (!outOfRange.includes(v)) outOfRange.push(v);
        }
        continue;
      }
      if (cur === null) { orphan++; continue; }
      if (cur === -1) continue;
      byVerse[cur] = byVerse[cur] ? byVerse[cur] + '\n' + line : line;
    }
    for (const k of Object.keys(byVerse)) if (!byVerse[k]) delete byVerse[k];
    return { byVerse, outOfRange, orphan };
  }

  /* 構文パターンの分布（#551）。data＝syntax-patterns.json（scripts/build-syntax-patterns.cjs の生成物。キー＝bible_data の strong）。
     ここは表示用の名前の置き換えと割合の計算だけ（数はデータのまま。評価・解釈の文は作らない）。
     確定層（bible_data の値を数えたもの）と候補層（SyntaxAnalyzer の候補を数えたもの）は、呼び出し側で別のブロックに出す。 */
  const SYN_ROLE_JA = { s: '主語', o: '目的語', io: '間接目的語', o2: '第二目的語', p: '述語', v: '動詞', vc: '連結動詞', aux: '助動詞', adv: '副詞的要素' };
  /* 補語の項の形（生成側の argForm の値）→ 表示名。前置詞句は「前置詞の見出し語＋格」 */
  function synArgLabelJa(form) {
    const f = String(form || '');
    if (f.startsWith('pp:')) {
      const [prep, cs] = f.slice(3).split('+');
      return `${prep}＋${MORPH_JA.case[cs] || '格不明'}`;
    }
    return ({ zero: '明示されない項', inf: '不定詞', ptc: '分詞', cl: '節', other: 'その他' })[f] || MORPH_JA.case[f] || f;
  }
  /* 補語パターンの署名（"accusative|dative" 等、項は A1・A2 の順）→「対格・与格」。"none" は補語の項なし */
  function synSigLabelJa(sig) {
    if (sig === 'none') return '補語なし';
    return String(sig || '').split('|').map(synArgLabelJa).join('・');
  }
  /* 前置詞支配のキー（"εἰς|accusative"）→「εἰς＋対格」 */
  function synPrepLabelJa(key) {
    const [prep, cs] = String(key || '').split('|');
    return `${prep}＋${MORPH_JA.case[cs] || '格不明'}`;
  }
  /* 割合（0.1% 単位）。母数 0 は ''（静寂） */
  function pct(n, d) {
    return d > 0 ? `${(Math.round((n / d) * 1000) / 10).toFixed(1)}%` : '';
  }
  /* { 値: 件数 } を件数順の [{ key, label, count }] に。label は MORPH_JA の該当表（無ければ値のまま） */
  function synDist(obj, table) {
    return Object.entries(obj || {}).map(([k, n]) => ({ key: k, label: (table && table[k]) || k, count: Number(n) }))
      .sort((a, b) => b.count - a.count);
  }
  /* 候補 id → ラベル（表示言語。無ければ日本語） */
  function synCandLabel(data, id, lang) {
    const L = data && data.meta && data.meta.candLabels ? data.meta.candLabels[id] : null;
    if (!L) return id;
    return (lang && lang !== 'ja' && L[lang]) || L.ja || id;
  }
  function syntaxFor(data, strong) {
    return data && data.words && strong ? (data.words[strong] || null) : null;
  }

  /* 意味領域の分布（#557）。data＝sense-domains.json（scripts/build-sense-domains.cjs の生成物。SDGNT 由来・CC BY-SA 4.0）。
     senses の値は [いちばん細かい領域コード, Louw-Nida 番号]。上位領域はコードの先頭3桁。結合はコードだけで行い、ln は表示用の参照番号。
     ここは引き当てと並べ替えだけ（どの語義かを選び直さない。割り当てのない語義は null を返して静寂にする）。 */
  function domainFor(data, senseId) {
    const row = data && data.senses ? data.senses[senseId] : null;
    if (!row || !data.domains) return null;
    const code = String(row[0] || '');
    const top = data.domains[code.slice(0, 3)];
    if (!top) return null;
    const sub = code.length > 3 ? data.domains[code] : null;
    /* ln は正本の値のまま。表示はLouw-Nida の節番号（"12.9"）の部分だけ（"12.9{N:001}" の生マーカーは出さない。実データで3件） */
    const lnRaw = String(row[1] || '');
    return {
      code,
      ln: (lnRaw.match(/^\d+\.\d+/) || [''])[0],
      lnRaw,
      top: { code: code.slice(0, 3), en: top[0], ja: top[1] },
      sub: sub ? { code, en: sub[0], ja: sub[1] } : null,
    };
  }
  /* 領域コード → 語義ID の一覧（sense-domains.json の並び＝Strong 番号・語義番号の順のまま）。data ごとに1回だけ作る */
  const _domIdx = new WeakMap();
  function domainIndex(data) {
    if (!data || !data.senses) return new Map();
    if (_domIdx.has(data)) return _domIdx.get(data);
    const byCode = new Map();
    const byStrong = new Map();
    for (const [id, row] of Object.entries(data.senses)) {
      const c = String(row[0]);
      if (!byCode.has(c)) byCode.set(c, []);
      byCode.get(c).push(id);
      const st = id.slice(0, id.lastIndexOf(':'));
      if (!byStrong.has(st)) byStrong.set(st, []);
      byStrong.get(st).push(id);
    }
    const idx = { byCode, byStrong };
    _domIdx.set(data, idx);
    return idx;
  }
  /* 同じ領域の他の語義。total＝自分を除いた総件数、ids＝先頭 limit 件 */
  function sameDomainSenses(data, senseId, limit) {
    const d = domainFor(data, senseId);
    if (!d) return null;
    const all = (domainIndex(data).byCode.get(d.code) || []).filter((x) => x !== senseId);
    return { total: all.length, ids: all.slice(0, limit) };
  }
  /* 同じ語（Strong）の他の語義のうち、領域の割り当てがあるもの */
  function otherSensesOfWord(data, senseId) {
    const st = String(senseId).slice(0, String(senseId).lastIndexOf(':'));
    return (domainIndex(data).byStrong.get(st) || []).filter((x) => x !== senseId).map((id) => ({ id, num: id.slice(id.lastIndexOf(':') + 1), dom: domainFor(data, id) }));
  }
  /* 語義ID → 見出し語と NTSJA の日本語ラベル（igsd/index.json の Strong ごとの引き当て。無ければ空文字） */
  function senseEntryOf(indexMap, senseId) {
    const i = String(senseId).lastIndexOf(':');
    const st = String(senseId).slice(0, i), num = String(senseId).slice(i + 1);
    const e = indexMap ? indexMap.get(st) : null;
    const s = e && Array.isArray(e.senses) ? e.senses.find((x) => String(x.id) === num) : null;
    return { strong: st, num, lemma: (e && e.lemma) || '', label: (s && s.label) || '' };
  }

  /* 構文の候補（#574）：語の詳細に出す、その語に立つ候補と判断軸。
     候補の取り方は構文パターンの分布の候補層（scripts/build-syntax-patterns.cjs の displayCandidates）と同じ表示基準：
       confidence >= 0.60・status !== 'stub'・display_exempt でない・label_ja あり。同じ label_ja は1つ。
     並びは確度の高い順、同点はレジストリの priority の小さい順（2026-12-07 決定）。確度の値そのものは返さない（表示しない）。
     ここは並べ替えと引き当てだけ（候補を足したり選んだりしない。アナライザの検出・確度には触らない）。 */
  const GC_CONF_MIN = 0.60;
  /* syntax-registry.json → id ごとの { label_ja, wallace_ref, priority }。registry ごとに1回だけ作る */
  const _regIdx = new WeakMap();
  function registryIndex(reg) {
    if (!reg || typeof reg !== 'object') return new Map();
    if (_regIdx.has(reg)) return _regIdx.get(reg);
    const m = new Map();
    (function walk(o) {
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (!o || typeof o !== 'object') return;
      if (typeof o.id === 'string' && o.label_ja && !m.has(o.id)) {
        m.set(o.id, { label_ja: o.label_ja, wallace_ref: typeof o.wallace_ref === 'string' ? o.wallace_ref : '', priority: Number.isFinite(o.priority) ? o.priority : Infinity });
      }
      for (const k of Object.keys(o)) if (k !== 'detection') walk(o[k]);
    })(reg.categories);
    _regIdx.set(reg, m);
    return m;
  }
  /* SyntaxAnalyzer の出力 → [{ id, label, wallaceRef }]（表示順）。候補なし・出力なしは []（静寂） */
  function grammarCandidates(output, regIdx) {
    if (!output || !Array.isArray(output.candidates)) return [];
    const idx = regIdx || new Map();
    const pri = (c) => { const r = idx.get(c.id); return r ? r.priority : Infinity; };
    const list = output.candidates
      .filter((c) => c && typeof c.confidence === 'number' && c.confidence >= GC_CONF_MIN && c.status !== 'stub' && !c.display_exempt && c.label_ja)
      .slice()
      .sort((a, b) => (b.confidence - a.confidence) || (pri(a) - pri(b)));
    const seen = new Set();
    const out = [];
    for (const c of list) {
      if (seen.has(c.label_ja)) continue;
      seen.add(c.label_ja);
      const r = idx.get(c.id);
      out.push({ id: c.id, label: (r && r.label_ja) || c.label_ja, wallaceRef: (r && r.wallace_ref) || '' });
    }
    return out;
  }
  /* 型 id → 判断ポイントのキー（grammar-axes.json の types と prefixes）。対応のない型は null */
  function axisKeyOf(axes, id) {
    if (!axes || !id) return null;
    if (axes.types && Object.prototype.hasOwnProperty.call(axes.types, id)) return axes.types[id];
    for (const [pre, key] of Object.entries(axes.prefixes || {})) if (String(id).startsWith(pre)) return key;
    return null;
  }
  /* 候補の並び → 当たる判断ポイント（重複なし・候補の順）。[{ key, title, paragraphs }] */
  function grammarAxesFor(cands, axes) {
    if (!axes || !Array.isArray(axes.points)) return [];
    const byKey = new Map(axes.points.map((p) => [p.key, p]));
    const out = [];
    const seen = new Set();
    for (const c of cands || []) {
      const k = axisKeyOf(axes, c.id);
      if (!k || seen.has(k) || !byKey.has(k)) continue;
      seen.add(k);
      out.push(byKey.get(k));
    }
    return out;
  }

  const api = {
    registryIndex, grammarCandidates, axisKeyOf, grammarAxesFor,
    domainFor, domainIndex, sameDomainSenses, otherSensesOfWord, senseEntryOf,
    SYN_ROLE_JA, synArgLabelJa, synSigLabelJa, synPrepLabelJa, pct, synDist, synCandLabel, syntaxFor,
    MORPH_JA,
    parseNa28Loc, na28ForRange,
    authorOfBook, authorSummary, senseByAuthor,
    indexByStrong, senseLabelsOf, coocFor,
    parseMyText,
    TRANSLATIONS, TR_CODES, MAX_TRANSLATIONS,
    parseRef, formatRef, verseNumbers, clampRange, shiftRange,
    morphLabelJa, parseSenseValue, canonicalStrong, isProperNoun, verseRefText,
    buildCards, lemmaStrongsFor,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompareData = api;
})(typeof window !== 'undefined' ? window : globalThis);
