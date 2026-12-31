#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：配信用のファイルを作る（申命記は #693、全39書と語義の下書きは #975）
//
//   node hebrew/tools/build-delivery.cjs                 # hebrew/dist/<書>/<日本語訳の章>.json（929ファイル）を書く
//   node hebrew/tools/build-delivery.cjs --book PSA      # 1書だけ（カンマ区切りで複数）
//   node hebrew/tools/build-delivery.cjs --check         # 書かずに、hebrew/dist/ に置いてある書のファイルとの一致だけ確かめる
//   node hebrew/tools/build-delivery.cjs --stats         # 書かずに、容量と語義の件数を書ごとに数える
//
// 入力：hebrew/data/<書>/<章>.json（変換データ。ヘブライ語の章ごと）、hebrew/assignments/（用例割り当て、四つの帯）、hebrew/catalog/（語義目録）。
// 出力：日本語訳（口語訳・文語訳）の章ごとのファイル。画面は日本語訳の節番号で箇所を開くので、1つの日本語訳の章＝1ファイルにする。
//       その章で使う語義のラベルと定義だけを同じファイルに入れる（1章を開くときの取得は1回）。
//
// 置き場：hebrew/dist/（public/ の外）。公開ファイルとしては配信しない。非公開バケット red-edition に <書>/<章>.json として置く（upload-delivery.cjs）。
// リポジトリに入れるのは申命記（DEU）だけ（画面の検証が読む）。残り38書は約90MBの生成物で、数秒で作り直せるので入れない（.gitignore）。
//
// 形
//   verses[]：{ v, hc?, hv?, words: [{ id, m: [形態素] }] }。v＝日本語訳の節（詩篇の表題は 0）。hc・hv＝ヘブライ語の章・節（v と違うときだけ）。
//             日本語訳の1節にヘブライ語の2節が当たる箇所（12 箇所）は、同じ v の要素が2つ並ぶ。
//   形態素：本文の形・語の後ろの文字・吸収された冠詞の印・拡張 Strong 番号・lemma・形態コードなど（下の morpheme）と、語義の状態。状態は必ず次のどれか1つ：
//             ss＝割り当てた語義（senses の鍵「見出しの番号.語義の番号」）／su＝用例が未決定（理由の記号 X・S・N・D）
//             sn＝見出しごと未決定（notes の鍵）／sx＝対象外（1 固有名詞・2 民族名・3 代名詞接尾辞・4 冠詞・5 接続詞 וְ）
//   senses：{ 鍵: [ラベル, 定義] }、notes：{ 見出しの番号: [理由の記号, 注] }。どちらも、その章で使うものだけ。すべて下書き。
//   英語グロス（english・gloss）と、目録の topGlosses 等は入れない（表示で代用しない。画面に届けない）。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const HEB = path.join(__dirname, '..');
const DIST = path.join(HEB, 'dist');
// 日本語訳の章の数
const BOOKS = Object.freeze({
  GEN: 50, EXO: 40, LEV: 27, NUM: 36, DEU: 34, JOS: 24, JDG: 21, RUT: 4, '1SA': 31, '2SA': 24, '1KI': 22, '2KI': 25, '1CH': 29, '2CH': 36,
  EZR: 10, NEH: 13, EST: 10, JOB: 42, PSA: 150, PRO: 31, ECC: 12, SNG: 8, ISA: 66, JER: 52, LAM: 5, EZK: 48, DAN: 12, HOS: 14, JOL: 3, AMO: 9,
  OBA: 1, JON: 4, MIC: 7, NAH: 3, HAB: 3, ZEP: 3, HAG: 2, ZEC: 14, MAL: 4,
});
const BANDS = [['OT-100', ''], ['OT-20-99', '20-99'], ['OT-5-19', '5-19'], ['OT-1-4', '1-4']];
const SOURCE = Object.freeze({
  text: 'MACULA Hebrew Linguistic Datasets（© 2022-2024 Biblica, Inc.、CC BY 4.0。本文は Westminster Leningrad Codex、形態は OpenScriptures Hebrew Bible）',
  versification: 'TVTMS（Tyndale House Cambridge / STEPBible.org、CC BY 4.0）',
});
const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(HEB, ...p), 'utf8'));

