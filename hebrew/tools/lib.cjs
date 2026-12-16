'use strict';
// 赤版（ヘブライ語聖書）申命記：素材の読み込み（キュー #684）
// 素材はデータファイル（XML・TSV）だけを読む。素材側のスクリプトは使わない。
const fs = require('fs');
const path = require('path');
const { DOMParser } = require('@xmldom/xmldom');

const BOOK = 'DEU';
const MACULA_BOOK_PREFIX = '05-Deu-';
const CHAPTERS = 34;

// MACULA lowfat の <w> 1つを、属性名→値の素のオブジェクトにする。
function wAttrs(w) {
  const o = {};
  for (let i = 0; i < w.attributes.length; i++) {
    const a = w.attributes.item(i);
    o[a.name] = a.value;
  }
  o['#text'] = w.textContent; // <w> の中身（子要素はない）
  return o;
}

// 申命記1章分の <w> を読み、xml:id 順（＝本文の語順）に並べて返す。
// lowfat の要素順は構文木の順で、本文の語順と一致しない節がある（実測26節）。
function loadMaculaChapter(maculaDir, chapter) {
  const file = path.join(maculaDir, `${MACULA_BOOK_PREFIX}${String(chapter).padStart(3, '0')}-lowfat.xml`);
  const xml = fs.readFileSync(file, 'utf8');
  // 警告（素材の transliteration にある置換文字 U+FFFD など）は表示しない。エラーは止める。
  const doc = new DOMParser({
    onError: (level, msg) => { if (level !== 'warning') throw new Error(`${file}: ${msg}`); },
  }).parseFromString(xml, 'text/xml');
  const ws = Array.from(doc.getElementsByTagName('w')).map(wAttrs);
  // 複合固有名詞：<c> の中の <w> に、その <c> の通し番号（章内）を '#c' として付ける（出力には入れない）
  Array.from(doc.getElementsByTagName('c')).forEach((c, i) => {
    for (const w of Array.from(c.getElementsByTagName('w'))) {
      const id = w.getAttribute('xml:id');
      ws.find((x) => x['xml:id'] === id)['#c'] = `${chapter}.${i + 1}`;
    }
  });
  ws.sort((a, b) => (a['xml:id'] < b['xml:id'] ? -1 : a['xml:id'] > b['xml:id'] ? 1 : 0));
  // 節の本文（<p> の milestone 以降）。復元検査に使う。
  const verseText = {};
  for (const s of Array.from(doc.getElementsByTagName('sentence'))) {
    const p = s.getElementsByTagName('p')[0];
    const ms = p.getElementsByTagName('milestone')[0];
    const id = ms.getAttribute('id'); // "DEU 6:1"
    let t = '';
    for (let n = ms.nextSibling; n; n = n.nextSibling) t += n.textContent;
    verseText[id] = t.trim();
  }
  const compounds = doc.getElementsByTagName('c').length;
  return { file, ws, verseText, compounds };
}

function loadMacula(maculaDir) {
  const out = [];
  for (let c = 1; c <= CHAPTERS; c++) out.push(loadMaculaChapter(maculaDir, c));
  return out;
}

// "DEU 1:1!11" → {chapter, verse, word}
function parseRef(ref) {
  const m = /^DEU (\d+):(\d+)!(\d+)$/.exec(ref);
  if (!m) throw new Error('ref の形が想定外: ' + ref);
  return { chapter: +m[1], verse: +m[2], word: +m[3] };
}

// TVTMS（STEPBible）の凝縮表（$Deu... の塊）から、ヘブライ語の節番号 → 英語（KJV）系の節番号 の対応を作る。
// 返り値：{ map: {"13:1": "12:32", ...}（ずれる節だけ）, blocks: [...]（読み取った塊の生の行） }
function parseTVTMS(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const blocks = [];
  let cur = null;
  for (const line of lines) {
    const f = line.split('\t');
    if (/^\$Deu\./.test(f[0])) {
      cur = { title: f[0], header: f.slice(1).filter(Boolean), rows: [] };
      blocks.push(cur);
      continue;
    }
    if (cur && f[0] && !f[0].startsWith('$') && !f[0].startsWith('TEST')) {
      if (!/^Deu\./.test(f[1] || '')) { cur = null; continue; }
      cur.rows.push(f.slice(0, cur.header.length + 1));
    } else if (cur && f[0] === '') {
      cur = null;
    }
  }
  const expand = (s) => {
    // "Deu.13:1-18" / "Deu.12:32" / "Absent [=...]"
    const m = /^Deu\.(\d+):(\d+)(?:-(\d+))?$/.exec(s.trim());
    if (!m) return null;
    const c = +m[1], a = +m[2], b = m[3] ? +m[3] : a;
    const r = [];
    for (let v = a; v <= b; v++) r.push(`${c}:${v}`);
    return r;
  };
  const map = {};
  for (const b of blocks) {
    const iEng = b.header.indexOf('English KJV');
    const iHeb = b.header.indexOf('Hebrew');
    if (iEng < 0 || iHeb < 0) throw new Error('TVTMS の見出しが想定外: ' + b.title);
    for (const r of b.rows) {
      const eng = expand(r[iEng + 1] || ''), heb = expand(r[iHeb + 1] || '');
      if (!eng || !heb) throw new Error('TVTMS の行が想定外: ' + r.join(' | '));
      if (eng.length !== heb.length) throw new Error('TVTMS の範囲の長さが合わない: ' + r.join(' | '));
      heb.forEach((h, i) => { if (h !== eng[i]) map[h] = eng[i]; });
    }
  }
  return { map, blocks };
}

module.exports = { BOOK, CHAPTERS, loadMacula, loadMaculaChapter, parseRef, parseTVTMS };
