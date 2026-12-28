/*
 * lookup-core.js — FishGate「調べる」の実行部（キュー #739）。DOM に触れない純粋な部分だけ。
 *
 * 探し方（q）は1つの形だけ。語のカードから組み立てたものも、自由検索・保存した探し方から出したものも、同じ run() に渡す。
 *   q = {
 *     lemma: '見出し語', strong: 'G3056',
 *     sense: { strong, ids: ['1'], label } | null,     この箇所での語義。候補が複数なら ids を全部持つ（どれか1つに決めない）
 *     form:  { class, case, number, … } | null,        品詞・形態（値のあるものだけを条件にする）
 *     role:  's' | null,                               本文データの役割の印（印の無い語は推定しない）
 *     rel:   { rel, case?, prep?, lemma?, src?, dist?, order?, not? } | null,   関係（#750）。中心の語と相手の語の関係を1つ。not＝この関係がない用例
 *     rel2:  rel と同じ形 | null,                       2つ目の関係（#751）。主語と、相手の語・前置詞句・補語のどれか1つの組だけ（PAIR）。両方使うときは rel が主語
 *     pol:   'neg' | 'aff' | null,                     中心の動詞の節に、否定の語が付くか（#751）
 *     dom:   { code, label, all? } | null,             意味領域（sense-domains.json のコード）。all＝その領域の下位まで全部
 *     on:    { word, sense, form, role, rel, rel2, pol, dom, na28 },   条件に使うかどうか
 *     scope: 'here' | 'book' | 'author' | 'nt',        範囲。here・book・author は「いまの箇所」から決まるので、箇所が変わると当て直される
 *     author: { id, label } | 無し,                    範囲 author で著者を選んだとき（#742）。無ければ「いまの箇所の著者」
 *     show:  'dist' | 'count' | 無し,                  並べ方（#742）。無ければ節の行
 *     expr:  条件の木 | 無し,                          「または」「ではない」を含む形（#749）。あるときは on と各値でなく、この木だけを使う
 *   }
 * 条件の木：{ op: 'and'|'or', args: [木] } | { op: 'not', arg: 木 } | 1つの条件（{ f: 'lemma'|'sense'|FORM_KEYS|'role'|'rel'|'pol'|'dom'|'na28', … }）
 * 条件は「かつ」と同じく1つの語にかかる（本文の違いだけは節にかかる）。印の無い役割・語義・意味領域は「ではない」でも当たりにしない。
 * 関係（#750）は、構造と注記の印（assets/data/lookup/rel/<書>.json）だけで照合する。主語は出所（src）を分ける：
 *   text＝同じ節に主語の語がある／note＝主語の語は無く、注記（subjref・frame の A0）が指す語が分かる／both＝その両方。
 *   subjref と A0 が違う語を指すときは、どちらかに当たれば当たりとし、split の印を付けて返す（片方を黙って採らない）。
 * 節の肯定・否定（#751）は assets/data/lookup/neg.json。中心の動詞の節に否定の語が構造の上で付くものが 'neg'、否定の語が無いものが 'aff'。疑問の小辞などどちらとも決めない動詞は、「ではない」でも当たりにしない。
 * 件数は、索引（assets/data/lookup/nt.json）を全件数えた実測だけを返す。
 * 語義・意味領域は sense-map.json の割り当てで照合する。割り当てが「候補の集合」の語は、候補のどれかが条件に合えば当たりとし、
 * 合わない候補も残っているときは cand（候補）の印を付けて返す（確定した当たりと混ぜて見せない）。
 */
