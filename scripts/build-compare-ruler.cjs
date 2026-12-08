#!/usr/bin/env node
/**
 * build-compare-ruler.cjs — /prep/compare の経路C（bible.com の共有）の割り振り、段階2の「物差し」の旧約分（キュー #595）。
 *
 * 新約の物差しは、アプリ収録の口語訳1955／WEB の本文（public/translations/）をその場で数える（#587）。
 * 旧約では WEB をアプリに収録していないので、物差しは「節ごとの文字数だけ」のデータとして用意する。
 * 本文は出力に含めない（WEB 旧約の本文はリポジトリに保存も同梱もしない）。
 *
 * 入力（一次情報）：
 *   - 日本語：public/translations/JA1955/<書>/<章>.json の旧約39書（リポジトリ内。新約と同じ口語訳1955）
 *   - 英語  ：World English Bible の USFX（--web-usfx <パス> で渡す。リポジトリには入れない）。
 *             今回使ったもの：github.com/seven1m/open-bibles の eng-web.usfx.xml（配布元 eBible.org、Public Domain）。
 *             取り出したコミットとファイルの sha256 は出力の meta.json に記録する。版は物差し用なので、
 *             アプリ収録の WEB 新約（eBible.org engwebp）との句読点の改訂差は問わない（2026-12-08 本人指示）。
 *
 * 数え方：public/app/compare/compare-data.js の CompareData.countChars（#587 で確定した規則の実装）をそのまま使う。
 *   規則の正本は docs/development/comparison-view-phase-a.md（NFKC にし、空白・改行・双方向の制御文字・引用符と括弧を数えない。句読点は数える）。
 *
 * USFX からの本文の取り出し：<v id="n"/> から <ve/> まで。脚注 <f>・相互参照 <x>・節番号の別表記 <vp>・章番号の別表記 <cp> は中身ごと除き、
 *   詩篇の表題 <d>・見出し類（<h>・<toc>・<id>・<cl>）は節の外なので数えない（英語の節番号の付け方＝表題は節に含めない）。
 *   それ以外のタグ（<wj>・<add>・<qs> など）はタグだけ外して中の文字は数える。書コード NAM は NAH に読み替える。
 *
 * 出力：public/assets/data/compare-ruler/
 *   <訳コード>/<書>.json  { code, book, chapters: { "<章>": { "<節>": 文字数 } } }   訳コードは JA1955・WEB
 *   meta.json            { rule, books, sources }
 *
 * 使い方：
 *   node scripts/build-compare-ruler.cjs --web-usfx <eng-web.usfx.xml> [--web-commit <sha>]   両方を生成して書き込む
 *   node scripts/build-compare-ruler.cjs                     日本語だけ生成し直す（WEB と meta の WEB 欄はそのまま）
 *   node scripts/build-compare-ruler.cjs --check [--web-usfx <パス>]  生成し直した結果が出力と一致するか（書き込まない）。
 *                                                            --web-usfx が無いときは WEB 側は形と meta の記録だけ確かめる
 *   node scripts/build-compare-ruler.cjs --selftest          数え方と USFX の取り出しの自己テスト
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const JA_DIR = path.join(ROOT, 'public/translations/JA1955');
const OUT_DIR = path.join(ROOT, 'public/assets/data/compare-ruler');
const CD_SRC = path.join(ROOT, 'public/app/compare/compare-data.js');
const BOOK_SRC = path.join(ROOT, 'public/app/state/book-data.js');

function loadCD() {
  const ctx = { globalThis: {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CD_SRC, 'utf8'), ctx);
  return ctx.CompareData;
}
/* 旧約39書（book-data.js の SB_BOOKS.ot の並び） */
function otBooks() {
  const src = fs.readFileSync(BOOK_SRC, 'utf8');
  const ot = src.slice(src.indexOf('ot: ['), src.indexOf(']', src.indexOf('ot: [')));
  return [...ot.matchAll(/\{key:'([0-9A-Z]{3})',\s*name:'[^']+',\s*ch:(\d+)\}/g)].map((m) => ({ key: m[1], ch: Number(m[2]) }));
}
const USFX_BOOK = { NAM: 'NAH' };

/* USFX → { 書: { 章: { 節: 本文 } } }（範囲の節 id「9-10」は文字数を均等に分ける前提で { range: [9,10] } として持つ） */
function parseUsfx(s) {
  const out = {};
  const re = /<book id="([A-Z0-9]+)">([\s\S]*?)(?=<book id=|<\/usfx>|$)/g;
  let m;
  while ((m = re.exec(s))) {
    const b = USFX_BOOK[m[1]] || m[1];
    const body = m[2]
      .replace(/<f\b[^>]*>[\s\S]*?<\/f>/g, '')
      .replace(/<x\b[^>]*>[\s\S]*?<\/x>/g, '')
      .replace(/<vp\b[^>]*>[\s\S]*?<\/vp>/g, '')
      .replace(/<cp\b[^>]*>[\s\S]*?<\/cp>/g, '')
      .replace(/<(h|toc|id|d|cl)\b[^>]*>[\s\S]*?<\/\1>/g, '');
    const bk = out[b] = {};
    let ch = null, v = null;
    const tk = /<c id="(\d+)"\s*\/>|<v id="([^"]+)"\s*\/>|<ve\s*\/>|<[^>]*>|([^<]+)/g;
    let t;
    while ((t = tk.exec(body))) {
      if (t[1]) { ch = t[1]; bk[ch] = bk[ch] || {}; v = null; }
      else if (t[2] && ch) { v = t[2]; bk[ch][v] = ''; }
      else if (/^<ve\s*\/>$/.test(t[0])) v = null;
      else if (t[3] != null && v != null) bk[ch][v] += t[3];
    }
  }
  return out;
}
const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/* 章の { 節id: 本文 } → { 節: 文字数 }。範囲の id は合計を均等に割り（余りは前から1ずつ）、どの節も1以上にする */
function countChapter(CD, verses) {
  const c = {};
  for (const [id, text] of Object.entries(verses)) {
    const n = CD.countChars(unescapeXml(text));
    const r = id.match(/^(\d+)-(\d+)$/);
    if (r) {
      const a = Number(r[1]), b = Number(r[2]), k = b - a + 1;
      for (let x = 0; x < k; x++) c[String(a + x)] = Math.max(1, Math.floor(n / k) + (x < n % k ? 1 : 0));
    } else if (/^\d+$/.test(id)) {
      if (n > 0) c[String(Number(id))] = n;
    }
  }
  return sortObj(c);
}
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => Number(a[0]) - Number(b[0])));

