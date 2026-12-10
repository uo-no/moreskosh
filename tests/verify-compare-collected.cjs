/**
 * verify-compare-collected.cjs — 枠1「集めたもの」（#589）のデータ部（compare-data.js の wordCardPointer・sameWordCard・noteRow・
 * collectedForRange・collectedVerseText）の確認。
 * 実行: node tests/verify-compare-collected.cjs
 *
 * 要点：語カードはポインタだけ（本文の語形・語義のラベル・定義・形態を持たない）。メモ・訳文は本人の本文を変えずに持つ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'compare', 'compare-data.js'), 'utf8'), ctx);
const CD = ctx.CompareData;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`);
}
const ref = { book: 'ROM', ch: 1, from: 1, to: 7 };

/* 実データの1節（ROM 1:1）からカードを作り、ポインタにする */
const ROOT = path.join(__dirname, '..', 'public');
const toks = JSON.parse(fs.readFileSync(path.join(ROOT, 'bible_data/nt/ROM/1.json'), 'utf8')).filter((t) => Number(t.verse) === 1);
const senseMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/data/igsd/sense-map.json'), 'utf8'));
const alias = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/data/igsd/strong-alias.json'), 'utf8'));
const lemmaOf = (s) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, `assets/data/igsd/lemmas/${s}.json`), 'utf8')); } catch (_) { return null; } };
const cards = CD.buildCards(toks, { senseMap, alias, lemmaOf });
const sense = cards.find((c) => c.kind === 'sense');
const p = CD.wordCardPointer(sense, ref);
const KEYS = ['book', 'chapter', 'citation', 'kind', 'lemma', 'sense_no', 'strong', 'verse'];
check('語カードのポインタの欄は種類・書・章・節・見出し語・Strong・語義番号・引用ポインタだけ', JSON.stringify(Object.keys(p).sort()) === JSON.stringify(KEYS), Object.keys(p).join());
check('ポインタの値：ROM 1:1・見出し語・Strong は語義の割り当ての Strong・語義番号・引用ポインタは null（ページのデータが無い）',
  p.kind === 'word_card' && p.book === 'ROM' && p.chapter === 1 && p.verse === 1 && p.lemma === sense.lemma && p.strong === sense.sense.strong && p.sense_no === String(sense.sense.id) && p.citation === null, JSON.stringify(p));
const vals = Object.values(p).map(String).join('\n');
check('ポインタに本文の語形・語義のラベル・定義を含まない', (sense.text === sense.lemma || !vals.includes(sense.text)) && !vals.includes(sense.sense.label) && !vals.includes(sense.sense.def), vals);
const plain = cards.find((c) => c.kind !== 'sense' && c.lemma);
if (plain) {
  const q = CD.wordCardPointer(plain, ref);
  check('語義の割り当てが無い語：語義番号は null、Strong は正規化したもの（あれば）', q && q.sense_no === null && q.strong === (plain.linkStrong || plain.strong), JSON.stringify(q));
}
/* #638：候補の集合（複数割り振り）のカードは、候補の語義番号を「1|2」（昇順）で持つ。単一・割り当てなしは従来どおり */
{
  const hebRef = { book: 'HEB', ch: 6, from: 17, to: 17 };
  const hebToks = JSON.parse(fs.readFileSync(path.join(ROOT, 'bible_data/nt/HEB/6.json'), 'utf8')).filter((t) => Number(t.verse) === 17);
  const hebCards = CD.buildCards(hebToks, { senseMap, alias, lemmaOf });
  const bou = hebCards.find((c) => c.lemma === 'βούλομαι' || c.lemma === 'βούλομαι'.normalize('NFD'));
  const bp = bou ? CD.wordCardPointer(bou, hebRef) : null;
  check('候補の集合（ヘブル6:17 βούλομαι、候補は語義1と2）：語義番号は「1|2」、Strong は G1014', !!bou && bou.sense && bou.sense.multi === true && bp && bp.sense_no === '1|2' && bp.strong === 'G1014', JSON.stringify(bp));
  check('候補の語カードのポインタも欄は同じ（ラベル・定義を含まない）', bp && JSON.stringify(Object.keys(bp).sort()) === JSON.stringify(KEYS) && !Object.values(bp).map(String).join('\n').includes(bou.sense.label));
  check('同じ語カードの判定は候補の集合でも働く（「1|2」と「1」は別）', bp && CD.sameWordCard(bp, Object.assign({ id: 'x' }, bp)) && !CD.sameWordCard(bp, Object.assign({}, bp, { sense_no: '1' })));
}
check('見出し語の無いカード・箇所の無いときは null', CD.wordCardPointer({ verse: 1, lemma: '' }, ref) === null && CD.wordCardPointer(sense, null) === null);

check('同じ語カードの判定（箇所・見出し語・Strong・語義番号）', CD.sameWordCard(p, Object.assign({ id: 'x', created_at: 't' }, p)) && !CD.sameWordCard(p, Object.assign({}, p, { verse: 2 })) && !CD.sameWordCard(p, Object.assign({}, p, { sense_no: '9' })));

const m = CD.noteRow('memo', ref, 2, 4, '  一行目\n二行目  ');
check('メモの行：範囲つき・前後の空白だけ落とす（中身は変えない）', JSON.stringify(m) === JSON.stringify({ kind: 'memo', book: 'ROM', chapter: 1, verse: 2, verse_end: 4, body: '一行目\n二行目' }), JSON.stringify(m));
check('自分の訳文の行は作らない（アカウントへ送らない・#613）', CD.noteRow('translation', ref, 3, 3, 'x') === null);
check('空・上限超え・語カードの種類は作らない', CD.noteRow('memo', ref, 1, 1, '  \n ') === null && CD.noteRow('memo', ref, 1, 1, 'あ'.repeat(CD.COLLECT_BODY_MAX + 1)) === null && CD.noteRow('word_card', ref, 1, 1, 'x') === null);

const items = [
  { id: '1', kind: 'translation', book: 'ROM', chapter: 1, verse: 2, verse_end: null, created_at: 'b' },
  { id: '2', kind: 'memo', book: 'ROM', chapter: 1, verse: 2, verse_end: 9, created_at: 'a' },
  { id: '3', kind: 'word_card', book: 'ROM', chapter: 1, verse: 2, created_at: 'c' },
  { id: '4', kind: 'memo', book: 'ROM', chapter: 1, verse: 8, verse_end: null, created_at: 'a' },
  { id: '5', kind: 'memo', book: 'ROM', chapter: 2, verse: 1, created_at: 'a' },
  { id: '6', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, created_at: 'z' },
  { id: '7', kind: 'memo', book: 'ROM', chapter: 1, verse: 6, verse_end: 8, created_at: 'a' },
];
const got = CD.collectedForRange(items, ref).map((x) => x.id).join();
check('範囲と節が重なるものだけ・節順→種類（語カード・メモ・訳文）の順', got === '6,3,2,1,7', got);
check('節の表示', CD.collectedVerseText({ verse: 3 }) === '3節' && CD.collectedVerseText({ verse: 3, verse_end: 5 }) === '3–5節');

console.log(`\n${pass}/${pass + fail} PASS${fail ? `（FAIL ${fail}）` : ''}`);
process.exit(fail ? 1 : 0);
