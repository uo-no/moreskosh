#!/usr/bin/env node
/**
 * verify-greekn-link.cjs — FishGate Phase A A3（Greekn 連動、キュー #695）の材料の検証（DOM なし）
 *
 *   N1. 検索のヒットの記録の行（CompareData.searchRow）：kind＝search・起点の節・行き先（1節の表記）・要約（body）。本文・見出し語は持たない
 *   N2. 形が合わないもの（範囲の表記・起点の節が無い・要約が空）は null。要約は空白をつめ、200字で切る（DB の check と同じ上限）
 *   N3. 二重の判定（sameLink）：同じ起点・同じ行き先なら要約が違っても同じ。起点か行き先が違えば別。並行箇所・相互参照の行とは混ざらない
 *   N4. 記録した箇所の種類（LINK_KINDS）に search。linkRow は search を作らない（要約が要るため searchRow だけ）
 *   N5. 範囲の絞り込み（collectedForRange）：起点の節で元の箇所の束に入る
 *   N6. 書き出し（.txt）とコピー（書式つき・Markdown）に「記録した検索の箇所」の節が既存の形（起点 → 行き先）で出る。要約は出さない（形を変えない）
 *   N7. 既存の形が変わらない：search の行が無ければ、書き出し・コピーの中身は従来と同じ（新しい節は出ない）
 *   N8. DB の制約（supabase/migrations/20261216040000_collected_search.sql）：kind に search、形の check に citation 5〜64・body 1〜200・lemma null。既存の種類の形はそのまま
 *
 * 実行：node tests/verify-greekn-link.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const ctx = { globalThis: {}, TextEncoder, Intl };
ctx.window = ctx;
vm.createContext(ctx);
for (const rel of ['public/app/state/book-data.js', 'public/app/compare/compare-data.js', 'public/app/account/account-export.js', 'public/app/compare/compare-links.js', 'public/app/compare/compare-viewed.js', 'public/app/compare/compare-copy.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8') + (rel.endsWith('book-data.js') ? '\nglobalThis.SB_BOOKS = SB_BOOKS; window.SB_BOOKS = SB_BOOKS;' : ''), ctx);
}
const CD = ctx.CompareData;
const AE = ctx.AccountExport;
const CC = ctx.CompareCopy;

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };

/* N1 */
const anchor = { book: 'JHN', ch: 1, verse: 1 };
const row = CD.searchRow(anchor, 'JHN 1:14', '検索「λόγος」');
check('N1 kind・起点・行き先・要約', row && row.kind === 'search' && row.book === 'JHN' && row.chapter === 1 && row.verse === 1 && row.citation === 'JHN 1:14' && row.body === '検索「λόγος」', JSON.stringify(row));
check('N1 本文・見出し語は持たない', row && !('lemma' in row) && !('sense_no' in row) && !('verse_end' in row));

/* N2 */
check('N2 範囲の表記は null（ヒットは1節）', CD.searchRow(anchor, 'JHN 1:14-16', 'x') === null);
check('N2 起点の節が無い・0 は null', CD.searchRow({ book: 'JHN', ch: 1 }, 'JHN 1:14', 'x') === null && CD.searchRow({ book: 'JHN', ch: 1, verse: 0 }, 'JHN 1:14', 'x') === null);
check('N2 要約が空なら null', CD.searchRow(anchor, 'JHN 1:14', '  \n ') === null);
const long = CD.searchRow(anchor, 'JHN 1:14', '検索「' + 'α'.repeat(300) + '」');
check('N2 要約は200字まで（末尾は …）', long && long.body.length === 200 && long.body.endsWith('…'), long && long.body.length);
check('N2 要約の空白はつめる', CD.searchRow(anchor, 'JHN 1:14', '  検索「λόγος」\n（絞り込みあり） ').body === '検索「λόγος」 （絞り込みあり）');
check('N2 SEARCH_SUMMARY_MAX＝200', CD.SEARCH_SUMMARY_MAX === 200);

/* N3 */
check('N3 同じ起点・同じ行き先は同じ（要約は問わない）', CD.sameLink(row, Object.assign({ id: 'a' }, row, { body: '検索「ἀρχή」' })));
check('N3 行き先が違えば別', !CD.sameLink(row, CD.searchRow(anchor, 'JHN 2:22', '検索「λόγος」')));
check('N3 起点が違えば別', !CD.sameLink(row, CD.searchRow({ book: 'JHN', ch: 1, verse: 2 }, 'JHN 1:14', '検索「λόγος」')));
check('N3 相互参照の行とは混ざらない', !CD.sameLink(row, CD.linkRow('xref', { book: 'JHN', ch: 1 }, 1, 'JHN 1:14')));

