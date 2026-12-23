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
 *   const chs  = BookletBuilder.planExamples(plan, D); // #445：単語・ヒット冊子の代表例を選ぶ（D.lemma・D.verseIndex が要る）。
 *                                                     // chs：読み込むべき本文の章 [[書, 章]…]。そのトークンを D.exTokens に置く
 *   const out  = BookletBuilder.render(plan, D);     // out.html：冊子の HTML 文書
 *
 * opts：
 *   mode：'range' | 'hits' | 'word'
 *   range：{ book, ch, v1, v2 }（mode 'range'。v1 が null なら章全体）
 *   hits：{ title, url, note, allSenses, notes[], formLine, boldGis[], revSenses[], revCount, pairWords[], gis[] }（mode 'hits'。サンプルの hits.json と同じ形）
 *   word：{ strong, url }（mode 'word'。単語中心形：全語義を全文、用例と形は載せない）
 *         複数語（#468）：{ strongs:[…] }。選んだ語を Strong 番号順に並べた1冊（各項目は1語のときと同じ。1語なら従来と同じ冊子）
 *   date：生成日（YYYY-MM-DD）
 *   printView：true なら印刷用ビュー（ブラウザで印刷するための追加 CSS：自前配信の書体、柱〈書名・範囲とページ番号〉）を足す。
 *              false（既定）ならサンプル生成器とバイト単位で同じ HTML。
 *   assetBase：printView の書体の URL の前置き（既定 '/'）
 * D（読み込み済みのデータ）：
 *   books（books.json の NT 配列）、igsdIndex（igsd/index.json）、senseMap（igsd/sense-map-gi.json）、
 *   lemma(strong) → igsd/lemmas/<strong>.json、stats（booklet/nt-stats.json）、properNouns（proper-nouns/identifications.json の entries）、
 *   translit(s) → 翻字、
 *   mode 'range'：chTokens（bible_data/nt/<BOOK>/<ch>.json）。
 *     #482 本文ブロック：align（assets/data/alignment/JA1955/<BOOK>/<ch>.json）、jaText（translations/JA1955/<BOOK>/<ch>.json）。
 *     どちらも読めなければ null（その分は静寂：対応づけなしの表示に倒れる）
 *   mode 'hits'：tokens（ヒットのある章の bible_data トークンを並べたもの。KWIC の節と globalIdx の引き当てに使う）
 *   divided（任意。#488：igsd/divided.json）：判断が分かれる箇所の競合する候補。無ければ何も出さない（静寂）。
 *     箇所中心形はその箇所の該当トークン、単語中心形は代表例の該当トークンについて、語義の下に1行添える（ヒット冊子には出さない）
 *     #491：項目に理由（reason.ja）があれば、その行に続けて「理由」の1行を添える
 *   mode 'word'・'hits'（#445 代表例）：verseIndex（booklet/nt-verses.json）、exTokens（planExamples が返した章の bible_data トークン）、
 *     exAlign（#482：Map("<書> <章>" → その章の JA1955 アラインメント。読めなかった章は null で、その代表例は口語訳なし）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BookletBuilder = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LINK_HOST = 'moreskosh.com'; // 語ページへのリンク（https://moreskosh.com/ja/word/G…/）
  const LANG = 'ja';
  /* 表紙の版名（#498。ユーザー決定 2026-12-02）。切り替えはこの1か所だけ（例：第2回以降は「2026年版 第2回」）。サンプル生成器も BookletBuilder.EDITION_JA から読む */
  const EDITION_JA = '2026年版';
  /* 出典欄の GLAUx の行（ユーザー決定 2026-12-01。文言は指示どおり） */
  const CREDIT_GLAUX = 'LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく';

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const nfc = (s) => String(s).normalize('NFC');
  /* 件数の表示。語義の count は按分（NTSDB 0.5.0：複数割り振りの1件を候補数で割って配る）で小数になり得るので小数2桁まで */
  const num = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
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

  /* 用例の1語の組み立て（KWIC と代表例で共通）：NFC の語形＋後続の句読点 */
  const tokText = (t) => nfc(t.text) + (t.after || '');

  /* ───────── 代表例（キュー #445、ユーザー決定 2026-12-01） ─────────
     規則はここにだけ書く（/pdf の画面・scripts/build-booklet.cjs・組版サンプル生成器・scripts/build-booklet-data.cjs が同じ関数を使う）。
     - 対象：全文で載せる語義（単語中心形の全語義、検索から〈ヒット冊子〉で全文になる語義）。箇所中心形（range）には付けない
     - 候補：その語義に sense-map-gi で割り当てられた新約の用例（globalIdx）の節。未決定（lemmas の unresolved）は sense-map-gi に入らない。
       複数割り振り（NTSDB 0.5.0：値 "G…:1|2"＝候補の集合）の用例は、どの語義の代表例にもしない（確定した用例だけから選ぶ）
     - 選び方：節本文の字数が最も短い節。同じ字数なら新約の書（books.json の順）・章・節の順で最初の節
     - #637：確定した用例が1件も無く、候補（複数割り振り）としてだけ現れる語義には、候補の用例の節から同じ規則で1件選び、
       「候補として現れる箇所」の見出しで出す（確定した用例とは言わない）。確定した用例のある語義の選び方は変えない
     - 節本文：その節のトークンを本文の順に「NFC の語形＋after（句読点）」とし、半角空白1つで連結した文字列（用例行の組み立てと同じ）。
       字数はその文字列の Unicode コードポイント数（空白・句読点を含む）
     - 表示：箇所（書名 章:節）とその節のギリシャ語本文の全文。その語義が割り当てられた語（globalIdx が指すトークン）をすべて太字。
       要約は付けない（L-0）。割り当ての無い語義は何も出さない（静寂）
     - #482（ユーザー決定 2026-12-02）：ギリシャ語の下に、同じ節の口語訳（JA1955）を元の語順のまま並べる。日本語の文字列は
       アラインメントの区間を順に連結したもの（＝口語訳の節本文）。太字の語を含む区間（アラインメントで対応する部分）を太字にする。
       太字の語に対応する区間が無ければ日本語側は太字なし。アラインメントが読めない節は口語訳を付けない（静寂） */
  const verseText = (toks) => toks.map(tokText).join(' ');
  const verseLen = (toks) => [...verseText(toks)].length;
  const EX_CSS = `.ex { margin-top: 0.6mm !important; font-size: 8.6pt; line-height: 1.45; -webkit-column-break-inside: avoid; break-inside: avoid-column; }
.ex .ref { font-size: 7pt; color: var(--accent); font-family: "Noto Serif CJK JP", serif; margin-right: 1.4mm; }
.ex .exja { display: block; font-size: 8.2pt; }
`;
  const EX_HOWTO = '各語義の「代表例」は、その語義が割り当てられた新約の用例のうち節の本文（空白・句読点を含む字数）が最も短い節で、同じ字数なら新約の書・章・節の順で最初の節です。確定した用例が1件も無く候補としてだけ現れる語義には、候補の用例から同じ規則で1件を選び、「候補として現れる箇所」として示しています。その語義が割り当てられた語を太字にしています。ギリシャ語の下にその節の口語訳（1955）を添え、太字の語にアラインメントで対応する部分も太字にしています。';

  /* 新約の節の索引：[書, 章, 節, 先頭の globalIdx, 節本文の字数]（新約の書・章・節の順）。
     chapterTokens(書, 章) → その章の bible_data トークン。節の globalIdx が連続していなければ停止する */
  function buildVerseIndex(books, chapterTokens) {
    const verses = [];
    let next = null;
    for (const b of books) {
      for (let c = 1; c <= b.chapters; c++) {
        let cur = null;
        const flush = () => { if (cur) verses.push([b.key, c, cur.v, cur.gi, verseLen(cur.toks)]); };
        for (const t of chapterTokens(b.key, c)) {
          const gi = Number(t.globalIdx), v = Number(t.verse);
          if (next !== null && gi !== next) stop(`globalIdx が連続していない：${verseKey(t)}（${gi}、期待 ${next}）`);
          next = gi + 1;
          if (!cur || cur.v !== v) {
            flush();
            if (cur && v <= cur.v) stop(`節の順が想定外：${verseKey(t)}`);
            cur = { v, gi, toks: [] };
          }
          cur.toks.push(t);
        }
        flush();
      }
    }
    return { verses, ntTokens: next };
  }

  /* 語義（"G3056:1" の形）ごとに代表例を選ぶ。→ Map(語義 → { key, book, ch, verse, len, gis[] } | null) */
  function pickExamples(keys, senseMap, verseIndex, books) {
    const out = new Map(keys.map((k) => [k, null]));
    if (!keys.length) return out;
    const V = verseIndex.verses;
    const order = new Map(books.map((b, i) => [b.key, i]));
    const byKey = new Map(keys.map((k) => [k, new Map()])); // 語義 → Map(節の番号 → [globalIdx])
    const candByKey = new Map(keys.map((k) => [k, new Map()])); // #637：語義 → 候補（複数割り振り）の用例の Map(節の番号 → [globalIdx])
    const vOf = (gi) => { // gi を含む節（先頭の globalIdx が gi 以下で最大のもの）
      let lo = 0, hi = V.length - 1;
      if (!(gi >= V[0][3] && gi < verseIndex.ntTokens)) stop(`節の索引に無い globalIdx：${gi}`);
      while (lo < hi) { const m2 = (lo + hi + 1) >> 1; if (V[m2][3] <= gi) lo = m2; else hi = m2 - 1; }
      return lo;
    };
    const add = (m, gi) => {
      const vi = vOf(gi);
      if (!m.has(vi)) m.set(vi, []);
      m.get(vi).push(gi);
    };
    for (const gi of Object.keys(senseMap)) {
      const v = senseMap[gi];
      const m = byKey.get(v);
      if (m) { add(m, Number(gi)); continue; }
      /* 複数割り振り "G…:1|2"：候補に含まれる語義ごとに候補の用例として持つ（確定した用例の選び方には混ぜない） */
      const [strong, ids] = String(v).split(':');
      if (!ids || !ids.includes('|')) continue;
      for (const id of ids.split('|')) { const cm = candByKey.get(`${strong}:${id}`); if (cm) add(cm, Number(gi)); }
    }
    const cmp = (a, b) => V[a][4] - V[b][4] || order.get(V[a][0]) - order.get(V[b][0]) || V[a][1] - V[b][1] || V[a][2] - V[b][2];
    for (const [k, single] of byKey) {
      const cand = !single.size; // 確定した用例が無い語義だけ、候補の用例から選ぶ（#637）
      const m = cand ? candByKey.get(k) : single;
      if (!m.size) continue; // 用例なし：何も出さない
      const best = [...m.keys()].sort(cmp)[0];
      const [book, ch, verse, , len] = V[best];
      out.set(k, { key: k, book, ch, verse, len, cand, gis: m.get(best).sort((a, b) => a - b) });
    }
    return out;
  }

  /* 代表例の1行。toks はその節のトークン（本文の順）。索引の字数と本文が食い違えば停止する（索引の作り直し漏れ）。
     segs（#482）：その節の JA1955 アラインメントの区間（無ければ口語訳を付けない） */
  function exampleHtml(pick, toks, bookName, segs) {
    if (!pick) return '';
    if (!toks || !toks.length) stop(`代表例の節の本文が読み込まれていない：${pick.book} ${pick.ch}:${pick.verse}`);
    if (verseLen(toks) !== pick.len) stop(`代表例の節の字数が索引と食い違う：${pick.book} ${pick.ch}:${pick.verse}（本文 ${verseLen(toks)}、索引 ${pick.len}）`);
    const bold = new Set(pick.gis);
    if (toks.filter((u) => bold.has(Number(u.globalIdx))).length !== bold.size) stop(`代表例の該当語が節に無い：${pick.key} ${pick.book} ${pick.ch}:${pick.verse}`);
    const gk = toks.map((u) => (bold.has(Number(u.globalIdx)) ? `<b>${esc(tokText(u))}</b>` : esc(tokText(u)))).join(' ');
    let ja = '';
    if (segs && segs.length) {
      const boldIdx = new Set(toks.filter((u) => bold.has(Number(u.globalIdx))).map((u) => Number(u.tokenIndex)));
      ja = `<span class="exja">${segs.map((s) => ((s.tokens || []).some((k) => boldIdx.has(k)) ? `<b>${esc(s.t)}</b>` : esc(s.t))).join('')}</span>`;
    }
    return `<p class="ex"><span class="k">${pick.cand ? '候補として現れる箇所' : '代表例'}</span><span class="ref">${esc(bookName)} ${esc(pick.ch)}:${esc(pick.verse)}</span> <span class="gk" lang="grc">${gk}</span>${ja}</p>`;
  }

  /* ───────── 判断が分かれる箇所（キュー #488、ユーザー決定 2026-12-02・03） ─────────
     divided.json の項目の競合を1行にする。読みテキスト型は候補をすべて並べる（どれが割り当て側かは決めない）。
     語義参照型は同じ見出し語の別語義への参照。refs：その行が指す箇所（"3:25" など。空なら箇所を付けない）
     → '<p class="rl dv">…</p>'（.rl は印刷のページ組の最小単位〈pdf-quota.js の LEAF_SEL〉に含まれる）
       ＋ 理由があれば '<p class="rl dvr">…</p>'（#491） */
  function dividedLine(entry, data, refs) {
    let body;
    if (entry.kind === 'reading') body = `${entry.axis ? `（${entry.axis}）` : ''}${entry.readings.map((r) => r.ja).join('／')}`;
    else {
      const s = data.senses.find((x) => String(x.id) === String(entry.rivalSense));
      if (!s) stop(`競合する語義が無い：${entry.strong} 語義 ${entry.rivalSense}`);
      body = `語義${entry.rivalSense}「${s.label}」とも読める`;
    }
    /* #491：理由（項目単位、日本語のみ）を競合の行に続けて1行。別の .rl にして、ページ組では独立した最小単位にする */
    const reason = entry.reason && entry.reason.ja ? `<p class="rl dvr"><span class="k">理由</span>${esc(entry.reason.ja)}</p>` : '';
    return `<p class="rl dv"><span class="k">読みが分かれる</span>${refs.length ? `<span class="refs">${esc(refs.join('、'))}</span> ` : ''}${esc(body)}</p>` + reason;
  }
  /* 該当トークン（globalIdx の列）について、語義ごとの競合の行。→ 項目（entries の添字）ごとに1行。
     sid（任意）：その語義の項目だけを出す。複数割り振り（NTSDB 0.5.0）のトークンは候補の語義すべての用例行に入るので、
     競合の行は divided.json の項目の語義の下にだけ出す（二重に出さない） */
  function dividedLines(DV, gis, data, refOf, sid) {
    if (!DV || !DV.byGi) return '';
    const byEntry = new Map();
    for (const gi of gis) {
      const vid = DV.byGi[String(gi)];
      if (!vid) continue;
      const d = DV.tokens[vid];
      if (sid != null && String(d.sense) !== String(sid)) continue;
      if (!byEntry.has(d.entry)) byEntry.set(d.entry, []);
      const r = refOf(gi, d);
      if (r && !byEntry.get(d.entry).includes(r)) byEntry.get(d.entry).push(r);
    }
    return [...byEntry.entries()].sort((a, b) => a[0] - b[0]).map(([i, refs]) => {
      const entry = DV.entries[i];
      if (entry.strong !== data.strong) stop(`divided.json の項目と見出し語が食い違う：${entry.strong} / ${data.strong}`);
      return dividedLine(entry, data, refs);
    }).join('');
  }

  /* ───────── 本文ブロック（キュー #482、ユーザー決定 2026-12-02）。箇所中心形（range）にだけ置く ─────────
     - 単位：ギリシャ語の文。文の区切りは SBLGNT の句読点のうち文末のもの（「.」と疑問符「;」）。上点「·」（コロン・セミコロン相当）
       と「,」では区切らない。範囲が文の途中で始まる・終わる場合は、範囲の端がそのまま単位の端
     - 冊子は「その単位の本文ブロック＋その単位に初めて現れる見出し語の項目」の繰り返し（本人決定 2026-12-02、#482 の仕様変更）
     - 本文ブロックは節ごとに1塊（.vs）。文が節の途中で切れれば、その節は前後の単位に分かれて2回出る（それぞれの部分だけ）
     - 主の行は口語訳（JA1955）。アラインメント（assets/data/alignment/JA1955）の区間ごとに、対応するギリシャ語（SBLGNT＝bible_data の
       トークン。語形＋後続の句読点）をその区間の真下に置く。ギリシャ語には節の中の語順番号（tokenIndex）を付ける
     - 日本語の区間は割らない：一つの区間が二つの文の語に対応するとき、または節の中で日本語の区間の順が文の順と入れ替わるときは、
       その文同士を1単位にまとめる（日本語を切り刻まず、ギリシャ語も単位をまたがせないため）
     - 対応するギリシャ語のない区間は、同じ節の直前の区間と同じ単位（節の初めでは直後の区間、節に対応が一つも無ければ節の最初の語の単位、
       ギリシャ語の無い節は直前の単位）に置く。区間の注記（note）は載せない
     - 対応する日本語のないギリシャ語は落とさず、同じ単位・同じ節の直前の語（無ければ直後の語）と同じ区間の下に、語順の位置に置く（灰色）。
       どちらも無ければ、その節のその単位の末尾に日本語の空いた区間を立てて置く（ほかの区間に寄せると対応を示してしまうため）
     - アラインメントの無い節は口語訳の節本文を1区間（対応なし）とし、口語訳も無ければギリシャ語だけ */
  const TX_CSS = `.tx { margin: 0 0 3mm; }
.ents + .tx { margin-top: 1.6mm; }
.tx .ba-h { display: flex; align-items: center; gap: 2.4mm; margin: 0 0 2mm; break-after: avoid; page-break-after: avoid; }
.tx .ba-h::before { content: ""; width: 1.6mm; height: 5.2mm; background: var(--ink); border-radius: 0.3mm; flex: none; }
.tx .ba-h h2 { margin: 0; font-size: 10.5pt; font-weight: 700; letter-spacing: 0.08em; font-family: "Noto Serif CJK JP", serif; }
.tx .ba-h::after { content: ""; flex: 1; border-top: 0.6pt solid var(--ink); }
.tx .bx { background: #f1f6ee; border-radius: 2.4mm; padding: 3mm 3.6mm 1.6mm; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.tx .vs { break-inside: avoid; page-break-inside: avoid; margin: 0 0 1.2mm; line-height: 1.25; }
.tx .vn { display: inline-block; vertical-align: top; min-width: 4.4mm; font-size: 7pt; line-height: 1.9; color: var(--accent); font-family: "Noto Serif CJK JP", serif; }
.tx .sg { display: inline-block; vertical-align: top; margin: 0 1.8mm 0.9mm 0; }
.tx .ja { display: block; font-size: 9.2pt; line-height: 1.45; }
.tx .ja:empty::before { content: "\\00a0"; }
.tx .gw { display: block; font-size: 7.8pt; line-height: 1.35; font-family: "Noto Serif", "Noto Serif CJK JP", serif; }
.tx .w { white-space: nowrap; }
.tx .w.na { color: var(--sub); }
.tx .wn { font-size: 5.2pt; color: var(--accent); vertical-align: 1mm; margin-left: 0.2mm; }
`;
  const TX_HOWTO = '本文はギリシャ語の文（句読点の「.」「;」まで）ごとに区切り、その文の本文の後に、その文で初めて出る見出し語の項目を置いています。本文は薄緑の箱に入れ、口語訳（1955）の各部分の下に、アラインメントで対応するギリシャ語（SBLGNT）を置き、ギリシャ語の右の数字は節の中の語順です。対応する日本語のない語は灰色にし、直前の語（節や文の初めでは直後の語）と同じ部分の下に置いています。日本語の一つの部分が二つの文にまたがるときは、その文同士をまとめて一つにしています。';
  const CREDIT_JA = '日本語本文：『聖書 口語訳』（日本聖書協会、1955年）。ギリシャ語本文との対応づけ（アラインメント）は本プロジェクト作成';
  const SENT_END = /[.;;]/;

  /* 範囲を単位に分け、単位ごとの本文ブロックの HTML と、トークン（globalIdx）→ 単位の番号を返す。
     r：{ book, ch, v1, v2 }（v1 が null なら章全体）。chTokens：その章の bible_data トークン（本文の順）。
     align：その章の JA1955 アラインメント（無ければ null）。jaText：その章の口語訳（translations/JA1955。無ければ null）
     → { units: [html…], unitOfGi: Map(globalIdx → 単位の番号) } */
  function textUnits(r, chTokens, align, jaText) {
    const ch = Number(r.ch);
    const v1 = r.v1 != null ? Number(r.v1) : null, v2 = r.v2 != null ? Number(r.v2) : v1;
    const inR = (v) => v1 == null || (v >= v1 && v <= v2);
    const A = align && align.translation === 'JA1955' && align.book === r.book && Number(align.chapter) === ch && align.verses ? align.verses : {};
    const J = jaText && jaText.book === r.book && Number(jaText.chapter) === ch && jaText.verses ? jaText.verses : {};
    const gByV = new Map();
    for (const t of chTokens) { const v = Number(t.verse); if (!inR(v)) continue; if (!gByV.has(v)) gByV.set(v, []); gByV.get(v).push(t); }
    const vs = [...new Set([...gByV.keys(), ...Object.keys(A).map(Number), ...Object.keys(J).map(Number)])].filter((v) => Number.isInteger(v) && inR(v)).sort((a, b) => a - b);

    /* 1. 文：範囲のトークンを本文の順にたどり、文末の句読点の後で区切る */
    const sentOf = new Map(); // "節:語順" → 文の番号
    let ns = 0;
    const tokOrder = [];
    for (const v of vs) {
      const toks = gByV.get(v) || [];
      toks.forEach((t, i) => { if (Number(t.tokenIndex) !== i + 1) stop(`節の語順（tokenIndex）が 1〜${toks.length} の連番でない：${r.book} ${ch}:${v}`); });
      for (const t of toks) { tokOrder.push(t); sentOf.set(`${v}:${t.tokenIndex}`, ns); if (SENT_END.test(t.after || '')) ns++; }
    }
    const lastTok = tokOrder[tokOrder.length - 1];
    const nSent = lastTok && SENT_END.test(lastTok.after || '') ? ns : ns + 1;

    /* 節ごとの区間（アラインメントの検証つき） */
    const segsOf = new Map();
    for (const v of vs) {
      const a = A[String(v)], j = J[String(v)];
      const segs = a && Array.isArray(a.segments) ? a.segments : j ? [{ t: j, tokens: null }] : [];
      const n = (gByV.get(v) || []).length, seen = new Set();
      for (const sg of segs) for (const k of (sg.tokens || [])) {
        if (!Number.isInteger(k) || k < 1 || k > n) stop(`アラインメントの語順が節の外：${r.book} ${ch}:${v} の ${k}`);
        if (seen.has(k)) stop(`アラインメントで同じ語が2つの区間にある：${r.book} ${ch}:${v} の ${k}`);
        seen.add(k);
      }
      segsOf.set(v, segs);
    }

    /* 2. 日本語の区間を割らないための結合：区間が文をまたぐ・節の中で区間の順が文の順と入れ替わる → その文の間では区切らない */
    const glue = new Array(Math.max(0, nSent - 1)).fill(false); // glue[i]：文 i と i+1 を同じ単位にする
    const glueRange = (a, b) => { for (let i = a; i < b; i++) glue[i] = true; };
    for (const v of vs) {
      let maxSeen = -1;
      for (const sg of segsOf.get(v)) {
        const ss = (sg.tokens || []).map((k) => sentOf.get(`${v}:${k}`));
        if (!ss.length) continue;
        const mn = Math.min(...ss), mx = Math.max(...ss);
        if (mn < mx) glueRange(mn, mx);
        if (maxSeen > mn) glueRange(mn, maxSeen);
        maxSeen = Math.max(maxSeen, mx);
      }
    }
    const unitOfSent = [];
    for (let i = 0, u = 0; i < nSent; i++) { unitOfSent.push(u); if (i < nSent - 1 && !glue[i]) u++; }
    const nUnits = nSent ? unitOfSent[nSent - 1] + 1 : 1;
    const unitOfTok = (v, k) => unitOfSent[sentOf.get(`${v}:${k}`)];

    /* 3. 単位ごと・節ごとに区間とギリシャ語を振り分ける */
    const rowsByUnit = Array.from({ length: nUnits }, () => []);
    const unitOfGi = new Map();
    let carry = 0; // ギリシャ語の無い節を置く単位（直前の単位）
    for (const v of vs) {
      const toks = gByV.get(v) || [];
      const segs = segsOf.get(v);
      const owner = new Map();
      segs.forEach((sg, i) => { for (const k of (sg.tokens || [])) owner.set(k, i); });
      /* 区間の単位：対応する語の単位。語の無い区間は直前の区間（無ければ直後、それも無ければ節の最初の語、ギリシャ語が無ければ直前の単位） */
      const segU = segs.map((sg) => ((sg.tokens || []).length ? unitOfTok(v, sg.tokens[0]) : null));
      for (let i = 0; i < segU.length; i++) if (segU[i] == null && i > 0) segU[i] = segU[i - 1];
      for (let i = segU.length - 1; i >= 0; i--) if (segU[i] == null && i < segU.length - 1) segU[i] = segU[i + 1];
      const fallbackU = toks.length ? unitOfTok(v, 1) : carry;
      for (let i = 0; i < segU.length; i++) if (segU[i] == null) segU[i] = fallbackU;

      const groups = segs.map((sg, i) => ({ t: sg.t, u: segU[i], words: [] }));
      const rest = new Map(); // 単位 → 対応する区間の無い語
      for (let k = 1; k <= toks.length; k++) {
        const t = toks[k - 1], u = unitOfTok(v, k);
        unitOfGi.set(Number(t.globalIdx), u);
        if (owner.has(k)) { groups[owner.get(k)].words.push({ t, k, al: true }); continue; }
        const same = (j) => owner.has(j) && unitOfTok(v, j) === u;
        let j = k - 1;
        while (j >= 1 && !same(j)) j--;
        if (j < 1) { j = k + 1; while (j <= toks.length && !same(j)) j++; }
        if (j >= 1 && j <= toks.length) groups[owner.get(j)].words.push({ t, k, al: false });
        else { if (!rest.has(u)) rest.set(u, []); rest.get(u).push({ t, k, al: false }); }
      }
      for (const [u, words] of rest) groups.push({ t: '', u, words });
      for (const g of groups) g.words.sort((a, b) => a.k - b.k);
      const us = [...new Set(groups.map((g) => g.u))].sort((a, b) => a - b);
      for (const u of us) {
        const sg = groups.filter((g) => g.u === u).map((g) => `<span class="sg"><span class="ja">${esc(g.t)}</span>${g.words.length ? `<span class="gw" lang="grc">${g.words.map((w) => `<span class="w${w.al ? '' : ' na'}">${esc(nfc(w.t.text))}<span class="wn">${w.k}</span>${esc(w.t.after || '')}</span>`).join(' ')}</span>` : ''}</span>`).join('');
        rowsByUnit[u].push(`<div class="vs"><span class="vn">${v}</span>${sg}</div>`);
      }
      if (us.length) carry = us[us.length - 1];
    }
    /* #579：本文エリア。文ごとの本文ブロックを薄緑の角丸の箱（.bx）に入れる。見出し「聖書本文」は最初の箱の直前だけ（本人決定 2026-12-08）。
       見出しは section.tx の中（箱の外）に置く：続き方式（page-split.build）が section ごと外せるようにするため */
    return { units: rowsByUnit.map((rows, u) => `<section class="tx">\n${u === 0 ? '<div class="ba-h"><h2>聖書本文</h2></div>\n' : ''}<div class="bx">\n${rows.join('\n')}\n</div>\n</section>`), unitOfGi };
  }

  /* 本文ブロックと項目を交互に並べた main の中身。list：見出し語の項目（初出順）。entryHtml(e) → 項目の HTML。
     項目は、その見出し語の最初のトークンの単位の本文ブロックの後に置く（2段組の .ents） */
  function interleave(tu, list, entryHtml) {
    const byUnit = tu.units.map(() => []);
    for (const e of list) {
      const t0 = e.toks.length ? e.toks[0].t : null;
      const u = t0 ? tu.unitOfGi.get(Number(t0.globalIdx)) : undefined;
      if (u == null) stop('見出し語の最初の語が本文ブロックの単位に無い：' + e.key);
      byUnit[u].push(entryHtml(e));
    }
    return tu.units.map((h, u) => h + (byUnit[u].length ? `\n<div class="ents">\n${byUnit[u].join('\n')}\n</div>` : '')).join('\n');
  }

  /* 章のアラインメントから1節の区間を取り出す（書・章・翻訳が合わなければ null） */
  function alignSegs(al, book, ch, v) {
    if (!al || al.translation !== 'JA1955' || al.book !== book || Number(al.chapter) !== Number(ch) || !al.verses) return null;
    const x = al.verses[String(v)];
    return x && Array.isArray(x.segments) ? x.segments : null;
  }

  /* 全文で載せる語義（中心の語義）：範囲モードは番号順。ヒットはヒット件数の多い順（同数は番号順）。全語義は番号順。
     語義ラベル一致（revSenses）の語義を先に置く */
  const revOf = (REV, strong) => REV.filter((r) => r.strong === strong).map((r) => r.sense).sort((a, b) => Number(a) - Number(b));
  function centralOf(P, e, data) {
    const hitN = (sid) => e.toks.filter((x) => x.senses.includes(sid)).length;
    const revIds = P.HITS ? revOf(P.REV, e.strong) : [];
    return P.ALL_SENSES ? data.senses.map((x) => String(x.id))
      : [...new Set([...revIds, ...[...new Set(e.toks.flatMap((x) => x.senses))].sort((a, b) => (P.HITS ? hitN(b) - hitN(a) : 0) || Number(a) - Number(b))])];
  }

  /* 代表例の計画（plan と render の間に呼ぶ。語義ファイル D.lemma と節の索引 D.verseIndex が要る）。
     P.examples に選んだ代表例を置き、読み込むべき本文の章 [[書, 章], …]（新約の順）を返す。呼び出し側はその章のトークンを D.exTokens に置く */
  function planExamples(P, D) {
    if (!P.EX) { P.examples = null; return []; }
    if (!D.verseIndex) stop('節の索引（booklet/nt-verses.json）が読み込まれていない');
    const keys = [];
    for (const e of P.list) {
      if (!e.ngsd) continue;
      const data = D.lemma(e.strong);
      if (!data) stop('語義ファイルが読み込まれていない：' + e.strong);
      for (const sid of centralOf(P, e, data)) keys.push(`${e.strong}:${sid}`);
    }
    P.examples = pickExamples(keys, D.senseMap, D.verseIndex, D.books);
    const need = new Map();
    for (const p of P.examples.values()) if (p) need.set(p.book + ' ' + p.ch, [p.book, p.ch]);
    const order = new Map(D.books.map((b, i) => [b.key, i]));
    return [...need.values()].sort((a, b) => order.get(a[0]) - order.get(b[0]) || a[1] - b[1]);
  }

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
    let WORDS = null;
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
      /* 単語中心形。複数語（#468）は Strong 番号順（番号部分の数値→全体の文字列）に並べる。1語は従来どおり */
      const given = Array.isArray(opts.word.strongs) && opts.word.strongs.length ? opts.word.strongs : [opts.word.strong];
      const numOf = (st) => Number(String(st).slice(1).replace(/\D.*/, ''));
      WORDS = [...new Set(given)].sort((a, b) => numOf(a) - numOf(b) || (a < b ? -1 : a > b ? 1 : 0));
      for (const st of WORDS) if (!igsdByStrong.has(st)) stop('NTSDB に無い見出し語：' + st);
      const lab = (st) => `${nfc(igsdByStrong.get(st).lemma)}（${st}）`;
      rangeJa = WORDS.length <= 3 ? WORDS.map(lab).join('・') : `選んだ ${WORDS.length} 語（${lab(WORDS[0])} ほか）`;
    }

    /* キー：NTSDB の割り当てがあれば割り当て元の見出し語の strong、無ければ lemma（アクセント・大文字を無視）。 */
    const entries = new Map();
    for (const t of rangeTokens) {
      const sm = senseMap[String(t.globalIdx)];
      const key = sm ? sm.split(':')[0] : 'X:' + loose(t.lemma);
      if (!entries.has(key)) entries.set(key, { key, ngsd: !!sm, strong: sm ? key : t.strong, strongsX: new Set(), lemmaIds: new Set(), lemma: sm ? nfc(igsdByStrong.get(key).lemma) : nfc(t.lemma), toks: [] });
      const e = entries.get(key);
      if (!sm) { e.strongsX.add(t.strong); e.lemmaIds.add(t.lemmaId); }
      /* 複数割り振り（NTSDB 0.5.0）：値 "G…:1|2" は候補の集合。senses に候補を全部持ち、どれか1つに決めない */
      const sv = sm ? sm.split(':')[1] : null;
      e.toks.push({ t, sense: sv, senses: sv ? sv.split('|') : [], multi: !!sv && sv.includes('|') });
    }
    if (MODE === 'word') {
      for (const s of WORDS) entries.set(s, { key: s, ngsd: true, strong: s, strongsX: new Set(), lemmaIds: new Set(), lemma: nfc(igsdByStrong.get(s).lemma), toks: [], posClasses: (D.stats.headwordPos || {})[s] || [] });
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
    const ALL_SENSES = MODE === 'word' ? list.every((e) => e.ngsd) : !!(HITS && HITS.allSenses && list.length === 1 && list[0].ngsd);

    return {
      opts, MODE, HITS, REV, ALL_SENSES, NO_HERE: MODE === 'word',
      EX: MODE !== 'range', // #445：代表例を付けるか（箇所中心形には付けない）
      TX: MODE === 'range', // #482：本文ブロックを付けるか（箇所中心形のみ）
      WORDS, BOOK, CH, V1, V2, rangeJa, rangeTokens, byVerse, list, bookByKey, igsdByStrong,
      needLemmas: list.filter((e) => e.ngsd).map((e) => e.strong),
    };
  }

  /* ───────── 組版 ───────── */
  function render(P, D) {
    const { WORDS, HITS, REV, ALL_SENSES, NO_HERE, MODE, CH, rangeJa, rangeTokens, byVerse, list, bookByKey, igsdByStrong, EX, TX } = P;
    const WORD = MODE === 'word';
    const DATE = P.opts.date;
    const translit = D.translit;
    const warnings = [];
    const omitted = { noNgsd: [], noDef: [] };
    const counts = D.stats.counts;

    /* #445：代表例（planExamples で選んだもの）。本文は D.exTokens（選んだ節の章） */
    if (EX && !P.examples) stop('代表例が計画されていない（planExamples を render の前に呼ぶ）');
    const exByVerse = new Map();
    if (EX) for (const t of (D.exTokens || [])) { const vk = verseKey(t); if (!exByVerse.has(vk)) exByVerse.set(vk, []); exByVerse.get(vk).push(t); }
    const exHtml = (strong, sid) => {
      const p = P.examples.get(`${strong}:${sid}`);
      return p ? exampleHtml(p, exByVerse.get(`${p.book} ${p.ch}:${p.verse}`), bookByKey.get(p.book).name, alignSegs(D.exAlign && D.exAlign.get(`${p.book} ${p.ch}`), p.book, p.ch, p.verse)) : '';
    };
    const refLabel = (t) => (HITS && !WORD ? `${bookByKey.get(t.book).name} ${t.chapter}:${t.verse}` : `${CH}:${t.verse}`);
    /* 用例ごとの確信度は印字しない（ユーザー決定 2026-12-01、キュー #435） */
    const confOf = () => '';
    const refJa = (r) => { const x = /^(\S+)\s+(.+)$/.exec(r); const b = x && bookByKey.get(x[1]); return b ? `${b.name} ${x[2]}` : r; };

    /* KWIC（その箇所の用例：節の中の語を前後5語で示す） */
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
    /* cand：複数割り振りの用例（この語義は候補の1つ）。確定ではないことを「候補」の印で示す */
    const hereLi = (t, cand) => `<li${HITS ? ' class="lg"' : ''}><span class="ref">${esc(refLabel(t))}</span>${confOf(t)}${cand ? ' <span class="cand" title="複数の語義の候補です。確定した語義ではありません。">候補</span>' : ''} <span class="gk" lang="grc">${kwic(t)}</span></li>`;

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

        /* 中心の語義（全文で載せる語義）：centralOf */
        const central = centralOf(P, e, data);
        for (const sid of central) {
          const s = data.senses.find((x) => String(x.id) === sid);
          const cnt = idx.senses.find((x) => String(x.id) === sid).count;
          if (!s.def) omitted.noDef.push(`${e.strong}:${sid}`);
          const here = NO_HERE ? [] : e.toks.filter((x) => x.senses.includes(sid));
          /* #488：箇所中心形はこの箇所の該当トークン、単語中心形は代表例の該当トークン */
          const dv = MODE === 'range' ? dividedLines(D.divided, here.map((x) => Number(x.t.globalIdx)), data, (gi, d) => refLabel(here.find((x) => Number(x.t.globalIdx) === gi).t), sid)
            : WORD && EX ? (() => { const p = P.examples.get(`${e.strong}:${sid}`); return p && !p.cand ? dividedLines(D.divided, p.gis, data, () => '') : ''; })() : '';
          h.push(`<div class="cs"><p class="cl"><span class="sn">${esc(sid)}</span><span class="lb">${esc(s.label)}</span> <span class="cnt">${`新約 ${num(cnt)}回`}</span>${tagHtml(data, s)}</p>` +
            (s.def ? `<p class="df">${esc(s.def)}</p>` : '') + (EX ? exHtml(e.strong, sid) : '') +
            (here.length ? `<ul class="here">${here.map((x) => hereLi(x.t, x.multi)).join('')}</ul>` : '') + dv + '</div>');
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
    /* #482：箇所中心形は「文ごとの本文ブロック＋その文に初めて出る見出し語の項目」の繰り返し */
    const body = TX ? interleave(textUnits({ book: P.BOOK, ch: P.CH, v1: P.V1, v2: P.V2 }, D.chTokens, D.align || null, D.jaText || null), list, entryHtml) : list.map(entryHtml).join('\n');

    const CREDITS = [
      '語義：NTSDB（New Testament Sense Database、本プロジェクト作成）。語義の確定は Abbott-Smith と用例分析を基礎とし、判断の分かれる箇所では BDAG を参照して照合しました。語義ラベルと定義はすべて本プロジェクトの独自記述で、BDAG の本文は含みません。',
      /* ユーザー決定（2026-12-01、#438 の追加指示）：根拠タグ（新約・LXX／新約・使徒教父 等）の判定の出典。組版サンプルには無い行で、
         「サンプルと同一」より優先する。scripts/check-booklet-parity.cjs はこの行だけを差として照合する */
      CREDIT_GLAUX,
      'ギリシャ語本文・形態：SBLGNT（© SBL / Faithlife、CC BY 4.0）／MACULA Greek（© Biblica, Inc.、CC BY 4.0）に基づく派生データ',
      CREDIT_JA, // #482：本文ブロック・代表例の口語訳
      '書体：Noto Serif CJK JP・Noto Serif（SIL Open Font License 1.1）',
    ];

    /* 単語中心形（単語 URL）の冒頭：NTSSV の単語中心形サンプル（docs/samples/ntssv-pdf/logos-g3056）と同じ構成を日本語で */
    const wordIdx = WORD && WORDS.length === 1 ? igsdByStrong.get(WORDS[0]) : null;
    const headDl = WORD
      ? (wordIdx
        ? `<dt>見出し語</dt><dd class="q">${esc(nfc(wordIdx.lemma))}・${esc(wordIdx.strong)}</dd>
<dt>出現</dt><dd>新約 ${num(wordIdx.total)}語</dd>`
        : `<dt>見出し語</dt><dd class="q">${WORDS.map((st) => `${esc(nfc(igsdByStrong.get(st).lemma))}・${esc(st)}`).join('、')}</dd>
<dt>出現</dt><dd>新約 ${num(WORDS.reduce((n, st) => n + igsdByStrong.get(st).total, 0))}語（${WORDS.length}語の合計）</dd>`)
      : HITS ? `<dt>検索</dt><dd class="q">${esc(HITS.url)}</dd>
<dt>ヒット</dt><dd>新約 ${num(rangeTokens.length)}語${HITS.note ? `（${esc(HITS.note)}）` : ''}${HITS.revCount ? `　語義ラベル一致 ${num(HITS.revCount.senses)}語義（${num(HITS.revCount.headwords)}見出し語）` : ''}</dd>` : `<dt>範囲</dt><dd>${esc(rangeJa)}（${num(rangeTokens.length)}語）</dd>`;
    const howto1 = WORD
      ? (WORDS.length > 1 ? `選んだ ${WORDS.length} 語を Strong 番号順に並べています。各語の<b>全語義を全文で</b>、` : '一つの見出し語なので、その語の<b>全語義を全文で</b>、') + '番号・ラベル・新約での件数・定義・代表例とともに載せています。語義の後にフレーズを置いています。' + EX_HOWTO + '代表例のほかの本文の用例と形はこの単語中心形には載せていません。項目の下のリンク先（語ページ）にあります。'
      : (HITS ? (ALL_SENSES
        ? '検索が一つの見出し語に解決されるので、その語の全語義を全文で載せ、ヒットした用例をそれぞれの語義の下に置いています。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、語義（番号・ラベル・新約での件数・定義・ヒットした用例）、フレーズ、ヒットした形の順です。'
        : '収録順は検索結果の中での初出順（新約の書・章・節の順）。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、ヒットした用例で使われた語義（ヒットの多い順。番号・ラベル・新約での件数・定義・ヒットした用例）、他の語義の一覧（ラベル・件数）、フレーズ、ヒットした形の順に載せています。' + (HITS.allSenses ? '検索が複数の見出し語にまたがるので、全語義を全文にはせず、ヒットした語義だけを全文、他の語義は1行にしています。' : '') + (REV.length ? '語義ラベルに当たった語義は、ヒットした用例の語義より先に全文で載せています。' : '')) + EX_HOWTO
        : '収録順は範囲内での初出順。各項目は見出し（原形・Strong 番号・品詞・新約での総出現数）、この箇所で使われた語義（番号・ラベル・新約での件数・定義・この箇所の用例）、他の語義の一覧（ラベル・件数）、フレーズ、この箇所に出た形の順に載せています。' + (TX ? TX_HOWTO : '')) + '固有名詞は語義の代わりに、同定データがあるものは同定（その名前が誰・何を指すか。役割・表記を含む）を載せ、データのないものは見出しと用例のみです。代名詞と冠詞（限定詞）は語義を分けず、見出しと用例と文法の形のみを示します。他の語義の定義と用例は、項目の末尾のリンク先（語ページ）にあります。';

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
${TX ? '.ents' : 'main'} { -webkit-column-count: 2; -webkit-column-gap: 7mm; -webkit-column-rule: 0.3pt solid var(--rule); column-count: 2; column-gap: 7mm; column-rule: 0.3pt solid var(--rule); }
.en { -webkit-column-break-inside: avoid; break-inside: avoid-column; margin: 0 0 3.2mm; padding-bottom: 2.4mm; border-bottom: 0.3pt solid #ddd; }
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
.cand { font-size: 6.5pt; color: var(--sub); border: 0.2mm solid var(--sub); border-radius: 0.6mm; padding: 0 0.6mm; }
.df { margin-top: 0.4mm !important; text-align: justify; }
.rl { font-size: 7.8pt; margin-top: 0.6mm !important; }
.rl .refs { color: var(--sub); font-size: 7pt; }
ul.here { list-style: none; margin: 0.6mm 0 0; padding: 0; }
ul.here li { font-size: 8.6pt; line-height: 1.45; padding-left: 7mm; text-indent: -7mm; }
${HITS ? `/* --hits：1項目や1語義が1段に収まらないこと（単一見出し語の全語義、用例の多い語義など）があるので、段をまたげるようにする。
   語義名の直後と、用例1行の途中では改段しない */
.en, .cs { -webkit-column-break-inside: auto; break-inside: auto; }${NO_HERE ? '\n.cs, .id { -webkit-column-break-inside: avoid; break-inside: avoid-column; }\nmain { -webkit-column-count: 1; column-count: 1; }' : ''}
.cl, .df { -webkit-column-break-after: avoid; break-after: avoid-column; }
ul.here li { -webkit-column-break-inside: avoid; break-inside: avoid-column; }
ul.here li.lg { padding-left: 0; text-indent: 0; }
ul.here li.lg .ref { width: auto; margin-right: 1.4mm; }
.cf { font-size: 6.8pt; color: var(--sub); margin-right: 1.4mm; }
.hl { text-decoration: underline dotted; text-decoration-thickness: 0.3pt; text-underline-offset: 0.5mm; }
header.cv p.fline { margin: 2mm 0 0; font-size: 9.4pt; }
.howto.hn { background: #f6f6f1; }
.howto.hn p + p { margin-top: 1mm; }
` : ''}${EX ? EX_CSS : ''}${TX ? TX_CSS : ''}ul.here .ref { display: inline-block; width: 7mm; text-indent: 0; font-size: 7pt; color: var(--accent); font-family: "Noto Serif CJK JP", serif; }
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
<dt>版</dt><dd>${esc(EDITION_JA)}</dd>
<dt>生成日</dt><dd>${esc(DATE)}</dd>
<dt>語義</dt><dd>NTSDB（New Testament Sense Database）</dd>
</dl>${HITS && HITS.formLine ? `\n<p class="fline">${HITS.formLine}</p>` : ''}
</header>
${HITS && HITS.notes && HITS.notes.length ? `<div class="howto hn">\n${HITS.notes.map((n) => `<p>${n}</p>`).join('\n')}\n</div>\n` : ''}<div class="howto">
${`<p>${howto1}</p>
<p>語義の右のタグは、その語義の裏づけの範囲です。<b>新約のみ</b>：LXX・使徒教父に用例がなく、新約の用例のみに基づく。<b>新約・LXX</b>：新約の用例から立て、LXX の用例で裏づけを確認した。<b>新約・使徒教父</b>：同、使徒教父の用例で確認した。<b>新約・LXX・使徒教父</b>：同、LXX と使徒教父の両方で確認した。タグのない語義は、辞書との照合を経て新約の用例に割り当てたものです。</p>`}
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
    /* #769：題には検索語・検索 URL の値がそのまま入る。<style> の中では HTML の文字参照（esc）が効かず、「</style>」で <style> を抜けられるため、
       < と改行は CSS の文字エスケープ（\3c など）にする。刷られる文字は変わらない */
    const cssStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[<\n\r\f]/g, (c) => '\\' + c.charCodeAt(0).toString(16) + ' ') + '"';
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
      .replace('</style>', () => extra + '</style>');   /* 関数で渡す：題の中の $' などを置換の記号として読ませない（#769） */
  }

  return { plan, render, loose, BookletError, LINK_HOST, POS, withPrintView, CREDIT_GLAUX, CREDIT_JA, EDITION_JA,
    /* #482 本文ブロック（サンプル生成器と共用） */
    textUnits, interleave, alignSegs, TX_CSS, TX_HOWTO,
    /* #445 代表例（サンプル生成器・生成スクリプトと共用） */
    planExamples, pickExamples, buildVerseIndex, exampleHtml, verseText, verseLen, EX_CSS, EX_HOWTO,
    /* #488 判断が分かれる箇所（サンプル生成器と共用） */
    dividedLines };
});
