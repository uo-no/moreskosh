#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：配信用のファイルを作る（申命記はキュー #693、39書と語義の下書きは #975）
//
//   node hebrew/tools/build-delivery.cjs                 # hebrew/dist/<書>/<章>.json（929ファイル）を書く
//   node hebrew/tools/build-delivery.cjs --check         # 書かずに、置いてあるファイルとの一致だけ確かめる
//   node hebrew/tools/build-delivery.cjs --stats         # 容量（そのまま・gzip・brotli）と、語義の状態の件数を出す
//   末尾に書コードを並べると、その書だけ（例：build-delivery.cjs --check DEU PSA）
//
// 入力（すべてリポジトリの中。外部の素材は要らない）：
//   hebrew/data/<書>/<章>.json（変換データ。ヘブライ語の章ごと）、hebrew/catalog/OT-*.json（語義目録の下書き）、
//   hebrew/catalog/bdb/checked.json（BDB と照合できた語義。#982）、
//   hebrew/assignments/[<帯>/]data/<書>.json（用例割り当ての下書き）、hebrew/names/（固有名詞・民族名の同定の下書き。#981）、
//   hebrew/entry-undecided/data.json（見出しごと未決定だった446件の処理の下書き。#983。上の三つに重ねる）、hebrew/syntax/<書>.json（構文の木。#989）、
//   hebrew/data/ketiv-qere/<書>.json（ケティヴ／ケレ。#991）
// 出力：日本語訳（口語訳・文語訳）の章ごとのファイル。作業台は日本語訳の節番号で箇所を開くので、1つの日本語訳の章＝1ファイル
//       （例：日本語訳の申命記12章のファイルには、ヘブライ語 13:1 の本文が 12:32 として入る）。
//
// 置き場：hebrew/dist/（public/ の外）。公開ファイルとしては配信しない。Supabase Storage の非公開バケット red-edition に
//         <書>/<章>.json として置き、RLS（has_red_edition_access() が true の利用者だけ読める。#980 から FishGate の利用者全員）を通して画面が読む。
//
// 章のファイル：{ book, chapter, numbering, source, draft: 1, senses, notes, names, verses, trees, treeWords? }
//   trees     { "ヘブライ語の章:節": 木 }。その章に語のある節だけ。形は tools/build-syntax.cjs の冒頭。木はヘブライ語の1節まるごと（#989）
//   treeWords 木には出るが、日本語訳では別の章に入る語（イザヤ63:19 だけ）。[{ id, m: [{ id, t, e?, mo }] }]
//   verses[]  { v, hc?, hv?, hs?, words: [{ id, m: [形態素] }] }
//   kq        ケティヴ／ケレの違いのある所だけに付く（#991）。語の kq＝[本文に出ている形, ケティヴ, ケレ, 綴りだけの違いなら 1]。
//             本文に出ている形：q＝ケレ、k＝ケティヴ、b＝子音字が同じ、a＝ケレ（書かれていない語を読み足す所で、本文の次の語がその語）。ケレの空＝書かれているが読まない語。
//             節の kq＝語に結び付いていない違い（28件）の並び [[ケティヴ, ケレ, 綴りだけなら 1]]。どの語のことかは推測しない
//             v＝日本語訳の節（詩篇の表題は 0）。hc・hv＝ヘブライ語の番号（違う節だけ）。hs＝ヘブライ語の複数の節が1つの節に当たるときの範囲（10節だけ）
//   形態素    許可リスト（morpheme() のとおり）。英語グロス（english・gloss）は入れない（表示で代用しない。画面に届けない）
//   語義の状態（形態素ごとに、次のどれか1つだけを必ず持つ）
//             se＝割り当て済み（下書き）。senses のキー "見出しの番号:語義の番号"
//             un＝用例が未決定。理由の記号（X・S・N・D）。候補（#979）を uc（senses のキーの並び。語義の番号順で、順位ではない）と
//             ub（作り方：c 合った条件・e 手がかりで絞った・a 見出しの全語義・1 語義が一つだけ）に持つ
//             ue＝見出しごと未決定。notes のキー。候補があれば uc（senses のキーの並び。順位ではない。"r1" の形は目録に無い読みで、定義は空）と、
//             名の候補 nc（names のキーの並び。nu が添う）を持つ（#983）
//             ex＝対象外。区分（Np 固有名詞・Ng 民族名・Sp 代名詞接尾辞・Td 冠詞・C 接続詞 וְ・Nx 固有名の一部。Nx は nm を必ず持つ。#983）
//   同定      固有名詞・民族名（ex が Np・Ng）は、語義とは別に、次のどれか1つを必ず持つ（#981。下書き）
//             nm＝決まった同定（names のキー "同定の番号.名の番号"）、nc＝候補（names のキーの並び。順位ではない）、
//             nu＝決めていない理由の記号（K・S・N・T）。nc があるときは必ず添う。nu だけのときは未決定
//   names     { "12.0"（#983 で足したものは "n1" の形）: [種類, [口語訳の名の形], [文語訳の名の形], 誰・何かの文] }。その章に出るものだけ
//   senses    { "14:2": [ラベル, 定義, 1] }（3つめの 1 は BDB と照合済みの語義だけに付く。無ければ下書き。#982）、notes { "5272": [理由の記号, 注] }。その章に出るものだけ（章のファイル1つで詳細まで出せる）
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
/* 日本語訳の章の数（public/app/state/book-data.js・account.js の RED_BOOKS と同じ） */
const BOOKS = {
  GEN: 50, EXO: 40, LEV: 27, NUM: 36, DEU: 34, JOS: 24, JDG: 21, RUT: 4, '1SA': 31, '2SA': 24, '1KI': 22, '2KI': 25, '1CH': 29, '2CH': 36,
  EZR: 10, NEH: 13, EST: 10, JOB: 42, PSA: 150, PRO: 31, ECC: 12, SNG: 8, ISA: 66, JER: 52, LAM: 5, EZK: 48, DAN: 12,
  HOS: 14, JOL: 3, AMO: 9, OBA: 1, JON: 4, MIC: 7, NAH: 3, HAB: 3, ZEP: 3, HAG: 2, ZEC: 14, MAL: 4,
};
const SOURCE = Object.freeze({
  text: 'MACULA Hebrew Linguistic Datasets（© 2022-2024 Biblica, Inc.、CC BY 4.0。本文は Westminster Leningrad Codex、形態は OpenScriptures Hebrew Bible）',
  versification: 'TVTMS（Tyndale House Cambridge / STEPBible.org、CC BY 4.0）',
  names: 'TIPNR・TAHOT（Tyndale House Cambridge / STEPBible.org、CC BY 4.0）の事実をもとに、文は FishGate が作成',
  syntax: 'MACULA Hebrew Linguistic Datasets（© 2022-2024 Biblica, Inc.、CC BY 4.0）の構文の木を、本文の語順に並べ直し、札を日本語にしたもの。木は The J. Alan Groves Center の Westminster Hebrew Syntax（CC BY 4.0）に由来',
  lexicon: 'Brown-Driver-Briggs（BDB、1906年）。電子データは Open Scriptures Hebrew Bible Project の HebrewLexicon（CC BY 4.0）',
});
const KQ_SOURCE = 'TAHOT（Tyndale House Cambridge / STEPBible.org、CC BY 4.0）';   // 違いのある章の source.kq だけに入れる
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// ---- 語義目録（四つの帯。見出しの番号は通し番号） ----
const BANDS = [['OT-100', ''], ['OT-20-99', '20-99'], ['OT-5-19', '5-19'], ['OT-1-4', '1-4']];
const senseOf = new Map(), entryOf = new Map(), pendingBy = new Map();
const headKey = (lang, lemma, strong, stem) => [lang, lemma, strong, stem || ''].join('\t');
function loadCatalog() {
  if (senseOf.size) return;
  const checked = readJson(path.join(ROOT, 'catalog', 'bdb', 'checked.json'));
  for (const [file] of BANDS) {
    const c = readJson(path.join(ROOT, 'catalog', `${file}.json`));
    for (const e of c.entries) {
      entryOf.set(e.no, e);
      for (const s of e.senses) senseOf.set(`${e.no}:${s.n}`, (checked[e.no] || []).includes(s.n) ? [s.label, s.definition, 1] : [s.label, s.definition]);
    }
    for (const u of c.undecided) {
      const k = headKey(u.lang, u.lemma, u.strong, u.stem);
      if (pendingBy.has(k)) throw new Error(`未決定の見出しが重複: ${k}`);
      pendingBy.set(k, u.no);
    }
  }
}

