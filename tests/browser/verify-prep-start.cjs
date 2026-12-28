#!/usr/bin/env node
/**
 * verify-prep-start.cjs — FishGate のはじめの3問（/prep/start、キュー #668）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   S1. 配信：/prep/start・/prep/start/ が prep-start.html。LP の CTA 2か所が /prep/start。LP に流れの1行
 *   S2. 未ログインで3問に答えられる：既定は日本語＋ギリシャ語。1つも選ばないと進めない。選択肢は日本語／英語／ギリシャ語の3つだけ（#703）。戻る・進む・何問目か
 *   S3. 登録前に通信を送らない：回答の最中・完成まで、Supabase への要求がなく、POST/PUT 等の書き込みもない
 *   S4. 回答 → 構成：日本語＋ギリシャ語 → mats＝greek・tr:JA1955、read＝greek、完成画面の要約＝ギリシャ語／口語訳／語義。
 *       #723：列はプリセットの並び（see＋あとで＝口語訳→原語）。チップは置いたものだけ（開く面・列・右の面のタブ）。主ボタンは「登録して開く」
 *       Q3 の2択で insp.tab が dict／dist（dist のとき insp.dist＝author）。並び順（ギリシャ語→日本語→英語→その他）。ギリシャ語なしの read
 *   S5. 既に構成がある端末：上書き確認が出る。「変えない」で今の並びのまま。「変える」で材料・初期タブだけが替わり、ほかの設定は残る
 *   S6. 再開：完成画面から開き直しても同じ画面（回答キーが残る）。登録せずに離れても構成は残る
 *   S7. 登録後：トライアル未開始なら「2週間無料ではじめる」。押すと start_trial が1回呼ばれ、回答キーが消えて dashboard。構成は残る
 *       #723：行き先は dashboard でなくワークスペース（続きの箇所が無ければ /prep/jhn/1）
 *   S8. 既に使える状態（契約）で /prep/start を開くと、アンケートを出さず dashboard へ。回答キーは消える
 *   S9. 開いたワークスペースの材料・右の面が回答どおり。Q2「取り込む」の人には取り込みの案内が1回だけ出る（「あとで」には出ない）
 *   S11. #700：進捗バー（3分割・点灯数・位置・読み上げ）・Q2 の確認文・Q3「横に何を置くか」（各選択の最初に開く面・チップ）・旧回答（look）・reduced-motion
 *   S10. スマホ幅・PC 幅で横にはみ出さない（SHOTS=<dir> でスクリーンショット）
 *
 * 実行：node tests/browser/verify-prep-start.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, signInContext } = require('./lib/account-session.cjs');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1280, height: 900 };
const SP = { width: 390, height: 844 };
const ANS = 'prep_start_answers_v1';
const CFG = 'compare_config_v1';

const cfgOf = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), CFG);
const ansOf = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), ANS);
const chipsOf = (page) => page.$$eval('#st-chips li', (l) => l.map((x) => x.textContent.trim()));
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);

/* ログイン中（トライアル未開始・契約なし）の Supabase の応答を state で作る */
async function trialContext(browser, state) {
  const ctx = await browser.newContext({ viewport: PC });
  const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (/\/rest\/v1\/collected_items$/.test(p)) return route.fulfill(json(200, []));
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, []));
    if (/rpc\/is_(student|monitor)$/.test(p)) return route.fulfill(json(200, false));
    if (p === '/rest/v1/rpc/is_trial') return route.fulfill(json(200, state.active));
    if (p === '/rest/v1/trial_grants') return route.fulfill(json(200, state.row ? [state.row] : []));
    if (p === '/rest/v1/rpc/start_trial') {
      state.starts = (state.starts || 0) + 1;
      state.row = { started_at: new Date().toISOString(), expires_on: '2099-01-14' }; state.active = true;
      return route.fulfill(json(200, [{ expires_on: state.row.expires_on, started: true }]));
    }
    return route.fulfill(json(404, { message: 'not mocked' }));
  });
  await ctx.addInitScript(({ key, s }) => {
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson() });
  return ctx;
}

async function answer(page, { langs, imp, look }) {
  await page.waitForSelector('#st-q1:not([hidden])');
  for (const v of ['ja', 'en', 'grc']) {
    const c = page.locator(`input[name=lang][value=${v}]`);
    if ((await c.isChecked()) !== langs.includes(v)) await c.setChecked(langs.includes(v));
  }
  await page.click('#st-next');
  await page.locator(`input[name=imp][value=${imp}]`).check();
  await page.click('#st-next');
  await page.locator(`input[name=side][value=${look}]`).check();
  await page.click('#st-next');
}