// 対象外の区分（割り当ての lib-catalog.cjs の EXCLUDED と同じ条件・同じ順）
const EXCLUDED = [
  (t) => t.morph === 'Np', (t) => t.morph.startsWith('Ng'), (t) => t.morph.startsWith('Sp'), (t) => t.morph === 'Td',
  (t) => t.morph === 'C' && t.lemma === 'וְ',
];

const senses = new Map(), undecidedEntries = new Map();
const entryKey = (o) => [o.lang, o.lemma, o.strong, o.stem || ''].join('\t');
for (const [file] of BANDS) {
  const c = readJson('catalog', `${file}.json`);
  for (const e of c.entries) for (const s of e.senses) senses.set(`${e.no}.${s.n}`, [s.label, s.definition]);
  for (const e of c.undecided) undecidedEntries.set(entryKey(e), [String(e.no), [e.reason, e.note]]);
}

// 語義の状態を1つ決める。どれにも当たらない形態素があれば止まる（空欄の理由が分からない語を出さない）
function senseState(t, row, used) {
  if (row) {
    const [, no, n, by] = row;
    if (n == null) { if (!/^[XSND]$/.test(by)) throw new Error(`${t.tokenId} 未決定の理由が不明: ${by}`); return ['su', by]; }
    const k = `${no}.${n}`;
    if (!senses.has(k)) throw new Error(`${t.tokenId} 目録に無い語義: ${k}`);
    used.senses.set(k, senses.get(k));
    return ['ss', k];
  }
  const x = EXCLUDED.findIndex((f) => f(t));
  if (x >= 0) return ['sx', x + 1];
  const e = undecidedEntries.get(entryKey({ lang: t.lang, lemma: t.lemma, strong: t.strong, stem: t.pos === 'verb' ? t.stem : '' }));
  if (!e) throw new Error(`${t.tokenId} 割り当て・未決定・対象外のどれにも当たらない（${t.lemma} ${t.strong}）`);
  used.notes.set(e[0], e[1]);
  return ['sn', e[0]];
}

// 形態素1つ。値の無い欄は書かない（ファイルを小さくする）
function morpheme(t) {
  const m = { id: t.tokenId, t: t.text };
  if (t.after) m.a = t.after;
  if (t.elided) m.e = 1;
  if (t.lang === 'A') m.ar = 1;   // アラム語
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
  return m;
}

function buildBook(book) {
  const rows = new Map();
  for (const [, dir] of BANDS) {
    const f = path.join('assignments', dir, 'data', `${book}.json`);
    if (!fs.existsSync(path.join(HEB, f))) continue;
    for (const v of Object.values(readJson(f).verses)) for (const r of v) {
      if (rows.has(r[0])) throw new Error(`${r[0]} が二つの帯で割り当てられている`);
      rows.set(r[0], r);
    }
  }
  const chapters = new Map(); // 日本語訳の章 → { verses: Map(「節|ヘブライ語の章:節」→ 節), senses, notes }
  const files = fs.readdirSync(path.join(HEB, 'data', book)).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  let used = 0;
  for (const f of files) for (const t of readJson('data', book, f)) {
    const cj = Number(t.chapterJa), vj = Number(t.verseJa), hc = Number(t.chapter), hv = Number(t.verse);
    if (!chapters.has(cj)) chapters.set(cj, { verses: new Map(), senses: new Map(), notes: new Map() });
    const c = chapters.get(cj), key = `${vj}|${hc}:${hv}`;
    if (!c.verses.has(key)) c.verses.set(key, { v: vj, hc, hv, words: new Map() });
    const ve = c.verses.get(key);
    if (!ve.words.has(t.wordId)) ve.words.set(t.wordId, []);
    const m = morpheme(t), row = rows.get(t.tokenId);
    if (row) used++;
    const [k, v] = senseState(t, row, c);
    m[k] = v;
    ve.words.get(t.wordId).push(m);
  }
  if (used !== rows.size) throw new Error(`${book} 本文に無い用例の割り当てが ${rows.size - used} 件ある`);
  if (chapters.size !== BOOKS[book]) throw new Error(`${book} の章が ${chapters.size}（${BOOKS[book]} のはず）`);
  const sorted = (m) => Object.fromEntries([...m].sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]) || (a[0] < b[0] ? -1 : 1)));
  return [...chapters].sort((a, b) => a[0] - b[0]).map(([cj, c]) => {
    const verses = [...c.verses.values()].sort((a, b) => a.v - b.v || a.hc - b.hc || a.hv - b.hv).map((ve) => {
      const o = { v: ve.v };
      if (ve.hc !== cj || ve.hv !== ve.v) { o.hc = ve.hc; o.hv = ve.hv; }  // ヘブライ語の番号は、ずれる節だけに書く
      o.words = [...ve.words].map(([id, m]) => ({ id, m }));
      return o;
    });
    return [cj, JSON.stringify({ book, chapter: cj, numbering: 'ja', source: SOURCE, status: 'draft', senses: sorted(c.senses), notes: sorted(c.notes), verses }) + '\n'];
  });
}

