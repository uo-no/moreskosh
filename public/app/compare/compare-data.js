/*
 * compare-data.js — FishGate の作業台（旧 /prep/compare＝比較表示 Phase A、キュー #543）のデータ部。
 *
 * DOM・window に依存しない（ブラウザでは window.CompareData、Node では module.exports）。
 * ここに置くのは「箇所の解析」「辞書カードの組み立て」だけ。取得（fetch）と描画は compare-page.js。
 *
 * 辞書カードの規則（凍結仕様 #543）：
 *   - トークン1つ＝カード1枚、本文順。同じ lemma が何度出ても用例ごとに分ける（割り当ては用例ごとに違う）。
 *   - 語義は sense-map（キー＝bible_data の verseId、値＝「G1401:1」＝Strong＋語義 ID）で引き、
 *     ラベルと定義は lemmas/<Strong>.json の senses から引く。新しい照合はしない（引くだけ）。
 *   - 割り当てのない語もカードを空にしない：
 *       ① 固有名詞（class=noun・type=proper）は proper-nouns の同定のうち、その節を refs に含むものだけ＋グロス（#670 から bible_data の japanese。無いときだけ英語の gloss）
 *          （その節を含む同定が無ければ同定は出さない。どの人物かをこちらで決めない＝L-0）
 *       ② それ以外は bible_data のグロス（同上）＋形態だけ（淡い扱い）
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
  /* token：bible_data トークン、decoded：decodeMorph(token) の結果。
     ext（#758、七十人訳だけ）：この表に無い呼び名 { 項目 → { 値 → 名前 } }。MORPH_JA・POS_JA は「調べる」の選択肢にも使うので、新約に無い値はここに足さない。
     項目の区切りは新約・七十人訳とも「／」（#760。「中動・受動同形」が1項目と分かるように） */
  function morphLabelJa(token, decoded, ext) {
    const d = decoded || {}, x = ext || {}, cls = token && token.class;
    const parts = [POS_JA[cls] || (x.class && x.class[cls]) || ''];
    for (const k of ext ? MORPH_ORDER.concat('degree') : MORPH_ORDER) parts.push((d[k] && ((MORPH_JA[k] && MORPH_JA[k][d[k]]) || (x[k] && x[k][d[k]]))) || '');
    return parts.filter(Boolean).join('／');
  }

  /* #899：辞書の語の塊に添える略記。区切りを入れず詰めて書く。
       動詞＝法・態・時制・人称数（例：直接能動現在3単／分詞能動アオ主男複／不定受動アオ）。品詞名は書かない
       格のある語＝品詞＋格性数（例：名詞主女複／代名属女複）。変化しない語＝品詞名（接続詞・前置詞・副詞）
     分詞は「法態時制」と「格性数」の間だけで折り返せる（ゼロ幅の区切り）。値の無い項目・表に無い値は出さない */
  const POS_SHORT = { noun: '名詞', adj: '形容', verb: '動詞', prep: '前置詞', conj: '接続詞', det: '限定', pron: '代名', adv: '副詞', ptcl: '添語', num: '数詞', intj: '間投詞' };
  const MORPH_SHORT = {
    person: { 1: '1', 2: '2', 3: '3' }, number: { singular: '単', plural: '複' },
    gender: { masculine: '男', feminine: '女', neuter: '中' },
    case: { nominative: '主', genitive: '属', dative: '与', accusative: '対', vocative: '呼' },
    tense: { present: '現在', imperfect: '未完了', future: '未来', aorist: 'アオ', perfect: '完了', pluperfect: '過完' },
    voice: { active: '能動', middle: '中動', passive: '受動' },
    mood: { indicative: '直接', subjunctive: '接続', optative: '希求', imperative: '命令', infinitive: '不定', participle: '分詞' },
  };
  /* #924：画面では使っていない（文法情報は開いた語の「語形」＝morphLabelJa にだけ出す） */
  function morphShortJa(token, decoded) {
    const d = decoded || {};
    const s = (k) => (d[k] && MORPH_SHORT[k][d[k]]) || '';
    const verb = s('mood') + s('voice') + s('tense');
    const agree = s('person') + s('case') + s('gender') + s('number');
    if (verb) return [verb, agree].filter(Boolean).join('\u200B');
    return (POS_SHORT[token && token.class] || '') + agree;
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

  /* 箇所URL（#643、形は #952）：/prep/{書名コード大文字}/{章}[/{節の範囲}]。
       章のみ        /prep/LUK/1          → { book:'LUK', ch:1, from:1, to:Infinity }
       1節           /prep/LUK/1/1        → { ch:1, from:1, to:1 }
       同章内の範囲  /prep/LUK/1/1-2      → { ch:1, from:1, to:2 }
       章またぎ      /prep/LUK/1/1-2-3    → { ch:1, from:1, to:Infinity, ch2:2, to2:3 }（1:1 から 2:3 まで）
     章またぎの範囲は「始めの節-終わりの章-終わりの節」。終わりの章が始めの章と同じなら、同章内の範囲として読む。
     旧形式（/prep/luk/1-1-2 のように章と節を「-」でつないだ2区切り）も読む（ブックマーク・共有リンク・保存済みの箇所）。
     書名コードの大文字・小文字はどちらでも読む。作るのは新しい形だけ。
     書名・章が無いもの、数の形でないもの、終わりが始めより前のものは null（呼び出し側は壊れたページにせず、
     ダッシュボードへ戻る案内を出す）。節が章に実在するかは章の本文を読んでから確かめる（ここでは書・章の数だけ）。 */
  const PLACE_PREFIX = '/prep/';
  function parsePlacePath(pathname, books) {
    let p = String(pathname || '');
    if (!p.startsWith(PLACE_PREFIX)) return null;
    p = p.slice(PLACE_PREFIX.length).replace(/\/$/, '');
    const seg = p.split('/');
    if (seg.length !== 2 && seg.length !== 3) return null;
    const code = seg[0];
    if (!/^[1-3]?[A-Za-z]{2,3}$/.test(code)) return null;
    const key = code.toUpperCase();
    const book = (books || []).find((b) => b.key === key);
    if (!book) return null;
    if (seg.length === 3 && !(/^\d{1,3}$/.test(seg[1]) && /^\d{1,3}(?:-\d{1,3}){0,2}$/.test(seg[2]))) return null;
    const nums = seg.slice(1).join('-');
    if (!/^\d{1,3}(?:-\d{1,3}){0,3}$/.test(nums)) return null;
    const n = nums.split('-').map(Number);
    if (n.some((x) => !(x >= 1))) return null;
    const chs = Number(book.chapters);
    const okCh = (c) => c >= 1 && c <= chs;
    const [ch, a, b, c] = n;
    if (!okCh(ch)) return null;
    if (n.length === 1) return { book: key, ch, from: 1, to: Infinity };
    if (n.length === 2) return { book: key, ch, from: a, to: a };
    if (n.length === 3) return b >= a ? { book: key, ch, from: a, to: b } : null;
    /* 章またぎ：n = [始めの章, 始めの節, 終わりの章, 終わりの節] */
    if (!okCh(b) || b < ch) return null;
    if (b === ch) return c >= a ? { book: key, ch, from: a, to: c } : null;
    return { book: key, ch, from: a, to: Infinity, ch2: b, to2: c };
  }
  /* 箇所 → パス。whole が真なら章のみの形（/prep/LUK/1）。ch2 があれば章またぎの形 */
  function placePath(r, whole) {
    if (!r) return '';
    const b = `${PLACE_PREFIX}${String(r.book).toUpperCase()}/${r.ch}`;
    if (r.ch2 != null && r.ch2 > r.ch) return `${b}/${r.from}-${r.ch2}-${r.to2}`;
    if (whole) return b;
    if (r.from === r.to) return `${b}/${r.from}`;
    return `${b}/${r.from}-${r.to}`;
  }
  /* 旧形式を含むパス → 今の形のパス。読めなければ ''（#952） */
  function canonicalPlacePath(pathname, books) {
    const r = parsePlacePath(pathname, books);
    return r ? placePath(r, r.to === Infinity) : '';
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

  /* URL で指定された範囲が章に実在するか（#643）：始めの節・終わりの節（Infinity は章末）が章の節の範囲に収まる。
     丸めて開くことはしない（存在しない範囲は「見つからない」案内にする） */
  function rangeExists(r, verses) {
    if (!r || !verses || !verses.length) return false;
    const first = verses[0], last = verses[verses.length - 1];
    return r.from >= first && r.from <= last && (r.to === Infinity || (r.to >= r.from && r.to <= last));
  }

  /* 前後の範囲（同じ長さ）。章をまたぐときは needChapter を返し、呼び出し側が章の節数を確かめてから決める */
  /* 前／次の範囲（#707 A4：前後対称）。どちらも「いまの範囲の長さを保ったまま、同じ幅だけ」動く。
     章の端で幅が足りないときは、短くせず、範囲を章の端に寄せて同じ長さにする（前後とも）。
     章をまたぐときは、次の章の頭から同じ長さ（前の章は末尾から同じ長さ＝fromEnd。節数は呼び出し側が非同期で求める）。
     先頭の章の頭・末尾の章の末では null（呼び出し側がボタンを無効にする） */
  function shiftRange(r, dir, lastVerse, chapters) {
    const len = r.to - r.from + 1;
    if (dir > 0) {
      if (r.to < lastVerse) {
        const from = Math.min(r.to + 1, Math.max(1, lastVerse - len + 1));
        return Object.assign({}, r, { from, to: Math.min(from + len - 1, lastVerse) });
      }
      if (r.ch < chapters) return Object.assign({}, r, { ch: r.ch + 1, from: 1, to: len });
      return null;
    }
    if (r.from > 1) {
      const from = Math.max(1, r.from - len);
      return Object.assign({}, r, { from, to: Math.min(from + len - 1, lastVerse) });
    }
    if (r.ch > 1) return Object.assign({}, r, { ch: r.ch - 1, from: -len, to: -1, fromEnd: true });
    return null;
  }

  /* 「G2822:1」→ { strong:'G2822', id:'1', ids:['1'] }。
     複数割り振り（NTSDB 0.5.0）の「G2822:1|2」は候補の集合 → { strong, id:'1|2', ids:['1','2'] }（どれか1つに決めない） */
  function parseSenseValue(v) {
    const m = String(v || '').match(/^(G\d+[a-z]?):(.+)$/);
    return m ? { strong: m[1], id: m[2], ids: m[2].split('|') } : null;
  }

  /* 複数割り振りの語カードに添える注記（/prep の候補表示の流儀） */
  const SENSE_CANDIDATES_NOTE = '複数の語義の候補です。確定した語義ではありません。';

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
        /* #670：/prep は日本語の画面。英語の gloss（Paul・of Christ 等）ではなく、採用済みの Reading Japanese（bible_data.japanese）を出す。無いときだけ英語へ */
        gloss: t.japanese || t.gloss || '',
        kind: 'plain',
        sense: null,
        proper: null,
        linkStrong: '',
      };
      const sv = senseMap ? parseSenseValue(senseMap[t.verseId]) : null;
      if (sv) {
        const lem = lemmaOf ? lemmaOf(sv.strong) : null;
        const find = (id) => (lem && Array.isArray(lem.senses) ? lem.senses.find((x) => String(x.id) === String(id)) : null);
        const s = sv.ids.length === 1 ? find(sv.id) : null;
        const cands = sv.ids.length > 1 ? sv.ids.map(find) : null;
        if (cands && cands.every(Boolean)) {
          /* 候補の集合：全候補を持つ。label は候補のラベルを「／」で並べたもの（要約行用）。def は持たない */
          card.kind = 'sense';
          card.sense = {
            strong: sv.strong, id: sv.id, multi: true,
            candidates: cands.map((x) => ({ id: String(x.id), label: x.label || '', def: x.def || '' })),
            label: cands.map((x) => x.label || '').join('／'), def: '',
          };
          card.linkStrong = sv.strong;
        } else if (s) {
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

  /* 語義ごとに数える面（著者別・意味領域）用：候補の集合のカードを、候補の語義ごとのカードに展開する（候補の印 candidate:true）。
     単一のカードはそのまま。どの候補が正しいかは決めない（全候補を同じ扱いで並べる） */
  function expandCandidates(cards) {
    const out = [];
    for (const c of cards || []) {
      if (c.kind === 'sense' && c.sense && c.sense.multi) {
        for (const x of c.sense.candidates) out.push(Object.assign({}, c, { sense: { strong: c.sense.strong, id: x.id, label: x.label, def: x.def, candidate: true } }));
      } else out.push(c);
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
   * 本文の違いのうち、この本文（SBLGNT）の側にあって NA28 の読みと違う語（辞書のタブで開ける語。#923）。
   *   tokens は違いの節（verseFrom〜verseTo）の語を本文順に並べたもの。読みの語の並びが本文の中にちょうど1か所あるときだけ返す。
   *   0か所・2か所以上は、どの語かを決められないので空（推測しない）。NA28 の側だけの語（追加）は本文に無いので含まれない。
   */
  const na28Bare = (w) => String(w || '').normalize('NFC').replace(/[^\p{L}\p{M}]/gu, '');
  function na28TextWords(it, tokens) {
    const a = na28Words(it && it.sbl).map(na28Bare).filter(Boolean), b = na28Words(it && it.na28).map(na28Bare).filter(Boolean);
    const t = (tokens || []).map((x) => na28Bare(x.text));
    if (!a.length || a.length > t.length) return [];
    const at = [];
    for (let i = 0; i + a.length <= t.length; i++) if (a.every((w, k) => t[i + k] === w)) at.push(i);
    if (at.length !== 1) return [];
    const out = [];
    let i = 0;
    for (const o of na28Ops(a, b)) {
      if (o.t === 'del') out.push(tokens[at[0] + i]);
      if (o.t !== 'ins') i++;
    }
    return out;
  }
  /*
   * 本文の違いの表示範囲（#729）：違う語の範囲＋前後最小限の文脈だけを出す。データ（sbl・na28 の読み）は変えず、表示の形だけを作る。
   *   方針は「SBLGNT 本文＋NA28 との違いの注記」で、NA28 の本文を連続して読める形にはしない（実例：LUK 22:19-20 は約30語が同じ）。
   *   両側の読みを空白で語に分け、語単位の最長共通部分列で「同じ語」と「違う語」に分ける。
   *   ・追加／欠落（diffType）で、違いが片側だけ・1か所にまとまっている（有る／無い型）：その語句だけを出す。無い側は空文字（画面では「（なし）」）。
   *   ・それ以外（入れ替え・複合・同語、違いが2か所以上に分かれた追加／欠落（例 MAT 3:16「τὸ πνεῦμα τοῦ」）など）：違う語の前後に同じ語を NA28_CTX 語ずつ残す。
   *     違いと違いの間の同じ語は NA28_GAP 語（＝前後各2語）以下ならそのまま、超えれば前後 NA28_CTX 語を残して「…」で置き換える。
   *     先頭・末尾で省いた所も「…」。両側で同じ語は同じ形で省くので、左右の対応は崩れない。
   *   違いが見つからない（両側が同じ語の並び）ときは、読みをそのまま返す（短い表記の違いのため）。
   * 返り値 { sbl, na28 }（どちらも表示用の文字列。無い側は ''）。
   */
  const NA28_CTX = 1;
  const NA28_GAP = 4;
  const NA28_ELL = '…';
  function na28Words(s) { return String(s || '').split(/\s+/).filter(Boolean); }
  function na28Ops(a, b) {
    const n = a.length, m = b.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const ops = [];
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) { ops.push({ t: 'eq', w: a[i] }); i++; j++; }
      else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { ops.push({ t: 'ins', w: b[j] }); j++; }
      else { ops.push({ t: 'del', w: a[i] }); i++; }
    }
    return ops;
  }
  function na28Excerpt(it) {
    const a = na28Words(it && it.sbl), b = na28Words(it && it.na28);
    const ops = na28Ops(a, b);
    const ch = ops.filter((o) => o.t !== 'eq');
    if (!ch.length) return { sbl: a.join(' '), na28: b.join(' ') };
    const oneSided = ch.every((o) => o.t === 'ins') || ch.every((o) => o.t === 'del');
    const first = ops.findIndex((o) => o.t !== 'eq');
    const contiguous = ops.slice(first, first + ch.length).every((o) => o.t !== 'eq');
    if (oneSided && contiguous && (it.diffType === '追加' || it.diffType === '欠落')) {
      /* 有る／無い型（1か所にまとまった追加・欠落）：違う語句だけ。無い側は '' */
      const phrase = ch.map((o) => o.w).join(' ');
      return ch[0].t === 'ins' ? { sbl: '', na28: phrase } : { sbl: phrase, na28: '' };
    }
    /* 同じ語の連続（run）ごとに、残す語を決める */
    const keep = ops.map((o) => o.t !== 'eq');
    const ellAfter = new Array(ops.length).fill(false);   /* その位置の後ろに「…」を入れる */
    let lead = false;
    for (let s = 0; s < ops.length;) {
      if (ops[s].t !== 'eq') { s++; continue; }
      let e = s;
      while (e < ops.length && ops[e].t === 'eq') e++;
      const len = e - s;
      const atStart = s === 0, atEnd = e === ops.length;
      if (atStart && atEnd) { for (let k = s; k < e; k++) keep[k] = true; }
      else if (atStart) {
        for (let k = Math.max(s, e - NA28_CTX); k < e; k++) keep[k] = true;
        if (len > NA28_CTX) lead = true;
      } else if (atEnd) {
        for (let k = s; k < Math.min(e, s + NA28_CTX); k++) keep[k] = true;
        if (len > NA28_CTX) ellAfter[Math.min(e, s + NA28_CTX) - 1] = true;
      } else if (len <= NA28_GAP) {
        for (let k = s; k < e; k++) keep[k] = true;
      } else {
        for (let k = s; k < s + NA28_CTX; k++) keep[k] = true;
        for (let k = e - NA28_CTX; k < e; k++) keep[k] = true;
        ellAfter[s + NA28_CTX - 1] = true;
      }
      s = e;
    }
    const side = (skip) => {
      const out = lead ? [NA28_ELL] : [];
      ops.forEach((o, k) => {
        if (keep[k] && o.t !== skip) out.push(o.w);
        if (ellAfter[k]) out.push(NA28_ELL);
      });
      return out.join(' ');   /* 違いが全部もう一方の側でも、文脈の語は残す（位置が分かるため） */
    };
    return { sbl: side('ins'), na28: side('del') };
  }

  /*
   * 著者プロファイル（#548）：sense-by-author.json（sense-map の割り当てを著者別に数えた既存データ）を引くだけ。
   * 解釈・評価はしない（数と分布だけを返す）。
   *   authorOfBook(data, book) → meta.groups の1件 か null
   *   senseByAuthor(data, strong, senseId) → [{ id, label, count }]（meta.groups の順。0 件の著者も 0 で返す）か null
   */
  function authorOfBook(data, book) {
    const gs = data && data.meta && Array.isArray(data.meta.groups) ? data.meta.groups : [];
    return gs.find((g) => Array.isArray(g.books) && g.books.includes(book)) || null;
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

  /* 持ち込みテキストの形の見分け（#575）。貼られた文字列の形から、箇所と節の割り振りの下書きを作る。
     純関数（DOM なし）。books＝[{ key, name, ot? }]（name はリーダーの書名＝新改訳の表記）。
     #697：経路A・B も旧約39書を読む（#595 までは経路C だけが旧約を読み、アプリのコピーは新約に限っていた）。
     返す形：{ route, ref, label, segs, dropped }
       route：'A'（新改訳アプリ型：1節1行＋末尾の参照行＋権利の一文）／'B'（ESV アプリ型：先頭の参照行＋[n] の節番号）／
              'C'（bible.com の共有：URL で箇所と訳を確定。節の境目は本文に無いので割らない）／
              'num'（行頭の節番号。#550 の形）／'plain'（印なし。箇所は利用者が指定する）
       ref：{ book, ch, from, to }（A・B・C で、貼られた文字から確定できたときだけ。それ以外は null）
       label：訳名の既定値（権利の一文・URL・版の略号から読めたときだけ。読めなければ ''）
       segs：[{ text, n, gap }]＝本文のかたまりを順に。n＝そのかたまりが占める節の数（合節。1 が既定）、
             gap＝そのかたまりの前で飛ばす節の数（訳が節を欠いているところ）。節番号はここに持たず、開始節から順に数える（segVerses）
       dropped：取り込まない行（見出し・参照行・権利の一文・URL）。確認画面で「何を落としたか」を見せるため
     どの形にも当たらなければ 'plain' で返す。完璧な自動割り振りは目指さない（確認画面で人が直す前提）。
     本文の中身には手を入れない（前後の空白・囲みの引用符・双方向の制御文字だけ落とす）。 */
  const BIDI_RE = /[‎‏‪-‮⁦-⁩﻿]/g;
  const NT_EN = {
    MAT: ['matthew', 'matt', 'mt'], MRK: ['mark', 'mk'], LUK: ['luke', 'lk'], JHN: ['john', 'jn'], ACT: ['acts'],
    ROM: ['romans', 'rom'], '1CO': ['1corinthians', '1cor'], '2CO': ['2corinthians', '2cor'], GAL: ['galatians', 'gal'],
    EPH: ['ephesians', 'eph'], PHP: ['philippians', 'phil'], COL: ['colossians', 'col'],
    '1TH': ['1thessalonians', '1thess'], '2TH': ['2thessalonians', '2thess'], '1TI': ['1timothy', '1tim'], '2TI': ['2timothy', '2tim'],
    TIT: ['titus'], PHM: ['philemon', 'phlm'], HEB: ['hebrews', 'heb'], JAS: ['james', 'jas'],
    '1PE': ['1peter', '1pet'], '2PE': ['2peter', '2pet'], '1JN': ['1john'], '2JN': ['2john'], '3JN': ['3john'], JUD: ['jude'], REV: ['revelation', 'rev'],
  };
  /* #697：旧約39書の英語書名と一般的な略称（ESV アプリの参照行「Deuteronomy 6:1-3」など。新約の表と同じ作法：空白と「.」を落とした小文字）。
     新約の綴りと重ならないものだけを置く（Jude は新約の JUD、Judges は judg・jdg） */
  const OT_EN = {
    GEN: ['genesis', 'gen'], EXO: ['exodus', 'exod', 'ex'], LEV: ['leviticus', 'lev'], NUM: ['numbers', 'num'], DEU: ['deuteronomy', 'deut', 'dt'],
    JOS: ['joshua', 'josh'], JDG: ['judges', 'judg', 'jdg'], RUT: ['ruth'], '1SA': ['1samuel', '1sam'], '2SA': ['2samuel', '2sam'],
    '1KI': ['1kings', '1kgs'], '2KI': ['2kings', '2kgs'], '1CH': ['1chronicles', '1chron', '1chr'], '2CH': ['2chronicles', '2chron', '2chr'],
    EZR: ['ezra'], NEH: ['nehemiah', 'neh'], EST: ['esther', 'esth'], JOB: ['job'], PSA: ['psalms', 'psalm', 'ps', 'psa'], PRO: ['proverbs', 'prov'],
    ECC: ['ecclesiastes', 'eccl', 'eccles'], SNG: ['songofsolomon', 'songofsongs', 'song'], ISA: ['isaiah', 'isa'], JER: ['jeremiah', 'jer'],
    LAM: ['lamentations', 'lam'], EZK: ['ezekiel', 'ezek'], DAN: ['daniel', 'dan'], HOS: ['hosea', 'hos'], JOL: ['joel'], AMO: ['amos'],
    OBA: ['obadiah', 'obad'], JON: ['jonah'], MIC: ['micah', 'mic'], NAH: ['nahum', 'nah'], HAB: ['habakkuk', 'hab'], ZEP: ['zephaniah', 'zeph'],
    HAG: ['haggai', 'hag'], ZEC: ['zechariah', 'zech'], MAL: ['malachi', 'mal'],
  };
  const EN_NAMES = Object.assign({}, NT_EN, OT_EN);
  /* bible.com の版 ID → 訳名（実物で確かめた2つだけ。他は URL 末尾の訳名を使う） */
  /* #587：版 ID → 訳名・言語・実測の記録を貯める対象か（measured）。ID は bible.com の版のページで確かめたもの（2026-12-08）。
     記録の対象は本人決定の7訳（英語 NIV・KJV・ESV・NLT、日本語 新共同訳・口語訳・リビングバイブル）。口語訳は版 ID が2つある（1820・81） */
  const BIBLECOM_VERSIONS = {
    1820: { name: '口語訳', lang: 'ja', measured: true }, 81: { name: '口語訳', lang: 'ja', measured: true },
    1819: { name: '新共同訳', lang: 'ja', measured: true }, 83: { name: 'リビングバイブル', lang: 'ja', measured: true },
    111: { name: 'NIV', lang: 'en', measured: true }, 1: { name: 'KJV', lang: 'en', measured: true },
    59: { name: 'ESV', lang: 'en', measured: true }, 116: { name: 'NLT', lang: 'en', measured: true },
  };
  const normName = (s) => String(s || '').normalize('NFKC').replace(/[\s.]/g, '').toLowerCase();
  /* #595：bible.com の書コード（USFM）のうち、この画面の書のキー（book-data.js）と綴りが違うもの。旧約39書のそれ以外のコードはキーと同じ */
  const BIBLECOM_BOOK_ALIAS = { nam: 'NAH' };
  function resolveBookName(name, books) {
    const n = normName(name);
    if (!n) return null;
    for (const b of books || []) {
      if (normName(b.name) === n || b.key.toLowerCase() === n) return b.key;
      if ((EN_NAMES[b.key] || []).includes(n)) return b.key;
    }
    return null;
  }
  const QUOTE_OPEN = /^["“”「『]/;
  const QUOTE_CLOSE = /["“”」』]$/;
  function unquote(lines) {
    const r = lines.slice();
    if (r.length && QUOTE_OPEN.test(r[0])) r[0] = r[0].slice(1).trim();
    if (r.length && QUOTE_CLOSE.test(r[r.length - 1])) r[r.length - 1] = r[r.length - 1].slice(0, -1).trim();
    return r.filter((l) => l !== '');
  }
  const seg = (text, n = 1, gap = 0) => ({ text, n, gap });

  /* 経路A：末尾の「書物名　N章M～K節」（＋その後ろの権利の一文「聖書 新改訳2017©…」） */
  function routeA(lines, books) {
    let i = lines.length - 1;
    const dropped = [];
    let label = '';
    if (i >= 0 && /©|\(c\)|（c）/i.test(lines[i])) {
      const m = lines[i].normalize('NFKC').match(/^聖書\s*(.+?)\s*©/);
      if (m) label = m[1].trim();
      dropped.push(lines[i]);
      i--;
    }
    if (i < 1) return null;
    const m = lines[i].normalize('NFKC').match(/^(.+?)\s*(\d+)[章篇]\s*(\d+)(?:\s*[～〜~\-–—ー－]\s*(\d+))?節$/);
    if (!m) return null;
    const book = resolveBookName(m[1], books);
    if (!book) return null;
    const ch = Number(m[2]);
    const from = Number(m[3]);
    const to = m[4] != null ? Number(m[4]) : from;
    if (!(ch >= 1 && from >= 1 && to >= from)) return null;
    dropped.unshift(lines[i]);
    const body = unquote(lines.slice(0, i));
    if (!body.length) return null;
    return { route: 'A', ref: { book, ch, from, to }, label, segs: body.map((t) => seg(t)), dropped };
  }

  /* 経路B：先頭の「Matthew 1:1-3」（後ろに版の略号があればそれを訳名に）＋本文中の [n] */
  function routeB(lines, books) {
    const m = lines[0].normalize('NFKC').match(/^((?:[1-3]\s*)?[A-Za-z][A-Za-z .]*?)\s+(\d+):(\d+)(?:\s*[-–—]\s*(\d+))?(?:\s+\(?([A-Z]{2,6})\)?)?$/);
    if (!m) return null;
    const book = resolveBookName(m[1], books);
    if (!book) return null;
    const rest = lines.slice(1);
    if (!rest.some((l) => /\[\d+\]/.test(l))) return null;
    const ch = Number(m[2]);
    const from = Number(m[3]);
    const to = m[4] != null ? Number(m[4]) : from;
    if (!(ch >= 1 && from >= 1 && to >= from)) return null;
    let label = m[5] || '';
    const dropped = [lines[0]];
    /* 末尾の版の表示（「ESV」「(ESV)」「English Standard Version」・© の行）は落とす */
    while (rest.length && /^\(?[A-Z]{2,6}\)?$|English Standard Version|©|copyright/i.test(rest[rest.length - 1]) && !/\[\d+\]/.test(rest[rest.length - 1])) {
      const l = rest.pop();
      const v = l.match(/^\(?([A-Z]{2,6})\)?$/);
      if (v && !label) label = v[1];
      else if (/English Standard Version/i.test(l) && !label) label = 'ESV';
      dropped.unshift(l);
    }
    /* 節番号の無い独立した行：最初の [n] より前は見出し。後ろでも、句読点で終わらず次の行が [n] で始まる行は見出しとして落とす。
       それ以外（詩の行など）は直前の節の続きとして残す */
    const keep = [];
    let started = false;
    rest.forEach((l, k) => {
      const hasMark = /\[\d+\]/.test(l);
      if (hasMark) { started = true; keep.push(l); return; }
      const next = rest[k + 1];
      const heading = !started || (!/[.,;:!?"'”’)\]]$/.test(l) && next != null && /^\[\d+\]/.test(next));
      if (heading) dropped.push(l); else keep.push(l);
    });
    const joined = keep.join('\n');
    const parts = [];
    const re = /\[(\d+)\]\s*/g;
    let mk;
    let last = null;
    while ((mk = re.exec(joined))) {
      if (last) last.text = joined.slice(last.at, mk.index).trim();
      last = { v: Number(mk[1]), at: re.lastIndex, text: '' };
      parts.push(last);
    }
    if (last) last.text = joined.slice(last.at).trim();
    const segs = [];
    let next = from;
    for (const p of parts) {
      if (!p.text) continue;
      if (p.v < next) { /* 番号が戻る・重なる：前のかたまりにつなぐ（無理に割らない） */
        if (segs.length) { segs[segs.length - 1].text += '\n' + p.text; continue; }
      }
      const gap = Math.max(0, p.v - next);
      segs.push(seg(p.text, 1, gap));
      next = Math.max(next, p.v) + 1;
    }
    if (!segs.length) return null;
    return { route: 'B', ref: { book, ch, from, to }, label, segs, dropped };
  }

  /* 経路C：bible.com の共有（URL の版 ID と箇所コードで確定。本文は割らない）。
     #595：箇所コードは旧約39書も読む（books に旧約を含めたとき。Nahum は bible.com では NAM） */
  function routeC(lines, books) {
    const URL_RE = /https?:\/\/(?:www\.)?bible\.com\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?bible\/(\d+)\/([0-9a-z]+)\.(\d+)\.(\d+)(?:-(\d+))?(?:\.([^\s/?#]+))?/i;
    const ui = lines.findIndex((l) => URL_RE.test(l));
    if (ui < 0) return null;
    const m = lines[ui].match(URL_RE);
    const book = resolveBookName(BIBLECOM_BOOK_ALIAS[m[2].toLowerCase()] || m[2], books);
    if (!book) return null;
    const ch = Number(m[3]);
    const from = Number(m[4]);
    const to = m[5] != null ? Number(m[5]) : from;
    if (!(ch >= 1 && from >= 1 && to >= from)) return null;
    let tail = '';
    try { tail = m[6] ? decodeURIComponent(m[6]) : ''; } catch (_) { tail = m[6] || ''; }
    const known = BIBLECOM_VERSIONS[m[1]];
    const label = known ? known.name : tail;
    const dropped = [];
    const before = lines.slice(0, ui);
    for (const l of lines.slice(ui)) dropped.push(l);
    /* URL の直前の、章:節 を含む短い行は参照行（書物名＋箇所＋訳名）なので落とす */
    while (before.length && /\d+\s*:\s*\d+/.test(before[before.length - 1]) && before[before.length - 1].length <= 60 && !QUOTE_CLOSE.test(before[before.length - 1])) {
      dropped.unshift(before.pop());
    }
    const body = unquote(before);
    if (!body.length) return null;
    const text = body.join('\n');
    const version = { id: `bible.com:${m[1]}`, name: label, lang: known ? known.lang : (/[\u3040-\u30ff\u4e00-\u9fff]/.test(text) ? 'ja' : 'en'), measured: !!(known && known.measured) };
    return { route: 'C', ref: { book, ch, from, to }, label, segs: [seg(text, to - from + 1)], dropped, version };
  }

  function parseImported(text, books) {
    const lines = String(text == null ? '' : text).replace(BIDI_RE, '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l !== '');
    if (!lines.length) return { route: 'plain', ref: null, label: '', segs: [], dropped: [] };
    const r = routeA(lines, books) || routeB(lines, books) || routeC(lines, books);
    if (r) return r;
    if (lines.some((l) => /^\d+[\s.:]*\S/.test(l))) return { route: 'num', ref: null, label: '', segs: [], dropped: [] };
    return { route: 'plain', ref: null, label: '', segs: lines.map((l) => seg(l)), dropped: [] };
  }

  /* ───── 文字数による割り振り（#587） ─────
     数え方（拡張機能の計測と同じ規則にする。docs/development/comparison-view-phase-a.md に記載）：
       1文字ずつ NFKC にしてから、空白（改行を含む）・双方向の制御文字・引用符と括弧（「」『』"“”'‘’()（）[]）を数えない。
       それ以外（句読点を含む）はコードポイント1つを1と数える。 */
  const CC_SKIP = /[\s‎‏‪-‮⁦-⁩﻿「」『』"“”'‘’()（）[\]]/u;
  function countUnits(ch) {
    let n = 0;
    for (const c of ch.normalize('NFKC')) if (!CC_SKIP.test(c)) n++;
    return n;
  }
  function countChars(text) {
    let n = 0;
    for (const ch of String(text == null ? '' : text)) n += countUnits(ch);
    return n;
  }
  const END_RE = /[。．.!?！？]/;
  const CLAUSE_RE = /[、，,;；:：]/;
  const CLOSE_RE = /[」』"”’)）]/;
  /* 本文を weights（節ごとの重み）の割合で切る。境目は見当の位置の近くの句読点の直後に吸着させる（文末を優先、無ければ読点）。
     total＝true のときは、本文の文字数が重みの合計とほぼ一致（±max(2, 1%)）するときだけ割る（実測の記録）。
     window＝見当の位置から探す幅（隣り合う節の短い方の重みに対する割合。最小 minWin 文字）。
     どこかの境目で句読点が見つからなければ null（無理に割らない）。返すのは本文の断片の配列（weights と同じ数） */
  function splitByWeights(text, weights, { total = false, window = 0.35, minWin = 4 } = {}) {
    const raw = String(text == null ? '' : text);
    const ws = (weights || []).map(Number);
    if (ws.length < 2 || ws.some((w) => !(w > 0))) return null;
    const chars = [...raw];
    const n = countChars(raw);
    const sum = ws.reduce((a, b) => a + b, 0);
    if (total && Math.abs(n - sum) > Math.max(2, Math.round(sum * 0.01))) return null;
    if (n < ws.length * 2) return null;
    /* 句読点の直後の位置（閉じ括弧が続けばその後ろ）。その位置までに数える文字の数を持つ */
    const cntBefore = new Array(chars.length + 1).fill(0);
    for (let i = 0; i < chars.length; i++) cntBefore[i + 1] = cntBefore[i] + countUnits(chars[i]);
    const cands = [];
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      const end = END_RE.test(c), clause = CLAUSE_RE.test(c);
      if (!end && !clause) continue;
      if (c === '.' && chars[i + 1] && !/[\s"”’)）\]]/.test(chars[i + 1])) continue; /* 1.5・a.m. の類は境目にしない */
      let j = i + 1;
      while (j < chars.length && CLOSE_RE.test(chars[j])) j++;
      if (j >= chars.length) continue;
      cands.push({ at: j, cnt: cntBefore[j], end });
    }
    const cuts = [];
    let acc = 0;
    let prev = 0;
    for (let b = 0; b < ws.length - 1; b++) {
      acc += ws[b];
      const target = total ? acc : (acc / sum) * n;
      const win = Math.max(minWin, Math.round(Math.min(ws[b], ws[b + 1]) * (total ? 1 : n / sum) * window));
      const near = (pred) => cands.filter((x) => pred(x) && x.cnt > prev && Math.abs(x.cnt - target) <= win)
        .sort((a, c) => Math.abs(a.cnt - target) - Math.abs(c.cnt - target))[0];
      const pick = near((x) => x.end) || near((x) => !x.end);
      if (!pick) return null;
      cuts.push(pick.at);
      prev = pick.cnt;
    }
    const parts = [];
    let from = 0;
    for (const c of cuts.concat([chars.length])) { parts.push(chars.slice(from, c).join('').trim()); from = c; }
    if (parts.some((x) => !x)) return null;
    return parts;
  }

  /* 割り振りの下書き（segs）と開始節から、各かたまりの節（from〜to）を順に数える */
  function segVerses(segs, start) {
    const out = [];
    let v = Number(start);
    for (const s of segs || []) {
      v += Math.max(0, s.gap | 0);
      const n = Math.max(1, s.n | 0);
      out.push({ from: v, to: v + n - 1 });
      v += n;
    }
    return out;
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

  /*
   * 枠1「集めたもの」（キュー #589。アカウント基盤の仕様 §5 枠1・最小形A）。
   *   語カードはポインタだけ：見出し語・Strong 番号・語義番号・引用箇所（書・章・節）。本文（ギリシャ語の語形・訳文・語義の定義）は持たない。
   *   語義のラベルは保存せず、表示のたびに今の辞書（lemmas/<Strong>.json）から引き直す。
   *   引用ポインタ（citation：「NTSJA 2026年版 p.○○」）は、ページ番号のデータがまだ無いので null（推測で埋めない）。
   *   メモ・自分の訳文は本人が書いたものだけを body に持つ。箇所（書・章・節の範囲）で束ねる。
   */
  /* #685：parallel（並行箇所の注釈から記録した箇所）・xref（相互参照の列から記録した箇所）。どちらも箇所の表記（citation）だけを持つ。本文は持たない */
  /* #692：passage（ハイライトから記録した節）。節単位・複数語の範囲のハイライトを「＋ 記録する」で昇格したときの記録。箇所だけを持つ */
  /* #695（A3 Greekn 連動）：search（Greekn の検索結果のヒットから記録した箇所）。並行箇所・相互参照と同じ「記録した箇所」の形
     （起点＝ワークスペースで開いていた箇所の節、行き先＝ヒットの箇所の表記 citation）に、検索条件の要約（body。出典の1行）を添える */
  /* #831：pastel（PasteL で出会った教父・ヨセフスの引用）。citation＝抜粋ID、body＝翻訳状態・出典つきの訳文（PasteL のコピーと同じ形） */
  const COLLECT_KINDS = ['word_card', 'memo', 'translation', 'parallel', 'xref', 'search', 'pastel', 'passage'];   /* 並び＝同じ節の中の表示順（記録した箇所の種類をまとめる） */
  const LINK_KINDS = ['parallel', 'xref', 'search'];
  const LINK_ROW_KINDS = ['parallel', 'xref'];   /* linkRow が作る種類（search は searchRow で作る。要約が要るため） */
  const SEARCH_SUMMARY_MAX = 200;   /* DB の check（kind＝search の body）と同じ上限 */
  const COLLECT_BODY_MAX = 20000;   /* DB の check（collected_items.body）と同じ上限 */
  /* 辞書カード（buildCards の1枚）→ 保存する語カードのポインタ。語の無いカード（見出し語・Strong が無い）は null */
  function wordCardPointer(card, ref) {
    if (!card || !ref || !ref.book || !card.lemma) return null;
    const strong = card.kind === 'sense' && card.sense ? card.sense.strong : (card.linkStrong || card.strong || '');
    const verse = Number(card.verse);
    if (!Number.isInteger(verse) || verse < 1) return null;
    return {
      kind: 'word_card',
      book: ref.book,
      chapter: Number(ref.ch),
      verse,
      lemma: card.lemma,
      strong: strong || null,
      /* 候補の集合（複数割り振り、#638）は候補の語義番号を「1|2」（昇順、sense-map の値と同じ書き方）で持つ。どれか1つには決めない。
         単一は従来どおり1つの番号。語義の割り当てが無いカードは null */
      sense_no: card.kind === 'sense' && card.sense
        ? (card.sense.multi ? card.sense.candidates.map((x) => String(x.id)).sort((a, b) => Number(a) - Number(b)).join('|') : String(card.sense.id))
        : null,
      citation: null,
    };
  }
  /* 同じ語カード（箇所・見出し語・Strong・語義番号が同じ）か */
  function sameWordCard(a, b) {
    const n = (x) => (x == null || x === '' ? null : String(x));
    return !!a && !!b && a.kind === 'word_card' && b.kind === 'word_card'
      && a.book === b.book && Number(a.chapter) === Number(b.chapter) && Number(a.verse) === Number(b.verse)
      && a.lemma === b.lemma && n(a.strong) === n(b.strong) && n(a.sense_no) === n(b.sense_no);
  }
  /* メモ・自分の訳文の行。body は前後の空白だけ落とす（中身は変えない）。空・上限超えは null */
  function noteRow(kind, ref, from, to, body) {
    if (kind !== 'memo') return null;   /* 自分の訳文はアカウントへ送らない（本人決定 2026-12-10・#613）。既存の translation 行は表示・削除だけ残す */
    const text = String(body == null ? '' : body).replace(/^\s+|\s+$/g, '');
    if (!text || text.length > COLLECT_BODY_MAX) return null;
    const f = Number(from), t = Number(to);
    if (!ref || !ref.book || !Number.isInteger(f) || f < 1) return null;
    const row = { kind, book: ref.book, chapter: Number(ref.ch), verse: f, verse_end: Number.isInteger(t) && t > f ? t : null, body: text };
    return row;
  }
  /* #685：記録した箇所（並行箇所・相互参照）の行。起点は開いている箇所の節（verse）、行き先は箇所の表記（citation。"MRK 15:47" など）。
     表記が箇所の形でないもの・長すぎるものは null */
  function linkRow(kind, ref, verse, citation) {
    if (!LINK_ROW_KINDS.includes(kind) || !ref || !ref.book) return null;
    const v = Number(verse);
    const c = String(citation == null ? '' : citation).trim();
    if (!Number.isInteger(v) || v < 1 || !/^[1-3]?[A-Z]{2,3} \d+:[\d,\-:; ]+$/.test(c) || c.length > 64) return null;
    return { kind, book: ref.book, chapter: Number(ref.ch), verse: v, citation: c };
  }
  /* #695：Greekn の検索結果のヒットから記録した箇所の行。anchor＝起点（{ book, ch, verse }：ワークスペースで開いていた箇所の節。
     ワークスペースを経由していないときはヒットの節そのもの）、citation＝ヒットの箇所の表記（"JHN 1:14"）、summary＝検索条件の要約。
     要約は空白をつめて上限で切る（検索条件そのものは持たない）。形が合わないものは null */
  function searchRow(anchor, citation, summary) {
    if (!anchor || !anchor.book) return null;
    const v = Number(anchor.verse);
    const c = String(citation == null ? '' : citation).trim();
    if (!Number.isInteger(v) || v < 1 || !/^[1-3]?[A-Z]{2,3} \d+:\d+$/.test(c)) return null;
    let sum = String(summary == null ? '' : summary).replace(/\s+/g, ' ').trim();
    if (!sum) return null;
    if (sum.length > SEARCH_SUMMARY_MAX) sum = sum.slice(0, SEARCH_SUMMARY_MAX - 1) + '…';
    return { kind: 'search', book: String(anchor.book), chapter: Number(anchor.ch), verse: v, citation: c, body: sum };
  }
  /* #831：PasteL の引用の行。ref＝{ book, ch }、verse＝引用が引いている節、id＝抜粋ID、text＝翻訳状態・出典つきの訳文。形が合わないものは null */
  function pastelRow(ref, verse, id, text) {
    const v = Number(verse), b = String(text == null ? '' : text);
    if (!ref || !ref.book || !Number.isInteger(v) || v < 1 || !/^PL-[A-Za-z0-9]{1,8}-[0-9]{4}$/.test(String(id)) || !b.trim() || b.length > COLLECT_BODY_MAX) return null;
    return { kind: 'pastel', book: String(ref.book), chapter: Number(ref.ch), verse: v, citation: String(id), body: b };
  }
  const samePastel = (a, b) => !!a && !!b && a.kind === 'pastel' && b.kind === 'pastel' && a.book === b.book
    && Number(a.chapter) === Number(b.chapter) && Number(a.verse) === Number(b.verse) && a.citation === b.citation;
  /* #741：「調べる」で記録した行か。kind は Greekn の検索と同じ search なので、要約の書き出し（compare-lookup.js の「調べる「…」」）で見分ける */
  const isLookupRow = (x) => !!x && x.kind === 'search' && String(x.body || '').startsWith('調べる「');
  /* #921：「調べる」の結果の用例から記録する行。形は search の行のまま（列も SQL も足さない）。
     word＝{ lemma, strong, ids }：調べた語の見出し語・Strong・語義番号（複数は候補の集合。無ければ付けない）。
     Strong・語義番号は既存の列（strong・sense_no）に持ち、見出し語を含む人が読める形は要約の後ろに添える。辞書の文はコピーしない。
     要約が長いときは、後ろに添える語が切れないように要約の側を詰める */
  function lookupRow(anchor, citation, summary, word) {
    const w = word || {};
    if (!w.lemma) return null;
    const ids = (w.ids || []).map(String).sort((a, b) => Number(a) - Number(b));
    const tail = ` ${w.lemma}${w.strong ? `（${w.strong}）` : ''}${ids.length ? ` 語義 ${ids.join('・')}${ids.length > 1 ? '（候補）' : ''}` : ''}`;
    const sum = String(summary == null ? '' : summary).replace(/\s+/g, ' ').trim();
    const room = SEARCH_SUMMARY_MAX - tail.length - '調べる「」'.length;
    if (!sum || room < 1) return null;
    const row = searchRow(anchor, citation, `調べる「${sum.length > room ? sum.slice(0, room - 1) + '…' : sum}」${tail}`);
    return row && Object.assign(row, { strong: w.strong || null, sense_no: ids.length ? ids.join('|') : null });
  }
  /* 同じ記録（種類・起点の箇所・行き先が同じ）か。search は要約を問わない（同じ起点から同じヒットを2つ作らない）。
     #921：b が「調べる」の行のときは、a も「調べる」の行で、語（Strong・語義番号）も同じもの。語を持たない以前の行は同じとみなす */
  function sameLink(a, b) {
    if (!a || !b || !LINK_KINDS.includes(a.kind) || a.kind !== b.kind || a.book !== b.book
      || Number(a.chapter) !== Number(b.chapter) || Number(a.verse) !== Number(b.verse) || a.citation !== b.citation) return false;
    if (!isLookupRow(b)) return true;
    const differ = (k) => !!a[k] && !!b[k] && String(a[k]) !== String(b[k]);
    return isLookupRow(a) && !differ('strong') && !differ('sense_no');
  }
  /* 記録に付けたメモ（memo の行）の citation。同じ箇所の用例でも調べた語が違えば、メモを分ける（#921） */
  function memoTag(row) {
    if (!row.citation) return `${row.book} ${Number(row.chapter)}:${Number(row.verse)}`;
    return isLookupRow(row) && row.strong ? `${row.citation} ${row.strong}` : row.citation;
  }
  /* #692：ハイライトの昇格で作る記録。1語のハイライト（token が1つ）は語カード（その語の見出し語・Strong。語義番号は持たない＝
     語義を1つに決めない）、節単位・複数語の範囲は「記録した節」（passage）。tok＝1語のときのその語のトークン（bible_data の1件） */
  function highlightRecordRow(h, tok) {
    if (!h || !h.book) return null;
    const ch = Number(h.chapter), v = Number(h.verse);
    if (!Number.isInteger(ch) || ch < 1 || !Number.isInteger(v) || v < 1) return null;
    const one = h.tokenStart != null && Number(h.tokenEnd == null ? h.tokenStart : h.tokenEnd) === Number(h.tokenStart);
    if (one) {
      if (!tok || !tok.lemma) return null;
      return { kind: 'word_card', book: String(h.book), chapter: ch, verse: v, lemma: tok.lemma, strong: tok.strong || null, sense_no: null, citation: null };
    }
    return { kind: 'passage', book: String(h.book), chapter: ch, verse: v };
  }
  /* 昇格で作る行と同じものが既に記録にあるか。語カードは箇所・見出し語・Strong が同じなら、語義番号を問わず同じとみなす
     （辞書から語義つきで記録済みの語を、ハイライトからもう1枚作らない） */
  function sameHighlightRecord(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    const n = (x) => (x == null || x === '' ? null : String(x));
    if (a.kind === 'word_card') return a.book === b.book && Number(a.chapter) === Number(b.chapter) && Number(a.verse) === Number(b.verse) && a.lemma === b.lemma && n(a.strong) === n(b.strong);
    return a.kind === 'passage' && a.book === b.book && Number(a.chapter) === Number(b.chapter) && Number(a.verse) === Number(b.verse);
  }
  /* ハイライト（highlight-sync.js の形）のうち、範囲 r（{ book, ch, from, to }）の節にあるもの。節順→節単位を先→語の位置順 */
  function highlightsForRange(list, r) {
    if (!Array.isArray(list) || !r) return [];
    return list.filter((h) => h && h.book === r.book && Number(h.chapter) === Number(r.ch) && Number(h.verse) >= r.from && Number(h.verse) <= r.to)
      .sort((a, b) => a.verse - b.verse || (a.tokenStart == null ? 0 : a.tokenStart) - (b.tokenStart == null ? 0 : b.tokenStart));
  }

  /* #953：記録を作ったときに開いていた範囲（ワークスペース）。記録の行は place_from・place_to を持つ（書・章は行の book・chapter と同じ）。
       place_from が null … 範囲が分からない（以前の記録・ワークスペースの外で作った記録）。どの範囲でも見える
       place_to だけ null … 章全体（箇所URL /prep/ROM/1 と同じく、終わりの節の番号に頼らない）
     #958：workspace_id（説教準備1件の番号）も持てる。どちらかが番号を持たなければ、番号では分けない（以前の記録は、範囲の合うどのワークスペースでも見える）。
     範囲 place は { book, chapter, place_from, place_to, workspace_id? } の形（記録の行そのものも渡せる）。whole＝章全体を開いている */
  function recordPlace(ref, whole) {
    if (!ref || !ref.book) return null;
    return { book: String(ref.book), chapter: Number(ref.ch), place_from: whole ? 1 : Number(ref.from), place_to: whole ? null : Number(ref.to) };
  }
  /* 箇所（parsePlacePath の形。章またぎ・章全体を含む）のうち、章 ch の分の範囲。終わりの節が分からないところは Infinity、
     章の途中で終わるか章末までかが分からない（章またぎの最後の章）ときは open を付ける */
  function placeInChapter(r, ch) {
    const seg = r.ch2 == null || Number(ch) === Number(r.ch) ? [r.from, r.to] : Number(ch) === Number(r.ch2) ? [1, r.to2] : [1, Infinity];
    return { book: r.book, chapter: Number(ch), place_from: seg[0], place_to: seg[0] === 1 && seg[1] === Infinity ? null : seg[1], open: r.ch2 != null && Number(ch) === Number(r.ch2) };
  }
  /* 作る記録の行に範囲を付ける。別の章の行・範囲の外の節の行には付けない（付けると、どの範囲でも見えない記録になる） */
  function withPlace(row, place) {
    if (!row || !place || place.place_from == null || row.book !== place.book || Number(row.chapter) !== place.chapter) return row;
    const a = Number(row.verse), b = Number(row.verse_end || row.verse);
    if (a < place.place_from || (place.place_to != null && b > place.place_to)) return row;
    return Object.assign({}, row, { place_from: place.place_from, place_to: place.place_to }, place.workspace_id ? { workspace_id: place.workspace_id } : null);
  }
  /* 記録 x が範囲 place で見えるか。どちらかの範囲が分からなければ見える（節の重なりは見ない：collectedForRange） */
  function inRecordPlace(x, place) {
    if (place && place.workspace_id && x.workspace_id && x.workspace_id !== place.workspace_id) return false;
    if (!place || place.place_from == null || x.place_from == null) return true;
    if (Number(x.place_from) !== place.place_from) return false;
    if (place.place_to === Infinity) return true;
    if (x.place_to == null || place.place_to == null) return x.place_to == null && (place.place_to == null || !!place.open);
    return Number(x.place_to) === place.place_to;
  }
  const recordsInPlace = (items, place) => (items || []).filter((x) => inRecordPlace(x, place));
  /* 範囲の表示（「1–7節」「章全体」）。範囲が分からなければ '' */
  const recordPlaceText = (x) => (x.place_from == null ? '' : x.place_to == null ? '章全体' : collectedVerseText({ verse: x.place_from, verse_end: x.place_to }));

  /* 集めたもの（章の一覧）のうち、範囲 r（{ book, ch, from, to }）と節が重なるもの。節順→種類（語カード・メモ・訳文）→作成順。
     place（#953）を渡すと、その範囲で作った記録と、範囲の分からない記録だけにする */
  function collectedForRange(items, r, place) {
    if (!Array.isArray(items) || !r) return [];
    if (place) items = items.filter((x) => x && inRecordPlace(x, place));
    const order = (k) => COLLECT_KINDS.indexOf(k);
    return items
      .filter((x) => x && x.book === r.book && Number(x.chapter) === Number(r.ch) && COLLECT_KINDS.includes(x.kind))
      .filter((x) => { const a = Number(x.verse), b = Number(x.verse_end || x.verse); return a <= r.to && b >= r.from; })
      .sort((x, y) => Number(x.verse) - Number(y.verse) || order(x.kind) - order(y.kind) || String(x.created_at || '').localeCompare(String(y.created_at || '')));
  }
  /* 節の表示（「3節」「3–5節」） */
  function collectedVerseText(x) {
    const a = Number(x.verse), b = Number(x.verse_end || x.verse);
    return b > a ? `${a}–${b}節` : `${a}節`;
  }

  const api = {
    registryIndex, grammarCandidates, axisKeyOf, grammarAxesFor,
    domainFor, domainIndex, sameDomainSenses, otherSensesOfWord, senseEntryOf,
    SYN_ROLE_JA, synArgLabelJa, synSigLabelJa, synPrepLabelJa, pct, synDist, synCandLabel, syntaxFor,
    MORPH_JA, POS_JA,
    parseNa28Loc, na28ForRange, na28Excerpt, na28TextWords,
    authorOfBook, senseByAuthor,
    indexByStrong, senseLabelsOf, coocFor,
    parseMyText, parseImported, segVerses, resolveBookName, countChars, splitByWeights, BIBLECOM_VERSIONS, BIBLECOM_BOOK_ALIAS,
    TRANSLATIONS, TR_CODES, MAX_TRANSLATIONS,
    parseRef, parsePlacePath, placePath, canonicalPlacePath, rangeExists, verseNumbers, clampRange, shiftRange,
    morphLabelJa, morphShortJa, parseSenseValue, canonicalStrong, isProperNoun, verseRefText,
    buildCards, lemmaStrongsFor, expandCandidates, SENSE_CANDIDATES_NOTE,
    COLLECT_KINDS, COLLECT_BODY_MAX, wordCardPointer, sameWordCard, noteRow, collectedForRange, collectedVerseText,
    recordPlace, placeInChapter, withPlace, inRecordPlace, recordsInPlace, recordPlaceText,
    LINK_KINDS, linkRow, sameLink, pastelRow, samePastel, searchRow, isLookupRow, lookupRow, memoTag, SEARCH_SUMMARY_MAX,
    highlightRecordRow, sameHighlightRecord, highlightsForRange,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompareData = api;
})(typeof window !== 'undefined' ? window : globalThis);
