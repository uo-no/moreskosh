/**
 * verify-compare-import.cjs — 持ち込みテキストの形の見分け（#575、compare-data.js の parseImported・segVerses）の確認。
 * 実行: node tests/verify-compare-import.cjs
 * サンプルは本人が貼った実物（2026-12-07）の形を写したもの。本文は形の確認用の短い試し文に置き換えている（訳文は収めない）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { globalThis: {} };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'compare', 'compare-data.js'), 'utf8'), ctx);
const CD = ctx.CompareData;
const bookSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'state', 'book-data.js'), 'utf8');
const BOOKS = [...bookSrc.matchAll(/\{key:'([0-9A-Z]{3})',\s*name:'([^']+)'/g)].map((m) => ({ key: m[1], name: m[2] }))
  .filter((b) => ['MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', '1PE', 'REV'].includes(b.key));

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); }
}
const J = (x) => JSON.stringify(x);

/* 経路A：新改訳2017（2コリント5:2-3）。引用符・1節1行・末尾の参照行（全角空白・～）・権利行（© の前に空白なし） */
{
  const t = '"二節の試し文。\n三節の試し文。"\nコリント人への手紙 第二　5章2～3節\n聖書 新改訳2017©2017新日本聖書刊行会';
  const r = CD.parseImported(t, BOOKS);
  check('A 2017: route', r.route === 'A', r.route);
  check('A 2017: ref', J(r.ref) === J({ book: '2CO', ch: 5, from: 2, to: 3 }), r.ref);
  check('A 2017: label', r.label === '新改訳2017', r.label);
  check('A 2017: segs', J(r.segs.map((s) => s.text)) === J(['二節の試し文。', '三節の試し文。']), r.segs);
  check('A 2017: verses', J(CD.segVerses(r.segs, r.ref.from)) === J([{ from: 2, to: 2 }, { from: 3, to: 3 }]));
  check('A 2017: 権利行は本文に入らない', !r.segs.some((s) => /©|刊行会/.test(s.text)));
}
/* 経路A：新改訳 第3版（1ペテロ2:2-3）。権利行だけ違う */
{
  const t = '"二節の試し文。\n三節の試し文。"\nペテロの手紙 第一　2章2～3節\n聖書 新改訳©2003新日本聖書刊行会';
  const r = CD.parseImported(t, BOOKS);
  check('A 第3版: route/ref', r.route === 'A' && J(r.ref) === J({ book: '1PE', ch: 2, from: 2, to: 3 }), r);
  check('A 第3版: label', r.label === '新改訳', r.label);
}
/* 経路A：1節だけ（範囲なし）・権利行なし */
{
  const r = CD.parseImported('"一節だけの試し文。"\nヨハネの福音書　3章16節', BOOKS);
  check('A 1節: ref', r.route === 'A' && J(r.ref) === J({ book: 'JHN', ch: 3, from: 16, to: 16 }) && r.label === '' && r.segs.length === 1, r);
}
/* 経路B：ESV（Matthew 1:1-3）。先頭の参照行、見出し行、[2] と [3] が同じ段落 */
{
  const t = 'Matthew 1:1-3\nThe Genealogy of Jesus Christ\n[1] Verse one test text.\n[2] Verse two test text, [3] and verse three test text.\nESV';
  const r = CD.parseImported(t, BOOKS);
  check('B: route', r.route === 'B', r.route);
  check('B: ref', J(r.ref) === J({ book: 'MAT', ch: 1, from: 1, to: 3 }), r.ref);
  check('B: label', r.label === 'ESV', r.label);
  check('B: segs', J(r.segs.map((s) => s.text)) === J(['Verse one test text.', 'Verse two test text,', 'and verse three test text.']), r.segs);
  check('B: 見出しは落とす', r.dropped.includes('The Genealogy of Jesus Christ') && !r.segs.some((s) => /Genealogy/.test(s.text)), r.dropped);
}
/* 経路B：番号の飛び（[5] が無い）は gap で表す。詩の行（句読点で終わる番号なしの行）は続きとして残す */
{
  const t = '1 Corinthians 13:4-7 ESV\n[4] Four test,\nsecond line of four;\n[6] Six test. [7] Seven test.';
  const r = CD.parseImported(t, BOOKS);
  check('B gap: ref/label', r.route === 'B' && J(r.ref) === J({ book: '1CO', ch: 13, from: 4, to: 7 }) && r.label === 'ESV', r);
  check('B gap: verses', J(CD.segVerses(r.segs, r.ref.from)) === J([{ from: 4, to: 4 }, { from: 6, to: 6 }, { from: 7, to: 7 }]), r.segs);
  check('B gap: 続きの行', r.segs[0].text === 'Four test,\nsecond line of four;', r.segs[0]);
}
/* 経路C：bible.com 共有（口語訳 1ペテロ2:1-2）。双方向制御文字、範囲はかたまりのまま（割らない） */
{
  const t = '「一節と二節が続く試し文。境目の印は無い。」\n‪ペテロの第一の手紙 2:1-2‬ 口語訳\n\nhttps://bible.com/bible/1820/1pe.2.1-2.口語訳';
  const r = CD.parseImported(t, BOOKS);
  check('C 口語訳: route/ref', r.route === 'C' && J(r.ref) === J({ book: '1PE', ch: 2, from: 1, to: 2 }), r);
  check('C 口語訳: label', r.label === '口語訳', r.label);
  check('C 口語訳: 割らない', r.segs.length === 1 && r.segs[0].n === 2 && r.segs[0].text === '一節と二節が続く試し文。境目の印は無い。', r.segs);
  check('C 口語訳: 参照行・URL は落とす', r.dropped.length === 2 && !/[‪-‮]/.test(J(r)), r.dropped);
}
/* 経路C：新共同訳（版 ID 1819）・1節だけ */
{
  const t = '「一節だけの試し文。」\nペトロの手紙一 2:1 新共同訳\nhttps://www.bible.com/ja/bible/1819/1PE.2.1.新共同訳';
  const r = CD.parseImported(t, BOOKS);
  check('C 新共同訳 1節', r.route === 'C' && r.label === '新共同訳' && J(r.ref) === J({ book: '1PE', ch: 2, from: 1, to: 1 }) && r.segs[0].n === 1, r);
}
/* 行頭の節番号（#550 の形）は 'num' で返す（従来の parseMyText に任せる） */
{
  const r = CD.parseImported('1 一節。\n2 二節。', BOOKS);
  check('num', r.route === 'num', r.route);
}
/* 印なし（Bible Gateway のウェブ表示など）：行ごとのかたまり。割れない段落は割らない */
{
  const r = CD.parseImported('In the beginning test paragraph. Another sentence.\n\nSecond paragraph test.', BOOKS);
  check('plain', r.route === 'plain' && r.ref === null && r.segs.length === 2 && r.segs[0].text === 'In the beginning test paragraph. Another sentence.', r);
}
/* 境界：参照行らしいが書物名が分からない → 自動経路にしない */
{
  const r = CD.parseImported('"試し文。"\n架空の書　1章1節', BOOKS);
  check('A 書名不明は plain', r.route === 'plain', r.route);
}
/* 境界：英語の参照行だが [n] が無い → B にしない */
{
  const r = CD.parseImported('Matthew 1:1\nNo markers here.', BOOKS);
  check('B 印なしは plain', r.route === 'plain', r.route);
}
/* 境界：空 */
{
  const r = CD.parseImported('  \n ', BOOKS);
  check('空', r.route === 'plain' && r.segs.length === 0, r);
}
/* segVerses：合節（n）と飛び（gap） */
check('segVerses', J(CD.segVerses([{ n: 2, gap: 0 }, { n: 1, gap: 1 }, { n: 1, gap: 0 }], 3)) === J([{ from: 3, to: 4 }, { from: 6, to: 6 }, { from: 7, to: 7 }]));

