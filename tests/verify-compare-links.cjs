#!/usr/bin/env node
/**
 * verify-compare-links.cjs — FishGate の並行箇所・相互参照の材料（キュー #685）の検証
 *
 *   L1. マタイ27:61 を含む範囲の並行箇所に、マルコ15:47 とルカ23:55 が出る（範囲の中の箇所は出さない）
 *   L2. 語の対応：MAT 27:61 のグループの箇所は w（数字の長さ＝トークン数）。数字の読み（0/3・1/4・2/5）
 *   L3. 相互参照：投票の多い順。並行箇所と重なるものに dup。データの無い節は []
 *   L4. 表記の読み（範囲・飛び・章またぎ）と、開く範囲（placeOf）
 *   L5. 記録の行（CompareData.linkRow・sameLink）と、集めたものの範囲の絞り込みに入ること
 *   L6. 生成物の健全性：_index.json の書にファイルがある。並行箇所の数字列は 0–5 だけ。相互参照の参照先は表記として読める
 *   L7. 生成レポートの必須項目（グループ数・リンク数・落とした件数・一致率）
 *
 * 実行：node tests/verify-compare-links.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', 'public');
const load = (rel) => { const ctx = { globalThis: {} }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx); return ctx; };
const CL = load('app/compare/compare-links.js').CompareLinks;
const CD = load('app/compare/compare-data.js').CompareData;
const json = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
/* 生成レポートは配信しないので public/ の外にある（キュー #805） */
const report = (dir) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'data', dir, '_report.json'), 'utf8'));

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* L1 */
const mat = json('assets/data/parallels/MAT.json');
const p1 = CL.parallelsForRange(mat, { book: 'MAT', ch: 27, from: 57, to: 61 });
const labels = p1.map((x) => x.a);
check('L1 MAT 27:57–61 の並行箇所に MRK 15:47・LUK 23:55', labels.includes('MRK 15:47') && labels.includes('LUK 23:55'), labels.join(' / '));
check('L1 範囲の中の箇所（MAT 27:57–61）は出さない', !p1.some((x) => x.b === 'MAT' && x.p.some(([c, v]) => c === 27 && v >= 57 && v <= 61)));
check('L1 同じ表記は1つ', new Set(labels).size === labels.length);
const p0 = CL.parallelsForRange(mat, { book: 'MAT', ch: 1, from: 1, to: 1 });
check('L1 並行箇所の無い節は []', Array.isArray(p0) && p0.length === 0);

/* L2 */
const mk = p1.find((x) => x.a === 'MRK 15:47');
check('L2 MRK 15:47 は語単位の表示に使える（w）', mk && mk.w === true && mk.d.length === 12, mk && mk.d);
check('L2 数字の読み', CL.alignClass('2') === 'full' && CL.alignClass('5') === 'full' && CL.alignClass('1') === 'part' && CL.alignClass('4') === 'part' && CL.alignClass('0') === 'none' && CL.alignClass('3') === 'none');

/* L3 */
const xr = json('assets/data/xrefs/MAT.json');
const x1 = CL.xrefsForVerse(xr, 27, 61);
check('L3 MAT 27:61 に相互参照がある', x1.length > 0, `${x1.length}件`);
check('L3 投票の多い順', x1.every((x, i) => i === 0 || x1[i - 1].votes >= x.votes));
const marked = CL.markDupes(CL.xrefsForVerse(xr, 27, 57), p1);
const dupRefs = marked.filter((x) => x.dup).map((x) => x.ref);
check('L3 並行箇所と重なるものに dup（27:57 の MRK 15:42-47・LUK 23:50-56・JHN 19:38-42）', ['MRK 15:42-47', 'LUK 23:50-56', 'JHN 19:38-42'].every((r) => dupRefs.includes(r)), dupRefs.join(' / '));
check('L3 重ならないものは dup なし', CL.markDupes(x1, p1).every((x) => !x.dup));
check('L3 データの無い節は []', CL.xrefsForVerse(xr, 999, 1).length === 0 && CL.xrefsForVerse(null, 1, 1).length === 0);

/* L4 */
check('L4 1節', JSON.stringify(CL.placeOf('MRK 15:47')) === JSON.stringify({ book: 'MRK', ch: 15, from: 47, to: 47 }));
check('L4 範囲', JSON.stringify(CL.placeOf('MRK 10:7-8')) === JSON.stringify({ book: 'MRK', ch: 10, from: 7, to: 8 }));
check('L4 飛び', JSON.stringify(CL.placeOf('MRK 1:32,34')) === JSON.stringify({ book: 'MRK', ch: 1, from: 32, to: 34 }));
const cr = CL.placeOf('DEU 12:32-13:1');
check('L4 章またぎは始めの章から', cr && cr.ch === 12 && cr.from === 32 && cr.to === Infinity);
check('L4 読めない表記は null', CL.placeOf('<x>') === null && CL.parseSegs('MAT x:y') === null);
check('L4 表示名', CL.displayLabel('MRK 10:7-8', { MRK: 'マルコ' }) === 'マルコ 10:7–8');
check('L4 冒頭', CL.snippet('あいうえおかきくけこ', 5) === 'あいうえお…' && CL.snippet('  あ  い ', 5) === 'あ い');

