#!/usr/bin/env node
/* verify-lookup-clause.cjs — FishGate の節の条件（#751）：主語と、目的語・補語・前置詞句の同時指定、節の肯定・否定。件数は索引を通さず、本文データと構造（SR）から数え直して比べる */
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
const N = (s) => s.normalize('NFC');
const domains = J('assets/data/igsd/sense-domains.json'), entries = J('assets/data/igsd/index.json');
const ix = LC.prepare({ data: J('assets/data/lookup/nt.json'), senseMap: J('assets/data/igsd/sense-map.json'), domains, na28: J('assets/data/na28-judgments.json'), parseLoc: CD.parseNa28Loc });
const labels = { pos: CD.POS_JA, morph: CD.MORPH_JA, role: CD.SYN_ROLE_JA }, O = { book: 'JHN', ch: 3, from: 16, to: 16 };
const [TH, ANT, IES, AG, PIS, EIS, LOG, POI, LEG] = ['θεός', 'ἄνθρωπος', 'Ἰησοῦς', 'ἀγαπάω', 'πιστεύω', 'εἰς', 'λόγος', 'ποιέω', 'λέγω'].map(N);
const env = (prev) => ({ ix, entries, domains, origin: O, prev: prev || LC.blank('nt'), labels });
const read = (t, prev) => LC.parse(t + '\nIN NT', env(prev));
const word = (l) => (l ? LC.setWord(LC.blank('nt'), { lemma: l, strong: '' }) : LC.blank('nt'));
const pair = (l, a, b) => LC.addRel(LC.addRel(word(l), a), b);
const pol = (q, v) => LC.toggle({ ...q, pol: v }, 'pol', true);

const neg = J('assets/data/lookup/neg.json');
LC.attachRel(ix, Object.fromEntries(ix.bookKeys.map((b) => [b, J(`assets/data/lookup/rel/${b}.json`)])));
check('否定の索引が無いうちは、理由を出して使わない（関係の条件は使える）', !LC.usable(ix, pol(word(AG), 'neg'), O).ok && LC.usable(ix, pair(AG, { rel: 'subj', lemma: TH }, { rel: 'obj' }), O).ok);
check('1書でも欠けていれば否定の索引を使わない', !LC.attachNeg(ix, { ...neg, REV: null }) && !ix.hasNeg && LC.attachNeg(ix, neg) && ix.hasNeg);

/* ───────── 数え直し ───────── */
const toks = [...S.tok.values()], T = (id) => S.tok.get(id) || {}, L = (t) => N(String(t.lemma || ''));
const ids = (s) => String(s || '').split(/[;\s]+/).filter((x) => x && x !== S.ZERO && S.tok.has(x));
const memo = new Map(), pc = (t) => { if (!memo.has(t)) memo.set(t, S.predicateClause(S.tokenNode.get(t.verseId))); return memo.get(t); };
const args = (t, fns) => { const c = t.class === 'verb' && pc(t); return c ? c.clause.children.filter((x) => x !== c.self && fns.includes(S.fnOf(x))) : []; };
const heads = (t, fns) => args(t, fns).flatMap(S.heads).filter((h) => h.type === 'token').map((h) => T(h.id));
const OBJ = ['OBJECT', 'INDIRECT_OBJECT', 'OBJECT2'];
const subj = (t, l) => heads(t, ['SUBJECT']).some((x) => !l || L(x) === l), hasSubj = (t) => args(t, ['SUBJECT']).length > 0;
const note = (t, l) => t.class === 'verb' && S.verbForm(t) === '定形' && !!pc(t) && !hasSubj(t) && [...ids(t.subjref), ...ids(S.frameArgs(t.frame).A0)].some((x) => T(x).book === t.book && (!l || L(T(x)) === l));
const obj = (t, l) => heads(t, OBJ).some((x) => L(x) === l);
const count = (fn) => { const h = toks.filter(fn); return { tokens: h.length, count: new Set(h.map((t) => t.verseId.slice(0, 9))).size }; };
const same = (name, q, fn, some) => { const r = LC.run(ix, q, O), n = count(fn); check(name, !!r && r.tokens === n.tokens && r.count === n.count && (!some || r.tokens > 0), r ? `${r.count}節・${r.tokens}語（数え直し ${n.count}・${n.tokens}）` : LC.usable(ix, q, O).reason); return r || { tokens: -1, verses: [] }; };
const at = (r, t) => { const v = r.verses.find((x) => x.book === t.book && x.ch === +t.chapter && x.v === +t.verse); return v && v.hits.find((h) => h.i === +t.verseId.slice(-3)); };

