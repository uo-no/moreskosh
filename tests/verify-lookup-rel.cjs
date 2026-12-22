#!/usr/bin/env node
/* verify-lookup-rel.cjs — FishGate の関係の条件（#750）。件数を、索引を通さずに本文データと構造（SR）から数え直した値と比べる。式との往復・主語の出所・候補も見る */
'use strict';
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const S = require('../scripts/lib/sr-relations.cjs');
const P = path.join(__dirname, '..', 'public');
const load = (f) => { const m = { exports: {} }; new Function('module', 'exports', 'require', fs.readFileSync(path.join(P, f), 'utf8'))(m, m.exports, createRequire(__filename)); return m.exports; };
const LC = load('app/compare/lookup-core.js'), CD = load('app/compare/compare-data.js');
const J = (f) => JSON.parse(fs.readFileSync(path.join(P, f), 'utf8'));
let fail = 0;
const check = (n, ok, d) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  — ' + d : ''}`); };

const senseMap = J('assets/data/igsd/sense-map.json'), domains = J('assets/data/igsd/sense-domains.json'), na28 = J('assets/data/na28-judgments.json'), entries = J('assets/data/igsd/index.json');
const mk = () => LC.prepare({ data: J('assets/data/lookup/nt.json'), senseMap, domains, na28, parseLoc: CD.parseNa28Loc });
const ix = mk(), raws = Object.fromEntries(ix.bookKeys.map((b) => [b, J(`assets/data/lookup/rel/${b}.json`)]));
const labels = { pos: CD.POS_JA, morph: CD.MORPH_JA, role: CD.SYN_ROLE_JA };
const N = (s) => s.normalize('NFC');
const PIS = N('πιστεύω'), EIS = N('εἰς'), TH = N('θεός'), LOG = N('λόγος'), IES = N('Ἰησοῦς'), AG = N('ἀγάπη'), LEG = N('λέγω');
const O = { book: 'JHN', ch: 3, from: 16, to: 16 };

const word = (l) => LC.setWord(LC.blank('nt'), { lemma: l, strong: '' });
const withRel = (l, r) => LC.setRel(l ? word(l) : LC.blank('nt'), r);
check('関係の索引が無いうちは、理由を出して使わない', !LC.usable(ix, withRel(PIS, { rel: 'obj', case: 'dative' }), O).ok && LC.run(ix, withRel(PIS, { rel: 'obj' }), O) === null && LC.usable(ix, word(PIS), O).ok);
check('1書でも欠けていれば索引を使わない', !LC.attachRel(ix, { ...raws, REV: null }) && !ix.hasRel);
check('索引を足せる', LC.attachRel(ix, raws) && ix.hasRel && ix.books.every((b) => b.rel.size === b.l.length));

