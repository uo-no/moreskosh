#!/usr/bin/env node
'use strict';
/*
 * build-word-families.cjs — Greekn の候補チップ（キュー #845）が使う小さな語族表のデータ生成
 *
 * 表は 2026-12-25 に本人が確定した17語族・54語だけ（Notion『Claude 実行キュー』#845 の結果欄。根拠の注記もそこにある）。
 * 語幹などから自動で語を足さない。語族や語を足す・外すときは、本人の確定を受けてからこの表を直す。
 *
 * 出力：public/assets/data/word-families.json  { families: [{ id, label, lemmas: [見出し語…] }] }
 *   lemmas の並びはチップの並び（新約＋七十人訳の件数が多い順。確定時の表と同じ）。label は管理用で画面には出さない。
 *
 * 検査：語族17・語54／同じ語が2つの語族に入らない／どの語も NTSDB の索引（igsd/index.json）に確定済みの見出し語としてある。
 *
 * 使い方：
 *   node scripts/build-word-families.cjs          … 生成
 *   node scripts/build-word-families.cjs --check  … 生成物が最新か確認（書き込まない）
 */
const fs = require('fs');
const path = require('path');

const DATA = path.resolve(__dirname, '..', 'public/assets/data');
const OUT = path.join(DATA, 'word-families.json');

const FAMILIES = [
  ['love', '愛', 'ἀγαπάω ἀγάπη ἀγαπητός'],
  ['faith', '信', 'πιστεύω πίστις πιστός ἄπιστος ἀπιστία'],
  ['righteousness', '義', 'δίκαιος δικαιοσύνη ἀδικία δικαίωμα ἄδικος ἀδικέω δικαιόω'],
  ['holy', '聖', 'ἅγιος ἁγιάζω ἁγιασμός'],
  ['sin', '罪', 'ἁμαρτία ἁμαρτάνω ἁμαρτωλός'],
  ['salvation', '救い', 'σῴζω σωτηρία σωτήρ'],
  ['grace', '恵み', 'χάρις χαρίζομαι χάρισμα'],
  ['truth', '真理', 'ἀλήθεια ἀληθινός ἀληθής ἀληθῶς'],
  ['glory', '栄光', 'δόξα δοξάζω'],
  ['repentance', '悔い改め', 'μετανοέω μετάνοια'],
  ['joy', '喜び', 'χαίρω χαρά'],
  ['judgment', '裁き', 'κρίνω κρίσις κρίμα κριτής'],
  ['witness', '証し', 'μαρτύριον μάρτυς μαρτυρέω μαρτυρία'],
  ['kingdom', '王・御国', 'βασιλεύς βασιλεία βασιλεύω'],
  ['prayer', '祈り', 'προσευχή προσεύχομαι'],
  ['spirit', '霊', 'πνεῦμα πνευματικός'],
  ['life', '命', 'ζάω ζωή'],
].map(([id, label, words]) => ({ id, label, lemmas: words.split(' ').map((w) => w.normalize('NFC')) }));

const all = FAMILIES.flatMap((f) => f.lemmas);
const errors = [];
if (FAMILIES.length !== 17 || all.length !== 54) errors.push(`語族 ${FAMILIES.length}・語 ${all.length}（確定は 17・54）`);
if (new Set(all).size !== all.length) errors.push('同じ語が2か所にある');
const known = new Set(JSON.parse(fs.readFileSync(path.join(DATA, 'igsd/index.json'), 'utf8')).filter((e) => e.status === 'final').map((e) => e.lemma.normalize('NFC')));
for (const w of all) if (!known.has(w)) errors.push(`索引に無い見出し語：${w}`);
if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }

const text = '{\n  "families": [\n' + FAMILIES.map((f) => '    ' + JSON.stringify(f)).join(',\n') + '\n  ]\n}\n';
if (process.argv.includes('--check')) {
  const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text;
  console.log(ok ? 'PASS word-families.json は最新（17語族・54語）' : 'FAIL word-families.json が最新でない');
  process.exit(ok ? 0 : 1);
}
fs.writeFileSync(OUT, text);
console.log(`word-families.json：${FAMILIES.length}語族・${all.length}語`);