/* ───────── 主語と相手の同時指定 ───────── */
const gm = {};
for (const src of ['text', 'note', 'both']) {
  const inS = (t) => (src !== 'note' && subj(t, TH)) || (src !== 'text' && note(t, TH));
  gm[src] = same(`主語が神（${LC.SRC_LABEL[src]}）で、相手の語が人（どの動詞でも）`, pair('', { rel: 'subj', lemma: TH, src }, { rel: 'obj', lemma: ANT }), (t) => inS(t) && obj(t, ANT));
}
check('　本文＋注記のみ＝両方（出所の区別が、2つの指定でも保たれる）', gm.text.tokens + gm.note.tokens === gm.both.tokens && gm.both.tokens > 0, `${gm.text.tokens}＋${gm.note.tokens}＝${gm.both.tokens}`);
same('ἀγαπάω：主語が神・相手の語が対格', pair(AG, { rel: 'subj', lemma: TH }, { rel: 'obj', case: 'accusative' }), (t) => L(t) === AG && subj(t, TH) && heads(t, OBJ).some((x) => x.case === 'accusative'), true);
same('主語が λόγος・補語が θεός（ヨハネ1:1）', pair('', { rel: 'subj', lemma: LOG }, { rel: 'comp', lemma: TH }), (t) => subj(t, LOG) && heads(t, ['COMPLEMENT']).some((x) => L(x) === TH), true);
same('片方が「ない」：λέγω の主語が Ἰησοῦς で、与格の相手がない', pair(LEG, { rel: 'subj', lemma: IES }, { rel: 'obj', case: 'dative', not: true }), (t) => L(t) === LEG && subj(t, IES) && !heads(t, OBJ).some((x) => x.case === 'dative'), true);
const pp = pair(PIS, { rel: 'subj' }, { rel: 'pp', prep: EIS });
check('前置詞句とも組にできる（πιστεύω εἰς ＋主語）', pp.on.rel && pp.on.rel2 && LC.run(ix, pp, O).tokens > 0, `${LC.run(ix, pp, O).tokens}語`);

/* 枠の動き */
const A = { rel: 'subj', lemma: TH }, B = { rel: 'obj', case: 'accusative' };
check('足す順によらず、同じ探し方になる', LC.keyOf(pair(AG, A, B)) === LC.keyOf(pair(AG, B, A)) && LC.formula(ix, pair(AG, B, A), O) === LC.formula(ix, pair(AG, A, B), O), LC.formula(ix, pair(AG, B, A), O).replace('\n', ' '));
const rep = LC.addRel(pair(AG, A, B), { rel: 'pp', prep: EIS });
check('3つ目は、同じ側と入れ替わる（主語は残る）', LC.relsOf(rep).map((r) => r.rel).join() === 'subj,pp');
check('主語だけを別の主語に入れ替える', LC.relsOf(LC.addRel(pair(AG, A, B), { rel: 'subj', lemma: IES, src: 'note' })).map(LC.relChip).join('／') === `主語（注記のみ）：${IES}／相手の語：対格`);
check('組にできない関係は、今の関係と入れ替わる', LC.relsOf(LC.addRel(LC.setRel(word(PIS), B), { rel: 'pp', prep: EIS })).map((r) => r.rel).join() === 'pp');
const off = LC.toggle(pair(AG, A, B), 'rel', false);
check('片方を外すと、もう片方だけの探し方と同じになる', LC.keyOf(off) === LC.keyOf(LC.setRel(word(AG), B)) && LC.keyOf(LC.toggle(off, 'rel2', true)) === LC.keyOf(pair(AG, A, B)));

