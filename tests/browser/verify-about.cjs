#!/usr/bin/env node
/**
 * verify-about.cjs — 「しないこと」宣言の掲載（キュー #688）のブラウザ検証
 *
 * 本番の _redirects・_headers（CSP）を再現して配信（lib/pdf-static-server.cjs）。確かめること：
 *   A. /about・/about/ が about-page.html を返す。title・description・canonical・noindex なし・sitemap-core.xml に /about
 *   B. /about の本文が全文版の凍結文（2026-12-16 確定）と一字一句一致する（下の FULL と、ブロックごとに比べる）
 *   C. /prep の締め（最終 CTA の後・フッターの前）に短い版の凍結文（下の SHORT）と「全文を読む」（/about）があり、
 *      料金・最終 CTA（/prep/start）・フッター（/privacy・/terms・/tokushoho）は従来どおり
 *   D. /account の未ログイン・ログイン中の両画面で、法務リンクの並びに「moreSkoshがしないこと」（/about）があり、遷移できる
 *   E. 幅390で /about・/prep が横にはみ出さない。画面のエラー・CSP の拒否なし
 *   スクリーンショット：SHOTS=<dir> を付けると、/about と /prep の該当部をデスクトップ幅・スマホ幅で保存する
 * 実行：node tests/browser/verify-about.cjs
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInContext } = require('./lib/account-session.cjs');

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 全文版（凍結文）：見出し・段落の順。改変しないこと */
const FULL = [
  'moreSkoshがしないこと',
  'moreSkoshは、できることを増やす前に、しないことを決めています。以下は、その線引きです。',
  '1. AIに、聖書の翻訳と解釈の答えを出させません。',
  '訳文の一語一語は解釈の判断であり、その判断は、名を明かした人間が引き受けます。表示する本文は、人の手で訳され、出典を確認できる既存の翻訳と、原典テキストだけです。聖書の言葉の引用は、生成ではなく取得です。確定したテキストからそのまま取り出します。',
  'AIは周辺の道具として使います。検索の補助、整列や索引づくりの下作業、辞書データの下書き、コードや画面、運用の道具立てです。ただし、出典を辿れる形で示せないものは出しません。流暢さが、正確さの代わりになることはありません。',
  '守るもの：翻訳の判断を引き受ける人間と、読む人が自分で確かめられる道筋です。',
  '2. LogosやAccordanceの代わりにはなりません。',
  '蔵書を持ちません。説教原稿を書くエディタを持ちません。注釈を束ねて売りません。欠けているのではなく、置いていないのです。すでに使っている道具と並べて開く、横の道具として作ります。',
  '守るもの：一つの道具にすべてを集める便利さではなく、「翻訳の向こう側へ」一タップで届くことです。',
  '3. 読むことと検索を、有料にしません。',
  '本文を読むことと、語を検索することは無料です。BibleGreen本体に広告もアフィリエイトも入れません。説教の備えのような作業場には料金をいただくことがありますが、読むことへの入口は閉じません。',
  '守るもの：読む時間そのものを、売り物や広告の場所にしないことです。',
  '4. 子ども向けの版や機能は作りません。',
  'moreSkoshは、大人の読みと働きのためのものです。子どもがデジタルに触れる必要はありません。',
  '守るもの：デジタルで置き換えなくてよいものを、置き換えないことです。',
  '5. あなたの仕事を囲い込みません。',
  'あなたの訳文、メモ、記録は、解約した後も持ち出せます。続ける理由が、持ち出せないことになってはいけません。自分の訳文はこの端末だけに保存し、アカウントには上げません。語カードとメモはアカウントに保存します。',
  '守るもの：作った人の手元に、自分の仕事が残ることです。',
];
/* 短い版（凍結文）：見出し＋本文の順。最後の「全文を読む」はリンク */
const SHORT = [
  'moreSkoshがしないこと',
  'moreSkoshは、できることを増やす前に、しないことを決めています。',
  'AIに聖書を訳させたり、解釈や霊的な答えを出させたりしません。表示するのは、出典を確認できる人間の訳文と原語です。',
  '読むことと検索は無料です。BibleGreen本体に広告は入れません。',
  '子ども向けの版や機能は作りません。',
  'あなたの訳文・メモ・記録は、解約した後も持ち出せます。自分の訳文は、この端末だけに保存します。',
  'しないことを決めるのは、読む人の判断と、自分の仕事を守るためです。',
  '全文を読む',
];
/* #733：/prep の短い版は、見出し＋3行＋全文リンクだけ（子ども向けの項目・理由の段落・前置きは LP から外した。全文側には残す） */
const SHORT_LP = [
  'moreSkoshがしないこと',
  'AIに聖書を訳させたり、解釈や霊的な答えを出させたりしません。',
  '読むことと検索は無料で、広告は入れません。',
  'あなたの訳文・メモ・記録は、解約した後も持ち出せます。',
  '全文を読む',
];
const blocks = (root) => [...root.querySelectorAll('h1, h2, p, li')].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
const firstDiff = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `#${i}：期待「${b[i]}」／実際「${a[i]}」`; return ''; };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : '';
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const watch = (page) => {
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) errs.push(m.text()); });
  };
  try {
    /* ── A・B：/about ── */
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
    const page = await ctx.newPage(); watch(page);
    const r1 = await page.goto(`${base}/about`);
    const r2 = await ctx.request.get(`${base}/about/`);
    const head = await page.evaluate(() => ({
      title: document.title,
      desc: (document.querySelector('meta[name=description]') || {}).content || '',
      canon: (document.querySelector('link[rel=canonical]') || {}).href || '',
      robots: (document.querySelector('meta[name=robots]') || {}).content || '',
      h1: document.querySelectorAll('h1').length,
    }));
    check('A /about・/about/ が配信される・h1 は1つ', r1.status() === 200 && r2.status() === 200 && head.h1 === 1 && (await r2.text()).includes('<title>moreSkoshがしないこと</title>'));
    check('A title「moreSkoshがしないこと」・description は短い版の冒頭一文', head.title === 'moreSkoshがしないこと' && head.desc === SHORT[1], `${head.title}／${head.desc}`);
    check('A canonical は https://moreskosh.com/about・noindex なし（meta・X-Robots-Tag）', head.canon === 'https://moreskosh.com/about' && !/noindex/i.test(head.robots) && !/noindex/i.test(r1.headers()['x-robots-tag'] || ''), head.canon);
    const core = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'sitemap-core.xml'), 'utf8');
    check('A sitemap-core.xml に https://moreskosh.com/about', /<loc>https:\/\/moreskosh\.com\/about<\/loc>/.test(core));
    const got = await page.$eval('main', (m) => { const b = [...m.querySelectorAll('h1, h2, p, li')].filter((e) => !e.closest('.lg-foot')); return b.map((e) => e.textContent.replace(/\s+/g, ' ').trim()); });
    check(`B /about の本文が全文版の凍結文と一字一句一致（${FULL.length} ブロック）`, JSON.stringify(got) === JSON.stringify(FULL), firstDiff(got, FULL));
    const keepStyled = await page.$$eval('p.lg-keep', (ps) => ps.length);
    check('B 「守るもの」の行は5つとも段落と区別される（.lg-keep）', keepStyled === 5);
    if (shots) {
      await page.screenshot({ path: path.join(shots, 'about-desktop.png'), fullPage: true });
    }
    await ctx.close();

    /* ── C：/prep の短い版 ── */
    const pc = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const pp = await pc.newPage(); watch(pp);
    await pp.goto(`${base}/prep`);
    const lp = await pp.evaluate(() => {
      const sec = document.querySelector('section.fg-not');
      if (!sec) return null;
      const cta = document.querySelector('section.fg-cta');
      const price = document.querySelector('section.fg-guide'); /* #694：料金欄は「現在のご案内」に替わった */
      const foot = document.querySelector('footer.fg-foot');
      const after = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
      return {
        blocks: [...sec.querySelectorAll('h2, p, li')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
        link: (sec.querySelector('a[href="/about"]') || {}).textContent || '',
        order: after(price, sec) && after(cta, sec) && after(sec, foot),
        ctaHref: (cta && cta.querySelector('a.fg-btn') || {}).getAttribute ? cta.querySelector('a.fg-btn').getAttribute('href') : '',
        foot: foot ? [...foot.querySelectorAll('a')].map((a) => a.getAttribute('href')) : [],
        imgs: sec.querySelectorAll('img, svg, picture').length,
      };
    });
    check('C /prep に短い版のブロックがある', !!lp);
    if (lp) {
      check(`C 短い版が凍結文と一字一句一致（${SHORT_LP.length} ブロック、末尾は「全文を読む」）`, JSON.stringify(lp.blocks) === JSON.stringify(SHORT_LP), firstDiff(lp.blocks, SHORT_LP));
      check('C 「全文を読む」は /about へのリンク', lp.link === '全文を読む');
      check('C 置き場所：現在のご案内・最終 CTA の後、フッターの前', lp.order);
      check('C 最終 CTA（/prep/start）・フッター（/privacy・/terms・/tokushoho）は従来どおり', lp.ctaHref === '/prep/start' && ['/privacy', '/terms', '/tokushoho'].every((h) => lp.foot.includes(h)), `${lp.ctaHref} ${lp.foot.join(' ')}`);
      check('C 画像・装飾の追加なし', lp.imgs === 0);
      if (shots) await pp.locator('section.fg-not').screenshot({ path: path.join(shots, 'prep-not-desktop.png') });
      await pp.click('section.fg-not a[href="/about"]');
      await pp.waitForLoadState('load');
      check('C 「全文を読む」で /about へ遷移する', new URL(pp.url()).pathname === '/about' && (await pp.title()) === 'moreSkoshがしないこと', pp.url());
    }
    await pc.close();

    /* ── D：/account の両画面 ── */
    const ac = await browser.newContext(); const ap = await ac.newPage(); watch(ap);
    await ap.goto(base + '/account');
    await ap.waitForSelector('#acct-signin:not([hidden])', { timeout: 10000 }).catch(() => {});
    const outLinks = await ap.$$eval('#acct-signin .acct-legal a', (as) => as.map((a) => [a.getAttribute('href'), a.textContent]));
    check('D /account（未ログイン）の法務リンクの並びに「moreSkoshがしないこと」（/about）', outLinks.some(([h, t]) => h === '/about' && t === 'moreSkoshがしないこと') && outLinks.some(([h]) => h === '/privacy'), JSON.stringify(outLinks));
    await ap.click('#acct-signin .acct-legal a[href="/about"]');
    await ap.waitForLoadState('load');
    check('D /account（未ログイン）から /about へ遷移する', new URL(ap.url()).pathname === '/about');
    await ac.close();
    const lc = await browser.newContext();
    await signInContext(lc);
    const lpg = await lc.newPage(); watch(lpg);
    await lpg.goto(base + '/account'); await lpg.waitForTimeout(1000);
    const inLinks = await lpg.$$eval('#acct-in > .acct-legal a', (as) => as.map((a) => [a.getAttribute('href'), a.textContent]));
    check('D /account（ログイン中）の法務リンクの並びに「moreSkoshがしないこと」（/about）', inLinks.some(([h, t]) => h === '/about' && t === 'moreSkoshがしないこと') && inLinks.some(([h]) => h === '/tokushoho'), JSON.stringify(inLinks));
    await lc.close();

    /* ── E：幅390 ── */
    for (const [slug, sel] of [['about', ''], ['prep', 'section.fg-not']]) {
      const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1, reducedMotion: 'reduce' });
      const mp = await m.newPage(); watch(mp);
      await mp.goto(`${base}/${slug}`);
      check(`E /${slug}：幅390でも横にはみ出さない`, !(await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
      if (shots) {
        if (sel) await mp.locator(sel).screenshot({ path: path.join(shots, `${slug}-not-mobile.png`) });
        else await mp.screenshot({ path: path.join(shots, `${slug}-mobile.png`), fullPage: true });
      }
      await m.close();
    }
    check('E 画面のエラーなし・CSP の拒否なし', errs.length === 0, errs.join(' / '));
  } finally { await browser.close(); srv.close(); }
  const f = results.filter((x) => !x).length;
  console.log(`\n${results.length - f}/${results.length} PASS`);
  process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
