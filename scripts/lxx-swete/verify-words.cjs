#!/usr/bin/env node
'use strict';
/*
 * 七十人訳の語の詳細（キュー #758）を、全39書の全部の語で検査し、割合を数える。画面の部品（compare-lxx.js・compare-data.js・morph-decoder.js）をそのまま使う。
 *   node scripts/lxx-swete/verify-words.cjs            検査と全体の数
 *   node scripts/lxx-swete/verify-words.cjs --books    書ごとの表（TSV）も出す
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { lemmaKey } = require('./lib.cjs');
const PUB = path.join(__dirname, '../../public');
const D = path.join(PUB, 'assets/data/lxx-swete');
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sb = { console }; sb.window = sb; vm.createContext(sb);
for (const f of ['assets/js/morph-decoder.js', 'app/compare/compare-data.js', 'app/compare/compare-lxx.js']) vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), sb, { filename: f });
const LX = sb.CompareLxx, CD = sb.CompareData;
const errs = []; const ok = (c, m) => { if (!c && errs.length < 30) errs.push(m); };
const sx = J(path.join(D, 'sense-index.json')), map = J(path.join(__dirname, 'lemma-map.json'));

/* 索引：引き先が在り、別の語に当てていない */
const entry = new Map(); const E = (s) => { if (!entry.has(s)) { const f = path.join(PUB, 'assets/data/igsd/lemmas', s + '.json'); entry.set(s, fs.existsSync(f) ? J(f) : null); } return entry.get(s); };
const manual = { ...map.spelling, ...map.voice, ...map.capital };
for (const [l, ss] of Object.entries(sx.senses)) for (const s of ss) {
  const e = E(s); ok(e && e.senses.length && e.senses.every((x) => x.label), `語義が無い ${l} ${s}`); if (!e) continue;
  ok(!map.distinct[l], `別の語に当てている ${l}`);
  ok(manual[l] ? e.lemma.normalize('NFC') === manual[l].normalize('NFC') : lemmaKey(e.lemma.replace(/\(.*\)/, '')) === lemmaKey(l) || lemmaKey(e.lemma) === lemmaKey(l), `引き先が違う ${l} → ${e.lemma}`);
}
for (const [l, s] of [['γίγνομαι', 'G1096'], ['εἰς', 'G1519'], ['εἷς', 'G1520'], ['οὐ', 'G3756'], ['ἐκτός', 'G1622'], ['ἕκτος', 'G1623'], ['θεός', 'G2316']]) ok((sx.senses[l] || []).join() === s, `代表例 ${l} → ${sx.senses[l]}`);

