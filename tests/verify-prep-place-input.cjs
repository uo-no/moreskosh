/**
 * verify-prep-place-input.cjs — FishGate のダッシュボードの箇所入力（キュー #671、app/prep/place-input.js）と
 * カードの中身（app/prep/dashboard-picks.js）の確認。
 * 実行: node tests/verify-prep-place-input.cjs
 *
 *   P1. 仕様の受け付け形：「ルカ 1:1–2」「ルカ1章1–2節」「ルカ1章」「Luk 1:1–2」「ローマ 8章」が既存の箇所URL（placePath）になる
 *   P2. 略名・数つきの書名（1ヨハネ・ヨハネの手紙 第一・第一ヨハネ）、ほかの訳の書名（ヘブライ・エフェソ・による福音書）、全角数字、章またぎ
 *   P2b. 旧約の書名の短い形（イザヤ・ヨシュア）、上・下で数える形、口語訳・新共同訳の書名、篇（キュー #830）。画面に出す短い書名は変わらない
 *   P3. 読めないもの（書名不明・章が多すぎる・終わりが始めより前・数なし・空）は null
 *   P4. カードは各3枚。語カードは日本語・ギリシャ語・Strong 番号・実在する書と章を持つ。説教のアウトライン風の長文を持たない
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { globalThis: {} };
ctx.window = ctx;
vm.createContext(ctx);
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'public', ...p), 'utf8');
vm.runInContext(read('app', 'compare', 'compare-data.js'), ctx);
vm.runInContext(read('app', 'prep', 'place-input.js'), ctx);
vm.runInContext(read('app', 'prep', 'dashboard-picks.js'), ctx);
vm.runInContext(read('app', 'state', 'book-data.js') + ';globalThis.__SB = SB_BOOKS;', ctx);
const CD = ctx.CompareData;
const P = ctx.PrepPlaceInput;
const PICKS = ctx.PrepPicks;
const SB = ctx.globalThis.__SB || ctx.__SB;
const BOOKS = SB.nt.map((b) => ({ key: b.key, name: b.name, chapters: b.ch })).concat(SB.ot.map((b) => ({ key: b.key, name: b.name, chapters: b.ch, ot: true })));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); }
}
const path_ = (s) => P.toPath(s, BOOKS, CD);

/* P1 */
const P1 = { 'ルカ 1:1–2': '/prep/luk/1-1-2', 'ルカ1章1–2節': '/prep/luk/1-1-2', 'ルカ1章': '/prep/luk/1', 'Luk 1:1–2': '/prep/luk/1-1-2', 'ローマ 8章': '/prep/rom/8' };
for (const [s, want] of Object.entries(P1)) check(`P1 「${s}」→ ${want}`, path_(s) === want, path_(s));

/* P2 */
const P2 = {
  'ルカ 1:5': '/prep/luk/1-5', 'ローマ 8': '/prep/rom/8', '1ヨハネ 4:7–12': '/prep/1jn/4-7-12', 'ヨハネの手紙 第一 4:7': '/prep/1jn/4-7',
  '第一ヨハネ4:7': '/prep/1jn/4-7', 'ヨハネ 3:16': '/prep/jhn/3-16', 'ヘブル 11:1': '/prep/heb/11-1', 'ヘブライ人への手紙 11:1': '/prep/heb/11-1',
  'エフェソ 1:3-14': '/prep/eph/1-3-14', 'マタイによる福音書 5:3〜12': '/prep/mat/5-3-12', 'ローマの信徒への手紙 8:28': '/prep/rom/8-28',
  'ルカ 1:1–2:3': '/prep/luk/1-1-2-3', 'ルカ 1:1–1:4': '/prep/luk/1-1-4', '使徒 2:1–13': '/prep/act/2-1-13', '使徒言行録 2': '/prep/act/2',
  'Luke 24:1-12': '/prep/luk/24-1-12', '１コリント１３章': '/prep/1co/13', '2ペトロ 1:1': '/prep/2pe/1-1', 'ヨハネの手紙一 4:7': '/prep/1jn/4-7',
  '創世記 1:1': '/prep/gen/1-1', '黙示録 22': '/prep/rev/22', 'ルカ　1：1－2': '/prep/luk/1-1-2',
};
for (const [s, want] of Object.entries(P2)) check(`P2 「${s}」→ ${want}`, path_(s) === want, path_(s));

