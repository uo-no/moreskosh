#!/usr/bin/env node
'use strict';
/*
 * FishGate LXX（Swete 版・旧約39書）の章ごと JSON を作る（キュー #756）。
 *   node scripts/lxx-swete/build.cjs --tei <First1KGreek/data/tlg0527> --glaux <glaux/xml> [--check]
 * 出力：public/assets/data/lxx-swete/（章ファイル・meta.json・versemap.json・lemma-map.json・sense-index.json）と scripts/lxx-swete/report/。
 * --check は書き込まず、手元の生成物と1バイトも違わないかを調べる。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib.cjs');
const { KIND } = require('./clean.cjs');
const { loadSwete, readLexicon } = require('./swete.cjs');
const { outBook, ranges } = require('./verses.cjs');
const RULES = require('./verse-rules.json');
const LEMMA_MAP = require('./lemma-map.json');
const { senseIndex } = require('./sense-index.cjs');
const SRC = require('./sources.json');

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1]; };
const dirs = { tei: arg('tei'), glaux: arg('glaux') };
const CHECK = process.argv.includes('--check');
if (!dirs.tei || !dirs.glaux) { console.error('使い方：build.cjs --tei <dir> --glaux <dir> [--check]'); process.exit(2); }
const ROOT = path.join(__dirname, '../..');
const OUT = path.join(ROOT, 'public/assets/data/lxx-swete');
const REP = path.join(__dirname, 'report');
const files = new Map(); // 絶対パス → 中身

const TEXT_SWETE = 'Greek text: H. B. Swete, The Old Testament in Greek (Open Greek and Latin Project, First1KGreek), CC BY-SA 4.0';
const TEXT_GLAUX = 'Greek text: GLAUx 0527-030 (from Greek Wikisource), CC BY-SA 3.0. Not from Swete';
const TEXT_FILL = (n, vs) => `${/-/.test(vs) ? 'Verses ' + vs + ', missing from the electronic Swete, are' : 'Verse ' + vs + ', missing from the electronic Swete, is'} supplied from GLAUx 0527-${n} (from Greek Wikisource), CC BY-SA 3.0. Not from Swete`;
const ANNOT = 'Lemma and morphology: GLAUx (A. Keersmaekers et al.), CC BY-SA 4.0';
const CHANGED = 'Changed by moreskosh: converted, transcription noise fixed, aligned and merged';
const LICENSE = 'CC BY-SA 4.0';

const lexicon = readLexicon(dirs.glaux);
/* 案B：語形だけで引いた lemma の候補（多い順。その語形の用例の1%未満は落とす）。形態は付けない */
function lookup(form) {
  const ks = [L.key0(form), L.key1(form), L.key2(form)];
  for (let i = 0; i < 3; i++) {
    const m = lexicon.tables[i].get(ks[i]); if (!m) continue;
    const t = [...m.values()].reduce((a, b) => a + b, 0);
    return [...m].filter(([l, n]) => /\p{L}/u.test(l) && n / t >= 0.01).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).map((x) => x[0]);
  }
  return [];
}
/* GLAUx が2語に分けて持つ複合語（伝道の書 7:16 の「μη」「-δὲ」）を1語に結ぶ（#816）。形態は後ろの語（接続詞）のもの。表に無い組は止める */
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
const isName = (form) => { const c = [...form.normalize('NFD')].find((x) => /\p{L}/u.test(x)); return c !== c.toLowerCase(); };

const fixes = []; const fills = []; const gaps = []; const stat = {}; const chapters = new Map(); const lemmas = new Map();
const put = (code, ch, verse, meta) => { const k = code + '/' + ch; if (!chapters.has(k)) chapters.set(k, { code, ch, meta, verses: [] }); chapters.get(k).verses.push(verse); };
const useLemma = (l) => lemmas.set(l, (lemmas.get(l) || 0) + 1);
const st = (code) => (stat[code] = stat[code] || { words: 0, l0: 0, l1: 0, l2: 0, l3: 0, B: 0, P: 0, N: 0, G: 0, fixes: {}, gaps: 0, gapWords: 0, glaux: 0 });