/* ───── #587：文字数による割り振り ───── */
check('C の version（記録の対象・言語）', (() => {
  const r = CD.parseImported('「試し。」\nhttps://bible.com/bible/1820/1pe.2.1-2.口語訳', BOOKS);
  const r2 = CD.parseImported('"Test."\nhttps://www.bible.com/bible/2692/1PE.2.1-2.NASB2020', BOOKS);
  return r.version.id === 'bible.com:1820' && r.version.measured && r.version.lang === 'ja' && r2.version.id === 'bible.com:2692' && !r2.version.measured && r2.version.lang === 'en' && r2.label === 'NASB2020';
})());
check('版 ID の表（7訳・口語訳は2つ）', ['1', '59', '111', '116', '1819', '1820', '81', '83'].every((k) => CD.BIBLECOM_VERSIONS[k] && CD.BIBLECOM_VERSIONS[k].measured));
check('countChars：空白・改行・引用符・括弧を数えない。句読点は数える。全角は NFKC', CD.countChars('「一 二」\n、') === 3 && CD.countChars("Lord's way.") === 9 && CD.countChars('ＡＢ（Ｃ）') === 3 && CD.countChars('‪ab‬') === 2);
{
  const rd = (code) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'translations', code, '1PE', '2.json'), 'utf8')).verses;
  const ja = rd('JA1955'), en = rd('WEB');
  const jaT = ['1', '2', '3'].map((v) => ja[v]);
  const enT = ['1', '2', '3'].map((v) => en[v]);
  const jaW = jaT.map(CD.countChars), enW = enT.map(CD.countChars);
  const j1 = CD.splitByWeights(jaT.join(''), jaW, { total: true, window: 0.15, minWin: 3 });
  check('段階1：記録どおりの文字数なら、記録に沿って元の節に割れる（口語訳1955 1PE 2:1-3 で自己照合）', J(j1) === J(jaT), j1);
  const e1 = CD.splitByWeights(enT.join(' '), enW, { total: true, window: 0.15, minWin: 3 });
  check('段階1：英語（WEB 1PE 2:1-3、空白で連結）でも元の節に割れる', J(e1) === J(enT), e1);
  check('段階1：合計が合わない（部分的な範囲）なら割らない', CD.splitByWeights(jaT.slice(0, 2).join(''), jaW, { total: true }) === null);
  const r2 = CD.splitByWeights(jaT.join(''), jaW.map((w) => w * 3));
  check('段階2：割合だけ（重みの絶対値は問わない）でも同じ境目', J(r2) === J(jaT), r2);
  check('段階2：句読点が見当の近くに無ければ割らない', CD.splitByWeights('あいうえおかきくけこさしすせそたちつてと', [1, 1]) === null);
  check('段階2：小数点の「.」は境目にしない', CD.splitByWeights('It weighed 1.5 tons, then it went away from here.', [1, 1]) && CD.splitByWeights('It weighed 1.5 tons, then it went away from here.', [1, 1])[0] === 'It weighed 1.5 tons,');
  check('段階2：重みが2つ未満・0 は null', CD.splitByWeights('あ。い。', [5]) === null && CD.splitByWeights('あ。い。', [5, 0]) === null);
}

