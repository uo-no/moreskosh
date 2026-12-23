#!/usr/bin/env node
/* verify-lookup-expr.cjs — FishGate の検索式の編集（#749）。チップで作った条件 → 式 → 書き換え → チップの往復（代表例20件）と、件数の数え直し */
'use strict';
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const P = path.join(__dirname, '..', 'public');
const load = (f) => { const m = { exports: {} }; new Function('module', 'exports', 'require', fs.readFileSync(path.join(P, f), 'utf8'))(m, m.exports, createRequire(__filename)); return m.exports; };
const LC = load('app/compare/lookup-core.js'), CD = load('app/compare/compare-data.js');
const J = (f) => JSON.parse(fs.readFileSync(path.join(P, f), 'utf8'));
let fail = 0;
const check = (n, ok, d) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d !== undefined ? '  — ' + d : ''}`); };

const senseMap = J('assets/data/igsd/sense-map.json'), domains = J('assets/data/igsd/sense-domains.json'), na28 = J('assets/data/na28-judgments.json'), entries = J('assets/data/igsd/index.json');
const ix = LC.prepare({ data: J('assets/data/lookup/nt.json'), senseMap, domains, na28, parseLoc: CD.parseNa28Loc });
const labels = { pos: CD.POS_JA, morph: CD.MORPH_JA, role: CD.SYN_ROLE_JA };
const toks = [];
for (const b of ix.bookKeys) for (let c = 1; fs.existsSync(path.join(P, `bible_data/nt/${b}/${c}.json`)); c++) toks.push(...J(`bible_data/nt/${b}/${c}.json`));
const vars = new Set(na28.items.flatMap((it) => { const l = CD.parseNa28Loc(it.loc); return Array.from({ length: l.to - l.from + 1 }, (_, i) => `${it.book}.${l.ch}.${l.from + i}`); }));

const O = { book: 'JHN', ch: 1, from: 1, to: 18 };
const L = (x) => x.lemma.normalize('NFC');
const na = (x) => vars.has(`${x.book}.${+x.chapter}.${+x.verse}`);
const sense = (x) => CD.parseSenseValue(senseMap[x.verseId]);
const hasSense = (x, g, id) => { const s = sense(x); return !!s && s.strong === g && s.ids.includes(id); };
const codes = (x) => { const s = sense(x); return s ? s.ids.map((i) => { const r = domains.senses[`${s.strong}:${i}`]; return r ? String(r[0]) : ''; }).filter(Boolean) : []; };
const jhn = (x) => x.book === 'JHN';
const PAUL = ix.data.meta.authors.find((a) => a.id === 'paul');
const inPaul = (x) => PAUL.books.includes(x.book);
const all = () => true;

/* チップ側の操作だけで探し方を作る */
const word = (lemma, scope) => LC.setScope(LC.setWord(LC.blank('nt'), { lemma, strong: (entries.find((e) => e.lemma.normalize('NFC') === lemma.normalize('NFC')) || {}).strong }), scope || 'nt');
const form = (q, f) => LC.toggle({ ...LC.clone(q), form: f }, 'form', true);
const role = (q, r) => LC.toggle({ ...LC.clone(q), role: r }, 'role', true);
const tree = (q) => LC.withExpr(q, LC.toExpr(q), { keep: true });
const edit = (q, p, kind, atom) => LC.withExpr(q, LC.editExpr(q.expr, p, kind, atom), { keep: true });
const lm = (v) => ({ f: 'lemma', v: v.normalize('NFC'), strong: (entries.find((e) => e.lemma.normalize('NFC') === v.normalize('NFC')) || {}).strong || '' });
const at = (f, v) => ({ f, v });
const R = (a, b) => (s) => s.replace(a, b);

const PIS = 'πιστεύω'.normalize('NFC'), EIS = 'εἰς'.normalize('NFC'), LOG = 'λόγος'.normalize('NFC'), TH = 'θεός'.normalize('NFC'), EN = 'ἐν'.normalize('NFC'), AG = 'ἀγάπη'.normalize('NFC');
/* [名前, チップで作った探し方, 式の書き換え, 書き換えた後の数え直し（トークン）, 範囲, チップの形（flat|tree）] */
const CASES = [
  ['語だけ → 格を足す', word(LOG), R(`lemma = "${LOG}"`, `lemma = "${LOG}" AND case = dative`), (x) => L(x) === LOG && x.case === 'dative', all, 'flat'],
  ['形（与格）→ 対格に書き換え', form(word(LOG), { case: 'dative' }), R('dative', 'accusative'), (x) => L(x) === LOG && x.case === 'accusative', all, 'flat'],
  ['語を書き換え（アクセントなし）', word(LOG), R(`"${LOG}"`, '"θεος"'), (x) => L(x) === TH, all, 'flat'],
  ['比べる形：(語＋分詞) OR (語＋対格)', form(word(PIS), { mood: 'participle' }), R(/^(.*)\n/, `($1) OR (lemma = "${EIS}" AND class = prep)\n`), (x) => (L(x) === PIS && x.mood === 'participle') || (L(x) === EIS && x.class === 'prep'), all, 'tree'],
  ['OR：与格か属格', form(word(TH), { case: 'dative' }), R('case = dative', '(case = dative OR case = genitive)'), (x) => L(x) === TH && (x.case === 'dative' || x.case === 'genitive'), all, 'tree'],
  ['NOT：主格でない', form(word(LOG), { case: 'nominative' }), R('case = nominative', 'NOT case = nominative'), (x) => L(x) === LOG && x.case !== 'nominative', all, 'tree'],
  ['NOT と括弧', word(LOG), R(`lemma = "${LOG}"`, `lemma = "${LOG}" AND NOT (case = nominative OR case = accusative)`), (x) => L(x) === LOG && x.case !== 'nominative' && x.case !== 'accusative', all, 'tree'],
  ['チップで「または」を足す', edit(tree(word(LOG)), '', 'or', lm(AG)), (s) => s, (x) => L(x) === LOG || L(x) === AG, all, 'tree'],
  ['チップで「ではない」', edit(edit(tree(word(TH)), '', 'and', at('case', 'genitive')), '1', 'not'), R('NOT case = genitive', 'case = genitive'), (x) => L(x) === TH && x.case === 'genitive', all, 'flat'],
  ['チップで入れ子：語 かつ（与格 または 対格）', edit(edit(tree(word(TH)), '', 'and', at('case', 'dative')), '1', 'or', at('case', 'accusative')), R('accusative', 'genitive'), (x) => L(x) === TH && (x.case === 'dative' || x.case === 'genitive'), all, 'tree'],
  ['役割と NOT（印の無い語は数えない）', role(word(TH), 's'), R('role = s', 'NOT role = s'), (x) => L(x) === TH && !!x.role && x.role !== 's', all, 'tree'],
  ['語義を足す', word(LOG), R(`lemma = "${LOG}"`, `lemma = "${LOG}" AND sense = G3056:1`), (x) => L(x) === LOG && hasSense(x, 'G3056', '1'), all, 'flat'],
  ['語義 IN と NOT', LC.fromWord(LOG, 'G3056', { strong: 'G3056', ids: ['1'], label: '' }), R('sense = G3056:1', 'sense IN (G3056:1, G3056:2)'), (x) => L(x) === LOG && (hasSense(x, 'G3056', '1') || hasSense(x, 'G3056', '2')), all, 'flat'],
  ['意味の分類 OR 語', LC.toggle({ ...LC.blank('nt'), dom: { code: '025', label: 'x', all: true } }, 'dom', true), R('domain LIKE 025*', `(domain LIKE 025* AND class = noun) OR lemma = "${LOG}"`), (x) => (codes(x).some((c) => c.startsWith('025')) && x.class === 'noun') || L(x) === LOG, all, 'tree'],
  ['本文の違い：NOT', LC.toggle(word(LOG), 'na28', true), R('verse IN na28-differences', 'NOT verse IN na28-differences'), (x) => L(x) === LOG && !na(x), all, 'tree'],
  ['範囲を式で替える：この書', word(LOG), R('IN NT', 'IN JHN'), (x) => L(x) === LOG && jhn(x), jhn, 'flat'],
  ['範囲を式で替える：著者', tree(edit(tree(word(LOG)), '', 'or', lm(AG))), R('IN NT', 'IN author(paul)'), (x) => (L(x) === LOG || L(x) === AG) && inPaul(x), inPaul, 'tree'],
  ['著者の範囲 → この箇所', LC.setScope(word(LOG), 'author', PAUL), R(/IN .*$/, 'IN JHN 1:1-18'), (x) => L(x) === LOG && jhn(x) && +x.chapter === 1 && +x.verse <= 18, (x) => jhn(x), 'flat'],
  ['全角の括弧・小文字の and・曲がった引用符', word(LOG), () => `（lemma ＝ “${LOG}” or lemma = 「${AG}」） and class = noun\nIN NT`, (x) => (L(x) === LOG || L(x) === AG) && x.class === 'noun', all, 'tree'],
  ['品詞と法：動詞の命令法 OR 希求法、IN を省く', form(LC.setScope(LC.blank('nt'), 'nt'), { class: 'verb', mood: 'imperative' }), () => 'class = verb AND (mood = imperative OR mood = optative)', (x) => x.class === 'verb' && (x.mood === 'imperative' || x.mood === 'optative'), all, 'tree'],
];
check('代表例は20件', CASES.length === 20, CASES.length);

const env = (prev, origin = O) => ({ ix, entries, domains, origin, prev, labels });
const naive = (fn) => { const h = toks.filter(fn); return { tokens: h.length, count: new Set(h.map((t) => t.verseId.slice(0, 9))).size }; };
const trip = (q) => { const s = LC.formula(ix, q, O); const r = LC.parse(s, env(q)); return { s, r, same: r.ok && LC.keyOf(r.q) === LC.keyOf(q) && LC.formula(ix, r.q, O) === s }; };
CASES.forEach(([name, q, rewrite, fn, , shape], i) => {
  const a = trip(q);
  check(`${i + 1} ${name}：チップ → 式 → チップで変わらない`, a.same, a.s.replace('\n', ' ') + (a.r.ok ? '' : ' ← ' + a.r.message));
  const text = rewrite(a.s), r = LC.parse(text, env(q));
  if (!r.ok) { check(`${i + 1} ${name}：書き換えた式を読める`, false, `${text.replace('\n', ' ')} ← ${r.message}`); return; }
  const b = trip(r.q), got = LC.run(ix, r.q, O), n = naive(fn);
  check(`${i + 1} ${name}：書き換え → チップ（${shape}）→ 式で崩れない`, b.same && (r.q.expr ? 'tree' : 'flat') === shape && !!LC.sentence(r.q, labels), b.s.replace('\n', ' '));
  check(`${i + 1} ${name}：件数は数え直しと同じ`, !!got && got.tokens === n.tokens && got.count === n.count, got ? `${got.count}節・${got.tokens}語（数え直し ${n.count}・${n.tokens}）` : '実行できない');
  /* 保存して読み戻しても同じ探し方 */
  const back = LC.cleanQuery(JSON.parse(JSON.stringify(r.q)));
  if (!back || LC.keyOf(back) !== LC.keyOf(r.q)) check(`${i + 1} ${name}：保存の読み戻し`, false);
});

/* 本文の違いが OR の中：節の条件だけで当たる節は、語の印を付けずに数える */
const both = LC.parse(`lemma = "${LOG}" OR verse IN na28-differences\nIN NT`, env(LC.blank('nt'))).q;
const rb = LC.run(ix, both, O), vIds = new Set(toks.filter((x) => L(x) === LOG || na(x)).map((x) => x.verseId.slice(0, 9)));
check('語 OR 本文の違い：節の数は和、語の印は語だけ', rb.count === vIds.size && rb.tokens === toks.filter((x) => L(x) === LOG).length, `${rb.count}節・${rb.tokens}語`);

/* 読めない式は、日本語で箇所を示して止まる */
const prev = word(LOG);
const bad = (text, piece, msg, origin) => {
  const before = JSON.stringify(prev);
  const r = LC.parse(text, env(prev, origin));
  check(`読めない式：${text.replace('\n', ' ') || '（空）'}`, !r.ok && msg.test(r.message) && (piece == null || text.slice(r.start, r.end) === piece) && JSON.stringify(prev) === before, r.ok ? '読めてしまった' : `「${text.slice(r.start, r.end)}」${r.message}`);
};
bad('', null, /式が空/);
bad(`lemma = "${LOG}" AND case = dativ`, 'dativ', /格に「dativ」は書けません。.*dative（与格）/);
bad(`lemma = "${LOG}" AND kase = dative`, 'kase', /という条件はありません/);
bad(`(lemma = "${LOG}" OR lemma = "${AG}"`, '(', /\( に対する \) がありません/);
bad(`lemma = "${LOG}")`, ')', /\( がありません/);
bad(`lemma = "${LOG}" case = dative`, 'case', /AND か OR が必要/);
bad(`lemma = "${LOG}" AND`, '', /途中で終わって/);
bad(`lemma = "${LOG}`, `"${LOG}`, /引用符が閉じていません/);
bad('lemma = "λόγου"', '"λόγου"', /見出し語にありません/);
bad(`lemma = "${PIS}" AND lemma = "${EIS}"`, null, /違う「見出し語」を同時に持つことはありません。.*OR/);
bad('case = dative AND (case = genitive) AND class = noun', null, /違う「格」/);
bad('sense = G3056:99', 'G3056:99', /語義は 1：/);
bad('domain = 999999', '999999', /意味の分類の番号/);
bad(`lemma = "${LOG}"\nIN ROM`, 'ROM', /範囲のチップと同じものだけ/);
bad(`lemma = "${LOG}"\nIN JHN`, 'JHN', /範囲のチップと同じものだけ/, { book: 'GEN', ch: 1, from: 1, to: 3 });
bad('NOT '.repeat(12) + 'case = dative', 'NOT', /深すぎます/);
bad(Array.from({ length: 31 }, () => 'case = dative').join(' OR '), 'case', /多すぎます/);

/* 条件の木の細かい決まり */
const t = tree(word(LOG));
check('チップで全部消すと、条件のない探し方に戻る', !LC.editExpr(t.expr, '', 'del') && !LC.activeConds(LC.withExpr(t, null)).length);
check('「かんたんな表示」に戻せる形だけ戻る', !LC.withExpr(t, t.expr).expr && !!LC.withExpr(t, LC.editExpr(t.expr, '', 'or', lm(AG))).expr);
check('木のままでも、同じ条件なら同じ探し方', LC.keyOf(t) === LC.keyOf(word(LOG)));
const orq = edit(t, '', 'or', lm(AG));
check('緩め方：「または」の形は範囲だけを広げる', LC.ladder(ix, LC.setScope(orq, 'book'), O).every((x) => x.kind === 'scope') && LC.ladder(ix, LC.setScope(orq, 'book'), O).length === 2);
check('文：かつ・または・ではない', LC.sentence(LC.parse(`(lemma = "${LOG}" AND case = dative) OR NOT class = verb`, env(LC.blank('nt'))).q, labels) === `新約全体から、次の条件に当たる語を含む節を探します：（見出し語が「${LOG}」、かつ 格が「与格」）、または 品詞が「動詞」ではない。`,
  LC.sentence(LC.parse(`(lemma = "${LOG}" AND case = dative) OR NOT class = verb`, env(LC.blank('nt'))).q, labels));
const broken = LC.clone(orq); broken.expr.args[0] = { f: 'zzz', v: 'a' };
check('保存の読み戻し：壊れた木は丸ごと捨てる', LC.cleanQuery(broken) === null);
/* 本文データの語義は、すべて式に書けて読み戻せる */
const byStrong = new Map(entries.map((e) => [e.strong, new Set((e.senses || []).map((s) => String(s.id)))]));
const lost = Object.values(senseMap).filter((v) => { const s = CD.parseSenseValue(v); return !!s && !s.ids.every((i) => byStrong.get(s.strong) && byStrong.get(s.strong).has(String(i))); });
check('割り当てのある語義は、式で読める番号になっている', !lost.length, lost.slice(0, 3).join());

console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