// 対象外の区分（tools/lib-catalog.cjs の EXCLUDED と同じ規則）
const excludedOf = (t) => (t.morph === 'Np' ? 'Np' : t.morph.startsWith('Ng') ? 'Ng' : t.morph.startsWith('Sp') ? 'Sp' : t.morph === 'Td' ? 'Td' : t.morph === 'C' && t.lemma === 'וְ' ? 'C' : '');

// ---- 見出しごと未決定だった用例の処理（#983。build-entry-undecided.cjs が全件の欠け・重複・番号を確かめている） ----
let extra = null;
function loadExtra() {
  if (!extra) extra = readJson(path.join(ROOT, 'entry-undecided', 'data.json'));
}
const senseValue = (k) => (extra.readings[k] ? [extra.readings[k], ''] : senseOf.get(k));
function resolved(t, no) {
  const r = extra.rows[t.tokenId];
  if (!r || r[0] !== no) throw new Error(`見出しごと未決定の処理が無い: ${t.tokenId} ${no}`);
  const [, kind, v, note] = r;
  if (kind === 'S') { if (!senseOf.has(v)) throw new Error(`目録に無い語義: ${t.tokenId} ${v}`); tally.assigned++; tally.entryAssigned++; return ['se', v]; }
  if (kind === 'X') { tally.excluded++; tally.entryExcluded++; return ['ex', v]; }
  if (kind === 'I') { tally.excluded++; tally.entryNamed++; return ['ex', 'Nx', { nm: v }]; }
  tally.entryUndecided++;
  if (kind === 'U') return ['ue', note];
  const nc = v.filter((k) => /^n\d+$/.test(k)), uc = v.filter((k) => !nc.includes(k));
  if (uc.some((k) => !senseValue(k))) throw new Error(`目録に無い候補: ${t.tokenId}`);
  tally.entryCandidates++;
  return ['ue', note, { ...(uc.length ? { uc } : {}), ...(nc.length ? { nc, nu: uc.length ? 'N' : 'K' } : {}) }];
}

