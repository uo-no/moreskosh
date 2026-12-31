'use strict';
// 赤版・旧約39書：変換の部品（キュー #967）。申命記用の lib.cjs は変えずに残している。
// 素材はデータファイル（XML・TSV）だけを読む。素材側のスクリプトは使わない。
const fs = require('fs');
const path = require('path');
const { DOMParser } = require('@xmldom/xmldom');

// MACULA のファイル番号順。[リポジトリの書コード, 日本語名]
const BOOKS = [
  ['GEN', '創世記'], ['EXO', '出エジプト記'], ['LEV', 'レビ記'], ['NUM', '民数記'], ['DEU', '申命記'], ['JOS', 'ヨシュア記'],
  ['JDG', '士師記'], ['RUT', 'ルツ記'], ['1SA', 'サムエル記上'], ['2SA', 'サムエル記下'], ['1KI', '列王紀上'], ['2KI', '列王紀下'],
  ['1CH', '歴代志上'], ['2CH', '歴代志下'], ['EZR', 'エズラ記'], ['NEH', 'ネヘミヤ記'], ['EST', 'エステル記'], ['JOB', 'ヨブ記'],
  ['PSA', '詩篇'], ['PRO', '箴言'], ['ECC', '伝道の書'], ['SNG', '雅歌'], ['ISA', 'イザヤ書'], ['JER', 'エレミヤ書'],
  ['LAM', '哀歌'], ['EZK', 'エゼキエル書'], ['DAN', 'ダニエル書'], ['HOS', 'ホセア書'], ['JOL', 'ヨエル書'], ['AMO', 'アモス書'],
  ['OBA', 'オバデヤ書'], ['JON', 'ヨナ書'], ['MIC', 'ミカ書'], ['NAH', 'ナホム書'], ['HAB', 'ハバクク書'], ['ZEP', 'ゼパニヤ書'],
  ['HAG', 'ハガイ書'], ['ZEC', 'ゼカリヤ書'], ['MAL', 'マラキ書'],
];
const CODES = BOOKS.map((b) => b[0]);
const JA = Object.fromEntries(BOOKS);
// 素材側の書名 → リポジトリの書コード（違うのはナホム書だけ。素材は NAM）
const toCode = (s) => { const u = s.toUpperCase(); return u === 'NAM' ? 'NAH' : u; };
const vnum = (v) => v.split(':').map(Number);
const cmpV = (a, b) => { const [c, v] = vnum(a), [d, w] = vnum(b); return c - d || v - w; };
const readLines = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/);
const findFiles = (stepDir, dir, re) => {
  const f = fs.readdirSync(path.join(stepDir, dir)).filter((x) => re.test(x)).sort();
  if (!f.length) throw new Error('素材が無い: ' + dir);
  return f.map((x) => path.join(stepDir, dir, x));
};

// 1書分の <w> を章ごとに読み、xml:id 順（＝本文の語順）に並べる。返り値：[{ chapter, ws }]
function loadMaculaBook(maculaDir, code) {
  const no = String(CODES.indexOf(code) + 1).padStart(2, '0');
  const names = fs.readdirSync(maculaDir).filter((f) => new RegExp(`^${no}-[A-Za-z0-9]+-\\d{3}-lowfat\\.xml$`).test(f)).sort();
  return names.map((name, i) => {
    const [, src, ch] = name.split('-');
    if (toCode(src) !== code || +ch !== i + 1) throw new Error('素材のファイル名が想定外: ' + name);
    const doc = new DOMParser({
      onError: (level, msg) => { if (level !== 'warning') throw new Error(`${name}: ${msg}`); },
    }).parseFromString(fs.readFileSync(path.join(maculaDir, name), 'utf8'), 'text/xml');
    const ws = Array.from(doc.getElementsByTagName('w')).map((w) => {
      const o = {};
      for (let k = 0; k < w.attributes.length; k++) { const a = w.attributes.item(k); o[a.name] = a.value; }
      o['#text'] = w.textContent;
      const m = /^(\S+) (\d+):(\d+)!(\d+)$/.exec(o.ref || '');
      if (!m || toCode(m[1]) !== code || +m[2] !== +ch) throw new Error('ref が想定外: ' + o.ref);
      o['#v'] = `${+m[2]}:${+m[3]}`;
      return o;
    });
    ws.sort((a, b) => (a['xml:id'] < b['xml:id'] ? -1 : a['xml:id'] > b['xml:id'] ? 1 : 0));
    return { chapter: +ch, ws };
  });
}

