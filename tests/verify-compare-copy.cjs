#!/usr/bin/env node
/**
 * verify-compare-copy.cjs — FishGate の「この箇所の書き出し」の中身（キュー #686 → #935。public/app/compare/compare-copy.js）
 *
 *   1. 項目：節の順 → 種類の順。範囲外の記録は入らない。範囲より前から始まる記録は範囲の最初の節に置き、元の節を添える
 *   2. 初期チェック：記録と、全期間の履歴にあるものだけ。履歴の行の形（compare-viewed.js）と項目が1対1で合う（実データ）
 *   3. 語カードは、その節に同じ見出し語が1つのときだけ語とまとめる。2つ以上は決めない
 *   4. 選択：外したものは後で見ても戻らない・入れたものは残る・初期状態に戻る・元の選択を変えない
 *   5. 翻訳：はじめは1つ（自分の訳の印 → 表示中の内蔵訳 → 口語訳）。印の無い手元の訳は選ばない。合節・無い節
 *   6. 4つの形（HTML・Markdown・テキスト・Word の行）に同じ項目が同じ順で入る。空なら null。命題が空なら節を出さない
 *   7. 利用者の文は変えない（記号もそのまま。HTML では逃がすだけ）。HTML は最小限の要素だけ
 *   8. 辞書の定義の全文・行き先の本文・七十人訳の語義の割り当てが入らない。出典は使ったものだけ、CC BY-SA の範囲を書く
 *   9. Word：parasToDocx で同じ行が入った文書になる
 *
 * 実行：node tests/verify-compare-copy.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', 'public');
const ctx = { TextEncoder, Intl }; ctx.window = ctx; vm.createContext(ctx);
for (const rel of ['assets/js/morph-decoder.js', 'app/account/account-export.js', 'app/compare/compare-data.js', 'app/compare/compare-links.js', 'app/compare/compare-lxx.js', 'app/compare/compare-viewed.js', 'app/compare/compare-copy.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
const { CompareCopy: CC, CompareData: CD, CompareLinks: CL, CompareLxx: LX, CompareViewed: CV, AccountExport: AE } = ctx;
const lib = { CD, CL, CV, LX };
const json = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
let fail = 0, n = 0;
const check = (name, ok, detail) => { n++; if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const J = JSON.stringify;

const senses = json('assets/data/igsd/sense-map.json'), byStrong = CD.indexByStrong(json('assets/data/igsd/index.json')), na28 = json('assets/data/na28-judgments.json'), sx = json('assets/data/lxx-swete/sense-index.json');
const NAMES = { ROM: 'ローマ人への手紙', DEU: '申命記', PSA: '詩篇' };
const ntInput = (book, ch, from, to, o) => Object.assign({
  lib, ref: { book, ch, from, to }, records: [], viewed: [], tokens: json(`bible_data/nt/${book}/${ch}.json`),
  variants: CD.na28ForRange(na28, { book, ch, from, to }), par: json(`assets/data/parallels/${book}.json`), xr: json(`assets/data/xrefs/${book}.json`),
  senseOf: (t) => CD.parseSenseValue(senses[t.verseId]),
  senseLabel: (s, id) => { const e = byStrong.get(s), x = e && e.senses.find((y) => String(y.id) === String(id)); return x ? x.label : ''; },
  linkLabel: (c) => CL.displayLabel(c, NAMES), wordUrl: (s) => (byStrong.has(s) ? `https://moreskosh.com/ja/word/${s}/` : ''),
}, o);
const on = (items, c) => items.filter((x) => CC.picked(x, c));
const MEMO = '自分のメモ *そのまま* [x] <b>\n\n2行目　';

(async () => {
  /* ───── 1・3：ローマ1:16–17 ───── */
  const rec = (id, o) => Object.assign({ id, book: 'ROM', chapter: 1, created_at: `2026-12-0${id.length}` }, o);
  const records = [
    rec('m1', { kind: 'memo', verse: 14, verse_end: 17, body: MEMO }), rec('out', { kind: 'memo', verse: 18, body: '範囲外のメモ' }), rec('m2', { kind: 'memo', verse: 17, body: '17節のメモ' }),
    rec('w1', { kind: 'word_card', verse: 16, lemma: 'δύναμις', strong: 'G1411', sense_no: '1', body: '語のメモ' }), rec('w2', { kind: 'word_card', verse: 17, lemma: 'πίστις', strong: 'G4102', sense_no: '1|2' }),
    rec('p1', { kind: 'passage', verse: 16 }), rec('x1', { kind: 'xref', verse: 17, citation: 'HAB 2:4' }), rec('q1', { kind: 'pastel', verse: 17, body: '引用の訳文' }), rec('t1', { kind: 'translation', verse: 16, body: '自分で書いた訳' }),
    rec('s1', { kind: 'search', verse: 16, citation: 'MRK 5:30', body: '調べる「δύναμις」' }),
  ];
  const a = CC.itemsOf(ntInput('ROM', 1, 16, 17, { records }));
  const order = a.map((x) => x.v * 100 + CC.KINDS.indexOf(x.kind));
  check('1 節の順 → 種類の順', order.every((x, i) => !i || x >= order[i - 1]));
  check('1 識別子は重ならない', new Set(a.map((x) => x.id)).size === a.length);
  check('1 範囲外の記録は入らない', !a.some((x) => x.id === 'rec:out') && a.filter((x) => x.rec).length === records.length - 1);
  const m1 = a.find((x) => x.id === 'rec:m1');
  check('1 範囲より前から始まる記録は、範囲の最初の節に置き、元の節を添える', m1.v === 16 && m1.range === '14–17節', J([m1.v, m1.range]));
  check('2 履歴が無ければ、初期チェックは記録だけ', on(a, {}).every((x) => x.rec) && on(a, {}).length === records.length - 1);
  const w1 = a.find((x) => x.id === 'rec:w1'), w2 = a.find((x) => x.id === 'rec:w2');
  check('3 同じ見出し語が1つの節では、語カードと語を1つにまとめる', w1.text === 'δύναμις' || /δύναμις/.test(w1.text) && !a.some((x) => x.kind === 'word' && x.v === 16 && /見出し語 δύναμις/.test(x.text)), w1.text);
  check('3 語カード：見出し語・Strong・語義の名前・メモ', w1.link.text === 'G1411' && /語義 1「.+」/.test(w1.post) && w1.sub.join() === '語のメモ', J(w1));
  check('3 同じ見出し語が2つ以上（17節の πίστις）は、どれとも決めずに両方残す', w2 && a.filter((x) => x.kind === 'word' && x.v === 17 && /見出し語 πίστις$/.test(x.text)).length === 3);
  check('3 語義の候補は、候補のまま全部', /語義 1（候補）.*／語義 2（候補）/.test(w2.post), w2.post);
  check('1 同じ行き先を記録した相互参照は、記録の側だけ', !a.some((x) => x.id === 'xref:17:HAB 2:4') && CC.itemsOf(ntInput('ROM', 1, 17, 17)).some((x) => /^(xref:17|parallel):HAB 2:4$/.test(x.id)) && a.find((x) => x.id === 'rec:x1').kind === 'rec_xref');
  check('1 「調べる」の用例の記録には、条件を添える', /調べる「δύναμις」/.test(a.find((x) => x.id === 'rec:s1').text));
  const token = json('bible_data/nt/ROM/1.json').filter((t) => t.verse === '16' || t.verse === '17');
  check('1 語は出現ごとに1つ（まとめた1語を除く）', a.filter((x) => x.kind === 'word').length === token.length - 1);
  check('1 ローマ1:16–17 に本文の違いのデータは無い', !a.some((x) => x.kind === 'variant'));

  /* ───── 2：履歴の行 ↔ 項目（実データ） ───── */
  {
    let bad = [];
    for (const [b, c, f, t] of [['ROM', 10, 1, 13], ['MRK', 10, 1, 31], ['ROM', 1, 16, 17]]) {
      const inp = ntInput(b, c, f, t), ref = inp.ref, items = CC.itemsOf(inp);
      const one = (row, kind) => { const got = on(CC.itemsOf(Object.assign({}, inp, { viewed: [Object.assign({}, row)] })), {}); if (got.length !== 1 || got[0].kind !== kind) bad.push([b, c, kind, J(row), got.length]); };
      const toks = inp.tokens.filter((x) => +x.verse >= f && +x.verse <= t);
      toks.filter((_, i) => i % 9 === 0).forEach((x) => one(CV.word(ref, x), 'word'));
      inp.variants.forEach((x) => one(CV.variant(ref, x), 'variant'));
      CL.parallelsForRange(inp.par, ref).forEach((p) => one(CV.parallel(ref, inp.par, p.v, p.a), 'parallel'));
      for (const x of items.filter((y) => y.kind === 'xref')) one(CV.xref(ref, x.v, x.id.slice(`xref:${x.v}:`.length)), 'xref');
      if (on(items, {}).length) bad.push('履歴なしで選ばれた');
    }
    check('2 語・本文の違い・並行箇所・相互参照：履歴の1行が、ちょうど1つの項目の初期チェックになる', !bad.length, J(bad.slice(0, 4)));
  }
  const inp = ntInput('ROM', 10, 5, 5);
  check('2 ローマ10:5 の本文の違い：読みの違いだけ', CC.itemsOf(inp).filter((x) => x.kind === 'variant').length === inp.variants.length && inp.variants.length > 0 && CC.itemsOf(inp).filter((x) => x.kind === 'variant').every((x) => /^SBLGNT：.+／NA28：.+$/.test(x.text)));
  const old = CC.itemsOf(ntInput('ROM', 1, 17, 17, { viewed: [{ book: 'ROM', chapter: 1, verse: 17, lemma: 'πίστις', strong: 'G4102' }] }));
  check('2 位置の無い古い履歴は、その節の同じ見出し語すべて', on(old, {}).length === 3);
  const lost = CC.itemsOf(ntInput('ROM', 1, 17, 17, { viewed: [{ book: 'ROM', chapter: 1, kind: 'xref', verse: 17, target: 'PSA 1:1' }, { book: 'ROM', chapter: 2, kind: 'xref', verse: 17, target: 'PSA 1:2' }] }));
  check('2 見たのに一覧に無い行き先は足す。ほかの章の履歴は使わない', on(lost, {}).map((x) => x.text).join() === '→ 詩篇 1:1', J(on(lost, {}).map((x) => x.text)));

  /* ───── 七十人訳（申命記3:1–5・詩篇3） ───── */
  const L = await LX.load(async (u) => json(u.replace(/^\//, '')), 'DEU', 3, Array.from({ length: 29 }, (_, i) => i + 1));
  const deu = { lib, ref: { book: 'DEU', ch: 3, from: 1, to: 5 }, records: [], viewed: [], lxx: L, lxxIndex: sx, linkLabel: (c) => CL.displayLabel(c, NAMES), wordUrl: () => '', par: json('assets/data/parallels/DEU.json'), xr: json('assets/data/xrefs/DEU.json') };
  const dl = CC.itemsOf(deu).filter((x) => x.kind === 'lxx');
  {
    const bad = dl.filter((x) => { const m = /^lxx:(.+)\/(\d+)$/.exec(x.id); const got = on(CC.itemsOf(Object.assign({}, deu, { viewed: [CV.lxxWord(deu.ref, L, `${m[1]}/${m[2] - 1}`)] })), {}); return got.length !== 1 || got[0].id !== x.id; });
    check(`2 七十人訳の語（${dl.length}語）：履歴の1行が、ちょうどその語の初期チェックになる`, dl.length > 100 && !bad.length, J(bad.slice(0, 2)));
    check('8 七十人訳の語に語義を割り当てない', dl.every((x) => !/語義/.test(x.post + x.text) && !x.sense));
  }

  /* ───── 4：選択 ───── */
  const word = a.find((x) => x.kind === 'word');
  const seen = (it) => Object.assign({}, it, { on: true });
  const c1 = CC.choose({}, word.id, true), c2 = CC.choose(c1, word.id, false), frozen = J(c1);
  check('4 見ていないものを入れられる・外せる', CC.picked(word, c1) && !CC.picked(word, c2) && J(c1) === frozen);
  check('4 外したものは、後で見ても（初期チェックになっても）戻らない', !CC.picked(seen(word), c2) && !CC.picked(m1, CC.choose({}, 'rec:m1', false)));
  check('4 新しく見たものは、手で外した記録が無ければ入る', CC.picked(seen(word), {}) && !CC.picked(word, {}));
  check('4 初期状態（選択なし）に戻すと、初期チェックに戻る', on(a, CC.cleanChoice({})).length === records.length - 1);
  check('4 壊れた選択は、読めるところだけ使う', J(CC.cleanChoice({ tr: 'x', on: [1, 'a'], off: null, z: 1 })) === '{"on":["a"]}' && J(CC.cleanChoice(null)) === '{}');

  /* ───── 5：翻訳 ───── */
  const trs = [{ id: 'tr:JA1955', name: '口語訳', verses: { 16: 'ア', 17: 'イ' } }, { id: 'tr:WEB', name: 'WEB', verses: { 16: 'a' } }, { id: 'mine:私訳', name: '私訳', mine: true, verses: { 15: 'かな\n二行目' }, spans: { 15: 16 } }];
  const ids = (l) => l.map((t) => t.id).join();
  check('5 はじめは1つ：表示中の内蔵訳、なければ口語訳。印の無い手元の訳は選ばない', ids(CC.trOf(trs, {}, 'tr:WEB')) === 'tr:WEB' && ids(CC.trOf(trs, {}, '')) === 'tr:JA1955' && ids(CC.trOf(trs, {}, 'tr:BUN')) === 'tr:JA1955');
  const own = trs.map((t) => (t.mine ? Object.assign({ own: true }, t) : t));
  check('5 印のある手元の訳があれば、それ1つ', ids(CC.trOf(own, {}, 'tr:WEB')) === 'mine:私訳');
  const t2 = CC.chooseTr(trs, {}, '', 'tr:WEB', true), t0 = CC.chooseTr(trs, CC.chooseTr(trs, t2, '', 'tr:WEB', false), '', 'tr:JA1955', false);
  check('5 複数にできる・全部外せる（外したまま残る）', ids(CC.trOf(trs, t2, '')) === 'tr:JA1955,tr:WEB' && J(t0) === '{"tr":[]}' && !CC.trOf(trs, t0, '').length);
  check('5 この端末に無い訳名は数えない。選択からは消さない', ids(CC.trOf(trs, { tr: ['mine:別', 'tr:WEB'] }, '')) === 'tr:WEB' && CC.chooseTr(trs, { tr: ['mine:別'] }, '', 'tr:WEB', true).tr.includes('mine:別'));
  check('5 合節の途中から開いたときは、最初の節に合節の本文と範囲', J(CC.trCell(trs[2], 16, true)) === '{"label":"私訳（15–16節）","lines":["かな","二行目"]}' && CC.trCell(trs[2], 16, false).lines[0] === '（15節の本文に含まれます）');
  check('5 本文の無い節は、無いことを書く', CC.trCell(trs[1], 17, false).none && /この節の本文はありません/.test(CC.trCell(trs[1], 17, false).lines[0]));

  /* ───── 6・7・8：組み立て ───── */
  const place = { label: 'ローマ人への手紙 1:16–17', url: 'https://moreskosh.com/prep/rom/1-16-17' };
  const PROP = '福音は <神の力> である\n*そのまま*';
  const doc = (o) => CC.build(Object.assign({ place, proposition: PROP, verses: [16, 17], trs: [trs[0], trs[2]], items: on(a, c1), lxxText: LX.TEXT }, o));
  const d = doc();
  const plain = d.html.replace(/<br>|<\/(p|li|h2|h3)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const word4 = d.paras.map((p) => p[0]).join('\n');
  const forms = { html: plain, markdown: d.markdown.replace(/\[((?:\\.|[^\]\\])*)\]\(https?:[^)]*\)/g, '$1').replace(/\*\*/g, ''), text: d.text, word: word4 };
  const marks = d.blocks.flatMap((b) => [b.text, b.label, ...(b.lines || []), ...(b.sub || []), b.link && b.link.text, b.post].filter(Boolean));
  for (const [k, s] of Object.entries(forms)) {
    let at = 0, miss = null;
    for (const b of d.blocks) { const key = b.label || b.text || b.lines[0], i = s.indexOf(key, at); if (i < 0) { miss = key; break; } at = i; }
    check(`6 ${k}：全部の項目が、同じ順で入る`, !miss && marks.every((m) => s.includes(m)), miss || J(marks.filter((m) => !s.includes(m)).slice(0, 3)));
  }
  check('6 先頭は箇所名、次が命題、その後が節の順、末尾が出典', d.blocks.filter((b) => b.t === 'title' || b.t === 'h').map((b) => b.text).join('|') === `${place.label}|命題|16節|17節|出典`);
  check('6 命題が空なら、その節を出さない', !/命題/.test(doc({ proposition: '  \n' }).text));
  check('6 書き出すものが1つも無ければ null。命題だけでも書き出せる', doc({ proposition: '', trs: [], items: [] }) === null && /福音は/.test(doc({ trs: [], items: [] }).text));
  check('6 選んでいない項目は入らない', !doc({ items: [] }).text.includes('17節のメモ') && !d.text.includes('範囲外のメモ'));
  check('7 利用者の文は変えない', [d.text, d.markdown].every((s) => s.includes(MEMO) && s.includes(PROP)) && d.html.includes('福音は &lt;神の力&gt; である<br>*そのまま*') && word4.includes(MEMO));
  check('7 HTML は最小限の要素だけ', [...new Set((d.html.match(/<\/?([a-z0-9]+)/g) || []).map((x) => x.replace(/[</]/g, '')))].every((t) => ['h2', 'h3', 'p', 'br', 'ul', 'li', 'a', 'strong'].includes(t)) && !/style=|class=/.test(d.html));
  check('7 リンク：箇所名と、語の Strong から語ページ', d.html.startsWith(`<h2><a href="${place.url}">`) && d.markdown.includes('[G1411](https://moreskosh.com/ja/word/G1411/)'));
  const defs = json('assets/data/igsd/lemmas/G1411.json').senses.map((x) => x.def).filter(Boolean);
  check('8 辞書の定義の全文は入らない', defs.length > 0 && defs.every((x) => !d.text.includes(x)));
  const src = (o) => doc(o).blocks.filter((b) => b.t === 'src').map((b) => b.text).join('\n');
  check('8 出典：選んだ訳だけ（名前つき）', /口語訳：聖書 口語訳（日本聖書協会、1955年）/.test(src()) && /私訳：手元の訳/.test(src()) && !/World English Bible/.test(src()) && !/口語訳/.test(src({ trs: [trs[1]] })));
  check('8 出典：使った種類だけ。CC BY-SA が及ぶ項目を書く', /NTSJA（2026年版）/.test(src()) && /PasteL の引用」の項目だけ/.test(src()) && !/UBS|七十人訳/.test(src()) && src({ trs: [], items: [] , proposition: 'x' }) === '');
  const dd = CC.itemsOf(Object.assign({}, deu, { viewed: [CV.lxxWord(deu.ref, L, dl[3].id.slice(4).replace(/\d+$/, (x) => x - 1))] }));
  const pars = dd.filter((x) => x.kind === 'parallel');
  const s2 = src({ items: on(dd, {}).concat(pars.slice(0, 1)) });
  check('8 出典：七十人訳・並行箇所（UBS、CC BY-SA）', pars.length > 0 && /Swete版/.test(s2) && /UBS Parallel Passage Database/.test(s2) && /「七十人訳の語」の項目だけ/.test(s2));

  /* ───── 8b：ワークスペースの箇所が2つ以上（#958） ───── */
  const place2 = { label: '申命記 2:24–37', url: 'https://moreskosh.com/prep/DEU/2/24-37' }, all = { label: 'ローマ 1:16–17・申命 2:24–37', url: '' };
  const one = { place, verses: [16, 17], trs: [trs[0]], items: on(a, c1) }, two = { place: place2, verses: [24], trs: [trs[0]], items: [] };
  const m = CC.build({ place: all, proposition: PROP, parts: [one, two], lxxText: LX.TEXT });
  check('8b 題名 → 命題 → 箇所ごとの見出しと節 → 出典（最後に1つ）', J(m.blocks.filter((b) => ['title', 'place', 'h'].includes(b.t)).map((b) => b.text)) === J([all.label, '命題', place.label, '16節', '17節', place2.label, '24節', '出典']), J(m.blocks.filter((b) => ['title', 'place', 'h'].includes(b.t)).map((b) => b.text)));
  check('8b 同じ訳の出典は1回。命題も1回', m.text.split('聖書 口語訳（日本聖書協会').length === 2 && m.text.split('福音は <神の力>').length === 2);
  check('8b 4つの形に箇所の見出し（リンクつき）', m.text.includes(`◆ ${place2.label}`) && m.markdown.includes(`## [${place2.label}](${place2.url})`) && m.html.includes(`<h2><a href="${place2.url}">`) && m.paras.some((x) => x[0] === place2.label && x[1] === 'Title'));
  check('8b 選んだものが無い箇所は、見出しも出さない。どこにも無ければ null', !CC.build({ place: all, proposition: '', parts: [one, Object.assign({}, two, { trs: [] })], lxxText: LX.TEXT }).text.includes(place2.label) && CC.build({ place: all, proposition: '', parts: [Object.assign({}, two, { trs: [] })], lxxText: LX.TEXT }) === null);

  /* ───── 8c：アウトライン（#960） ───── */
  const OL = [{ text: '神は世を愛された\n二行目', refs: 'ローマ 1:16' }, { text: ' ', refs: '' }, { text: '', refs: 'ローマ 1:17・申命 2:24' }, { text: '信じる者', refs: '' }];
  const o = CC.build({ place: all, proposition: PROP, outline: OL, parts: [one, two], lxxText: LX.TEXT });
  check('8c 命題の次に、空でないものだけを番号を詰めて出す', J(o.blocks.filter((b) => ['title', 'h', 'ol'].includes(b.t)).slice(0, 6).map((b) => (b.t === 'ol' ? [b.n, b.refs] : b.text))) === J([all.label, '命題', 'アウトライン', [1, 'ローマ 1:16'], [2, 'ローマ 1:17・申命 2:24'], [3, '']]), J(o.blocks.slice(0, 7)));
  check('8c テキスト・Word', o.text.includes('■ アウトライン\n1. 神は世を愛された\n　　二行目\n　　節：ローマ 1:16\n2. 節：ローマ 1:17・申命 2:24\n3. 信じる者\n'), o.text.slice(0, 300));
  check('8c Markdown', o.markdown.includes('### アウトライン\n\n1. 神は世を愛された\n   二行目\n   - 節：ローマ 1:16\n2. 節：ローマ 1:17・申命 2:24\n3. 信じる者\n\n'), o.markdown.slice(0, 300));
  check('8c 書式つき', o.html.includes('<h3>アウトライン</h3><ol><li>神は世を愛された<br>二行目<br>節：ローマ 1:16</li><li>節：ローマ 1:17・申命 2:24</li><li>信じる者</li></ol><h2>'), o.html.slice(0, 400));
  const cut = (x) => J(x.blocks.filter((b) => b.t !== 'ol' && b.text !== 'アウトライン'));
  check('8c 無ければ、これまでと1字も変わらない。あっても、ほかの並びは同じ', J(CC.build({ place: all, proposition: PROP, outline: [{ text: '', refs: '' }], parts: [one, two], lxxText: LX.TEXT })) === J(m) && cut(o) === J(m.blocks));
  check('8c アウトラインだけでも書き出せる', !!CC.build({ place, outline: [{ text: 'a', refs: '' }], verses: [16], trs: [], items: [] }));
  check('8c 保存の形：空だけなら null、空の行は残す、読めない節・多すぎる件数・長すぎる文を落とす', CC.cleanOutline([{ t: ' ', v: [] }]) === null && CC.cleanOutline(null) === null
    && J(CC.cleanOutline([{ t: 'a', v: ['JHN.3.17', 'JHN.3.16', 'JHN.3.16', 'x', 3], z: 1 }, { t: '' }])) === J([{ t: 'a', v: ['JHN.3.16', 'JHN.3.17'] }, { t: '', v: [] }])
    && CC.cleanOutline(Array(12).fill({ t: 'a' })).length === 10 && CC.cleanOutline([{ t: 'a'.repeat(2000) }])[0].t.length === 1000);
  check('8c 節のまとめ：続きは1つに、箇所の順に', J(CC.verseRuns(['DEU.2.24', 'JHN.3.10', 'JHN.3.9', 'JHN.3.12', '1CO.1.1'], (b) => ['JHN', 'DEU'].indexOf(b) + 1 || 9).map((r) => `${r.book}${r.ch}:${r.from}-${r.to}`)) === J(['JHN3:9-10', 'JHN3:12-12', 'DEU2:24-24', '1CO1:1-1']));

  /* ───── 8d：アウトラインの区画（#962） ───── */
  const it = (id, v, o) => Object.assign({ id, v, kind: 'memo', tag: '自分のメモ', range: '', on: true, rec: true, text: '', link: null, post: '', body: [id + ' の文'], sub: [] }, o);
  const p1 = { ref: { book: 'ROM', chapter: 1 }, place, verses: [16, 17, 18], trs: [trs[0]], items: [it('r16', 16), it('r17', 17), it('r18', 18)] };
  const p2 = { ref: { book: 'DEU', chapter: 2 }, place: place2, verses: [24, 25], trs: [], items: [it('d24', 24), it('d25', 25)] };
  const LB = { ROM: 'ローマ', DEU: '申命' }, verseLabel = (ks) => CC.verseRuns(ks, (b) => ['ROM', 'DEU'].indexOf(b)).map((r) => `${LB[r.book]} ${r.ch}:${r.from}${r.to > r.from ? '–' + r.to : ''}`).join('・');
  const olOf = (l) => l.map(([text, ...keys]) => ({ text, refs: keys.length ? verseLabel(keys) : '', keys }));
  const mk = (l, parts) => CC.build(Object.assign({ place: parts.length > 1 ? all : place, proposition: PROP, outline: olOf(l), verseLabel, lxxText: LX.TEXT }, parts.length > 1 ? { parts } : parts[0]));
  /* 本文だけ（アウトラインの一覧の後、出典の前）。区画は番号、節は見出し、記録は id */
  const bodyOf = (x) => {
    const B = x.blocks, i = B.findIndex((b) => b.t === 'sec' || b.t === 'place');
    return B.slice(i, B.findIndex((b) => b.text === '出典')).filter((b) => b.t !== 'tr').map((b) => (b.t === 'sec' ? `#${b.n}` : b.t === 'note' ? b.id : b.text));
  };
  const same = (name, x, want) => check(name, J(bodyOf(x)) === J(want), J(bodyOf(x)));
  const three = mk([['一', 'ROM.1.17'], ['二', 'ROM.1.16'], ['三', 'ROM.1.18']], [p1]);
  same('8d 3件に節を設定：本文はアウトラインの順。設定していない節が無ければ、最後の区画は出ない', three, ['#1', '17節', 'r17', '#2', '16節', 'r16', '#3', '18節', 'r18']);
  check('8d アウトラインだけの一覧は残り、範囲が付く', three.blocks.filter((b) => b.t === 'ol').map((b) => b.refs).join() === 'ローマ 1:17,ローマ 1:16,ローマ 1:18');
  const left = mk([['一\n二行目', 'ROM.1.17'], ['節なし'], ['', 'ROM.1.18']], [p1]);
  same('8d 設定していない節は最後にまとまる。節の無いアウトラインは見出しだけ', left, ['#1', '17節', 'r17', '#2', '#3', '18節', 'r18', '#0', '16節', 'r16']);
  check('8d テキスト', left.text.includes('\n◆ 1. 一\n二行目\n節：ローマ 1:17\n\n■ 17節\n') && left.text.includes('\n◆ 2. 節なし\n\n◆ 3. 節：ローマ 1:18\n') && left.text.includes('\n◆ アウトラインに設定していない節\n\n■ 16節\n'), left.text);
  check('8d Markdown', left.markdown.includes('## 1. 一\n\n二行目\n\n節：ローマ 1:17\n\n### 17節\n') && left.markdown.includes('## 2. 節なし\n\n## 3. 節：ローマ 1:18\n') && left.markdown.includes('## アウトラインに設定していない節\n\n### 16節\n'), left.markdown);
  check('8d 書式つき・Word', left.html.includes('<h2>1. 一</h2><p>二行目<br>節：ローマ 1:17</p><h3>17節</h3>') && left.html.includes('<h2>アウトラインに設定していない節</h2><h3>16節</h3>') && left.paras.some((x) => x[0] === '1. 一' && x[1] === 'Title'), left.html);
  const both = mk([['一', 'ROM.1.16', 'ROM.1.17'], ['二', 'ROM.1.17']], [p1]);
  same('8d 同じ節が2つのアウトラインにあれば、両方の区画に入る', both, ['#1', '16節', 'r16', '17節', 'r17', '#2', '17節', 'r17', '#0', '18節', 'r18']);
  const multi = mk([['一', 'DEU.2.25', 'ROM.1.18'], ['二', 'ROM.1.16']], [p1, p2]);
  same('8d 箇所が2つ以上：箇所の順・節の順。見出しに箇所名', multi, ['#1', 'ローマ 1:18', 'r18', '申命 2:25', 'd25', '#2', 'ローマ 1:16', 'r16', '#0', 'ローマ 1:17', 'r17', '申命 2:24', 'd24']);
  check('8d 箇所のリンクは、その箇所が最初に出る所に1つずつ', [place.url, place2.url].every((u) => [multi.text, multi.markdown, multi.html].every((x) => x.split(u).length === 2)) && multi.markdown.includes(`### [ローマ 1:18](${place.url})`), multi.text);
  const ids4 = (x) => [x.text, x.markdown, x.html, x.paras.map((y) => y[0]).join('\n')].map((s) => (s.match(/[rd]\d\d の文/g) || []).join());
  check('8d 4つの形で順がそろい、記録が落ちない', [three, left, both, multi].every((x) => new Set(ids4(x)).size === 1) && [p1, p2].flatMap((x) => x.items).every((x) => multi.text.includes(x.id + ' の文')));
  const odd = mk([['一', 'ROM.1.16', 'ROM.1.17', 'ROM.1.18']], [Object.assign({}, p1, { items: p1.items.concat(it('r19', 19)) })]);
  check('8d 本文に番号の無い節の記録は、最後に入る（訳文は付けない）', J(bodyOf(odd).slice(-3)) === J(['#0', '19節', 'r19']) && odd.blocks.filter((b) => b.t === 'tr').length === 3, J(bodyOf(odd)));
  const none = mk([['一'], ['二']], [p1, p2]), bare = mk([], [p1, p2]);
  same('8d 節の設定が無ければ、箇所ごと・節の順のまま', none, [place.label, '16節', 'r16', '17節', 'r17', '18節', 'r18', place2.label, '24節', 'd24', '25節', 'd25']);
  check('8d アウトラインが無いときと、本文は同じ', J(bodyOf(none)) === J(bodyOf(bare)) && !none.text.includes('設定していない節'));
  check('8d 訳も項目も選んでいなければ、アウトラインの一覧だけ', !mk([['一', 'ROM.1.16']], [Object.assign({}, p1, { trs: [], items: [] })]).blocks.some((b) => b.t === 'sec'));

  /* ───── 9：Word ───── */
  const bytes = AE.parasToDocx(d.paras), xml = Buffer.from(bytes).toString('utf8');
  const body = xml.slice(xml.indexOf('<w:body>'), xml.indexOf('</w:body>'));
  const got = [...body.matchAll(/<w:p>(.*?)<\/w:p>/g)].map((m) => m[1].replace(/<w:pPr>.*?<\/w:pPr>/, '').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  check('9 Word の文書に、同じ行が同じ順で入る', bytes[0] === 0x50 && J(got) === J(d.paras.map((p) => p[0])), J(got.slice(0, 3)));

  console.log(`\n${n - fail}/${n} PASS`);
  process.exit(fail ? 1 : 0);
})();
