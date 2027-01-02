#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：MACULA Hebrew lowfat XML の構文の木 → 書ごとの JSON（キュー #989）
//
//   node hebrew/tools/build-syntax.cjs --macula <macula-hebrew/WLC/lowfat> [--check]   # 生成／再生成との一致だけ確かめる
//   node hebrew/tools/build-syntax.cjs --verify                                        # 素材なしで、置いてある木と hebrew/data/ の突き合わせ
//
// 出力：hebrew/syntax/<書>.json  { "<ヘブライ語の章>:<節>": 木 }（素材は1節＝1文で、節をまたぐ木は無い）
//   木の節点  [札, 子, 子, …]。札は "種類" か "種類:役割"。種類＝MACULA の class（np・cl・pp …。無ければ空）、役割＝role（s・v・o・o2・p・pp・adv）
//             複合固有名（素材の <c>）は種類を c とする
//   木の葉    形態素。"語3桁＋形態素1桁"（前置詞に吸収された冠詞は末尾に ה）。役割があれば ":役割" を付ける。tokenId は "o"＋書2桁＋章3桁＋節3桁を前に足したもの
//   子の並び  いちばん前の形態素の順。1つのまとまりの語が本文で離れている節では、葉の並びが本文の語順と違う
//
// 素材から変えたこと：並べ直しと、札の無い1つだけの入れ物（wg）を省いたこと。木の組み立て・種類・役割は素材のまま。
// 入れないもの：規則名（rule）・head・frame・subjref・participantref・意味領域（SDBH）・英語グロス。知らない要素・種類・役割が出たら止まる。
const fs = require('fs');
const path = require('path');
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'syntax');
const { BOOKS } = require('./build-delivery.cjs');
const CLASSES = new Set(['', 'np', 'cl', 'pp', 'relp', 'adjp', 'nump', 'cjp', 'vp', 'advp', 'ijp', 'c']);
const ROLES = new Set(['', 's', 'v', 'o', 'o2', 'p', 'pp', 'adv']);

const leafId = (x) => x.split(':')[0];
const firstOf = (n) => (Array.isArray(n) ? firstOf(n[1]) : leafId(n));
const leavesOf = (n, out = []) => { if (Array.isArray(n)) for (const k of n.slice(1)) leavesOf(k, out); else out.push(leafId(n)); return out; };

function treeOf(el, prefix, at) {
  const role = el.getAttribute('role') || '';
  if (!ROLES.has(role)) throw new Error(`知らない役割: ${at} ${role}`);
  if (el.tagName === 'w') {
    const id = el.getAttribute('xml:id');
    if (!id.startsWith(prefix) || !/^\d{4}ה?$/.test(id.slice(9))) throw new Error(`識別子の形が想定外: ${at} ${id}`);
    return id.slice(9) + (role ? `:${role}` : '');
  }
  if (el.tagName !== 'wg' && el.tagName !== 'c') throw new Error(`知らない要素: ${at} ${el.tagName}`);
  const cls = el.tagName === 'c' ? 'c' : el.getAttribute('class') || '';
  if (!CLASSES.has(cls)) throw new Error(`知らない種類: ${at} ${cls}`);
  const kids = Array.from(el.childNodes).filter((n) => n.nodeType === 1).map((n) => treeOf(n, prefix, at));
  if (!kids.length) throw new Error(`空のまとまり: ${at}`);
  if (!cls && !role && kids.length === 1) return kids[0];
  kids.sort((a, b) => (firstOf(a) < firstOf(b) ? -1 : 1));
  return [cls + (role ? `:${role}` : ''), ...kids];
}