/* ───────── 数え直し（索引を通さない） ───────── */
const toks = [...S.tok.values()], T = (id) => S.tok.get(id) || {};
const L = (t) => N(String(t.lemma || ''));
const ids = (s) => String(s || '').split(/[;\s]+/).filter((x) => x && x !== S.ZERO && S.tok.has(x));
const clause = new Map();
const pc = (t) => { if (!clause.has(t)) { const n = S.tokenNode.get(t.verseId); clause.set(t, (n && S.predicateClause(n)) || null); } return clause.get(t); };
const args = (t, fns) => { const c = pc(t); return c ? c.clause.children.filter((x) => x !== c.self && fns.includes(S.fnOf(x))) : []; };
const headToks = (t, fns) => args(t, fns).flatMap(S.heads).filter((h) => h.type === 'token').map((h) => T(h.id));
const OBJ = ['OBJECT', 'INDIRECT_OBJECT', 'OBJECT2'];
const finite = (t) => S.verbForm(t) === '定形';
const hasSubj = (t) => args(t, ['SUBJECT']).length > 0;
const note = (t) => (t.class === 'verb' && finite(t) && pc(t) && !hasSubj(t) ? [...new Set([...ids(t.subjref), ...ids(S.frameArgs(t.frame).A0)])].filter((x) => T(x).book === t.book).map(T) : []);
/* εἰς の句。主要語に格が無い句（冠詞にだけ格がある・節）もあるので、格のある語のどれかが対格なら数える（εἰς は対格だけを支配する） */
const ppOf = (t, prep, cs) => { const c = pc(t); return !!c && c.clause.children.some((x) => x !== c.self && x.type === 'phrase.pp' && [x, ...x.children].some((y) => (y.children || []).some((k) => k.type === 'token' && T(k.id).class === 'prep' && L(T(k.id)) === prep)) && (S.heads(x).some((h) => T(h.id).case === cs) || x.tokenIds.some((id) => T(id).class === 'det' && T(id).case === cs))); };
const order = new Map(toks.map((t, i) => [t, i]));
const count = (fn) => { const h = toks.filter(fn); return { tokens: h.length, count: new Set(h.map((t) => t.verseId.slice(0, 9))).size }; };
const same = (name, q, fn) => { const r = LC.run(ix, q, O), n = count(fn); check(name, !!r && r.tokens === n.tokens && r.count === n.count, r ? `${r.count}節・${r.tokens}語（数え直し ${n.count}・${n.tokens}）` : LC.usable(ix, q, O).reason); return r; };

const at = (r, t) => { const v = r.verses.find((x) => x.book === t.book && x.ch === +t.chapter && x.v === +t.verse); return v && v.hits.find((h) => h.i === +t.verseId.slice(-3)); };

/* 代表例：補語の形違い・主語の指定・属格の修飾・否定 */
const isP = (t) => L(t) === PIS && t.class === 'verb', dat = (t) => headToks(t, OBJ).some((x) => x.case === 'dative');
same('πιστεύω＋相手の語が与格', withRel(PIS, { rel: 'obj', case: 'dative' }), (t) => isP(t) && dat(t));
same('πιστεύω＋相手の語が対格', withRel(PIS, { rel: 'obj', case: 'accusative' }), (t) => isP(t) && headToks(t, OBJ).some((x) => x.case === 'accusative'));
const pe = same('πιστεύω＋前置詞句 εἰς＋対格', withRel(PIS, { rel: 'pp', prep: EIS, case: 'accusative' }), (t) => isP(t) && ppOf(t, EIS, 'accusative'));
check('　格を問わなければ、格の決まらない εἰς ὅν（ヨハネ6:29）も入る', LC.run(ix, withRel(PIS, { rel: 'pp', prep: EIS }), O).tokens === pe.tokens + 1 && !!at(LC.run(ix, withRel(PIS, { rel: 'pp', prep: EIS }), O), S.tok.get('n43006029014')));
const tree = (q) => LC.withExpr(q, LC.toExpr(q), { keep: true });
const either = LC.parse(`lemma = "${PIS}" AND (object(case = dative) OR pp(prep = "${EIS}", case = accusative))\nIN NT`, { ix, entries, domains, origin: O, prev: LC.blank('nt'), labels });
same('πιστεύω＋（与格 または εἰς＋対格）', either.q, (t) => isP(t) && (dat(t) || ppOf(t, EIS, 'accusative')));
same('否定：πιστεύω で、与格の相手の語がない', withRel(PIS, { rel: 'obj', case: 'dative', not: true }), (t) => isP(t) && !!pc(t) && !dat(t));
same('λόγος に θεός の属格が付く', withRel(LOG, { rel: 'gen', lemma: TH }), (t) => L(t) === LOG && toks.slice(Math.max(0, order.get(t) - 40), order.get(t) + 41).some((g) => L(g) === TH && g.case === 'genitive' && (() => { const a = S.attachment(S.tokenNode.get(g.verseId)); return a.kind === 'genmod' && S.headChildren(a.at).flatMap(S.heads).some((h) => h.id === t.verseId); })()));
same('前置詞 ἐν が与格を支配する語：θεός', withRel(N('ἐν'), { rel: 'gov', case: 'dative', lemma: TH }), (t) => L(t) === N('ἐν') && t.class === 'prep' && (() => { const p = S.parent.get(S.tokenNode.get(t.verseId)); return S.canon(p) === 'PREP_PHRASE' && p.children.filter((c) => c.id !== t.verseId && !S.isLink(c)).flatMap(S.heads).some((h) => L(T(h.id)) === TH && T(h.id).case === 'dative'); })());
same('代名詞の指す語が Ἰησοῦς', withRel('', { rel: 'ref', lemma: IES }), (t) => t.class === 'pron' && ids(t.referent).some((x) => L(T(x)) === IES && T(x).book === t.book));

