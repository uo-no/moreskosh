#!/usr/bin/env node
/**
 * verify-prep-landing.cjs — FishGate 入口ページ（/prep）と /fish-gate 転送の確認（キュー #642・#957）
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   A〜D：配信と既存の書き換え。
 *   そのあと：#957 の受け入れ条件。冒頭のコピー・説明は1文・4段・必須の4点・引用はスポルジョンだけ・価格なし・
 *   古い画面の語（「記録する」など）なし・画像は今の画面（PC の列表示とスマホ）・入口は増えていない・しないことの凍結文。
 *   PC 幅・スマホ幅で横にはみ出さない。reduce では動きを付けない。
 * 使い方: node tests/browser/verify-prep-landing.cjs [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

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
      check(`A ${p} が入口ページ（prep-page.html）を 200 で返す`, r.status === 200 && r.body.includes('<title>語るに備える、その側に。｜FishGate</title>'), `status=${r.status}`);
    }
    for (const p of ['/fish-gate', '/fish-gate/']) {
      const r = await raw(base, p);
      check(`B ${p} が 301 で /prep へ`, r.status === 301 && r.location === '/prep', `status=${r.status} location=${r.location}`);
    }
    const sw = await raw(base, '/prep/sw.js');
    check('C /prep/sw.js は従来どおり JS で配信', sw.status === 200 && /javascript/.test(sw.headers['content-type'] || '') && sw.body === fs.readFileSync(path.join(PUB, 'prep/sw.js'), 'utf8'));
    const keep = [['/prep/home', 'prep-dashboard.html'], ['/prep/jhn/1', 'prep-workbench.html'], ['/privacy', 'privacy-page.html'], ['/terms', 'terms-page.html'], ['/pdf', 'pdf-page.html'], ['/search', 'search-tool.html'], ['/mat/5', 'index.html']];
    for (const [p, f] of keep) {
      const r = await raw(base, p);
      check(`D 既存の書き換え ${p} → ${f}`, r.status === 200 && r.body === fs.readFileSync(path.join(PUB, f), 'utf8'), `status=${r.status}`);
    }

    /* ── 共有画像（OGP、#961）：2面にタグの一式があり、題・説明は面の title・description と同じ。画像は PNG・1200×630 ── */
    const OG = 'https://moreskosh.com/assets/ogp-fishgate.png';
    for (const p of ['/prep', '/prep/start']) {
      const h = (await raw(base, p)).body, one = (re) => { const m = h.match(new RegExp(re, 'g')) || []; return m.length === 1 ? new RegExp(re).exec(h)[1] : `(${m.length}個)`; };
      const og = (k) => one(`<meta property="og:${k}"\\s+content="([^"]*)">`), tw = (k) => one(`<meta name="twitter:${k}"\\s+content="([^"]*)">`);
      const title = one('<title>([^<]*)</title>'), desc = one('<meta name="description" content="([^"]*)">');
      const got = [og('type'), og('title'), og('description'), og('url'), og('site_name'), og('image'), og('image:width'), og('image:height'), og('image:alt'), tw('card'), tw('title'), tw('description'), tw('image')];
      check(`G ${p}：共有用のタグの一式`, JSON.stringify(got) === JSON.stringify(['website', title, desc, 'https://moreskosh.com' + p, 'FishGate', OG, '1200', '630', 'FishGate 語るに備える、その側に。', 'summary_large_image', title, desc, OG]) && desc.length > 10, JSON.stringify(got));
    }
    check('G /prep/start は noindex のまま', /<meta name="robots" content="noindex, nofollow">/.test((await raw(base, '/prep/start')).body));
    {
      /* 画像の本体は別に追加する。無いあいだは、この検査が失敗して知らせる */
      const f = path.join(PUB, 'assets/ogp-fishgate.png'), r = await raw(base, '/assets/ogp-fishgate.png'), b = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.alloc(24);
      check('G 共有画像 assets/ogp-fishgate.png は 200・PNG・1200×630', r.status === 200 && /image\/png/.test(r.headers['content-type']) && b.toString('latin1', 1, 4) === 'PNG' && b.readUInt32BE(16) === 1200 && b.readUInt32BE(20) === 630, `${r.status} ${b.readUInt32BE(16)}×${b.readUInt32BE(20)}`);
    }

    /* ── 中身 ── */
    const CORE = '普段使っている翻訳のそばで原文と語の意味を確かめ、気づきを原稿へ運ぶ、みことばを語る者のためのワークスペースです。';
    const STEPS = ['箇所を開く', '語と節を見る', '命題を自分の言葉で書く', '見たものから選んで書き出す'];
    const CITES = ['第六講', '第五講', '第五講', '第二十七講'].map((k) => `― スポルジョン『私の学生たちへの講義』${k}（本サイト訳）`);
    const STEP3_QUOTE = 'あなたの教えは、明瞭で、間違いようのないものでなければなりません。そのためには、まずあなた自身にとって明瞭でなければなりません。';
    const NEH = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/JA1955/NEH/3.json'), 'utf8')).verses['3'];
    const NOT = ['AIに聖書を訳させたり、解釈や霊的な答えを出させたりしません。', '読むことと検索は無料で、広告は入れません。', 'あなたの訳文・メモ・記録は、解約した後も持ち出せます。'];
    const IMGS = 'pc-columns.png,step-2.png,step-1.png,step-2.png,step-3.png,step-4.png';
    const LINKS = ['/prep/start', '/prep/start', '/about', '/privacy', '/terms', '/tokushoho', '/about-lxx'];
    for (const [label, viewport] of [['PC', { width: 1280, height: 900 }], ['スマホ', { width: 375, height: 667 }]]) {
      const page = await browser.newPage({ viewport });
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      await page.goto(base + '/prep', { waitUntil: 'networkidle' });
      for (const el of await page.$$('img[loading="lazy"]')) await el.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth), null, { timeout: 30000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const info = await page.evaluate(() => ({
        copy: document.querySelector('.fg-copy').textContent,
        core: document.querySelector('.fg-core').textContent,
        desc: document.querySelector('meta[name=description]').content,
        steps: [...document.querySelectorAll('.fg-step h2')].map((e) => e.textContent),
        stepText: [...document.querySelectorAll('.fg-step .fg-words div > p:first-child')].map((e) => e.textContent).join(' '),
        cites: [...document.querySelectorAll('.fg-sp figcaption')].map((e) => e.textContent),
        step3: [...document.querySelectorAll('.fg-step')[2].querySelectorAll('.fg-words > .fg-sp blockquote p')].map((e) => e.textContent),
        quotes: document.querySelectorAll('blockquote').length,
        neh: document.querySelector('.fg-quote p').textContent,
        not: [...document.querySelectorAll('.fg-not li')].map((e) => e.textContent),
        text: document.body.textContent,
        imgs: [...document.querySelectorAll('img')].map((i) => [i.getAttribute('src'), i.naturalWidth === Number(i.getAttribute('width')) && i.naturalHeight === Number(i.getAttribute('height')), !!i.alt]),
        links: [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')),
        btns: [...document.querySelectorAll('a.fg-btn')].map((a) => [a.textContent, a.getAttribute('href')]),
        buttons: document.querySelectorAll('button').length,
        firstBtnBottom: document.querySelector('a.fg-btn').getBoundingClientRect().bottom,
        have: [...document.querySelectorAll('.fg-nohave > div')].map((d) => [d.querySelector('b'), ...d.querySelectorAll('li')].map((x) => x.textContent).join('／')),
        free: document.querySelector('.fg-guide p:last-of-type').textContent,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        robots: !!document.querySelector('meta[name=robots]'),
        canonical: document.querySelector('link[rel=canonical]').href,
        oldSample: document.querySelectorAll('.fg-pcfit, .fg-win, .fg-cmp').length,
      }));
      const t = (s) => `${label}：${s}`;
      check(t('冒頭のコピーは「語るに備える、その側に。」'), info.copy === '語るに備える、その側に。', info.copy);
      check(t('説明は1文。meta description にも同じ文'), info.core === CORE && (info.core.match(/。/g) || []).length === 1 && info.desc.includes(CORE), info.core);
      check(t('流れは4段'), JSON.stringify(info.steps) === JSON.stringify(STEPS), JSON.stringify(info.steps));
      check(t('命題の欄・見たものが自動で残る・書き出し時に最後に選ぶ・ワークスペースごとに分かれる'), ['命題の欄', '自動で残ります', '最後に自分で選びます', 'ワークスペースごとに分かれます'].every((w) => info.stepText.includes(w)), info.stepText);
      check(t('引用はスポルジョンの4つだけ。マッカーサーは無い'), JSON.stringify(info.cites) === JSON.stringify(CITES) && info.quotes === 4 && !/マッカーサー|MacArthur/i.test(info.text));
      check(t('3段目の引用は凍結文そのまま（#963）'), JSON.stringify(info.step3) === JSON.stringify([STEP3_QUOTE]), JSON.stringify(info.step3));
      check(t('ネヘミヤ記 3:3 は口語訳の本文そのまま'), info.neh === NEH, info.neh);
      check(t('しないことの凍結文'), JSON.stringify(info.not) === JSON.stringify(NOT));
      check(t('価格・料金・購入の案内が無い'), !/[¥￥]|[0-9,]+円|料金|価格|月額|年額|プラン|購入/.test(info.text + info.desc));
      check(t('今の画面に無い入口・古い画面の語と再現画面が無い'), !/記録する|1節ずつ比較して読む|比べるもの/.test(info.text) && info.oldSample === 0);
      check(t('画像は PC の列表示とスマホ4画面。寸法の指定と一致し、代替文がある'), info.imgs.every((i) => i[1] && i[2]) && info.imgs.map((i) => i[0].split('/').pop()).join() === IMGS, JSON.stringify(info.imgs));
      check(t('ボタンは冒頭と最下部の2つで /prep/start。ほかのボタンは無い'), JSON.stringify(info.btns) === JSON.stringify([0, 1].map(() => ['あなただけのワークスペースをつくろう', '/prep/start'])) && info.buttons === 0);
      check(t('リンクは増えていない'), JSON.stringify(info.links) === JSON.stringify(LINKS), JSON.stringify(info.links));
      check(t('「置かないもの」と「まだないもの」を分けて示す。無料の案内の文（#961）'), JSON.stringify(info.have) === JSON.stringify(['置かないもの／注解書や辞典', 'まだないもの／旧約の語義と検索']) && info.free === '読むことと検索は、登録なしで無料です。これからも変わりません。', JSON.stringify([info.have, info.free]));
      check(t('冒頭のボタンは最初の一画面に入る'), info.firstBtnBottom <= viewport.height, String(info.firstBtnBottom));
      check(t('横にはみ出さない'), info.over <= 0, String(info.over));
      check(t('noindex なし・canonical は /prep'), !info.robots && info.canonical === 'https://moreskosh.com/prep');
      check(t('画面のエラーなし'), !errs.length, errs.join(' / '));
      if (SHOTS) {
        await page.evaluate(() => document.querySelectorAll('.fg-r').forEach((e) => e.classList.add('fg-on')));
        await page.waitForTimeout(1500);
        await page.screenshot({ path: path.join(SHOTS, `prep-lp-${label === 'PC' ? 'pc' : 'sp'}.png`), fullPage: true });
      }
      await page.close();
    }
    const rm = await browser.newPage({ reducedMotion: 'reduce' });
    await rm.goto(base + '/prep', { waitUntil: 'networkidle' });
    check('reduce では動きを付けない（全部が不透明度1）', await rm.evaluate(() => !document.documentElement.classList.contains('fg-motion') && [...document.querySelectorAll('.fg-r')].every((e) => getComputedStyle(e).opacity === '1')));
  } finally {
    await browser.close();
    srv.close();
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} PASS`);
  process.exit(failed ? 1 : 0);
})();
