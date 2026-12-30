#!/usr/bin/env node
/**
 * verify-prep-word-tap.cjs — FishGate「読む」：口語訳・WEB の語のタップと「＋ 記録する」のポップアップ、「＋」（キュー #876）のブラウザ検証
 *
 *   T1. 口語訳・WEB の区間を押すと、対応する先頭のギリシャ語が選ばれ、辞書がその語で開く（スマホはパネル、PC は辞書の面）。選択の印が付く
 *   T2. 本文の文字は1字も変わらない（区間を入れても余分な空白が無い）。対応の無い所・文語訳・対応付けの無い章は何も起きない
 *   T3. 比較（1節ずつ）の訳文も同じ
 *   R1. （#947）メモの入口は1つ：PC は右の見出しの「メモ」（語があれば語のメモ）、スマホは下端の「この語にメモ」（語のメモ。語を選んでいなければ「N節にメモ」）
 *   R2. ポップアップ：語の情報・メモ欄・「保存」1つ。閉じると何も保存しない。空なら語だけ、書けば語の記録に付く
 *   R3. 記録済みの語：メモを足す・直す・消す（語は二重に記録しない）
 *   R4. DB の制約を緩める前（23514）：語カード＋節のメモに分けて保存し、その旨を出す。取り消すと両方消える。2件目だけ失敗しても語は二重にならない
 *   R5. 記録の一覧・コピーに、語カードの下のメモ。書き直せる
 *   P1. 言語のタブの行の右端は「＋」（新約・旧約。タブが多くても右端に残る。最後の1つは消せない）。PC には出ない
 *
 * 実行：node tests/browser/verify-prep-word-tap.cjs  （SHOTS=<dir> でスクリーンショットを保存）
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
    return route.fulfill(json(200, /prep_workspaces/.test(route.request().url()) ? null : []));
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
const B = '#cmp-main > .cmp-pane[data-unit="read"] .cmp-body';
const READ = (k, extra) => ({ v: 1, mats: ['greek', 'tr:JA1955', 'tr:WEB', 'tr:BUN'], tabs: ['greek', 'tr:JA1955', 'tr:WEB', 'tr:BUN'], read: k, ...extra });
/* PC は「〜を読む」のタブで読む面へ（スマホは最初から読む面） */
const toRead = async (page) => { const t = page.locator('[data-rtab="read"][aria-selected="false"]:visible'); if (await t.count()) { await t.first().click(); await page.waitForSelector(B); await ready(page); } };
const trJson = (code, b, c) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/translations', code, b, c + '.json'), 'utf8'));
const st = (page) => page.evaluate(() => {
  const S = window.__compare.state, t = S.selVid ? S.byVid.get(S.selVid) : null, vis = (x) => x.getClientRects().length > 0;
  return { vid: S.selVid, verse: S.selVerse, lemma: t && t.lemma, tid: t && String(Number(t.tokenId)), panel: S.panel || null,
    card: ((document.querySelector('.cmp-card.is-open') || {}).dataset || {}).vid || null,
    mark: [...document.querySelectorAll('.cmp-seg.cmp-sel')].filter(vis).map((x) => x.dataset.seg),
    rec: [...document.querySelectorAll('[data-pnrec], .cmp-memofab, .cmp-card.is-open .cmp-coll-add')].filter(vis).map((b) => (b.textContent.trim() || b.title).replace(/^＋ /, '')),
    memo: !document.getElementById('cmp-memo').hidden, toast: (document.querySelector('#cmp-toast .cmp-toast-t') || {}).textContent || '',
    overX: document.documentElement.scrollWidth - innerWidth };
});
/* 条件に合う区間を押す（multi＝語が複数の区間） */
async function tapSeg(page, scope, { v, multi } = {}) {
  const seg = await page.evaluate(({ scope, v, multi }) => {
    const S = window.__compare.state;
    const x = [...document.querySelectorAll(scope + ' .cmp-seg')].find((e) => { const ids = e.dataset.seg.split(' '), t = S.byTid.get(ids[0]); return t && t.lemma && (!v || Number(t.verse) === v) && (multi ? ids.length > 1 : ids.length === 1) && e.textContent.length > 1 && e.getClientRects().length; });
    if (!x) return null;
    document.querySelectorAll('[data-test-seg]').forEach((e) => e.removeAttribute('data-test-seg')); x.setAttribute('data-test-seg', '1');
    return x.dataset.seg;
  }, { scope, v, multi });
  if (!seg) return null;
  await page.locator('[data-test-seg]').click();
  await page.waitForFunction(() => { const v = window.__compare.state.selVid, c = document.querySelector('.cmp-card.is-open'); return v && c && c.dataset.vid === v; }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
  return seg;
}
const openRec = async (page) => { await page.locator('[data-pnrec="memo"]:visible, .cmp-memofab:visible').first().click(); await page.waitForSelector('#cmp-memo:not([hidden])'); await page.waitForTimeout(150); };
const save = async (page) => { await page.click('#cmp-memo [data-memo="save"]'); await page.waitForTimeout(700); };

async function taps(browser, base, vp, name) {
  for (const code of ['JA1955', 'WEB']) {
    const { ctx, page } = await open(browser, `${base}/prep/mat/25-1-13`, { vp, cfg: READ('tr:' + code) });
    await toRead(page);
    const src = trJson(code, 'MAT', 25);
    const want = await page.evaluate((B) => [...document.querySelectorAll(B + ' .cmp-run-tr, ' + B + ' .cmp-tr')].map((x) => x.textContent), B);
    const vs = src.verses || src, txt = (n) => { const x = Array.isArray(vs) ? vs.find((o) => Number(o.verse ?? o.v) === n) : vs[n]; return typeof x === 'string' ? x : x && (x.text ?? x.t); };
    const all = await page.evaluate((B) => document.querySelector(B).textContent, B);
    const miss = Array.from({ length: 13 }, (_, i) => txt(i + 1)).filter((t) => !t || !all.includes(t));
    check(`T2 ${name} ${code}：本文の文字の並びは訳文のまま（13節とも）`, miss.length === 0, `${miss.length} / ${want.length}`);
    const seg = await tapSeg(page, B, {});
    let s = await st(page);
    check(`T1 ${name} ${code}：区間を押すと、対応する語が選ばれて辞書がその語で開く`, !!seg && s.tid === seg && s.card === s.vid && (vp === PC || s.panel === 'dict'), JSON.stringify([seg, s.tid, s.lemma, s.card, s.panel]));
    check(`T1 ${name} ${code}：押した区間に選択の印`, s.mark.includes(seg), s.mark.join('|'));
    check(`R1 ${name} ${code}：メモの入口は1つ`, vp === PC ? s.rec.join() === 'メモ' : s.rec.join() === 'この語にメモ', s.rec.join('|'));
    await shot(page, `t1-${name}-${code}`);
    const m = await tapSeg(page, B, { multi: true });
    s = await st(page);
    check(`T1 ${name} ${code}：語が複数の区間は先頭の語`, !!m && s.tid === m.split(' ')[0], JSON.stringify([m, s.tid, s.lemma]));
    check(`${name} ${code}：横にはみ出さない・エラーなし`, s.overX <= 0 && !page.errors.length, page.errors.join('/'));
    /* 対応の無い文字を押しても変わらない（対応付けの segments で tokens が null の区間がある節。そのうちいちばん長いもの） */
    await page.goto(`${base}/prep/mat/${code === 'WEB' ? '13-44-52' : '10-1-10'}`); await page.reload(); await ready(page); await toRead(page);
    await tapSeg(page, B, {});
    const has = await page.evaluate((B) => {
      const w = document.createTreeWalker(document.querySelector(B), NodeFilter.SHOW_TEXT); let best = null;
      while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest('.cmp-seg, button, .cmp-vh') || !n.parentElement.closest('.cmp-run-v')) continue; if (n.textContent.trim().length > (best ? best.textContent.trim().length : 0)) best = n; }
      if (!best) return null;
      const x = document.createElement('span'), t = best.textContent; x.id = 'test-null'; x.textContent = t; best.replaceWith(x); x.scrollIntoView({ block: 'nearest' });
      return t;
    }, B);
    const b4 = await st(page);
    if (has) { await page.locator('#test-null').click(); await page.waitForTimeout(300); }
    const af = await st(page);
    check(`T2 ${name} ${code}：対応の無い所を押しても何も起きない`, !!has && af.vid === b4.vid && af.panel === b4.panel && af.toast === b4.toast, JSON.stringify(has));
    await ctx.close();
  }
  /* 文語訳・対応付けを読めない章 */
  {
    const { ctx, page } = await open(browser, `${base}/prep/mat/25-1-13`, { vp, cfg: READ('tr:BUN') });
    await toRead(page);
    const n = await page.locator(B + ' .cmp-seg').count();
    check(`T2 ${name}：文語訳には押せる区間が無い`, n === 0, String(n));
    await ctx.close();
    const o = await open(browser, `${base}/prep/mat/25-1-13`, { vp, cfg: READ('tr:JA1955'), raw: true });
    await o.ctx.route('**/assets/data/alignment/**', (r) => r.fulfill({ status: 404, body: '' }));
    await o.page.reload(); await ready(o.page); await toRead(o.page);
    const x = await o.page.evaluate((B) => ({ n: document.querySelectorAll(B + ' .cmp-seg').length, t: document.querySelector(B).textContent.includes('そこで天国は'), toast: !!document.querySelector('#cmp-toast') }), B);
    check(`T2 ${name}：対応付けの無い章は素の文字のまま（案内も出さない）`, x.n === 0 && x.t && !x.toast && !o.page.errors.length, JSON.stringify(x));
    await o.ctx.close();
  }
}

