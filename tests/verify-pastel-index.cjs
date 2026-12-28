#!/usr/bin/env node
/* verify-pastel-index.cjs — PasteL の索引（#828）。生成物だけの検査（入力は要らない）。件数・状態・番号・上位5件の選び方を確かめる。--show で例を表示 */
'use strict';
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const P = path.join(__dirname, '..', 'public');
const m = { exports: {} };
new Function('module', 'exports', 'require', fs.readFileSync(path.join(P, 'app/pastel/pastel-index.js'), 'utf8'))(m, m.exports, createRequire(__filename));
const PI = m.exports;
const dir = path.join(P, 'assets/data/pastel');
const J = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const ix = J('index.json');
let fail = 0;
const check = (name, ok, note) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`); };

/* 件数・ID・状態 */
const ids = Object.keys(ix.excerpts), E = ids.map((id) => PI.entry(ix, id));
const lane = (l) => E.filter((e) => e.lane === l).length;
check('件数 1,084（教父906・ヨセフス178）', ids.length === 1084 && lane('fathers') === 906 && lane('josephus') === 178, `${ids.length}（${lane('fathers')}・${lane('josephus')}）`);
const files = [...new Set(E.map((e) => e.file))], text = {}; let dup = 0;
for (const f of files) for (const [id, ja] of Object.entries(J(f + '.json').ja)) { if (text[id]) dup++; text[id] = { ja, f }; }
check('訳文は全件に1つずつあり、索引の file と合う', !dup && Object.keys(text).length === ids.length && E.every((e) => text[e.id] && text[e.id].f === e.file && text[e.id].ja.trim()));
check('data/pastel にあるのは索引と訳文のファイルだけ', fs.readdirSync(dir).sort().join() === files.map((f) => f + '.json').concat('index.json').sort().join(), `${files.length + 1}ファイル`);
/* 人が確認したものが出たら、この検査は scripts/pastel/review.json の件数と合わせる */
const reviewed = Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '../scripts/pastel/review.json'), 'utf8')).excerpts);
check('review.json に無い抜粋はすべて「未確認の下訳」', E.every((e) => reviewed.includes(e.id) || (e.status === 'draft_unconfirmed' && e.statusLabel === '未確認の下訳')), `確認済み ${reviewed.length}`);
check('全件に著者・文書・時代・出典・ライセンスがある', E.every((e) => e.author_ja && e.work_ja && e.era && e.source && e.licence === 'CC BY-SA 4.0'));

/* 箇所：口語訳に在る節だけ */
let links = 0, bad = 0; const spots = [];
for (const [b, cs] of Object.entries(ix.verses)) for (const [c, vs] of Object.entries(cs)) {
  const ja = JSON.parse(fs.readFileSync(path.join(P, 'translations/JA1955', b, c + '.json'), 'utf8')).verses;
  spots.push([b, c]);
  for (const [v, list] of Object.entries(vs)) { spots.push([b, c, +v]); if (!ja[v]) bad++; for (const [id, g, s] of list) { links++; if (!ix.excerpts[id] || !ix.grades[g] || !(s > 0)) bad++; } }
}
check('索引の節はすべて口語訳にあり、抜粋・区分・score が正しい', !bad, `${links}件`);
/* 番号の読み替え（七十人訳 → 口語訳）：抜粋の訳文に決まった語があることで確かめる */
const hit = (b, c, v, id, re) => check(`番号 ${b} ${c}:${v} → ${id}`, PI.find(ix, b, c, v).some((e) => e.id === id) && re.test(text[id].ja), '');
const who = (b, c, v) => PI.find(ix, b, c, v).map((e) => e.id);
hit('PSA', 119, 121, 'PL-T0-0008', /./); // 七十人訳118:121
hit('MIC', 5, 2, 'PL-T3b-0015', /ベツレヘム/); // 5:1
hit('JOL', 2, 29, 'PL-T1-0101', /./); // 3:2
hit('PRO', 31, 20, 'PL-T3a-0138', /./); // 31b:20
hit('DEU', 29, 13, 'PL-T0-0035', /アブラハム/); // 29:12
hit('JHN', 1, 51, who('JHN', 1, 51)[0], /天/); // 1:52
check('番号 PSA 118:121 は無い（119篇へ移っている）', !who('PSA', 118, 121).length);

/* 選び方：全部の章・節で規則を別の書き方で確かめる */
const errs = {}; const err = (k, s) => { (errs[k] = errs[k] || []).push(s.join(' ')); };
for (const s of spots) {
  const all = PI.find(ix, ...s), r = PI.select(ix, ...s);
  for (const [name, items, total] of [['fathers', r.fathers, r.fathersTotal], ['josephus', r.background, r.backgroundTotal]]) {
    const pool = all.filter((e) => e.lane === name), kept = PI.fold(pool);
    if (items.some((e) => e.lane !== name)) err('レーンが混ざらない', s);
    if (items.length !== Math.min(5, total) || total !== kept.length) err('5件まで', s);
    if (kept.reduce((n, e) => n + 1 + e.folded.length, 0) !== pool.length) err('畳んだ分も失わない', s);
    const g = items.map((e) => e.grade).join('');
    if (!/^A*B*$/.test(g)) err('直接引用が前', s);
    const nA = kept.filter((e) => e.grade === 'A').length;
    if (items.filter((e) => e.grade === 'A').length !== Math.min(5, nA)) err('言及は直接引用で埋まらない分だけ', s);
    for (const k of ['A', 'B']) { const o = items.filter((e) => e.grade === k).map((e) => e.order); if (o.some((x, i) => i && x < o[i - 1])) err('段の中は時代順', s); }
    const tiers = (l) => new Set(l.map((e) => e.order)).size;
    const A = items.filter((e) => e.grade === 'A');
    if (tiers(A) !== Math.min(A.length, tiers(kept.filter((e) => e.grade === 'A')))) err('時代の違う証人を優先', s);
    for (let i = 0; i < items.length; i++) for (let j = 0; j < i; j++) if (items[i].doc === items[j].doc && items[i].grade === items[j].grade && items[i].main.some((v) => items[j].main.includes(v))) err('同じ文書の同じ節は1件', s);
  }
}
for (const k of ['レーンが混ざらない', '5件まで', '畳んだ分も失わない', '直接引用が前', '言及は直接引用で埋まらない分だけ', '段の中は時代順', '時代の違う証人を優先', '同じ文書の同じ節は1件']) check(`選び方（${spots.length}箇所）：${k}`, !errs[k], (errs[k] || []).slice(0, 3).join(' / '));

/* 仕様の4箇所 */
const n = (...s) => { const r = PI.select(ix, ...s); return [r.fathersTotal, r.backgroundTotal]; };
check('空振り：ルツ記1章・オバデヤ書1章は空', [n('RUT', 1), n('OBA', 1)].every((x) => !x[0] && !x[1]));
check('空振り：無い書・無い章でも落ちない', !n('XXX', 1)[0] && !n('GEN', 99)[0]);
check('ルカ2章は当たりがある', n('LUK', 2)[0] > 0, n('LUK', 2).join('・'));
check('イザヤ53章は5件を超える', n('ISA', 53)[0] > 5, n('ISA', 53).join('・'));

/* 範囲の重なる抜粋は、長い方1件に畳む（#872） */
const ex = (id, a, b, doc) => ({ id, doc: doc || 'd', section_start: a, section_end: b, grade: 'A', score: 1 });
const fs1 = (...l) => PI.foldSections(l).map((e) => e.id + (e.folded.length ? '<' + e.folded.join(',') : '')).join(' ');
check('1.18 と 1.18–1.19 は長い方に畳む（並び順に依らない）', fs1(ex('a', '1.18', '1.18'), ex('b', '1.18', '1.19')) === 'b<a' && fs1(ex('b', '1.18', '1.19'), ex('a', '1.18', '1.18')) === 'b<a');
check('範囲が重ならない・文書が違う・範囲が無いものは畳まない', fs1(ex('a', '1.5', '1.6'), ex('b', '1.18', '1.19'), ex('c', '1.18', '1.18', 'e'), ex('d', '', ''), ex('f', '', '')) === 'a b c d f');
check('番号の短い終わり（1.20〜2）は章の末まで。長い方に畳む', fs1(ex('a', '2.3', '2.3'), ex('b', '1.20', '2')) === 'b<a');
const jn = PI.select(ix, 'JHN', 1, 1, 14).fathers.filter((e) => e.author_en === 'Irenaeus of Lyons');
check('ヨハネ1:1-14：イレナイオスは1件（1.18–1.19）', jn.length === 1 && jn[0].id === 'PL-T2-0012' && jn[0].folded.includes('PL-T2-0011'), jn.map((e) => e.id).join());

/* 後から層を足せる・状態を変えられる */
const x = JSON.parse(JSON.stringify(ix));
x.tiers.push({ id: 'T4', lane: 'fathers', era: '4世紀' }); x.docs.test = { ...x.docs['2042-001'], tier: 'T4', author_en: 'Test' };
x.status.human_checked = '人の確認済み'; x.excerpts['PL-T4-0001'] = ['test', '', '', 't4-1', 'human_checked']; x.verses.ISA['53']['2'].push(['PL-T4-0001', 'A', 20]);
const t4 = PI.select(x, 'ISA', 53, 2).fathers;
check('層を足すと、索引に行を足すだけで最後の時代として出る', t4[t4.length - 1].id === 'PL-T4-0001' && t4[t4.length - 1].statusLabel === '人の確認済み');

if (process.argv.includes('--show')) for (const s of [['DEU', 3], ['LUK', 2], ['ISA', 53], ['ISA', 7, 14], ['GEN', 1, 1, 3], ['RUT', 1]]) {
  const r = PI.select(ix, ...s);
  console.log(`\n${s.join(' ')}：教父 ${r.fathersTotal}（抜粋 ${PI.find(ix, ...s).filter((e) => e.lane === 'fathers').length}）・背景 ${r.backgroundTotal}`);
  for (const e of r.fathers.concat(r.background)) console.log(`  ${e.gradeLabel}\t${e.era}\t${e.author_ja}『${e.work_ja}』${e.section_start}\t節 ${e.verses.join(',')}\t${e.score}\t${e.id}${e.folded.length ? '（畳んだ ' + e.folded.length + '）' : ''}`);
}
console.log(fail ? `\nFAIL ${fail}` : '\nALL PASS');
process.exit(fail ? 1 : 0);