const loaded = new Map(); const small = new Set(); // small：Swete で小文字始まりで出る語形
for (const b of L.BOOKS) {
  if (b.code === 'NEH' || !b.tei) continue;
  const logs = []; const d = loadSwete(b, dirs, lexicon, (...x) => logs.push(x)); loaded.set(b.code, [d, logs]);
  for (const e of d.verses) if (!e.fill) for (const w of e.words) if (!isName(w.form)) small.add(L.key0(w.form));
}
for (const b of L.BOOKS) {
  if (b.code === 'NEH') continue; // 第2エスドラス書は EZR でまとめて読む
  if (!b.tei) {
    const { words } = L.readGlaux(L.glauxPath(dirs.glaux, b.glaux)); let cur = null; const s = st(b.code);
    for (const w of joinEnclitic(words)) {
      if (!cur || cur.ch !== w.ch || cur.v !== w.v) { cur = { ch: w.ch, v: w.v, w: [] }; put(b.code, w.ch, { v: w.v, w: cur.w }, { base: 'glaux', glaux: '0527-030' }); }
      cur.w.push([w.form, w.after, 'G', w.lemma, w.postag]); s.words++; s.G++; useLemma(w.lemma);
    }
    continue;
  }
  const [d, logs] = loaded.get(b.code);
  for (const [kind, at, before, after, why] of logs) {
    const [, c] = at.split(' '); const [code] = outBook(b.code, c.split(':')[0]);
    fixes.push([code, at, kind, KIND[kind][0], before, after, why || '']); const f = st(code).fixes; f[kind] = (f[kind] || 0) + 1;
  }
  for (const g of d.gaps) { const [code] = outBook(b.code, g.at.split(' ')[1].split(':')[0]); gaps.push([code, g.at, g.ref, g.n, g.text]); st(code).gaps++; st(code).gapWords += g.n; }
  for (const w of d.glaux) st(outBook(b.code, w.ch)[0]).glaux++;
  for (const e of d.verses) {
    const [code, ch] = outBook(b.code, e.ch); const s = st(code);
    const meta = { base: 'swete', swete: { tlg: 'tlg0527.tlg' + String(b.tei).padStart(3, '0'), chapter: e.ch } };
    if (e.fill) {
      const n = String(b.glaux).padStart(3, '0');
      put(code, ch, { v: e.v, base: 'glaux', glaux: `0527-${n} ${e.fill}`, w: e.words.map((x) => { s.words++; s.G++; useLemma(x.g.lemma); return [x.form, x.after, 'G', x.g.lemma, x.g.postag]; }) }, meta);
      fills.push([code, `${ch}:${e.v}`, `0527-${n} ${e.fill}`, e.words.length, e.words.map((x) => x.form + x.after).join(' ')]);
      continue;
    }
    const w = e.words.map((x) => {
      s.words++; const head = [x.form, x.after]; let r;
      if (x.g) { s['l' + x.level]++; useLemma(x.g.lemma); r = [...head, 'A', x.g.lemma, x.g.postag]; } else {
        let c = lookup(x.form);
        /* 大文字で始まる語を小文字の見出し語に当てるのは、同じ語形が Swete で小文字でも出るときだけ（Σειών を σείω に当てない） */
        if (isName(x.form) && c.length && !c.some(isName) && !small.has(L.key0(x.form))) c = [];
        if (c.length) { s.B++; c.forEach(useLemma); r = [...head, 'B', c]; } else if (isName(x.form)) { s.P++; r = [...head, 'P']; } else { s.N++; r = [...head, 'N']; }
      }
      if (x.pre) { while (r.length < 5) r.push(null); r.push(x.pre); }
      return r;
    });
    put(code, ch, { v: e.v, w }, meta);
  }
}

/* 章ファイル */
const books = [];
for (const b of L.BOOKS) {
  const cs = [...chapters.values()].filter((c) => c.code === b.code);
  books.push({ code: b.code, base: b.tei ? 'swete' : 'glaux', annotation: b.glaux === 1 ? 'manual (Pedalion)' : 'automatic', chapters: cs.map((c) => c.ch) });
  for (const c of cs) {
    const head = { book: c.code, chapter: c.ch, ...c.meta, license: LICENSE, credit: [b.tei ? TEXT_SWETE : TEXT_GLAUX, ANNOT + (b.glaux === 1 ? ' (manual, Pedalion)' : ' (automatic analysis)'), CHANGED] };
    const fv = c.verses.filter((v) => v.base).map((v) => v.v); if (fv.length) head.credit.push(TEXT_FILL(String(b.glaux).padStart(3, '0'), fv.length > 1 ? fv[0] + '-' + fv[fv.length - 1] : fv[0]));
    const h = JSON.stringify(head);
    files.set(path.join(OUT, c.code, c.ch + '.json'), h.slice(0, -1) + ',"verses":[\n' + c.verses.map((v) => JSON.stringify(v)).join(',\n') + '\n]}\n');
  }
}

