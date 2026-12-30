/**
 * compare-copy.js — FishGate の「この箇所の書き出し」の中身（キュー #686 → #935）
 *
 * 開いている箇所の、命題・選んだ翻訳・記録・見たものを節の順に並べ、書式つき（HTML）・Markdown・テキスト・Word の4つの形にする。
 * 4つの形は必ず同じ組み立て（blocks）から作るので、入る項目と順は一致する。
 *
 *   itemsOf(input)              一覧に並ぶ項目（節の順 → 種類の順）。1つの項目＝{ id, v, kind, on（初期チェック）, … }
 *   picked(item, choice)        いまチェックが付いているか。手の操作（choice の on／off）が初期値より優先
 *   choose(choice, id, on)      手の操作を選択に加える（元の選択は変えない）
 *   defaultTr / trOf / chooseTr 翻訳の選択（はじめは1つだけ）
 *   blocks(doc) → toHtml / toMarkdown / toText / toParas（Word。account-export.js の parasToDocx へ渡す）
 *
 * 初期チェックは「記録したもの」と「全期間の閲覧履歴（viewed_items）にあるもの」だけで決める。推し量って選ばない。
 * 利用者の書いた文は一字も変えない。辞書の定義の全文・行き先の本文は入れない。七十人訳の語に語義を割り当てない（L-0）。
 * DOM にもネットワークにも触れない（Node からも呼べる）。画面は compare-export.js、クリップボードへの書き込みは compare-page.js。
 */