function buildJA(CD, books) {
  const res = {};
  for (const b of books) {
    const chapters = {};
    for (let ch = 1; ch <= b.ch; ch++) {
      const f = path.join(JA_DIR, b.key, `${ch}.json`);
      if (!fs.existsSync(f)) continue;
      const d = JSON.parse(fs.readFileSync(f, 'utf8'));
      chapters[String(ch)] = countChapter(CD, d.verses || {});
    }
    res[b.key] = { code: 'JA1955', book: b.key, chapters };
  }
  return res;
}
function buildWEB(CD, books, usfxText) {
  const U = parseUsfx(usfxText);
  const res = {};
  for (const b of books) {
    const src = U[b.key];
    if (!src) throw new Error(`USFX に ${b.key} がありません`);
    const chapters = {};
    for (const ch of Object.keys(src).sort((x, y) => Number(x) - Number(y))) chapters[ch] = countChapter(CD, src[ch]);
    res[b.key] = { code: 'WEB', book: b.key, chapters };
  }
  return res;
}
/* 1章＝1行の JSON（差分が読めるように） */
function fmt(o) {
  const lines = Object.entries(o.chapters).map(([ch, vs]) => `    ${JSON.stringify(ch)}: ${JSON.stringify(vs)}`);
  return `{\n  "code": ${JSON.stringify(o.code)},\n  "book": ${JSON.stringify(o.book)},\n  "chapters": {\n${lines.join(',\n')}\n  }\n}\n`;
}
const RULE = 'CompareData.countChars（public/app/compare/compare-data.js）：1文字ずつ NFKC にし、空白（改行を含む）・双方向の制御文字・引用符と括弧（「」『』"“”\'‘’()（）[]）を数えない。句読点を含むそれ以外は1文字＝1。正本は docs/development/comparison-view-phase-a.md';
function metaFor(books, web, prev) {
  return {
    purpose: '/prep の比較画面の経路C（bible.com の共有）の割り振り、段階2の物差し（旧約分、キュー #595）。節ごとの文字数だけで、本文は含まない',
    rule: RULE,
    books: books.map((b) => b.key),
    sources: {
      JA1955: { from: 'public/translations/JA1955（リポジトリ内の口語訳1955。新約の物差しと同じ本文）' },
      WEB: web || (prev && prev.sources && prev.sources.WEB) || null,
    },
  };
}
const fmtMeta = (m) => JSON.stringify(m, null, 2) + '\n';

function argVal(name) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; }

