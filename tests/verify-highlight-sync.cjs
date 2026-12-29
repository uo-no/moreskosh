#!/usr/bin/env node
/**
 * verify-highlight-sync.cjs — ハイライト連動（キュー #692・FishGate Phase A A2）の純粋な部分の検証
 *
 * 確かめること：
 *   1. 端末の線（app-storage.js）：既存データ（印なし）を読める。引いた・色を替えた線は未取り込みに戻る。取り込みの印は利用者ごと。線は消えない
 *   2. 対象の検証（verifyOne）：本文データ（bible_data の実データ LUK 1）で、語の位置・節を確かめ、語単位なら表層形を返す。無い語・節は ok:false。データが無ければ null
 *   3. 取り込みの計画（planImport）：新しい線＝作る、同じ対象・同じ色＝重複、同じ対象・違う色＝後に付けた方（後勝ち）、無い対象＝取り込まない、
 *      確かめられない＝次の機会、取り込み済みの印のある線＝対象外
 *   4. 知らせの文（importMessage）：取り込んだ件数・重複で省いた件数が入る。何も無ければ null
 *   5. 行の形（toRow・fromRow）：節単位はトークン位置・表層形を持たない。色は4色だけ
 *   6. 昇格の記録の形（CompareData.highlightRecordRow）：1語＝語カード（語義番号なし）、節単位・複数語＝記録した節。同じ記録の判定
 *   7. 範囲のハイライト（highlightsForRange）：開いている範囲の節だけ、節順・節単位を先
 *   8. コピー（CompareCopy）：記録した節は「記録した節」の節に出る。ハイライト（記録ではない）は入らない
 *
 * 実行：node tests/verify-highlight-sync.cjs
 */
'use strict';
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
/* ブラウザと同じく、window を持つ文脈へ読み込む（package.json が ESM のため require では読まない） */
function load(rel) {
  const ctx = { globalThis: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  return ctx;
}
const HS = load('public/assets/js/highlight-sync.js').HighlightSync;
const CD = load('public/app/compare/compare-data.js').CompareData;

const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail }); }