(function (root) {
  'use strict';

  /* 辞書の版（ntsja-book・/pdf 冊子と同じ表記） */
  const NTSJA_EDITION = '2026年版';
  const AE = () => root.AccountExport || (typeof require === 'function' ? require('../account/account-export.js') : null);

  /* ───────── 選択（{ tr?, on?, off? }。表 place_drafts の choice と同じ形） ───────── */
  const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : []);
  function cleanChoice(c) {
    const o = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
    const out = {};
    if (Array.isArray(o.tr)) out.tr = strs(o.tr);
    if (strs(o.on).length) out.on = strs(o.on);
    if (strs(o.off).length) out.off = strs(o.off);
    return out;
  }
  function picked(item, choice) {
    const c = choice || {};
    if ((c.off || []).includes(item.id)) return false;
    if ((c.on || []).includes(item.id)) return true;
    return !!item.on;
  }
  /* 手で入れた・外したことを必ず残す（外したものは、後で見ても初期チェックに戻らない） */
  function choose(choice, id, on) {
    const c = cleanChoice(choice);
    const drop = (a) => (a || []).filter((x) => x !== id);
    return cleanChoice(Object.assign(c, { on: drop(c.on).concat(on ? id : []), off: drop(c.off).concat(on ? [] : id) }));
  }
  /* 翻訳。list：この箇所で使えるもの [{ id, own（自分の訳の印）, … }]、shown：いま表示している内蔵の訳の id。はじめは1つだけ */
  function defaultTr(list, shown) {
    const has = (id) => (list || []).find((t) => t.id === id);
    const t = (list || []).find((x) => x.own) || (shown && has(shown)) || has('tr:JA1955');
    return t ? [t.id] : [];
  }
  /* この箇所に無い訳（別の端末の手元の訳など）は数えない。並びは一覧の順 */
  function trOf(list, choice, shown) {
    const ids = choice && Array.isArray(choice.tr) ? choice.tr : defaultTr(list, shown);
    return (list || []).filter((t) => ids.includes(t.id));
  }
  function chooseTr(list, choice, shown, id, on) {
    const c = cleanChoice(choice);
    const now = c.tr || defaultTr(list, shown);
    c.tr = now.filter((x) => x !== id).concat(on ? id : []);
    return c;
  }

  /* ───────── 一覧の項目 ───────── */
  const KINDS = ['memo', 'translation', 'word_card', 'passage', 'search', 'rec_parallel', 'rec_xref', 'pastel', 'word', 'lxx', 'variant', 'parallel', 'xref'];
  const TAG = {
    memo: '自分のメモ', translation: '手元の訳', word_card: '語カード', passage: '記録した節', search: '記録した検索の箇所', rec_parallel: '記録した並行箇所', rec_xref: '記録した相互参照',
    pastel: 'PasteL の引用', word: '語', lxx: '七十人訳の語', variant: '本文の違い', parallel: '並行箇所', xref: '相互参照',
  };
  const hasBody = (x) => typeof x.body === 'string' && x.body.trim() !== '';
  const bodyLines = (s) => String(s).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split('\n');
  const rangeText = (a, b) => (b > a ? `${a}–${b}節` : `${a}節`);

  /*
   * input：
   *   ref { book, ch, from, to }、records（記録の行。範囲にかかるものだけを使う）、viewed（範囲の閲覧履歴の行）
   *   tokens（新約の語）、senseOf(token) → { strong, ids }｜null（この箇所の語義の割り当て）、senseLabel(strong, id) → 名前
   *   lxx（CompareLxx.load の結果）・lxxIndex（見出し語 → Strong の索引）
   *   variants（CompareData.na28ForRange の結果）、par・xr（CompareLinks のデータ）、linkLabel(箇所の表記) → 表示名、wordUrl(strong) → URL｜''
   *   lib { CD, CL, CV, LX }
   */
  function itemsOf(input) {
    const { ref, lib } = input;
    const { CD, CL, CV, LX } = lib;
    const from = Number(ref.from), to = Number(ref.to);
    const senseLabel = input.senseLabel || (() => '');
    const linkLabel = input.linkLabel || ((c) => String(c));
    const wordUrl = input.wordUrl || (() => '');
    const viewed = (input.viewed || []).filter((r) => r && r.book === ref.book && Number(r.chapter) === Number(ref.ch));
    const seen = (kind, test) => viewed.some((r) => (r.kind || 'word') === kind && test(r));
    const out = [];
    /* a〜b：項目の節。開いている範囲より前から始まるものは、範囲の最初の節に置き、元の節を添える */
    const push = (kind, a, b, o) => {
      const last = Math.max(Number(a), Number(b || a));
      out.push(Object.assign({ kind, v: Math.max(Number(a), from), tag: TAG[kind], range: last > Number(a) || Number(a) < from ? rangeText(Number(a), last) : '', on: false, ord: 0, text: '', link: null, post: '', body: null, sub: [] }, o));
    };
    const senseText = (strong, ids) => ids.map((id) => { const l = senseLabel(strong, id); return `語義 ${id}${ids.length > 1 ? '（候補）' : ''}${l ? `「${l}」` : ''}`; }).join('／');
    const strongLink = (s) => (s ? { text: s, url: wordUrl(s) } : null);

    /* 新約の語（出現ごと） */
    const words = (input.tokens || []).filter((t) => Number(t.verse) >= from && Number(t.verse) <= to && t.lemma);
    const taken = new Set();   /* 語カードにまとめた語 */

    /* 記録 */
    const records = CD.collectedForRange(input.records || [], ref, input.place)   /* #953：開いている範囲で作った記録と、範囲の分からない記録 */;
    const recLinks = { parallel: new Set(), xref: new Set() };
    records.forEach((r, i) => {
      const at = (kind, o) => push(kind, r.verse, r.verse_end, Object.assign({ id: `rec:${r.id}`, on: true, rec: true, ord: i }, o));
      if (r.kind === 'memo' || r.kind === 'translation') {
        if (!hasBody(r)) return;
        const use = AE() && AE().lookupOfMemo(records, r);
        at(r.kind, { text: use ? `用例 ${linkLabel(use.citation)}` : '', body: bodyLines(r.body) });
      } else if (r.kind === 'word_card') {
        if (!r.lemma) return;
        /* その節に同じ見出し語の語がちょうど1つなら、その語と1つにまとめる（同じ語を2回並べない）。2つ以上のときは、どれの記録かを決めない */
        const same = words.filter((t) => Number(t.verse) === Number(r.verse) && t.lemma === r.lemma);
        const t = same.length === 1 && !taken.has(same[0]) ? same[0] : null;
        if (t) taken.add(t);
        const ids = r.sense_no == null || r.sense_no === '' ? [] : String(r.sense_no).split('|');
        const page = /p\.\s*(\d+)/.exec(String(r.citation || ''));   /* 記録の行にページ番号があるときだけ添える（推測で埋めない） */
        at('word_card', {
          ord: t ? Number(t.tokenIndex) : 1000 + i, sense: ids.length > 0,
          text: t && t.text !== r.lemma ? `${t.text}　見出し語 ${r.lemma}` : r.lemma,
          link: strongLink(r.strong),
          post: [senseText(r.strong, ids), page ? `NTSJA p.${page[1]}` : ''].filter(Boolean).join('　'),
          sub: hasBody(r) ? bodyLines(r.body) : [],
        });
      } else if (r.kind === 'passage') at('passage', {});
      else if (r.kind === 'pastel') { if (hasBody(r)) at('pastel', { body: bodyLines(r.body) }); }
      else if (r.kind === 'search') at('search', { text: `→ ${linkLabel(r.citation)}${AE() ? AE().lookupNote(r) : ''}` });
      else if (r.kind === 'parallel' || r.kind === 'xref') {
        if (!r.citation) return;
        recLinks[r.kind].add(r.kind === 'xref' ? `${Number(r.verse)}:${r.citation}` : r.citation);
        at(`rec_${r.kind}`, { text: `→ ${linkLabel(r.citation)}` });
      }
    });

    for (const t of words) {
      if (taken.has(t)) continue;
      const v = Number(t.verse), pos = Number(t.tokenIndex);
      const s = input.senseOf ? input.senseOf(t) : null;
      push('word', v, v, {
        id: `word:${v}:${pos}`, ord: pos, sense: !!s,
        /* 位置を持たない古い履歴は、その節の同じ見出し語すべてを見たものとして扱う（どれかは決められない） */
        on: seen('word', (r) => Number(r.verse) === v && (r.pos == null ? r.lemma === t.lemma : Number(r.pos) === pos)),
        text: `${t.text}　見出し語 ${t.lemma}`, link: strongLink((s && s.strong) || t.strong), post: s ? senseText(s.strong, s.ids) : '',
      });
    }

    /* 七十人訳の語。見出し語と Strong は索引のとおりに出し、語義は割り当てない */
    const L = input.lxx;
    if (L && L.ok && L.rows) {
      let n = 0;
      for (const row of LX.rowsFor(L, [...L.rows.keys()].filter((v) => v >= from && v <= to).sort((a, b) => a - b))) {
        const texts = [...row.before, ...row.main.filter((m) => m.state === 'text'), ...row.after];
        for (const x of texts) x.verse.w.forEach((w, i) => {
          const d = LX.describe(w, input.lxxIndex || null);
          const strongs = [...new Set(d.groups.flatMap((g) => g.strongs || []))];
          const lemma = d.groups.map((g) => g.lemma).join('／');
          push('lxx', row.v, row.v, {
            id: `lxx:${x.id}/${i + 1}`, ord: n++, supplied: x.verse.base === 'glaux',
            on: seen('lxx_word', (r) => r.target === x.id && Number(r.pos) === i + 1),
            text: `${w[0]}${lemma ? `　見出し語 ${lemma}${d.src === 'guess' ? `（${LX.TEXT.guess}）` : ''}` : ''}`,
            link: strongs.length === 1 ? strongLink(strongs[0]) : null,
            post: `${strongs.length > 1 ? strongs.join('・') + '　' : ''}（七十人訳 ${LX.refText(L.book, x.id)}）`,
          });
        });
      }
    }

    /* 本文の違い（違う部分だけの抜粋。画面と同じ） */
    const ids = new Set();
    (input.variants || []).forEach((it, i) => {
      const id = CV.variantId(it);
      if (ids.has(id)) return;
      ids.add(id);
      const ex = CD.na28Excerpt(it);
      push('variant', it.verseFrom, it.verseTo, { id: `variant:${id}`, ord: i, on: seen('variant', (r) => r.target === id), text: `SBLGNT：${ex.sbl || '（なし）'}／NA28：${ex.na28 || '（なし）'}` });
    });

    /* 並行箇所・相互参照（行き先の箇所名だけ）。同じ行き先を記録したものは、記録の側だけに出す。
       並行箇所と重なる相互参照は、画面と同じく相互参照の側に重ねない。見たのに一覧に無いものは足す */
    const pars = input.par ? CL.parallelsForRange(input.par, ref) : [];
    const link = (kind, v, end, target, on, i) => {
      const id = kind === 'parallel' ? `parallel:${target}` : `xref:${v}:${target}`;
      if (recLinks[kind].has(id.slice(kind.length + 1)) || ids.has(id)) return;
      ids.add(id);
      push(kind, v, end, { id, on, ord: i, text: `→ ${linkLabel(target)}` });
    };
    pars.forEach((p, i) => link('parallel', p.v, p.v, p.a, seen('parallel', (r) => r.target === p.a), i));
    for (let v = from; input.xr && v <= to; v++) {
      CL.markDupes(CL.xrefsForVerse(input.xr, ref.ch, v), pars).forEach((x, i) => { if (!x.dup) link('xref', v, v, x.ref, seen('xref', (r) => Number(r.verse) === v && r.target === x.ref), i); });
    }
    viewed.forEach((r, i) => { if ((r.kind === 'parallel' || r.kind === 'xref') && r.target) link(r.kind, Number(r.verse), Number(r.verse_end || r.verse), r.target, true, 1000 + i); });

    return out.sort((a, b) => a.v - b.v || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.ord - b.ord);
  }

  /* ───────── 翻訳の1節分 ─────────
     t：{ name, verses: { "16": 本文 }, spans: { "2": 3 }（合節：2節の本文が3節まで） }。戻り値 { label, lines }。
     本文が無い節は、無いことを書く（空白で落とさない） */
  function trCell(t, v, first) {
    const own = t.verses ? t.verses[String(v)] : null;
    const spans = t.spans || {};
    if (typeof own === 'string' && own.trim() !== '') return { label: t.name + (spans[String(v)] ? `（${rangeText(v, Number(spans[String(v)]))}）` : ''), lines: bodyLines(own) };
    const s = Object.keys(spans).map(Number).find((k) => k < v && Number(spans[k]) >= v);
    if (s == null) return { label: t.name, lines: ['（この訳に、この節の本文はありません）'], none: true };
    /* 合節の途中から開いているときは、最初の節に合節の本文を出す */
    if (first && typeof t.verses[String(s)] === 'string') return { label: `${t.name}（${rangeText(s, Number(spans[s]))}）`, lines: bodyLines(t.verses[String(s)]) };
    return { label: t.name, lines: [`（${s}節の本文に含まれます）`], none: true };
  }

  /* ───────── 出典 ───────── */
  const CC = (k, v) => `CC ${k} ${v}（https://creativecommons.org/licenses/${k.toLowerCase()}/${v}/）`;
  const TR_SOURCE = {
    'tr:JA1955': '聖書 口語訳（日本聖書協会、1955年）', 'tr:BUN': '聖書 文語訳（旧約：明治元訳、新約：大正改訳。日本聖書協会）', 'tr:WEB': 'World English Bible（パブリックドメイン）',
    'tr:KARLXII1873': 'Karl XII:s bibel（1873年。パブリックドメイン）', 'tr:RVR1909': 'Reina-Valera 1909（パブリックドメイン）',
  };
  function sourcesOf(trs, items, lxxText) {
    const has = (...k) => items.some((x) => k.includes(x.kind));
    const out = trs.map((t) => `${t.name}：${t.mine ? '手元の訳（利用者が持ち込んだ本文）' : TR_SOURCE[t.id] || t.name}`);
    if (has('word', 'variant') || items.some((x) => x.kind === 'word_card')) out.push(`ギリシャ語新約聖書の本文と語の情報：SBLGNT（© 2010 Society of Biblical Literature and Logos Bible Software）・MACULA Greek（Clear-Bible）、${CC('BY', '4.0')}`);
    if (items.some((x) => x.sense)) out.push(`語義の番号と名前：NTSJA（${NTSJA_EDITION}）`);
    if (has('variant')) out.push('本文の違い：SBLGNT と NA28（Nestle-Aland 第28版）の読みの違う部分だけの抜粋');
    if (has('lxx')) out.push(`七十人訳の語：${lxxText.credit}${items.some((x) => x.supplied) ? lxxText.creditSupplied : ''}Strong 番号は見出し語から引いたもので、語義の割り当てではありません。CC BY-SA が及ぶのは「七十人訳の語」の項目だけです。`);
    if (has('parallel', 'rec_parallel')) out.push(`並行箇所の組み合わせ：UBS Parallel Passage Database（© 2023 United Bible Societies、https://github.com/ubsicap/ubs-open-license）、${CC('BY-SA', '4.0')}。変更：節番号を合わせ、選んだ組み合わせだけを抜き出しています。CC BY-SA が及ぶのは「並行箇所」「記録した並行箇所」の項目だけです。`);
    if (has('xref', 'rec_xref')) out.push(`相互参照の組み合わせ：OpenBible.info（https://www.openbible.info/labs/cross-references/）、${CC('BY', '4.0')}`);
    if (has('pastel')) out.push(`PasteL の引用の訳文：${(AE() && AE().PASTEL_SOURCE) || ''}CC BY-SA 4.0 が及ぶのは「PasteL の引用」の項目だけです。`);
    return out;
  }

  /* ───────── アウトライン（#960。1件＝{ t: 文, v: 選んだ節 ['JHN.3.16', …] }） ─────────
     基本は3つ。目安は2〜5で、そこでは止めない。OL_MAX は、1件の保存の大きさを決めておくための上限 */
  const OL_BASE = 3, OL_MAX = 10, OL_TEXT_MAX = 1000;
  const VERSE_RE = /^[1-3]?[A-Z]{2,3}\.\d{1,3}\.\d{1,3}$/;
  const blankOl = (x) => !x.t.trim() && !x.v.length;
  /* 保存する形にそろえる。どれも空なら null（まだ書いていないのと同じ）。空の行は、数を保つために残す */
  function cleanOutline(list) {
    const out = (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').slice(0, OL_MAX).map((x) => ({
      t: typeof x.t === 'string' ? x.t.slice(0, OL_TEXT_MAX) : '',
      v: [...new Set((Array.isArray(x.v) ? x.v : []).filter((k) => typeof k === 'string' && VERSE_RE.test(k)))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    }));
    return out.some((x) => !blankOl(x)) ? out : null;
  }
  /* 選んだ節を、続いている節ごとにまとめる。rank(book, ch, v)＝ワークスペースの箇所の順（小さいほど先）。[{ book, ch, from, to }] */
  function verseRuns(keys, rank) {
    const l = keys.map((k) => { const [book, ch, v] = k.split('.'); return { book, ch: Number(ch), v: Number(v), r: rank(book, Number(ch), Number(v)) }; })
      .sort((a, b) => a.r - b.r || (a.book === b.book ? a.ch - b.ch || a.v - b.v : a.book < b.book ? -1 : 1));
    const out = [];
    for (const x of l) {
      const p = out[out.length - 1];
      if (p && p.book === x.book && p.ch === x.ch && p.to + 1 === x.v) p.to = x.v; else out.push({ book: x.book, ch: x.ch, from: x.v, to: x.v });
    }
    return out;
  }

  /* 書き出しの本文を、節を設定したアウトラインの順の区画に分ける（#962）。書き出しの画面と4つの形が、同じ分け方を使う。
     list：[{ text, refs, keys（設定した節 ['JHN.3.16', …]） }]（空のものを除いた並び）、parts：[{ ref { book, chapter }, verses, items }]（ワークスペースの箇所の順）
     戻り値：[{ n, text, refs, vs: [{ p（parts の番号）, v, i（箇所の中の何番目の節か） }] }]。vs は箇所の順・節の順。同じ節が2つのアウトラインにあれば両方に入る。
       終わりに、どこにも設定していない節 { rest: true, n: 0, text, vs }（無ければ足さない）。本文に番号の無い節に付いた記録・見たものも、落とさずここに入れる（i は -1）。
     節を設定したものが1つも無ければ null（節の順のまま） */
  const REST = 'アウトラインに設定していない節';
  function frame(list, parts) {
    if (!(list || []).some((x) => (x.keys || []).length)) return null;
    const all = parts.flatMap((part, p) => {
      const extra = [...new Set((part.items || []).filter((x) => x.on || x.rec).map((x) => x.v))].filter((v) => !part.verses.includes(v));
      return part.verses.concat(extra).sort((a, b) => a - b).map((v) => ({ p, v, i: part.verses.indexOf(v), k: `${part.ref.book}.${part.ref.chapter}.${v}` }));
    });
    const used = new Set(list.flatMap((x) => x.keys || []));
    const out = list.map((x, j) => ({ n: j + 1, text: x.text, refs: x.refs, vs: all.filter((y) => (x.keys || []).includes(y.k)) }));
    const rest = all.filter((y) => !used.has(y.k));
    return rest.length ? out.concat({ rest: true, n: 0, text: REST, refs: '', vs: rest }) : out;
  }

  /*
   * 組み立て。doc：
   *   place { label, url }、proposition（命題。空なら節ごと出さない）、outline（#960：[{ text, refs（選んだ節の表示。無ければ ''） }]。空のものは出さない）、verses（範囲の節番号）、trs（選んだ翻訳。trCell の形＋id・mine）、
   *   items（選んだ項目。itemsOf の順のまま）、lxxText（CompareLxx.TEXT）
   *   #958：ワークスペースに箇所が2つ以上あるときは parts [{ place, verses, trs, items }] で渡す。題名と命題は1回だけ、箇所ごとに見出しを立て、出典は最後に1つにまとめる
   *   #962：outline に keys（設定した節）があれば、本文をアウトラインの区画に組み直す（frame）。そのときは箇所ごとに ref { book, chapter } を、箇所が2つ以上なら verseLabel(keys)（節の表示）も渡す
   * 戻り値：並び [{ t, … }]。書き出すものが1つも無ければ null（空の書き出しを成功にしない）。
   *   title { text, url }｜place { text, url }（#958：箇所の見出し）｜h { text }｜tr { label, lines }｜note { label, lines }｜li { label, text, link, post, sub }｜p { text }｜ol { n, lines, refs }（#960）｜sec { n, lines, refs }（#962：区画の見出し。n が 0 なら番号なし）
   */
  function blocks(doc) {
    const prop = typeof doc.proposition === 'string' && doc.proposition.trim() !== '' ? bodyLines(doc.proposition) : null;
    const parts = doc.parts || [doc];
    const trs = parts.flatMap((p) => p.trs || []).filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i), items = parts.flatMap((p) => p.items || []);
    const ol = (doc.outline || []).filter((x) => x.text.trim() || x.refs);
    if (!prop && !ol.length && !trs.length && !items.length) return null;
    const B = [{ t: 'title', text: doc.place.label, url: doc.place.url || '' }];
    if (prop) B.push({ t: 'h', text: '命題' }, { t: 'p', lines: prop });
    if (ol.length) B.push({ t: 'h', text: 'アウトライン' }, ...ol.map((x, i) => ({ t: 'ol', n: i + 1, lines: x.text.trim() ? bodyLines(x.text) : [], refs: x.refs })));
    const secs = trs.length || items.length ? frame(ol, parts) : null;
    if (secs) sectionBlocks(B, secs, parts, doc);
    else for (const p of parts) {
      if (doc.parts) { if (!(p.trs || []).length && !(p.items || []).length) continue; B.push({ t: 'place', text: p.place.label, url: p.place.url || '' }); }
      partBlocks(B, p.verses, p.trs || [], p.items || []);
    }
    const src = sourcesOf(trs, items, doc.lxxText || {});
    if (src.length) B.push({ t: 'h', text: '出典' }, ...src.map((s) => ({ t: 'src', text: s })));
    return B;
  }
  /* #962：アウトラインの区画ごと。箇所が2つ以上あるときは、節の見出しに箇所名を付け、その箇所が最初に出る所にリンクを置く */
  function sectionBlocks(B, secs, parts, doc) {
    const linked = new Set();
    for (const s of secs) {
      const V = [];
      for (const { p, v, i } of s.vs) {
        const part = parts[p], n = V.length;
        verseBlocks(V, v, i, i < 0 ? [] : part.trs || [], part.items || [], doc.parts ? doc.verseLabel([`${part.ref.book}.${part.ref.chapter}.${v}`]) : '');
        if (doc.parts && V.length > n && !linked.has(p)) { linked.add(p); V[n].url = part.place.url || ''; }
      }
      if (s.rest && !V.length) continue;
      B.push({ t: 'sec', n: s.n, lines: s.text.trim() ? bodyLines(s.text) : [], refs: s.refs }, ...V);
    }
  }
  /* 1つの箇所の分：節ごとに、翻訳と項目 */
  const partBlocks = (B, verses, trs, items) => verses.forEach((v, i) => verseBlocks(B, v, i, trs, items, ''));
  function verseBlocks(B, v, i, trs, items, label) {
    const here = items.filter((x) => x.v === v);
    if (!trs.length && !here.length) return;
    B.push({ t: 'h', text: label || `${v}節` });
    for (const t of trs) B.push(Object.assign({ t: 'tr' }, trCell(t, v, i === 0)));
    for (const x of here) {
      const tag = x.tag + (x.range ? `（${x.range}）` : '');
      if (x.body) B.push({ t: 'note', id: x.id, label: tag + (x.text ? `（${x.text}）` : ''), lines: x.body });
      else B.push({ t: 'li', id: x.id, label: tag, text: x.text, link: x.link, post: x.post, sub: x.sub });
    }
  }

  /* 区画の見出しの1行と、その下に続く行（文の2行目から・選んだ節）。文の無いものは、一覧と同じく「節：…」を見出しにする */
  function secLines(b) {
    const [first, ...rest] = b.lines.length ? b.lines : [`節：${b.refs}`];
    return { head: (b.n ? `${b.n}. ` : '') + first, rest, refs: b.lines.length && b.refs ? `節：${b.refs}` : '' };
  }
  /* アウトライン1つの行：文、選んだ節 */
  const olLines = (b) => [...b.lines, ...(b.refs ? [`節：${b.refs}`] : [])];
  const liText = (b) => [b.label, [b.text, b.link ? `（${b.link.text}）` : '', b.post ? `　${b.post}` : ''].join('')].filter(Boolean).join('：');
  const htmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /* Markdown のリンクの表示文字で崩れる記号だけを逃がす（利用者の本文には使わない） */
  const mdLink = (text, url) => (url ? `[${String(text).replace(/([\\[\]])/g, '\\$1')}](${url})` : String(text));

  /* 見出し・段落・箇条書き・リンク・強調だけ（色・フォントの指定なし） */
  function toHtml(B) {
    const a = (text, url) => (url ? `<a href="${htmlEsc(url)}">${htmlEsc(text)}</a>` : htmlEsc(text));
    const br = (ls) => ls.map(htmlEsc).join('<br>');
    const H = [];
    let list = '';
    for (const b of B) {
      const li = b.t === 'li' || b.t === 'src' ? 'ul' : b.t === 'ol' ? 'ol' : '';
      if (li !== list) { if (list) H.push(`</${list}>`); if (li) H.push(`<${li}>`); list = li; }
      if (b.t === 'title' || b.t === 'place') H.push(`<h2>${a(b.text, b.url)}</h2>`);
      else if (b.t === 'sec') { const s = secLines(b), l = [...s.rest, ...(s.refs ? [s.refs] : [])]; H.push(`<h2>${htmlEsc(s.head)}</h2>${l.length ? `<p>${br(l)}</p>` : ''}`); }
      else if (b.t === 'h') H.push(`<h3>${a(b.text, b.url)}</h3>`);
      else if (b.t === 'p') H.push(`<p>${br(b.lines)}</p>`);
      else if (b.t === 'tr') H.push(`<p><strong>${htmlEsc(b.label)}</strong>：${br(b.lines)}</p>`);
      else if (b.t === 'note') H.push(`<p><strong>${htmlEsc(b.label)}</strong></p>`, `<p>${br(b.lines)}</p>`);
      else if (b.t === 'ol') H.push(`<li>${br(olLines(b))}</li>`);
      else if (b.t === 'src') H.push(`<li>${htmlEsc(b.text)}</li>`);
      else H.push(`<li>${htmlEsc(b.label)}${b.text ? '：' + htmlEsc(b.text) : ''}${b.link ? `（${a(b.link.text, b.link.url)}）` : ''}${b.post ? '　' + htmlEsc(b.post) : ''}${b.sub.length ? `<br>メモ：${br(b.sub)}` : ''}</li>`);
    }
    if (list) H.push(`</${list}>`);
    return H.join('');
  }
  function toMarkdown(B) {
    const M = [];
    let prev = '';
    for (const b of B) {
      const li = b.t === 'li' || b.t === 'src' || (b.t === 'ol' && b.n > 1);
      if (M.length && !(li && prev === 'li')) M.push('');
      if (b.t === 'title' || b.t === 'place') M.push(`## ${mdLink(b.text, b.url)}`);
      else if (b.t === 'sec') { const s = secLines(b); M.push(`## ${s.head}`, ...(s.rest.length ? ['', ...s.rest] : []), ...(s.refs ? ['', s.refs] : [])); }
      else if (b.t === 'h') M.push(`### ${mdLink(b.text, b.url)}`);
      else if (b.t === 'p') M.push(...b.lines);
      else if (b.t === 'tr') M.push(`**${b.label}**：${b.lines[0]}`, ...b.lines.slice(1));
      else if (b.t === 'note') M.push(`**${b.label}**`, '', ...b.lines);
      else if (b.t === 'ol') {
        const head = `${b.n}. `, pad = ' '.repeat(head.length), [first, ...rest] = b.lines.length ? b.lines : [`節：${b.refs}`];
        M.push(head + first, ...rest.map((l) => (l ? pad + l : '')), ...(b.lines.length && b.refs ? [`${pad}- 節：${b.refs}`] : []));
      } else if (b.t === 'src') M.push(`- ${b.text}`);
      else M.push(`- ${b.label}${b.text ? '：' + b.text : ''}${b.link ? `（${mdLink(b.link.text, b.link.url)}）` : ''}${b.post ? '　' + b.post : ''}`, ...b.sub.map((l, i) => (i ? (l ? `    ${l}` : '') : `  - メモ：${l}`)));
      prev = li || b.t === 'ol' ? 'li' : b.t;
    }
    return M.join('\n') + '\n';
  }
  /* テキストと Word の行 [[文字, 見出しの種類]]。種類は Word の見出しスタイル */
  function toParas(B) {
    const P = [];
    for (const b of B) {
      if (b.t === 'title') { P.push([b.text, 'Title']); if (b.url) P.push([b.url]); }
      else if (b.t === 'place') { P.push([b.text, 'Title', true]); if (b.url) P.push([b.url]); }
      else if (b.t === 'sec') { const s = secLines(b); P.push([s.head, 'Title', true], ...s.rest.map((l) => [l]), ...(s.refs ? [[s.refs]] : [])); }
      else if (b.t === 'h') { P.push([b.text, 'Heading1']); if (b.url) P.push([b.url]); }
      else if (b.t === 'p') P.push(...b.lines.map((l) => [l]));
      else if (b.t === 'tr') P.push([`${b.label}：${b.lines[0]}`], ...b.lines.slice(1).map((l) => [l]));
      else if (b.t === 'note') P.push([b.label, 'Heading2'], ...b.lines.map((l) => [l]));
      else if (b.t === 'ol') P.push(...olLines(b).map((l, i) => [i ? `　　${l}` : `${b.n}. ${l}`]));
      else if (b.t === 'src') P.push([`・${b.text}`]);
      else P.push([`・${liText(b)}`], ...b.sub.map((l, i) => [`　${i ? '　　　' : 'メモ：'}${l}`]));
    }
    return P;
  }
  function toText(B) {
    const T = [];
    for (const [text, style, place] of toParas(B)) {
      if (place) T.push('', `◆ ${text}`); else if (style === 'Heading1') T.push('', `■ ${text}`); else if (style === 'Heading2') T.push(`【${text}】`); else T.push(text);
    }
    return T.join('\n') + '\n';
  }
  function build(doc) {
    const B = blocks(doc);
    return B ? { label: doc.place.label, blocks: B, html: toHtml(B), text: toText(B), markdown: toMarkdown(B), paras: toParas(B) } : null;
  }

  const api = { itemsOf, picked, choose, cleanChoice, defaultTr, trOf, chooseTr, trCell, build, liText, cleanOutline, verseRuns, frame, OL_BASE, OL_MAX, OL_TEXT_MAX, KINDS, TAG, NTSJA_EDITION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompareCopy = api;
})(typeof window !== 'undefined' ? window : globalThis);
