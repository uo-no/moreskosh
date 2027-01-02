#!/usr/bin/env node
'use strict';
/**
 * 検索ツールの「旧約（ヘブライ語）」の索引を作る（キュー #990）。
 *
 *   node scripts/build-hebrew-search-index.cjs [--out-dir public/search-index/hebrew]
 *
 * 本番では scripts/build-search-index.js（配置時のビルドコマンド）が最後に呼ぶ。生成物はリポジトリに置かない。
 * 入力は hebrew/tools/build-delivery.cjs の build()＝BibleRed の章のデータと同じもの。語義・割り当て・同定は読むだけで、変えない。
 * 英語グロスは入れない（画面にも、日本語の検索の手がかりにも使わない）。
 *
 * 出力（57 ファイル。Pages のファイル数の上限に余裕が少ないので増やさない）
 *   lexicon.json  { schemaVersion, source, books: [[書, 最初の語の通し番号, 語数]…], shards, entries, forms }
 *     entries[]   { k, l 見出し語, s Strong, p 品詞, st 語幹, a アラム語なら 1, nm 固有名詞・民族名なら 1, n 用例の数, u 未決定の数, r 見出しごと未決定なら 1,
 *                   se: [[鍵, ラベル, 定義, 照合済みなら 1, 用例の数]…] }   nm の見出しでは se が同定：[鍵, 名の形, 誰・何か, 0, 数, 種類]。数 0 は、候補としてだけ挙がっているもの
 *     forms       { 子音だけの形: [見出しの位置…] }   形態素の形と、接頭辞・接尾辞の付いた語全体の形（語全体は本体の見出しへ）
 *   hits/<n>.json { 見出しの位置: { f: [形…], h: [語の通し番号の差分, 語義の位置（-1＝未決定）, 形態素の形, 語全体の形, …] } }
 *   text/<書>.json { verses: [[章, 節, ヘブライ語の番号か 0, 最初の語の id か id の配列, "語/語_後ろの記号/…"]…] }   章・節は日本語訳の番号（BibleRed の URL と同じ）
 *
 * 見出しにしないもの：代名詞接尾辞・冠詞・接続詞 וְ（語義を割り当てない区分で、合わせて十数万件ある）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SHARDS = 17;
const ACCENT = /[\u0591-\u05AF\u05BD\u05BF\u05C0\u05C4\u05C5]/g;
/* 母音記号は残し、アクセント・メテグを外す／子音だけにする。public/app/search/hebrew-search.js と同じ規則 */
const pointed = (s) => s.normalize('NFD').replace(/[\u034F\u200C-\u200F\u2060]/g, '').replace(ACCENT, '');
const consonants = (s) => s.normalize('NFD').replace(/[^\u05D0-\u05EA]/g, '');
const SKIP = new Set(['Sp', 'Td', 'C']);

