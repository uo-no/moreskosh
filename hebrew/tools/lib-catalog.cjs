'use strict';
// 赤版・語義目録と割り当ての共通部品（キュー #968 の build-sense-catalog.cjs から #969 で切り出した。中身は変えていない）
// 素材の読み込み、TAHOT の意味タグの照合、対象と見出し、原稿の読み込み、用例群の条件（セレクタ）
const fs = require('fs');
const path = require('path');
const { DOMParser } = require('@xmldom/xmldom');

const DIR = path.join(__dirname, '..', 'catalog');
// 帯＝旧約全体での lemma の出現回数の範囲（除外前の全トークンで数える）。帯ごとに原稿と生成物を分け、ほかの帯の生成物を変えない（#971）
// 見出しの番号は全帯の通し番号で、頻度の高い帯の見出しの続きから始まる
const BANDS = {
  '100': { min: 100, max: Infinity, range: '100回以上', others: '100回未満', othersKey: 'below100', catalogQueue: '#968', assignQueue: '#969',
    file: 'OT-100', source: 'source', evidence: 'evidence', catalogReport: 'REPORT', assignOut: '.', conditions: 'conditions.txt' },
  '20-99': { min: 20, max: 99, range: '20〜99回', others: 'ほかの帯', othersKey: 'otherBand', catalogQueue: '#971', assignQueue: '#971',
    file: 'OT-20-99', source: 'source/20-99', evidence: 'evidence/20-99', catalogReport: 'REPORT-20-99', assignOut: '20-99', conditions: 'conditions-20-99.txt' },
  '5-19': { min: 5, max: 19, range: '5〜19回', others: 'ほかの帯', othersKey: 'otherBand', catalogQueue: '#972', assignQueue: '#972',
    file: 'OT-5-19', source: 'source/5-19', evidence: 'evidence/5-19', catalogReport: 'REPORT-5-19', assignOut: '5-19', conditions: 'conditions-5-19.txt' },
  '1-4': { min: 1, max: 4, range: '1〜4回', others: 'ほかの帯', othersKey: 'otherBand', catalogQueue: '#973', assignQueue: '#973',
    file: 'OT-1-4', source: 'source/1-4', evidence: 'evidence/1-4', catalogReport: 'REPORT-1-4', assignOut: '1-4', conditions: 'conditions-1-4.txt' },
};
const bandOf = (args) => { const i = args.indexOf('--band'), b = i < 0 ? '100' : args[i + 1]; if (!BANDS[b]) { console.error('--band は ' + Object.keys(BANDS).join(' か ')); process.exit(2); } return BANDS[b]; };

const CODES = ('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN '
  + 'HOS JOL AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL').split(' ');
const toCode = (s) => { const u = s.toUpperCase(); return u === 'NAM' ? 'NAH' : u; };
const group = (list, key) => { const m = new Map(); for (const w of list) { const k = key(w); let a = m.get(k); if (!a) m.set(k, a = []); a.push(w); } return m; };
const count = (list) => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cons = (s) => s.replace(/[^\u05D0-\u05EA]/g, '');

