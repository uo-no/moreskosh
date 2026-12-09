#!/usr/bin/env node
/**
 * verify-legal-pages.cjs — プライバシーポリシーと利用規約の下書きページ（キュー #593）のブラウザ検証
 *
 * 本番の _redirects・_headers（CSP）を再現して配信（lib/pdf-static-server.cjs）。確かめること：
 *   1. /privacy・/terms が配信され（末尾スラッシュも）、CSP の拒否・画面のエラーが無い
 *   2. 「下書きで、運営者の確定を経て公開する」旨が見える・noindex・サイトマップに載せていない
 *   3. 決定事項がすべて盛り込まれている（保存の範囲・聖書本文を保存しない・書き出し3つ（テキスト・Word・全部の控え。#601）・即時の退会・3年無ログインと30日前の予告・学生の自己申告・有料化の時の扱い）
 *   4. 文面の数字が実装と一致する（枠2の200件＝Account.viewed.LIMIT、無活動30日＝Account.IDLE_LIMIT_MS）
 *   5. 実装していない機能（学生・有料化）は「予定」と明記している。要確認・要記入の印が残っている（確定は本人）
 *   6. /account の両方の画面（未ログイン・ログイン中）から2ページへ行ける。2ページは互いにリンクする
 *   7. 幅390でも横にはみ出さない
 * 実行：node tests/browser/verify-legal-pages.cjs
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve } = require('./lib/pdf-static-server.cjs');
const { signInContext } = require('./lib/account-session.cjs');

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  const texts = {};
  try {
    for (const slug of ['privacy', 'terms']) {
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errs.push(e.message));
      page.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) errs.push(m.text()); });
      const r1 = await page.goto(`${base}/${slug}`);
      texts[slug] = await page.innerText('main');
      const r2 = await ctx.request.get(`${base}/${slug}/`);
      const robots = await page.$eval('meta[name=robots]', (m) => m.content).catch(() => '');
      const draft = await page.innerText('#lg-draft');
      const todo = (await page.$$('.lg-todo')).length;
      check(`1 /${slug}：配信（末尾スラッシュも）・h1 は1つ`, r1.status() === 200 && r2.status() === 200 && (await page.$$('h1')).length === 1, await page.$eval('h1', (h) => h.textContent));
      check(`2 /${slug}：下書き・運営者の確定を経て公開する旨が見える／noindex`, /下書き/.test(draft) && /確定を経て公開/.test(draft) && /noindex/.test(robots));
      check(`5 /${slug}：要確認・要記入の印が残っている（確定は本人）`, todo >= 3, String(todo));
      await ctx.close();
      const m = await browser.newContext({ viewport: { width: 390, height: 900 } });
      const mp = await m.newPage();
      await mp.goto(`${base}/${slug}`);
      check(`7 /${slug}：幅390でも横にはみ出さない`, !(await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
      await m.close();
    }
    const P = texts.privacy; const T = texts.terms;
    const need = [/聖書の本文そのものは、利用者のデータとして保存しません/, /語カード/, /自分のメモ/, /自分の訳文/, /テキストで書き出す（\.txt）/, /Word で書き出す（\.docx）/, /全部の控えを書き出す/, /その場ですべて削除/, /復旧の期間は置かず|復旧の期間はなく/, /3年/, /30日前/, /自分で申告|自己申告/, /証明書類は求めません/, /読むことと検索は、無料のまま/, /書き出し専用/];
    const miss = need.filter((re) => !re.test(P + T)).map(String);
    check('3 書き出しの説明に形式名「Markdown」を出さない（#601：用途の名前で呼ぶ）', !/Markdown/.test(P + T));
    check('3 決定事項がすべて盛り込まれている（本文は保存しない・範囲・書き出し3つ（#601）・即時削除・3年と30日前の予告・学生の自己申告・有料化）', miss.length === 0, miss.join(' '));
    check('3 サービス説明は実態どおり（七十人訳を含めない）／預かる範囲は自動の記録（枠2）を含む書き方', !/七十人訳/.test(P + T) && /ギリシャ語新約聖書を原語に触れながら読むための、閲覧のサービスです/.test(P) && /ギリシャ語新約聖書を原語に触れながら読むための閲覧のサービスです/.test(T) && /自分で保存するものと、\/prep で見たものの記録（自動で貯まります）/.test(P) && !/自分で保存するものだけ/.test(P));
    check('3 両ページに、書き出し・退会（削除）・3年・学生・有料化の節がある', ['書き出し', '退会', '3年', '学生', '有料化'].every((k) => T.includes(k)) && ['書き出し', '削除', '3年', '学生', '有料化'].every((k) => P.includes(k)));

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(base + '/account');
    await page.waitForFunction(() => window.Account);
    const impl = await page.evaluate(() => ({ viewed: Account.viewed.LIMIT, idleDays: Account.IDLE_LIMIT_MS / 864e5 }));
    check(`4 文面の数字は実装と一致：枠2は直近${impl.viewed}件・無活動${impl.idleDays}日`, impl.viewed === 200 && impl.idleDays === 30 && /直近200件/.test(P) && /30日間まったく使わなかった/.test(P) && /30日間まったく使わなければ/.test(T), JSON.stringify(impl));
    check('5 実装していない機能（学生・有料化）は「予定」と明記', /学生は、登録だけで \/prep を無料で使えます（予定）/.test(P) && /有料にするのは、サイト内での \/prep の利用です（予定）/.test(P) && /学生は、登録だけで \/prep を無料で使えます（予定）/.test(T) && /有料にするのは、サイト内での \/prep の利用です（予定）/.test(T));
    const out = await page.$$eval('a', (as) => as.map((a) => a.getAttribute('href')));
    check('6 /account（未ログイン）から2ページへ', out.includes('/terms') && out.includes('/privacy'));
    await ctx.close();

    const lc = await browser.newContext();
    await signInContext(lc);
    const lp = await lc.newPage();
    await lp.goto(base + '/account'); await lp.waitForTimeout(1000);
    const hrefs = await lp.$$eval('#acct-in a', (as) => as.map((a) => a.getAttribute('href')));
    check('6 /account（ログイン中）から2ページへ', hrefs.includes('/terms') && hrefs.includes('/privacy'));
    await lc.close();

    const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage();
    await p2.goto(base + '/terms');
    const tl = await p2.$$eval('a', (as) => as.map((a) => a.getAttribute('href')));
    await p2.goto(base + '/privacy');
    const pl = await p2.$$eval('a', (as) => as.map((a) => a.getAttribute('href')));
    check('6 2ページは互いにリンクする（規約→ポリシー・NTSDB 利用条件、ポリシー→規約）', tl.includes('/privacy') && tl.includes('/ntsdb-license') && pl.includes('/terms'));
    await ctx2.close();

    const pub = path.join(__dirname, '..', '..', 'public');
    const sm = fs.readdirSync(pub).filter((f) => /^sitemap.*\.xml$/.test(f)).map((f) => fs.readFileSync(path.join(pub, f), 'utf8')).join('\n');
    check('2 サイトマップに載せていない（確定までは検索に出さない）', !/\/privacy|\/terms/.test(sm));
    check('1 画面のエラーなし・CSP の拒否なし', errs.length === 0, errs.join(' / '));
  } finally { await browser.close(); srv.close(); }
  const f = results.filter((x) => !x).length;
  console.log(`\n${results.length - f}/${results.length} PASS`);
  process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