/* #869：「進む」はいつも押せる。選ばないまま押すと、知らせが出て進まない（押す前は出ていない） */
async function stuck(page, n) {
  const before = await page.textContent(`#st-q${n}-msg`);
  await page.click('#st-next');
  return before === '' && (await page.isVisible(`#st-q${n}`)) && /選んでください/.test(await page.textContent(`#st-q${n}-msg`));
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const get = (p) => new Promise((resolve, reject) => require('http').get(base + p, (r) => { let b = ''; r.setEncoding('utf8'); r.on('data', (c) => { b += c; }); r.on('end', () => resolve({ status: r.statusCode, body: b })); }).on('error', reject));
  try {
    /* ── S1 配信・LP ── */
    const startHtml = fs.readFileSync(path.join(PUB, 'prep-start.html'), 'utf8');
    for (const p of ['/prep/start', '/prep/start/']) { const r = await get(p); check(`S1 ${p} が prep-start.html`, r.status === 200 && r.body === startHtml, `status=${r.status}`); }
    const lp = await get('/prep');
    const ctas = [...lp.body.matchAll(/<a class="fg-btn" href="([^"]+)">([^<]+)<\/a>/g)];
    check('S1 LP の CTA 2か所は「あなただけのワークスペースをつくろう」→ /prep/start', ctas.length === 2 && ctas.every((m) => m[1] === '/prep/start' && m[2] === 'あなただけのワークスペースをつくろう'), JSON.stringify(ctas.map((m) => m.slice(1))));
    check('S1 LP の CTA の下に「カード登録なし。3つの質問ですぐ試せます。」の1行（#733 で注意書きを1行にした）', (lp.body.match(/カード登録なし。<\/span><span class="fg-ph">3つの質問ですぐ試せます。/g) || []).length === 2);
    check('S1 LP に /prep/home への CTA が残っていない', !/class="fg-btn" href="\/prep\/home"/.test(lp.body));

    /* ── S2〜S4 未ログイン ── */
    const ctx = await browser.newContext({ viewport: SP });
    const page = await ctx.newPage();
    const reqs = [];
    const errs = [];
    page.on('request', (r) => reqs.push({ url: r.url(), method: r.method(), body: r.postData() }));
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(base + '/prep/start', { waitUntil: 'networkidle' });
    await page.waitForSelector('#st-q1:not([hidden])');
    const def = await page.$$eval('input[name=lang]', (l) => l.filter((x) => x.checked).map((x) => x.value));
    check('S2 Q1 の既定は日本語とギリシャ語', JSON.stringify(def) === JSON.stringify(['ja', 'grc']), JSON.stringify(def));
    check('S2 Q1 の文言と選択肢', (await page.textContent('#st-q1-h')) === '聖書研究で使う言語は？' && /日本語[\s\S]*英語[\s\S]*ギリシャ語/.test(await page.textContent('#st-q1-opts')) && !/その他/.test(await page.textContent('#st-q1')) && (await page.$$('input[name=lang]')).length === 3 && (await page.$$('input[name=other]')).length === 0);
    check('S2 何問目かが分かる（1 / 3）', (await page.textContent('#st-prog')) === '1 / 3');
    await shot(page, 'sp-q1');
    await page.locator('input[name=lang][value=ja]').uncheck();
    await page.locator('input[name=lang][value=grc]').uncheck();
    check('S2 1つも選ばないと進めない（理由の文あり）', (await stuck(page, 1)) && /1つ以上/.test(await page.textContent('#st-q1-msg')));
    await page.locator('input[name=lang][value=ja]').check();
    await page.locator('input[name=lang][value=grc]').check();
    await page.click('#st-next');
    check('S2 Q2 の文言と進行（2 / 3）。戻れる', (await page.textContent('#st-q2-h')) === 'いつも使う訳を取り込みますか？' && (await page.textContent('#st-prog')) === '2 / 3' && /取り込む[\s\S]*あとで/.test(await page.textContent('#st-q2')) && !(await page.$eval('#st-back', (b) => b.hidden)));
    check('S2 Q2 は選ぶまで進めない', await stuck(page, 2));
    await shot(page, 'sp-q2');
    await page.click('#st-back');
    check('S2 戻ると Q1（回答は保たれる）', (await page.textContent('#st-prog')) === '1 / 3' && (await page.locator('input[name=lang][value=grc]').isChecked()));
    await page.click('#st-next');
    await page.locator('input[name=imp][value=later]').check();
    await page.click('#st-next');
    check('S2 Q3 の文言（3 / 3。#700：横に何を置くか）', (await page.textContent('#st-q3-h')) === '聖書研究で、横に何を置きますか？' && (await page.textContent('#st-prog')) === '3 / 3' && /すでにお使いの聖書研究のソフトの横に[\s\S]*紙の聖書や注解書の横に[\s\S]*まず、何ができるか見てみたい/.test(await page.textContent('#st-q3')));
    await shot(page, 'sp-q3');
    await page.locator('input[name=side][value=see]').check();
    await page.click('#st-next');
    await page.waitForSelector('#st-done:not([hidden])');
    await page.waitForSelector('#st-out:not([hidden])');
    /* #723：チップは置いたものだけ（開く面・列の並び・右の面のタブ）。see＋あとで＝読むで開き、比較の列は 口語訳 → 原語 */
    check('S4 完成画面のチップ＝読む／口語訳／原語／語義（#723）', JSON.stringify(await chipsOf(page)) === JSON.stringify(['読む', '口語訳', '原語', '語義']), JSON.stringify(await chipsOf(page)));
    /* #723：主ボタンは「登録して開く」、その下に「カード登録なし。学生の方は、登録のあと申告だけで無料です」（学生の行は主ボタンの下の1行にまとめた） */
    check('S4 完成画面の文言（見出し・変えられる旨・主ボタン「登録して開く」と下の1行）', (await page.textContent('#st-done-h')) === 'あなたのワークスペースができました' && /材料や、最初に開く画面は、ワークスペースの中でいつでも変えられます。/.test(await page.textContent('#st-done')) && (await page.textContent('#st-save')) === '登録して開く' && (await page.textContent('#st-save-sub')) === 'カード登録なし。学生の方は、登録のあと申告だけで無料です' && !/先に登録が要ります/.test(await page.textContent('#st-out')) && !/文語訳・語順表示・分布の各チップ/.test(await page.textContent('#st-done')));
    check('S4 Q2「あとで」には取り込みの案内を添えない', await page.$eval('#st-import-note', (e) => e.hidden));
    await shot(page, 'sp-done');
    const c1 = await cfgOf(page);
    /* #723：see＋あとで → 比較の列は 口語訳 → 原語（並びは回答どおりに保つ matsKeep）、読むで開く */
    check('S4 構成：mats＝tr:JA1955・greek（#723）、read＝greek、insp.tab＝dict、読むで開く', c1 && JSON.stringify(c1.mats) === JSON.stringify(['tr:JA1955', 'greek']) && c1.matsKeep === true && c1.read === 'greek' && c1.insp.tab === 'dict' && c1.m.lane === 'read', JSON.stringify(c1));
    check('S3 登録前：Supabase への通信なし・書き込み（POST/PUT 等）なし・回答の送信なし', !reqs.some((r) => /supabase\.co/.test(r.url)) && !reqs.some((r) => r.method !== 'GET' && r.method !== 'HEAD') && !reqs.some((r) => r.body), JSON.stringify(reqs.filter((r) => /supabase|[?&]/.test(r.url) || r.method !== 'GET').slice(0, 5)));
    const a1 = await ansOf(page);
    check('S3 回答は端末内（prep_start_answers_v1）だけ。回答時刻を持たない', a1 && a1.langs.includes('ja') && a1.side === 'see' && !Object.keys(a1).some((k) => /time|at|date|ts/i.test(k)), JSON.stringify(a1));
    /* S6 再開 */
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#st-done:not([hidden])');
    check('S6 開き直すと完成画面から再開（回答キーも構成も残る。#723：チップは4つ）', (await chipsOf(page)).length === 4 && !!(await ansOf(page)) && !!(await cfgOf(page)));
    /* 登録の導線 */
    await page.click('#st-save');
    check('S7 主ボタンで Google／メールの登録が出る', await page.isVisible('#st-google') && await page.isVisible('#st-email-form'));
    await shot(page, 'sp-done-login');
    check('S3 登録前の画面でも、エラーなし', errs.length === 0, errs.join(' | '));
    await ctx.close();

    /* ── S4 Q3 分布・並び順 ── */
    for (const [name, spec, exp] of [
      /* #723：列はプリセットの並び（最大3）。内蔵の訳は日本語なら口語訳、日本語と英語の両方なら口語訳と WEB（#869。3つを超えてよい）。右の面の分布は著者別が最初（paper）。分布のチップは tool だけ */
      ['紙の横（#723：口語訳→原語→自分の訳文。語義・分布は著者別）', { langs: ['ja', 'grc'], imp: 'later', look: 'paper' }, { mats: ['tr:JA1955', 'greek', 'slot:own'], read: 'greek', tab: 'dict', dist: 'author', chip: '手元の訳', left: 'read' }],
      ['並び（see＋あとで＝内蔵の訳→原語。日本語と英語なら口語訳→WEB。#869）', { langs: ['en', 'grc', 'ja'], imp: 'later', look: 'see' }, { mats: ['tr:JA1955', 'tr:WEB', 'greek'], read: 'greek', tab: 'dict' }],
      ['3言語・ソフトの横（#869：4つ並ぶ）', { langs: ['ja', 'en', 'grc'], imp: 'later', look: 'tool' }, { mats: ['greek', 'slot:imp', 'tr:JA1955', 'tr:WEB'], read: 'greek', tab: 'cmp', chip: 'WEB', left: 'text' }],
      ['3言語・取り込む（#869：手元の訳→原語の後に口語訳→WEB）', { langs: ['ja', 'en', 'grc'], imp: 'yes', look: 'see' }, { mats: ['slot:imp', 'greek', 'tr:JA1955', 'tr:WEB'], read: 'greek', tab: 'cmp', chip: 'WEB', left: 'text' }],
      ['ギリシャ語なし：read は先頭の訳（#723：原語の列は置かない）', { langs: ['en', 'ja'], imp: 'later', look: 'see' }, { mats: ['tr:JA1955', 'tr:WEB'], read: 'tr:JA1955', tab: 'dict' }],
    ]) {
      const c = await browser.newContext({ viewport: SP });
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await answer(p, spec);
      await p.waitForSelector('#st-done:not([hidden])');
      const cfg = await cfgOf(p);
      check(`S4 ${name}`, cfg && JSON.stringify(cfg.mats) === JSON.stringify(exp.mats) && cfg.read === exp.read && cfg.insp.tab === exp.tab && (!exp.dist || cfg.insp.dist === exp.dist), JSON.stringify(cfg));
      if (exp.chip) check('S4 置いた列のチップ（#723）', (await chipsOf(p)).includes(exp.chip), JSON.stringify(await chipsOf(p)));
      await c.close();
    }

    /* ── S5 既に構成がある端末 ── */
    for (const choice of ['no', 'yes']) {
      const c = await browser.newContext({ viewport: SP });
      await c.addInitScript((k) => { if (!localStorage.getItem(k) && !sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify({ layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'tr:BUN', 'tr:WEB'], read: 'tr:BUN', insp: { tab: 'collected' }, font: 2 })); sessionStorage.setItem('seeded', '1'); } }, CFG);
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await answer(p, { langs: ['ja', 'grc'], imp: 'later', look: 'see' });
      await p.waitForSelector('#st-overwrite:not([hidden])');
      check(`S5 既存の構成があると上書き確認が出る（${choice}）`, (await p.textContent('#st-overwrite-t')) === '今のワークスペースの並びを、回答に合わせて変えますか' && !(await p.isVisible('#st-done')) && JSON.stringify((await cfgOf(p)).mats) === JSON.stringify(['greek', 'tr:BUN', 'tr:WEB']));
      if (choice === 'no') {
        await shot(p, 'sp-overwrite');
        await p.click('#st-ow-no');
        await p.waitForSelector('#st-done:not([hidden])');
        const cfg = await cfgOf(p);
        /* #723：チップは今の構成から（開く面＝構成に m が無いので回答の面「読む」、列、右の面のタブ＝記録はチップにしない）。原語の名前は「原語」 */
        check('S5 「変えない」：今の並びのまま（左面の初期タブも）。チップも今の並び', JSON.stringify(cfg.mats) === JSON.stringify(['greek', 'tr:BUN', 'tr:WEB']) && cfg.read === 'tr:BUN' && cfg.insp.tab === 'collected' && cfg.panes[0] === 'text' && JSON.stringify((await chipsOf(p)).slice(1, 4)) === JSON.stringify(['原語', '文語訳', 'WEB']), JSON.stringify(await chipsOf(p)));
      } else {
        await p.click('#st-ow-yes');
        await p.waitForSelector('#st-done:not([hidden])');
        const cfg = await cfgOf(p);
        check('S5 「変える」：材料（#723：口語訳→原語）・「読む」・初期タブだけ替わり、ほかの設定（文字サイズ）は残る', JSON.stringify(cfg.mats) === JSON.stringify(['tr:JA1955', 'greek']) && cfg.read === 'greek' && cfg.insp.tab === 'dict' && cfg.panes[0] === 'read' && cfg.panes[1] === 'insp' && cfg.layout === '2h' && cfg.font === 2, JSON.stringify(cfg));
        /* 答えなおしても、この画面が書いた構成には確認を出さない */
        await p.click('#st-redo');
        await p.waitForSelector('#st-q1:not([hidden])');
        check('S5 答えなおし：Q1 へ戻り、回答は保たれる', (await p.textContent('#st-prog')) === '1 / 3' && (await p.locator('input[name=lang][value=grc]').isChecked()));
      }
      await c.close();
    }

    /* ── S7 登録後（トライアル未開始）→ 開始 → ワークスペース ── */
    {
      const state = { row: null, active: false };
      const c = await trialContext(browser, state);
      const p = await c.newPage();
      /* 回答済み（取り込む・分布）の端末でログイン後に戻ってきた状態を作る */
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await p.waitForSelector('#st-q1:not([hidden])');
      await answer(p, { langs: ['ja', 'en', 'grc'], imp: 'yes', look: 'paper' });
      await p.waitForSelector('#st-done:not([hidden])');
      await p.waitForSelector('#st-in:not([hidden])');
      await p.waitForSelector('#st-trial:not([hidden])');
      check('S7 ログイン済み・未開始：「2週間無料ではじめる」と添え書き。登録の主ボタンは出ない', (await p.textContent('#st-trial')) === '2週間無料ではじめる' && (await p.isVisible('#st-trial-note')) && !(await p.isVisible('#st-save')) && !(await p.isVisible('#st-login')));
      check('S4 Q2「取り込む」：手元の訳をワークスペースの「読むもの」「比較する翻訳」から持ち込める旨を添える', (await p.isVisible('#st-import-note')) && /手元の訳は、ワークスペースの「読むもの」「比較する翻訳」から持ち込めます/.test(await p.textContent('#st-import-note')));
      check('S7 ログイン済み案内（#703）：「カード登録なし。」だけで価格の行はなく、学生申告の案内は「登録のあと」の文', (await p.textContent('#st-trial-note')) === 'カード登録なし。' && !/¥1,000/.test(await p.textContent('#st-in')) && (await p.textContent('#st-in a[href="/account/student"]')) === '学生の方は、登録のあと申告だけで無料です');
      check('S7 押す前は回答キーが残る', !!(await ansOf(p)));
      await shot(p, 'pc-done-signedin');
      await p.click('#st-trial');
      /* #723：登録の後はホームを通さず、ワークスペース（続きの箇所が無ければヨハネ1章）へ */
      await p.waitForURL('**/prep/jhn/1', { timeout: 15000 });
      await p.waitForSelector('.cmp-pane', { timeout: 20000 });
      check('S7 押すと start_trial が1回呼ばれ、ワークスペース（/prep/jhn/1）が開く（#723：ホームを通さない）', state.starts === 1 && new URL(p.url()).pathname === '/prep/jhn/1', `starts=${state.starts}`);
      check('S7 開いたあと：回答キーは消え、構成は残る', (await ansOf(p)) === null && !!(await cfgOf(p)));
      /* S9 ワークスペース（#723：登録の後に直接開いた /prep/jhn/1 で確かめる。取り込みの案内の帯は #771 で撤去） */
      await p.waitForFunction(() => window.__compare && window.__compare.state.ref && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
      await p.waitForTimeout(500);
      const ws = await p.evaluate(() => ({ cfg: window.__compare.config, insp: window.__compare.inspector(), hint: document.querySelector('#cmp-hint') && !document.querySelector('#cmp-hint').hidden ? document.querySelector('#cmp-hint').textContent : '' }));
      check('S9 ワークスペースの材料・左面・右の面が回答どおり（#723 paper＋取り込む：持ち込んだ訳→原語→自分の訳文、#869 日本語＋英語：口語訳→WEB／#901：左は読む・右は「比較」で開く／分布は著者別）', JSON.stringify(ws.cfg.mats) === JSON.stringify(['slot:imp', 'greek', 'slot:own', 'tr:JA1955', 'tr:WEB']) && ws.cfg.read === 'greek' && ws.cfg.panes[0] === 'read' && ws.insp.tab === 'cmp' && ws.insp.dist === 'author', JSON.stringify([ws.cfg.mats, ws.insp]));
      check('S9 Q2「取り込む」：取り込みの案内の帯は出さず、置き場所の行に持ち込みの入口の案内が読める（#867）', !/取り込/.test(ws.hint) && /「比較する翻訳」の「手元の訳を持ち込む」/.test(await p.textContent('.cmp-slot[data-slot="imp"]')), ws.hint);
      await shot(p, 'pc-workspace-after-start');
      await p.reload({ waitUntil: 'networkidle' });
      await p.waitForSelector('.cmp-pane', { timeout: 20000 });
      const again = await p.evaluate(() => { const h = document.querySelector('#cmp-hint'); return h && !h.hidden ? h.textContent : ''; });
      check('S9 案内は1回だけ（開き直すと取り込みの案内は出ない）', !/取り込んで、原語と見比べられます/.test(again), again);
      await c.close();
    }
    /* 「あとで」には取り込みの案内が出ない */
    {
      const c = await browser.newContext({ viewport: PC });
      await signInContext(c);
      const p = await c.newPage();
      await p.goto(base + '/prep/jhn/1-1-3', { waitUntil: 'networkidle' });
      await p.waitForSelector('.cmp-pane', { timeout: 20000 });
      const h = await p.evaluate(() => { const e = document.querySelector('#cmp-hint'); return e && !e.hidden ? e.textContent : ''; });
      check('S9 印が無ければ（「あとで」・従来）取り込みの案内は出さない（従来の順路の案内のまま）', !/取り込んで、原語と見比べられます/.test(h), h);
      await c.close();
    }

    /* ── S8 既に使える状態（契約） ── */
    {
      const c = await browser.newContext({ viewport: SP });
      await signInContext(c);
      await c.addInitScript(({ k, v }) => { if (!sessionStorage.getItem('s8')) { sessionStorage.setItem('s8', '1'); localStorage.setItem(k, v); } }, { k: ANS, v: JSON.stringify({ v: 1, step: 2, langs: ['ja'], others: [], imp: null, look: null, done: false }) });
      const p = await c.newPage();
      let sawSurvey = false;
      p.on('framenavigated', async () => { /* noop */ });
      await p.goto(base + '/prep/start');
      await p.waitForURL('**/prep/home', { timeout: 15000 });
      await p.waitForSelector('#dsh-in:not([hidden])', { timeout: 15000 });
      check('S8 使える状態（契約）で /prep/start を開くと dashboard へ。回答キーは消える', new URL(p.url()).pathname === '/prep/home' && (await ansOf(p)) === null);
      void sawSurvey;
      await c.close();
    }
    /* 使えない状態で登録の途中に離れた人は、回答キーを残す（dashboard を開いても消さない） */
    {
      const state = { row: { started_at: '2026-11-01T00:00:00Z', expires_on: '2026-11-14' }, active: false };
      const c = await trialContext(browser, state);
      await c.addInitScript(({ k, v }) => { if (!sessionStorage.getItem('s8b')) { sessionStorage.setItem('s8b', '1'); localStorage.setItem(k, v); } }, { k: ANS, v: JSON.stringify({ v: 1, step: 3, langs: ['ja', 'grc'], others: [], imp: 'later', look: 'dict', done: true, applied: true }) });
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await p.waitForSelector('#st-in:not([hidden])');
      check('S8 使えない状態（トライアル終了）：アンケートの完成画面に、終了の案内。開始ボタンは出ない', !(await p.isVisible('#st-trial')) && (await p.isVisible('#st-used-note')) && !!(await ansOf(p)));
      await p.goto(base + '/prep/home', { waitUntil: 'networkidle' });
      await p.waitForSelector('#dsh-in:not([hidden])', { timeout: 15000 });
      check('S8 使えない状態で dashboard を開いても回答キーは残る（再開できる）', !!(await ansOf(p)));
      await c.close();
    }

    /* ── S11（#700）進捗バー・Q2 の確認文・Q3「横に何を置くか」・旧回答 ── */
    {
      const barOn = (p) => p.$$eval('#st-bar i', (l) => l.map((x) => x.classList.contains('on')));
      const c = await browser.newContext({ viewport: SP });
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await p.waitForSelector('#st-q1:not([hidden])');
      const order = await p.evaluate(() => { const t = document.querySelector('.st-top').getBoundingClientRect(), b = document.querySelector('#st-bar').getBoundingClientRect(), h = document.querySelector('#st-q1-h').getBoundingClientRect(); return t.bottom <= b.top + 1 && b.bottom <= h.top; });
      const bw = await p.evaluate(() => { const b = document.querySelector('#st-bar').getBoundingClientRect(), m = document.querySelector('#st-main'), cs = getComputedStyle(m), mw = m.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); return { h: b.height, w: b.width, mw, n: document.querySelectorAll('#st-bar i').length }; });
      check('S11 バー：見出し・数字の行 → バー → 質問文の順。3分割・高さ6px・本文幅いっぱい', order && bw.n === 3 && bw.h === 6 && Math.abs(bw.w - bw.mw) < 1.5, JSON.stringify(bw));
      check('S11 Q1：区切り1つが点く。progressbar に「3問中1問目」。区切りは読み上げ対象外', JSON.stringify(await barOn(p)) === '[true,false,false]' && (await p.getAttribute('#st-bar', 'role')) === 'progressbar' && (await p.getAttribute('#st-bar', 'aria-valuetext')) === '3問中1問目' && (await p.$$eval('#st-bar i', (l) => l.every((x) => x.getAttribute('aria-hidden') === 'true'))));
      const q1y = (await p.locator('#st-q1-h').boundingBox()).y;
      await shot(p, 'sp-bar-q1');
      await p.click('#st-next');
      const q2y = (await p.locator('#st-q2-h').boundingBox()).y;
      check('S11 Q2：区切り2つ。バーの位置・質問文の位置が問の間でずれない', JSON.stringify(await barOn(p)) === '[true,true,false]' && (await p.getAttribute('#st-bar', 'aria-valuetext')) === '3問中2問目' && q1y === q2y, `${q1y} ${q2y}`);
      check('S11 Q2 未選択：確認文は出ない。冒頭説明は外れている（#703）', (await p.textContent('#st-q2-confirm')) === '' && !/取り込みは、ワークスペースの中でいつでもできます。/.test(await p.textContent('#st-q2')) && !(await p.$('#st-q2 .st-lead')));
      const nextY0 = (await p.locator('#st-next').boundingBox()).y;
      await p.locator('input[name=imp][value=yes]').check();
      const yesTxt = await p.textContent('#st-q2-confirm');
      const nextY1 = (await p.locator('#st-next').boundingBox()).y;
      await shot(p, 'sp-q2-yes');
      await p.locator('input[name=imp][value=later]').check();
      const laterTxt = await p.textContent('#st-q2-confirm');
      const nextY2 = (await p.locator('#st-next').boundingBox()).y;
      check('S11 Q2：「取り込む」「あとで」で確認文が切り替わる（選択肢の下・小さい灰色・エラー色でない）。「進む」が跳ねない',
        yesTxt === '取り込みはワークスペースの中で行います。ここでは選ぶだけなので、このまま進んでください。' && laterTxt === 'あとからいつでも取り込めます。' && nextY0 === nextY1 && nextY1 === nextY2
        && !(await p.$eval('#st-q2-confirm', (e) => e.classList.contains('err'))) && (await p.getAttribute('#st-q2-confirm', 'aria-live')) === 'polite', `${nextY0} ${nextY1} ${nextY2}`);
      await p.locator('input[name=imp][value=yes]').check();
      await p.click('#st-next');
      check('S11 Q3：区切り3つ全部が点く。数字と一致', JSON.stringify(await barOn(p)) === '[true,true,true]' && (await p.textContent('#st-prog')) === '3 / 3');
      await p.click('#st-back');
      check('S11 戻る：Q2 に戻ると区切り2つ。選択済みの確認文が出ている', JSON.stringify(await barOn(p)) === '[true,true,false]' && /このまま進んでください/.test(await p.textContent('#st-q2-confirm')));
      await p.click('#st-next');
      const q3txt = await p.textContent('#st-q3');
      check('S11 Q3：質問・説明・3つの選択肢・効果の1行（#723）が仕様どおり。未選択では進めず、検証文は従来どおり',
        (await p.textContent('#st-q3-h')) === '聖書研究で、横に何を置きますか？' && q3txt.includes('一番近いものを選んでください。最初に開く画面が変わります。あとからいつでも切り替えられます。')
        && ['すでにお使いの聖書研究のソフトの横に', '紙の聖書や注解書の横に', 'まず、何ができるか見てみたい'].every((t) => q3txt.includes(t))
        /* #723：選択肢ごとの補足文は、対応表と食い違うので外し、問の下の効果の1行（選ぶ前は一般形）にした */
        && !q3txt.includes('1節ずつの比較と、語の意味から開きます') && (await p.textContent('#st-q3-eff')) === '選ぶと、最初の画面に置かれるものが決まります。'
        && (await stuck(p, 3)) && (await p.textContent('#st-q3-msg')) === 'どれか1つ選んでください。');
      await shot(p, 'sp-q3-all');
      await c.close();
      /* 完成画面：バーなし・Q3 ごとの最初に開く面とチップ */
      for (const [side, exp] of [
        /* #723：Q3 は開く面と列の並び（プリセット）を決める。tool の右の面は分布（著者別） */
        ['tool', { panes0: 'read', lane: 'text', tab: 'cmp', dist: 'author', mats: ['greek', 'slot:imp', 'tr:JA1955'], chips: ['1節ずつの比較', '原語', '手元の訳', '口語訳'] }],
        ['paper', { panes0: 'read', lane: 'read', tab: 'dict', dist: 'author', mats: ['tr:JA1955', 'greek', 'slot:own'], chips: ['読む', '口語訳', '原語', '手元の訳', '語義'] }],
        ['see', { panes0: 'read', lane: 'read', tab: 'dict', mats: ['tr:JA1955', 'greek'], chips: ['読む', '口語訳', '原語', '語義'] }],
      ]) {
        const c2 = await browser.newContext({ viewport: PC });
        const q = await c2.newPage();
        await q.goto(base + '/prep/start', { waitUntil: 'networkidle' });
        await answer(q, { langs: ['ja', 'grc'], imp: 'later', look: side });
        await q.waitForSelector('#st-done:not([hidden])');
        const cfg = await cfgOf(q);
        check(`S11 Q3＝${side}：左面 ${exp.panes0}・スマホ ${exp.lane}・右面 ${exp.tab}。列はプリセットの並び（#723）`, cfg.panes[0] === exp.panes0 && cfg.panes[1] === 'insp' && cfg.m.lane === exp.lane && cfg.insp.tab === exp.tab && (!exp.dist || (cfg.insp.dist === exp.dist && cfg.insp.distPicked === true)) && JSON.stringify(cfg.mats) === JSON.stringify(exp.mats) && cfg.read === 'greek', JSON.stringify(cfg));
        check(`S11 Q3＝${side}：完成画面のチップ ${exp.chips.join('／')}。バーは出ない`, JSON.stringify(await chipsOf(q)) === JSON.stringify(exp.chips) && !(await q.isVisible('#st-bar')), JSON.stringify(await chipsOf(q)));
        if (side === 'tool') await shot(q, 'pc-done-tool');
        await c2.close();
      }
      /* 左面の初期タブが読まれる：構成だけを渡してワークスペースを開く */
      for (const [panes0, label] of [['read', '辞書'], ['text', '比較']]) {
        const c3 = await browser.newContext({ viewport: PC });
        await signInContext(c3);
        await c3.addInitScript(({ k, panes0 }) => { if (!sessionStorage.getItem('s11w')) { sessionStorage.setItem('s11w', '1'); localStorage.setItem(k, JSON.stringify({ layout: '2h', panes: [panes0, 'insp'], uiv: 615, rv: 666, mats: ['greek', 'tr:JA1955'], read: 'greek', insp: { tab: 'dict', dist: 'author', distPicked: true }, m: { lane: panes0, split: false, lower: 'dict', tr: 'JA1955' } })); } }, { k: CFG, panes0 });
        const w = await c3.newPage();
        await w.goto(base + '/prep/jhn/1-1-3', { waitUntil: 'networkidle' });
        await w.waitForSelector('.cmp-pane', { timeout: 20000 });
        /* #901：中央はいつも「読む」。旧い構成の「1節ずつ比較」は右の「比較」に読み替わる */
        const first = await w.evaluate(() => ({ units: window.__compare.visibleUnits(), tab: (document.querySelector('.cmp-itab[aria-selected=true], .cmp-itab.on') || {}).textContent }));
        check(`S11 ワークスペース：旧い構成の左面 ${panes0} で開くと、中央は「読む」・右のタブは「${label}」`, first.units[0] === 'read' && String(first.tab).trim() === label, JSON.stringify(first));
        await c3.close();
      }
      /* 旧形式の回答（look が dict／dist） */
      const legacy = async (ansObj, setup) => {
        const c4 = await browser.newContext({ viewport: SP });
        await c4.addInitScript(({ k, v, ck, cv }) => { if (!sessionStorage.getItem('s11l')) { sessionStorage.setItem('s11l', '1'); localStorage.setItem(k, v); if (cv) localStorage.setItem(ck, cv); } }, { k: ANS, v: JSON.stringify(ansObj), ck: CFG, cv: setup ? JSON.stringify(setup) : '' });
        const q = await c4.newPage();
        const e = [];
        q.on('pageerror', (x) => e.push(String(x)));
        await q.goto(base + '/prep/start', { waitUntil: 'networkidle' });
        return { c4, q, e };
      };
      {
        const cfgBefore = { layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'tr:BUN'], read: 'greek', insp: { tab: 'dist', dist: 'author', distPicked: true }, font: 2 };
        const { c4, q, e } = await legacy({ v: 1, step: 3, langs: ['ja', 'grc'], others: [], imp: 'later', look: 'dist', done: true, applied: true }, cfgBefore);
        await q.waitForSelector('#st-done:not([hidden])');
        const after = await cfgOf(q);
        check('S11 旧回答（完了済み・look＝dist）：完成画面から再開でき、構成は書き換わらない（#723：チップは開く面（構成の左面＝比較）＋列＋右の面のタブ、原語の名前は「原語」）。バーは出ない。エラーなし', JSON.stringify(after) === JSON.stringify(cfgBefore) && JSON.stringify(await chipsOf(q)) === JSON.stringify(['1節ずつの比較', '原語', '文語訳']) && !(await q.isVisible('#st-bar')) && e.length === 0, JSON.stringify(await chipsOf(q)) + e.join('|'));
        await q.click('#st-redo');
        await q.click('#st-next'); await q.click('#st-next');
        check('S11 旧回答：答えなおすと新しい Q3 で未選択から答え直せる', (await q.textContent('#st-q3-h')) === '聖書研究で、横に何を置きますか？' && (await q.$$eval('input[name=side]', (l) => l.every((x) => !x.checked))) && (await stuck(q, 3)));
        await c4.close();
      }
      {
        const { c4, q, e } = await legacy({ v: 1, step: 3, langs: ['ja', 'grc'], others: [], imp: 'later', look: 'dist', done: false, applied: false }, null);
        await q.waitForSelector('#st-q3:not([hidden])');
        const checked = await q.$$eval('input[name=side]', (l) => l.filter((x) => x.checked).length);
        check('S11 旧回答（未完了・look＝dist）：新しい Q3 が出て、旧い選択は持ち越さない（未選択で進めない）。エラーなし', checked === 0 && (await stuck(q, 3)) && (await q.textContent('#st-prog')) === '3 / 3' && e.length === 0, e.join('|'));
        await c4.close();
      }
      {
        /* #703：旧 Q1「その他」（langs に other、others に sv／es／own）。完了済みは完成画面から再開でき構成は書き換わらない。未完了は Q1 で選び直せる */
        const cfgBefore = { layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'tr:JA1955', 'tr:KARLXII1873'], read: 'greek', insp: { tab: 'dict' }, font: 2 };
        const { c4, q, e } = await legacy({ v: 1, step: 3, langs: ['ja', 'grc', 'other'], others: ['sv', 'es', 'own'], imp: 'later', side: 'see', done: true, applied: true }, cfgBefore);
        await q.waitForSelector('#st-done:not([hidden])');
        const after = await cfgOf(q);
        check('S12 旧回答（完了済み・other／others）：完成画面から再開でき、構成（スウェーデン語の材料を含む）は書き換わらない。エラーなし', JSON.stringify(after) === JSON.stringify(cfgBefore) && (await chipsOf(q)).includes('Karl XII') && e.length === 0, JSON.stringify(await chipsOf(q)) + e.join('|'));
        await q.click('#st-redo');
        const vals = await q.$$eval('input[name=lang]:checked', (l) => l.map((x) => x.value));
        check('S12 旧回答：答えなおすと Q1 は3択だけで、日本語・ギリシャ語が選ばれている（other は持ち越さない）', JSON.stringify(vals) === JSON.stringify(['ja', 'grc']) && (await q.$$('input[name=other]')).length === 0, JSON.stringify(vals));
        await c4.close();
      }
      {
        const { c4, q, e } = await legacy({ v: 1, step: 3, langs: ['other'], others: ['sv'], imp: 'later', side: 'tool', done: true, applied: false }, null);
        await q.waitForSelector('#st-done:not([hidden])');
        check('S12 旧回答（完了済み・other だけ）：完成画面から再開できる。エラーなし', e.length === 0, e.join('|'));
        await c4.close();
      }
      {
        const { c4, q, e } = await legacy({ v: 1, step: 2, langs: ['other'], others: ['es'], imp: null, side: null, done: false, applied: false }, null);
        await q.waitForSelector('#st-q1:not([hidden])');
        const n0 = await q.$$eval('input[name=lang]:checked', (l) => l.length);
        check('S12 旧回答（未完了・other だけ）：Q1 から出て未選択、進めない。エラーなし', n0 === 0 && (await stuck(q, 1)) && (await q.textContent('#st-prog')) === '1 / 3' && e.length === 0, e.join('|'));
        await q.locator('input[name=lang][value=en]').check();
        check('S12 選び直すと進める', !(await q.$eval('#st-next', (b) => b.disabled)));
        await c4.close();
      }
      {
        const { c4, q, e } = await legacy({ v: 1, step: 3, langs: ['ja', 'other'], others: ['sv'], imp: 'later', side: null, done: false, applied: false }, null);
        await q.waitForSelector('#st-q3:not([hidden])');
        await q.locator('input[name=side][value=tool]').check();
        await q.click('#st-next');
        await q.waitForSelector('#st-done:not([hidden])');
        const cfg = await cfgOf(q);
        /* #723：tool は Q2 にかかわらず「持ち込んだ訳」の場所を置く */
        check('S12 旧回答（未完了・ja＋other）：Q3 まで進めて完成。構成は日本語だけ（スウェーデン語は足さない。#723：tool なので持ち込んだ訳の場所＋口語訳）', cfg && JSON.stringify(cfg.mats) === JSON.stringify(['slot:imp', 'tr:JA1955']) && e.length === 0, JSON.stringify(cfg));
        await c4.close();
      }
      /* prefers-reduced-motion：遷移なし */
      {
        const c5 = await browser.newContext({ viewport: SP, reducedMotion: 'reduce' });
        const q = await c5.newPage();
        await q.goto(base + '/prep/start', { waitUntil: 'networkidle' });
        await q.waitForSelector('#st-q1:not([hidden])');
        const dur = await q.$eval('#st-bar i', (e) => getComputedStyle(e).transitionDuration);
        const c6 = await browser.newContext({ viewport: SP });
        const q2 = await c6.newPage();
        await q2.goto(base + '/prep/start', { waitUntil: 'networkidle' });
        await q2.waitForSelector('#st-q1:not([hidden])');
        const dur2 = await q2.$eval('#st-bar i', (e) => getComputedStyle(e).transitionDuration);
        check('S11 区切りの切り替えは約250msの遷移。reduced-motion では遷移なし', dur2 === '0.25s' && /^0s$/.test(dur), `${dur2} / ${dur}`);
        await c5.close(); await c6.close();
      }
    }

    /* ── S10 スクリーンショット（PC・スマホ）・はみ出し ── */
    for (const [label, vp] of [['pc', PC], ['sp', SP]]) {
      const c = await browser.newContext({ viewport: vp });
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await p.waitForSelector('#st-q1:not([hidden])');
      let bad = await overflow(p);
      await shot(p, `${label}-1-q1`);
      await p.click('#st-next');
      await p.locator('input[name=imp][value=yes]').check();
      bad = bad || (await overflow(p));
      await shot(p, `${label}-2-q2`);
      await p.click('#st-next');
      await p.locator('input[name=side][value=paper]').check();
      bad = bad || (await overflow(p));
      await shot(p, `${label}-3-q3`);
      await p.click('#st-next');
      await p.waitForSelector('#st-done:not([hidden])');
      await p.waitForSelector('#st-out:not([hidden])');
      bad = bad || (await overflow(p));
      await shot(p, `${label}-4-done`);
      check(`S10 ${label}：3問と完成画面で横にはみ出さない`, !bad);
      await c.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} PASS${fail.length ? '  FAIL: ' + fail.map((f) => f.name).join(' / ') : ''}`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
