#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：固有名詞と民族名の「同定」の下書きを作る（キュー #981）
//
//   NODE_PATH=… node hebrew/tools/build-names.cjs <MACULA の lowfat> <STEPBible-Data>          # hebrew/names/ の identities.json・data/・stats.json を書く
//   …同じ引数… --check     # 書かずに、置いてあるファイルとの一致だけ確かめる
//   node hebrew/tools/build-names.cjs --lint      # 素材なし：全用例の欠け・重複、文面の検査（英字・記号・名の形が日本語訳の本文にあるか）
//
// 対象は、語義の割り当てで「対象外」にした固有名詞（形態コード Np）と民族名（Ng…）の全用例。語義とは別の層で、割り当て（assignments/）には触れない。
// 用例ごとに、決定（同定1つ）・候補（同定が複数）・未決定（理由の記号）のどれか1つだけを付ける。すべて下書き。
// 素材から使うもの：TAHOT の詳細番号と個体の印（どの用例がどの個体か）、TIPNR の事実の欄（lib-names.cjs の注を参照。説明文の欄は読まない）。
// 手で書いたもの：hebrew/names/source/ の identities-*.txt（同定の文）、rules.cjs（分け方と個々の決定）、forms.txt（日本語の名の形と、その根拠の節）。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'names'), SRC = path.join(OUT, 'source');
const TRANS = path.join(ROOT, '..', 'public', 'translations');
const BOOKS = [['GEN', '創世'], ['EXO', '出エジプト'], ['LEV', 'レビ'], ['NUM', '民数'], ['DEU', '申命'], ['JOS', 'ヨシュア'], ['JDG', '士師'], ['RUT', 'ルツ'], ['1SA', 'サムエル上'], ['2SA', 'サムエル下'],
  ['1KI', '列王上'], ['2KI', '列王下'], ['1CH', '歴代上'], ['2CH', '歴代下'], ['EZR', 'エズラ'], ['NEH', 'ネヘミヤ'], ['EST', 'エステル'], ['JOB', 'ヨブ'], ['PSA', '詩篇'], ['PRO', '箴言'],
  ['ECC', '伝道'], ['SNG', '雅歌'], ['ISA', 'イザヤ'], ['JER', 'エレミヤ'], ['LAM', '哀歌'], ['EZK', 'エゼキエル'], ['DAN', 'ダニエル'], ['HOS', 'ホセア'], ['JOL', 'ヨエル'], ['AMO', 'アモス'],
  ['OBA', 'オバデヤ'], ['JON', 'ヨナ'], ['MIC', 'ミカ'], ['NAH', 'ナホム'], ['HAB', 'ハバクク'], ['ZEP', 'ゼパニヤ'], ['HAG', 'ハガイ'], ['ZEC', 'ゼカリヤ'], ['MAL', 'マラキ']];
const ORDER = new Map(BOOKS.map(([b], i) => [b, i])), BOOK_JA = new Map(BOOKS);
const KINDS = ['人', '地', '民', '部族', '神', 'ほか'];
const REASON = { N: '名前ではなく、ふつうの語とも読まれる', S: '同じ名の人が多く、どの人か決められない', K: '同じ名の人がほかにもいて、この箇所がどの人かを決める手がかりが本文に無い', T: '本文の伝わり方に違いがあり、どちらの名か決められない' };
const N = (s) => s.normalize('NFC');   // 点の並び順の違いを吸収する（素材の見出し語は正準順とは限らない）
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const refJa = (r) => { const [b, cv] = r.split(' '); return `${BOOK_JA.get(b)}${cv.replace(/:0$/, 'の表題')}`; };

/* 固有名詞・民族名の全用例（本文の順） */
function loadTokens() {
  const all = [];
  for (const [b] of BOOKS) {
    const dir = path.join(ROOT, 'data', b);
    for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x)).sort((a, c) => parseInt(a, 10) - parseInt(c, 10))) for (const t of readJson(path.join(dir, f))) all.push(t);
  }
  return all.map((t) => ({ id: t.tokenId, wid: t.wordId, book: t.book, heb: `${t.chapter}:${t.verse}`, ref: `${t.book} ${+t.chapterJa}:${+t.verseJa}`, ch: +t.chapterJa, v: +t.verseJa,
    lemma: N(t.lemma), raw: t.lemma, strong: t.strong || '', text: t.text, morph: t.morph, state: t.state, lang: t.lang, k: t.morph === 'Np' ? 'Np' : t.morph.startsWith('Ng') ? 'Ng' : '' }));
}

