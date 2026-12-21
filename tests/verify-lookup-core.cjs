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
const q = LC.fromToken(t, { sense: { strong: sv.strong, ids: sv.ids, label: '' }, dom: { code: dr[0], label: 'x' } });
check('λόγος：語・語義が入り、範囲はこの書。そのまま実行できる', q.on.word && q.on.sense && q.scope === 'book' && LC.usable(ix, q, o).ok);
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
check('条件が無いときは実行しない', LC.run(ix, LC.toggle(w, 'word', false), o) === null);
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
console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