function buildBook(book, dir) {
  const { DOMParser } = require('@xmldom/xmldom');
  const no = String(Object.keys(BOOKS).indexOf(book) + 1).padStart(2, '0');
  const out = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.startsWith(`${no}-`) && x.endsWith('-lowfat.xml')).sort()) {
    const doc = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') throw new Error(`${f}: ${msg}`); } }).parseFromString(fs.readFileSync(path.join(dir, f), 'utf8'), 'text/xml');
    for (const s of Array.from(doc.getElementsByTagName('sentence'))) {
      const at = s.getAttribute('id'), ref = at.split(' ')[1], [c, v] = ref.split(':').map(Number);
      const tops = Array.from(s.childNodes).filter((n) => n.nodeType === 1 && n.tagName !== 'p');
      if (tops.length !== 1 || out[ref]) throw new Error(`1節＝1つの木でない: ${at}`);
      const t = treeOf(tops[0], `o${no}${String(c).padStart(3, '0')}${String(v).padStart(3, '0')}`, at);
      out[ref] = Array.isArray(t) ? t : ['', t];
    }
  }
  return out;
}
const textOf = (o) => `{\n${Object.entries(o).map(([k, t]) => `${JSON.stringify(k)}:${JSON.stringify(t)}`).join(',\n')}\n}\n`;

/* 木と変換データ（hebrew/data/）の突き合わせ：節の過不足なし、どの形態素も木にちょうど1回 */
function verify(book, trees) {
  const want = new Map(), dir = path.join(ROOT, 'data', book), bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
    for (const t of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) { const k = `${t.chapter}:${t.verse}`; if (!want.has(k)) want.set(k, []); want.get(k).push(t.tokenId.slice(9)); }
  }
  let leaves = 0, apart = 0;
  for (const k of new Set([...want.keys(), ...Object.keys(trees)])) {
    const got = trees[k] ? leavesOf(trees[k]) : [], sorted = [...got].sort();
    leaves += got.length;
    if (got.join() !== sorted.join()) apart++;
    if (sorted.join() !== (want.get(k) || []).slice().sort().join()) bad.push(`${book} ${k}`);
  }
  return { verses: want.size, leaves, apart, bad };
}

if (!isMainThread) {
  for (const b of workerData.books) parentPort.postMessage([b, buildBook(b, workerData.dir)]);
} else if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2), CHECK = args.includes('--check'), dir = args[args.indexOf('--macula') + 1];
    const list = Object.keys(BOOKS), made = new Map();
    if (args.includes('--verify')) for (const b of list) made.set(b, JSON.parse(fs.readFileSync(path.join(OUT, `${b}.json`), 'utf8')));
    else {
      if (!args.includes('--macula') || !dir) { console.error('--macula <macula-hebrew/WLC/lowfat> が要る'); process.exit(2); }
      const N = 4;
      await Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok, no) => {
        const w = new Worker(__filename, { workerData: { dir, books: list.filter((_b, k) => k % N === i) } });
        w.on('message', ([b, t]) => made.set(b, t)); w.on('error', no); w.on('exit', (c) => (c ? no(new Error(`worker ${c}`)) : ok()));
      })));
    }
    const sum = { verses: 0, leaves: 0, apart: 0, bad: [] };
    for (const b of list) { const r = verify(b, made.get(b)); sum.verses += r.verses; sum.leaves += r.leaves; sum.apart += r.apart; sum.bad.push(...r.bad); }
    console.log(`節 ${sum.verses}・形態素 ${sum.leaves}・葉の並びが語順と違う節 ${sum.apart}・変換データと合わない節 ${sum.bad.length}`);
    if (sum.bad.length) { console.log('FAIL', sum.bad.slice(0, 10).join('、')); process.exit(1); }
    if (args.includes('--verify')) { console.log('PASS'); return; }
    if (!CHECK) fs.mkdirSync(OUT, { recursive: true });
    let diff = 0;
    for (const b of list) {
      const f = path.join(OUT, `${b}.json`), t = textOf(made.get(b));
      if (!CHECK) fs.writeFileSync(f, t); else if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== t) { diff++; console.log(`DIFF  ${b}.json`); }
    }
    console.log(CHECK ? (diff ? `FAIL  ${diff} 書が違う` : 'PASS  39書が再生成の結果と一致') : '書いた：hebrew/syntax/ に39書');
    process.exit(diff ? 1 : 0);
  })().catch((e) => { console.error(e); process.exit(1); });
}
