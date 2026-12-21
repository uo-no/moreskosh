#!/usr/bin/env node
/**
 * verify-na28-excerpt.mjs — 本文の違い：NA28 側の表示を違いの部分だけに絞る（キュー #729）
 *
 * 確かめること：
 *   A. 全項目で、表示（CompareData.na28Excerpt）の「…」で切れていない一続きの中に、
 *      SBLGNT と NA28 の両方に同じ並びで有る語の連続（＝同じ本文）が NA28_GAP（4語＝前後各2語）を超えて出ない。SBLGNT 側も同じ。
 *   B. 先頭・末尾の同じ語は、違いの前後 1 語までしか出ない（共通の頭・尻の長さから独立に計算して照合）。
 *   C. 表示の語は元の読みの語の部分列（語を足さない・変えない。「…」だけが加わる）。
 *   D. 代表例の固定値：LUK 22:19-20（入れ替え・約30語が同じ）、MAT 6:25（追加）、JHN 10:31（欠落）、
 *      MAT 3:16（追加が2か所）、1CO 1:2（入れ替えの並び替え）、HEB 2:9（1語の入れ替え）。
 *   E. 語中空白：読みの中に、隣り合う語をつなぐと SBLGNT 本文（bible_data/nt）に有る語になり、かつ片方が本文に無い語、が1件も無い
 *      （#729 で LUK 22:19-20「ἐκχυν ν όμενον」・ROM 2:8「ἀπειθοῦσι ν」・TIT 2:4「σωφρονίζωσι ν」の3件を直した）。
 *   F. データの件数は従来どおり（566件・affects 61件）。
 *
 * 実行：node tests/verify-na28-excerpt.mjs
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
let pass = 0; const fails = [];
const ok = (c, m) => { if (c) pass++; else { fails.push(m); console.log('  FAIL ' + m); } };

const g = {};
vm.runInNewContext(fs.readFileSync(path.join(PUB, 'app/compare/compare-data.js'), 'utf8'), { window: g, globalThis: g });
const CD = g.CompareData;
const J = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/na28-judgments.json'), 'utf8'));
const words = (s) => String(s || '').split(/\s+/).filter(Boolean);
const ELL = '…';
const GAP = 4, CTX = 1;

/* F */
ok(J.items.length === 566 && J.items.filter((i) => i.judgment === 'affects').length === 61, `F 件数 ${J.items.length}`);
ok(typeof CD.na28Excerpt === 'function', 'na28Excerpt が公開されている');

/* 「…」で区切った一続き（stretch）ごとに、もう一方の読みと共通の連続（n-gram）の最長を測る */
function longestShared(shown, self, other) {
  const ngrams = new Set();
  for (let i = 0; i < other.length; i++) for (let j = i + 1; j <= other.length; j++) ngrams.add(other.slice(i, j).join(' '));
  const selfSet = new Set();
  for (let i = 0; i < self.length; i++) for (let j = i + 1; j <= self.length; j++) selfSet.add(self.slice(i, j).join(' '));
  let best = 0;
  const stretches = shown.join(' ').split(ELL).map(words);
  for (const st of stretches) {
    for (let i = 0; i < st.length; i++) for (let j = i + 1; j <= st.length; j++) {
      const k = st.slice(i, j).join(' ');
      if (ngrams.has(k) && selfSet.has(k)) best = Math.max(best, j - i);
    }
  }
  return best;
}
function isSubseq(sub, full) { let i = 0; for (const w of full) if (i < sub.length && sub[i] === w) i++; return i === sub.length; }
function commonPrefix(a, b) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; }
function commonSuffix(a, b, p) { let i = 0; while (i < a.length - p && i < b.length - p && a[a.length - 1 - i] === b[b.length - 1 - i]) i++; return i; }

const dist = {}; const distSbl = {}; const before = {};
const overA = [], overB = [], overC = [];
const rows = [];
for (const it of J.items) {
  const e = CD.na28Excerpt(it);
  const a = words(it.sbl), b = words(it.na28);
  const ea = words(e.sbl), eb = words(e.na28);
  const na = eb.filter((w) => w !== ELL).length, sa = ea.filter((w) => w !== ELL).length;
  dist[na] = (dist[na] || 0) + 1; distSbl[sa] = (distSbl[sa] || 0) + 1; before[b.length] = (before[b.length] || 0) + 1;
  rows.push({ ref: it.ref, type: it.diffType, b: b.length, na, e });
  /* A */
  const lsN = longestShared(eb, b, a), lsS = longestShared(ea, a, b);
  if (lsN > GAP || lsS > GAP) overA.push(`${it.ref} ${lsN}/${lsS}`);
  /* B：共通の頭・尻 */
  const p = commonPrefix(a, b), s = commonSuffix(a, b, p);
  if (p < a.length || p < b.length) {
    for (const [full, ex] of [[a, ea], [b, eb]]) {
      const shownWords = ex.filter((w) => w !== ELL);
      if (!shownWords.length) continue;
      const headShown = commonPrefix(full, shownWords);   /* 頭から何語そのまま出ているか（先頭に「…」があれば0） */
      const lead = ex[0] === ELL ? 0 : Math.min(headShown, p);
      const tailShown = ex[ex.length - 1] === ELL ? 0 : Math.min(commonSuffix(full, shownWords, 0), s);
      if ((p > CTX && lead > CTX && lead === p && p > GAP) || (s > CTX && tailShown > CTX && tailShown === s && s > GAP)) overB.push(it.ref);
    }
  }
  /* C */
  if (!isSubseq(ea.filter((w) => w !== ELL), a) || !isSubseq(eb.filter((w) => w !== ELL), b)) overC.push(it.ref);
}
ok(!overA.length, `A 同じ本文の連続が ${GAP} 語を超える表示なし（超過：${overA.join(', ') || 'なし'}）`);
ok(!overB.length, `B 先頭・末尾の同じ語の長い連続をそのまま出していない（超過：${overB.join(', ') || 'なし'}）`);
ok(!overC.length, `C 表示の語は元の読みの部分列（違反：${overC.join(', ') || 'なし'}）`);