/* N4 */
check('N4 LINK_KINDS に search', CD.LINK_KINDS.includes('search') && CD.COLLECT_KINDS.includes('search'));
check('N4 linkRow は search を作らない', CD.linkRow('search', { book: 'JHN', ch: 1 }, 1, 'JHN 1:14') === null);
check('N4 並行箇所・相互参照の linkRow は従来どおり', !!CD.linkRow('parallel', { book: 'MAT', ch: 27 }, 61, 'MRK 15:47') && !!CD.linkRow('xref', { book: 'MAT', ch: 27 }, 61, 'DEU 12:32-13:1'));

/* N5 */
const saved = Object.assign({ id: 's1', created_at: '2026-12-16T00:00:00Z' }, row);
const inRange = CD.collectedForRange([saved, Object.assign({}, saved, { id: 's2', verse: 9 })], { book: 'JHN', ch: 1, from: 1, to: 5 });
check('N5 起点の節で元の箇所の束に入る', inRange.length === 1 && inRange[0].id === 's1');

/* N6 */
const sec = AE.LINK_SECTIONS.find((x) => x.kind === 'search');
check('N6 書き出しの節「記録した検索の箇所」', sec && sec.title === '記録した検索の箇所' && sec.notice.length === 1 && /聖書本文は含みません/.test(sec.notice[0]));
check('N6 注は Greekn と FishGate の「調べる」の両方を挙げる（#741）', /Greekn/.test(sec.notice[0]) && /FishGate の「調べる」/.test(sec.notice[0]), sec.notice[0]);
const data = { exported_at: '2026-12-16T00:00:00Z', collected: [saved] };
const txt = AE.toText(data);
check('N6 .txt に「ヨハネの福音書 1:1 → ヨハネの福音書 1:14」', txt.includes('記録した検索の箇所') && txt.includes('ヨハネの福音書 1:1 → ヨハネの福音書 1:14'), txt);
check('N6 .txt に要約は出さない（行の形は既存と同じ）', !txt.includes('検索「λόγος」'));
/* #935：コピーは「この箇所の書き出し」の一覧から。その節の項目として入る */
const copyOf = (records) => CC.build({ place: { label: 'ヨハネの福音書 1:1', url: 'https://moreskosh.com/prep/jhn/1-1' }, proposition: '', verses: [1], trs: [],
  items: CC.itemsOf({ lib: { CD, CL: ctx.CompareLinks, CV: ctx.CompareViewed }, ref: { book: 'JHN', ch: 1, from: 1, to: 1 }, records, viewed: [], senseLabel: () => '', linkLabel: (c) => (c === 'JHN 1:14' ? 'ヨハネの福音書 1:14' : c) }) });
const copy = copyOf([saved]);
check('N6 コピー（Markdown）の1節に行', copy && /### 1節\n\n- 記録した検索の箇所：.*ヨハネの福音書 1:14/.test(copy.markdown), copy && copy.markdown);
check('N6 コピー（書式つき）の1節に行', copy && /<h3>1節<\/h3><ul><li>.*記録した検索の箇所.*ヨハネの福音書 1:14/.test(copy.html), copy && copy.html);
check('N6 コピー（プレーン）の1節に行', copy && /1節\n・記録した検索の箇所：.*ヨハネの福音書 1:14/.test(copy.text), copy && copy.text);
const docx = AE.toDocx(data);
check('N6 .docx も作れる', docx && docx.length > 1000);

/* N7 */
const memo = { id: 'm1', kind: 'memo', book: 'JHN', chapter: 1, verse: 1, body: 'メモ', created_at: '2026-12-16T00:00:00Z' };
const txt0 = AE.toText({ exported_at: '2026-12-16T00:00:00Z', collected: [memo] });
check('N7 search が無ければ節は出ない（書き出し）', !txt0.includes('記録した検索の箇所'));
const copy0 = copyOf([memo]);
check('N7 search が無ければ節は出ない（コピー）', copy0 && !copy0.markdown.includes('記録した検索の箇所'));

/* N8 */
const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261216040000_collected_search.sql'), 'utf8');
check('N8 kind の check に search（既存の種類も残る）', /check \(kind in \('word_card', 'memo', 'translation', 'parallel', 'xref', 'passage', 'search'\)\)/.test(sql));
check('N8 search の形：citation 5〜64・lemma null・body 1〜200', /kind = 'search' and citation is not null and char_length\(citation\) between 5 and 64 and lemma is null\s+and body is not null and char_length\(body\) between 1 and 200/.test(sql));
check('N8 既存の形（passage・parallel/xref・memo・word_card）はそのまま', sql.includes("(kind = 'word_card' and lemma is not null and body is null)") && sql.includes("(kind in ('memo', 'translation') and body is not null)")
  && sql.includes("(kind in ('parallel', 'xref') and citation is not null and char_length(citation) between 5 and 64 and body is null and lemma is null)") && sql.includes("(kind = 'passage' and body is null and lemma is null and citation is null)"));

console.log(fail ? `\n${fail} FAIL` : '\nALL PASS');
process.exit(fail ? 1 : 0);