/* ───── #595：経路C の旧約 ───── */
{
  const ALL = [...bookSrc.matchAll(/\{key:'([0-9A-Z]{3})',\s*name:'([^']+)',\s*ch:(\d+)\}/g)].map((m) => ({ key: m[1], name: m[2], chapters: Number(m[3]) }));
  const NTK = new Set(bookSrc.slice(bookSrc.indexOf('nt: ['), bookSrc.indexOf('ot: [')).match(/key:'([0-9A-Z]{3})'/g).map((x) => x.slice(5, 8)));
  const WITH_OT = ALL.map((b) => Object.assign({}, b, NTK.has(b.key) ? {} : { ot: true }));
  check('旧約の書は39', WITH_OT.filter((b) => b.ot).length === 39);
  const g = CD.parseImported('「一節の試し文。二節の試し文。三節の試し文。」\n‪創世記 1:1-3‬ 新共同訳\n\nhttps://bible.com/bible/1819/gen.1.1-3.新共同訳', WITH_OT);
  check('#595 C 旧約：創世記の箇所と訳', g.route === 'C' && J(g.ref) === J({ book: 'GEN', ch: 1, from: 1, to: 3 }) && g.label === '新共同訳' && g.version.measured && g.segs.length === 1 && g.segs[0].n === 3, g);
  const ps = CD.parseImported('"Test one. Test two."\nPsalms 23:1-2 NIV\nhttps://www.bible.com/bible/111/PSA.23.1-2.NIV', WITH_OT);
  check('#595 C 旧約：詩篇（大文字の書コード・英語）', ps.route === 'C' && J(ps.ref) === J({ book: 'PSA', ch: 23, from: 1, to: 2 }) && ps.version.lang === 'en', ps);
  const na = CD.parseImported('「試し文。」\nhttps://bible.com/bible/1819/nam.1.1-2.新共同訳', WITH_OT);
  check('#595 C 旧約：bible.com の NAM（ナホム書）は NAH', na.route === 'C' && na.ref.book === 'NAH', na.ref);
  const all39 = WITH_OT.filter((b) => b.ot).every((b) => {
    const code = Object.keys(CD.BIBLECOM_BOOK_ALIAS).find((k) => CD.BIBLECOM_BOOK_ALIAS[k] === b.key) || b.key.toLowerCase();
    const r = CD.parseImported(`「試し文。」\nhttps://bible.com/bible/1819/${code}.1.1-2.新共同訳`, WITH_OT);
    return r.route === 'C' && r.ref.book === b.key;
  });
  check('#595 C 旧約：39書すべての書コードを読む', all39);
  check('#595 新約だけの書の一覧では旧約の共有は自動経路にしない（従来どおり）', CD.parseImported('「試し文。」\nhttps://bible.com/bible/1819/gen.1.1-2.新共同訳', BOOKS).route !== 'C');
  check('#595 C 新約は旧約を足しても同じ', J(CD.parseImported('「一節の試し文。二節の試し文。」\nhttps://bible.com/bible/1820/1pe.2.1-2.口語訳', WITH_OT).ref) === J({ book: '1PE', ch: 2, from: 1, to: 2 }));
  /* #697：経路A・B も旧約を読む（#595 では新約に限っていた） */
  {
    /* 本人が 2026-12-16 に iPhone の新改訳アプリから貼った形（申命記6:1–25）。本文は試し文に置き換え */
    const body = Array.from({ length: 25 }, (_, i) => `試し文その${i + 1}。`);
    body[0] = '"' + body[0];
    body[24] += '"';
    const t = body.join('\n') + '\n申命記 6章1～25節\n聖書 新改訳2017©2017新日本聖書刊行会';
    const r = CD.parseImported(t, WITH_OT);
    check('#697 A 旧約：申命記6:1–25 は経路A', r.route === 'A', r.route);
    check('#697 A 旧約：箇所 DEU 6:1–25', J(r.ref) === J({ book: 'DEU', ch: 6, from: 1, to: 25 }), r.ref);
    check('#697 A 旧約：訳名は新改訳2017', r.label === '新改訳2017', r.label);
    check('#697 A 旧約：25のかたまり・引用符を落とす', r.segs.length === 25 && r.segs[0].text === "試し文その1。" && r.segs[24].text === "試し文その25。", r.segs.length);
    check('#697 A 旧約：参照行と権利の一文は取り込まない行に入り、本文に入らない', J(r.dropped) === J(['申命記 6章1～25節', '聖書 新改訳2017©2017新日本聖書刊行会']) && !r.segs.some((x) => /申命記|©|刊行会/.test(x.text)), r.dropped);
    /* 参照行の区切りが全角空白のときも同じ */
    const r2 = CD.parseImported('"一節の試し文。\n二節の試し文。"\n創世記　1章1～2節\n聖書 新改訳2017©2017新日本聖書刊行会', WITH_OT);
    check('#697 A 旧約：創世記（全角空白）', r2.route === 'A' && J(r2.ref) === J({ book: 'GEN', ch: 1, from: 1, to: 2 }), r2);
    /* 「第一」の付く旧約の書 */
    const r3 = CD.parseImported('"一節の試し文。"\nサムエル記 第一　3章10節', WITH_OT);
    check('#697 A 旧約：サムエル記 第一', r3.route === 'A' && J(r3.ref) === J({ book: '1SA', ch: 3, from: 10, to: 10 }), r3);
    /* 新約だけの書の一覧（旧約を含めない呼び出し）では、旧約の書名は従来どおり読まない */
    check('#697 A 新約だけの一覧では旧約の書名を読まない', CD.parseImported(t, BOOKS).route === 'plain');
  }
  {
    const t = 'Deuteronomy 6:4-6\nThe Greatest Commandment\n[4] Verse four 試し文. [5] Verse five 試し文.\n[6] Verse six 試し文.\nESV';
    const r = CD.parseImported(t, WITH_OT);
    check('#697 B 旧約：Deuteronomy 6:4-6', r.route === 'B' && J(r.ref) === J({ book: 'DEU', ch: 6, from: 4, to: 6 }) && r.label === 'ESV', r);
    check('#697 B 旧約：3節・見出しは落とす', J(r.segs.map((x) => x.text)) === J(['Verse four 試し文.', 'Verse five 試し文.', 'Verse six 試し文.']) && r.dropped.includes('The Greatest Commandment'), r.segs);
    const g = CD.parseImported('Genesis 1:1-2\n[1] One 試し文. [2] Two 試し文.', WITH_OT);
    check('#697 B 旧約：Genesis', g.route === 'B' && g.ref.book === 'GEN', g.route);
    const ab = [['1 Samuel 3:10', '1SA'], ['Song of Solomon 2:1', 'SNG'], ['Psalm 23:1', 'PSA'], ['Ps. 23:1', 'PSA'], ['Judges 6:12', 'JDG'], ['Jude 1:3', 'JUD'], ['Ezek 37:1', 'EZK'], ['Phil 2:5', 'PHP']];
    const bad = ab.filter(([h, k]) => { const x = CD.parseImported(`${h}\n[${h.split(':')[1]}] 試し文.`, WITH_OT); return !(x.route === 'B' && x.ref.book === k); });
    check('#697 B 旧約：英語の書名・略称（新約の綴りと取り違えない）', !bad.length, bad);
  }
  {
    /* 旧約を足しても新約の判定は変わらない（経路A・B） */
    const a = CD.parseImported('"二節の試し文。\n三節の試し文。"\nコリント人への手紙 第二　5章2～3節\n聖書 新改訳2017©2017新日本聖書刊行会', WITH_OT);
    const b = CD.parseImported('Matthew 1:1-3\nThe Genealogy of Jesus Christ\n[1] Verse one test text.\n[2] Verse two test text, [3] and verse three test text.\nESV', WITH_OT);
    check('#697 旧約を足しても新約の A・B は同じ', a.route === 'A' && J(a.ref) === J({ book: '2CO', ch: 5, from: 2, to: 3 }) && b.route === 'B' && J(b.ref) === J({ book: 'MAT', ch: 1, from: 1, to: 3 }));
    const ALL_EN = WITH_OT.every((x) => CD.parseImported(`${x.key} 1:1\n[1] 試し文.`, WITH_OT).ref?.book === x.key);
    check('#697 B 66書すべて書のキー（例 DEU 1:1）でも読む', ALL_EN);
  }
  /* 物差し：口語訳1955 の旧約（リポジトリ内の本文）を数えた値が、生成データと一致する。本文は生成データに無い */
  const RD = path.join(__dirname, '..', 'public', 'assets', 'data', 'compare-ruler');
  const ja = JSON.parse(fs.readFileSync(path.join(RD, 'JA1955', 'GEN.json'), 'utf8'));
  const src = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'translations', 'JA1955', 'GEN', '1.json'), 'utf8')).verses;
  check('#595 物差し JA1955 GEN 1 は口語訳の本文を countChars で数えた値', J(ja.chapters['1']) === J(Object.fromEntries(Object.entries(src).map(([v, t]) => [v, CD.countChars(t)]))));
  const web = JSON.parse(fs.readFileSync(path.join(RD, 'WEB', 'PSA.json'), 'utf8'));
  check('#595 物差し WEB 旧約：数字だけ（本文の文字列を持たない）', Object.values(web.chapters).every((c) => Object.values(c).every((n) => Number.isInteger(n) && n > 0)) && Object.keys(web.chapters).length === 150);
  const files = fs.readdirSync(path.join(RD, 'WEB'));
  check('#595 物差しは旧約39書ずつ', files.length === 39 && fs.readdirSync(path.join(RD, 'JA1955')).length === 39);
  /* 物差しの割合で、口語訳1955 の創世記1:1-3 を元の節に割れる（自己照合） */
  const t3 = ['1', '2', '3'].map((v) => src[v]);
  const p3 = CD.splitByWeights(t3.join(''), ['1', '2', '3'].map((v) => ja.chapters['1'][v]));
  check('#595 段階2（旧約の物差し）：創世記1:1-3 を元の節に割れる', J(p3) === J(t3), p3);
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