/* D：代表例 */
const ex = (ref, pick = 0) => CD.na28Excerpt(J.items.filter((i) => i.ref === ref)[pick]);
const eq = (ref, pick, sbl, na28) => { const e = ex(ref, pick); ok(e.sbl === sbl && e.na28 === na28, `D ${ref}[${pick}] → ${JSON.stringify(e)}`); };
eq('LUK 22:19-20', 0, '… τὸ ὑπὲρ ὑμῶν ἐκχυννόμενον', '… τὸ ἐκχυννόμενον');
eq('MAT 6:25', 0, '', 'ἢ τί πίητε');
eq('JHN 10:31', 0, 'οὖν', '');
eq('MAT 3:16', 1, 'πνεῦμα', 'τὸ πνεῦμα τοῦ');
eq('1CO 1:2', 0, 'ἡγιασμένοις ἐν Χριστῷ Ἰησοῦ τῇ οὔσῃ ἐν Κορίνθῳ', 'τῇ οὔσῃ ἐν Κορίνθῳ ἡγιασμένοις ἐν Χριστῷ Ἰησοῦ');
eq('HEB 2:9', 0, 'χωρὶς', 'χάριτι');
/* 長い読みの合成例（データに無い形でも上限が効く）：同じ語が前後に長く続く入れ替え */
{
  const longA = 'α1 α2 α3 α4 α5 X α6 α7 α8 α9 α10 α11 Y α12 α13 α14';
  const longB = 'α1 α2 α3 α4 α5 Z α6 α7 α8 α9 α10 α11 W α12 α13 α14';
  const e = CD.na28Excerpt({ sbl: longA, na28: longB, diffType: '入れ替え' });
  ok(e.sbl === '… α5 X α6 … α11 Y α12 …' && e.na28 === '… α5 Z α6 … α11 W α12 …', `D 合成例 → ${JSON.stringify(e)}`);
  const e2 = CD.na28Excerpt({ sbl: 'a b X c d', na28: 'a b Z c d', diffType: '入れ替え' });
  ok(e2.sbl === '… b X c …' && e2.na28 === '… b Z c …', `D 短い合成例 → ${JSON.stringify(e2)}`);
  const e3 = CD.na28Excerpt({ sbl: 'p X q r s t Y u', na28: 'p Z q r s t W u', diffType: '複合' });
  ok(e3.sbl === 'p X q r s t Y u' && e3.na28 === 'p Z q r s t W u', `D 違いの間が4語以下はそのまま → ${JSON.stringify(e3)}`);
}

/* E：語中空白 */
{
  const vocab = new Set();
  const ntDir = path.join(PUB, 'bible_data/nt');
  for (const bk of fs.readdirSync(ntDir)) for (const f of fs.readdirSync(path.join(ntDir, bk))) {
    for (const t of JSON.parse(fs.readFileSync(path.join(ntDir, bk, f), 'utf8'))) { if (t.text) vocab.add(t.text); if (t.normalized) vocab.add(t.normalized); }
  }
  const clean = (w) => w.replace(/[⸀⸁⸂⸃⸄⸅()[\]·.,;:—…]/g, '');
  const hits = [];
  for (const it of J.items) for (const side of ['sbl', 'na28']) {
    const t = words(it[side]);
    for (let i = 0; i < t.length; i++) for (const n of [2, 3]) {
      if (i + n > t.length) continue;
      const seg = t.slice(i, i + n);
      if (seg.some((w) => clean(w) && !vocab.has(clean(w))) && vocab.has(seg.map(clean).join(''))) hits.push(`${it.ref} ${side}「${seg.join(' ')}」`);
    }
  }
  ok(!hits.length, `E 語中空白 0件（検出：${hits.join(', ') || 'なし'}）`);
  const fixed = [['LUK 22:19-20', 'ἐκχυννόμενον'], ['ROM 2:8', 'ἀπειθοῦσιν'], ['TIT 2:4', 'σωφρονίζωσιν']];
  ok(fixed.every(([r, w]) => J.items.some((i) => i.ref === r && words(i.na28).includes(w))), 'E 直した3件の語がつながっている');
}

/* 報告用の計測 */
console.log('NA28 側の表示語数（元の読み）:', JSON.stringify(before));
console.log('NA28 側の表示語数（#729 後、「…」を除く）:', JSON.stringify(dist));
console.log('SBLGNT 側の表示語数（#729 後、「…」を除く）:', JSON.stringify(distSbl));
console.log('NA28 側の表示が長い上位:');
for (const r of rows.sort((x, y) => y.na - x.na || y.b - x.b).slice(0, 10)) console.log(`  ${r.ref} ${r.type} ${r.b}→${r.na}語 | ${r.e.sbl || '（なし）'} | ${r.e.na28 || '（なし）'}`);

console.log(`\n${fails.length ? 'FAIL' : 'PASS'} ${pass}/${pass + fails.length}`);
process.exit(fails.length ? 1 : 0);