// TVTMS の凝縮表：Map("GEN 32:1" → ["31:55"])。詩篇の表題は「章:0」。読み方は inventory-ot.cjs と同じ。
function loadTVTMS(stepDir) {
  const L = readLines(findFiles(stepDir, 'Versification', /^TVTMS/)[0]);
  const s = L.findIndex((l) => l.startsWith('#DataStart(Condensed)')), e = L.findIndex((l) => l.startsWith('#DataEnd(Condensed)'));
  if (s < 0 || e < 0) throw new Error('TVTMS の凝縮表が見つからない');
  const map = new Map(), skipped = [];
  const expand = (x) => {
    x = x.replace(/\*+$/, '').trim();
    let m;
    if ((m = /^\w{3}\.(\d+):Title$/.exec(x))) return [`${m[1]}:0`];
    if (x.includes(';')) {
      const [a, ...rest] = x.split(';').map((y) => y.trim());
      const parts = [expand(a), ...rest.map((y) => expand(a.slice(0, 4) + y))];
      return parts.every(Boolean) ? parts.flat() : null;
    }
    if (!(m = /^\w{3}\.(\d+):(\d+)(?:\.\d+)?(?:-(\d+))?$/.exec(x))) return null;
    return Array.from({ length: +(m[3] || m[2]) - +m[2] + 1 }, (_, i) => `${m[1]}:${+m[2] + i}`);
  };
  let book = null, head = null;
  for (let i = s + 1; i < e; i++) {
    const f = L[i].split('\t').map((x) => x.trim());
    const t = /^\$(\w{3})\./.exec(f[0]);
    if (t) { book = CODES.includes(toCode(t[1])) ? toCode(t[1]) : null; head = f[1] === 'English KJV' ? f.slice(1) : null; continue; }
    if (!book) continue;
    if (f[0] === 'BIBLES') { head = f.slice(1); continue; }
    if (!head || !f[0] || /^TEST/.test(f[0])) continue;
    const h = f[1 + head.indexOf('Hebrew')] || '', en = f[1 + head.indexOf('English KJV')] || '';
    if (!h || /^(Absent|NoVerse)/.test(h)) continue;
    const H = expand(h), E = expand(en);
    if (!H || !E || (H.length !== E.length && H.length > 1 && E.length > 1)) { skipped.push(`${book} ${en} / ${h}`); continue; }
    const add = (hv, ev) => { const k = `${book} ${hv}`; if (!map.has(k)) map.set(k, new Set()); map.get(k).add(ev); };
    if (H.length === E.length) H.forEach((x, j) => add(x, E[j]));
    else H.forEach((x) => E.forEach((y) => add(x, y)));
  }
  return { map, skipped };
}

// TAHOT の語の行。hv＝ヘブライ語の節、ev＝英語（＝日本語訳）の節、text＝区切り記号（/ と \）と、語の後ろの句読記号・段落記号（MACULA では after に当たる）を除いた本文
const plain = (s) => (s || '').replace(/(?:\s*\\\s*[־׃׀ספ]?)+$/, '').replace(/[\/\\]/g, '').replace(/\s+/g, ' ').trim();
const codeList = (s) => (s || '').replace(/(?:\\H90\d\d)+$/, '').replace(/[{}]/g, '').replace(/\\/g, '/').replace(/\s+/g, '');
function loadTAHOT(stepDir) {
  const byBook = Object.fromEntries(CODES.map((c) => [c, []]));
  for (const l of findFiles(stepDir, 'Translators Amalgamated OT+NT', /^TAHOT/).flatMap(readLines)) {
    if (!/^\w{3}\.\d+\.\d+/.test(l)) continue;
    const f = l.split('\t');
    const [ref, type] = f[0].split('=');
    const m = /^(\w{3})\.(\d+)\.(\d+)(?:\((\d+)\.(\d+)\))?#/.exec(ref);
    if (!m || !byBook[toCode(m[1])]) throw new Error('TAHOT の参照が想定外: ' + ref);
    const row = { ref, type, ev: `${+m[2]}:${+m[3]}`, hv: `${+(m[4] ?? m[2])}:${+(m[5] ?? m[3])}`, text: plain(f[1]) };
    if (/^Q/.test(type)) {
      row.qere = { text: row.text, strong: codeList(f[4] === '[ ]' ? '' : f[4]), morph: codeList(f[5]) };
      if (type === 'Q(K)') {
        const k = /K= .*? \(([^()]*)\) "[^"]*" \(([^()=]*)=([^()]*)\)/.exec(f[6]);
        if (!k) throw new Error('ケティブの欄が想定外: ' + ref + ' ' + f[6]);
        row.ketiv = { text: plain(k[1]), strong: codeList(k[2]), morph: codeList(k[3]) };
      } else if (type === 'Q(k)') {
        const k = /(?:^|;)\s*K= ([^;¦]*)/.exec(f[7]);
        if (!k) throw new Error('ケティブの欄が想定外: ' + ref + ' ' + f[7]);
        row.ketiv = { text: plain(k[1]), strong: '', morph: '' };
      } else throw new Error('Q の型が想定外: ' + type);
      const L = /L= ([^;¦]*)/.exec(f[7]);
      row.leningrad = L ? plain(L[1]) : '';
    }
    byBook[toCode(m[1])].push(row);
  }
  return byBook;
}

// 子音字だけ
const cons = (s) => s.replace(/[^\u05D0-\u05EA]/g, '');
// 語の並びどうしの対応づけ（編集距離）。返り値：a の各語に対応する b の添字（無ければ -1）。
// 子音字が同じ語を 0、違う語を 1.5（1語の抜けより重く、抜け2つより軽い）とする。
function align(a, b, same) {
  const n = a.length, m = b.length;
  const D = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  const cost = (i, j) => (same(a[i], b[j]) ? 0 : 1.5);
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j - 1] + cost(i - 1, j - 1), D[i - 1][j] + 1, D[i][j - 1] + 1);
  const out = new Array(n).fill(-1);
  for (let i = n, j = m; i > 0 && j > 0;) {
    if (D[i][j] === D[i - 1][j - 1] + cost(i - 1, j - 1)) { out[i - 1] = j - 1; i--; j--; } else if (D[i][j] === D[i - 1][j] + 1) i--; else j--;
  }
  return out;
}

module.exports = { BOOKS, CODES, JA, toCode, vnum, cmpV, loadMaculaBook, loadTVTMS, loadTAHOT, cons, align };