/* 節対応表。表示側は範囲を展開して使う */
const has = new Set([...chapters.values()].flatMap((c) => c.verses.map((v) => `${c.code} ${c.ch}:${v.v}`)));
const vm = { license: LICENSE, credit: ['Verse correspondences derived from TVTMS (STEPBible.org), CC BY 4.0, checked against the texts by moreskosh'],
  note: 'lxx: [Japanese (JA1955) verses, LXX verses]; hebrew: [Japanese verses, Hebrew verses]. "3:1-30" is a range; both sides advance together. A verse not listed has no counterpart.',
  psalmTitles: RULES.psalmTitles, merged: RULES.merged, jaMerged: RULES.jaMerged, lxx: RULES.lxx, hebrew: RULES.hebrew };
const rows = (o) => '{\n' + Object.entries(o).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n';
files.set(path.join(OUT, 'versemap.json'), rows(vm));

/* 節対応の件数 */
const vs = {}; const R = (b) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/compare-ruler/JA1955', b + '.json'), 'utf8')).chapters;
for (const { code } of L.BOOKS) {
  const to = new Map(); const back = new Set();
  for (const [a, z] of RULES.lxx[code]) { const x = ranges.expand(a), y = ranges.expand(z); if (x.length !== y.length) throw new Error('範囲の長さ ' + code + a + z); x.forEach((k, i) => { if (!has.has(code + ' ' + y[i])) throw new Error('対応先の節が無い ' + code + ' ' + y[i]); if (!to.has(k)) to.set(k, []); to.get(k).push(y[i]); back.add(y[i]); }); }
  const r = R(code); const o = vs[code] = { ja: 0, same: 0, other: 0, none: 0, lxx: 0, lxxOnly: 0, titles: 0 };
  for (const c of Object.keys(r)) for (const v of Object.keys(r[c])) { o.ja++; const t = to.get(c + ':' + v); if (!t) o.none++; else if (t.length === 1 && t[0] === c + ':' + v) o.same++; else o.other++; to.delete(c + ':' + v); }
  if (to.size) throw new Error('口語訳に無い節 ' + code + ' ' + [...to.keys()]);
  for (const c of chapters.values()) if (c.code === code) for (const v of c.verses) { o.lxx++; if (back.has(c.ch + ':' + v.v)) continue; if (v.v === '0' || (code === 'PSA' && +v.v <= (RULES.psalmTitles[c.ch] || 0))) o.titles++; else o.lxxOnly++; }
}

/* lemma の照合キー */
const byKey = new Map(); for (const [l, n] of lemmas) { const k = L.lemmaKey(l); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push([l, n]); }
const clash = [...byKey].filter(([, v]) => v.length > 1).map(([k, v]) => [k, v.sort((x, y) => y[1] - x[1])]).sort((x, y) => y[1][1][1] - x[1][1][1] || (x[0] < y[0] ? -1 : 1));

files.set(path.join(OUT, 'meta.json'), rows({
  license: LICENSE,
  credit: { swete: TEXT_SWETE, ecclesiastes: TEXT_GLAUX, supplied: 'Greek text of the verses listed in "supplied": GLAUx (from Greek Wikisource), CC BY-SA 3.0. Not from Swete', annotation: ANNOT, changes: CHANGED },
  sources: { tei: { url: SRC.tei.url, commit: SRC.tei.commit }, glaux: { url: SRC.glaux.url, commit: SRC.glaux.commit }, tvtms: { url: SRC.tvtms.url, commit: SRC.tvtms.commit } },
  word: '[form, following punctuation, status, lemma, morphology tag, preceding bracket]. status A: lemma and tag carried over by alignment with GLAUx; B: lemma candidates looked up by form only (array, most frequent first, no morphology); P: no analysis, capitalised (probably a name); N: no analysis; G: text and analysis both GLAUx (Ecclesiastes and the supplied verses).',
  verse0: 'v "0" is unnumbered text at the head of a chapter (psalm titles etc.). psalmTitles in versemap.json: how many numbered verses the title takes.',
  supplied: fills.map(([c, v]) => c + ' ' + v),
  suppliedNote: 'Verses missing from the electronic Swete, supplied from GLAUx. In the chapter files these verse objects have base "glaux" and the GLAUx file and verse number.',
  books,
}));

files.set(path.join(OUT, 'lemma-map.json'), rows({ license: LICENSE, note: 'GLAUx lemma -> NTSDB lemma, for lemmas whose dictionary form is chosen differently. spelling: spelling or form; voice: active/middle headword. distinct: same letters but a different word (not linked). capital: capitalised in GLAUx but not a proper name.', spelling: LEMMA_MAP.spelling, voice: LEMMA_MAP.voice, distinct: LEMMA_MAP.distinct, capital: LEMMA_MAP.capital }));
files.set(path.join(OUT, 'sense-index.json'), senseIndex([...chapters.values()].flatMap((c) => c.verses), LEMMA_MAP));