// ---- 固有名詞・民族名の同定（#981） ----
const nameOf = new Map();
function loadNames() {
  if (nameOf.size) return;
  for (const e of readJson(path.join(ROOT, 'names', 'identities.json')).entries) nameOf.set(e.no, e);
}
function nameKey(no, lemma, id) {
  const e = nameOf.get(no);
  if (!e) throw new Error(`目録に無い同定: ${id} ${no}`);
  const i = e.names.findIndex((n) => n[0] === lemma);
  if (i >= 0) return `${no}.${i}`;
  return `${no}.x`;   // 候補の側に、この見出し語の用例が無い：名の形は出さず、文だけを出す
}
function nameValue(key) {
  if (extra.names[key]) return extra.names[key].slice(0, 4);
  const [no, i] = key.split('.'), e = nameOf.get(Number(no)), n = i === 'x' ? null : e.names[i];
  return [e.kind, n ? n[2] : [], n ? n[3] : [], e.text];
}
function putName(m, t, r) {
  if (!r) throw new Error(`同定の無い固有名詞・民族名: ${t.tokenId}`);
  if (r[1] === 'd') { m.nm = nameKey(r[2], t.lemma, t.tokenId); tally.named++; }
  else if (r[1] === 'c') { m.nc = r[2].map((no) => nameKey(no, t.lemma, t.tokenId)); m.nu = r[3]; tally.nameCandidates++; }
  else { m.nu = r[2]; tally.nameUndecided++; }
}

