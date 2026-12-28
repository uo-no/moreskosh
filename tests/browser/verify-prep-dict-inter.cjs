#!/usr/bin/env node
/**
 * verify-prep-dict-inter.cjs — FishGate スマホの「辞書」：語の塊を並べるインターリニア風（キュー #899）のブラウザ検証
 *
 *   B1. 選んだ節の語が本文順に塊で並び、塊の中身はギリシャ語・短い日本語訳（bible_data.japanese）・語情報の略記の3つ。番号・読み・英訳は出ない
 *   B3. （#907）塊に枠と影が無く、幅は中身なり（格子ではない）で文の流れとして折り返す。文字はギリシャ語＞日本語訳＞語情報。押せる大きさは 44px 以上で、塊は重ならない
 *   B4. （#914）3段の濃さは日本語訳＞ギリシャ語＞語情報。開いた語は背景を塗らず、文字色とギリシャ語の下線で示す（押した直後の点滅も背景を使わない）
 *   B2. 「語義／用例」のタブは無い。「N節」と「すべての語／語義のある語」は残る
 *   O1. 語を押すと、その語の下の行いっぱいに語義と用例（4面）が開く。同じ行の語は行に残り、並びは変わらない
 *   O2. もう一度押すと閉じる。別の語を押すと切り替わる（開くのは1語）。押した塊は画面の見える位置に残る
 *   R1. 開いた状態の「＋ 記録する」で語の記録のポップアップが開く
 *   N1. 320px 幅で横にはみ出さない
 *   P1. PC の右の欄は変わらない（タブ［比較｜関連｜辞書］と縦一列のカード）
 *
 * 実行：node tests/browser/verify-prep-dict-inter.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const db = { rows: opt.rows || [], fail: false, old: false, posts: [], n: 0 };
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const u = new URL(req.url()), p = u.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/collected_items') {
      if (req.method() === 'POST') {
        const b = JSON.parse(req.postData() || '{}');
        db.posts.push(b);
        if (db.fail === true || db.fail === b.kind) return route.fulfill(json(500, { message: 'x' }));
        if (db.old && b.kind === 'word_card' && b.body != null) return route.fulfill(json(400, { code: '23514', message: 'new row for relation "collected_items" violates check constraint "collected_items_shape"' }));
        const now = new Date().toISOString();
        const row = Object.assign({ id: 'c' + (++db.n), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
        db.rows.push(row);
        return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
      }
      if (req.method() === 'PATCH') {
        const id = (u.searchParams.get('id') || '').replace('eq.', ''), b = JSON.parse(req.postData() || '{}'), row = db.rows.find((r) => r.id === id);
        if (db.old && row.kind === 'word_card' && b.body != null) return route.fulfill(json(400, { code: '23514', message: 'collected_items_shape' }));
        Object.assign(row, b);
        return route.fulfill(json(200, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
      }
      if (req.method() === 'DELETE') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); db.rows = db.rows.filter((r) => r.id !== id); return route.fulfill(json(200, [])); }
      const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
      return route.fulfill(json(200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter')))));
    }
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s, cfg }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      if (cfg) localStorage.setItem('compare_config_v1', JSON.stringify(cfg));
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      for (const k of ['prep_hint_flow_done_v1', 'prep_hint_mine_done_v1', 'prep_hint_rednote_done_v1']) localStorage.setItem(k, '1');
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), cfg: opt.cfg || null });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  if (!opt.raw) await ready(page);
  return { ctx, page, db };
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(700);
}
const settle = async (page) => { await page.waitForTimeout(250); await page.waitForFunction(() => !document.querySelector('#cmp-pn .cmp-loading'), null, { timeout: 15000 }); await page.waitForTimeout(250); };
const P = '#cmp-pn .cmp-pane[data-unit="dict"]';
const openDict = async (page, v) => {
  await page.locator(`#cmp-main .cmp-vh[data-v="${v}"]`).first().click();
  await settle(page);
  await page.click('.cmp-pn-b[data-pn="dict"]');
  await settle(page);
};
const openState = (page) => page.evaluate((P) => [...document.querySelectorAll(`${P} .cmp-card.is-open`)].map((c) => c.dataset.vid), P);
const headBox = (page, i) => page.locator(`${P} .cmp-card > .cmp-card-h`).nth(i).boundingBox();
const tap = async (page, i) => { await page.locator(`${P} .cmp-card > .cmp-card-h`).nth(i).click(); await settle(page); await page.waitForFunction((P) => !document.querySelector(`${P} .cmp-use[data-state="loading"]`), P, { timeout: 30000 }); };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const { ctx, page } = await open(browser, `${base}/prep/mat/25-1-13`);
    await openDict(page, 2);

    const got = await page.evaluate((P) => [...document.querySelectorAll(`${P} .cmp-card-h`)].map((b) => ({ kids: [...b.children].map((x) => x.className), texts: [...b.children].map((x) => x.textContent), all: b.textContent })), P);
    const want = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/bible_data/nt/MAT/25.json'), 'utf8'));
    const toks = (Array.isArray(want) ? want : want.tokens || want.words).filter((t) => Number(t.verse) === 2);
    check('B1 塊は本文順で、ギリシャ語・日本語訳・語情報の3つ', got.length === toks.length && got.every((g, i) => g.kids.join() === 'cmp-card-gk,cmp-card-ja,cmp-card-mo' && g.texts[0] === toks[i].text && g.texts[1] === (toks[i].japanese || '') && g.all === g.texts.join('')), `${got.length}/${toks.length} ${got.map((g) => g.texts.join('/')).join(' ')}`);
    const mo = (w) => (got.find((g) => g.texts[0] === w) || { texts: [] }).texts[2];
    check('B1 語情報の略記（法・時制・態・人称・格・性・数）', mo('ἦσαν') === '直接能動未完了\u200B3複' && mo('μωραὶ') === '形容主女複' && mo('αὐτῶν') === '代名属女複' && mo('δὲ') === '接続詞', got.map((g) => g.texts[2]).join(' '));
    check('B1 短い訳は日本語（英字なし）・番号と読みなし', got.every((g) => g.texts[1] && !/[A-Za-z0-9]/.test(g.texts[1])));
    check('B2 語義／用例のタブが無い', await page.locator(`${P} .cmp-itabs, ${P} .cmp-ichips, ${P} .cmp-pane-h`).count() === 0);
    check('B2 節の表示・出す語の切り替え・調べる欄は無い（#918）', await page.locator(`${P} :is(.cmp-dict-ref, .cmp-dict-h, [data-df], .cmp-dt, [data-lk-find])`).count() === 0);
    const look = await page.evaluate((P) => {
      const cards = [...document.querySelectorAll(`${P} .cmp-card`)];
      const boxes = cards.map((c) => c.querySelector('.cmp-card-h').getBoundingClientRect());
      const px = (s) => parseFloat(getComputedStyle(cards[0].querySelector(s)).fontSize);
      return {
        frame: cards.filter((c) => [c, c.querySelector('.cmp-card-h')].some((x) => { const s = getComputedStyle(x); return ['Top', 'Right', 'Bottom', 'Left'].some((d) => parseFloat(s[`border${d}Width`]) > 0) || s.boxShadow !== 'none'; })).length,
        widths: new Set(boxes.map((r) => Math.round(r.width))).size,
        min: Math.min(...boxes.map((r) => Math.min(r.width, r.height))),
        overlap: boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5)),
        fs: ['.cmp-card-gk', '.cmp-card-ja', '.cmp-card-mo'].map(px),
      };
    }, P);
    check('B3 塊に枠と影が無い', look.frame === 0, `${look.frame}`);
    check('B3 幅は中身なりで、塊は重ならず 44px 以上', look.widths > 3 && look.min >= 44 && !look.overlap, JSON.stringify(look));
    check('B3 文字はギリシャ語・日本語訳が語情報より大きい（日本語訳は 16px）', look.fs[0] >= look.fs[1] && look.fs[1] === 16 && look.fs[1] > look.fs[2], look.fs.join('/'));
    await shot(page, 'dict-inter-blocks');

    const verb = toks.findIndex((t) => t.text === 'ἦσαν');
    const order = async () => page.evaluate((P) => [...document.querySelectorAll(`${P} .cmp-card-gk`)].map((x) => x.textContent).join(' '), P);
    const o0 = await order(), rows0 = [];
    for (let i = 0; i < toks.length; i++) rows0.push((await headBox(page, i)).y);
    await tap(page, verb);
    const h = await headBox(page, verb);
    const b = await page.locator(`${P} .cmp-card.is-open > .cmp-card-b`).boundingBox();
    const list = await page.locator(`${P} .cmp-cards`).boundingBox();
    check('O1 語の下の行いっぱいに開く', b.y >= h.y + h.height && Math.abs(b.width - list.width) < 2, `${Math.round(b.y - h.y - h.height)}px / ${Math.round(b.width)}px`);
    const boxes = [];
    for (let i = 0; i < toks.length; i++) boxes.push(await headBox(page, i));
    const sameRow = rows0.map((y, i) => (Math.abs(y - rows0[verb]) < 2 ? i : -1)).filter((i) => i >= 0);
    check('O1 同じ行の語は行に残り、後の行は中身の下', sameRow.every((i) => Math.abs(boxes[i].y - h.y) < 2) && boxes.every((x, i) => sameRow.includes(i) || i < verb || x.y >= b.y + b.height - 1) && (await order()) === o0);
    const det = await page.evaluate((P) => { const c = document.querySelector(`${P} .cmp-card.is-open`); return { sense: !!c.querySelector('.cmp-sense-d'), form: c.querySelector('.cmp-card-m').textContent, use: [...c.querySelectorAll('.cmp-use-s')].map((s) => s.dataset.use).join(), titles: [...c.querySelectorAll('.cmp-use-t')].map((s) => s.textContent).join(), credit: !!c.querySelector('.cmp-use .cmp-dom-credit') }; }, P);
    check('O1 語義と、用例の4面・分類の出典', det.sense && det.use === 'author,cooc,syntax,domains' && det.titles === '著者ごと,一緒に出る語,役割ごと,意味の分類' && det.credit, JSON.stringify(det));
    check('O1 語形（法・態・数）は開いた中に出る', /直説法.*能動.*複数/.test(det.form), det.form);
    const mark = await page.evaluate((P) => {
      const open = document.querySelector(`${P} .cmp-card.is-open`), shut = document.querySelector(`${P} .cmp-card:not(.is-open)`);
      const st = (c, s) => getComputedStyle(c.querySelector(s));
      /* 濃さ：文字色の明るさ（小さいほど濃い） */
      const lum = (s) => st(shut, s).color.match(/[\d.]+/g).slice(0, 3).reduce((a, x) => a + Number(x), 0);
      const bg = () => [...open.querySelectorAll('.cmp-card-h, .cmp-card-h *')].map((x) => getComputedStyle(x).backgroundColor);
      const still = bg();
      open.classList.add('cmp-flash');
      const flash = bg();
      open.classList.remove('cmp-flash');
      return {
        clear: still.concat(flash).every((c) => c === 'rgba(0, 0, 0, 0)'),
        line: ['.cmp-card-gk', '.cmp-card-ja'].map((s) => st(open, s).textDecorationLine).join(), thick: st(open, '.cmp-card-gk').textDecorationThickness,
        color: ['.cmp-card-gk', '.cmp-card-ja'].every((s) => st(open, s).color !== st(shut, s).color),
        tone: ['.cmp-card-ja', '.cmp-card-gk', '.cmp-card-mo'].map(lum),
      };
    }, P);
    check('B4 開いた語に背景が無い（点滅中も）', mark.clear, JSON.stringify(mark));
    check('B4 開いた語は文字色とギリシャ語の下線で示す', mark.line === 'underline,none' && mark.thick === '2px' && mark.color, JSON.stringify(mark));
    check('B4 濃さは日本語訳＞ギリシャ語＞語情報', mark.tone[0] < mark.tone[1] && mark.tone[1] < mark.tone[2], mark.tone.join('/'));
    await shot(page, 'dict-inter-open');

    await tap(page, verb);
    check('O2 もう一度押すと閉じる', (await openState(page)).length === 0 && !(await page.locator(`${P} .cmp-card-b`).nth(verb).isVisible()));
    await tap(page, 0);
    const first = await openState(page);
    const last = toks.length - 1;
    await page.locator(`${P} .cmp-card > .cmp-card-h`).nth(last).scrollIntoViewIfNeeded();
    const y0 = (await headBox(page, last)).y;
    await tap(page, last);
    const y1 = (await headBox(page, last)).y;
    const now = await openState(page);
    check('O2 別の語を押すと切り替わる', now.length === 1 && now[0] !== first[0]);
    /* 前の中身が畳まれて上へ戻りきれないとき（面の先頭）は、その分だけ上がる。それ以外は同じ位置 */
    const view = await page.evaluate((P) => { const x = document.querySelector(`${P} .cmp-body`); return { top: x.getBoundingClientRect().top, st: x.scrollTop }; }, P);
    check('O2 押した塊は見える位置に残る', y1 >= view.top - 1 && (view.st < 1 || Math.abs(y1 - y0) < 2), `${Math.round(y1 - y0)}px／scrollTop ${Math.round(view.st)}`);

    await page.locator('[data-pnrec="word"]:visible').click();
    await page.waitForSelector('#cmp-memo:not([hidden])');
    check('R1 「＋ 記録する」で語の記録のポップアップ', /φρόνιμος/.test(await page.textContent('#cmp-memo')));
    check('エラーなし（スマホ）', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();

    const n = await open(browser, `${base}/prep/mat/25-1-13`, { vp: { width: 320, height: 640 } });
    await openDict(n.page, 2);
    await tap(n.page, verb);
    const over = await n.page.evaluate((P) => { const x = document.querySelector(`${P} .cmp-body`); return x.scrollWidth - x.clientWidth; }, P);
    check('N1 320px で横にはみ出さない', over <= 0, `${over}px`);
    await shot(n.page, 'dict-inter-320');
    await n.ctx.close();

    const pc = await open(browser, `${base}/prep/mat/25-1-13`, { vp: PC });
    await pc.page.locator('[data-itab="dict"]').click();
    await settle(pc.page);
    await pc.page.waitForSelector('.cmp-pane[data-unit="dict"] .cmp-card');
    const d = await pc.page.evaluate(() => ({ tabs: [...document.querySelectorAll('.cmp-itab')].map((x) => x.textContent.replace(/\d+$/, '')).join(), inter: !!document.querySelector('.cmp-inter, .cmp-card-ja, .cmp-use'), sum: !!document.querySelector('.cmp-card-sum') }));
    check('P1 PC はタブ3つと縦一列のカード（#901）', d.tabs === '比較,関連,辞書' && !d.inter && d.sum, JSON.stringify(d));
    await pc.ctx.close();
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
