#!/usr/bin/env node
/* verify-lookup-saved.cjs — FishGate の保存した探し方：当て直し・アカウントとの合わせ方・式の持ち出し（#752）。画面なし */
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
const entries = J('assets/data/igsd/index.json'), domains = J('assets/data/igsd/sense-domains.json');
const ix = LC.prepare({ data: J('assets/data/lookup/nt.json'), senseMap: J('assets/data/igsd/sense-map.json'), domains, na28: J('assets/data/na28-judgments.json'), parseLoc: CD.parseNa28Loc });
const labels = { pos: CD.POS_JA, morph: CD.MORPH_JA, role: CD.SYN_ROLE_JA };
const O = { book: 'JHN', ch: 1, from: 1, to: 18 }, ROM = { book: 'ROM', ch: 8, from: 1, to: 11 };
const g = (s) => s.normalize('NFC');
const PIS = g('πιστεύω'), LOG = g('λόγος'), TH = g('θεός'), AG = g('ἀγάπη'), AGO = g('ἀγαπάω'), EIS = g('εἰς');
const strong = (l) => (entries.find((e) => g(e.lemma) === l) || {}).strong || '';
const parse = (s, o = O) => { const r = LC.parse(s, { ix, entries, domains, origin: o, prev: LC.blank('nt'), labels }); if (!r.ok) throw new Error(r.message); return r.q; };
const verb = (l, sense) => ({ lemma: l, strong: strong(l), sense: sense || null, form: { class: 'verb', tense: 'aorist' }, role: null, pol: 'aff', dom: null });
const noun = (l, sense) => ({ lemma: l, strong: strong(l), sense: sense || null, form: { class: 'noun', case: 'dative' }, role: 's', pol: null, dom: null });
const S1 = (l) => ({ strong: strong(l), ids: ['1'], label: 'x' });

/* ───── 当て直し ───── */
{
  const q = parse(`lemma = "${PIS}" AND object(case = dative)\nIN JHN`), before = JSON.stringify(q);
  const r = LC.reapply(q, verb(AGO));
  check('中心の語だけが替わり、関係・範囲はそのまま', r.ok && LC.formula(ix, r.q, ROM) === `lemma = "${AGO}" AND object(case = dative)\nIN ROM`, r.ok && LC.formula(ix, r.q, ROM));
  check('元の探し方は変わらない', JSON.stringify(q) === before && LC.keyOf(q) !== LC.keyOf(r.q));
  check('件数は、同じ式を直に書いたときと同じ', LC.run(ix, LC.reapply(parse(`lemma = "${LOG}" AND case = dative\nIN JHN`), noun(AG)).q, ROM).count === LC.run(ix, parse(`lemma = "${AG}" AND case = dative\nIN ROM`, ROM), ROM).count);
  const two = LC.reapply(parse(`lemma = "${PIS}" AND subject(lemma = "${TH}", source = text) AND object AND clause = negative`), verb(AGO));
  check('主語・相手の語・肯定否定も残る（相手の語は替えない）', two.ok && LC.relsOf(two.q).length === 2 && two.q.pol === 'neg' && LC.formula(ix, two.q, O).includes(`"${TH}"`), LC.formula(ix, two.q, O));
  check('使っていない条件の値は、前の語のものを残さない', LC.reapply({ ...LC.fromWord(LOG, strong(LOG)), form: { class: 'noun', case: 'genitive' } }, verb(AGO)).q.form.class === 'verb');
}
{
  const q = parse(`lemma = "${LOG}" AND sense = ${strong(LOG)}:1`);
  const a = LC.reapply(q, noun(AG, S1(AG))), b = LC.reapply(q, noun(AG));
  check('語義の条件は、いまの語の語義に替わる', a.sense === 'swap' && a.q.sense.strong === strong(AG) && a.q.on.sense);
  check('割り当ての無い語では、語義の条件が外れて、そのことが分かる', b.ok && b.sense === 'off' && !b.q.on.sense && b.q.on.word);
}
{
  const no = (n, s, w, re) => { const r = LC.reapply(parse(s), w); check(`当て直せない：${n}`, !r.ok && re.test(r.reason), r.reason); };
  no('動詞の関係を名詞に', `lemma = "${PIS}" AND object(case = dative)`, noun(LOG), /関係「相手の語」.*名詞の「/);
  no('品詞が違う', `lemma = "${PIS}" AND class = verb`, noun(LOG), /品詞「動詞」/);
  no('肯定・否定を名詞に', `lemma = "${PIS}" AND clause = negative`, noun(LOG), /節の肯定・否定/);
  no('中心の語が2つ', `lemma = "${LOG}" OR lemma = "${AG}"`, noun(TH), /1つに決まりません/);
  no('語が「ではない」だけ', `class = noun AND NOT lemma = "${LOG}"`, noun(TH), /1つに決まりません/);
  no('語が無い', 'case = dative', noun(TH), /1つに決まりません/);
  no('語義を組み合わせた木', `lemma = "${LOG}" AND (sense = ${strong(LOG)}:1 OR sense = ${strong(LOG)}:2)`, noun(AG, S1(AG)), /語義の条件を組み合わせ/);
  const t = LC.reapply(parse(`lemma = "${LOG}" AND (case = dative OR case = genitive) AND NOT lemma = "${TH}"`), noun(AG));
  check('「または」「ではない」の形でも、中心の語だけが替わる', t.ok && LC.formula(ix, t.q, O).startsWith(`lemma = "${AG}" AND (case = dative OR case = genitive) AND NOT lemma = "${TH}"`), LC.formula(ix, t.q, O));
}

