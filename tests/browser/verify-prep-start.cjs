#!/usr/bin/env node
/**
 * verify-prep-start.cjs — FishGate のはじめの3問（/prep/start、キュー #668）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   S1. 配信：/prep/start・/prep/start/ が prep-start.html。LP の CTA 2か所が /prep/start。LP に流れの1行
 *   S2. 未ログインで3問に答えられる：既定は日本語＋ギリシャ語。1つも選ばないと進めない。「その他」で追加選択が出る。戻る・進む・何問目か
 *   S3. 登録前に通信を送らない：回答の最中・完成まで、Supabase への要求がなく、POST/PUT 等の書き込みもない
 *   S4. 回答 → 構成：日本語＋ギリシャ語 → mats＝greek・tr:JA1955、read＝greek、完成画面の要約＝ギリシャ語／口語訳／語義。
 *       Q3 の2択で insp.tab が dict／dist（dist のとき insp.dist＝author）。並び順（ギリシャ語→日本語→英語→その他）。ギリシャ語なしの read
 *   S5. 既に構成がある端末：上書き確認が出る。「変えない」で今の並びのまま。「変える」で材料・初期タブだけが替わり、ほかの設定は残る
 *   S6. 再開：完成画面から開き直しても同じ画面（回答キーが残る）。登録せずに離れても構成は残る
 *   S7. 登録後：トライアル未開始なら「2週間無料ではじめる」。押すと start_trial が1回呼ばれ、回答キーが消えて dashboard。構成は残る
 *   S8. 既に使える状態（契約）で /prep/start を開くと、アンケートを出さず dashboard へ。回答キーは消える
 *   S9. 開いたワークスペースの材料・右の面が回答どおり。Q2「取り込む」の人には取り込みの案内が1回だけ出る（「あとで」には出ない）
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

async function answer(page, { langs, others, imp, look }) {
  await page.waitForSelector('#st-q1:not([hidden])');
  for (const v of ['ja', 'en', 'grc', 'other']) {
    const c = page.locator(`input[name=lang][value=${v}]`);
    if ((await c.isChecked()) !== langs.includes(v)) await c.setChecked(langs.includes(v));
  }
  for (const v of others || []) await page.locator(`input[name=other][value=${v}]`).setChecked(true);
  await page.click('#st-next');
  await page.locator(`input[name=imp][value=${imp}]`).check();
  await page.click('#st-next');
  await page.locator(`input[name=look][value=${look}]`).check();
  await page.click('#st-next');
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
    check('S1 LP の CTA の下に #667（#694 で無料案内に揃えた）の文言と流れの1行', (lp.body.match(/カードは要りません。<\/span><span class="fg-ph">すぐに試せます。/g) || []).length === 2 && (lp.body.match(/3つの質問に答えると、<\/span><span class="fg-ph">ワークスペースができます。<\/span><span class="fg-ph">保存して、はじめます。/g) || []).length === 2);
    check('S1 LP に /prep/dashboard への CTA が残っていない', !/class="fg-btn" href="\/prep\/dashboard"/.test(lp.body));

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
    check('S2 Q1 の文言と選択肢', (await page.textContent('#st-q1-h')) === '聖書研究で使う言語は？' && /日本語[\s\S]*英語[\s\S]*ギリシャ語[\s\S]*その他/.test(await page.textContent('#st-q1-opts')));
    check('S2 何問目かが分かる（1 / 3）', (await page.textContent('#st-prog')) === '1 / 3');
    await shot(page, 'sp-q1');
    await page.locator('input[name=lang][value=ja]').uncheck();
    await page.locator('input[name=lang][value=grc]').uncheck();
    check('S2 1つも選ばないと進めない（理由の文あり）', (await page.$eval('#st-next', (b) => b.disabled)) && /1つ以上/.test(await page.textContent('#st-q1-msg')));
    check('S2 「その他」を選ぶまで追加選択は出ない', await page.$eval('#st-other', (e) => e.hidden));
    await page.locator('input[name=lang][value=other]').check();
    const sub = await page.$$eval('#st-other:not([hidden]) label', (l) => l.map((x) => x.textContent.trim()));
    check('S2 「その他」で スウェーデン語／スペイン語／自分の訳を取り込む', JSON.stringify(sub) === JSON.stringify(['スウェーデン語', 'スペイン語', '自分の訳を取り込む']), JSON.stringify(sub));
    await shot(page, 'sp-q1-other');
    await page.locator('input[name=lang][value=other]').uncheck();
    await page.locator('input[name=lang][value=ja]').check();
    await page.locator('input[name=lang][value=grc]').check();
    await page.click('#st-next');
    check('S2 Q2 の文言と進行（2 / 3）。戻れる', (await page.textContent('#st-q2-h')) === 'いつも使う訳を取り込みますか' && (await page.textContent('#st-prog')) === '2 / 3' && /取り込む[\s\S]*あとで/.test(await page.textContent('#st-q2')) && !(await page.$eval('#st-back', (b) => b.hidden)));
    check('S2 Q2 は選ぶまで進めない', await page.$eval('#st-next', (b) => b.disabled));
    await shot(page, 'sp-q2');
    await page.click('#st-back');
    check('S2 戻ると Q1（回答は保たれる）', (await page.textContent('#st-prog')) === '1 / 3' && (await page.locator('input[name=lang][value=grc]').isChecked()));
    await page.click('#st-next');
    await page.locator('input[name=imp][value=later]').check();
    await page.click('#st-next');
    check('S2 Q3 の文言（3 / 3）', (await page.textContent('#st-q3-h')) === '語を調べるときは' && (await page.textContent('#st-prog')) === '3 / 3' && /語義を確かめる[\s\S]*使い方の分布まで見る/.test(await page.textContent('#st-q3')));
    await shot(page, 'sp-q3');
    await page.locator('input[name=look][value=dict]').check();
    await page.click('#st-next');
    await page.waitForSelector('#st-done:not([hidden])');
    await page.waitForSelector('#st-out:not([hidden])');
    check('S4 完成画面の要約チップ＝ギリシャ語／口語訳／語義', JSON.stringify(await chipsOf(page)) === JSON.stringify(['ギリシャ語', '口語訳', '語義']), JSON.stringify(await chipsOf(page)));
    check('S4 完成画面の文言（見出し・追加できる旨・主ボタン・学生リンク）', (await page.textContent('#st-done-h')) === 'あなたのワークスペースができました' && /文語訳・語順表示・分布の各チップは、ワークスペースの画面から追加・切り替えできます/.test(await page.textContent('#st-done')) && (await page.textContent('#st-save')) === '保存して、2週間無料ではじめる' && (await page.getAttribute('#st-student', 'href')) === '/account/student' && /学生の方は、申告だけで無料です/.test(await page.textContent('#st-student')));
    check('S4 Q2「あとで」には取り込みの案内を添えない', await page.$eval('#st-import-note', (e) => e.hidden));
    await shot(page, 'sp-done');
    const c1 = await cfgOf(page);
    check('S4 構成：mats＝greek・tr:JA1955、read＝greek、insp.tab＝dict', c1 && JSON.stringify(c1.mats) === JSON.stringify(['greek', 'tr:JA1955']) && c1.read === 'greek' && c1.insp.tab === 'dict', JSON.stringify(c1));
    check('S3 登録前：Supabase への通信なし・書き込み（POST/PUT 等）なし・回答の送信なし', !reqs.some((r) => /supabase\.co/.test(r.url)) && !reqs.some((r) => r.method !== 'GET' && r.method !== 'HEAD') && !reqs.some((r) => r.body), JSON.stringify(reqs.filter((r) => /supabase|[?&]/.test(r.url) || r.method !== 'GET').slice(0, 5)));
    const a1 = await ansOf(page);
    check('S3 回答は端末内（prep_start_answers_v1）だけ。回答時刻を持たない', a1 && a1.langs.includes('ja') && a1.look === 'dict' && !Object.keys(a1).some((k) => /time|at|date|ts/i.test(k)), JSON.stringify(a1));
    /* S6 再開 */
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#st-done:not([hidden])');
    check('S6 開き直すと完成画面から再開（回答キーも構成も残る）', (await chipsOf(page)).length === 3 && !!(await ansOf(page)) && !!(await cfgOf(page)));
    /* 登録の導線 */
    await page.click('#st-save');
    check('S7 主ボタンで Google／メールの登録が出る', await page.isVisible('#st-google') && await page.isVisible('#st-email-form'));
    await shot(page, 'sp-done-login');
    check('S3 登録前の画面でも、エラーなし', errs.length === 0, errs.join(' | '));
    await ctx.close();

    /* ── S4 Q3 分布・並び順 ── */
    for (const [name, spec, exp] of [
      ['分布', { langs: ['ja', 'grc'], imp: 'later', look: 'dist' }, { mats: ['greek', 'tr:JA1955'], read: 'greek', tab: 'dist', dist: 'author', chip: '分布' }],
      ['並び順（ギリシャ語→日本語→英語→その他）', { langs: ['other', 'en', 'grc', 'ja'], others: ['es', 'sv'], imp: 'later', look: 'dict' }, { mats: ['greek', 'tr:JA1955', 'tr:WEB', 'tr:KARLXII1873', 'tr:RVR1909'], read: 'greek', tab: 'dict' }],
      ['ギリシャ語なし：read は先頭の訳', { langs: ['en', 'ja'], imp: 'later', look: 'dict' }, { mats: ['tr:JA1955', 'tr:WEB'], read: 'tr:JA1955', tab: 'dict' }],
    ]) {
      const c = await browser.newContext({ viewport: SP });
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await answer(p, spec);
      await p.waitForSelector('#st-done:not([hidden])');
      const cfg = await cfgOf(p);
      check(`S4 ${name}`, cfg && JSON.stringify(cfg.mats) === JSON.stringify(exp.mats) && cfg.read === exp.read && cfg.insp.tab === exp.tab && (!exp.dist || cfg.insp.dist === exp.dist), JSON.stringify(cfg));
      if (exp.chip) check('S4 分布のチップ', (await chipsOf(p)).includes(exp.chip), JSON.stringify(await chipsOf(p)));
      await c.close();
    }

    /* ── S5 既に構成がある端末 ── */
    for (const choice of ['no', 'yes']) {
      const c = await browser.newContext({ viewport: SP });
      await c.addInitScript((k) => { if (!localStorage.getItem(k) && !sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify({ layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats: ['greek', 'tr:BUN', 'tr:WEB'], read: 'tr:BUN', insp: { tab: 'collected' }, font: 2 })); sessionStorage.setItem('seeded', '1'); } }, CFG);
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await answer(p, { langs: ['ja', 'grc'], imp: 'later', look: 'dist' });
      await p.waitForSelector('#st-overwrite:not([hidden])');
      check(`S5 既存の構成があると上書き確認が出る（${choice}）`, (await p.textContent('#st-overwrite-t')) === '今のワークスペースの並びを、回答に合わせて変えますか' && !(await p.isVisible('#st-done')) && JSON.stringify((await cfgOf(p)).mats) === JSON.stringify(['greek', 'tr:BUN', 'tr:WEB']));
      if (choice === 'no') {
        await shot(p, 'sp-overwrite');
        await p.click('#st-ow-no');
        await p.waitForSelector('#st-done:not([hidden])');
        const cfg = await cfgOf(p);
        check('S5 「変えない」：今の並びのまま。要約も今の並び', JSON.stringify(cfg.mats) === JSON.stringify(['greek', 'tr:BUN', 'tr:WEB']) && cfg.read === 'tr:BUN' && cfg.insp.tab === 'collected' && JSON.stringify(await chipsOf(p)) === JSON.stringify(['ギリシャ語', '文語訳', 'WEB']), JSON.stringify(await chipsOf(p)));
      } else {
        await p.click('#st-ow-yes');
        await p.waitForSelector('#st-done:not([hidden])');
        const cfg = await cfgOf(p);
        check('S5 「変える」：材料・「読む」・初期タブだけ替わり、ほかの設定（文字サイズ）は残る', JSON.stringify(cfg.mats) === JSON.stringify(['greek', 'tr:JA1955']) && cfg.read === 'greek' && cfg.insp.tab === 'dist' && cfg.insp.dist === 'author' && cfg.font === 2, JSON.stringify(cfg));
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
      await answer(p, { langs: ['ja', 'en', 'grc'], imp: 'yes', look: 'dist' });
      await p.waitForSelector('#st-done:not([hidden])');
      await p.waitForSelector('#st-in:not([hidden])');
      await p.waitForSelector('#st-trial:not([hidden])');
      check('S7 ログイン済み・未開始：「2週間無料ではじめる」と添え書き。登録の主ボタンは出ない', (await p.textContent('#st-trial')) === '2週間無料ではじめる' && (await p.isVisible('#st-trial-note')) && !(await p.isVisible('#st-save')) && !(await p.isVisible('#st-login')));
      check('S4 Q2「取り込む」：取り込みがワークスペースの中でできる旨を添える', (await p.isVisible('#st-import-note')) && /取り込みは、ワークスペースの中でできます/.test(await p.textContent('#st-import-note')));
      check('S7 押す前は回答キーが残る', !!(await ansOf(p)));
      await shot(p, 'pc-done-signedin');
      await p.click('#st-trial');
      await p.waitForURL('**/prep/dashboard', { timeout: 15000 });
      await p.waitForSelector('#dsh-in:not([hidden])', { timeout: 15000 });
      check('S7 押すと start_trial が1回呼ばれ、dashboard が開く', state.starts === 1 && new URL(p.url()).pathname === '/prep/dashboard', `starts=${state.starts}`);
      check('S7 dashboard のあと：回答キーは消え、構成は残る', (await ansOf(p)) === null && !!(await cfgOf(p)));
      /* S9 ワークスペース */
      await p.goto(base + '/prep/jhn/1-1-3', { waitUntil: 'networkidle' });
      await p.waitForSelector('.cmp-pane', { timeout: 20000 });
      const ws = await p.evaluate(() => ({ cfg: window.__compare.config, insp: window.__compare.inspector(), hint: document.querySelector('#cmp-hint') && !document.querySelector('#cmp-hint').hidden ? document.querySelector('#cmp-hint').textContent : '' }));
      check('S9 ワークスペースの材料・右の面が回答どおり（greek・口語訳・WEB／分布・著者）', JSON.stringify(ws.cfg.mats) === JSON.stringify(['greek', 'tr:JA1955', 'tr:WEB']) && ws.cfg.read === 'greek' && ws.insp.tab === 'dist' && ws.insp.dist === 'author', JSON.stringify([ws.cfg.mats, ws.insp]));
      check('S9 Q2「取り込む」：初めて開いたとき取り込みへの案内が出る', /取り込んで、原語と見比べられます/.test(ws.hint) && !!(await p.$('#cmp-hint [data-hint="mine"]')), ws.hint);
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
      await p.waitForURL('**/prep/dashboard', { timeout: 15000 });
      await p.waitForSelector('#dsh-in:not([hidden])', { timeout: 15000 });
      check('S8 使える状態（契約）で /prep/start を開くと dashboard へ。回答キーは消える', new URL(p.url()).pathname === '/prep/dashboard' && (await ansOf(p)) === null);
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
      await p.goto(base + '/prep/dashboard', { waitUntil: 'networkidle' });
      await p.waitForSelector('#dsh-in:not([hidden])', { timeout: 15000 });
      check('S8 使えない状態で dashboard を開いても回答キーは残る（再開できる）', !!(await ansOf(p)));
      await c.close();
    }

    /* ── S10 スクリーンショット（PC・スマホ）・はみ出し ── */
    for (const [label, vp] of [['pc', PC], ['sp', SP]]) {
      const c = await browser.newContext({ viewport: vp });
      const p = await c.newPage();
      await p.goto(base + '/prep/start', { waitUntil: 'networkidle' });
      await p.waitForSelector('#st-q1:not([hidden])');
      let bad = await overflow(p);
      await shot(p, `${label}-1-q1`);
      await p.locator('input[name=lang][value=other]').check();
      await p.locator('input[name=other][value=sv]').check();
      bad = bad || (await overflow(p));
      await shot(p, `${label}-1-q1-other`);
      await p.locator('input[name=lang][value=other]').uncheck();
      await p.click('#st-next');
      await p.locator('input[name=imp][value=yes]').check();
      bad = bad || (await overflow(p));
      await shot(p, `${label}-2-q2`);
      await p.click('#st-next');
      await p.locator('input[name=look][value=dist]').check();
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