/* 形態：タグの全部の桁に名前が付く（出ない桁があれば失敗） */
const digits = (t) => [...t].slice(1).filter((c) => c !== '-').length;
const EXT = {}; const tags = new Map();
const tot = {}; const books = [];
const openN = {}; const futPerf = { n: 0, same: 0 };
const add = (o, k) => { o[k] = (o[k] || 0) + 1; };
for (const { code } of J(path.join(D, 'meta.json')).books) {
  const c = {};
  for (const f of fs.readdirSync(path.join(D, code))) for (const v of J(path.join(D, code, f)).verses) for (const w of v.w) {
    const d = LX.describe(w, sx);
    add(c, 'words'); add(c, 'src_' + d.src);
    ok((d.src === 'tag') === !!d.morph || w[4][0] === 'u', `形態の有無 ${code} ${w[0]} ${w[4]}`);
    if (d.src === 'tag') { tags.set(w[4], (tags.get(w[4]) || 0) + 1); }
    if (d.src === 'guess') ok(!d.morph, '推定に形態 ' + w[0]);
    if (!d.groups.length) continue;
    for (const g of d.groups) if (['πᾶς', 'ἄλλος', 'ἕτερος', 'ἕκαστος', 'ἅπας', 'οὗτος', 'ὅδε', 'αὐτός'].includes(g.lemma)) {
      const o = openN[g.lemma] || (openN[g.lemma] = { n: 0, senses: 0, pron: 0, guess: 0 });
      o.n++; if (g.kind === 'senses') o.senses++; if (d.src === 'tag' && w[4][0] === 'p') o.pron++; if (d.src === 'guess') o.guess++;
    }
    if (d.src === 'tag' && w[4].startsWith('v') && w[4][3] === 't' && w[4][5] === 'm') { futPerf.n++; if (d.morph.split('／').includes('中動・受動同形')) futPerf.same++; }
    const kinds = d.groups.map((g) => g.kind); ok(kinds.every(Boolean), '種別 ' + w[0]);
    const content = kinds.some((k) => k === 'senses' || k === 'none');   /* 冠詞・代名詞・固有名詞だけの語を除く */
    if (d.src === 'tag') add(c, 'tag_' + kinds[0]);
    if (content) { add(c, 'content'); if (kinds.includes('senses')) add(c, 'reach'); }
    if (d.src === 'tag' && content && 'nvad'.includes(w[4][0])) { add(c, 'nvad'); if (kinds[0] === 'senses') add(c, 'nvadReach'); }
  }
  books.push([code, c]); for (const k of Object.keys(c)) tot[k] = (tot[k] || 0) + c[k];
}
for (const [t, n] of tags) {
  const parts = LX.morphText(t).split('／').length;
  ok(parts === digits(t) + (t[0] === 'u' ? 0 : 1) || t[0] === 'u', `名前の付かない桁 ${t}（${n}語）→ ${LX.morphText(t)}`);
  const d = sb.decodeGlauxTag(t);
  for (const k of Object.keys(LX.MORPH_EXT)) if (d[k] && LX.MORPH_EXT[k][d[k]]) EXT[LX.MORPH_EXT[k][d[k]]] = (EXT[LX.MORPH_EXT[k][d[k]]] || 0) + n;
}
for (const [t, want] of [['v3saia---', '動詞／直説法／アオリスト／能動／3人称／単数'], ['v3srim---', '動詞／直説法／完了／中動・受動同形／3人称／単数'], ['v3saim---', '動詞／直説法／アオリスト／中動／3人称／単数'], ['v3sfip---', '動詞／直説法／未来／受動／3人称／単数'], ['l-s---mn-', '冠詞／主格／男性／単数'], ['a-p---mnc', '形容詞／主格／男性／複数／比較級'], ['v3stim---', '動詞／直説法／未来完了／中動・受動同形／3人称／単数'], ['c--------', '接続詞']]) ok(LX.morphText(t) === want, `形態 ${t} → ${LX.morphText(t)}`);
/* #760：5語はどの出所でも語義の欄が出る。真の代名詞は出ない。未来完了の中動は「中動・受動同形」 */
const OPEN = ['πᾶς', 'ἄλλος', 'ἕτερος', 'ἕκαστος', 'ἅπας'];
ok([...LX.OPEN_PRON].join() === OPEN.join(), '語義の欄を出す代名詞の一覧が変わっている');
for (const l of OPEN) ok(openN[l] && openN[l].n === openN[l].senses, `語義の欄が出ない ${l} ${JSON.stringify(openN[l])}`);
for (const l of ['οὗτος', 'ὅδε', 'αὐτός']) ok(openN[l] && !openN[l].senses, `代名詞に語義の欄が出る ${l}`);
ok(futPerf.n === 19 && futPerf.same === 19, `未来完了の中動 ${JSON.stringify(futPerf)}`);
/* 新約の表には足していない（「調べる」の選択肢が変わらない） */
ok(!CD.POS_JA.article && !CD.MORPH_JA.number.dual && !CD.MORPH_JA.gender.common && !CD.MORPH_JA.tense['future perfect'] && !CD.MORPH_JA.voice['middle or passive'] && !CD.MORPH_JA.degree, '新約の形態の表が変わっている');

if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
const pc = (a, b) => (b ? (100 * (a || 0) / b).toFixed(1) : '-') + '%';
const g = (c, k) => c[k] || 0;
if (process.argv.includes('--books')) {
  console.log(['書', '語数', '見出し語と形態', '推定', '未付与', '未付与（大文字）', '内容語など', 'うち新約での語義', '割合', '名詞・動詞・形容詞・副詞', 'うち新約での語義', '割合'].join('\t'));
  for (const [b, c] of [...books, ['全書', tot]]) console.log([b, c.words, ...['src_tag', 'src_guess', 'src_none', 'src_name'].map((k) => pc(c[k], c.words)), g(c, 'content'), g(c, 'reach'), pc(c.reach, c.content), g(c, 'nvad'), g(c, 'nvadReach'), pc(c.nvadReach, c.nvad)].join('\t'));
}
console.log(`OK：${tot.words}語。形態タグ${tags.size}種すべてに名前が付く。見出し語と形態 ${tot.src_tag}（${pc(tot.src_tag, tot.words)}）・推定 ${tot.src_guess}（${pc(tot.src_guess, tot.words)}）・未付与 ${tot.src_none + tot.src_name}（${pc(tot.src_none + tot.src_name, tot.words)}）`);
console.log(`  語義の欄：冠詞・代名詞 ${tot.tag_closed}、固有名詞 ${tot.tag_name}、新約での語義 ${tot.tag_senses}、未割り当て ${tot.tag_none}（いずれも形態の付いた語）`);
console.log(`  「新約での語義」が出る割合：冠詞・代名詞・固有名詞・未付与を除く語 ${tot.reach}/${tot.content}＝${pc(tot.reach, tot.content)}、名詞・動詞・形容詞・副詞 ${tot.nvadReach}/${tot.nvad}＝${pc(tot.nvadReach, tot.nvad)}`);
console.log('  #760 で語義の欄を出す語（語数／うち GLAUx が代名詞／うち推定）：' + OPEN.map((l) => `${l} ${openN[l].n}／${openN[l].pron}／${openN[l].guess}`).join('、'));
console.log('  既存の表に無かった呼び名（語数）：' + Object.entries(EXT).map(([k, n]) => `${k} ${n}`).join('、'));