/* ───────── 節の肯定・否定 ───────── */
const P_ = new Map(toks.filter((t) => t.class === 'verb').map((t) => [t, S.clausePolarity(S.tokenNode.get(t.verseId))]));
const isN = same('否定の節（全部の動詞）', pol(word(''), 'neg'), (t) => P_.get(t) === 'neg', true), isA = same('肯定の節（全部の動詞）', pol(word(''), 'aff'), (t) => P_.get(t) === 'aff', true);
const open = [...P_.values()].filter((v) => !v).length;
check('否定＋肯定＋どちらとも決めない＝動詞の全部', isN.tokens + isA.tokens + open === P_.size, `${isN.tokens}＋${isA.tokens}＋${open}＝${P_.size}`);
/* 手で読んで決めた例（構造の関数を通さない期待値） */
const verb = (ref, l) => toks.find((t) => t.ref.startsWith(ref + '!') && L(t) === N(l) && t.class === 'verb');
for (const [ref, l, want, why] of [
  ['JHN 3:16', 'ἀγαπάω', 'aff', 'οὕτως γὰρ ἠγάπησεν'], ['JHN 3:16', 'ἀπόλλυμι', 'neg', 'μὴ ἀπόληται'], ['JHN 3:17', 'ἀποστέλλω', 'neg', 'οὐ γὰρ ἀπέστειλεν'],
  ['JHN 5:40', 'θέλω', 'neg', 'οὐ θέλετε'], ['JHN 5:40', 'ἔρχομαι', 'aff', 'οὐ θέλετε の後の ἐλθεῖν には渡さない'], ['1CO 12:1', 'ἀγνοέω', 'aff', 'οὐ θέλω … ἀγνοεῖν'],
  ['JHN 6:44', 'δύναμαι', 'neg', 'οὐδεὶς δύναται'], ['MAT 6:13', 'εἰσφέρω', 'neg', 'μὴ εἰσενέγκῃς … ἀλλά'], ['MAT 6:13', 'ῥύομαι', 'aff', 'ἀλλὰ ῥῦσαι'],
  ['MAT 28:6', 'ἐγείρω', 'aff', 'οὐκ ἔστιν ὧδε, ἠγέρθη γάρ'], ['MAT 9:12', 'λέγω', 'aff', 'εἶπεν· Οὐ χρείαν …（引用の中の否定）'], ['MAT 6:26', 'θερίζω', 'neg', 'οὐδὲ θερίζουσιν'],
  ['MAT 5:46', 'ποιέω', '', '疑問の οὐχί'], ['MAT 24:4', 'πλανάω', '', '「〜しないように」の μή'], ['GAL 4:7', 'εἰμί', '', 'οὐκέτι εἶ δοῦλος ἀλλὰ υἱός（語句だけの否定）'],
]) { const t = verb(ref, l); check(`${ref} ${l}：${{ neg: '否定', aff: '肯定', '': '決めない' }[want]}`, !!t && P_.get(t) === want && !!at(isN, t) === (want === 'neg') && !!at(isA, t) === (want === 'aff'), why); }
const come = toks.find((t) => t.ref.startsWith('MAT 5:17!') && t.text === 'ἦλθον' && N(T([...S.tok.keys()][[...S.tok.keys()].indexOf(t.verseId) - 1]).lemma) === N('οὐ'));
check('MAT 5:17 οὐκ ἦλθον καταλῦσαι ἀλλὰ …：決めない（「否定の語が無い」には入れない）', !!come && P_.get(come) === '');
const list = [...S.tok.keys()], near = toks.map((t, i) => [t, T(list[i - 1])]).filter(([t, p]) => t.class === 'verb' && p.class === 'adv' && [N('οὐ'), N('μή')].includes(L(p)) && p.book === t.book);
check('すぐ前に οὐ・μή（副詞）がある動詞は、1つも肯定にならない', near.length > 1000 && near.every(([t]) => P_.get(t) !== 'aff'), `${near.length}語`);
const reNot = new RegExp(N('^(οὐ|οὐχί|οὐδέ|οὔτε|οὐδείς|οὐκέτι|οὔπω|οὐδέπω|οὐδέποτε|οὐδαμῶς|μή|μηδέ|μήτε|μηδείς|μηκέτι|μήπω|μηδέπω|μηδέποτε|μηδαμῶς|μήποτε)$'));
const secs = new Set(toks.filter((t) => reNot.test(L(t))).map((t) => t.verseId.slice(0, 9)));
const strays = [...P_].filter(([t, v]) => v === 'neg' && !secs.has(t.verseId.slice(0, 9)));
check('否定の節の動詞は、同じ節（番号）に否定の語がある（またぐのは少数）', strays.length < 40, `またぐもの ${strays.length}語 ${strays.slice(0, 3).map(([t]) => t.ref)}`);
same('組＋否定：主語が神（両方）で否定の節', pol(LC.setRel(word(''), { rel: 'subj', lemma: TH, src: 'both' }), 'neg'), (t) => (subj(t, TH) || note(t, TH)) && P_.get(t) === 'neg', true);
same('主語＋相手＋肯定の節', pol(pair(POI, { rel: 'subj', src: 'both' }, { rel: 'obj', case: 'accusative' }), 'aff'), (t) => L(t) === POI && (hasSubj(t) || note(t)) && heads(t, OBJ).some((x) => x.case === 'accusative') && P_.get(t) === 'aff', true);

