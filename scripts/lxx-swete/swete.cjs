'use strict';
/*
 * Swete 本文を1書ぶん読み、直し、語に分け、GLAUx と整列する（キュー #756）。
 * build.cjs（データ生成）と derive-rules.cjs（節対応）が同じ結果を使う。
 */
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');
const C = require('./clean.cjs');

/* 人手の修正 fixes/ をまとめて読む（読み込みはここだけ。キュー #862）。common.json＝全書に効くもの、ほかは底本の書ごと。
   ネヘミヤ記は第2エズラ書なので EZR.json（11章以降）に入る。同じ節に効く順は、ファイルに書いた順。 */
const FIX_KEYS = { edits: 'at', moves: 'from', relabel: 'at', fills: 'from', annotations: 'at' };
function readFixes(dir = path.join(__dirname, 'fixes')) {
  const fix = { semi: JSON.parse(fs.readFileSync(path.join(dir, 'common.json'), 'utf8')).semi }; for (const k in FIX_KEYS) fix[k] = [];
  const codes = L.BOOKS.filter((b) => b.tei && b.code !== 'NEH').map((b) => b.code);
  for (const f of fs.readdirSync(dir)) if (f !== 'common.json' && !codes.includes(f.replace(/\.json$/, ''))) throw new Error('fixes/: 底本の書でないファイル ' + f + (f === 'NEH.json' ? '（ネヘミヤ記は EZR.json に、第2エズラ書の章で書く）' : ''));
  for (const code of codes) {
    const p = path.join(dir, code + '.json'); if (!fs.existsSync(p)) continue;
    for (const [k, list] of Object.entries(JSON.parse(fs.readFileSync(p, 'utf8')))) {
      if (!FIX_KEYS[k]) throw new Error(`fixes/${code}.json: 知らない項目 ${k}`);
      for (const x of list) if (!x[FIX_KEYS[k]].startsWith(code + ' ')) throw new Error(`fixes/${code}.json: 別の書の箇所 ${x[FIX_KEYS[k]]}`);
      fix[k].push(...list);
    }
  }
  return fix;
}
const FIX = readFixes();

/* 章の切れ目が Swete と GLAUx で違う所は、まとめて1単位で整列する（GLAUx 側は書いた順に並べる）。
   ここに無い章は章番号どうしで整列する。 */
const UNITS = {
  ECC: ['6 7 8 9'], GEN: ['31 32'], EXO: ['7 8', '19 20'], LEV: ['5 6 7'], NUM: ['16 17', '18 19', '29 30'], DEU: ['12 13', '22 23'],
  '1SA': ['20 21', '23 24'], '1KI': ['4 5'], '2KI': ['11 12'], '1CH': ['5 6'], '2CH': ['1 2', '13 14'], EZR: ['13 14', '19 20'],
  EST: ['prologue 1', '4 5'], JOB: ['38 39 40 41'], PRO: ['24 30 24b 30b 31', '29 31b'], SNG: ['5 6 7'], ISA: ['8 9', '63 64'], JER: ['8 9'],
  EZK: ['20 21'], DAN: ['3 4', '5 6'], HOS: ['1 2', '11 12', '13 14'], JOL: ['1 2 3 4'], MIC: ['4 5'], NAH: ['1 2'], ZEP: ['2 3'], ZEC: ['1 2'],
};

/* 電子化に本文が無く、印刷版から書き取った本文を正本にする所（キュー #931）。列は 節（印刷版の番号）・頁・本文・GLAUx の節。
   印刷版で1字ずつ確かめたものなので、転記ノイズの修正も下書きのイオタの補いもかけない。直すときは書き取りのファイルを直す */
