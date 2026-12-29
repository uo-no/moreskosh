#!/usr/bin/env node
/**
 * verify-prep-a4.cjs — FishGate Phase A・A4（監査の二次項目、キュー #707）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し、ヘッドレス Chromium（ログイン中）で確かめる。
 *   R1. 範囲の前／次：ボタンは前後とも同じ規則（書の頭・末では無効＋理由が分かる名前）。同じ長さで動き、前→次で元へ戻る。章をまたぐときも長さが同じ
 *   L1. 右の面のタブ・語義カード・構文候補の注記に、内部の呼び名（StudyPanel・NTSJA）が出ない
 *   K1. ギリシャ語の語：面で Tab の止まり場は1つ。←→で面の中の語を移り、Enter／Space で選ぶ（語義の面に出る）。選んだ後もフォーカスが同じ語に残る
 *   K2. フォーカスの輪郭が見える。クリックでの選択は従来どおり
 *   E1. 空状態：記録・相互参照に次の一手が1行で出る（記録＝語を押して「＋ 記録する」／相互参照＝別の節を押す）
 *   M1. スマホ幅（390px）：下部ナビは5項目のまま（#713 で検索を足した）。範囲の前／次の無効表示で箇所バーが崩れない。語のキーボード操作はスマホ幅でも動く
 *
 * 実行：node tests/browser/verify-prep-a4.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const SP = { width: 390, height: 844 };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  async function open(url, vp) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    await settle(page);
    return { ctx, page };
  }
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(500));
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const loc = (page) => page.evaluate(() => location.pathname);
  const navState = (page) => page.evaluate(() => ['prev', 'next'].map((a) => { const b = document.querySelector(`#cmp-bar [data-act="${a}"], #cmp-main .cmp-range [data-act="${a}"]`); return { dis: b.disabled, t: b.getAttribute('title') || b.getAttribute('aria-label') }; }));

  /* ───── R1：範囲移動 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-5', PC);
    let n = await navState(page);
    check('R1 書の頭（ローマ 1:1–5）：前は無効で理由が名前に出る、次は有効', n[0].dis && /ありません/.test(n[0].t) && !n[1].dis && /次の範囲（ローマ/.test(n[1].t), JSON.stringify(n));
    await shot(page, 'a4-range-start');
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/rev/22-17-21', PC);
    const n = await navState(page);
    check('R1 書の末（黙示録 22:17–21）：次は無効で理由が名前に出る、前は有効', n[1].dis && /ありません/.test(n[1].t) && !n[0].dis, JSON.stringify(n));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/rom/2-6-10', PC);
    await page.click('#cmp-bar [data-act="next"]'); await settle(page);
    const p1 = await loc(page);
    await page.click('#cmp-bar [data-act="prev"]'); await settle(page);
    const p2 = await loc(page);
    await page.click('#cmp-bar [data-act="prev"]'); await settle(page);
    const p3 = await loc(page);
    check('R1 同じ章：次で 11–15、前で元の 6–10、さらに前で 1–5（どれも5節）', p1 === '/prep/rom/2-11-15' && p2 === '/prep/rom/2-6-10' && p3 === '/prep/rom/2-1-5', [p1, p2, p3].join(' '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/rom/2-27-29', PC);
    await page.click('#cmp-bar [data-act="next"]'); await settle(page);
    const q1 = await loc(page);
    await page.click('#cmp-bar [data-act="prev"]'); await settle(page);
    const q2 = await loc(page);
    check('R1 章をまたぐ：2章の末尾3節から次は3章 1–3、前で 2章の 27–29 へ戻る（前後とも3節）', q1 === '/prep/rom/3-1-3' && q2 === '/prep/rom/2-27-29', [q1, q2].join(' '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('/prep/rom/2-27-28', PC);
    await page.click('#cmp-bar [data-act="next"]'); await settle(page);
    const e1 = await loc(page);
    check('R1 章の端で幅が足りないとき、短くせず端に寄せる（2:27–28 の次は 2:28–29。前の移動も同じ規則）', e1 === '/prep/rom/2-28-29', e1);
    await ctx.close();
  }

  /* ───── L1・K1・K2：語義面・語のキーボード ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-3', PC);
    const tabs = await page.$$eval('#cmp-main .cmp-pane[data-insp] .cmp-itab', (b) => b.map((x) => x.textContent.trim()));
    const txt = await page.evaluate(() => document.querySelector('#cmp-main').textContent);
    check('L1 右の面のタブは［比較｜関連｜辞書］（#901）。内部の呼び名（StudyPanel・NTSJA）が見えない', tabs.join('|').replace(/\d/g, '') === '比較|関連|辞書' && !/StudyPanel|NTSJA/.test(txt), tabs.join('|'));

    const stops = await page.$$eval('.cmp-pane[data-unit="text"] .cmp-body, .cmp-pane[data-unit="read"] .cmp-body', (bodies) => bodies.map((b) => b.querySelectorAll('[data-token-id][tabindex="0"]').length + '/' + b.querySelectorAll('[data-token-id]').length));
    check('K1 語の面ごとに Tab の止まり場は1つだけ（語の数だけ Tab を押さない）', stops.length >= 1 && stops.every((s) => s.startsWith('1/') && Number(s.split('/')[1]) > 3), stops.join());

    /* Tab で語に届くまで（上の操作を抜けて面に入る） */
    await page.focus('.cmp-side .cmp-brand');
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => !!(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.tokenId)); }
    check('K1 Tab だけでギリシャ語の語に届く', reached);
    const t0 = await page.evaluate(() => document.activeElement.dataset.tokenId);
    await page.keyboard.press('ArrowRight');
    const t1 = await page.evaluate(() => document.activeElement.dataset.tokenId);
    await page.keyboard.press('ArrowRight');
    const t2 = await page.evaluate(() => document.activeElement.dataset.tokenId);
    await page.keyboard.press('ArrowLeft');
    const t3 = await page.evaluate(() => document.activeElement.dataset.tokenId);
    check('K1 ←→で面の中の語を前後に移る（選択は変えない）', t0 && t1 !== t0 && t2 !== t1 && t3 === t1, [t0, t1, t2, t3].join('>'));
    const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return { st: s.outlineStyle, w: parseFloat(s.outlineWidth) }; });
    check('K2 フォーカス中の語に輪郭が出る（位置が画面で分かる）', ring.st !== 'none' && ring.w >= 2, JSON.stringify(ring));
    await shot(page, 'a4-keyboard-focus');

    const before = await page.evaluate(() => window.__compare.state.selVid);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => ({ sel: window.__compare.state.selVid, tid: window.__compare.state.byVid.get(window.__compare.state.selVid).tokenId, f: document.activeElement.dataset.tokenId || null, card: !!document.querySelector('.cmp-card.is-open, .cmp-card [aria-expanded="true"]') || !!document.querySelector('.cmp-card[data-vid="' + window.__compare.state.selVid + '"]') }));
    check('K1 Enter で語が選ばれ、語義の面にその語のカードが出る。フォーカスは同じ語に残る', after.sel && after.sel !== before && String(after.tid) === String(t1) && after.card && String(after.f) === String(t1), JSON.stringify({ before, after }));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
    const sp = await page.evaluate(() => ({ tid: window.__compare.state.byVid.get(window.__compare.state.selVid).tokenId, f: document.activeElement.dataset.tokenId || null }));
    check('K1 Space でも選べる', String(sp.tid) === String(t2) && String(sp.f) === String(t2), JSON.stringify(sp));
    await shot(page, 'a4-word-selected-pc');
    /* クリックの既存挙動 */
    const other = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane .cmp-body [data-token-id]')][5].dataset.tokenId);
    await page.click(`.cmp-pane .cmp-body [data-token-id="${other}"]`);
    await page.waitForTimeout(500);
    const clicked = await page.evaluate(() => String(window.__compare.state.byVid.get(window.__compare.state.selVid).tokenId));
    check('K2 クリックでの選択は従来どおり', clicked === String(other), clicked + ' vs ' + other);
    check('ページのエラーなし', !page.errors.length, page.errors.join('|').slice(0, 200));
    await ctx.close();
  }

  /* ───── E1：空状態 ───── */
  {
    const { ctx, page } = await open('/prep/mat/27-59', PC);
    await page.click('.cmp-itab[data-itab="xref"]'); await page.waitForTimeout(700);
    const x = await page.evaluate(() => (document.querySelector('.cmp-xr') || {}).textContent || '');
    const sw = await page.evaluate(() => [...document.querySelectorAll('.cmp-relsw-b')].map((b) => b.textContent + (b.disabled ? '(off)' : '') + (b.getAttribute('aria-pressed') === 'true' ? '(on)' : '')).join('|'));
    check('E1 相互参照が無い節：「相互参照 0件」は押せず、並行箇所の一覧だけを出す（#896）', /^並行箇所 \d+件\(on\)\|相互参照 0件\(off\)\|背景と証言 \d+件(\(off\))?$/.test(sw) && x.length > 0, `${sw} ${x.slice(0, 80)}`);
    await shot(page, 'a4-empty-xref');
    await page.click('.cmp-side [data-side-act="rec"]'); await page.waitForTimeout(700);
    const c = await page.evaluate(() => (document.querySelector('.cmp-pane[data-insp="1"] .cmp-body') || {}).textContent || '');
    check('E1 記録が無いとき：「記録はまだありません。」の1行だけ。ハイライトの節・案内は出さない（#771）', /記録はまだありません。/.test(c) && (c.match(/はまだありません/g) || []).length === 1 && !/ハイライト|読書モード/.test(c), c.slice(0, 160));
    await shot(page, 'a4-empty-collected');
    await ctx.close();
  }

  /* ───── M1：スマホ幅 ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-5', SP);
    const nav = await page.$$eval('#cmp-mnav [data-pnav]', (b) => b.map((x) => x.dataset.pnav));
    const n = await navState(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('M1 スマホ：下部ナビは3項目（#775：ホーム／読む／書き出す）。範囲の前が無効でも箇所の操作（前後は本文の末尾。#890）は崩れず、横にあふれない', nav.length === 3 && n[0].dis && !n[1].dis && overflow, JSON.stringify({ nav, n, overflow }));
    await page.focus('#cmp-pn [data-act="place"]');   /* #719：スマホのバーにロゴは無い。#723：箇所名は上部バーから本文の面の見出し（ナビの上のピル）へ移った。箇所名から Tab で進む */
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => !!(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.tokenId)); }
    check('M1 スマホ幅でも Tab で語に届き、Enter で選べる', reached && (await (async () => { await page.keyboard.press('Enter'); await page.waitForTimeout(500); return page.evaluate(() => !!window.__compare.state.selVid); })()));
    await shot(page, 'a4-mobile');
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad} PASS / ${bad} FAIL`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