/* ── 1. 端末の線 ── */
function storageWith(raw) {
  const mem = { app_user_data: raw == null ? null : JSON.stringify(raw) };
  const ctx = { localStorage: { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/assets/js/app-storage.js'), 'utf8'), ctx);
  return { S: ctx.App.storage, mem };
}
{
  const old = { version: 1, highlights: [
    { book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: 3, color: 'yellow', createdAt: 1000 },
    { book: 'LUK', chapter: 1, verse: 2, tokenStart: null, tokenEnd: null, color: 'pink', createdAt: 2000 },
  ] };
  const { S, mem } = storageWith(old);
  const list = S.getHighlights();
  check('1a 既存データ（印なし）を読める：2件・updatedAt は createdAt・取り込みの印は空・pink は red', list.length === 2 && list[0].updatedAt === 1000 && list[0].importedFor.length === 0 && list[1].color === 'red', JSON.stringify(list));
  S.markHighlightsImported([list[0]], 'u1', false);
  S.markHighlightsImported([list[1]], 'u1', true);
  const l2 = S.getHighlights();
  check('1b 取り込みの印（利用者ごと）。対象が無かった線には importInvalid。線は消えない', l2.length === 2 && l2[0].importedFor.join() === 'u1' && !l2[0].importInvalid && l2[1].importInvalid === true, JSON.stringify(l2));
  S.markHighlightsImported([list[0]], 'u2', false);
  check('1c 別の利用者の印は足される', S.getHighlights()[0].importedFor.join() === 'u1,u2');
  S.updateHighlightColor(list[0], 'green');
  const l3 = S.getHighlights();
  check('1d 色を替えた線は未取り込みに戻り、updatedAt が進む', l3[0].color === 'green' && l3[0].importedFor.length === 0 && l3[0].updatedAt > 1000, JSON.stringify(l3[0]));
  S.addHighlight({ book: 'LUK', chapter: 1, verse: 4, tokenStart: null, tokenEnd: null, color: 'blue' });
  const l4 = S.getHighlights();
  check('1e 新しく引いた線は未取り込み', l4.length === 3 && l4[0].verse === 4 && l4[0].importedFor.length === 0);
  check('1f 保存した形に印が入る（再読み込みしても残る）', /"importedFor":\["u1"\]/.test(mem.app_user_data) && /"importInvalid":true/.test(mem.app_user_data));
}

/* ── 2. 対象の検証（実データ） ── */
const luk1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/bible_data/nt/LUK/1.json'), 'utf8'));
{
  const t3 = luk1.find((t) => t.verse === '1' && t.tokenIndex === '3');
  const v1 = HS.verifyOne(luk1, { book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: 3 });
  check('2a 1語：表層形を返す', v1 && v1.ok && v1.surface === t3.text, JSON.stringify(v1));
  const t4 = luk1.find((t) => t.verse === '1' && t.tokenIndex === '4');
  const v2 = HS.verifyOne(luk1, { book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: 4 });
  check('2b 範囲：語を空白でつなぐ', v2 && v2.ok && v2.surface === `${t3.text} ${t4.text}`, JSON.stringify(v2));
  const v3 = HS.verifyOne(luk1, { book: 'LUK', chapter: 1, verse: 2, tokenStart: null, tokenEnd: null });
  check('2c 節単位：ok・表層形なし', v3 && v3.ok && v3.surface === null);
  const v4 = HS.verifyOne(luk1, { book: 'LUK', chapter: 1, verse: 1, tokenStart: 999, tokenEnd: 999 });
  check('2d 無い語の位置は ok:false', v4 && v4.ok === false);
  const v5 = HS.verifyOne(luk1, { book: 'LUK', chapter: 1, verse: 99, tokenStart: null, tokenEnd: null });
  check('2e 無い節は ok:false', v5 && v5.ok === false);
  check('2f 本文データが無ければ null（確かめられない）', HS.verifyOne(null, { book: 'LUK', chapter: 1, verse: 1 }) === null);
  const lxx = [{ ref: 'GEN 1:1!1', text: 'ἐν' }, { ref: 'GEN 1:1!2', text: 'ἀρχῇ' }];
  const v6 = HS.verifyOne(lxx, { book: 'GEN', chapter: 1, verse: 1, tokenStart: 1, tokenEnd: 2 });
  check('2g 七十人訳の形（verse・tokenIndex の欄が無く ref だけ）でも確かめられる', v6 && v6.ok && v6.surface === 'ἐν ἀρχῇ', JSON.stringify(v6));
}

/* ── 3. 取り込みの計画 ── */
{
  const H = (verse, ts, color, upd, imp) => ({ book: 'LUK', chapter: 1, verse, tokenStart: ts, tokenEnd: ts, color, createdAt: 1, updatedAt: upd || 1, importedFor: imp || [] });
  const local = [
    H(1, 3, 'yellow'),              // 新しい（語）
    H(2, null, 'blue'),             // 新しい（節）
    H(3, 1, 'green'),               // 重複（同じ色）
    H(3, 2, 'red', Date.parse('2026-12-16T00:00:00Z')),   // 色違い・端末が新しい → 色を替える
    H(3, 3, 'red', Date.parse('2026-12-01T00:00:00Z')),   // 色違い・アカウントが新しい → 重複扱い
    H(1, 999, 'yellow'),            // 無い対象
    H(5, 1, 'yellow'),              // 確かめられない
    H(4, 1, 'yellow', 1, ['u1']),   // 取り込み済み
  ];
  const rows = [
    { id: 'a', book: 'LUK', chapter: 1, verse: 3, token_start: 1, token_end: 1, color: 'green', updated_at: '2026-12-10T00:00:00Z' },
    { id: 'b', book: 'LUK', chapter: 1, verse: 3, token_start: 2, token_end: 2, color: 'yellow', updated_at: '2026-12-10T00:00:00Z' },
    { id: 'c', book: 'LUK', chapter: 1, verse: 3, token_start: 3, token_end: 3, color: 'blue', updated_at: '2026-12-10T00:00:00Z' },
  ];
  const verdicts = new Map();
  for (const h of local) {
    if (h.verse === 5) continue;
    verdicts.set(HS.keyOf(h), h.tokenStart === 999 ? { ok: false } : { ok: true, surface: h.tokenStart == null ? null : `w${h.tokenStart}` });
  }
  const p = HS.planImport(local, rows, 'u1', verdicts);
  check('3a 新しい線（語・節）を作る', p.inserts.length === 2 && p.inserts[0].token_start === 3 && p.inserts[0].surface === 'w3' && p.inserts[1].token_start === null && p.inserts[1].surface === null, JSON.stringify(p.inserts));
  check('3b 同じ対象・同じ色は重複（作らない）／色違いでアカウントの方が新しいものも重複（アカウントの色を残す）', p.dupes === 2, String(p.dupes));
  check('3c 同じ対象・違う色で端末の方が新しいものは色を替える（後勝ち）', p.recolors.length === 1 && p.recolors[0].id === 'b' && p.recolors[0].color === 'red', JSON.stringify(p.recolors));
  check('3d 本文データに無い対象は取り込まない（数える）', p.invalid.length === 1 && p.invalid[0].tokenStart === 999);
  check('3e 確かめられない線は次の機会', p.deferred.length === 1 && p.deferred[0].verse === 5);
  check('3f 取り込み済みの印のある線は対象外。取り込み済みにする線＝作る・重複・色替え', p.done.length === 5 && !p.done.some((h) => h.verse === 4));
  const again = HS.planImport(local.map((h) => Object.assign({}, h, { importedFor: ['u1'] })), rows, 'u1', verdicts);
  check('3g 全部に印が付いた後は、何も作らない（再ログインで二重にならない）', !again.inserts.length && !again.dupes && !again.recolors.length && !again.done.length);
  const other = HS.planImport([H(4, 1, 'yellow', 1, ['u1'])], [], 'u2', new Map([[HS.keyOf(H(4, 1)), { ok: true, surface: 'w1' }]]));
  check('3h 別の利用者には、その印は効かない', other.inserts.length === 1);
}

/* ── 4. 知らせの文 ── */
{
  const m = HS.importMessage({ inserted: 2, dupes: 1, recolored: 0, invalid: 0, deferred: 0 });
  check('4a 取り込んだ件数と重複で省いた件数', m === 'この端末のハイライトを、アカウントに2件取り込みました（重複していた1件は省きました）。', m);
  const m2 = HS.importMessage({ inserted: 0, dupes: 0, recolored: 1, invalid: 2, deferred: 1 });
  check('4b 色替え・取り込めなかった件数・次の機会の件数も黙らない', /1件は、後から付けた方の色/.test(m2) && /見つからなかった2件は取り込まず/.test(m2) && /1件は確かめられなかった/.test(m2), m2);
  check('4c 何も無ければ null', HS.importMessage({ inserted: 0, dupes: 0 }) === null && HS.importMessage(null) === null);
}

/* ── 5. 行の形 ── */
{
  const r1 = HS.toRow({ book: 'LUK', chapter: '1', verse: '2', tokenStart: null, tokenEnd: null, color: 'blue' }, 'x');
  check('5a 節単位：トークン位置・表層形は null', r1.token_start === null && r1.token_end === null && r1.surface === null && r1.chapter === 1);
  const r2 = HS.toRow({ book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: null, color: 'pink' }, 'λόγος');
  check('5b 語単位：終わりが無ければ始まりと同じ。決まっていない色は黄', r2.token_end === 3 && r2.color === 'yellow' && r2.surface === 'λόγος');
  const f = HS.fromRow({ id: 'x', book: 'LUK', chapter: 1, verse: 1, token_start: 3, token_end: 3, color: 'red', surface: 'πολλοὶ', promoted_item_id: 'c1', created_at: '2026-12-16T00:00:00Z', updated_at: '2026-12-16T01:00:00Z' });
  check('5c アカウントの行 → 読書モードの形（色はそのまま）', f.tokenStart === 3 && f.color === 'red' && f.promotedItemId === 'c1' && f.updatedAt > f.createdAt);
  check('5d 鍵は端末の形とアカウントの形で一致', HS.keyOf(f) === HS.keyOf({ book: 'LUK', chapter: 1, verse: 1, token_start: 3, token_end: 3 }));
}

/* ── 6. 昇格の記録の形 ── */
{
  const tok = luk1.find((t) => t.verse === '1' && t.tokenIndex === '3');
  const w = CD.highlightRecordRow({ book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: 3 }, tok);
  check('6a 1語の線 → 語カード（見出し語・Strong。語義番号は持たない）', w && w.kind === 'word_card' && w.lemma === tok.lemma && w.strong === tok.strong && w.sense_no === null && w.body === undefined, JSON.stringify(w));
  const p1 = CD.highlightRecordRow({ book: 'LUK', chapter: 1, verse: 2, tokenStart: null, tokenEnd: null }, null);
  const p2 = CD.highlightRecordRow({ book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: 5 }, null);
  check('6b 節単位・複数語の線 → 記録した節（箇所だけ）', p1.kind === 'passage' && p2.kind === 'passage' && Object.keys(p1).join() === 'kind,book,chapter,verse');
  check('6c 1語なのに語が分からなければ作らない', CD.highlightRecordRow({ book: 'LUK', chapter: 1, verse: 1, tokenStart: 3, tokenEnd: 3 }, null) === null);
  check('6d 同じ記録：語カードは語義番号を問わない', CD.sameHighlightRecord(Object.assign({}, w, { sense_no: '2' }), w) && !CD.sameHighlightRecord(Object.assign({}, w, { verse: 2 }), w));
  check('6e 同じ記録：記録した節は箇所で', CD.sameHighlightRecord(p1, { kind: 'passage', book: 'LUK', chapter: 1, verse: 2, id: 'z' }) && !CD.sameHighlightRecord(p1, p2));
  check('6f 記録の種類に passage がある（並びは最後）', CD.COLLECT_KINDS[CD.COLLECT_KINDS.length - 1] === 'passage');
}

/* ── 7. 範囲のハイライト ── */
{
  const list = [
    { book: 'LUK', chapter: 1, verse: 3, tokenStart: 2 },
    { book: 'LUK', chapter: 1, verse: 1, tokenStart: null },
    { book: 'LUK', chapter: 1, verse: 3, tokenStart: null },
    { book: 'LUK', chapter: 1, verse: 9, tokenStart: null },
    { book: 'LUK', chapter: 2, verse: 1, tokenStart: null },
    { book: 'MRK', chapter: 1, verse: 1, tokenStart: null },
  ];
  const got = CD.highlightsForRange(list, { book: 'LUK', ch: 1, from: 1, to: 4 }).map((h) => `${h.verse}:${h.tokenStart}`);
  check('7a 範囲の節だけ・節順・節単位を先', got.join(',') === '1:null,3:null,3:2', got.join(','));
  check('7b 無い範囲は空', CD.highlightsForRange(list, { book: 'JHN', ch: 1, from: 1, to: 5 }).length === 0);
}

/* ── 8. コピー ── */
{
  const ctx = { globalThis: {}, TextEncoder, Intl };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const rel of ['public/app/account/account-export.js', 'public/app/compare/compare-data.js', 'public/app/compare/compare-links.js', 'public/app/compare/compare-viewed.js', 'public/app/compare/compare-copy.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  /* #935：コピーは「この箇所の書き出し」の一覧から。節の順に、その節の項目として入る */
  const CC = ctx.CompareCopy, lib = { CD: ctx.CompareData, CL: ctx.CompareLinks, CV: ctx.CompareViewed };
  const build = (records) => CC.build({ place: { label: 'ルカの福音書 1:1–4', url: 'https://moreskosh.com/prep/luk/1-1-4' }, proposition: '', verses: [1, 2, 3, 4], trs: [], items: CC.itemsOf({ lib, ref: { book: 'LUK', ch: 1, from: 1, to: 4 }, records, viewed: [], senseLabel: () => '', linkLabel: (c) => c }).filter((x) => CC.picked(x, {})) });
  const passage = { id: 'c', kind: 'passage', book: 'LUK', chapter: 1, verse: 2 };
  const doc = build([{ id: 'a', kind: 'memo', book: 'LUK', chapter: 1, verse: 1, body: 'メモ' }, { id: 'b', kind: 'word_card', book: 'LUK', chapter: 1, verse: 1, lemma: 'πολύς', strong: 'G4183', sense_no: null }, passage]);
  check('8a 記録した節がコピーに出る（3形）。その節の見出しの下', /<h3>2節<\/h3><ul><li>記録した節<\/li><\/ul>/.test(doc.html) && /2節[\s\S]*・記録した節/.test(doc.text) && /### 2節\n\n- 記録した節/.test(doc.markdown) && doc.text.indexOf('πολύς') < doc.text.indexOf('記録した節'), doc.html);
  const only = build([passage]);
  check('8b 記録した節だけでもコピーできる', only && /記録した節/.test(only.text));
  check('8c 記録の行が無ければ null（ハイライトそのものは記録ではないので入らない）', build([]) === null);
}

let fail = 0;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok || r.detail == null ? '' : `\n     ${r.detail}`}`);
  if (!r.ok) fail++;
}
console.log(`\n${results.length - fail}/${results.length} PASS`);
process.exit(fail ? 1 : 0);