/* ───── アカウントとの合わせ方。擬似のアカウント（Map）と端末2台 ───── */
const U = 'u1';
let clock = 1000;
const device = () => ({ list: [], gone: [], joined: false });
const server = () => new Map();
const saveQ = (d, q, name) => { const r = LC.remember(d.list, q, ++clock, ''); d.list = LC.setPin(r.list, r.id, true); if (name) d.list.find((x) => x.id === r.id).name = name; return r.id; };
const rowsOf = (sv) => [...sv.values()].map((r) => JSON.parse(JSON.stringify(r)));
function sync(d, sv, u = U) {
  const m = LC.mergeSaved(d.list, d.gone, rowsOf(sv), u, !d.joined);
  d.list = m.list;
  for (const x of d.gone) sv.delete(x.id);
  for (const r of m.put) sv.set(r.id, { created_at: '2026-12-22T00:00:00Z', ...(sv.get(r.id) || {}), ...JSON.parse(JSON.stringify(r)) });
  d.gone = []; d.joined = true;
  LC.markSaved(d.list, m.put, u);
  d.list = LC.cleanList(JSON.parse(JSON.stringify(d.list)));   /* 端末に保存して読み戻す */
  return m;
}
const drop = (d, id) => { const it = d.list.find((x) => x.id === id); d.gone.push({ id: it.rid || LC.acctId(it.q), u: U }); d.list = d.list.filter((x) => x !== it); };
const names = (d) => LC.pins(d.list).map((x) => x.name || LC.exprFormula(LC.toExpr(x.q))).join('|');
const Q = (l) => parse(`lemma = "${l}"`);
{
  const sv = server(), phone = device(), pc = device();
  saveQ(phone, Q(LOG), 'ことば'); saveQ(phone, Q(AG), '愛');
  phone.list = LC.remember(phone.list, Q(TH), ++clock, '').list;
  let m = sync(phone, sv);
  check('端末の保存分がアカウントに入る（最近の探し方は送らない）', sv.size === 2 && m.fresh === 2 && names(phone) === '愛|ことば' && phone.list.length === 3);
  check('もう一度合わせても、何も送らない', sync(phone, sv).put.length === 0);
  saveQ(pc, Q(EIS), '前置詞'); saveQ(pc, Q(LOG), '');
  m = sync(pc, sv);
  check('PC に、スマホの保存分が同じ名前・順で出る。PC だけの分は後ろ', names(pc) === '愛|ことば|前置詞' && m.fresh === 1 && sv.size === 3, names(pc));
  sync(phone, sv);
  check('スマホにも PC の分が出る', names(phone) === '愛|ことば|前置詞');
  LC.pins(pc.list)[2].name = '入る'; LC.movePin(pc.list, LC.pins(pc.list)[2].id, -1); sync(pc, sv); sync(phone, sv);
  check('名前と並び順が伝わる', names(phone) === '愛|入る|ことば', names(phone));
  drop(phone, LC.pins(phone.list)[0].id); sync(phone, sv); sync(pc, sv);
  check('消したものは、ほかの端末からも消えて戻らない', names(pc) === '入る|ことば' && sv.size === 2 && (sync(phone, sv), names(phone) === '入る|ことば'), names(pc));
  saveQ(phone, Q(AG), 'また愛'); sync(phone, sv);
  check('後から保存したものは一番上', names(phone) === 'また愛|入る|ことば' && (sync(pc, sv), names(pc) === names(phone)), names(phone));
  LC.pins(phone.list)[0].name = 'スマホ'; LC.pins(pc.list)[2].name = 'PC'; sync(pc, sv); sync(phone, sv); sync(pc, sv);
  check('別々の項目の変更は、どちらも残る', names(phone) === 'スマホ|入る|PC' && names(pc) === names(phone), names(phone));
}
{
  const sv = server(), a = device(), b = device();
  saveQ(a, Q(LOG), 'A'); saveQ(b, Q(LOG), 'B');
  const ma = LC.mergeSaved(a.list, [], [], U, true), mb = LC.mergeSaved(b.list, [], [], U, true);
  check('別々の端末で同じ探し方を保存しても、同じ行になる', ma.put[0].id === mb.put[0].id && /^[a-z0-9]{1,24}$/.test(ma.put[0].id), ma.put[0].id);
  sync(a, sv);
  sv.set('zz', { id: 'zz', name: '新しい版の条件', q: { scope: 'nt', on: { word: true }, expr: { f: 'future', v: 1 } }, ord: 0, created_at: '2026-12-22T00:00:00Z' });
  sync(a, sv);
  check('読めない行は、出さず、消さない', sv.has('zz') && names(a) === 'A');
  const c = device(); c.list = LC.remember([], Q(LOG), ++clock, '').list; sync(c, sv);
  check('最近の探し方と同じものがアカウントにあれば、保存済みとして1件になる', c.list.length === 1 && c.list[0].pin && c.list[0].name === 'A');
  const old = LC.cleanList([{ id: 'a', q: Q(LOG), at: 1, pin: true, name: '', u: 'u1', rid: 'r', s: '["",0]' }, { id: 'b', q: Q(LOG), at: 1, pin: true, name: '', u: 'u2', rid: 'r', s: '["",0]' }, { id: 'c', q: Q(LOG), at: 1, pin: false }]);
  check('読み戻し：別のアカウントの控えは、同じ探し方でも別に残る', old.length === 2 && old[1].u === 'u2');
  const ids = new Set(ix.data.lemmas.map((l) => LC.acctId(LC.fromWord(l, ''))));
  check('行の id が、違う語で重ならない（新約の全見出し語）', ids.size === ix.data.lemmas.length, ids.size);
}

