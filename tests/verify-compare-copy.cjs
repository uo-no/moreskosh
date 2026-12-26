#!/usr/bin/env node
/**
 * verify-compare-copy.cjs — FishGate の記録のコピー（キュー #686・A5）の組み立て（public/app/compare/compare-copy.js）
 *
 * 確かめること：
 *   1. 並び：箇所名（リンク）→ 手元の訳 → 自分のメモ → 語カード → 記録した相互参照 → 記録した並行箇所（3形とも）
 *   2. 無い項目は節ごと出さない。コピーできる中身が無ければ null
 *   3. 語カード：見出し語・Strong・語義（候補は候補のまま全部）・出典「NTSJA（2026年版）」・語ページへのリンク。用例・定義は入れない。
 *      ページ番号は記録の行に入っているときだけ（推測で付けない）。語義の無いカードに出典は付けない
 *   4. HTML は最小限の要素だけ（h2・h3・p・br・ul・li・a・strong）。style・class・font・color は無い
 *   5. Markdown：箇所名は「## [..](..)」、語カード・記録した箇所は「- 」、リンクは [表示](URL)
 *   6. 記録した箇所は出典ごとの節。CC BY-SA の注記は並行箇所の節にだけ（書き出しと同じ文）
 *   7. 利用者の本文は変えない（記号もそのまま。HTML では逃がすだけ）
 *   8. #689：印のある訳名の分（input.mine）は「手元の訳」の節の、アカウントの訳文の後ろ。既定の訳名「手元の訳」には括弧を添えない。
 *      1節＝1行で「節番号 本文」、合節は「2–3 本文」。mine が無い・空なら従来と同一。mine だけでもコピーできる
 *
 * 実行：node tests/verify-compare-copy.cjs
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const fs = require('fs');
const vm = require('vm');
/* ブラウザと同じく、書き出しの部品 → コピーの順に1つの文脈へ読み込む */
const ctx = { globalThis: {}, TextEncoder, Intl };
ctx.window = ctx;
vm.createContext(ctx);
for (const rel of ['public/app/account/account-export.js', 'public/app/compare/compare-copy.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
const CC = ctx.CompareCopy;
const AE = ctx.AccountExport;

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };

const ORIGIN = 'https://moreskosh.com';
const place = { label: 'ルカの福音書 1:1–4', url: ORIGIN + '/prep/luk/1-1-4' };
const senses = { 'G3056|1': '言葉', 'G2316|1': '神（唯一の真の神）', 'G2316|2': '神々・神と呼ばれる存在' };
const senseLabel = (s, id) => senses[`${s}|${id}`] || '';
const linkLabel = (c) => ({ 'MRK 1:1': 'マルコの福音書 1:1', 'MAT 1:1-2': 'マタイの福音書 1:1–2' }[c] || c);
const MEMO = '自分のメモ *そのまま* [x] <b>\n2行目';
const items = [
  { kind: 'word_card', book: 'LUK', chapter: 1, verse: 2, lemma: 'λόγος', strong: 'G3056', sense_no: '1', citation: null },
  { kind: 'memo', book: 'LUK', chapter: 1, verse: 1, verse_end: 4, body: MEMO },
  { kind: 'parallel', book: 'LUK', chapter: 1, verse: 1, citation: 'MAT 1:1-2' },
  { kind: 'xref', book: 'LUK', chapter: 1, verse: 3, citation: 'MRK 1:1' },
  { kind: 'translation', book: 'LUK', chapter: 1, verse: 1, body: '自分の訳文の本文' },
  { kind: 'word_card', book: 'LUK', chapter: 1, verse: 3, lemma: 'θεός', strong: 'G2316', sense_no: '1|2', citation: null },
  { kind: 'word_card', book: 'LUK', chapter: 1, verse: 4, lemma: 'ἀσφάλεια', strong: 'G803', sense_no: null, citation: null },
  { kind: 'word_card', book: 'LUK', chapter: 1, verse: 4, lemma: 'καθώς', strong: 'G2531', sense_no: '1', citation: 'NTSJA 2026年版 p.12' },
];
const d = CC.build({ place, items, origin: ORIGIN, senseLabel, linkLabel });

/* 1. 並び */
const order = (s, keys) => keys.map((k) => s.indexOf(k));
const asc = (a) => a.every((x, i) => x >= 0 && (i === 0 || x > a[i - 1]));
const KEYS = ['ルカの福音書 1:1–4', '手元の訳', '自分のメモ', '語カード', '記録した相互参照', '記録した並行箇所'];
check('1 並び（HTML）：箇所名 → 訳文 → メモ → 語カード → 相互参照 → 並行箇所', asc(order(d.html, KEYS)), JSON.stringify(order(d.html, KEYS)));
check('1 並び（プレーン）', asc(order(d.text, KEYS)), JSON.stringify(order(d.text, KEYS)));
check('1 並び（Markdown）', asc(order(d.markdown, KEYS)), JSON.stringify(order(d.markdown, KEYS)));
check('1 箇所名に FishGate のその箇所へのリンク', d.html.startsWith(`<h2><a href="${place.url}">ルカの福音書 1:1–4</a></h2>`) && d.markdown.startsWith(`## [ルカの福音書 1:1–4](${place.url})\n`) && d.text.startsWith(`ルカの福音書 1:1–4\n${place.url}\n`));
check('1 戻り値の label は箇所名（確認表示に使う）', d.label === 'ルカの福音書 1:1–4');

/* 2. 無い項目は出さない・空は null */
const onlyMemo = CC.build({ place, items: [items[1]], origin: ORIGIN, senseLabel, linkLabel });
check('2 メモだけの箇所：語カード・訳文・記録した箇所の節を出さない', onlyMemo && !/語カード|手元の訳|記録した/.test(onlyMemo.html + onlyMemo.text + onlyMemo.markdown));
check('2 記録が無い箇所は null（空のコピーを成功にしない）', CC.build({ place, items: [], origin: ORIGIN }) === null);
check('2 本文が空白だけのメモ・citation の無い記録した箇所だけでも null', CC.build({ place, items: [{ kind: 'memo', verse: 1, body: '  \n ' }, { kind: 'xref', verse: 1, citation: '' }], origin: ORIGIN }) === null);

/* 3. 語カード */
const W = `${ORIGIN}/ja/word/G3056/`;
check('3 語カード：見出し語・Strong・語義の名前・出典 NTSJA（2026年版）・語ページへのリンク（HTML）',
  d.html.includes(`<li>2節 <strong>λόγος</strong>（G3056） 語義 1「言葉」 — 出典：<a href="${W}">NTSJA（2026年版）</a></li>`), d.html);
check('3 語カード（Markdown）', d.markdown.includes(`- 2節 **λόγος**（G3056） 語義 1「言葉」 — 出典：[NTSJA（2026年版）](${W})`), d.markdown);
check('3 語カード（プレーン）：URL を書いて残す', d.text.includes(`・2節 λόγος（G3056） 語義 1「言葉」 — 出典：NTSJA（2026年版） ${W}`), d.text);
check('3 候補の集合は1つに決めず、候補の語義を全部「候補」として並べる', d.markdown.includes('語義 1（候補）「神（唯一の真の神）」／語義 2（候補）「神々・神と呼ばれる存在」'));
check('3 ページ番号は推測で付けない（citation が null なら「p.」が無い）', !/NTSJA（2026年版）p\./.test(d.markdown.replace('NTSJA（2026年版）p.12', '')));
check('3 記録の行に citation（p.12）があれば「NTSJA（2026年版）p.12」', d.markdown.includes('[NTSJA（2026年版）p.12]'));
check('3 語義の割り当ての無いカード：出典は付けず、語ページへのリンクだけ', d.markdown.includes(`- 4節 **ἀσφάλεια**（G803） — [語ページ](${ORIGIN}/ja/word/G803/)`), d.markdown);
check('3 語義ごとのアンカー（#）を作らない', !/\/ja\/word\/[^/\s)"]+\/#/.test(d.html + d.markdown + d.text));

/* 4. HTML は最小限の要素 */
const tags = [...new Set([...d.html.matchAll(/<\/?([a-z0-9]+)/g)].map((m) => m[1]))].sort();
check('4 HTML の要素は h2・h3・p・br・ul・li・a・strong だけ', tags.every((t) => ['a', 'br', 'h2', 'h3', 'li', 'p', 'strong', 'ul'].includes(t)), tags.join(','));
check('4 色・フォント・class・style の指定なし', !/style=|class=|font|color/i.test(d.html.replace(/<p>[^<]*<\/p>/g, '')));

/* 5. Markdown の形 */
const md = d.markdown.split('\n');
check('5 Markdown：箇所名は ##、節の題は ###', md[0].startsWith('## [') && ['### 手元の訳', '### 自分のメモ', '### 語カード', '### 記録した相互参照', '### 記録した並行箇所'].every((h) => md.includes(h)));
check('5 Markdown：見出しの前は空行（貼り先で見出しとして読まれる）', md.every((l, i) => !(i > 0 && l.startsWith('#')) || md[i - 1] === ''));
check('5 Markdown：記録した箇所は箇条書き', md.includes('- 3節 → マルコの福音書 1:1') && md.includes('- 1節 → マタイの福音書 1:1–2'));

/* 6. 記録した箇所の節と注記 */
const [xs, ps] = [AE.LINK_SECTIONS.find((x) => x.kind === 'xref'), AE.LINK_SECTIONS.find((x) => x.kind === 'parallel')];
const iX = d.markdown.indexOf('### 記録した相互参照'), iP = d.markdown.indexOf('### 記録した並行箇所');
const bySa = (s) => (s.match(/CC BY-SA/g) || []).length;
check('6 注記の文は書き出し（account-export.js の LINK_SECTIONS）と同じ', xs.notice.every((n) => d.markdown.includes(n) && d.text.includes(n)) && ps.notice.every((n) => d.markdown.includes(n) && d.text.includes(n)));
check('6 CC BY-SA の注記は並行箇所の節の中だけ（Markdown・プレーン・HTML）',
  bySa(d.markdown.slice(0, iP)) === 0 && bySa(d.markdown.slice(iP)) > 0 && bySa(d.text.slice(0, d.text.indexOf('【記録した並行箇所】'))) === 0 && bySa(d.html.slice(0, d.html.indexOf('<h3>記録した並行箇所'))) === 0);
check('6 相互参照の節に OpenBible.info（CC BY 4.0）', d.markdown.slice(iX, iP).includes('OpenBible.info') && d.markdown.slice(iX, iP).includes('CC BY 4.0'));

/* 7. 利用者の本文は変えない */
check('7 Markdown・プレーンでは本文を一字も変えない（記号も逃がさない）', d.markdown.includes('自分のメモ *そのまま* [x] <b>\n2行目') && d.text.includes('自分のメモ *そのまま* [x] <b>\n2行目'));
check('7 HTML では逃がすだけ（改行は <br>）', d.html.includes('<p>自分のメモ *そのまま* [x] &lt;b&gt;<br>2行目</p>'));
check('7 用例・聖書本文は入れない（語カードの行に節本文が無い）', !/用例/.test(d.html + d.markdown + d.text));
check('sourceText', CC.sourceText(null) === 'NTSJA（2026年版）' && CC.sourceText('NTSJA 2026年版 p.305') === 'NTSJA（2026年版）p.305');

/* 8. #689：端末の「手元の訳」レーンのうち、印のある訳名の分 */
const MINE = [
  { label: '私訳', verses: [{ v: 1, text: '多くの人が *手を付けた* ので' }, { v: 2, end: 3, text: '合節の本文' }] },
  { label: '自分の訳文', verses: [{ v: 4, text: '既定の訳名の本文' }] },
  { label: '空', verses: [] },
];
const dm = CC.build({ place, items, origin: ORIGIN, senseLabel, linkLabel, mine: MINE });
const KM = ['### 手元の訳', '**1節**', '自分の訳文の本文', '**1–3節（私訳）**', '1 多くの人が *手を付けた* ので\n2–3 合節の本文', '**4節**', '4 既定の訳名の本文', '### 自分のメモ'];
check('8 Markdown：アカウントの訳文 → 印のある訳名（訳名を括弧で添える）→ 既定の訳名（括弧なし）→ 自分のメモ', asc(order(dm.markdown, KM)), JSON.stringify(order(dm.markdown, KM)));
const KT = ['【手元の訳】', '1節：', '自分の訳文の本文', '1–3節（私訳）：', '1 多くの人が *手を付けた* ので\n2–3 合節の本文', '4節：', '4 既定の訳名の本文', '【自分のメモ】'];
check('8 プレーン：同じ並び', asc(order(dm.text, KT)), JSON.stringify(order(dm.text, KT)));
check('8 HTML：同じ並び（本文は逃がすだけ、改行は <br>）', asc(order(dm.html, ['<h3>手元の訳</h3>', '<strong>1–3節（私訳）</strong>', '1 多くの人が *手を付けた* ので<br>2–3 合節の本文', '<strong>4節</strong>', '<h3>自分のメモ</h3>'])), dm.html);
check('8 既定の訳名「手元の訳」には括弧を添えない・節の無い訳名は出さない', !dm.markdown.includes('（手元の訳）') && !dm.markdown.includes('（空）'));
check('8 mine が無い・空なら従来と同一', ['html', 'text', 'markdown'].every((k) => CC.build({ place, items, origin: ORIGIN, senseLabel, linkLabel, mine: [] })[k] === d[k]));
const onlyMine = CC.build({ place, items: [], origin: ORIGIN, mine: [MINE[0]] });
check('8 記録が無くても印のある訳文だけでコピーできる（手元の訳の節だけ）', !!onlyMine && onlyMine.markdown.includes('### 手元の訳') && !/自分のメモ|語カード|記録した/.test(onlyMine.markdown));
check('8 印のある訳名に範囲の節が無ければ null のまま', CC.build({ place, items: [], origin: ORIGIN, mine: [MINE[2]] }) === null);

/* 9. #876：語カードに付けたメモは、語カードの行の下 */
const wm = CC.build({ place, items: items.map((x) => (x.kind === 'word_card' && x.verse === 3 ? Object.assign({}, x, { body: 'メモ1行目 <b>\n2行目' }) : x)), origin: ORIGIN, senseLabel, linkLabel });
check('9 Markdown：語カードの項目の下に入れ子', wm.markdown.includes('\n  - メモ：メモ1行目 <b>\n    2行目\n'), wm.markdown);
check('9 プレーン：語カードの行の下に字下げ', wm.text.includes('\n　メモ：メモ1行目 <b>\n　　　　2行目'), wm.text);
check('9 HTML：同じ項目の中。本文は逃がす', wm.html.includes('<br>メモ：メモ1行目 &lt;b&gt;<br>2行目</li>'));
check('9 メモの分のほかは、メモの無いときと同一', wm.markdown.replace('  - メモ：メモ1行目 <b>\n    2行目\n', '') === d.markdown && wm.text.replace('　メモ：メモ1行目 <b>\n　　　　2行目\n', '') === d.text && wm.html.replace('<br>メモ：メモ1行目 &lt;b&gt;<br>2行目', '') === d.html);

const fail = results.filter((x) => !x).length;
console.log(`\n${results.length - fail}/${results.length} PASS`);
process.exit(fail ? 1 : 0);