(function (root) {
  'use strict';
  const CONDS = ['word', 'sense', 'form', 'role', 'rel', 'rel2', 'pol', 'dom', 'na28'];
  const SLOTS = ['rel', 'rel2'];   /* 関係の枠（#751：2つまで） */
  const SCOPES = ['here', 'book', 'author', 'nt'];
  const FORM_KEYS = ['class', 'case', 'number', 'gender', 'person', 'tense', 'voice', 'mood'];
  const COND_LABEL = { word: '語', sense: '語義', form: '形', role: '役割', rel: '関係', rel2: '関係', pol: '節の肯定・否定', dom: '意味の分類', na28: '本文の違い' };
  const SCOPE_LABEL = { here: 'この箇所', book: 'この書', author: 'この著者', nt: '新約全体' };
  const SHOWS = ['rows', 'dist', 'count'];
  const SHOW_LABEL = { rows: '節の一覧', dist: '書ごとの数', count: '件数だけ' };
  const showOf = (q) => (q.show === 'dist' || q.show === 'count' ? q.show : 'rows');
  /* 範囲が「いまの箇所」から決まるか（著者を選んであれば、箇所によらない） */
  const needsPlace = (q) => q.scope !== 'nt' && !(q.scope === 'author' && q.author);
  const scopeText = (q) => (q.scope === 'author' && q.author ? `著者：${q.author.label}` : SCOPE_LABEL[q.scope]);
  const nfc = (s) => String(s == null ? '' : s).normalize('NFC');
  const pad3 = (n) => String(n).padStart(3, '0');
  const clone = (q) => JSON.parse(JSON.stringify(q));

  /* ───────── 索引の準備 ─────────
     data＝nt.json、senseMap＝sense-map.json、domains＝sense-domains.json、na28＝na28-judgments.json、parseLoc＝CompareData.parseNa28Loc */
  function prepare({ data, senseMap, domains, na28, parseLoc }) {
    const lemmaId = new Map(data.lemmas.map((l, i) => [l, i]));
    /* 語末がかっこ書きの見出し語（ἔξεστι(ν) など）は、かっこ無し・中身ありの形でも引ける（#827。search-tool.js の lemmaKeys と同じ規則） */
    data.lemmas.forEach((l, i) => { const m = l.match(/^([^()]+)\(([^()]+)\)$/); if (m) for (const k of [m[1], m[1] + m[2]]) if (!lemmaId.has(k)) lemmaId.set(k, i); });
    const var28 = new Set();
    for (const it of (na28 && na28.items) || []) {
      const l = parseLoc(it.loc);
      if (l) for (let v = l.from; v <= l.to; v++) var28.add(`${it.book}.${l.ch}.${v}`);
    }
    const senseMemo = new Map();
    const senseOf = (vid) => {
      const raw = senseMap && senseMap[vid];
      if (!raw) return null;
      if (!senseMemo.has(raw)) {
        const k = raw.indexOf(':');
        const strong = raw.slice(0, k), ids = raw.slice(k + 1).split('|');
        senseMemo.set(raw, { strong, ids, codes: ids.map((id) => { const r = domains && domains.senses && domains.senses[`${strong}:${id}`]; return r ? String(r[0]) : ''; }) });
      }
      return senseMemo.get(raw);
    };
    const books = data.books.map((b, bi) => {
      const verses = [];
      let at = 0;
      b.ch.forEach((vs, ci) => {
        for (let k = 0; k < vs.length; k += 2) { verses.push({ ch: ci + 1, v: vs[k], at, n: vs[k + 1] }); at += vs[k + 1]; }
      });
      return { key: b.key, num: 40 + bi, l: b.l, f: b.f, r: b.r, verses };
    });
    return { data, books, lemmaId, var28, senseOf, bookKeys: books.map((b) => b.key), hasSense: !!senseMap, hasDomains: !!(domains && domains.senses) };
  }
  const vidOf = (bk, ch, v, i) => `n${bk.num}${pad3(ch)}${pad3(v)}${pad3(i)}`;

  /* ───────── 関係（#750） ─────────
     word＝検索式の名前、cls＝中心の語の品詞、use＝使える指定（case・prep・lemma・src・dist） */
  const REL = {
    obj: { word: 'object', label: '相手の語', cls: ['verb'], use: ['case', 'lemma', 'dist'] },
    pp: { word: 'pp', label: '前置詞句', cls: ['verb'], use: ['prep', 'case', 'lemma', 'dist'] },
    subj: { word: 'subject', label: '主語', cls: ['verb'], use: ['lemma', 'src', 'dist'] },
    comp: { word: 'complement', label: '補語', cls: ['verb'], use: ['case', 'lemma', 'dist'] },
    asSubj: { word: 'as-subject', label: '主語として', cls: ['noun', 'pron', 'adj'], use: ['lemma', 'dist'] },
    asObj: { word: 'as-object', label: '目的語として', cls: ['noun', 'pron', 'adj'], use: ['lemma', 'dist'] },
    asComp: { word: 'as-complement', label: '補語として', cls: ['noun', 'pron', 'adj'], use: ['lemma', 'dist'] },
    gen: { word: 'has-genitive', label: '属格が付く', cls: ['noun', 'pron', 'adj'], use: ['lemma', 'dist'] },
    genOf: { word: 'genitive-of', label: '属格でかかる', cls: ['noun', 'pron'], use: ['lemma', 'dist'] },
    govBy: { word: 'governed-by', label: '前置詞が付く', cls: ['noun', 'pron', 'adj'], use: ['lemma', 'dist'] },
    gov: { word: 'governs', label: '支配する語', cls: ['prep'], use: ['case', 'lemma', 'dist'] },
    mod: { word: 'modifies', label: '修飾する名詞', cls: ['adj'], use: ['lemma', 'dist'] },
    ref: { word: 'refers-to', label: '指す語', cls: ['pron'], use: ['lemma'] },
    sub: { word: 'subordinates', label: '従属節を導く', cls: ['conj'], use: [] },
    join: { word: 'joins', label: '節と節をつなぐ', cls: ['conj'], use: [] },
  };
  const REL_CASE = ['', 'nominative', 'genitive', 'dative', 'accusative', 'vocative', 'clause', 'infinitive'];   /* 索引の格の番号（scripts/build-lookup-relations.cjs の CASE） */
  const REL_CASE_JA = { nominative: '主格', genitive: '属格', dative: '与格', accusative: '対格', vocative: '呼格', clause: '節', infinitive: '不定詞' };
  const SRCS = ['text', 'note', 'both'];
  const SRC_LABEL = { text: '本文', note: '注記のみ', both: '両方' };
  const SRC_CHIP = { text: '本文', note: '注記のみ', both: '注記含む' };
  const ORDER_LABEL = { before: '前', after: '後' };
  const MAX_DIST = 50;
  const REL_OF_WORD = Object.fromEntries(Object.entries(REL).map(([k, v]) => [v.word, k]));
  /* 語の並びを見られる関係か（注記の主語は、並びを持つ本文の語ではない） */
  const canDist = (r) => REL[r.rel].use.includes('dist') && (r.rel !== 'subj' || (r.src || 'text') === 'text');
  /* 関係の条件を正しい形にする。使えない指定は落とす。形が合わなければ null */
  function cleanRel(x) {
    if (!x || typeof x !== 'object' || !Object.prototype.hasOwnProperty.call(REL, x.rel)) return null;
    const use = REL[x.rel].use, r = { rel: x.rel };
    if (use.includes('prep') && str(x.prep, 60)) r.prep = nfc(str(x.prep, 60));
    if (use.includes('case') && x.case) { if (!Object.prototype.hasOwnProperty.call(REL_CASE_JA, x.case)) return null; r.case = x.case; }
    if (use.includes('lemma') && str(x.lemma, 60)) r.lemma = nfc(str(x.lemma, 60));
    if (use.includes('src')) { if (x.src && !SRCS.includes(x.src)) return null; r.src = x.src || 'text'; }
    if (canDist(r)) {
      if (x.dist) { if (!Number.isInteger(x.dist) || x.dist < 1 || x.dist > MAX_DIST) return null; r.dist = x.dist; }
      if (x.order) { if (!ORDER_LABEL[x.order]) return null; r.order = x.order; }
    }
    if (x.not) r.not = true;
    return r;
  }
  const relAtom = (r) => { const a = Object.assign({ f: 'rel' }, cleanRel(r)); delete a.not; return a; };
  /* 節の肯定・否定（#751） */
  const POL_LABEL = { neg: '否定', aff: '肯定' };
  const POL_WORD = { neg: 'negative', aff: 'affirmative' };
  const isPol = (v) => v === 'neg' || v === 'aff';
  /* 2つを同時に使える関係の組：主語と、相手の語・前置詞句・補語のどれか */
  const PARTNER = ['obj', 'pp', 'comp'];
  const pairable = (a, b) => !!a && !!b && ((a.rel === 'subj' && PARTNER.includes(b.rel)) || (b.rel === 'subj' && PARTNER.includes(a.rel)));
  /* この関係と組にできる関係の種類 */
  const partners = (r) => (!r ? [] : r.rel === 'subj' ? PARTNER : PARTNER.includes(r.rel) ? ['subj'] : []);
  /* 枠の並びをそろえる：使っている方を先に、両方使っていれば主語を先に（文・式・同じ探し方かの比べ方が、足した順によらない） */
  function tidyRel(n) {
    const swap = !n.rel ? !!n.rel2 : n.on.rel === n.on.rel2 ? !!n.rel2 && n.rel2.rel === 'subj' : !!n.on.rel2;
    if (swap) { [n.rel, n.rel2] = [n.rel2, n.rel]; [n.on.rel, n.on.rel2] = [!!n.on.rel2, !!n.on.rel]; }
    n.on.rel = !!n.rel && !!n.on.rel; n.on.rel2 = !!n.rel2 && !!n.on.rel2;
    return n;
  }
  const relsOf = (q) => SLOTS.filter((s) => q.on[s] && q[s]).map((s) => q[s]);
  /* その関係が入っている枠（無ければ ''） */
  const slotOf = (q, rel) => SLOTS.find((s) => q[s] && relFormula(q[s]) === relFormula(cleanRel(rel))) || '';
  /* 枠の関係を入れ替える（rel が null なら空ける）。組にできない関係になったら、もう片方は外す */
  function putRel(q, slot, rel) {
    const n = clone(q), other = slot === 'rel' ? 'rel2' : 'rel', r = cleanRel(rel);
    n[slot] = r; n.on[slot] = !!r;
    if (r) n.on.role = false;
    if (r && n[other] && !pairable(r, n[other])) { n[other] = null; n.on[other] = false; }
    return tidyRel(n);
  }
  /* 関係を足す：同じ側（主語／相手）の関係があれば入れ替え、組にできれば2つ目に入れ、できなければ今の関係と入れ替える */
  function addRel(q, rel) {
    const r = cleanRel(rel), live = SLOTS.filter((s) => q.on[s] && q[s]);
    const free = SLOTS.find((s) => !live.includes(s)), mate = live.find((s) => pairable(q[s], r));
    if (!mate) return setRel(q, r);
    return putRel(q, live.length === 2 ? live.find((s) => s !== mate) : free, r);
  }
  /* 書ごとの索引を、語の位置から引ける形にする。行は { p: 相手の位置（語でなければ -1）, at: 距離を測る位置, c: 格, q: 前置詞の位置, alt: 注記の出どころ } */
  function relBook(raw) {
    const m = { starts: [], u: new Set(), note: new Map() };
    for (const k of Object.keys(REL)) m[k] = new Map();
    const put = (k, t, row) => { const a = m[k].get(t); if (a) a.push(row); else m[k].set(t, [row]); };
    const each = (a, w, fn) => { let t = 0; for (let i = 0; i < a.length; i += w) { t += a[i]; fn(t, a, i); } };
    let n = 0;
    for (const x of raw.ch) { m.starts.push(n); n += x; }
    m.size = n;
    const pair = (k, inv, w) => (t, a, i) => {
      const p = a[i + 1] ? t + a[i + 1] : -1;
      put(k, t, { p, at: p, c: w === 3 ? REL_CASE[a[i + 2]] : '' });
      if (inv && p >= 0) put(inv, p, { p: t, at: t, c: '' });
    };
    each(raw.subj, 2, pair('subj', 'asSubj', 2));
    each(raw.obj, 3, pair('obj', 'asObj', 3));
    each(raw.comp, 3, pair('comp', 'asComp', 3));
    each(raw.gen, 2, pair('gen', 'genOf', 2));
    each(raw.mod, 2, pair('mod', '', 2));
    each(raw.gov, 3, pair('gov', 'govBy', 3));
    each(raw.ref, 2, pair('ref', '', 2));
    each(raw.pp, 4, (t, a, i) => put('pp', t, { p: a[i + 2] ? t + a[i + 2] : -1, at: t + a[i + 1], c: REL_CASE[a[i + 3]], q: t + a[i + 1] }));
    each(raw.note, 3, (t, a, i) => put('note', t, { p: t + a[i + 2], at: -1, c: '', alt: a[i + 1] }));
    each(raw.as, 2, (t, a, i) => put(['', 'asSubj', 'asObj', 'asComp'][a[i + 1]], t, { p: -1, at: -1, c: '' }));
    each(raw.sub, 1, (t) => put('sub', t, { p: -1, at: -1, c: '' }));
    each(raw.join, 1, (t) => put('join', t, { p: -1, at: -1, c: '' }));
    each(raw.u, 1, (t) => m.u.add(t));
    return m;
  }
  /* 索引に関係を足す。raws＝{ 書: rel/<書>.json }。1つでも欠けていれば足さない（件数が正しくならない） */
  function attachRel(ix, raws) {
    if (!ix.books.every((b) => raws[b.key])) return false;
    for (const b of ix.books) b.rel = relBook(raws[b.key]);
    ix.hasRel = true;
    return true;
  }
  /* 節の否定の索引（neg.json）を足す。1書でも欠けていれば足さない */
  function attachNeg(ix, raw) {
    if (!raw || !ix.books.every((b) => raw[b.key])) return false;
    for (const b of ix.books) b.neg = negBook(raw[b.key]);
    ix.hasNeg = true;
    return true;
  }
  function negBook(raw) {
    const set = (a) => { let t = 0; return new Set(a.map((d) => (t += d))); };
    return { n: set(raw.n), u: set(raw.u) };
  }
  /* 節の中心の動詞か、その節は否定か（'neg'・'aff'・''＝どちらとも決めない）。m＝relBook()、g＝negBook() */
  const polAt = (m, g, t) => (m.u.has(t) || g.u.has(t) ? '' : g.n.has(t) ? 'neg' : 'aff');
  function polTest(ix, bk, t, v) {
    if (ix.data.forms[bk.f[t]][0] !== 'verb') return null;
    const p = polAt(bk.rel, bk.neg, t);
    return p ? p === v : null;
  }
  const polUsed = (q) => activeConds(q).includes('pol');
  const relUsed = (q) => activeConds(q).some((c) => SLOTS.includes(c)) || polUsed(q);   /* 関係の索引が要るか */
  /* 見出し語ごとの品詞（関係の条件が当たりうるかの確かめに使う） */
  function classesOf(ix, lemma) {
    if (!ix.lemmaClasses) {
      ix.lemmaClasses = new Map();
      for (const b of ix.books) b.l.forEach((l, i) => { let c = ix.lemmaClasses.get(l); if (!c) ix.lemmaClasses.set(l, c = new Set()); c.add(ix.data.forms[b.f[i]][0]); });
    }
    return ix.lemmaClasses.get(ix.lemmaId.get(nfc(lemma))) || new Set();
  }
  /* 1つの語が関係の条件に当たるか（true・false・null＝決められない）。alt＝注記が分かれる語で、どちらの注記を見るか（1＝subjref、2＝A0） */
  function relTest(ix, bk, t, a, ids, alt) {
    const m = bk.rel, form = ix.data.forms[bk.f[t]];
    let rows = m[a.rel].get(t) || [];
    if (a.rel === 'subj' && a.src !== 'text') {
      const note = rows.length ? [] : (m.note.get(t) || []).filter((r) => !r.alt || r.alt === alt);
      rows = a.src === 'note' ? note : rows.concat(note);
    }
    const hit = rows.some((r) => (!a.case || r.c === a.case) && (!a.lemma || (r.p >= 0 && bk.l[r.p] === ids.lemma)) && (!a.prep || bk.l[r.q] === ids.prep)
      && (!a.dist || (r.at >= 0 && Math.abs(r.at - t) <= a.dist)) && (!a.order || (r.at >= 0 && (a.order === 'before' ? r.at < t : r.at > t))));
    if (hit) return true;
    if (!REL[a.rel].cls.includes(form[0]) || m.u.has(t)) return null;
    /* 主語・指す語は「書かれていない・注記が無い」があるので、相手などを指定した「ない」は、それが分かる語だけで決める */
    if ((a.rel === 'subj' || a.rel === 'ref') && (a.lemma || a.dist || a.order) && !rows.length) return null;
    if (a.rel === 'subj' && a.src !== 'text' && !rows.length && (form[7] === 'participle' || form[7] === 'infinitive')) return null;   /* 注記の主語は定形の動詞だけが持つ */
    return false;
  }

  /* その語が実際に持つ関係から、候補を上から3件まで作る（語のカード）。
     t＝bible_data の語、m＝relBook() の値、at＝書の中の位置、lemmaAt＝位置 → 見出し語。
     戻り値：[{ rel, hint?, split? }]（hint＝この箇所の相手の語。split＝subjref と A0 が違う） */
  const relPlaces = (m, at) => [...new Set([...Object.keys(REL), 'note'].flatMap((k) => (m[k].get(at) || []).flatMap((r) => [r.p, r.q])).filter((p) => p >= 0))];
  const REL_CANDS = 3;
  function relCands(t, m, at, lemmaAt) {
    const rows = (k) => m[k].get(at) || [];
    const L = (r) => (r.p >= 0 ? nfc(lemmaAt(r.p)) : '');
    /* 種類ごとの候補の列。1件目は値（相手の語や格）を持つものだけ */
    const byCase = (k) => rows(k).filter((r) => r.c).map((r) => ({ rel: { rel: k, case: r.c }, hint: L(r) }));
    const byWord = (k) => rows(k).filter(L).map((r) => ({ rel: { rel: k, lemma: L(r) }, hint: L(r) }));
    const role = (k) => (rows(k).length ? [{ rel: { rel: k }, hint: L(rows(k)[0]) }] : []);
    const subj = () => {
      if (t.mood === 'participle' || t.mood === 'infinitive') return [];   /* 分詞・不定詞の主語は候補にしない（#748） */
      if (rows('subj').length) return byWord('subj').map((c) => ({ rel: { ...c.rel, src: 'text' }, hint: c.hint }));
      const note = rows('note').filter(L), split = new Set(note.filter((r) => r.alt).map((r) => r.alt)).size > 1;
      return note.map((r) => Object.assign({ rel: { rel: 'subj', lemma: L(r), src: 'note' }, hint: L(r) }, split ? { split: true } : {}));
    };
    let sets = [];
    if (t.class === 'verb') {
      const s = subj(), pp = rows('pp').filter((r) => r.c && lemmaAt(r.q)).map((r) => ({ rel: { rel: 'pp', prep: nfc(lemmaAt(r.q)), case: r.c }, hint: L(r) }));
      if (rows('comp').length && !rows('obj').length) sets = [rows('comp').map((r) => ({ rel: Object.assign({ rel: 'comp' }, L(r) ? { lemma: L(r) } : r.c ? { case: r.c } : {}), hint: L(r) })), s, pp];
      else sets = s.some((c) => c.split) ? [byCase('obj'), s.slice(0, 1), s.slice(1), pp] : [byCase('obj'), pp, s];   /* 注記が分かれるときは、両方の語を候補に出す */
    } else if (['noun', 'pron', 'adj'].includes(t.class)) {
      const as = [...role('asSubj'), ...role('asObj'), ...role('asComp')], gen = [...byWord('genOf'), ...byWord('gen')], gov = byWord('govBy');
      sets = t.class === 'adj' ? [byWord('mod'), as, gen, gov] : t.class === 'noun' ? [as, gen, gov] : [as, gen, t.type === 'personal' ? byWord('ref') : [], gov];
    } else if (t.class === 'prep') sets = [byCase('gov'), rows('gov').filter(L).map((r) => ({ rel: Object.assign({ rel: 'gov', lemma: L(r) }, r.c ? { case: r.c } : {}), hint: L(r) }))];
    else if (t.class === 'conj') sets = [[...role('sub'), ...role('join')]];
    /* まず種類ごとに1件ずつ、空きがあれば2件目以降 */
    const out = [], seen = new Set();
    const add = (c) => { const k = relFormula(cleanRel(c.rel)); if (out.length < REL_CANDS && !seen.has(k)) { seen.add(k); out.push(Object.assign({}, c, { rel: cleanRel(c.rel) })); } };
    for (const a of sets) if (a.length) add(a[0]);
    for (const a of sets) a.slice(1).forEach(add);
    return out;
  }
  /* 候補の1つを条件に入れる。役割の条件（語に直接ある印だけ）は、同じことをより広く見る関係と重ねない */
  function setRel(q, rel) {
    const n = clone(q);
    n.rel = cleanRel(rel); n.rel2 = null;
    n.on.rel = !!n.rel; n.on.rel2 = false;
    if (n.rel) n.on.role = false;
    return n;
  }

  /* 関係の日本語（チップ）と検索式 */
  function relText(r) {
    const d = REL[r.rel], cs = r.case ? REL_CASE_JA[r.case] : '';
    const vals = [r.rel === 'pp' && r.prep ? r.prep + (cs ? '＋' + cs : '') : cs, r.lemma].filter(Boolean).join('・');
    const place = [r.dist ? `${r.dist}語以内` : '', r.order ? `${ORDER_LABEL[r.order]}にある` : ''].filter(Boolean).join('・');
    const head = r.rel === 'subj' ? `${d.label}（${SRC_CHIP[r.src]}）` : d.label;
    return `${head}${vals ? '：' + vals : ['verb', 'prep'].includes(d.cls[0]) || r.rel === 'mod' || r.rel === 'ref' ? '：あり' : ''}${place ? `（${place}）` : ''}`;
  }
  const relChip = (r) => (r.not ? 'この関係がない：' : '') + relText(r);
  function relFormula(r) {
    const a = [r.prep && `prep = "${r.prep}"`, r.case && `case = ${r.case}`, r.lemma && `lemma = "${r.lemma}"`, r.src && `source = ${r.src}`, r.dist && `within = ${r.dist}`, r.order && `order = ${r.order}`].filter(Boolean);
    return (r.not ? 'NOT ' : '') + REL[r.rel].word + (a.length ? `(${a.join(', ')})` : '');
  }

  /* ───────── 範囲 ───────── */
  const authorOf = (ix, book) => ix.data.meta.authors.find((a) => a.books.includes(book)) || null;
  /* origin＝{ book, ch, from, to, ch2?, to2? }（いまの箇所）。戻り値：この節が範囲に入るか。旧約の箇所などで決まらないときは null */
  function scopeTest(ix, scope, o, author) {
    if (scope === 'nt') return () => true;
    if (scope === 'author' && author) { const a = ix.data.meta.authors.find((x) => x.id === author.id); return a ? (b) => a.books.includes(b) : null; }
    if (!o || !ix.bookKeys.includes(o.book)) return null;
    if (scope === 'book') return (b) => b === o.book;
    if (scope === 'author') { const a = authorOf(ix, o.book); return a ? (b) => a.books.includes(b) : null; }
    const ch2 = o.ch2 != null ? o.ch2 : o.ch;
    const to = o.ch2 != null ? o.to2 : (o.to == null ? Infinity : o.to);   /* 章全体（to＝Infinity）は、履歴の保存を通ると null になる */
    return (b, c, v) => b === o.book && (c > o.ch || (c === o.ch && v >= o.from)) && (c < ch2 || (c === ch2 && v <= to));
  }
  /* 使える探し方か。使えないときは理由（画面にそのまま出す文） */
  function usable(ix, q, o) {
    if (!activeConds(q).length) return { ok: false, reason: '条件がありません。条件を1つ以上選んでください。' };
    const no = q.expr || relUsed(q) ? impossible(toExpr(q), ix) : '';
    if (no) return { ok: false, reason: no };
    if (q.expr && tooManyRoles(q.expr)) return { ok: false, reason: MANY };
    if (needsPlace(q) && (!o || !ix.bookKeys.includes(o.book))) {
      return { ok: false, reason: `旧約の箇所では、範囲「${scopeText(q)}」は使えません（語の索引は新約だけです）。範囲を「新約全体」にすると使えます。` };
    }
    if ((q.on.sense && !ix.hasSense) || (q.on.dom && !(ix.hasSense && ix.hasDomains))) return { ok: false, reason: '語義のデータを読み込めていないため、この条件は使えません。接続を確かめてください。' };
    if ((relUsed(q) && !ix.hasRel) || (polUsed(q) && !ix.hasNeg)) return { ok: false, reason: '関係のデータを読み込めていないため、この条件は使えません。接続を確かめてください。' };
    return { ok: true, reason: '' };
  }

  /* ───────── 条件 ───────── */
  function hasValue(q, c) {
    if (c === 'word') return !!q.lemma;
    if (c === 'na28') return true;
    if (c === 'form') return !!q.form && FORM_KEYS.some((k) => q.form[k]);
    if (c === 'sense') return !!(q.sense && q.sense.ids.length);
    if (c === 'pol') return isPol(q.pol);
    return !!q[c];
  }
  const activeConds = (q) => {
    if (!q.expr) return CONDS.filter((c) => q.on[c] && hasValue(q, c));
    const used = new Set(atomsOf(q.expr).map((a) => condOf(a.f)));
    return CONDS.filter((c) => used.has(c));
  };
  /* 条件の入り切り。語を外すと、その語の語義も外れる（語義は語に属するため）。語義を入れると語も入る */
  function toggle(q, c, want) {
    const n = clone(q);
    const v = want == null ? !n.on[c] : !!want;
    if (v && !hasValue(n, c)) return n;
    n.on[c] = v;
    if (c === 'word' && !v) n.on.sense = false;
    if (c === 'sense' && v) n.on.word = true;
    if (SLOTS.includes(c)) { if (v && n.on.rel && n.on.rel2 && !pairable(n.rel, n.rel2)) n.on[c === 'rel' ? 'rel2' : 'rel'] = false; return tidyRel(n); }
    return n;
  }

  /* ───────── 当て直し（#752） ─────────
     保存した探し方・最近（#918）の中心の語だけを、いま開いている語に差し替える。q は変えない。
     中心の語：チップの形ならその語。木なら、「ではない」の外にある見出し語が1種類だけのとき、その語（決められなければ ''） */
  function signedAtoms(n, neg = false) {
    return n.op === 'not' ? signedAtoms(n.arg, !neg) : isGroup(n) ? n.args.flatMap((a) => signedAtoms(a, neg)) : [{ a: n, neg }];
  }
  function centerOf(q) {
    if (!q.expr) return q.on.word && q.lemma ? nfc(q.lemma) : '';
    const s = signedAtoms(q.expr).filter((x) => x.a.f === 'lemma');
    const pos = new Set(s.filter((x) => !x.neg).map((x) => x.a.v));
    const v = [...pos][0] || '';
    return pos.size === 1 && !s.some((x) => x.neg && x.a.v === v) ? v : '';
  }
  /* w＝いまの語の組み立て（fromToken の形）。語義の条件は、いまの語のこの箇所での語義に替える（語義は語に属するため）。
     使っていない条件の値は、前の語のものを残さず w のものにする。
     戻り値：{ ok: true, q, sense: ''|'swap'|'off' } | { ok: false, reason } */
  function reapply(q, w) {
    const old = centerOf(q), cls = w.form && w.form.class;
    const no = (reason) => ({ ok: false, reason });
    if (!old) return no('この探し方には、差し替える中心の語が1つに決まりません。');
    if (q.expr) {
      const ss = signedAtoms(q.expr).filter((x) => x.a.f === 'sense');
      if (ss.length && (ss.length > 1 || ss[0].neg)) return no(`この探し方は語義の条件を組み合わせているため、語だけを差し替えられません。「${old}」を開いてから使ってください。`);
      if (ss.length && !w.sense) return no(`「${w.lemma}」には語義の記載がないため、語義の条件を当て直せません。`);
      const go = (n) => (n.op === 'not' ? { op: 'not', arg: go(n.arg) } : isGroup(n) ? { op: n.op, args: n.args.map(go) }
        : n.f === 'lemma' && n.v === old ? { f: 'lemma', v: nfc(w.lemma), strong: w.strong || '' }
          : n.f === 'sense' ? { f: 'sense', strong: w.sense.strong, ids: w.sense.ids.slice(), label: w.sense.label || '' } : clone(n));
      return { ok: true, q: withExpr(q, go(q.expr), { keep: true }), sense: ss.length ? 'swap' : '' };
    }
    /* 品詞の決まっている条件が、いまの語の品詞と合わないときは、0件にせず理由を返す */
    const need = q.on.form && q.form.class ? [[`品詞「${CLASS_JA[q.form.class] || q.form.class}」`, [q.form.class]]] : [];
    for (const r of relsOf(q)) need.push([`関係「${REL[r.rel].label}」`, REL[r.rel].cls]);
    if (q.on.pol) need.push([`「${FIELD_NAME.pol}」`, ['verb']]);
    const bad = cls && need.find(([, c]) => !c.includes(cls));
    if (bad) return no(`この探し方は${bad[0]}の条件を使っているため、${CLASS_JA[cls] || cls}の「${w.lemma}」には当て直せません。`);
    const n = setWord(q, { lemma: w.lemma, strong: w.strong, sense: q.on.sense ? clone(w.sense || null) : null });
    for (const c of ['form', 'role', 'pol', 'dom']) if (!n.on[c]) n[c] = clone(w[c] || null);
    for (const s of SLOTS) if (!n.on[s]) n[s] = null;
    return { ok: true, q: tidyRel(n), sense: !q.on.sense ? '' : w.sense ? 'swap' : 'off' };
  }

  /* 範囲を替える。author＝選んだ著者（無ければ、いまの箇所の著者） */
  function setScope(q, scope, author) {
    const n = clone(q);
    n.scope = scope;
    delete n.author;
    if (scope === 'author' && author) n.author = { id: author.id, label: author.label };
    return n;
  }
  /* 語を替える。語義は語に属するので、候補に付いてきたもの以外は外す。ほかの条件はそのまま */
  function setWord(q, { lemma, strong, sense }) {
    const n = clone(q);
    n.lemma = nfc(lemma); n.strong = strong || ''; n.sense = sense || null;
    n.on.word = true; n.on.sense = !!sense;
    return n;
  }

  /* ───────── 条件の木（#749） ───────── */
  const FIELDS = ['lemma', 'sense', ...FORM_KEYS, 'role', 'rel', 'pol', 'dom', 'na28'];
  const condOf = (f) => (f === 'lemma' ? 'word' : FORM_KEYS.includes(f) ? 'form' : f);
  const isGroup = (n) => n.op === 'and' || n.op === 'or';
  const atomsOf = (n) => (isGroup(n) ? n.args.flatMap(atomsOf) : n.op === 'not' ? atomsOf(n.arg) : [n]);
  /* 同じ種類の入れ子はまとめ、二重の否定は外し、中身が1つのかたまりは解く。空は null */
  function normalize(n) {
    if (!n) return null;
    if (n.op === 'not') { const a = normalize(n.arg); return !a ? null : a.op === 'not' ? a.arg : { op: 'not', arg: a }; }
    if (!isGroup(n)) return n;
    const args = n.args.map(normalize).filter(Boolean).flatMap((a) => (a.op === n.op ? a.args : [a]));
    return args.length > 1 ? { op: n.op, args } : args[0] || null;
  }
  /* チップの形の探し方を、木にする */
  function toExpr(q) {
    if (q.expr) return clone(q.expr);
    const args = [];
    for (const c of activeConds(q)) {
      if (c === 'word') args.push({ f: 'lemma', v: q.lemma, strong: q.strong });
      else if (c === 'sense') args.push({ f: 'sense', strong: q.sense.strong, ids: q.sense.ids.slice(), label: q.sense.label });
      else if (c === 'form') { for (const k of FORM_KEYS) if (q.form[k]) args.push({ f: k, v: q.form[k] }); }
      else if (c === 'role') args.push({ f: 'role', v: q.role });
      else if (SLOTS.includes(c)) args.push(q[c].not ? { op: 'not', arg: relAtom(q[c]) } : relAtom(q[c]));
      else if (c === 'pol') args.push({ f: 'pol', v: q.pol });
      else if (c === 'dom') args.push(Object.assign({ f: 'dom', code: q.dom.code, label: q.dom.label }, q.dom.all ? { all: true } : {}));
      else args.push({ f: 'na28' });
    }
    return normalize({ op: 'and', args });
  }
  /* 木が、これまでのチップ（全部「かつ」、種類ごとに1つ。関係だけは、主語と相手の組なら2つ）で表せるか */
  function flatAtoms(expr) {
    const a = (!expr ? [] : expr.op === 'and' ? expr.args : [expr])
      .map((x) => (x.op === 'not' && x.arg.f === 'rel' ? Object.assign({}, x.arg, { not: true }) : x));   /* 「この関係がない」は、1つのチップで表せる */
    if (a.some((x) => x.op)) return null;
    const rels = a.filter((x) => x.f === 'rel');
    const f = a.filter((x, i) => !(rels.length === 2 && x === rels[1] && pairable(rels[0], rels[1]))).map((x) => x.f);
    if (new Set(f).size !== f.length || (f.includes('sense') && !f.includes('lemma'))) return null;
    return a;
  }
  const emptyOn = () => ({ word: false, sense: false, form: false, role: false, rel: false, rel2: false, pol: false, dom: false, na28: false });
  /* 木を探し方に入れる。チップで表せる形なら、これまでの形に戻す（使っていない値は prev のものを残す）。keep＝木のまま持つ */
  function withExpr(prev, expr, { keep = false } = {}) {
    const n = clone(prev);
    delete n.expr;
    n.on = emptyOn();
    const e = normalize(expr);
    if (!e) return n;
    const flat = keep ? null : flatAtoms(e);
    if (!flat) { n.expr = clone(e); return n; }
    let form = null;
    for (const a of flat) if (a.f === 'lemma') {
      if (nfc(n.lemma) !== a.v) n.sense = null;
      n.lemma = a.v; n.strong = a.strong || ''; n.on.word = true;
    }
    for (const a of flat) {
      if (a.f === 'sense') { n.sense = { strong: a.strong, ids: a.ids.slice(), label: a.label || '' }; n.on.sense = true; }
      else if (FORM_KEYS.includes(a.f)) { form = form || {}; form[a.f] = a.v; }
      else if (a.f === 'role') { n.role = a.v; n.on.role = true; }
      else if (a.f === 'rel') { const s2 = n.on.rel ? 'rel2' : 'rel'; n[s2] = cleanRel(a); n.on[s2] = true; }
      else if (a.f === 'pol') { n.pol = a.v; n.on.pol = true; }
      else if (a.f === 'dom') { n.dom = Object.assign({ code: a.code, label: a.label }, a.all ? { all: true } : {}); n.on.dom = true; }
      else if (a.f === 'na28') n.on.na28 = true;
    }
    if (form) { n.form = form; n.on.form = true; }
    if (n.on.rel && !n.on.rel2 && n.rel2 && !pairable(n.rel, n.rel2)) n.rel2 = null;
    return tidyRel(n);
  }
  /* 木の中の場所（'' が全体、'0.1' は1番目のかたまりの2番目。「ではない」は場所に数えない） */
  const bare = (n) => (n.op === 'not' ? n.arg : n);
  const steps_ = (path) => (path === '' ? [] : String(path).split('.').map(Number));
  function nodeAt(expr, path) {
    let n = expr;
    for (const i of steps_(path)) { const g = n && bare(n); n = g && g.args ? g.args[i] : undefined; }
    return n || null;
  }
  function replaceAt(expr, path, fn) {
    const at = steps_(path);
    const go = (n, d) => {
      if (d === at.length) return fn(n);
      if (n.op === 'not') return { op: 'not', arg: go(n.arg, d) };
      return { op: n.op, args: n.args.map((a, i) => (i === at[d] ? go(a, d + 1) : a)).filter(Boolean) };
    };
    return go(clone(expr), 0);
  }
  /* チップ側の操作。kind：'not'（否定の入り切り）・'flip'（かつ⇔または）・'del'・'and'・'or'（隣に足す）・'set'（値を変える） */
  function editExpr(expr, path, kind, atom) {
    return normalize(replaceAt(expr, path, (n) => {
      if (kind === 'del') return null;
      if (kind === 'not') return n.op === 'not' ? n.arg : { op: 'not', arg: n };
      if (kind === 'flip') { const g = bare(n); const f = { op: g.op === 'and' ? 'or' : 'and', args: g.args }; return n.op === 'not' ? { op: 'not', arg: f } : f; }
      if (kind === 'set') return n.op === 'not' ? { op: 'not', arg: atom } : atom;
      return { op: kind, args: [n, atom] };
    }));
  }
  /* 「かつ」で同時にかかる関係の種類（#751：主語・相手の語などの役割は2つまで）。戻り値：3つ以上が同時にかかる組があれば true */
  function tooManyRoles(expr) {
    const kinds = Object.keys(REL);
    const bits = (n) => { let c = 0; for (; n; n &= n - 1) c++; return c; };
    let over = false;
    const go = (n, neg) => {
      if (over) return new Set([0]);
      if (n.op === 'not') return go(n.arg, !neg);
      if (!isGroup(n)) return new Set([n.f === 'rel' ? 1 << kinds.indexOf(n.rel) : 0]);
      const sets = n.args.map((a) => go(a, neg));
      if ((n.op === 'and') === neg) return new Set(sets.flatMap((x) => [...x]));   /* どれか1つだけがかかる */
      return sets.reduce((a, b) => { const out = new Set(); for (const x of a) for (const y of b) { if (bits(x | y) > 2) over = true; else out.add(x | y); } return out; });
    };
    go(expr, false);
    return over;
  }
  const MANY = '同時に指定できる関係は2つまでです（主語と目的語など）。どれかを外すか、OR（または）でつないでください。';
  /* 1つの語が同時に持てない組み合わせは、0件にせず理由を返す */
  function impossible(expr, ix) {
    if (!expr) return '';
    if (expr.op === 'not') return impossible(expr.arg, ix);
    if (expr.op === 'or') return expr.args.map((a) => impossible(a, ix)).find(Boolean) || '';
    if (expr.op !== 'and') return '';
    const seen = new Map();
    /* 関係の条件は、中心の語の品詞が決まっている。同じ「かつ」の中の語・品詞・ほかの関係と合わなければ、0件にせず理由を返す */
    const atoms = expr.args.map((a) => (a.op === 'not' && (a.arg.f === 'rel' || a.arg.f === 'pol') ? a.arg : a)).filter((a) => !a.op);
    const needs = (a) => (a.f === 'rel' ? REL[a.rel].cls : a.f === 'pol' ? ['verb'] : null);   /* 中心の語に要る品詞 */
    const nameOf = (a) => (a.f === 'rel' ? `関係「${REL[a.rel].label}」` : a.f === 'pol' ? `「${FIELD_NAME.pol}」` : a.f === 'lemma' ? `見出し語「${a.v}」` : `品詞「${CLASS_JA[a.v] || a.v}」`);
    for (const r of atoms.filter(needs)) for (const a of atoms) {
      const cls = a.f === 'class' ? [a.v] : a.f === 'lemma' && ix ? [...classesOf(ix, a.v)] : needs(a);
      if (cls && cls.length && !cls.some((c) => needs(r).includes(c))) return `${nameOf(r)}は${needs(r).map((c) => CLASS_JA[c]).join('・')}の条件なので、${nameOf(a)}とは一緒に使えません。どちらかを外すか、変えてください。`;
    }
    for (const a of expr.args) {
      if (a.op) continue;
      const b = seen.get(a.f);
      seen.set(a.f, a);
      if (!b || a.f === 'na28' || a.f === 'rel') continue;
      if (a.f === 'sense') { if (a.strong === b.strong && a.ids.some((i) => b.ids.includes(i))) continue; }
      else if (a.f === 'dom') { if ((b.all && a.code.startsWith(b.code)) || (a.all && b.code.startsWith(a.code)) || a.code === b.code) continue; }
      else if (a.v === b.v) continue;
      const name = FIELD_NAME[a.f];
      return `1つの語が、違う「${name}」を同時に持つことはありません。どちらかを探すときは、AND（かつ）でなく OR（または）でつないでください。`;
    }
    return expr.args.map((a) => impossible(a, ix)).find(Boolean) || '';
  }
  const CLASS_JA = { noun: '名詞', pron: '代名詞', adj: '形容詞', verb: '動詞', prep: '前置詞', conj: '接続詞', det: '限定詞', adv: '副詞', ptcl: '添語', num: '数詞', intj: '間投詞' };
  const FIELD_NAME = { lemma: '見出し語', sense: '語義', class: '品詞', case: '格', number: '数', gender: '性', person: '人称', tense: '時制', voice: '態', mood: '法', role: '役割', rel: '関係', pol: '節の肯定・否定', dom: '意味の分類', na28: '本文の違い' };
  /* 3値の評価（true・false・null＝分からない）。印の無い語は「ではない」でも当たりにならない */
  function evaluate(n, atom) {
    if (n.op === 'not') { const v = evaluate(n.arg, atom); return v === null ? null : !v; }
    if (!isGroup(n)) return atom(n);
    const stop = n.op === 'or';
    let unknown = false;
    for (const a of n.args) { const v = evaluate(a, atom); if (v === stop) return stop; if (v === null) unknown = true; }
    return unknown ? null : !stop;
  }
  function runExpr(ix, expr, inScope, countOnly) {
    const atoms = atomsOf(expr);
    const info = new Map(atoms.map((a) => [a, a.f === 'lemma' ? ix.lemmaId.get(nfc(a.v))
      : a.f === 'rel' ? { lemma: a.lemma ? ix.lemmaId.get(nfc(a.lemma)) : -1, prep: a.prep ? ix.lemmaId.get(nfc(a.prep)) : -1 }
      : a.f === 'role' ? ix.data.roles.indexOf(a.v).toString(36)
        : FORM_KEYS.includes(a.f) ? ix.data.forms.map((f) => f[FORM_KEYS.indexOf(a.f)] === a.v) : null]));
    const needSense = atoms.some((a) => a.f === 'sense' || a.f === 'dom');
    const noted = atoms.some((a) => a.f === 'rel' && a.rel === 'subj' && a.src !== 'text');
    const verseOnly = atoms.every((a) => a.f === 'na28');
    const out = [];
    let count = 0, tokens = 0, cands = 0, splits = 0;
    for (const bk of ix.books) {
      for (const vs of bk.verses) {
        if (!inScope(bk.key, vs.ch, vs.v)) continue;
        const na = ix.var28.has(`${bk.key}.${vs.ch}.${vs.v}`);
        /* 節の条件だけで決まるかを先に見る */
        const pre = evaluate(expr, (a) => (a.f === 'na28' ? na : null));
        if (pre === false) continue;
        const hits = [];
        if (!verseOnly) {
          const verseValue = pre === true ? false : na;   /* 節の条件だけで当たる節では、語の条件に当たった語にだけ印を付ける */
          for (let i = 0; i < vs.n; i++) {
            const t = vs.at + i;
            const s = needSense ? ix.senseOf(vidOf(bk, vs.ch, vs.v, i + 1)) : null;
            /* 主語の注記が分かれる語（subjref と A0 が違う）は、注記の1つ1つに照らす */
            const alts = noted && (bk.rel.note.get(t) || []).some((r) => r.alt) ? [1, 2] : [0];
            /* 候補の集合の1つ1つを、語義と意味領域の両方に照らす */
            const ok = alts.map((alt) => (s ? s.ids : [null]).map((id, k) => evaluate(expr, (a) => {
              if (a.f === 'na28') return verseValue;
              if (a.f === 'lemma') return bk.l[t] === info.get(a);
              if (a.f === 'role') { const r = bk.r[t]; return r === '0' ? null : r === info.get(a); }
              if (a.f === 'rel') return relTest(ix, bk, t, a, info.get(a), alt);
              if (a.f === 'pol') return polTest(ix, bk, t, a.v);
              if (a.f === 'sense') return s ? s.strong === a.strong && a.ids.includes(id) : null;
              if (a.f === 'dom') { const code = s && s.codes[k]; return code ? (a.all ? code.startsWith(a.code) : code === a.code) : null; }
              return info.get(a)[bk.f[t]];
            }) === true));
            if (!ok.some((x) => x.includes(true))) continue;
            const cand = ok.some((x) => x.includes(true) && x.includes(false));
            const split = ok.length > 1 && ok[0].some((x, k) => x !== ok[1][k]);
            hits.push(split ? { i: i + 1, cand, split } : { i: i + 1, cand });
            if (split) splits++;
            if (cand) cands++;
          }
          if (!hits.length && pre !== true) continue;
        }
        count++;
        tokens += hits.length;
        if (!countOnly) out.push({ book: bk.key, ch: vs.ch, v: vs.v, at: vs.at, n: vs.n, hits });
      }
    }
    return countOnly ? { count, tokens, cands, splits } : { verses: out, count, tokens, cands, splits };
  }

  /* ───────── 実行 ─────────
     戻り値：{ verses: [{ book, ch, v, at, n, hits: [{ i, cand, split? }] }], tokens, cands, splits? }。splits＝主語の注記が分かれ、片方だけが当たった語の数。使えない・条件なしは null
     countOnly のときは verses を作らず { count, tokens, cands } だけを返す */
  function run(ix, q, o, { countOnly = false } = {}) {
    if (!usable(ix, q, o).ok) return null;
    const inScope = scopeTest(ix, q.scope, o, q.author);
    if (!inScope) return null;
    if (q.expr || relUsed(q)) return runExpr(ix, toExpr(q), inScope, countOnly);
    const act = new Set(activeConds(q));
    const li = act.has('word') ? ix.lemmaId.get(nfc(q.lemma)) : -1;
    const formOk = act.has('form') ? ix.data.forms.map((f) => FORM_KEYS.every((k, i) => !q.form[k] || f[i] === q.form[k])) : null;
    const roleCh = act.has('role') ? ix.data.roles.indexOf(q.role).toString(36) : '';
    const sense = act.has('sense') ? q.sense : null;
    const dom = act.has('dom') ? q.dom.code : '';
    const domOk = (code) => (q.dom.all ? code.startsWith(dom) : code === dom);
    const na = act.has('na28');
    const tokenCond = [...act].some((c) => c !== 'na28');
    const out = [];
    let count = 0, tokens = 0, cands = 0;
    const missing = (act.has('word') && li === undefined) || (act.has('role') && roleCh === '-1');
    if (!missing) for (const bk of ix.books) {
      for (const vs of bk.verses) {
        if (!inScope(bk.key, vs.ch, vs.v)) continue;
        if (na && !ix.var28.has(`${bk.key}.${vs.ch}.${vs.v}`)) continue;
        const hits = [];
        if (tokenCond) {
          for (let i = 0; i < vs.n; i++) {
            const t = vs.at + i;
            if (li >= 0 && bk.l[t] !== li) continue;
            if (formOk && !formOk[bk.f[t]]) continue;
            if (roleCh && bk.r[t] !== roleCh) continue;
            let cand = false;
            if (sense || dom) {
              const s = ix.senseOf(vidOf(bk, vs.ch, vs.v, i + 1));
              if (!s) continue;
              /* 候補の集合の1つ1つを、語義と意味領域の両方に照らす（別々の候補で片方ずつ合っても当たりにしない） */
              const ok = s.ids.map((id, k) => (!sense || (s.strong === sense.strong && sense.ids.includes(id))) && (!dom || domOk(s.codes[k])));
              if (!ok.includes(true)) continue;
              cand = ok.includes(false);
            }
            hits.push({ i: i + 1, cand });
            if (cand) cands++;
          }
          if (!hits.length) continue;
        }
        count++;
        tokens += hits.length;
        if (!countOnly) out.push({ book: bk.key, ch: vs.ch, v: vs.v, at: vs.at, n: vs.n, hits });
      }
    }
    return countOnly ? { count, tokens, cands } : { verses: out, count, tokens, cands };
  }

  /* 緩め方の階段：条件を1つずつ外し、外し終えたら範囲を1段ずつ広げる。前の段に重ねていくので、件数は減らない。
     戻り値：[{ kind: 'off'|'scope', key, name?, q, count, tokens }]。name＝外す条件の名前（関係が2つのとき、どちらかを分ける）（どれも実際に数えた値） */
  const LADDER = ['pol', 'rel2', 'rel', 'form', 'sense', 'role', 'dom', 'na28'];
  function ladder(ix, q, o) {
    const steps = [];
    let cur = clone(q);
    const push = (kind, key, nq, name) => { const r = run(ix, nq, o, { countOnly: true }); if (r) { steps.push(Object.assign({ kind, key, q: nq, count: r.count, tokens: r.tokens }, name ? { name } : {})); cur = nq; } };
    for (const c of q.expr ? [] : LADDER) {   /* 「または」「ではない」の形は、条件を外すと件数が減ることがあるので、範囲だけを広げる */
      if (!cur.on[c] || !hasValue(cur, c) || activeConds(cur).length < 2) continue;
      push('off', c, toggle(cur, c, false), c === 'pol' ? COND_LABEL.pol : relsOf(q).length > 1 && SLOTS.includes(c) ? `関係（${REL[cur[c].rel].label}）` : '');
    }
    for (let i = SCOPES.indexOf(q.scope) + 1; i < SCOPES.length; i++) push('scope', SCOPES[i], setScope(cur, SCOPES[i]));
    return steps;
  }

  /* 印の付き方（#751）：関係・節の肯定否定を除いた残りの条件に当たる語のうち、それぞれの関係が分かる語・両方そろう語・肯定否定が決まる語の数。
     関係を2つ使うときと、節の肯定・否定を使うときだけ。どれも数えた値で、数えていない範囲があることを結果と一緒に見せるため。
     戻り値：{ total, rels: [{ rel, known }], both?, pol? } | null */
  function coverage(ix, q, o) {
    const rels = relsOf(q), pol = !q.expr && activeConds(q).includes('pol');
    if (q.expr || (rels.length < 2 && !pol)) return null;
    let base = clone(q);
    base.on.rel = base.on.rel2 = base.on.pol = false;
    if (!base.on.word && !(base.on.form && base.form.class)) { base.form = Object.assign({}, base.on.form ? base.form : {}, { class: 'verb' }); base.on.form = true; }   /* 語を決めていなければ、動詞の中で数える */
    const count = (fn) => { const r = run(ix, fn(clone(base)), o, { countOnly: true }); return r ? r.tokens : 0; };
    const any = (r) => (r.rel === 'subj' ? { rel: 'subj', src: r.src } : { rel: r.rel });
    const out = { total: count((x) => x), rels: rels.map((r) => ({ rel: r, known: count((x) => setRel(x, any(r))) })) };
    if (rels.length === 2) out.both = count((x) => addRel(setRel(x, any(rels[0])), any(rels[1])));
    if (pol) out.pol = ['neg', 'aff'].reduce((n, v) => n + count((x) => { x.pol = v; x.on.pol = true; return x; }), 0);
    return out;
  }

  /* 分布（#742）：結果の節を、書ごと（範囲が1つの書のなかなら章ごと）に数える。範囲に入る書・章は、当たりが無くても count 0 で返す。
     戻り値：{ by: 'book'|'ch', rows: [{ book, ch?, count, tokens }] } */
  function dist(ix, q, o, res) {
    const one = q.scope === 'here' || q.scope === 'book';
    const inScope = scopeTest(ix, q.scope, o, q.author);
    const m = new Map();
    if (inScope) for (const bk of ix.books) for (const vs of bk.verses) {
      if (!inScope(bk.key, vs.ch, vs.v)) continue;
      const k = one ? vs.ch : bk.key;
      if (!m.has(k)) m.set(k, one ? { book: bk.key, ch: vs.ch, count: 0, tokens: 0 } : { book: bk.key, count: 0, tokens: 0 });
    }
    for (const r of res.verses) { const x = m.get(one ? r.ch : r.book); x.count++; x.tokens += r.hits.length; }
    return { by: one ? 'ch' : 'book', rows: [...m.values()] };
  }

  /* ───────── 語から組み立てる ─────────
     t＝bible_data のトークン、sense＝{ strong, ids, label } か null（sense-map の割り当て）、dom＝{ code, label } か null。
     rel＝関係の候補の1件目か null（#750）。pol＝その節の肯定・否定か null（#751。切った状態で添える）。
     最初に入れる条件は 語・語義・関係（無ければ役割。あるものだけ）、範囲は「この箇所」（#771。広げるのは範囲のチップか「緩める」から）。形・意味領域・本文の違いは切った状態で添える。
     動詞の役割は「動詞」という印そのものなので、最初は切っておく（入れても絞れない） */
  const VERBAL = new Set(['v', 'vc', 'aux']);
  function fromToken(t, { sense = null, dom = null, rel = null, pol = null } = {}) {
    const keys = t.class === 'verb' ? ['class', 'mood', 'tense', 'voice'] : ['class', 'case'];
    const form = {};
    for (const k of keys) if (t[k]) form[k] = t[k];
    const role = t.role || null;
    const q = {
      lemma: nfc(t.lemma), strong: t.strong || '', sense, form: Object.keys(form).length ? form : null, role, rel: null, rel2: null, pol: isPol(pol) ? pol : null, dom,
      on: { word: true, sense: !!sense, form: false, role: !!role && !VERBAL.has(role), rel: false, rel2: false, pol: false, dom: false, na28: false },
      scope: 'here',
    };
    return rel ? setRel(q, rel) : q;
  }
  /* 見出し語（と語義）だけから組み立てる（自由検索） */
  const fromWord = (lemma, strong, sense) => ({ lemma: nfc(lemma), strong: strong || '', sense: sense || null, form: null, role: null, rel: null, rel2: null, pol: null, dom: null, on: { word: true, sense: !!sense, form: false, role: false, rel: false, rel2: false, pol: false, dom: false, na28: false }, scope: 'nt' });

  /* 何も入っていない探し方（自由に組み立てるときの始まり、#742） */
  const blank = (scope) => ({ lemma: '', strong: '', sense: null, form: null, role: null, rel: null, rel2: null, pol: null, dom: null, on: { word: false, sense: false, form: false, role: false, rel: false, rel2: false, pol: false, dom: false, na28: false }, scope: scope || 'here' });

  /* ───────── 名前と式 ───────── */
  const polText = (v) => `節：${POL_LABEL[v]}`;
  function condText(q, c, L) {
    if (c === 'word') return q.lemma;
    if (c === 'sense') return q.sense ? `語義 ${q.sense.ids.join('か')}${q.sense.label ? '：' + q.sense.label : ''}` : '';
    if (c === 'form') return q.form ? FORM_KEYS.map((k) => (q.form[k] ? (k === 'class' ? L.pos[q.form[k]] : (L.morph[k] || {})[q.form[k]]) || q.form[k] : '')).filter(Boolean).join('・') : '';
    if (c === 'role') return q.role ? `役割：${L.role[q.role] || q.role}` : '';
    if (SLOTS.includes(c)) return q[c] ? relChip(q[c]) : '';
    if (c === 'pol') return isPol(q.pol) ? polText(q.pol) : '';
    if (c === 'dom') return q.dom ? `意味の分類：${q.dom.label}` : '';
    return '本文の違いのある節';
  }
  /* 1つの条件の値（チップに出す文字）。L＝{ pos, morph, role } の日本語の表 */
  function atomText(a, L) {
    if (a.f === 'lemma') return a.v;
    if (a.f === 'sense') return `語義 ${a.ids.join('か')}${a.label ? '：' + a.label : ''}`;
    if (FORM_KEYS.includes(a.f)) return (a.f === 'class' ? L.pos[a.v] : (L.morph[a.f] || {})[a.v]) || a.v;
    if (a.f === 'role') return `役割：${L.role[a.v] || a.v}`;
    if (a.f === 'rel') return relText(a);
    if (a.f === 'pol') return polText(a.v);
    if (a.f === 'dom') return `意味の分類：${a.label}`;
    return '本文の違いのある節';
  }
  /* 木の日本語。条件の値を決まった型に入れるだけで、解釈は足さない */
  function exprText(n, L, inner) {
    if (n.op === 'not') return n.arg.op ? `（${exprText(n.arg, L)}）ではない` : clause(n.arg, L, true);
    if (!isGroup(n)) return clause(n, L, false);
    const t = n.args.map((a) => exprText(a, L, true)).join(n.op === 'and' ? '、かつ ' : '、または ');
    return inner ? `（${t}）` : t;
  }
  function clause(a, L, not) {
    const end = not ? 'ではない' : '';
    if (a.f === 'na28') return not ? '本文の違いのある節でない' : '本文の違いのある節';
    if (a.f === 'rel') return `「${relText(a)}」の関係が${not ? 'ない' : 'ある'}`;
    if (a.f === 'pol') return `${POL_LABEL[a.v]}の節の中心に${not ? 'ない' : 'ある'}`;
    const value = a.f === 'role' ? L.role[a.v] || a.v : a.f === 'dom' ? a.label : a.f === 'sense' ? `${a.ids.join('か')}${a.label ? '：' + a.label : ''}` : atomText(a, L);
    return `${FIELD_NAME[a.f]}が「${value}」${end}`;
  }
  /* 探し方の要約（一覧の名前・記録の出典） */
  const summary = (q, L) => (q.expr ? [exprText(q.expr, L)] : activeConds(q).map((c) => condText(q, c, L))).concat(scopeText(q)).join('／');
  /* 探し方の日本語の文（#742）。scopeName＝画面で使う範囲の名前。条件は全部「1つの語」にかかる（本文の違いだけは節にかかる） */
  function sentence(q, L, scopeName) {
    const act = activeConds(q);
    if (!act.length) return '';
    if (q.expr) return `${scopeName || scopeText(q)}から、次の条件に当たる${act.every((c) => c === 'na28') ? '節' : '語を含む節'}を探します：${exprText(q.expr, L)}。`;
    const has = (c) => act.includes(c);
    const p = [];
    if (has('form')) p.push(`形が「${condText(q, 'form', L)}」`);
    if (has('role')) p.push(`役割が「${L.role[q.role] || q.role}」`);
    if (has('dom')) p.push(`意味の分類が「${q.dom.label}」`);
    /* 関係（2つまで）と節の肯定・否定を「〜があり、〜の節の中心にある」とつなぐ */
    const cl = relsOf(q).map((r) => [`「${relText(r)}」の関係が`, r.not]).concat(has('pol') ? [[`${POL_LABEL[q.pol]}の節の中心に`, false]] : []);
    const rel = cl.map(([t, not], i) => t + (i < cl.length - 1 ? (not ? 'なく' : 'あり') : not ? 'ない' : 'ある')).join('、');
    const word = has('word') ? `「${q.lemma}」${has('sense') ? `（${condText(q, 'sense', L)}）` : ''}` : p.length || rel ? '語' : '';
    const verse = has('na28') ? '本文の違いのある節' : '節';
    return `${scopeName || scopeText(q)}から、${word ? `${p.length ? p.join('、') + (rel ? 'の、' : 'の') : ''}${rel}${word}を含む` : ''}${word && has('na28') ? '、' : ''}${verse}を探します。`;
  }
  /* 検索式（確認したい人だけが開く）。実際に照合している値をそのまま書く。開けば書き換えられる（#749） */
  function atomFormula(a) {
    if (a.f === 'lemma') return `lemma = "${a.v}"`;
    if (a.f === 'sense') return a.ids.length > 1 ? `sense IN (${a.ids.map((i) => a.strong + ':' + i).join(', ')})` : `sense = ${a.strong}:${a.ids[0]}`;
    if (a.f === 'role') return `role = ${a.v}`;
    if (a.f === 'rel') return relFormula(a);
    if (a.f === 'pol') return `clause = ${POL_WORD[a.v]}`;
    if (a.f === 'dom') return a.all ? `domain LIKE ${a.code}*` : `domain = ${a.code}`;
    if (a.f === 'na28') return 'verse IN na28-differences';
    return `${a.f} = ${a.v}`;
  }
  function exprFormula(n) {
    const child = (a) => (isGroup(a) ? `(${exprFormula(a)})` : exprFormula(a));
    if (n.op === 'not') return `NOT ${child(n.arg)}`;
    if (!isGroup(n)) return atomFormula(n);
    return n.args.map(child).join(n.op === 'and' ? ' AND ' : ' OR ');
  }
  const hereText = (o) => `${o.book} ${o.ch}:${o.from}` + (o.ch2 != null ? `-${o.ch2}:${o.to2}` : o.to == null || o.to === Infinity ? '-' : o.to !== o.from ? `-${o.to}` : '');
  function scopeFormula(ix, q, o) {
    if (q.scope === 'book' && o) return o.book;
    if (q.scope === 'author' && q.author) { const a = ix && ix.data.meta.authors.find((x) => x.id === q.author.id); return a ? a.books.join(', ') : `author(${q.author.id})`; }
    if (q.scope === 'author' && o) { const a = ix && authorOf(ix, o.book); return a ? a.books.join(', ') : `author-of(${o.book})`; }
    if (q.scope === 'here' && o) return hereText(o);
    return 'NT';
  }
  function formula(ix, q, o) {
    const e = toExpr(q);
    return `${e ? exprFormula(e) : ''}\nIN ${scopeFormula(ix, q, o)}`;
  }

  /* ───────── 式を読む（#749） ─────────
     戻り値：{ ok: true, q } | { ok: false, message, start, end }（start・end は式の中の、読めない所の位置）
     env＝{ ix, entries（igsd/index.json）, domains（sense-domains.json）, origin（いまの箇所）, prev（書き換える前の探し方）, labels＝{ pos, morph, role } }
     IN の行は範囲のチップ4つのどれかに対応するものだけ。省くと範囲は変えない。 */
  const MAX_LEN = 1000, MAX_ATOMS = 30, MAX_DEPTH = 8;
  const fail = (message, at) => { const e = new Error(message); e.at = at; throw e; };
  function lex(text) {
    const out = [];
    const re = /\s+|("[^"]*"|“[^“”]*[”“]|「[^「」]*」)|([()（）=＝,、*＊])|([^\s()（）=＝,、*＊"“”「」]+)|(.)/gu;
    let m;
    while ((m = re.exec(text))) {
      const at = { start: m.index, end: m.index + m[0].length };
      if (m[4]) fail('引用符が閉じていません。見出し語は lemma = "λόγος" のように、前と後ろを " で囲みます。', { start: m.index, end: text.length });
      if (m[1]) out.push({ k: 'str', v: m[1].slice(1, -1), ...at });
      else if (m[2]) out.push({ k: { '（': '(', '）': ')', '＝': '=', '、': ',', '＊': '*' }[m[2]] || m[2], v: m[2], ...at });
      else if (m[3]) out.push({ k: 'word', v: m[3], ...at });
    }
    return out;
  }
  const FIELD_WORDS = ['lemma', 'sense', ...FORM_KEYS, 'role', 'clause', 'domain', 'verse'];
  const REL_WORDS = Object.values(REL).map((r) => r.word);
  const REL_ARG = { prep: 'prep', case: 'case', lemma: 'lemma', source: 'src', within: 'dist', order: 'order' };
  function parse(text, env) {
    try { return { ok: true, q: parseOrThrow(String(text || ''), env) }; } catch (e) {
      if (!e.at) throw e;
      return { ok: false, message: e.message, start: e.at.start, end: e.at.end };
    }
  }
  function parseOrThrow(text, { ix, entries, domains, origin, prev, labels }) {
    if (text.length > MAX_LEN) fail(`式が長すぎます（${MAX_LEN}字まで）。`, { start: MAX_LEN, end: text.length });
    const toks = lex(text);
    let p = 0, atoms = 0, depth = 0;
    const end = () => ({ start: text.replace(/\s+$/, '').length, end: text.replace(/\s+$/, '').length });
    const peek = () => toks[p];
    const is = (t, w) => !!t && t.k === 'word' && t.v.toUpperCase() === w;
    const take = (k, message) => { const t = toks[p]; if (!t || t.k !== k) fail(message, t || end()); p++; return t; };
    const value = (name) => { const t = toks[p]; if (!t || (t.k !== 'word' && t.k !== 'str')) fail(`${name}の値がありません。`, t || end()); p++; return t; };
    const choices = (map) => Object.entries(map).map(([k, l]) => `${k}（${l}）`).join('、');

    const senseItem = (first) => {
      const t = value('語義（sense）');
      const m = /^([Gg]\d{1,5}):(\d{1,3})$/.exec(t.v);
      if (!m) fail('語義は G3056:1 のように、Strong 番号と語義の番号を「:」でつないで書きます。', t);
      const strong = m[1].toUpperCase(), id = String(Number(m[2]));
      const e = entries.find((x) => x.strong === strong);
      const s = e && (e.senses || []).find((x) => String(x.id) === id);
      if (!s) fail(e ? `${strong}（${e.lemma}）の語義は ${(e.senses || []).map((x) => `${x.id}：${x.label}`).join('、') || 'ありません'} です。` : `${strong} の語義の記載がありません。`, t);
      if (first && first.strong !== strong) fail('sense IN (…) の中には、同じ語の語義だけを書きます。違う語は OR でつないでください。', t);
      return { strong, id, label: s.label };
    };
    const lemmaAtom = (t) => {
      let l = nfc(t.v.trim());
      if (!ix.lemmaId.has(l)) {
        const near = ix.data.lemmas.filter((x) => plain(x) === plain(l));
        if (near.length !== 1) fail(near.length ? `「${l}」に近い見出し語が複数あります：${near.join('、')}。どれかをそのまま書いてください。` : `「${l}」は新約の見出し語にありません。活用形でなく、辞書の見出し語の形で書きます。`, t);
        l = nfc(near[0]);
      }
      l = nfc(ix.data.lemmas[ix.lemmaId.get(l)]);   /* かっこ無し・中身ありで書いても、索引の見出し語の形にそろえる（#827） */
      const hit = entries.filter((e) => nfc(e.lemma) === l);
      const keep = prev && nfc(prev.lemma) === l ? prev.strong : '';
      return { f: 'lemma', v: l, strong: keep || (hit.length === 1 ? hit[0].strong : '') };
    };
    /* 関係（#750）：subject(lemma = "θεός", source = text) のように、指定を ( ) の中にカンマで並べる。指定が無ければ ( ) は省ける */
    const relation = (rel, t) => {
      const r = { rel }, d = REL[rel], names = Object.keys(REL_ARG).filter((k) => d.use.includes(REL_ARG[k]) || (k === 'order' && d.use.includes('dist')));
      if (peek() && peek().k === '=') fail(`${t.v} の後に = は書けません。指定は ${t.v}(…) のように ( ) の中に書きます。`, peek());
      let place = null;
      if (peek() && peek().k === '(') {
        do {
          p++;
          const a = take('word', names.length ? `${t.v} の ( ) の中には ${names.join('、')} を書きます。` : `${t.v} には指定がありません。( ) を外してください。`), k = a.v.toLowerCase();
          if (!names.includes(k)) fail(names.length ? `${t.v}（${d.label}）に「${a.v}」は指定できません。使えるのは ${names.join('、')} です。` : `${t.v} には指定がありません。( ) を外してください。`, a);
          if (r[REL_ARG[k]] !== undefined) fail(`${t.v} の中に ${k} が2つあります。1つにしてください。`, a);
          take('=', `${a.v} の後は = を書きます。`);
          const v = value(k), low = v.v.toLowerCase();
          if (k === 'lemma' || k === 'prep') {
            r[REL_ARG[k]] = lemmaAtom(v).v;
            if (k === 'prep' && !classesOf(ix, r.prep).has('prep')) fail(`「${r.prep}」は前置詞ではありません。`, v);
          } else if (k === 'within') {
            if (!/^\d{1,3}$/.test(v.v) || Number(v.v) < 1 || Number(v.v) > MAX_DIST) fail(`within は 1〜${MAX_DIST} の数で書きます（相手がその語数以内にある用例）。`, v);
            r.dist = Number(v.v);
          } else {
            const map = k === 'case' ? REL_CASE_JA : k === 'source' ? SRC_LABEL : ORDER_LABEL;
            if (!Object.prototype.hasOwnProperty.call(map, low)) fail(`${k} に「${v.v}」は書けません。書けるのは ${choices(map)} です。`, v);
            r[REL_ARG[k]] = low;
          }
          if (k === 'within' || k === 'order') place = place || a;
        } while (peek() && peek().k === ',');
        take(')', `${t.v}( … ) の ) がありません。`);
      }
      if (place && !canDist(r)) fail('注記の主語は本文の語の並びを持たないので、within と order は source = text のときだけ使えます。', place);
      return relAtom(r);
    };
    const atom = () => {
      const t = take('word', '条件がありません。lemma = "λόγος" や case = dative のように書きます。');
      const f = t.v.toLowerCase();
      if (!FIELD_WORDS.includes(f) && !REL_WORDS.includes(f)) fail(`「${t.v}」という条件はありません。使えるのは ${FIELD_WORDS.join('、')} と、関係の ${REL_WORDS.join('、')} です。`, t);
      if (++atoms > MAX_ATOMS) fail(`条件が多すぎます（${MAX_ATOMS}個まで）。`, t);
      if (REL_WORDS.includes(f)) return relation(REL_OF_WORD[f], t);
      if (f === 'verse') {
        const i = peek();
        if (!is(i, 'IN')) fail('本文の違いのある節は verse IN na28-differences と書きます。', i || end());
        p++;
        const v = value('verse');
        if (v.v.toLowerCase() !== 'na28-differences') fail('本文の違いのある節は verse IN na28-differences と書きます。', v);
        return { f: 'na28' };
      }
      if (f === 'sense' && is(peek(), 'IN')) {
        p++;
        take('(', 'sense IN の後は ( で始めます。');
        const first = senseItem(), list = [first];
        while (peek() && peek().k === ',') { p++; list.push(senseItem(first)); }
        take(')', 'sense IN ( … ) の ) がありません。');
        return { f: 'sense', strong: first.strong, ids: [...new Set(list.map((x) => x.id))], label: list.map((x) => x.label).join('／') };
      }
      if (f === 'domain') {
        const like = is(peek(), 'LIKE');
        if (like) p++; else take('=', 'domain の後は = か LIKE を書きます。');
        const v = value('意味の分類（domain）');
        if (like) take('*', 'domain LIKE は、025* のように番号の後ろに * を付けます。');
        const d = domains && domains.domains && domains.domains[v.v];
        if (!d) fail(`意味の分類の番号「${v.v}」はありません。チップの「意味の分類」の一覧から選ぶと、番号が式に入ります。`, v);
        const top = domains.domains[v.v.slice(0, 3)];
        const label = like && v.v.length === 3 ? `${d[1]}（全体）` : v.v.length > 3 && top ? `${top[1]} › ${d[1]}` : d[1];
        return Object.assign({ f: 'dom', code: v.v, label }, like ? { all: true } : {});
      }
      take('=', `${t.v} の後は = を書きます。`);
      if (f === 'sense') { const s = senseItem(); return { f: 'sense', strong: s.strong, ids: [s.id], label: s.label }; }
      if (f === 'clause') {
        const v = value(FIELD_NAME.pol), k = Object.keys(POL_WORD).find((x) => POL_WORD[x] === v.v.toLowerCase());
        if (!k) fail(`clause に「${v.v}」は書けません。書けるのは negative（否定）、affirmative（肯定）です。`, v);
        return { f: 'pol', v: k };
      }
      const v = value(FIELD_NAME[f]);
      if (f === 'lemma') return lemmaAtom(v);
      const map = f === 'role' ? labels.role : f === 'class' ? labels.pos : labels.morph[f];
      const code = v.v.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(map, code)) fail(`${FIELD_NAME[f]}に「${v.v}」は書けません。書けるのは ${choices(map)} です。`, v);
      return { f, v: code };
    };
    const deeper = (t) => { if (++depth > MAX_DEPTH) fail('括弧や NOT の重なりが深すぎます。', t); };
    const unit = () => {
      const t = peek();
      if (!t) fail('式が途中で終わっています。条件を書き足してください。', end());
      if (is(t, 'NOT')) { p++; deeper(t); const a = unit(); depth--; return { op: 'not', arg: a }; }
      if (t.k === '(') {
        p++; deeper(t);
        const e = or();
        const c = peek();
        if (!c || c.k !== ')') fail(c ? `ここに AND か OR か ) が必要です（「${c.v}」の前）。` : '( に対する ) がありません。', c || t);
        p++; depth--;
        return e;
      }
      return atom();
    };
    const chain = (word, next) => () => {
      const args = [next()];
      while (is(peek(), word)) { p++; args.push(next()); }
      return args.length > 1 ? { op: word.toLowerCase(), args } : args[0];
    };
    const and = chain('AND', unit);
    const or = chain('OR', and);

    if (!toks.length) fail('式が空です。条件を1つ以上書いてください。', { start: 0, end: 0 });
    const expr = is(toks[0], 'IN') ? fail('IN の前に条件がありません。', toks[0]) : or();
    let scope = null;
    if (peek()) {
      const t = peek();
      if (t.k === ')') fail('この ) に対する ( がありません。', t);
      if (!is(t, 'IN')) fail(`ここに AND か OR が必要です（「${t.v}」の前）。`, t);
      p++;
      scope = readScope(toks.slice(p), { ix, origin, prev, at: { start: t.start, end: text.length }, text });
    }
    const no = impossible(normalize(expr), ix);
    if (no || tooManyRoles(expr)) fail(no || MANY, { start: 0, end: text.length });
    let q = withExpr(prev || blank('nt'), expr);
    if (scope) q = setScope(q, scope.scope, scope.author);
    return q;
  }
  function readScope(rest, { ix, origin, prev, at, text }) {
    const written = rest.length ? text.slice(rest[0].start).trim() : '';
    const norm = (s) => s.toUpperCase().replace(/[\s　]+/g, ' ').replace(/ ?[,、] ?/g, ',').trim();
    const same = (s) => norm(written) === norm(s);
    if (written && prev && same(scopeFormula(ix, prev, origin))) return { scope: prev.scope, author: prev.author };
    if (same('NT')) return { scope: 'nt' };
    const here = origin && ix.bookKeys.includes(origin.book);
    if (here && same(origin.book)) return { scope: 'book' };
    if (here && same(hereText(origin))) return { scope: 'here' };
    const books = norm(written).split(',').sort().join();
    const author = ix.data.meta.authors.find((a) => same(`author(${a.id})`) || a.books.slice().sort().join() === books);
    if (author) return { scope: 'author', author: { id: author.id, label: author.label } };
    const usableHere = here ? `${origin.book}（この書）、${hereText(origin)}（この箇所）、` : '';
    /* 別の箇所で写した式（#752）：書・箇所の範囲は「いまの箇所」からしか選べない。黙って読み替えない */
    const other = /^([1-3]?[A-Z]{2,3})( \d.*)?$/.exec(norm(written));
    if (other && ix.bookKeys.includes(other[1])) fail(`IN の後に書けるのは範囲のチップと同じものだけです。「${written}」は、いま開いている箇所の範囲ではありません。${here ? `いまの箇所で探すときは ${origin.book}（この書）か ${hereText(origin)}（この箇所）に、` : ''}新約全体を探すときは NT に書き替えてください。「${written}」で探すときは、その箇所を開いてから貼り付けてください。`, { start: rest[0].start, end: text.length });
    return fail(`IN の後に書けるのは範囲のチップと同じものだけです：NT（新約全体）、${usableHere}author(paul) のような著者。`, rest.length ? { start: rest[0].start, end: text.length } : at);
  }

  /* ───────── 自由検索：入力 → 語・語義の候補 ─────────
     ギリシャ語（見出し語。アクセント・大文字小文字は問わない）・日本語（語義の名前）・Strong 番号。entries＝igsd/index.json */
  const plain = (s) => nfc(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ς/g, 'σ');
  function suggest(ix, entries, text, limit = 20) {
    const s = String(text || '').trim();
    if (!s) return [];
    const has = (l) => ix.lemmaId.has(nfc(l));
    const st = /^[Gg]?(\d{1,5})$/.exec(s);
    if (st) return entries.filter((e) => (e.strong === 'G' + Number(st[1]) || (e.strongs || []).includes('G' + Number(st[1]))) && has(e.lemma)).slice(0, limit).map((e) => ({ strong: e.strong, lemma: e.lemma, sense: null, total: e.total }));
    const out = [];
    if (/[Ͱ-Ͽἀ-῿]/.test(s)) {
      const p = plain(s);
      for (const e of entries) { const l = plain(e.lemma); if (l.startsWith(p) && has(e.lemma)) out.push({ strong: e.strong, lemma: e.lemma, sense: null, total: e.total, r: l === p ? 0 : 1 }); }
    } else {
      for (const e of entries) for (const x of e.senses || []) {
        const parts = String(x.label || '').split(/[・／、]/);
        if (String(x.label || '').includes(s) && has(e.lemma)) out.push({ strong: e.strong, lemma: e.lemma, sense: { strong: e.strong, ids: [String(x.id)], label: x.label }, total: x.count, r: parts.includes(s) ? 0 : 1 });
      }
    }
    return out.sort((a, b) => a.r - b.r || Number(b.total || 0) - Number(a.total || 0)).slice(0, limit);
  }

  /* 関係の相手の語の候補（#750）。語義の一覧に無い見出し語（人名・地名など）も、ギリシャ語なら引ける。同じ見出し語は1つにまとめる */
  function suggestLemma(ix, entries, text, limit = 12) {
    const out = suggest(ix, entries, text, 100).map((x) => ({ lemma: nfc(x.lemma), strong: x.strong, sense: x.sense }));
    const s = plain(String(text || '').trim());
    if (/[Ͱ-Ͽἀ-῿]/.test(s)) for (const l of ix.data.lemmas) { const p = plain(l); if (p.startsWith(s)) out.push({ lemma: nfc(l), strong: '', sense: null, r: p === s ? 0 : 1 }); }
    const seen = new Set();
    return out.filter((x) => !seen.has(x.lemma) && seen.add(x.lemma)).sort((a, b) => (plain(a.lemma) === s ? 0 : 1) - (plain(b.lemma) === s ? 0 : 1)).slice(0, limit);
  }

  /* ───────── 履歴とピン留め（形の合わないものは読むときに捨てる） ───────── */
  const HIST_MAX = 20;
  const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
  function cleanQuery(x) {
    if (!x || typeof x !== 'object' || !x.on || !SCOPES.includes(x.scope)) return null;
    const q = { lemma: nfc(str(x.lemma, 60)), strong: str(x.strong, 12), sense: null, form: null, role: str(x.role, 4) || null, rel: cleanRel(x.rel), rel2: cleanRel(x.rel2), pol: isPol(x.pol) ? x.pol : null, dom: null, on: {}, scope: x.scope };
    if (x.sense && Array.isArray(x.sense.ids)) q.sense = { strong: str(x.sense.strong, 12), ids: x.sense.ids.map((i) => str(i, 6)).filter(Boolean), label: str(x.sense.label, 200) };
    if (x.form && typeof x.form === 'object') { q.form = {}; for (const k of FORM_KEYS) if (str(x.form[k], 20)) q.form[k] = str(x.form[k], 20); }
    if (x.dom && str(x.dom.code, 12)) q.dom = { code: str(x.dom.code, 12), label: str(x.dom.label, 200) };
    if (q.dom && x.dom.all) q.dom.all = true;
    if (q.scope === 'author' && x.author && str(x.author.id, 24)) q.author = { id: str(x.author.id, 24), label: str(x.author.label, 60) };
    if (showOf(x) !== 'rows') q.show = x.show;
    if ((x.on.rel && !q.rel) || (x.on.rel2 && !q.rel2) || (x.on.pol && !q.pol) || (x.on.rel && x.on.rel2 && !pairable(q.rel, q.rel2))) return null;   /* 使っている関係が読めないときは丸ごと捨てる（外すと、広い条件に変わってしまう） */
    for (const c of CONDS) q.on[c] = !!x.on[c] && hasValue(q, c);
    tidyRel(q);
    if (x.expr) {
      const e = cleanExpr(x.expr, { n: 0 }, 0);
      if (!e) return null;
      q.expr = e;
      q.on = emptyOn();
    }
    return activeConds(q).length ? q : null;
  }
  /* 保存した木の読み戻し。形の合わないところがあれば、全体を捨てる（一部だけを落とすと意味が変わる） */
  function cleanExpr(x, seen, depth) {
    if (!x || typeof x !== 'object' || depth > MAX_DEPTH * 2 || ++seen.n > MAX_ATOMS * 3) return null;
    if (x.op === 'not') { const a = cleanExpr(x.arg, seen, depth + 1); return a && { op: 'not', arg: a }; }
    if (x.op === 'and' || x.op === 'or') {
      if (!Array.isArray(x.args) || !x.args.length) return null;
      const args = x.args.map((a) => cleanExpr(a, seen, depth + 1));
      return args.every(Boolean) ? normalize({ op: x.op, args }) : null;
    }
    if (x.op || !FIELDS.includes(x.f)) return null;
    if (x.f === 'na28') return { f: 'na28' };
    if (x.f === 'rel') return cleanRel(x) && relAtom(x);
    if (x.f === 'pol') return isPol(x.v) ? { f: 'pol', v: x.v } : null;
    if (x.f === 'sense') { const ids = Array.isArray(x.ids) ? x.ids.map((i) => str(i, 6)).filter(Boolean) : []; return ids.length && str(x.strong, 12) ? { f: 'sense', strong: str(x.strong, 12), ids, label: str(x.label, 200) } : null; }
    if (x.f === 'dom') return str(x.code, 12) ? Object.assign({ f: 'dom', code: str(x.code, 12), label: str(x.label, 200) }, x.all ? { all: true } : {}) : null;
    const v = nfc(str(x.v, x.f === 'lemma' ? 60 : 20));
    if (!v) return null;
    return x.f === 'lemma' ? { f: 'lemma', v, strong: str(x.strong, 12) } : { f: x.f, v };
  }
  /* 同じ探し方か（使っている条件・範囲・並べ方だけで比べる） */
  const keyOf = (q0) => { const q = q0.expr ? withExpr(q0, q0.expr) : q0; return JSON.stringify([q.expr ? exprFormula(q.expr) : activeConds(q).map((c) => [c, c === 'word' ? q.lemma : c === 'sense' ? [q.sense.strong, q.sense.ids] : c === 'form' ? FORM_KEYS.map((k) => q.form[k] || '') : c === 'dom' ? q.dom.code + (q.dom.all ? '*' : '') : c === 'role' ? q.role : SLOTS.includes(c) ? relFormula(q[c]) : c === 'pol' ? q.pol : 1]), q.scope, q.scope === 'author' && q.author ? q.author.id : '', showOf(q)]); };
  function cleanList(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const q = x && cleanQuery(x.q);
      const u = x && x.pin ? str(x.u, 40) : '';   /* u・s・rid：アカウントに入れた印（#752） */
      if (q && !out.some((y) => keyOf(y.q) === keyOf(q) && (!u || !y.u || y.u === u))) out.push({ id: str(x.id, 24) || String(out.length), q, at: Number(x.at) || 0, pin: !!x.pin, name: str(x.name, 60), ...(x.pin && Number.isFinite(x.ord) ? { ord: x.ord } : {}), ...(u ? { u, s: str(x.s, 200), rid: str(x.rid, 24) } : {}) });
    }
    return renumber(out);
  }
  /* 保存した探し方の並び（#742）。ord の小さい順。ord の無いもの（#739 で保存した分）は、それまでの並び＝新しい順で後ろに付ける */
  const ordOf = (x) => (Number.isFinite(x.ord) ? x.ord : 1e9);
  const pins = (list) => list.filter((x) => x.pin).sort((a, b) => ordOf(a) - ordOf(b) || b.at - a.at);
  function renumber(list) { pins(list).forEach((x, i) => { x.ord = i; }); return list; }
  /* 保存する（一番上に入る）・やめる（最近の探し方に戻る。名前は消える） */
  function setPin(list, id, on) {
    const it = list.find((x) => x.id === id);
    if (!it || it.pin === !!on) return list;
    it.pin = !!on;
    if (on) it.ord = -1; else { it.name = ''; delete it.ord; }
    return renumber(list);
  }
  /* 保存した探し方を1つ上（-1）・下（1）へ */
  function movePin(list, id, by) {
    const p = pins(renumber(list)), i = p.findIndex((x) => x.id === id), j = i + by;
    if (i < 0 || j < 0 || j >= p.length) return list;
    p[i].ord = j; p[j].ord = i;
    return list;
  }
  /* 実行した探し方を履歴の先頭に入れる。同じ探し方があれば時刻だけ新しくする。replace＝直前の実行を少し変えたときの元の項目（ピン留め・名前付きは残す） */
  function remember(list, q, now, replace) {
    const k = keyOf(q);
    const same = list.find((x) => keyOf(x.q) === k);
    const rest = list.filter((x) => x !== same && !(replace && x.id === replace && !x.pin && !x.name));
    const it = same ? Object.assign({}, same, { at: now }) : { id: now.toString(36) + Math.floor(Math.random() * 1296).toString(36), q: clone(q), at: now, pin: false, name: '' };
    const all = [it, ...rest].sort((a, b) => b.at - a.at);
    let free = 0;
    return { list: all.filter((x) => x.pin || ++free <= HIST_MAX), id: it.id };
  }

  /* ───────── 保存した探し方のアカウント保存（#752。表 saved_lookups、1件1行） ─────────
     端末の項目に付ける印：u＝入れたアカウント、rid＝その行の id、s＝最後にアカウントと同じだった名前と順番。s と今の値が違えば、まだ送っていない変更がある。
     行の id は条件から決まる（別々の端末で同じ探し方を保存しても1行になる）。最近の探し方は送らない */
  function acctId(q) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (const c of keyOf(q)) { const k = c.codePointAt(0); a = Math.imul(a ^ k, 2654435761); b = Math.imul(b ^ k, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return 'q' + (b >>> 0).toString(36) + (a >>> 0).toString(36);
  }
  const sigOf = (x) => JSON.stringify([x.name, x.ord]);
  /* 端末の一覧とアカウントの行を合わせる。gone＝[{ id, u }]（この端末で消して、まだ伝えていない行）、first＝この端末で初めて合わせるか。
     戻り値：{ list, put: アカウントへ送る行, fresh: 新しく入れる件数 }
     - アカウントにあって端末に無い → 端末に足す。入れた印があるのにアカウントに無い → 別の端末で消したので、端末からも外す
     - 印の無い保存（SQL の実行前・オフラインで保存した分）→ 送る。同じ条件の行があれば、その行に合わせる（名前はアカウントを優先し、空なら端末の名前）
     - 両方にあって、端末に送っていない変更があれば端末、無ければアカウントの名前と順番 */
  function mergeSaved(list, gone, rows, uid, first) {
    const del = new Set(gone.filter((g) => g.u === uid).map((g) => g.id)), raw = new Set(rows.map((r) => r.id));
    const acct = new Map();
    for (const r of rows.slice().sort((a, b) => a.ord - b.ord)) {
      const q = del.has(r.id) ? null : cleanQuery(r.q);   /* 読めない行（新しい版で保存した条件など）は、出さず、消さない */
      if (q && !acct.has(keyOf(q))) acct.set(keyOf(q), { id: r.id, q, name: str(r.name, 60), ord: Number(r.ord) || 0, at: Date.parse(r.created_at) || 0 });
    }
    const out = [];
    let fresh = 0;
    for (const x of list) {
      const k = keyOf(x.q), r = acct.get(k), own = !!x.pin && x.u === uid;
      if (r) {
        acct.delete(k);
        const y = Object.assign({}, x, { pin: true, u: uid, rid: r.id, s: sigOf(r) });
        if (!own || sigOf(x) === x.s) { y.ord = r.ord; y.name = own ? r.name : r.name || x.name; }
        out.push(y);
      } else if (!x.pin || (own && raw.has(x.rid) && !del.has(x.rid))) out.push(x);
      else if (!own) { fresh++; out.push(Object.assign({}, x, first ? { ord: 1e6 + ordOf(x) } : {})); }   /* 初めて合わせるときは、アカウントの分の後ろに並べる */
    }
    for (const r of acct.values()) out.push({ id: r.id, q: r.q, at: r.at, pin: true, name: r.name, ord: r.ord, u: uid, rid: r.id, s: sigOf(r) });
    renumber(out);
    return { list: out, fresh, put: pins(out).filter((x) => x.u !== uid || sigOf(x) !== x.s).map((x) => ({ id: x.u === uid ? x.rid : acctId(x.q), name: x.name, q: x.q, ord: x.ord })) };
  }
  /* 送り終えた行の印を付ける（送っているあいだに変わった分は、違いが残るので次に送られる） */
  function markSaved(list, sent, uid) {
    const m = new Map(sent.map((r) => [keyOf(r.q), r]));
    for (const x of list) { const r = x.pin && m.get(keyOf(x.q)); if (r) { x.u = uid; x.rid = r.id; x.s = sigOf(r); } }
    return list;
  }

  const api = { centerOf, reapply, acctId, mergeSaved, markSaved, SLOTS, POL_LABEL, POL_WORD, attachNeg, negBook, polAt, polUsed, polText, pairable, partners, relsOf, slotOf, putRel, addRel, coverage, REL, REL_CASE_JA, SRCS, SRC_LABEL, ORDER_LABEL, canDist, cleanRel, relBook, attachRel, relUsed, relPlaces, relCands, setRel, relText, relChip, relFormula, suggestLemma, CONDS, SCOPES, FORM_KEYS, COND_LABEL, SCOPE_LABEL, SHOWS, SHOW_LABEL, showOf, needsPlace, scopeText, setScope, setWord, dist, blank, sentence, pins, setPin, movePin, prepare, vidOf, authorOf, scopeTest, usable, hasValue, activeConds, toggle, run, ladder, fromToken, fromWord, condText, summary, formula, FIELD_NAME, toExpr, withExpr, flatAtoms, normalize, atomsOf, nodeAt, editExpr, atomText, exprFormula, parse, suggest, cleanQuery, cleanList, keyOf, remember, clone };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LookupCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