/* 主語の出所 */
const subj = (src, l, more) => withRel(more && more.word ? more.word : '', Object.assign({ rel: 'subj', src }, l ? { lemma: l } : {}, more && more.not ? { not: true } : {}));
const isV = (t) => t.class === 'verb', inText = (t, l) => headToks(t, ['SUBJECT']).some((x) => L(x) === l), inNote = (t, l) => note(t).some((x) => L(x) === l);
const rt = same('主語が神（本文）', subj('text', TH), (t) => isV(t) && inText(t, TH));
const rn = same('主語が神（注記のみ）', subj('note', TH), (t) => isV(t) && inNote(t, TH));
const rb = same('主語が神（両方）', subj('both', TH), (t) => isV(t) && (inText(t, TH) || inNote(t, TH)));
check('本文と注記のみは重ならず、合わせると両方になる', rt.tokens + rn.tokens === rb.tokens && rt.tokens > 0 && rn.tokens > 0, `${rt.tokens}＋${rn.tokens}＝${rb.tokens}`);
check('出所を書かない主語は「本文」', LC.cleanRel({ rel: 'subj' }).src === 'text');
same('否定：λέγω の主語が Ἰησοῦς でない（本文）＝主語の語がある用例の中だけ', subj('text', IES, { not: true, word: word(LEG).lemma }), (t) => L(t) === LEG && isV(t) && hasSubj(t) && !inText(t, IES));
same('否定：λέγω に主語の語がない（本文）', subj('text', '', { not: true, word: LEG }), (t) => L(t) === LEG && isV(t) && !!pc(t) && !hasSubj(t));
const nn = LC.run(ix, subj('note', ''), O);
check('分詞・不定詞は「注記のみ」に入らない', nn.verses.every((v) => v.hits.every((h) => { const bk = ix.books.find((b) => b.key === v.book); return !['participle', 'infinitive'].includes(ix.data.forms[bk.f[v.at + h.i - 1]][7]); })), `${nn.tokens}語`);

/* subjref と frame の A0 が違う */
const diff = toks.filter((t) => { if (t.class !== 'verb' || !finite(t) || !pc(t) || hasSubj(t)) return false; const a = ids(t.subjref).sort().join(), b = ids(S.frameArgs(t.frame).A0).sort().join(); return a && b && a !== b; });
const LS = (s) => ids(s).map((x) => L(T(x))).sort().join();
const diffWord = diff.filter((t) => LS(t.subjref) !== LS(S.frameArgs(t.frame).A0));
check('subjref と A0 の指す先が違う定形の動詞：47（うち見出し語まで違う 43）', diff.length === 47 && diffWord.length === 43, `${diff.length}・${diffWord.length}`);
const mt = toks.find((t) => t.verseId === 'n40013046007');   /* πέπρακεν：subjref＝ἄνθρωπος、A0＝ἔμπορος */
const [ra, re] = [N('ἄνθρωπος'), N('ἔμπορος')].map((l) => at(LC.run(ix, subj('note', l), O), mt));
check('どちらの語で引いても当たり、「注記が分かれる」印が付く', !!ra && ra.split && !!re && re.split, mt.ref);
const nb = at(LC.run(ix, subj('note', N('ἄνθρωπος'), { not: true }), O), mt);
check('「ない」でも、片方だけで決めずに印を付ける', !!nb && nb.split);
check('食い違いの無い当たりには印が付かない', LC.run(ix, subj('note', TH), O).verses.every((v) => v.hits.every((h) => !h.split || diff.some((t) => t.book === v.book && +t.chapter === v.ch && +t.verse === v.v))));

