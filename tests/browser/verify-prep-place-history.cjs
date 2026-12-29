#!/usr/bin/env node
/**
 * verify-prep-place-history.cjs — FishGate PC の左の面（キュー #930）：見出しなしのアイコン付きの行、最近開いた箇所、ピン留め、アカウント同期
 *
 *   A. 1440・1280・1024・比較の列並び：最上部が見出しなしのアイコン付きの行（線画・行全体が押せる・件数は右）。「この箇所の備え」が残っていない。横はみ出しなし
 *   B. 履歴：新しい順・日付の区切り・件数の上限なし（1,000件を超えても全部。左の面のスクロールで見られる）・箇所名だけ・現在の箇所
 *   C. 開き直しても重複せず先頭へ。行を押すとその箇所へ移る。書・章・節を選んでいる途中の箇所は残さない
 *   D. ピン留め：押す範囲が行と分かれている。色と形。下の履歴に重複しない。もう一度押すと外れる。残せなければ元に戻して知らせる
 *   E. 別の端末でも同じ履歴・ピン留め。スマホで開いた箇所も入る（スマホの画面には出さない）。端末には保存しない
 *   F. 表が無い（SQL の実行前）・読めないとき：件数の行はそのまま、エラーなし
 *   G. アカウントの「続きからと履歴を消す」で履歴が消え（ピン留めは残る）、元に戻せる
 *   H. 中央と右の面：見出しは黒に近い色。茶色の枠は「メモ」だけ（#947：記録の一覧の間は出ない）
 *
 * 実行：node tests/browser/verify-prep-place-history.cjs  （SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const pickPlace = require('./lib/pick-place.cjs');
const { signInBrowser, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, d) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d !== undefined ? '  — ' + JSON.stringify(d) : ''}`); };
const ago = (days, min = 0) => { const d = new Date(); d.setDate(d.getDate() - days); return new Date(d.getTime() - min * 60e3).toISOString(); };
const PC = { width: 1440, height: 900 };
const URL_NT = '/prep/mat/3';   /* 本文の違い（16節）と並行箇所のある章 */

