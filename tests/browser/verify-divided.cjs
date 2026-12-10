#!/usr/bin/env node
/**
 * verify-divided.cjs — 判断が分かれる箇所の競合表示（キュー #488）の検証
 *
 * 1. データ：public/assets/data/igsd/divided.json が生成器（scripts/build-igsd-divided.cjs --check）と一致し、63 項目・91 トークン
 *    （#619 で複数割り振りの候補から外れて除いた3箇所＝G1024 語義3 HEB 2:7・2:9、G1907 語義3 PHP 2:16 は、#622 で語義3を候補に戻して
 *    復活。_meta.droppedByMulti は空。lemma ファイルの multi_assignments に restored: ["3"]）。
 *    各トークンの割り当て（sense-map-gi）が項目の語義と一致する（単一）か、項目の語義を候補に含む（複数割り振り）
 * 2. 単語ページ（静的、words/）：日本語の語ページだけに注記がある（63 語）。EN/ES/SV には無い。
 *    スポットチェック（ROM 3:25 の ἱλαστήριον・προτίθεμαι、1TH 4:4 の σκεῦος・κτάομαι、MAT 11:12 の βιαστής・ἁρπάζω・βιάζω）と、
 *    語義参照型の双方向（G1253：語義2 に「語義1…とも読める」、語義1 に「語義2に割り当て。こちらでも読める」）
 * 3. /pdf（ブラウザ）：箇所 ROM 3:25・1TH 4:4・MAT 11:12 の冊子に、該当する見出し語の数だけ「読みが分かれる」の行が出る。
 *    単語 G2435（代表例が ROM 3:25）に出て、G726（代表例が対象でない）には出ない。対象の無い箇所（ROM 1:1）には出ない
 * 4. 理由（キュー #491）：全 63 項目に reason.ja。語ページ（日本語のみ）では各語義の用例の並びで項目ごとに1回、競合の注記の直後に
 *    「理由：…」。/pdf では「読みが分かれる」の各行の直後に「理由」の行（同じ数）。G1383 のラベル・読みが「試み」にそろう
 *
 * 実行：node tests/browser/verify-divided.cjs [--shots <dir>]（--shots があればスクリーンショットを書く）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const WORDS = path.join(ROOT, 'words');
const args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let fail = 0;
const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) fail++; };
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/* ───────── 1. データ ───────── */
let genOk = true;
try { execFileSync('node', [path.join(ROOT, 'scripts/build-igsd-divided.cjs'), '--check'], { stdio: 'pipe' }); } catch (_) { genOk = false; }
ok(genOk, 'divided.json が生成器の出力と一致（--check）');
const DV = readJson(path.join(PUB, 'assets/data/igsd/divided.json'));
const vids = Object.keys(DV.tokens);
ok(DV.entries.length === 63, `項目数 63（実際 ${DV.entries.length}）`);
ok(vids.length === 91 && DV._meta.tokens === 91, `対象トークン 91（実際 ${vids.length}）`);
const dropped = (DV._meta.droppedByMulti && DV._meta.droppedByMulti.refs) || [];
ok(dropped.length === 0, `複数割り振りで外した箇所 0（#622 で復活。実際 ${dropped.length}${dropped.length ? '：' + dropped.map((x) => x.strong + ':' + x.sense + ' ' + x.ref).join('、') : ''}）`);
/* #622：復活した2項目は旧文言のまま、3トークンは語義3を候補に含み、restored: ["3"] の記録がある */
for (const [st, refs, vids3] of [['G1024', ['HEB 2:7', 'HEB 2:9'], ['n58002007003', 'n58002009003']], ['G1907', ['PHP 2:16'], ['n50002016003']]]) {
  const e = DV.entries.find((x) => x.strong === st && x.sense === '3');
  ok(!!e && JSON.stringify(e.refs) === JSON.stringify(refs) && JSON.stringify(e.tokens) === JSON.stringify(vids3), `#622 ${st} 語義3 が復活（${e ? e.refs.join('・') : 'なし'}）`);
  const lm = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/igsd/lemmas', st + '.json'), 'utf8'));
  ok(vids3.every((v) => lm.multi_assignments[v] && lm.multi_assignments[v].senses.includes('3') && JSON.stringify(lm.multi_assignments[v].restored) === '["3"]'), `#622 ${st} の ${vids3.join('・')} は語義3を候補に含み restored: ["3"]`);
}
ok(DV.entries.filter((e) => e.kind === 'sense').length === 3, '語義参照型 3（G1253・G4232・G5287）');
const sm = readJson(path.join(PUB, 'assets/data/igsd/sense-map-gi.json'));
const inSet = (v) => { const [st, ids] = String(sm[String(DV.tokens[v].gi)]).split(':'); return st === DV.tokens[v].strong && ids.split('|').includes(DV.tokens[v].sense); };
ok(vids.every(inSet), '全トークンの割り当て（sense-map-gi）が項目の語義と一致（複数割り振りは候補に含む）');
ok(DV.entries.every((e) => e.refs.every((r) => e.tokens.some((v) => DV.tokens[v].ref === r))), '全項目の全箇所に対象トークンがある');
/* #491 理由 */
ok(DV.entries.every((e) => e.reason && typeof e.reason.ja === 'string' && e.reason.ja.length > 20 && Object.keys(e.reason).join() === 'ja'), '全 63 項目に理由（reason.ja のみ）');
const R = (s, sid) => DV.entries.find((e) => e.strong === s && e.sense === sid).reason.ja;
ok(R('G2435', '2').startsWith('ἱλαστήριον は LXX では贖罪所（契約の箱の蓋）を指す語で、') && R('G2435', '2').endsWith('「宥めの供え物・手段」の読みを支える。'), 'G2435 語義2 の理由の文言');
const g1383 = DV.entries.find((e) => e.strong === 'G1383');
const idx1383 = readJson(path.join(PUB, 'assets/data/igsd/index.json')).find((e) => e.strong === 'G1383').senses.find((x) => String(x.id) === '1');
ok(g1383.label === '試み・試された真正さ' && idx1383.label === '試み・試された真正さ' && g1383.readings.map((r) => r.ja).join('／') === '試み／試された真正さ', `G1383 語義1 のラベル・読みが「試み」（${g1383.label}・${idx1383.label}・${g1383.readings.map((r) => r.ja).join('／')}）`);
/* PR #1129 追補：G1383 語義1 の定義文の『試み』、G1253 語義2 の理由の引用が語義1の実際のラベル */
const def1383 = readJson(path.join(PUB, 'assets/data/igsd/lemmas/G1383.json')).senses.find((x) => String(x.id) === '1').def;
ok(def1383 === '試すこと、試された真正さ。ペテロ第一1:7 を『試された真正さ』、ヤコブ1:3 を『試み』と読むか否かは決定しない。', `G1383 語義1 の定義文（${def1383}）`);
const lab1253 = readJson(path.join(PUB, 'assets/data/igsd/lemmas/G1253.json')).senses.find((x) => String(x.id) === '1').label;
ok(R('G1253', '2').includes(`語義1「${lab1253}」に近く`), `G1253 語義2 の理由の引用が語義1のラベル「${lab1253}」と一致`);

