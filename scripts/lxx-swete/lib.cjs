'use strict';
/*
 * FishGate LXX（Swete版）データ生成の共通部品（キュー #756）
 * - TEI（First1KGreek tlg0527）と GLAUx（著者 0527）の読み込み
 * - 照合キーの正規化と、章単位のアラインメント
 * 外部パッケージは使わない。入力の版は sources.json。
 */
const fs = require('fs');
const path = require('path');

/* 書コード → TEI の作品番号 と GLAUx のファイル番号。
   士師記は Swete の印刷本文（B）に対応する GLAUx 009、ダニエル書はテオドティオン（057）。
   ECC は Swete 電子化に本文が無いので tei を持たない（本文は印刷版の書き取り ecc-print.tsv。swete.cjs の PRINTS）。 */
const BOOKS = [
  ['GEN', 1, 1], ['EXO', 2, 2], ['LEV', 3, 3], ['NUM', 4, 4], ['DEU', 5, 5], ['JOS', 6, 6],
  ['JDG', 8, 9], ['RUT', 10, 10], ['1SA', 11, 11], ['2SA', 12, 12], ['1KI', 13, 13], ['2KI', 14, 14],
  ['1CH', 15, 15], ['2CH', 16, 16], ['EZR', 18, 18], ['NEH', 18, 18], ['EST', 19, 19], ['JOB', 32, 32],
  ['PSA', 27, 27], ['PRO', 29, 29], ['ECC', null, 30], ['SNG', 31, 31], ['ISA', 48, 48], ['JER', 49, 49],
  ['LAM', 51, 51], ['EZK', 53, 53], ['DAN', 57, 57], ['HOS', 36, 36], ['JOL', 39, 39], ['AMO', 37, 37],
  ['OBA', 40, 40], ['JON', 41, 41], ['MIC', 38, 38], ['NAH', 42, 42], ['HAB', 43, 43], ['ZEP', 44, 44],
  ['HAG', 45, 45], ['ZEC', 46, 46], ['MAL', 47, 47],
].map(([code, tei, glaux]) => ({ code, tei, glaux }));

const pad = (n) => String(n).padStart(3, '0');
const teiPath = (dir, n) => path.join(dir, 'tlg' + pad(n), `tlg0527.tlg${pad(n)}.1st1K-grc1.xml`);
const glauxPath = (dir, n) => path.join(dir, `0527-${pad(n)}.xml`);

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  if (!(e in ENT)) throw new Error('未知の実体参照 ' + m);
  return ENT[e];
});

/* TEI の本文を { ch, v, text } の並びで返す。note・head は本文に入れない（区切りの空白にする）。
   入れ子の節 div（詩篇に5件）は内側の節として扱う。節 div の外の本文は v='' で返す（詩篇題字など）。 */
function readTei(file) {
  const xml = fs.readFileSync(file, 'utf8');
  const start = xml.indexOf('<body');
  const end = xml.indexOf('</body>');
  const re = /<!--[\s\S]*?-->|<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g;
  re.lastIndex = start;
  const verses = []; const index = new Map();
  const stack = []; let skip = 0; let ch = ''; let v = '';
  const add = (t) => {
    const k = ch + '\u0000' + v;
    let e = index.get(k);
    if (!e) { e = { ch, v, text: '' }; index.set(k, e); verses.push(e); }
    e.text += t;
  };
  let m;
  while ((m = re.exec(xml)) && m.index < end) {
    if (m[5] !== undefined) { if (!skip) add(unent(m[5])); continue; }
    if (!m[2]) continue;
    const [, close, tag, attrs, self] = m;
    const isNote = tag === 'note' || tag === 'head' || tag === 'del';
    if (self) { if (!skip && tag !== 'lb') add(' '); continue; }
    if (close) {
      const s = stack.pop();
      if (s.tag !== tag) throw new Error(`${file}: 入れ子が崩れている ${s.tag}/${tag}`);
      if (isNote) { skip--; if (!skip) add(' '); }
      if (tag === 'div') { ch = s.ch; v = s.v; }
      else if (!skip && (tag === 'l' || tag === 'p' || tag === 'lg')) add('\n');
      continue;
    }
    stack.push({ tag, ch, v });
    if (isNote) skip++;
    if (tag === 'div') {
      const n = (/\bn="([^"]*)"/.exec(attrs) || [])[1];
      if (/subtype="chapter"/.test(attrs)) { ch = n; v = ''; }
      else if (/subtype="verse"/.test(attrs)) { v = n; index.has(ch + '\u0000' + v) || add(''); }
    }
  }
  return verses.filter((e) => e.v !== '' || e.text.trim());
}