module.exports = function load(maculaDir, stepDir, band = BANDS['100']) {
// ---- 素材の読み込み ----
const forbidden = new Set(); // 意味領域の値。末尾の残渣検査でだけ使う
function loadMacula() {
  const names = fs.readdirSync(maculaDir).filter((f) => /^\d\d-[A-Za-z0-9]+-\d{3}-lowfat\.xml$/.test(f)).sort();
  const out = [];
  for (const name of names) {
    const book = CODES[+name.slice(0, 2) - 1];
    const doc = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') throw new Error(`${name}: ${msg}`); } })
      .parseFromString(fs.readFileSync(path.join(maculaDir, name), 'utf8'), 'text/xml');
    const tree = treeOf(doc);
    for (const w of Array.from(doc.getElementsByTagName('w'))) {
      const g = (k) => w.getAttribute(k) || '';
      for (const k of ['sdbh', 'lexdomain', 'coredomain', 'contextualdomain']) for (const v of g(k).split(/\s+/)) if (v.length >= 6) forbidden.add(v);
      const m = /^(\S+) (\d+):(\d+)!(\d+)$/.exec(g('ref'));
      if (!m || toCode(m[1]) !== book) throw new Error('ref が想定外: ' + g('ref'));
      out.push({ id: g('xml:id'), book, verse: `${m[2]}:${m[3]}`, word: +m[4], t: w.textContent, lang: g('lang'), lemma: g('lemma'),
        sx: g('strongnumberx'), morph: g('morph'), pos: g('pos'), stem: g('stem'), en: g('english').toLowerCase().trim(), ...tree(w) });
    }
  }
  if (new Set(out.map((w) => w.book)).size !== 39) throw new Error('39書そろっていない');
  return out.sort((x, y) => cmp(x.id, y.id));
}
function loadTahot() {
  const dir = path.join(stepDir, 'Translators Amalgamated OT+NT');
  const m = new Map(); // "GEN 1:1" → [{ n, h, full }]
  for (const f of fs.readdirSync(dir).filter((x) => /^TAHOT/.test(x)).sort()) {
    for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) {
      const r = /^(\w{3})\.(\d+)\.(\d+)(?:\((\d+)\.(\d+)\))?#(\d+)=/.exec(l);
      if (!r) continue;
      const c = l.split('\t'), k = `${toCode(r[1])} ${+(r[4] || r[2])}:${+(r[5] || r[3])}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push({ n: +r[6], h: cons(c[1]), full: c[11] || '' });
    }
  }
  for (const a of m.values()) a.sort((x, y) => x.n - y.n);
  return m;
}
// 構文（#974）。lowfat の木の形と、frame（動詞の項）・subjref・participantref（指す相手）を条件の照合にだけ使う。生成物には書かない
//   gv＝語の属する節の動詞／cr＝その節の中での役割／dir＝前置詞句が節にじかに付く（名詞にかかるのではない）／hn＝前置詞句の中心の名詞／hc＝前置詞句の中身が節
//   host＝前置詞句がかかる名詞／nv＝動詞の無い節／gen＝後ろからかかる名詞（連語の二つ目）の中心／sb・ob＝動詞の主語・目的語／ref＝代名詞の指す相手
function treeOf() {
  const at = (e, k) => (e && e.getAttribute ? e.getAttribute(k) || '' : '');
  const kids = (e) => { const o = []; for (let c = e.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (c.tagName === 'w' || c.tagName === 'wg')) o.push(c); return o; };
  const SKIP = new Set(['art', 'om', 'cj']), ID = 'xml:id';
  const firstOf = (e, f) => { if (e.tagName === 'w') return f(e) ? e : null; for (const c of kids(e)) { const r = firstOf(c, f); if (r) return r; } return null; };
  const headOf = (e) => {
    while (e && e.tagName === 'wg') {
      if (at(e, 'class') === 'cl') return null;
      const c = kids(e).filter((x) => !SKIP.has(at(x, 'class')) && !(x.tagName === 'w' && x.getAttribute('lemma') === 'כֹּל'));
      e = (at(e, 'rule') !== 'NPofNP' && c.find((x) => at(x, 'head') === 'true')) || c[0];
    }
    return e || null;
  };
  const isV = (x) => at(x, 'pos') === 'verb';
  const verbOf = (cl) => { for (let d = 0; cl && d < 4; d++) { const c = kids(cl), v = c.find((x) => at(x, 'role') === 'v'); if (v) return firstOf(v, isV); cl = c.length === 1 && at(c[0], 'class') === 'cl' ? c[0] : null; } return null; };
  const ids = (s) => (s.match(/\d{12}/g) || []).map((x) => 'o' + x);
  return (w) => {
    const o = {}, P = (e) => (e.parentNode && e.parentNode.tagName === 'wg' ? e.parentNode : null);
    let x = w, dir = true, host = null;
    for (let p = P(x); p && at(p, 'class') !== 'cl'; p = P(x)) {
      if (x !== w && at(p, 'class') !== 'pp' && dir) { dir = false; host = p; }
      x = p;
    }
    const cl = P(x);
    if (cl) { const v = verbOf(cl); if (v && v !== w) o.gv = at(v, ID); if (!v) o.nv = true; o.cr = at(x, 'role'); }
    if (at(w, 'class') === 'prep' || at(w, 'morph')[0] === 'R') {
      o.dir = dir;
      const c = P(w) ? kids(P(w)) : [], n = c[c.indexOf(w) + 1];
      if (n) { const h = headOf(n); if (h) o.hn = at(h, ID); else o.hc = true; }
      if (host) { const h = headOf(host); if (h && h !== w) o.host = at(h, ID); }
    } else {
      const p = P(w), c = p ? kids(p) : [], i = c.indexOf(w);
      if (p && at(p, 'rule') === 'NPofNP' && i === 0 && c[1]) { const h = headOf(c[1]); if (h) o.gen = at(h, ID); }
    }
    const fr = at(w, 'frame'), arg = (k) => { const m = new RegExp('A' + k + ':([^A]*)').exec(fr); return m ? ids(m[1]) : []; };
    if (fr) { const s = arg(0), b = arg(1); if (s.length) o.sb = s; if (b.length) o.ob = b; }
    if (!o.sb && at(w, 'subjref')) o.sb = ids(at(w, 'subjref'));
    if (at(w, 'participantref')) o.ref = ids(at(w, 'participantref'));
    return o;
  };
}
const all = loadMacula();
const words = group(all, (w) => w.id.slice(0, 12));
const verses = group(all, (w) => `${w.book} ${w.verse}`);
all.forEach((w) => { w.wid = w.id.slice(0, 12); });

// TAHOT との突き合わせ：同じ節の中で子音字の列の最長共通部分をとり、残りは同じ語番号で子音の半分以上が一致するもの
const lcs = (a, b) => {
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const pairs = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) { if (a[i] === b[j]) pairs.push([i++, j++]); else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  return pairs;
};
const w2t = new Map();
{
  const tahot = loadTahot();
  for (const [k, ms] of verses) {
    const ws = [...group(ms, (w) => w.wid)].map(([id, a]) => ({ id, n: a[0].word, c: cons(a.map((x) => x.t).join('')) }));
    const ts = tahot.get(k) || [];
    for (const [i, j] of lcs(ws.map((x) => x.c), ts.map((x) => x.h))) w2t.set(ws[i].id, ts[j]);
    for (const x of ws) if (!w2t.has(x.id)) {
      const t = ts.find((y) => y.n === x.n);
      if (t && 2 * lcs([...x.c], [...t.h]).length >= 0.5 * (x.c.length + t.h.length)) w2t.set(x.id, t);
    }
  }
}
const tagOf = (w) => {
  const t = w2t.get(w.wid); if (!t) return '';
  if (w.morph[0] === 'R' && words.get(w.wid).length > 1 && t.full.includes('{')) {
    for (const p of t.full.split(/[/\\]/)) {
      const m = /^\{?(H\d+[A-Z]?)=([^=]*)=/.exec(p);
      if (m && cons(m[2]) && cons(w.lemma).startsWith(cons(m[2]))) return m[1];
    }
  }
  const m = /\{(H\d+[A-Za-z]?)=/.exec(t.full);
  return m ? m[1] : '';
};

// ---- 対象と見出し ----
const lkey = (w) => `${w.lang}\t${w.lemma}`;
const freq = new Map([...group(all, lkey)].map(([k, a]) => [k, a.length]));
const EXCLUDED = [
  ['固有名詞（Np）', (w) => w.morph === 'Np'], ['民族名・地名形容（Ng）', (w) => w.morph.startsWith('Ng')],
  ['代名詞接尾辞（Sp）', (w) => w.morph.startsWith('Sp')], ['冠詞（Td）', (w) => w.morph === 'Td'],
  ['接続詞 וְ', (w) => w.morph === 'C' && w.lemma === 'וְ'],
];
const isExcluded = (w) => EXCLUDED.some(([, f]) => f(w));
const frequent = all.filter((w) => { const n = freq.get(lkey(w)); return n >= band.min && n <= band.max; });
const target = frequent.filter((w) => !isExcluded(w));
const ukey = (w) => `${lkey(w)}\t${w.sx}\t${w.pos === 'verb' ? w.stem : ''}`;
const units = group(target, ukey);
const offset = new Set(all.filter((w) => freq.get(lkey(w)) > band.max && !isExcluded(w)).map(ukey)).size; // 上の帯の見出しの数
const order = [...units.keys()].sort((a, b) => {
  const [x, y] = [a, b].map((k) => { const [l, m, s, st] = k.split('\t'); return { f: freq.get(`${l}\t${m}`), l, m, s, st, n: units.get(k).length }; });
  return y.f - x.f || cmp(x.l, y.l) || cmp(x.m, y.m) || y.n - x.n || cmp(x.s, y.s) || cmp(x.st, y.st);
});

// ---- 原稿の読み込み ----
const REASONS = { A: '素材の付け違い（lemma と番号・品詞が合わない、番号が空）', B: '一つの形態素に二つの番号', C: '語幹が素材で不明',
  D: '本文または語の理解が分かれる', N: '固有名の一部（対象外にする候補）', M: '別の見出しと同じ語（まとめるかどうかの判断待ち）' };
const errors = [];
const draft = new Map();
const SRC = path.join(DIR, band.source);
for (const f of fs.readdirSync(SRC).filter((x) => /^senses-\d+\.txt$/.test(x)).sort()) {
  let cur = null;
  fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').forEach((l, i) => {
    const at = `${f}:${i + 1}`;
    if (!l.trim() || l.startsWith('//')) return;
    if (l[0] === '@') {
      const k = l.slice(1);
      if (!units.has(k)) errors.push(`${at} 素材に無い見出し: ${k}`);
      if (draft.has(k)) errors.push(`${at} 見出しが重複: ${k}`);
      draft.set(k, cur = { at, senses: [], notes: [], undecided: null });
    } else if (l[0] === '?') {
      const [, c, s] = /^\?(\w) (.+)$/.exec(l) || [];
      if (c === '1') cur.notes.push(s);
      else if (REASONS[c]) cur.undecided = { code: c, text: s };
      else errors.push(`${at} 理由の記号が不明`);
    } else {
      const p = l.split('|');
      if (p.length !== 3 || p.some((x) => !x.trim())) { errors.push(`${at} 欄の数が違う`); return; }
      if (/[A-Za-z]/.test(p[0] + p[1])) errors.push(`${at} ラベル・定義に英字`);
      cur.senses.push({ at, label: p[0], def: p[1], sel: p[2].trim().split(/\s+/) });
    }
  });
}
for (const k of order) if (!draft.has(k)) errors.push('原稿に無い見出し: ' + k);
for (const [k, d] of draft) if (!!d.undecided === !!d.senses.length) errors.push(`${d.at} 語義と未決定のどちらか一方でない: ${k}`);

// ---- 用例群の条件（セレクタ） ----
// =GEN1:1#2＝その節の2つ目の用例。英単語＝MACULA の英語グロス（空白は _、末尾 * は前方一致）／#G＝TAHOT タグの末尾の英字／=GEN1:1＝挙げた箇所
// >X・<X＝同じ語の残りか隣の語に lemma X がある／>inf＝次の形態素が不定詞／∅＝グロスが空／*＝残り
const index = new Map(all.map((w, i) => [w.id, i]));
const near = (w, dir) => {
  const out = [], v = w.book + w.verse; let otherWord = null;
  for (let i = index.get(w.id) + dir; all[i] && all[i].book + all[i].verse === v; i += dir) {
    if (all[i].wid !== w.wid) { if (otherWord && all[i].wid !== otherWord) break; otherWord = all[i].wid; }
    out.push(all[i]);
  }
  return out;
};
const nfc = (s) => s.normalize('NFC');
const PLACE = /^=([0-9A-Z]{3})(\d+:\d+)(?:#(\d+))?$/;
function matcher(s) {
  let m;
  if (s === '∅') return (w) => !w.en;
  if (s === '>inf') return (w) => { const n = near(w, 1)[0]; return !!n && /^V.c/.test(n.morph); };
  if (/^[<>]/.test(s)) return (w) => near(w, s[0] === '>' ? 1 : -1).some((x) => nfc(x.lemma) === nfc(s.slice(1)));
  if ((m = /^#([A-Z])$/.exec(s))) return (w) => /\d[A-Z]$/.test(w.tag) && w.tag.endsWith(m[1]);
  if (/^#H/.test(s)) return (w) => w.tag === s.slice(1);
  const g = s.replace(/_/g, ' ');
  if (g.endsWith('*')) return (w) => w.en.startsWith(g.slice(0, -1));
  return (w) => w.en === g;
}
// 挙げた箇所に同じ見出しが2つ以上あるとき：#n があれば n 番目、無ければその語義のグロスに合うもの、それも無ければ全部
const placeHits = (a, x, sel) => {
  const [, b, v, n] = PLACE.exec(x), hit = a.filter((w) => w.book === b && w.verse === v);
  if (n) return hit.slice(+n - 1, +n);
  if (hit.length < 2) return hit;
  const own = sel.filter((s) => s !== '*' && !PLACE.test(s)).map(matcher), fit = hit.filter((w) => own.some((f) => f(w)));
  return fit.length ? fit : hit;
};
const ruleText = (sel) => {
  const by = { gloss: [], tahot: [], places: [], context: [] };
  for (const s of sel) {
    if (s === '*') continue;
    const m = PLACE.exec(s);
    if (m) by.places.push(`${m[1]} ${m[2]}`);
    else if (s[0] === '#') by.tahot.push(s.slice(1));
    else if (/^[<>]/.test(s)) by.context.push(s === '>inf' ? '次が不定詞' : `${s[0] === '>' ? '次' : '前'}の語 ${s.slice(1)}`);
    else by.gloss.push(s === '∅' ? '（空）' : s.replace(/_/g, ' '));
  }
  const o = {}; if (sel.includes('*')) o.rest = true;
  for (const k of Object.keys(by)) if (by[k].length) o[k] = by[k];
  return o;
};

return { all, words, verses, w2t, tagOf, forbidden, lkey, freq, EXCLUDED, isExcluded, frequent, target, ukey, units, order, offset,
  REASONS, errors, draft, near, nfc, PLACE, matcher, placeHits, ruleText, dir: DIR };
};
Object.assign(module.exports, { DIR, BANDS, bandOf, CODES, toCode, group, count, cmp, cons });