/* 距離・順序 */
const near = (t, n, dir) => headToks(t, OBJ).some((x) => x.case === 'dative' && Math.abs(order.get(x) - order.get(t)) <= n && (!dir || (dir === 'before' ? order.get(x) < order.get(t) : order.get(x) > order.get(t))));
same('距離：与格の相手が2語以内', withRel(LEG, { rel: 'obj', case: 'dative', dist: 2 }), (t) => L(t) === LEG && isV(t) && near(t, 2));
same('順序：与格の相手が前にある', withRel(LEG, { rel: 'obj', case: 'dative', order: 'before' }), (t) => L(t) === LEG && isV(t) && near(t, 1e9, 'before'));
same('距離と順序：3語以内で後', withRel(LEG, { rel: 'obj', case: 'dative', dist: 3, order: 'after' }), (t) => L(t) === LEG && isV(t) && near(t, 3, 'after'));
check('注記の主語には距離を付けられない（落とす）', !LC.cleanRel({ rel: 'subj', src: 'note', dist: 3 }).dist && LC.cleanRel({ rel: 'subj', src: 'text', dist: 3 }).dist === 3);

/* ───────── 式との往復 ───────── */
const env = (prev) => ({ ix, entries, domains, origin: O, prev, labels });
const RELS = [
  { rel: 'obj', case: 'dative' }, { rel: 'obj', case: 'clause' }, { rel: 'obj', case: 'dative', lemma: TH, dist: 3, order: 'after' }, { rel: 'pp', prep: EIS, case: 'accusative' }, { rel: 'pp', prep: EIS, case: 'accusative', lemma: IES },
  { rel: 'subj', lemma: TH, src: 'text' }, { rel: 'subj', lemma: TH, src: 'note' }, { rel: 'subj', lemma: TH, src: 'both' }, { rel: 'subj', src: 'text', dist: 2 }, { rel: 'comp', lemma: TH },
  { rel: 'asSubj' }, { rel: 'asObj', lemma: N('ἀγαπάω') }, { rel: 'asComp' }, { rel: 'gen', lemma: TH }, { rel: 'genOf', lemma: LOG }, { rel: 'govBy', lemma: EIS }, { rel: 'gov', case: 'accusative' }, { rel: 'mod', lemma: LOG }, { rel: 'ref', lemma: IES }, { rel: 'sub' }, { rel: 'join' },
];
check('関係の種類は、すべて往復の例に入っている', Object.keys(LC.REL).every((k) => RELS.some((r) => r.rel === k)));
for (const r of RELS) for (const not of [false, true]) {
  const q = withRel('', Object.assign({}, r, not ? { not } : {})), s = LC.formula(ix, q, O), p = LC.parse(s, env(q));
  const back = p.ok && LC.cleanQuery(JSON.parse(JSON.stringify(p.q)));
  const t = tree(q), pt = LC.parse(LC.formula(ix, t, O), env(LC.blank('nt')));
  check(`往復：${LC.relChip(q.rel)}`, p.ok && !p.q.expr && LC.keyOf(p.q) === LC.keyOf(q) && LC.formula(ix, p.q, O) === s && !!back && LC.keyOf(back) === LC.keyOf(q) && pt.ok && LC.keyOf(pt.q) === LC.keyOf(q) && !!LC.sentence(q, labels), s.replace('\n', ' ') + (p.ok ? '' : ' ← ' + p.message));
}
const two = LC.parse(`lemma = "${PIS}" AND object(case = dative) AND NOT subject(lemma = "${IES}", source = both)\nIN NT`, env(LC.blank('nt')));
check('主語と相手の2つの式は、ふつうのチップ2つになって崩れない（#751 で入れ子から変更）', two.ok && !two.q.expr && two.q.on.rel && two.q.on.rel2 && LC.keyOf(LC.parse(LC.formula(ix, two.q, O), env(two.q)).q) === LC.keyOf(two.q), LC.sentence(two.q, labels));
const two2 = LC.parse(`lemma = "${PIS}" AND object(case = dative) AND pp(prep = "${EIS}")\nIN NT`, env(LC.blank('nt')));
check('主語を含まない2つの関係は、入れ子のチップになって崩れない', two2.ok && !!two2.q.expr && LC.keyOf(LC.parse(LC.formula(ix, two2.q, O), env(two2.q)).q) === LC.keyOf(two2.q));
same('　件数', two.q, (t) => isP(t) && dat(t) && (hasSubj(t) || note(t).length > 0) && !inText(t, IES) && !inNote(t, IES));
check('source を省くと「本文」になり、式に現れる', /subject\(lemma = "θεός", source = text\)/.test(N(LC.formula(ix, LC.parse(`subject(lemma = "${TH}")`, env(LC.blank('nt'))).q, O))));
const says = ['text', 'note', 'both'].map((s) => { const q = subj(s, TH); return [LC.condText(q, 'rel', labels), LC.sentence(q, labels), LC.formula(ix, q, O)]; });
check('出所はチップ・文・式のどれでも区別できる', [0, 1, 2].every((k) => new Set(says.map((x) => x[k])).size === 3) && says.map((x) => x[0]).join() === [`主語（本文）：${TH}`, `主語（注記のみ）：${TH}`, `主語（注記含む）：${TH}`].join(), says[1][1]);
check('文：形・関係・語', LC.sentence(LC.toggle({ ...withRel(PIS, { rel: 'obj', case: 'dative', not: true }), form: { class: 'verb' } }, 'form', true), labels) === `新約全体から、形が「動詞」の、「相手の語：与格」の関係がない「${PIS}」を含む節を探します。`);

