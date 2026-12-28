#!/usr/bin/env node
/**
 * verify-prep-mobile-handoff.cjs — FishGate スマホ幅の、本文とパネルの受け渡し・記録（キュー #776）のブラウザ検証
 *
 *   H1. 本文の語を押すと「辞書」がその語で開く。節番号を押すと「関連」がその節で開く（もう一度押すと選択だけやめる）
 *   H2. 対象がパネルに隠れるときだけ本文を寄せ、見える位置に出す。もともと見えていれば動かさない
 *   H3. 閉じても語・節・タブ・読んでいた位置を保つ（閉じた帯に印。上へ払うとそのタブで開く）。箇所を移ると語の選択だけ外れる
 *   H4. 語を選んでいない辞書は節の語一覧。「語義のある語」に絞っていても、本文で押した語は出る
 *   H5. 「＋ 記録する」は3つのタブで同じ場所。記録してもパネルは開いたまま「記録しました・取り消す」。取り消すと行が消える。失敗・記録済み
 *   H6. 同じ対象の記録の入口は1つだけ（語のカード・辞書のカードの「記録する」は無い）。記録の一覧はホームの棚と「書き出す」から
 *   H7. 調べる語：節だけ＝節の語の塊から選ぶ／語＝その語。直した条件の結果は、別の語を選んでも「さきほどの結果を開く」に残る（#903）
 *   H8. 旧約：節番号で「関連」、記録は節
 *   H9. PC（1280×900）は変わらない
 *
 * 実行：node tests/browser/verify-prep-mobile-handoff.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { saveSheet } = require('./lib/record-sheet.cjs');   /* #883：「＋ 記録する」はポップアップの「保存」を通る */
