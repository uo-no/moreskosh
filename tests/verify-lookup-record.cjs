#!/usr/bin/env node
/**
 * verify-lookup-record.cjs — 「用例を調べる」の結果から作る箇所の記録（キュー #921）の材料の検証（DOM なし）
 *
 *   R1. 記録の行（CompareData.lookupRow）：search の形のまま（lemma・本文は持たない）。Strong・語義番号は列に、見出し語を含む語の表記は要約の後ろに。200字を超えない
 *   R2. 二重の判定（sameLink）：同じ箇所の用例でも語・語義が違えば別。語を持たない以前の行は同じ。Greekn の行とは混ざらない
 *   R3. メモの結び付け（memoTag・lookupOfMemo）：語ごとに分かれる
 *   R4. 書き出し（.txt）とコピーに、語と、どの用例のメモかが出る
 *
 * 実行：node tests/verify-lookup-record.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const ctx = { globalThis: {}, TextEncoder, Intl };
ctx.window = ctx;
vm.createContext(ctx);
for (const rel of ['public/app/state/book-data.js', 'public/app/compare/compare-data.js', 'public/app/compare/record-memo.js', 'public/app/account/account-export.js', 'public/app/compare/compare-links.js', 'public/app/compare/compare-viewed.js', 'public/app/compare/compare-copy.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8') + (rel.endsWith('book-data.js') ? '\nglobalThis.SB_BOOKS = SB_BOOKS; window.SB_BOOKS = SB_BOOKS;' : ''), ctx);
}
const CD = ctx.CompareData, RM = ctx.RecordMemo, AE = ctx.AccountExport, CC = ctx.CompareCopy;

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };

const anchor = { book: 'MAT', ch: 25, verse: 14 };
const W = { lemma: 'ἄνθρωπος', strong: 'G444', ids: ['1'] };
const row = CD.lookupRow(anchor, 'MAT 21:28', 'ἄνθρωπος・この書', W);
check('R1 search の形のまま（lemma を持たない）', row && row.kind === 'search' && row.citation === 'MAT 21:28' && !('lemma' in row), JSON.stringify(row));
check('R1 Strong・語義番号は列に', row.strong === 'G444' && row.sense_no === '1');
check('R1 本文に条件の要約と語', row.body === '調べる「ἄνθρωπος・この書」 ἄνθρωπος（G444） 語義 1' && CD.isLookupRow(row), row.body);
const many = CD.lookupRow(anchor, 'MAT 21:28', 'x', { lemma: 'λόγος', strong: 'G3056', ids: ['10', '2'] });
check('R1 語義の候補は番号順で「候補」', many.sense_no === '2|10' && /語義 2・10（候補）$/.test(many.body), many.body);
const long = CD.lookupRow(anchor, 'MAT 21:28', 'あ'.repeat(400), W);
check('R1 長い要約でも200字以内で、語は切れない', long.body.length <= CD.SEARCH_SUMMARY_MAX && long.body.endsWith('ἄνθρωπος（G444） 語義 1'), `${long.body.length}`);
const bare = CD.lookupRow(anchor, 'MAT 21:28', 'x', { lemma: 'ἄνθρωπος' });
check('R1 語義が無ければ付けない', bare.sense_no === null && bare.strong === null && !bare.body.includes('語義'));

const saved = Object.assign({ id: 'a' }, row);
const other = CD.lookupRow(anchor, 'MAT 21:28', 'x', { lemma: 'τέκνον', strong: 'G5043', ids: ['1'] });
check('R2 同じ語は同じ記録（要約は問わない）', CD.sameLink(saved, CD.lookupRow(anchor, 'MAT 21:28', '別の条件', W)));
check('R2 語が違えば別', !CD.sameLink(saved, other));
check('R2 語義が違えば別', !CD.sameLink(saved, CD.lookupRow(anchor, 'MAT 21:28', 'x', Object.assign({}, W, { ids: ['2'] }))));
const legacy = { id: 'l', kind: 'search', book: 'MAT', chapter: 25, verse: 14, citation: 'MAT 21:28', body: '調べる「ἄνθρωπος」', strong: null, sense_no: null };
check('R2 語を持たない以前の行は同じ', CD.sameLink(legacy, row));
const greekn = Object.assign({ id: 'g' }, CD.searchRow(anchor, 'MAT 21:28', '検索「ἄνθρωπος」'));
check('R2 Greekn の行とは混ざらない', !CD.sameLink(greekn, row));

check('R3 メモの結び付けは語ごと', RM.tagOf(row) === 'MAT 21:28 G444' && RM.tagOf(other) === 'MAT 21:28 G5043' && RM.tagOf(legacy) === 'MAT 21:28' && RM.tagOf(greekn) === 'MAT 21:28');
const memo = { id: 'm', kind: 'memo', book: 'MAT', chapter: 25, verse: 14, citation: RM.tagOf(row), body: '人が主語の譬え' };
const items = [saved, Object.assign({ id: 'b' }, other), memo];
check('R3 メモから用例の記録が引ける', AE.lookupOfMemo(items, memo).id === 'a');
check('R3 記録からメモが引ける', RM.textOf(items, saved) === '人が主語の譬え' && RM.textOf(items, items[1]) === '');

const txt = AE.toText({ collected: items, exported_at: '2026-12-28T00:00:00Z' });
check('R4 書き出しに用例の箇所・語・語義', /マタイの福音書 25:14 → マタイの福音書 21:28　調べる「ἄνθρωπος・この書」 ἄνθρωπος（G444） 語義 1/.test(txt), txt);
check('R4 書き出しのメモに、どの用例か', txt.includes('自分のメモ（用例 マタイの福音書 21:28）') && txt.includes('人が主語の譬え'), txt);
/* #935：コピーは「この箇所の書き出し」の一覧から。初期チェックの項目（記録）で組み立てる */
const listed = CC.itemsOf({ lib: { CD, CL: ctx.CompareLinks, CV: ctx.CompareViewed }, ref: { book: 'MAT', ch: 25, from: 14, to: 14 }, records: items, viewed: [], senseLabel: () => '', linkLabel: (c) => (/^MAT 21:28/.test(c) ? 'マタイの福音書 21:28' : c) });
const doc = CC.build({ place: { label: 'マタイの福音書 25:14' }, proposition: '', verses: [14], trs: [], items: listed.filter((x) => CC.picked(x, {})) });
for (const k of ['html', 'text', 'markdown']) check(`R4 コピー（${k}）に語と用例のメモ`, doc[k].includes('ἄνθρωπος（G444） 語義 1') && doc[k].includes('（用例 マタイの福音書 21:28）'), doc[k]);

console.log(fail ? `\n${fail} 件 FAIL` : '\nすべて PASS');
process.exit(fail ? 1 : 0);
