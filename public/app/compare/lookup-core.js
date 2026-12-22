/*
 * lookup-core.js — FishGate「調べる」の実行部（キュー #739）。DOM に触れない純粋な部分だけ。
 *
 * 探し方（q）は1つの形だけ。語のカードから組み立てたものも、自由検索・保存した探し方から出したものも、同じ run() に渡す。
 *   q = {
 *     lemma: '見出し語', strong: 'G3056',
 *     sense: { strong, ids: ['1'], label } | null,     この箇所での語義。候補が複数なら ids を全部持つ（どれか1つに決めない）
 *     form:  { class, case, number, … } | null,        品詞・形態（値のあるものだけを条件にする）
 *     role:  's' | null,                               本文データの役割の印（印の無い語は推定しない）
 *     dom:   { code, label, all? } | null,             意味領域（sense-domains.json のコード）。all＝その領域の下位まで全部
 *     on:    { word, sense, form, role, dom, na28 },   条件に使うかどうか
 *     scope: 'here' | 'book' | 'author' | 'nt',        範囲。here・book・author は「いまの箇所」から決まるので、箇所が変わると当て直される
 *     author: { id, label } | 無し,                    範囲 author で著者を選んだとき（#742）。無ければ「いまの箇所の著者」
 *     show:  'dist' | 'count' | 無し,                  並べ方（#742）。無ければ節の行
 *     expr:  条件の木 | 無し,                          「または」「ではない」を含む形（#749）。あるときは on と各値でなく、この木だけを使う
 *   }
 * 条件の木：{ op: 'and'|'or', args: [木] } | { op: 'not', arg: 木 } | 1つの条件（{ f: 'lemma'|'sense'|FORM_KEYS|'role'|'dom'|'na28', … }）
 * 条件は「かつ」と同じく1つの語にかかる（本文の違いだけは節にかかる）。印の無い役割・語義・意味領域は「ではない」でも当たりにしない。
 * 件数は、索引（assets/data/lookup/nt.json）を全件数えた実測だけを返す。
 * 語義・意味領域は sense-map.json の割り当てで照合する。割り当てが「候補の集合」の語は、候補のどれかが条件に合えば当たりとし、
 * 合わない候補も残っているときは cand（候補）の印を付けて返す（確定した当たりと混ぜて見せない）。
 */