const { STORAGE_KEY, SB, sessionJson, ACTIVE_SUB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { lkClick, openCond, runSel } = require('./lib/prep-mobile-nav.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const SP = { width: 390, height: 844 };
const PC = { width: 1280, height: 900 };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

async function open(browser, url, opt = {}) {
  const mob = opt.vp !== PC;
  const db = { rows: opt.rows || [], fail: false, n: 0 };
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
        if (db.fail) return route.fulfill(json(500, { message: 'x' }));
        const b = JSON.parse(req.postData() || '{}');
        const now = new Date().toISOString();
        const row = Object.assign({ id: 'c' + (++db.n), verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: null, created_at: now, updated_at: now }, Array.isArray(b) ? b[0] : b);
        db.rows.push(row);
        return route.fulfill(json(201, /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row]));
      }
      if (req.method() === 'DELETE') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); db.rows = db.rows.filter((r) => r.id !== id); return route.fulfill(json(200, [])); }
      const q = (k) => (u.searchParams.get(k) || '').replace('eq.', '');
      return route.fulfill(json(200, db.rows.filter((r) => (!q('book') || r.book === q('book')) && (!q('chapter') || String(r.chapter) === q('chapter')))));
    }
    return route.fulfill(json(200, []));
  });
  await ctx.addInitScript(({ key, s }) => {
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, s);
      const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n);
      for (const k of ['prep_hint_flow_done_v1', 'prep_hint_mine_done_v1', 'prep_hint_rednote_done_v1']) localStorage.setItem(k, '1');
    } catch (_) { /* noop */ }
  }, { key: STORAGE_KEY, s: sessionJson() });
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
const BASE = '#cmp-main > .cmp-pane';
const info = (page) => page.evaluate((BASE) => {
  const S = window.__compare.state, pn = document.querySelector('#cmp-pn'), body = document.querySelector(BASE + ' .cmp-body');
  const open = !!pn && pn.classList.contains('is-open');
  const t = S.selVid ? S.byVid.get(S.selVid) : null;
  const el = t ? body.querySelector(`[data-token-id="${Number(t.tokenId)}"]`) : S.selMade ? body.querySelector(`.cmp-vh[data-v="${S.selVerse}"], .cmp-run-v[data-v="${S.selVerse}"], .cmp-verse[data-v="${S.selVerse}"]`) : null;
  const r = el && el.getBoundingClientRect();
  const lim = open ? innerHeight - pn.offsetHeight : innerHeight;
  const rec = pn && pn.querySelector('.cmp-pn-rec'), rb = rec && rec.querySelector('button'), rr = rb && rb.getBoundingClientRect();
  const c = pn && pn.querySelector('.cmp-pn-c > .cmp-pane > .cmp-body');
  return { open, on: S.panel, vid: S.selVid, verse: S.selVerse, made: S.selMade, lemma: t && t.lemma, scroll: Math.round(body.scrollTop),
    seen: !!r && r.top >= body.getBoundingClientRect().top - 1 && r.bottom <= lim + 1, y: r && [Math.round(r.top), Math.round(r.bottom), Math.round(lim)],
    card: ((pn && pn.querySelector('.cmp-card.is-open')) || { dataset: {} }).dataset.vid || null, cards: pn ? pn.querySelectorAll('.cmp-card').length : 0,
    xv: c ? c.dataset.v : null, pscroll: c ? Math.round(c.scrollTop) : null,
    tgt: pn ? pn.querySelector('.cmp-pn-tgt').innerText : '', rec: rec ? rec.innerText.replace(/\s+/g, ' ').trim() : '', recX: rr && [Math.round(rr.right), Math.round(rr.top), Math.round(rr.height)],
    was: pn ? [...pn.querySelectorAll('.cmp-pn-b.was')].map((x) => x.dataset.pn).join() : '', toast: (document.querySelector('#cmp-toast') || {}).innerText || '',
    overX: document.documentElement.scrollWidth - innerWidth };
}, BASE);
const tab = async (page, id) => { await page.click(`#cmp-pn [data-pn="${id}"]`); await settle(page); };
/* 本文の k 番目の（語／節番号）を、いま画面に見えているうちの下のほうから押す */
const tapWord = async (page, vid) => { const id = await page.evaluate((v) => Number(window.__compare.state.byVid.get(v).tokenId), vid); await page.locator(`${BASE} [data-token-id="${id}"]`).first().click(); await settle(page); };
const tapVerse = async (page, v) => { await page.locator(`${BASE} .cmp-vh[data-v="${v}"]`).first().click(); await settle(page); };
/* 閉じたとき画面の下のほう（パネルに隠れる高さ）に見えている語 */
const lowWord = (page) => page.evaluate((BASE) => {
  const S = window.__compare.state;
  const els = [...document.querySelectorAll(BASE + ' [data-token-id]')].filter((x) => { const r = x.getBoundingClientRect(); return r.top > innerHeight * 0.55 && r.bottom < innerHeight * 0.72 && r.width; });
  const t = els.map((x) => S.byTid.get(String(Number(x.dataset.tokenId)))).find((x) => x && x.lemma);
  return t ? t.verseId : null;
}, BASE);

