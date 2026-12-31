#!/usr/bin/env node
'use strict';
// 赤版・旧約：MACULA Hebrew lowfat XML → 章単位 JSON（キュー #967）。申命記（#684）と同じ形。
//
//   node hebrew/tools/convert-ot.cjs --macula <macula-hebrew/WLC/lowfat> --stepbible <STEPBible-Data> [--check] [--book GEN,EXO]
//
// 出力（申命記以外の38書）：
//   hebrew/data/<書>/<章>.json・verse-map.json
// 出力（39書）：
//   hebrew/data/ketiv-qere/<書>.json
// 申命記の data/DEU/ は書かない。代わりに毎回、この変換器で作った結果が既存の章ファイルと1バイトも違わないことを確かめる。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const { CODES, JA, cmpV, loadMaculaBook, loadTVTMS, loadTAHOT, cons, align } = require('./lib-ot.cjs');

const DATA = path.join(__dirname, '..', 'data');
const FROZEN = 'DEU'; // 既存データを変えない書

// MACULA の属性 → 出力の欄（許可リスト。申命記の convert-deu.cjs と同じ）
const COPY = [
  ['lemma', 'lemma'], ['stronglemma', 'strongLemma'], ['morph', 'morph'], ['pos', 'pos'], ['class', 'class'], ['type', 'type'],
  ['stem', 'stem'], ['person', 'person'], ['gender', 'gender'], ['number', 'number'], ['state', 'state'], ['role', 'role'],
  ['lang', 'lang'], ['english', 'english'], ['gloss', 'gloss'],
];
const KNOWN = new Set([...COPY.map(([a]) => a),
  'sdbh', 'lexdomain', 'coredomain', 'contextualdomain', 'sensenumber', 'greek', 'greekstrong', // 収録しない（権利確認まで）
  'mandarin', 'frame', 'subjref', 'participantref', 'transliteration', 'unicode', // 使わない
  'xml:id', 'ref', 'strongnumberx', 'after', '#text', '#v']); // 別の欄に入れ直す
const LANGUAGE = { H: 'hbo', A: 'arc' };
const wordOf = (w) => w['xml:id'].slice(0, 12);

// 節の語（形態素を束ねたもの）の一覧
function wordsOf(ws) {
  const out = [];
  for (const w of ws) {
    const id = wordOf(w), p = out[out.length - 1];
    if (p && p.id === id) p.text += w['#text']; else out.push({ id, text: w['#text'] });
  }
  return out;
}