(function (root) {
  'use strict';
  const CONDS = ['word', 'sense', 'form', 'role', 'dom', 'na28'];
  const SCOPES = ['here', 'book', 'author', 'nt'];
  const FORM_KEYS = ['class', 'case', 'number', 'gender', 'person', 'tense', 'voice', 'mood'];
  const COND_LABEL = { word: '語', sense: '語義', form: '形', role: '役割', dom: '意味領域', na28: '本文の違い' };
  const SCOPE_LABEL = { here: 'この箇所', book: 'この書', author: 'この著者', nt: '新約全体' };
  const SHOWS = ['rows', 'dist', 'count'];
  const SHOW_LABEL = { rows: '節の行', dist: '分布', count: '件数' };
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
    const no = q.expr ? impossible(q.expr) : '';
    if (no) return { ok: false, reason: no };
    if (needsPlace(q) && (!o || !ix.bookKeys.includes(o.book))) {
      return { ok: false, reason: `旧約の箇所では、範囲「${scopeText(q)}」は使えません（語の索引は新約だけです）。範囲を「新約全体」にすると使えます。` };
    }
    if ((q.on.sense && !ix.hasSense) || (q.on.dom && !(ix.hasSense && ix.hasDomains))) return { ok: false, reason: '語義のデータを読み込めていないため、この条件は使えません。接続を確かめてください。' };
    return { ok: true, reason: '' };
  }

  /* ───────── 条件 ───────── */
  function hasValue(q, c) {
    if (c === 'word') return !!q.lemma;
    if (c === 'na28') return true;
    if (c === 'form') return !!q.form && FORM_KEYS.some((k) => q.form[k]);
    if (c === 'sense') return !!(q.sense && q.sense.ids.length);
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
    return n;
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
  const FIELDS = ['lemma', 'sense', ...FORM_KEYS, 'role', 'dom', 'na28'];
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
      else if (c === 'dom') args.push(Object.assign({ f: 'dom', code: q.dom.code, label: q.dom.label }, q.dom.all ? { all: true } : {}));
      else args.push({ f: 'na28' });
    }
    return normalize({ op: 'and', args });
  }
  /* 木が、これまでのチップ（全部「かつ」、種類ごとに1つ）で表せるか */
  function flatAtoms(expr) {
    const a = !expr ? [] : expr.op === 'and' ? expr.args : [expr];
    if (a.some((x) => x.op)) return null;
    const f = a.map((x) => x.f);
    if (new Set(f).size !== f.length || (f.includes('sense') && !f.includes('lemma'))) return null;
    return a;
  }
  const emptyOn = () => ({ word: false, sense: false, form: false, role: false, dom: false, na28: false });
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
      else if (a.f === 'dom') { n.dom = Object.assign({ code: a.code, label: a.label }, a.all ? { all: true } : {}); n.on.dom = true; }
      else if (a.f === 'na28') n.on.na28 = true;
    }
    if (form) { n.form = form; n.on.form = true; }
    return n;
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
  /* 1つの語が同時に持てない組み合わせは、0件にせず理由を返す */
  function impossible(expr) {
    if (!expr) return '';
    if (expr.op === 'not') return impossible(expr.arg);
    if (expr.op === 'or') return expr.args.map(impossible).find(Boolean) || '';
    if (expr.op !== 'and') return '';
    const seen = new Map();
    for (const a of expr.args) {
      if (a.op) continue;
      const b = seen.get(a.f);
      seen.set(a.f, a);
      if (!b || a.f === 'na28') continue;
      if (a.f === 'sense') { if (a.strong === b.strong && a.ids.some((i) => b.ids.includes(i))) continue; }
      else if (a.f === 'dom') { if ((b.all && a.code.startsWith(b.code)) || (a.all && b.code.startsWith(a.code)) || a.code === b.code) continue; }
      else if (a.v === b.v) continue;
      const name = FIELD_NAME[a.f];
      return `1つの語が、違う「${name}」を同時に持つことはありません。どちらかを探すときは、AND（かつ）でなく OR（または）でつないでください。`;
    }
    return expr.args.map(impossible).find(Boolean) || '';
  }
  const FIELD_NAME = { lemma: '見出し語', sense: '語義', class: '品詞', case: '格', number: '数', gender: '性', person: '人称', tense: '時制', voice: '態', mood: '法', role: '役割', dom: '意味領域', na28: '本文の違い' };
  /* 3値の評価（true・false・null＝分からない）。印の無い語は「ではない」でも当たりにならない */
  function evaluate(n, atom) {
    if (n.op === 'not') { const v = evaluate(n.arg, atom); return v === null ? null : !v; }
    if (!isGroup(n)) return atom(n);
    const stop = n.op === 'or';
    let unknown = false;
    for (const a of n.args) { const v = evaluate(a, atom); if (v === stop) return stop; if (v === null) unknown = true; }
    return unknown ? null : !stop;
  }
  function runExpr(ix, q, inScope, countOnly) {
    const atoms = atomsOf(q.expr);
    const info = new Map(atoms.map((a) => [a, a.f === 'lemma' ? ix.lemmaId.get(nfc(a.v))
      : a.f === 'role' ? ix.data.roles.indexOf(a.v).toString(36)
        : FORM_KEYS.includes(a.f) ? ix.data.forms.map((f) => f[FORM_KEYS.indexOf(a.f)] === a.v) : null]));
    const needSense = atoms.some((a) => a.f === 'sense' || a.f === 'dom');
    const verseOnly = atoms.every((a) => a.f === 'na28');
    const out = [];
    let count = 0, tokens = 0, cands = 0;
    for (const bk of ix.books) {
      for (const vs of bk.verses) {
        if (!inScope(bk.key, vs.ch, vs.v)) continue;
        const na = ix.var28.has(`${bk.key}.${vs.ch}.${vs.v}`);
        /* 節の条件だけで決まるかを先に見る */
        const pre = evaluate(q.expr, (a) => (a.f === 'na28' ? na : null));
        if (pre === false) continue;
        const hits = [];
        if (!verseOnly) {
          const verseValue = pre === true ? false : na;   /* 節の条件だけで当たる節では、語の条件に当たった語にだけ印を付ける */
          for (let i = 0; i < vs.n; i++) {
            const t = vs.at + i;
            const s = needSense ? ix.senseOf(vidOf(bk, vs.ch, vs.v, i + 1)) : null;
            /* 候補の集合の1つ1つを、語義と意味領域の両方に照らす */
            const ok = (s ? s.ids : [null]).map((id, k) => evaluate(q.expr, (a) => {
              if (a.f === 'na28') return verseValue;
              if (a.f === 'lemma') return bk.l[t] === info.get(a);
              if (a.f === 'role') { const r = bk.r[t]; return r === '0' ? null : r === info.get(a); }
              if (a.f === 'sense') return s ? s.strong === a.strong && a.ids.includes(id) : null;
              if (a.f === 'dom') { const code = s && s.codes[k]; return code ? (a.all ? code.startsWith(a.code) : code === a.code) : null; }
              return info.get(a)[bk.f[t]];
            }) === true);
            if (!ok.includes(true)) continue;
            const cand = ok.includes(false);
            hits.push({ i: i + 1, cand });
            if (cand) cands++;
          }
          if (!hits.length && pre !== true) continue;
        }
        count++;
        tokens += hits.length;
        if (!countOnly) out.push({ book: bk.key, ch: vs.ch, v: vs.v, at: vs.at, n: vs.n, hits });
      }
    }
    return countOnly ? { count, tokens, cands } : { verses: out, count, tokens, cands };
  }

  /* ───────── 実行 ─────────
     戻り値：{ verses: [{ book, ch, v, at, n, hits: [{ i, cand }] }], tokens, cands }。使えない・条件なしは null
     countOnly のときは verses を作らず { count, tokens, cands } だけを返す */
  function run(ix, q, o, { countOnly = false } = {}) {
    if (!usable(ix, q, o).ok) return null;
    const inScope = scopeTest(ix, q.scope, o, q.author);
    if (!inScope) return null;
    if (q.expr) return runExpr(ix, q, inScope, countOnly);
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
     戻り値：[{ kind: 'off'|'scope', key, q, count, tokens }]（どれも実際に数えた値） */
  const LADDER = ['form', 'sense', 'role', 'dom', 'na28'];
  function ladder(ix, q, o) {
    const steps = [];
    let cur = clone(q);
    const push = (kind, key, nq) => { const r = run(ix, nq, o, { countOnly: true }); if (r) { steps.push({ kind, key, q: nq, count: r.count, tokens: r.tokens }); cur = nq; } };
    for (const c of q.expr ? [] : LADDER) {   /* 「または」「ではない」の形は、条件を外すと件数が減ることがあるので、範囲だけを広げる */
      if (!cur.on[c] || !hasValue(cur, c) || activeConds(cur).length < 2) continue;
      push('off', c, toggle(cur, c, false));
    }
    for (let i = SCOPES.indexOf(q.scope) + 1; i < SCOPES.length; i++) push('scope', SCOPES[i], setScope(cur, SCOPES[i]));
    return steps;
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
     最初に入れる条件は 語・語義・役割（あるものだけ）、範囲は「この書」。形・意味領域・本文の違いは切った状態で添える。
     動詞の役割は「動詞」という印そのものなので、最初は切っておく（入れても絞れない） */
  const VERBAL = new Set(['v', 'vc', 'aux']);
  function fromToken(t, { sense = null, dom = null } = {}) {
    const keys = t.class === 'verb' ? ['class', 'mood', 'tense', 'voice'] : ['class', 'case'];
    const form = {};
    for (const k of keys) if (t[k]) form[k] = t[k];
    const role = t.role || null;
    return {
      lemma: nfc(t.lemma), strong: t.strong || '', sense, form: Object.keys(form).length ? form : null, role, dom,
      on: { word: true, sense: !!sense, form: false, role: !!role && !VERBAL.has(role), dom: false, na28: false },
      scope: 'book',
    };
  }
  /* 見出し語（と語義）だけから組み立てる（自由検索） */
  const fromWord = (lemma, strong, sense) => ({ lemma: nfc(lemma), strong: strong || '', sense: sense || null, form: null, role: null, dom: null, on: { word: true, sense: !!sense, form: false, role: false, dom: false, na28: false }, scope: 'nt' });

  /* 何も入っていない探し方（自由に組み立てるときの始まり、#742） */
  const blank = (scope) => ({ lemma: '', strong: '', sense: null, form: null, role: null, dom: null, on: { word: false, sense: false, form: false, role: false, dom: false, na28: false }, scope: scope || 'book' });

  /* ───────── 名前と式 ───────── */
  function condText(q, c, L) {
    if (c === 'word') return q.lemma;
    if (c === 'sense') return q.sense ? `語義 ${q.sense.ids.join('か')}${q.sense.label ? '：' + q.sense.label : ''}` : '';
    if (c === 'form') return q.form ? FORM_KEYS.map((k) => (q.form[k] ? (k === 'class' ? L.pos[q.form[k]] : (L.morph[k] || {})[q.form[k]]) || q.form[k] : '')).filter(Boolean).join('・') : '';
    if (c === 'role') return q.role ? `役割：${L.role[q.role] || q.role}` : '';
    if (c === 'dom') return q.dom ? `意味領域：${q.dom.label}` : '';
    return '本文の違いのある節';
  }
  /* 1つの条件の値（チップに出す文字）。L＝{ pos, morph, role } の日本語の表 */
  function atomText(a, L) {
    if (a.f === 'lemma') return a.v;
    if (a.f === 'sense') return `語義 ${a.ids.join('か')}${a.label ? '：' + a.label : ''}`;
    if (FORM_KEYS.includes(a.f)) return (a.f === 'class' ? L.pos[a.v] : (L.morph[a.f] || {})[a.v]) || a.v;
    if (a.f === 'role') return `役割：${L.role[a.v] || a.v}`;
    if (a.f === 'dom') return `意味領域：${a.label}`;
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
    if (has('dom')) p.push(`意味領域が「${q.dom.label}」`);
    const word = has('word') ? `「${q.lemma}」${has('sense') ? `（${condText(q, 'sense', L)}）` : ''}` : p.length ? '語' : '';
    const verse = has('na28') ? '本文の違いのある節' : '節';
    return `${scopeName || scopeText(q)}から、${word ? `${p.length ? p.join('、') + 'の' : ''}${word}を含む` : ''}${word && has('na28') ? '、' : ''}${verse}を探します。`;
  }
  /* 検索式（確認したい人だけが開く）。実際に照合している値をそのまま書く。開けば書き換えられる（#749） */
  function atomFormula(a) {
    if (a.f === 'lemma') return `lemma = "${a.v}"`;
    if (a.f === 'sense') return a.ids.length > 1 ? `sense IN (${a.ids.map((i) => a.strong + ':' + i).join(', ')})` : `sense = ${a.strong}:${a.ids[0]}`;
    if (a.f === 'role') return `role = ${a.v}`;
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
  const FIELD_WORDS = ['lemma', 'sense', ...FORM_KEYS, 'role', 'domain', 'verse'];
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
      if (!s) fail(e ? `${strong}（${e.lemma}）の語義は ${(e.senses || []).map((x) => `${x.id}：${x.label}`).join('、') || 'ありません'} です。` : `${strong} の語義の割り当てがありません。`, t);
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
      const hit = entries.filter((e) => nfc(e.lemma) === l);
      const keep = prev && nfc(prev.lemma) === l ? prev.strong : '';
      return { f: 'lemma', v: l, strong: keep || (hit.length === 1 ? hit[0].strong : '') };
    };
    const atom = () => {
      const t = take('word', '条件がありません。lemma = "λόγος" や case = dative のように書きます。');
      const f = t.v.toLowerCase();
      if (!FIELD_WORDS.includes(f)) fail(`「${t.v}」という条件はありません。使えるのは ${FIELD_WORDS.join('、')} です。`, t);
      if (++atoms > MAX_ATOMS) fail(`条件が多すぎます（${MAX_ATOMS}個まで）。`, t);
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
        const v = value('意味領域（domain）');
        if (like) take('*', 'domain LIKE は、025* のように番号の後ろに * を付けます。');
        const d = domains && domains.domains && domains.domains[v.v];
        if (!d) fail(`意味領域の番号「${v.v}」はありません。チップの「意味領域」の一覧から選ぶと、番号が式に入ります。`, v);
        const top = domains.domains[v.v.slice(0, 3)];
        const label = like && v.v.length === 3 ? `${d[1]}（全体）` : v.v.length > 3 && top ? `${top[1]} › ${d[1]}` : d[1];
        return Object.assign({ f: 'dom', code: v.v, label }, like ? { all: true } : {});
      }
      take('=', `${t.v} の後は = を書きます。`);
      if (f === 'sense') { const s = senseItem(); return { f: 'sense', strong: s.strong, ids: [s.id], label: s.label }; }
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
    const no = impossible(normalize(expr));
    if (no) fail(no, { start: 0, end: text.length });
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

  /* ───────── 履歴とピン留め（端末の中だけ。形の合わないものは読むときに捨てる） ───────── */
  const HIST_MAX = 20;
  const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
  function cleanQuery(x) {
    if (!x || typeof x !== 'object' || !x.on || !SCOPES.includes(x.scope)) return null;
    const q = { lemma: nfc(str(x.lemma, 60)), strong: str(x.strong, 12), sense: null, form: null, role: str(x.role, 4) || null, dom: null, on: {}, scope: x.scope };
    if (x.sense && Array.isArray(x.sense.ids)) q.sense = { strong: str(x.sense.strong, 12), ids: x.sense.ids.map((i) => str(i, 6)).filter(Boolean), label: str(x.sense.label, 200) };
    if (x.form && typeof x.form === 'object') { q.form = {}; for (const k of FORM_KEYS) if (str(x.form[k], 20)) q.form[k] = str(x.form[k], 20); }
    if (x.dom && str(x.dom.code, 12)) q.dom = { code: str(x.dom.code, 12), label: str(x.dom.label, 200) };
    if (q.dom && x.dom.all) q.dom.all = true;
    if (q.scope === 'author' && x.author && str(x.author.id, 24)) q.author = { id: str(x.author.id, 24), label: str(x.author.label, 60) };
    if (showOf(x) !== 'rows') q.show = x.show;
    for (const c of CONDS) q.on[c] = !!x.on[c] && hasValue(q, c);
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
    if (x.f === 'sense') { const ids = Array.isArray(x.ids) ? x.ids.map((i) => str(i, 6)).filter(Boolean) : []; return ids.length && str(x.strong, 12) ? { f: 'sense', strong: str(x.strong, 12), ids, label: str(x.label, 200) } : null; }
    if (x.f === 'dom') return str(x.code, 12) ? Object.assign({ f: 'dom', code: str(x.code, 12), label: str(x.label, 200) }, x.all ? { all: true } : {}) : null;
    const v = nfc(str(x.v, x.f === 'lemma' ? 60 : 20));
    if (!v) return null;
    return x.f === 'lemma' ? { f: 'lemma', v, strong: str(x.strong, 12) } : { f: x.f, v };
  }
  /* 同じ探し方か（使っている条件・範囲・並べ方だけで比べる） */
  const keyOf = (q0) => { const q = q0.expr ? withExpr(q0, q0.expr) : q0; return JSON.stringify([q.expr ? exprFormula(q.expr) : activeConds(q).map((c) => [c, c === 'word' ? q.lemma : c === 'sense' ? [q.sense.strong, q.sense.ids] : c === 'form' ? FORM_KEYS.map((k) => q.form[k] || '') : c === 'dom' ? q.dom.code + (q.dom.all ? '*' : '') : c === 'role' ? q.role : 1]), q.scope, q.scope === 'author' && q.author ? q.author.id : '', showOf(q)]); };
  function cleanList(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const q = x && cleanQuery(x.q);
      if (q && !out.some((y) => keyOf(y.q) === keyOf(q))) out.push({ id: str(x.id, 24) || String(out.length), q, at: Number(x.at) || 0, pin: !!x.pin, name: str(x.name, 60), ...(x.pin && Number.isFinite(x.ord) ? { ord: x.ord } : {}) });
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

  const api = { CONDS, SCOPES, FORM_KEYS, COND_LABEL, SCOPE_LABEL, SHOWS, SHOW_LABEL, showOf, needsPlace, scopeText, setScope, setWord, dist, blank, sentence, pins, setPin, movePin, prepare, vidOf, authorOf, scopeTest, usable, hasValue, activeConds, toggle, run, ladder, fromToken, fromWord, condText, summary, formula, FIELD_NAME, toExpr, withExpr, flatAtoms, normalize, atomsOf, nodeAt, editExpr, atomText, exprFormula, parse, suggest, cleanQuery, cleanList, keyOf, remember, clone };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LookupCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