async function record(browser, base, vp, name) {
  const { ctx, page, db } = await open(browser, `${base}/prep/mat/25-1-13`, { vp, cfg: READ('tr:JA1955') });
  await toRead(page);
  await page.locator(`${B} .cmp-vh[data-v="2"], ${B} .cmp-run-v[data-v="2"]`).first().click(); await page.waitForTimeout(600);
  let s = await st(page);
  check(`R1 ${name}：語を選んでいなければ、右の見出しの「メモ」が2節を指す（#901）`, s.rec.join() === 'メモ' && (await page.getAttribute('.cmp-pn-rec [data-pnrec]', 'aria-label')) === 'メモ（25:2）', s.rec.join('|'));
  await tapSeg(page, B, { v: 1 });
  s = await st(page);
  /* 閉じると何も保存しない */
  await openRec(page);
  const pop = await page.evaluate(() => { const m = document.getElementById('cmp-memo'), p = m.querySelector('.cmp-memo-p').getBoundingClientRect(), i = m.querySelector('.cmp-memo-w').getBoundingClientRect(), t = m.querySelector('textarea').getBoundingClientRect(); return { info: m.querySelector('.cmp-memo-w').innerText, order: i.top < t.top, save: [...m.querySelectorAll('[data-memo="save"]')].map((x) => x.textContent), in: p.top >= 0 && p.bottom <= innerHeight + 1 && p.right <= innerWidth + 1, f: m.contains(document.activeElement) }; });
  check(`R2 ${name}：上に語の情報（語・見出し語・語形・語義）、下にメモ欄、「保存」1つ。画面に収まる`, pop.info.includes(s.lemma) && /見出し語/.test(pop.info) && /語形/.test(pop.info) && pop.order && pop.save.join() === '保存' && pop.in && pop.f, JSON.stringify(pop).slice(0, 260));
  await shot(page, `r2-popup-${name}`);
  await page.fill('#cmp-memo textarea', '書きかけ');
  await page.click('#cmp-memo .cmp-memo-top [data-memo="close"]'); await page.waitForTimeout(300);
  check(`R2 ${name}：閉じると何も保存しない`, db.posts.length === 0 && !(await st(page)).memo);
  await openRec(page);
  check(`R2 ${name}：同じ語で開き直すと書きかけが残っている`, await page.inputValue('#cmp-memo textarea') === '書きかけ');
  /* #947：空のメモは保存できない（語だけの記録を作らない） */
  await page.fill('#cmp-memo textarea', '  '); await save(page);
  s = await st(page);
  check(`R2 ${name}：メモが空なら何も記録しない`, db.rows.length === 0 && db.posts.length === 0 && s.memo && /本文を書いてから/.test(await page.innerText('.cmp-memo-msg')), JSON.stringify(db.posts));
  await page.fill('#cmp-memo textarea', '花婿'); await save(page);
  s = await st(page);
  check(`R2 ${name}：語のメモは語カード1件に付く。知らせに「取り消す」`, db.rows.length === 1 && db.rows[0].kind === 'word_card' && db.rows[0].lemma === s.lemma && db.rows[0].body === '花婿' && !s.memo && /語のメモを保存しました/.test(s.toast) && await page.locator('#cmp-toast .cmp-toast-b').count() === 1, s.toast);
  /* 記録済み */
  await tapSeg(page, B, { v: 3 }); await tapSeg(page, B, { v: 1 });
  s = await st(page);
  check(`R3 ${name}：記録済みの語でもボタンは「メモ」`, s.rec.join() === 'メモ', s.rec.join('|'));
  await openRec(page);
  check(`R3 ${name}：開くと今のメモが入っている`, await page.inputValue('#cmp-memo textarea') === '花婿');
  await page.fill('#cmp-memo textarea', '花婿を迎える前'); await save(page);
  s = await st(page);
  check(`R3 ${name}：直せる（語は1件のまま）`, db.rows.length === 1 && db.rows[0].body === '花婿を迎える前' && /保存しました/.test(s.toast), JSON.stringify([db.rows.length, db.rows[0].body, s.toast]));
  await openRec(page); await page.fill('#cmp-memo textarea', ''); await save(page);
  check(`R3 ${name}：空にするとメモだけ消え、語は残る`, db.rows.length === 1 && db.rows[0].body === null, JSON.stringify(db.rows[0].body));
  /* メモつきで新しく */
  await tapSeg(page, B, { v: 3 });
  await openRec(page); await page.fill('#cmp-memo textarea', '愚かな5人\n2行目'); await save(page);
  s = await st(page);
  check(`R2 ${name}：メモを書けば、語の記録に付いて1件で保存`, db.rows.length === 2 && db.rows[1].kind === 'word_card' && db.rows[1].body === '愚かな5人\n2行目' && db.rows[1].verse === 3, JSON.stringify(db.rows[1]));
  /* 失敗 */
  await tapSeg(page, B, { v: 4 }); await openRec(page); await page.fill('#cmp-memo textarea', '通信断'); db.fail = true; await save(page);
  s = await st(page);
  check(`R4 ${name}：通信の失敗ではシートを閉じず、書いたものも残る`, s.memo && /保存できませんでした/.test(await page.innerText('.cmp-memo-msg')) && await page.inputValue('#cmp-memo textarea') === '通信断' && db.rows.length === 2);
  db.fail = 'memo'; db.old = true; await save(page);
  s = await st(page);
  check(`R4 ${name}：制約を緩める前で、節のメモだけ失敗：語は記録済みと知らせ、シートは残る`, s.memo && /語は記録しました/.test(await page.innerText('.cmp-memo-msg')) && db.rows.length === 3 && db.rows[2].kind === 'word_card', await page.innerText('.cmp-memo-msg'));
  db.fail = false; await save(page);
  s = await st(page);
  check(`R4 ${name}：もう一度押すと、メモだけが節のメモになる（語は二重にならない）`, !s.memo && db.rows.length === 4 && db.rows[3].kind === 'memo' && db.rows[3].verse === 4 && db.rows[3].body === '通信断' && /4節のメモとして保存/.test(s.toast), s.toast);
  await tapSeg(page, B, { v: 6 }); await openRec(page); await page.fill('#cmp-memo textarea', '夜中に'); await save(page);
  s = await st(page);
  check(`R4 ${name}：制約を緩める前：語カード＋節のメモに分け、その旨を出す`, db.rows.length === 6 && db.rows[4].kind === 'word_card' && !db.rows[4].body && db.rows[5].kind === 'memo' && db.rows[5].body === '夜中に' && /記録しました/.test(s.toast) && /6節のメモとして保存/.test(s.toast), s.toast);
  await shot(page, `r4-split-${name}`);
  check(`R4 ${name}：「取り消す」は1か所だけ`, await page.locator('#cmp-toast .cmp-toast-b').count() === 1);
  await page.locator('#cmp-toast .cmp-toast-b').first().click(); await page.waitForTimeout(900);
  check(`R4 ${name}：取り消すと両方消える`, db.rows.length === 4, String(db.rows.length));
  db.old = false;
  check(`${name}：エラーなし`, !page.errors.length, page.errors.join(' / '));
  /* 一覧・コピー */
  await page.goto(`${base}/prep/mat/25-1-13#m=collected`); await page.reload(); await ready(page);
  if (vp === PC && !(await page.locator('[data-unit="collected"]').count())) { await page.evaluate(() => document.querySelector('.cmp-side [data-side-act="rec"]').click()); await page.waitForTimeout(800); }
  const li = page.locator('.cmp-pane[data-unit="collected"] .cmp-coll-i.is-card', { hasText: '愚かな5人' });
  const L = await li.evaluate((x) => { const a = x.querySelector('.cmp-gk-l, [lang="grc"]').getBoundingClientRect(), b = x.querySelector('.cmp-coll-body').getBoundingClientRect(); return { below: b.top >= a.bottom - 1, t: x.innerText, edit: x.querySelectorAll('[data-coll="edit"]').length }; });
  const plain = await page.locator('.cmp-pane[data-unit="collected"] .cmp-coll-i.is-card').evaluateAll((a) => a.filter((x) => !x.querySelector('.cmp-coll-body')).map((x) => x.querySelectorAll('[data-coll="edit"]').length));
  check(`R5 ${name}：記録の一覧で、語カードの下にメモ。メモの無い語カードは従来どおり`, L.below && L.edit === 1 && plain.length === 2 && plain.every((n) => n === 0), JSON.stringify([L, plain]));
  await li.scrollIntoViewIfNeeded(); await shot(page, `r5-list-${name}`);
  await li.locator('[data-coll="edit"]').click(); await page.waitForTimeout(300);
  await page.locator('.cmp-pane[data-unit="collected"] .is-card textarea').fill('書き直した'); await page.click('.cmp-pane[data-unit="collected"] [data-coll="update"]'); await page.waitForTimeout(600);
  check(`R5 ${name}：一覧から書き直せる`, db.rows.some((r) => r.kind === 'word_card' && r.body === '書き直した'));
  check(`${name}：一覧でエラーなし`, !page.errors.length, page.errors.join(' / '));
  await ctx.close();
}

