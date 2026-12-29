#!/usr/bin/env node
/* verify-lookup-core.cjs — FishGate「調べる」の実行部（#739）。件数を bible_data からの素朴な数え直しと突き合わせる */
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

const senseMap = J('assets/data/igsd/sense-map.json'), domains = J('assets/data/igsd/sense-domains.json'), na28 = J('assets/data/na28-judgments.json'), index = J('assets/data/igsd/index.json');
const ix = LC.prepare({ data: J('assets/data/lookup/nt.json'), senseMap, domains, na28, parseLoc: CD.parseNa28Loc });
const toks = [];
for (const b of ix.bookKeys) for (let c = 1; fs.existsSync(path.join(P, `bible_data/nt/${b}/${c}.json`)); c++) toks.push(...J(`bible_data/nt/${b}/${c}.json`));
check('索引の語数＝本文データの語数', ix.data.meta.tokens === toks.length, toks.length);

const nfc = (s) => s.normalize('NFC');
const naive = (fn) => { const h = toks.filter(fn); return { tokens: h.length, count: new Set(h.map((t) => t.verseId.slice(0, 9))).size }; };
const same = (name, q, o, fn) => { const r = LC.run(ix, q, o), n = naive(fn); check(name, r.tokens === n.tokens && r.count === n.count && r.verses.length === n.count, `${r.count}節・${r.tokens}語（数え直し ${n.count}・${n.tokens}）`); return r; };
const senseHit = (t, strong, ids) => { const s = senseMap[t.verseId]; if (!s) return false; const [g, i] = s.split(':'); return g === strong && i.split('|').some((x) => ids.includes(x)); };

const o = { book: 'JHN', ch: 1, from: 1, to: 5 };
const t = toks.find((x) => x.verseId === 'n43001001005');
const sv = CD.parseSenseValue(senseMap[t.verseId]);
const dr = domains.senses[`${sv.strong}:${sv.ids[0]}`];
const q0 = LC.fromToken(t, { sense: { strong: sv.strong, ids: sv.ids, label: '' }, dom: { code: dr[0], label: 'x' } });
check('λόγος：語・語義が入り、範囲は「この箇所」（#771）。そのまま実行できる', q0.on.word && q0.on.sense && q0.scope === 'here' && LC.usable(ix, q0, o).ok);
const q = LC.setScope(q0, 'book');   /* 以下の数え直しは「この書」に広げて行う */
const L = (x) => nfc(x.lemma) === 'λόγος';
same('語＋語義（この書）', LC.toggle(q, 'role', false), o, (x) => L(x) && x.book === 'JHN' && senseHit(x, sv.strong, sv.ids));
const w = LC.toggle(LC.toggle(q, 'sense', false), 'role', false);
same('語だけ（この書）', w, o, (x) => L(x) && x.book === 'JHN');
same('語だけ（この箇所）', { ...w, scope: 'here' }, o, (x) => L(x) && x.book === 'JHN' && +x.chapter === 1 && +x.verse <= 5);
same('語だけ（この著者＝ヨハネ文書）', { ...w, scope: 'author' }, o, (x) => L(x) && ['JHN', '1JN', '2JN', '3JN', 'REV'].includes(x.book));
same('語だけ（新約全体）', { ...w, scope: 'nt' }, o, L);
same('章またぎの箇所', { ...w, scope: 'here' }, { book: 'JHN', ch: 1, from: 14, to: Infinity, ch2: 4, to2: 41 }, (x) => { const c = +x.chapter, v = +x.verse; return L(x) && x.book === 'JHN' && (c > 1 || v >= 14) && c <= 4 && (c < 4 || v <= 41); });
same('章全体（保存で to が null になった形）', { ...w, scope: 'here' }, { book: 'JHN', ch: 1, from: 1, to: null }, (x) => L(x) && x.book === 'JHN' && +x.chapter === 1);
same('形（語＋名詞・対格）', { ...LC.toggle(w, 'form', true), form: { class: 'noun', case: 'accusative' }, scope: 'nt' }, o, (x) => L(x) && x.class === 'noun' && x.case === 'accusative');
same('役割（主語の印のある語・語を外す）', { ...w, role: 's', on: { ...w.on, word: false, role: true } }, o, (x) => x.book === 'JHN' && x.role === 's');
const code = String(dr[0]);
same('意味領域（語を外す・新約全体）', { ...w, scope: 'nt', on: { ...w.on, word: false, dom: true } }, o, (x) => { const s = CD.parseSenseValue(senseMap[x.verseId]); return !!s && s.ids.some((i) => { const r = domains.senses[`${s.strong}:${i}`]; return r && String(r[0]) === code; }); });
const vars = new Set(na28.items.flatMap((it) => { const l = CD.parseNa28Loc(it.loc); return Array.from({ length: l.to - l.from + 1 }, (_, i) => `${it.book}.${l.ch}.${l.from + i}`); }));
same('語＋本文の違いのある節（新約全体）', { ...LC.toggle(w, 'na28', true), scope: 'nt' }, o, (x) => L(x) && vars.has(`${x.book}.${+x.chapter}.${+x.verse}`));
const nv = LC.run(ix, { ...w, scope: 'nt', on: { ...w.on, word: false, na28: true } }, o);
const present = new Set(toks.map((x) => `${x.book}.${+x.chapter}.${+x.verse}`));
check('本文の違いのある節だけ：節だけを返す', nv.tokens === 0 && nv.count === [...vars].filter((v) => present.has(v)).length, nv.count);

