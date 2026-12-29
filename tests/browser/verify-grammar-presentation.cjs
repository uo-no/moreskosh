#!/usr/bin/env node
/**
 * verify-grammar-presentation.cjs — 提示の形（キュー #574）：/prep の語の詳細「構文の候補」のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（tests/browser/lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 * 仕様 docs/development/grammar-presentation/spec.md §8 の検証方法に対応する。
 *   A. 軸データ：grammar-axes.json が生成スクリプトの再生成と一致し、軸テキストが正本（axis-texts.md）と一字一句一致（--check・--selftest）
 *   B. 型→判断ポイント：6点それぞれの型が立つ語で、その点の軸だけが出る（ROM 1 の実データ）。複数の点に当たる語では両方が出る
 *   C. 対応のない型だけの語（所有属格だけ・ἵνα 自体＝従属接続（目的））では一覧と Wallace 参照だけで軸は出ない
 *   D. 候補ゼロの語では節そのものが出ない（語の詳細は従来どおり）
 *   E. 確度の数字が画面のどこにも出ない。「確定した用法ではありません」の注記がある
 *   F. 候補の一覧は構文パターンの分布の候補層と同じ候補（同じエンジン・同じ表示基準を独立に再判定して照合）、
 *      並びは確度の高い順・同点はレジストリの優先度順、名前はレジストリの label_ja、Wallace 参照はレジストリの wallace_ref
 *   G. ROM 1:1-7 の全トークンで、節の有無・候補・軸が独立に組み立てた期待値と一致
 *   H. 画面に出た軸テキストがデータ（＝正本）と一字一句一致
 *   I. 既定の表示ではレジストリ・軸データを取得しない（カードを開いたときだけ）。取得先は既存の静的データだけ。エラーなし
 *   J. モバイル幅（390px）：本文で語を押して辞書のレーンへ移ると、開いたカードに節が出る
 *
 * 実行：node tests/browser/verify-grammar-presentation.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
const { signInBrowser, COLLECTED_READ, HIGHLIGHTS_READ, LOOKUPS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK } = require('./lib/account-session.cjs');   /* /prep はログインが必要（#588） */
const { WD, openWord } = require('./lib/prep-word-detail.cjs');   /* #922：構文の候補は、語の詳細（「もう少し見る」）の中 */
const { serve, PUB, ROOT } = require('./lib/pdf-static-server.cjs');

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(PUB, rel), 'utf8'));
const ALLOWED = [/^\/prep\/[1-3]?[A-Z]{2,3}\/[0-9]+(?:\/[0-9]+(?:-[0-9]+){0,2})?\/?$/, COLLECTED_READ, HIGHLIGHTS_READ, LOOKUPS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK, /^\/prep\/sw\.js$/, /^\/(assets|core|app|css|bible_data|translations)\//, /^\/favicon\.svg$/, /^\/icons\/build-icon\.svg$/];

/* ───── 期待値（画面の実装を使わずに独立に組み立てる） ───── */
const rc = (f) => { const mod = { exports: {} }; vm.runInThisContext(`(function(module,exports,require){\n${fs.readFileSync(f, 'utf8')}\n})`, { filename: f })(mod, mod.exports, require); return mod.exports; };
const md = rc(path.join(PUB, 'assets/js/morph-decoder.js'));
global.decodeMorph = md.decodeMorph; global.entryPosCode = md.entryPosCode;
global.cleanText = vm.runInThisContext('(' + fs.readFileSync(path.join(PUB, 'app/ui/app-shell.js'), 'utf8').match(/function cleanText\(e\) \{[\s\S]*?\n\}/)[0] + ')');
const { SyntaxAnalyzer } = rc(path.join(PUB, 'core/syntax-analyzer.js'));
const REG = readJson('assets/data/syntax-registry.json');
const SA = new SyntaxAnalyzer(REG);
const AXES = readJson('assets/data/grammar-axes.json');
const { displayCandidates } = require(path.join(ROOT, 'scripts/build-syntax-patterns.cjs'));
const REGI = new Map();
(function walk(o) {
  if (Array.isArray(o)) return o.forEach(walk);
  if (!o || typeof o !== 'object') return;
  if (typeof o.id === 'string' && o.label_ja && !REGI.has(o.id)) REGI.set(o.id, o);
  for (const k of Object.keys(o)) if (k !== 'detection') walk(o[k]);
})(REG.categories);
/* 仕様 §5 の対応表（データとは別に、仕様の文面から書き起こしたもの） */
const SPEC_POINT = (id) => {
  if (['genitive.subjective', 'genitive.objective', 'genitive.plenary'].includes(id)) return 'genitive';
  if (id === 'verb.purpose_clause') return 'hina';
  if (id === 'participle.genitive_absolute' || /^participle\.adverbial_(attendant|manner|purpose_result|conditional|concessive|temporal|causal|means)$/.test(id)) return 'participle';
  if (id.startsWith('infinitive.')) return 'infinitive';
  if (id.startsWith('dative.')) return 'dative';
  if (/^verb\.(historical_present|imperfect_ingressive|imperative_customary|perfect_extensive|perfect_intensive|present_progressive|present_customary|imperfect_progressive|imperative_constative|imperative_ingressive)$/.test(id)) return 'tense';
  return null;
};
const chapterCache = new Map();
const chapter = (b, c) => { const k = `${b}/${c}`; if (!chapterCache.has(k)) chapterCache.set(k, readJson(`bible_data/nt/${b}/${c}.json`)); return chapterCache.get(k); };
function expected(vid) {
  const [b, c] = (() => { for (const k of ['ROM/1', 'ACT/1', 'MAT/11']) { const [bb, cc] = k.split('/'); if (chapter(bb, cc).some((t) => t.verseId === vid)) return [bb, cc]; } return [null, null]; })();
  const toks = chapter(b, c);
  const t = toks.find((x) => x.verseId === vid);
  const words = toks.filter((x) => Number(x.verse) === Number(t.verse));
  const q = [console.log, console.warn, console.info, console.debug];
  console.log = console.warn = console.info = console.debug = () => {};
  let o = null; try { o = SA.analyze({ target: t, tokens: words, targetIdx: words.indexOf(t) }); } catch (_) { o = null; } finally { [console.log, console.warn, console.info, console.debug] = q; }
  const pri = (x) => { const r = REGI.get(x.id); return r && Number.isFinite(r.priority) ? r.priority : Infinity; };
  const list = ((o && o.candidates) || []).filter((x) => x.confidence >= 0.6 && x.status !== 'stub' && !x.display_exempt && x.label_ja)
    .sort((a, z) => (z.confidence - a.confidence) || (pri(a) - pri(z)));
  const seen = new Set(); const ids = [];
  for (const x of list) { if (seen.has(x.label_ja)) continue; seen.add(x.label_ja); ids.push(x.id); }
  const axes = []; for (const id of ids) { const k = SPEC_POINT(id); if (k && !axes.includes(k)) axes.push(k); }
  return { t, ids, axes, lane: displayCandidates(o) };
}

(async () => {
  /* ───── A ───── */
  const run = (args) => { try { return execFileSync('node', [path.join(ROOT, 'scripts/build-grammar-axes.cjs'), ...args], { encoding: 'utf8' }); } catch (e) { return String(e.stdout || e.message); } };
  const chk = run(['--check']);
  check('A grammar-axes.json は再生成と一致し、軸テキストは正本と一字一句一致（--check）', chk.startsWith('PASS'), chk.trim());
  const st = run(['--selftest']);
  check('A 生成スクリプトの自己テスト（--selftest）', /PASS selftest/.test(st), st.trim().split('\n').pop());
  check('A 判断ポイントのキーは genitive／hina／participle／infinitive／dative／tense', AXES.points.map((p) => p.key).join(',') === 'genitive,hina,participle,infinitive,dative,tense', AXES.points.map((p) => p.key).join(','));
  {
    const ids = [...REGI.keys()];
    const bad = ids.filter((id) => { const k = (AXES.types[id] || Object.entries(AXES.prefixes).find(([p]) => id.startsWith(p))?.[1] || null); return k !== SPEC_POINT(id); });
    check('A 対応表（データ）が仕様 §5 とレジストリの全型で一致（conjunction.subordinating_purpose・所有属格・大完了は対象外）', !bad.length, bad.join(',') || `型 ${ids.length} 件で一致`);
  }

  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(sameTabEntries(await chromium.launch()));
  async function open(vp, url) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    page.errors = []; page.reqs = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    page.on('request', (r) => page.reqs.push(r.url().replace(base, '')));
    await page.goto(base + url);
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(300);
    return { ctx, page };
  }
  const settle = (page) => page.waitForFunction(() => !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(150));
  /* 語を選び、「もう少し見る」の先（語の詳細）の「構文の候補」の状態を読む */
  async function tapAndRead(page, vid) {
    await openWord(page, vid);
    return page.evaluate(([w, v]) => {
      const card = document.querySelector(`.cmp-card.is-open[data-vid="${v}"]`), pane = document.querySelector(w);
      const g = pane.querySelector('.cmp-gc');
      const all = (sel) => (g ? [...g.querySelectorAll(sel)] : []);
      return {
        shown: pane.querySelector('.cmp-body').dataset.v === v, inCard: !!card && !!card.querySelector('.cmp-gc'),
        visible: !!g && g.getClientRects().length > 0,
        head: g ? g.querySelector('.cmp-gc-h').textContent : '',
        note: g ? g.querySelector('.cmp-gc-note').textContent : '',
        ids: all('.cmp-gc-c').map((li) => li.dataset.id),
        labels: all('.cmp-gc-l').map((x) => x.textContent),
        refs: all('.cmp-gc-c').map((li) => (li.querySelector('.cmp-gc-ref') || {}).textContent || ''),
        axes: all('.cmp-gc-axis').map((a) => ({ key: a.dataset.axis, title: (a.querySelector('.cmp-gc-at') || {}).textContent, ps: [...a.querySelectorAll('.cmp-gc-ap')].map((p) => p.textContent), pre: getComputedStyle(a.querySelector('.cmp-gc-ap')).whiteSpace })),
        text: g ? g.textContent : '', paneText: pane.textContent,
      };
    }, [WD, vid]);
  }
  const axisOk = (r, keys) => JSON.stringify(r.axes.map((a) => a.key)) === JSON.stringify(keys);
  const listOk = (r, e) => JSON.stringify(r.ids) === JSON.stringify(e.ids)
    && r.labels.every((l, i) => l === REGI.get(r.ids[i]).label_ja)
    && r.refs.every((x, i) => x === (REGI.get(r.ids[i]).wallace_ref ? 'Wallace ' + REGI.get(r.ids[i]).wallace_ref : ''));
  const NUM_RE = /0\.\d|\d+\s*%|確度|confidence/i;

  /* ───── B〜F・H・I（ROM 1） ───── */
  {
    const { ctx, page } = await open({ width: 1400, height: 900 }, '/prep/ROM/1/1-18');
    check('I 既定の表示ではレジストリ・軸データを取得しない', !page.reqs.some((u) => /syntax-registry|grammar-axes/.test(u)), page.reqs.filter((u) => /syntax-registry|grammar-axes/.test(u)).join(' '));
    const SIX = [
      ['genitive', 'n45001001010', 'ROM 1:1 θεοῦ（主語的・目的語的属格）'],
      ['hina', 'n45001011007', 'ROM 1:11 μεταδῶ（目的節の接続法（ἵνα））'],
      ['participle', 'n45001018018', 'ROM 1:18 κατεχόντων（属格絶対分詞）'],
      ['infinitive', 'n45001011013', 'ROM 1:11 στηριχθῆναι（目的不定詞）'],
      ['dative', 'n45001004006', 'ROM 1:4 δυνάμει（基準与格）'],
      ['tense', 'n45001017012', 'ROM 1:17 γέγραπται（強意的完了）'],
    ];
    let first = true;
    for (const [key, vid, label] of SIX) {
      const e = expected(vid);
      const r = await tapAndRead(page, vid);
      if (first) { check('I 語の詳細を開いたときにレジストリと軸データを取得する', page.reqs.some((u) => /syntax-registry\.json/.test(u)) && page.reqs.some((u) => /grammar-axes\.json/.test(u)), ''); first = false; }
      const pt = AXES.points.find((p) => p.key === key);
      check(`B ${label} → 軸は「${pt.title}」だけ`, r.shown && !r.inCard && r.visible && axisOk(r, [key]) && JSON.stringify(e.axes) === JSON.stringify([key]), `軸=${r.axes.map((a) => a.key).join(',')} 期待=${e.axes.join(',')} 候補=${r.ids.join(',')}`);
      check(`F ${label} の候補の一覧・並び・名前・Wallace 参照`, listOk(r, e) && JSON.stringify([...r.ids].sort()) === JSON.stringify([...e.lane].sort()), `画面=${r.ids.join(',')} 期待=${e.ids.join(',')} 構文レーン=${e.lane.join(',')}`);
      const a = r.axes[0];
      check(`H ${label} の軸テキストがデータ（正本）と一字一句一致（段落内の改行を保つ）`, a && a.title === '判断軸：' + pt.title && JSON.stringify(a.ps) === JSON.stringify(pt.paragraphs) && a.pre === 'pre-line', a ? `段落 ${a.ps.length}/${pt.paragraphs.length}` : '軸なし');
      check(`E ${label}：見出し「構文の候補」と注記があり、確度の数字が無い`, r.head.startsWith('構文の候補') && r.note === 'ルール判定による候補です。確定した用法ではありません。' && !NUM_RE.test(r.text), `注記=${r.note}`);
    }
    /* C：対応のない型だけ */
    for (const [vid, label] of [['n45001001003', 'ROM 1:1 Χριστοῦ（所有属格だけ）']]) {
      const e = expected(vid); const r = await tapAndRead(page, vid);
      check(`C ${label} → 一覧と Wallace 参照だけで軸は出ない`, r.visible && r.ids.length > 0 && !r.axes.length && !e.axes.length && listOk(r, e), `候補=${r.ids.join(',')} 軸=${r.axes.length}`);
    }
    {
      const toks = chapter('ROM', '1');
      const hina = toks.find((t) => Number(t.verse) === 11 && t.lemma === 'ἵνα');
      const e = expected(hina.verseId); const r = await tapAndRead(page, hina.verseId);
      check(`C ROM 1:11 ἵνα 自体（${e.ids.join(',') || '候補なし'}）→ ἵνα の軸は出ない（従属接続（目的）は対応に含めない）`, !r.axes.some((a) => a.key === 'hina') && (e.ids.includes('conjunction.subordinating_purpose') ? r.visible : true) && JSON.stringify(r.ids) === JSON.stringify(e.ids), `候補=${r.ids.join(',')} 軸=${r.axes.map((a) => a.key).join(',')}`);
    }
    /* D：候補ゼロ */
    {
      const vid = 'n45001001005';
      const e = expected(vid); const r = await tapAndRead(page, vid);
      check('D ROM 1:1 κλητὸς（候補ゼロ）→ 節そのものが出ない（ほかの区画は出る）', r.shown && e.ids.length === 0 && !r.visible && /著者ごと/.test(r.paneText) && !/構文の候補/.test(r.paneText), r.paneText.slice(0, 60));
    }
    /* G：ROM 1:1-7 の全トークン */
    {
      const toks = chapter('ROM', '1').filter((t) => Number(t.verse) <= 7);
      const bad = []; let shown = 0, withAxis = 0;
      for (const t of toks) {
        const r = await tapAndRead(page, t.verseId);
        const e = expected(t.verseId);
        const ok = e.ids.length ? (r.visible && listOk(r, e) && axisOk(r, e.axes) && !NUM_RE.test(r.text)) : (r.shown && !r.visible);
        if (!ok) bad.push(`${t.verseId}(${t.text})`);
        if (e.ids.length) shown++; if (e.axes.length) withAxis++;
      }
      check(`G ROM 1:1-7 の全 ${toks.length} トークン：節の有無・候補・並び・軸が期待値と一致`, !bad.length, `不一致=${bad.join(',') || 'なし'} 節あり=${shown} 軸あり=${withAxis}`);
    }
    /* E：画面全体に確度の数字が出ない（構文の候補の節の中で） */
    const anyNum = await page.$$eval('.cmp-gc', (gs) => gs.filter((g) => /0\.\d|\d+\s*%|確度|confidence/i.test(g.textContent)).length);
    check('E 「構文の候補」の節のどこにも確度の数字・割合が無い', anyNum === 0, `該当=${anyNum}`);
    const bad = page.reqs.filter((u) => !ALLOWED.some((re) => re.test(u)));
    check('I 取得先は既存の静的データとページの部品だけ。ページのエラーなし', !bad.length && !page.errors.length, `取得外=${bad.join(' ')} エラー=${page.errors.join(' | ')}`);
    await ctx.close();
  }

  /* ───── B（複数の点に当たる語） ───── */
  for (const [url, vid, keys, label] of [
    ['/prep/act/1-8', 'n44001008004', ['participle', 'genitive'], 'ACT 1:8 ἐπελθόντος（属格絶対分詞＋主語的・目的語的属格）'],
    ['/prep/mat/11-17', 'n40011017001', ['dative', 'tense'], 'MAT 11:17 λέγουσιν（間接目的語与格＋歴史的現在）'],
  ]) {
    const { ctx, page } = await open({ width: 1400, height: 900 }, url);
    const e = expected(vid); const r = await tapAndRead(page, vid);
    const want = e.axes;
    check(`B ${label} → 当たる点の軸がそれぞれ1つずつ（${want.join('・')}）`, JSON.stringify([...want].sort()) === JSON.stringify([...keys].sort()) && axisOk(r, want) && listOk(r, e) && !page.errors.length, `軸=${r.axes.map((a) => a.key).join(',')} 候補=${r.ids.join(',')}`);
    await ctx.close();
  }

  /* ───── J：モバイル ───── */
  {
    const { ctx, page } = await open({ width: 390, height: 844 }, '/prep/ROM/1/1-7');
    const r = await tapAndRead(page, 'n45001001010');
    check('J モバイル幅：辞書で開いた語の「もう少し見る」の先に「構文の候補」と判断軸が出る', r.shown && r.visible && axisOk(r, ['genitive']) && !page.errors.length, `軸=${r.axes.map((a) => a.key).join(',')} エラー=${page.errors.join(' | ')}`);
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