async function closedFab(browser, base) {
  const { ctx, page, db } = await open(browser, `${base}/prep/mat/25-1-13`, { cfg: READ('tr:JA1955') });
  await tapSeg(page, B, { v: 1 });
  await page.click('#cmp-pn [data-pn="dict"]'); await page.waitForTimeout(500);
  let s = await st(page);
  check('R1 sp：パネルを閉じている間は、本文の下端に「この語にメモ」1つ', s.panel === null && s.rec.join() === 'この語にメモ', s.rec.join('|'));
  await shot(page, 'r1-closed-sp');
  await openRec(page); await page.fill('#cmp-memo textarea', 'x'); await save(page);
  s = await st(page);
  check('R2 sp：閉じたままで語のメモを1件保存。知らせに「取り消す」', db.rows.length === 1 && db.rows[0].kind === 'word_card' && db.rows[0].body === 'x' && /語のメモを保存しました/.test(s.toast) && s.rec.join() === 'この語にメモ', JSON.stringify([s.toast, s.rec]));
  await ctx.close();
}

async function compare(browser, base) {
  for (const [name, vp, X] of [['sp', SP, '#cmp-pn .cmp-tr'], ['pc', PC, '#cmp-main > .cmp-pane[data-unit="text"] .cmp-tr']]) {
    const { ctx, page } = await open(browser, `${base}/prep/mat/25-1-13`, { vp, cfg: READ('greek') });
    if (vp === SP) { await page.click('#cmp-pn [data-pn="cmp"]'); await page.waitForTimeout(900); }
    const seg = await tapSeg(page, X, {});
    const s = await st(page);
    check(`T3 ${name}：比較（1節ずつ）の訳文の区間も、同じく語の辞書を開く`, !!seg && s.tid === seg && (vp === PC || s.panel === 'dict') && s.card === s.vid && !page.errors.length, JSON.stringify([seg, s.tid, s.panel, page.errors]));
    await shot(page, `t3-compare-${name}`);
    await ctx.close();
  }
}