module.exports = { BOOKS, buildBook, main };

if (require.main === module) main(process.argv.slice(2));
function main(args) {
  const i = args.indexOf('--book');
  const CHECK = args.includes('--check'), STATS = args.includes('--stats');
  const list = i >= 0 ? String(args[i + 1]).toUpperCase().split(',') : Object.keys(BOOKS).filter((b) => !CHECK || fs.existsSync(path.join(DIST, b)));
  for (const b of list) if (!BOOKS[b]) { console.error(`書コードが違う: ${b}`); process.exit(2); }
  let n = 0, diff = 0;
  const total = { files: 0, raw: 0, gz: 0, ss: 0, su: 0, sn: 0, sx: 0 }, max = { raw: 0, gz: 0 };
  if (STATS) console.log('| 書 | 章 | 容量 | gzip | 最大の章 | 割り当て済み | 未決定 | 見出しごと未決定 | 対象外 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  const mb = (x) => (x / 1e6).toFixed(2) + ' MB', kb = (x) => Math.round(x / 1e3) + ' KB';
  for (const book of list) {
    const dir = path.join(DIST, book), out = buildBook(book), s = { files: 0, raw: 0, gz: 0, ss: 0, su: 0, sn: 0, sx: 0 };
    let big = [0, 0];
    if (!CHECK && !STATS) fs.mkdirSync(dir, { recursive: true });
    for (const [cj, text] of out) {
      n++;
      const file = path.join(dir, `${cj}.json`);
      if (STATS) {
        const raw = Buffer.byteLength(text), gz = zlib.gzipSync(text).length;
        s.files++; s.raw += raw; s.gz += gz;
        if (raw > big[0]) big = [raw, cj];
        if (raw > max.raw) Object.assign(max, { raw, at: `${book} ${cj}` });
        if (gz > max.gz) Object.assign(max, { gz, gzAt: `${book} ${cj}` });
        for (const v of JSON.parse(text).verses) for (const w of v.words) for (const m of w.m) for (const k of ['ss', 'su', 'sn', 'sx']) if (k in m) s[k]++;
      } else if (CHECK) {
        const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (cur !== text) { diff++; console.log(`DIFF  ${path.relative(process.cwd(), file)}`); }
      } else fs.writeFileSync(file, text);
    }
    if (STATS) { for (const k in total) total[k] += s[k]; console.log(`| ${book} | ${s.files} | ${mb(s.raw)} | ${mb(s.gz)} | ${kb(big[0])}（${big[1]}章） | ${s.ss} | ${s.su} | ${s.sn} | ${s.sx} |`); }
  }
  if (STATS) {
    console.log(`| 計 | ${total.files} | ${mb(total.raw)} | ${mb(total.gz)} | ${kb(max.raw)}（${max.at}） | ${total.ss} | ${total.su} | ${total.sn} | ${total.sx} |`);
    console.log(`\n1章の平均：${kb(total.raw / total.files)}（gzip ${kb(total.gz / total.files)}）。gzip の最大：${kb(max.gz)}（${max.gzAt}）`);
  } else if (CHECK) {
    console.log(diff ? `FAIL  ${diff}/${n} ファイルが再生成の結果と違う` : `PASS  ${n} ファイルが再生成の結果と一致（${list.join('・')}）`);
    process.exit(diff ? 1 : 0);
  } else console.log(`書いた：${path.relative(process.cwd(), DIST)}/ に ${n} ファイル`);
}
