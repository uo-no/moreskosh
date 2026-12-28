#!/usr/bin/env node
/**
 * verify-prep-dict-inter.cjs — FishGate スマホの「辞書」：語の塊を並べるインターリニア風（キュー #899・#924）のブラウザ検証
 *
 *   B1. 選んだ節の語が本文順に塊で並び、塊の中身はギリシャ語・短い日本語訳（bible_data.japanese）の2段だけ（#924：文法情報は並びに出ない）。番号・読み・英訳は出ない
 *   B3. （#907）塊に枠と影が無く、幅は中身なり（格子ではない）で文の流れとして折り返す。塊どうしの間はどこでも同じで、行の頭は左端にそろう（#924）。押せる大きさは 44px 以上で、押せる範囲は重ならない
 *   B4. （#914）濃さは日本語訳＞ギリシャ語。開いた語は背景を塗らず、文字色とギリシャ語の下線で示す（押した直後の点滅も背景を使わない）
 *   B2. 「語義／用例」のタブは無い。「N節」と「すべての語／語義のある語」は残る
 *   O1. （#924）語を押すと、語義と2つの入口が並びに重なって出る。語義がいちばん大きく、見出し語・番号・語形は小さい。選んだ語は隠れない
 *   O2. もう一度押すか「×」で閉じる。別の語を押すと切り替わる（開くのは1語）
 *   M1. （#924）開く・閉じる・切り替えるのどれでも、節のどの語でも、並びは動かない（390×844 は 0px。狭い画面は1行分 48px まで）。選んだ語は見えていて、情報に隠れない
 *   R1. 開いた状態の「＋ 記録する」で語の記録のポップアップが開く
 *   N1. 320px 幅で横にはみ出さない
 *   P1. PC の右の欄は縦一列のカードのまま（タブ［比較｜関連｜辞書］）。語の情報はスマホと同じく重ねて出し、行は動かない（#924）
 *
 * 実行：node tests/browser/verify-prep-dict-inter.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { sameTabEntries } = require('./lib/prep-mobile-nav.cjs');   /* #923：2つの入口の行き先を同じタブで読む */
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
const tap = async (page, i) => { await page.locator(`${P} .cmp-card > .cmp-card-h`).nth(i).click(); await settle(page) };