function readTexts() {
  const m = new Map();
  for (const f of fs.readdirSync(SRC).filter((x) => /^identities-\d+\.txt$/.test(x)).sort()) for (const l of fs.readFileSync(path.join(SRC, f), 'utf8').split('\n')) {
    if (!l.trim() || l.startsWith('#')) continue;
    const c = N(l).split(' | ');
    if (c.length !== 3 || !KINDS.includes(c[1])) throw new Error(`${f} の行が読めない: ${l}`);
    if (m.has(c[0])) throw new Error(`${f} の鍵が重複: ${c[0]}`);
    m.set(c[0], { kind: c[1], text: c[2].trim(), used: false });
  }
  return m;
}
/* 日本語の名の形：鍵 | 見出し語 | 訳（口・文） | 形 | 根拠の節 */
function readForms() {
  const m = new Map(), f = path.join(SRC, 'forms.txt');
  if (!fs.existsSync(f)) return m;
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!l.trim() || l.startsWith('#')) continue;
    const [key, lemma, tr, form, ref] = N(l).split(' | '), k = `${key}\t${lemma}`;
    if (!ref) throw new Error('forms.txt の行が読めない: ' + l);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push({ tr, form, ref });
  }
  return m;
}

/* 規則の中の文字列をすべて正準順にそろえる */
const normal = (x) => (typeof x === 'string' ? N(x) : Array.isArray(x) ? x.map(normal) : x instanceof RegExp ? x : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [N(k), normal(v)])) : x);

