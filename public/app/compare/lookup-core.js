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
 *   }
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
  const activeConds = (q) => CONDS.filter((c) => q.on[c] && hasValue(q, c));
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

  /* ───────── 実行 ─────────
     戻り値：{ verses: [{ book, ch, v, at, n, hits: [{ i, cand }] }], tokens, cands }。使えない・条件なしは null
     countOnly のときは verses を作らず { count, tokens, cands } だけを返す */
  function run(ix, q, o, { countOnly = false } = {}) {
    if (!usable(ix, q, o).ok) return null;
    const inScope = scopeTest(ix, q.scope, o, q.author);
    if (!inScope) return null;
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
    for (const c of LADDER) {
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
  /* 探し方の要約（一覧の名前・記録の出典）。L＝{ pos, morph, role } の日本語の表 */
  const summary = (q, L) => activeConds(q).map((c) => condText(q, c, L)).concat(scopeText(q)).join('／');
  /* 探し方の日本語の文（#742）。scopeName＝画面で使う範囲の名前。条件は全部「1つの語」にかかる（本文の違いだけは節にかかる） */
  function sentence(q, L, scopeName) {
    const act = activeConds(q);
    if (!act.length) return '';
    const has = (c) => act.includes(c);
    const p = [];
    if (has('form')) p.push(`形が「${condText(q, 'form', L)}」`);
    if (has('role')) p.push(`役割が「${L.role[q.role] || q.role}」`);
    if (has('dom')) p.push(`意味領域が「${q.dom.label}」`);
    const word = has('word') ? `「${q.lemma}」${has('sense') ? `（${condText(q, 'sense', L)}）` : ''}` : p.length ? '語' : '';
    const verse = has('na28') ? '本文の違いのある節' : '節';
    return `${scopeName || scopeText(q)}から、${word ? `${p.length ? p.join('、') + 'の' : ''}${word}を含む` : ''}${word && has('na28') ? '、' : ''}${verse}を探します。`;
  }
  /* 検索式（確認したい人だけが開く）。実際に照合している値をそのまま書く */
  function formula(ix, q, o) {
    const p = [];
    for (const c of activeConds(q)) {
      if (c === 'word') p.push(`lemma = "${q.lemma}"`);
      else if (c === 'sense') p.push(q.sense.ids.length > 1 ? `sense IN (${q.sense.ids.map((i) => q.sense.strong + ':' + i).join(', ')})` : `sense = ${q.sense.strong}:${q.sense.ids[0]}`);
      else if (c === 'form') for (const k of FORM_KEYS) { if (q.form[k]) p.push(`${k} = ${q.form[k]}`); }
      else if (c === 'role') p.push(`role = ${q.role}`);
      else if (c === 'dom') p.push(q.dom.all ? `domain LIKE ${q.dom.code}*` : `domain = ${q.dom.code}`);
      else p.push('verse IN na28-differences');
    }
    let s = 'NT';
    if (q.scope === 'book' && o) s = o.book;
    else if (q.scope === 'author' && q.author) { const a = ix && ix.data.meta.authors.find((x) => x.id === q.author.id); s = a ? a.books.join(', ') : `author(${q.author.id})`; }
    else if (q.scope === 'author' && o) { const a = ix && authorOf(ix, o.book); s = a ? a.books.join(', ') : `author-of(${o.book})`; }
    else if (q.scope === 'here' && o) s = `${o.book} ${o.ch}:${o.from}` + (o.ch2 != null ? `-${o.ch2}:${o.to2}` : o.to == null || o.to === Infinity ? '-' : o.to !== o.from ? `-${o.to}` : '');
    return `${p.join(' AND ')}\nIN ${s}`;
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
    return activeConds(q).length ? q : null;
  }
  /* 同じ探し方か（使っている条件・範囲・並べ方だけで比べる） */
  const keyOf = (q) => JSON.stringify([activeConds(q).map((c) => [c, c === 'word' ? q.lemma : c === 'sense' ? [q.sense.strong, q.sense.ids] : c === 'form' ? FORM_KEYS.map((k) => q.form[k] || '') : c === 'dom' ? q.dom.code + (q.dom.all ? '*' : '') : c === 'role' ? q.role : 1]), q.scope, q.scope === 'author' && q.author ? q.author.id : '', showOf(q)]);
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

  const api = { CONDS, SCOPES, FORM_KEYS, COND_LABEL, SCOPE_LABEL, SHOWS, SHOW_LABEL, showOf, needsPlace, scopeText, setScope, setWord, dist, blank, sentence, pins, setPin, movePin, prepare, vidOf, authorOf, scopeTest, usable, hasValue, activeConds, toggle, run, ladder, fromToken, fromWord, condText, summary, formula, suggest, cleanQuery, cleanList, keyOf, remember, clone };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LookupCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