function convertBook(code, maculaDir, tvtms, tahot) {
  const chapters = loadMaculaBook(maculaDir, code);
  const byVerse = new Map();
  for (const { ws } of chapters) for (const w of ws) { if (!byVerse.has(w['#v'])) byVerse.set(w['#v'], []); byVerse.get(w['#v']).push(w); }
  const rows = new Map();
  for (const r of tahot) { if (!rows.has(r.hv)) rows.set(r.hv, []); rows.get(r.hv).push(r); }

  // 節番号の対応。基本は TVTMS。TAHOT が節の途中で日本語訳の節が変わることを示す節だけ、語の単位で分ける
  const hebrewToJa = {}, splits = {}, jaOfWord = new Map(), ketivQere = [];
  for (const hv of [...byVerse.keys()].sort(cmpV)) {
    const words = wordsOf(byVerse.get(hv));
    // 七十人訳からの補い（X）は本文に無い。復元（R）は、節全体が R のヨシュア21:36-37 は MACULA の本文にあり、
    // 節の一部だけのネヘミヤ7:67 は無い
    const base = (rows.get(hv) || []).filter((r) => !/^X/.test(r.type));
    const list = base.every((r) => /^R/.test(r.type)) ? base : base.filter((r) => !/^R/.test(r.type));
    if (!list.length) throw new Error(`TAHOT に無い節: ${code} ${hv}`);
    const tv = [...(tvtms.get(`${code} ${hv}`) || [hv])].sort(cmpV);
    const evs = [...new Set(list.map((r) => r.ev))];
    if (!tv.every((v) => evs.includes(v))) throw new Error(`TVTMS と TAHOT の番号が合わない: ${code} ${hv} ${tv} / ${evs}`);
    const kq = list.some((r) => r.qere);
    const at = evs.length > 1 || kq ? align(list, words, (r, w) => {
      const c = cons(w.text);
      return cons(r.text) === c || (r.ketiv && cons(r.ketiv.text) === c);
    }) : null;
    if (evs.length === 1) hebrewToJa[hv] = evs[0];
    else {
      const starts = evs.map((ev) => {
        const i = list.findIndex((r) => r.ev === ev), j = at[i];
        if (j < 0 || cons(words[j].text) !== cons(list[i].text)) throw new Error(`節の区切りの語が本文に見つからない: ${code} ${hv} ${ev}`);
        return j;
      });
      if (starts[0] !== 0 || starts.some((s, i) => i && s <= starts[i - 1])) throw new Error(`節の区切りの順が想定外: ${code} ${hv}`);
      hebrewToJa[hv] = evs;
      splits[hv] = evs.map((ja, i) => ({ ja, fromWordId: words[starts[i]].id, toWordId: words[(starts[i + 1] ?? words.length) - 1].id }));
      evs.forEach((ja, i) => { for (let k = starts[i]; k < (starts[i + 1] ?? words.length); k++) jaOfWord.set(words[k].id, ja); });
    }
    list.forEach((r, i) => {
      if (!r.qere) return;
      const w = at[i] >= 0 ? words[at[i]] : null, c = w && cons(w.text);
      const q = w && c === cons(r.qere.text), k = w && c === cons(r.ketiv.text);
      const [ch, vs] = hv.split(':'), [jc, jv] = r.ev.split(':');
      ketivQere.push({
        tahotRef: r.ref, book: code, chapter: ch, verse: vs, chapterJa: jc, verseJa: jv,
        kind: r.type === 'Q(K)' ? 'meaning' : 'spelling',
        // 子音字が一致した語だけを結び付ける。一致しないものは推測せず空にする
        wordId: q || k ? w.id : '', textIs: q && k ? 'both' : q ? 'qere' : k ? 'ketiv' : '',
        qere: r.qere, ketiv: r.ketiv, leningrad: r.leningrad,
      });
    });
  }

  const files = {};
  for (const { chapter, ws } of chapters) {
    files[`${code}/${chapter}.json`] = JSON.stringify(ws.map((w) => {
      for (const k of Object.keys(w)) if (!KNOWN.has(k)) throw new Error(`想定外の属性 ${k}（${w['xml:id']}）`);
      if (!LANGUAGE[w.lang]) throw new Error('lang が想定外: ' + w['xml:id']);
      const [c, v] = w['#v'].split(':');
      const [jc, jv] = (jaOfWord.get(wordOf(w)) || hebrewToJa[w['#v']]).split(':');
      const t = {
        corpusId: 'OT', language: LANGUAGE[w.lang], tokenId: w['xml:id'], wordId: wordOf(w), ref: w.ref,
        book: code, chapter: c, verse: v, chapterJa: jc, verseJa: jv,
        text: w['#text'], after: w.after || '', elided: w['#text'] === '',
        strong: w.strongnumberx ? w.strongnumberx.split('|').map((s) => 'H' + s).join('|') : '',
      };
      for (const [a, k] of COPY) t[k] = w[a] || '';
      t.japanese = '';
      return t;
    }), null, 2) + '\n';
  }
  files[`${code}/verse-map.json`] = JSON.stringify({
    description: `${JA[code]}の節番号の対応。キーはヘブライ語（WLC／MACULA）の「章:節」、値は日本語訳（口語訳・文語訳。英語 KJV 系と同じ）の「章:節」。全節を列挙する。`
      + (Object.keys(splits).length ? '1つの節が日本語訳の2つに当たるときは配列で、語の範囲は splits にある。' : '')
      + (code === 'PSA' ? '「章:0」は表題。' : ''),
    source: `TVTMS${Object.keys(splits).length ? '・TAHOT' : ''}（STEPBible.org, CC BY 4.0）から作成`,
    book: code, hebrewToJa, ...(Object.keys(splits).length ? { splits } : {}),
  }, null, 2) + '\n';
  files[`ketiv-qere/${code}.json`] = JSON.stringify({
    description: `${JA[code]}のケティブ／ケレ。データに保持するだけで、表示には使わない。`,
    source: 'TAHOT（Tyndale House Cambridge / STEPBible.org, CC BY 4.0, https://github.com/STEPBible/STEPBible-Data）の本文種別 Q の行から抜き出し。区切り記号（/ と \\）・波括弧と、語の後ろの句読記号・段落記号（とその番号）を外した',
    book: code, items: ketivQere,
  }, null, 2) + '\n';
  return files;
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const maculaDir = opt('--macula'), stepDir = opt('--stepbible'), CHECK = args.includes('--check');
  if (!maculaDir || !stepDir) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
  const books = opt('--book') ? opt('--book').split(',') : CODES;
  if (books.some((b) => !CODES.includes(b))) { console.error('書コードが不明'); process.exit(2); }
  const { map, skipped } = loadTVTMS(stepDir);
  console.log(`TVTMS の読み飛ばした行 ${skipped.length}：${skipped.join('、')}`);
  const tahot = loadTAHOT(stepDir);
  const queue = books.slice().sort((a, b) => tahot[b].length - tahot[a].length); // 大きい書から
  let bad = 0, written = 0, same = 0, failed = false;
  const next = () => {
    const code = queue.shift();
    if (!code || failed) return;
    const tv = new Map([...map].filter(([k]) => k.startsWith(code + ' ')));
    const w = new Worker(__filename, { workerData: { code, maculaDir, tv, tahot: tahot[code], CHECK } });
    w.on('message', (r) => { bad += r.diff.length; written += r.written; same += r.same; r.diff.forEach((d) => console.log('DIFF', d)); });
    w.on('error', (e) => { failed = true; console.error(`${code}: ${e.stack}`); });
    w.on('exit', next);
  };
  for (let i = 0; i < Math.min(4, os.cpus().length); i++) next();
  process.on('exit', () => {
    if (failed) { process.exitCode = 1; return; }
    console.log(`書き出し ${written}・一致 ${same}・不一致 ${bad} ファイル（${books.length} 書）`);
    console.log(bad ? 'FAIL' : 'PASS');
    if (bad) process.exitCode = 1;
  });
} else {
  const { code, maculaDir, tv, tahot, CHECK } = workerData;
  const files = convertBook(code, maculaDir, tv, tahot);
  const diff = []; let written = 0, same = 0;
  for (const [name, body] of Object.entries(files)) {
    const p = path.join(DATA, name);
    const frozen = name.startsWith(FROZEN + '/');
    if (frozen && name.endsWith('verse-map.json')) { // 説明文は申命記用のまま。対応だけを比べる
      const a = JSON.parse(fs.readFileSync(p, 'utf8')).hebrewToJa, b = JSON.parse(body).hebrewToJa;
      const eq = Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
      if (eq) same++; else diff.push(name + '（hebrewToJa）');
    } else if (CHECK || frozen) {
      if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === body) same++; else diff.push(name);
    } else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); written++; }
  }
  parentPort.postMessage({ diff, written, same });
}