const PRINTS = { ECC: 'ecc-print.tsv', DAN: 'dan12-print.tsv' };
function readPrint(code) {
  if (!PRINTS[code]) return [];
  return fs.readFileSync(path.join(__dirname, PRINTS[code]), 'utf8').trim().split('\n').slice(1).map((l) => {
    const [at, page, text, from] = l.split('\t'); const m = /^(\w+) (\d+):(\d+)$/.exec(at);
    if (!m || m[1] !== code || !/^[123]\.\d+(-\d+)?$/.test(page) || !text || !from) throw new Error(`${PRINTS[code]}: 行の書き方 ${l.slice(0, 60)}`);
    return { ch: m[2], v: m[3], page, text: text.normalize('NFC'), from: from.split(' ') };
  });
}

/* GLAUx が2語に分けて持つ複合語（伝道の書の「μη」「-δὲ」）を1語に結ぶ（#816）。形態は後ろの語（接続詞）のもの。表に無い組は止める */
const JOINED = { 'μή δέ': 'μηδέ' };
function joinEnclitic(words) {
  const out = [];
  for (const w of words) {
    if (!w.form.startsWith('-')) { out.push(w); continue; }
    const p = out.pop(); const lemma = p && JOINED[p.lemma + ' ' + w.lemma];
    if (!lemma || p.after || p.ch !== w.ch || p.v !== w.v) throw new Error(`結び方の決まっていない語 ${w.ch}:${w.v} 「${w.form}」`);
    out.push({ ...w, form: p.form + w.form.slice(1), lemma });
  }
  return out;
}

/* GLAUx 0527 全57書の語形辞書：語形（key0/1/2）→ lemma → 回数 */
function readLexicon(glauxDir) {
  const lex = new Map(); const tables = [new Map(), new Map(), new Map()]; const files = fs.readdirSync(glauxDir).filter((f) => /^0527-\d+\.xml$/.test(f)).sort();
  for (const f of files) for (const w of L.readGlaux(glauxDir + '/' + f).words) {
    const k = L.key0(w.form); lex.set(k, (lex.get(k) || 0) + 1);
    [k, L.key1(w.form), L.key2(w.form)].forEach((x, i) => { let m = tables[i].get(x); if (!m) tables[i].set(x, m = new Map()); m.set(w.lemma, (m.get(w.lemma) || 0) + 1); });
  }
  return { lex, tables, files };
}

/* 語末（または語末の ς の前）の母音に下書きのイオタを足した形。語中・語頭は Swete の表記慣習なので対象にしない */
function withIota(form, lex) {
  const m = /^(.*?)(\p{L})(ς?)$/u.exec(form.normalize('NFC')); if (!m) return null;
  const d = m[2].normalize('NFD'); if (!/^[ηωα]/.test(d) || d.includes('\u0345')) return null;
  const y = m[1] + (d + '\u0345').normalize('NFC') + m[3];
  const own = lex.get(L.key0(form)) || 0, oth = lex.get(L.key0(y)) || 0;
  return oth && oth >= 10 * own ? y : null;
}
const SURE = new Set(['τῆ', 'τῶ', 'τή', 'τώ']);

