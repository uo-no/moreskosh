#!/usr/bin/env node
/**
 * verify-prep-landing.cjs — FishGate 入口ページ（/prep）と /fish-gate 転送の確認（キュー #642）
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   - /prep・/prep/ で入口ページが出る（読書画面に落ちない）。核の説明文が一字一句一致。価格・学生無料・「読むことと検索は無料のまま」。
 *   - CTA は /prep/dashboard。noindex なし。canonical と sitemap-core.xml の /prep が一致。
 *   - 色は無彩色のみ（BibleGreen の緑を持ち込まない）。BibleGreen の名称・読書画面へのリンクなし。
 *   - /fish-gate・/fish-gate/ は 301 で /prep。
 *   - 既存の書き換え（/prep/dashboard・箇所URL・/prep/sw.js・/privacy・/terms・/pdf・/search・/* フォールバック）が壊れていない。
 *   - PC 幅とスマホ幅で横にはみ出さない。
 *   - #650（方向性 v2）：フッターに /tokushoho、ボタン（/prep/dashboard へのリンク）は1つだけ、「AI が聖書を翻訳することはありません。」を明記、
 *     prefers-reduced-motion: reduce では動きを付けない（.fg-motion なし・全要素が不透明度1）、動きありでもスクロールすれば全部見える。
 * 使い方: node tests/browser/verify-prep-landing.cjs [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

const CORE = '魚の門は、都に糧が運び込まれる門でした。FishGate は、説教の材料が入ってくる場所です。原語と訳を見比べ、必要なものを集め、原稿へ運ぶ。書く場所ではなく、備える門です。';
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 転送を追わずに1回だけ取る */
const raw = (base, p) => new Promise((resolve, reject) => {
  http.get(base + p, (res) => { res.setEncoding('utf8'); let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, headers: res.headers, body: b })); }).on('error', reject);
});

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    /* ── 配信（_redirects） ── */
    for (const p of ['/prep', '/prep/']) {
      const r = await raw(base, p);
      check(`A ${p} が入口ページ（prep-page.html）を 200 で返す`, r.status === 200 && r.body.includes('<title>FishGate ― 語るに備える、その側に。｜魚の門</title>'), `status=${r.status}`);
    }
    for (const p of ['/fish-gate', '/fish-gate/']) {
      const r = await raw(base, p);
      check(`B ${p} が 301 で /prep へ`, r.status === 301 && r.location === '/prep', `status=${r.status} location=${r.location}`);
    }
    const sw = await raw(base, '/prep/sw.js');
    check('C /prep/sw.js は従来どおり JS で配信', sw.status === 200 && /javascript/.test(sw.headers['content-type'] || '') && sw.body === fs.readFileSync(path.join(PUB, 'prep/sw.js'), 'utf8'));
    const keep = [['/prep/dashboard', 'prep-dashboard.html'], ['/prep/jhn/1', 'prep-workbench.html'], ['/privacy', 'privacy-page.html'], ['/terms', 'terms-page.html'], ['/pdf', 'pdf-page.html'], ['/search', 'search-tool.html'], ['/mat/5', 'index.html']];
    for (const [p, f] of keep) {
      const r = await raw(base, p);
      check(`D 既存の書き換え ${p} → ${f}`, r.status === 200 && r.body === fs.readFileSync(path.join(PUB, f), 'utf8'), `status=${r.status}`);
    }

    /* ── 中身 ── */
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(base + '/prep', { waitUntil: 'networkidle' });
    const info = await page.evaluate(() => ({
      h1: document.querySelector('h1')?.textContent.trim(),
      core: document.querySelector('.fg-core')?.textContent,
      copy: document.querySelector('.fg-copy')?.textContent,
      text: document.body.innerText,
      canonical: document.querySelector('link[rel=canonical]')?.href,
      robots: document.querySelector('meta[name=robots]')?.content || null,
      ctas: [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')),
      btns: document.querySelectorAll('a.fg-btn, button').length,
    }));
    check('E 見出しは FishGate、コピー「語るに備える、その側に。」、魚の門と英語の行を併記。副題「説教の備え」と旧英語の行は無い（#651）', info.h1 === 'FishGate' && info.copy === '語るに備える、その側に。' && info.text.includes('魚の門') && info.text.includes('Beside you as you prepare to preach.') && !info.text.includes('説教の備え') && !info.text.includes('sermon prep, beside your desk'), info.h1 + ' / ' + info.copy);
    check('F 核の説明文が一字一句一致', info.core === CORE, info.core);
    check('G 価格（月 ¥1,000・年 ¥9,800）', info.text.includes('¥1,000') && info.text.includes('¥9,800'));
    check('H 学生は無料・登録が必要・申告3項目', info.text.includes('無料（登録が必要です）') && ['学校名', '学年', '卒業年月'].every((w) => info.text.includes(w)));
    check('I 「読むことと検索は無料のまま」を明記', info.text.includes('読むことと検索は無料のまま'));
    check('J CTA は /prep/dashboard。旧 /prep/compare への参照なし', info.ctas.includes('/prep/dashboard') && !info.ctas.some((h) => /compare/.test(h || '')), info.ctas.join(' '));
    check('K フッターに /privacy・/terms・/tokushoho（#650）', info.ctas.includes('/privacy') && info.ctas.includes('/terms') && info.ctas.includes('/tokushoho'));
    check('K2 ボタンは1つ（/prep/dashboard へのリンクは1本だけ）', info.ctas.filter((h) => h === '/prep/dashboard').length === 1 && info.btns === 1, info.ctas.join(' '));
    check('K3 「AI が聖書を翻訳することはありません。」を明記', info.text.includes('AI が聖書を翻訳することはありません。'));
    check('L noindex なし（meta robots・X-Robots-Tag とも）', info.robots === null && !(await raw(base, '/prep')).headers['x-robots-tag']);
    const sitemap = fs.readFileSync(path.join(PUB, 'sitemap-core.xml'), 'utf8');
    check('M canonical と sitemap-core.xml の /prep が一致', info.canonical === 'https://moreskosh.com/prep' && sitemap.includes('<loc>https://moreskosh.com/prep</loc>'));
    check('N BibleGreen の名称・読書画面へのリンクを置かない', !/BibleGreen|moreSkosh/.test(info.text) && !info.ctas.includes('/'));
    /* 無彩色のみ：見えている要素の文字色・背景色・枠線色に彩度のある色がない */
    const chroma = await page.evaluate(() => {
      const bad = [];
      const sat = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return false; const [r, g, b, a] = m[1].split(',').map((x) => parseFloat(x)); if (a === 0) return false; return Math.max(r, g, b) - Math.min(r, g, b) > 6; };
      for (const el of [document.documentElement, ...document.querySelectorAll('body, body *')]) {
        const cs = getComputedStyle(el);
        for (const k of ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor', 'borderBottomColor']) if (sat(cs[k])) bad.push(`${el.tagName}.${el.className} ${k}=${cs[k]}`);
      }
      return bad;
    });
    check('O 色は無彩色のみ（緑のアクセントを持ち込まない）', chroma.length === 0, chroma.slice(0, 5).join(' ／ '));
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('P 背景は白', bg === 'rgb(255, 255, 255)', bg);
    check('Q コンソールエラーなし', errs.length === 0, errs.join(' ／ '));

    /* ── 幅 ── */
    for (const [label, w, h] of [['PC', 1280, 900], ['スマホ', 375, 812]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(base + '/prep', { waitUntil: 'networkidle' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`R ${label}幅（${w}px）で横にはみ出さない`, over <= 0, `はみ出し=${over}px`);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `prep-landing-${w}.png`), fullPage: true }); }
    }

    /* ── 動き（#650）：reduce では付けない。動きありでもスクロールすれば全部現れる ── */
    for (const rm of ['reduce', 'no-preference']) {
      const mp = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: rm });
      await mp.goto(base + '/prep', { waitUntil: 'networkidle' });
      if (rm === 'no-preference') {
        const H = await mp.evaluate(() => document.body.scrollHeight);
        for (let y = 0; y < H; y += 300) { await mp.evaluate((v) => window.scrollTo(0, v), y); await mp.waitForTimeout(40); }
        await mp.waitForTimeout(1600);
      }
      const st = await mp.evaluate(() => ({ motion: document.documentElement.classList.contains('fg-motion'), hidden: [...document.querySelectorAll('.fg-r, .fg-stage')].filter((e) => getComputedStyle(e).opacity !== '1').length, anim: getComputedStyle(document.querySelector('.fg-bgword span')).animationName }));
      if (rm === 'reduce') check('T prefers-reduced-motion: reduce では動きを付けない', !st.motion && st.hidden === 0 && st.anim === 'none', JSON.stringify(st));
      else check('U 動きありでもスクロールすれば全部見える', st.motion && st.hidden === 0, JSON.stringify(st));
      await mp.close();
    }

    /* /fish-gate をブラウザで開くと /prep の入口ページに着く */
    await page.goto(base + '/fish-gate', { waitUntil: 'networkidle' });
    check('S ブラウザで /fish-gate を開くと /prep の入口ページに着く', new URL(page.url()).pathname === '/prep' && (await page.title()) === 'FishGate ― 語るに備える、その側に。｜魚の門', page.url());
  } finally {
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