const tally = { assigned: 0, undecided: 0, entryUndecided: 0, excluded: 0, named: 0, nameCandidates: 0, nameUndecided: 0, entryAssigned: 0, entryCandidates: 0, entryNamed: 0, entryExcluded: 0 };
function stateOf(t, assigned) {
  const r = assigned.get(t.tokenId), ex = excludedOf(t);
  if (r) {
    if (ex) throw new Error(`対象外の形態素に割り当てがある: ${t.tokenId}`);
    const e = entryOf.get(r[1]);
    if (!e || e.lemma !== t.lemma) throw new Error(`割り当ての見出しが合わない: ${t.tokenId}`);
    if (r[2] === null) {
      const uc = (r[4] || []).map((n) => `${r[1]}:${n}`);
      if (!uc.length || uc.some((k) => !senseOf.has(k)) || !'cea1'.includes(r[5])) throw new Error(`候補の無い未決定、または目録に無い候補: ${t.tokenId}`);
      tally.undecided++;
      return ['un', r[3], { uc, ub: r[5] }];
    }
    const k = `${r[1]}:${r[2]}`;
    if (!senseOf.has(k)) throw new Error(`目録に無い語義: ${t.tokenId} ${k}`);
    tally.assigned++;
    return ['se', k];
  }
  if (ex) { tally.excluded++; return ['ex', ex]; }
  const no = pendingBy.get(headKey(t.lang, t.lemma, t.strong, t.pos === 'verb' ? t.stem : ''));
  if (!no) throw new Error(`状態の決まらない形態素: ${t.tokenId} ${t.lemma} ${t.strong} ${t.morph}`);
  return resolved(t, no);
}

// 形態素1つ。値の無い欄は書かない（ファイルを小さくする）
function morpheme(t, assigned, names) {
  const m = { id: t.tokenId, t: t.text };
  if (t.after) m.a = t.after;
  if (t.elided) m.e = 1;
  const put = (k, v) => { if (v) m[k] = v; };
  put('s', t.strong);
  put('l', t.lemma);
  put('mo', t.morph);
  put('p', t.pos);
  put('st', t.stem);
  put('pe', t.person);
  put('g', t.gender);
  put('n', t.number);
  put('sa', t.state);
  put('ty', t.type);
  const [k, v, more] = stateOf(t, assigned);
  m[k] = v;
  if (more) Object.assign(m, more);
  if (v === 'Np' || v === 'Ng') putName(m, t, names.get(t.tokenId));
  return m;
}

// ---- ケティヴ／ケレ（#991） ----
const consonants = (s) => s.replace(/[^\u05D0-\u05EA]/g, '');
function loadKetivQere(book) {
  const byWord = new Map(), loose = new Map();
  for (const i of readJson(path.join(ROOT, 'data', 'ketiv-qere', `${book}.json`)).items) {
    const pair = [i.ketiv.text, i.qere.text, ...(i.kind === 'spelling' ? [1] : [])];
    if (i.wordId) {
      if (byWord.has(i.wordId)) throw new Error(`ケティヴ／ケレが重複: ${i.wordId}`);
      byWord.set(i.wordId, { at: `${i.chapterJa}:${i.verseJa}`, is: { qere: 'q', ketiv: 'k', both: 'b' }[i.textIs], pair });
    } else {
      const k = `${i.chapterJa}:${i.verseJa}`;
      if (!loose.has(k)) loose.set(k, []);
      loose.get(k).push(pair);
    }
  }
  return { byWord, loose, used: 0 };
}
/* 1節の語と節に kq を付ける。付けたら true */
function putKetivQere(kq, at, o) {
  const text = (w) => (w ? consonants(w.m.filter((m) => !m.e).map((m) => m.t).join('')) : '');
  let any = false;
  o.words.forEach((w, n) => {
    const r = kq.byWord.get(w.id);
    if (!r) return;
    if (r.at !== at || !r.is) throw new Error(`ケティヴ／ケレの語の節か種類が合わない: ${w.id}`);
    /* ケレが2語で、この語と次の語の子音字がちょうどそれに当たる＝本文は、書かれていない語を読み足した形 */
    const q = r.pair[1].split(/[\s\u05BE\u05C0]+/).map(consonants).filter(Boolean);
    const added = r.is === 'k' && q.length === 2 && text(w) === q[0] && text(o.words[n + 1]) === q[1];
    w.kq = [added ? 'a' : r.is, ...r.pair];
    kq.used++;
    any = true;
  });
  if (kq.loose.has(at)) { o.kq = kq.loose.get(at); kq.used += o.kq.length; any = true; }
  return any;
}