/* 候補の集合 */
const mt = toks.find((x) => /\|/.test(senseMap[x.verseId] || ''));
const ms = CD.parseSenseValue(senseMap[mt.verseId]);
const one = LC.fromToken(mt, { sense: { strong: ms.strong, ids: [ms.ids[0]], label: '' } });
const hit = LC.run(ix, { ...one, on: { ...one.on, role: false }, scope: 'book' }, { book: mt.book, ch: +mt.chapter, from: 1, to: 1 }).verses.find((x) => x.ch === +mt.chapter && x.v === +mt.verse);
check('候補の集合の語は、当たりに候補の印が付く', !!hit && hit.hits.some((h) => h.i === +mt.tokenIndex && h.cand), `${mt.ref} ${senseMap[mt.verseId]}`);

/* 階段：重ねて緩めるので減らず、各段は個別に実行した件数と同じ */
const full = { ...LC.toggle(q, 'form', true), scope: 'here' };
const steps = LC.ladder(ix, full, o);
const seq = [LC.run(ix, full, o).count, ...steps.map((s) => s.count)];
check('階段の件数は減らない', seq.every((n, i) => !i || n >= seq[i - 1]), seq.join(' → '));
check('階段の各段＝その探し方を実行した件数', steps.every((s) => LC.run(ix, s.q, o).count === s.count && LC.run(ix, s.q, o).tokens === s.tokens));
check('階段の順：条件を外す → 範囲を広げる。語は外さない', steps.map((s) => s.key).join() === ['form', 'sense', ...(full.on.role ? ['role'] : []), 'book', 'author', 'nt'].join() && steps.every((s) => s.q.on.word), steps.map((s) => s.key).join());

/* 使える範囲 */
const ot = { book: 'GEN', ch: 1, from: 1, to: 3 };
check('旧約の箇所：この書は理由つきで使えない／新約全体は使える', !LC.usable(ix, w, ot).ok && /旧約/.test(LC.usable(ix, w, ot).reason) && LC.run(ix, w, ot) === null && LC.usable(ix, { ...w, scope: 'nt' }, ot).ok);
/* #946：条件が1つも無い探し方は、範囲のすべての節（質問に1つも答えずに検索したとき） */
const versesIn = (fn) => naive(fn).count, bare = LC.toggle(w, 'word', false);
check('条件が無いときは、範囲のすべての節（この書・この箇所）', LC.run(ix, bare, o).count === versesIn((x) => x.book === 'JHN') && LC.run(ix, { ...bare, scope: 'here' }, o).count === 5, LC.run(ix, bare, o).count);
check('語を外すと語義も外れる・語義を入れると語も入る', !LC.toggle(q, 'word', false).on.sense && LC.toggle(LC.toggle(q, 'word', false), 'sense', true).on.word);

/* 自由検索 */
const s1 = LC.suggest(ix, index, 'λογος'), s2 = LC.suggest(ix, index, '愛'), s3 = LC.suggest(ix, index, 'G26');
check('自由検索：アクセントなしの λογος → λόγος', s1[0] && s1[0].lemma === 'λόγος', s1.map((x) => x.lemma).join(' '));
check('自由検索：日本語「愛」→ 語義つきの候補', s2.length > 0 && s2.every((x) => x.sense && x.sense.label.includes('愛')), s2.slice(0, 4).map((x) => x.lemma + '：' + x.sense.label).join(' '));
check('自由検索：Strong 番号 G26 → ἀγάπη', s3.length === 1 && s3[0].lemma === 'ἀγάπη');
check('自由検索の候補はどれも1件以上当たる', [...s1, ...s2, ...s3].every((x) => LC.run(ix, LC.fromWord(x.lemma, x.strong, x.sense), null, { countOnly: true }).count > 0));