function buildIndex(outDir) {
  const { BOOKS, build } = require(path.join(ROOT, 'hebrew', 'tools', 'build-delivery.cjs'));
  const senses = new Map();   /* 鍵 → 章のデータの senses の値 */
  const head = new Map();     /* 目録の番号 → 見出し（lemma・strong・品詞・語幹・言語） */
  const senseNos = new Map();
  for (const f of ['OT-100', 'OT-20-99', 'OT-5-19', 'OT-1-4']) {
    for (const e of JSON.parse(fs.readFileSync(path.join(ROOT, 'hebrew', 'catalog', `${f}.json`), 'utf8')).entries) {
      head.set(String(e.no), e);
      senseNos.set(String(e.no), e.senses.map((s) => `${e.no}:${s.n}`));
    }
  }
  const entries = new Map();
  const entry = (k, make) => { if (!entries.has(k)) entries.set(k, { k, ...make(), n: 0, u: 0, sense: new Map(), f: new Map(), h: [] }); return entries.get(k); };
  const forms = new Map();
  const addForm = (text, e) => { const c = consonants(text); if (!c) return; if (!forms.has(c)) forms.set(c, new Set()); forms.get(c).add(e.k); };
  const books = [], text = new Map();
  const tally = { words: 0, morphemes: 0, indexed: 0, skipped: 0, undecided: 0 };
  let gi = 0;

  for (const book of Object.keys(BOOKS)) {
    const first = gi, verses = [];
    for (const [ch, data] of build(book)) {
      for (const v of data.verses) {
        const ids = [], shown = [];
        for (const w of v.words) {
          const at = gi++;
          ids.push(w.id);
          const whole = w.m.filter((m) => !m.e).map((m) => m.t).join('');
          const after = String(w.m[w.m.length - 1].a || '').replace(/\s+/g, '');
          if (/[/_]/.test(whole + after)) throw new Error(`区切りの文字が本文にある: ${w.id}`);
          shown.push(after ? `${whole}_${after}` : whole);
          tally.words++;
          let main = -1;   /* 本体：接尾辞を除いた最後の文字のある形態素（red-reader.js の roles と同じ） */
          for (let i = w.m.length - 1; i >= 0; i--) if (!/^S/.test(w.m[i].mo || '') && !w.m[i].e) { main = i; break; }
          w.m.forEach((m, i) => {
            tally.morphemes++;
            if (SKIP.has(m.ex)) { tally.skipped++; return; }
            let e, key = '';
            const named = m.nm || m.nc || m.nu && m.ex, no = m.se ? m.se.split(':')[0] : m.un ? m.uc[0].split(':')[0] : '';
            if (m.ex && !named) throw new Error(`知らない対象外: ${m.id} ${m.ex}`);
            if (m.ex) {
              e = entry(`n/${m.l}`, () => ({ l: m.l, s: m.s, p: m.p, nm: 1 }));
              if (m.nm) key = m.nm;
              for (const k of m.nm ? [m.nm] : m.nc || []) if (!e.sense.has(k)) { const x = data.names[k]; e.sense.set(k, [k, [...new Set([...x[1], ...x[2]])].join('、'), x[3], 0, 0, x[0]]); }
            } else if (no) {
              const c = head.get(no);
              e = entry(no, () => ({ l: c.lemma, s: c.strong, p: c.pos, st: c.stem, a: c.lang === 'A' ? 1 : 0 }));
              if (m.se) key = m.se;
            } else {   /* 見出しごと未決定 */
              e = entry(['r', m.l, m.s, m.p === 'verb' ? m.st || '' : ''].join('/'), () => ({ l: m.l, s: m.s, p: m.p, st: m.p === 'verb' ? m.st : '', r: 1 }));
            }
            if (m.se && !senses.has(m.se)) senses.set(m.se, data.senses[m.se]);
            for (const k of m.uc || []) if (!senses.has(k)) senses.set(k, data.senses[k]);
            const fi = (t) => { const p = pointed(t); if (!e.f.has(p)) e.f.set(p, e.f.size); return e.f.get(p); };
            e.n++;
            if (!key) { e.u++; tally.undecided++; }
            e.h.push([at, key, fi(m.t), i === main ? fi(whole) : -1]);
            addForm(m.t, e);
            if (i === main) addForm(whole, e);
            tally.indexed++;
          });
        }
        const seq = ids.every((id, i) => i === 0 || (id.slice(0, 9) === ids[0].slice(0, 9) && Number(id.slice(9)) === Number(ids[0].slice(9)) + i));
        verses.push([ch, v.v, v.hs || (v.hc ? `${v.hc}:${v.hv}` : 0), seq ? ids[0] : ids, shown.join('/')]);
      }
    }
    books.push([book, first, gi - first]);
    text.set(book, { verses });
  }

  const list = [...entries.values()].sort((a, b) => b.n - a.n || (a.k < b.k ? -1 : 1));
  const pos = new Map(list.map((e, i) => [e.k, i]));
  const shards = Array.from({ length: SHARDS }, () => ({}));
  const out = list.map((e, i) => {
    for (const k of senseNos.get(e.k) || []) {   /* 目録の語義は、用例が0でも並べる */
      const v = senses.get(k);
      if (v) e.sense.set(k, [k, v[0], v[1], v[2] === 1 ? 1 : 0, 0]);
    }
    const order = [...e.sense.keys()], at = new Map(order.map((k, j) => [k, j]));
    if (e.nm) { const c = new Map(); for (const h of e.h) c.set(h[1], (c.get(h[1]) || 0) + 1); order.sort((a, b) => (c.get(b) || 0) - (c.get(a) || 0)); order.forEach((k, j) => at.set(k, j)); }
    let last = 0;
    const h = [];
    for (const [g, k, f, w] of e.h) {
      const si = k ? at.get(k) : -1;
      if (si === undefined) throw new Error(`語義の無い割り当て: ${e.k} ${k}`);
      if (k) e.sense.get(k)[4]++;
      h.push(g - last, si, f, w);
      last = g;
    }
    shards[i % SHARDS][i] = { f: [...e.f.keys()], h };
    const o = { k: e.k, l: e.l, s: e.s, p: e.p, n: e.n };
    for (const x of ['st', 'a', 'nm', 'r', 'u']) if (e[x]) o[x] = e[x];
    o.se = order.map((k) => e.sense.get(k));
    return o;
  });
  const lexicon = {
    schemaVersion: 1,
    source: '本文・形態：MACULA Hebrew Linguistic Datasets（© 2022-2024 Biblica, Inc.、CC BY 4.0。本文は Westminster Leningrad Codex）。節番号の対応：TVTMS、固有名詞の同定：TIPNR・TAHOT（Tyndale House Cambridge / STEPBible.org、CC BY 4.0）の事実をもとに作成。「照合済み」の照合先：Brown-Driver-Briggs（BDB、1906年。Open Scriptures Hebrew Bible Project の HebrewLexicon、CC BY 4.0）',
    shards: SHARDS, books, entries: out,
    forms: Object.fromEntries([...forms].map(([f, ks]) => [f, [...ks].map((k) => pos.get(k)).sort((a, b) => a - b)])),
  };
  const files = [['lexicon.json', lexicon], ...shards.map((s, i) => [`hits/${i}.json`, s]), ...[...text].map(([b, t]) => [`text/${b}.json`, t])];
  for (const d of ['hits', 'text']) fs.mkdirSync(path.join(outDir, d), { recursive: true });
  let bytes = 0;
  for (const [name, value] of files) { const s = JSON.stringify(value); bytes += Buffer.byteLength(s); fs.writeFileSync(path.join(outDir, name), s); }
  return { files: files.length, bytes, entries: out.length, forms: forms.size, ...tally };
}

module.exports = { buildIndex, pointed, consonants, SHARDS };
if (require.main === module) {
  const i = process.argv.indexOf('--out-dir');
  const r = buildIndex(path.resolve(i > 0 ? process.argv[i + 1] : path.join(ROOT, 'public', 'search-index', 'hebrew')));
  console.log(`[search-index] hebrew: ${JSON.stringify(r)}`);
}