/* P2b */
const P2B = {
  'イザヤ 53章': '/prep/isa/53', 'ヨシュア 1章': '/prep/jos/1', '創世 1:1': '/prep/gen/1-1', '出エジプト 20:1-17': '/prep/exo/20-1-17', '申命 6:4': '/prep/deu/6-4',
  'エレミヤ 31:31': '/prep/jer/31-31', 'ヨナ 1章': '/prep/jon/1', 'ヨブ 1章': '/prep/job/1', '伝道者 3:1': '/prep/ecc/3-1', '伝道の書 3:1': '/prep/ecc/3-1', 'コヘレトの言葉 3:1': '/prep/ecc/3-1',
  '1サムエル 16:7': '/prep/1sa/16-7', 'サムエル記上 16:7': '/prep/1sa/16-7', '列王紀下 5章': '/prep/2ki/5', '歴代志上 1章': '/prep/1ch/1', '歴代誌下 7:14': '/prep/2ch/7-14',
  '詩編 23編': '/prep/psa/23', '詩篇 23篇1-3節': '/prep/psa/23-1-3', 'イザヤ書 第53章 4～6節': '/prep/isa/53-4-6', 'ゼファニヤ 3:17': '/prep/zep/3-17',
  '使徒行伝 2:1': '/prep/act/2-1', 'コリント人への第一の手紙 13章': '/prep/1co/13', 'ヨハネの第一の手紙 4:7': '/prep/1jn/4-7',
};
for (const [s, want] of Object.entries(P2B)) check(`P2b 「${s}」→ ${want}`, path_(s) === want, path_(s));
for (const s of ['サムエル 1章', '列王記 1章', '手紙 1章', '書 1章', '記 1章']) check(`P2b 「${s}」は決まらない（null）`, path_(s) === null, path_(s));
check('P2b 正式名・短い表示名は、どの書でもその書に読める', BOOKS.every((b) => P.resolveBook(b.name, BOOKS, CD) === b.key && P.resolveBook(P.shortName(b.name), BOOKS, CD) === b.key));
check('P2b 画面に出す短い書名は変わらない', P.shortName('イザヤ書') === 'イザヤ書' && P.shortName('ヨシュア記') === 'ヨシュア記' && P.shortName('サムエル記 第一') === '1サムエル記' && P.shortName('ルカの福音書') === 'ルカ');

/* P3 */
for (const s of ['ルカ 25', 'ルカ 1:5-2', 'ほげ 1:1', 'ルカ', '', '   ', '愛', 'ルカ 0', 'ルカ 1:1-2:', 'ピレモン 2'])
  check(`P3 「${s}」は読めない（null）`, path_(s) === null, path_(s));

/* P4 */
const has = (k) => BOOKS.some((b) => b.key === k);
check('P4 テーマ3枚・語3枚', PICKS.themes.length === 3 && PICKS.words.length === 3);
check('P4 テーマ：名前・種類・実在する箇所・1行', PICKS.themes.every((t) => t.name && t.kind && has(t.place.book) && t.line && t.line.length <= 30 && !/[。\n]/.test(t.line)), PICKS.themes);
check('P4 語：日本語＋ギリシャ語＋Strong＋実在する箇所', PICKS.words.every((w) => w.ja && /[Ͱ-Ͽἀ-῿]/.test(w.grc) && /^G\d+$/.test(w.strong) && has(w.place.book)), PICKS.words);
check('P4 顔ぶれ（本人決定 2026-12-14）', JSON.stringify(PICKS.themes.map((t) => CD.placePath(t.place))) === JSON.stringify(['/prep/luk/24-1-12', '/prep/rom/1-1-7', '/prep/mat/5-3-12'])
  && JSON.stringify(PICKS.words.map((w) => `${w.ja}${w.grc}${w.strong}${CD.placePath(w.place)}`)) === JSON.stringify(['信仰πίστιςG4102/prep/heb/11-1', '愛ἀγάπηG26/prep/1jn/4-7-12', '恵みχάριςG5485/prep/eph/1-3-14']));
/* 語カードの語が開く範囲に実在する（ワークスペースで選んだ状態にできる） */
for (const w of PICKS.words) {
  const toks = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'bible_data', 'nt', w.place.book, `${w.place.ch}.json`), 'utf8'));
  const arr = Array.isArray(toks) ? toks : (toks.tokens || []);
  const hit = arr.find((t) => Number(t.verse) >= w.place.from && Number(t.verse) <= w.place.to && String(t.strong).toUpperCase() === w.strong);
  check(`P4 ${w.ja}（${w.strong}）は ${CD.placePath(w.place)} の範囲に出る`, !!hit, hit ? hit.verseId : null);
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
