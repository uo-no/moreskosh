#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：変換結果の検査（キュー #967）
//
//   node hebrew/tools/verify-ot.cjs [--macula <WLC/lowfat>] [--data <hebrew/data>]
//
// 件数は inventory/OT.json（#964 の実測）と比べる。--macula を付けると素材とも照合する。
// 変換器の読み込み部品（lib-ot.cjs）は使わず、素材の XML は正規表現で別に読む（同じ誤りを二度通さないため）。
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const maculaDir = opt('--macula');
const DATA = opt('--data') || path.join(__dirname, '..', 'data');
const OT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'inventory', 'OT.json'), 'utf8'));
const CODES = Object.keys(OT.books);
const results = [];
const check = (name, bad, note) => results.push({ name, bad, note });
const json = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));
const count = (a, f) => { let n = 0; for (const x of a) if (f(x)) n++; return n; };

const KEYS = ['corpusId', 'language', 'tokenId', 'wordId', 'ref', 'book', 'chapter', 'verse', 'chapterJa', 'verseJa', 'text', 'after', 'elided', 'strong',
  'lemma', 'strongLemma', 'morph', 'pos', 'class', 'type', 'stem', 'person', 'gender', 'number', 'state', 'role', 'lang', 'english', 'gloss', 'japanese'].join();
const NUMERIC = new Set(['chapter', 'verse', 'chapterJa', 'verseJa']);
const BAD = /[<>\\\uFFFD\u0000-\u0008\u000B-\u001F\u007F]|="|&(?:[a-z]+|#\d+);|\*\*|xml:|\b(?:id|ref|lemma|morph)=/i;
const AFTER = /^(| |־|׃|׃ס|׃פ|׀|ס|פ)$/;
// 収録しない欄の値の形：意味領域の番号（6桁以上の数字）・sensenumber（数字だけ）・ギリシャ文字・G番号・漢字
const EXCLUDED = /\d{6,}|^\d+$|[\u0370-\u03FF\u1F00-\u1FFF]|\bG\d{3,}|[\u4E00-\u9FFF]/;

const files = [], counts = [], ids = [], shape = [], residue = [], excluded = [], mapBad = [], kqBad = [], srcBad = [], verseBad = [], excludedSrc = [];
const allIds = new Set(); const total = { chapters: 0, verses: 0, tokens: 0, tokensWithoutText: 0, words: 0, aramaic: 0 };
const kqTotal = { meaning: 0, spelling: 0, unlinked: 0 };
let numerals = 0; // 英語グロスが数字の数詞（「200」など）。sensenumber との混同は、素材の値との照合で別に確かめる
let checkedAttrs = 0, checkedVerses = 0, excludedValues = 0;

const unesc = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1))));
const srcNames = maculaDir ? fs.readdirSync(maculaDir).filter((f) => f.endsWith('-lowfat.xml')).sort() : [];
const FROM = { strongLemma: 'stronglemma', lemma: 'lemma', morph: 'morph', pos: 'pos', class: 'class', type: 'type', stem: 'stem', person: 'person', gender: 'gender',
  number: 'number', state: 'state', role: 'role', lang: 'lang', english: 'english', gloss: 'gloss', ref: 'ref', after: 'after' };