function build(maculaDir, stepDir) {
  const R = normal(require('../names/source/rules.cjs'));
  const { loadTipnr, resolve } = require('./lib-names.cjs');
  const T = loadTipnr(stepDir), L = require('./lib-catalog.cjs')(maculaDir, stepDir);
  const all = loadTokens(), toks = all.filter((t) => t.k);
  const at = new Map(all.map((t, i) => [t.id, i]));
  const texts = readTexts(), forms = readForms();

  // ---- 1. 素材の印から個体へ ----
  for (const t of toks) {
    const tag = L.w2t.get(t.wid), full = tag ? tag.full : '';
    [t.key, t.how] = resolve(full, [`${t.book} ${t.heb}`, t.ref, t.ref.replace(/:0$/, ':1')], T);
    t.edom = /»Edom@/.test(full);
  }
  // 2語以上に分かれた名の、印の無い片方は、隣の片方と同じ個体にする
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.key || R.BY_LEMMA[t.lemma]) continue;
    for (const o of [toks[i - 1], toks[i + 1]]) {
      if (!o || !o.key || o.ref !== t.ref || Math.abs(+o.id.slice(9, 12) - +t.id.slice(9, 12)) > 1) continue;
      if (t.strong === '' || o.strong === '' || t.lemma === o.lemma) { t.key = o.key; t.how = 'neighbor'; break; }
    }
  }
  // ---- 2. 手で決めた規則 ----
  const nth = new Map(), hits = new Set();
  const rule = (list, f) => { const m = new Map(); for (const r of list) { const k = `${r[0]}\t${r[1]}`; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const TOK = rule(R.TOKENS), NOT = rule(R.NOT_NAME), CND = rule(R.CANDIDATES);
  const split = new Map();
  for (const [k, list] of Object.entries(R.SPLIT)) for (const [name, ...lem] of list) for (const l of lem.length ? lem : [name]) split.set(`${k}\t${l}`, `${k}#a:${name}`);
  const move = new Map(R.MOVE.map(([k, l, to]) => [`${k}\t${l}`, to]));
  const inVerse = new Map();
  for (const t of toks) { if (!inVerse.has(t.ref)) inVerse.set(t.ref, new Set()); inVerse.get(t.ref).add(t.lemma); }
  /* 前にある連語の見出し語（冠詞は飛ばす。前置詞・接続詞なら無し） */
  const before = (t) => {
    for (let j = at.get(t.id) - 1; j >= 0; j--) {
      const p = all[j];
      if (p.ref !== t.ref || p.morph[0] === 'R' || p.morph[0] === 'C') return '';
      if (p.morph[0] === 'T') continue;
      return p.state === 'construct' ? p.lemma : '';
    }
    return '';
  };
  for (const t of toks) {
    const k = `${t.ref}\t${t.lemma}`;
    nth.set(k, (nth.get(k) || 0) + 1);
    const own = (TOK.get(k) || []).find((r) => r[2] === 0 || r[2] === nth.get(k));
    if (own) { t.key = own[3]; t.how = 'hand'; hits.add(own); continue; }
    if (NOT.has(k)) { t.key = null; t.why = 'N'; t.how = 'hand'; hits.add(NOT.get(k)[0]); continue; }
    if (CND.has(k)) { const r = CND.get(k)[0]; t.key = null; t.cand = r.slice(3); t.why = r[2]; t.how = 'hand'; hits.add(r); continue; }
    if (!t.key && R.BY_LEMMA[t.lemma]) { t.key = R.BY_LEMMA[t.lemma]; t.how = 'lemma'; }
    if (!t.key) continue;
    if (move.has(`${t.key}\t${t.lemma}`)) { t.key = move.get(`${t.key}\t${t.lemma}`); t.how = 'hand'; }
    const s = split.get(`${t.key}\t${t.lemma}`);
    if (s) { t.key = s; continue; }
    if (t.key.includes('#') || t.key[0] === '+') continue;
    const rec = T.recs.get(t.key);
    if (t.k === 'Ng') { if (rec.type !== 'Group') t.key += '#g'; continue; }
    if (t.key === 'Dan@Gen.14.14') { if (R.DAN_CITY.includes(t.ref) || t.lemma !== 'דָּן') continue; t.key = 'Dan@Gen.30.6'; }
    if (t.key === 'Israel@Gen.25.26') {
      const gen = t.book === 'GEN';
      if (t.lemma === 'יַעֲקֹב') {
        const v = inVerse.get(t.ref);
        if (!(gen ? !R.JACOB_PEOPLE_IN_GEN.includes(t.ref) : R.JACOB_PERSON.includes(t.ref) || v.has('אַבְרָהָם') || v.has('יִצְחָק') || v.has('יִשְׂחָק') || R.JACOB_GENITIVE.includes(before(t)))) t.key += '#j';
      } else if (!(gen ? !R.ISRAEL_PEOPLE_IN_GEN.includes(t.ref) : R.ISRAEL_PERSON.includes(t.ref))) t.key += '#t';
    } else if (t.key === 'Esau@Gen.25.25') { if (t.edom) t.key += '#t'; }
    else if (R.TRIBES.includes(t.key) && !R.PERSON.test(t.ref) && !R.HOUSE.includes(before(t))) t.key += '#t';
  }
  const miss = [...R.TOKENS, ...R.NOT_NAME, ...R.CANDIDATES].filter((r) => !hits.has(r));
  if (miss.length) throw new Error('rules.cjs に、当てはまる用例の無い決定がある: ' + miss.map((r) => r.slice(0, 2).join(' ')).join('、'));
  const none = toks.filter((t) => !t.key && !t.why);
  if (none.length) throw new Error(`個体の決まらない用例が ${none.length}: ` + none.slice(0, 30).map((t) => `${t.ref} ${t.lemma}`).join('、'));

  // ---- 3. 同名の別人：裏付けの無い用例は候補にする ----
  const base = (k) => k.split('#')[0], isPerson = (k) => k && !k.includes('#g') && k[0] !== '+' && T.recs.get(base(k)).section === 'person';
  const byVerse = new Map();
  for (const t of toks) if (t.key) { const k = `${t.book} ${t.ch}`; if (!byVerse.has(k)) byVerse.set(k, []); byVerse.get(k).push(t); }
  const near = (t, want, d) => (byVerse.get(`${t.book} ${t.ch}`) || []).find((o) => o.key && Math.abs(o.v - t.v) <= d && base(o.key) === want);
  const sharing = new Map();
  for (const t of toks) if (isPerson(t.key)) { if (!sharing.has(t.lemma)) sharing.set(t.lemma, new Map()); const m = sharing.get(t.lemma); if (!m.has(t.key)) m.set(t.key, []); m.get(t.key).push(t); }
  const CLUSTER = { '1CH': 'CH', '2CH': 'CH', EZR: 'EN', NEH: 'EN', '1SA': 'SA', '2SA': 'SA', '1KI': 'KI', '2KI': 'KI' }, cl = (b) => CLUSTER[b] || b;
  const PAR = [['EZR', 2, 2, 'NEH', 7, 7], ['2KI', 18, 20, 'ISA', 36, 39], ['1CH', 9, 9, 'NEH', 11, 11], ['2KI', 24, 25, 'JER', 37, 52], ['NEH', 12, 12, 'EZR', 2, 2], ['EZR', 2, 2, 'NEH', 12, 12]];
  const tallyWeak = { checked: 0, relative: 0, defined: 0, chained: 0, hand: 0, alone: 0 };
  for (const [, ids] of sharing) {
    if (ids.size < 2) continue;
    for (const [key, list] of ids) {
      const rec = T.recs.get(base(key)), rel = [...rec.parents, ...rec.spouses, ...rec.children];
      const own = /@([1-3A-Za-z]{3})\.(\d+)/.exec(key), home = `${own[1].toUpperCase().replace('NAM', 'NAH')} ${own[2]}`;
      const groups = new Map();
      for (const t of list) { const g = `${t.book} ${t.ch}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
      const inBook = (b) => list.filter((t) => t.book === b).length;
      const ok = new Map();
      for (const [g, ts] of groups) {
        const [b] = g.split(' ');
        if (texts.has(key)) ok.set(g, 'hand');
        else if (g === home || groups.size === 1) ok.set(g, 'defined');
        else if (ts.some((t) => rel.some((r) => near(t, r, 2)))) ok.set(g, 'relative');
        else if (inBook(b) >= 5) ok.set(g, 'chained');
      }
      for (const [g, ts] of groups) {
        tallyWeak.checked += ts.length;
        if (!ok.has(g)) {
          const [b, c] = [ts[0].book, ts[0].ch];
          const linked = [...ok].some(([h]) => { const [hb, hc] = h.split(' '); return (hb === b && Math.abs(hc - c) <= 1) || PAR.some(([p, f, to, q, x, y]) => (p === b && c >= f && c <= to && q === hb && hc >= x && hc <= y) || (q === b && c >= x && c <= y && p === hb && hc >= f && hc <= to)); });
          if (linked) { tallyWeak.chained += ts.length; continue; }
          const others = [...ids].filter(([k, o]) => k !== key && base(k) !== base(key) && o.some((t) => cl(t.book) === cl(b))).map(([k]) => k);
          if (!others.length) { tallyWeak.alone += ts.length; continue; }
          for (const t of ts) { t.weak = [key, ...others]; }
        } else tallyWeak[ok.get(g)] += ts.length;
      }
    }
  }
  for (const t of toks) if (t.weak) {
    t.key = null;
    if (t.weak.length > 6) t.why = 'S'; else { t.cand = t.weak; t.why = 'K'; }
  }

  // ---- 4. 同定の目録（番号は本文に出る順）----
  const ids = new Map(), raw = new Map();
  const use = (key, t, how) => { let e = ids.get(key); if (!e) ids.set(key, e = { no: ids.size + 1, key, tokens: [], cand: 0, lemmas: new Map() }); if (how) { e.tokens.push(t); } else e.cand++; e.lemmas.set(t.lemma, (e.lemmas.get(t.lemma) || 0) + 1); raw.set(t.lemma, t.raw); };
  for (const t of toks) { if (t.cand) for (const k of t.cand) use(k, t, false); else if (t.key) use(t.key, t, true); }
  const formOf = (key, lemma) => forms.get(`${key}\t${lemma}`) || [];
  const mainForm = (key) => {   // 文の中で使う名：口語訳の形のうち、いちばん用例の多い見出し語のもの
    const e = ids.get(key); if (!e) return '';
    for (const tr of ['口', '文']) for (const [l] of [...e.lemmas].sort((a, b) => b[1] - a[1])) { const f = formOf(key, l).find((x) => x.tr === tr); if (f) return f.form; }
    return '';
  };
  const nameOf = (key) => mainForm(key) || mainForm(key + '#t');
  const entries = [];
  for (const e of ids.values()) entries.push(describe(e, { T, texts, ids, nameOf, mainForm, base, byVerse, near }));
  const byNo = new Map(entries.map((e) => [e.key, e.no]));
  for (const e of entries) {
    const src = ids.get(e.key);
    e.names = [...src.lemmas].map(([l, n]) => { const f = formOf(e.key, l); return [raw.get(l), n, f.filter((x) => x.tr === '口').map((x) => x.form), f.filter((x) => x.tr === '文').map((x) => x.form)]; });
  }
  const unused = [...texts].filter(([k]) => !ids.has(k)).map(([k]) => k);
  const unusedForms = [...forms.keys()].filter((k) => { const [key, l] = k.split('\t'); return !ids.has(key) || !ids.get(key).lemmas.has(l); });
  const data = new Map();
  for (const t of toks) {
    if (!data.has(t.book)) data.set(t.book, {});
    const o = data.get(t.book); (o[t.heb] = o[t.heb] || []).push(t.cand ? [t.id, 'c', t.cand.map((k) => byNo.get(k)), t.why] : t.key ? [t.id, 'd', byNo.get(t.key)] : [t.id, 'u', t.why]);
  }
  return { toks, entries, data, unused, unusedForms, tallyWeak, tipnr: T };
}

/* 同定1つの、種類と文。手書きがあればそれ。無ければ事実（関係・参照箇所）から決まった文型で作る */
const { GROUP_FIX } = require('../names/source/rules.cjs');
function describe(e, { T, texts, ids, nameOf, mainForm, base, near }) {
  const { key } = e, b = base(key), rec = T.recs.get(b), facet = key.includes('#') ? key.slice(key.indexOf('#') + 1) : '';
  const out = { no: e.no, key, kind: '', text: '', by: '', count: e.tokens.length, candidate: e.cand, basis: { tipnr: key[0] === '+' ? null : b } };
  const hand = texts.get(key);
  const refs = [...new Set(e.tokens.map((t) => t.ref))];
  out.basis.refs = refs.slice(0, 5);
  if (hand) { out.kind = hand.kind; out.text = hand.text; out.by = 'hand'; return out; }
  if (!rec) throw new Error('文も素材の見出しも無い鍵: ' + key);
  out.by = 'facts';
  out.kind = facet === 'g' ? '民' : rec.type === 'Group' ? '民' : rec.section === 'person' ? '人' : rec.section === 'place' ? '地' : /Supernatural/.test(rec.type) ? '神' : 'ほか';
  const where = refs.length === 1 && !e.cand ? `${refJa(refs[0])}にだけ出る` : '';
  const books = [...new Set(e.tokens.map((t) => t.book))].map((x) => BOOK_JA.get(x));
  const spot = where || (refs.length ? `${books.slice(0, 3).join('・')}${books.length > 3 ? 'など' : ''}に出る` : '');
  if (facet === 'g') {
    const n = nameOf(b);
    out.text = rec.section === 'person' ? (n ? `${n}の子孫、またはその氏族の人をいう語` : `氏族の人をいう語。${spot}`) : (n ? `${n}の人をいう語` : `出身の地または民で人をいう語。${spot}`);
    return out;
  }
  if (facet.startsWith('a:')) {
    const n = nameOf(b), w = out.kind === '人' ? '人' : '所';
    out.text = `${spot}${out.kind === '人' ? '人' : out.kind === '民' ? '民' : '地名'}${n ? `。${n}と同じ${w}とみる見方がある` : ''}`;
    return out;
  }
  if (out.kind === '人') {
    const rel = (list) => { const o = []; for (const k of list) { const n = nameOf(k); if (!n) continue; for (const t of e.tokens) { const x = near(t, k, 2); if (x) { o.push({ k, n, ref: x.ref }); break; } } } return o; };
    const pa = rel(rec.parents), sp = rel(rec.spouses), ch = rel(rec.children);
    const fem = rec.type === 'Female', parts = [];
    if (pa.length) parts.push(`${pa.map((x) => x.n).join('と')}の${fem ? '娘' : '子'}`);
    if (sp.length) parts.push(`${sp[0].n}の${fem ? '妻' : '夫'}`);
    if (ch.length) parts.push(`${ch.slice(0, 2).map((x) => x.n).join('と')}の${fem ? '母' : '父'}`);
    const group = e.key in GROUP_FIX ? GROUP_FIX[e.key] : rec.group;
    const tribe = /^Tribe of (\w+)/.exec(group), tk = tribe && [...ids.keys()].find((k) => k.startsWith(tribe[1] + '@') && /#t$/.test(k));
    const TR = { Judah: 'ユダ', Levi: 'レビ', Reuben: 'ルベン', Simeon: 'シメオン', Dan: 'ダン', Naphtali: 'ナフタリ', Gad: 'ガド', Asher: 'アセル', Issachar: 'イッサカル', Zebulun: 'ゼブルン', Benjamin: 'ベニヤミン', Ephraim: 'エフライム', Manasseh: 'マナセ' };
    const tr = tk && TR[tribe[1]] ? `${TR[tribe[1]]}族の人` : '';
    if (parts.length) out.text = `${parts.join('、')}${tr ? `。${tr}` : ''}${where ? `（${where.replace('にだけ出る', '')}にだけ出る）` : ''}`;
    else out.text = `${tr ? `${tr}で、` : ''}${spot}${tr ? '' : '人'}`.replace(/で、(.*出る)$/, '。$1');
    out.basis.relations = [...pa.map((x) => ['親', x.k, x.ref]), ...sp.map((x) => ['配偶者', x.k, x.ref]), ...ch.slice(0, 2).map((x) => ['子', x.k, x.ref])];
    if (tr) out.basis.group = group;
    return out;
  }
  if (out.kind === '地') {
    const z = zone(e.tokens);
    out.text = z ? `${z[0]}${refs.length === 1 ? `（${refJa(refs[0])}）` : ''}` : `${spot}地名`;
    if (z) out.basis.zone = z[1];
    return out;
  }
  out.text = out.kind === '民' ? `出身または氏族で人をいう語。${spot}` : `${spot}${out.kind === '神' ? '神の名' : '名'}`;
  return out;
}
/* 地名の所在：領地・町の一覧の章と節だけを手がかりにする */
function zone(tokens) {
  const Z = [['JOS', 15, 1, 63, 'ユダ族の領地に挙げられる所'], ['JOS', 16, 1, 10, 'エフライム族の領地に挙げられる所'], ['JOS', 17, 1, 18, 'マナセ族の領地に挙げられる所'], ['JOS', 18, 11, 28, 'ベニヤミン族の領地に挙げられる所'],
    ['JOS', 19, 1, 9, 'シメオン族の領地に挙げられる所'], ['JOS', 19, 10, 16, 'ゼブルン族の領地に挙げられる所'], ['JOS', 19, 17, 23, 'イッサカル族の領地に挙げられる所'], ['JOS', 19, 24, 31, 'アセル族の領地に挙げられる所'],
    ['JOS', 19, 32, 39, 'ナフタリ族の領地に挙げられる所'], ['JOS', 19, 40, 48, 'ダン族の領地に挙げられる所'], ['JOS', 13, 15, 23, 'ルベン族の領地に挙げられる所'], ['JOS', 13, 24, 28, 'ガド族の領地に挙げられる所'],
    ['JOS', 21, 9, 42, 'レビびとに与えられた町'], ['1CH', 6, 54, 81, 'レビびとに与えられた町'], ['JOS', 12, 9, 24, 'ヨシュアが撃ったカナンの王の町'], ['NUM', 33, 5, 49, 'エジプトを出た民が荒野の旅で宿営した所'], ['NEH', 11, 25, 36, '捕囚から帰った民の住んだ町']];
  for (const [b, c, f, to, text] of Z) { const t = tokens.find((x) => x.book === b && x.ch === c && x.v >= f && x.v <= to); if (t) return [text, t.ref]; }
  return null;
}

/* 1件1行の JSON（差分を読めるようにする） */
const lines = (o) => '{\n' + Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${Array.isArray(v) && v.length > 8 || k === 'entries' ? '[\n' + v.map((x) => JSON.stringify(x)).join(',\n') + '\n]' : JSON.stringify(v)}`).join(',\n') + '\n}\n';
module.exports = { OUT, REASON, KINDS, BOOKS, loadTokens, readForms, refJa, build };
if (require.main !== module) return;

const args = process.argv.slice(2), dirs = args.filter((a) => !a.startsWith('--')), CHECK = args.includes('--check');
if (args.includes('--lint')) process.exit(require('./lint-names.cjs')({ OUT, REASON, KINDS, BOOKS: BOOKS.map(([b]) => b) }) ? 1 : 0);
if (dirs.length !== 2) { console.error('使い方: build-names.cjs <macula-hebrew/WLC/lowfat> <STEPBible-Data> [--check]｜--lint'); process.exit(2); }
const r = build(...dirs);
const count = (f) => r.toks.filter(f).length, tally = (f) => { const o = {}; for (const t of r.toks) { const k = f(t); if (k) o[k] = (o[k] || 0) + 1; } return o; };
const files = new Map();
files.set('identities.json', lines({ status: 'draft', queue: '#981', source: 'TIPNR・TAHOT（STEPBible.org、Tyndale House Cambridge、CC BY 4.0）の事実の欄', fields: 'names＝[見出し語, 用例数, 口語訳の形, 文語訳の形]', entries: r.entries }));
for (const [b, verses] of r.data) files.set(`data/${b}.json`, JSON.stringify({ book: b, status: 'draft', verses }).replace(/"(\d+:\d+)":/g, '\n"$1":') + '\n');
const ents = r.entries;
const freq = (k) => { const c = new Map(); for (const t of r.toks) if (t.k === k) c.set(t.lemma, (c.get(t.lemma) || 0) + 1); const B = [['100回以上', 100, 1e9], ['20〜99回', 20, 99], ['5〜19回', 5, 19], ['2〜4回', 2, 4], ['1回', 1, 1]]; return Object.fromEntries(B.map(([n, a, z]) => { const v = [...c.values()].filter((x) => x >= a && x <= z); return [n, [v.length, v.reduce((s, x) => s + x, 0)]]; })); };
const homo = new Map(); for (const t of r.toks) for (const k of t.cand || (t.key ? [t.key] : [])) { const b = k.split('#')[0]; if (!homo.has(t.lemma)) homo.set(t.lemma, new Map()); homo.get(t.lemma).set(b, 1); }
const multi = [...homo].filter(([l, m]) => m.size > 1 && l.replace(/[^א-ת]/g, '').length > 1), multiSet = new Set(multi.map(([l]) => l));
files.set('stats.json', JSON.stringify({
  tokens: r.toks.length, byMorph: { Np: count((t) => t.k === 'Np'), Ng: count((t) => t.k === 'Ng') },
  lemmas: { Np: new Set(r.toks.filter((t) => t.k === 'Np').map((t) => t.lemma)).size, Ng: new Set(r.toks.filter((t) => t.k === 'Ng').map((t) => t.lemma)).size },
  frequency: { Np: freq('Np'), Ng: freq('Ng') },
  sameName: { lemmas: multi.length, tokens: count((t) => multiSet.has(t.lemma)), max: multi.map(([l, m]) => [l, m.size]).sort((a, b) => b[1] - a[1]).slice(0, 10) },
  state: { decided: count((t) => t.key), candidates: count((t) => t.cand), undecided: count((t) => !t.key && !t.cand) },
  reasons: tally((t) => t.why || ''), how: tally((t) => t.how), sameNameEvidence: r.tallyWeak,
  identities: { total: ents.length, byKind: ents.reduce((o, e) => { o[e.kind] = (o[e.kind] || 0) + 1; return o; }, {}), hand: ents.filter((e) => e.by === 'hand').length, handTokens: ents.filter((e) => e.by === 'hand').reduce((s, e) => s + e.count, 0),
    withoutName: ents.filter((e) => !e.names.some((n) => n[2].length || n[3].length)).length },
}, null, 1) + '\n');
let diff = 0;
for (const [f, text] of files) { const p = path.join(OUT, f); if (CHECK) { if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text) { diff++; console.log('DIFF  names/' + f); } } else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); } }
if (r.unused.length) console.log('使われていない文: ' + r.unused.join('、'));
if (r.unusedForms.length) console.log('使われていない名の形: ' + r.unusedForms.length + ' ' + r.unusedForms.slice(0, 20).join('、'));
console.log(CHECK ? (diff ? `FAIL  ${diff} 件が再生成の結果と違う` : `PASS  ${files.size} ファイルが再生成の結果と一致`) : `書いた：hebrew/names/ に ${files.size} ファイル`);
if (!CHECK) console.log(files.get('stats.json').slice(0, 4000));
process.exit(diff ? 1 : 0);
