#!/usr/bin/env node
/**
 * build-pattern-samples.cjs — 検索パターンごとの NGSD 小辞典サンプルを作る（キュー #418）
 *
 * 1. scripts/search-hits-harness.cjs で検索画面を実際に動かし、各 URL のヒット集合（新約分）を取り出す
 *    （--harness <json> で既存の取り出し結果を使うこともできる）
 * 2. ヒット集合を scripts/build-ngsd-pdf-sample.cjs --hits に渡して HTML・PDF を作る
 * 3. docs/samples/ngsd-pdf/patterns/hits.json に、パターンごとの URL・ヒット件数（トークン／見出し語）・ページ数を書く
 *
 * #419：ユーザー決定（2026-11-28）の反映。日本語は語義ラベル（全見出し語）への照合＋グロス補完、全語義の全文は見出し語が1つのときだけ、
 * 活用形は入力した形を太字、関係は語2 も項目、統語は確信度と条件の注記、Not は除外の単位の注記。
 *
 * 実行: node scripts/build-pattern-samples.cjs [--harness <json>] [--date 2026-11-28]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs/samples/ngsd-pdf/patterns');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const DATE = arg('--date', '2026-11-28');

/* パターンと代表クエリ。path は本番と同じ URL のパス（/ja/search/…）。allSenses は単一の見出し語に解決されるパターン（2・3・5） */
const PATTERNS = [
  { id: 'p1-japanese', no: '1', name: '日本語の単語検索（意味から引く）', q: 'いちじく', path: '/ja/search/' + encodeURIComponent('いちじく'), japanese: true },
  { id: 'p1b-japanese-rev', no: '1b', name: '日本語の単語検索：グロス一致 0 件・語義ラベルでだけ当たる例', q: '羊飼い', path: '/ja/search/' + encodeURIComponent('羊飼い'), japanese: true },
  { id: 'p2-lemma', no: '2', name: 'ギリシャ語の単語検索：見出し語', q: 'ἀφορίζω', path: '/ja/search/' + encodeURIComponent('ἀφορίζω'), allSenses: true },
  { id: 'p3-inflected', no: '3', name: 'ギリシャ語の単語検索：活用形（見出し語へ解決）', q: 'κλητοί', path: '/ja/search/' + encodeURIComponent('κλητοί'), allSenses: true },
  { id: 'p4-form-mode', no: '4', name: '形モード（表面形の完全一致・引用符）', q: '"κλητοί"', path: '/ja/search/' + encodeURIComponent('"κλητοί"') },
  { id: 'p5-strong', no: '5', name: 'ストロング番号検索', q: 'G1543', path: '/ja/search/G1543', allSenses: true },
  { id: 'p5b-strong-multi', no: '5b', name: 'ストロング番号検索：複数の見出し語にまたがる例', q: 'G4412', path: '/ja/search/G4412', allSenses: true },
  { id: 'p6-morph', no: '6', name: '形態検索（軸ごとの NOT を含む）', q: 'καλέω ＋ 時制＝アオリスト、法≠直説法', path: '/ja/search/' + encodeURIComponent('καλέω') + '?tense=A&mood=-I' },
  { id: 'p7a-relation', no: '7a', name: '関係タブ（2語の近接・フレーズ）', q: 'πίστις ἐλπίς', path: '/ja/search/' + encodeURIComponent('πίστις ἐλπίς') },
  { id: 'p7b-syntax', no: '7b', name: '統語タブ（構文タイプ：同族対格）', q: '構文タイプ：同族対格', path: '/ja/search?tab=syn&syntax_id=accusative.cognate' },
  { id: 'p8-not', no: '8', name: 'Not検索（語と語の除外）', q: 'κλητός − ἀπόστολος', path: '/ja/search/' + encodeURIComponent('κλητός') + '?excl=' + encodeURIComponent('κλητός:ἀπόστολος') },
];

const display = (p) => 'moreskosh.com' + decodeURIComponent(p);