CODES.forEach((code, bi) => {
  const exp = OT.books[code], no = String(bi + 1).padStart(2, '0');
  const want = new Set(['verse-map.json', ...Array.from({ length: exp.chapters }, (_, i) => `${i + 1}.json`)]);
  let have = []; try { have = fs.readdirSync(path.join(DATA, code)); } catch { /* 下で欠けとして数える */ }
  for (const f of want) if (!have.includes(f)) files.push(`${code}/${f} が無い`);
  for (const f of have) if (!want.has(f)) files.push(`${code}/${f} は想定外`);
  if (files.length) return;
  const vm = json(`${code}/verse-map.json`);
  const book = [], verses = new Set(), words = new Set();
  const jaByVerse = new Map(), wordSeq = new Map();
  for (let c = 1; c <= exp.chapters; c++) {
    const ch = json(`${code}/${c}.json`);
    let prev = '';
    for (const t of ch) {
      const m = /^o(\d\d)(\d{3})(\d{3})(\d{3})\dה?$/.exec(t.tokenId);
      if (!m || m[1] !== no || allIds.has(t.tokenId) || t.tokenId <= prev || t.wordId !== t.tokenId.slice(0, 12) || +m[2] !== c || t.chapter !== String(c)
        || t.verse !== String(+m[3]) || t.ref !== `${code === 'NAH' ? 'NAM' : code} ${c}:${+m[3]}!${+m[4]}` || t.book !== code) ids.push(t.tokenId);
      prev = t.tokenId; allIds.add(t.tokenId);
      if (Object.keys(t).join() !== KEYS || t.corpusId !== 'OT' || !{ H: 'hbo', A: 'arc' }[t.lang] || t.language !== { H: 'hbo', A: 'arc' }[t.lang]
        || t.japanese !== '' || t.elided !== (t.text === '') || !/^(H\d{4}[a-z]?(\|H\d{4}[a-z]?)?)?$/.test(t.strong)) shape.push(t.tokenId);
      for (const k in t) {
        const v = t[k];
        if (typeof v !== 'string') continue;
        if (BAD.test(v) || (k !== 'after' && v !== v.trim())) residue.push(`${t.tokenId} ${k}=${JSON.stringify(v)}`);
        if (k !== 'tokenId' && k !== 'wordId' && !NUMERIC.has(k) && EXCLUDED.test(v) && !((k === 'english' || k === 'gloss') && /^\d{1,3}$/.test(v) && ++numerals)) excluded.push(`${t.tokenId} ${k}=${JSON.stringify(v)}`);
      }
      if (!/^[\u0591-\u05F4]*$/.test(t.text) || !AFTER.test(t.after)) residue.push(`${t.tokenId} text/after`);
      const hv = `${t.chapter}:${t.verse}`;
      verses.add(hv); words.add(t.wordId); book.push(t);
      if (!jaByVerse.has(hv)) jaByVerse.set(hv, new Map());
      jaByVerse.get(hv).set(t.wordId, `${t.chapterJa}:${t.verseJa}`);
    }
    // 素材との照合
    if (maculaDir) {
      const xml = fs.readFileSync(path.join(maculaDir, srcNames.find((f) => f.startsWith(no + '-') && f.endsWith(`-${String(c).padStart(3, '0')}-lowfat.xml`))), 'utf8');
      const src = new Map();
      for (const m of xml.matchAll(/<w\s([^>]*?)(?:\/>|>([^<]*)<\/w>)/g)) {
        const a = {}; for (const x of m[1].matchAll(/([\w:]+)="([^"]*)"/g)) a[x[1]] = unesc(x[2]);
        a['#'] = unesc(m[2] || ''); src.set(a['xml:id'], a);
      }
      if (src.size !== ch.length) srcBad.push(`${code} ${c} 件数 ${ch.length}≠${src.size}`);
      const text = {};
      for (const t of ch) {
        const a = src.get(t.tokenId);
        if (!a) { srcBad.push(t.tokenId); continue; }
        if (t.text !== a['#']) srcBad.push(`${t.tokenId} text`);
        for (const k in FROM) { checkedAttrs++; if (t[k] !== (a[FROM[k]] || '')) srcBad.push(`${t.tokenId} ${k}`); }
        if (t.strong.replace(/H/g, '') !== (a.strongnumberx || '')) srcBad.push(`${t.tokenId} strong`);
        // 収録しない属性の値そのものが、そのトークンのどこかの欄に入っていないか
        for (const k of ['sdbh', 'lexdomain', 'coredomain', 'greek', 'greekstrong', 'sensenumber', 'mandarin']) {
          if (!a[k]) continue;
          excludedValues++;
          for (const o in t) if (!NUMERIC.has(o) && t[o] === a[k]) excludedSrc.push(`${t.tokenId} ${o}＝${k} の値`);
        }
        const v = `${t.chapter}:${t.verse}`; text[v] = (text[v] || '') + t.text + t.after;
      }
      for (const m of xml.matchAll(/<milestone unit="verse" id="\S+ (\d+:\d+)">[^<]*<\/milestone>([^<]*)<\/p>/g)) {
        checkedVerses++; if ((text[m[1]] || '').trim() !== unesc(m[2]).trim()) verseBad.push(`${code} ${m[1]}`);
        delete text[m[1]];
      }
      for (const v in text) verseBad.push(`${code} ${v} が素材の <p> に無い`);
    }
  }

  // 件数
  const same = (label, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) counts.push(`${code} ${label} ${JSON.stringify(a)}≠${JSON.stringify(b)}`); };
  const uniq = (f) => new Set(book.flatMap(f)).size;
  const sorted = (o) => Object.entries(o).sort((x, y) => (x[0] < y[0] ? -1 : 1));
  const verbs = book.filter((t) => t.pos === 'verb'), stems = {};
  for (const t of verbs) stems[`${t.lang} ${t.stem}`] = (stems[`${t.lang} ${t.stem}`] || 0) + 1;
  same('節', verses.size, exp.verses); same('トークン', book.length, exp.tokens); same('語', words.size, exp.words);
  same('文字の無いトークン', count(book, (t) => t.elided), exp.tokensWithoutText);
  same('アラム語', count(book, (t) => t.language === 'arc'), exp.aramaicTokens);
  same('lemma', uniq((t) => [`${t.lang}|${t.lemma}`]), exp.lemmas);
  same('Strong', uniq((t) => (t.strong ? t.strong.split('|') : [])), exp.strongNumbers);
  same('(lemma, Strong)', uniq((t) => [`${t.lemma}\t${t.strong}`]), exp.lemmaStrongPairs);
  same('動詞', verbs.length, exp.verbTokens); same('語幹', sorted(stems), sorted(exp.stems));
  total.chapters += exp.chapters; total.verses += verses.size; total.tokens += book.length; total.words += words.size;
  total.tokensWithoutText += count(book, (t) => t.elided); total.aramaic += count(book, (t) => t.lang === 'A');

  // 節番号：OT.json の一覧（範囲）を開いて、対応表・各トークンの両方と比べる
  const shift = {};
  const lab = (x) => (x.endsWith(' 表題') ? x.replace(' 表題', ':0') : x);
  for (const r of OT.items.verseShifts.value[code]?.ranges || []) {
    const [hc, h1, h2] = r.hebrew.split(/[:-]/).map(Number);
    if (r.verses === 1) { shift[r.hebrew] = r.ja.split('・').map(lab); continue; }
    const [jc, j1] = r.ja.split(/[:-]/).map(Number);
    for (let v = h1; v <= h2; v++) shift[`${hc}:${v}`] = [`${jc}:${j1 + v - h1}`];
  }
  same('ずれる節', Object.keys(shift).length, exp.shiftedVerses);
  same('対応表の節', Object.keys(vm.hebrewToJa).length, exp.verses);
  for (const [hv, map] of jaByVerse) {
    const e = (shift[hv] || [hv]).join(), inMap = [].concat(vm.hebrewToJa[hv]).join(), seq = [...map.values()];
    if (inMap !== e || [...new Set(seq)].join() !== e) mapBad.push(`${code} ${hv} 期待 ${e}・対応表 ${inMap}・トークン ${[...new Set(seq)]}`);
    if (seq.filter((v, i) => i && v !== seq[i - 1]).length !== e.split(',').length - 1) mapBad.push(`${code} ${hv} 節の中で行き来している`);
  }

  // ケティブ／ケレ
  let kq; try { kq = json(`ketiv-qere/${code}.json`).items; } catch { kqBad.push(`${code} が無い`); return; }
  same('ケティブ／ケレ', [count(kq, (x) => x.kind === 'meaning'), count(kq, (x) => x.kind === 'spelling')], [exp.ketivQere.meaningful, exp.ketivQere.spellingOnly]);
  const cons = (s) => s.replace(/[^\u05D0-\u05EA]/g, '');
  const wt = new Map(); for (const t of book) wt.set(t.wordId, (wt.get(t.wordId) || '') + t.text);
  for (const x of kq) {
    kqTotal[x.kind]++; if (!x.wordId) kqTotal.unlinked++;
    if (!x.ketiv.text || (!x.qere.text && x.textIs !== 'ketiv' && x.textIs !== '')) kqBad.push(x.tahotRef + ' 空');
    const vals = [x.qere.text, x.ketiv.text, x.leningrad];
    if (vals.some((v) => /[^\u0591-\u05F4 ]/.test(v))) kqBad.push(`${x.tahotRef} 本文にヘブライ文字以外`);
    if ([x.qere.strong, x.qere.morph, x.ketiv.strong, x.ketiv.morph].some((v) => /[^A-Za-z0-9\/+ ]/.test(v))) kqBad.push(`${x.tahotRef} 番号・形態に想定外の文字`);
    if (!x.wordId) continue;
    const w = wt.get(x.wordId), ok = { qere: [x.qere.text], ketiv: [x.ketiv.text], both: [x.qere.text, x.ketiv.text] }[x.textIs];
    if (!w || !ok || ok.some((v) => cons(v) !== cons(w))) kqBad.push(`${x.tahotRef} と ${x.wordId} の子音字が違う`);
    if (+x.wordId.slice(3, 6) !== +x.chapter || +x.wordId.slice(6, 9) !== +x.verse || jaByVerse.get(`${x.chapter}:${x.verse}`).get(x.wordId) !== `${x.chapterJa}:${x.verseJa}`) kqBad.push(`${x.tahotRef} の章節`);
  }
});