/* 擬似のアカウント。複数の端末（context）で同じ db を使う */
const newDb = (rows, o) => Object.assign({ rows: new Map((rows || []).map((r) => [r.path, Object.assign({ pinned_at: null }, r)])), table: true, failRead: false, failPut: false, gets: 0, puts: [], places: null }, o);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (r, status, data) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });

  async function device(db, viewport = PC, extra = {}) {
    const ctx = await browser.newContext(Object.assign({ viewport, serviceWorkers: 'block' }, extra));
    ctx.setDefaultTimeout(15000);
    await ctx.route(SB + '/rest/v1/prep_place_history*', (r) => {
      const q = r.request(), u = new URL(q.url());
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (!db.table) return json(r, 404, { code: 'PGRST205', message: 'Could not find the table' });
      if (q.method() === 'GET') {
        db.gets++;
        if (db.failRead) return json(r, 500, { message: 'x' });
        const all = [...db.rows.values()].sort((a, b) => Date.parse(b.opened_at) - Date.parse(a.opened_at) || (a.path < b.path ? -1 : 1));
        const from = Number(u.searchParams.get('offset') || 0), n = Math.min(1000, Number(u.searchParams.get('limit') || 1000));   /* PostgREST の既定の上限 */
        return json(r, 200, all.slice(from, from + n));
      }
      if (q.method() === 'DELETE') { if (u.searchParams.get('pinned_at') !== 'is.null') return json(r, 400, {}); for (const [k, v] of db.rows) if (!v.pinned_at) db.rows.delete(k); return r.fulfill({ status: 204, headers: cors }); }
      if (db.failPut) return json(r, 500, { message: 'x' });
      for (const x of [].concat(q.postDataJSON())) { db.puts.push(x); db.rows.set(x.path, Object.assign({ opened_at: new Date().toISOString(), pinned_at: null }, db.rows.get(x.path), x)); }   /* 送った列だけを上書き */
      return r.fulfill({ status: 201, headers: cors });
    });
    await ctx.route(SB + '/rest/v1/prep_places*', (r) => {
      const q = r.request();
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      if (q.method() === 'GET') return json(r, 200, db.places ? [db.places] : []);
      db.places = q.postDataJSON(); return r.fulfill({ status: 201, headers: cors });
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    return { ctx, page };
  }
  const settle = async (page) => {
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading') && !/…/.test((document.querySelector('.cmp-side') || {}).innerText || ''), null, { timeout: 30000 });
    await page.waitForTimeout(300);
  };
  const go = async (page, url) => { await page.goto(base + url); await settle(page); };
  const until = async (fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  const side = (page) => page.evaluate(() => {
    const el = document.querySelector('.cmp-side'), out = { pins: [], hist: [], days: [], heads: [], cur: [] };
    if (!el) return null;
    let sec = '';
    el.querySelectorAll('.cmp-side-t, .cmp-side-d, .cmp-side-g').forEach((x) => {
      const t = x.textContent;
      if (x.matches('.cmp-side-t')) { sec = t; out.heads.push(t); } else if (x.matches('.cmp-side-d')) out.days.push(t);
      else { (sec === 'ピン留め済み' ? out.pins : out.hist).push(t); if (x.getAttribute('aria-current') === 'page') out.cur.push(t); }
    });
    return Object.assign(out, { text: el.innerText, top: el.scrollTop, over: document.documentElement.scrollWidth - innerWidth, sideOver: el.scrollWidth - el.clientWidth, rail: el.classList.contains('is-rail') });
  });
  const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const pinBtn = (page, label) => page.locator(`.cmp-side-pin[aria-label="${label}をピン留め"]`);

  const SEED = [
    { path: '/prep/rom/8-1-11', opened_at: ago(0, 1) }, { path: '/prep/jhn/3-16-18', opened_at: ago(1) }, { path: '/prep/luk/15', opened_at: ago(3) },
    { path: '/prep/psa/23', opened_at: ago(5) }, { path: '/prep/1co/13-1-14-1', opened_at: ago(12) }, { path: '/prep/eph/2-1-10', opened_at: ago(20) }, { path: '/prep/gen/1-1-5', opened_at: ago(200) },
  ];
  try {
    /* ───── A ───── */
    for (const [w, h] of [[1440, 900], [1280, 800], [1024, 768]]) {
      const { ctx, page } = await device(newDb(SEED), { width: w, height: h });
      await go(page, URL_NT);
      const rows = () => page.evaluate(() => {
        const el = document.querySelector('.cmp-side'), rs = [...el.querySelectorAll('.cmp-side-r')], sb = el.getBoundingClientRect();
        const first = [...el.querySelectorAll('*')].find((x) => x.matches('h1, h2, h3, .cmp-side-r'));
        return { first: first && first.className.split(' ')[0], ids: rs.map((r) => r.dataset.sideAct).join(), btn: rs.every((r) => r.tagName === 'BUTTON'), svg: rs.every((r) => r.querySelector('svg.fg-ico:not(.fg-ico-f)')),
          wide: rs.every((r) => r.getBoundingClientRect().width >= sb.width - 14), right: rs.every((r) => { const c = r.querySelector('.cmp-side-c').getBoundingClientRect(); return sb.right - c.right < 24; }), names: rs.map((r) => r.getAttribute('aria-label')).join('|'), old: /この箇所の備え/.test(document.body.innerHTML) };
      });
      const a = await rows(), s = await side(page);
      check(`A ${w}：最上部は見出しなしで、アイコン付きの4行（線画・行全体がボタン）`, a.first === 'cmp-side-r' && a.ids === 'rec,diff,par,mine' && a.btn && a.svg && a.wide, a);
      check(`A ${w}：「この箇所の備え」が画面にも読み上げにも残っていない`, !a.old);
      check(`A ${w}：横はみ出しなし`, s.over <= 0 && s.sideOver <= 0, [s.over, s.sideOver]);
      if (w > 1024) check(`A ${w}：件数・有無は行の右端`, a.right && !s.rail);
      else {
        check('A 1024：細い帯に畳まれ、履歴は出ない', s.rail && !s.heads.length, s);
        await page.click('.cmp-side [data-side-act="toggle"]'); await settle(page);
        const o = await side(page);
        check('A 1024：手で開くと履歴まで見られ、横はみ出しなし', !o.rail && o.hist.length === 8 && o.over <= 0 && o.sideOver <= 0, o);
      }
      if (w === 1280) {
        if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-insp] .cmp-itab[data-itab="cmp"]');
        await page.click('.cmp-pane[data-insp] input[name="cmp-tl"][value="columns"]'); await settle(page);
        const c = await rows(), cs = await side(page);
        check('A 比較の列並び：左は畳まれ、アイコンの行は同じ', cs.rail && c.ids === 'rec,diff,par,mine' && c.svg && cs.over <= 0, c);
        await shot(page, 'columns-1280');
      } else await shot(page, `side-${w}`);
      check(`A ${w}：エラーなし`, !page.errors.length, page.errors);
      await ctx.close();
    }

    /* ───── B・C・D ───── */
    const db = newDb(SEED);
    const { ctx, page } = await device(db);
    await go(page, URL_NT);
    let s = await side(page);
    check('B 新しい順に、今開いた箇所が先頭。5件で切らない', s.hist.join('|') === 'マタイ 3章|ローマ 8:1–11|ヨハネ 3:16–18|ルカ 15章|詩篇 23章|第一コリント 13:1–14:1|エペソ 2:1–10|創世記 1:1–5', s.hist);
    check('B 今開いている箇所だけが現在', s.cur.join() === 'マタイ 3章', s.cur);
    const m = new Date(ago(200));
    check('B 日付の区切り', s.days.join('|') === `今日|昨日|過去7日間|過去30日間|${m.getFullYear()}年${m.getMonth() + 1}月`, s.days);
    check('B ピン留めが無ければ「ピン留め済み」の見出しは出ない', s.heads.join() === '最近開いた箇所', s.heads);

    await page.click('.cmp-side-g[data-path="/prep/luk/15"]');
    await page.waitForFunction(() => location.pathname === '/prep/luk/15'); await settle(page);
    s = await side(page);
    check('C 行を押すとその箇所へ移り、重複せず先頭へ', s.hist.slice(0, 3).join('|') === 'ルカ 15章|マタイ 3章|ローマ 8:1–11' && s.hist.filter((x) => x === 'ルカ 15章').length === 1 && s.cur.join() === 'ルカ 15章' && s.hist.length === 8, s.hist);
    check('C アカウントに時刻が残る（同じ箇所は1行）', await until(() => db.rows.size === 8 && Date.now() - Date.parse(db.rows.get('/prep/luk/15').opened_at) < 20000), db.rows.size);
    await go(page, URL_NT);
    s = await side(page);
    check('C URL で開き直しても重複せず先頭へ', s.hist[0] === 'マタイ 3章' && s.hist.length === 8, s.hist);

    /* 押す範囲 */
    const hit = await page.evaluate(() => {
      const li = document.querySelector('.cmp-side-g[data-path="/prep/rom/8-1-11"]').closest('li'), b = li.getBoundingClientRect(), y = b.top + b.height / 2;
      const at = (x) => { const e = document.elementFromPoint(x, y).closest('[data-side-act]'); return e && e.dataset.sideAct; };
      return [at(b.left + 6), at(b.left + b.width / 2), at(b.right - 20)];
    });
    check('D 行は箇所へ、右端はピン留め（押す範囲が分かれている）', hit.join() === 'go,go,pin', hit);
    const look = (label) => pinBtn(page, label).evaluate((b) => ({ on: b.getAttribute('aria-pressed'), color: getComputedStyle(b).color, fill: !!b.querySelector('.fg-ico-f') }));
    const off = await look('エペソ 2:1–10');
    await pinBtn(page, 'エペソ 2:1–10').click();
    s = await side(page);
    const on = await look('エペソ 2:1–10');
    check('D 押すと「ピン留め済み」に移り、下の履歴に重複しない。箇所は移らない', s.heads.join() === 'ピン留め済み,最近開いた箇所' && s.pins.join() === 'エペソ 2:1–10' && !s.hist.includes('エペソ 2:1–10') && new URL(page.url()).pathname === URL_NT, s);
    check('D ピン留め済みは色と形（塗り）で分かる', on.on === 'true' && off.on === 'false' && on.color !== off.color && on.fill && !off.fill, [off, on]);
    await pinBtn(page, '創世記 1:1–5').click();
    check('D アカウントに残る', await until(() => db.rows.get('/prep/eph/2-1-10').pinned_at && db.rows.get('/prep/gen/1-1-5').pinned_at));
    s = await side(page);
    check('D ピン留めの中は、最近開いた順', s.pins.join('|') === 'エペソ 2:1–10|創世記 1:1–5', s.pins);
    await shot(page, 'pinned-1440');
    await page.click('.cmp-side-g[data-path="/prep/gen/1-1-5"]');
    await page.waitForFunction(() => location.pathname === '/prep/gen/1-1-5'); await settle(page);
    s = await side(page);
    check('D ピン留めした箇所を開くと、ピン留めの中で先頭・現在になる（ピン留めは外れない）', s.pins.join('|') === '創世記 1:1–5|エペソ 2:1–10' && s.cur.join() === '創世記 1:1–5' && !s.hist.includes('創世記 1:1–5'), s);
    check('D 開き直しは時刻だけを送る', !('pinned_at' in db.puts[db.puts.length - 1]) && !!db.rows.get('/prep/gen/1-1-5').pinned_at, db.puts[db.puts.length - 1]);

    /* ───── E ───── */
    const d2 = await device(db);
    await go(d2.page, '/prep/gen/1-1-5');
    const s2 = await side(d2.page);
    check('E 別の端末でも同じ履歴とピン留め', s2.pins.join() === s.pins.join() && s2.hist.join() === s.hist.join(), [s2, s]);
    await d2.ctx.close();
    const sp = await device(db, { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
    const gets = db.gets;
    await go(sp.page, '/prep/php/2-5-11');
    check('E スマホで開いた箇所もアカウントに残る。スマホの画面には左の面を出さず、読みにも行かない', (await until(() => db.rows.has('/prep/php/2-5-11'))) && !(await side(sp.page)) && db.gets === gets, [db.rows.size, db.gets - gets]);
    await sp.ctx.close();
    await page.evaluate(() => { const t = Date.now(); Date.now = () => t + 60000; document.dispatchEvent(new Event('visibilitychange')); });
    check('E 画面に戻ってきたときに、別の端末で開いた箇所が入る', await until(async () => (await side(page)).hist.includes('ピリピ 2:5–11')), (await side(page)).hist);
    const ls = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !/auth-token/.test(k))));
    check('E 履歴もピン留めも、この端末には保存しない', !/eph\/2-1-10|rom\/8-1-11/.test(ls));

    await pinBtn(page, 'エペソ 2:1–10').click();
    s = await side(page);
    check('D もう一度押すと外れ、履歴の元の時刻の所へ戻る', s.pins.join() === '創世記 1:1–5' && s.hist.includes('エペソ 2:1–10') && (await until(() => db.rows.get('/prep/eph/2-1-10').pinned_at === null)), s);
    db.failPut = true;
    await pinBtn(page, 'ローマ 8:1–11').click();
    check('D 残せなければ元に戻して知らせる', (await until(async () => /ピン留めを保存できませんでした/.test(await page.evaluate(() => (document.getElementById('cmp-toast') || {}).textContent || '')))) && !(await side(page)).pins.includes('ローマ 8:1–11'));
    db.failPut = false;

    /* 箇所バーで選んでいる途中 */
    await go(page, '/prep/rom/8-1-11');
    await pickPlace(page, { book: 'GAL', ch: 5, from: 16, to: 26 }); await page.waitForFunction(() => location.pathname === '/prep/gal/5-16-26');
    await settle(page);
    s = await side(page);
    check('C 書・章・節を選んだ箇所は、最後の1つだけが履歴に入る（途中の1章・章全体は入らない）', s.hist.filter((x) => /^ガラテヤ/.test(x)).join() === 'ガラテヤ 5:16–26' && s.cur.join() === 'ガラテヤ 5:16–26', s.hist);
    check('C 少し置くとアカウントにも残る', (await until(() => db.rows.has('/prep/gal/5-16-26'))) && !db.rows.has('/prep/gal/5') && !db.rows.has('/prep/gal/1'));
    check('B〜E エラーなし', !page.errors.length, page.errors);
    await ctx.close();

    /* 件数を限らない */
    {
      const many = [];
      for (let c = 1; many.length < 1200; c++) for (let v = 1; v <= 10; v++) many.push({ path: `/prep/psa/${c}-${v}`, opened_at: ago(2, many.length) });
      many.push({ path: '/prep/rom/8-1-11', opened_at: ago(400) });
      const big = newDb(many);
      const d = await device(big);
      await go(d.page, URL_NT);
      const b = await side(d.page);
      check('B 1,201件でも全部出る（1回の応答の上限 1,000 を超えて読む）', b.hist.length === 1202 && b.hist[1201] === 'ローマ 8:1–11', [b.hist.length, b.hist[1201]]);
      const last = d.page.locator('.cmp-side-g').last();
      await last.scrollIntoViewIfNeeded();
      const top = (await side(d.page)).top;
      check('B 左の面のスクロールで最後まで見られる', top > 1000 && await last.isVisible());
      await d.page.click('.cmp-itab[data-itab="xref"]'); await settle(d.page);
      check('B 右のタブを替えても、左のスクロールの位置は保つ', Math.abs((await side(d.page)).top - top) < 5, [(await side(d.page)).top, top]);
      await last.click();
      await d.page.waitForFunction(() => location.pathname === '/prep/rom/8-1-11'); await settle(d.page);
      const e = await side(d.page);
      check('C 下の方の行を押すと、先頭に移って先頭が見える', e.hist[0] === 'ローマ 8:1–11' && e.hist.length === 1202 && e.top === 0, [e.hist[0], e.hist.length, e.top]);
      await d.ctx.close();
    }

    /* ───── F ───── */
    {
      const none = newDb([], { table: false });
      const d = await device(none);
      await go(d.page, URL_NT);
      let f = await side(d.page);
      check('F 表が無い：件数の行はそのまま出て、履歴の見出しも出ない', /記録/.test(f.text) && /手元の訳/.test(f.text) && !f.heads.length, f);
      await d.page.click('.cmp-side [data-side-act="par"]'); await settle(d.page);
      check('F 表が無くても行の連動は動く。エラーなし', (await d.page.getAttribute('.cmp-pane[data-insp] .cmp-itab.on', 'data-itab')) === 'xref' && !d.page.errors.length, d.page.errors);
      await shot(d.page, 'no-table-1440');
      await d.ctx.close();
      const bad = newDb(SEED, { failRead: true });
      const d3 = await device(bad);
      await go(d3.page, URL_NT);
      await until(async () => /読み込めませんでした/.test((await side(d3.page)).text));
      f = await side(d3.page);
      check('F 読めないとき：件数の行はそのまま、履歴の所に1行で知らせる。エラーなし', /記録/.test(f.text) && /読み込めませんでした/.test(f.text) && !d3.page.errors.length, f);
      await d3.ctx.close();
    }

    /* ───── G ───── */
    {
      const g = newDb(SEED.map((r) => Object.assign({}, r, { pinned_at: r.path === '/prep/psa/23' ? ago(1) : null })), { places: { last_path: '/prep/rom/8-1-11', last_at: ago(0, 1), recent: [], cleared_at: null } });
      const d = await device(g);
      await d.page.goto(base + '/account?return=%2Fprep%2Fhome#fishgate');
      await d.page.waitForSelector('#acct-clear', { state: 'visible' });
      await d.page.click('#acct-clear'); await d.page.click('#acct-clear-go');
      const said = (re) => d.page.waitForFunction((x) => new RegExp(x).test(document.getElementById('acct-clear-msg').textContent), re);
      await said('消しました');
      check('G 「続きからと履歴を消す」で履歴が消え、ピン留めは残る', [...g.rows.keys()].join() === '/prep/psa/23' && !g.places.last_path, [...g.rows.keys()]);
      await d.page.click('#acct-clear-undo'); await said('元に戻しました');
      check('G 元に戻すと、履歴が元の時刻で戻る', g.rows.size === 7 && SEED.every((r) => Date.parse(g.rows.get(r.path).opened_at) === Date.parse(r.opened_at)) && g.rows.get('/prep/psa/23').pinned_at && g.places.last_path === '/prep/rom/8-1-11', [...g.rows.values()]);
      check('G エラーなし', !d.page.errors.length, d.page.errors);
      await d.ctx.close();
    }

    /* ───── H ───── */
    {
      const d = await device(newDb(SEED));
      await go(d.page, URL_NT);
      await d.page.click('.cmp-side [data-side-act="rec"]'); await settle(d.page);
      const c = await d.page.evaluate(() => {
        const rgb = (v) => { const x = document.createElement('i'); x.style.color = `var(${v})`; document.querySelector('.cmp-main').appendChild(x); const r = getComputedStyle(x).color; x.remove(); return r; };
        const vis = (q) => [...document.querySelectorAll(q)].filter((x) => x.getClientRects().length);
        const text = rgb('--fg-y-text'), brown = rgb('--fg-y-line-strong');
        return {
          heads: vis('.cmp-main > .cmp-pane :is(h2, h3), .cmp-side :is(h2)').map((x) => getComputedStyle(x).color).filter((x) => x !== text),
          brown: vis('.cmp-main .app-btn, .cmp-main .app-input').filter((x) => getComputedStyle(x).borderTopColor === brown).map((x) => x.textContent.trim()),
          bar: [...document.querySelectorAll('.cmp-main .cmp-pane-h')].map((x) => getComputedStyle(x).borderTopWidth).join(),
        };
      });
      check('H 中央・右・左の見出しは黒に近い色', !c.heads.length, c.heads);
      check('H 記録の一覧の間は、茶色の枠のボタンが無い（「メモ」を出さない。#947）', !c.brown.length && c.bar === '0px,0px', c);
      await go(d.page, URL_NT);
      const memoBrown = await d.page.evaluate(() => { const x = document.createElement('i'); x.style.color = 'var(--fg-y-line-strong)'; document.querySelector('.cmp-main').appendChild(x); const brown = getComputedStyle(x).color; x.remove(); return [...document.querySelectorAll('.cmp-main .app-btn, .cmp-main .app-input')].filter((e) => e.getClientRects().length && getComputedStyle(e).borderTopColor === brown).map((e) => e.textContent.trim()); });
      check('H 茶色の枠のボタンは「メモ」だけ', memoBrown.join() === 'メモ', memoBrown);
      const star = await d.page.evaluate(() => { const v = document.querySelector('.cmp-pane[data-idx="0"] .cmp-vd'), r = v.getBoundingClientRect(), t = v.closest('.cmp-verse').querySelector('[data-token-id]').getBoundingClientRect(); return [r.right, t.left]; });
      check('H 本文の違いの印「*」が、本文の頭の文字に重ならない', star[0] <= star[1] + 0.5, star);
      await d.ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
