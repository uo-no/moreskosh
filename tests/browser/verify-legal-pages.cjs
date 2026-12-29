#!/usr/bin/env node
/**
 * verify-legal-pages.cjs — プライバシーポリシーと利用規約のページ（キュー #593 下書き、#605 文面の確定、#611 公開）のブラウザ検証
 *
 * 本番の _redirects・_headers（CSP）を再現して配信（lib/pdf-static-server.cjs）。確かめること：
 *   1. /privacy・/terms が配信され（末尾スラッシュも）、CSP の拒否・画面のエラーが無い
 *   2. 公開済み（#611）：下書きの囲み・「（下書き）」の表記が無い・noindex が無い（meta も X-Robots-Tag も）・sitemap-core.xml に https://moreskosh.com/privacy・/terms が載っている・canonical が moreskosh.com
 *   3. 決定事項がすべて盛り込まれている（保存の範囲・聖書本文を保存しない・書き出し3つ（テキスト・Word・全部の控え。#601）・即時の退会・3年無ログインと30日前の予告・学生の自己申告・有料化の時の扱い）
 *   4. 文面の数字が実装と一致する（無活動30日＝Account.IDLE_LIMIT_MS）
 *   5. 文面は確定済み（#605）：「予定」・【要確認】は残っていない。連絡先は info@moreskosh.com を記入済みで、本文（囲みの外）に要記入の印は無い
 *   8. #605 の決定事項：運営者・準拠法と管轄・Clarity の開示・Supabase の地域・冊子と聖書本文の区別・呼び方（MakePDF／ユーザー）・無料範囲の一文・サービスの終了の条項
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
      const draftEl = await page.$('#lg-draft');
      const bodyAll = await page.innerText('body');
      const title = await page.title();
      const canon = await page.$eval('link[rel=canonical]', (l) => l.href).catch(() => '');
      const todo = (await page.$$('.lg-todo')).length;
      check(`1 /${slug}：配信（末尾スラッシュも）・h1 は1つ`, r1.status() === 200 && r2.status() === 200 && (await page.$$('h1')).length === 1, await page.$eval('h1', (h) => h.textContent));
      check(`2 /${slug}：下書きの囲みが無い・「下書き」の表記が無い（本文・題）`, !draftEl && !/下書き/.test(bodyAll + title));
      check(`2 /${slug}：noindex が無い（meta・X-Robots-Tag）・canonical は moreskosh.com`, !/noindex/i.test(robots) && !/noindex/i.test(r1.headers()['x-robots-tag'] || '') && canon === `https://moreskosh.com/${slug}`, `${robots || '(meta なし)'} ${canon}`);
      const todoText = await page.$$eval('.lg-todo', (es) => es.map((e) => e.textContent).join(' '));
      const outside = todo;
      const meta = await page.innerText('.lg-meta');
      check(`5 /${slug}：連絡先は info@moreskosh.com を記入済み・要記入／要確認の印が無い`, /連絡先：info@moreskosh\.com/.test(meta) && !(await page.$('.lg-meta .lg-todo')) && outside === 0 && !/要確認/.test(todoText), `${meta.replace(/\s+/g, ' ')}／印 ${todo}`);
      await ctx.close();
      const m = await browser.newContext({ viewport: { width: 390, height: 900 } });
      const mp = await m.newPage();
      await mp.goto(`${base}/${slug}`);
      check(`7 /${slug}：幅390でも横にはみ出さない`, !(await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
      await m.close();
    }
    const P = texts.privacy; const T = texts.terms;
    const need = [/「記録」「見たもの」には、聖書本文を含みません/, /MakePDF で保存した冊子には、ユーザーが生成した範囲の聖書本文と辞書の説明が含まれます/, /語カード/, /自分のメモ/, /手元の訳/, /テキストで書き出す（\.txt）/, /Word で書き出す（\.docx）/, /全部の控えを書き出す/, /その場ですべて削除/, /復旧の期間は置かず|復旧の期間はなく/, /3年/, /30日前/, /自分で申告|自己申告/, /証明書類は求めません/, /読むこと（本文・単語・検索）は、無料のまま/, /MakePDF の1日3ページを超える印刷/, /MakePDF のページ分/, /アカウントと自分の持ち物（記録・メモ・手元の訳）は残り、いつでも書き出せます/];
    const miss = need.filter((re) => !re.test(P + T)).map(String);
    check('3 書き出しの説明に形式名「Markdown」を出さない（#601：用途の名前で呼ぶ）', !/Markdown/.test(P + T));
    check('3 決定事項がすべて盛り込まれている（本文は保存しない・範囲・書き出し3つ（#601）・即時削除・3年と30日前の予告・学生の自己申告・有料化）', miss.length === 0, miss.join(' '));
    check('3 サービス説明は実態どおり（七十人訳を含めない）／預かる範囲は自動の記録（枠2）を含む書き方', !/七十人訳/.test(P + T) && /ギリシャ語新約聖書を原語に触れながら読むための、閲覧のサービスです/.test(P) && /ギリシャ語新約聖書を原語に触れながら読むための閲覧のサービスです/.test(T) && /自分で保存するものと、FishGate で見たものの記録（自動で貯まります）/.test(P) && !/自分で保存するものだけ/.test(P));
    check('3 両ページに、書き出し・退会（削除）・3年・学生・ご利用プランの節がある', ['書き出し', '退会', '3年', '学生', 'ご利用プラン'].every((k) => T.includes(k)) && ['書き出し', '削除', '3年', '学生', 'ご利用プラン'].every((k) => P.includes(k)));
    const free = /読むこと（本文・単語・検索）と MakePDF は、ログインなしで使えます。FishGate と、自分のデータの保存には、アカウントが要ります。/;
    check('8 運営者は南田浩喜（moreSkosh）・無料範囲の一文（本人の文案）が両ページにある', /運営：南田浩喜（moreSkosh）/.test(P) && /運営：南田浩喜（moreSkosh）/.test(T) && free.test(P) && free.test(T));
    check('8 呼び方の統一：「MakePDF」「ユーザー」（「/pdf」「利用者」を使わない）', !/\/pdf|利用者/.test(P + T) && /MakePDF/.test(P) && /MakePDF/.test(T) && /ユーザー/.test(P) && /ユーザー/.test(T));
    check('8 準拠法は日本法・鹿児島地方裁判所を第一審の専属的合意管轄', /日本法/.test(T) && /鹿児島地方裁判所を第一審の専属的合意管轄裁判所/.test(T));
    check('8 Clarity：何を・何のために集め、Microsoft が処理者であることを開示', /Microsoft Clarity/.test(P) && /クリック・スクロール/.test(P) && /使いにくい点を見つけて直すため/.test(P) && /処理者/.test(P) && /Cookie/.test(P));
    check('8 外部のサービス表の Google 行（#891：ログイン画面でのプログラム読み込みを明記）', texts.privacy.includes('ログイン画面でGoogleのログイン用プログラムを読み込むこと、「Google でログイン」を選んだ場合の本人確認'));
    check('8 Supabase のデータ保存地域（ap-northeast-1・東京）', /ap-northeast-1/.test(P) && /東京/.test(P));
    check('8 サービスの変更・終了：事前にサイト上で知らせる・年額の未経過分を返す・書き出しの期間（「予告なく」と書かない）', /事前にサイト上でお知らせします/.test(T) && /年額プランの残りの期間の分は、お返しします/.test(T) && /自分のデータを書き出せる期間を設けます/.test(T) && /個人で運営/.test(T) && !/予告なく/.test(P + T));
    check('8 料金：月額 1,000円・年額 9,800円（本番の価格）・解約は期間の終わりまで使える', /月額プラン 1,000円、年額プラン 9,800円/.test(T) && /支払い済みの期間の終わりまでは FishGate を使えます/.test(T));

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(base + '/account');
    await page.waitForFunction(() => window.Account);
    const impl = await page.evaluate(() => ({ limit: 'LIMIT' in Account.viewed, idleDays: Account.IDLE_LIMIT_MS / 864e5 }));
    check(`4 文面の数字は実装と一致：見たものは件数の上限なし（#934）・無活動${impl.idleDays}日`, !impl.limit && impl.idleDays === 30 && !/直近200件/.test(P) && /同じものは1件にまとめ、件数の上限はなく、自分で消すまで残ります/.test(P) && /見たものを全部消す/.test(P) && /30日間まったく使わなかった/.test(P) && /30日間まったく使わなければ/.test(T), JSON.stringify(impl));
    check('5 文面は確定済み：「予定」の表記が残っていない（学生・ご利用プランは実装済み）', !/予定/.test(P + T) && /学生は、申告だけで FishGate を無料で使えます/.test(P) && /学生は、申告だけで FishGate を無料で使えます/.test(T));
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
    const core = fs.readFileSync(path.join(pub, 'sitemap-core.xml'), 'utf8');
    check('2 sitemap-core.xml に /privacy・/terms が載っている（moreskosh.com）', ['privacy', 'terms'].every((k) => new RegExp(`<loc>https://moreskosh\\.com/${k}</loc>`).test(core)) && !/pages\.dev/.test(sm), String((sm.match(/\/privacy|\/terms/g) || []).length));
    check('1 画面のエラーなし・CSP の拒否なし', errs.length === 0, errs.join(' / '));
  } finally { await browser.close(); srv.close(); }
  const f = results.filter((x) => !x).length;
  console.log(`\n${results.length - f}/${results.length} PASS`);
  process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