/* ───── 式の持ち出し ───── */
{
  const q = parse(`lemma = "${PIS}" AND (object(case = dative) OR pp(prep = "${EIS}", case = accusative))\nIN author(john)`), s = LC.formula(ix, q, O);
  check('コピーした式を、別の箇所で貼り付けても同じ探し方', LC.keyOf(parse(s, ROM)) === LC.keyOf(q), s.replace('\n', ' '));
  check('前後の空白・全角の空白・改行の種類が変わっても読める', LC.keyOf(parse('\u3000\r\n' + s.replace('\n', '\r\n').replace(/ AND /g, '\u00a0AND\u3000') + '\r\n\r\n', ROM)) === LC.keyOf(q));
  const env = (o) => ({ ix, entries, domains, origin: o, prev: LC.blank('nt'), labels }), t = `lemma = "${LOG}"\nIN JHN 1:1-18`, r = LC.parse(t, env(ROM));
  check('別の箇所の範囲は、黙って読み替えずに箇所を示して止める', !r.ok && t.slice(r.start, r.end) === 'JHN 1:1-18' && /いま開いている箇所の範囲ではありません.*ROM（この書）/.test(r.message), r.message);
  check('範囲の行が無い式は新約全体', parse(`lemma = "${LOG}"`).scope === 'nt');
}
console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