/* 報告 */
const tsv = (head, rs) => [head, ...rs].map((r) => r.map((x) => String(x).replace(/[\t\n]/g, ' ')).join('\t')).join('\n') + '\n';
files.set(path.join(REP, 'fixes.tsv'), tsv(['書', '箇所（Swete）', '種別', '区分', '直す前', '直した後', '備考'], fixes));
files.set(path.join(REP, 'fills.tsv'), tsv(['書', '補った節', 'GLAUx のファイルと節', '語数', '本文（GLAUx）'], fills));
files.set(path.join(REP, 'gaps.tsv'), tsv(['書', '直前の語の箇所（Swete）', 'GLAUx の節', '語数', 'GLAUx の語（先頭12語）'], gaps));
files.set(path.join(REP, 'lemma-collisions.tsv'), tsv(['照合キー', 'lemma（回数）'], clash.map(([k, v]) => [k, v.map(([l, n]) => `${l} ${n}`).join('、')])));
const sum = (f) => Object.values(stat).reduce((a, s) => a + f(s), 0); const pc = (a, b) => (100 * a / b).toFixed(2);
const line = (n, s) => { const w = s.words - s.G; const a = s.l0 + s.l1 + s.l2 + s.l3; return [n, s.words, s.l0, s.l1, s.l2, s.l3, w ? pc(a, w) : '', s.B, pc(a + s.B + s.G, s.words), s.P, s.N, s.G]; };
const tot = ['words', 'l0', 'l1', 'l2', 'l3', 'B', 'P', 'N', 'G'].reduce((o, k) => ({ ...o, [k]: sum((s) => s[k]) }), {});
files.set(path.join(REP, 'coverage.tsv'), tsv(['書', '語数', 'A段階0', 'A＋アクセント', 'A＋移動ν', 'A大文字組み', '形態付与率%（G除く）', 'B', 'lemma到達率%', 'P', 'N', 'G'], [...L.BOOKS.map((b) => line(b.code, stat[b.code])), line('全書', tot)]));
const kinds = Object.keys(KIND);
files.set(path.join(REP, 'fixes-by-book.tsv'), tsv(['書', ...kinds, '計', '千語あたり', '脱落の疑い（件）', '同（語）'], L.BOOKS.map((b) => { const s = stat[b.code]; const n = kinds.map((k) => s.fixes[k] || 0); const t = n.reduce((x, y) => x + y, 0); return [b.code, ...n, t, (1000 * t / s.words).toFixed(1), s.gaps, s.gapWords]; })));
const vk = ['ja', 'same', 'other', 'none', 'lxx', 'lxxOnly', 'titles']; const vt = vk.map((k) => Object.values(vs).reduce((a, o) => a + o[k], 0));
files.set(path.join(REP, 'verses.tsv'), tsv(['書', '口語訳の節', '同番号', '個別対応', '対応なし', '七十人訳の節（補完を含む）', '七十人訳だけの節', '題字・番号なし', '対応率%'], [...Object.entries(vs).map(([b, o]) => [b, ...vk.map((k) => o[k]), pc(o.same + o.other, o.ja)]), ['全書', ...vt, pc(vt[1] + vt[2], vt[0])]]));

/* 書き込み または 照合 */
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const old = [...walk(OUT), ...walk(REP)];
if (CHECK) {
  const bad = [...files].filter(([f, t]) => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== t).map(([f]) => f).concat(old.filter((f) => !files.has(f)));
  if (bad.length) { console.error('生成物が違う：' + bad.length + '件\n' + bad.slice(0, 10).join('\n')); process.exit(1); }
  console.log('生成物は入力から作り直したものと一致：' + files.size + 'ファイル');
} else {
  old.filter((f) => !files.has(f)).forEach((f) => fs.unlinkSync(f));
  for (const [f, t] of files) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
}
const h = crypto.createHash('sha256'); for (const f of [...files.keys()].sort()) h.update(files.get(f));
console.log(`ファイル ${files.size}、語 ${tot.words}、形態付与 ${pc(tot.l0 + tot.l1 + tot.l2 + tot.l3, tot.words - tot.G)}%、lemma 到達 ${pc(tot.l0 + tot.l1 + tot.l2 + tot.l3 + tot.B + tot.G, tot.words)}%、修正 ${fixes.length}、sha256 ${h.digest('hex').slice(0, 16)}`);