/* ───────── 2. 単語ページ ───────── */
const strongs = [...new Set(DV.entries.map((e) => e.strong))];
const page = (lang, s) => fs.readFileSync(path.join(WORDS, lang, 'word', s, 'index.html'), 'utf8');
ok(strongs.length === 63 && strongs.every((s) => page('ja', s).includes('sp-divided')), '日本語の語ページ 63 語すべてに注記');
ok(['en', 'es', 'sv'].every((l) => strongs.every((s) => !page(l, s).includes('sp-divided'))), 'EN/ES/SV の語ページには注記が無い');
/* 注記の無いはずの日本語の語ページ（ほかの語）に注記が無い（抜き取り） */
const others = fs.readdirSync(path.join(WORDS, 'ja', 'word')).filter((s) => !strongs.includes(s));
ok(others.every((s) => !page('ja', s).includes('sp-divided')), `対象外の日本語の語ページ ${others.length} 語に注記が無い`);
const exWith = (html, ref) => { // ref（例「ローマ 3:25」）の用例カードの注記
  const m = new RegExp(`<li><p class="sp-ref">${ref}</p>(?:(?!</li>).)*?<p class="sp-note sp-divided">([^<]*)</p>`, 'g');
  return [...html.matchAll(m)].map((x) => x[1]);
};
const SPOT = [
  ['G2435', 'ローマ 3:25', '（読みが分かれる：贖いの蓋／宥めの供え物・手段）'],
  ['G4388', 'ローマ 3:25', '（読みが分かれる：公に示した／前もって定めた）'],
  ['G4632', 'Ⅰテサロニケ 4:4', '（読みが分かれる（指す対象）：「自分の体」／「妻」）'],
  ['G2932', 'Ⅰテサロニケ 4:4', '（読みが分かれる：「自分のものとする（妻を得る）」／「制する（体を）」）'],
  ['G973', 'マタイ 11:12', '（読みが分かれる：「力ずくで奪う者」／「熱心に攻め入る者」）'],
  ['G726', 'マタイ 11:12', '（読みが分かれる：激しく奪う（否定的）／力をもって進む（肯定的））'],
  ['G971', 'マタイ 11:12', '（読みが分かれる：中動の読み／受動の読み）'],
  ['G1383', 'ヤコブ 1:3', '（読みが分かれる：試み／試された真正さ）'],
];
for (const [s, ref, want] of SPOT) { const got = exWith(page('ja', s), ref); ok(got.length === 1 && got[0] === want, `${s} ${ref}：${got.join(' | ') || '（なし）'}`); }
const g1253 = page('ja', 'G1253');
const got1253 = exWith(g1253, 'ローマ 14:1');
ok(got1253.length === 2 && got1253.includes('（語義1「見分け・識別」とも読める）') && got1253.includes('（語義2に割り当て。こちらでも読める）'), `G1253 ローマ 14:1 の双方向：${got1253.join(' | ')}`);
/* 件数（語義の (N)）は割り当てのまま：注記の数 = 対象トークンの節の数（読み型）＋ 語義参照型は2倍 */
const noteCount = strongs.reduce((n, s) => n + (page('ja', s).match(/sp-divided/g) || []).length, 0);
const wantNotes = DV.entries.reduce((n, e) => n + new Set(e.tokens.map((v) => DV.tokens[v].ref)).size * (e.kind === 'sense' ? 2 : 1), 0);
ok(noteCount === wantNotes, `日本語の語ページの注記の総数 ${noteCount}（期待 ${wantNotes}）`);
/* #491：理由は語義の用例の並びごとに項目1回（読み型は1、語義参照型は両側で2）。注記の直後に置く */
const reasonCount = strongs.reduce((n, s) => n + (page('ja', s).match(/class="sp-note sp-reason"/g) || []).length, 0);
const wantReasons = DV.entries.reduce((n, e) => n + (e.kind === 'sense' ? 2 : 1), 0);
ok(reasonCount === wantReasons, `日本語の語ページの理由の総数 ${reasonCount}（期待 ${wantReasons}）`);
ok(['en', 'es', 'sv'].every((l) => strongs.every((s) => !page(l, s).includes('sp-reason'))), 'EN/ES/SV の語ページには理由が無い');
const reasonsIn = (html) => [...html.matchAll(/<p class="sp-note sp-divided">[^<]*<\/p><p class="sp-note sp-reason">理由：([^<]*)<\/p>/g)].map((x) => x[1]);
const decode = (x) => x.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const allAfterNote = strongs.every((s) => { const h = page('ja', s); return reasonsIn(h).length === (h.match(/class="sp-note sp-reason"/g) || []).length; });
ok(allAfterNote, '理由はすべて競合の注記の直後');
for (const [s, sid] of [['G2435', '2'], ['G4388', '2'], ['G973', '1'], ['G726', '1'], ['G971', '1'], ['G1383', '1']]) {
  const got = reasonsIn(page('ja', s)).map(decode);
  ok(got.length === 1 && got[0] === R(s, sid), `${s} 語義${sid} の語ページの理由が凍結テキストと一致`);
}
const g1253r = reasonsIn(g1253).map(decode);
ok(g1253r.length === 2 && g1253r.every((x) => x === R('G1253', '2')), 'G1253（語義参照型）は両側に理由');