async function mobile(browser, base) {
  const { ctx, page, db } = await open(browser, `${base}/prep/eph/1-3-14`);
  /* H4：語を選ばずに辞書 */
  await tab(page, 'dict');
  let i = await info(page);
  check('H4 語を選ばずに開くと、その節の語の一覧', i.on === 'dict' && i.cards > 5 && !i.card && !i.vid, `${i.cards}語 ${i.tgt}`);
  await shot(page, '01-dict-list');
  await page.locator('#cmp-pn .cmp-card-h').nth(3).click(); await settle(page);
  i = await info(page);
  check('H4 一覧から選べ、記録の対象もその語になる', !!i.vid && i.card === i.vid && i.tgt.includes(i.lemma), i.tgt);
  await tab(page, 'dict');

  /* H1・H2：語 */
  const vid = await lowWord(page);
  const s0 = (await info(page)).scroll;
  await tapWord(page, vid);
  i = await info(page);
  check('H1 本文の語を押すと、辞書がその語で開く', i.open && i.on === 'dict' && i.vid === vid && i.card === vid, `${i.lemma}`);
  check('H2 押した語は、パネルに隠れない位置に見えている', i.seen && i.scroll > s0, JSON.stringify([s0, i.scroll, i.y]));
  await shot(page, '02-word-dict');
  const s1 = i.scroll;
  await tab(page, 'xref'); await tab(page, 'cmp'); await tab(page, 'dict');
  i = await info(page);
  check('H2 もう見えているときは、タブを替えても本文を動かさない', i.scroll === s1 && i.seen, String(i.scroll));

  /* H3：閉じて開き直す */
  await page.evaluate(() => { document.querySelector('#cmp-pn .cmp-pn-c > .cmp-pane > .cmp-body').scrollTop += 60; });
  const p0 = (await info(page)).pscroll;
  await tab(page, 'dict');
  i = await info(page);
  check('H3 閉じても語とタブを保つ（帯に印）', !i.open && i.vid === vid && i.was === 'dict', JSON.stringify([i.vid, i.was]));
  await shot(page, '03-closed-kept');
  const chip = await page.evaluate(() => { const b = document.querySelector('#cmp-pn .cmp-pn-band'), f = b.firstElementChild; return { act: f.dataset.act, t: f.textContent, vis: f.getClientRects().length > 0, first: (b.querySelector('[data-pn]') || {}).textContent }; });
  check('H3 閉じた帯の左端に箇所が残り、最初のタブの名前は「比較」（#775 追加と両立）', chip.act === 'place' && chip.vis && chip.t === 'エペソ 1:3–14' && chip.first === '比較', JSON.stringify(chip));
  const band = await page.locator('#cmp-pn .cmp-pn-band').boundingBox();
  await page.mouse.move(band.x + 90, band.y + 20); await page.mouse.down(); await page.mouse.move(band.x + 90, band.y - 60, { steps: 6 }); await page.mouse.up();
  await settle(page);
  i = await info(page);
  check('H3 帯を上へ払うと、続きのタブ・語・位置で開く', i.open && i.on === 'dict' && i.card === vid && Math.abs(i.pscroll - p0) <= 2, `${p0} → ${i.pscroll}`);

  /* H1：節番号 */
  await tab(page, 'dict');
  await tapVerse(page, 7);
  i = await info(page);
  check('H1 節番号を押すと、関連がその節で開く', i.on === 'xref' && i.verse === 7 && !i.vid && i.xv === '7' && i.seen, JSON.stringify([i.on, i.verse, i.xv, i.y]));
  const xr = await page.evaluate(() => ({ t: [...document.querySelectorAll('#cmp-pn .cmp-xr-t')].map((x) => x.textContent), vs: [...document.querySelectorAll('#cmp-pn .cmp-xr:not(.cmp-xr-rest) .cmp-link-i')].map((x) => x.dataset.v), rest: document.querySelectorAll('#cmp-pn .cmp-xr-rest .cmp-link-i').length, seen: [...document.querySelectorAll('#cmp-pn .cmp-xr-rest .cmp-link-i')].filter((x) => x.getClientRects().length).length, fold: document.querySelectorAll('#cmp-pn .cmp-pane[data-unit="xref"] details').length }));
  check('H1 関連は、その節のものだけを先に出し、ほかの節の並行箇所は下に見出しと一覧で出す（#916：折りたたまない）', xr.vs.length > 0 && xr.vs.every((v) => v === '7') && xr.t[0].startsWith('7節の') && xr.t[1] === `この箇所のほかの節の並行箇所（${xr.rest}件）` && xr.rest > 0 && xr.seen === xr.rest && !xr.fold, JSON.stringify([xr.t, xr.rest, xr.seen]));
  check('H5 節の記録の対象は、その節', i.tgt === '1:7', i.tgt);
  await shot(page, '04-verse-xref');
  await tapVerse(page, 7);
  i = await info(page);
  check('H1 もう一度押すと、選択だけやめる（パネルは開いたまま）', i.open && !i.made, JSON.stringify([i.open, i.made]));
  await tapVerse(page, 7);

  /* H5：3つのタブで記録・取り消し（#903 で検索タブは辞書へ） */
  const pos = [];
  for (const id of ['xref', 'dict', 'cmp']) {
    if ((await info(page)).on !== id) await tab(page, id);
    i = await info(page);
    const before = db.rows.length, at = i.recX, was = i.rec;
    await page.click('#cmp-pn [data-pnrec="add"]'); await saveSheet(page); await page.waitForTimeout(500);
    const a = await info(page);
    const saved = db.rows[db.rows.length - 1];
    if (id === 'cmp') await shot(page, '05-recorded');
    const added = db.rows.length === before + 1;
    await page.click('#cmp-pn [data-pnrec="undo"]'); await page.waitForTimeout(500);
    const b = await info(page);
    pos.push(at.join());
    check(`H5 ${id}：記録してもパネルは開いたまま、その場で取り消せる`, was === '＋ 記録する' && added && saved.kind === 'passage' && saved.verse === 7 && a.open && a.on === id && a.rec === '記録しました 取り消す' && !a.toast && db.rows.length === before && b.rec === '＋ 記録する' && !b.toast,
      JSON.stringify([was, added, a.rec, a.toast, b.rec, b.toast]));
  }
  check('H5 ボタンは3つのタブで同じ場所・押せる大きさ', new Set(pos).size === 1 && Number(pos[0].split(',')[0]) > 360 && Number(pos[0].split(',')[2]) >= 36, pos[0]);

  /* H5：語の記録（語義のポインタつき）・記録済み・失敗 */
  await tapWord(page, vid);
  await tab(page, 'xref');
  await page.click('#cmp-pn [data-pnrec="word"]'); await page.click('#cmp-memo [data-memo="save"]'); await page.waitForTimeout(500);
  i = await info(page);
  const w = db.rows[db.rows.length - 1];
  check('H5 語を選んでいれば、どのタブからでも語カード', w && w.kind === 'word_card' && w.lemma === i.lemma && i.rec === '記録しました 取り消す', JSON.stringify(w && [w.kind, w.lemma, w.sense_no]));
  await page.reload(); await ready(page);
  await tapWord(page, vid);
  i = await info(page);
  check('H5 前に記録した語は「記録済み」で、メモだけ足せる（#876）', i.rec === '記録済み・メモを足す' && await page.locator('#cmp-pn .cmp-pn-rec button').isEnabled(), i.rec);
  await tapVerse(page, 8);
  db.fail = true;
  await page.click('#cmp-pn [data-pnrec="add"]'); await page.click('#cmp-memo [data-memo="save"]'); await page.waitForTimeout(500);
  const err = await page.textContent('#cmp-memo .cmp-memo-msg');
  await page.click('#cmp-memo .cmp-memo-top [data-memo="close"]');
  i = await info(page);
  check('H5 失敗したら知らせ、もう一度押せる', /保存できませんでした/.test(err) && i.rec === '＋ 記録する' && i.open, err);
  db.fail = false;

  /* H6：重複 */
  await tapWord(page, vid);
  check('H6 語のカード・辞書のカードの「記録する」は無い', await page.locator('.cmp-wcard, #cmp-pn .cmp-card .cmp-coll-add').count() === 0);
  check('H6 右上の「＋ 記録する」は画面に1つ', await page.locator('[data-pnrec]').count() === 1);

  /* H4：絞り込み中でも、本文で押した語は出る */
  await page.click('#cmp-pn [data-df="assigned"]'); await settle(page);
  const noSense = await page.evaluate(async (BASE) => {
    const S = window.__compare.state, shown = new Set([...document.querySelectorAll('#cmp-pn .cmp-card')].map((x) => x.dataset.vid));
    const v = S.selVerse;
    const t = S.range.find((x) => Number(x.verse) === v && x.lemma && !shown.has(x.verseId) && document.querySelector(`${BASE} [data-token-id="${Number(x.tokenId)}"]`));
    return t && t.verseId;
  }, BASE);
  if (noSense) {
    await tapWord(page, noSense);
    i = await info(page);
    check('H4 「語義のある語」に絞っていても、押した語は出る', i.card === noSense, `${i.lemma}`);
  } else check('H4 「語義のある語」に絞っていても、押した語は出る', false, '対象の語が見つからない');
  await page.click('#cmp-pn [data-df="all"]'); await settle(page);

  /* H7：語から調べる（#903：辞書タブの中。語の並びは語の塊が兼ねる） */
  await tapVerse(page, 5);
  if ((await info(page)).on !== 'dict') await tab(page, 'dict');
  await page.waitForTimeout(600);
  const words = await page.locator('#cmp-pn .cmp-inter .cmp-card').count();
  check('H7 節だけのときは、その節の語の塊から選んでもらう（調べるボタンはまだ無い）', words > 5 && await page.locator('#cmp-pn [data-lk="run-token"]:visible').count() === 0, String(words));
  await shot(page, '06-search-verse');
  await page.locator('#cmp-pn .cmp-inter .cmp-card .cmp-card-h').nth(0).click(); await page.waitForTimeout(1200);
  i = await info(page);
  const say = () => page.locator('#cmp-lookup [data-lk-say]').innerText().then((t) => t.normalize('NFC'));
  const nfc = (t) => String(t).normalize('NFC');
  const isResult = () => page.locator('#cmp-lookup .cmp-lk-count').isVisible();
  check('H7 語の塊を開くと、その語の「この語の用例を調べる」が1つ', !!i.vid && i.card === i.vid && await page.locator('#cmp-pn [data-lk="run-token"]:visible').count() === 1, i.lemma);
  await tapWord(page, vid);
  await runSel(page); await page.waitForSelector('#cmp-lookup .cmp-lk-count b');
  const L = nfc((await info(page)).lemma);
  check('H7 選んだ語の条件で結果が出る', (await say()).includes(`「${L}」`), await say());
  await openCond(page);
  await page.locator('#cmp-lookup [data-lk="scope"][data-c="nt"]').click(); await page.waitForTimeout(400);
  const edited = await say();
  const other = await page.evaluate((v) => { const S = window.__compare.state, t = S.byVid.get(v); return S.range.find((x) => x.verse === t.verse && x.lemma && x.lemma !== t.lemma).verseId; }, vid);
  await tapWord(page, other); await page.waitForTimeout(800);
  i = await info(page);
  check('H7 結果を出しているときに別の語を押すと、その語の塊に替わる', i.on === 'dict' && i.card === other && !(await isResult()), `${L} → ${i.lemma}`);
  await shot(page, '07-search-held');
  await lkClick(page, '[data-lk="results"]'); await page.waitForTimeout(400);
  check('H7 直した条件の結果は「さきほどの結果を開く」に残る', await isResult() && /^新約全体から/.test(edited) && await say() === edited, edited);
  await page.click('#cmp-lookup [data-lk="home"]'); await settle(page);
  check('H7 戻ると、いまの語の塊', (await info(page)).card === other);

  /* H3：箇所を移る */
  await page.click(`${BASE} [data-act="place"], [data-act="place"]`).catch(() => {});
  await page.keyboard.press('Escape');
  if ((await info(page)).on !== 'xref') await tab(page, 'xref');
  await page.click('#cmp-pn .cmp-relsw-b[data-side="xr"]');   /* #896：相互参照の側へ切り替えて、見えている行を押す */
  await page.locator('#cmp-pn [data-link="go"]:visible').first().click();
  await page.waitForTimeout(1200); await ready(page);
  i = await info(page);
  check('H3 箇所を移ると語・節の選択は外れ、タブは残る', !i.vid && !i.made && i.on === 'xref', JSON.stringify([i.vid, i.on]));
  check('横にはみ出さない', i.overX <= 0, String(i.overX));
  /* 書き出すから記録の面 */
  await page.click('#cmp-mnav [data-pnav="export"]'); await page.waitForTimeout(600);
  await shot(page, '08-export');
  check('H6 「書き出す」の中に「記録を開く」', await page.locator('#cmp-export [data-exp="coll"]').count() === 1);
  check('エラーなし', page.errors.length === 0, page.errors.join(' / '));
  await ctx.close();
}