/* L5 */
const row = CD.linkRow('parallel', { book: 'MAT', ch: 27 }, 61, 'MRK 15:47');
check('L5 記録の行（並行箇所）', row && row.kind === 'parallel' && row.book === 'MAT' && row.chapter === 27 && row.verse === 61 && row.citation === 'MRK 15:47' && !('body' in row));
check('L5 記録の行（相互参照・章またぎ）', !!CD.linkRow('xref', { book: 'MAT', ch: 27 }, 61, 'DEU 12:32-13:1'));
check('L5 箇所の形でない・種類違いは null', CD.linkRow('xref', { book: 'MAT', ch: 27 }, 61, '<b>x</b>') === null && CD.linkRow('memo', { book: 'MAT', ch: 27 }, 61, 'MRK 15:47') === null && CD.linkRow('xref', { book: 'MAT', ch: 27 }, 0, 'MRK 15:47') === null);
check('L5 同じ記録', CD.sameLink(row, Object.assign({ id: 'x' }, row)) && !CD.sameLink(row, Object.assign({}, row, { kind: 'xref' })));
const inRange = CD.collectedForRange([Object.assign({ id: 'a', created_at: '1' }, row)], { book: 'MAT', ch: 27, from: 57, to: 61 });
check('L5 集めたものの範囲の絞り込みに入る', inRange.length === 1);

/* L6 */
for (const dir of ['parallels', 'xrefs']) {
  const idx = json(`assets/data/${dir}/_index.json`);
  const missing = idx.books.filter((b) => !fs.existsSync(path.join(ROOT, 'assets/data', dir, b + '.json')));
  check(`L6 ${dir}：一覧の書にファイルがある`, idx.books.length > 0 && !missing.length, `${idx.books.length}書`);
}
let badDigits = 0, badRefs = 0;
for (const b of json('assets/data/parallels/_index.json').books) {
  const d = json(`assets/data/parallels/${b}.json`);
  for (const g of Object.values(d.g)) for (const m of g) { if (!/^[0-5]*$/.test(m.d)) badDigits++; if (!CL.parseSegs(m.a)) badRefs++; }
}
check('L6 並行箇所：数字列は 0–5、表記は読める', !badDigits && !badRefs, `digits=${badDigits} refs=${badRefs}`);
let xBad = 0;
for (const b of json('assets/data/xrefs/_index.json').books) {
  const d = json(`assets/data/xrefs/${b}.json`);
  for (const arr of Object.values(d.v)) for (const [r, n] of arr) { if (!CL.parseSegs(r) || !(n >= 0)) xBad++; }
}
check('L6 相互参照：参照先は表記として読め、投票数は 0 以上', !xBad, `bad=${xBad}`);

/* L7 */
const pr = report('parallels');
check('L7 並行箇所のレポート', pr.groups > 0 && pr.verseEntries > 0 && Number.isFinite(pr.align.grkMatchRate) && Array.isArray(pr.droppedNoTarget), `groups=${pr.groups} rate=${pr.align.grkMatchRate}%`);
const xp = report('xrefs');
check('L7 相互参照のレポート', xp.linksKept > 0 && Number.isFinite(xp.droppedFromVerseMissing) && Number.isFinite(xp.droppedToVerseMissing) && xp.perVerse && xp.voteDecay.length, `kept=${xp.linksKept}`);

/* L8 書き出し：記録した箇所は後ろの節。並行箇所は別の節で、CC BY-SA の注記はその節だけ */
const AE = load('app/account/account-export.js').AccountExport;
const exp = { exported_at: '2026-12-16T00:00:00Z', collected: [
  { kind: 'memo', book: 'MAT', chapter: 27, verse: 61, body: 'メモ685', created_at: '2026-12-16T00:00:00Z' },
  { kind: 'parallel', book: 'MAT', chapter: 27, verse: 61, citation: 'MRK 15:47', created_at: '2026-12-16T00:00:01Z' },
  { kind: 'xref', book: 'MAT', chapter: 27, verse: 60, citation: 'ISA 53:9', created_at: '2026-12-16T00:00:02Z' },
] };
const txt = AE.toText(exp);
const iMemo = txt.indexOf('メモ685'), iX = txt.indexOf('記録した相互参照'), iP = txt.indexOf('記録した並行箇所');
check('L8 .txt：メモの後ろに相互参照の節、その後ろに並行箇所の節', iMemo > 0 && iX > iMemo && iP > iX);
const bySa = [...txt.matchAll(/CC BY-SA 4\.0/g)].map((m) => m.index);
check('L8 .txt：CC BY-SA の注記は並行箇所の節の中だけ', bySa.length > 0 && bySa.every((i) => i > iP));
check('L8 .txt：行は「起点 → 行き先」', /MAT 27:61 → MRK 15:47/.test(txt) && /MAT 27:60 → ISA 53:9/.test(txt));
check('L8 .txt：記録が無ければ節を出さない', !/記録した/.test(AE.toText({ exported_at: exp.exported_at, collected: [exp.collected[0]] })));
const doc = AE._buildDoc(exp);
check('L8 .docx も同じ組み立て（節2つ）', doc.links.length === 2 && doc.links[1].title === '記録した並行箇所');

/* #888：カードの本文は節の終わりまで。超えるときは句読点で切る */
{
  const short = CL.excerpt('あ'.repeat(72), 72), punct = CL.excerpt('い'.repeat(50) + '。' + 'う'.repeat(40), 72), none = CL.excerpt('え'.repeat(100), 72);
  check('L9 excerpt：上限までは全文／超えたら後ろ半分の句読点で切る／句読点が無ければ上限の字数', !short.cut && short.text.length === 72 && punct.cut && punct.text === 'い'.repeat(50) + '。' && none.cut && none.text.length === 72);
}

console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