/* ───────── 式・チップ・保存との往復 ───────── */
const SUBJ = [{ rel: 'subj', src: 'text' }, { rel: 'subj', lemma: TH, src: 'note' }, { rel: 'subj', lemma: TH, src: 'both', not: true }];
const MATE = [{ rel: 'obj', case: 'accusative', lemma: ANT }, { rel: 'obj', case: 'dative', not: true }, { rel: 'comp', lemma: TH }, { rel: 'pp', prep: EIS, case: 'accusative' }];
const bad = [];
let rounds = 0;
for (const a of SUBJ) for (const b of MATE) for (const v of [null, 'neg', 'aff']) for (const l of ['', PIS]) {
  let q = pair(l, a, b); if (v) q = pol(q, v);
  const s = LC.formula(ix, q, O), p = LC.parse(s, env()), tree = LC.withExpr(q, LC.toExpr(q), { keep: true }), pt = LC.parse(LC.formula(ix, tree, O), env());
  const back = LC.cleanQuery(JSON.parse(JSON.stringify(q)));
  rounds++;
  if (!(p.ok && !p.q.expr && LC.keyOf(p.q) === LC.keyOf(q) && LC.formula(ix, p.q, O) === s && back && LC.keyOf(back) === LC.keyOf(q) && pt.ok && LC.keyOf(pt.q) === LC.keyOf(q) && LC.run(ix, tree, O).tokens === LC.run(ix, q, O).tokens)) bad.push(s);
}
check(`往復：主語×相手×肯定否定×語（${rounds}通り）が、式・入れ子・保存のどれでも崩れない`, !bad.length, bad[0]);
const ex = pol(pair(AG, { rel: 'subj', lemma: TH, src: 'both' }, { rel: 'obj', lemma: ANT }), 'aff');
check('式の形', LC.formula(ix, ex, O) === `lemma = "${AG}" AND subject(lemma = "${TH}", source = both) AND object(lemma = "${ANT}") AND clause = affirmative\nIN NT`, LC.formula(ix, ex, O).replace('\n', ' '));
check('日本語の文', LC.sentence(ex, labels) === `新約全体から、「主語（注記含む）：${TH}」の関係があり、「相手の語：${ANT}」の関係があり、肯定の節の中心にある「${AG}」を含む節を探します。`, LC.sentence(ex, labels));
const r1 = read(`object AND subject(source = note)`);
check('式の順が逆でも、同じチップになる', r1.ok && !r1.q.expr && LC.keyOf(r1.q) === LC.keyOf(pair('', { rel: 'subj', src: 'note' }, { rel: 'obj' })));
const stop = (t, re, piece) => { const r = read(t); check(`読めない式：${t}`, !r.ok && re.test(r.message) && (!piece || t.slice(r.start, r.end) === piece), r.ok ? '読めてしまった' : r.message); };
stop('clause = negativ', /negative（否定）、affirmative（肯定）/, 'negativ');
stop('clause = negative AND clause = affirmative', /「節の肯定・否定」を同時に持つことはありません/);
stop(`lemma = "${LOG}" AND clause = negative`, /「節の肯定・否定」は動詞の条件なので、見出し語「λόγος」とは/);
stop('subject AND object AND complement', /関係は2つまで/);
stop('subject AND (object AND pp)', /関係は2つまで/);
stop('NOT (subject OR object OR complement)', /関係は2つまで/);
check('「または」で分かれる関係は、同時にかかる数で数える', read(`subject AND (object(case = dative) OR pp(prep = "${EIS}"))`).ok && read('subject OR object OR complement').ok && read('subject AND object(case = accusative) AND object(case = dative)').ok);
check('3つ以上の保存は、数えずに理由を出す', /2つまで/.test(LC.usable(ix, LC.withExpr(word(''), { op: 'and', args: [{ f: 'rel', rel: 'subj', src: 'text' }, { f: 'rel', rel: 'obj' }, { f: 'rel', rel: 'comp' }] }), O).reason));
const big = Array.from({ length: 15 }, (_, i) => `(object(within = ${i + 1}) OR pp(within = ${i + 1}))`).join(' AND '), t0 = Date.now();
check('条件の多い式でも、確かめに時間がかからない', !!read(big) && Date.now() - t0 < 500, `${Date.now() - t0}ms`);
const oldQ = JSON.parse(JSON.stringify(LC.setRel(word(AG), A))); delete oldQ.rel2; delete oldQ.pol; delete oldQ.on.rel2; delete oldQ.on.pol;
check('#750 までに保存した探し方もそのまま読める', LC.keyOf(LC.cleanQuery(oldQ)) === LC.keyOf(LC.setRel(word(AG), A)));
check('読めない2つ目の関係・肯定否定を使う保存は、丸ごと捨てる', LC.cleanQuery({ ...pair(AG, A, B), rel2: { rel: 'zzz' } }) === null && LC.cleanQuery({ ...pol(word(AG), 'neg'), pol: 'x' }) === null && LC.cleanQuery({ ...pair(AG, A, B), rel2: { rel: 'mod' } }) === null);