let harness = arg('--harness', null);
if (!harness) {
  harness = path.join(OUTDIR, 'harness-raw.json');
  fs.mkdirSync(OUTDIR, { recursive: true });
  execFileSync('node', [path.join(__dirname, 'search-hits-harness.cjs'), harness, ...PATTERNS.map((p) => p.path)], { stdio: 'inherit' });
}
const raw = JSON.parse(fs.readFileSync(harness, 'utf8'));
const byUrl = new Map(raw.map((r) => [r.url, r]));
const senseMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/igsd/sense-map-gi.json'), 'utf8'));
const loose = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

fs.mkdirSync(OUTDIR, { recursive: true });
const igsdIndex = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/igsd/index.json'), 'utf8'));
const idxBy = new Map(igsdIndex.map((e) => [e.strong, e]));
const normForm = (s) => loose(s).replace(/ς/g, 'σ');
const pct = (c) => Math.round(Number(c) * 100);
const gk = (x) => `<span class="gk" lang="grc">${escH(x)}</span>`;
const escH = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const summary = [];
for (const p of PATTERNS) {
  const r = byUrl.get(p.path);
  if (!r || r.error) { console.error(`STOP: ${p.id} のヒット集合が無い（${r && r.error}）`); process.exit(2); }
  let gis = r.nt.map((h) => h.gi);
  const notes = [];
  const extra = {};
  /* 1：語義ラベル（NTSDB 全見出し語）への照合。日本語の検索語を含むラベルの語義（部分一致）。当たった語義を全文で先に並べる（#419） */
  let rev = [];
  if (p.japanese) {
    for (const e of igsdIndex) for (const s of e.senses) if (String(s.label).includes(p.q)) rev.push(`${e.strong}:${s.id}`);
    const revHeads = new Set(rev.map((x) => x.split(':')[0]));
    const gHeads = new Set(r.nt.map((h) => { const s = senseMap[String(h.gi)]; return s ? s.split(':')[0] : 'X:' + loose(h.lemma); }));
    const gOnly = [...gHeads].filter((k) => !revHeads.has(k)).length;
    extra.revSenses = rev;
    extra.revCount = { senses: rev.length, headwords: revHeads.size };
    notes.push(`日本語の検索語は、①語義ラベルへの照合（NTSDB の全 ${igsdIndex.length.toLocaleString('en-US')} 見出し語の語義ラベルに「${escH(p.q)}」を含む語義）と、②本文のグロスの部分一致、の両方で引いています。①で当たった語義（${rev.length} 語義・${revHeads.size} 見出し語）を全文で先に載せ、②のグロス部分一致でのみ当たった見出し語（${gOnly} 見出し語）は後ろに補完して、当たった語義を全文にしています。`);
    if (!r.nt.length) notes.push(`本文のグロス部分一致は 0 件です。語義ラベルへの照合で当たった見出し語の項目だけを載せています。本文のヒット（用例）ではないので、用例の行はありません。`);
  }
  /* 3：活用形。入力した形を冒頭の1行に、用例では入力した形そのものを太字に */
  if (r.formResolve) {
    const f = r.formResolve;
    extra.formLine = `${gk(f.form)} は ${gk(f.lemma)} の形です`;
    extra.boldGis = r.nt.filter((h) => normForm(h.text) === normForm(f.form)).map((h) => h.gi);
    notes.push(`用例の中で、入力した形（${gk(f.form)}）そのものを太字にしています。見出し語の他の形のヒットは点線の下線で示します。`);
  }
  /* 7a：関係。語2 のトークン（語1 のヒットの前後 dist 語の窓の中にあったもの）も語2 のヒットとして項目に立てる */
  if (r.rel) {
    const w2 = r.rel.w2Gis.filter((g) => !gis.includes(g));
    gis = [...new Set([...gis, ...r.rel.w2Gis])].sort((a, b) => a - b);
    extra.partnerGis = r.rel.w2Gis;
    extra.pairWords = [r.rel.word1, r.rel.word2];
    notes.push(`語2（${gk(r.rel.word2)}）は近接相手として当たった箇所です：語1（${gk(r.rel.word1)}）のヒットの前後 ${r.rel.dist} 語の窓（節・書をまたぐ）に入っていた語2 のトークンを、語2 のヒットとして項目に立てています（うち、連続フレーズ以外の近接でだけ当たったもの ${w2.length} 語）。連続フレーズの両トークンはどちらもヒットです。`);
    notes.push(`用例の印：太字＝その項目の語、点線の下線＝相手の語（語1の項目では語2、語2の項目では語1）。`);
  }
  /* 7b：統語。構文タイプは解析器の推定。確信度を用例ごとに出す */
  if (r.syn) {
    extra.conf = Object.fromEntries(r.nt.map((h) => [String(h.gi), pct(h.conf)]));
    notes.push(`構文タイプ（${escH(r.syn.label)}）は構文解析器の推定です：各トークンの第1候補がこのタイプで、確信度 ${pct(r.syn.confMin)}% 以上のものを載せています。確信度・書物の絞り込みは URL に含まれないため、既定の条件（確信度 ${pct(r.syn.confMin)}% 以上・全書物）で作りました。用例ごとに確信度を添えています。`);
  }
  /* 8：Not。除外の単位 */
  if (r.excl && r.excl.length) {
    const e = r.excl[0];
    notes.push(`除外は表面形の完全一致・節単位です：${gk(e.lemma)} を含む節のうち、${gk(e.word)} という表面形そのもの（アクセント込み）を含む節を除いています。`);
  }
  /* 見出し語数：NTSDB の割り当てがあれば割り当て元の見出し語、無ければ lemma。語義ラベル一致の見出し語も数える */
  const heads = new Set(gis.map((g) => { const h = r.nt.find((x) => x.gi === g); const s = senseMap[String(g)]; return s ? s.split(':')[0] : 'X:' + loose(h ? h.lemma : ''); }));
  for (const x of rev) heads.add(x.split(':')[0]);
  if (r.rel) for (const g of r.rel.w2Gis) { const s = senseMap[String(g)]; if (s) heads.add(s.split(':')[0]); }
  const hitsFile = path.join(OUTDIR, p.id + '.hits.json');
  const note = r.lxxCount ? `LXX のヒット ${r.lxxCount.toLocaleString('en-US')} 語は除く` : '';
  const urlShown = display(r.kind === 'search' ? (r.finalUrl || p.path) : p.path);
  fs.writeFileSync(hitsFile, JSON.stringify({ title: `「${p.q}」の検索から`, url: urlShown, note, allSenses: !!p.allSenses, ...extra, notes, gis }, null, 1) + '\n');
  let pages = 0, effAll = false;
  if (gis.length || rev.length) {
    const outBase = path.join(OUTDIR, p.id);
    const log = execFileSync('node', [path.join(__dirname, 'build-ngsd-pdf-sample.cjs'), '--hits', hitsFile, '--out', path.relative(ROOT, outBase), '--date', DATE], { cwd: ROOT }).toString();
    const m = /pages=(\d+)/.exec(log);
    pages = m ? Number(m[1]) : 0;
    if (/STOP/.test(log) || !m) { console.error(log); process.exit(2); }
    process.stdout.write(log.split('\n').filter((l) => /^(PDF|OVERFLOW|WARN)/.test(l)).map((l) => `  ${p.id}: ${l}`).join('\n') + '\n');
    effAll = !!p.allSenses && heads.size === 1;
  }
  summary.push({ no: p.no, id: p.id, name: p.name, query: p.q, url: urlShown, tokensNT: gis.length, headwords: heads.size, lxxExcluded: r.lxxCount || 0, pages, allSenses: effAll, revSenses: rev.length, formResolve: r.formResolve || null, rev: r.rev || null, syn: r.syn || null, rel: r.rel || null, excl: r.excl || null, morphSel: r.morphSel || null, morphNeg: r.morphNeg || null });
}
fs.writeFileSync(path.join(OUTDIR, 'hits.json'), JSON.stringify(summary, null, 1) + '\n');
console.log('\n| # | パターン | URL | 新約トークン | 見出し語 | LXX除外 | ページ |');
for (const s of summary) console.log(`| ${s.no} | ${s.name} | ${s.url} | ${s.tokensNT} | ${s.headwords} | ${s.lxxExcluded} | ${s.pages} |`);