const bad = (text, piece, msg) => { const r = LC.parse(text, env(word(PIS))); check(`読めない式：${text}`, !r.ok && msg.test(r.message) && (piece == null || text.slice(r.start, r.end) === piece), r.ok ? '読めてしまった' : `「${text.slice(r.start, r.end)}」${r.message}`); };
bad('object(kase = dative)', 'kase', /「kase」は指定できません。使えるのは case、lemma、within、order/);
bad('object(case = dativ)', 'dativ', /書けるのは .*dative（与格）/);
bad('object(case = dative', '', /\) がありません/);
bad('object = dative', '=', /\( \) の中に書きます/);
bad('object(case = dative, case = genitive)', 'case', /2つあります/);
bad('subject(source = notes)', 'notes', /text（本文）、note（注記のみ）、both（両方）/);
bad('subject(source = note, within = 3)', 'within', /source = text のときだけ/);
bad('object(within = 0)', '0', /1〜50/);
bad(`pp(prep = "${LOG}")`, `"${LOG}"`, /前置詞ではありません/);
bad('joins(case = dative)', 'case', /指定がありません/);
bad(`lemma = "${LOG}" AND object(case = dative)`, null, /「相手の語」は動詞の条件なので、見出し語「λόγος」とは一緒に使えません/);
bad('class = noun AND NOT object', null, /品詞「名詞」/);
bad('object AND governs', null, /関係「支配する語」/);
check('チップで合わない語にしたときも、0件でなく理由を出す', /動詞の条件/.test(LC.usable(ix, withRel(LOG, { rel: 'obj' }), O).reason));
check('保存の読み戻し：読めない関係を使っている探し方は丸ごと捨てる', LC.cleanQuery({ ...withRel(PIS, { rel: 'obj' }), rel: { rel: 'zzz' } }) === null && !!LC.cleanQuery({ ...word(PIS), rel: { rel: 'zzz' } }));
const old = JSON.parse(JSON.stringify(word(PIS))); delete old.rel; delete old.on.rel;
check('#749 までに保存した探し方もそのまま読める', LC.keyOf(LC.cleanQuery(old)) === LC.keyOf(word(PIS)));

