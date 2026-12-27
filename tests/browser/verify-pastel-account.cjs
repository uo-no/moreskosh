#!/usr/bin/env node
/**
 * verify-pastel-account.cjs — PasteL のアカウント保存・集まったもの・削除と書き出し・FishGate への記録（キュー #831）のブラウザ検証。
 * Supabase は横取りして、利用者ごとに分かれた簡単な表で返す（実プロジェクトには接続しない）。
 * 実際の RLS（他人から見えないこと）は supabase/tests/pastel_pastes_test.sql が確かめる。ここでは画面が前の人の文を残さないことまでを見る。
 *   1. 保存：ログイン中・特定後だけ。特定前に離れた文は残らない。箇所を直しても1行。失敗は知らせて、もう一度送れる（2行にならない）
 *   2. 再表示：保存した文と、そのとき出会った引用に戻る
 *   3. 集まったもの：ヒートマップ・棚・初めての出会い。点数・バッジ・画像なし
 *   4. 記録する → 記録済み。下訳の状態が残る。FishGate の記録に出る。利用資格が無ければ案内
 *   5. アカウント設定：1件ずつ・全部の削除、書き出し（3つの形）
 *   6. iPhone 幅ではみ出さない
 * 実行：node tests/browser/verify-pastel-account.cjs（SHOTS=<dir> で画像を保存）
 */
'use strict';
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, USER, SB, ACTIVE_SUB, sessionJson } = require('./lib/account-session.cjs');
let ng = 0;
const check = (name, ok, detail) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/pastel-place-cases.json'), 'utf8')).cases;
const textOf = (name) => CASES.find((c) => c.name === name).text;
const OTHER = { ...USER, id: '99999999-2222-3333-4444-555555555555', email: 'other@example.com' };