const T = OT.items.totals.value;
if (['chapters', 'verses', 'tokens', 'tokensWithoutText', 'words'].some((k) => total[k] !== T[k]) || total.aramaic !== OT.items.aramaic.value) counts.push('合計 ' + JSON.stringify(total));
const dirs = fs.readdirSync(DATA).filter((d) => !CODES.includes(d) && d !== 'ketiv-qere'); if (dirs.length) files.push('想定外：' + dirs);
check('39書のファイルがそろい、余分が無い', files);
check('件数が OT.json と一致（書ごと：章・節・トークン・語・文字なし・アラム語・lemma・Strong・組・動詞・語幹・ずれる節・ケティブ／ケレ、と合計）', counts, JSON.stringify(total));
check('tokenId が一意で本文順、章・節・ref・wordId と一致', ids, `${allIds.size} 種`);
check('欄の並びが全トークンで申命記と同じ、language・strong・elided・japanese の形', shape);
check('残渣（マークアップ断片・属性文字列・実体参照・置換文字・制御文字・前後の空白）が無い', residue);
check('収録しない欄の値の形（意味領域の番号・sensenumber・ギリシャ文字・G番号・漢字）が無い', excluded, `数詞の英語グロス ${numerals} 値は除く`);
check('節番号の対応表・各トークンの日本語訳の章節が OT.json の一覧と一致', mapBad);
check('ケティブ／ケレの形、結び付けた語と子音字が一致', kqBad, JSON.stringify(kqTotal));
if (maculaDir) {
  check('素材の属性と全欄が一致', srcBad, `${checkedAttrs} 値`);
  check('収録しない属性の値が、そのトークンのどの欄にも入っていない', excludedSrc, `素材の値 ${excludedValues} 件と照合`);
  check('節の本文の復元（text＋after の連結＝MACULA の <p>）', verseBad, `${checkedVerses} 節`);
}
let fail = 0;
for (const r of results) { if (r.bad.length) fail++; console.log(`${r.bad.length ? 'FAIL' : 'PASS'}  ${r.name}${r.note ? ' — ' + r.note : ''}${r.bad.length ? ` — ${r.bad.length}件 ${r.bad.slice(0, 8).join(' ／ ')}` : ''}`); }
console.log(fail ? `FAIL ${fail} 件` : 'ALL PASS');
process.exitCode = fail ? 1 : 0;