/* 緩め方 */
const lq = LC.setScope(withRel(PIS, { rel: 'obj', case: 'dative' }), 'book'), st = LC.ladder(ix, lq, O), seq = [LC.run(ix, lq, O).count, ...st.map((x) => x.count)];
check('緩め方：関係を外す段が最初に入り、件数は減らない', st[0].key === 'rel' && seq.every((n, i) => !i || n >= seq[i - 1]), st.map((x) => x.key + x.count).join(' '));

/* ───────── 候補 ───────── */
const mem = {}, relM = (b) => mem[b] || (mem[b] = LC.relBook(raws[b]));
const candsOf = (t) => { const b = ix.books.find((x) => x.key === t.book), m = relM(t.book), first = toks.findIndex((x) => x.book === t.book); return LC.relCands(t, m, order.get(t) - first, (p) => ix.data.lemmas[b.l[p]]); };
const C = (vid) => candsOf(S.tok.get(vid)).map((c) => LC.relChip(c.rel) + (c.split ? '＊' : ''));
const show = (name, vid, want) => check(`候補：${name}`, C(vid).join(' / ') === want, C(vid).join(' / '));
show('ἠγάπησεν（ヨハネ3:16）', 'n43003016003', `相手の語：対格 / 主語（本文）：${TH} / 相手の語：節`);   /* ὥστε の節にも、データでは目的語の印がある */
show('εἰμί（ヨハネ1:1c ἦν）', 'n43001001015', `補語：${TH} / 主語（本文）：${LOG}`);
show('注記が分かれる動詞（マタイ13:46）は両方を出す', 'n40013046007', `相手の語：対格 / 主語（注記のみ）：${N('ἄνθρωπος')}＊ / 主語（注記のみ）：${N('ἔμπορος')}＊`);
const start = Date.now(), dist = {}, badOwn = [], badPart = [];
let n = 0;
for (const [b, c] of [['JHN', 3], ['MAT', 13], ['ROM', 8]]) for (const t of toks.filter((x) => x.book === b && +x.chapter === c)) {
  const cs = candsOf(t); dist[cs.length] = (dist[cs.length] || 0) + 1; n++;
  if (cs.some((x) => x.rel.rel === 'subj') && (t.mood === 'participle' || t.mood === 'infinitive')) badPart.push(t.ref);
  if (['ptcl', 'adv', 'det'].includes(t.class) && cs.length) badPart.push(t.ref);
  const o = { book: b, ch: c, from: +t.verse, to: +t.verse };
  for (const x of cs) { const r = LC.run(ix, LC.setScope(withRel(L(t), x.rel), 'here'), o); if (!r || !at(r, t)) badOwn.push(`${t.ref} ${LC.relChip(x.rel)}`); }
}
check('候補は3件まで', Object.keys(dist).every((k) => +k <= 3), JSON.stringify(dist));
check('どの候補で引いても、その節自身が結果に入る（主語の出所を含む）', !badOwn.length, `${n}語 ${badOwn.slice(0, 3).join()} ${Date.now() - start}ms`);
check('分詞・不定詞の主語、小辞・副詞・冠詞の候補は出さない', !badPart.length, badPart.slice(0, 3).join());
const fq = LC.fromToken(S.tok.get('n43003016003'), { rel: candsOf(S.tok.get('n43003016003'))[0].rel });
check('語のカードの始まり：候補の1件目が入る', fq.on.rel && fq.rel.case === 'accusative' && !fq.on.role);
check('相手の語の候補：人名も引ける', LC.suggestLemma(ix, entries, 'ιησους')[0].lemma === IES && LC.suggestLemma(ix, entries, '愛').some((x) => x.lemma === AG));

console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