/* 戻り値 { verses:[{ch,v,fill,page,words:[{form,pre,after,g,level}]}], glaux:[words], notes } 。g は GLAUx の語、fill は補完した節の GLAUx の番号、page は印刷版から書き取った節の頁 */
function loadSwete(b, dirs, lexicon, log = () => {}) {
  const at = (e) => `${b.code} ${e.ch}:${e.v || '0'}`;
  const vs = !b.tei ? [] : C.fixVerses(b.code, L.readTei(L.teiPath(dirs.tei, b.tei)), FIX, (kind, e, x, y, why) => log(kind, at(e), x, y, why));
  const seen = new Set();
  const verses = vs.map((e, i) => {
    if (seen.has(at(e))) throw new Error('同じ節番号が2つある ' + at(e)); seen.add(at(e));
    const p = vs[i - 1], n = vs[i + 1];
    const edge = !n || n.ch !== e.ch || !p || p.ch !== e.ch || p.v === '';
    const words = C.tokenize(e.text, { v: e.v, edge, lex: lexicon.lex, semi: FIX.semi }, (kind, x, y) => log(kind, at(e), x, y)).map((t) => {
      const w = C.split(t); if (!w) throw new Error(`語に分けられない ${at(e)} 「${t}」`); return w;
    });
    return { ch: e.ch, v: e.v || '0', words };
  }).filter((e) => e.words.length);
  /* 印刷版の書き取りの節。電子化に在る節とは重ならない。章の終わりに足す */
  for (const p of readPrint(b.code)) {
    const e = { ch: p.ch, v: p.v, page: p.page }; if (seen.has(at(e))) throw new Error('書き取った節が電子化にもある ' + at(e)); seen.add(at(e));
    e.words = p.text.split(' ').map((t) => { const w = C.split(t); if (!w) throw new Error(`語に分けられない ${at(e)} 「${t}」`); return { ...w, printed: true, from: p.from }; });
    const i = verses.findLastIndex((x) => x.ch === e.ch); verses.splice(i < 0 ? verses.length : i + 1, 0, e);
  }
  let glaux = L.readGlaux(L.glauxPath(dirs.glaux, b.glaux)).words;
  if (b.code === 'ECC') glaux = joinEnclitic(glaux);
  if (b.code === 'OBA') for (const w of glaux) { w.v = w.v || w.ch; w.ch = '1'; }

  /* 電子化で抜けた節の補完（fixes/ の fills）。使う GLAUx の語は整列に出さない */
  const filled = [];
  for (const f of FIX.fills.filter((x) => x.from.startsWith(b.code + ' '))) {
    const [ch, v0] = f.from.split(' ')[1].split(':'); const [gc, g0] = f.glaux.split(':');
    for (let v = +v0; v <= +(f.to || v0); v++) {
      const ref = gc + ':' + (+g0 + v - v0); const ws = glaux.filter((w) => w.ch + ':' + w.v === ref);
      if (!ws.length) throw new Error('fixes/: 補完の元が無い ' + b.code + ' ' + ref);
      if (verses.some((e) => e.ch === ch && parseInt(e.v, 10) === v)) throw new Error('fixes/: 補完先の節が在る ' + b.code + ' ' + ch + ':' + v);
      const e = { ch, v: String(v), fill: ref, words: ws.map((w) => ({ form: w.form, pre: '', after: w.after, g: w })) };
      for (const w of e.words) { w.v = ch + '.' + v; w.at = at(e); w.g.hit = w; w.g.fill = true; }
      filled.push(e);
    }
  }

  const unit = new Map(); (UNITS[b.code] || []).forEach((u) => u.split(' ').forEach((c, i) => unit.set(c, [u, i])));
  const key = (ch) => (unit.has(ch) ? unit.get(ch)[0] : ch);
  const A = new Map(), G = new Map(); const add = (m, k, x) => { if (!m.has(k)) m.set(k, []); m.get(k).push(x); };
  for (const e of verses) for (const w of e.words) { w.v = e.ch + '.' + e.v; w.at = at(e); add(A, key(e.ch), w); }
  for (const w of glaux) { w.ref = w.ch + ':' + w.v; if (!w.fill) add(G, key(w.ch), { form: w.form, v: w.ch + '.' + w.v, w }); }
  for (const [k, g] of G) if (k.includes(' ')) { const o = k.split(' '); g.sort((x, y) => o.indexOf(x.w.ch) - o.indexOf(y.w.ch)); }
  /* from と to が同じ edits＝印刷版で確かめた形。下書きのイオタを補わない */
  const asPrinted = new Set(FIX.edits.filter((x) => x.from === x.to).map((x) => x.at + ' ' + x.to.normalize('NFC')));
  /* 整列で使う節番号。書き取りの節は、番号が GLAUx とずれるので控えてある GLAUx の節で比べる（2節にまたがる節は比べない） */
  const forAlign = (w, form) => ({ form: form || w.form, v: !w.printed ? w.v : w.from.length === 1 ? w.from[0].replace(':', '.') : '' });
  const gaps = [];
  for (const [k, a] of A) {
    const g = G.get(k) || [];
    let r = L.align(a.map((w) => forAlign(w)), g);
    const cand = a.map((w, i) => (r[i] || w.printed || asPrinted.has(w.at + ' ' + w.form.normalize('NFC')) ? null : withIota(w.form, lexicon.lex)));
    if (cand.some(Boolean)) {
      const r2 = L.align(a.map((w, i) => forAlign(w, cand[i])), g);
      cand.forEach((y, i) => { if (y && (r2[i] || SURE.has(L.key0(a[i].form)))) { log('iota', a[i].at, a[i].form, y); a[i].form = y; } });
      r = L.align(a.map((w) => forAlign(w)), g);
    }
    r.forEach((x, i) => { if (x) { a[i].g = g[x.j].w; a[i].level = x.level; g[x.j].w.hit = a[i]; } });
    /* 書や巻の冒頭の全部大文字の語（アクセント等が印刷されていない）だけ、前後の対応の間で発音記号なしの一致を見る */
    a.forEach((w, i) => {
      if (r[i] || !/^\p{Lu}{2,}$/u.test(w.form.normalize('NFC'))) return;
      let lo = -1, hi = g.length; for (let x = i - 1; x >= 0; x--) if (r[x]) { lo = r[x].j; break; } for (let x = i + 1; x < a.length; x++) if (r[x]) { hi = r[x].j; break; }
      for (let j = lo + 1; j < Math.min(hi, lo + 6); j++) if (L.keyAll(g[j].form) === L.keyAll(w.form)) { r[i] = { j, level: 3 }; w.g = g[j].w; w.level = 3; g[j].w.hit = w; break; }
    });
    /* GLAUx にあって Swete 側に受ける語が無い並び（5語以上）＝脱落の疑い。底本の違いとは区別できない */
    let pi = -1, pj = -1;
    const gap = (i, j) => { const n = (j - pj - 1) - (i - pi - 1); if (n >= 5) gaps.push({ at: (a[pi] || a[0]).at, n, text: g.slice(pj + 1, j).slice(0, 12).map((x) => x.form).join(' '), ref: g[pj + 1].w.ref }); };
    r.forEach((x, i) => { if (x) { gap(i, x.j); pi = i; pj = x.j; } });
    if (g.length) gap(a.length, g.length);
  }
  /* GLAUx の見出し語・形態の誤りを箇所ごとに直す（fixes/ の annotations）。引き継いだ値が控えと違えば止める */
  for (const x of FIX.annotations.filter((y) => y.at.startsWith(b.code + ' '))) {
    const hit = verses.flatMap((e) => (at(e) === x.at ? e.words : [])).filter((w) => w.form === x.form.normalize('NFC'));
    if (hit.length !== 1 || !hit[0].g || hit[0].g.lemma !== x.lemma[0].normalize('NFC') || hit[0].g.postag !== x.tag[0]) throw new Error(`fixes/: annotations が合わない ${x.at} 「${x.form}」`);
    const w = hit[0]; log('annotation', x.at, `${w.form} ${w.g.lemma} ${w.g.postag}`, `${w.form} ${x.lemma[1]} ${x.tag[1]}`, x.why);
    w.g = { ...w.g, lemma: x.lemma[1].normalize('NFC'), postag: x.tag[1] };
  }
  for (const e of filled) { // 同じ章の、番号が次に大きい節の前に入れる
    let i = verses.findIndex((x) => x.ch === e.ch && parseInt(x.v, 10) > +e.v);
    if (i < 0) i = verses.findLastIndex((x) => x.ch === e.ch) + 1;
    verses.splice(i, 0, e);
  }
  return { verses, glaux, gaps, noUnit: [...G.keys()].filter((k) => !A.has(k)).concat([...A.keys()].filter((k) => !G.has(k))) };
}

module.exports = { loadSwete, readLexicon, readFixes, readPrint, PRINTS };