async function plus(browser, base) {
  const R = '#cmp-main > .cmp-pane';
  for (const [nm, url, w] of [['新約390', '/prep/mat/25-1-13', 390], ['新約320', '/prep/mat/25-1-13', 320], ['旧約390', '/prep/gen/1-1-5', 390]]) {
    const { ctx, page } = await open(browser, base + url, { vp: { width: w, height: 780 }, cfg: nm[0] === '新' ? READ('tr:BUN') : null });
    const s = await page.evaluate((R) => {
      const b = document.querySelectorAll(R + ' .cmp-mat-b'), r = b[0].getBoundingClientRect(), t = [...document.querySelectorAll(R + ' .cmp-ltab')].map((x) => x.getBoundingClientRect()), box = document.querySelector(R + ' .cmp-ltabs'), v = b[0].querySelector('.cmp-mat-plus').getBoundingClientRect();
      return { n: b.length, t: b[0].textContent.trim(), a: b[0].getAttribute('aria-label'), w: r.width, h: r.height, right: Math.round(innerWidth - r.right), hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('.cmp-mat-b') === b[0], th: t[0] && Math.round(t[0].height), ph: v.height, scroll: box.scrollWidth > box.clientWidth + 1, over: document.documentElement.scrollWidth - innerWidth };
    }, R);
    check(`P1 ${nm}：右端に「＋」1つ。押せる大きさ・タブと同じ高さ・はみ出さない`, s.n === 1 && s.t === '' && /読むもの/.test(s.a) && s.w >= 44 && s.h >= 44 && s.right >= 0 && s.right <= 24 && s.hit && s.ph === s.th && s.over <= 0, JSON.stringify(s));
    if (w === 320) check('P1 新約320：タブが多く横に流れても「＋」は右端に残る', s.scroll && s.hit, JSON.stringify(s.scroll));
    await shot(page, `p1-${nm}`);
    await page.click(R + ' .cmp-mat-b'); await page.waitForTimeout(400);
    check(`P1 ${nm}：押すと「読むもの」のシート`, await page.locator(R + ' .cmp-tmenu:not([hidden])').count() === 1 && /読むもの/.test(await page.innerText(R + ' .cmp-tmenu')));
    check(`P1 ${nm}：エラーなし`, !page.errors.length, page.errors.join('/'));
    await ctx.close();
  }
  const { ctx, page } = await open(browser, base + '/prep/mat/25-1-13', { vp: PC });
  check('P1 PC：「＋」は出ない（従来のプルダウン）', await page.locator('.cmp-mat-plus').count() === 0);
  await ctx.close();
}

(async () => {
  const srv = await serve();
  const base = srv.base || `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const run = async (n, f) => { try { await f(); } catch (e) { check(`${n} 途中で止まった`, false, String(e.stack).slice(0, 500)); } };
  await Promise.all([
    run('sp-tap', () => taps(browser, base, SP, 'sp')), run('pc-tap', () => taps(browser, base, PC, 'pc')),
    run('pc-rec', () => record(browser, base, PC, 'pc')),
    run('closed', () => closedFab(browser, base)), run('compare', () => compare(browser, base)), run('plus', () => plus(browser, base)),
  ]);
  await browser.close(); (srv.close || (() => {})).call(srv);
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})();