/* 履歴 */
let h = LC.remember([], w, 1000);
h = LC.remember(h.list, q, 2000, h.id);
check('履歴：直前の実行を変えたときは置き換わる', h.list.length === 1 && LC.keyOf(h.list[0].q) === LC.keyOf(q));
h.list[0].pin = true;
h = LC.remember(h.list, w, 3000, h.id);
check('履歴：ピン留めは置き換えずに残る', h.list.length === 2 && h.list.some((x) => x.pin));
for (let i = 0; i < 40; i++) h = LC.remember(h.list, LC.fromWord(ix.data.lemmas[i], '', null), 4000 + i);
check('履歴：20件まで。ピン留めは数えない', h.list.length === 21 && h.list.some((x) => x.pin), h.list.length);
check('保存の読み戻し：壊れた項目・未知の範囲は捨てる', LC.cleanList([null, { q: { on: {}, scope: 'x' } }, { id: 'a', q: JSON.parse(JSON.stringify(q)), pin: 1 }]).length === 1 && LC.cleanList('x').length === 0);
const LB = { pos: { noun: '名詞' }, morph: CD.MORPH_JA, role: CD.SYN_ROLE_JA };
check('要約と式', /^λόγος／語義/.test(LC.summary(q, LB)) && /^lemma = "λόγος" AND sense/.test(LC.formula(ix, q, o)) && /IN JHN$/.test(LC.formula(ix, q, o)), LC.formula(ix, q, o).replace('\n', ' '));

/* #742：自由な組み立て（空から）・著者を選ぶ・意味領域の全体・分布・文・並べ替え */
const b0 = LC.blank('nt');
check('空の探し方は新約のすべての節（最近・保存には入れない）', LC.run(ix, b0, o).count === versesIn(() => true) && LC.sentence(b0, LB) === '' && !LC.activeConds(b0).length);
const on = (x, c, v) => LC.toggle({ ...LC.clone(x), ...v }, c, true);
const PAUL = ix.data.meta.authors.find((a) => a.id === 'paul');
const verb = on(on(b0, 'form', { form: { class: 'verb', mood: 'imperative' } }), 'role', { role: 'v' });
same('語なし：形（動詞・命令法）＋役割（動詞）、新約全体', verb, null, (x) => x.class === 'verb' && x.mood === 'imperative' && x.role === 'v');
const paul = LC.setScope(verb, 'author', PAUL);
same('著者を選ぶ（パウロ）：いまの箇所によらない', paul, o, (x) => PAUL.books.includes(x.book) && x.class === 'verb' && x.mood === 'imperative' && x.role === 'v');
check('著者を選ぶと旧約の箇所でも使える／「この著者」は使えない', LC.run(ix, paul, ot).count === LC.run(ix, paul, o).count && !LC.usable(ix, LC.setScope(verb, 'author'), ot).ok);
check('範囲を替えると、選んだ著者は残らない', !LC.setScope(paul, 'nt').author && LC.ladder(ix, paul, o).filter((x) => x.kind === 'scope').every((x) => x.key === 'nt' && !x.q.author));
const inTop = (x, top) => { const s = CD.parseSenseValue(senseMap[x.verseId]); return !!s && s.ids.some((i) => { const r = domains.senses[`${s.strong}:${i}`]; return r && String(r[0]).startsWith(top); }); };
const love = on(b0, 'dom', { dom: { code: '025', label: 'x', all: true } });
const rl = same('意味領域の全体（下位を含む・語なし）', love, null, (x) => inTop(x, '025'));
check('意味領域の全体は、下位の1つより多い', LC.run(ix, on(b0, 'dom', { dom: { code: '025003', label: 'x' } }), null).count < rl.count);
const five = on(on(on(on(b0, 'word', { lemma: 'ἀγαπάω'.normalize('NFC') }), 'form', { form: { class: 'verb' } }), 'dom', { dom: { code: '025', label: 'x', all: true } }), 'na28', {});
const fs5 = LC.ladder(ix, five, null);
check('自由な組み立ての階段：減らない・各段は実行した件数', fs5.length === 3 && [LC.run(ix, five, null).count, ...fs5.map((x) => x.count)].every((n, i, a) => !i || n >= a[i - 1]) && fs5.every((x) => LC.run(ix, x.q, null).count === x.count), fs5.map((x) => x.key + x.count).join(' '));
const g26 = LC.setWord({ ...q, role: 's' }, { lemma: 'ἀγάπη', strong: 'G26', sense: null });
check('語を替えると語義は外れ、ほかの条件は残る', g26.on.word && !g26.on.sense && g26.sense === null && g26.role === 's' && LC.activeConds(g26)[0] === 'word');