/* 語の並びの位置（面に対する左上） */
const places = (page) => page.evaluate((P) => { const t = document.querySelector(`${P} .cmp-body`).getBoundingClientRect(); return [...document.querySelectorAll(`${P} .cmp-card-h`)].map((h) => { const r = h.getBoundingClientRect(); return [Math.round(r.left - t.left), Math.round(r.top - t.top)]; }); }, P);
/* M1：面を先頭に戻し、見えていて押せる語を順に「開く→次の語へ切り替える→…→閉じる」。1回ごとの並びのずれの最大と、選んだ語が隠れていないか */
async function still(page, at, max) {
  await page.evaluate((P) => { document.querySelector(`${P} .cmp-body`).scrollTop = 0; }, P);
  const count = await page.locator(`${P} .cmp-card-h`).count(), seen = { open: 0, swap: 0, close: 0 }, moved = { open: 0, swap: 0, close: 0 }, hid = [];
  const act = async (kind, i) => {
    const a = await places(page);
    const ok = await page.evaluate(([P, i]) => { const h = document.querySelectorAll(`${P} .cmp-card-h`)[i], r = h.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!h.contains(e)) return false; h.click(); return true; }, [P, i]);
    if (!ok) return false;
    await page.waitForTimeout(120);
    const b = await places(page);
    seen[kind]++;
    moved[kind] = Math.max(moved[kind], ...a.map((x, k) => Math.max(Math.abs(x[0] - b[k][0]), Math.abs(x[1] - b[k][1]))));
    if (kind !== 'close') {
      const bad = await page.evaluate((P) => { const c = document.querySelector(`${P} .cmp-card.is-open`); if (!c) return 'none'; const w = c.querySelector('.cmp-card-h').getBoundingClientRect(), d = c.querySelector('.cmp-card-b').getBoundingClientRect(), v = document.querySelector(`${P} .cmp-body`).getBoundingClientRect(); return w.top < v.top - 1 || w.bottom > v.bottom + 1 ? 'out' : w.top < d.bottom - 1 && d.top < w.bottom - 1 ? 'under' : d.top < v.top - 1 || d.bottom > v.bottom + 1 ? 'over' : ''; }, P);
      if (bad) hid.push(`${kind}${i}:${bad}`);
    }
    return true;
  };
  for (let i = 0; i < count; i++) {
    if ((await openState(page)).length) { const o = await page.evaluate((P) => [...document.querySelectorAll(`${P} .cmp-card`)].findIndex((c) => c.classList.contains('is-open')), P); await act('close', o); }
    if (!(await act('open', i))) continue;
    if (i + 1 < count) await act('swap', i + 1);
  }
  check(`M1 ${at}：開く・切り替える・閉じるで並びが動かない（${max}px まで）`, seen.open >= 5 && seen.swap >= 3 && seen.close >= 5 && moved.open <= max && moved.swap <= max && moved.close === 0, JSON.stringify({ seen, moved }));
  check(`M1 ${at}：選んだ語は見えていて、情報に隠れない`, !hid.length, hid.join(' '));
}

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = sameTabEntries(await chromium.launch());
  try {
    const { ctx, page } = await open(browser, `${base}/prep/mat/25-1-13`);
    await openDict(page, 2);

    const got = await page.evaluate((P) => [...document.querySelectorAll(`${P} .cmp-card-h`)].map((b) => ({ kids: [...b.children].map((x) => x.classList[0]), texts: [...b.children].map((x) => x.textContent), all: b.textContent })), P);
    const want = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/bible_data/nt/MAT/25.json'), 'utf8'));
    const toks = (Array.isArray(want) ? want : want.tokens || want.words).filter((t) => Number(t.verse) === 2);
    check('B1 塊は本文順で、ギリシャ語・日本語訳の2段だけ', got.length === toks.length && got.every((g, i) => g.kids.join() === 'cmp-card-gk,cmp-card-ja' && g.texts[0] === toks[i].text && g.texts[1] === (toks[i].japanese || '') && g.all === g.texts.join('')), `${got.length}/${toks.length} ${got.map((g) => g.texts.join('/')).join(' ')}`);
    check('B1 文法情報は並びに出ていない（見えている文字に、品詞・格・性・数・法・態・時制の語が無い）', !/名詞|動詞|主格|属格|与格|対格|男性|女性|単数|複数|直接|能動|受動|未完了|アオ|[主属与対][男女中][単複]/.test(await page.locator(`${P} .cmp-body`).innerText()), await page.locator(`${P} .cmp-body`).innerText());
    check('B1 短い訳は日本語（英字なし）・番号と読みなし', got.every((g) => g.texts[1] && !/[A-Za-z0-9]/.test(g.texts[1])));
    check('B2 語義／用例のタブが無い', await page.locator(`${P} .cmp-itabs, ${P} .cmp-ichips, ${P} .cmp-pane-h`).count() === 0);
    check('B2 節の表示・出す語の切り替え・調べる欄は無い（#918）', await page.locator(`${P} :is(.cmp-dict-ref, .cmp-dict-h, [data-df], .cmp-dt, [data-lk-find])`).count() === 0);
    const look = await page.evaluate((P) => {
      const cards = [...document.querySelectorAll(`${P} .cmp-card`)];
      const heads = cards.map((c) => c.querySelector('.cmp-card-h')), vis = heads.map((h) => h.getBoundingClientRect());
      /* 押せる範囲：塊と、間の半分ずつまで広げた ::after */
      const boxes = heads.map((h, i) => { const s = getComputedStyle(h, '::after'), r = vis[i], n = (k) => parseFloat(s[k]); return { left: r.left + n('left'), right: r.right - n('right'), top: r.top + n('top'), bottom: r.bottom - n('bottom') }; }).map((r) => ({ ...r, width: r.right - r.left, height: r.bottom - r.top }));
      const next = vis.slice(1).map((r, i) => ({ a: vis[i], b: r, same: Math.abs(r.top - vis[i].top) < 2 }));
      const px = (s) => parseFloat(getComputedStyle(cards[0].querySelector(s)).fontSize);
      return {
        frame: cards.filter((c) => [c, c.querySelector('.cmp-card-h')].some((x) => { const s = getComputedStyle(x); return ['Top', 'Right', 'Bottom', 'Left'].some((d) => parseFloat(s[`border${d}Width`]) > 0) || s.boxShadow !== 'none'; })).length,
        widths: new Set(boxes.map((r) => Math.round(r.width))).size,
        min: Math.min(...boxes.map((r) => Math.min(r.width, r.height))),
        overlap: boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5)),
        fs: ['.cmp-card-gk', '.cmp-card-ja'].map(px),
        gapX: [...new Set(next.filter((x) => x.same).map((x) => Math.round(x.b.left - x.a.right)))],
        gapY: [...new Set(next.filter((x) => !x.same).map((x) => Math.round(x.b.top - x.a.bottom)))],
        starts: [...new Set([vis[0], ...next.filter((x) => !x.same).map((x) => x.b)].map((r) => Math.round(r.left)))],
      };
    }, P);
    check('B3 塊に枠と影が無い', look.frame === 0, `${look.frame}`);
    check('B3 幅は中身なりで、押せる範囲は重ならず 44px 以上', look.widths > 3 && look.min >= 44 && !look.overlap, JSON.stringify(look));
    check('B3 ギリシャ語と日本語訳は 16px', look.fs.join() === '16,16', look.fs.join('/'));
    check('B3 塊どうしの間は横・縦とも1とおりで、行の頭がそろう（#924）', look.gapX.join() === '16' && look.gapY.join() === '12' && look.starts.length === 1, JSON.stringify(look));
    await shot(page, 'dict-inter-blocks');

    const verb = toks.findIndex((t) => t.text === 'ἦσαν');
    const p0 = await places(page);
    await tap(page, verb);
    check('O1 並びの順も位置も変わらない', JSON.stringify(await places(page)) === JSON.stringify(p0));
    const lay = await page.evaluate((P) => {
      const c = document.querySelector(`${P} .cmp-card.is-open`), fs = (q) => parseFloat(getComputedStyle(c.querySelector(q)).fontSize), y = (q) => c.querySelector(q).getBoundingClientRect().top;
      return { sense: fs('.cmp-sense-l'), rest: ['.cmp-sense-d', '.cmp-card-m dd', '.cmp-badge', '.cmp-card-a a'].map(fs), sub: fs('.cmp-card-m dd'), order: y('.cmp-sense-l') < y('.cmp-sense-d') && y('.cmp-sense-d') < y('.cmp-card-m dd'), dt: [...c.querySelectorAll('.cmp-card-m dt')].every((x) => x.getBoundingClientRect().width <= 1), pill: [...c.querySelectorAll('.cmp-card-a a')].filter((a) => !/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(a).borderTopColor)).length };
    }, P);
    check('O1 語義がいちばん大きく上にあり、見出し語・番号・語形は小さく、項目名は見えない（#924）', lay.sense === 20 && lay.rest.every((x) => x < lay.sense) && lay.sub === 12 && lay.order && lay.dt, JSON.stringify(lay));
    check('O1 2つの入口に枠（カプセル）が無い（#924）', lay.pill === 0, JSON.stringify(lay));
    const det = await page.evaluate((P) => { const c = document.querySelector(`${P} .cmp-card.is-open`); return { sense: !!c.querySelector('.cmp-sense-d'), form: c.querySelector('.cmp-card-m').textContent, more: c.querySelectorAll('.cmp-use-s, .cmp-gc').length, acts: [...c.querySelectorAll('.cmp-card-a > *')].map((s) => s.textContent.trim()).join() }; }, P);
    check('O1 語義と2つの入口だけ（用例の4面・構文の候補は「もう少し見る」の先。#922）', det.sense && !det.more && det.acts === '用例を調べる↗,もう少し見る↗', JSON.stringify(det));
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
        tone: ['.cmp-card-ja', '.cmp-card-gk'].map(lum),
      };
    }, P);
    check('B4 開いた語に背景が無い（点滅中も）', mark.clear, JSON.stringify(mark));
    check('B4 開いた語は文字色とギリシャ語の下線で示す', mark.line === 'underline,none' && mark.thick === '2px' && mark.color, JSON.stringify(mark));
    check('B4 濃さは日本語訳＞ギリシャ語', mark.tone[0] < mark.tone[1], mark.tone.join('/'));
    await shot(page, 'dict-inter-open');

    await tap(page, verb);
    check('O2 もう一度押すと閉じる', (await openState(page)).length === 0 && !(await page.locator(`${P} .cmp-card-b`).nth(verb).isVisible()));
    await tap(page, 0);
    const first = await openState(page);
    const last = toks.length - 1;
    await tap(page, last);
    const now = await openState(page);
    check('O2 別の語を押すと切り替わる', now.length === 1 && now[0] !== first[0]);
    await page.locator(`${P} .cmp-card.is-open .cmp-card-x`).click(); await settle(page);
    check('O2 「×」でも閉じ、焦点はその語に戻る', (await openState(page)).length === 0 && await page.evaluate(() => document.activeElement.closest('.cmp-card') && document.activeElement.closest('.cmp-card').dataset.vid) === now[0]);
    await still(page, '390×844', 0);
    if (!(await openState(page)).length) await tap(page, last);

    await page.locator('[data-pnrec="word"]:visible').click();
    await page.waitForSelector('#cmp-memo:not([hidden])');
    check('R1 「＋ 記録する」で語の記録のポップアップ', /φρόνιμος/.test(await page.textContent('#cmp-memo')));
    check('エラーなし（スマホ）', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();

    const n = await open(browser, `${base}/prep/mat/25-1-13`, { vp: { width: 320, height: 640 } });
    await openDict(n.page, 2);
    await still(n.page, '320×640', 48);
    if (!(await openState(n.page)).length) await tap(n.page, verb);
    const over = await n.page.evaluate((P) => { const x = document.querySelector(`${P} .cmp-body`); return x.scrollWidth - x.clientWidth; }, P);
    check('N1 320px で横にはみ出さない', over <= 0, `${over}px`);
    await shot(n.page, 'dict-inter-320');
    await n.ctx.close();

    /* Safari の上下の帯がある iPhone の高さ。本人が示した節（マタイ25:1） */
    const m = await open(browser, `${base}/prep/mat/25-1-13`, { vp: { width: 390, height: 664 } });
    await openDict(m.page, 1);
    await still(m.page, '390×664 マタイ25:1', 48);
    await m.ctx.close();

    const pc = await open(browser, `${base}/prep/mat/25-1-13`, { vp: PC });
    await pc.page.locator('[data-itab="dict"]').click();
    await settle(pc.page);
    await pc.page.waitForSelector('.cmp-pane[data-unit="dict"] .cmp-card');
    const d = await pc.page.evaluate(() => ({ tabs: [...document.querySelectorAll('.cmp-itab')].map((x) => x.textContent.replace(/\d+$/, '')).join(), inter: !!document.querySelector('.cmp-inter, .cmp-card-ja, .cmp-use'), sum: !!document.querySelector('.cmp-card-sum') }));
    check('P1 PC はタブ3つと縦一列のカード（#901）', d.tabs === '比較,関連,辞書' && !d.inter && d.sum, JSON.stringify(d));
    const D = '.cmp-pane[data-unit="dict"]', rows = () => pc.page.evaluate((D) => [...document.querySelectorAll(`${D} .cmp-card-h`)].map((h) => Math.round(h.getBoundingClientRect().top)).join(), D);
    const r0 = await rows(), step = [];
    for (const i of [3, 10, 10]) { await pc.page.locator(`${D} .cmp-card-h`).nth(i).click(); await pc.page.waitForTimeout(300); step.push(await rows() === r0, await pc.page.locator(`${D} .cmp-card-b:visible`).count()); }
    check('P1 PC も、開く・切り替える・閉じるで行が動かない（#924）', step.join() === 'true,1,true,1,true,0', step.join());
    await pc.ctx.close();
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