async function others(browser, base) {
  /* 小さい画面・最後の節（下に余白が要る） */
  {
    const { ctx, page } = await open(browser, `${base}/prep/jhn/1-1-5`, { vp: { width: 360, height: 640 } });
    await tapVerse(page, 5);
    let i = await info(page);
    check('H2 360×640・最後の節でも見えている', i.on === 'xref' && i.seen, JSON.stringify(i.y));
    await page.click('#cmp-pn [data-pnrec="add"]'); await saveSheet(page); await page.waitForTimeout(500);
    i = await info(page);
    const g = await page.evaluate(() => { const a = document.querySelector('.cmp-pn-grip').getBoundingClientRect(), b = document.querySelector('.cmp-pn-ok').getBoundingClientRect(), c = document.querySelector('.cmp-pn-rec').getBoundingClientRect(); return [Math.round(a.right), Math.round(b.left), Math.round(c.right)]; });
    check('H5 360px 幅でも「記録しました・取り消す」がつまみと重ならない', g[0] <= g[1] && g[2] <= 360 && i.overX <= 0, g.join());
    await shot(page, '09-small');
    /* 記録の面：パネルから記録した節に「ハイライトから」は付かない */
    await page.click('#cmp-mnav [data-pnav="export"]'); await page.waitForTimeout(500);
    await page.click('#cmp-export [data-exp="coll"]'); await page.waitForTimeout(900);
    check('H6 記録の面に出る（「ハイライトから」の札は付けない）', await page.locator('.cmp-coll-i.is-passage').count() === 1 && await page.locator('.cmp-coll-i.is-passage .cmp-badge').count() === 0);
    check('エラーなし（360px）', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  /* 旧約 */
  {
    const { ctx, page, db } = await open(browser, `${base}/prep/gen/1-1-10`);
    await tapVerse(page, 6);
    let i = await info(page);
    check('H8 旧約：節番号で関連がその節で開き、見えている', i.on === 'xref' && i.verse === 6 && i.seen, JSON.stringify([i.on, i.verse, i.y]));
    await page.click('#cmp-pn [data-pnrec="add"]'); await saveSheet(page); await page.waitForTimeout(500);
    i = await info(page);
    check('H8 旧約：節を記録できる', db.rows.length === 1 && db.rows[0].kind === 'passage' && db.rows[0].verse === 6 && i.rec === '記録しました 取り消す', i.rec);
    await shot(page, '10-ot');
    check('エラーなし（旧約）', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
  /* ホームの棚 */
  {
    const now = new Date().toISOString();
    const row = (id, book, chapter, verse) => ({ id, kind: 'memo', book, chapter, verse, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: 'a', created_at: now, updated_at: now });
    const rows = [row('a', 'EPH', 1, 4), row('b', 'JHN', 1, 2)];
    for (const vp of [SP, PC]) {
      const { ctx, page } = await open(browser, `${base}/prep/home`, { vp, rows: rows.slice(), raw: true });
      await page.waitForSelector('.dsh-shelf, .dsh-cont', { timeout: 20000 }); await page.waitForTimeout(800);
      const n = await page.locator('.dsh-rec-l:visible').count();
      if (vp === PC) check('H9 PC のホームは変わらない', n === 0, String(n));
      else {
        await shot(page, '11-home');
        const href = n ? await page.locator('.dsh-rec-l:visible').first().getAttribute('href') : '';
        check('H6 ホームの続きからに「記録を開く」（#840：履歴の行には付けない）', n === 1 && /^\/prep\/.+#m=collected$/.test(href), `${n} ${href}`);
        if (n) { await page.locator('.dsh-rec-l:visible').first().click(); await ready(page); check('H6 押すと、その箇所の記録の面', await page.evaluate(() => window.__compare.visibleUnits().join()) === 'collected'); }
      }
      check('エラーなし（ホーム）', page.errors.length === 0, page.errors.join(' / '));
      await ctx.close();
    }
  }
  /* PC */
  {
    const { ctx, page } = await open(browser, `${base}/prep/eph/1-3-14`, { vp: PC });
    await page.locator('.cmp-pane [data-token-id]').nth(4).click(); await page.waitForTimeout(1200);
    const p = await page.evaluate(() => ({ pn: document.querySelectorAll('#cmp-pn').length, add: document.querySelectorAll('[data-pnrec]').length, card: document.querySelectorAll('.cmp-coll-add').length, sel: !!window.__compare.state.selVid }));
    check('H9 PC：パネルは無く、「＋ 記録する」は右の面の見出しの1つだけ（#901）', p.pn === 0 && p.add === 1 && p.card === 0 && p.sel, JSON.stringify(p));
    check('エラーなし（PC）', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }
}

(async () => {
  const srv = await serve();
  const base = srv.url || `http://127.0.0.1:${srv.address ? srv.address().port : srv.port}`;
  const browser = await chromium.launch();
  try {
    const r = await Promise.allSettled([mobile(browser, base), others(browser, base)]);
    r.forEach((x) => { if (x.status === 'rejected') check('途中で止まらない', false, x.reason && x.reason.stack); });
  } finally {
    await browser.close();
    if (srv.close) await srv.close(); else if (srv.server) srv.server.close();
  }
  const ng = results.filter((x) => !x).length;
  console.log(`\n${results.length - ng}/${results.length} PASS`);
  process.exit(ng ? 1 : 0);
})();