/* GLAUx の語。句読点（u。直前の語の after に入れる）・省略補い（artificial の「E」）・分類不能の「E」は除く。sense と head/relation は読まない。 */
function readGlaux(file) {
  const xml = fs.readFileSync(file, 'utf8');
  const out = []; const dropped = { punct: 0, E: 0 };
  for (const m of xml.matchAll(/<word ([^>]*?)\/>/g)) {
    const a = {};
    for (const x of m[1].matchAll(/([\w:]+)="([^"]*)"/g)) a[x[1]] = x[2];
    const form = unent(a.form).normalize('NFC');
    if (form === 'E' || a.artificial) { dropped.E++; continue; }
    if (a.postag[0] === 'u' && !/\p{L}/u.test(form)) { dropped.punct++; if (out.length && /[.,·;:]/.test(form)) out[out.length - 1].after += form; continue; }
    const sec = a.div_section || '';
    const i = sec.indexOf('.');
    out.push({ form, after: '', lemma: unent(a.lemma).normalize('NFC'), postag: a.postag, ch: i < 0 ? (a.div_chapter || '') : sec.slice(0, i), v: i < 0 ? sec : sec.slice(i + 1) });
  }
  return { words: out, dropped };
}

/* ── 照合キー ── */
const APOS = /[\u02bc\u2019\u1fbd\u1fbf\u0027\u0313]/g;
const strip = (s, re) => s.normalize('NFD').replace(re, '').normalize('NFC');
/* 段階0：小文字化・句読点除去・最終シグマ統一・grave→acute */
const key0 = (s) => s.normalize('NFD').replace(/\u0300/g, '\u0301').normalize('NFC').toLowerCase()
  .replace(APOS, '’').replace(/[^\p{L}\p{M}’]/gu, '').replace(/ς/g, 'σ');
/* 段階1：＋アクセント（acute・grave・circumflex）の除去。気息記号・下書きのイオタ・分音記号は残す */
const key1 = (s) => strip(key0(s), /[\u0300\u0301\u0342]/g);
/* 段階2：＋移動νの等価（4字以上で -εν／-ιν に終わる語の ν を落とす） */
const key2 = (s) => { const k = key1(s); return [...k].length >= 4 && /[ειἰἱ]ν$/.test(k) ? k.slice(0, -1) : k; };
/* 参考（採用しない）：発音記号をすべて除去 */
const keyAll = (s) => strip(key0(s), /\p{M}/gu);
/* lemma の照合キー：アクセント・気息記号等を除き、最終シグマを統一、小文字 */
const lemmaKey = (s) => strip(s.toLowerCase(), /\p{M}/gu).replace(/ς/g, 'σ').replace(/[^\p{L}]/gu, '');

/* 章単位のアラインメント。a=Swete、b=GLAUx。同じ語形どうしだけを結び（置換はしない）、
   低い段階の一致・同じ節番号・直前の組との連続を優先する。戻り値は a の添字 → {j, level}。 */
function align(a, b) {
  const n = a.length, m = b.length, W = m + 1;
  const res = new Array(n).fill(null);
  if (!n || !m) return res;
  const ids = new Map(); const id = (k) => { let x = ids.get(k); if (x === undefined) ids.set(k, x = ids.size); return x; };
  const ka = [key0, key1, key2].map((f) => Int32Array.from(a, (t) => id(f(t.form))));
  const kb = [key0, key1, key2].map((f) => Int32Array.from(b, (t) => id(f(t.form))));
  const M = new Float32Array((n + 1) * W).fill(-1e9); // 直前が一致で終わる
  const G = new Float32Array((n + 1) * W);            // 最良
  const from = new Uint8Array((n + 1) * W);           // G の由来 1:一致 2:上 3:左
  const lev = new Uint8Array((n + 1) * W);
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const p = i * W + j;
    let L = -1;
    for (let k = 0; k < 3; k++) if (ka[k][i - 1] === kb[k][j - 1]) { L = k; break; }
    if (L >= 0) {
      const s = 3 - L * 0.1 + (a[i - 1].v === b[j - 1].v ? 0.5 : 0);
      const q = p - W - 1;
      M[p] = s + Math.max(G[q], M[q] + 0.4);
      lev[p] = L + 1;
    }
    const up = G[p - W], left = G[p - 1];
    if (M[p] >= up && M[p] >= left) { G[p] = M[p]; from[p] = 1; } else if (up >= left) { G[p] = up; from[p] = 2; } else { G[p] = left; from[p] = 3; }
  }
  let i = n, j = m, inM = false;
  while (i > 0 && j > 0) {
    const p = i * W + j;
    if (inM || from[p] === 1) {
      res[i - 1] = { j: j - 1, level: lev[p] - 1 };
      const q = p - W - 1;
      inM = lev[q] > 0 && M[q] + 0.4 > G[q];
      i--; j--;
    } else if (from[p] === 2) i--; else j--;
  }
  return res;
}

module.exports = { BOOKS, teiPath, glauxPath, readTei, readGlaux, key0, key1, key2, keyAll, lemmaKey, align, strip };
