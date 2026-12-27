#!/usr/bin/env node
/**
 * verify-prep-compare-panel.cjs — FishGate スマホ「読む」の比較のパネル（キュー #887）
 *
 *   P1. 節の表示は送りの行（章:節）の1か所だけ。送り（前後）と「＋ 記録する」は従来どおり。「＋ 記録する」とタブの位置は変わらない
 *   P2. シートの見出しは「比較する翻訳」1つ。開くボタンは「比較する翻訳（n）」。旧名は画面に無い（PC・開始画面の注記を含む）
 *   P3. 「訳文をすべて選ぶ」はチェックの行と同じ形。押すと訳文すべてにチェック
 *   P4. 短い節の頁は下の余りに続きの節が出て、空白のままにならない。長い節では出ない。写しは語のタップ・選択の対象にしない
 *   P5. 訳の名前は本文より小さく本文の上の行、訳文の間に区切り線
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openTab } = require('./lib/prep-mobile-nav.cjs');
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const ctx = await browser.newContext(Object.assign({ viewport: opt.vp || SP, serviceWorkers: 'block' }, mob ? { hasTouch: true, isMobile: true } : {}));
  await ctx.route(SB + '/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/rest/v1/subscriptions') return route.fulfill(json(200, ACTIVE_SUB()));
    if (/^\/rest\/v1\/rpc\/is_/.test(p)) return route.fulfill(json(200, false));
    if (p === '/auth/v1/user') return route.fulfill(json(200, JSON.parse(sessionJson()).user));
    if (p === '/rest/v1/user_settings') return route.fulfill(json(406, { code: 'PGRST116' }));
    if (p === '/rest/v1/collected_items' && req.method() === 'POST') {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (_) { /* noop */ }
      const now = new Date().toISOString();
      const row = Object.assign({ id: 'c' + Date.now(), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
      return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
    }
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s, store }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      localStorage.setItem('prep_hint_flow_done_v1', '1'); localStorage.setItem('prep_hint_mine_done_v1', '1'); localStorage.setItem('prep_hint_rednote_done_v1', '1');
      for (const [k, v] of Object.entries(store || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson(), store: opt.store || null });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(url);
  await ready(page);
  return { ctx, page };
}
async function ready(page) {
  await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 });
  await page.waitForTimeout(1000);
}
const cfg = (mats) => ({ layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666, mats, read: 'greek', matsKeep: true, insp: { tab: 'dict', dist: 'author' }, m: { lane: 'text', text: 'text' } });
/* 今の頁：節の表示の場所・余白・札・区切り */
const face = (page) => page.evaluate(() => {
  const pn = document.querySelector('#cmp-pn'), b = pn.querySelector('.cmp-body.cmp-paged');
  const p = b.children[Math.round(b.scrollLeft / b.clientWidth)];
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const top = (e) => Math.round(e.getBoundingClientRect().top);
  /* パネルの見える字のうち、節の番号だけ・章:節を含むもの（本文と、続きの節の写しは除く） */
  const refs = [];
  const w = document.createTreeWalker(pn, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const e = n.parentElement, t = n.textContent.trim(), r = e.getBoundingClientRect();
    if (!t || !vis(e) || e.closest('.cmp-next, .cmp-tr, .cmp-gk') || r.right <= 0 || r.left >= window.innerWidth) continue;
    if (/\d+:\d+/.test(t) || /^\d+$/.test(t)) refs.push(t);
  }
  const rows = [...p.querySelectorAll(':scope > .cmp-verse-b > :is(.cmp-gk, .cmp-tr)')];
  const tag = rows[1] && rows[1].querySelector('.cmp-tr-tag');
  const next = p.querySelector('.cmp-next');
  const nr = next && next.getBoundingClientRect(), pr = p.getBoundingClientRect(), vr = p.querySelector('.cmp-verse-b').getBoundingClientRect();
  const blank = pr.bottom - (nr && nr.height > 20 ? nr.bottom : vr.bottom);
  return {
    refs, blank: Math.round(blank), ratio: Math.round(blank / pr.height * 100) / 100, next: nr ? Math.round(nr.height) : 0,
    nextIds: next ? next.querySelectorAll('[data-token-id], [data-v], .cmp-tr, .cmp-gk').length : 0, nextText: next ? next.textContent.slice(0, 40) : '',
    rec: top(pn.querySelector('.cmp-pn-rec button')), tabs: top(pn.querySelector('.cmp-pn-band')),
    tag: tag ? { size: parseFloat(getComputedStyle(tag).fontSize), body: parseFloat(getComputedStyle(rows[1]).fontSize), display: getComputedStyle(tag).display, line: parseFloat(getComputedStyle(rows[1]).borderTopWidth) } : null,
    over: p.scrollHeight - p.clientHeight,
  };
});
const next = async (page, act = 'pg-next') => { await page.click(`#cmp-pn [data-act="${act}"]`); await page.waitForTimeout(800); };
(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const vp of [SP, { width: 430, height: 932 }, { width: 320, height: 700 }]) {
      const n = `幅${vp.width}`;
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { vp, store: { compare_config_v1: cfg(['greek', 'tr:JA1955']) } });
      await openTab(page, 'cmp'); await ready(page);
      const a = await face(page);
      check(`P1 ${n}：節の表示は送りの行の1か所（25:1）`, a.refs.join() === '25:1', JSON.stringify(a.refs));
      check(`P5 ${n}：訳の名前は本文より小さく本文の上・区切り線`, a.tag && a.tag.size < a.tag.body && a.tag.display === 'block' && a.tag.line >= 1, JSON.stringify(a.tag));
      await next(page);
      const b = await face(page);
      check(`P1 ${n}：次の節へ送ると 25:2 の1か所・「＋ 記録する」とタブの位置は同じ`, b.refs.join() === '25:2' && b.rec === a.rec && b.tabs === a.tabs, JSON.stringify([b.refs, a.rec, b.rec, a.tabs, b.tabs]));
      check(`P4 ${n}：短い節の頁の下の空白は頁の15%以下（続きの節が出る）・縦の送りは増えない`, b.ratio <= 0.15 && (b.next === 0 || b.over <= 0) && (b.next === 0 || /^3/.test(b.nextText)), JSON.stringify([b.blank, b.ratio, b.next, b.over, b.nextText]));
      check(`P4 ${n}：続きの節は語・節・訳の行として数えない`, b.nextIds === 0, String(b.nextIds));
      await next(page, 'pg-prev');
      check(`P1 ${n}：前の節へ戻る`, (await face(page)).refs.join() === '25:1');
      await shot(page, `cmp-${vp.width}`);
      await page.click('#cmp-pn [data-pnrec="add"]'); await page.waitForTimeout(600);
      check(`P1 ${n}：「＋ 記録する」で記録のポップアップが開く`, await page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.getClientRects().length && /25:1/.test(d.textContent))));
      errors.push(...page.errors); await ctx.close();
    }
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { store: { compare_config_v1: cfg(['greek', 'tr:JA1955']) } });
      await openTab(page, 'cmp'); await ready(page);
      await page.click('#cmp-pn .cmp-pane-h .cmp-mat-b'); await page.waitForTimeout(400);
      const s = await page.evaluate(() => {
        const m = document.querySelector('#cmp-pn .cmp-tmenu'), vis = (e) => e.getBoundingClientRect().width > 2 && e.getBoundingClientRect().height > 2;
        const all = m.querySelector('[data-act="mats-all-tr"]'), row = m.querySelector('input[value="tr:JA1955"]').closest('label');
        const box = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return [Math.round(r.left), Math.round(r.width), Math.round(r.height), c.fontSize, c.borderBottomWidth, c.borderRadius]; };
        const textLeft = (e) => Math.round(e.getBoundingClientRect().left);
        return { heads: [...m.querySelectorAll('.cmp-sheet-h b, legend')].filter(vis).map((x) => x.textContent), btn: document.querySelector('#cmp-pn .cmp-pane-h .cmp-mat-s').textContent.trim(), all: box(all), row: box(row), lx: [textLeft(all.lastElementChild), textLeft(row.querySelector('.cmp-mat-l'))], old: /表示するもの/.test(document.documentElement.innerHTML) };
      });
      check('P2 シートの見出しは「比較する翻訳」1つ・開くボタンは「比較する翻訳（2）」・旧名は無い', s.heads.join() === '比較する翻訳' && s.btn === '比較する翻訳（2）' && !s.old, JSON.stringify(s));
      check('P3 「訳文をすべて選ぶ」はチェックの行と同じ形（左端・幅・高さ・字の大きさ・区切り線・文字の位置）', s.all.join() === s.row.join() && Math.abs(s.lx[0] - s.lx[1]) <= 6, JSON.stringify([s.all, s.row, s.lx]));
      await shot(page, 'cmp-sheet');
      await page.click('#cmp-pn [data-act="mats-all-tr"]'); await page.waitForTimeout(900);
      const t = await page.evaluate(() => [...document.querySelectorAll('#cmp-pn input[name="cmp-mat"][value^="tr:"]')].map((x) => x.checked));
      check('P3 押すと訳文すべてにチェック', t.length >= 3 && t.every(Boolean), JSON.stringify(t));
      errors.push(...page.errors); await ctx.close();
    }
    /* #893：全部選んでいる間は「すべて外す」。原文側と手元の訳はどちらの操作でも変わらない */
    for (const [vpName, vp, root] of [['スマホ', SP, '#cmp-pn'], ['PC', PC, '.cmp-pane[data-unit="text"]']]) {
      for (const mine of [true, false]) {
        const n = `${vpName}・手元の訳を${mine ? '選んでいる' : '選んでいない'}`;
        const others = ['greek', 'wo'].concat(mine ? ['mine:新改訳2017'] : []);
        const store = { compare_config_v1: cfg(others.concat('tr:JA1955')), compare_texts_v2: { 'MAT.25': { set: ['新改訳2017'], entries: [{ label: '新改訳2017', verses: { 1: 'そこで、天の御国は。' } }] } } };
        const { ctx, page } = await open(browser, base + '/prep/mat/25', { vp, store });
        if (vp === SP) { await openTab(page, 'cmp'); await ready(page); }
        await page.click(vp === SP ? '#cmp-pn .cmp-pane-h .cmp-mat-b' : `${root} .cmp-tmenu-b`); await page.waitForTimeout(400);
        const state = () => page.evaluate((r) => {
          const m = document.querySelector(r + ' .cmp-tmenu');
          const on = [...m.querySelectorAll('input[name="cmp-mat"]:checked')].map((x) => x.value);
          return { label: m.querySelector('[data-act="mats-all-tr"]').textContent.trim(), count: m.querySelectorAll('[data-act="mats-all-tr"]').length, open: !m.hidden,
            tr: on.filter((v) => v.startsWith('tr:')).sort().join(), other: on.filter((v) => !v.startsWith('tr:')).sort().join(), all: [...m.querySelectorAll('input[value^="tr:"]')].length,
            mats: window.__compare.config.mats.filter((k) => !k.startsWith('tr:')).sort().join() };
        }, root);
        const press = async () => { await page.click(`${root} .cmp-tmenu [data-act="mats-all-tr"]`); await page.waitForTimeout(900); };
        const keep = others.slice().sort().join(), allTr = ['tr:BUN', 'tr:JA1955', 'tr:WEB'].join();
        const a = await state();
        check(`#893 ${n}：一部だけ選んでいるときは「訳文をすべて選ぶ」`, a.label === '訳文をすべて選ぶ' && a.tr === 'tr:JA1955' && a.count === 1, JSON.stringify(a));
        await press(); const b = await state();
        check(`#893 ${n}：押すと全部選ばれ「訳文をすべて外す」になる・原文側と手元の訳は変わらない`, b.label === '訳文をすべて外す' && b.tr === allTr && b.other === keep && b.mats === keep && b.open, JSON.stringify(b));
        await shot(page, `alloff-${vp.width}-${mine ? 'mine' : 'nomine'}`);
        await press(); const c = await state();
        check(`#893 ${n}：「すべて外す」で訳文が全部外れ「すべて選ぶ」に戻る・原文側と手元の訳は変わらない`, c.label === '訳文をすべて選ぶ' && c.tr === '' && c.other === keep && c.mats === keep && c.count === 1, JSON.stringify(c));
        await press(); const d = await state();
        check(`#893 ${n}：無選択から押すと全部選ばれる`, d.tr === allTr && d.other === keep, JSON.stringify(d));
        await page.click(`${root} .cmp-tmenu input[value="tr:WEB"]`); await page.waitForTimeout(900);
        check(`#893 ${n}：1つ外すと「訳文をすべて選ぶ」に戻る`, (await state()).label === '訳文をすべて選ぶ');
        errors.push(...page.errors); await ctx.close();
      }
    }
    {
      /* #893：訳文のほかに何も選んでいないとき。材料は最低1つなので、先頭の訳を残す */
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { store: { compare_config_v1: cfg(['tr:JA1955', 'tr:BUN', 'tr:WEB']) } });
      await openTab(page, 'cmp'); await ready(page);
      await page.click('#cmp-pn .cmp-pane-h .cmp-mat-b'); await page.waitForTimeout(400);
      await page.click('#cmp-pn [data-act="mats-all-tr"]'); await page.waitForTimeout(900);
      const mats = await page.evaluate(() => window.__compare.config.mats.join());
      check('#893 訳文だけを出しているときの「すべて外す」は、先頭の訳（口語訳）を残す', mats === 'tr:JA1955', mats);
      errors.push(...page.errors); await ctx.close();
    }
    /* 長い節：続きは出さず、頁の中で縦に送る。語を選んだときの左上は語だけ */
    {
      const { ctx, page } = await open(browser, base + '/prep/rom/8-1-5', { store: { compare_config_v1: cfg(['greek', 'wo', 'tr:JA1955', 'tr:BUN', 'tr:WEB']) } });
      await openTab(page, 'cmp'); await ready(page);
      const a = await face(page);
      check('P4 長い節は続きを出さない（高さ0）・頁の中で縦に送れる', a.next <= 1 && a.over > 0, JSON.stringify([a.next, a.over]));
      /* 語を選んで比較のタブへ戻ると、左上は語だけ（節は送りの行） */
      await page.click('.cmp-body.cmp-paged .cmp-page[data-v="1"] .cmp-gk [data-token-id]');
      await page.waitForSelector('#cmp-pn .cmp-card.is-open', { timeout: 15000 });
      await openTab(page, 'cmp'); await ready(page);
      const t = await page.textContent('#cmp-pn .cmp-pn-tgt');
      const r = await face(page);
      check('P1 語を選んでいるとき：左上は語だけ・節の表示は1か所', !!t && !/\d/.test(t) && r.refs.join() === '8:1', JSON.stringify([t, r.refs]));
      errors.push(...page.errors); await ctx.close();
    }
    /* PC と開始画面の文言 */
    {
      const { ctx, page } = await open(browser, base + '/prep/mat/25', { vp: PC, store: { compare_config_v1: cfg(['greek', 'tr:JA1955']) } });
      await page.click('.cmp-pane[data-unit="text"] .cmp-tmenu-b');
      const r = await page.evaluate(() => { const m = document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu'); return { legend: m.querySelector('legend').getBoundingClientRect().height > 2 && m.querySelector('legend').textContent, btn: document.querySelector('.cmp-pane[data-unit="text"] .cmp-tmenu-b').textContent, vh: document.querySelectorAll('.cmp-pane[data-unit="text"] .cmp-vh').length }; });
      check('P2 PC：見出し・ボタンが「比較する翻訳」・本文の節番号は従来どおり', r.legend === '比較する翻訳' && /^比較する翻訳（2）/.test(r.btn) && r.vh > 0, JSON.stringify(r));
      const note = fs.readFileSync(path.join(__dirname, '../../public/prep-start.html'), 'utf8');
      check('P2 開始画面の注記も新しい名前', /「比較する翻訳」から持ち込めます/.test(note) && !/表示するもの/.test(note));
      errors.push(...page.errors); await ctx.close();
    }
    check('ページのエラーなし', !errors.length, errors.join(' | '));
  } finally {
    await browser.close();
    srv.close();
  }
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} PASS`);
  process.exit(bad ? 1 : 0);
})();