function selftest(CD) {
  let fail = 0;
  const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(a)} want ${JSON.stringify(b)}`}`); };
  const sample = '<usfx><book id="NAM"><id id="NAM">WEB\n</id><h>Nahum\n</h><c id="1"/><d>A title\n</d><p><v id="1"/>In the <wj>beginning</wj>,<f caller="+">note text</f> God “said”.\n<ve/><v id="2"/>A &amp; B<x caller="-">Gen 1:1</x>.\n<qs>Selah.</qs>\n<ve/></p><c id="2"/><p><v id="3-4"/>abcdefg\n<ve/></p></book><book id="GEN"><c id="1"/><v id="1"/>x<ve/></book></usfx>';
  const U = parseUsfx(sample);
  eq('NAM→NAH', Object.keys(U), ['NAH', 'GEN']);
  eq('表題・脚注・相互参照を除く', U.NAH['1']['1'].replace(/\s+/g, ' ').trim(), 'In the beginning, God “said”.');
  eq('Selah は節の中なので数える', /Selah/.test(U.NAH['1']['2']), true);
  eq('数え方：句読点は数え、空白・引用符は数えない', CD.countChars('In the beginning, God “said”.'), 'Inthebeginning,Godsaid.'.length);
  eq('数え方：日本語の括弧と空白', CD.countChars('神は「光あれ」と 言われた。'), 11);
  eq('&amp; は & 1文字', countChapter(CD, U.NAH['1'])['2'], CD.countChars('A & B.Selah.'));
  eq('範囲の節は均等に分ける', countChapter(CD, U.NAH['2']), { 3: 4, 4: 3 });
  console.log(fail ? `selftest: ${fail} FAIL` : 'selftest: ALL PASS');
  return fail === 0;
}

function main() {
  const CD = loadCD();
  if (process.argv.includes('--selftest')) process.exit(selftest(CD) ? 0 : 1);
  const books = otBooks();
  if (books.length !== 39) throw new Error(`旧約の書が39ではありません（${books.length}）`);
  const check = process.argv.includes('--check');
  const usfxPath = argVal('--web-usfx');
  const metaPath = path.join(OUT_DIR, 'meta.json');
  const prevMeta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null;

  const ja = buildJA(CD, books);
  let web = null, webSrc = null;
  if (usfxPath) {
    const buf = fs.readFileSync(usfxPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    web = buildWEB(CD, books, buf.toString('utf8'));
    webSrc = {
      from: 'World English Bible（Public Domain）の USFX。配布元 eBible.org',
      obtained: 'github.com/seven1m/open-bibles の eng-web.usfx.xml',
      commit: argVal('--web-commit') || (prevMeta && prevMeta.sources && prevMeta.sources.WEB && prevMeta.sources.WEB.commit) || null,
      sha256,
      note: '本文はリポジトリに入れない。物差し用なので、アプリ収録の WEB 新約（eBible.org engwebp）との句読点などの改訂差は問わない',
    };
  }

  const files = {};
  for (const b of books) files[`JA1955/${b.key}.json`] = fmt(ja[b.key]);
  if (web) for (const b of books) files[`WEB/${b.key}.json`] = fmt(web[b.key]);
  const meta = metaFor(books, webSrc, prevMeta);
  files['meta.json'] = fmtMeta(meta);

  if (check) {
    let bad = 0;
    for (const [rel, text] of Object.entries(files)) {
      const f = path.join(OUT_DIR, rel);
      const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
      if (rel === 'meta.json' && !web) {
        /* WEB を生成し直していないときは、WEB 欄以外の一致と WEB 欄の記録の有無だけを見る */
        const c = cur ? JSON.parse(cur) : null;
        const ok = c && JSON.stringify(Object.assign({}, c, { sources: Object.assign({}, c.sources, { WEB: null }) })) === JSON.stringify(Object.assign({}, meta, { sources: Object.assign({}, meta.sources, { WEB: null }) }))
          && c.sources && c.sources.WEB && /^[0-9a-f]{64}$/.test(c.sources.WEB.sha256 || '');
        if (!ok) { bad++; console.log(`DIFF ${rel}`); }
        continue;
      }
      if (cur !== text) { bad++; console.log(`DIFF ${rel}`); }
    }
    if (!web) {
      for (const b of books) {
        const f = path.join(OUT_DIR, 'WEB', `${b.key}.json`);
        let ok = false;
        try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); ok = d.code === 'WEB' && d.book === b.key && Object.keys(d.chapters).length > 0; } catch (_) { ok = false; }
        if (!ok) { bad++; console.log(`BAD  WEB/${b.key}.json`); }
      }
      console.log('（WEB は --web-usfx が無いので形と記録だけ確かめた）');
    }
    console.log(bad ? `check: ${bad} 件の不一致` : 'check: OK');
    process.exit(bad ? 1 : 0);
  }
  for (const [rel, text] of Object.entries(files)) {
    const f = path.join(OUT_DIR, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
  const nv = (set) => Object.values(set).reduce((a, o) => a + Object.values(o.chapters).reduce((x, c) => x + Object.keys(c).length, 0), 0);
  console.log(`JA1955: ${books.length}書 ${nv(ja)}節`);
  if (web) console.log(`WEB: ${books.length}書 ${nv(web)}節`);
  else console.log('WEB: 生成していない（--web-usfx が無い）');
}
main();