/* 1つの書を作る：Map(日本語訳の章 → 章のデータ)。画面の検証（tests/browser/lib/red-dist.cjs）もこれを使う */
function build(book) {
  loadCatalog();
  loadNames();
  loadExtra();
  const assigned = new Map(), named = new Map();
  for (const rows of Object.values(readJson(path.join(ROOT, 'names', 'data', `${book}.json`)).verses)) {
    for (const r of rows) {
      if (named.has(r[0])) throw new Error(`同定が重複: ${r[0]}`);
      named.set(r[0], r);
    }
  }
  for (const [, dir] of BANDS) {
    for (const rows of Object.values(readJson(path.join(ROOT, 'assignments', dir, 'data', `${book}.json`)).verses)) {
      for (const r of rows) {
        if (assigned.has(r[0])) throw new Error(`割り当てが重複: ${r[0]}`);
        assigned.set(r[0], r);
      }
    }
  }
  const src = path.join(ROOT, 'data', book);
  const chapters = fs.readdirSync(src).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const byJa = new Map(); // 日本語訳の章 → Map(日本語訳の節 → { v, refs: ヘブライ語の節, words: Map(wordId → 形態素) })
  const syntax = readJson(path.join(ROOT, 'syntax', `${book}.json`)), wordsOfRef = new Map(); // ヘブライ語の節 → Map(wordId → 形態素)（#989）
  const kq = loadKetivQere(book);
  let used = 0, usedNames = 0;
  for (const f of chapters) {
    for (const t of readJson(path.join(src, f))) {
      const cj = Number(t.chapterJa), vj = Number(t.verseJa);
      if (!byJa.has(cj)) byJa.set(cj, new Map());
      const vs = byJa.get(cj);
      if (!vs.has(vj)) vs.set(vj, { v: vj, refs: [], words: new Map() });
      const ve = vs.get(vj), ref = `${t.chapter}:${t.verse}`;
      if (!ve.refs.includes(ref)) ve.refs.push(ref);
      if (!ve.words.has(t.wordId)) ve.words.set(t.wordId, []);
      const m = morpheme(t, assigned, named);
      if (named.has(m.id)) usedNames++;
      if (assigned.has(m.id)) used++;
      ve.words.get(t.wordId).push(m);
      if (!wordsOfRef.has(ref)) wordsOfRef.set(ref, new Map());
      wordsOfRef.get(ref).set(t.wordId, ve.words.get(t.wordId));
    }
  }
  if (used !== assigned.size) throw new Error(`${book}：割り当て ${assigned.size} 件のうち本文に結び付いたのは ${used} 件`);
  if (usedNames !== named.size) throw new Error(`${book}：同定 ${named.size} 件のうち本文に結び付いたのは ${usedNames} 件`);
  const out = new Map();
  for (const [cj, vs] of [...byJa].sort((a, b) => a[0] - b[0])) {
    const senses = {}, notes = {}, names = {};
    let hasKq = false;
    const verses = [...vs.values()].sort((a, b) => a.v - b.v).map((ve) => {
      const o = { v: ve.v };
      const [hc, hv] = ve.refs[0].split(':').map(Number);
      if (hc !== cj || hv !== ve.v) { o.hc = hc; o.hv = hv; }   // ヘブライ語の番号は、ずれる節だけに書く
      if (ve.refs.length > 1) {
        const last = ve.refs[ve.refs.length - 1].split(':').map(Number);
        o.hs = `${hc}:${hv}–${last[0] === hc ? '' : `${last[0]}:`}${last[1]}`;
      }
      o.words = [...ve.words].map(([id, m]) => ({ id, m }));
      if (putKetivQere(kq, `${cj}:${ve.v}`, o)) hasKq = true;
      for (const w of o.words) for (const m of w.m) { for (const k of m.se ? [m.se] : m.uc || []) senses[k] = senseValue(k); if (m.ue) notes[m.ue] = extra.notes[m.ue]; for (const k of m.nm ? [m.nm] : m.nc || []) names[k] = nameValue(k); }
      return o;
    });
    const trees = {}, here = new Set(verses.flatMap((v) => v.words.map((w) => w.id))), treeWords = [];
    for (const ve of [...vs.values()].sort((a, b) => a.v - b.v)) for (const ref of ve.refs) {
      if (trees[ref]) continue;
      if (!syntax[ref]) throw new Error(`構文の木が無い節: ${book} ${ref}`);
      trees[ref] = syntax[ref];
      for (const [id, ms] of wordsOfRef.get(ref)) if (!here.has(id)) treeWords.push({ id, m: ms.map((m) => ({ id: m.id, t: m.t, ...(m.e ? { e: 1 } : {}), mo: m.mo })) });
    }
    out.set(cj, { book, chapter: cj, numbering: 'ja', source: hasKq ? { ...SOURCE, kq: KQ_SOURCE } : SOURCE, draft: 1, senses, notes, names, verses, trees, ...(treeWords.length ? { treeWords } : {}) });
  }
  const kqAll = kq.byWord.size + [...kq.loose.values()].reduce((s, x) => s + x.length, 0);
  if (kq.used !== kqAll) throw new Error(`${book}：ケティヴ／ケレ ${kqAll} 件のうち本文に付いたのは ${kq.used} 件`);
  if (out.size !== BOOKS[book] || Math.max(...out.keys()) !== BOOKS[book]) throw new Error(`${book}：章の数が ${out.size}（${BOOKS[book]} のはず）`);
  return out;
}