const rw = LC.run(ix, { ...w, scope: 'nt' }, o), dn = LC.dist(ix, { ...w, scope: 'nt' }, o, rw);
const perBook = (b) => new Set(toks.filter((x) => L(x) && x.book === b).map((x) => x.verseId.slice(0, 9))).size;
check('分布（新約全体）：27書。書ごとの節の数は数え直しと同じ', dn.by === 'book' && dn.rows.length === 27 && dn.rows.every((r) => r.count === perBook(r.book)) && dn.rows.reduce((a, r) => a + r.count, 0) === rw.count);
const rc = LC.run(ix, w, o), dc = LC.dist(ix, w, o, rc);
check('分布（この書）：章ごと。当たりの無い章も 0 で返す', dc.by === 'ch' && dc.rows.length === 21 && dc.rows.some((r) => !r.count) && dc.rows.reduce((a, r) => a + r.tokens, 0) === rc.tokens);

check('文：形・役割・意味領域・語・本文の違い', LC.sentence({ ...on(five, 'role', { role: 'v' }) }, { ...LB, pos: { verb: '動詞' } }, '新約全体') === `新約全体から、形が「動詞」、役割が「動詞」、意味の分類が「x」の「${five.lemma}」を含む、本文の違いのある節を探します。`, LC.sentence(on(five, 'role', { role: 'v' }), { ...LB, pos: { verb: '動詞' } }, '新約全体'));
check('文：本文の違いだけ／語なし', LC.sentence(on(b0, 'na28', {}), LB) === '新約全体から、本文の違いのある節を探します。' && LC.sentence(on(b0, 'role', { role: 's' }), LB) === '新約全体から、役割が「主語」の語を含む節を探します。');
check('式：著者・意味領域の全体。索引が無くても書ける', /IN ROM, 1CO/.test(LC.formula(ix, paul, o)) && /domain LIKE 025\*/.test(LC.formula(ix, love, null)) && /IN JHN$/.test(LC.formula(null, w, o)));

const back1 = LC.cleanQuery(JSON.parse(JSON.stringify({ ...love, scope: 'author', author: { id: 'paul', label: 'パウロ', x: 1 }, show: 'dist' })));
check('保存の読み戻し：著者・領域の全体・並べ方が残る', back1.author.id === 'paul' && !('x' in back1.author) && back1.dom.all === true && back1.show === 'dist' && LC.cleanQuery({ ...love, show: 'zz' }).show === undefined);
check('同じ探し方か：著者・並べ方が違えば別', new Set([paul, LC.setScope(paul, 'author'), { ...paul, show: 'dist' }].map(LC.keyOf)).size === 3 && LC.keyOf(paul) === LC.keyOf(LC.clone(paul)));

/* #739 で保存した形（ord なし）→ それまでの並び（新しい順）のまま。並べ替えは実行・保存・読み戻しで崩れない */
const W3 = [0, 1, 2].map((i) => LC.fromWord(ix.data.lemmas[i], '', null));
let pl = LC.cleanList(W3.map((x, i) => ({ id: 'p' + i, q: x, at: 100 + i, pin: true, name: i ? '' : 'な' })).concat([{ id: 'h', q: w, at: 50, pin: false, name: '' }]));
const ids = () => LC.pins(pl).map((x) => x.id).join();
check('並び：#739 で保存した分は新しい順で始まる', ids() === 'p2,p1,p0' && LC.pins(pl)[2].name === 'な');
LC.movePin(pl, 'p0', -1); check('並べ替え：1つ上へ', ids() === 'p2,p0,p1');
LC.movePin(pl, 'p2', -1); LC.movePin(pl, 'p1', 1); check('並べ替え：端では動かない', ids() === 'p2,p0,p1');
pl = LC.remember(pl, W3[1], 9999).list; check('並び：実行しても変わらない', ids() === 'p2,p0,p1' && pl[0].id === 'p1');
pl = LC.cleanList(JSON.parse(JSON.stringify(pl))); check('並び：読み戻しても残る', ids() === 'p2,p0,p1');
LC.setPin(pl, 'h', true); check('保存すると一番上に入る', ids() === 'h,p2,p0,p1');
LC.setPin(pl, 'p0', false); check('保存をやめると一覧から外れ、履歴に戻る', ids() === 'h,p2,p1' && pl.some((x) => x.id === 'p0' && !x.pin && !x.name));
console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
