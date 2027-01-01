#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：見出しごと未決定だった用例（446件）の処理を作る（キュー #983）
//
//   node hebrew/tools/build-entry-undecided.cjs            # hebrew/entry-undecided/data.json を書く
//   node hebrew/tools/build-entry-undecided.cjs --check    # 書かずに、置いてあるファイルとの一致を確かめる
//   node hebrew/tools/build-entry-undecided.cjs --stats    # 理由ごと・処理ごとの件数
//   どの呼び方でも、欠け・重複・番号の実在・名の形・文面の検査を通らなければ止まる（外部の素材は要らない）
//
// 語義目録（catalog/）・用例割り当て（assignments/）・同定（names/）には触れない別の層。配信の生成（build-delivery.cjs）が重ねる。
// 手で書いたもの：hebrew/entry-undecided/source/ の decisions.txt（処理と根拠）、names.txt（足した同定）。直すときはここを直して再生成する。
//
// data.json：
//   rows     { tokenId: [見出しの番号, 処理, 値, notes の鍵] }
//            S＝"番号:語義"、K＝候補の並び（"番号:語義"・"r…"＝readings の鍵・"n…"＝names の鍵）、I＝names の鍵、X＝"C"／"Sp"、U＝null
//   notes    { 鍵: [目録の理由の記号, 根拠・理由の文] }、readings { "r1": 読み }、names { "n1": [種類, [口語訳の形], [文語訳の形], 文, 同定の番号] }
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'entry-undecided'), OUT = path.join(DIR, 'data.json');
const TR = [['JA1955', 1], ['BUN', 2]];
const KINDS = ['人', '地', '民', '部族', '神', 'ほか'];
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const lines = (f) => fs.readFileSync(path.join(DIR, 'source', f), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.normalize('NFC'));
const headKey = (lang, lemma, strong, stem) => [lang, lemma, strong, stem || ''].join('\t');
const isExcluded = (t) => t.morph === 'Np' || /^(Ng|Sp)/.test(t.morph) || t.morph === 'Td' || (t.morph === 'C' && t.lemma === 'וְ');