module.exports = { BOOKS, OUT, build };
if (require.main !== module) return;

const args = process.argv.slice(2);
const CHECK = args.includes('--check'), STATS = args.includes('--stats');
const only = args.filter((a) => !a.startsWith('--'));
for (const b of only) if (!BOOKS[b]) { console.error(`書コードが不明: ${b}`); process.exit(2); }
const list = only.length ? only : Object.keys(BOOKS);

let diff = 0, n = 0;
const sizes = [];
for (const book of list) {
  const dir = path.join(OUT, book);
  if (!CHECK && !STATS) fs.mkdirSync(dir, { recursive: true });
  for (const [cj, data] of build(book)) {
    const file = path.join(dir, `${cj}.json`), text = JSON.stringify(data) + '\n';
    n++;
    if (STATS) sizes.push({ at: `${book}/${cj}`, book, raw: Buffer.byteLength(text), gz: zlib.gzipSync(text, { level: 6 }).length, br: zlib.brotliCompressSync(text, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }).length });
    else if (CHECK) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) { diff++; console.log(`DIFF  ${book}/${cj}.json`); }
    } else fs.writeFileSync(file, text);
  }
  if (CHECK) {   // 余分なファイル（置いてはいけないもの）も見つける
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (!/^\d+\.json$/.test(f) || parseInt(f, 10) > BOOKS[book]) { diff++; console.log(`余分  ${book}/${f}`); }
  }
}
if (STATS) {
  const sum = (a, k) => a.reduce((s, x) => s + x[k], 0), mb = (x) => (x / 1e6).toFixed(2), kb = (x) => (x / 1e3).toFixed(0);
  console.log('| 書 | 章 | そのまま MB | gzip MB | brotli MB | 最大の章（そのまま／gzip KB） |\n| --- | --- | --- | --- | --- | --- |');
  for (const b of list) {
    const a = sizes.filter((x) => x.book === b), top = [...a].sort((x, y) => y.raw - x.raw)[0];
    console.log(`| ${b} | ${a.length} | ${mb(sum(a, 'raw'))} | ${mb(sum(a, 'gz'))} | ${mb(sum(a, 'br'))} | ${top.at}（${kb(top.raw)}／${kb(top.gz)}） |`);
  }
  const by = (k) => [...sizes].map((x) => x[k]).sort((a, b) => a - b), q = (k, p) => kb(by(k)[Math.min(n - 1, Math.floor(n * p))]);
  console.log(`\n合計 ${n} ファイル：そのまま ${mb(sum(sizes, 'raw'))} MB、gzip ${mb(sum(sizes, 'gz'))} MB、brotli ${mb(sum(sizes, 'br'))} MB`);
  for (const k of ['raw', 'gz', 'br']) console.log(`1章あたり KB（${k}）：中央値 ${q(k, 0.5)}、95% ${q(k, 0.95)}、最大 ${q(k, 1)}`);
  console.log('語義の状態：', JSON.stringify(tally));
  process.exit(0);
}
if (CHECK) {
  console.log(diff ? `FAIL  ${diff} 件が再生成の結果と違う（全 ${n} ファイル）` : `PASS  ${n} ファイルが再生成の結果と一致`);
  process.exit(diff ? 1 : 0);
}
console.log(`書いた：hebrew/dist/ に ${n} ファイル（${list.length} 書）。語義の状態：${JSON.stringify(tally)}`);