/* ───────── 緩め方と、印の付いている範囲 ───────── */
const lq = LC.setScope(pol(pair(AG, { rel: 'subj', lemma: TH, src: 'both' }, B), 'aff'), 'book'), st = LC.ladder(ix, lq, O), seq = [LC.run(ix, lq, O).count, ...st.map((x) => x.count)];
check('緩め方：肯定否定 → 相手 → 主語 の順に外れ、件数は減らない', st.slice(0, 3).map((x) => x.name || x.key).join() === '節の肯定・否定,関係（相手の語）,関係（主語）' && seq.every((n, i) => !i || n >= seq[i - 1]), st.map((x) => (x.name || x.key) + x.count).join(' '));
const t1 = Date.now(), cov = LC.coverage(ix, LC.setScope(lq, 'nt'), O), isAg = (t) => L(t) === AG;
check('印の範囲：主語・相手・両方・肯定否定の数が、数え直しと同じ', cov.total === count(isAg).tokens && cov.rels[0].known === count((t) => isAg(t) && (hasSubj(t) || note(t))).tokens && cov.rels[1].known === count((t) => isAg(t) && args(t, OBJ).length > 0).tokens
  && cov.both === count((t) => isAg(t) && (hasSubj(t) || note(t)) && args(t, OBJ).length > 0).tokens && cov.pol === count((t) => isAg(t) && !!P_.get(t)).tokens, `${cov.total}語中 主語${cov.rels[0].known}・相手${cov.rels[1].known}・両方${cov.both}・肯否${cov.pol} ${Date.now() - t1}ms`);
const t2 = Date.now(), all = LC.coverage(ix, pol(pair('', A, B), 'neg'), O);
check('語を決めていないときは、動詞の中で数える', all.total === P_.size, `動詞${all.total}・主語${all.rels[0].known}・相手${all.rels[1].known}・両方${all.both}・肯否${all.pol} ${Date.now() - t2}ms`);
check('関係が1つだけのときは出さない', LC.coverage(ix, LC.setRel(word(AG), A), O) === null);

/* 語のカード */
const card = LC.fromToken(T('n43003016003'), { rel: B, pol: 'aff' });
check('語のカード：肯定否定は切った状態で添え、主語の候補を足すと組になる', card.pol === 'aff' && !card.on.pol && LC.relsOf(LC.addRel(card, A)).length === 2);
console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
