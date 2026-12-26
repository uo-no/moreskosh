#!/usr/bin/env node
/**
 * verify-biblue.cjs — BiBlue（/biblue、キュー #865・#866）のブラウザ検証。本番の _redirects・_headers を再現して配信する。
 *   A 最初の問い／B 地図と丸／C 7ステップを通す（色・現在地・ロバ）／D 再訪・2回目／E 途中から始める／F 数字・はみ出し・送信／G 集まったもの
 * 実行：node tests/browser/verify-biblue.cjs（SHOTS=<dir> で画像を保存）
 */
'use strict';
const { chromium, devices } = require('playwright');
const path = require('path');
const { serve } = require('./lib/pdf-static-server.cjs');
let ng = 0;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  const errors = [], sent = [];
  async function open(opts, hash = '') {
    const ctx = await browser.newContext(opts), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', (r) => { if (!r.url().startsWith(base) || r.method() !== 'GET') sent.push(r.url()); });
    await page.goto(base + '/biblue' + hash, { waitUntil: 'networkidle' });
    return { ctx, page };
  }
  const shot = async (page, name, fullPage = true) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage }); };
  /* 滑らかなスクロールが止まるまで待つ */
  const still = (page) => page.evaluate(async () => { let y = -1, n = 0; while (n < 6) { await new Promise((r) => requestAnimationFrame(r)); n = scrollY === y ? n + 1 : 0; y = scrollY; } });
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const stop = (page, id) => page.locator(`[data-land="${id}"] .bb-stop`).first(), step = (page, id) => page.locator(`.bb-stop[data-step="${id}"]`);
  const IDS = ['gen-1-1', 'gen-1-24', 'gen-2-1', 'gen-3-8', 'gen-4-3', 'gen-6-13', 'gen-11-1'];
  /* 色の付き方：通った丸・道・土地の数と、現在地の丸、そのそばのロバ */
  const paint = (page) => page.evaluate(() => {
    const here = [...document.querySelectorAll('.bb-stop.is-here')], d = document.querySelector('.bb-map [data-guide]'), mid = (e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const gap = here.length && d ? Math.hypot(mid(here[0])[0] - mid(d)[0], mid(here[0])[1] - mid(d)[1]) : null;
    return { stops: document.querySelectorAll('.bb-stop.is-done').length, roads: document.querySelectorAll('.bb-road-walked').length, soil: document.querySelectorAll('.bb-bloom').length, lands: document.querySelectorAll('.bb-soil.is-done').length,
      here: here.map((e) => e.dataset.step || e.closest('[data-land]').dataset.land).join(), donkeys: document.querySelectorAll('.bb-map [data-guide]').length, near: gap !== null && gap < 110, by: document.querySelectorAll('.bb-by.is-done').length, shade: document.querySelectorAll('.bb-by:not(.is-done) .pl-still').length };
  });
  /* 丸・名前・札が地図からはみ出さず、名前どうし・名前と丸・名前とロバ・証人が重ならない */
  const tidy = (page) => page.evaluate(() => {
    const r = (e) => e.getBoundingClientRect(), all = (q) => [...document.querySelectorAll(q)], names = all('.bb-name, .bb-title, .bb-sign'), m = r(document.querySelector('.bb-map')), bad = [];
    for (const e of names.concat(all('.bb-stop, .bb-card'))) if (r(e).left < m.left - 1 || r(e).right > m.right + 1) bad.push('外:' + e.textContent);
    names.forEach((a, i) => names.slice(i + 1).concat(all('.bb-stop, .bb-here, .bb-by')).forEach((b) => { const p = r(a), q = r(b); if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3) bad.push(a.textContent + '×' + (b.textContent || b.className)); }));
    return bad;
  });
  /* 画面に出ている文字から、件数・割合・残りの書き方を探す（引用と本文は除く） */
  const counts = (page) => page.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('.pl-quote,.pl-text,.pl-intro,script').forEach((x) => x.remove()); return (c.textContent.match(/\d+\s*(%|％|件|\/(?!\d+年)|人|個|ステップ|冊|日連続|点|位|XP)|残り|あと\d|レベル|スコア|Lv/g) || []); });

  /* A・B：PC */
  async function partB() {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 900 } });
    check('A 最初に1つだけ聞く。選択肢は3つで、ロバがいる', (await page.locator('[data-ask]').count()) === 3 && (await page.locator('#bb-view [data-guide]').count()) === 1);
    await shot(page, 'pc-ask');
    await page.click('[data-ask="look"]');
    check('A 答えずに地図へ進める。区分は6つ、土地は22、本棚は無い', (await page.locator('.bb-region').count()) === 6 && (await page.locator('[data-land]').count()) === 22 && !(await page.locator('.bb-shelf, .bb-spine, .bb-cover').count()));
    const p0 = await paint(page);
    check('B まだ何も通っていない：色は付かず、証人は影。ロバは道のはじまり', !p0.stops && !p0.roads && !p0.soil && !p0.lands && !p0.by && p0.shade === 7 && p0.here === 'gen-1-1' && p0.donkeys === 1 && p0.near, p0);
    check('B 影の証人の名前は、画面の裏にも無い', !/ユスティノス|クレメンス|バルナバ|イレナイオス|オリゲネス/.test(await page.locator('.bb-map').innerHTML()));
    check('B 7ステップの丸はすべて押せる（ロックしない）。中身の無い土地の丸は21で、点線', (await page.locator('a.bb-stop[href^="#world/"]').count()) === 7 && (await page.locator('button.bb-stop.is-empty:not([disabled])').count()) === 21);
    await stop(page, 'isaiah').click();
    check('B 中身の無い土地は、押すと「中はこれから」。画面は移らない', (await page.locator('.bb-card').count()) === 1 && (await page.textContent('.bb-card')).includes('中はこれから') && !(await page.locator('.bb-card button').count()) && !new URL(page.url()).hash);
    await shot(page, 'pc-map');
    await stop(page, 'daniel').click();
    check('B 札は1枚だけ', (await page.locator('.bb-card').count()) === 1 && (await stop(page, 'isaiah').getAttribute('aria-expanded')) === 'false');
    await page.keyboard.press('Escape');
    check('B Esc で閉じる', (await page.locator('.bb-card').count()) === 0);
    await step(page, 'gen-6-13').press('Enter');
    await page.waitForSelector('#bb-done');
    check('B 飛ばして先のステップに入れる', (await page.textContent('#bb-ref')) === '創世記 6:13–22');
    await page.goBack();
    await page.waitForSelector('.bb-map');
    const b = await step(page, 'gen-6-13').boundingBox();
    check('B ブラウザの戻るで地図へ。見ていた丸が画面に入る', b.y >= 0 && b.y + b.height <= 900, b);
    for (const w of [320, 390, 768, 1280]) { await page.setViewportSize({ width: w, height: 900 }); const t = await tidy(page); check(`F 幅${w}：はみ出さない。名前が丸・絵と重ならない`, await fits(page) && !t.length, t); }
    await ctx.close();
  }

  /* C・D：スマホで7ステップを通す */
  async function partC() {
    const phone = { ...devices['iPhone 13'] }; delete phone.defaultBrowserType;
    const { ctx, page } = await open(phone);
    await shot(page, 'sp-ask');
    await page.tap('[data-ask="first"]');
    await page.waitForSelector('.bb-map');
    check('C 創世記から始めると、最初の丸が現在地', (await paint(page)).here === 'gen-1-1' && (await page.textContent('#bb-at')).includes('創世記 1:1–5'));
    await shot(page, 'sp-map-start');
    for (const id of ['north', 'psalms', 'revelation']) {
      await stop(page, id).tap();
      await still(page);
      const b = await page.locator('.bb-card').boundingBox();
      check(`C タップで札（${id}）。画面の中に収まる`, (await page.locator('.bb-card').count()) === 1 && b.x >= 0 && b.x + b.width <= 390 && b.y >= 0 && b.y + b.height <= page.viewportSize().height && !new URL(page.url()).hash, b);
      await shot(page, 'sp-card-' + id, false);
    }
    check('F 地図に件数・割合・点数が無い。はみ出さない', !(await counts(page)).length && await fits(page), await counts(page));
    await step(page, 'gen-1-1').tap();
    const met = [], donkeys = [];
    for (let i = 0; i < 7; i++) {
      await page.waitForSelector('#bb-done');
      const s = await page.evaluate(() => ({
        ref: document.querySelector('#bb-ref').textContent, first: document.querySelectorAll('#bb-witness .pl-scene').length, said: document.querySelectorAll('#bb-witness .pl-said').length,
        line: document.querySelector('#bb-witness .pl-quote').textContent.replace(/……$/, ''), full: document.querySelector('#bb-quote .pl-quote').textContent, chips: [...document.querySelectorAll('#bb-witness, #bb-quote, #bb-back')].every((x) => x.textContent.includes('未確認の下訳')),
        card: (document.querySelector('#bb-witness .pl-scene') || {}).textContent || '', joseph: document.querySelector('#bb-quote').textContent.includes('ヨセフス『'), donkey: document.querySelectorAll('[data-guide]').length, text: document.querySelector('.bb-passage .pl-text').textContent.length,
      }));
      check(`C ${s.ref}：本文・証人の一行（引用の中の文）・引用の前後・未確認の下訳`, s.text > 80 && s.first + s.said === 1 && s.full.includes(s.line) && s.chips && !s.joseph, s);
      if (s.first) check(`C ${s.ref}：出会いカードに時代・土地・箇所・出典がある`, ['時代', '土地', '出会った箇所 ' + s.ref, '出典', '未確認の下訳'].every((t) => s.card.includes(t)), s.card);
      check(`F ${s.ref}：件数・割合が無い。はみ出さない`, !(await counts(page)).length && await fits(page), await counts(page));
      met.push(s.first); donkeys.push(s.donkey);
      await shot(page, `sp-step-${i + 1}`);
      await page.tap('#bb-done');
      await page.waitForSelector('.bb-met');
      check(`C ${s.ref}：終えると保存の知らせ`, (await page.textContent('#bb-finish')).includes('この端末に保存しました'));
      await still(page);
      const go = await page.locator('.bb-go a').first().boundingBox();
      check(`C ${s.ref}：終えた後のボタンが画面に入る`, go.y >= 0 && go.y + go.height <= page.viewportSize().height, go);
      donkeys.push(await page.locator('#bb-finish [data-guide]').count());
      check(`C ${s.ref}：終えた後の入口は、次・地図・集まったもの（BiBlue の中）だけ`, (await page.locator('.bb-go a').evaluateAll((l) => l.map((x) => x.getAttribute('href')).join())) === (i < 6 ? `#world/${IDS[i + 1]},` : '') + '#,#met');
      if (i === 2) {   /* 途中で地図へ戻る：通った所だけ色が付き、ロバが進む */
        await page.tap('#bb-home');
        await page.waitForSelector('.bb-map');
        const p = await paint(page);
        check('C 3つ通ると、丸・道・土地・証人が3つ分だけ色付き、残りは薄い', p.stops === 3 && p.roads === 3 && p.soil === 3 && p.lands === 0 && p.by === 3 && p.shade === 4, p);
        check('C 現在地は次の丸で、ロバがそばに立つ（1頭だけ）', p.here === IDS[3] && p.donkeys === 1 && p.near, p);
        check('C いま通った1か所だけ、色が伸びて付く', (await page.locator('.bb-road-walked.is-fresh').count()) === 1);
        await page.waitForTimeout(1300);
        await shot(page, 'sp-map-mid');
        await page.reload({ waitUntil: 'networkidle' });
        check('C 開き直すと、色と現在地が戻る。動きは繰り返さない', (await paint(page)).roads === 3 && !(await page.locator('.is-fresh').count()));
        await step(page, IDS[3]).tap();
        await page.waitForSelector('#bb-done');
        continue;
      }
      if (i === 0 || i === 2 || i === 6) await shot(page, `sp-finish-${i + 1}`, false);
      if (i < 6) { const ref = s.ref; await page.tap('#bb-next'); await page.waitForFunction((r) => { const e = document.querySelector('#bb-ref'); return e && e.textContent !== r && document.querySelector('#bb-done'); }, ref); }
    }
    check('C ロバは、最初の出会いとユニット完了だけ', donkeys.join('') === '10000000000001', donkeys.join(''));
    check('C 出会いカードは、初めての証人のときだけ', met.join('') === '1110011', met.join(''));
    await page.tap('#bb-home');
    await page.waitForSelector('.bb-map');
    const p7 = await paint(page);
    check('C 全部通ると土地全体に色が付き、ロバは次の土地へ', p7.stops === 7 && p7.lands === 1 && p7.here === 'fathers' && p7.near && p7.donkeys === 1, p7);
    await page.waitForTimeout(1300);
    await shot(page, 'sp-map-done');
    await page.reload({ waitUntil: 'networkidle' });
    const p8 = await paint(page), hb = await page.locator('.bb-stop.is-here').boundingBox();
    check('D 再訪で、色と現在地が戻り、現在地が画面に入る。もう聞かない', p8.stops === 7 && p8.here === 'fathers' && hb.y >= 0 && hb.y + hb.height <= page.viewportSize().height && !(await page.locator('[data-ask]').count()), { p8, hb });
    await page.goto(base + '/biblue#world/gen-1-1');
    await page.waitForSelector('#bb-done');
    check('D 2回目も同じ形（出会いカード・ロバ・読み終えた）', (await page.locator('#bb-witness .pl-scene').count()) === 1 && (await page.locator('#bb-view [data-guide]').count()) === 1);
    await page.tap('#bb-done');
    check('D 2回目に終えても、現在地は動かず、完了のロバも出ない', (await page.textContent('#bb-at')).includes('族長時代') && !(await page.locator('#bb-finish [data-guide]').count()));
    await ctx.close();
  }

  /* E：途中から */
  async function partE() {
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 } });
    await page.click('[data-ask="here"]');
    await stop(page, 'paul').click();
    check('E 土地を選ぶときは、札のボタンが「ここから始める」', (await page.locator('.bb-card button').count()) === 1 && (await page.textContent('.bb-card button')) === 'ここから始める');
    await shot(page, 'sp-pick', false);
    await page.click('[data-start]');
    const p = await paint(page);
    check('E 現在地が移り、前の土地に色は付かない', p.here === 'paul' && p.near && !p.stops && !p.lands, p);
    await page.reload({ waitUntil: 'networkidle' });
    const b = await stop(page, 'paul').boundingBox();
    check('E 開き直すと、現在地が画面に入る', b.y >= 0 && b.y + b.height <= 844, b);
    await ctx.close();
    const two = await open({ viewport: { width: 390, height: 844 } });
    await two.page.click('[data-ask="here"]');
    await step(two.page, 'gen-6-13').click();
    await two.page.click('[data-start]');
    check('E 創世記の途中のステップからも始められる', (await paint(two.page)).here === 'gen-6-13');
    await two.ctx.close();
  }
  /* G：集まったもの（証人の一覧） */
  async function partG() {
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 } }, '#met');
    const NAMES = /クレメンス|バルナバ|イグナティオス|ポリュカルポス|ヘルマス|ディダケー|ディオグネトス|ユスティノス|イレナイオス|オリゲネス|ヨセフス/;
    await page.waitForSelector('.bb-tile');
    const view = () => page.locator('#bb-view').innerHTML();
    check('G 証人14体が並ぶ。まだ誰にも出会っていなければ、全員が暗い影と「？」', (await page.locator('.bb-tile').count()) === 14 && (await page.locator('.bb-tile .bb-dark').count()) === 14 && (await page.locator('#bb-show .bb-dark').count()) === 1);
    check('G 出会っていない証人は、名前・時代・土地・引用を画面の裏にも置かない', !NAMES.test(await view()) && !/時代|土地|『/.test(await view()));
    const inks = await page.evaluate(() => [...new Set([...document.querySelectorAll('.bb-dark .pl-still path')].map((x) => getComputedStyle(x).fill))]);
    check('G 影は全員同じ暗い1色', inks.length === 1 && inks[0].match(/\d+/g).slice(0, 3).every((v) => +v < 70), inks);
    await shot(page, 'sp-met-none');
    await page.goto(base + '/biblue#world/gen-2-1');
    await page.click('#bb-done');
    await page.click('#bb-coll');
    await page.waitForSelector('.bb-tile');
    check('G ステップを終えた所の「集まったもの」から開く。出会った2人だけ姿が出る', (await page.locator('.bb-tile .pl-face').count()) === 2 && (await page.locator('.bb-tile .bb-dark').count()) === 12);
    for (const [name, line] of [['バルナバ（帰属）', '六日のうちに終えた'], ['ヨセフス', '第七の〔日〕']]) {
      await page.click(`.bb-tile[aria-label="${name}"]`);
      const t = await page.textContent('#bb-show');
      check(`G ${name}：大きな表示に、名前・時代・土地・著作・引用の一行・未確認の下訳・出典`, [name, '時代', '土地', '『', line, '未確認の下訳', '出典', 'CC BY-SA'].every((x) => t.includes(x)) && (await page.locator('#bb-show .pl-scene-pic').count()) === 1 && (await page.locator('.bb-tile[aria-pressed="true"]').count()) === 1, t);
    }
    await shot(page, 'sp-met-two');
    await page.locator('.bb-tile .bb-dark').first().click();
    check('G 影のタイルを押すと、大きな表示も同じ影', (await page.locator('#bb-show .bb-dark').count()) === 1 && !NAMES.test(await page.locator('#bb-show').innerHTML()));
    check('G 数字の表示が無い', !(await counts(page)).length, await counts(page));
    for (const w of [320, 390, 1280]) { await page.setViewportSize({ width: w, height: 844 }); check(`G 幅${w}：はみ出さない`, await fits(page)); }
    await page.click('a[href="#"]');
    await page.waitForSelector('.bb-map');
    await ctx.close();
  }
  /* 問いに答えずにステップを直接開いても歩ける */
  async function partH() {
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 } }, '#world/gen-6-13');
    check('E 直接ステップを開ける', (await page.textContent('#bb-ref')) === '創世記 6:13–22' && (await page.locator('#bb-back .pl-scene').count()) === 1);
    await ctx.close();
  }
  await Promise.all([partB(), partC(), partE(), partG(), partH()]);   /* 互いに別の利用者（context）なので並べて動かす */
  check('F 外への通信・書き込みが無い（未ログイン）', !sent.length, sent);
  check('F 画面のエラーが無い', !errors.length, errors);
  await browser.close(); srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})();