/* ───────── 3. /pdf（ブラウザ） ───────── */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.tsv': 'text/tab-separated-values; charset=utf-8', '.webmanifest': 'application/manifest+json' };
function serve() {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let base = PUB;
    if (/^\/(ja|en|es|sv)\/word\//.test(p)) base = WORDS; // 本番は _worker.js が中継
    if (p === '/pdf' || p === '/pdf/') p = '/pdf-page.html';
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(base, p);
    if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  const { chromium } = require('playwright');
  const srv = await serve();
  const origin = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 1400 } });
    const pg = await ctx.newPage();
    /* 語ページ（L4）：注記が用例カードの中に見えていること */
    for (const [s, ref] of [['G2435', 'ローマ 3:25'], ['G1253', 'ローマ 14:1']]) {
      await pg.goto(`${origin}/ja/word/${s}/`, { waitUntil: 'load' });
      const vis = await pg.evaluate((ref) => [...document.querySelectorAll('.sp-ex li')].filter((li) => li.querySelector('.sp-ref').textContent === ref)
        .map((li) => { const n = li.querySelector('.sp-divided'); return n ? { t: n.textContent, h: n.getBoundingClientRect().height } : null; }), ref);
      ok(vis.length >= 1 && vis.every((v) => v && v.h > 0), `語ページ ${s} の ${ref} の注記が表示される（${vis.map((v) => v && v.t).join(' | ')}）`);
      if (SHOTS) {
        const el = await pg.$(`.sp-divided`);
        await el.scrollIntoViewIfNeeded();
        const li = await el.evaluateHandle((n) => n.closest('ol > li'));
        await li.asElement().screenshot({ path: path.join(SHOTS, `word-${s}.png`) });
      }
    }
    /* /pdf：冊子のプレビュー（iframe の srcdoc）の中の「読みが分かれる」の行 */
    const pdfCases = [
      ['ROM 3:25', 'https://moreskosh.com/ja/ROM/3/25', ['贖いの蓋／宥めの供え物・手段', '公に示した／前もって定めた']],
      ['1TH 4:4', 'https://moreskosh.com/ja/1TH/4/4', ['（指す対象）「自分の体」／「妻」', '「自分のものとする（妻を得る）」／「制する（体を）」']],
      ['MAT 11:12', 'https://moreskosh.com/ja/MAT/11/12', ['「力ずくで奪う者」／「熱心に攻め入る者」', '激しく奪う（否定的）／力をもって進む（肯定的）', '中動の読み／受動の読み']],
      ['ROM 1:1', 'https://moreskosh.com/ja/ROM/1/1', []],
      ['単語 G2435', 'https://moreskosh.com/ja/word/G2435/', ['贖いの蓋／宥めの供え物・手段']],
      ['単語 G726', 'https://moreskosh.com/ja/word/G726/', []],
    ];
    for (const [label, url, want] of pdfCases) {
      await pg.goto(`${origin}/pdf?url=${encodeURIComponent(url)}`, { waitUntil: 'load' });
      await pg.waitForFunction(() => !!window.__pdfMetrics || !document.getElementById('pdf-error').hidden, null, { timeout: 180000, polling: 250 });
      await pg.waitForFunction(() => { const f = document.querySelector('iframe'); return f && f.contentDocument && f.contentDocument.querySelector('header.cv'); }, null, { timeout: 60000 });
      /* プレビュー（印刷と同じページ組）に出ている行。組版部品の出力（段組の HTML）とも数が一致すること */
      const { lines, flowN, pairs, flowR } = await pg.evaluate(() => {
        const doc = document.querySelector('iframe').contentDocument;
        const flow = (window.__pdfFlow && window.__pdfFlow()) || '';
        return {
          lines: [...doc.querySelectorAll('p.dv')].map((p) => p.textContent),
          flowN: flow.split('<p class="rl dv">').length - 1,
          flowR: flow.split('<p class="rl dvr">').length - 1,
          /* #491：理由の行（直前の「読みが分かれる」の行と対にする。ページの境目で分かれても文書順で並ぶ） */
          pairs: [...doc.querySelectorAll('p.dv, p.dvr')].map((p) => ({ dv: p.classList.contains('dv'), t: p.textContent })),
        };
      });
      ok(flowN === lines.length, `/pdf ${label}：段組の HTML の行数 ${flowN} = プレビューの行数 ${lines.length}`);
      const okAll = lines.length === want.length && want.every((w) => lines.some((l) => l.endsWith(w)));
      ok(okAll, `/pdf ${label}：${lines.join(' | ') || '（なし）'}`);
      /* #491：各「読みが分かれる」の直後に、その項目の理由（凍結テキスト）が1行 */
      const wantR = want.map((w) => { const e = DV.entries.find((x) => (x.axis ? `（${x.axis}）` : '') + (x.readings || []).map((r) => r.ja).join('／') === w); return e ? e.reason.ja : null; });
      const okR = flowR === lines.length && pairs.length === lines.length * 2 && pairs.every((p, i) => p.dv === (i % 2 === 0))
        && pairs.filter((p) => !p.dv).every((p) => p.t.startsWith('理由') && wantR.includes(p.t.slice(2)));
      ok(okR, `/pdf ${label}：理由の行 ${flowR}（${pairs.filter((p) => !p.dv).map((p) => p.t.slice(2, 22) + '…').join(' | ') || 'なし'}）`);
      if (SHOTS && lines.length) {
        const fr = await (await pg.$('iframe')).contentFrame();
        const el = await fr.$('p.dv');
        const art = await el.evaluateHandle((n) => n.closest('article.en'));
        await art.asElement().screenshot({ path: path.join(SHOTS, `pdf-${label.replace(/[^\w]+/g, '_')}.png`) });
      }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