/* 横取りする Supabase：DB は { pastel_pastes, collected_items }。user は今ログインしている人 */
function backend() {
  const db = { pastel_pastes: [], collected_items: [] };
  const be = { db, user: USER, plan: true, fail: null, loseReply: false, posts: [] };
  let clock = Date.parse('2026-12-24T01:00:00Z');
  be.route = async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), t = url.pathname.replace('/rest/v1/', '');
    const headers = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' };
    const send = (status, body) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (/^rpc\/is_/.test(t)) return send(200, false);
    if (t === 'subscriptions') return send(200, be.plan ? ACTIVE_SUB() : []);
    if (/^auth/.test(url.pathname.slice(1))) return send(200, {});
    if (t === 'rpc/export_my_fishgate_records') return send(200, { collected: db.collected_items.filter((r) => r.user_id === be.user.id), viewed: [], prep_places: null, saved_lookups: [] });
    if (!db[t]) return m === 'GET' ? send(200, []) : send(201, []);
    if (be.fail === t) return send(500, { message: 'x' });
    const one = /vnd\.pgrst\.object/.test(req.headers().accept || '');
    const mine = db[t].filter((r) => r.user_id === be.user.id && (t !== 'collected_items' || be.plan));
    const hit = mine.filter((r) => [...url.searchParams].every(([k, v]) => { const x = /^(eq|neq|gte|lte)\.(.*)$/.exec(v); if (!x || ['select', 'order'].includes(k)) return true; const a = String(r[k]), b = x[2]; return x[1] === 'eq' ? a === b : x[1] === 'neq' ? a !== b : x[1] === 'gte' ? +a >= +b : +a <= +b; }));
    const out = (rows) => (one ? (rows.length === 1 ? send(200, rows[0]) : send(406, { code: 'PGRST116' })) : send(200, rows));
    if (m === 'GET') {
      const from = +(url.searchParams.get('offset') || 0), lim = +(url.searchParams.get('limit') || 1000);
      return out(hit.slice().sort((a, b) => (t === 'pastel_pastes' ? b.created_at.localeCompare(a.created_at) : 0)).slice(from, from + lim));
    }
    if (m === 'POST') {
      const body = req.postDataJSON(); be.posts.push([t, body]);
      if (body.id && db[t].some((r) => r.id === body.id)) return send(409, { code: '23505' });
      const now = new Date(clock += 60000).toISOString();
      const row = { id: `00000000-0000-4000-8000-${String(clock).slice(-12)}`, user_id: be.user.id, verse_end: null, lemma: null, strong: null, sense_no: null, created_at: now, updated_at: now, ...body };
      if (t === 'pastel_pastes') row.head = body.body.slice(0, 60);
      db[t].push(row);
      if (be.loseReply) { be.loseReply = false; return route.abort(); }
      return out([row]);
    }
    if (m === 'PATCH') { hit.forEach((r) => Object.assign(r, req.postDataJSON())); return out(hit); }
    if (m === 'DELETE') { db[t] = db[t].filter((r) => !hit.includes(r)); return route.fulfill({ status: 204, headers }); }
    return send(404, {});
  };
  return be;
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  async function open(be, opts, url) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
    await ctx.route(SB + '/**', be.route);
    await ctx.addInitScript(({ key, s }) => { try { if (localStorage.getItem('t_init')) return; localStorage.setItem('t_init', '1'); localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); } catch (_) { /* about:blank */ } },
      { key: STORAGE_KEY, s: JSON.stringify({ ...JSON.parse(sessionJson()), user: be.user }) });
    ctx.setDefaultTimeout(10000);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + (url || '/pastel'), { waitUntil: 'load' });
    if (!url) await ready(page);
    return { ctx, page };
  }
  const ready = (pg) => pg.waitForFunction(() => window.PastelSave && !window.PastelSave.state.checking);
  const vis = (pg, s) => pg.locator(s).isVisible();
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true }); };
  const settle = (pg) => pg.waitForFunction(() => !document.getElementById('pl-go').disabled && !document.getElementById('pl-place-go').disabled && document.getElementById('pl-save-t').textContent !== '保存しています');
  const paste = async (pg, text) => { if (await vis(pg, '#pl-again')) await pg.click('#pl-again'); await pg.fill('#pl-input', text); await pg.click('#pl-go'); await settle(pg); };
  /* 画面から届く抜粋の全部：下の一覧と、証人のカード（顔を順に押す。最後に最初の人へ戻す） */
  const ids = async (pg) => {
    const got = await pg.$$eval('#pl-result li[data-id]', (l) => l.map((x) => x.dataset.id));
    const faces = pg.locator('#pl-voice [data-face]'), n = await faces.count();
    for (let i = 0; i < n; i++) { await faces.nth(i).click(); got.push(await pg.getAttribute('#pl-voice .pl-said', 'data-id')); }
    if (n) await faces.first().click();
    return got;
  };
  const fits = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  const be = backend(), P = () => be.db.pastel_pastes, K = () => be.db.collected_items;
  const { ctx, page } = await open(be);

  /* 1. 保存 */
  check('1 貼る面に、保存されることが分かる表示が1つ出る', (await vis(page, '#pl-saved')) && (await page.textContent('#pl-saved')) === 'ログイン中：貼った文はアカウントに保存されます');
  check('1 入口は「集まったもの」1つ', (await page.locator('a[href="#collection"]').count()) === 1 && (await page.textContent('#pl-door')) === '集まったもの');
  await page.click('#pl-door');
  check('3 まだ何も貼っていないときの面', (await page.textContent('#pl-coll-body .pl-none')) === 'まだありません' && (await page.locator('#pl-coll-body .pl-unmet').count()) === 13 && (await page.locator('#pl-coll-body a, #pl-coll-body button, #pl-coll-body svg, #pl-coll-body .pl-josephus').count()) === 0);
  await page.click('#pl-door');
  await paste(page, textOf('昔話'));
  check('1 箇所を特定できていない文は保存しない', P().length === 0 && (await vis(page, '#pl-place')));
  await page.fill('#pl-place', 'ヨシュア 1章'); await page.click('#pl-place-go'); await settle(page);
  check('1 箇所を入れて特定できたら保存する', P().length === 1 && P()[0].body === textOf('昔話') && P()[0].verse === null && P()[0].chapter === 1);
  const JOHN = '手元の翻訳の目印\nことばは神であった。\nヨハネ 1:1–14';   /* 引用のある箇所 */
  await paste(page, JOHN);
  const john = P()[1];
  const shown = (await ids(page)).sort();
  check('1 貼った文・箇所・出会った引用（抜粋IDと翻訳状態）を保存する', P().length === 2 && john.body === JOHN && john.book === 'JHN' && john.verse === 1 && john.verse_end === 14
    && john.quotes.map((q) => q.id).sort().join() === shown.join() && shown.length > 0 && john.quotes.every((q) => q.status === 'draft_unconfirmed'));
  check('1 保存したことを知らせる', (await page.textContent('#pl-save-t')) === '保存しました' && !(await vis(page, '#pl-save-go')));
  const met1 = await page.locator('#pl-meet .pl-who').allTextContents();
  check('3 初めて出会った証人の場面が、保存した後も一覧の上に残る', (await vis(page, '#pl-meet')) && met1.length > 0 && new Set(met1).size === met1.length, met1.join());
  await shot(page, 'acct-result');
  await page.click('#pl-fix'); await page.fill('#pl-place', 'イザヤ 53章'); await page.click('#pl-place-go'); await settle(page);
  await page.waitForFunction(() => document.getElementById('pl-ref').textContent.startsWith('イザヤ'));
  check('1 箇所を直すと、同じ1行の箇所と引用が替わる', P().length === 2 && P()[1].book === 'ISA' && P()[1].verse === null && P()[1].quotes.map((q) => q.id).sort().join() === (await ids(page)).sort().join() && P()[1].body === JOHN);
  await paste(page, JOHN);
  await paste(page, JOHN);
  check('3 もう出会っている教父は、知らせない', P().length === 4 && !(await vis(page, '#pl-meet')) && (await vis(page, '#pl-voice')));
  be.fail = 'pastel_pastes';
  await paste(page, textOf('詩篇23:1-6'));
  check('1 保存できなければ、そう知らせて「もう一度保存する」を出す', P().length === 4 && (await page.textContent('#pl-save-t')) === '保存できませんでした' && (await page.textContent('#pl-save-go')) === 'もう一度保存する' && (await vis(page, '#pl-voice')));
  be.fail = null; be.loseReply = true;
  await page.click('#pl-save-go'); await settle(page);
  check('1 届いたのに返事だけ失われた場合も、失敗として知らせる', P().length === 5 && (await page.textContent('#pl-save-t')) === '保存できませんでした');
  await page.click('#pl-save-go'); await settle(page);
  check('1 もう一度送っても2行にならない', P().length === 5 && (await page.textContent('#pl-save-t')) === '保存しました');
  const before = be.posts.length;
  await paste(page, 'あ'.repeat(20001) + '\nルカ 2:1');
  check('1 長すぎる文は、切らずに、保存していないことを知らせる', be.posts.length === before && (await page.textContent('#pl-save-t')).includes('保存していません'));

  /* 4. 記録する */
  await paste(page, JOHN);
  const first = page.locator('#pl-result li[data-id]').first(), fid = await first.getAttribute('data-id'), quote = await first.locator('.pl-quote').textContent();
  await first.locator('[data-rec]').click();
  await page.waitForFunction((i) => document.querySelector(`#pl-result [data-rec="${i}"]`).textContent === '記録済み', fid);
  check('4 「記録する」で FishGate の記録に入り、「記録済み」になる', K().length === 1 && K()[0].kind === 'pastel' && K()[0].citation === fid && (await first.locator('[data-rec]').isDisabled()));
  check('4 記録に、未確認の下訳の状態と出典が残る', K()[0].body.startsWith('【未確認の下訳】') && K()[0].body.includes(quote) && K()[0].body.includes('CC BY-SA 4.0'));
  await page.reload(); await ready(page);
  await paste(page, JOHN);
  await page.waitForFunction((i) => document.querySelector(`#pl-result [data-rec="${i}"]`).textContent === '記録済み', fid);
  check('4 開き直しても「記録済み」。ほかの引用は「記録する」のまま', (await page.locator('[data-rec]:visible', { hasText: '記録する' }).count()) === (await page.locator('#pl-result li[data-id]').count()) + 1 - 1);
  /* 証人のカードの「記録する」も同じ扱い。顔を切り替えて戻っても「記録済み」（#872） */
  const said = page.locator('#pl-voice .pl-said');
  await said.locator('[data-rec]').click();
  await page.waitForFunction(() => document.querySelector('#pl-voice [data-rec]').textContent === '記録済み');
  const faces = page.locator('#pl-voice [data-face]');
  await faces.nth(1).click(); await faces.first().click();
  await page.waitForFunction(() => document.querySelector('#pl-voice [data-rec]').textContent === '記録済み');
  check('4 証人のカードから記録でき、顔を切り替えて戻っても「記録済み」', K().length === 2 && !(await faces.nth(1).getAttribute('aria-pressed') === 'true'));
  K().splice(1);

  /* 3. 集まったもの */
  await page.click('#pl-door');
  await page.waitForSelector('#pl-rows');
  const lv = await page.$$eval('.pl-heat .pl-cell', (l) => ({ n: l.length, hit: l.filter((x) => x.dataset.l !== '0').length, color: new Set(l.map((x) => getComputedStyle(x).backgroundColor)).size }));
  const chapters = new Set(P().map((r) => r.book + r.chapter)).size;
  check('3 ヒートマップ：聖書の全1189章のうち、貼った章だけに青の濃淡がつく', lv.n === 1189 && lv.hit === chapters && lv.color >= 3, JSON.stringify(lv));
  const authors = await page.$$eval('details[data-author]', (l) => l.map((x) => x.dataset.author));
  await page.locator('details[data-author] > summary').first().click();
  await page.waitForFunction(() => { const q = document.querySelector('details[data-author][open] .pl-quote'); return q && q.textContent.length > 5; });
  const card = await page.locator('details[data-author][open]').textContent();
  check('3 棚：教父のカードに時代・土地・紹介、開くと出会った引用が「未確認の下訳」つきで並ぶ', authors.length > 0 && /時代の目安 .+土地 /.test(card) && card.includes('未確認の下訳') && card.includes('紹介の出典'));
  check('3 点数・バッジ・肖像・達成率が無い', (await page.locator('#pl-coll img, #pl-coll .app-badge').count()) === 0 && !/点|％|%|バッジ|達成|\d+\s*\/\s*\d+/.test(await page.evaluate(() => { const c = document.getElementById('pl-coll-body').cloneNode(true); c.querySelectorAll('.pl-quote, .pl-row-t, .pl-src').forEach((x) => x.remove()); return c.textContent; })));
  check('3 確認済みと名乗らない', !/確認済/.test(await page.textContent('body')));
  await shot(page, 'acct-collection');

  /* 2. 再表示 */
  const n0 = P().length, want = P().find((r) => r.book === 'PSA');
  await page.locator(`#pl-rows [data-open="${want.id}"]`).click();
  await page.waitForSelector('#pl-result:not([hidden])');
  check('2 一覧から、自分の貼った文と、そのとき出会った引用に戻れる（新しく保存しない）', (await page.textContent('#pl-pasted')) === want.body && (await ids(page)).slice().sort().join() === want.quotes.map((q) => q.id).sort().join() && P().length === n0 && (await page.textContent('#pl-save-t')).endsWith('に保存しました'));
  await page.goBack();
  check('2 ブラウザの「戻る」で、集まったものに戻る', await vis(page, '#pl-rows'));
  check('5 削除・書き出しはその場にあり、アカウント設定は補助の入口1つ', (await page.locator('#pl-coll [data-export]').count()) === 2 && (await page.locator('#pl-coll [data-del="all"]').count()) === 1
    && (await page.locator('#pl-coll [data-del]').count()) === n0 + 1 && (await page.locator('#pl-coll a[href^="/account"]').count()) === 1 && (await page.getAttribute('#pl-manage', 'href')) === '/account?return=%2Fpastel%23collection#pastel');
  check('集まったものにキャラの絵が無い', (await page.locator('#pl-coll svg').count()) === 0);
  {
    const file = async (kind) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(`#pl-coll [data-export="${kind}"]`)]); return [d.suggestedFilename(), fs.readFileSync(await d.path(), 'utf8')]; };
    const [tn, t] = await file('txt'), [jn, j] = await file('json'), data = JSON.parse(j), flat = (s) => s.replace(/\s+/g, '');
    check('5 その場で書き出す（.txt）：貼った文・出会った引用・下訳の状態・CC BY-SA', /^moreskosh-pastel-\d{8}\.txt$/.test(tn) && P().every((r) => flat(t).includes(flat(r.body.slice(0, 200)))) && t.includes('未確認の下訳') && t.includes('CC BY-SA 4.0') && page.url().endsWith('/pastel#collection'));
    check('5 その場で書き出す（.json）：全件の文・箇所・日時・引用と訳文', /\.json$/.test(jn) && data.pastel.length === n0 && data.pastel.every((r) => r.body && r.book && r.created_at && r.quotes.every((q) => q.id && q.status && q.ja)));
    const gone = await page.locator('#pl-rows [data-del]').first().getAttribute('data-del');
    await page.locator('#pl-rows [data-del]').first().click();
    check('5 削除は確認を挟む', (await vis(page, '#pl-confirm')) && P().length === n0);
    await page.click('#pl-confirm [data-no]');
    check('5 「やめる」で何も消えない（その場）', !(await vis(page, '#pl-confirm')) && P().length === n0);
    const keep = P().map((r) => ({ ...r }));
    await page.locator('#pl-rows [data-del]').first().click(); await page.click('#pl-confirm [data-yes]');
    await page.waitForFunction((n) => document.querySelectorAll('#pl-rows li').length === n, n0 - 1);
    check('5 1件だけ、その場で消える', P().length === n0 - 1 && !P().some((r) => r.id === gone) && (await page.textContent('#pl-coll-body')).includes('消しました。'));
    await shot(page, 'acct-manage');
    await page.click('#pl-coll [data-del="all"]'); await page.click('#pl-confirm [data-yes]');
    await page.waitForSelector('#pl-coll-body .pl-none');
    check('5 すべて消すと、その場で空になる。FishGate の記録は残る', P().length === 0 && K().length === 1 && (await page.locator('#pl-rows').count()) === 0);
    keep.forEach((r) => P().push(r));   /* 後の検査のために戻す */
  }

  /* 5. アカウント設定 */
  await page.goto(base + '/account?return=%2Fpastel%23collection#pastel');
  await page.waitForSelector('#pastel:not([hidden])');
  check('5 アカウント設定に、貼った文が並ぶ', (await page.locator('#acct-pastel-list li').count()) === n0);
  const get = async (sel) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]); return fs.readFileSync(await d.path()); };
  const txt = (await get('#acct-export-txt')).toString('utf8'), docx = (await get('#acct-export-docx')).toString('utf8'), js = JSON.parse((await get('#acct-export')).toString('utf8'));
  const allIds = [...new Set(P().flatMap((r) => r.quotes.map((q) => q.id)))];
  const flat = (s) => s.replace(/\s+/g, '');
  for (const [n, s] of [['テキスト', txt], ['Word', docx]]) check(`5 書き出し（${n}）：貼った文・日時・出会った引用・翻訳状態が全件入る`, P().every((r) => flat(s.replace(/<[^>]+>/g, '')).includes(flat(r.body).slice(0, 40).replace(/&/g, '&amp;'))) && allIds.every((i) => s.includes(`${i}・未確認の下訳`)) && s.includes('記録した PasteL の引用') && s.includes('2026-12-24'));
  check('5 書き出し（全部の控え）：全件の文・箇所・日時・引用・状態・訳文', js.pastel.length === n0 && js.pastel.every((r) => r.body && r.book && r.created_at && r.quotes.every((q) => q.id && q.status && q.ja)) && js.pastel_notice.includes('CC BY-SA 4.0'));
  await page.locator('#acct-pastel-list [data-id]').first().click();
  await page.click('#acct-pastel-cancel');
  check('5 「やめる」で何も消えない', P().length === n0);
  const gone = await page.locator('#acct-pastel-list [data-id]').first().getAttribute('data-id');
  await page.locator('#acct-pastel-list [data-id]').first().click();
  await page.click('#acct-pastel-go');
  await page.waitForFunction(() => document.getElementById('acct-pastel-msg').textContent === '消しました。');
  check('5 1件だけ消える', P().length === n0 - 1 && !P().some((r) => r.id === gone) && (await page.locator('#acct-pastel-list li').count()) === n0 - 1);
  await shot(page, 'acct-settings');
  P().push({ ...P()[0], id: 'aaaaaaaa-0000-4000-8000-000000000001', user_id: OTHER.id, body: '他の人の文' });
  await page.click('#acct-pastel-delete'); await page.click('#acct-pastel-go');
  await page.waitForFunction(() => document.getElementById('acct-pastel-list').hidden);
  check('5 全部消すと自分の分が無くなる。他の人の分と FishGate の記録は残る', P().length === 1 && P()[0].user_id === OTHER.id && K().length === 1);

  /* 4. FishGate の記録タブ */
  await page.goto(base + '/prep/jhn/1-1-14');
  await page.waitForSelector('.cmp-main, #cmp-main, main');
  await page.waitForFunction(() => document.body.textContent.includes('PasteL の引用'), null, { timeout: 30000 }).catch(async () => { const b = page.locator('button:has-text("記録")').first(); if (await b.count()) await b.click(); });
  const seen = await page.waitForFunction(() => document.body.textContent.includes('【未確認の下訳】'), null, { timeout: 15000 }).then(() => true, () => false);
  check('4 FishGate の記録に「PasteL の引用」として、下訳の状態つきで出る', seen && (await page.textContent('body')).includes('PasteL の引用'));
  await shot(page, 'acct-fishgate');

  /* 画面に前の人の文を残さない */
  await page.goto(base + '/pastel'); await ready(page);
  await paste(page, JOHN);
  await page.evaluate(() => window.Account.signOut('local'));
  await page.waitForFunction(() => document.getElementById('pl-door').textContent === 'ログイン');
  check('ログアウトすると、貼った文・保存の表示・「記録する」が画面から消える', !(await vis(page, '#pl-lead')) && !(await vis(page, '#pl-saved')) && (await page.inputValue('#pl-input')) === '');
  const nOut = P().length;
  await paste(page, textOf('詩篇23:1-6'));
  check('ログアウト後に貼った文は保存しない', P().length === nOut && !(await vis(page, '#pl-save')) && (await page.locator('[data-rec]:visible').count()) === 0);
  await ctx.close();

  /* 別のアカウント・利用資格なし */
  be.user = OTHER; be.plan = false;
  const o = await open(be, { ...devices['iPhone 13'], defaultBrowserType: undefined });
  await o.page.click('#pl-door'); await o.page.waitForSelector('#pl-rows');
  check('別のアカウントには、自分の分だけが出る', (await o.page.locator('#pl-rows li').count()) === 1);
  await o.page.click('#pl-door');
  await paste(o.page, JOHN);
  check('利用資格が無くても、貼った文は保存できる', P().filter((r) => r.user_id === OTHER.id).length === 2);
  check('6 iPhone 幅：保存した結果がはみ出さない', await fits(o.page));
  await shot(o.page, 'iphone-acct-result');
  await o.page.locator('[data-rec]').first().click();
  await o.page.waitForSelector('.pl-rec-msg');
  check('4 利用資格が無いときは、記録せずに案内を出す', K().length === 1 && (await o.page.textContent('.pl-rec-msg')).includes('FishGate のご利用プラン') && (await o.page.locator('[data-rec]').first().textContent()) === '記録する' && (await fits(o.page)));
  await o.page.click('#pl-door'); await o.page.waitForSelector('#pl-rows');
  check('6 iPhone 幅：集まったものがはみ出さない', await fits(o.page));
  await shot(o.page, 'iphone-acct-collection');
  await o.page.locator('details[data-author] > summary').first().click();
  check('6 iPhone 幅：開いた棚がはみ出さない', await fits(o.page));
  await shot(o.page, 'iphone-acct-shelf');
  const under = await o.page.$$eval('a', (l) => l.filter((a) => getComputedStyle(a).textDecorationLine.includes('underline')).length);
  check('下線リンクが無い', under === 0);
  await o.page.goto(base + '/account#pastel'); await o.page.waitForSelector('#pastel:not([hidden])');
  check('6 iPhone 幅：アカウント設定がはみ出さない', await fits(o.page));
  await o.ctx.close();

  /* 読み込みに失敗しているとき */
  be.fail = 'pastel_pastes';
  const f = await open(be);
  check('一覧を読めないときは、保存されないと分かる表示にする', (await f.page.textContent('#pl-saved')).includes('保存されません') && !(await vis(f.page, '#pl-door')));
  be.fail = null;
  const nf = P().length;
  await paste(f.page, JOHN);
  await f.page.waitForFunction(() => window.PastelSave.state.on);
  check('つながっても、保存の表示の前に貼った文は自動では保存せず、押せば保存する', P().length === nf && (await f.page.textContent('#pl-save-go')) === 'アカウントに保存する');
  await f.page.click('#pl-save-go'); await settle(f.page);
  check('同上：押すと保存される', P().length === nf + 1 && (await f.page.textContent('#pl-save-t')) === '保存しました');
  await f.ctx.close();

  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' / '));
  await browser.close();
  srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