function build() {
  const fail = (s) => { throw new Error(s); };
  const pending = new Map(), info = new Map(), senses = new Set();
  for (const b of ['100', '20-99', '5-19', '1-4']) {
    const c = json(path.join(ROOT, 'catalog', `OT-${b}.json`));
    for (const e of c.entries) for (const s of e.senses) senses.add(`${e.no}:${s.n}`);
    for (const u of c.undecided) { pending.set(headKey(u.lang, u.lemma, u.strong, u.stem), u.no); info.set(u.no, u); }
  }
  // 見出しごと未決定の用例（本文の順）
  const tokens = [];
  for (const b of fs.readdirSync(path.join(ROOT, 'data')).sort()) for (const f of fs.readdirSync(path.join(ROOT, 'data', b)).filter((x) => /^\d+\.json$/.test(x))) {
    for (const t of json(path.join(ROOT, 'data', b, f))) {
      if (isExcluded(t)) continue;
      const no = pending.get(headKey(t.lang, t.lemma, t.strong, t.pos === 'verb' ? t.stem : ''));
      if (no) tokens.push({ id: t.tokenId, no, ref: `${t.book} ${t.chapter}:${t.verse}`, at: [t.book, Number(t.chapterJa), Math.max(1, Number(t.verseJa))] });
    }
  }
  tokens.sort((a, b) => (a.id < b.id ? -1 : 1));

  const identity = new Map(json(path.join(ROOT, 'names', 'identities.json')).entries.map((e) => [String(e.no), { kind: e.kind, text: e.text }]));
  const added = new Set();
  for (const l of lines('names.txt')) {
    const [no, kind, text] = l.split(' | ');
    if (!/^E\d+$/.test(no) || !KINDS.includes(kind) || !text || identity.has(no)) fail(`names.txt の行が読めない・重複: ${l}`);
    identity.set(no, { kind, text }); added.add(no);
  }
  const chapters = new Map();
  const verse = (tr, [b, c, v]) => {
    const k = `${tr}/${b}/${c}`;
    if (!chapters.has(k)) chapters.set(k, json(path.join(ROOT, '..', 'public', 'translations', tr, b, `${c}.json`)).verses);
    return chapters.get(k)[String(v)] || '';
  };
  // 文語訳は小さいかなと「・」を使わないので、その形も探す
  const forms = (form, hit) => {
    const old = form.replace(/・/g, '').replace(/[ャュョッ]/g, (c) => ({ ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ッ: 'ツ' }[c]));
    const r = TR.map(([tr]) => { const f = (tr === 'BUN' ? [form, old] : [form]).find((x) => hit.every((t) => verse(tr, t.at).includes(x))); return f ? [f] : []; });
    if (!r[0].length && !r[1].length) fail(`名の形「${form}」が、口語訳にも文語訳にもすべての節には出ない: ${hit.map((t) => t.ref)}`);
    return r;
  };

  const rows = new Map(), notes = {}, readings = {}, names = {}, readingKey = new Map(), nameKey = new Map(), noteKey = new Map(), used = new Set();
  const putName = (spec, hit) => {
    const m = /^(E?\d+)(?: ?=(.*))?$/.exec(spec), e = m && identity.get(m[1]);
    if (!e) fail(`目録に無い同定: ${spec}`);
    used.add(m[1]);
    const [ja, bun] = m[2] ? forms(m[2], hit) : [[], []], v = [e.kind, ja, bun, e.text, m[1]], k = JSON.stringify(v);
    if (!nameKey.has(k)) { nameKey.set(k, `n${nameKey.size + 1}`); names[nameKey.get(k)] = v; }
    return nameKey.get(k);
  };
  const putCand = (x, hit) => {
    if (/^\d+:\d+$/.test(x)) { if (!senses.has(x)) fail(`目録に無い語義: ${x}`); return x; }
    if (x.startsWith('名')) return putName(x.slice(1), hit);
    const m = /^「(.+)」$/.exec(x);
    if (!m || m[1].length > 34) fail(`候補が読めない・長すぎる: ${x}`);
    if (!readingKey.has(m[1])) { readingKey.set(m[1], `r${readingKey.size + 1}`); readings[readingKey.get(m[1])] = m[1]; }
    return readingKey.get(m[1]);
  };
  for (const l of lines('decisions.txt')) {
    const c = l.split(' | '), m = /^(\d+)(?:@(.+))?$/.exec(c[0]), k = /^([SKIXU])(?: (.+))?$/.exec(c[1] || '');
    if (c.length !== 3 || !m || !k) fail(`decisions.txt の行が読めない: ${l}`);
    const no = Number(m[1]), u = info.get(no), refs = m[2] ? m[2].split(', ') : null;
    if (!u) fail(`見出しごと未決定に無い番号: ${no}`);
    const hit = tokens.filter((t) => t.no === no && (!refs || refs.includes(t.ref)));
    for (const r of refs || [no]) if (!hit.some((t) => !refs || t.ref === r)) fail(`用例の無い箇所: ${no} ${r}`);
    let v = null;
    if (k[1] === 'S') { v = k[2]; if (!senses.has(v)) fail(`目録に無い語義: ${l}`); }
    if (k[1] === 'X') { v = k[2]; if (!['C', 'Sp'].includes(v)) fail(`対象外の区分が不明: ${l}`); }
    if (k[1] === 'I') v = putName(k[2], hit);
    if (k[1] === 'K') { v = k[2].split(' ; ').map((x) => putCand(x, hit)); if (new Set(v).size !== v.length) fail(`候補が重複: ${l}`); }
    const text = c[2] === '-' ? u.note.replace(/（unknown: \w）/, '') : c[2];
    if (c[2] === '-' && u.reason !== 'D') fail(`目録の注をそのまま使えるのは D だけ: ${l}`);
    // 文の中の節番号は、画面と同じ日本語訳の番号で書く
    for (const [, x, y] of text.matchAll(/(\d+):(\d+)/g)) if (!hit.some((t) => t.at[1] === Number(x) && t.at[2] === Number(y))) fail(`文の節番号が画面の番号と違う: ${l}（${hit.map((t) => t.at.slice(1).join(':'))}）`);
    const nk = `${no}\t${text}`;
    if (!noteKey.has(nk)) { const i = [...noteKey.keys()].filter((x) => x.startsWith(`${no}\t`)).length; noteKey.set(nk, i ? `${no}-${i + 1}` : String(no)); notes[noteKey.get(nk)] = [u.reason, text]; }
    for (const t of hit) { if (rows.has(t.id)) fail(`二重の処理: ${t.ref} ${no}`); rows.set(t.id, [no, k[1], v, noteKey.get(nk)]); }
  }
  for (const t of tokens) if (!rows.has(t.id)) fail(`処理の欠け: ${t.no} ${t.ref} ${t.id}`);
  for (const no of added) if (!used.has(no)) fail(`使われない同定: ${no}`);
  // 文面：空・英字・記号・素材の値が混じらない（ヘブライ文字・節番号・Strong 番号・「lemma」は可）
  const texts = [...Object.values(notes).map((n) => n[1]), ...Object.values(readings), ...[...added].map((n) => identity.get(n).text)];
  for (const s of texts) if (!s || s.length > 120 || /[A-Za-z<>@#|«»{}=_*\\]|undefined|null/.test(s.replace(/H\d{4}[a-z]?|lemma/g, ''))) fail(`文が空・長すぎる・使わない字を含む: ${s}`);
  const ordered = {};
  for (const t of tokens) ordered[t.id] = rows.get(t.id);
  return { status: 'draft', queue: 983, rows: ordered, notes, readings, names };
}

/* 理由（A〜N）×処理の件数。K は候補が1つだけのものを分けて数える */
function stats(d) {
  const by = {};
  for (const [, k, v, n] of Object.values(d.rows)) { const r = by[d.notes[n][0]] ||= { S: 0, K: 0, K1: 0, I: 0, X: 0, U: 0 }; r[k === 'K' && v.length === 1 ? 'K1' : k]++; }
  return by;
}
// 1行に1用例で書く（差分を読みやすくする）
const print = (d) => `{\n"status":"draft","queue":983,\n${['rows', 'notes', 'readings', 'names'].map((k) => `"${k}":{\n${Object.entries(d[k]).map(([a, b]) => `${JSON.stringify(a)}:${JSON.stringify(b)}`).join(',\n')}\n}`).join(',\n')}\n}\n`;

module.exports = { build, stats };
if (require.main === module) {
  const d = build(), text = print(d), n = Object.keys(d.rows).length;
  if (process.argv.includes('--stats')) {
    const s = stats(d), cols = ['S', 'K', 'K1', 'I', 'X', 'U'], row = (a, o) => `| ${a} | ${cols.map((c) => o[c]).join(' | ')} | ${cols.reduce((x, c) => x + o[c], 0)} |`;
    console.log('| 理由 | 決定 | 候補（2つ以上） | 候補（1つ） | 同定 | 対象外 | 未決定のまま | 計 |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const r of 'ABCDMN') console.log(row(r, s[r]));
    console.log(row('計', Object.fromEntries(cols.map((c) => [c, Object.values(s).reduce((x, o) => x + o[c], 0)]))));
  } else if (process.argv.includes('--check')) {
    const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text;
    console.log(`${ok ? 'PASS  再生成の結果と一致' : 'FAIL  再生成の結果と違う'}：用例 ${n}（欠け・重複なし）、読み ${Object.keys(d.readings).length}、名 ${Object.keys(d.names).length}`);
    process.exit(ok ? 0 : 1);
  } else { fs.writeFileSync(OUT, text); console.log(`書いた：hebrew/entry-undecided/data.json（用例 ${n}）`); }
}
